import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { LRUCache } from "lru-cache";
import type pino from "pino";
import { normalizeHost } from "@pimi/protocol/git-remote";
import type {
  ReviewWalkthroughGraph,
  WalkthroughFileStatus,
} from "@pimi/protocol/review-walkthrough";
import type { ReviewWalkthroughSource } from "../messages.js";
import type { WorkspaceGitService } from "../workspace-git-service.js";
import { getCheckoutDiff } from "../../utils/checkout-git.js";
import { readGitFileContents } from "../../utils/git-file-contents.js";
import { runGitCommand } from "../../utils/run-git-command.js";
import { parseDiff } from "../utils/diff-highlighter.js";
import { buildReviewWalkthroughGraph } from "./graph-builder.js";
import type { FileChangeInput, WalkthroughDiffInput } from "./types.js";

const execFileAsync = promisify(execFile);

const MAX_ANALYZED_FILES = 64;
const MAX_BLOB_BYTES = 300 * 1024;
const GH_GRAPHQL_BATCH = 20;
const DIFF_BATCH = 8;
const CACHE_MAX = 20;
const CACHE_TTL_MS = 5 * 60 * 1000;

const walkthroughCache = new LRUCache<string, ReviewWalkthroughGraph>({
  max: CACHE_MAX,
  ttl: CACHE_TTL_MS,
});

function inferFileStatus(file: WalkthroughDiffInput): WalkthroughFileStatus {
  if (file.isNew) return "added";
  if (file.isDeleted) return "removed";
  if (file.oldPath && file.oldPath !== file.path) return "renamed";
  return "modified";
}

function mapForgeStatus(status: string): WalkthroughFileStatus {
  if (status === "added") return "added";
  if (status === "removed" || status === "deleted") return "removed";
  if (status === "renamed") return "renamed";
  return "modified";
}

async function resolveGitMergeBase(cwd: string, baseRef: string): Promise<string | null> {
  try {
    const { stdout } = await runGitCommand(["merge-base", baseRef, "HEAD"], {
      cwd,
      envOverlay: { GIT_OPTIONAL_LOCKS: "0", LC_ALL: "C" },
    });
    const sha = stdout.trim();
    return sha || null;
  } catch {
    return null;
  }
}

async function resolveGitHead(cwd: string): Promise<string | null> {
  try {
    const { stdout } = await runGitCommand(["rev-parse", "HEAD"], {
      cwd,
      envOverlay: { GIT_OPTIONAL_LOCKS: "0", LC_ALL: "C" },
    });
    const sha = stdout.trim();
    return sha || null;
  } catch {
    return null;
  }
}

async function readWorkingTreeFile(cwd: string, relPath: string): Promise<string | null> {
  try {
    const resolvedRoot = path.resolve(cwd);
    const resolvedFile = path.resolve(resolvedRoot, relPath);
    if (!resolvedFile.startsWith(resolvedRoot + path.sep)) return null;
    const buf = await readFile(resolvedFile);
    if (buf.byteLength > MAX_BLOB_BYTES || buf.includes(0)) return null;
    return buf.toString("utf8");
  } catch {
    return null;
  }
}

function fingerprintDiffFiles(files: WalkthroughDiffInput[]): string {
  const hash = createHash("sha1");
  for (const f of files) {
    hash.update(f.path);
    hash.update("\0");
    hash.update(String(f.additions));
    hash.update(":");
    hash.update(String(f.deletions));
    hash.update(":");
    for (const h of f.hunks) {
      hash.update(`${h.oldStart},${h.oldCount},${h.newStart},${h.newCount};`);
    }
  }
  return hash.digest("hex");
}

async function resolveCheckoutOldRef(
  source: Extract<ReviewWalkthroughSource, { kind: "checkout" }>,
): Promise<string | null> {
  if (source.mode === "uncommitted") return resolveGitHead(source.cwd);
  return (
    (source.baseRef ? await resolveGitMergeBase(source.cwd, source.baseRef) : null) ??
    (await resolveGitMergeBase(source.cwd, "origin/main")) ??
    (await resolveGitMergeBase(source.cwd, "main")) ??
    (await resolveGitHead(source.cwd))
  );
}

function fitBlob(raw: string | null | undefined): string | null {
  return raw && Buffer.byteLength(raw, "utf8") <= MAX_BLOB_BYTES ? raw : null;
}

async function buildCheckoutFileChange(
  cwd: string,
  file: WalkthroughDiffInput,
  oldRef: string | null,
  newRef: string | null,
  gitBlobs: Map<string, string | null>,
): Promise<FileChangeInput> {
  const oldSpec = oldRef && !file.isNew ? `${oldRef}:${file.oldPath ?? file.path}` : null;
  const oldSource = oldSpec ? fitBlob(gitBlobs.get(oldSpec)) : null;
  let newSource: string | null = null;
  if (!file.isDeleted) {
    newSource = newRef
      ? fitBlob(gitBlobs.get(`${newRef}:${file.path}`))
      : await readWorkingTreeFile(cwd, file.path);
  }
  const change: FileChangeInput = {
    path: file.path,
    status: inferFileStatus(file),
    diff: file,
    oldSource,
    newSource,
  };
  if (file.oldPath && file.oldPath !== file.path) change.oldPath = file.oldPath;
  return change;
}

async function buildCheckoutWalkthrough(
  source: Extract<ReviewWalkthroughSource, { kind: "checkout" }>,
  refresh: boolean,
): Promise<ReviewWalkthroughGraph> {
  const diffResult = await getCheckoutDiff(source.cwd, {
    mode: source.mode,
    ...(source.baseRef ? { baseRef: source.baseRef } : {}),
    includeStructured: true,
  });

  const allFiles: WalkthroughDiffInput[] =
    diffResult.structured ?? (diffResult.diff ? parseDiff(diffResult.diff) : []);
  const cacheKey = `checkout:${source.cwd}:${source.mode}:${source.baseRef ?? ""}:${fingerprintDiffFiles(allFiles)}`;
  if (!refresh) {
    const cached = walkthroughCache.get(cacheKey);
    if (cached) return cached;
  }

  const truncated = allFiles.length > MAX_ANALYZED_FILES;
  const warnings = truncated
    ? [
        `Showing walkthrough for the first ${MAX_ANALYZED_FILES} of ${allFiles.length} changed files.`,
      ]
    : [];
  const files = allFiles.slice(0, MAX_ANALYZED_FILES);
  const oldRef = await resolveCheckoutOldRef(source);
  const newRef = source.mode === "base" ? await resolveGitHead(source.cwd) : null;

  const gitSpecs: string[] = [];
  for (const file of files) {
    if (oldRef && !file.isNew) gitSpecs.push(`${oldRef}:${file.oldPath ?? file.path}`);
    if (newRef && !file.isDeleted) gitSpecs.push(`${newRef}:${file.path}`);
  }
  const gitBlobs = gitSpecs.length
    ? ((await readGitFileContents(source.cwd, gitSpecs).catch(() => null)) ??
      new Map<string, string | null>())
    : new Map<string, string | null>();

  const changes = await Promise.all(
    files.map((file) => buildCheckoutFileChange(source.cwd, file, oldRef, newRef, gitBlobs)),
  );

  const graph = buildReviewWalkthroughGraph(
    `${path.basename(source.cwd)} (${source.mode})`,
    changes,
    { truncated, warnings },
  );
  walkthroughCache.set(cacheKey, graph);
  return graph;
}

interface BlobLookupTarget {
  alias: string;
  expression: string;
}

async function fetchGitHubBlobs(
  forgeHost: string,
  owner: string,
  name: string,
  targets: BlobLookupTarget[],
): Promise<Map<string, string | null>> {
  const results = new Map<string, string | null>();
  if (targets.length === 0) return results;

  const host = normalizeHost(forgeHost);
  for (let offset = 0; offset < targets.length; offset += GH_GRAPHQL_BATCH) {
    const batch = targets.slice(offset, offset + GH_GRAPHQL_BATCH);
    const fields = batch
      .map(
        (t) =>
          `${t.alias}: object(expression: ${JSON.stringify(t.expression)}) { ... on Blob { text byteSize isBinary } }`,
      )
      .join("\n    ");
    const query = `query($owner: String!, $name: String!) {\n  repository(owner: $owner, name: $name) {\n    ${fields}\n  }\n}`;
    const args = ["api", "graphql"];
    if (host !== "github.com") args.push("--hostname", host);
    args.push("-f", `query=${query}`, "-F", `owner=${owner}`, "-F", `name=${name}`);

    try {
      const { stdout } = await execFileAsync("gh", args, {
        maxBuffer: 24 * 1024 * 1024,
        timeout: 25_000,
      });
      const parsed = JSON.parse(stdout) as {
        data?: {
          repository?: Record<
            string,
            { text?: string; byteSize?: number; isBinary?: boolean } | null
          >;
        };
      };
      const repo = parsed.data?.repository ?? {};
      for (const t of batch) {
        const blob = repo[t.alias];
        if (
          blob &&
          !blob.isBinary &&
          typeof blob.text === "string" &&
          (blob.byteSize ?? 0) <= MAX_BLOB_BYTES
        ) {
          results.set(t.expression, blob.text);
        } else {
          results.set(t.expression, null);
        }
      }
    } catch {
      for (const t of batch) results.set(t.expression, null);
    }
  }
  return results;
}

interface ForgeFileItem {
  path: string;
  oldPath?: string | null;
  status: string;
  additions: number;
  deletions: number;
}

function buildBlobTargets(
  files: ForgeFileItem[],
  baseSha: string,
  headSha: string,
): BlobLookupTarget[] {
  const targets: BlobLookupTarget[] = [];
  let aliasSeq = 0;
  for (const f of files) {
    if (f.status !== "added") {
      targets.push({ alias: `b${aliasSeq++}`, expression: `${baseSha}:${f.oldPath ?? f.path}` });
    }
    if (f.status !== "removed" && f.status !== "deleted") {
      targets.push({ alias: `h${aliasSeq++}`, expression: `${headSha}:${f.path}` });
    }
  }
  return targets;
}

function assembleChangeRequestFileInputs(
  files: ForgeFileItem[],
  diffByPath: Map<string, WalkthroughDiffInput>,
  blobs: Map<string, string | null>,
  baseSha: string,
  headSha: string,
): FileChangeInput[] {
  const changes: FileChangeInput[] = [];
  for (const f of files) {
    const isDeleted = f.status === "removed" || f.status === "deleted";
    const fallbackDiff: WalkthroughDiffInput = {
      path: f.path,
      isNew: f.status === "added",
      isDeleted,
      additions: f.additions,
      deletions: f.deletions,
      hunks: [],
    };
    if (f.oldPath) fallbackDiff.oldPath = f.oldPath;
    const oldExpr = `${baseSha}:${f.oldPath ?? f.path}`;
    const newExpr = `${headSha}:${f.path}`;
    const entry: FileChangeInput = {
      path: f.path,
      status: mapForgeStatus(f.status),
      diff: diffByPath.get(f.path) ?? fallbackDiff,
      oldSource: f.status === "added" ? null : (blobs.get(oldExpr) ?? null),
      newSource: isDeleted ? null : (blobs.get(newExpr) ?? null),
    };
    if (f.oldPath) entry.oldPath = f.oldPath;
    changes.push(entry);
  }
  return changes;
}

async function buildChangeRequestWalkthrough(
  source: Extract<ReviewWalkthroughSource, { kind: "change_request" }>,
  workspaceGitService: Pick<WorkspaceGitService, "resolveForgeForHost">,
  refresh: boolean,
): Promise<ReviewWalkthroughGraph> {
  const resolution = await workspaceGitService.resolveForgeForHost(source.forgeHost);
  if (
    !resolution?.service.listChangeRequestFiles ||
    !resolution.service.getChangeRequestFileDiffs
  ) {
    throw new Error(`Walkthrough analysis is not available for ${source.forgeHost}.`);
  }

  const ref = {
    forgeHost: normalizeHost(source.forgeHost),
    owner: source.owner,
    name: source.name,
    number: source.number,
  };
  const listed = await resolution.service.listChangeRequestFiles(ref);
  const { baseSha, headSha } = listed.snapshot;
  const cacheKey = `cr:${ref.forgeHost}:${ref.owner}/${ref.name}#${ref.number}:${baseSha}..${headSha}`;
  if (!refresh) {
    const cached = walkthroughCache.get(cacheKey);
    if (cached) return cached;
  }

  const truncated = listed.files.length > MAX_ANALYZED_FILES;
  const warnings = truncated
    ? [
        `Showing walkthrough for the first ${MAX_ANALYZED_FILES} of ${listed.files.length} changed files.`,
      ]
    : [];
  const files = listed.files.slice(0, MAX_ANALYZED_FILES);

  const diffByPath = new Map<string, WalkthroughDiffInput>();
  for (let i = 0; i < files.length; i += DIFF_BATCH) {
    const chunk = files.slice(i, i + DIFF_BATCH).map((f) => f.path);
    const res = await resolution.service.getChangeRequestFileDiffs({
      ...ref,
      headSha,
      paths: chunk,
    });
    for (const d of res.diffs) {
      if (d.file) diffByPath.set(d.path, d.file);
    }
  }

  const blobTargets = buildBlobTargets(files, baseSha, headSha);
  const blobs = await fetchGitHubBlobs(ref.forgeHost, ref.owner, ref.name, blobTargets);
  const changes = assembleChangeRequestFileInputs(files, diffByPath, blobs, baseSha, headSha);

  const graph = buildReviewWalkthroughGraph(`${ref.owner}/${ref.name} #${ref.number}`, changes, {
    truncated,
    warnings,
  });
  walkthroughCache.set(cacheKey, graph);
  return graph;
}

export async function getReviewWalkthrough(
  source: ReviewWalkthroughSource,
  deps: {
    workspaceGitService: Pick<WorkspaceGitService, "resolveForgeForHost">;
    logger: pino.Logger;
  },
  options?: { refresh?: boolean },
): Promise<ReviewWalkthroughGraph> {
  const refresh = Boolean(options?.refresh);
  if (source.kind === "checkout") {
    return buildCheckoutWalkthrough(source, refresh);
  }
  return buildChangeRequestWalkthrough(source, deps.workspaceGitService, refresh);
}

import { readFile } from "node:fs/promises";
import { parseGitHubRemoteIdentity, parseGitRemoteLocation } from "@pimi/protocol/git-remote";
import { runGitCommand } from "../../utils/run-git-command.js";
import { resolveSshHostname } from "../../utils/ssh-hostname.js";
import { normalizeGitHubHost } from "./github-credentials.js";
import {
  getDefaultGitHubHttpClient,
  GitHubHttpError,
  GitHubMissingTokenError,
  type GitHubHttpClient,
} from "./github-http-client.js";

const GIT_READ_TIMEOUT_MS = 5_000;

export interface NativeGitHubRunOptions {
  cwd: string;
  envOverlay?: Record<string, string | undefined>;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface NativeGitHubRunResult {
  stdout: string;
  stderr: string;
}

class NativeRunnerCommandError extends Error {
  readonly exitCode: number;
  readonly stdout: string;
  readonly stderr: string;

  constructor(params: { message: string; exitCode?: number; stdout?: string; stderr?: string }) {
    super(params.message);
    this.name = "NativeRunnerCommandError";
    this.exitCode = params.exitCode ?? 1;
    this.stdout = params.stdout ?? "";
    this.stderr = params.stderr ?? params.message;
  }
}

interface RepoTarget {
  host: string;
  owner: string;
  name: string;
}

function parseRepoFlag(repoValue: string, fallbackHost: string): RepoTarget | null {
  const parts = repoValue
    .trim()
    .replace(/^https?:\/\//, "")
    .split("/")
    .filter(Boolean);
  if (parts.length === 2) {
    return { host: normalizeGitHubHost(fallbackHost), owner: parts[0], name: parts[1] };
  }
  if (parts.length >= 3) {
    return {
      host: normalizeGitHubHost(parts[0]),
      owner: parts[1],
      name: parts[2].replace(/\.git$/i, ""),
    };
  }
  return null;
}

async function resolveRepoFromCwd(cwd: string, hostHint?: string): Promise<RepoTarget | null> {
  try {
    const result = await runGitCommand(["config", "--get", "remote.origin.url"], {
      cwd,
      timeout: GIT_READ_TIMEOUT_MS,
    });
    const remoteUrl = result.stdout.trim();
    if (!remoteUrl) return null;
    const parsed = parseGitRemoteLocation(remoteUrl);
    if (!parsed) return null;
    const identity = parseGitHubRemoteIdentity(parsed.path);
    if (!identity) return null;
    let host = parsed.host;
    if (!host.includes(".")) {
      const resolved = await resolveSshHostname(host).catch(() => null);
      if (resolved) host = resolved;
    }
    return {
      host: normalizeGitHubHost(hostHint ?? host),
      owner: identity.owner,
      name: identity.name,
    };
  } catch {
    return null;
  }
}

async function resolveCurrentBranchFromCwd(cwd: string): Promise<string | null> {
  try {
    const result = await runGitCommand(["rev-parse", "--abbrev-ref", "HEAD"], {
      cwd,
      timeout: GIT_READ_TIMEOUT_MS,
    });
    const branch = result.stdout.trim();
    return branch && branch !== "HEAD" ? branch : null;
  } catch {
    return null;
  }
}

function extractOwnerFromRestPath(path: string): string | null {
  const match = /^\/?repos\/([^/]+)\/[^/]+/i.exec(path.trim());
  return match?.[1] ?? null;
}

function extractOwnerFromGraphql(query: string, variables: Record<string, unknown>): string | null {
  if (typeof variables.owner === "string" && variables.owner.trim()) {
    return variables.owner.trim();
  }
  const match = /repository\(\s*owner:\s*"([^"]+)"/.exec(query);
  return match?.[1] ?? null;
}

function parseTypedFieldValue(raw: string): unknown {
  if (raw === "true") return true;
  if (raw === "false") return false;
  if (raw === "null") return null;
  if (/^-?\d+$/.test(raw)) {
    const parsed = Number(raw);
    if (Number.isSafeInteger(parsed)) return parsed;
  }
  return raw;
}

function toCommandError(error: unknown): NativeRunnerCommandError {
  if (error instanceof NativeRunnerCommandError) return error;
  if (error instanceof GitHubMissingTokenError) {
    return new NativeRunnerCommandError({
      message: error.message,
      stderr: `HTTP 401: not logged in. ${error.message}`,
    });
  }
  if (error instanceof GitHubHttpError) {
    const prefix = `HTTP ${error.status}`;
    return new NativeRunnerCommandError({
      message: `${prefix}: ${error.message}`,
      stdout: error.rawBody,
      stderr: `${prefix}: ${error.message}`,
    });
  }
  const msg = error instanceof Error ? error.message : String(error);
  return new NativeRunnerCommandError({ message: msg, stderr: msg });
}

function takeFlagValue(args: string[], index: number): { value: string; nextIndex: number } {
  const current = args[index];
  const eq = current.indexOf("=");
  if (eq !== -1) {
    return { value: current.slice(eq + 1), nextIndex: index };
  }
  return { value: args[index + 1] ?? "", nextIndex: index + 1 };
}

function normalizeRollupNodes(
  rollup: {
    contexts?: {
      nodes?: Array<Record<string, unknown> | null>;
    } | null;
  } | null,
): Array<Record<string, unknown>> {
  const nodes = rollup?.contexts?.nodes ?? [];
  return nodes.filter((node): node is Record<string, unknown> => node !== null);
}

const PR_VIEW_ROLLUP_FRAGMENT = `
  commits(last: 1) {
    nodes {
      commit {
        statusCheckRollup {
          contexts(first: 100) {
            nodes {
              __typename
              ... on CheckRun {
                databaseId
                name
                status
                conclusion
                detailsUrl
                workflowName: checkSuite { workflowRun { workflow { name } } }
              }
              ... on StatusContext {
                context
                state
                targetUrl
              }
            }
          }
        }
      }
    }
  }
`;

function buildPrNodeSelection(includeChecks: boolean): string {
  return `
    number
    url
    title
    body
    state
    isDraft
    baseRefName
    headRefName
    headRefOid
    updatedAt
    mergedAt
    reviewDecision
    mergeable
    author { login }
    headRepositoryOwner { login }
    labels(first: 20) { nodes { name } }
    ${includeChecks ? PR_VIEW_ROLLUP_FRAGMENT : ""}
  `;
}

interface RawGraphqlPrNode {
  number: number;
  url: string;
  title: string;
  body?: string | null;
  state: string;
  isDraft?: boolean;
  baseRefName?: string | null;
  headRefName?: string | null;
  headRefOid?: string | null;
  updatedAt?: string | null;
  mergedAt?: string | null;
  reviewDecision?: string | null;
  mergeable?: string | null;
  author?: { login?: string | null } | null;
  headRepositoryOwner?: { login?: string | null } | null;
  labels?: { nodes?: Array<{ name?: string | null } | null> } | null;
  commits?: {
    nodes?: Array<{
      commit?: {
        statusCheckRollup?: {
          contexts?: { nodes?: Array<Record<string, unknown> | null> } | null;
        } | null;
      } | null;
    } | null>;
  } | null;
}

function formatStatusCheckNode(ctx: Record<string, unknown>): Record<string, unknown> {
  if (ctx.__typename !== "CheckRun") return ctx;
  const workflowSuite = ctx.workflowName as
    | { workflowRun?: { workflow?: { name?: string | null } | null } | null }
    | null
    | undefined;
  return {
    __typename: "CheckRun",
    databaseId: ctx.databaseId ?? null,
    name: ctx.name ?? "",
    workflowName: workflowSuite?.workflowRun?.workflow?.name ?? null,
    status: ctx.status ?? null,
    conclusion: ctx.conclusion ?? null,
    detailsUrl: ctx.detailsUrl ?? null,
  };
}

function toLoginRef(actor?: { login?: string | null } | null): { login: string } | null {
  return actor?.login ? { login: actor.login } : null;
}

function toLabelRefs(
  labels?: { nodes?: Array<{ name?: string | null } | null> } | null,
): Array<{ name: string }> {
  return (labels?.nodes ?? [])
    .filter((label): label is { name: string } => Boolean(label?.name))
    .map((label) => ({ name: label.name }));
}

function formatGraphqlPrForCliSchema(node: RawGraphqlPrNode, includeChecks: boolean) {
  const base = {
    number: node.number,
    url: node.url,
    title: node.title,
    body: node.body ?? "",
    state: node.state,
    isDraft: Boolean(node.isDraft),
    baseRefName: node.baseRefName ?? "",
    headRefName: node.headRefName ?? "",
    headRefOid: node.headRefOid ?? "",
    updatedAt: node.updatedAt ?? "",
    mergedAt: node.mergedAt ?? null,
    reviewDecision: node.reviewDecision ?? null,
    mergeable: node.mergeable ?? null,
    author: toLoginRef(node.author),
    headRepositoryOwner: toLoginRef(node.headRepositoryOwner),
    labels: toLabelRefs(node.labels),
  };
  if (!includeChecks) return base;
  const rollup = node.commits?.nodes?.[0]?.commit?.statusCheckRollup ?? null;
  return {
    ...base,
    statusCheckRollup: normalizeRollupNodes(rollup).map(formatStatusCheckNode),
  };
}

interface ParsedApiArgs {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | null;
  host: string;
  endpoint: string | null;
  inputFile: string | null;
  stringFields: Record<string, string>;
  typedFields: Record<string, unknown>;
}

function matchesFlag(arg: string, longName: string, shortName?: string): boolean {
  return arg === longName || arg === shortName || arg.startsWith(`${longName}=`);
}

function assignKeyValue(
  target: Record<string, unknown>,
  kv: string,
  parseValue: (raw: string) => unknown,
): void {
  const eq = kv.indexOf("=");
  if (eq !== -1) target[kv.slice(0, eq)] = parseValue(kv.slice(eq + 1));
}

function parseApiArgs(args: string[], defaultHost: string): ParsedApiArgs {
  const result: ParsedApiArgs = {
    method: null,
    host: defaultHost,
    endpoint: null,
    inputFile: null,
    stringFields: {},
    typedFields: {},
  };

  for (let i = 1; i < args.length; i += 1) {
    const arg = args[i];
    if (matchesFlag(arg, "--method", "-X")) {
      const { value, nextIndex } = takeFlagValue(args, i);
      result.method = value.toUpperCase() as ParsedApiArgs["method"];
      i = nextIndex;
    } else if (matchesFlag(arg, "--hostname")) {
      const { value, nextIndex } = takeFlagValue(args, i);
      result.host = normalizeGitHubHost(value);
      i = nextIndex;
    } else if (matchesFlag(arg, "--input")) {
      const { value, nextIndex } = takeFlagValue(args, i);
      result.inputFile = value;
      i = nextIndex;
    } else if (arg === "-f" || arg === "--raw-field") {
      assignKeyValue(result.stringFields, args[++i] ?? "", (raw) => raw);
    } else if (arg === "-F" || arg === "--field") {
      assignKeyValue(result.typedFields, args[++i] ?? "", parseTypedFieldValue);
    } else if (arg === "-H" || arg === "--header") {
      i += 1;
    } else if (!arg.startsWith("-") && !result.endpoint) {
      result.endpoint = arg;
    }
  }

  return result;
}

async function executeGraphqlApi(
  client: GitHubHttpClient,
  parsedArgs: ParsedApiArgs,
  options: NativeGitHubRunOptions,
): Promise<NativeGitHubRunResult> {
  let query = parsedArgs.stringFields.query ?? "";
  let variables: Record<string, unknown> = {};
  if (parsedArgs.inputFile) {
    const raw = JSON.parse(await readFile(parsedArgs.inputFile, "utf8")) as {
      query?: string;
      variables?: Record<string, unknown>;
    };
    query = raw.query ?? query;
    variables = { ...raw.variables };
  }
  for (const [k, v] of Object.entries(parsedArgs.stringFields)) {
    if (k !== "query") variables[k] = v;
  }
  for (const [k, v] of Object.entries(parsedArgs.typedFields)) {
    if (k !== "query") variables[k] = v;
  }
  const owner = extractOwnerFromGraphql(query, variables);
  const parsed = await client.graphql(query, variables, {
    host: parsedArgs.host,
    owner,
    signal: options.signal,
    timeoutMs: options.timeoutMs,
    allowPartialErrors: true,
  });
  const stdout = JSON.stringify(parsed);
  if (Array.isArray(parsed.errors) && parsed.errors.length > 0) {
    const stderr = parsed.errors
      .map((e) => e.message?.trim())
      .filter(Boolean)
      .join("\n");
    throw new NativeRunnerCommandError({
      message: stderr || "GraphQL error",
      stdout,
      stderr: stderr || "GraphQL error",
    });
  }
  return { stdout, stderr: "" };
}

async function executeRestApi(
  client: GitHubHttpClient,
  endpoint: string,
  parsedArgs: ParsedApiArgs,
  options: NativeGitHubRunOptions,
): Promise<NativeGitHubRunResult> {
  const allFields: Record<string, unknown> = {
    ...parsedArgs.stringFields,
    ...parsedArgs.typedFields,
  };
  const parsedBody: unknown = parsedArgs.inputFile
    ? JSON.parse(await readFile(parsedArgs.inputFile, "utf8"))
    : undefined;
  const hasFields = Object.keys(allFields).length > 0;
  const resolvedMethod =
    parsedArgs.method ?? (parsedBody !== undefined || hasFields ? "POST" : "GET");
  const owner = extractOwnerFromRestPath(endpoint);

  if (resolvedMethod === "GET") {
    const queryParams: Record<string, string | number | boolean> = {};
    for (const [k, v] of Object.entries(allFields)) {
      if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") {
        queryParams[k] = v;
      }
    }
    const { text } = await client.restRaw(endpoint, {
      method: "GET",
      host: parsedArgs.host,
      owner,
      query: queryParams,
      signal: options.signal,
      timeoutMs: options.timeoutMs,
    });
    return { stdout: text, stderr: "" };
  }

  let body: unknown;
  if (parsedBody !== undefined) body = parsedBody;
  else if (hasFields) body = allFields;
  const { text } = await client.restRaw(endpoint, {
    method: resolvedMethod,
    host: parsedArgs.host,
    owner,
    body,
    signal: options.signal,
    timeoutMs: options.timeoutMs,
  });
  return { stdout: text, stderr: "" };
}

async function handleApiCommand(
  client: GitHubHttpClient,
  args: string[],
  defaultHost: string,
  options: NativeGitHubRunOptions,
): Promise<NativeGitHubRunResult> {
  const parsedArgs = parseApiArgs(args, defaultHost);
  if (!parsedArgs.endpoint) {
    throw new NativeRunnerCommandError({ message: "Missing GitHub API endpoint" });
  }
  if (parsedArgs.endpoint === "graphql") {
    return executeGraphqlApi(client, parsedArgs, options);
  }
  return executeRestApi(client, parsedArgs.endpoint, parsedArgs, options);
}

function parsePrViewArgs(args: string[]): {
  repoFlag: string | null;
  jsonFields: string;
  prNumber: number | null;
} {
  let repoFlag: string | null = null;
  let jsonFields = "";
  let prNumber: number | null = null;

  for (let i = 2; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === "--repo" || arg === "-R" || arg.startsWith("--repo=")) {
      const { value, nextIndex } = takeFlagValue(args, i);
      repoFlag = value;
      i = nextIndex;
    } else if (arg === "--json" || arg.startsWith("--json=")) {
      const { value, nextIndex } = takeFlagValue(args, i);
      jsonFields = value;
      i = nextIndex;
    } else if (!arg.startsWith("-") && /^\d+$/.test(arg)) {
      prNumber = Number(arg);
    }
  }
  return { repoFlag, jsonFields, prNumber };
}

async function handlePrViewCommand(
  client: GitHubHttpClient,
  args: string[],
  defaultHost: string,
  options: NativeGitHubRunOptions,
): Promise<NativeGitHubRunResult> {
  const { repoFlag, jsonFields, prNumber } = parsePrViewArgs(args);
  const repo = repoFlag
    ? parseRepoFlag(repoFlag, defaultHost)
    : await resolveRepoFromCwd(options.cwd, defaultHost);
  if (!repo) {
    throw new NativeRunnerCommandError({ message: "no pull requests found for branch" });
  }
  const includeChecks = jsonFields.includes("statusCheckRollup");

  if (prNumber !== null) {
    const query = `query($owner: String!, $name: String!, $number: Int!) {
      repository(owner: $owner, name: $name) {
        pullRequest(number: $number) { ${buildPrNodeSelection(includeChecks)} }
      }
    }`;
    const res = await client.graphql<{ repository?: { pullRequest?: RawGraphqlPrNode | null } }>(
      query,
      { owner: repo.owner, name: repo.name, number: prNumber },
      { host: repo.host, owner: repo.owner, signal: options.signal, timeoutMs: options.timeoutMs },
    );
    const pr = res.data?.repository?.pullRequest;
    if (!pr) {
      throw new NativeRunnerCommandError({
        message: `Could not resolve to a PullRequest with the number of ${prNumber}`,
        stderr: `Could not resolve to a PullRequest with the number of ${prNumber}`,
      });
    }
    return { stdout: JSON.stringify(formatGraphqlPrForCliSchema(pr, includeChecks)), stderr: "" };
  }

  const branch = await resolveCurrentBranchFromCwd(options.cwd);
  if (!branch) {
    throw new NativeRunnerCommandError({
      message: "no pull requests found for branch",
      stderr: "no pull requests found for branch",
    });
  }
  const query = `query($owner: String!, $name: String!, $headRefName: String!) {
    repository(owner: $owner, name: $name) {
      pullRequests(headRefName: $headRefName, first: 5, orderBy: { field: CREATED_AT, direction: DESC }) {
        nodes { ${buildPrNodeSelection(includeChecks)} }
      }
    }
  }`;
  const res = await client.graphql<{
    repository?: { pullRequests?: { nodes?: RawGraphqlPrNode[] } };
  }>(
    query,
    { owner: repo.owner, name: repo.name, headRefName: branch },
    { host: repo.host, owner: repo.owner, signal: options.signal, timeoutMs: options.timeoutMs },
  );
  const nodes = res.data?.repository?.pullRequests?.nodes ?? [];
  const chosen = nodes.find((n) => n.state === "OPEN") ?? nodes[0];
  if (!chosen) {
    throw new NativeRunnerCommandError({
      message: `no pull requests found for branch "${branch}"`,
      stderr: `no pull requests found for branch "${branch}"`,
    });
  }
  return {
    stdout: JSON.stringify(formatGraphqlPrForCliSchema(chosen, includeChecks)),
    stderr: "",
  };
}

const PR_SEARCH_STATE_QUALIFIERS: Record<string, string> = {
  open: "is:open",
  closed: "is:closed",
  merged: "is:merged",
};

const PR_GRAPHQL_STATE_FILTERS: Record<string, string> = {
  all: "[OPEN, CLOSED, MERGED]",
  closed: "[CLOSED]",
  merged: "[MERGED]",
};

interface ParsedPrListArgs {
  repoFlag: string | null;
  state: string;
  head: string | null;
  search: string | null;
  limit: number;
  jsonFields: string;
}

function parsePrListArgs(args: string[]): ParsedPrListArgs {
  const parsed: ParsedPrListArgs = {
    repoFlag: null,
    state: "open",
    head: null,
    search: null,
    limit: 30,
    jsonFields: "",
  };

  for (let i = 2; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === "--repo" || arg === "-R" || arg.startsWith("--repo=")) {
      const { value, nextIndex } = takeFlagValue(args, i);
      parsed.repoFlag = value;
      i = nextIndex;
    } else if (arg === "--state" || arg.startsWith("--state=")) {
      const { value, nextIndex } = takeFlagValue(args, i);
      parsed.state = value.toLowerCase();
      i = nextIndex;
    } else if (arg === "--head" || arg.startsWith("--head=")) {
      const { value, nextIndex } = takeFlagValue(args, i);
      parsed.head = value;
      i = nextIndex;
    } else if (arg === "--search" || arg.startsWith("--search=")) {
      const { value, nextIndex } = takeFlagValue(args, i);
      parsed.search = value;
      i = nextIndex;
    } else if (arg === "--limit" || arg === "-L" || arg.startsWith("--limit=")) {
      const { value, nextIndex } = takeFlagValue(args, i);
      const n = Number(value);
      if (Number.isFinite(n) && n > 0) parsed.limit = Math.min(100, Math.floor(n));
      i = nextIndex;
    } else if (arg === "--json" || arg.startsWith("--json=")) {
      const { value, nextIndex } = takeFlagValue(args, i);
      parsed.jsonFields = value;
      i = nextIndex;
    }
  }
  return parsed;
}

async function searchPullRequestsRest(
  client: GitHubHttpClient,
  repo: RepoTarget,
  state: string,
  search: string,
  limit: number,
  options: NativeGitHubRunOptions,
): Promise<NativeGitHubRunResult> {
  const stateQualifier = PR_SEARCH_STATE_QUALIFIERS[state] ?? "";
  const q = [`is:pr`, `repo:${repo.owner}/${repo.name}`, stateQualifier, search.trim()]
    .filter(Boolean)
    .join(" ");
  const res = await client.restJson<{
    items?: Array<{
      number: number;
      title: string;
      html_url: string;
      state: string;
      draft?: boolean;
      body?: string | null;
      labels?: Array<{ name?: string }>;
      updated_at?: string;
      user?: { login?: string } | null;
      pull_request?: { merged_at?: string | null };
    }>;
  }>("search/issues", {
    host: repo.host,
    owner: repo.owner,
    query: { q, sort: "updated", order: "desc", per_page: limit },
    signal: options.signal,
    timeoutMs: options.timeoutMs,
  });
  const items = (res.items ?? []).map((item) => ({
    number: item.number,
    title: item.title,
    url: item.html_url,
    state: item.pull_request?.merged_at ? "MERGED" : item.state.toUpperCase(),
    isDraft: Boolean(item.draft),
    body: item.body ?? "",
    baseRefName: "",
    headRefName: "",
    headRefOid: "",
    author: item.user?.login ? { login: item.user.login } : null,
    labels: (item.labels ?? [])
      .filter((l): l is { name: string } => Boolean(l.name))
      .map((l) => ({ name: l.name })),
    updatedAt: item.updated_at ?? "",
  }));
  return { stdout: JSON.stringify(items), stderr: "" };
}

async function handlePrListCommand(
  client: GitHubHttpClient,
  args: string[],
  defaultHost: string,
  options: NativeGitHubRunOptions,
): Promise<NativeGitHubRunResult> {
  const parsed = parsePrListArgs(args);
  const repo = parsed.repoFlag
    ? parseRepoFlag(parsed.repoFlag, defaultHost)
    : await resolveRepoFromCwd(options.cwd, defaultHost);
  if (!repo) return { stdout: "[]", stderr: "" };

  if (parsed.search !== null && parsed.search.trim().length > 0) {
    return searchPullRequestsRest(client, repo, parsed.state, parsed.search, parsed.limit, options);
  }

  const includeChecks = parsed.jsonFields.includes("statusCheckRollup");
  const statesFilter = PR_GRAPHQL_STATE_FILTERS[parsed.state] ?? "[OPEN]";
  const headArg = parsed.head ? `, headRefName: $headRefName` : "";
  const headVarDecl = parsed.head ? `, $headRefName: String!` : "";
  const query = `query($owner: String!, $name: String!, $limit: Int!${headVarDecl}) {
    repository(owner: $owner, name: $name) {
      pullRequests(states: ${statesFilter}${headArg}, first: $limit, orderBy: { field: UPDATED_AT, direction: DESC }) {
        nodes { ${buildPrNodeSelection(includeChecks)} }
      }
    }
  }`;
  const variables: Record<string, unknown> = {
    owner: repo.owner,
    name: repo.name,
    limit: parsed.limit,
    ...(parsed.head ? { headRefName: parsed.head } : {}),
  };
  const res = await client.graphql<{
    repository?: { pullRequests?: { nodes?: RawGraphqlPrNode[] } };
  }>(query, variables, {
    host: repo.host,
    owner: repo.owner,
    signal: options.signal,
    timeoutMs: options.timeoutMs,
  });
  const nodes = res.data?.repository?.pullRequests?.nodes ?? [];
  return {
    stdout: JSON.stringify(nodes.map((node) => formatGraphqlPrForCliSchema(node, includeChecks))),
    stderr: "",
  };
}

async function handleIssueListCommand(
  client: GitHubHttpClient,
  args: string[],
  defaultHost: string,
  options: NativeGitHubRunOptions,
): Promise<NativeGitHubRunResult> {
  let search = "";
  let limit = 30;
  for (let i = 2; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === "--search" || arg.startsWith("--search=")) {
      const { value, nextIndex } = takeFlagValue(args, i);
      search = value;
      i = nextIndex;
    } else if (arg === "--limit" || arg === "-L" || arg.startsWith("--limit=")) {
      const { value, nextIndex } = takeFlagValue(args, i);
      const parsed = Number(value);
      if (Number.isFinite(parsed) && parsed > 0) limit = Math.min(100, Math.floor(parsed));
      i = nextIndex;
    }
  }
  const repo = await resolveRepoFromCwd(options.cwd, defaultHost);
  if (!repo) return { stdout: "[]", stderr: "" };

  const q = [`is:issue`, `repo:${repo.owner}/${repo.name}`, search.trim()]
    .filter(Boolean)
    .join(" ");
  const res = await client.restJson<{
    items?: Array<{
      number: number;
      title: string;
      html_url: string;
      state: string;
      body?: string | null;
      labels?: Array<{ name?: string }>;
      updated_at?: string;
    }>;
  }>("search/issues", {
    host: repo.host,
    owner: repo.owner,
    query: { q, sort: "updated", order: "desc", per_page: limit },
    signal: options.signal,
    timeoutMs: options.timeoutMs,
  });
  const items = (res.items ?? []).map((item) => ({
    number: item.number,
    title: item.title,
    url: item.html_url,
    state: item.state.toUpperCase(),
    body: item.body ?? "",
    labels: (item.labels ?? [])
      .filter((l): l is { name: string } => Boolean(l.name))
      .map((l) => ({ name: l.name })),
    updatedAt: item.updated_at ?? "",
  }));
  return { stdout: JSON.stringify(items), stderr: "" };
}

async function handlePrMergeCommand(
  client: GitHubHttpClient,
  args: string[],
  defaultHost: string,
  options: NativeGitHubRunOptions,
): Promise<NativeGitHubRunResult> {
  let prNumber: number | null = null;
  let mergeMethod: "merge" | "squash" | "rebase" = "merge";
  let enableAuto = false;
  let disableAuto = false;

  for (let i = 2; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === "--squash") mergeMethod = "squash";
    else if (arg === "--rebase") mergeMethod = "rebase";
    else if (arg === "--merge") mergeMethod = "merge";
    else if (arg === "--auto") enableAuto = true;
    else if (arg === "--disable-auto") disableAuto = true;
    else if (!arg.startsWith("-") && /^\d+$/.test(arg)) prNumber = Number(arg);
  }

  const repo = await resolveRepoFromCwd(options.cwd, defaultHost);
  if (!repo || prNumber === null) {
    throw new NativeRunnerCommandError({ message: "Unable to resolve pull request for merge" });
  }

  if (enableAuto || disableAuto) {
    const idRes = await client.graphql<{ repository?: { pullRequest?: { id?: string } | null } }>(
      `query($owner: String!, $name: String!, $number: Int!) {
        repository(owner: $owner, name: $name) { pullRequest(number: $number) { id } }
      }`,
      { owner: repo.owner, name: repo.name, number: prNumber },
      { host: repo.host, owner: repo.owner, signal: options.signal, timeoutMs: options.timeoutMs },
    );
    const pullRequestId = idRes.data?.repository?.pullRequest?.id;
    if (!pullRequestId) {
      throw new NativeRunnerCommandError({ message: `Pull request #${prNumber} not found` });
    }
    if (disableAuto) {
      await client.graphql(
        `mutation($pullRequestId: ID!) {
          disablePullRequestAutoMerge(input: { pullRequestId: $pullRequestId }) {
            pullRequest { id }
          }
        }`,
        { pullRequestId },
        {
          host: repo.host,
          owner: repo.owner,
          signal: options.signal,
          timeoutMs: options.timeoutMs,
        },
      );
      return { stdout: "", stderr: "" };
    }
    await client.graphql(
      `mutation($pullRequestId: ID!, $mergeMethod: PullRequestMergeMethod!) {
        enablePullRequestAutoMerge(input: { pullRequestId: $pullRequestId, mergeMethod: $mergeMethod }) {
          pullRequest { id }
        }
      }`,
      { pullRequestId, mergeMethod: mergeMethod.toUpperCase() },
      { host: repo.host, owner: repo.owner, signal: options.signal, timeoutMs: options.timeoutMs },
    );
    return { stdout: "", stderr: "" };
  }

  await client.restJson(`repos/${repo.owner}/${repo.name}/pulls/${prNumber}/merge`, {
    method: "PUT",
    host: repo.host,
    owner: repo.owner,
    body: { merge_method: mergeMethod },
    signal: options.signal,
    timeoutMs: options.timeoutMs,
  });
  return { stdout: "", stderr: "" };
}

async function handleRepoCommand(
  client: GitHubHttpClient,
  args: string[],
  defaultHost: string,
  options: NativeGitHubRunOptions,
): Promise<NativeGitHubRunResult> {
  const subcommand = args[1];
  if (subcommand === "view") {
    const repo = await resolveRepoFromCwd(options.cwd, defaultHost);
    if (!repo) {
      throw new NativeRunnerCommandError({ message: "Not a GitHub repository" });
    }
    const data = await client.restJson<{
      owner?: { login?: string } | null;
      name?: string;
      parent?: { owner?: { login?: string } | null; name?: string } | null;
    }>(`repos/${repo.owner}/${repo.name}`, {
      host: repo.host,
      owner: repo.owner,
      signal: options.signal,
      timeoutMs: options.timeoutMs,
    });
    return {
      stdout: JSON.stringify({
        owner: data.owner?.login ? { login: data.owner.login } : null,
        name: data.name ?? repo.name,
        parent: data.parent
          ? {
              owner: data.parent.owner?.login ? { login: data.parent.owner.login } : null,
              name: data.parent.name,
            }
          : null,
      }),
      stderr: "",
    };
  }
  if (subcommand === "list") {
    let limit = 30;
    for (let i = 2; i < args.length; i += 1) {
      if (args[i] === "--limit" || args[i] === "-L" || args[i].startsWith("--limit=")) {
        const { value, nextIndex } = takeFlagValue(args, i);
        const parsed = Number(value);
        if (Number.isFinite(parsed) && parsed > 0) limit = Math.min(100, Math.floor(parsed));
        i = nextIndex;
      }
    }
    const repos = await client.restJson<
      Array<{
        id: number;
        node_id?: string;
        name: string;
        full_name: string;
        description?: string | null;
        private?: boolean;
        updated_at?: string;
        ssh_url?: string;
        html_url?: string;
      }>
    >("user/repos", {
      host: defaultHost,
      query: { sort: "updated", direction: "desc", per_page: limit },
      signal: options.signal,
      timeoutMs: options.timeoutMs,
    });
    return {
      stdout: JSON.stringify(
        repos.map((r) => ({
          id: r.node_id ?? String(r.id),
          name: r.name,
          nameWithOwner: r.full_name,
          description: r.description ?? null,
          isPrivate: Boolean(r.private),
          updatedAt: r.updated_at ?? "",
          sshUrl: r.ssh_url ?? "",
          url: r.html_url ?? "",
        })),
      ),
      stderr: "",
    };
  }
  throw new NativeRunnerCommandError({
    message: `Unsupported repo subcommand: ${subcommand ?? ""}`,
  });
}

async function handleSearchReposCommand(
  client: GitHubHttpClient,
  args: string[],
  defaultHost: string,
  options: NativeGitHubRunOptions,
): Promise<NativeGitHubRunResult> {
  let limit = 30;
  let queryText = "";
  for (let i = 2; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === "--limit" || arg === "-L" || arg.startsWith("--limit=")) {
      const { value, nextIndex } = takeFlagValue(args, i);
      const parsed = Number(value);
      if (Number.isFinite(parsed) && parsed > 0) limit = Math.min(100, Math.floor(parsed));
      i = nextIndex;
    } else if (arg === "--json" || arg === "--sort" || arg === "--order") {
      i += 1;
    } else if (!arg.startsWith("-") && !queryText) {
      queryText = arg;
    }
  }
  const data = await client.restJson<{
    items?: Array<{
      id: number;
      node_id?: string;
      name: string;
      full_name: string;
      description?: string | null;
      private?: boolean;
      updated_at?: string;
      html_url?: string;
    }>;
  }>("search/repositories", {
    host: defaultHost,
    query: { q: queryText, sort: "updated", order: "desc", per_page: limit },
    signal: options.signal,
    timeoutMs: options.timeoutMs,
  });
  return {
    stdout: JSON.stringify(
      (data.items ?? []).map((r) => ({
        id: r.node_id ?? String(r.id),
        name: r.name,
        fullName: r.full_name,
        description: r.description ?? null,
        isPrivate: Boolean(r.private),
        updatedAt: r.updated_at ?? "",
        url: r.html_url ?? "",
      })),
    ),
    stderr: "",
  };
}

async function handleAuthStatusCommand(
  client: GitHubHttpClient,
  args: string[],
  defaultHost: string,
  options: NativeGitHubRunOptions,
): Promise<NativeGitHubRunResult> {
  let host = defaultHost;
  for (let i = 2; i < args.length; i += 1) {
    if (args[i] === "--hostname" || args[i].startsWith("--hostname=")) {
      host = normalizeGitHubHost(takeFlagValue(args, i).value);
    }
  }
  await client.restRaw("user", {
    host,
    timeoutMs: options.timeoutMs ?? 10_000,
    signal: options.signal,
  });
  return { stdout: `Logged in to ${host}`, stderr: "" };
}

async function dispatchNativeGitHubCommand(
  client: GitHubHttpClient,
  args: string[],
  hostFromEnv: string,
  options: NativeGitHubRunOptions,
): Promise<NativeGitHubRunResult> {
  const key = `${args[0] ?? ""} ${args[1] ?? ""}`.trim();
  if (key === "auth status") {
    return handleAuthStatusCommand(client, args, hostFromEnv, options);
  }
  if (key === "config get" && args[2] === "git_protocol") {
    await client.getCredentialStore().ensureLoaded();
    return { stdout: client.getCredentialStore().getCloneProtocol(), stderr: "" };
  }
  if (args[0] === "api") {
    return handleApiCommand(client, args, hostFromEnv, options);
  }
  if (key === "pr view") {
    return handlePrViewCommand(client, args, hostFromEnv, options);
  }
  if (key === "pr list") {
    return handlePrListCommand(client, args, hostFromEnv, options);
  }
  if (key === "pr merge") {
    return handlePrMergeCommand(client, args, hostFromEnv, options);
  }
  if (key === "issue list") {
    return handleIssueListCommand(client, args, hostFromEnv, options);
  }
  if (args[0] === "repo") {
    return handleRepoCommand(client, args, hostFromEnv, options);
  }
  if (key === "search repos") {
    return handleSearchReposCommand(client, args, hostFromEnv, options);
  }
  throw new NativeRunnerCommandError({
    message: `Unsupported native GitHub operation: ${key}`,
  });
}

/**
 * Native first-class GitHub HTTP runner. Executes every GitHub REST/GraphQL operation directly via
 * Node's built-in `fetch` + `GitHubCredentialStore` with ZERO `gh` CLI subprocesses.
 */
export function createNativeGitHubRunner(client: GitHubHttpClient = getDefaultGitHubHttpClient()) {
  return async function runNativeGitHub(
    args: string[],
    options: NativeGitHubRunOptions,
  ): Promise<NativeGitHubRunResult> {
    const hostFromEnv = normalizeGitHubHost(options.envOverlay?.GH_HOST);
    try {
      return await dispatchNativeGitHubCommand(client, args, hostFromEnv, options);
    } catch (error) {
      throw toCommandError(error);
    }
  };
}

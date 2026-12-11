import path from "node:path";
import type {
  ReviewWalkthroughGraph,
  WalkthroughCycle,
  WalkthroughEdge,
  WalkthroughEdgeKind,
  WalkthroughFileEdge,
  WalkthroughFileNode,
  WalkthroughStep,
  WalkthroughStepCategory,
  WalkthroughSymbolNode,
} from "@pimi/protocol/review-walkthrough";
import { diffFileSymbols, type SymbolDiffEntry } from "./contract-diff.js";
import { analyzeWithLezerCst } from "./lezer-analyzer.js";
import { analyzeTypeScriptFile, isTypeScriptAnalyzable } from "./ts-analyzer.js";
import type { ExtractedFile, ExtractedImport, ExtractedSymbol, FileChangeInput } from "./types.js";

const MAX_AST_FILE_BYTES = 300 * 1024;

interface AnalyzedFileRecord {
  change: FileChangeInput;
  oldExtracted: ExtractedFile | null;
  newExtracted: ExtractedFile | null;
  entries: SymbolDiffEntry[];
}

function extractSource(filePath: string, source: string | null): ExtractedFile | null {
  if (!source || Buffer.byteLength(source, "utf8") > MAX_AST_FILE_BYTES) return null;
  if (isTypeScriptAnalyzable(filePath)) return analyzeTypeScriptFile(filePath, source);
  return analyzeWithLezerCst(filePath, source);
}

function languageFromPath(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase().replace(/^\./, "");
  return ext || path.basename(filePath).toLowerCase();
}

function normalizePosix(p: string): string {
  return p.replace(/\\/g, "/").replace(/^\.\//, "");
}

function resolveImportTarget(
  fromFile: string,
  specifier: string,
  knownFiles: Set<string>,
  knownSuffixes: Map<string, string>,
): string | null {
  if (!specifier) return null;
  const exts = [
    "",
    ".ts",
    ".tsx",
    ".mts",
    ".cts",
    ".js",
    ".jsx",
    ".mjs",
    ".cjs",
    ".py",
    ".rs",
    ".go",
  ];
  const indexExts = [
    "/index.ts",
    "/index.tsx",
    "/index.js",
    "/index.jsx",
    "/mod.rs",
    "/__init__.py",
  ];

  const tryBase = (base: string): string | null => {
    const cleaned = normalizePosix(base).replace(/\.(js|jsx|mjs|cjs)$/, "");
    for (const ext of exts) {
      const candidate = `${cleaned}${ext}`;
      if (knownFiles.has(candidate)) return candidate;
    }
    for (const idx of indexExts) {
      const candidate = `${cleaned}${idx}`;
      if (knownFiles.has(candidate)) return candidate;
    }
    return null;
  };

  if (specifier.startsWith(".")) {
    const dir = path.posix.dirname(normalizePosix(fromFile));
    const joined = path.posix.normalize(path.posix.join(dir, specifier));
    return tryBase(joined);
  }

  // Handle `@/...` app aliases and workspace package imports (`@pimi/protocol/...`, etc.)
  const stripped = specifier.replace(/^@\//, "").replace(/^@[^/]+\/([^/]+)\//, "packages/$1/src/");
  const direct = tryBase(stripped);
  if (direct) return direct;

  // Match unique suffix across changed files (e.g., `packages/app/src/` + `@/` alias)
  const suffixKey = stripped.replace(/\.(js|jsx|ts|tsx)$/, "");
  return knownSuffixes.get(suffixKey) ?? null;
}

function buildSuffixIndex(knownFiles: Set<string>): Map<string, string> {
  const counts = new Map<string, number>();
  const target = new Map<string, string>();
  for (const file of knownFiles) {
    const noExt = normalizePosix(file)
      .replace(/\.(ts|tsx|mts|cts|js|jsx|mjs|cjs|py|rs|go)$/, "")
      .replace(/\/index$/, "");
    const segments = noExt.split("/");
    for (let i = 0; i < segments.length; i++) {
      const suffix = segments.slice(i).join("/");
      if (!suffix) continue;
      counts.set(suffix, (counts.get(suffix) ?? 0) + 1);
      target.set(suffix, file);
    }
  }
  const unique = new Map<string, string>();
  for (const [suffix, file] of target) {
    if (counts.get(suffix) === 1) unique.set(suffix, file);
  }
  return unique;
}

function buildFileFallbackNode(change: FileChangeInput): WalkthroughSymbolNode {
  const kindMap = {
    added: "added",
    removed: "removed",
    modified: "modified",
    renamed: "modified",
  } as const;
  const firstHunk = change.diff.hunks[0];
  return {
    id: `file:${change.path}`,
    filePath: change.path,
    ...(change.oldPath ? { oldFilePath: change.oldPath } : {}),
    name: path.posix.basename(change.path),
    qualifiedName: change.path,
    kind: "file",
    changeKind: kindMap[change.status],
    analysisTier: "file",
    exported: false,
    startLine: firstHunk?.newStart ?? 1,
    endLine: (firstHunk?.newStart ?? 1) + Math.max(0, (firstHunk?.newCount ?? 1) - 1),
    additions: change.diff.additions,
    deletions: change.diff.deletions,
    inputs: [],
    fields: [],
    signatureChanged: false,
    schemaChanged: false,
    breakingChange: false,
    layer: 0,
    sccId: 0,
    blastRadius: 0,
    hunkIndices: change.diff.hunks.map((_, idx) => idx),
  };
}

interface TarjanResult {
  sccOf: Map<string, number>;
  components: string[][];
}

/** Tarjan's strongly connected components algorithm in O(|V| + |E|). */
function computeTarjanScc(nodeIds: string[], adj: Map<string, Set<string>>): TarjanResult {
  let index = 0;
  const indices = new Map<string, number>();
  const lowlink = new Map<string, number>();
  const stack: string[] = [];
  const onStack = new Set<string>();
  const components: string[][] = [];
  const sccOf = new Map<string, number>();

  const strongConnect = (v: string): void => {
    indices.set(v, index);
    lowlink.set(v, index);
    index++;
    stack.push(v);
    onStack.add(v);

    for (const w of adj.get(v) ?? []) {
      if (!indices.has(w)) {
        strongConnect(w);
        lowlink.set(v, Math.min(lowlink.get(v)!, lowlink.get(w)!));
      } else if (onStack.has(w)) {
        lowlink.set(v, Math.min(lowlink.get(v)!, indices.get(w)!));
      }
    }

    if (lowlink.get(v) === indices.get(v)) {
      const comp: string[] = [];
      const compId = components.length;
      while (stack.length) {
        const w = stack.pop()!;
        onStack.delete(w);
        sccOf.set(w, compId);
        comp.push(w);
        if (w === v) break;
      }
      components.push(comp);
    }
  };

  for (const id of nodeIds) {
    if (!indices.has(id)) strongConnect(id);
  }
  return { sccOf, components };
}

function computeSccLayers(
  sccCount: number,
  sccOut: Set<number>[],
  sccInDegree: number[],
): number[] {
  const queue: number[] = [];
  const sccLayer = Array.from({ length: sccCount }, () => 0);
  for (let i = 0; i < sccCount; i++) {
    if (sccInDegree[i] === 0) queue.push(i);
  }
  for (let cursor = 0; cursor < queue.length; cursor++) {
    const u = queue[cursor]!;
    for (const v of sccOut[u]!) {
      sccLayer[v] = Math.max(sccLayer[v]!, sccLayer[u]! + 1);
      sccInDegree[v]!--;
      if (sccInDegree[v] === 0) queue.push(v);
    }
  }
  return sccLayer;
}

function computeBlastRadiusMap(
  nodeIds: string[],
  adj: Map<string, Set<string>>,
): Map<string, number> {
  const blastMap = new Map<string, number>();
  for (const id of nodeIds) {
    const visited = new Set<string>([id]);
    const bfs = [id];
    for (let i = 0; i < bfs.length; i++) {
      for (const next of adj.get(bfs[i]!) ?? []) {
        if (!visited.has(next)) {
          visited.add(next);
          bfs.push(next);
        }
      }
    }
    blastMap.set(id, visited.size - 1);
  }
  return blastMap;
}

/**
 * Computes longest-path topological layers on the Tarjan-condensed SCC DAG and marks cyclic edges.
 */
function rankDagAndBlastRadius(
  nodes: WalkthroughSymbolNode[],
  edges: WalkthroughEdge[],
): WalkthroughCycle[] {
  const nodeIds = nodes.map((n) => n.id);
  const adj = new Map<string, Set<string>>(nodeIds.map((id) => [id, new Set()]));
  for (const edge of edges) {
    if (edge.from !== edge.to && adj.has(edge.from) && adj.has(edge.to)) {
      adj.get(edge.from)!.add(edge.to);
    }
  }

  const { sccOf, components } = computeTarjanScc(nodeIds, adj);
  const cycles: WalkthroughCycle[] = [];
  for (const comp of components) {
    if (comp.length > 1) cycles.push({ id: `cycle-${cycles.length + 1}`, nodeIds: comp });
  }

  const sccCount = components.length;
  const sccOut = Array.from({ length: sccCount }, () => new Set<number>());
  const sccInDegree = Array.from({ length: sccCount }, () => 0);

  for (const edge of edges) {
    const u = sccOf.get(edge.from);
    const v = sccOf.get(edge.to);
    if (u === undefined || v === undefined) continue;
    if (u === v) {
      edge.isCyclic = true;
    } else if (!sccOut[u]!.has(v)) {
      sccOut[u]!.add(v);
      sccInDegree[v]!++;
    }
  }

  const sccLayer = computeSccLayers(sccCount, sccOut, sccInDegree);
  const blastMap = computeBlastRadiusMap(nodeIds, adj);

  for (const node of nodes) {
    const compId = sccOf.get(node.id) ?? 0;
    node.sccId = compId;
    node.layer = sccLayer[compId] ?? 0;
    node.blastRadius = blastMap.get(node.id) ?? 0;
  }

  // Order nodes topologically (layer asc, schemas first, then blast radius desc)
  nodes.sort((a, b) => {
    if (a.layer !== b.layer) return a.layer - b.layer;
    const schemaDiff = Number(b.kind === "schema") - Number(a.kind === "schema");
    if (schemaDiff !== 0) return schemaDiff;
    if (b.blastRadius !== a.blastRadius) return b.blastRadius - a.blastRadius;
    return a.filePath.localeCompare(b.filePath) || a.startLine - b.startLine;
  });

  return cycles;
}

function classifyStepCategory(node: WalkthroughSymbolNode): WalkthroughStepCategory {
  const lowerPath = node.filePath.toLowerCase();
  if (
    lowerPath.includes(".test.") ||
    lowerPath.includes(".spec.") ||
    lowerPath.includes("__tests__")
  ) {
    return "test";
  }
  if (node.kind === "schema") return "schema";
  if (
    node.kind === "component" ||
    lowerPath.endsWith(".tsx") ||
    lowerPath.endsWith(".jsx") ||
    lowerPath.endsWith(".css")
  ) {
    return "ui";
  }
  if (
    lowerPath.includes("session") ||
    lowerPath.includes("route") ||
    lowerPath.includes("api") ||
    lowerPath.includes("rpc") ||
    lowerPath.includes("controller") ||
    lowerPath.includes("handler") ||
    lowerPath.includes("tools")
  ) {
    return "api";
  }
  if (node.kind === "file" && /\.(json|ya?ml|toml|md|lock|config\.\w+)$/.test(lowerPath)) {
    return "config";
  }
  return "core";
}

function moduleClusterOf(filePath: string): string {
  const parts = normalizePosix(filePath).split("/");
  if (parts.length <= 2) return parts[0] ?? filePath;
  if (parts[0] === "packages" && parts.length >= 4) {
    // e.g. packages/server/src/server/review-walkthrough -> server/review-walkthrough
    return `${parts[1]}/${parts[parts.length - 2]}`;
  }
  return parts.slice(0, -1).slice(-2).join("/");
}

function formatSchemaHighlight(node: WalkthroughSymbolNode): string {
  const added = node.fields.filter((f) => f.status === "added").length;
  const removed = node.fields.filter((f) => f.status === "removed").length;
  const changed = node.fields.filter((f) => f.status === "changed").length;
  const parts = [
    added ? `+${added}` : "",
    changed ? `~${changed}` : "",
    removed ? `-${removed}` : "",
  ].filter(Boolean);
  return `Schema ${node.name} (${parts.join(" ") || "updated"})`;
}

function formatImpactHighlight(node: WalkthroughSymbolNode): string {
  const inTypes = node.inputs
    .slice(0, 2)
    .map((i) => i.afterType ?? i.beforeType ?? i.name)
    .join(", ");
  const outType = node.output?.afterType ?? node.output?.beforeType;
  let flow = "";
  if (outType) flow = ` (${inTypes}) → ${outType}`;
  else if (inTypes) flow = ` (${inTypes})`;
  return `${node.qualifiedName}${flow} (+${node.additions}/-${node.deletions})`;
}

function buildStepHighlights(nodes: WalkthroughSymbolNode[]): string[] {
  const highlights: string[] = [];
  for (const node of nodes) {
    if (node.breakingChange) {
      highlights.push(`Breaking contract change in ${node.qualifiedName}`);
    } else if (node.schemaChanged) {
      highlights.push(formatSchemaHighlight(node));
    } else if (node.signatureChanged) {
      const inSig = node.inputs
        .slice(0, 3)
        .map((i) => `${i.name}: ${i.afterType ?? i.beforeType ?? "?"}`)
        .join(", ");
      const outSig = node.output?.afterType ?? node.output?.beforeType ?? "void";
      highlights.push(`Signature ${node.qualifiedName}(${inSig}) → ${outSig}`);
    }
    if (highlights.length >= 4) break;
  }
  if (highlights.length >= 3) return highlights;

  const byImpact = nodes
    .filter((n) => !n.schemaChanged && !n.signatureChanged && !n.breakingChange)
    .sort(
      (a, b) =>
        b.blastRadius - a.blastRadius || b.additions + b.deletions - (a.additions + a.deletions),
    );
  for (const node of byImpact) {
    highlights.push(formatImpactHighlight(node));
    if (highlights.length >= 3) break;
  }
  return highlights;
}

const STEP_CATEGORY_ORDER: Record<WalkthroughStepCategory, number> = {
  schema: 0,
  core: 1,
  api: 2,
  ui: 3,
  test: 4,
  config: 5,
};

const STEP_TITLES: Record<WalkthroughStepCategory, string> = {
  schema: "Schemas & Contracts",
  core: "Core Logic",
  api: "Handlers & RPCs",
  ui: "UI & Components",
  test: "Tests",
  config: "Config & Assets",
};

function buildWalkthroughSteps(nodes: WalkthroughSymbolNode[]): WalkthroughStep[] {
  const buckets = new Map<
    string,
    {
      category: WalkthroughStepCategory;
      cluster: string;
      minLayer: number;
      nodes: WalkthroughSymbolNode[];
    }
  >();
  for (const node of nodes) {
    const category = classifyStepCategory(node);
    const cluster = moduleClusterOf(node.filePath);
    const key = `${category}\0${cluster}`;
    const existing = buckets.get(key);
    if (existing) {
      existing.nodes.push(node);
      existing.minLayer = Math.min(existing.minLayer, node.layer);
    } else {
      buckets.set(key, { category, cluster, minLayer: node.layer, nodes: [node] });
    }
  }

  const ordered = [...buckets.values()].sort((a, b) => {
    const catDiff = STEP_CATEGORY_ORDER[a.category] - STEP_CATEGORY_ORDER[b.category];
    if (catDiff !== 0) return catDiff;
    if (a.minLayer !== b.minLayer) return a.minLayer - b.minLayer;
    return b.nodes.length - a.nodes.length || a.cluster.localeCompare(b.cluster);
  });

  return ordered.map((group, index) => {
    const filePaths = [...new Set(group.nodes.map((n) => n.filePath))];
    return {
      index,
      id: `step-${group.category}-${index + 1}`,
      title: `${STEP_TITLES[group.category]} · ${group.cluster}`,
      category: group.category,
      summary: `${group.nodes.length} ${group.nodes.length === 1 ? "symbol" : "symbols"} across ${filePaths.length} ${filePaths.length === 1 ? "file" : "files"}`,
      nodeIds: group.nodes.map((n) => n.id),
      filePaths,
      highlights: buildStepHighlights(group.nodes),
    };
  });
}

interface ResolvedImportsMap {
  /** localBindingName -> { targetFile, importedName, isTypeOnly } */
  byLocalName: Map<string, { targetFile: string; importedName: string; isTypeOnly: boolean }>;
  /** targetFile -> aggregated import metadata */
  byTargetFile: Map<
    string,
    { symbols: Set<string>; hasTypeImport: boolean; hasValueImport: boolean }
  >;
}

function buildResolvedImports(
  filePath: string,
  imports: ExtractedImport[],
  knownFiles: Set<string>,
  suffixIndex: Map<string, string>,
): ResolvedImportsMap {
  const byLocalName = new Map<
    string,
    { targetFile: string; importedName: string; isTypeOnly: boolean }
  >();
  const byTargetFile = new Map<
    string,
    { symbols: Set<string>; hasTypeImport: boolean; hasValueImport: boolean }
  >();

  for (const imp of imports) {
    const targetFile = resolveImportTarget(filePath, imp.specifier, knownFiles, suffixIndex);
    if (!targetFile || targetFile === filePath) continue;
    let fileEntry = byTargetFile.get(targetFile);
    if (!fileEntry) {
      fileEntry = { symbols: new Set(), hasTypeImport: false, hasValueImport: false };
      byTargetFile.set(targetFile, fileEntry);
    }
    if (imp.isTypeOnly) fileEntry.hasTypeImport = true;
    else fileEntry.hasValueImport = true;

    for (const b of imp.bindings) {
      byLocalName.set(b.local, {
        targetFile,
        importedName: b.imported,
        isTypeOnly: b.isTypeOnly,
      });
      if (b.imported !== "*" && b.imported !== "default") fileEntry.symbols.add(b.imported);
      if (b.isTypeOnly) fileEntry.hasTypeImport = true;
      else fileEntry.hasValueImport = true;
    }
  }
  return { byLocalName, byTargetFile };
}

function formatFlowPayload(target: WalkthroughSymbolNode): string | undefined {
  if (target.kind === "schema") return target.name;
  const ins = target.inputs
    .slice(0, 2)
    .map((p) => p.afterType ?? p.beforeType ?? p.name)
    .join(", ");
  const out = target.output?.afterType ?? target.output?.beforeType;
  if (ins && out) return `${ins} → ${out}`;
  if (out) return `→ ${out}`;
  if (ins) return `(${ins})`;
  return undefined;
}

function addSymbolEdgesForEntry(
  entry: SymbolDiffEntry,
  fileImports: ResolvedImportsMap,
  symbolsByFileAndName: Map<string, WalkthroughSymbolNode>,
  edgeMap: Map<string, WalkthroughEdge>,
): void {
  const sym: ExtractedSymbol | null = entry.newSymbol ?? entry.oldSymbol;
  if (!sym) return;
  const fromNode = entry.node;

  const lookupTarget = (name: string): WalkthroughSymbolNode | null => {
    const localKey = `${fromNode.filePath}\0${name}`;
    const localMatch = symbolsByFileAndName.get(localKey);
    if (localMatch && localMatch.id !== fromNode.id) return localMatch;

    const baseName = name.split(".")[0]!;
    const imp = fileImports.byLocalName.get(baseName);
    if (imp) {
      let targetName = imp.importedName;
      if (name.includes(".") && imp.importedName === "*") {
        targetName = name.slice(baseName.length + 1);
      } else if (imp.importedName === "default") {
        targetName = baseName;
      }
      const cross = symbolsByFileAndName.get(`${imp.targetFile}\0${targetName}`);
      if (cross && cross.id !== fromNode.id) return cross;
    }
    return null;
  };

  const pushEdge = (
    from: WalkthroughSymbolNode,
    to: WalkthroughSymbolNode,
    kind: WalkthroughEdgeKind,
    label?: string,
    payloadType?: string,
  ) => {
    if (from.id === to.id) return;
    const key = `${from.id}->${to.id}:${kind}`;
    if (edgeMap.has(key)) return;
    edgeMap.set(key, {
      id: `e:${edgeMap.size + 1}`,
      from: from.id,
      to: to.id,
      kind,
      ...(label ? { label } : {}),
      ...(payloadType ? { payloadType } : {}),
      isCyclic: false,
      isCrossFile: from.filePath !== to.filePath,
    });
  };

  // 1. Schema inputs: Schema -> Function (what goes IN)
  for (const ref of sym.inputTypeRefs) {
    const target = lookupTarget(ref);
    if (target) pushEdge(target, fromNode, "schema_in", `in: ${ref}`, ref);
  }

  // 2. Schema outputs: Function -> Schema (what comes OUT)
  for (const ref of sym.outputTypeRefs) {
    const target = lookupTarget(ref);
    if (target) pushEdge(fromNode, target, "schema_out", `out: ${ref}`, ref);
  }

  // 3. Schema composition: Schema A -> Schema B
  for (const ref of sym.schemaTypeRefs) {
    const target = lookupTarget(ref);
    if (target) pushEdge(target, fromNode, "schema_ref", `uses ${ref}`, ref);
  }

  // 4. Function/method calls
  for (const callee of sym.calls) {
    const target = lookupTarget(callee);
    if (target) {
      const payload = formatFlowPayload(target);
      pushEdge(fromNode, target, "calls", payload ?? `calls ${target.name}`, payload);
    }
  }

  // 5. JSX / UI component rendering
  for (const comp of sym.renders) {
    const target = lookupTarget(comp);
    if (target) pushEdge(fromNode, target, "renders", `<${target.name} />`, target.name);
  }

  // 6. Runtime schema references (e.g. ZodSchema.parse(...) inside a handler)
  for (const ref of sym.valueRefs) {
    const target = lookupTarget(ref);
    if (target && target.kind === "schema") {
      pushEdge(target, fromNode, "schema_in", `validates ${target.name}`, target.name);
    }
  }
}

function collectFileEdges(
  nodes: WalkthroughSymbolNode[],
  edges: WalkthroughEdge[],
  importsByFile: Map<string, ResolvedImportsMap>,
): WalkthroughFileEdge[] {
  const fileEdgeMap = new Map<string, WalkthroughFileEdge>();
  const addFileEdge = (
    fromFile: string,
    toFile: string,
    kind: WalkthroughFileEdge["kind"],
    symbol?: string,
  ) => {
    if (fromFile === toFile) return;
    const key = `${fromFile}->${toFile}`;
    const existing = fileEdgeMap.get(key);
    if (existing) {
      if (symbol && !existing.symbols.includes(symbol)) existing.symbols.push(symbol);
      existing.weight++;
      if (kind === "schema_flow") existing.kind = "schema_flow";
      return;
    }
    fileEdgeMap.set(key, {
      id: `fe:${fileEdgeMap.size + 1}`,
      fromFile,
      toFile,
      kind,
      symbols: symbol ? [symbol] : [],
      weight: 1,
      isCyclic: false,
    });
  };

  for (const [fromFile, resolved] of importsByFile) {
    for (const [toFile, info] of resolved.byTargetFile) {
      const kind: WalkthroughFileEdge["kind"] =
        info.hasTypeImport && !info.hasValueImport ? "type_imports" : "imports";
      for (const sym of info.symbols) addFileEdge(toFile, fromFile, kind, sym);
      if (info.symbols.size === 0) addFileEdge(toFile, fromFile, kind);
    }
  }

  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  for (const edge of edges) {
    if (!edge.isCrossFile) continue;
    const fromNode = nodeById.get(edge.from);
    const toNode = nodeById.get(edge.to);
    if (!fromNode || !toNode) continue;
    const isSchema =
      edge.kind === "schema_in" || edge.kind === "schema_out" || edge.kind === "schema_ref";
    addFileEdge(
      fromNode.filePath,
      toNode.filePath,
      isSchema ? "schema_flow" : "calls",
      edge.payloadType ?? fromNode.name,
    );
  }
  return [...fileEdgeMap.values()];
}

function buildFileLevelGraph(
  records: AnalyzedFileRecord[],
  nodes: WalkthroughSymbolNode[],
  edges: WalkthroughEdge[],
  importsByFile: Map<string, ResolvedImportsMap>,
): { files: WalkthroughFileNode[]; fileEdges: WalkthroughFileEdge[] } {
  const fileEdges = collectFileEdges(nodes, edges, importsByFile);
  const filePaths = records.map((r) => r.change.path);
  const fileAdj = new Map<string, Set<string>>(filePaths.map((p) => [p, new Set()]));
  for (const fe of fileEdges) fileAdj.get(fe.fromFile)?.add(fe.toFile);
  const fileScc = computeTarjanScc(filePaths, fileAdj);
  const fileSccOut = Array.from({ length: fileScc.components.length }, () => new Set<number>());
  const fileInDeg = Array.from({ length: fileScc.components.length }, () => 0);
  for (const fe of fileEdges) {
    const u = fileScc.sccOf.get(fe.fromFile);
    const v = fileScc.sccOf.get(fe.toFile);
    if (u === undefined || v === undefined) continue;
    if (u === v) {
      fe.isCyclic = true;
    } else if (!fileSccOut[u]!.has(v)) {
      fileSccOut[u]!.add(v);
      fileInDeg[v]!++;
    }
  }
  const fLayer = computeSccLayers(fileScc.components.length, fileSccOut, fileInDeg);

  const files: WalkthroughFileNode[] = [];
  for (const rec of records) {
    const ext = rec.newExtracted ?? rec.oldExtracted;
    const fileNodes = nodes.filter((n) => n.filePath === rec.change.path);
    const entry: WalkthroughFileNode = {
      path: rec.change.path,
      status: rec.change.status,
      language: ext?.language ?? languageFromPath(rec.change.path),
      analysisTier: ext?.analysisTier ?? "file",
      additions: rec.change.diff.additions,
      deletions: rec.change.diff.deletions,
      symbolIds: fileNodes.map((n) => n.id),
      exports: ext?.exports ?? [],
      schemaChangeCount: fileNodes.filter((n) => n.schemaChanged).length,
      signatureChangeCount: fileNodes.filter((n) => n.signatureChanged).length,
      layer: fLayer[fileScc.sccOf.get(rec.change.path) ?? 0] ?? 0,
    };
    if (rec.change.oldPath) entry.oldPath = rec.change.oldPath;
    files.push(entry);
  }
  return { files, fileEdges };
}

function analyzeFileRecords(changes: FileChangeInput[]): {
  records: AnalyzedFileRecord[];
  analyzedAstFiles: number;
  analyzedCstFiles: number;
  fileOnlyCount: number;
  totalSymbols: number;
} {
  const records: AnalyzedFileRecord[] = [];
  let analyzedAstFiles = 0;
  let analyzedCstFiles = 0;
  let fileOnlyCount = 0;
  let totalSymbols = 0;

  for (const change of changes) {
    const oldExtracted = extractSource(change.oldPath ?? change.path, change.oldSource);
    const newExtracted = extractSource(change.path, change.newSource);
    const tier = newExtracted?.analysisTier ?? oldExtracted?.analysisTier ?? "file";
    if (tier === "ts-ast") analyzedAstFiles++;
    else if (tier === "lezer-cst") analyzedCstFiles++;
    else fileOnlyCount++;

    totalSymbols += newExtracted?.symbols.length ?? oldExtracted?.symbols.length ?? 0;

    const entries =
      oldExtracted || newExtracted
        ? diffFileSymbols(
            change.path,
            change.oldPath,
            change.diff.hunks,
            oldExtracted,
            newExtracted,
          )
        : [];
    records.push({ change, oldExtracted, newExtracted, entries });
  }
  return { records, analyzedAstFiles, analyzedCstFiles, fileOnlyCount, totalSymbols };
}

/**
 * Builds the complete Typed Semantic Change Dependence Graph (SCDG) from a set of changed files.
 */
export function buildReviewWalkthroughGraph(
  sourceLabel: string,
  changes: FileChangeInput[],
  options?: { truncated?: boolean; warnings?: string[] },
): ReviewWalkthroughGraph {
  const knownFiles = new Set(changes.map((c) => normalizePosix(c.path)));
  const suffixIndex = buildSuffixIndex(knownFiles);
  const { records, analyzedAstFiles, analyzedCstFiles, fileOnlyCount, totalSymbols } =
    analyzeFileRecords(changes);

  const nodes: WalkthroughSymbolNode[] = [];
  const symbolsByFileAndName = new Map<string, WalkthroughSymbolNode>();
  const entryByNodeId = new Map<string, SymbolDiffEntry>();

  for (const rec of records) {
    if (rec.entries.length > 0) {
      for (const entry of rec.entries) {
        nodes.push(entry.node);
        entryByNodeId.set(entry.node.id, entry);
        symbolsByFileAndName.set(`${entry.node.filePath}\0${entry.node.name}`, entry.node);
        symbolsByFileAndName.set(`${entry.node.filePath}\0${entry.node.qualifiedName}`, entry.node);
      }
    } else {
      nodes.push(buildFileFallbackNode(rec.change));
    }
  }

  const importsByFile = new Map<string, ResolvedImportsMap>();
  for (const rec of records) {
    const ext = rec.newExtracted ?? rec.oldExtracted;
    importsByFile.set(
      rec.change.path,
      buildResolvedImports(rec.change.path, ext?.imports ?? [], knownFiles, suffixIndex),
    );
  }

  const edgeMap = new Map<string, WalkthroughEdge>();
  for (const entry of entryByNodeId.values()) {
    const fileImports = importsByFile.get(entry.node.filePath);
    if (fileImports) {
      addSymbolEdgesForEntry(entry, fileImports, symbolsByFileAndName, edgeMap);
    }
  }

  const edges = [...edgeMap.values()];
  const cycles = rankDagAndBlastRadius(nodes, edges);
  const { files, fileEdges } = buildFileLevelGraph(records, nodes, edges, importsByFile);
  const steps = buildWalkthroughSteps(nodes);

  return {
    version: 1,
    generatedAt: Date.now(),
    sourceLabel,
    stats: {
      totalFiles: files.length,
      analyzedAstFiles,
      analyzedCstFiles,
      fileOnlyCount,
      totalSymbols,
      changedSymbols: nodes.length,
      schemaChanges: nodes.filter((n) => n.schemaChanged).length,
      signatureChanges: nodes.filter((n) => n.signatureChanged).length,
      breakingChanges: nodes.filter((n) => n.breakingChange).length,
      edgeCount: edges.length,
      fileEdgeCount: fileEdges.length,
      cycleCount: cycles.length,
    },
    files,
    nodes,
    edges,
    fileEdges,
    steps,
    cycles,
    truncated: Boolean(options?.truncated),
    warnings: options?.warnings ?? [],
  };
}

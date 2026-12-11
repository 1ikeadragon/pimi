import type {
  ContractParamDiff,
  ContractTypeDiff,
  SchemaFieldDiff,
  WalkthroughChangeKind,
  WalkthroughSymbolNode,
} from "@pimi/protocol/review-walkthrough";
import type {
  ExtractedField,
  ExtractedFile,
  ExtractedParam,
  ExtractedSymbol,
  WalkthroughDiffHunk,
} from "./types.js";

export interface SymbolDiffEntry {
  node: WalkthroughSymbolNode;
  newSymbol: ExtractedSymbol | null;
  oldSymbol: ExtractedSymbol | null;
}

interface HunkImpact {
  additions: number;
  deletions: number;
  hunkIndices: number[];
}

function hunkTouchesRange(
  hunk: WalkthroughDiffHunk,
  range: { startLine: number; endLine: number },
  side: "old" | "new",
): { touched: boolean; additions: number; deletions: number } {
  let oldLine = hunk.oldStart;
  let newLine = hunk.newStart;
  let additions = 0;
  let deletions = 0;
  for (const line of hunk.lines) {
    if (line.type === "header") continue;
    if (line.type === "context") {
      oldLine++;
      newLine++;
      continue;
    }
    if (line.type === "add") {
      if (side === "new" && newLine >= range.startLine && newLine <= range.endLine) {
        additions++;
      }
      newLine++;
    } else if (line.type === "remove") {
      if (side === "old" && oldLine >= range.startLine && oldLine <= range.endLine) {
        deletions++;
      }
      oldLine++;
    }
  }
  return { touched: additions > 0 || deletions > 0, additions, deletions };
}

function computeHunkImpact(
  hunks: WalkthroughDiffHunk[],
  oldSym: ExtractedSymbol | null,
  newSym: ExtractedSymbol | null,
): HunkImpact {
  let additions = 0;
  let deletions = 0;
  const hunkIndices: number[] = [];
  for (let i = 0; i < hunks.length; i++) {
    const hunk = hunks[i]!;
    const newHit = newSym
      ? hunkTouchesRange(hunk, newSym, "new")
      : { touched: false, additions: 0, deletions: 0 };
    const oldHit = oldSym
      ? hunkTouchesRange(hunk, oldSym, "old")
      : { touched: false, additions: 0, deletions: 0 };
    if (newHit.touched || oldHit.touched) {
      hunkIndices.push(i);
      additions += newHit.additions;
      deletions += oldHit.deletions;
    }
  }
  return { additions, deletions, hunkIndices };
}

function diffParams(
  oldParams: ExtractedParam[],
  newParams: ExtractedParam[],
): { diffs: ContractParamDiff[]; changed: boolean; breaking: boolean } {
  const oldByName = new Map(oldParams.map((p) => [p.name, p]));
  const newByName = new Map(newParams.map((p) => [p.name, p]));
  const diffs: ContractParamDiff[] = [];
  let changed = false;
  let breaking = false;

  for (const next of newParams) {
    const prev = oldByName.get(next.name);
    if (!prev) {
      changed = true;
      if (!next.optional) breaking = true;
      diffs.push({
        name: next.name,
        status: "added",
        afterType: next.type,
        optionalAfter: next.optional,
      });
    } else if (prev.type !== next.type || prev.optional !== next.optional) {
      changed = true;
      if (prev.type !== next.type || (prev.optional && !next.optional)) breaking = true;
      diffs.push({
        name: next.name,
        status: "changed",
        beforeType: prev.type,
        afterType: next.type,
        optionalBefore: prev.optional,
        optionalAfter: next.optional,
      });
    } else {
      diffs.push({
        name: next.name,
        status: "unchanged",
        beforeType: prev.type,
        afterType: next.type,
        optionalBefore: prev.optional,
        optionalAfter: next.optional,
      });
    }
  }

  for (const prev of oldParams) {
    if (!newByName.has(prev.name)) {
      changed = true;
      breaking = true;
      diffs.push({
        name: prev.name,
        status: "removed",
        beforeType: prev.type,
        optionalBefore: prev.optional,
      });
    }
  }

  return { diffs, changed, breaking };
}

function diffOutput(
  oldOut: string | undefined,
  newOut: string | undefined,
): { diff?: ContractTypeDiff; changed: boolean; breaking: boolean } {
  if (!oldOut && !newOut) return { diff: undefined, changed: false, breaking: false };
  if (!oldOut && newOut) {
    return { diff: { status: "added", afterType: newOut }, changed: true, breaking: false };
  }
  if (oldOut && !newOut) {
    return { diff: { status: "removed", beforeType: oldOut }, changed: true, breaking: true };
  }
  if (oldOut !== newOut) {
    return {
      diff: { status: "changed", beforeType: oldOut, afterType: newOut },
      changed: true,
      breaking: true,
    };
  }
  return {
    diff: { status: "unchanged", beforeType: oldOut, afterType: newOut },
    changed: false,
    breaking: false,
  };
}

function diffFields(
  oldFields: ExtractedField[],
  newFields: ExtractedField[],
): { diffs: SchemaFieldDiff[]; changed: boolean; breaking: boolean } {
  const oldByName = new Map(oldFields.map((f) => [f.name, f]));
  const newByName = new Map(newFields.map((f) => [f.name, f]));
  const diffs: SchemaFieldDiff[] = [];
  let changed = false;
  let breaking = false;

  for (const next of newFields) {
    const prev = oldByName.get(next.name);
    if (!prev) {
      changed = true;
      const isBreaking = !next.optional;
      if (isBreaking) breaking = true;
      diffs.push({
        name: next.name,
        status: "added",
        afterType: next.type,
        optionalAfter: next.optional,
        breaking: isBreaking,
      });
    } else if (prev.type !== next.type || prev.optional !== next.optional) {
      changed = true;
      const isBreaking = prev.type !== next.type || (prev.optional && !next.optional);
      if (isBreaking) breaking = true;
      diffs.push({
        name: next.name,
        status: "changed",
        beforeType: prev.type,
        afterType: next.type,
        optionalBefore: prev.optional,
        optionalAfter: next.optional,
        breaking: isBreaking,
      });
    } else {
      diffs.push({
        name: next.name,
        status: "unchanged",
        beforeType: prev.type,
        afterType: next.type,
        optionalBefore: prev.optional,
        optionalAfter: next.optional,
      });
    }
  }

  for (const prev of oldFields) {
    if (!newByName.has(prev.name)) {
      changed = true;
      breaking = true;
      diffs.push({
        name: prev.name,
        status: "removed",
        beforeType: prev.type,
        optionalBefore: prev.optional,
        breaking: true,
      });
    }
  }

  return { diffs, changed, breaking };
}

function makeSymbolId(filePath: string, qualifiedName: string): string {
  return `sym:${filePath}::${qualifiedName}`;
}

function buildAddedSymbol(
  filePath: string,
  oldFilePath: string | undefined,
  sym: ExtractedSymbol,
  analysisTier: ExtractedFile["analysisTier"],
  impact: HunkImpact,
): SymbolDiffEntry {
  const isSchema = sym.kind === "schema";
  const inputs: ContractParamDiff[] = sym.inputs.map((p) => ({
    name: p.name,
    status: "added",
    afterType: p.type,
    optionalAfter: p.optional,
  }));
  const fields: SchemaFieldDiff[] = sym.fields.map((f) => ({
    name: f.name,
    status: "added",
    afterType: f.type,
    optionalAfter: f.optional,
  }));
  return {
    newSymbol: sym,
    oldSymbol: null,
    node: {
      id: makeSymbolId(filePath, sym.qualifiedName),
      filePath,
      ...(oldFilePath ? { oldFilePath } : {}),
      name: sym.name,
      qualifiedName: sym.qualifiedName,
      kind: sym.kind,
      changeKind: isSchema ? "schema_changed" : "added",
      analysisTier,
      exported: sym.exported,
      startLine: sym.startLine,
      endLine: sym.endLine,
      additions: impact.additions || Math.max(1, sym.endLine - sym.startLine + 1),
      deletions: impact.deletions,
      inputs,
      ...(sym.outputType ? { output: { status: "added", afterType: sym.outputType } } : {}),
      fields,
      signatureChanged: false,
      schemaChanged: isSchema,
      breakingChange: false,
      layer: 0,
      sccId: 0,
      blastRadius: 0,
      hunkIndices: impact.hunkIndices,
    },
  };
}

function buildRemovedSymbol(
  filePath: string,
  oldFilePath: string | undefined,
  sym: ExtractedSymbol,
  analysisTier: ExtractedFile["analysisTier"],
  impact: HunkImpact,
): SymbolDiffEntry {
  const isSchema = sym.kind === "schema";
  const inputs: ContractParamDiff[] = sym.inputs.map((p) => ({
    name: p.name,
    status: "removed",
    beforeType: p.type,
    optionalBefore: p.optional,
  }));
  const fields: SchemaFieldDiff[] = sym.fields.map((f) => ({
    name: f.name,
    status: "removed",
    beforeType: f.type,
    optionalBefore: f.optional,
    breaking: sym.exported,
  }));
  return {
    newSymbol: null,
    oldSymbol: sym,
    node: {
      id: makeSymbolId(filePath, sym.qualifiedName),
      filePath,
      ...(oldFilePath ? { oldFilePath } : {}),
      name: sym.name,
      qualifiedName: sym.qualifiedName,
      kind: sym.kind,
      changeKind: "removed",
      analysisTier,
      exported: sym.exported,
      startLine: sym.startLine,
      endLine: sym.endLine,
      additions: impact.additions,
      deletions: impact.deletions || Math.max(1, sym.endLine - sym.startLine + 1),
      inputs,
      ...(sym.outputType ? { output: { status: "removed", beforeType: sym.outputType } } : {}),
      fields,
      signatureChanged: !isSchema && sym.exported,
      schemaChanged: isSchema,
      breakingChange: sym.exported,
      layer: 0,
      sccId: 0,
      blastRadius: 0,
      hunkIndices: impact.hunkIndices,
    },
  };
}

function buildModifiedSymbol(
  filePath: string,
  oldFilePath: string | undefined,
  oldSym: ExtractedSymbol,
  newSym: ExtractedSymbol,
  analysisTier: ExtractedFile["analysisTier"],
  impact: HunkImpact,
): SymbolDiffEntry | null {
  const paramDiff = diffParams(oldSym.inputs, newSym.inputs);
  const outDiff = diffOutput(oldSym.outputType, newSym.outputType);
  const fieldDiff = diffFields(oldSym.fields, newSym.fields);
  const isSchema = newSym.kind === "schema";
  const schemaChanged = isSchema && (fieldDiff.changed || outDiff.changed);
  const signatureChanged = !isSchema && (paramDiff.changed || outDiff.changed);

  if (!impact.hunkIndices.length && !schemaChanged && !signatureChanged) {
    return null;
  }

  let changeKind: WalkthroughChangeKind = "modified";
  if (schemaChanged) changeKind = "schema_changed";
  else if (signatureChanged) changeKind = "signature_changed";

  const breakingChange =
    (schemaChanged && fieldDiff.breaking) ||
    (signatureChanged && newSym.exported && (paramDiff.breaking || outDiff.breaking));

  return {
    newSymbol: newSym,
    oldSymbol: oldSym,
    node: {
      id: makeSymbolId(filePath, newSym.qualifiedName),
      filePath,
      ...(oldFilePath ? { oldFilePath } : {}),
      name: newSym.name,
      qualifiedName: newSym.qualifiedName,
      kind: newSym.kind,
      changeKind,
      analysisTier,
      exported: newSym.exported,
      startLine: newSym.startLine,
      endLine: newSym.endLine,
      additions: impact.additions,
      deletions: impact.deletions,
      inputs: paramDiff.diffs,
      ...(outDiff.diff ? { output: outDiff.diff } : {}),
      fields: fieldDiff.diffs,
      signatureChanged,
      schemaChanged,
      breakingChange,
      layer: 0,
      sccId: 0,
      blastRadius: 0,
      hunkIndices: impact.hunkIndices,
    },
  };
}

function pruneRedundantClassNodes(results: SymbolDiffEntry[]): SymbolDiffEntry[] {
  const classesWithChangedMethods = new Set<string>();
  for (const entry of results) {
    if (entry.node.kind === "method") {
      const owner = entry.node.qualifiedName.split(".")[0];
      if (owner) classesWithChangedMethods.add(owner);
    }
  }
  return results.filter((entry) => {
    if (entry.node.kind !== "class") return true;
    if (!classesWithChangedMethods.has(entry.node.name)) return true;
    return entry.node.fields.some((f) => f.status !== "unchanged");
  });
}

/**
 * Attributes unified diff hunks to AST/CST symbols and computes exact contract deltas for one file.
 */
export function diffFileSymbols(
  filePath: string,
  oldFilePath: string | undefined,
  hunks: WalkthroughDiffHunk[],
  oldExtracted: ExtractedFile | null,
  newExtracted: ExtractedFile | null,
): SymbolDiffEntry[] {
  const tier = newExtracted?.analysisTier ?? oldExtracted?.analysisTier ?? "file";
  const oldMap = new Map((oldExtracted?.symbols ?? []).map((s) => [s.qualifiedName, s]));
  const newMap = new Map((newExtracted?.symbols ?? []).map((s) => [s.qualifiedName, s]));
  const results: SymbolDiffEntry[] = [];

  for (const newSym of newExtracted?.symbols ?? []) {
    const oldSym = oldMap.get(newSym.qualifiedName) ?? null;
    const impact = computeHunkImpact(hunks, oldSym, newSym);
    if (!oldSym) {
      results.push(buildAddedSymbol(filePath, oldFilePath, newSym, tier, impact));
    } else {
      const mod = buildModifiedSymbol(filePath, oldFilePath, oldSym, newSym, tier, impact);
      if (mod) results.push(mod);
    }
  }

  for (const oldSym of oldExtracted?.symbols ?? []) {
    if (!newMap.has(oldSym.qualifiedName)) {
      const impact = computeHunkImpact(hunks, oldSym, null);
      results.push(buildRemovedSymbol(filePath, oldFilePath, oldSym, tier, impact));
    }
  }

  return pruneRedundantClassNodes(results);
}

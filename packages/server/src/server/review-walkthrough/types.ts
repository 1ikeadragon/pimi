import type {
  WalkthroughAnalysisTier,
  WalkthroughFileStatus,
  WalkthroughSymbolKind,
} from "@pimi/protocol/review-walkthrough";

export interface WalkthroughDiffLine {
  type: "add" | "remove" | "context" | "header";
  content: string;
}

export interface WalkthroughDiffHunk {
  oldStart: number;
  oldCount: number;
  newStart: number;
  newCount: number;
  lines: WalkthroughDiffLine[];
}

export interface WalkthroughDiffInput {
  path: string;
  oldPath?: string;
  isNew: boolean;
  isDeleted: boolean;
  additions: number;
  deletions: number;
  hunks: WalkthroughDiffHunk[];
}

export interface ExtractedParam {
  name: string;
  type: string;
  optional: boolean;
}

export interface ExtractedField {
  name: string;
  type: string;
  optional: boolean;
}

export interface ExtractedImportBinding {
  local: string;
  imported: string;
  isTypeOnly: boolean;
}

export interface ExtractedImport {
  specifier: string;
  isTypeOnly: boolean;
  bindings: ExtractedImportBinding[];
}

export interface ExtractedSymbol {
  name: string;
  qualifiedName: string;
  kind: WalkthroughSymbolKind;
  exported: boolean;
  startLine: number;
  endLine: number;
  inputs: ExtractedParam[];
  outputType?: string;
  fields: ExtractedField[];
  /** Type/schema identifiers referenced inside input parameter annotations. */
  inputTypeRefs: string[];
  /** Type/schema identifiers referenced inside return type annotations. */
  outputTypeRefs: string[];
  /** Type/schema identifiers referenced inside schema fields/extends/unions. */
  schemaTypeRefs: string[];
  /** Direct function/method calls (callee identifier or `this.method` / `obj.method`). */
  calls: string[];
  /** JSX component tags rendered by this function/component. */
  renders: string[];
  /** Non-local identifiers referenced in body (e.g. Zod schemas parsed inside a handler). */
  valueRefs: string[];
}

export interface ExtractedFile {
  filePath: string;
  language: string;
  analysisTier: WalkthroughAnalysisTier;
  symbols: ExtractedSymbol[];
  imports: ExtractedImport[];
  exports: string[];
}

export interface FileChangeInput {
  path: string;
  oldPath?: string;
  status: WalkthroughFileStatus;
  diff: WalkthroughDiffInput;
  oldSource: string | null;
  newSource: string | null;
}

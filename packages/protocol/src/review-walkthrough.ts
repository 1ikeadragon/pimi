import { z } from "zod";

export const WalkthroughAnalysisTierSchema = z.enum(["ts-ast", "lezer-cst", "file"]);
export type WalkthroughAnalysisTier = z.infer<typeof WalkthroughAnalysisTierSchema>;

export const WalkthroughSymbolKindSchema = z.enum([
  "schema",
  "function",
  "method",
  "component",
  "class",
  "constant",
  "file",
]);
export type WalkthroughSymbolKind = z.infer<typeof WalkthroughSymbolKindSchema>;

export const WalkthroughChangeKindSchema = z.enum([
  "added",
  "removed",
  "modified",
  "signature_changed",
  "schema_changed",
]);
export type WalkthroughChangeKind = z.infer<typeof WalkthroughChangeKindSchema>;

export const WalkthroughDeltaStatusSchema = z.enum(["added", "removed", "changed", "unchanged"]);
export type WalkthroughDeltaStatus = z.infer<typeof WalkthroughDeltaStatusSchema>;

export const ContractParamDiffSchema = z.object({
  name: z.string(),
  status: WalkthroughDeltaStatusSchema,
  beforeType: z.string().optional(),
  afterType: z.string().optional(),
  optionalBefore: z.boolean().optional(),
  optionalAfter: z.boolean().optional(),
});
export type ContractParamDiff = z.infer<typeof ContractParamDiffSchema>;

export const ContractTypeDiffSchema = z.object({
  status: WalkthroughDeltaStatusSchema,
  beforeType: z.string().optional(),
  afterType: z.string().optional(),
});
export type ContractTypeDiff = z.infer<typeof ContractTypeDiffSchema>;

export const SchemaFieldDiffSchema = z.object({
  name: z.string(),
  status: WalkthroughDeltaStatusSchema,
  beforeType: z.string().optional(),
  afterType: z.string().optional(),
  optionalBefore: z.boolean().optional(),
  optionalAfter: z.boolean().optional(),
  breaking: z.boolean().optional(),
});
export type SchemaFieldDiff = z.infer<typeof SchemaFieldDiffSchema>;

export const WalkthroughSymbolNodeSchema = z.object({
  id: z.string(),
  filePath: z.string(),
  oldFilePath: z.string().optional(),
  name: z.string(),
  qualifiedName: z.string(),
  kind: WalkthroughSymbolKindSchema,
  changeKind: WalkthroughChangeKindSchema,
  analysisTier: WalkthroughAnalysisTierSchema,
  exported: z.boolean(),
  startLine: z.number().int().nonnegative(),
  endLine: z.number().int().nonnegative(),
  additions: z.number().int().nonnegative(),
  deletions: z.number().int().nonnegative(),
  inputs: z.array(ContractParamDiffSchema),
  output: ContractTypeDiffSchema.optional(),
  fields: z.array(SchemaFieldDiffSchema),
  signatureChanged: z.boolean(),
  schemaChanged: z.boolean(),
  breakingChange: z.boolean(),
  layer: z.number().int().nonnegative(),
  sccId: z.number().int().nonnegative(),
  blastRadius: z.number().int().nonnegative(),
  hunkIndices: z.array(z.number().int().nonnegative()),
});
export type WalkthroughSymbolNode = z.infer<typeof WalkthroughSymbolNodeSchema>;

export const WalkthroughEdgeKindSchema = z.enum([
  "schema_in",
  "schema_out",
  "schema_ref",
  "calls",
  "renders",
  "imports",
]);
export type WalkthroughEdgeKind = z.infer<typeof WalkthroughEdgeKindSchema>;

export const WalkthroughEdgeSchema = z.object({
  id: z.string(),
  from: z.string(),
  to: z.string(),
  kind: WalkthroughEdgeKindSchema,
  label: z.string().optional(),
  payloadType: z.string().optional(),
  isCyclic: z.boolean(),
  isCrossFile: z.boolean(),
});
export type WalkthroughEdge = z.infer<typeof WalkthroughEdgeSchema>;

export const WalkthroughFileStatusSchema = z.enum(["added", "removed", "modified", "renamed"]);
export type WalkthroughFileStatus = z.infer<typeof WalkthroughFileStatusSchema>;

export const WalkthroughFileNodeSchema = z.object({
  path: z.string(),
  oldPath: z.string().optional(),
  status: WalkthroughFileStatusSchema,
  language: z.string(),
  analysisTier: WalkthroughAnalysisTierSchema,
  additions: z.number().int().nonnegative(),
  deletions: z.number().int().nonnegative(),
  symbolIds: z.array(z.string()),
  exports: z.array(z.string()),
  schemaChangeCount: z.number().int().nonnegative(),
  signatureChangeCount: z.number().int().nonnegative(),
  layer: z.number().int().nonnegative(),
});
export type WalkthroughFileNode = z.infer<typeof WalkthroughFileNodeSchema>;

export const WalkthroughFileEdgeKindSchema = z.enum([
  "imports",
  "type_imports",
  "calls",
  "schema_flow",
]);
export type WalkthroughFileEdgeKind = z.infer<typeof WalkthroughFileEdgeKindSchema>;

export const WalkthroughFileEdgeSchema = z.object({
  id: z.string(),
  fromFile: z.string(),
  toFile: z.string(),
  kind: WalkthroughFileEdgeKindSchema,
  symbols: z.array(z.string()),
  weight: z.number().int().positive(),
  isCyclic: z.boolean(),
});
export type WalkthroughFileEdge = z.infer<typeof WalkthroughFileEdgeSchema>;

export const WalkthroughStepCategorySchema = z.enum([
  "schema",
  "core",
  "api",
  "ui",
  "test",
  "config",
]);
export type WalkthroughStepCategory = z.infer<typeof WalkthroughStepCategorySchema>;

export const WalkthroughStepSchema = z.object({
  index: z.number().int().nonnegative(),
  id: z.string(),
  title: z.string(),
  category: WalkthroughStepCategorySchema,
  summary: z.string(),
  nodeIds: z.array(z.string()),
  filePaths: z.array(z.string()),
  highlights: z.array(z.string()),
});
export type WalkthroughStep = z.infer<typeof WalkthroughStepSchema>;

export const WalkthroughCycleSchema = z.object({
  id: z.string(),
  nodeIds: z.array(z.string()),
});
export type WalkthroughCycle = z.infer<typeof WalkthroughCycleSchema>;

export const ReviewWalkthroughStatsSchema = z.object({
  totalFiles: z.number().int().nonnegative(),
  analyzedAstFiles: z.number().int().nonnegative(),
  analyzedCstFiles: z.number().int().nonnegative(),
  fileOnlyCount: z.number().int().nonnegative(),
  totalSymbols: z.number().int().nonnegative(),
  changedSymbols: z.number().int().nonnegative(),
  schemaChanges: z.number().int().nonnegative(),
  signatureChanges: z.number().int().nonnegative(),
  breakingChanges: z.number().int().nonnegative(),
  edgeCount: z.number().int().nonnegative(),
  fileEdgeCount: z.number().int().nonnegative(),
  cycleCount: z.number().int().nonnegative(),
});
export type ReviewWalkthroughStats = z.infer<typeof ReviewWalkthroughStatsSchema>;

export const ReviewWalkthroughGraphSchema = z.object({
  version: z.literal(1),
  generatedAt: z.number(),
  sourceLabel: z.string(),
  stats: ReviewWalkthroughStatsSchema,
  files: z.array(WalkthroughFileNodeSchema),
  nodes: z.array(WalkthroughSymbolNodeSchema),
  edges: z.array(WalkthroughEdgeSchema),
  fileEdges: z.array(WalkthroughFileEdgeSchema),
  steps: z.array(WalkthroughStepSchema),
  cycles: z.array(WalkthroughCycleSchema),
  truncated: z.boolean(),
  warnings: z.array(z.string()),
});
export type ReviewWalkthroughGraph = z.infer<typeof ReviewWalkthroughGraphSchema>;

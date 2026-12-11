import path from "node:path";
import type { SyntaxNode } from "@lezer/common";
import { getLanguageForFile } from "@pimi/highlight";
import type { WalkthroughSymbolKind } from "@pimi/protocol/review-walkthrough";
import type {
  ExtractedField,
  ExtractedFile,
  ExtractedImport,
  ExtractedParam,
  ExtractedSymbol,
} from "./types.js";

const FUNCTION_NODES = new Set([
  "FunctionDefinition",
  "FunctionDeclaration",
  "FunctionDecl",
  "FunctionItem",
  "MethodDeclaration",
  "MethodDefinition",
  "MethodDecl",
  "MethodItem",
]);

const SCHEMA_NODES = new Set([
  "StructItem",
  "TraitItem",
  "EnumItem",
  "TypeItem",
  "TypeSpec",
  "InterfaceDeclaration",
  "StructDeclaration",
  "RecordDeclaration",
  "EnumDeclaration",
]);

const CLASS_NODES = new Set(["ClassDefinition", "ClassDeclaration", "ClassSpecifier", "ImplItem"]);

const IMPORT_NODES = new Set([
  "ImportStatement",
  "ImportFromStatement",
  "ImportDeclaration",
  "UseDeclaration",
  "IncludeDirective",
]);

const CALL_NODES = new Set(["CallExpression", "MethodInvocation", "MacroInvocation"]);

function buildLineStarts(source: string): number[] {
  const starts = [0];
  for (let i = 0; i < source.length; i++) {
    if (source.charCodeAt(i) === 10) starts.push(i + 1);
  }
  return starts;
}

function offsetToLine(lineStarts: number[], offset: number): number {
  let lo = 0;
  let hi = lineStarts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (lineStarts[mid]! <= offset) lo = mid;
    else hi = mid - 1;
  }
  return lo + 1;
}

function sliceText(source: string, node: SyntaxNode, maxLen = 80): string {
  const text = source.slice(node.from, node.to).replace(/\s+/g, " ").trim();
  return text.length > maxLen ? `${text.slice(0, maxLen - 1)}…` : text;
}

function findIdentifierName(source: string, node: SyntaxNode): string | null {
  for (let child = node.firstChild; child; child = child.nextSibling) {
    if (
      child.name === "VariableName" ||
      child.name === "VariableDefinition" ||
      child.name === "Definition" ||
      child.name === "DefName" ||
      child.name === "TypeIdentifier" ||
      child.name === "TypeDefinition" ||
      child.name === "BoundIdentifier" ||
      child.name === "Identifier" ||
      child.name === "FieldIdentifier" ||
      child.name === "PropertyDefinition"
    ) {
      return sliceText(source, child, 60);
    }
  }
  return null;
}

const SKIP_PARAM_NAMES = new Set(["", "self", "&self", "&mut self", "cls"]);

function splitTopLevelParams(inner: string): string[] {
  let depth = 0;
  let current = "";
  const parts: string[] = [];
  for (const ch of inner) {
    if (ch === "(" || ch === "[" || ch === "<" || ch === "{") depth++;
    else if (ch === ")" || ch === "]" || ch === ">" || ch === "}") depth = Math.max(0, depth - 1);
    if (ch === "," && depth === 0) {
      parts.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

function parseSingleParam(part: string): ExtractedParam | null {
  if (SKIP_PARAM_NAMES.has(part)) return null;
  const optional = part.includes("=") || part.includes("?");
  const withoutDefault = part.split("=")[0]!.trim();
  const colonIdx = withoutDefault.indexOf(":");
  if (colonIdx > 0) {
    return {
      name: withoutDefault.slice(0, colonIdx).trim(),
      type: withoutDefault.slice(colonIdx + 1).trim() || "unknown",
      optional,
    };
  }
  const tokens = withoutDefault.split(/\s+/);
  if (tokens.length >= 2) {
    return {
      name: tokens[tokens.length - 1]!,
      type: tokens.slice(0, -1).join(" "),
      optional,
    };
  }
  return { name: withoutDefault, type: "unknown", optional };
}

function parseParamListText(raw: string): ExtractedParam[] {
  const inner = raw.replace(/^\(/, "").replace(/\)$/, "").trim();
  if (!inner) return [];
  const params: ExtractedParam[] = [];
  for (const part of splitTopLevelParams(inner)) {
    const parsed = parseSingleParam(part);
    if (parsed) params.push(parsed);
  }
  return params;
}

function extractCstCalls(source: string, node: SyntaxNode): string[] {
  const calls = new Set<string>();
  const cursor = node.cursor();
  if (!cursor.firstChild()) return [];
  do {
    if (CALL_NODES.has(cursor.name)) {
      const callee = cursor.node.firstChild;
      if (callee) {
        const text = sliceText(source, callee, 48).replace(/!$/, "");
        if (text && /^[A-Za-z_][\w.:]*$/.test(text)) {
          calls.add(text.split("::").pop()!);
        }
      }
    }
    if (cursor.firstChild()) continue;
    while (!cursor.nextSibling()) {
      if (!cursor.parent() || cursor.from <= node.from) return [...calls];
    }
  } while (cursor.from < node.to);
  return [...calls];
}

function parseGoFieldDecl(source: string, node: SyntaxNode): ExtractedField | null {
  let name: string | null = null;
  let type = "";
  for (let c = node.firstChild; c; c = c.nextSibling) {
    if (c.name === "FieldName" && !name) name = sliceText(source, c, 48);
    else if (c.name.includes("Type") || c.name === "PointerType" || c.name === "SliceType") {
      type = sliceText(source, c, 64);
    }
  }
  if (!name) return null;
  return { name, type: type || "any", optional: type.startsWith("*") };
}

function parsePythonTypedField(source: string, node: SyntaxNode): ExtractedField | null {
  let name: string | null = null;
  let typeDef: string | null = null;
  for (let c = node.firstChild; c; c = c.nextSibling) {
    if (c.name === "VariableName" && !name) name = sliceText(source, c, 48);
    else if (c.name === "TypeDef") {
      typeDef = sliceText(source, c, 64).replace(/^:\s*/, "");
    }
  }
  if (!name || !typeDef) return null;
  return {
    name,
    type: typeDef,
    optional: typeDef.includes("Optional[") || typeDef.includes("None"),
  };
}

function parseCstFieldNode(source: string, node: SyntaxNode): ExtractedField | null {
  if (node.name === "EnumVariant") {
    const vName = findIdentifierName(source, node);
    return vName ? { name: vName, type: "variant", optional: false } : null;
  }
  if (node.name === "FieldDecl") return parseGoFieldDecl(source, node);
  if (node.name === "AssignStatement") return parsePythonTypedField(source, node);
  if (node.name !== "FieldDeclaration" && node.name !== "PropertyDeclaration") return null;
  const text = sliceText(source, node, 72).replace(/[;,]+$/, "");
  const colon = text.indexOf(":");
  if (colon > 0) {
    return {
      name: text
        .slice(0, colon)
        .replace(/^pub\s+/, "")
        .trim(),
      type: text.slice(colon + 1).trim(),
      optional: text.includes("Option<") || text.includes("?"),
    };
  }
  const parts = text.split(/\s+/);
  if (parts.length < 2) return null;
  return {
    name: parts[parts.length - 1]!,
    type: parts.slice(0, -1).join(" "),
    optional: false,
  };
}

function extractCstFields(source: string, node: SyntaxNode): ExtractedField[] {
  const fields: ExtractedField[] = [];
  const cursor = node.cursor();
  if (!cursor.firstChild()) return fields;
  do {
    const field = parseCstFieldNode(source, cursor.node);
    if (field) fields.push(field);
    if (cursor.firstChild()) continue;
    while (!cursor.nextSibling()) {
      if (!cursor.parent() || cursor.from <= node.from) return fields;
    }
  } while (cursor.from < node.to);
  return fields;
}

function extractCstParamsAndReturn(
  source: string,
  node: SyntaxNode,
): { inputs: ExtractedParam[]; outputType?: string } {
  let inputs: ExtractedParam[] = [];
  let outputType: string | undefined;
  for (let child = node.firstChild; child; child = child.nextSibling) {
    if (
      child.name === "ParamList" ||
      child.name === "ParameterList" ||
      child.name === "Parameters" ||
      child.name === "FormalParameters"
    ) {
      inputs = parseParamListText(source.slice(child.from, child.to));
    } else if (
      child.name === "TypeAnnotation" ||
      child.name === "TypeDef" ||
      child.name === "ReturnType" ||
      child.name === "TypeName" ||
      child.name === "TypeIdentifier"
    ) {
      outputType = sliceText(source, child, 72).replace(/^->\s*|^:\s*/, "");
    }
  }
  return { inputs, outputType };
}

function extractCstImport(source: string, node: SyntaxNode): ExtractedImport | null {
  const raw = sliceText(source, node, 120);
  const cleaned = raw
    .replace(/^(from|import|use|#include)\s+/, "")
    .replace(/;$/, "")
    .trim();
  if (!cleaned) return null;
  const specifier = cleaned.split(/\s+/)[0]!.replace(/^['"<]|['">]$/g, "");
  return { specifier, isTypeOnly: false, bindings: [] };
}

function languageName(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase().replace(/^\./, "");
  return ext || path.basename(filePath).toLowerCase();
}

/**
 * Parses a non-TS source file using `@pimi/highlight`'s shipped Lezer LR CST parser.
 * Returns `null` if no real LR parser exists for the file (caller falls back honestly to `"file"`).
 */
export function analyzeWithLezerCst(filePath: string, source: string): ExtractedFile | null {
  const lang = getLanguageForFile(filePath);
  if (!lang?.parser) return null;

  const tree = lang.parser.parse(source);
  const lineStarts = buildLineStarts(source);
  const symbols: ExtractedSymbol[] = [];
  const imports: ExtractedImport[] = [];
  const exports = new Set<string>();

  const walk = (node: SyntaxNode, enclosingClass?: string) => {
    for (let child = node.firstChild; child; child = child.nextSibling) {
      if (IMPORT_NODES.has(child.name)) {
        const imp = extractCstImport(source, child);
        if (imp) imports.push(imp);
        continue;
      }

      if (FUNCTION_NODES.has(child.name)) {
        const name = findIdentifierName(source, child);
        if (name) {
          const { inputs, outputType } = extractCstParamsAndReturn(source, child);
          const calls = extractCstCalls(source, child);
          const kind: WalkthroughSymbolKind = enclosingClass ? "method" : "function";
          const qualifiedName = enclosingClass ? `${enclosingClass}.${name}` : name;
          const exported = !name.startsWith("_");
          if (exported && !enclosingClass) exports.add(name);
          symbols.push({
            name,
            qualifiedName,
            kind,
            exported,
            startLine: offsetToLine(lineStarts, child.from),
            endLine: offsetToLine(lineStarts, child.to),
            inputs,
            outputType,
            fields: [],
            inputTypeRefs: inputs.map((i) => i.type).filter((t) => /^[A-Z]/.test(t)),
            outputTypeRefs: outputType && /^[A-Z]/.test(outputType) ? [outputType] : [],
            schemaTypeRefs: [],
            calls,
            renders: [],
            valueRefs: [],
          });
        }
        continue;
      }

      if (SCHEMA_NODES.has(child.name)) {
        const name = findIdentifierName(source, child);
        if (name) {
          const fields = extractCstFields(source, child);
          exports.add(name);
          symbols.push({
            name,
            qualifiedName: name,
            kind: "schema",
            exported: true,
            startLine: offsetToLine(lineStarts, child.from),
            endLine: offsetToLine(lineStarts, child.to),
            inputs: [],
            outputType: child.name.replace(/Item$|Declaration$|Spec$/, "").toLowerCase(),
            fields,
            inputTypeRefs: [],
            outputTypeRefs: [],
            schemaTypeRefs: fields.map((f) => f.type).filter((t) => /^[A-Z]/.test(t)),
            calls: [],
            renders: [],
            valueRefs: [],
          });
        }
        continue;
      }

      if (CLASS_NODES.has(child.name)) {
        const className = findIdentifierName(source, child);
        if (className) {
          exports.add(className);
          symbols.push({
            name: className,
            qualifiedName: className,
            kind: "class",
            exported: true,
            startLine: offsetToLine(lineStarts, child.from),
            endLine: offsetToLine(lineStarts, child.to),
            inputs: [],
            fields: extractCstFields(source, child),
            inputTypeRefs: [],
            outputTypeRefs: [],
            schemaTypeRefs: [],
            calls: [],
            renders: [],
            valueRefs: [],
          });
          walk(child, className);
          continue;
        }
      }

      walk(child, enclosingClass);
    }
  };

  walk(tree.topNode);
  return {
    filePath,
    language: languageName(filePath),
    analysisTier: "lezer-cst",
    symbols,
    imports,
    exports: [...exports],
  };
}

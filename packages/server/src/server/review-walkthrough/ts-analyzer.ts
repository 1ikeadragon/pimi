import path from "node:path";
import ts from "typescript";
import type { WalkthroughSymbolKind } from "@pimi/protocol/review-walkthrough";
import type {
  ExtractedField,
  ExtractedFile,
  ExtractedImport,
  ExtractedImportBinding,
  ExtractedParam,
  ExtractedSymbol,
} from "./types.js";

const TS_EXTENSIONS = new Set([".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"]);

const BUILTIN_TYPE_NAMES = new Set([
  "Array",
  "ReadonlyArray",
  "Promise",
  "Record",
  "Partial",
  "Required",
  "Readonly",
  "Pick",
  "Omit",
  "Exclude",
  "Extract",
  "NonNullable",
  "ReturnType",
  "Parameters",
  "Awaited",
  "Map",
  "Set",
  "WeakMap",
  "WeakSet",
  "Date",
  "RegExp",
  "Error",
  "Buffer",
  "Uint8Array",
  "URL",
  "JSX",
  "React",
  "ReactNode",
  "ReactElement",
  "FC",
  "FunctionComponent",
  "ComponentProps",
  "CSSProperties",
]);

const ZOD_SCHEMA_METHODS = new Set([
  "object",
  "strictObject",
  "looseObject",
  "discriminatedUnion",
  "union",
  "intersection",
  "enum",
  "nativeEnum",
  "array",
  "record",
  "tuple",
  "string",
  "number",
  "boolean",
  "literal",
  "custom",
]);

export function isTypeScriptAnalyzable(filePath: string): boolean {
  return TS_EXTENSIONS.has(path.extname(filePath).toLowerCase());
}

function scriptKindForPath(filePath: string): ts.ScriptKind {
  switch (path.extname(filePath).toLowerCase()) {
    case ".tsx":
      return ts.ScriptKind.TSX;
    case ".jsx":
      return ts.ScriptKind.JSX;
    case ".js":
    case ".mjs":
    case ".cjs":
      return ts.ScriptKind.JS;
    default:
      return ts.ScriptKind.TS;
  }
}

function languageForPath(filePath: string): string {
  switch (path.extname(filePath).toLowerCase()) {
    case ".tsx":
      return "tsx";
    case ".jsx":
      return "jsx";
    case ".js":
    case ".mjs":
    case ".cjs":
      return "javascript";
    default:
      return "typescript";
  }
}

function compactText(text: string, maxLen = 96): string {
  const normalized = text.replace(/\s+/g, " ").trim();
  return normalized.length > maxLen ? `${normalized.slice(0, maxLen - 1)}…` : normalized;
}

function lineSpan(sf: ts.SourceFile, node: ts.Node): { startLine: number; endLine: number } {
  const start = sf.getLineAndCharacterOfPosition(node.getStart(sf));
  const end = sf.getLineAndCharacterOfPosition(node.getEnd());
  return { startLine: start.line + 1, endLine: end.line + 1 };
}

function hasExportModifier(node: ts.Node): boolean {
  if (!ts.canHaveModifiers(node)) return false;
  const mods = ts.getModifiers(node);
  return Boolean(mods?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword));
}

function isAsyncNode(node: ts.Node): boolean {
  if (!ts.canHaveModifiers(node)) return false;
  const mods = ts.getModifiers(node);
  return Boolean(mods?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword));
}

function collectTypeRefs(node: ts.Node | undefined, out: Set<string>): void {
  if (!node) return;
  if (ts.isTypeReferenceNode(node)) {
    let name = "";
    if (ts.isIdentifier(node.typeName)) name = node.typeName.text;
    else if (ts.isQualifiedName(node.typeName)) name = node.typeName.right.text;
    if (name && !BUILTIN_TYPE_NAMES.has(name)) out.add(name);
    if (node.typeArguments) {
      for (const arg of node.typeArguments) collectTypeRefs(arg, out);
    }
    return;
  }
  if (ts.isExpressionWithTypeArguments(node)) {
    if (ts.isIdentifier(node.expression) && !BUILTIN_TYPE_NAMES.has(node.expression.text)) {
      out.add(node.expression.text);
    }
  }
  ts.forEachChild(node, (child) => collectTypeRefs(child, out));
}

function extractParams(
  sf: ts.SourceFile,
  params: ts.NodeArray<ts.ParameterDeclaration>,
): { inputs: ExtractedParam[]; typeRefs: string[] } {
  const inputs: ExtractedParam[] = [];
  const refs = new Set<string>();
  for (const param of params) {
    const rawName = param.name.getText(sf);
    const name = ts.isIdentifier(param.name) ? param.name.text : compactText(rawName, 40);
    let type = "unknown";
    if (param.type) type = compactText(param.type.getText(sf));
    else if (param.initializer) type = inferLiteralType(param.initializer);
    if (param.type) collectTypeRefs(param.type, refs);
    inputs.push({
      name,
      type,
      optional: Boolean(param.questionToken || param.initializer),
    });
  }
  return { inputs, typeRefs: [...refs] };
}

function inferLiteralType(expr: ts.Expression): string {
  if (ts.isStringLiteral(expr) || ts.isNoSubstitutionTemplateLiteral(expr)) return "string";
  if (ts.isNumericLiteral(expr)) return "number";
  if (expr.kind === ts.SyntaxKind.TrueKeyword || expr.kind === ts.SyntaxKind.FalseKeyword) {
    return "boolean";
  }
  if (ts.isArrayLiteralExpression(expr)) return "array";
  if (ts.isObjectLiteralExpression(expr)) {
    const keys = expr.properties
      .filter(
        (p): p is ts.PropertyAssignment | ts.ShorthandPropertyAssignment =>
          ts.isPropertyAssignment(p) || ts.isShorthandPropertyAssignment(p),
      )
      .map((p) => p.name.getText())
      .slice(0, 5);
    return keys.length ? `{ ${keys.join(", ")} }` : "object";
  }
  return "unknown";
}

function inferReturnTypeFromBody(
  body: ts.ConciseBody | undefined,
  isAsync: boolean,
): string | undefined {
  if (!body) return undefined;
  if (!ts.isBlock(body)) {
    const exprType = inferExprReturnShape(body);
    return isAsync ? `Promise<${exprType}>` : exprType;
  }
  let sawJsx = false;
  let sawObject: string | null = null;
  let sawValue = false;
  const visit = (node: ts.Node): void => {
    if (
      ts.isFunctionDeclaration(node) ||
      ts.isFunctionExpression(node) ||
      ts.isArrowFunction(node)
    ) {
      return;
    }
    if (ts.isReturnStatement(node) && node.expression) {
      sawValue = true;
      const shape = inferExprReturnShape(node.expression);
      if (shape === "JSX.Element") sawJsx = true;
      else if (shape.startsWith("{ ") && !sawObject) sawObject = shape;
    }
    ts.forEachChild(node, visit);
  };
  visit(body);
  if (sawJsx) return isAsync ? "Promise<JSX.Element>" : "JSX.Element";
  if (sawObject) return isAsync ? `Promise<${sawObject}>` : sawObject;
  if (!sawValue) return isAsync ? "Promise<void>" : "void";
  return isAsync ? "Promise<unknown>" : undefined;
}

function inferExprReturnShape(expr: ts.Expression): string {
  const unwrapped = ts.isParenthesizedExpression(expr) ? expr.expression : expr;
  if (
    ts.isJsxElement(unwrapped) ||
    ts.isJsxSelfClosingElement(unwrapped) ||
    ts.isJsxFragment(unwrapped)
  ) {
    return "JSX.Element";
  }
  if (ts.isConditionalExpression(unwrapped)) {
    const a = inferExprReturnShape(unwrapped.whenTrue);
    const b = inferExprReturnShape(unwrapped.whenFalse);
    return a === "JSX.Element" || b === "JSX.Element" ? "JSX.Element" : a;
  }
  if (ts.isObjectLiteralExpression(unwrapped)) return inferLiteralType(unwrapped);
  if (ts.isNewExpression(unwrapped) && ts.isIdentifier(unwrapped.expression)) {
    return unwrapped.expression.text;
  }
  return inferLiteralType(unwrapped);
}

function collectBodyInteractions(
  body: ts.Node | undefined,
  paramNames: Set<string>,
  enclosingClass?: string,
): { calls: string[]; renders: string[]; valueRefs: string[] } {
  const calls = new Set<string>();
  const renders = new Set<string>();
  const valueRefs = new Set<string>();
  const locals = new Set<string>(paramNames);
  if (!body) return { calls: [], renders: [], valueRefs: [] };

  const recordBindingNames = (name: ts.BindingName) => {
    if (ts.isIdentifier(name)) locals.add(name.text);
    else if (ts.isObjectBindingPattern(name) || ts.isArrayBindingPattern(name)) {
      for (const el of name.elements) {
        if (ts.isBindingElement(el)) recordBindingNames(el.name);
      }
    }
  };

  const visit = (node: ts.Node): void => {
    if (ts.isVariableDeclaration(node)) recordBindingNames(node.name);
    if (ts.isCallExpression(node)) {
      const target = extractCalleeName(node.expression, enclosingClass);
      if (target) calls.add(target);
    } else if (ts.isNewExpression(node)) {
      if (ts.isIdentifier(node.expression)) calls.add(node.expression.text);
    } else if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const tag = node.tagName.getText();
      if (/^[A-Z]/.test(tag)) renders.add(tag.split(".")[0]!);
    } else if (ts.isIdentifier(node)) {
      const parent = node.parent;
      const isPropName =
        (ts.isPropertyAccessExpression(parent) && parent.name === node) ||
        (ts.isPropertyAssignment(parent) && parent.name === node) ||
        (ts.isBindingElement(parent) && parent.name === node);
      if (!isPropName && !locals.has(node.text)) {
        valueRefs.add(node.text);
      }
    }
    ts.forEachChild(node, visit);
  };

  visit(body);
  return { calls: [...calls], renders: [...renders], valueRefs: [...valueRefs] };
}

function extractCalleeName(expr: ts.Expression, enclosingClass?: string): string | null {
  if (ts.isIdentifier(expr)) return expr.text;
  if (ts.isPropertyAccessExpression(expr)) {
    if (expr.expression.kind === ts.SyntaxKind.ThisKeyword && enclosingClass) {
      return `${enclosingClass}.${expr.name.text}`;
    }
    if (ts.isIdentifier(expr.expression)) {
      return `${expr.expression.text}.${expr.name.text}`;
    }
    return expr.name.text;
  }
  return null;
}

function extractTypeMembers(
  sf: ts.SourceFile,
  members: ts.NodeArray<ts.TypeElement>,
): { fields: ExtractedField[]; refs: string[] } {
  const fields: ExtractedField[] = [];
  const refs = new Set<string>();
  for (const member of members) {
    if (ts.isPropertySignature(member) && member.name) {
      const name = member.name.getText(sf).replace(/^['"]|['"]$/g, "");
      const type = member.type ? compactText(member.type.getText(sf)) : "unknown";
      collectTypeRefs(member.type, refs);
      fields.push({ name, type, optional: Boolean(member.questionToken) });
    } else if (ts.isMethodSignature(member) && member.name) {
      const name = member.name.getText(sf).replace(/^['"]|['"]$/g, "");
      const { inputs, typeRefs } = extractParams(sf, member.parameters);
      for (const r of typeRefs) refs.add(r);
      const ret = member.type ? compactText(member.type.getText(sf)) : "void";
      collectTypeRefs(member.type, refs);
      fields.push({
        name,
        type: `(${inputs.map((i) => `${i.name}: ${i.type}`).join(", ")}) => ${ret}`,
        optional: Boolean(member.questionToken),
      });
    }
  }
  return { fields, refs: [...refs] };
}

function isZodExpression(expr: ts.Expression): boolean {
  let current: ts.Expression = expr;
  while (ts.isCallExpression(current)) {
    if (ts.isPropertyAccessExpression(current.expression)) {
      const obj = current.expression.expression;
      const method = current.expression.name.text;
      if (ts.isIdentifier(obj) && obj.text === "z" && ZOD_SCHEMA_METHODS.has(method)) {
        return true;
      }
      current = obj;
      continue;
    }
    break;
  }
  return false;
}

const ZOD_PASSTHROUGH_MODIFIERS = new Set([
  "describe",
  "min",
  "max",
  "int",
  "nonnegative",
  "positive",
  "regex",
  "trim",
  "refine",
  "transform",
]);
const ZOD_OPTIONAL_MODIFIERS = new Set(["optional", "default", "catch"]);
const ZOD_PRIMITIVE_METHODS = new Set(["string", "number", "boolean"]);

function unwrapZodModifiers(expr: ts.Expression): {
  core: ts.Expression;
  optional: boolean;
  modifiers: string[];
} {
  let optional = false;
  let current: ts.Expression = expr;
  const modifiers: string[] = [];
  while (ts.isCallExpression(current) && ts.isPropertyAccessExpression(current.expression)) {
    const method = current.expression.name.text;
    const base = current.expression.expression;
    if (ZOD_OPTIONAL_MODIFIERS.has(method)) {
      optional = true;
      current = base;
    } else if (method === "nullable") {
      modifiers.push("null");
      current = base;
    } else if (ZOD_PASSTHROUGH_MODIFIERS.has(method)) {
      current = base;
    } else {
      break;
    }
  }
  return { core: current, optional, modifiers };
}

function describeZodCallCore(
  sf: ts.SourceFile,
  call: ts.CallExpression,
  method: string,
  refs: Set<string>,
): string {
  const arg0 = call.arguments[0];
  if (method === "array" && arg0) return `${describeZodExpression(sf, arg0, refs).type}[]`;
  if (method === "literal" && arg0) return compactText(arg0.getText(sf), 40);
  if (method === "enum" && arg0) return `enum(${compactText(arg0.getText(sf), 48)})`;
  if (ZOD_PRIMITIVE_METHODS.has(method)) return method;
  if (method === "object" || method === "strictObject") {
    if (arg0 && ts.isObjectLiteralExpression(arg0)) {
      for (const prop of arg0.properties) {
        if (ts.isPropertyAssignment(prop)) describeZodExpression(sf, prop.initializer, refs);
      }
    }
    return "object";
  }
  if (method === "union" || method === "discriminatedUnion") {
    const arrArg = method === "discriminatedUnion" ? call.arguments[1] : arg0;
    if (arrArg && ts.isArrayLiteralExpression(arrArg)) {
      const parts = arrArg.elements.map((el) => describeZodExpression(sf, el, refs).type);
      return compactText(parts.join(" | "), 72);
    }
  }
  return compactText(call.getText(sf), 72);
}

function describeZodExpression(
  sf: ts.SourceFile,
  expr: ts.Expression,
  refs: Set<string>,
): { type: string; optional: boolean } {
  const { core: current, optional, modifiers } = unwrapZodModifiers(expr);
  let core = compactText(current.getText(sf), 72);
  if (ts.isIdentifier(current)) {
    refs.add(current.text);
    core = current.text;
  } else if (ts.isCallExpression(current) && ts.isPropertyAccessExpression(current.expression)) {
    core = describeZodCallCore(sf, current, current.expression.name.text, refs);
  }
  const type = modifiers.length ? `${core} | ${modifiers.join(" | ")}` : core;
  return { type, optional };
}

function extractZodFields(
  sf: ts.SourceFile,
  expr: ts.Expression,
): { fields: ExtractedField[]; refs: string[] } {
  const fields: ExtractedField[] = [];
  const refs = new Set<string>();
  let current: ts.Expression = expr;
  while (ts.isCallExpression(current) && ts.isPropertyAccessExpression(current.expression)) {
    const method = current.expression.name.text;
    if (
      (method === "object" || method === "strictObject" || method === "looseObject") &&
      current.arguments[0] &&
      ts.isObjectLiteralExpression(current.arguments[0])
    ) {
      for (const prop of current.arguments[0].properties) {
        if (ts.isPropertyAssignment(prop)) {
          const name = prop.name.getText(sf).replace(/^['"]|['"]$/g, "");
          const desc = describeZodExpression(sf, prop.initializer, refs);
          fields.push({ name, type: desc.type, optional: desc.optional });
        } else if (ts.isSpreadAssignment(prop) && ts.isIdentifier(prop.expression)) {
          refs.add(prop.expression.text);
          fields.push({
            name: `...${prop.expression.text}`,
            type: prop.expression.text,
            optional: false,
          });
        }
      }
      return { fields, refs: [...refs] };
    }
    if (
      method === "enum" &&
      current.arguments[0] &&
      ts.isArrayLiteralExpression(current.arguments[0])
    ) {
      for (const el of current.arguments[0].elements) {
        fields.push({
          name: el.getText(sf).replace(/^['"]|['"]$/g, ""),
          type: "literal",
          optional: false,
        });
      }
      return { fields, refs: [...refs] };
    }
    if (
      method === "discriminatedUnion" &&
      current.arguments[1] &&
      ts.isArrayLiteralExpression(current.arguments[1])
    ) {
      for (const el of current.arguments[1].elements) {
        const desc = describeZodExpression(sf, el, refs);
        fields.push({ name: desc.type, type: "variant", optional: false });
      }
      return { fields, refs: [...refs] };
    }
    current = current.expression.expression;
  }
  describeZodExpression(sf, expr, refs);
  return { fields, refs: [...refs] };
}

function unwrapFunctionInitializer(
  expr: ts.Expression,
): ts.ArrowFunction | ts.FunctionExpression | null {
  if (ts.isArrowFunction(expr) || ts.isFunctionExpression(expr)) return expr;
  if (ts.isParenthesizedExpression(expr)) return unwrapFunctionInitializer(expr.expression);
  if (ts.isCallExpression(expr) && expr.arguments[0]) {
    const fn = unwrapFunctionInitializer(expr.arguments[0]);
    if (fn) return fn;
  }
  return null;
}

function classifyCallableKind(
  name: string,
  outputType: string | undefined,
  renders: string[],
): WalkthroughSymbolKind {
  if (/^[A-Z]/.test(name) && (outputType?.includes("JSX") || renders.length > 0)) {
    return "component";
  }
  return "function";
}

function extractFunctionLike(
  sf: ts.SourceFile,
  node: ts.Node,
  name: string,
  qualifiedName: string,
  params: ts.NodeArray<ts.ParameterDeclaration>,
  returnTypeNode: ts.TypeNode | undefined,
  body: ts.ConciseBody | undefined,
  exported: boolean,
  forcedKind?: WalkthroughSymbolKind,
  enclosingClass?: string,
): ExtractedSymbol {
  const span = lineSpan(sf, node);
  const { inputs, typeRefs: inputTypeRefs } = extractParams(sf, params);
  const outputRefs = new Set<string>();
  const outputType = returnTypeNode
    ? compactText(returnTypeNode.getText(sf))
    : inferReturnTypeFromBody(body, isAsyncNode(node));
  if (returnTypeNode) collectTypeRefs(returnTypeNode, outputRefs);
  const paramNames = new Set(inputs.map((i) => i.name));
  const { calls, renders, valueRefs } = collectBodyInteractions(body, paramNames, enclosingClass);
  const kind = forcedKind ?? classifyCallableKind(name, outputType, renders);
  return {
    name,
    qualifiedName,
    kind,
    exported,
    startLine: span.startLine,
    endLine: span.endLine,
    inputs,
    outputType,
    fields: [],
    inputTypeRefs,
    outputTypeRefs: [...outputRefs],
    schemaTypeRefs: [],
    calls,
    renders,
    valueRefs,
  };
}

function extractImportDecl(stmt: ts.ImportDeclaration): ExtractedImport | null {
  if (!ts.isStringLiteral(stmt.moduleSpecifier)) return null;
  const specifier = stmt.moduleSpecifier.text;
  const clause = stmt.importClause;
  if (!clause) return { specifier, isTypeOnly: false, bindings: [] };
  const bindings: ExtractedImportBinding[] = [];
  const clauseTypeOnly = clause.isTypeOnly;
  if (clause.name) {
    bindings.push({ local: clause.name.text, imported: "default", isTypeOnly: clauseTypeOnly });
  }
  if (clause.namedBindings) {
    if (ts.isNamespaceImport(clause.namedBindings)) {
      bindings.push({
        local: clause.namedBindings.name.text,
        imported: "*",
        isTypeOnly: clauseTypeOnly,
      });
    } else {
      for (const el of clause.namedBindings.elements) {
        bindings.push({
          local: el.name.text,
          imported: el.propertyName ? el.propertyName.text : el.name.text,
          isTypeOnly: clauseTypeOnly || el.isTypeOnly,
        });
      }
    }
  }
  return { specifier, isTypeOnly: clauseTypeOnly, bindings };
}

function extractClassDecl(
  sf: ts.SourceFile,
  stmt: ts.ClassDeclaration,
  symbols: ExtractedSymbol[],
  exports: Set<string>,
): void {
  const className = stmt.name?.text ?? "AnonymousClass";
  const exported = hasExportModifier(stmt);
  if (exported) exports.add(className);
  const span = lineSpan(sf, stmt);
  const fields: ExtractedField[] = [];
  const schemaRefs = new Set<string>();
  if (stmt.heritageClauses) {
    for (const h of stmt.heritageClauses) collectTypeRefs(h, schemaRefs);
  }
  for (const member of stmt.members) {
    if (ts.isPropertyDeclaration(member) && member.name) {
      const name = member.name.getText(sf).replace(/^['"]|['"]$/g, "");
      let type = "unknown";
      if (member.type) type = compactText(member.type.getText(sf));
      else if (member.initializer) type = inferLiteralType(member.initializer);
      collectTypeRefs(member.type, schemaRefs);
      fields.push({ name, type, optional: Boolean(member.questionToken) });
    } else if (ts.isMethodDeclaration(member) && member.name) {
      const methodName = member.name.getText(sf).replace(/^['"]|['"]$/g, "");
      symbols.push(
        extractFunctionLike(
          sf,
          member,
          methodName,
          `${className}.${methodName}`,
          member.parameters,
          member.type,
          member.body,
          exported,
          "method",
          className,
        ),
      );
    } else if (ts.isConstructorDeclaration(member)) {
      symbols.push(
        extractFunctionLike(
          sf,
          member,
          "constructor",
          `${className}.constructor`,
          member.parameters,
          undefined,
          member.body,
          exported,
          "method",
          className,
        ),
      );
    }
  }
  symbols.push({
    name: className,
    qualifiedName: className,
    kind: "class",
    exported,
    startLine: span.startLine,
    endLine: span.endLine,
    inputs: [],
    fields,
    inputTypeRefs: [],
    outputTypeRefs: [],
    schemaTypeRefs: [...schemaRefs],
    calls: [],
    renders: [],
    valueRefs: [],
  });
}

function extractVariableStmt(
  sf: ts.SourceFile,
  stmt: ts.VariableStatement,
  symbols: ExtractedSymbol[],
  exports: Set<string>,
): void {
  const exported = hasExportModifier(stmt);
  for (const decl of stmt.declarationList.declarations) {
    if (!ts.isIdentifier(decl.name) || !decl.initializer) continue;
    const name = decl.name.text;
    if (exported) exports.add(name);
    const span = lineSpan(sf, stmt);

    const fn = unwrapFunctionInitializer(decl.initializer);
    if (fn) {
      symbols.push(
        extractFunctionLike(sf, stmt, name, name, fn.parameters, fn.type, fn.body, exported),
      );
      continue;
    }

    if (isZodExpression(decl.initializer)) {
      const { fields, refs } = extractZodFields(sf, decl.initializer);
      symbols.push({
        name,
        qualifiedName: name,
        kind: "schema",
        exported,
        startLine: span.startLine,
        endLine: span.endLine,
        inputs: [],
        outputType: "ZodSchema",
        fields,
        inputTypeRefs: [],
        outputTypeRefs: [],
        schemaTypeRefs: refs,
        calls: [],
        renders: [],
        valueRefs: refs,
      });
      continue;
    }

    if (exported || span.endLine - span.startLine >= 3) {
      const refs = new Set<string>();
      collectTypeRefs(decl.type, refs);
      const { calls, renders, valueRefs } = collectBodyInteractions(decl.initializer, new Set());
      symbols.push({
        name,
        qualifiedName: name,
        kind: "constant",
        exported,
        startLine: span.startLine,
        endLine: span.endLine,
        inputs: [],
        outputType: decl.type
          ? compactText(decl.type.getText(sf))
          : inferLiteralType(decl.initializer),
        fields: [],
        inputTypeRefs: [],
        outputTypeRefs: [...refs],
        schemaTypeRefs: [],
        calls,
        renders,
        valueRefs,
      });
    }
  }
}

function extractExportDecl(
  stmt: ts.ExportDeclaration,
  imports: ExtractedImport[],
  exports: Set<string>,
): void {
  if (!stmt.moduleSpecifier || !ts.isStringLiteral(stmt.moduleSpecifier)) return;
  const bindings: ExtractedImportBinding[] = [];
  if (stmt.exportClause && ts.isNamedExports(stmt.exportClause)) {
    for (const el of stmt.exportClause.elements) {
      const name = el.name.text;
      exports.add(name);
      bindings.push({
        local: name,
        imported: el.propertyName ? el.propertyName.text : name,
        isTypeOnly: stmt.isTypeOnly || el.isTypeOnly,
      });
    }
  }
  imports.push({
    specifier: stmt.moduleSpecifier.text,
    isTypeOnly: stmt.isTypeOnly,
    bindings,
  });
}

function extractSchemaStatement(
  sf: ts.SourceFile,
  stmt: ts.InterfaceDeclaration | ts.TypeAliasDeclaration | ts.EnumDeclaration,
  symbols: ExtractedSymbol[],
  exports: Set<string>,
): void {
  const exported = hasExportModifier(stmt);
  const name = stmt.name.text;
  if (exported) exports.add(name);
  const span = lineSpan(sf, stmt);

  if (ts.isInterfaceDeclaration(stmt)) {
    const { fields, refs } = extractTypeMembers(sf, stmt.members);
    const allRefs = new Set(refs);
    for (const h of stmt.heritageClauses ?? []) collectTypeRefs(h, allRefs);
    symbols.push({
      name,
      qualifiedName: name,
      kind: "schema",
      exported,
      startLine: span.startLine,
      endLine: span.endLine,
      inputs: [],
      outputType: "interface",
      fields,
      inputTypeRefs: [],
      outputTypeRefs: [],
      schemaTypeRefs: [...allRefs],
      calls: [],
      renders: [],
      valueRefs: [],
    });
    return;
  }

  if (ts.isTypeAliasDeclaration(stmt)) {
    const refs = new Set<string>();
    collectTypeRefs(stmt.type, refs);
    const fields = ts.isTypeLiteralNode(stmt.type)
      ? extractTypeMembers(sf, stmt.type.members).fields
      : [];
    symbols.push({
      name,
      qualifiedName: name,
      kind: "schema",
      exported,
      startLine: span.startLine,
      endLine: span.endLine,
      inputs: [],
      outputType: compactText(stmt.type.getText(sf), 80),
      fields,
      inputTypeRefs: [],
      outputTypeRefs: [],
      schemaTypeRefs: [...refs],
      calls: [],
      renders: [],
      valueRefs: [],
    });
    return;
  }

  const fields: ExtractedField[] = stmt.members.map((m) => ({
    name: m.name.getText(sf).replace(/^['"]|['"]$/g, ""),
    type: m.initializer ? compactText(m.initializer.getText(sf), 40) : "enum",
    optional: false,
  }));
  symbols.push({
    name,
    qualifiedName: name,
    kind: "schema",
    exported,
    startLine: span.startLine,
    endLine: span.endLine,
    inputs: [],
    outputType: "enum",
    fields,
    inputTypeRefs: [],
    outputTypeRefs: [],
    schemaTypeRefs: [],
    calls: [],
    renders: [],
    valueRefs: [],
  });
}

/** Parses a TypeScript / JavaScript file with the full TS Compiler API and extracts AST contracts. */
export function analyzeTypeScriptFile(filePath: string, source: string): ExtractedFile {
  const sf = ts.createSourceFile(
    filePath,
    source,
    ts.ScriptTarget.Latest,
    true,
    scriptKindForPath(filePath),
  );
  const symbols: ExtractedSymbol[] = [];
  const imports: ExtractedImport[] = [];
  const exports = new Set<string>();

  for (const stmt of sf.statements) {
    if (ts.isImportDeclaration(stmt)) {
      const imp = extractImportDecl(stmt);
      if (imp) imports.push(imp);
    } else if (ts.isExportDeclaration(stmt)) {
      extractExportDecl(stmt, imports, exports);
    } else if (ts.isFunctionDeclaration(stmt) && stmt.name) {
      const exported = hasExportModifier(stmt);
      if (exported) exports.add(stmt.name.text);
      symbols.push(
        extractFunctionLike(
          sf,
          stmt,
          stmt.name.text,
          stmt.name.text,
          stmt.parameters,
          stmt.type,
          stmt.body,
          exported,
        ),
      );
    } else if (
      ts.isInterfaceDeclaration(stmt) ||
      ts.isTypeAliasDeclaration(stmt) ||
      ts.isEnumDeclaration(stmt)
    ) {
      extractSchemaStatement(sf, stmt, symbols, exports);
    } else if (ts.isClassDeclaration(stmt)) {
      extractClassDecl(sf, stmt, symbols, exports);
    } else if (ts.isVariableStatement(stmt)) {
      extractVariableStmt(sf, stmt, symbols, exports);
    }
  }

  return {
    filePath,
    language: languageForPath(filePath),
    analysisTier: "ts-ast",
    symbols,
    imports,
    exports: [...exports],
  };
}

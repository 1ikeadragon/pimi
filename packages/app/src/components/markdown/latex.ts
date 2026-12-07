// Pimi. PolyForm-Noncommercial-1.0.0.
export interface TextRange {
  start: number;
  end: number;
}

const MATH_FENCE_LANGS = new Set(["math", "katex"]);

function isEscaped(source: string, index: number): boolean {
  let slashes = 0;
  for (let i = index - 1; i >= 0 && source[i] === "\\"; i--) slashes++;
  return (slashes & 1) === 1;
}

function matchFenceOpen(line: string): { marker: string; char: string; info: string } | null {
  const match = /^[ \t]{0,3}(`{3,}|~{3,})([^\r\n]*)$/.exec(line);
  if (!match) return null;
  const marker = match[1];
  const info = match[2].trim();
  if (marker[0] === "`" && info.includes("`")) return null;
  return { marker, char: marker[0], info };
}

function isFenceClose(line: string, char: string, minLen: number): boolean {
  const trimmed = line.trim();
  if (trimmed.length < minLen) return false;
  for (let i = 0; i < trimmed.length; i++) {
    if (trimmed[i] !== char) return false;
  }
  return true;
}

function findInlineCodeEnd(source: string, start: number, tickLen: number): number {
  let pos = start + tickLen;
  while (pos < source.length) {
    const next = source.indexOf("`", pos);
    if (next === -1) return -1;
    let run = 1;
    while (source[next + run] === "`") run++;
    if (run === tickLen) return next + run;
    pos = next + run;
  }
  return -1;
}

function findBackslashClose(
  source: string,
  start: number,
  closer: string,
  allowNewline: boolean,
): number {
  let pos = start;
  while (pos < source.length) {
    const ch = source[pos];
    if (!allowNewline && (ch === "\n" || ch === "\r")) return -1;
    if (ch === "\\" && source[pos + 1] === closer && !isEscaped(source, pos)) {
      return pos;
    }
    pos++;
  }
  return -1;
}

function displayLeadBreak(out: string): string {
  if (out.length === 0 || out.endsWith("\n\n")) return "";
  return out.endsWith("\n") ? "\n" : "\n\n";
}

function tryConvertBackslashLatex(
  chunk: string,
  index: number,
  out: string,
): { replacement: string; nextIndex: number } | null {
  if (chunk[index] !== "\\" || isEscaped(chunk, index)) return null;
  const next = chunk[index + 1];
  if (next === "[") {
    const close = findBackslashClose(chunk, index + 2, "]", true);
    if (close === -1) return null;
    const inner = chunk.slice(index + 2, close).trim();
    if (!inner) return null;
    const after = chunk[close + 2];
    const trail = after && after !== "\n" && after !== "\r" ? "\n\n" : "";
    return {
      replacement: `${displayLeadBreak(out)}$$\n${inner}\n$$${trail}`,
      nextIndex: close + 2,
    };
  }
  if (next === "(") {
    const close = findBackslashClose(chunk, index + 2, ")", false);
    if (close === -1) return null;
    const inner = chunk.slice(index + 2, close).trim();
    if (!inner) return null;
    return { replacement: `$${inner}$`, nextIndex: close + 2 };
  }
  return null;
}

function convertProseBackslashLatex(chunk: string): string {
  if (!chunk.includes("\\(") && !chunk.includes("\\[")) return chunk;
  let out = "";
  let i = 0;
  while (i < chunk.length) {
    if (chunk[i] === "`") {
      let tickLen = 1;
      while (chunk[i + tickLen] === "`") tickLen++;
      const end = findInlineCodeEnd(chunk, i, tickLen);
      const nextIndex = end === -1 ? i + tickLen : end;
      out += chunk.slice(i, nextIndex);
      i = nextIndex;
      continue;
    }
    const converted = tryConvertBackslashLatex(chunk, i, out);
    if (converted) {
      out += converted.replacement;
      i = converted.nextIndex;
      continue;
    }
    out += chunk[i];
    i++;
  }
  return out;
}

/**
 * Normalize common LaTeX math syntax (`\(...\)`, `\[...\]`, and ```math / ```katex fences)
 * into MD4C-native `$...$` and `$$...$$` delimiters while preserving all code blocks and spans.
 */
export function normalizeLatexDelimiters(source: string): string {
  if (
    !source.includes("\\(") &&
    !source.includes("\\[") &&
    !/^[ \t]{0,3}(?:`{3,}|~{3,})[ \t]*(?:math|katex)\b/im.test(source)
  ) {
    return source;
  }

  const lines = source.split(/\r\n|\r|\n/);
  const result: string[] = [];
  let proseBuffer: string[] = [];
  let index = 0;

  const flushProse = () => {
    if (proseBuffer.length === 0) return;
    result.push(convertProseBackslashLatex(proseBuffer.join("\n")));
    proseBuffer = [];
  };

  while (index < lines.length) {
    const line = lines[index];
    const fence = matchFenceOpen(line);
    if (!fence) {
      proseBuffer.push(line);
      index++;
      continue;
    }
    flushProse();
    const lang = fence.info.split(/\s+/)[0]?.toLowerCase() ?? "";
    const isMathFence = MATH_FENCE_LANGS.has(lang);
    const body: string[] = [];
    index++;
    let closed = false;
    while (index < lines.length) {
      if (isFenceClose(lines[index], fence.char, fence.marker.length)) {
        closed = true;
        index++;
        break;
      }
      body.push(lines[index]);
      index++;
    }
    if (isMathFence && closed) {
      const expr = body.join("\n").trim();
      result.push(expr ? `$$\n${expr}\n$$` : "");
    } else {
      result.push(line, ...body);
      if (closed) result.push(fence.marker);
    }
  }

  flushProse();
  return result.join("\n");
}

function findDollarMathEnd(source: string, start: number, isDisplay: boolean): number {
  let j = start + (isDisplay ? 2 : 1);
  while (j < source.length) {
    if (!isDisplay && (source[j] === "\n" || source[j] === "\r")) return -1;
    if (source[j] === "$" && !isEscaped(source, j)) {
      if (isDisplay && source[j + 1] === "$") return j + 2;
      if (!isDisplay && source[j + 1] !== "$") return j + 1;
    }
    j++;
  }
  return -1;
}

/** Locate `$...$` and `$$...$$` math ranges outside code spans so HTML normalization skips them. */
export function findMathRanges(source: string): TextRange[] {
  if (!source.includes("$")) return [];
  const ranges: TextRange[] = [];
  let i = 0;
  while (i < source.length) {
    if (source[i] === "`") {
      let tickLen = 1;
      while (source[i + tickLen] === "`") tickLen++;
      const end = findInlineCodeEnd(source, i, tickLen);
      i = end === -1 ? i + tickLen : end;
      continue;
    }
    if (source[i] === "$" && !isEscaped(source, i)) {
      const isDisplay = source[i + 1] === "$";
      const found = findDollarMathEnd(source, i, isDisplay);
      if (found !== -1) {
        ranges.push({ start: i, end: found });
        i = found;
        continue;
      }
      i += isDisplay ? 2 : 1;
      continue;
    }
    i++;
  }
  return ranges;
}

/** True when `source` contains an odd count of unescaped `$$` markers outside code fences/spans. */
export function hasUnclosedDisplayMath(source: string): boolean {
  if (!source.includes("$$")) return false;
  let open = false;
  let i = 0;
  while (i < source.length) {
    if (source[i] === "`") {
      let tickLen = 1;
      while (source[i + tickLen] === "`") tickLen++;
      const end = findInlineCodeEnd(source, i, tickLen);
      i = end === -1 ? i + tickLen : end;
      continue;
    }
    if (source[i] === "$" && source[i + 1] === "$" && !isEscaped(source, i)) {
      open = !open;
      i += 2;
      continue;
    }
    i++;
  }
  return open;
}

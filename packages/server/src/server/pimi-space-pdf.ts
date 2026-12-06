// Pimi. PolyForm-Noncommercial-1.0.0.
import { execFile } from "node:child_process";
import { access } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { inflateSync } from "node:zlib";

const execFileAsync = promisify(execFile);

const EXTRA_BIN_DIRS = ["/opt/homebrew/bin", "/usr/local/bin", "/opt/local/bin", "/usr/bin"];

async function resolveBinary(name: string): Promise<string> {
  const pathDirs = (process.env.PATH ?? "").split(path.delimiter).filter(Boolean);
  for (const dir of [...pathDirs, ...EXTRA_BIN_DIRS]) {
    const candidate = path.join(dir, name);
    try {
      await access(candidate);
      return candidate;
    } catch {
      // Try next candidate directory.
    }
  }
  return name;
}

const EXTRACT_TIMEOUT_MS = 25_000;
const MAX_PDF_TEXT_CHARS = 360_000;
const MAX_PDF_PAGES_TEXT = 200;
const MAX_TITLE_CHARS = 300;
const MAX_EXCERPT_CHARS = 520;

export interface ExtractedPdfContent {
  title: string;
  pageCount: number;
  text: string;
  pages: string[];
  excerpt: string;
}

function cleanPdfTitle(raw: string | null | undefined, filename: string): string {
  const trimmed = (raw ?? "").replace(/\s+/g, " ").trim();
  if (
    trimmed.length >= 3 &&
    !/^(microsoft word|untitled|arxiv:|latex|pdf|document)/i.test(trimmed)
  ) {
    return trimmed.slice(0, MAX_TITLE_CHARS);
  }
  const base = path.basename(filename, path.extname(filename));
  const humanized = base.replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
  return (humanized || "Untitled PDF").slice(0, MAX_TITLE_CHARS);
}

/**
 * Normalizes raw PDF text extraction output while preserving the author's exact sentences
 * and paragraph/section breaks for verbatim display in the Scannable Paper Reader.
 */
function normalizeExtractedPageText(raw: string): string {
  return (
    raw
      .replace(/\r\n?/g, "\n")
      // Rejoin soft line-break hyphens created by narrow two-column academic PDF layouts.
      .replace(/([A-Za-z])-\n([a-z])/g, "$1$2")
      // Normalize common typographic ligatures produced by LaTeX/pdftotext.
      .replace(/\uFB00/g, "ff")
      .replace(/\uFB01/g, "fi")
      .replace(/\uFB02/g, "fl")
      .replace(/\uFB03/g, "ffi")
      .replace(/\uFB04/g, "ffl")
      .replace(/\u00A0/g, " ")
      // Collapse runs of spaces/tabs inside lines while keeping newlines intact.
      .replace(/[^\S\n]+/g, " ")
      .replace(/ *\n */g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim()
  );
}

function buildExcerpt(text: string): string {
  const compact = text.replace(/\s+/g, " ").trim();
  return compact.slice(0, MAX_EXCERPT_CHARS);
}

function inferTitleFromFirstPage(firstPage: string): string | null {
  const lines = firstPage
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length >= 6 && line.length <= 180);
  for (const line of lines.slice(0, 6)) {
    if (/^(arxiv:|preprint|published|proceedings|accepted|draft|technical report)/i.test(line)) {
      continue;
    }
    if (/^[\d\s.,-]+$/.test(line)) continue;
    return line;
  }
  return null;
}

async function extractWithPoppler(
  filePath: string,
): Promise<{ title: string | null; pageCount: number; pages: string[] } | null> {
  try {
    const [pdftotextBin, pdfinfoBin] = await Promise.all([
      resolveBinary("pdftotext"),
      resolveBinary("pdfinfo"),
    ]);
    const [textResult, infoResult] = await Promise.all([
      execFileAsync(pdftotextBin, ["-q", "-enc", "UTF-8", filePath, "-"], {
        timeout: EXTRACT_TIMEOUT_MS,
        maxBuffer: 16 * 1024 * 1024,
      }),
      execFileAsync(pdfinfoBin, [filePath], {
        timeout: 4_000,
        maxBuffer: 1024 * 1024,
      }).catch(() => null),
    ]);
    let title: string | null = null;
    let pageCount = 0;
    if (infoResult?.stdout) {
      const titleMatch = /^Title:\s*(.+)$/m.exec(infoResult.stdout);
      if (titleMatch?.[1]) title = titleMatch[1].trim();
      const pagesMatch = /^Pages:\s*(\d+)/m.exec(infoResult.stdout);
      if (pagesMatch?.[1]) pageCount = Number.parseInt(pagesMatch[1], 10);
    }
    const rawPages = textResult.stdout.split("\f");
    if (rawPages.length > 1 && rawPages[rawPages.length - 1].trim() === "") {
      rawPages.pop();
    }
    const pages = rawPages.slice(0, MAX_PDF_PAGES_TEXT).map(normalizeExtractedPageText);
    if (!pageCount) pageCount = Math.max(1, pages.length);
    return { title, pageCount, pages };
  } catch {
    return null;
  }
}

const PYTHON_PDF_SCRIPT = `
import json, logging, sys, warnings
warnings.filterwarnings("ignore")
logging.disable(logging.CRITICAL)
path = sys.argv[1]
title = None
pages = []
page_count = 0
try:
    import fitz
    doc = fitz.open(path)
    page_count = len(doc)
    meta = doc.metadata or {}
    title = meta.get("title") or None
    for i in range(min(page_count, 200)):
        pages.append(doc[i].get_text("text") or "")
except Exception:
    try:
        from pypdf import PdfReader
    except Exception:
        from PyPDF2 import PdfReader
    reader = PdfReader(path)
    page_count = len(reader.pages)
    meta = reader.metadata or {}
    title = str(meta.get("/Title") or "") or None
    for i in range(min(page_count, 200)):
        pages.append(reader.pages[i].extract_text() or "")
print(json.dumps({"title": title, "pageCount": page_count, "pages": pages}))
`;

async function extractWithPython(
  filePath: string,
): Promise<{ title: string | null; pageCount: number; pages: string[] } | null> {
  try {
    const pythonBin = await resolveBinary("python3");
    const { stdout } = await execFileAsync(pythonBin, ["-c", PYTHON_PDF_SCRIPT, filePath], {
      timeout: EXTRACT_TIMEOUT_MS,
      maxBuffer: 16 * 1024 * 1024,
    });
    const parsed = JSON.parse(stdout) as {
      title?: string | null;
      pageCount?: number;
      pages?: string[];
    };
    if (!Array.isArray(parsed.pages)) return null;
    const pages = parsed.pages.slice(0, MAX_PDF_PAGES_TEXT).map(normalizeExtractedPageText);
    const pageCount = Math.max(1, Number(parsed.pageCount) || pages.length);
    return { title: parsed.title ?? null, pageCount, pages };
  } catch {
    return null;
  }
}

function unescapePdfString(literal: string): string {
  return literal
    .replace(/\\n/g, "\n")
    .replace(/\\r/g, "\r")
    .replace(/\\t/g, "\t")
    .replace(/\\\(/g, "(")
    .replace(/\\\)/g, ")")
    .replace(/\\\\/g, "\\");
}

function extractTextOps(streamText: string): string {
  const parts: string[] = [];
  const tokenPattern = /\(((?:\\.|[^\\()])*)\)\s*Tj|\[((?:[^[\]]|\((?:\\.|[^\\()])*\))*)\]\s*TJ/g;
  let match: RegExpExecArray | null;
  while ((match = tokenPattern.exec(streamText)) !== null) {
    if (match[1] !== undefined) {
      parts.push(unescapePdfString(match[1]));
    } else if (match[2] !== undefined) {
      const inner = /\(((?:\\.|[^\\()])*)\)/g;
      let innerMatch: RegExpExecArray | null;
      let chunk = "";
      while ((innerMatch = inner.exec(match[2])) !== null) {
        chunk += unescapePdfString(innerMatch[1]);
      }
      if (chunk) parts.push(chunk);
    }
  }
  return parts.join(" ");
}

function decodePdfStreamText(
  latin: string,
  rawBytes: Buffer,
  startIdx: number,
  endIdx: number,
): string | null {
  let dataStart = startIdx + 6;
  if (latin[dataStart] === "\r" && latin[dataStart + 1] === "\n") dataStart += 2;
  else if (latin[dataStart] === "\n" || latin[dataStart] === "\r") dataStart += 1;
  const headerSlice = latin.slice(Math.max(0, startIdx - 220), startIdx);
  const streamBuf = rawBytes.subarray(dataStart, endIdx);
  let content = "";
  if (/\/FlateDecode\b/.test(headerSlice)) {
    try {
      content = inflateSync(streamBuf).toString("latin1");
    } catch {
      return null;
    }
  } else if (!/\/Filter\b/.test(headerSlice)) {
    content = streamBuf.toString("latin1");
  } else {
    return null;
  }
  if (!content.includes("Tj") && !content.includes("TJ")) return null;
  const text = extractTextOps(content).trim();
  return text.length >= 12 ? text : null;
}

function extractFallbackPureNode(rawBytes: Buffer): {
  title: string | null;
  pageCount: number;
  pages: string[];
} {
  const latin = rawBytes.toString("latin1");
  const pageMatches = latin.match(/\/Type\s*\/Page\b(?!s)/g);
  const pageCount = Math.max(1, pageMatches?.length ?? 1);
  const titleMatch = /\/Title\s*\(((?:\\.|[^\\()])*)\)/.exec(latin);
  const title = titleMatch?.[1] ? unescapePdfString(titleMatch[1]).trim() : null;

  const chunks: string[] = [];
  const streamRegex = /(?:^|[\r\n\s>])stream\r?\n/g;
  let streamCount = 0;
  let totalChars = 0;
  let match: RegExpExecArray | null;
  while ((match = streamRegex.exec(latin)) !== null && streamCount < 400) {
    const startIdx = match.index + match[0].indexOf("stream");
    const endIdx = latin.indexOf("endstream", startIdx + 6);
    if (endIdx === -1) break;
    streamRegex.lastIndex = endIdx + 9;
    streamCount += 1;
    const text = decodePdfStreamText(latin, rawBytes, startIdx, endIdx);
    if (text) {
      chunks.push(text);
      totalChars += text.length + 2;
    }
    if (totalChars >= MAX_PDF_TEXT_CHARS) break;
  }
  const combined = normalizeExtractedPageText(chunks.join("\n\n"));
  return { title, pageCount, pages: combined ? [combined] : [] };
}

export async function extractPdfContent(
  filePath: string,
  rawBytes: Buffer,
  filename: string,
): Promise<ExtractedPdfContent> {
  const extracted =
    (await extractWithPoppler(filePath)) ??
    (await extractWithPython(filePath)) ??
    extractFallbackPureNode(rawBytes);

  const pages = extracted.pages;
  let joined = pages.filter(Boolean).join("\n\n");
  if (joined.length > MAX_PDF_TEXT_CHARS) {
    joined = joined.slice(0, MAX_PDF_TEXT_CHARS);
  }
  const inferred = pages[0] ? inferTitleFromFirstPage(pages[0]) : null;
  const title = cleanPdfTitle(extracted.title || inferred, filename);
  return {
    title,
    pageCount: Math.max(1, extracted.pageCount),
    text: joined,
    pages,
    excerpt: buildExcerpt(joined),
  };
}

const TOPIC_RULES: readonly { tag: string; pattern: RegExp }[] = [
  {
    tag: "llm",
    pattern:
      /\b(?:llm|llms|large language model|language models?|foundation model|transformer|tokeniz)/i,
  },
  {
    tag: "rl",
    pattern:
      /\b(?:reinforcement learning|rlhf|rlvr|grpo|ppo|dpo|policy gradient|reward model|on-policy|off-policy)\b/i,
  },
  {
    tag: "distillation",
    pattern:
      /\b(?:distillation|distill(?:ed|ing)?|teacher[- ]student|on-policy distillation|opd)\b/i,
  },
  {
    tag: "reasoning",
    pattern:
      /\b(?:chain[- ]of[- ]thought|reasoning|test-time compute|verifier|search tree|o1|r1)\b/i,
  },
  {
    tag: "agents",
    pattern:
      /\b(?:agentic|tool[- ]use|coding agent|autonomous agent|multi-agent|computer use|mcp)\b/i,
  },
  {
    tag: "architecture",
    pattern:
      /\b(?:mixture of experts|moe|attention|mamba|state space|ssm|linear attention|lightning attention|kv cache|rope)\b/i,
  },
  {
    tag: "training",
    pattern:
      /\b(?:pre-?training|post-?training|fine-?tuning|sft|scaling law|curriculum|optimizer|adamw|muon)\b/i,
  },
  {
    tag: "inference",
    pattern:
      /\b(?:speculative decoding|quantization|fp8|int4|vllm|throughput|latency|serving|flashattention)\b/i,
  },
  {
    tag: "evaluation",
    pattern: /\b(?:benchmark|evaluation|evals|mmlu|swe-?bench|aime|gpqa|humaneval|ablation)\b/i,
  },
  {
    tag: "multimodal",
    pattern:
      /\b(?:multimodal|vision[- ]language|vlm|diffusion|video generation|audio|speech|ocr)\b/i,
  },
  {
    tag: "alignment",
    pattern:
      /\b(?:alignment|safety|interpretability|mechanistic|steering|constitutional|sycophancy)\b/i,
  },
  {
    tag: "systems",
    pattern:
      /\b(?:distributed|cuda|kernel|triton|gpu|cluster|parallelism|allreduce|memory bandwidth)\b/i,
  },
  {
    tag: "math",
    pattern:
      /\b(?:theorem|lemma|proof|convergence|bound|gradient|optimization|stochastic|entropy)\b/i,
  },
  { tag: "minimax", pattern: /\bminimax\b/i },
  { tag: "thinking-machines", pattern: /\bthinking machines?\b/i },
  { tag: "anthropic", pattern: /\banthropic\b|\bclaude\b/i },
  { tag: "deepmind", pattern: /\bdeepmind\b|\bgemini\b/i },
  { tag: "openai", pattern: /\bopenai\b|\bgpt-[45o]\b/i },
];

export interface AutoTagInput {
  kind: "note" | "link" | "image" | "drawing" | "pdf";
  title?: string;
  url?: string;
  text?: string;
}

const LINK_HOST_TAGS: readonly { match: (host: string) => boolean; tags: readonly string[] }[] = [
  { match: (h) => h === "arxiv.org" || h.endsWith(".arxiv.org"), tags: ["paper", "arxiv"] },
  { match: (h) => h.includes("github.com"), tags: ["code", "github"] },
  { match: (h) => h.includes("youtube.com") || h === "youtu.be", tags: ["video"] },
  { match: (h) => h.includes("huggingface.co"), tags: ["ml", "huggingface"] },
  { match: (h) => h.includes("thinkingmachines.ai"), tags: ["paper", "thinking-machines"] },
  { match: (h) => h.includes("minimax"), tags: ["paper", "minimax"] },
];

function sourceTagsForCard(input: AutoTagInput): string[] {
  if (input.kind === "pdf") return ["paper", "pdf"];
  if (input.kind === "drawing") return ["diagram"];
  if (input.kind === "image") return ["image"];
  if (input.kind === "note") return ["note"];
  const url = input.url ? URL.parse(input.url) : null;
  if (!url) return ["article"];
  const host = url.hostname.toLowerCase();
  const matched = LINK_HOST_TAGS.find((entry) => entry.match(host));
  return matched ? [...matched.tags] : ["article"];
}

export function autoTagSpaceCard(input: AutoTagInput): string[] {
  const tags: string[] = [];
  const add = (tag: string) => {
    const clean = tag.trim().toLowerCase();
    if (clean && !tags.includes(clean)) tags.push(clean);
  };
  for (const tag of sourceTagsForCard(input)) add(tag);

  const corpus = [input.title ?? "", input.url ?? "", (input.text ?? "").slice(0, 12_000)].join(
    "\n",
  );
  for (const rule of TOPIC_RULES) {
    if (tags.length >= 6) break;
    if (rule.pattern.test(corpus)) add(rule.tag);
  }
  return tags.slice(0, 6);
}

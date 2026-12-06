// Pimi. PolyForm-Noncommercial-1.0.0.
// Editorial Indented Paper Reader: preserves 100% of the author's original sentences
// verbatim while arranging conditionals, contrasts, consequences, and details with calm,
// book-like spatial indentation and hair-thin vertical guides—zero clutter, zero noisy badges.

const ABBREVIATIONS = new Set([
  "al",
  "fig",
  "figs",
  "eq",
  "eqs",
  "sec",
  "secs",
  "tab",
  "tabs",
  "app",
  "ref",
  "refs",
  "no",
  "nos",
  "vol",
  "pp",
  "dr",
  "prof",
  "mr",
  "mrs",
  "ms",
  "vs",
  "cf",
  "eg",
  "ie",
  "etc",
  "approx",
  "resp",
  "std",
  "avg",
  "min",
  "max",
  "jan",
  "feb",
  "mar",
  "apr",
  "jun",
  "jul",
  "aug",
  "sep",
  "sept",
  "oct",
  "nov",
  "dec",
  "st",
  "mt",
  "inc",
  "corp",
  "ltd",
]);

const KNOWN_HEADINGS = new Set([
  "abstract",
  "introduction",
  "background",
  "preliminaries",
  "related work",
  "related works",
  "method",
  "methodology",
  "methods",
  "approach",
  "architecture",
  "model",
  "training",
  "pre-training",
  "mid-training",
  "post-training",
  "general infrastructures",
  "infrastructure",
  "experiments",
  "experimental setup",
  "evaluation",
  "evaluations",
  "benchmarks",
  "results",
  "analysis",
  "ablation",
  "ablation study",
  "ablations",
  "discussion",
  "safety",
  "limitations",
  "future work",
  "conclusion",
  "conclusions",
  "acknowledgments",
  "acknowledgements",
  "contributors",
  "references",
  "appendix",
  "broader impact",
  "ethics statement",
]);

const CHART_OR_MODEL_WORDS = new Set([
  "pro",
  "flash",
  "mini",
  "ultra",
  "nano",
  "plus",
  "max",
  "lite",
  "turbo",
  "base",
  "chat",
  "instruct",
  "preview",
  "thinking",
  "reasoning",
  "opus",
  "sonnet",
  "haiku",
  "kimi",
  "fable",
  "neon",
  "sol",
  "glm",
  "gemini",
  "gpt",
  "claude",
  "deepseek",
  "qwen",
  "llama",
]);

const CONDITION_START =
  /^(if|when|whenever|given(?:\s+that)?|assuming(?:\s+that)?|suppose(?:\s+that)?|unless|provided(?:\s+that)?|in\s+case|for\s+(?:any|each|every)|let\s+[A-Za-z0-9\\(])\b/i;
const RESULT_START =
  /^(therefore|thus|hence|consequently|as\s+a\s+result|accordingly|for\s+this\s+reason|this\s+(?:means|implies|yields|leads|allows|enables|ensures|causes|shows|suggests)|in\s+turn|overall|in\s+summary|to\s+summarize|ultimately|so\s+that|thereby)\b/i;
const CONTRAST_START =
  /^(however|although|though|even\s+though|while|whereas|despite|in\s+spite\s+of|in\s+contrast|on\s+the\s+other\s+hand|on\s+the\s+contrary|nevertheless|nonetheless|conversely|instead|rather|unlike|yet|still|unfortunately)\b/i;
const DETAIL_START =
  /^(specifically|in\s+particular|for\s+example|for\s+instance|notably|importantly|crucially|moreover|furthermore|additionally|in\s+addition|similarly|likewise|first(?:ly)?|second(?:ly)?|third(?:ly)?|fourth(?:ly)?|finally|lastly|next|then|meanwhile|indeed|in\s+practice|empirically|formally|intuitively|\(\d+\)|\d+\)|[•▪–-]\s)/i;
const CLAIM_PATTERN =
  /\b(we\s+(?:propose|introduce|present|show|demonstrate|find|discover|prove|observe|achieve|develop|design|train|release)|our\s+(?:key\s+insight|main\s+(?:finding|result|contribution)|method|approach|model|experiments?\s+show)|key\s+(?:finding|insight|takeaway))\b/i;

export const REFERENCE_PATTERN =
  /\b((?:Figures?|Figs?\.|Tables?|Tabs?\.|Equations?|Eqs?\.|Algorithms?|Alg\.|Sections?|Secs?\.|Appendix|Theorem|Lemma|Proposition)\s*(?:\(\s*\d+(?:\.\d+)*\s*\)|[A-Z]?\d+(?:\.\d+)*[a-z]?))/g;

export function headingLevel(heading) {
  const clean = (heading || "").trim();
  const m = /^(?:[A-Z]|\d{1,2})((?:\.\d{1,2}){0,3})\.?\s+/.exec(clean);
  if (!m) return 0;
  const dots = (m[1].match(/\./g) || []).length;
  return Math.min(2, dots);
}

function isValidSectionNumber(rawNum) {
  const clean = rawNum.replace(/\.$/, "");
  if (/^[A-Z](?:\.\d{1,2}){0,2}$/.test(clean)) {
    const subs = clean.split(".").slice(1).map(Number);
    return subs.every((n) => n >= 1 && n <= 20);
  }
  const parts = clean.split(".").map(Number);
  if (parts.length === 0 || parts.some((n) => !Number.isInteger(n))) return false;
  if (parts[0] < 1 || parts[0] > 19) return false;
  return parts.slice(1).every((n) => n >= 1 && n <= 20);
}

function isValidNumberedHeading(rawNum, trailingDot, rawRest) {
  if (!isValidSectionNumber(rawNum)) return false;
  const rest = rawRest.trim();
  if (KNOWN_HEADINGS.has(rest.toLowerCase())) return true;
  const restWords = rest.split(/\s+/);
  if (restWords.length > 12) return false;
  if (restWords.some((w) => CHART_OR_MODEL_WORDS.has(w.toLowerCase()))) return false;
  if (restWords.length === 1 && !trailingDot) return false;
  if (!trailingDot && /^\d+\.\d+$/.test(rawNum) && restWords.length <= 2 && rest.length < 18) {
    return false;
  }
  return true;
}

function isLikelyHeading(line) {
  const clean = line.trim();
  if (!clean || clean.length < 4 || clean.length > 96) return false;
  // Reject printed Table-of-Contents lines ("2 Architecture 4", "2.1 MSA2 .... 5").
  if (/\.\s*\.\s*\./.test(clean) || /\s+\d{1,3}$/.test(clean)) return false;
  if (/^(?:contents|table of contents)$/i.test(clean)) return false;
  if (/[.?!;:]$/.test(clean) && !/^\d+(?:\.\d+)*\.?\s+[A-Z]/.test(clean)) return false;
  if (KNOWN_HEADINGS.has(clean.toLowerCase())) return true;
  const numMatch =
    /^((?:[A-Z]|\d{1,2})(?:\.\d{1,2}){0,3})(\.?)\s+([A-Z][A-Za-z0-9\s:()–—-]{3,76})$/.exec(clean);
  if (numMatch) {
    return isValidNumberedHeading(numMatch[1], numMatch[2], numMatch[3]);
  }
  return false;
}

function isAbbreviationDot(text, start, dotIndex) {
  if (text[dotIndex - 1] === "." || text[dotIndex + 1] === ".") return true;
  if (/\d/.test(text[dotIndex - 1] ?? "") && /\d/.test(text[dotIndex + 1] ?? "")) return true;
  const before = text.slice(start, dotIndex);
  const prevWord = /([A-Za-z]+)$/.exec(before)?.[1] ?? "";
  if (ABBREVIATIONS.has(prevWord.toLowerCase())) return true;
  if (prevWord.length === 1 && /[A-Za-z]/.test(prevWord)) {
    const prevTwo = before.slice(-2);
    return prevTwo.startsWith(".") || /^[A-Z]$/.test(prevWord);
  }
  return false;
}

function advancePastClosers(text, index) {
  let end = index + 1;
  while (end < text.length && /["'”’)\]]/.test(text[end])) end++;
  return end;
}

function isSentenceBoundary(text, start, i) {
  const ch = text[i];
  if (ch !== "." && ch !== "!" && ch !== "?") return -1;
  const end = advancePastClosers(text, i);
  if (end < text.length && !/\s/.test(text[end])) return -1;
  if (ch === "." && isAbbreviationDot(text, start, i)) return -1;
  let nextIdx = end;
  while (nextIdx < text.length && /\s/.test(text[nextIdx])) nextIdx++;
  if (nextIdx < text.length && !/[A-Z0-9"“'‘(\\[•▪–-]/.test(text[nextIdx])) return -1;
  return end;
}

export function splitSentencesVerbatim(paragraph) {
  const text = paragraph.trim();
  if (!text) return [];
  const sentences = [];
  let start = 0;
  let parenDepth = 0;
  let parenOpenedAt = -1;
  let bracketDepth = 0;
  let bracketOpenedAt = -1;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "(") {
      if (parenDepth === 0) parenOpenedAt = i;
      parenDepth++;
    } else if (ch === ")" && parenDepth > 0) {
      parenDepth--;
    } else if (ch === "[") {
      if (bracketDepth === 0) bracketOpenedAt = i;
      bracketDepth++;
    } else if (ch === "]" && bracketDepth > 0) {
      bracketDepth--;
    }
    const insideShortParen = parenDepth > 0 && i - parenOpenedAt < 120;
    const insideShortBracket = bracketDepth > 0 && i - bracketOpenedAt < 120;
    if (insideShortParen || insideShortBracket) continue;

    const end = isSentenceBoundary(text, start, i);
    if (end === -1) continue;
    let nextIdx = end;
    while (nextIdx < text.length && /\s/.test(text[nextIdx])) nextIdx++;
    const piece = text.slice(start, end).trim();
    if (piece) sentences.push(piece);
    start = nextIdx;
    parenDepth = 0;
    bracketDepth = 0;
    i = nextIdx - 1;
  }

  const tail = text.slice(start).trim();
  if (tail) sentences.push(tail);
  return sentences;
}

function classifySentence(sentence) {
  const trimmed = sentence.trim();
  if (CONDITION_START.test(trimmed)) return "condition";
  if (RESULT_START.test(trimmed)) return "result";
  if (CONTRAST_START.test(trimmed)) return "contrast";
  if (CLAIM_PATTERN.test(trimmed)) return "claim";
  if (DETAIL_START.test(trimmed)) return "detail";
  return "body";
}

function splitAtLeadComma(sentence, role, baseIndent) {
  let paren = 0;
  let bracket = 0;
  for (let i = 22; i < sentence.length - 26; i++) {
    const ch = sentence[i];
    if (ch === "(") paren++;
    else if (ch === ")" && paren > 0) paren--;
    else if (ch === "[") bracket++;
    else if (ch === "]" && bracket > 0) bracket--;
    if (ch !== "," || paren !== 0 || bracket !== 0) continue;
    const left = sentence.slice(0, i + 1).trim();
    if (left.split(/\s+/).length < 4) continue;
    const right = sentence.slice(i + 1).trim();
    return [
      { text: left, role, indent: baseIndent, continuation: false },
      {
        text: right,
        role: role === "condition" ? "result" : "body",
        indent: Math.min(3, baseIndent + 1),
        continuation: true,
      },
    ];
  }
  return null;
}

function foldClausesVerbatim(sentence, role, baseIndent, foldClauses) {
  if (!foldClauses || sentence.length < 84) {
    return [{ text: sentence, role, indent: baseIndent, continuation: false }];
  }

  const semiMatch =
    /;\s+(?=(?:however|therefore|thus|hence|consequently|whereas|while|yet|instead|moreover|furthermore|specifically|in\s+particular)\b)/i.exec(
      sentence,
    );
  if (semiMatch && semiMatch.index >= 24 && sentence.length - semiMatch.index >= 24) {
    const left = sentence.slice(0, semiMatch.index + 1).trim();
    const right = sentence.slice(semiMatch.index + 1).trim();
    const rightRole = classifySentence(right);
    return [
      { text: left, role, indent: baseIndent, continuation: false },
      {
        text: right,
        role: rightRole === "body" ? "detail" : rightRole,
        indent: Math.min(3, baseIndent + 1),
        continuation: true,
      },
    ];
  }

  const midCue =
    /,\s+(?=(?:then\s+|thus\s+|therefore\s+|thereby\s+|whereas\s+|although\s+|however\s+|while\s+(?:the|our|we|it|they|this|a|an)\b))/i.exec(
      sentence,
    );
  if (midCue && midCue.index >= 24 && sentence.length - midCue.index >= 24) {
    const left = sentence.slice(0, midCue.index + 1).trim();
    const right = sentence.slice(midCue.index + 1).trim();
    const isContrast = /^(?:whereas|although|however|while)\b/i.test(right);
    return [
      { text: left, role, indent: baseIndent, continuation: false },
      {
        text: right,
        role: isContrast ? "contrast" : "result",
        indent: Math.min(3, baseIndent + 1),
        continuation: true,
      },
    ];
  }

  if (
    role === "condition" ||
    /^(?:although|though|even\s+though|while|despite|given)\b/i.test(sentence)
  ) {
    const split = splitAtLeadComma(sentence, role, baseIndent);
    if (split) return split;
  }

  return [{ text: sentence, role, indent: baseIndent, continuation: false }];
}

function paragraphToLines(paragraph, foldClauses) {
  const sentences = splitSentencesVerbatim(paragraph);
  const lines = [];
  let prevRole = "body";

  for (let i = 0; i < sentences.length; i++) {
    const sentence = sentences[i];
    const role = classifySentence(sentence);
    let indent = 0;
    if (i === 0) {
      indent = 0;
    } else if (role === "condition") {
      indent = 1;
    } else if (role === "result") {
      indent = prevRole === "condition" ? 2 : 1;
    } else if (role === "contrast") {
      indent = 1;
    } else if (role === "detail") {
      indent = prevRole === "condition" || prevRole === "contrast" ? 2 : 1;
    } else if (role === "claim") {
      indent = 0;
    } else {
      indent = prevRole === "condition" ? 1 : 0;
    }
    lines.push(...foldClausesVerbatim(sentence, role, indent, foldClauses));
    prevRole = role;
  }
  return lines;
}

const FIGURE_CAPTION_START = /^(?:(Figure|Fig\.|Table)\s+(\d+[a-z]?))(?:\s*[|:.—–-]|\s+[A-Z])/i;

function detectFigureLabel(text) {
  const m = FIGURE_CAPTION_START.exec(text.trim());
  if (!m) return null;
  const kind = m[1].toLowerCase().startsWith("tab") ? "Table" : "Figure";
  return `${kind} ${m[2]}`;
}

function isChartNoiseLine(line) {
  const clean = line.trim();
  if (!clean) return false;
  // Standalone numbers, percentages, ticks, or short model-code labels inside charts (e.g. "44.4", "2.5k", "K3.1", "V4.1", "M4").
  if (/^[\d.,%×x+\-–—/kKmMbB\s()]+$/.test(clean) && clean.length <= 28) return true;
  const tokens = clean.split(/\s+/);
  if (
    tokens.length <= 3 &&
    tokens.every((tok) =>
      /^(?:\d+(?:\.\d+)?[kKmMbB%]?|[A-Z]{1,4}\d*(?:\.\d+)?|Kimi|Fable|Neon|Opus|Sol|GLM|DS|GPT-?\d[\d.]*|Gemini|Claude|RoPE|MoE)$/.test(
        tok,
      ),
    )
  ) {
    return true;
  }
  return false;
}

function isChartNoiseBlock(text) {
  const clean = text.trim();
  if (!clean || detectFigureLabel(clean)) return false;
  // Never drop normal prose sentences containing at least 3 lowercase words of length >= 4.
  const proseWords = clean.match(/\b[a-z]{4,}\b/g);
  if (proseWords && proseWords.length >= 3) return false;
  const tokens = clean.split(/\s+/);
  if (tokens.length === 0) return true;
  const noiseTokens = tokens.filter((t) =>
    /^(?:[\d.,%×x+\-–—/kKmMbB()]+|[A-Z]{1,4}\d*(?:\.\d+)?|Kimi|Fable|Neon|Opus|Sol|GLM|DS|GPT-?\d[\d.]*|Gemini|Claude|RoPE)$/.test(
      t,
    ),
  );
  return noiseTokens.length / tokens.length >= 0.6;
}

function splitParagraphs(text) {
  const rawLines = text.split("\n");
  const blocks = [];
  let buffer = [];

  const flush = () => {
    if (!buffer.length) return;
    const joined = buffer.join(" ").replace(/\s+/g, " ").trim();
    if (joined && !isChartNoiseBlock(joined)) {
      blocks.push({ kind: "paragraph", text: joined, figureLabel: detectFigureLabel(joined) });
    }
    buffer = [];
  };

  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i].trim();
    if (!line) {
      flush();
      continue;
    }
    if (isChartNoiseLine(line) && !buffer.length) {
      continue;
    }
    // Recombine bare section numbers split across lines (e.g. "2.1." + "MiniMax Sparse Attention 2").
    if (/^(?:[A-Z]|\d{1,2})(?:\.\d{1,2}){1,3}\.$/.test(line) && isValidSectionNumber(line)) {
      let nextIdx = i + 1;
      while (nextIdx < rawLines.length && !rawLines[nextIdx].trim()) nextIdx++;
      const nextLine = rawLines[nextIdx]?.trim() ?? "";
      if (nextLine && isLikelyHeading(`${line} ${nextLine}`)) {
        flush();
        blocks.push({ kind: "heading", text: `${line} ${nextLine}` });
        i = nextIdx;
        continue;
      }
    }
    if (isLikelyHeading(line)) {
      flush();
      blocks.push({ kind: "heading", text: line });
      continue;
    }
    if (
      (FIGURE_CAPTION_START.test(line) || /^(?:[•▪–-]\s+|\(\d+\)\s+|\d+\.\s+[A-Z])/.test(line)) &&
      buffer.length
    ) {
      flush();
    }
    buffer.push(line);
  }
  flush();
  return blocks;
}

function isPrintedTocPage(rawText, pageNumber) {
  if (!pageNumber || pageNumber > 4) return false;
  const lines = rawText
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  const head = lines.slice(0, 6);
  return head.some((l) => /^(?:contents|table of contents)$/i.test(l));
}

function isOrphanFigureLabelBlock(blk, pageNumber) {
  if (!blk || blk.figureLabel || blk.pageNumber !== pageNumber) return false;
  if (!Array.isArray(blk.lines) || blk.lines.length === 0 || blk.lines.length > 3) return false;
  const text = blk.lines
    .map((l) => l.text)
    .join(" ")
    .trim();
  if (!text || text.length >= 110) return false;
  if (/[.?!:]$/.test(text)) {
    const words = text.split(/\s+/).length;
    const lowerWords = (text.match(/\b[a-z]{3,}\b/g) || []).length;
    if (words >= 5 && lowerWords >= 3) return false;
  }
  return true;
}

function trimOrphanFigureLabels(blocks, pageNumber) {
  while (blocks.length > 0 && isOrphanFigureLabelBlock(blocks[blocks.length - 1], pageNumber)) {
    blocks.pop();
  }
}

export function parseScannablePaper(
  { title = "", text = "", pages = [] },
  { foldClauses = true } = {},
) {
  const sections = [];
  let currentSection = {
    id: "sec-0",
    heading: title || "Overview",
    implicit: true,
    blocks: [],
  };

  const pushBlocks = (rawText, pageNumber) => {
    if (isPrintedTocPage(rawText, pageNumber)) return;
    const parts = splitParagraphs(rawText);
    for (const part of parts) {
      if (part.kind === "heading") {
        if (currentSection.blocks.length > 0 || !currentSection.implicit) {
          sections.push(currentSection);
        }
        currentSection = {
          id: `sec-${sections.length + 1}`,
          heading: part.text,
          level: headingLevel(part.text),
          pageNumber,
          implicit: false,
          blocks: [],
        };
      } else {
        const lines = paragraphToLines(part.text, foldClauses);
        if (lines.length) {
          if (part.figureLabel) trimOrphanFigureLabels(currentSection.blocks, pageNumber);
          currentSection.blocks.push({
            pageNumber,
            lines,
            ...(part.figureLabel ? { figureLabel: part.figureLabel } : {}),
          });
        }
      }
    }
  };

  if (Array.isArray(pages) && pages.length > 0) {
    for (let i = 0; i < pages.length; i++) {
      if (pages[i]?.trim()) pushBlocks(pages[i], i + 1);
    }
  } else if (text?.trim()) {
    pushBlocks(text, null);
  }

  if (currentSection.blocks.length > 0 || sections.length === 0) {
    sections.push(currentSection);
  }

  const cleanSections = sections.filter((sec, idx) => {
    if (idx === 0) return true;
    if (sec.blocks.length === 0) return false;
    const nonNumericText = sec.blocks
      .flatMap((blk) => blk.lines.map((l) => l.text))
      .join(" ")
      .replace(/[\d\s.,–—-]+/g, "");
    return nonNumericText.length >= 24;
  });
  const finalSections = cleanSections.length ? cleanSections : sections;

  const sentenceCount = finalSections.reduce(
    (sum, sec) => sum + sec.blocks.reduce((bSum, blk) => bSum + blk.lines.length, 0),
    0,
  );

  return { sections: finalSections, sentenceCount };
}

function appendEditorialText(container, text) {
  REFERENCE_PATTERN.lastIndex = 0;
  let last = 0;
  let match;
  while ((match = REFERENCE_PATTERN.exec(text)) !== null) {
    if (match.index > last) {
      container.append(document.createTextNode(text.slice(last, match.index)));
    }
    const ref = document.createElement("span");
    ref.className = "indent-ref";
    ref.textContent = match[1];
    container.append(ref);
    last = match.index + match[0].length;
  }
  if (last < text.length) {
    container.append(document.createTextNode(text.slice(last)));
  }
}

function buildEditorialParagraph(block) {
  const para = document.createElement("div");
  para.className = "indent-para";
  para.tabIndex = 0;

  for (const line of block.lines) {
    const row = document.createElement("p");
    row.className =
      `indent-line indent-depth-${line.indent} indent-role-${line.role}` +
      (line.continuation ? " indent-cont" : "");
    appendEditorialText(row, line.text);
    para.append(row);
  }
  return para;
}

function buildEditorialSection(sec, pageTracker) {
  const sectionEl = document.createElement("section");
  sectionEl.className = "indent-section";
  sectionEl.dataset.sectionId = sec.id;

  if (!sec.implicit) {
    const h = document.createElement("h3");
    h.className = "indent-heading";
    const titleSpan = document.createElement("span");
    titleSpan.textContent = sec.heading;
    h.append(titleSpan);
    if (sec.pageNumber) {
      const pg = document.createElement("span");
      pg.className = "indent-page-num";
      pg.textContent = `p. ${sec.pageNumber}`;
      h.append(pg);
    }
    sectionEl.append(h);
  }

  for (const block of sec.blocks) {
    if (block.pageNumber && block.pageNumber !== pageTracker.lastPage) {
      pageTracker.lastPage = block.pageNumber;
      if (block.pageNumber > 1 && block.pageNumber !== sec.pageNumber) {
        const divider = document.createElement("div");
        divider.className = "indent-page-break";
        divider.textContent = `Page ${block.pageNumber}`;
        sectionEl.append(divider);
      }
    }
    sectionEl.append(buildEditorialParagraph(block));
  }
  return sectionEl;
}

const PAPER_TINTS = [
  { id: "paper", label: "Warm paper" },
  { id: "clean", label: "Clean white" },
  { id: "sage", label: "Soft sage" },
  { id: "slate", label: "Cool mist" },
];

export function renderScannablePaper(
  container,
  paper,
  {
    focusMode = false,
    foldClauses = true,
    fontScale = 1,
    paperTint = "paper",
    onToggleFocus,
    onToggleFold,
    onChangeScale,
    onChangeTint,
  } = {},
) {
  container.replaceChildren();
  const parsed = parseScannablePaper(paper, { foldClauses });

  const shell = document.createElement("div");
  shell.className = "indent-shell" + (focusMode ? " indent-focus" : "");
  shell.dataset.tint = paperTint;
  shell.style.setProperty("--indent-scale", String(fontScale));

  const bar = document.createElement("div");
  bar.className = "indent-bar";

  // Section jump selector (quiet native dropdown—zero horizontal chip clutter!)
  const leftGroup = document.createElement("div");
  leftGroup.className = "indent-bar-group indent-bar-left";
  let sectionSelect = null;
  if (parsed.sections.length > 1) {
    const wrap = document.createElement("span");
    wrap.className = "indent-select-wrap";
    sectionSelect = document.createElement("select");
    sectionSelect.className = "indent-jump-select";
    sectionSelect.setAttribute("aria-label", "Jump to section");
    for (const sec of parsed.sections) {
      const opt = document.createElement("option");
      opt.value = sec.id;
      opt.textContent = sec.pageNumber ? `${sec.heading} (p. ${sec.pageNumber})` : sec.heading;
      sectionSelect.append(opt);
    }
    wrap.append(sectionSelect);
    leftGroup.append(wrap);
  }

  const rightGroup = document.createElement("div");
  rightGroup.className = "indent-bar-group indent-bar-right";

  // Subtle paper tint dots
  const swatches = document.createElement("div");
  swatches.className = "indent-tints";
  swatches.setAttribute("role", "group");
  swatches.setAttribute("aria-label", "Page color");
  for (const tint of PAPER_TINTS) {
    const dot = document.createElement("button");
    dot.type = "button";
    dot.className = `indent-tint-dot indent-tint-${tint.id}`;
    dot.title = tint.label;
    dot.setAttribute("aria-label", tint.label);
    dot.setAttribute("aria-pressed", String(paperTint === tint.id));
    dot.addEventListener("click", () => onChangeTint?.(tint.id));
    swatches.append(dot);
  }

  const indentBtn = document.createElement("button");
  indentBtn.type = "button";
  indentBtn.className = "indent-bar-btn";
  indentBtn.dataset.action = "fold";
  indentBtn.setAttribute("aria-pressed", String(foldClauses));
  indentBtn.title = "Indent conditional & contrast clauses (exact original wording)";
  indentBtn.textContent = "Indent";
  indentBtn.addEventListener("click", () => onToggleFold?.());

  const focusBtn = document.createElement("button");
  focusBtn.type = "button";
  focusBtn.className = "indent-bar-btn";
  focusBtn.dataset.action = "focus";
  focusBtn.setAttribute("aria-pressed", String(focusMode));
  focusBtn.title = "Softly dim surrounding paragraphs while reading";
  focusBtn.textContent = "Focus";
  focusBtn.addEventListener("click", () => onToggleFocus?.());

  const smallerBtn = document.createElement("button");
  smallerBtn.type = "button";
  smallerBtn.className = "indent-bar-btn indent-size-btn";
  smallerBtn.title = "Smaller text";
  smallerBtn.textContent = "A−";
  smallerBtn.addEventListener("click", () => onChangeScale?.(-0.08));

  const largerBtn = document.createElement("button");
  largerBtn.type = "button";
  largerBtn.className = "indent-bar-btn indent-size-btn";
  largerBtn.title = "Larger text";
  largerBtn.textContent = "A+";
  largerBtn.addEventListener("click", () => onChangeScale?.(0.08));

  rightGroup.append(swatches, indentBtn, focusBtn, smallerBtn, largerBtn);
  bar.append(leftGroup, rightGroup);
  shell.append(bar);

  if (!parsed.sentenceCount) {
    const empty = document.createElement("div");
    empty.className = "indent-empty";
    empty.textContent =
      "No selectable text could be extracted from this PDF. Use Original view to inspect pages and diagrams.";
    shell.append(empty);
    container.append(shell);
    return;
  }

  const body = document.createElement("article");
  body.className = "indent-page";
  const pageTracker = { lastPage: null };
  for (const sec of parsed.sections) {
    body.append(buildEditorialSection(sec, pageTracker));
  }

  if (sectionSelect) {
    sectionSelect.addEventListener("change", () => {
      const target = body.querySelector(`[data-section-id="${sectionSelect.value}"]`);
      if (target) {
        const bodyRect = body.getBoundingClientRect();
        const targetRect = target.getBoundingClientRect();
        const top = Math.max(0, body.scrollTop + targetRect.top - bodyRect.top - 22);
        body.scrollTo({ top, behavior: "auto" });
      }
    });
  }

  if (paper.truncated) {
    const note = document.createElement("p");
    note.className = "indent-empty";
    note.textContent =
      "Showing the main body of this document. Open Original view for the full source.";
    body.append(note);
  }

  shell.append(body);
  container.append(shell);
}

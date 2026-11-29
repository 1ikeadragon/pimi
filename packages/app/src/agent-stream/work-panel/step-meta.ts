import type { TFunction } from "i18next";
import type { ToolCallDetail } from "@pimi/protocol/agent-types";

const FIRST_SENTENCE_SCAN = 400;

function countLines(text: string): number {
  if (text.length === 0) return 0;
  let lines = 1;
  const end = text.endsWith("\n") ? text.length - 1 : text.length;
  for (let i = 0; i < end; i += 1) if (text.charCodeAt(i) === 10) lines += 1;
  return lines;
}

/**
 * The short trailing fact of a finished step that has no status of its own: lines read, results
 * found. Undefined while the step runs or when the provider sent no body to count.
 */
export function buildStepMeta(
  detail: ToolCallDetail | undefined,
  options: { running: boolean; bodyOmitted: boolean; t: TFunction },
): string | undefined {
  if (!detail || options.running) return undefined;
  const { t } = options;
  if (detail.type === "read") {
    // A cut body would count the preview, not the file.
    if (options.bodyOmitted || !detail.content) return undefined;
    const count = countLines(detail.content);
    return count > 0
      ? t(`activity.meta.lines.${count === 1 ? "one" : "other"}`, { count })
      : undefined;
  }
  if (detail.type === "search") {
    const count =
      detail.numMatches ??
      detail.numFiles ??
      detail.webResults?.length ??
      detail.filePaths?.length ??
      undefined;
    if (count === undefined) return undefined;
    return t(`activity.meta.results.${count === 1 ? "one" : "other"}`, { count });
  }
  return undefined;
}

/** A thought's first sentence, for the row's quiet text; the full text opens beneath it. */
export function firstSentence(text: unknown): string | undefined {
  if (typeof text !== "string") return undefined;
  const head = text.slice(0, FIRST_SENTENCE_SCAN).replace(/^[\s*_#>-]+/, "");
  if (head.length === 0) return undefined;
  const match = /^[^\n]*?[.!?](?=\s|$)/.exec(head);
  const sentence = (match ? match[0] : (head.split("\n", 1)[0] ?? ""))
    .replace(/[*_`]+/g, "")
    .trim();
  return sentence.length > 0 ? sentence : undefined;
}

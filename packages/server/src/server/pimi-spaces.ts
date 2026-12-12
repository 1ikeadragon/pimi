// Pimi. PolyForm-Noncommercial-1.0.0.
import { randomUUID } from "node:crypto";
import { readFile, readdir, rm, stat } from "node:fs/promises";
import path from "node:path";
import pLimit from "p-limit";
import { z } from "zod";
import { parsePimiSpaceUrl, pimiSpaceEmbed } from "@pimi/protocol/pimi-task";
import { writePrivateFileAtomic } from "./private-files.js";
import { SpacesSearch } from "./pimi-spaces-search.js";
import {
  fetchSpaceLinkPreview,
  fetchSpaceLinkText,
  SpaceLinkPreview,
} from "./pimi-space-link-preview.js";
import { type DrawingElement, drawingOutline, parseDrawing } from "./pimi-space-drawing.js";
import { renderDrawingPng } from "./pimi-space-drawing-render.js";
import { autoTagSpaceCard, extractPdfContent } from "./pimi-space-pdf.js";

const MAX_CARDS = 1000;
const PREVIEW_TIMEOUT_MS = 4_000;
const PAPER_TEXT_TIMEOUT_MS = 12_000;
const PREVIEW_RETRY_MS = 5 * 60_000;
export const SpaceItemId = z.uuid();
export const SpaceNote = z.string().max(65536).regex(/\S/, "Enter a note.");
export const SpaceSearchQuery = z.string().trim().min(1).max(160);
export const SpaceImageType = z.enum(["image/png", "image/jpeg", "image/webp"]);
export const SpaceReadingStatus = z.enum(["to-read", "reading", "done"]);
export type SpaceReadingStatus = z.infer<typeof SpaceReadingStatus>;

export const SpaceTag = z
  .string()
  .trim()
  .min(1)
  .max(40)
  .transform((value) => value.toLowerCase());

export const SpaceHighlightColor = z.enum(["yellow", "mint", "sky", "rose", "purple"]);
export type SpaceHighlightColor = z.infer<typeof SpaceHighlightColor>;

export const SpaceHighlightStyle = z.enum(["highlight", "underline"]);
export type SpaceHighlightStyle = z.infer<typeof SpaceHighlightStyle>;

export const SpaceHighlightRect = z.strictObject({
  x: z.number().finite().min(0).max(1),
  y: z.number().finite().min(0).max(1),
  w: z.number().finite().min(0).max(1),
  h: z.number().finite().min(0).max(1),
});

export const SpaceHighlight = z.strictObject({
  id: z.string().trim().min(1).max(64),
  quote: z.string().trim().min(1).max(2000),
  color: SpaceHighlightColor,
  style: SpaceHighlightStyle.optional(),
  pageNumber: z.number().int().min(1).max(10000).optional(),
  note: z.string().max(4000).optional(),
  rects: z.array(SpaceHighlightRect).max(80).optional(),
  createdAt: z.string().max(64).optional(),
});
export type SpaceHighlight = z.infer<typeof SpaceHighlight>;

export const SpaceCardMeta = z.strictObject({
  title: z.string().max(300).optional(),
  tags: z.array(SpaceTag).max(20).optional(),
  readingStatus: SpaceReadingStatus.optional(),
  note: z.string().max(65536).optional(),
  highlights: z.array(SpaceHighlight).max(500).optional(),
});
export type SpaceCardMeta = z.infer<typeof SpaceCardMeta>;

export const SpacesSettings = z.strictObject({
  autoTag: z.boolean(),
});
export type SpacesSettings = z.infer<typeof SpacesSettings>;

const DEFAULT_SPACES_SETTINGS: SpacesSettings = { autoTag: true };

// Where a card sits on the Spaces canvas. The bound keeps a stray drag from storing a number
// the page can't place.
const Coordinate = z.number().finite().min(-1_000_000).max(1_000_000);
export const SpacePoint = z.strictObject({ x: Coordinate, y: Coordinate });
export type SpacePoint = z.infer<typeof SpacePoint>;
// A card's spot plus the width it was resized to; height follows the content. Without a width
// the card takes the canvas default. Drawings resize by scaling their content and store none.
export const SpacePlacement = z.strictObject({
  x: Coordinate,
  y: Coordinate,
  w: z.number().finite().min(160).max(1_600).optional(),
});
export type SpacePlacement = z.infer<typeof SpacePlacement>;
const Layout = z.record(z.string(), SpacePlacement);
type ImageType = z.infer<typeof SpaceImageType>;

const StoredPdfInfo = z.strictObject({
  filename: z.string().max(300),
  title: z.string().max(300),
  pageCount: z.number().int().min(1).max(10_000),
  sizeBytes: z.number().int().min(1),
  excerpt: z.string().max(1000),
  text: z.string().max(400_000),
  pages: z.array(z.string()).max(250),
});
type StoredPdfInfo = z.infer<typeof StoredPdfInfo>;

const imageExtensions = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
} satisfies Record<ImageType, string>;
const imageTypes = new Map(
  Object.entries(imageExtensions).map(([mime, ext]) => [ext, mime as ImageType]),
);

type TextKind = "note" | "link" | "drawing";
const textExtensions = { note: "txt", link: "link", drawing: "drawing" } satisfies Record<
  TextKind,
  string
>;
const textKinds = new Map(
  Object.entries(textExtensions).map(([kind, ext]) => [ext, kind as TextKind]),
);

type ItemFile = { id: string; path: string } & (
  | { kind: "image"; mime: ImageType }
  | { kind: "pdf" }
  | { kind: TextKind }
);

export type SpaceCard = { id: string; updatedAt: string; meta?: SpaceCardMeta } & (
  | { kind: "note"; text: string }
  | { kind: "image"; mime: ImageType }
  | { kind: "link"; url: string; embedUrl: string | null; preview?: SpaceLinkPreview }
  | { kind: "drawing"; elements: DrawingElement[]; outline: string }
  | {
      kind: "pdf";
      filename: string;
      title: string;
      pageCount: number;
      sizeBytes: number;
      excerpt: string;
    }
);
/** A card as the Spaces canvas lists it; `at` is missing until the card is first placed. */
export type PlacedSpaceCard = SpaceCard & { at?: SpacePlacement };
type LinkCard = Extract<SpaceCard, { kind: "link" }>;

export interface SpacePaperTextResult {
  title: string;
  text: string;
  pages?: string[];
  pageCount?: number;
  truncated?: boolean;
  source: "pdf" | "link" | "preview" | "note";
}

export class SpaceInputError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

function normalizeTags(tags: readonly string[] | undefined): string[] | undefined {
  if (!tags) return undefined;
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of tags) {
    const clean = raw.trim().toLowerCase().slice(0, 40);
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
    if (out.length >= 20) break;
  }
  return out;
}

function isEmptyMeta(meta: SpaceCardMeta): boolean {
  return (
    !meta.title &&
    !meta.note &&
    !meta.readingStatus &&
    (!meta.tags || meta.tags.length === 0) &&
    (!meta.highlights || meta.highlights.length === 0)
  );
}

function cleanMeta(meta: SpaceCardMeta): SpaceCardMeta | undefined {
  const next: SpaceCardMeta = {};
  const title = meta.title?.trim();
  if (title) next.title = title.slice(0, 300);
  const tags = normalizeTags(meta.tags);
  if (tags && tags.length > 0) next.tags = tags;
  if (meta.readingStatus) next.readingStatus = meta.readingStatus;
  if (meta.note && meta.note.trim().length > 0) next.note = meta.note.slice(0, 65536);
  if (meta.highlights && meta.highlights.length > 0) {
    next.highlights = meta.highlights.slice(0, 500);
  }
  return isEmptyMeta(next) ? undefined : next;
}

export class PimiSpaces {
  private readonly root: string;
  private readonly serialize = pLimit(1);
  private readonly listIO = pLimit(8);
  private readonly previewIO = pLimit(4);
  private readonly previews = new Map<string, Promise<SpaceLinkPreview | null>>();
  private readonly retriedPdfIds = new Set<string>();
  private readonly previewRetries = new Map<string, number>();
  private readonly searchIndex = new SpacesSearch();
  private readonly cardCache = new Map<string, { mtimeMs: number; card: SpaceCard }>();
  private listCache: { revision: number; items: PlacedSpaceCard[] } | null = null;
  private settingsCache: SpacesSettings | null = null;
  private revision = 1;

  constructor(pimiHome: string) {
    this.root = path.join(pimiHome, "spaces");
  }

  get currentRevision(): number {
    return this.revision;
  }

  private bumpRevision(invalidateId?: string): void {
    this.revision++;
    this.listCache = null;
    if (invalidateId) this.cardCache.delete(invalidateId);
  }

  private settingsPath(): string {
    return path.join(this.root, "settings.json");
  }

  private metaPath(id: string): string {
    return path.join(this.root, `${id}.meta.json`);
  }

  private pdfInfoPath(id: string): string {
    return path.join(this.root, `${id}.pdf.json`);
  }

  private previewPath(id: string): string {
    return path.join(this.root, `${id}.preview.json`);
  }

  private drawingImagePath(id: string): string {
    return path.join(this.root, `${id}.drawing.png`);
  }

  async getSettings(): Promise<SpacesSettings> {
    if (this.settingsCache) return this.settingsCache;
    try {
      const parsed = SpacesSettings.safeParse(
        JSON.parse(await readFile(this.settingsPath(), "utf8")),
      );
      this.settingsCache = parsed.success ? parsed.data : { ...DEFAULT_SPACES_SETTINGS };
    } catch (error) {
      if (error instanceof SyntaxError || (error as NodeJS.ErrnoException).code === "ENOENT") {
        this.settingsCache = { ...DEFAULT_SPACES_SETTINGS };
      } else {
        throw error;
      }
    }
    return this.settingsCache;
  }

  setSettings(patch: Partial<SpacesSettings>): Promise<SpacesSettings> {
    return this.serialize(async () => {
      const current = await this.getSettings();
      const next: SpacesSettings = {
        autoTag: typeof patch.autoTag === "boolean" ? patch.autoTag : current.autoTag,
      };
      await writePrivateFileAtomic(this.settingsPath(), JSON.stringify(next));
      this.settingsCache = next;
      this.bumpRevision();
      return next;
    });
  }

  private async readMeta(id: string): Promise<SpaceCardMeta | undefined> {
    try {
      const parsed = SpaceCardMeta.safeParse(JSON.parse(await readFile(this.metaPath(id), "utf8")));
      return parsed.success ? cleanMeta(parsed.data) : undefined;
    } catch (error) {
      if (error instanceof SyntaxError || (error as NodeJS.ErrnoException).code === "ENOENT") {
        return undefined;
      }
      throw error;
    }
  }

  private async writeMeta(id: string, meta: SpaceCardMeta | undefined): Promise<void> {
    const cleaned = meta ? cleanMeta(meta) : undefined;
    if (!cleaned) {
      await rm(this.metaPath(id), { force: true });
      return;
    }
    await writePrivateFileAtomic(this.metaPath(id), JSON.stringify(cleaned));
  }

  private async readPdfInfo(id: string): Promise<StoredPdfInfo | null> {
    try {
      const parsed = StoredPdfInfo.safeParse(
        JSON.parse(await readFile(this.pdfInfoPath(id), "utf8")),
      );
      return parsed.success ? parsed.data : null;
    } catch (error) {
      if (error instanceof SyntaxError || (error as NodeJS.ErrnoException).code === "ENOENT") {
        return null;
      }
      throw error;
    }
  }

  private async ensurePdfInfo(file: Extract<ItemFile, { kind: "pdf" }>): Promise<StoredPdfInfo> {
    const existing = await this.readPdfInfo(file.id);
    if (
      existing &&
      (existing.text.length >= 120 ||
        existing.sizeBytes <= 10_000 ||
        this.retriedPdfIds.has(file.id))
    ) {
      return existing;
    }
    if (existing) this.retriedPdfIds.add(file.id);
    const rawBytes = await readFile(file.path);
    const filename = existing?.filename || `${file.id}.pdf`;
    const extracted = await extractPdfContent(file.path, rawBytes, filename);
    if (existing && extracted.text.length <= existing.text.length) {
      return existing;
    }
    const info: StoredPdfInfo = {
      filename,
      title: extracted.title,
      pageCount: extracted.pageCount,
      sizeBytes: rawBytes.byteLength,
      excerpt: extracted.excerpt,
      text: extracted.text,
      pages: extracted.pages,
    };
    await writePrivateFileAtomic(this.pdfInfoPath(file.id), JSON.stringify(info)).catch(() => {});
    return info;
  }

  private async files(): Promise<ItemFile[]> {
    const entries = await readdir(this.root, { withFileTypes: true }).catch(
      (error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT") return [];
        throw error;
      },
    );
    return entries.flatMap((entry): ItemFile[] => {
      if (!entry.isFile()) return [];
      // Three-part names (`<id>.preview.json`, `<id>.drawing.png`, `<id>.meta.json`, `<id>.pdf.json`) belong to a card.
      const [id, ext, extra] = entry.name.split(".");
      if (extra !== undefined || !SpaceItemId.safeParse(id).success) return [];
      const file = { id, path: path.join(this.root, entry.name) };
      if (ext === "pdf") return [{ ...file, kind: "pdf" }];
      const mime = imageTypes.get(ext);
      if (mime) return [{ ...file, kind: "image", mime }];
      const kind = textKinds.get(ext);
      return kind ? [{ ...file, kind }] : [];
    });
  }

  async list(): Promise<PlacedSpaceCard[]> {
    return this.serialize(async () => {
      if (this.listCache && this.listCache.revision === this.revision) {
        return this.listCache.items;
      }
      const files = await this.files();
      const activeIds = new Set(files.map((file) => file.id));
      for (const cachedId of this.cardCache.keys()) {
        if (!activeIds.has(cachedId)) this.cardCache.delete(cachedId);
      }
      const [items, layout] = await Promise.all([
        Promise.all(files.map((file) => this.listIO(() => this.card(file)))),
        this.readLayout(),
      ]);
      const placed: PlacedSpaceCard[] = [];
      for (const item of items) {
        const at = layout[item.id];
        placed.push(at ? { ...item, at } : { ...item });
      }
      placed.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id));
      this.listCache = { revision: this.revision, items: placed };
      return placed;
    });
  }

  private layoutPath(): string {
    return path.join(this.root, "layout.json");
  }

  private async readLayout(): Promise<Record<string, SpacePlacement>> {
    try {
      const result = Layout.safeParse(JSON.parse(await readFile(this.layoutPath(), "utf8")));
      return result.success ? result.data : {};
    } catch (error) {
      if (error instanceof SyntaxError || (error as NodeJS.ErrnoException).code === "ENOENT")
        return {};
      throw error;
    }
  }

  /** Call inside `serialize`. Drops entries for cards that no longer exist. */
  private async writeLayout(changes: Record<string, SpacePlacement | null>) {
    const ids = new Set((await this.files()).map((file) => file.id));
    const layout = { ...(await this.readLayout()), ...changes };
    const kept = Object.entries(layout).filter(
      (entry): entry is [string, SpacePlacement] => entry[1] !== null && ids.has(entry[0]),
    );
    await writePrivateFileAtomic(this.layoutPath(), JSON.stringify(Object.fromEntries(kept)));
  }

  /** Moves or resizes cards. Unknown ids are ignored; the card may have just been removed. */
  place(positions: { id: string; at: SpacePlacement }[]) {
    return this.serialize(async () => {
      await this.writeLayout(Object.fromEntries(positions.map(({ id, at }) => [id, at])));
      this.bumpRevision();
    });
  }

  async search(query: string, limit = MAX_CARDS) {
    const cards = await this.list();
    const signal = AbortSignal.timeout(PREVIEW_TIMEOUT_MS);
    const indexed = await Promise.all(
      cards.map((card) => (card.kind === "link" ? this.previewLink(card, signal) : card)),
    );
    const extraTexts = new Map<string, string>();
    await Promise.all(
      indexed.map(async (card) => {
        if (card.kind !== "pdf") return;
        const info = await this.readPdfInfo(card.id);
        if (info?.text) extraTexts.set(card.id, info.text);
      }),
    );
    const result = await this.searchIndex.search(indexed, query, limit, extraTexts);
    return {
      ...result,
      unindexedLinks: indexed.filter((card) => card.kind === "link" && !card.preview).length,
      excerptedLinks: indexed.filter((card) => card.kind === "link" && card.preview?.truncated)
        .length,
    };
  }

  private async card(file: ItemFile): Promise<SpaceCard> {
    const fileStat = await stat(file.path);
    const metaStat = await stat(this.metaPath(file.id)).catch(() => null);
    const cacheStamp = fileStat.mtimeMs + (metaStat ? metaStat.mtimeMs : 0);
    const cached = this.cardCache.get(file.id);
    if (cached && cached.mtimeMs === cacheStamp) {
      return cached.card;
    }
    const updatedAt = fileStat.mtime.toISOString();
    const meta = await this.readMeta(file.id);
    let built: SpaceCard;
    if (file.kind === "image") {
      built = { id: file.id, updatedAt, kind: "image", mime: file.mime, ...(meta && { meta }) };
    } else if (file.kind === "pdf") {
      const info = await this.ensurePdfInfo(file);
      built = {
        id: file.id,
        updatedAt,
        kind: "pdf",
        filename: info.filename,
        title: info.title,
        pageCount: info.pageCount,
        sizeBytes: info.sizeBytes,
        excerpt: info.excerpt,
        ...(meta && { meta }),
      };
    } else {
      const text = await readFile(file.path, "utf8");
      if (file.kind === "note") {
        built = { id: file.id, updatedAt, kind: "note", text, ...(meta && { meta }) };
      } else if (file.kind === "drawing") {
        const drawing = parseDrawing(text);
        if ("error" in drawing) throw new SpaceInputError("This card contains an invalid drawing.");
        const { elements } = drawing;
        built = {
          id: file.id,
          updatedAt,
          kind: "drawing",
          elements,
          outline: drawingOutline(elements),
          ...(meta && { meta }),
        };
      } else {
        const url = parsePimiSpaceUrl(text);
        if (!url) throw new SpaceInputError("This card contains an invalid link.");
        const preview = await this.readPreview(file.id);
        built = {
          id: file.id,
          updatedAt,
          kind: "link",
          url: url.href,
          embedUrl: pimiSpaceEmbed(url),
          ...(preview && { preview }),
          ...(meta && { meta }),
        };
      }
    }
    this.cardCache.set(file.id, { mtimeMs: cacheStamp, card: built });
    return built;
  }

  private async readPreview(id: string): Promise<SpaceLinkPreview | null> {
    try {
      const result = SpaceLinkPreview.safeParse(
        JSON.parse(await readFile(this.previewPath(id), "utf8")),
      );
      return result.success ? result.data : null;
    } catch (error) {
      if (error instanceof SyntaxError || (error as NodeJS.ErrnoException).code === "ENOENT")
        return null;
      throw error;
    }
  }

  private async previewLink(
    card: LinkCard,
    signal = AbortSignal.timeout(PREVIEW_TIMEOUT_MS),
  ): Promise<LinkCard> {
    if (card.preview || signal.aborted || Date.now() < (this.previewRetries.get(card.id) ?? 0))
      return card;
    let pending = this.previews.get(card.id);
    if (!pending) {
      pending = this.previewIO(async () => {
        if (signal.aborted) return null;
        const preview = await fetchSpaceLinkPreview(new URL(card.url), card.embedUrl, signal).catch(
          () => null,
        );
        return this.serialize(async () => {
          const savedUrl = await readFile(path.join(this.root, `${card.id}.link`), "utf8").catch(
            (error: NodeJS.ErrnoException) => {
              if (error.code === "ENOENT") return null;
              throw error;
            },
          );
          if (savedUrl !== card.url) return null;
          if (preview) {
            await writePrivateFileAtomic(this.previewPath(card.id), JSON.stringify(preview));
            const settings = await this.getSettings();
            if (settings.autoTag) {
              const existingMeta = (await this.readMeta(card.id)) ?? {};
              const generated = autoTagSpaceCard({
                kind: "link",
                url: card.url,
                title: preview.title,
                text: preview.text,
              });
              const merged = normalizeTags([...(existingMeta.tags ?? []), ...generated]);
              await this.writeMeta(card.id, { ...existingMeta, tags: merged });
            }
            this.bumpRevision(card.id);
          } else this.previewRetries.set(card.id, Date.now() + PREVIEW_RETRY_MS);
          return preview;
        });
      })
        // The URL has already been saved. A failed optional preview must not
        // make the caller retry the card creation or hide other search results.
        .catch(() => null)
        .finally(() => this.previews.delete(card.id));
      this.previews.set(card.id, pending);
    }
    const preview = await pending;
    if (!preview) return card;
    const freshMeta = await this.readMeta(card.id);
    return { ...card, preview, ...(freshMeta && { meta: freshMeta }) };
  }

  async read(id: string) {
    const file = (await this.files()).find((entry) => entry.id === id);
    if (!file) return null;
    try {
      const item = await this.card(file);
      if (item.kind === "image")
        return { ...item, data: (await readFile(file.path)).toString("base64") };
      if (item.kind === "pdf" && file.kind === "pdf") {
        const info = await this.ensurePdfInfo(file);
        return { ...item, text: info.text, pages: info.pages };
      }
      if (item.kind === "drawing") {
        let image: Buffer;
        try {
          image = await readFile(this.drawingImagePath(id));
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
          image = renderDrawingPng(item.elements);
          await writePrivateFileAtomic(this.drawingImagePath(id), image).catch(() => {});
        }
        return { ...item, mime: "image/png" as const, data: image.toString("base64") };
      }
      return item.kind === "link" ? await this.previewLink(item) : item;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    }
  }

  async readPdfBytes(id: string): Promise<{ filename: string; data: Buffer } | null> {
    const file = (await this.files()).find((entry) => entry.id === id && entry.kind === "pdf");
    if (!file) return null;
    const [data, info] = await Promise.all([readFile(file.path), this.readPdfInfo(id)]);
    return { filename: info?.filename ?? `${id}.pdf`, data };
  }

  private async readLinkPaperText(item: LinkCard): Promise<SpacePaperTextResult> {
    const page = await fetchSpaceLinkText(
      item.url,
      item.embedUrl,
      AbortSignal.timeout(PAPER_TEXT_TIMEOUT_MS),
    ).catch(() => null);
    if (page?.text) {
      return {
        title: item.meta?.title || page.title || item.preview?.title || item.url,
        text: page.text,
        truncated: page.truncated,
        source: "link",
      };
    }
    const previewed = await this.previewLink(item);
    return {
      title: previewed.meta?.title || previewed.preview?.title || previewed.url,
      text: previewed.preview?.text ?? "",
      truncated: previewed.preview?.truncated,
      source: "preview",
    };
  }

  async readPaperText(id: string): Promise<SpacePaperTextResult | null> {
    const file = (await this.files()).find((entry) => entry.id === id);
    if (!file) return null;
    const item = await this.card(file);
    if (item.kind === "pdf" && file.kind === "pdf") {
      const info = await this.ensurePdfInfo(file);
      return {
        title: item.meta?.title || info.title,
        text: info.text,
        pages: info.pages,
        pageCount: info.pageCount,
        source: "pdf",
      };
    }
    if (item.kind === "link") return this.readLinkPaperText(item);
    if (item.kind === "note") {
      return { title: item.meta?.title || "Note", text: item.text, source: "note" };
    }
    return null;
  }

  async addNote(text: string, at?: SpacePoint) {
    const url = parsePimiSpaceUrl(text.trim());
    const settings = await this.getSettings();
    const isArxivHost =
      url !== null && (url.hostname === "arxiv.org" || url.hostname.endsWith(".arxiv.org"));
    const initialMeta: SpaceCardMeta | undefined = url
      ? cleanMeta({
          readingStatus: isArxivHost ? "to-read" : undefined,
          tags: settings.autoTag ? autoTagSpaceCard({ kind: "link", url: url.href }) : undefined,
        })
      : cleanMeta({
          tags: settings.autoTag ? autoTagSpaceCard({ kind: "note", text }) : undefined,
        });
    const card = url
      ? await this.add({ type: { kind: "link" }, data: url.href, at, meta: initialMeta })
      : await this.add({ type: { kind: "note" }, data: text, at, meta: initialMeta });
    return card.kind === "link" ? { ...(await this.previewLink(card)), at: card.at } : card;
  }

  async addImage(data: Buffer, mime: ImageType, at?: SpacePoint) {
    const settings = await this.getSettings();
    const meta = settings.autoTag
      ? cleanMeta({ tags: autoTagSpaceCard({ kind: "image" }) })
      : undefined;
    return this.add({ type: { kind: "image", mime }, data, at, meta });
  }

  /** `elements` must come from parseDrawing. */
  async addDrawing(elements: DrawingElement[], image: Buffer, at?: SpacePoint) {
    const data = JSON.stringify({ elements });
    const settings = await this.getSettings();
    const meta = settings.autoTag
      ? cleanMeta({ tags: autoTagSpaceCard({ kind: "drawing", text: drawingOutline(elements) }) })
      : undefined;
    return this.add({ type: { kind: "drawing" }, data, drawingImage: image, at, meta });
  }

  async addPdf(data: Buffer, filename: string, at?: SpacePoint): Promise<PlacedSpaceCard> {
    const id = randomUUID();
    const safeFilename = path.basename(filename || "paper.pdf").slice(0, 300) || "paper.pdf";
    const stagedPath = path.join(this.root, `${id}.pdf.staging`);
    await writePrivateFileAtomic(stagedPath, data);
    let extracted;
    try {
      extracted = await extractPdfContent(stagedPath, data, safeFilename);
    } finally {
      await rm(stagedPath, { force: true }).catch(() => {});
    }
    return this.serialize(async () => {
      if ((await this.files()).length >= MAX_CARDS) {
        throw new SpaceInputError(
          `Spaces holds up to ${MAX_CARDS} cards. Remove a card to add another.`,
          409,
        );
      }
      const pdfPath = path.join(this.root, `${id}.pdf`);
      await writePrivateFileAtomic(pdfPath, data);
      const info: StoredPdfInfo = {
        filename: safeFilename,
        title: extracted.title,
        pageCount: extracted.pageCount,
        sizeBytes: data.byteLength,
        excerpt: extracted.excerpt,
        text: extracted.text,
        pages: extracted.pages,
      };
      await writePrivateFileAtomic(this.pdfInfoPath(id), JSON.stringify(info));
      const settings = await this.getSettings();
      const meta = cleanMeta({
        readingStatus: "to-read",
        tags: settings.autoTag
          ? autoTagSpaceCard({
              kind: "pdf",
              title: `${info.title} ${safeFilename}`,
              text: info.text,
            })
          : undefined,
      });
      if (meta) await this.writeMeta(id, meta);
      if (at) await this.writeLayout({ [id]: at });
      this.bumpRevision(id);
      const card = await this.card({ id, path: pdfPath, kind: "pdf" });
      return at ? { ...card, at } : card;
    });
  }

  updateMeta(
    id: string,
    patch: Omit<Partial<SpaceCardMeta>, "readingStatus"> & {
      readingStatus?: SpaceReadingStatus | null;
    },
  ): Promise<PlacedSpaceCard> {
    return this.serialize(async () => {
      const file = (await this.files()).find((entry) => entry.id === id);
      if (!file) throw new SpaceInputError("This card no longer exists.", 404);
      const existing = (await this.readMeta(id)) ?? {};
      const next: SpaceCardMeta = {
        ...existing,
        ...(patch.title !== undefined ? { title: patch.title } : {}),
        ...(patch.tags !== undefined ? { tags: patch.tags } : {}),
        ...(patch.note !== undefined ? { note: patch.note } : {}),
        ...(patch.highlights !== undefined ? { highlights: patch.highlights } : {}),
      };
      if (patch.readingStatus === null) {
        delete next.readingStatus;
      } else if (patch.readingStatus !== undefined) {
        next.readingStatus = patch.readingStatus;
      }
      await this.writeMeta(id, next);
      this.bumpRevision(id);
      const [card, layout] = await Promise.all([this.card(file), this.readLayout()]);
      const at = layout[id];
      return at ? { ...card, at } : card;
    });
  }

  private async computeAutoTags(card: SpaceCard): Promise<string[]> {
    const note = card.meta?.note ?? "";
    const customTitle = card.meta?.title;
    switch (card.kind) {
      case "pdf": {
        const info = await this.readPdfInfo(card.id);
        return autoTagSpaceCard({
          kind: "pdf",
          title: `${customTitle ?? card.title} ${card.filename}`,
          text: info?.text ?? card.excerpt,
        });
      }
      case "link":
        return autoTagSpaceCard({
          kind: "link",
          title: customTitle ?? card.preview?.title,
          url: card.url,
          text: `${card.preview?.text ?? ""}\n${note}`,
        });
      case "note":
        return autoTagSpaceCard({
          kind: "note",
          title: customTitle,
          text: `${card.text}\n${note}`,
        });
      case "drawing":
        return autoTagSpaceCard({
          kind: "drawing",
          title: customTitle,
          text: `${card.outline}\n${note}`,
        });
      case "image":
        return autoTagSpaceCard({ kind: "image", title: customTitle, text: note });
    }
  }

  autoTagCard(id: string): Promise<PlacedSpaceCard> {
    return this.serialize(async () => {
      const file = (await this.files()).find((entry) => entry.id === id);
      if (!file) throw new SpaceInputError("This card no longer exists.", 404);
      const card = await this.card(file);
      const generated = await this.computeAutoTags(card);
      const existing = card.meta ?? {};
      const merged = normalizeTags([...(existing.tags ?? []), ...generated]);
      await this.writeMeta(id, { ...existing, tags: merged });
      this.bumpRevision(id);
      const [updated, layout] = await Promise.all([this.card(file), this.readLayout()]);
      const at = layout[id];
      return at ? { ...updated, at } : updated;
    });
  }

  autoTagAll(): Promise<{ updated: number; items: PlacedSpaceCard[] }> {
    return this.serialize(async () => {
      const files = await this.files();
      let updated = 0;
      for (const file of files) {
        const card = await this.card(file);
        const generated = await this.computeAutoTags(card);
        const existing = card.meta ?? {};
        const before = existing.tags ?? [];
        const merged = normalizeTags([...before, ...generated]) ?? [];
        if (merged.length !== before.length || merged.some((tag, idx) => tag !== before[idx])) {
          await this.writeMeta(file.id, { ...existing, tags: merged });
          this.cardCache.delete(file.id);
          updated += 1;
        }
      }
      if (updated > 0) this.bumpRevision();
      const layout = await this.readLayout();
      const cards = await Promise.all(files.map((file) => this.listIO(() => this.card(file))));
      const items: PlacedSpaceCard[] = [];
      for (const item of cards) {
        const at = layout[item.id];
        items.push(at ? { ...item, at } : { ...item });
      }
      items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id));
      this.listCache = { revision: this.revision, items };
      return { updated, items };
    });
  }

  private add({
    type,
    data,
    drawingImage,
    at,
    meta,
  }: {
    type: { kind: "image"; mime: ImageType } | { kind: TextKind };
    data: string | Buffer;
    drawingImage?: Buffer;
    at?: SpacePoint;
    meta?: SpaceCardMeta;
  }): Promise<PlacedSpaceCard> {
    return this.serialize(async () => {
      if ((await this.files()).length >= MAX_CARDS) {
        throw new SpaceInputError(
          `Spaces holds up to ${MAX_CARDS} cards. Remove a card to add another.`,
          409,
        );
      }
      const id = randomUUID();
      const extension =
        type.kind === "image" ? imageExtensions[type.mime] : textExtensions[type.kind];
      const file = { ...type, id, path: path.join(this.root, `${id}.${extension}`) };
      // The image goes first so a listed drawing always has one.
      if (drawingImage) await writePrivateFileAtomic(this.drawingImagePath(id), drawingImage);
      await writePrivateFileAtomic(file.path, data);
      if (meta) await this.writeMeta(id, meta);
      if (at) await this.writeLayout({ [id]: at });
      this.bumpRevision(id);
      const card = await this.card(file);
      return at ? { ...card, at } : card;
    });
  }

  editNote(id: string, text: string) {
    return this.serialize(async () => {
      const file = (await this.files()).find((entry) => entry.id === id && entry.kind === "note");
      if (!file) throw new SpaceInputError("This note no longer exists.", 404);
      await writePrivateFileAtomic(file.path, text);
      this.bumpRevision(id);
      return this.card(file);
    });
  }

  /**
   * `elements` must come from parseDrawing. A drawing grows to fit what is drawn in it, so an
   * edit can move its corner; `at` is saved with the content.
   */
  editDrawing({
    id,
    elements,
    image,
    at,
  }: {
    id: string;
    elements: DrawingElement[];
    image: Buffer;
    at?: SpacePoint;
  }) {
    return this.serialize(async () => {
      const file = (await this.files()).find(
        (entry) => entry.id === id && entry.kind === "drawing",
      );
      if (!file) throw new SpaceInputError("This drawing no longer exists.", 404);
      await writePrivateFileAtomic(this.drawingImagePath(id), image);
      await writePrivateFileAtomic(file.path, JSON.stringify({ elements }));
      if (at) await this.writeLayout({ [id]: at });
      this.bumpRevision(id);
      const card = await this.card(file);
      return at ? { ...card, at } : card;
    });
  }

  remove(id: string) {
    return this.serialize(async () => {
      const file = (await this.files()).find((entry) => entry.id === id);
      if (!file) return;
      await rm(file.path, { force: true });
      await rm(this.metaPath(id), { force: true });
      await this.writeLayout({ [id]: null });
      if (file.kind === "drawing") await rm(this.drawingImagePath(id), { force: true });
      if (file.kind === "pdf") await rm(this.pdfInfoPath(id), { force: true });
      if (file.kind === "link") {
        await rm(this.previewPath(id), { force: true });
        this.previewRetries.delete(id);
      }
      this.bumpRevision(id);
    });
  }
}

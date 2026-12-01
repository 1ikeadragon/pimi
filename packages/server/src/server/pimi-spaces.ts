// Pimi. PolyForm-Noncommercial-1.0.0.
import { randomUUID } from "node:crypto";
import { readFile, readdir, rm, stat } from "node:fs/promises";
import path from "node:path";
import pLimit from "p-limit";
import { z } from "zod";
import { parsePimiSpaceUrl, pimiSpaceEmbed } from "@pimi/protocol/pimi-task";
import { writePrivateFileAtomic } from "./private-files.js";
import { SpacesSearch } from "./pimi-spaces-search.js";
import { fetchSpaceLinkPreview, SpaceLinkPreview } from "./pimi-space-link-preview.js";
import { type DrawingElement, drawingOutline, parseDrawing } from "./pimi-space-drawing.js";
import { renderDrawingPng } from "./pimi-space-drawing-render.js";

const MAX_CARDS = 200;
const PREVIEW_TIMEOUT_MS = 4_000;
const PREVIEW_RETRY_MS = 5 * 60_000;
export const SpaceItemId = z.uuid();
export const SpaceNote = z.string().max(65536).regex(/\S/, "Enter a note.");
export const SpaceSearchQuery = z.string().trim().min(1).max(160);
export const SpaceImageType = z.enum(["image/png", "image/jpeg", "image/webp"]);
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
  | { kind: TextKind }
);
export type SpaceCard = { id: string; updatedAt: string } & (
  | { kind: "note"; text: string }
  | { kind: "image"; mime: ImageType }
  | { kind: "link"; url: string; embedUrl: string | null; preview?: SpaceLinkPreview }
  | { kind: "drawing"; elements: DrawingElement[]; outline: string }
);
/** A card as the Spaces canvas lists it; `at` is missing until the card is first placed. */
export type PlacedSpaceCard = SpaceCard & { at?: SpacePlacement };
type LinkCard = Extract<SpaceCard, { kind: "link" }>;

export class SpaceInputError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

export class PimiSpaces {
  private readonly root: string;
  private readonly serialize = pLimit(1);
  private readonly listIO = pLimit(8);
  private readonly previewIO = pLimit(4);
  private readonly previews = new Map<string, Promise<SpaceLinkPreview | null>>();
  private readonly previewRetries = new Map<string, number>();
  private readonly searchIndex = new SpacesSearch();
  private readonly cardCache = new Map<string, { mtimeMs: number; card: SpaceCard }>();
  private listCache: { revision: number; items: PlacedSpaceCard[] } | null = null;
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

  private async files(): Promise<ItemFile[]> {
    const entries = await readdir(this.root, { withFileTypes: true }).catch(
      (error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT") return [];
        throw error;
      },
    );
    return entries.flatMap((entry): ItemFile[] => {
      if (!entry.isFile()) return [];
      // Three-part names (`<id>.preview.json`, `<id>.drawing.png`) belong to a card.
      const [id, ext, extra] = entry.name.split(".");
      if (extra !== undefined || !SpaceItemId.safeParse(id).success) return [];
      const file = { id, path: path.join(this.root, entry.name) };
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
    const result = await this.searchIndex.search(indexed, query, limit);
    return {
      ...result,
      unindexedLinks: indexed.filter((card) => card.kind === "link" && !card.preview).length,
      excerptedLinks: indexed.filter((card) => card.kind === "link" && card.preview?.truncated)
        .length,
    };
  }

  private async card(file: ItemFile): Promise<SpaceCard> {
    const fileStat = await stat(file.path);
    const cached = this.cardCache.get(file.id);
    if (cached && cached.mtimeMs === fileStat.mtimeMs) {
      return cached.card;
    }
    const updatedAt = fileStat.mtime.toISOString();
    let built: SpaceCard;
    if (file.kind === "image") {
      built = { id: file.id, updatedAt, kind: "image", mime: file.mime };
    } else {
      const text = await readFile(file.path, "utf8");
      if (file.kind === "note") {
        built = { id: file.id, updatedAt, kind: "note", text };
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
        };
      }
    }
    this.cardCache.set(file.id, { mtimeMs: fileStat.mtimeMs, card: built });
    return built;
  }

  private previewPath(id: string): string {
    return path.join(this.root, `${id}.preview.json`);
  }

  private drawingImagePath(id: string): string {
    return path.join(this.root, `${id}.drawing.png`);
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
    return preview ? { ...card, preview } : card;
  }

  async read(id: string) {
    const file = (await this.files()).find((entry) => entry.id === id);
    if (!file) return null;
    try {
      const item = await this.card(file);
      if (item.kind === "image")
        return { ...item, data: (await readFile(file.path)).toString("base64") };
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

  async addNote(text: string, at?: SpacePoint) {
    const url = parsePimiSpaceUrl(text.trim());
    const card = url
      ? await this.add({ type: { kind: "link" }, data: url.href, at })
      : await this.add({ type: { kind: "note" }, data: text, at });
    return card.kind === "link" ? { ...(await this.previewLink(card)), at: card.at } : card;
  }

  addImage(data: Buffer, mime: ImageType, at?: SpacePoint) {
    return this.add({ type: { kind: "image", mime }, data, at });
  }

  /** `elements` must come from parseDrawing. */
  addDrawing(elements: DrawingElement[], image: Buffer, at?: SpacePoint) {
    const data = JSON.stringify({ elements });
    return this.add({ type: { kind: "drawing" }, data, drawingImage: image, at });
  }

  private add({
    type,
    data,
    drawingImage,
    at,
  }: {
    type: { kind: "image"; mime: ImageType } | { kind: TextKind };
    data: string | Buffer;
    drawingImage?: Buffer;
    at?: SpacePoint;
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
      await this.writeLayout({ [id]: null });
      if (file.kind === "drawing") await rm(this.drawingImagePath(id), { force: true });
      if (file.kind === "link") {
        await rm(this.previewPath(id), { force: true });
        this.previewRetries.delete(id);
      }
      this.bumpRevision(id);
    });
  }
}

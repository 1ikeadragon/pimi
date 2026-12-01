// Pimi. PolyForm-Noncommercial-1.0.0.
import type { RequestHandler } from "express";
import { PIMI_SPACE_IMAGE_BYTES } from "@pimi/protocol/pimi-task";
import { z } from "zod";
import {
  SpaceImageType,
  SpaceInputError,
  SpaceItemId,
  SpaceNote,
  SpacePlacement,
  SpacePoint,
  SpaceSearchQuery,
  type PimiSpaces,
} from "./pimi-spaces.js";
import { SpacesReferences } from "./pimi-spaces-reference.js";
import { DRAWING_JSON_CHARS, DRAWING_PNG_BYTES, parseDrawing } from "./pimi-space-drawing.js";

const imageSignatures = {
  "image/png": (bytes: Buffer) =>
    bytes.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex")),
  "image/jpeg": (bytes: Buffer) => bytes.subarray(0, 3).equals(Buffer.from("ffd8ff", "hex")),
  "image/webp": (bytes: Buffer) =>
    bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP",
};

function decodePastedImage(data: string, mime: z.infer<typeof SpaceImageType>): Buffer {
  const bytes = Buffer.from(data, "base64");
  if (
    bytes.length > PIMI_SPACE_IMAGE_BYTES ||
    bytes.toString("base64") !== data ||
    !imageSignatures[mime](bytes)
  ) {
    throw new SpaceInputError("Paste a valid PNG, JPEG or WebP image up to 4 MB.");
  }
  return bytes;
}

function decodeDrawing(drawing: string, png: string) {
  const parsed = parseDrawing(drawing);
  if ("error" in parsed) throw new SpaceInputError(parsed.error);
  const image = Buffer.from(png, "base64");
  if (
    image.length > DRAWING_PNG_BYTES ||
    image.toString("base64") !== png ||
    !imageSignatures["image/png"](image)
  ) {
    throw new SpaceInputError("This drawing is too large to save. Remove some strokes.");
  }
  return { elements: parsed.elements, image };
}

const DrawingJson = z.string().max(DRAWING_JSON_CHARS);
const DrawingPng = z.string().max(4 * Math.ceil(DRAWING_PNG_BYTES / 3));

const input = z.discriminatedUnion("action", [
  z.strictObject({
    action: z.literal("list"),
    sinceRevision: z.number().int().min(0).optional(),
  }),
  z.strictObject({ action: z.literal("search"), query: SpaceSearchQuery }),
  z.strictObject({ action: z.literal("preview-link"), id: SpaceItemId }),
  z.strictObject({
    action: z.literal("find-reference"),
    query: SpaceSearchQuery,
    arxiv: z.boolean(),
  }),
  z.strictObject({ action: z.literal("add-note"), text: SpaceNote, at: SpacePoint.optional() }),
  z.strictObject({ action: z.literal("edit-note"), id: SpaceItemId, text: SpaceNote }),
  z.strictObject({ action: z.literal("remove"), id: SpaceItemId }),
  z.strictObject({ action: z.literal("image"), id: SpaceItemId }),
  z.strictObject({
    action: z.literal("add-drawing"),
    drawing: DrawingJson,
    png: DrawingPng,
    at: SpacePoint.optional(),
  }),
  z.strictObject({
    action: z.literal("layout"),
    positions: z
      .array(z.strictObject({ id: SpaceItemId, at: SpacePlacement }))
      .min(1)
      .max(200),
  }),
  z.strictObject({
    action: z.literal("edit-drawing"),
    id: SpaceItemId,
    drawing: DrawingJson,
    png: DrawingPng,
    at: SpacePoint.optional(),
  }),
  z.strictObject({
    action: z.literal("add-image"),
    mime: SpaceImageType,
    data: z.string().max(4 * Math.ceil(PIMI_SPACE_IMAGE_BYTES / 3)),
    at: SpacePoint.optional(),
  }),
]);

type SpacesInput = z.infer<typeof input>;
type Action<Name extends SpacesInput["action"]> = Extract<SpacesInput, { action: Name }>;
type ReadInput = Action<"list" | "search" | "preview-link" | "find-reference" | "image">;
type WriteInput = Exclude<SpacesInput, ReadInput>;

interface SpacesContext {
  spaces: PimiSpaces;
  references: SpacesReferences;
}

function isRead(body: SpacesInput): body is ReadInput {
  return ["list", "search", "preview-link", "find-reference", "image"].includes(body.action);
}

async function read({ spaces, references }: SpacesContext, body: ReadInput): Promise<object> {
  switch (body.action) {
    case "list": {
      const revision = spaces.currentRevision;
      if (body.sinceRevision !== undefined && body.sinceRevision === revision) {
        return { unchanged: true, revision };
      }
      return { items: await spaces.list(), revision: spaces.currentRevision };
    }
    case "search": {
      const result = await spaces.search(body.query);
      return {
        items: result.items.map(({ card }) => card),
        mode: result.mode,
        unindexedLinks: result.unindexedLinks,
      };
    }
    case "preview-link": {
      const item = await spaces.read(body.id);
      if (item?.kind !== "link") throw new SpaceInputError("This link no longer exists.", 404);
      return { item };
    }
    case "find-reference": {
      const matches = await references.find(await spaces.list(), body.query, body.arxiv);
      return {
        items: matches.map(({ id, kind }) => ({ id, kind })),
        reference: matches.length === 1 ? matches[0] : undefined,
      };
    }
    case "image": {
      const item = await spaces.read(body.id);
      if (item?.kind !== "image" && item?.kind !== "drawing")
        throw new SpaceInputError("This image no longer exists.", 404);
      return { mime: item.mime, data: item.data };
    }
  }
}

async function write(spaces: PimiSpaces, body: WriteInput): Promise<object> {
  switch (body.action) {
    case "add-note":
      return { item: await spaces.addNote(body.text, body.at) };
    case "edit-note":
      return { item: await spaces.editNote(body.id, body.text) };
    case "layout":
      await spaces.place(body.positions);
      return { placed: true };
    case "remove":
      await spaces.remove(body.id);
      return { removed: true };
    case "add-drawing": {
      const { elements, image } = decodeDrawing(body.drawing, body.png);
      return { item: await spaces.addDrawing(elements, image, body.at) };
    }
    case "edit-drawing": {
      const { elements, image } = decodeDrawing(body.drawing, body.png);
      return { item: await spaces.editDrawing({ id: body.id, elements, image, at: body.at }) };
    }
    case "add-image":
      return {
        item: await spaces.addImage(decodePastedImage(body.data, body.mime), body.mime, body.at),
      };
  }
}

export function createPimiSpacesHandler(
  spaces: PimiSpaces,
  reportError: (error: unknown) => void,
): RequestHandler {
  const context = { spaces, references: new SpacesReferences() };
  return async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const parsed = input.safeParse(req.body);
    if (!parsed.success) {
      res
        .status(400)
        .json({ error: "Enter a note, draw something, or paste an image up to 4 MB." });
      return;
    }
    const body = parsed.data;
    try {
      res.json(isRead(body) ? await read(context, body) : await write(spaces, body));
    } catch (error) {
      if (error instanceof SpaceInputError) {
        res.status(error.status).json({ error: error.message });
      } else {
        reportError(error);
        res.status(500).json({ error: "Spaces couldn’t read or save this card. Try again." });
      }
    }
  };
}

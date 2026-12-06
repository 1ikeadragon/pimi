// Pimi. PolyForm-Noncommercial-1.0.0.
import { cp } from "node:fs/promises";

await cp(new URL("../../../pimi/", import.meta.url), new URL("../dist/pimi/", import.meta.url), {
  recursive: true,
  filter: (path) =>
    !path.endsWith(".md") && !path.includes("/pimi/reader") && !path.endsWith("/build-reader.mjs"),
});

await cp(
  new URL("../../app/public/pimi-textures/", import.meta.url),
  new URL("../dist/pimi/public/pimi-textures/", import.meta.url),
  { recursive: true },
);

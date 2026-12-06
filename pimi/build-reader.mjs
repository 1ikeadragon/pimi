// Pimi. PolyForm-Noncommercial-1.0.0.
import { copyFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const publicDir = path.join(__dirname, "public");

await mkdir(publicDir, { recursive: true });

await build({
  entryPoints: [path.join(__dirname, "reader", "index.tsx")],
  bundle: true,
  format: "esm",
  target: ["chrome124", "safari17", "firefox124"],
  minify: true,
  sourcemap: false,
  jsx: "automatic",
  define: {
    "process.env.NODE_ENV": '"production"',
  },
  outfile: path.join(publicDir, "paper-reader.bundle.js"),
});

await copyFile(
  path.join(rootDir, "node_modules", "pdfjs-dist", "build", "pdf.worker.min.mjs"),
  path.join(publicDir, "pdf.worker.min.mjs"),
);

console.log("Built pimi/public/paper-reader.bundle.js and copied pdf.worker.min.mjs");

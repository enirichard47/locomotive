import { cp, mkdir, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const publicDir = path.join(root, "public");
const outputDir = path.join(root, "dist", "spa");
const functionAssetsDir = path.join(root, "vercel-function-assets");

// Clear only the generated Vite bundle so a previous deploy's hashed assets
// aren't copied back into the next build as source public files.
await rm(path.join(publicDir, "assets"), { recursive: true, force: true });
await rm(path.join(publicDir, "index.html"), { force: true });
await rm(functionAssetsDir, { recursive: true, force: true });

await build({ root });
await cp(outputDir, publicDir, { recursive: true, force: true });
await mkdir(functionAssetsDir, { recursive: true });
await cp(path.join(outputDir, "index.html"), path.join(functionAssetsDir, "index.html"));
await cp(path.join(outputDir, "assets"), path.join(functionAssetsDir, "assets"), { recursive: true });

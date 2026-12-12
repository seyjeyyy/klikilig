// Builds public/accessories/catselfie.png (the "Cat Selfie" buddy) from a background-removed
// cutout of the cat (scripts/assets/catselfie-cut.png). Run: node scripts/build-catselfie.mjs
// The cat fills the bottom of the frame, so everything under its top outline is made solid
// (the background remover left the blurry paw half see-through).
import sharp from "sharp";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC = path.join(root, "scripts/assets/catselfie-cut.png");
const OUT = path.join(root, "public/accessories/catselfie.png");

const { data, info } = await sharp(SRC).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
const W = info.width, H = info.height;
for (let x = 0; x < W; x++) {
  let top = -1;
  for (let y = 0; y < H; y++) if (data[(y * W + x) * 4 + 3] > 140) { top = y; break; }
  if (top < 0) continue;
  for (let y = top + 4; y < H; y++) { const i = (y * W + x) * 4 + 3; if (data[i] > 24) data[i] = 255; }
}
// The 3:4 booth tile is 768x1024: the cat spans the full width, sitting on the bottom edge.
const FW = 768, FH = 1024, ch = Math.round((H / W) * FW);
const cat = await sharp(data, { raw: { width: W, height: H, channels: 4 } }).resize(FW, ch).png().toBuffer();
await sharp({ create: { width: FW, height: FH, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
  .composite([{ input: cat, left: 0, top: FH - ch }]).png({ compressionLevel: 9 }).toFile(OUT);
console.log("wrote", OUT);

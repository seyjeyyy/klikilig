"use client";
import { registerTexture, TEXTURE_KEYS, type TextureKey } from "./index";

/** Decoded overlay images, shared by the WebGL preview and the CPU capture path. */
const images = new Map<TextureKey, Promise<HTMLImageElement | null>>();
let all: Promise<void> | null = null;

export function textureUrl(key: TextureKey) { return `/overlays/${key}.png`; }

export function loadTextureImage(key: TextureKey): Promise<HTMLImageElement | null> {
  let p = images.get(key);
  if (!p) {
    p = new Promise((resolve) => {
      const img = new Image();
      img.decoding = "async";
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = textureUrl(key);
    });
    images.set(key, p);
  }
  return p;
}

/** Load every overlay once and register CPU pixels (for capture + thumbnails). Safe to call often. */
export function loadFilterTextures(): Promise<void> {
  if (all) return all;
  all = Promise.all(TEXTURE_KEYS.map(async (key) => {
    const img = await loadTextureImage(key);
    if (!img) return;
    const c = document.createElement("canvas");
    c.width = img.naturalWidth; c.height = img.naturalHeight;
    const ctx = c.getContext("2d", { willReadFrequently: true });
    if (!ctx) return;
    ctx.drawImage(img, 0, 0);
    const d = ctx.getImageData(0, 0, c.width, c.height);
    registerTexture(key, { width: d.width, height: d.height, data: d.data });
  })).then(() => undefined);
  return all;
}

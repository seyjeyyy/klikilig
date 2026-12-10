"use client";
/**
 * On-device face tracking for cute face accessories (ears, hats, crowns).
 * MediaPipe Face Landmarker runs locally in the browser; no image leaves the device.
 * The pose is expressed in TILE-normalized coordinates (0..1, same crop/mirror as
 * drawCover), so the preview, other people's view and the captured tile all agree.
 */
import type { FaceLandmarker } from "@mediapipe/tasks-vision";

const VERSION = "1.3.0";
const WASM = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VERSION}/wasm`;
const MODEL = "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";

export type FacePose = {
  tx: number; ty: number; // top of the head
  nx: number; ny: number; // nose tip
  lx: number; ly: number; // left side of the face (as seen)
  rx: number; ry: number; // right side of the face (as seen)
  w: number; // face width, as a fraction of tile width
  roll: number; // radians
  mouth: number; // 0 closed .. 1 wide open
  ax: number; ay: number; // eye on the left (as seen)
  bx: number; by: number; // eye on the right (as seen)
  mx: number; my: number; // mouth centre
  cx: number; cy: number; // chin
};

let landmarkerPromise: Promise<FaceLandmarker> | null = null;
export function loadFaceTracker(): Promise<FaceLandmarker> {
  landmarkerPromise ??= (async () => {
    const { FaceLandmarker, FilesetResolver } = await import("@mediapipe/tasks-vision");
    const files = await FilesetResolver.forVisionTasks(WASM);
    const make = (delegate: "GPU" | "CPU") => FaceLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetPath: MODEL, delegate }, runningMode: "VIDEO", numFaces: 1,
    });
    return make("GPU").catch(() => make("CPU"));
  })();
  landmarkerPromise.catch(() => { landmarkerPromise = null; });
  return landmarkerPromise;
}

/** Map a normalized video point into the 3:4 tile, matching drawCover's crop and mirror. */
function toTile(x: number, y: number, vw: number, vh: number, mirror: boolean, tileAspect = 3 / 4) {
  const W = tileAspect, H = 1;
  const scale = Math.max(W / vw, H / vh);
  const cw = W / scale, ch = H / scale;
  const sx = (vw - cw) / 2, sy = (vh - ch) / 2;
  let tx = (x * vw - sx) / cw;
  const ty = (y * vh - sy) / ch;
  if (mirror) tx = 1 - tx;
  return { x: tx, y: ty };
}

let lastTs = 0;
export function detectPose(lm: FaceLandmarker, video: HTMLVideoElement, mirror: boolean): FacePose | null {
  if (video.readyState < 2 || !video.videoWidth) return null;
  const now = performance.now();
  const ts = now <= lastTs ? lastTs + 1 : now;
  lastTs = ts;
  const res = lm.detectForVideo(video, ts);
  const pts = res.faceLandmarks?.[0];
  if (!pts) return null;
  const vw = video.videoWidth, vh = video.videoHeight;
  const P = (i: number) => toTile(pts[i].x, pts[i].y, vw, vh, mirror);
  const forehead = P(10), chin = P(152), a = P(234), b = P(454), nose = P(1), upLip = P(13), loLip = P(14);
  const mid = (i: number, j: number) => { const p = P(i), q = P(j); return { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }; };
  const e1 = mid(33, 133), e2 = mid(362, 263);
  const [ea, eb] = e1.x <= e2.x ? [e1, e2] : [e2, e1];
  const mouthC = { x: (upLip.x + loLip.x) / 2, y: (upLip.y + loLip.y) / 2 };
  const [l, r] = a.x <= b.x ? [a, b] : [b, a];
  // tile is 3:4, so convert x to the same unit as y before measuring
  const dx = (r.x - l.x) * 0.75, dy = r.y - l.y;
  const wNorm = Math.hypot(dx, dy) / 0.75;
  const faceH = Math.hypot((chin.x - forehead.x) * 0.75, chin.y - forehead.y);
  const top = { x: forehead.x + (forehead.x - chin.x) * 0.18, y: forehead.y + (forehead.y - chin.y) * 0.18 };
  const mouth = Math.min(1, Math.max(0, (Math.hypot((loLip.x - upLip.x) * 0.75, loLip.y - upLip.y) / Math.max(faceH, 1e-3) - 0.03) * 8));
  const r3 = (v: number) => Math.round(v * 1000) / 1000;
  return {
    tx: r3(top.x), ty: r3(top.y), nx: r3(nose.x), ny: r3(nose.y), lx: r3(l.x), ly: r3(l.y), rx: r3(r.x), ry: r3(r.y),
    w: r3(wNorm), roll: r3(Math.atan2(dy, dx)), mouth: r3(mouth),
    ax: r3(ea.x), ay: r3(ea.y), bx: r3(eb.x), by: r3(eb.y), mx: r3(mouthC.x), my: r3(mouthC.y), cx: r3(chin.x), cy: r3(chin.y),
  };
}

export function sanitizePose(raw: unknown): FacePose | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const keys = ["tx", "ty", "nx", "ny", "lx", "ly", "rx", "ry", "w", "roll", "mouth", "ax", "ay", "bx", "by", "mx", "my", "cx", "cy"] as const;
  const out = {} as FacePose;
  for (const k of keys) {
    const v = Number(o[k]);
    if (!Number.isFinite(v) || Math.abs(v) > 5) return null;
    out[k] = v;
  }
  return out;
}

/** Smoothly move a displayed pose toward the latest one (for other people's ~10 Hz updates). */
export function lerpPose(a: FacePose | null, b: FacePose | null, k: number): FacePose | null {
  if (!b) return null;
  if (!a) return b;
  const o = {} as FacePose;
  for (const key of Object.keys(b) as (keyof FacePose)[]) o[key] = a[key] + (b[key] - a[key]) * k;
  return o;
}

/**
 * Cute face accessories, drawn with Canvas 2D from a tracked FacePose.
 * All artwork is original and code-drawn. Sizes are relative to the face width,
 * so they look the same on a 240px preview and the 720px captured tile.
 */
import type { FacePose } from "./face";

export const ACCESSORY_GROUPS = ["Animals", "Hats", "Glasses", "Face"] as const;
export type AccessoryGroup = (typeof ACCESSORY_GROUPS)[number];

export const ACCESSORIES = [
  { id: "none", name: "None", group: "" },
  { id: "cat", name: "Cat", group: "Animals" },
  { id: "puppy", name: "Puppy", group: "Animals" },
  { id: "bunny", name: "Bunny", group: "Animals" },
  { id: "bear", name: "Bear", group: "Animals" },
  { id: "fox", name: "Fox", group: "Animals" },
  { id: "panda", name: "Panda", group: "Animals" },
  { id: "shark", name: "Shark", group: "Animals" },
  { id: "whale", name: "Whale", group: "Animals" },
  { id: "flowers", name: "Flower Crown", group: "Hats" },
  { id: "bow", name: "Big Bow", group: "Hats" },
  { id: "cap", name: "Cap", group: "Hats" },
  { id: "beanie", name: "Beanie", group: "Hats" },
  { id: "tophat", name: "Top Hat", group: "Hats" },
  { id: "party", name: "Party Hat", group: "Hats" },
  { id: "crown", name: "Crown", group: "Hats" },
  { id: "cowboy", name: "Cowboy Hat", group: "Hats" },
  { id: "shades", name: "Shades", group: "Glasses" },
  { id: "heartshades", name: "Heart Shades", group: "Glasses" },
  { id: "starshades", name: "Star Shades", group: "Glasses" },
  { id: "nerd", name: "Round Glasses", group: "Glasses" },
  { id: "mustache", name: "Mustache", group: "Face" },
  { id: "beard", name: "Beard", group: "Face" },
  { id: "masquerade", name: "Masquerade", group: "Face" },
  { id: "heromask", name: "Hero Mask", group: "Face" },
  { id: "clown", name: "Clown Nose", group: "Face" },
  { id: "freckles", name: "Freckles", group: "Face" },
] as const;
export type AccessoryId = (typeof ACCESSORIES)[number]["id"];
export const isAccessory = (v: unknown): v is AccessoryId => ACCESSORIES.some((a) => a.id === v);

/**
 * A person can wear several accessories at once. The set travels as one string,
 * e.g. "cap,shades,beard"; "none" means nothing. One item per group for Animals,
 * Hats and Glasses (they sit in the same spot); Face items mix freely.
 */
export const MAX_WORN = 6;
const GROUP_RANK: Record<string, number> = { Face: 0, Glasses: 1, Animals: 2, Hats: 3 };
const SINGLE_GROUPS = new Set(["Animals", "Hats", "Glasses"]);
const groupOf = (id: string) => ACCESSORIES.find((a) => a.id === id)?.group ?? "";

export function parseAccessories(v: unknown): AccessoryId[] {
  if (typeof v !== "string") return [];
  const out: AccessoryId[] = [];
  for (const id of v.split(",")) if (id !== "none" && isAccessory(id) && !out.includes(id)) out.push(id);
  return out.slice(0, MAX_WORN);
}
export const isAccessorySet = (v: unknown): v is string => v === "none" || parseAccessories(v).length > 0;
export const joinAccessories = (ids: AccessoryId[]) => (ids.length ? ids.join(",") : "none");

export function toggleAccessory(set: string, id: AccessoryId): string {
  if (id === "none") return "none";
  const ids = parseAccessories(set);
  if (ids.includes(id)) return joinAccessories(ids.filter((x) => x !== id));
  const g = groupOf(id);
  const kept = SINGLE_GROUPS.has(g) ? ids.filter((x) => groupOf(x) !== g) : ids;
  if (id === "masquerade" || id === "heromask") return joinAccessories([...kept.filter((x) => x !== "masquerade" && x !== "heromask"), id].slice(-MAX_WORN));
  return joinAccessories([...kept, id].slice(-MAX_WORN));
}

/** Take off only what is worn from one group (the "None" tile in that group). */
export const clearGroup = (set: string, group: string) => joinAccessories(parseAccessories(set).filter((x) => groupOf(x) !== group));

/** Draw every accessory in the set, back to front (beard under mustache, hats on top). */
export function drawAccessory(ctx: Ctx, set: string, pose: FacePose | null, w: number, h: number) {
  if (!pose) return;
  const order = (id: string) => (GROUP_RANK[groupOf(id)] ?? 0) * 100 + (id === "beard" ? -1 : ACCESSORIES.findIndex((a) => a.id === id));
  for (const id of parseAccessories(set).sort((a, b) => order(a) - order(b))) drawOne(ctx, id, pose, w, h);
}

type Ctx = CanvasRenderingContext2D;

function ear(ctx: Ctx, x: number, y: number, w: number, h: number, tilt: number, outer: string, inner?: string, round = false) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(tilt);
  const shape = (s: number) => {
    ctx.beginPath();
    if (round) ctx.ellipse(0, -h * 0.5 * s, w * 0.5 * s, h * 0.5 * s, 0, 0, Math.PI * 2);
    else {
      ctx.moveTo(-w * 0.5 * s, 0);
      ctx.quadraticCurveTo(-w * 0.35 * s, -h * 0.9 * s, 0, -h * s);
      ctx.quadraticCurveTo(w * 0.35 * s, -h * 0.9 * s, w * 0.5 * s, 0);
      ctx.closePath();
    }
  };
  ctx.fillStyle = outer;
  ctx.strokeStyle = "rgba(67,24,32,.25)";
  ctx.lineWidth = Math.max(1, w * 0.04);
  shape(1); ctx.fill(); ctx.stroke();
  if (inner) { ctx.fillStyle = inner; ctx.translate(0, -h * 0.06); shape(0.6); ctx.fill(); }
  ctx.restore();
}

function blush(ctx: Ctx, u: number) {
  ctx.fillStyle = "rgba(255,120,150,.35)";
  for (const s of [-1, 1]) { ctx.beginPath(); ctx.ellipse(s * u * 0.3, u * 0.42, u * 0.1, u * 0.06, 0, 0, Math.PI * 2); ctx.fill(); }
}

function flower(ctx: Ctx, x: number, y: number, r: number, petal: string) {
  ctx.fillStyle = petal;
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    ctx.beginPath(); ctx.arc(x + Math.cos(a) * r * 0.6, y + Math.sin(a) * r * 0.6, r * 0.55, 0, Math.PI * 2); ctx.fill();
  }
  ctx.fillStyle = "#ffd23d";
  ctx.beginPath(); ctx.arc(x, y, r * 0.38, 0, Math.PI * 2); ctx.fill();
}

function heartPath(ctx: Ctx, x: number, y: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x, y + r * 0.9);
  ctx.bezierCurveTo(x - r * 1.5, y - r * 0.1, x - r * 0.9, y - r * 1.2, x, y - r * 0.45);
  ctx.bezierCurveTo(x + r * 0.9, y - r * 1.2, x + r * 1.5, y - r * 0.1, x, y + r * 0.9);
  ctx.closePath();
}

function starPath(ctx: Ctx, x: number, y: number, r: number, points = 5, inner = 0.5) {
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / points, rr = i % 2 ? r * inner : r;
    if (i) ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); else ctx.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  ctx.closePath();
}

function shine(ctx: Ctx, x: number, y: number, r: number) {
  ctx.fillStyle = "rgba(255,255,255,.55)";
  ctx.beginPath(); ctx.ellipse(x - r * 0.35, y - r * 0.35, r * 0.22, r * 0.12, -0.6, 0, Math.PI * 2); ctx.fill();
}

/**
 * Draw an accessory onto a canvas of size w×h whose content is the same 3:4 tile the pose
 * was measured in. Coordinates: origin at the top of the head, x along the face's roll.
 */
function drawOne(ctx: Ctx, id: AccessoryId, pose: FacePose, w: number, h: number) {
  if (id === "none") return;
  const u = pose.w * w; // face width in px
  if (u < 8) return;
  const top = { x: pose.tx * w, y: pose.ty * h };
  const nose = { x: pose.nx * w, y: pose.ny * h };
  ctx.save();
  ctx.translate(top.x, top.y);
  ctx.rotate(pose.roll);
  // nose position in the rotated frame
  const nx = Math.cos(-pose.roll) * (nose.x - top.x) - Math.sin(-pose.roll) * (nose.y - top.y);
  const ny = Math.sin(-pose.roll) * (nose.x - top.x) + Math.cos(-pose.roll) * (nose.y - top.y);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  // any tracked point, in the same rotated frame
  const L = (px: number, py: number) => {
    const dx = px * w - top.x, dy = py * h - top.y;
    return { x: Math.cos(-pose.roll) * dx - Math.sin(-pose.roll) * dy, y: Math.sin(-pose.roll) * dx + Math.cos(-pose.roll) * dy };
  };
  const eA = L(pose.ax, pose.ay), eB = L(pose.bx, pose.by), mo = L(pose.mx, pose.my), ch = L(pose.cx, pose.cy);
  const eyeY = (eA.y + eB.y) / 2, eyeX = (eA.x + eB.x) / 2;
  const eyeD = Math.max(u * 0.2, Math.abs(eB.x - eA.x));
  const hatY = eyeY * 0.34; // hat band sits on the forehead
  const ink = "rgba(40,16,22,.55)";

  switch (id) {
    case "cat":
      ear(ctx, -u * 0.32, u * 0.03, u * 0.34, u * 0.38, -0.35, "#f6c9d3", "#ff8fab");
      ear(ctx, u * 0.32, u * 0.03, u * 0.34, u * 0.38, 0.35, "#f6c9d3", "#ff8fab");
      ctx.save(); ctx.translate(nx, ny);
      ctx.fillStyle = "#ff7a95";
      ctx.beginPath(); ctx.moveTo(-u * 0.05, -u * 0.03); ctx.lineTo(u * 0.05, -u * 0.03); ctx.lineTo(0, u * 0.03); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = "rgba(67,24,32,.55)"; ctx.lineWidth = Math.max(1, u * 0.012);
      for (const s of [-1, 1]) for (const k of [-1, 0, 1]) {
        ctx.beginPath(); ctx.moveTo(s * u * 0.12, u * 0.03 + k * u * 0.03); ctx.lineTo(s * u * 0.36, k * u * 0.07); ctx.stroke();
      }
      ctx.restore();
      ctx.save(); ctx.translate(0, ny - u * 0.4); blush(ctx, u); ctx.restore();
      break;
    case "puppy":
      for (const s of [-1, 1]) {
        ctx.save(); ctx.translate(s * u * 0.34, u * 0.02); ctx.rotate(-s * 0.95);
        ctx.fillStyle = "#a8714f"; ctx.strokeStyle = "rgba(67,24,32,.3)"; ctx.lineWidth = Math.max(1, u * 0.015);
        ctx.beginPath(); ctx.ellipse(0, u * 0.2, u * 0.13, u * 0.26, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.fillStyle = "#c99a7d"; ctx.beginPath(); ctx.ellipse(0, u * 0.23, u * 0.07, u * 0.17, 0, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
      }
      ctx.save(); ctx.translate(nx, ny);
      if (pose.mouth > 0.25) {
        ctx.fillStyle = "#ff7a95";
        ctx.beginPath(); ctx.ellipse(0, u * 0.3, u * 0.08, u * 0.14 * Math.min(1, pose.mouth + 0.3), 0, 0, Math.PI * 2); ctx.fill();
      }
      ctx.fillStyle = "#2b1a1e"; ctx.beginPath(); ctx.ellipse(0, 0, u * 0.09, u * 0.06, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "rgba(255,255,255,.7)"; ctx.beginPath(); ctx.ellipse(-u * 0.03, -u * 0.02, u * 0.025, u * 0.015, 0, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
      break;
    case "bunny":
      ear(ctx, -u * 0.18, 0, u * 0.22, u * 0.75, -0.15, "#ffffff", "#ffb7c9");
      ear(ctx, u * 0.18, 0, u * 0.22, u * 0.75, 0.2, "#ffffff", "#ffb7c9");
      ctx.save(); ctx.translate(nx, ny);
      ctx.fillStyle = "#ff9fb2"; ctx.beginPath(); ctx.ellipse(0, 0, u * 0.045, u * 0.032, 0, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
      ctx.save(); ctx.translate(0, ny - u * 0.4); blush(ctx, u); ctx.restore();
      break;
    case "bear":
      ear(ctx, -u * 0.36, u * 0.06, u * 0.26, u * 0.26, 0, "#8a5a44", "#d9a98a", true);
      ear(ctx, u * 0.36, u * 0.06, u * 0.26, u * 0.26, 0, "#8a5a44", "#d9a98a", true);
      ctx.save(); ctx.translate(nx, ny);
      ctx.fillStyle = "#3a2420"; ctx.beginPath(); ctx.ellipse(0, 0, u * 0.07, u * 0.05, 0, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
      ctx.save(); ctx.translate(0, ny - u * 0.4); blush(ctx, u); ctx.restore();
      break;
    case "fox":
      ear(ctx, -u * 0.32, u * 0.03, u * 0.32, u * 0.44, -0.3, "#f2843a", "#fff3e6");
      ear(ctx, u * 0.32, u * 0.03, u * 0.32, u * 0.44, 0.3, "#f2843a", "#fff3e6");
      ctx.save(); ctx.translate(nx, ny);
      ctx.fillStyle = "#2b1a1e"; ctx.beginPath(); ctx.ellipse(0, 0, u * 0.06, u * 0.04, 0, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
      break;
    case "panda":
      ear(ctx, -u * 0.36, u * 0.06, u * 0.24, u * 0.24, 0, "#1f1a1c", undefined, true);
      ear(ctx, u * 0.36, u * 0.06, u * 0.24, u * 0.24, 0, "#1f1a1c", undefined, true);
      ctx.save(); ctx.translate(0, ny - u * 0.4); blush(ctx, u); ctx.restore();
      break;
    case "shark": {
      // soft gray hood with a fin on top and a row of tiny white teeth at the brim
      const hw = u * 0.68, hh = u * 0.5, brim = u * 0.16;
      ctx.fillStyle = "#7f93a8"; ctx.strokeStyle = "rgba(30,40,55,.35)"; ctx.lineWidth = Math.max(1, u * 0.015);
      ctx.beginPath();
      ctx.moveTo(-hw, brim);
      ctx.bezierCurveTo(-hw, -hh * 1.1, hw, -hh * 1.1, hw, brim);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = "#e9eef3";
      ctx.beginPath(); ctx.ellipse(0, brim * 0.6, hw * 0.75, brim * 0.7, 0, Math.PI, 0); ctx.fill();
      ctx.fillStyle = "#6b7f95";
      ctx.beginPath(); ctx.moveTo(-u * 0.12, -hh * 0.8); ctx.quadraticCurveTo(u * 0.02, -hh * 1.7, u * 0.2, -hh * 1.55); ctx.quadraticCurveTo(u * 0.08, -hh * 1.2, u * 0.14, -hh * 0.8); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = "#ffffff";
      const n = 9;
      for (let i = 0; i < n; i++) {
        const x = -hw * 0.85 + (i + 0.5) * ((hw * 1.7) / n);
        ctx.beginPath(); ctx.moveTo(x - u * 0.045, brim); ctx.lineTo(x + u * 0.045, brim); ctx.lineTo(x, brim + u * 0.08); ctx.closePath(); ctx.fill();
      }
      ctx.fillStyle = "#1f2a36";
      for (const s of [-1, 1]) { ctx.beginPath(); ctx.arc(s * hw * 0.55, -hh * 0.1, u * 0.035, 0, Math.PI * 2); ctx.fill(); }
      break;
    }
    case "whale": {
      // little blue whale sitting on the head, blowing a water spout
      const bw = u * 0.42, bh = u * 0.24, cy = -bh * 0.75;
      ctx.fillStyle = "#4a90d9"; ctx.strokeStyle = "rgba(20,40,80,.3)"; ctx.lineWidth = Math.max(1, u * 0.015);
      ctx.beginPath(); ctx.ellipse(0, cy, bw, bh, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(bw * 0.85, cy); ctx.quadraticCurveTo(bw * 1.25, cy - bh * 0.2, bw * 1.45, cy - bh * 0.9); ctx.quadraticCurveTo(bw * 1.2, cy - bh * 0.1, bw * 1.5, cy + bh * 0.1); ctx.quadraticCurveTo(bw * 1.2, cy + bh * 0.2, bw * 0.85, cy + bh * 0.2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = "#cfe6ff"; ctx.beginPath(); ctx.ellipse(-bw * 0.1, cy + bh * 0.45, bw * 0.7, bh * 0.45, 0, 0, Math.PI); ctx.fill();
      ctx.fillStyle = "#1f2a36"; ctx.beginPath(); ctx.arc(-bw * 0.55, cy - bh * 0.1, u * 0.028, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "rgba(255,120,150,.5)"; ctx.beginPath(); ctx.ellipse(-bw * 0.4, cy + bh * 0.2, u * 0.04, u * 0.025, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = "#7fc8ff"; ctx.lineWidth = Math.max(1.5, u * 0.03);
      for (const s of [-1, 0, 1]) {
        ctx.beginPath(); ctx.moveTo(-bw * 0.1, cy - bh); ctx.quadraticCurveTo(-bw * 0.1 + s * u * 0.05, cy - bh - u * 0.2, -bw * 0.1 + s * u * 0.14, cy - bh - u * 0.22); ctx.stroke();
      }
      ctx.fillStyle = "#a8dcff";
      for (const s of [-1, 1]) { ctx.beginPath(); ctx.arc(-bw * 0.1 + s * u * 0.16, cy - bh - u * 0.2, u * 0.03, 0, Math.PI * 2); ctx.fill(); }
      break;
    }
    case "flowers": {
      const colors = ["#ff8fab", "#ffffff", "#ffb38a", "#cdb4ff", "#ff8fab", "#ffffff", "#ffb38a"];
      ctx.strokeStyle = "#5fa86b"; ctx.lineWidth = Math.max(1.5, u * 0.025);
      ctx.beginPath(); ctx.ellipse(0, u * 0.12, u * 0.55, u * 0.16, 0, Math.PI * 1.05, Math.PI * 1.95); ctx.stroke();
      colors.forEach((c, i) => {
        const a = Math.PI * (1.08 + (0.84 * i) / (colors.length - 1));
        flower(ctx, Math.cos(a) * u * 0.55, u * 0.12 + Math.sin(a) * u * 0.16, u * (i % 2 ? 0.07 : 0.09), c);
      });
      break;
    }
    case "bow": {
      ctx.save(); ctx.translate(u * 0.28, -u * 0.02); ctx.rotate(0.25);
      ctx.fillStyle = "#ff4d6d"; ctx.strokeStyle = "rgba(67,24,32,.3)"; ctx.lineWidth = Math.max(1, u * 0.015);
      for (const s of [-1, 1]) {
        ctx.beginPath(); ctx.moveTo(0, 0);
        ctx.bezierCurveTo(s * u * 0.12, -u * 0.18, s * u * 0.34, -u * 0.12, s * u * 0.3, 0);
        ctx.bezierCurveTo(s * u * 0.34, u * 0.12, s * u * 0.12, u * 0.18, 0, 0);
        ctx.fill(); ctx.stroke();
      }
      ctx.fillStyle = "#e0314f"; ctx.beginPath(); ctx.ellipse(0, 0, u * 0.06, u * 0.07, 0, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
      break;
    }

    case "shades":
    case "heartshades":
    case "starshades":
    case "nerd": {
      const r = eyeD * 0.42;
      const frame = id === "heartshades" ? "#e0314f" : id === "starshades" ? "#f2a900" : id === "nerd" ? "#2b1a1e" : "#1b1416";
      const lensFill = (x: number, y: number) => {
        if (id === "nerd") return "rgba(200,230,255,.25)";
        const g = ctx.createLinearGradient(x, y - r, x, y + r);
        if (id === "heartshades") { g.addColorStop(0, "#ff5c8a"); g.addColorStop(1, "#b3123a"); }
        else if (id === "starshades") { g.addColorStop(0, "#ffd84d"); g.addColorStop(1, "#ff8a1f"); }
        else { g.addColorStop(0, "#3a3438"); g.addColorStop(1, "#08060a"); }
        return g;
      };
      ctx.strokeStyle = frame; ctx.lineWidth = Math.max(1.5, u * (id === "nerd" ? 0.03 : 0.022));
      // arms toward the face sides, bridge between the lenses
      ctx.beginPath();
      ctx.moveTo(eA.x - r, eyeY - r * 0.2); ctx.lineTo(-u * 0.5, eyeY - r * 0.35);
      ctx.moveTo(eB.x + r, eyeY - r * 0.2); ctx.lineTo(u * 0.5, eyeY - r * 0.35);
      ctx.moveTo(eA.x + r * 0.8, eyeY - r * 0.25); ctx.quadraticCurveTo(eyeX, eyeY - r * 0.6, eB.x - r * 0.8, eyeY - r * 0.25);
      ctx.stroke();
      for (const e of [eA, eB]) {
        const y = eyeY;
        if (id === "heartshades") heartPath(ctx, e.x, y, r * 0.85);
        else if (id === "starshades") starPath(ctx, e.x, y, r * 1.15, 5, 0.55);
        else if (id === "nerd") { ctx.beginPath(); ctx.arc(e.x, y, r * 0.95, 0, Math.PI * 2); }
        else { ctx.beginPath(); ctx.roundRect(e.x - r * 1.05, y - r * 0.7, r * 2.1, r * 1.45, [r * 0.35, r * 0.35, r * 0.8, r * 0.8]); }
        ctx.fillStyle = lensFill(e.x, y); ctx.fill(); ctx.stroke();
        if (id !== "nerd") shine(ctx, e.x, y, r);
      }
      break;
    }

    case "cap": {
      ctx.fillStyle = "#e0314f"; ctx.strokeStyle = ink; ctx.lineWidth = Math.max(1, u * 0.015);
      ctx.beginPath(); ctx.ellipse(0, hatY, u * 0.56, u * 0.52, 0, Math.PI, 0); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = "rgba(255,255,255,.35)";
      for (const s of [-0.5, 0, 0.5]) { ctx.beginPath(); ctx.moveTo(0, hatY - u * 0.52); ctx.quadraticCurveTo(s * u * 0.5, hatY - u * 0.3, s * u * 0.62, hatY); ctx.stroke(); }
      ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.arc(0, hatY - u * 0.52, u * 0.04, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#b51f3c"; ctx.strokeStyle = ink;
      ctx.beginPath(); ctx.ellipse(0, hatY + u * 0.01, u * 0.66, u * 0.13, 0, 0, Math.PI); ctx.lineTo(-u * 0.56, hatY); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = "#fff"; ctx.beginPath(); ctx.roundRect(-u * 0.13, hatY - u * 0.3, u * 0.26, u * 0.16, u * 0.04); ctx.fill();
      ctx.fillStyle = "#e0314f"; heartPath(ctx, 0, hatY - u * 0.22, u * 0.05); ctx.fill();
      break;
    }
    case "beanie": {
      ctx.fillStyle = "#6c5ce7"; ctx.strokeStyle = ink; ctx.lineWidth = Math.max(1, u * 0.015);
      ctx.beginPath(); ctx.ellipse(0, hatY, u * 0.55, u * 0.58, 0, Math.PI, 0); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = "#8e80ff";
      ctx.beginPath(); ctx.roundRect(-u * 0.6, hatY - u * 0.08, u * 1.2, u * 0.2, u * 0.08); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = "rgba(40,16,60,.25)";
      for (let i = -5; i <= 5; i++) { ctx.beginPath(); ctx.moveTo(i * u * 0.1, hatY - u * 0.06); ctx.lineTo(i * u * 0.1, hatY + u * 0.1); ctx.stroke(); }
      ctx.fillStyle = "#ffd6e7";
      for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; ctx.beginPath(); ctx.arc(Math.cos(a) * u * 0.07, hatY - u * 0.6 + Math.sin(a) * u * 0.07, u * 0.07, 0, Math.PI * 2); ctx.fill(); }
      break;
    }
    case "tophat": {
      ctx.fillStyle = "#1d1518"; ctx.strokeStyle = "rgba(255,255,255,.15)"; ctx.lineWidth = Math.max(1, u * 0.012);
      ctx.beginPath(); ctx.roundRect(-u * 0.3, hatY - u * 0.85, u * 0.6, u * 0.85, [u * 0.05, u * 0.05, 0, 0]); ctx.fill(); ctx.stroke();
      ctx.fillStyle = "#e0314f"; ctx.fillRect(-u * 0.3, hatY - u * 0.22, u * 0.6, u * 0.12);
      ctx.fillStyle = "#1d1518";
      ctx.beginPath(); ctx.ellipse(0, hatY, u * 0.58, u * 0.1, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = "rgba(255,255,255,.12)"; ctx.fillRect(-u * 0.22, hatY - u * 0.8, u * 0.06, u * 0.55);
      break;
    }
    case "party": {
      ctx.save(); ctx.translate(u * 0.12, hatY - u * 0.02); ctx.rotate(0.18);
      const hgt = u * 0.85, bw = u * 0.32;
      ctx.beginPath(); ctx.moveTo(-bw, 0); ctx.lineTo(0, -hgt); ctx.lineTo(bw, 0); ctx.closePath();
      ctx.fillStyle = "#ff7aa8"; ctx.fill();
      ctx.save(); ctx.clip();
      ctx.fillStyle = "#ffd23d";
      for (let i = 0; i < 5; i++) { ctx.beginPath(); ctx.moveTo(-bw * 2, -i * hgt * 0.22); ctx.lineTo(bw * 2, -i * hgt * 0.22 - hgt * 0.3); ctx.lineTo(bw * 2, -i * hgt * 0.22 - hgt * 0.37); ctx.lineTo(-bw * 2, -i * hgt * 0.22 - hgt * 0.07); ctx.fill(); }
      ctx.restore();
      ctx.beginPath(); ctx.moveTo(-bw, 0); ctx.lineTo(0, -hgt); ctx.lineTo(bw, 0); ctx.closePath();
      ctx.strokeStyle = ink; ctx.lineWidth = Math.max(1, u * 0.015); ctx.stroke();
      ctx.fillStyle = "#5ad1c4";
      for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; ctx.beginPath(); ctx.arc(Math.cos(a) * u * 0.05, -hgt + Math.sin(a) * u * 0.05, u * 0.05, 0, Math.PI * 2); ctx.fill(); }
      ctx.restore();
      break;
    }
    case "crown": {
      const bw = u * 0.42, bh = u * 0.32, y0 = hatY - u * 0.02;
      const g = ctx.createLinearGradient(0, y0 - bh, 0, y0);
      g.addColorStop(0, "#ffe680"); g.addColorStop(1, "#e0a400");
      ctx.beginPath(); ctx.moveTo(-bw, y0);
      ctx.lineTo(-bw, y0 - bh * 0.7); ctx.lineTo(-bw * 0.55, y0 - bh * 0.35); ctx.lineTo(-bw * 0.28, y0 - bh * 1.05);
      ctx.lineTo(0, y0 - bh * 0.4); ctx.lineTo(bw * 0.28, y0 - bh * 1.05); ctx.lineTo(bw * 0.55, y0 - bh * 0.35);
      ctx.lineTo(bw, y0 - bh * 0.7); ctx.lineTo(bw, y0); ctx.closePath();
      ctx.fillStyle = g; ctx.fill(); ctx.strokeStyle = "#a86f00"; ctx.lineWidth = Math.max(1, u * 0.015); ctx.stroke();
      const gems: [number, string][] = [[-bw * 0.6, "#5ad1c4"], [0, "#e0314f"], [bw * 0.6, "#6c5ce7"]];
      for (const [x, c] of gems) { ctx.fillStyle = c; ctx.beginPath(); ctx.arc(x, y0 - bh * 0.2, u * 0.04, 0, Math.PI * 2); ctx.fill(); }
      for (const x of [-bw, -bw * 0.28, bw * 0.28, bw]) { ctx.fillStyle = "#fff6c8"; ctx.beginPath(); ctx.arc(x, y0 - bh * (Math.abs(x) === bw ? 0.72 : 1.07), u * 0.03, 0, Math.PI * 2); ctx.fill(); }
      break;
    }
    case "cowboy": {
      ctx.fillStyle = "#a0673a"; ctx.strokeStyle = "rgba(60,30,10,.5)"; ctx.lineWidth = Math.max(1, u * 0.015);
      // crown with a centre dent
      ctx.beginPath(); ctx.moveTo(-u * 0.34, hatY);
      ctx.bezierCurveTo(-u * 0.38, hatY - u * 0.45, -u * 0.25, hatY - u * 0.62, -u * 0.1, hatY - u * 0.55);
      ctx.quadraticCurveTo(0, hatY - u * 0.48, u * 0.1, hatY - u * 0.55);
      ctx.bezierCurveTo(u * 0.25, hatY - u * 0.62, u * 0.38, hatY - u * 0.45, u * 0.34, hatY);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = "#5b3a1f"; ctx.fillRect(-u * 0.35, hatY - u * 0.12, u * 0.7, u * 0.08);
      ctx.fillStyle = "#b8794a";
      ctx.beginPath(); ctx.moveTo(-u * 0.85, hatY - u * 0.18);
      ctx.quadraticCurveTo(-u * 0.6, hatY + u * 0.1, 0, hatY + u * 0.06);
      ctx.quadraticCurveTo(u * 0.6, hatY + u * 0.1, u * 0.85, hatY - u * 0.18);
      ctx.quadraticCurveTo(u * 0.6, hatY - u * 0.02, 0, hatY - u * 0.04);
      ctx.quadraticCurveTo(-u * 0.6, hatY - u * 0.02, -u * 0.85, hatY - u * 0.18);
      ctx.fill(); ctx.stroke();
      break;
    }

    case "mustache": {
      const y = ny + (mo.y - ny) * 0.5, x = (nx + mo.x) / 2, s = u * 0.22;
      ctx.fillStyle = "#2a170d";
      for (const d of [-1, 1]) {
        ctx.beginPath(); ctx.moveTo(x, y - s * 0.12);
        ctx.bezierCurveTo(x + d * s * 0.5, y - s * 0.45, x + d * s * 1.0, y - s * 0.1, x + d * s * 1.15, y - s * 0.45);
        ctx.bezierCurveTo(x + d * s * 1.3, y - s * 0.2, x + d * s * 1.0, y + s * 0.35, x + d * s * 0.55, y + s * 0.22);
        ctx.quadraticCurveTo(x + d * s * 0.2, y + s * 0.15, x, y + s * 0.1);
        ctx.closePath(); ctx.fill();
        ctx.strokeStyle = "rgba(255,225,200,.35)"; ctx.lineWidth = Math.max(1, u * 0.012); ctx.stroke();
      }
      break;
    }
    case "beard": {
      ctx.fillStyle = "#4a2c1a";
      ctx.beginPath();
      ctx.moveTo(-u * 0.5, eyeY + u * 0.05);
      ctx.bezierCurveTo(-u * 0.52, ch.y - u * 0.05, -u * 0.22, ch.y + u * 0.2, ch.x, ch.y + u * 0.2);
      ctx.bezierCurveTo(u * 0.22, ch.y + u * 0.2, u * 0.52, ch.y - u * 0.05, u * 0.5, eyeY + u * 0.05);
      ctx.lineTo(u * 0.42, eyeY + u * 0.08);
      ctx.bezierCurveTo(u * 0.38, mo.y - u * 0.05, u * 0.2, ny + u * 0.02, nx, ny + u * 0.04);
      ctx.bezierCurveTo(-u * 0.2, ny + u * 0.02, -u * 0.38, mo.y - u * 0.05, -u * 0.42, eyeY + u * 0.08);
      ctx.closePath();
      // leave the mouth open
      const open = Math.max(0.05, pose.mouth) * u * 0.1;
      ctx.ellipse(mo.x, mo.y, u * 0.15, u * 0.05 + open, 0, 0, Math.PI * 2);
      ctx.fill("evenodd");
      ctx.strokeStyle = "rgba(255,220,190,.12)"; ctx.lineWidth = Math.max(1, u * 0.01);
      for (let i = 0; i < 14; i++) { const x = -u * 0.4 + (i / 13) * u * 0.8; ctx.beginPath(); ctx.moveTo(x, mo.y + u * 0.08); ctx.lineTo(x * 0.9, mo.y + u * 0.18); ctx.stroke(); }
      break;
    }
    case "masquerade":
    case "heromask": {
      const r = eyeD * 0.5, y = eyeY;
      ctx.beginPath();
      ctx.moveTo(eA.x - r * 1.6, y - r * 0.6);
      ctx.quadraticCurveTo(eyeX, y - r * 1.5, eB.x + r * 1.6, y - r * 0.6);
      ctx.quadraticCurveTo(eB.x + r * 1.4, y + r * 0.9, eB.x, y + r * 0.85);
      ctx.quadraticCurveTo(eyeX, y + r * 0.3, eA.x, y + r * 0.85);
      ctx.quadraticCurveTo(eA.x - r * 1.4, y + r * 0.9, eA.x - r * 1.6, y - r * 0.6);
      ctx.closePath();
      for (const e of [eA, eB]) ctx.ellipse(e.x, y, r * 0.55, r * 0.36, 0, 0, Math.PI * 2);
      if (id === "masquerade") {
        const g = ctx.createLinearGradient(eA.x - r * 1.6, 0, eB.x + r * 1.6, 0);
        g.addColorStop(0, "#5a2a8a"); g.addColorStop(0.5, "#9a4dd0"); g.addColorStop(1, "#5a2a8a");
        ctx.fillStyle = g;
      } else ctx.fillStyle = "#d72638";
      ctx.fill("evenodd");
      ctx.strokeStyle = id === "masquerade" ? "#f2c14e" : "rgba(60,0,10,.5)"; ctx.lineWidth = Math.max(1, u * 0.015); ctx.stroke();
      if (id === "masquerade") {
        for (let i = 0; i < 3; i++) {
          ctx.save(); ctx.translate(eB.x + r * 1.3, y - r * 0.7); ctx.rotate(0.3 + i * 0.35);
          ctx.fillStyle = ["#f2c14e", "#e0314f", "#5ad1c4"][i];
          ctx.beginPath(); ctx.ellipse(0, -r * 0.9, r * 0.18, r * 0.9, 0, 0, Math.PI * 2); ctx.fill();
          ctx.restore();
        }
      } else {
        ctx.fillStyle = "#d72638";
        for (const d of [-1, 1]) { ctx.beginPath(); ctx.moveTo(d * u * 0.5, y - r * 0.2); ctx.quadraticCurveTo(d * u * 0.68, y + r * 0.6, d * u * 0.62, y + r * 1.4); ctx.quadraticCurveTo(d * u * 0.55, y + r * 0.6, d * u * 0.48, y + r * 0.3); ctx.fill(); }
      }
      break;
    }
    case "clown": {
      const r = u * 0.085;
      const g = ctx.createRadialGradient(nx - r * 0.3, ny - r * 0.3, r * 0.1, nx, ny, r);
      g.addColorStop(0, "#ff6b6b"); g.addColorStop(1, "#c4101f");
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(nx, ny, r, 0, Math.PI * 2); ctx.fill();
      shine(ctx, nx, ny, r);
      break;
    }
    case "freckles": {
      ctx.fillStyle = "rgba(150,80,50,.55)";
      const spots = [[-0.9, 0.9], [-1.2, 1.15], [-0.65, 1.2], [-1.0, 1.45], [-0.45, 1.0], [-1.35, 0.85], [-0.75, 1.55]];
      for (const e of [eA, eB]) {
        const d = e === eA ? 1 : -1;
        for (const [sx, sy] of spots) { ctx.beginPath(); ctx.arc(e.x - d * sx * eyeD * 0.25 - d * eyeD * 0.1, eyeY + sy * eyeD * 0.3, Math.max(0.8, u * 0.011), 0, Math.PI * 2); ctx.fill(); }
      }
      ctx.save(); ctx.translate(0, ny - u * 0.4); blush(ctx, u); ctx.restore();
      break;
    }
  }
  ctx.restore();
}

/** A fixed pose used to draw picker thumbnails on a plain round face. */
export const DEMO_POSE: FacePose = { tx: 0.5, ty: 0.36, nx: 0.5, ny: 0.62, lx: 0.24, ly: 0.58, rx: 0.76, ry: 0.58, w: 0.52, roll: 0, mouth: 0.4, ax: 0.4, ay: 0.58, bx: 0.6, by: 0.58, mx: 0.5, my: 0.74, cx: 0.5, cy: 0.86 };

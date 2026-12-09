"use client";
/** Code-drawn sample postcard faces for the landing page (original artwork, labelled "Sample"). */
function font(varName: string, fallback: string) {
  const v = getComputedStyle(document.documentElement).getPropertyValue(varName).trim();
  return v ? `${v}, ${fallback}` : fallback;
}

function paper(ctx: CanvasRenderingContext2D, W: number, H: number) {
  ctx.fillStyle = "#FFFCF7";
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = "#DAB6AF";
  ctx.lineWidth = 4;
  ctx.strokeRect(18, 18, W - 36, H - 36);
}

function stamp(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
  ctx.fillStyle = "#B31936";
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = "#FFFCF7";
  for (let i = 0; i <= 8; i++) {
    for (const [cx, cy] of [[x + (i * w) / 8, y], [x + (i * w) / 8, y + h], [x, y + (i * h) / 8], [x + w, y + (i * h) / 8]]) {
      ctx.beginPath(); ctx.arc(cx, cy, 6, 0, Math.PI * 2); ctx.fill();
    }
  }
  ctx.beginPath(); ctx.arc(x + w / 2, y + h / 2, w * 0.28, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#B31936";
  const cx = x + w / 2, cy = y + h / 2 + 4, k = w * 0.16;
  ctx.beginPath();
  ctx.moveTo(cx, cy + k);
  ctx.bezierCurveTo(cx - k * 1.6, cy, cx - k * 1.1, cy - k * 1.2, cx, cy - k * 0.4);
  ctx.bezierCurveTo(cx + k * 1.1, cy - k * 1.2, cx + k * 1.6, cy, cx, cy + k);
  ctx.fill();
}

export function drawSampleFront(): HTMLCanvasElement {
  const W = 1200, H = 800;
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const ctx = c.getContext("2d")!;
  paper(ctx, W, H);
  // soft blush wash
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, "rgba(251,225,218,0.9)");
  g.addColorStop(1, "rgba(255,252,247,0)");
  ctx.fillStyle = g;
  ctx.fillRect(18, 18, W - 36, H - 36);
  stamp(ctx, W - 230, 70, 150, 180);
  ctx.fillStyle = "#431820";
  ctx.font = `86px ${font("--font-dm-serif", "Georgia, serif")}`;
  ctx.fillText("Greetings from", 80, 230);
  ctx.fillText("two places at once", 80, 330);
  ctx.strokeStyle = "#B31936";
  ctx.lineWidth = 3;
  for (let i = 0; i < 4; i++) {
    ctx.beginPath();
    for (let x = 0; x < 260; x += 4) ctx.lineTo(W - 470 + x, 120 + i * 30 + Math.sin(x / 14) * 6);
    ctx.stroke();
  }
  ctx.fillStyle = "#B31936";
  ctx.font = `64px ${font("--font-caveat", "cursive")}`;
  ctx.fillText("Turn me over →", 80, H - 110);
  ctx.fillStyle = "#6b4148";
  ctx.font = `600 26px ${font("--font-dm-sans", "sans-serif")}`;
  ctx.fillText("SAMPLE", W - 190, H - 70);
  return c;
}

export function drawSampleBack(): HTMLCanvasElement {
  const W = 1200, H = 800;
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const ctx = c.getContext("2d")!;
  paper(ctx, W, H);
  ctx.strokeStyle = "#DAB6AF"; ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(W / 2, 80); ctx.lineTo(W / 2, H - 80); ctx.stroke();
  // postmark
  ctx.save();
  ctx.translate(W - 180, 170); ctx.rotate(0.2);
  ctx.strokeStyle = "#B31936"; ctx.fillStyle = "#B31936"; ctx.lineWidth = 6;
  ctx.beginPath(); ctx.arc(0, 0, 95, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.arc(0, 0, 74, 0, Math.PI * 2); ctx.stroke();
  ctx.textAlign = "center";
  ctx.font = `700 24px ${font("--font-dm-sans", "sans-serif")}`;
  ctx.fillText("KLIKILIG", 0, -12);
  ctx.font = `30px ${font("--font-dm-serif", "serif")}`;
  ctx.fillText("14 FEB", 0, 26);
  ctx.restore();

  const hand = font("--font-caveat", "cursive");
  ctx.fillStyle = "#6b4148";
  ctx.font = `600 24px ${font("--font-dm-sans", "sans-serif")}`;
  ctx.fillText("IF YOU WERE HERE RIGHT NOW, I’D…", 80, 120);
  ctx.fillStyle = "#431820";
  ctx.font = `58px ${hand}`;
  ["steal your fries", "and pretend I didn’t. 🍟"].forEach((l, i) => ctx.fillText(l, 80, 240 + i * 70));
  ctx.fillStyle = "#B31936";
  ctx.font = `52px ${hand}`;
  ctx.fillText("— Ria", 340, 450);
  ctx.fillStyle = "#431820";
  ctx.font = `58px ${hand}`;
  ["hold your hand", "the whole movie."].forEach((l, i) => ctx.fillText(l, W / 2 + 60, 400 + i * 70));
  ctx.fillStyle = "#B31936";
  ctx.font = `52px ${hand}`;
  ctx.fillText("— Migs", W / 2 + 330, 610);
  ctx.fillStyle = "#6b4148";
  ctx.font = `600 26px ${font("--font-dm-sans", "sans-serif")}`;
  ctx.fillText("SAMPLE NOTE", 80, H - 70);
  return c;
}

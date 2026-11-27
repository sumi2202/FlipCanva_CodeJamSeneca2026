export const CANVAS_W = 1200;
export const CANVAS_H = 800;
export const TURN_DURATION_MS = 60_000;
export const TOTAL_GAME_MS = 600_000;
export const MAX_TURNS = 10;
export const MAX_UNDO_STEPS = 25;

export const NAME_STORAGE_KEY = "flipcanvas_artist_name";
export const GALLERY_STORAGE_KEY = "flipcanvas_saved_gallery";
export const TAB_PLAYER_ID_KEY = "flipcanvas_tab_player_id";

export const PALETTE_COLORS = [
  "#17161c",
  "#64748b",
  "#ffffff",
  "#ef4444",
  "#f97316",
  "#f59e0b",
  "#eab308",
  "#22c55e",
  "#14b8a6",
  "#0ea5e9",
  "#3b82f6",
  "#6366f1",
  "#a855f7",
  "#ec4899",
  "#92400e",
  "#fda4af"
];

export function getOrCreatePlayerId() {
  let id = sessionStorage.getItem(TAB_PLAYER_ID_KEY);
  if (!id) {
    id = "p_" + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
    sessionStorage.setItem(TAB_PLAYER_ID_KEY, id);
  }
  return id;
}

export function sanitizeRoomCode(raw) {
  return String(raw || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 6);
}

export function generateRoomCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

export function formatTime(ms) {
  const clamped = Math.max(0, Math.ceil(ms / 1000));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function hexToRgb(hex) {
  const clean = hex.replace("#", "");
  const num = parseInt(clean, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

export function rgbToHex(r, g, b) {
  return "#" + [r, g, b].map((x) => x.toString(16).padStart(2, "0")).join("");
}

export function loadImageElement(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

export function fillWhite(ctx) {
  ctx.save();
  ctx.globalAlpha = 1;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
  ctx.restore();
}

export function createBlankImageData() {
  const tmp = document.createElement("canvas");
  tmp.width = CANVAS_W;
  tmp.height = CANVAS_H;
  const tctx = tmp.getContext("2d");
  tctx.fillStyle = "#ffffff";
  tctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
  return tctx.getImageData(0, 0, CANVAS_W, CANVAS_H);
}

export async function loadImageOntoCanvas(ctx, src) {
  const img = await loadImageElement(src);
  fillWhite(ctx);
  ctx.drawImage(img, 0, 0, CANVAS_W, CANVAS_H);
}

export function renderStrokeOnCtx(ctx, preStrokeImageData, points, { tool, color, size }) {
  if (!preStrokeImageData || points.length === 0) return;

  ctx.putImageData(preStrokeImageData, 0, 0);
  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.lineWidth = tool === "marker" ? size * 1.45 : size;
  ctx.strokeStyle = tool === "eraser" ? "#ffffff" : color;
  ctx.fillStyle = ctx.strokeStyle;
  ctx.globalAlpha = tool === "marker" ? 0.36 : 1;

  if (points.length === 1) {
    ctx.beginPath();
    ctx.arc(points[0].x, points[0].y, ctx.lineWidth / 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length - 1; i++) {
    const midX = (points[i].x + points[i + 1].x) / 2;
    const midY = (points[i].y + points[i + 1].y) / 2;
    ctx.quadraticCurveTo(points[i].x, points[i].y, midX, midY);
  }
  const last = points[points.length - 1];
  ctx.lineTo(last.x, last.y);
  ctx.stroke();
  ctx.restore();
}

export function floodFillOnCtx(ctx, startX, startY, fillHex) {
  if (startX < 0 || startX >= CANVAS_W || startY < 0 || startY >= CANVAS_H) return;
  const imgData = ctx.getImageData(0, 0, CANVAS_W, CANVAS_H);
  const data = imgData.data;

  const targetIdx = (startY * CANVAS_W + startX) * 4;
  const sr = data[targetIdx];
  const sg = data[targetIdx + 1];
  const sb = data[targetIdx + 2];

  const [fr, fg, fb] = hexToRgb(fillHex);
  if (Math.abs(sr - fr) <= 3 && Math.abs(sg - fg) <= 3 && Math.abs(sb - fb) <= 3) {
    return;
  }

  const tolerance = 28;
  const visited = new Uint8Array(CANVAS_W * CANVAS_H);
  const stack = [startX, startY];

  const matchesStart = (pxIdx) => {
    const i = pxIdx * 4;
    return (
      Math.abs(data[i] - sr) <= tolerance &&
      Math.abs(data[i + 1] - sg) <= tolerance &&
      Math.abs(data[i + 2] - sb) <= tolerance
    );
  };

  while (stack.length > 0) {
    const y = stack.pop();
    let x = stack.pop();

    while (x >= 0 && !visited[y * CANVAS_W + x] && matchesStart(y * CANVAS_W + x)) {
      x--;
    }
    x++;

    let spanAbove = false;
    let spanBelow = false;

    while (x < CANVAS_W && !visited[y * CANVAS_W + x] && matchesStart(y * CANVAS_W + x)) {
      const px = y * CANVAS_W + x;
      visited[px] = 1;
      const i = px * 4;
      data[i] = fr;
      data[i + 1] = fg;
      data[i + 2] = fb;
      data[i + 3] = 255;

      if (y > 0) {
        const upPx = (y - 1) * CANVAS_W + x;
        const upMatch = !visited[upPx] && matchesStart(upPx);
        if (!spanAbove && upMatch) {
          stack.push(x, y - 1);
          spanAbove = true;
        } else if (spanAbove && !upMatch) {
          spanAbove = false;
        }
      }

      if (y < CANVAS_H - 1) {
        const downPx = (y + 1) * CANVAS_W + x;
        const downMatch = !visited[downPx] && matchesStart(downPx);
        if (!spanBelow && downMatch) {
          stack.push(x, y + 1);
          spanBelow = true;
        } else if (spanBelow && !downMatch) {
          spanBelow = false;
        }
      }
      x++;
    }
  }

  ctx.putImageData(imgData, 0, 0);
}

export function triggerDownload(dataUrl, filename) {
  const a = document.createElement("a");
  a.href = dataUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export async function exportAsJpg(imageData, filename) {
  const img = await loadImageElement(imageData);
  const out = document.createElement("canvas");
  out.width = CANVAS_W;
  out.height = CANVAS_H;
  const octx = out.getContext("2d");
  octx.fillStyle = "#ffffff";
  octx.fillRect(0, 0, CANVAS_W, CANVAS_H);
  octx.drawImage(img, 0, 0, CANVAS_W, CANVAS_H);
  triggerDownload(out.toDataURL("image/jpeg", 0.93), filename);
}

export async function exportFramedKeepsake(imageData, meta) {
  const img = await loadImageElement(imageData);
  const cardW = 1360;
  const cardH = 1040;
  const pad = 80;

  const out = document.createElement("canvas");
  out.width = cardW;
  out.height = cardH;
  const octx = out.getContext("2d");

  octx.fillStyle = "#f7f4ec";
  octx.fillRect(0, 0, cardW, cardH);

  octx.save();
  octx.shadowColor = "rgba(23, 22, 28, 0.16)";
  octx.shadowBlur = 28;
  octx.shadowOffsetY = 10;
  octx.fillStyle = "#ffffff";
  octx.fillRect(pad, pad, CANVAS_W, CANVAS_H);
  octx.restore();

  octx.drawImage(img, pad, pad, CANVAS_W, CANVAS_H);

  octx.strokeStyle = "#dfd9cb";
  octx.lineWidth = 3;
  octx.strokeRect(pad, pad, CANVAS_W, CANVAS_H);

  octx.fillStyle = "#17161c";
  octx.font = "bold 34px 'Space Grotesk', sans-serif";
  octx.fillText("FlipCanvas", pad, pad + CANVAS_H + 66);

  octx.fillStyle = "#615f6c";
  octx.font = "600 22px 'Plus Jakarta Sans', sans-serif";
  octx.fillText(
    `Painted by ${meta.p1Name} & ${meta.p2Name}  ·  ${meta.turns.length} turns`,
    pad,
    pad + CANVAS_H + 104
  );

  octx.textAlign = "right";
  octx.fillText(new Date().toLocaleDateString(), cardW - pad, pad + CANVAS_H + 104);

  triggerDownload(out.toDataURL("image/png"), `flipcanvas-keepsake-${meta.code}.png`);
}

export async function exportTurnCollageImage(turns, meta) {
  const cols = turns.length <= 4 ? turns.length : 5;
  const rows = Math.ceil(turns.length / cols);
  const tileW = 480;
  const tileH = 320;
  const gap = 24;
  const headerH = 90;

  const out = document.createElement("canvas");
  out.width = cols * tileW + (cols + 1) * gap;
  out.height = headerH + rows * (tileH + 40) + gap;
  const octx = out.getContext("2d");

  octx.fillStyle = "#f7f4ec";
  octx.fillRect(0, 0, out.width, out.height);

  octx.fillStyle = "#17161c";
  octx.font = "bold 30px 'Space Grotesk', sans-serif";
  octx.fillText(`FlipCanvas Progression — ${meta.p1Name} & ${meta.p2Name}`, gap, 56);

  for (let i = 0; i < turns.length; i++) {
    const t = turns[i];
    const col = i % cols;
    const row = Math.floor(i / cols);
    const x = gap + col * (tileW + gap);
    const y = headerH + row * (tileH + 40);

    const img = await loadImageElement(t.imageData);
    octx.fillStyle = "#ffffff";
    octx.fillRect(x, y, tileW, tileH);
    octx.drawImage(img, x, y, tileW, tileH);
    octx.strokeStyle = "#d9d2c3";
    octx.lineWidth = 2;
    octx.strokeRect(x, y, tileW, tileH);

    octx.fillStyle = "#17161c";
    octx.font = "bold 18px 'Plus Jakarta Sans', sans-serif";
    octx.fillText(`Turn ${t.turn}: ${t.authorName}`, x, y + tileH + 25);
  }

  triggerDownload(out.toDataURL("image/png"), `flipcanvas-turns-${meta.code}.png`);
}

let sharedAudioCtx = null;

export function playTone(enabled, freq, duration = 0.12, type = "sine", volume = 0.08) {
  if (!enabled) return;
  try {
    if (!sharedAudioCtx) {
      sharedAudioCtx = new (window.AudioContext || window.webkitAudioContext)();
    }
    if (sharedAudioCtx.state === "suspended") {
      sharedAudioCtx.resume();
    }
    const osc = sharedAudioCtx.createOscillator();
    const gain = sharedAudioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, sharedAudioCtx.currentTime);
    gain.gain.setValueAtTime(volume, sharedAudioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, sharedAudioCtx.currentTime + duration);
    osc.connect(gain);
    gain.connect(sharedAudioCtx.destination);
    osc.start();
    osc.stop(sharedAudioCtx.currentTime + duration);
  } catch {
    // Ignore autoplay restriction errors
  }
}

export function playFlipChime(enabled) {
  playTone(enabled, 523.25, 0.12, "triangle", 0.09);
  setTimeout(() => playTone(enabled, 659.25, 0.14, "triangle", 0.09), 90);
  setTimeout(() => playTone(enabled, 783.99, 0.22, "triangle", 0.09), 180);
}

export function playFinishChord(enabled) {
  playTone(enabled, 523.25, 0.25, "triangle", 0.08);
  setTimeout(() => playTone(enabled, 659.25, 0.25, "triangle", 0.08), 80);
  setTimeout(() => playTone(enabled, 783.99, 0.35, "triangle", 0.09), 160);
  setTimeout(() => playTone(enabled, 1046.5, 0.45, "triangle", 0.09), 250);
}

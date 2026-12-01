// Tiny Robot Coffee Buddy Art Jam — deterministic vector drawing, Node stdlib only.
// Writes one 1024x1024 PNG of the cutest tiny robot buddy holding a cup of coffee
// to /output/entry.png. No network, no external assets: every pixel is drawn in code.
import { mkdirSync, writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";

const W = 1024;
const H = 1024;
const SS = 2; // supersampling factor for clean edges
const BW = W * SS;
const BH = H * SS;

type RGBA = [number, number, number, number];
const buf = new Uint8ClampedArray(BW * BH * 4);

// ---- palette (warm, cozy) ----
const CREAM: RGBA = [255, 253, 247, 255];
const CREAM_SHADE: RGBA = [255, 238, 214, 255];
const OUTLINE: RGBA = [176, 122, 62, 255]; // warm caramel outline
const DARK: RGBA = [58, 42, 30, 255]; // eyes / mouth
const CORAL: RGBA = [255, 107, 87, 255];
const CORAL_DARK: RGBA = [232, 84, 66, 255];
const TEAL: RGBA = [47, 168, 160, 255];
const MUSTARD: RGBA = [242, 183, 5, 255];
const BLUSH: RGBA = [255, 179, 160, 210];
const COFFEE: RGBA = [107, 63, 34, 255];
const LATTE: RGBA = [245, 222, 179, 255];
const WHITE: RGBA = [255, 255, 255, 255];
const STEAM: RGBA = [255, 255, 255, 170];
const SHADOW: RGBA = [120, 70, 30, 70];

// ---- low-level pixel ops (coordinates in 1024-space, scaled by SS) ----
function setPx(bx: number, by: number, c: RGBA): void {
  if (bx < 0 || bx >= BW || by < 0 || by >= BH) return;
  const i = (by * BW + bx) * 4;
  const a = c[3] / 255;
  buf[i] = Math.round(buf[i] * (1 - a) + c[0] * a);
  buf[i + 1] = Math.round(buf[i + 1] * (1 - a) + c[1] * a);
  buf[i + 2] = Math.round(buf[i + 2] * (1 - a) + c[2] * a);
  buf[i + 3] = 255;
}

function circle(cx: number, cy: number, r: number, c: RGBA): void {
  const x0 = Math.max(0, Math.floor((cx - r) * SS));
  const x1 = Math.min(BW, Math.ceil((cx + r) * SS));
  const y0 = Math.max(0, Math.floor((cy - r) * SS));
  const y1 = Math.min(BH, Math.ceil((cy + r) * SS));
  for (let y = y0; y < y1; y++) {
    const dy = (y + 0.5) / SS - cy;
    for (let x = x0; x < x1; x++) {
      const dx = (x + 0.5) / SS - cx;
      if (dx * dx + dy * dy <= r * r) setPx(x, y, c);
    }
  }
}

function ellipse(cx: number, cy: number, rx: number, ry: number, c: RGBA): void {
  const x0 = Math.max(0, Math.floor((cx - rx) * SS));
  const x1 = Math.min(BW, Math.ceil((cx + rx) * SS));
  const y0 = Math.max(0, Math.floor((cy - ry) * SS));
  const y1 = Math.min(BH, Math.ceil((cy + ry) * SS));
  for (let y = y0; y < y1; y++) {
    const dy = ((y + 0.5) / SS - cy) / ry;
    for (let x = x0; x < x1; x++) {
      const dx = ((x + 0.5) / SS - cx) / rx;
      if (dx * dx + dy * dy <= 1) setPx(x, y, c);
    }
  }
}

function rrect(x: number, y: number, w: number, h: number, r: number, c: RGBA): void {
  const x0 = Math.max(0, Math.floor(x * SS));
  const x1 = Math.min(BW, Math.ceil((x + w) * SS));
  const y0 = Math.max(0, Math.floor(y * SS));
  const y1 = Math.min(BH, Math.ceil((y + h) * SS));
  const cx = x + w / 2;
  const cy = y + h / 2;
  const hx = w / 2 - r;
  const hy = h / 2 - r;
  for (let yy = y0; yy < y1; yy++) {
    const py = (yy + 0.5) / SS;
    for (let xx = x0; xx < x1; xx++) {
      const px = (xx + 0.5) / SS;
      const qx = Math.max(Math.abs(px - cx) - hx, 0);
      const qy = Math.max(Math.abs(py - cy) - hy, 0);
      if (qx * qx + qy * qy <= r * r) setPx(xx, yy, c);
    }
  }
}

function poly(pts: number[][], c: RGBA): void {
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    minY = Math.min(minY, p[1]);
    maxY = Math.max(maxY, p[1]);
  }
  for (let y = Math.max(0, Math.floor(minY * SS)); y < Math.min(BH, Math.ceil(maxY * SS)); y++) {
    const yy = (y + 0.5) / SS;
    const xs: number[] = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      if ((a[1] <= yy && b[1] > yy) || (b[1] <= yy && a[1] > yy)) {
        xs.push(a[0] + ((yy - a[1]) * (b[0] - a[0])) / (b[1] - a[1]));
      }
    }
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      for (let x = Math.max(0, Math.floor(xs[k] * SS)); x < Math.min(BW, Math.ceil(xs[k + 1] * SS)); x++) {
        setPx(x, y, c);
      }
    }
  }
}

function segDist(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : ((px - x1) * dx + (py - y1) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  const qx = px - (x1 + t * dx);
  const qy = py - (y1 + t * dy);
  return Math.sqrt(qx * qx + qy * qy);
}

function line(x1: number, y1: number, x2: number, y2: number, w: number, c: RGBA): void {
  const r = w / 2;
  const x0 = Math.max(0, Math.floor((Math.min(x1, x2) - r) * SS));
  const x1b = Math.min(BW, Math.ceil((Math.max(x1, x2) + r) * SS));
  const y0 = Math.max(0, Math.floor((Math.min(y1, y2) - r) * SS));
  const y1b = Math.min(BH, Math.ceil((Math.max(y1, y2) + r) * SS));
  for (let y = y0; y < y1b; y++) {
    const py = (y + 0.5) / SS;
    for (let x = x0; x < x1b; x++) {
      const px = (x + 0.5) / SS;
      if (segDist(px, py, x1, y1, x2, y2) <= r) setPx(x, y, c);
    }
  }
}

function qbez(x1: number, y1: number, cx: number, cy: number, x2: number, y2: number, w: number, c: RGBA): void {
  const steps = 48;
  let px = x1;
  let py = y1;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const mt = 1 - t;
    const qx = mt * mt * x1 + 2 * mt * t * cx + t * t * x2;
    const qy = mt * mt * y1 + 2 * mt * t * cy + t * t * y2;
    line(px, py, qx, qy, w, c);
    px = qx;
    py = qy;
  }
}

function arcStroke(cx: number, cy: number, r: number, a0: number, a1: number, w: number, c: RGBA): void {
  const steps = 48;
  let px = cx + r * Math.cos(a0);
  let py = cy + r * Math.sin(a0);
  for (let i = 1; i <= steps; i++) {
    const a = a0 + ((a1 - a0) * i) / steps;
    const qx = cx + r * Math.cos(a);
    const qy = cy + r * Math.sin(a);
    line(px, py, qx, qy, w, c);
    px = qx;
    py = qy;
  }
}

function heart(cx: number, cy: number, s: number, c: RGBA): void {
  // s = half-width of the heart
  circle(cx - s * 0.42, cy - s * 0.28, s * 0.52, c);
  circle(cx + s * 0.42, cy - s * 0.28, s * 0.52, c);
  poly(
    [
      [cx - s * 0.88, cy - s * 0.1],
      [cx + s * 0.88, cy - s * 0.1],
      [cx, cy + s * 0.95],
    ],
    c,
  );
}

function sparkle(cx: number, cy: number, s: number, c: RGBA): void {
  poly(
    [
      [cx, cy - s],
      [cx + s * 0.28, cy - s * 0.28],
      [cx + s, cy],
      [cx + s * 0.28, cy + s * 0.28],
      [cx, cy + s],
      [cx - s * 0.28, cy + s * 0.28],
      [cx - s, cy],
      [cx - s * 0.28, cy - s * 0.28],
    ],
    c,
  );
}

// deterministic pseudo-random (mulberry32) for the background dots
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---- PNG encoding (stdlib zlib) ----
function encodePng(): Buffer {
  const out = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const i = ((y * SS + sy) * BW + (x * SS + sx)) * 4;
          r += buf[i];
          g += buf[i + 1];
          b += buf[i + 2];
          a += buf[i + 3];
        }
      }
      const o = (y * W + x) * 4;
      const n = SS * SS;
      out[o] = Math.round(r / n);
      out[o + 1] = Math.round(g / n);
      out[o + 2] = Math.round(b / n);
      out[o + 3] = Math.round(a / n);
    }
  }
  const raw = Buffer.alloc((W * 4 + 1) * H);
  for (let y = 0; y < H; y++) {
    raw[y * (W * 4 + 1)] = 0; // filter: none
    Buffer.from(out.buffer, y * W * 4, W * 4).copy(raw, y * (W * 4 + 1) + 1);
  }
  const comp = deflateSync(raw, { level: 9 });
  const crcTable = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crcTable[n] = c;
  }
  const crc = (b: Buffer): number => {
    let c = 0xffffffff;
    for (const v of b) c = crcTable[(c ^ v) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer): Buffer => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const cr = Buffer.alloc(4);
    cr.writeUInt32BE(crc(td), 0);
    return Buffer.concat([len, td, cr]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", comp),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

// ---- background: warm cream gradient, soft glow, faint polka dots ----
function drawBackground(): void {
  const rand = rng(20261201);
  for (let y = 0; y < BH; y++) {
    const py = (y + 0.5) / SS;
    const t = py / H;
    // vertical gradient: pale cream -> warm peach
    const r = 255 - 6 * t;
    const g = 246 - 34 * t;
    const b = 230 - 62 * t;
    // radial glow around the robot's centre
    const dx = 512 - 512;
    const dy = py - 520;
    void dx;
    const d = Math.sqrt(0 + dy * dy + 0) / 900;
    const glow = Math.max(0, 1 - d) * 10;
    for (let x = 0; x < BW; x++) {
      const px = (x + 0.5) / SS;
      const ddx = px - 512;
      const dd = Math.sqrt(ddx * ddx + dy * dy) / 900;
      const gl = Math.max(0, 1 - dd) * 12;
      const i = (y * BW + x) * 4;
      buf[i] = Math.round(Math.min(255, r + gl));
      buf[i + 1] = Math.round(Math.min(255, g + gl));
      buf[i + 2] = Math.round(Math.min(255, b + gl));
      buf[i + 3] = 255;
    }
    void glow;
  }
  // faint polka dots, deterministic
  for (let i = 0; i < 46; i++) {
    const dx = 40 + rand() * 944;
    const dy = 40 + rand() * 944;
    const rr = 5 + rand() * 9;
    const nearRobot = Math.abs(dx - 512) < 360 && dy > 240 && dy < 900;
    if (!nearRobot) circle(dx, dy, rr, [255, 214, 160, 60]);
  }
  // soft ground shadow under the robot
  ellipse(512, 884, 268, 34, SHADOW);
}

// ---- the robot buddy ----
function drawRobot(): void {
  // antenna (drawn first so the body overlaps its base)
  line(512, 306, 512, 198, 14, OUTLINE);
  line(512, 306, 512, 198, 8, CREAM);
  heart(512, 164, 34, CORAL);
  heart(512, 164, 26, CORAL_DARK);

  // waving left arm (viewer left), behind the body edge
  line(318, 566, 214, 428, 44, OUTLINE);
  line(318, 566, 214, 428, 32, CREAM);
  circle(206, 412, 38, OUTLINE);
  circle(206, 412, 30, CREAM);
  // three happy fingers on the waving hand
  line(186, 388, 172, 356, 14, OUTLINE);
  line(186, 388, 172, 356, 9, CREAM);
  line(206, 380, 202, 344, 14, OUTLINE);
  line(206, 380, 202, 344, 9, CREAM);
  line(226, 388, 238, 356, 14, OUTLINE);
  line(226, 388, 238, 356, 9, CREAM);

  // right arm reaching out to hold the mug
  line(700, 606, 766, 686, 44, OUTLINE);
  line(700, 606, 766, 686, 32, CREAM);
  circle(772, 692, 34, OUTLINE);
  circle(772, 692, 26, CREAM);

  // body: caramel outline, warm cream fill
  rrect(288, 292, 448, 540, 118, OUTLINE);
  rrect(296, 300, 432, 524, 110, CREAM);
  // belly panel
  ellipse(512, 690, 148, 118, CREAM_SHADE);
  // little heart badge on the chest
  heart(512, 676, 30, CORAL);

  // feet
  ellipse(402, 832, 64, 28, OUTLINE);
  ellipse(402, 832, 56, 21, CREAM);
  ellipse(622, 832, 64, 28, OUTLINE);
  ellipse(622, 832, 56, 21, CREAM);

  // eyebrows (gentle happy arcs)
  qbez(382, 414, 420, 396, 458, 412, 10, OUTLINE);
  qbez(566, 412, 604, 396, 642, 414, 10, OUTLINE);

  // big expressive eyes with highlights
  ellipse(420, 482, 40, 54, DARK);
  ellipse(604, 482, 40, 54, DARK);
  circle(406, 460, 14, WHITE);
  circle(590, 460, 14, WHITE);
  circle(434, 500, 7, [255, 255, 255, 220]);
  circle(618, 500, 7, [255, 255, 255, 220]);

  // rosy cheeks
  circle(352, 566, 30, BLUSH);
  circle(672, 566, 30, BLUSH);

  // open happy smile with a little tongue
  poly(
    [
      [452, 576],
      [470, 612],
      [496, 632],
      [528, 632],
      [554, 612],
      [572, 576],
    ],
    DARK,
  );
  ellipse(512, 616, 30, 14, [255, 138, 122, 255]);
}

// PART2: mug, steam, decorations and main() follow (appended as a second revision).

// ---- the coffee cup, held proudly in front of the body ----
function drawMug(): void {
  // handle (ring arc on the right side of the mug)
  arcStroke(812, 706, 32, -1.25, 1.25, 30, OUTLINE);
  arcStroke(812, 706, 32, -1.25, 1.25, 18, WHITE);

  // mug body: white with a coral band
  rrect(652, 640, 158, 132, 26, OUTLINE);
  rrect(660, 648, 142, 116, 20, WHITE);
  rrect(660, 700, 142, 34, 12, CORAL);
  // little heart on the mug band
  heart(731, 717, 13, WHITE);

  // coffee surface seen from above, with a latte heart
  ellipse(731, 652, 62, 15, COFFEE);
  heart(731, 652, 11, LATTE);
}

// ---- steam curls rising from the coffee ----
function drawSteam(): void {
  qbez(700, 636, 676, 596, 700, 556, 10, STEAM);
  qbez(700, 636, 676, 596, 700, 556, 5, [255, 255, 255, 220]);
  qbez(762, 636, 786, 600, 762, 558, 10, STEAM);
  qbez(762, 636, 786, 600, 762, 558, 5, [255, 255, 255, 220]);
  qbez(731, 630, 720, 596, 736, 540, 9, [255, 255, 255, 150]);
}

// ---- finishing touches: sparkles, beans, floating hearts ----
function drawDecorations(): void {
  sparkle(150, 210, 26, MUSTARD);
  sparkle(872, 250, 22, TEAL);
  sparkle(902, 560, 18, MUSTARD);
  sparkle(120, 640, 18, CORAL);
  sparkle(840, 880, 20, CORAL);
  sparkle(180, 900, 16, TEAL);
  heart(880, 130, 20, CORAL);
  heart(140, 330, 16, [255, 150, 130, 220]);

  // coffee beans resting at the bottom corners
  const bean = (cx: number, cy: number, ang: number): void => {
    ellipse(cx, cy, 26, 18, [122, 82, 48, 255]);
    const c = Math.cos(ang);
    const s = Math.sin(ang);
    line(cx - 16 * c, cy - 16 * s, cx + 16 * c, cy + 16 * s, 5, [222, 178, 128, 255]);
  };
  bean(150, 930, 0.5);
  bean(196, 952, -0.4);
  bean(874, 930, -0.5);
  bean(828, 952, 0.4);

  // soft inner frame to hold the composition together
  rrect(28, 28, 968, 968, 60, [176, 122, 62, 40]);
}

function main(): void {
  drawBackground();
  drawRobot();
  drawMug();
  drawSteam();
  drawDecorations();
  const png = encodePng();
  mkdirSync("/output", { recursive: true });
  writeFileSync("/output/entry.png", png);
  console.log(`wrote /output/entry.png (${png.length} bytes, ${W}x${H})`);
}

main();

// Sofa Fluff Denial - editorial cartoon, drawn entirely in code.
// 1024x1024 RGBA, handmade PNG encoder (IHDR / IDAT / IEND + CRC32).
import fs from 'node:fs';
import zlib from 'node:zlib';
import path from 'node:path';

const W = 1024;
const H = 1024;
const px = new Uint8Array(W * H * 4);

// ---------------------------------------------------------------- colours
const OUTLINE = [56, 36, 26];
const WALL = [246, 229, 202];
const WALL_GLOW = [255, 247, 227];
const FLOOR = [178, 124, 76];
const FLOOR_DARK = [148, 98, 58];
const SKIRT = [252, 242, 220];
const RUG = [198, 116, 92];
const RUG_LIGHT = [222, 150, 120];
const TEAL = [46, 152, 146];
const TEAL_LIGHT = [84, 184, 172];
const TEAL_DARK = [26, 108, 110];
const FLUFF = [255, 253, 246];
const FLUFF_SH = [222, 216, 205];
const FLUFF_SH2 = [198, 191, 179];
const GOLD = [228, 168, 78];
const GOLD_LIGHT = [246, 203, 128];
const GOLD_DARK = [192, 132, 52];
const EAR = [174, 112, 40];
const CREAM = [252, 234, 198];
const NOSE = [72, 44, 34];
const COLLAR = [204, 58, 54];
const TAG = [250, 198, 78];
const BLUSH = [240, 140, 130, 0.55];

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
function mixC(a, b, t) {
  const r = lerp(a[0], b[0], t), g = lerp(a[1], b[1], t), bl = lerp(a[2], b[2], t);
  const aa = a.length > 3 ? lerp(a[3], b.length > 3 ? b[3] : 1, t) : 1;
  return [r, g, bl, aa];
}
const col = (c) => (typeof c === 'function' ? c : () => c);

// deterministic PRNG (mulberry32)
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------- raster core
function blendAt(x, y, c, a) {
  if (a <= 0 || x < 0 || y < 0 || x >= W || y >= H) return;
  const op = c.length > 3 ? c[3] : 1;
  a *= op;
  if (a <= 0) return;
  const o = (y * W + x) * 4;
  const da = px[o + 3] / 255;
  const na = a + da * (1 - a);
  if (na <= 0) return;
  px[o] = Math.round((c[0] * a + px[o] * da * (1 - a)) / na);
  px[o + 1] = Math.round((c[1] * a + px[o + 1] * da * (1 - a)) / na);
  px[o + 2] = Math.round((c[2] * a + px[o + 2] * da * (1 - a)) / na);
  px[o + 3] = Math.round(na * 255);
}

// paint a bounding box with a coverage function and a colour (or gradient fn)
function paint(x0, y0, x1, y1, cov, c) {
  const cf = col(c);
  const xa = Math.max(0, Math.floor(x0)), xb = Math.min(W - 1, Math.ceil(x1));
  const ya = Math.max(0, Math.floor(y0)), yb = Math.min(H - 1, Math.ceil(y1));
  for (let y = ya; y <= yb; y++) {
    for (let x = xa; x <= xb; x++) {
      const a = cov(x + 0.5, y + 0.5);
      if (a > 0.003) blendAt(x, y, cf(x + 0.5, y + 0.5), a > 1 ? 1 : a);
    }
  }
}

function ellipse(cx, cy, rx, ry, c, rot = 0) {
  const R = Math.max(rx, ry) + 2;
  const cs = Math.cos(-rot), sn = Math.sin(-rot);
  const k = Math.min(rx, ry);
  paint(cx - R, cy - R, cx + R, cy + R, (x, y) => {
    let dx = x - cx, dy = y - cy;
    if (rot) { const nx = dx * cs - dy * sn; dy = dx * sn + dy * cs; dx = nx; }
    const d = Math.sqrt((dx / rx) * (dx / rx) + (dy / ry) * (dy / ry));
    return clamp(0.5 - (d - 1) * k, 0, 1);
  }, c);
}

function ellipseO(cx, cy, rx, ry, c, rot = 0, ow = 6) {
  ellipse(cx, cy, rx + ow, ry + ow, OUTLINE, rot);
  ellipse(cx, cy, rx, ry, c, rot);
}

function roundRect(x, y, w, h, r, c) {
  const cx = x + w / 2, cy = y + h / 2, hx = w / 2, hy = h / 2;
  r = Math.min(r, hx, hy);
  paint(x - 2, y - 2, x + w + 2, y + h + 2, (px_, py_) => {
    const qx = Math.abs(px_ - cx) - (hx - r);
    const qy = Math.abs(py_ - cy) - (hy - r);
    const d = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
    return clamp(0.5 - d, 0, 1);
  }, c);
}

function roundRectO(x, y, w, h, r, c, ow = 6) {
  roundRect(x - ow, y - ow, w + ow * 2, h + ow * 2, r + ow, OUTLINE);
  roundRect(x, y, w, h, r, c);
}

function capsule(x1, y1, x2, y2, w, c) {
  const hw = w / 2;
  const xa = Math.min(x1, x2) - hw - 2, xb = Math.max(x1, x2) + hw + 2;
  const ya = Math.min(y1, y2) - hw - 2, yb = Math.max(y1, y2) + hw + 2;
  const dx = x2 - x1, dy = y2 - y1;
  const ll = dx * dx + dy * dy || 1;
  paint(xa, ya, xb, yb, (x, y) => {
    let t = ((x - x1) * dx + (y - y1) * dy) / ll;
    t = clamp(t, 0, 1);
    const d = Math.hypot(x - (x1 + dx * t), y - (y1 + dy * t));
    return clamp(0.5 - (d - hw), 0, 1);
  }, c);
}

function capsuleO(x1, y1, x2, y2, w, c, ow = 6) {
  capsule(x1, y1, x2, y2, w + ow * 2, OUTLINE);
  capsule(x1, y1, x2, y2, w, c);
}

function inPoly(pts, x, y) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function poly(pts, c) {
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (const [x, y] of pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  paint(x0, y0, x1, y1, (x, y) => {
    let hits = 0;
    for (let sy = 0; sy < 3; sy++) for (let sx = 0; sx < 3; sx++)
      if (inPoly(pts, x + (sx - 1) / 3, y + (sy - 1) / 3)) hits++;
    return hits / 9;
  }, c);
}

function polyO(pts, c, ow = 6) {
  // expand polygon about its centroid for the outline pass
  let cx = 0, cy = 0;
  for (const p of pts) { cx += p[0]; cy += p[1]; }
  cx /= pts.length; cy /= pts.length;
  const outer = pts.map(([x, y]) => {
    const dx = x - cx, dy = y - cy, d = Math.hypot(dx, dy) || 1;
    return [x + (dx / d) * ow * 1.4, y + (dy / d) * ow * 1.4];
  });
  poly(outer, OUTLINE);
  poly(pts, c);
}

function rect(x, y, w, h, c) {
  paint(x, y, x + w, y + h, (qx, qy) => {
    const dx = qx - (x + w / 2), dy = qy - (y + h / 2);
    const d = Math.max(Math.abs(dx) - w / 2, Math.abs(dy) - h / 2);
    return clamp(0.5 - d, 0, 1);
  }, c);
}

// arc drawn as a chain of capsules along an elliptical path
function arc(cx, cy, rx, ry, a0, a1, w, c, steps = 0) {
  const n = steps || Math.max(8, Math.ceil(Math.abs(a1 - a0) * Math.max(rx, ry) / 4));
  let prev = null;
  for (let i = 0; i <= n; i++) {
    const t = a0 + ((a1 - a0) * i) / n;
    const p = [cx + Math.cos(t) * rx, cy + Math.sin(t) * ry];
    if (prev) capsule(prev[0], prev[1], p[0], p[1], w, c);
    prev = p;
  }
}

// ---------------------------------------------------------------- PNG encoder
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, 'ascii');
  const body = Buffer.concat([t, data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

function encodePNG(rgba, w, h) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;   // bit depth
  ihdr[9] = 6;   // RGBA
  ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const stride = w * 4;
  const raw = Buffer.alloc((stride + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (stride + 1)] = 0; // filter: none
    for (let i = 0; i < stride; i++) raw[y * (stride + 1) + 1 + i] = rgba[y * stride + i];
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  const iend = Buffer.alloc(0);
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', iend)]);
}

// ---------------------------------------------------------------- bitmap font
const FONT = {
  I: ['.###.', '..#..', '..#..', '..#..', '..#..', '..#..', '.###.'],
  D: ['####.', '#...#', '#...#', '#...#', '#...#', '#...#', '####.'],
  N: ['#...#', '##..#', '#.#.#', '#..##', '#...#', '#...#', '#...#'],
  T: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '..#..'],
  U: ['#...#', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  O: ['.###.', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  C: ['.###.', '#...#', '#....', '#....', '#....', '#...#', '.###.'],
  H: ['#...#', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  "'": ['..#..', '..#..', '..#..', '.....', '.....', '.....', '.....'],
  '.': ['.....', '.....', '.....', '.....', '.....', '.##..', '.##..'],
};

function textWidth(s, scale) {
  return s.length * 6 * scale - scale;
}

function drawText(s, x, y, scale, c) {
  let cx = x;
  for (const ch of s) {
    if (ch === ' ') { cx += 6 * scale; continue; }
    const g = FONT[ch];
    if (!g) { cx += 6 * scale; continue; }
    for (let row = 0; row < 7; row++)
      for (let k = 0; k < 5; k++)
        if (g[row][k] === '#') rect(cx + k * scale, y + row * scale, scale, scale, c);
    cx += 6 * scale;
  }
}

// ---------------------------------------------------------------- reusable art
function vgrad(y0, y1, a, b) {
  return (x, y) => mixC(a, b, clamp((y - y0) / (y1 - y0), 0, 1));
}
function rgrad(cx, cy, r, a, b) {
  return (x, y) => mixC(a, b, clamp(Math.hypot(x - cx, y - cy) / r, 0, 1));
}

// a fluffy tuft: overlapping soft lobes with light grey shading
function tuft(cx, cy, s, seed) {
  const r = rng(seed);
  // soft drop shadow
  ellipse(cx + s * 0.12, cy + s * 0.3, s * 1.05, s * 0.75, [150, 140, 128, 0.18]);
  // base blob
  ellipse(cx, cy, s * 1.0, s * 0.82, rgrad(cx - s * 0.3, cy - s * 0.35, s * 1.8, FLUFF, FLUFF_SH));
  const n = 5 + Math.floor(r() * 3);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + r() * 0.6;
    const d = s * (0.3 + r() * 0.32);
    const ex = cx + Math.cos(a) * d;
    const ey = cy + Math.sin(a) * d * 0.8;
    const rr = s * (0.38 + r() * 0.3);
    ellipse(ex, ey, rr, rr * (0.8 + r() * 0.2), rgrad(ex - rr * 0.3, ey - rr * 0.4, rr * 2, FLUFF, FLUFF_SH));
  }
  // crisp highlight
  ellipse(cx - s * 0.28, cy - s * 0.34, s * 0.42, s * 0.3, [255, 255, 255, 0.85]);
  // a couple of soft grey creases
  for (let i = 0; i < 3; i++) {
    const a = r() * Math.PI * 2;
    arc(cx + Math.cos(a) * s * 0.2, cy + Math.sin(a) * s * 0.2, s * 0.5, s * 0.35, a - 0.5, a + 0.5, s * 0.12, [205, 198, 186, 0.5]);
  }
}

// a big cloud of stuffing
function stuffingCloud(cx, cy, s, seed, count = 6) {
  const r = rng(seed);
  for (let i = 0; i < count; i++) {
    const a = r() * Math.PI * 2, d = r() * s * 0.9;
    tuft(cx + Math.cos(a) * d, cy + Math.sin(a) * d * 0.8, s * (0.45 + r() * 0.4), seed * 31 + i * 7 + 3);
  }
}

// ---------------------------------------------------------------- background
rect(0, 0, W, H, WALL);
// soft radial glow behind the dog
ellipse(500, 470, 520, 470, rgrad(500, 470, 520, WALL_GLOW, WALL));
ellipse(500, 400, 340, 320, [255, 250, 236, 0.55]);

// framed picture, hanging crooked
(function picture() {
  const cx = 178, cy = 232, w = 190, h = 150, rot = -0.15;
  const corners = (ww, hh) => {
    const c = Math.cos(rot), s = Math.sin(rot);
    return [[-ww / 2, -hh / 2], [ww / 2, -hh / 2], [ww / 2, hh / 2], [-ww / 2, hh / 2]]
      .map(([x, y]) => [cx + x * c - y * s, cy + x * s + y * c]);
  };
  // nail + string
  capsule(cx + 6, cy - h / 2 - 26, cx - 26, cy - h / 2 + 4, 3, [120, 100, 80]);
  capsule(cx + 6, cy - h / 2 - 26, cx + 30, cy - h / 2 + 2, 3, [120, 100, 80]);
  ellipse(cx + 6, cy - h / 2 - 28, 5, 5, [90, 72, 56]);
  polyO(corners(w, h), [126, 88, 56], 4);
  poly(corners(w - 22, h - 22), [250, 242, 222]);
  // tiny sofa sketch inside
  const s = 0.9;
  roundRect(cx - 52, cy - 6, 104, 34, 10, [110, 170, 164]);
  roundRect(cx - 44, cy - 20, 40, 26, 6, [140, 196, 186]);
  roundRect(cx + 6, cy - 20, 40, 26, 6, [140, 196, 186]);
  roundRect(cx - 60, cy - 2, 18, 32, 8, [96, 160, 156]);
  roundRect(cx + 44, cy - 2, 18, 32, 8, [96, 160, 156]);
  ellipse(cx - 40, cy - 46, 12, 12, [240, 190, 100]);
  capsule(cx - 40, cy - 34, cx - 40, cy - 22, 16, [240, 190, 100]);
  ellipse(cx - 24, cy - 50, 9, 8, [250, 215, 140]);
  // glass shine
  poly([[cx - 70, cy + 40], [cx - 10, cy - 56], [cx + 8, cy - 56], [cx - 52, cy + 40]], [255, 255, 255, 0.28]);
})();

// skirting board + floor
rect(0, 738, W, 46, SKIRT);
rect(0, 738, W, 6, [255, 250, 235]);
rect(0, 776, W, 12, [206, 190, 166]);
rect(0, 786, W, H - 786, FLOOR);
// plank seams
for (let i = 0; i < 7; i++) {
  const y = 800 + i * 36;
  capsule(0, y, W, y + 4, 3, [FLOOR_DARK[0], FLOOR_DARK[1], FLOOR_DARK[2], 0.55]);
}
for (let i = 0; i < 10; i++) {
  const x = 60 + i * 110 + (i % 3) * 17;
  capsule(x, 790, x - 12, H, 2.5, [FLOOR_DARK[0], FLOOR_DARK[1], FLOOR_DARK[2], 0.45]);
}
// floor light pool
ellipse(520, 930, 480, 130, [196, 142, 92, 0.5]);

// oval rug under the sofa
ellipse(512, 930, 452, 106, [120, 76, 54, 0.22]);
ellipse(512, 922, 436, 100, RUG);
ellipse(512, 918, 400, 86, RUG_LIGHT);
ellipse(512, 914, 372, 74, RUG);
for (let i = 0; i < 24; i++) {
  const a = (i / 24) * Math.PI * 2;
  capsule(512 + Math.cos(a) * 380, 918 + Math.sin(a) * 80, 512 + Math.cos(a) * 424, 922 + Math.sin(a) * 94, 4, [246, 210, 170, 0.8]);
}

// ---------------------------------------------------------------- sofa
// contact shadow
ellipse(512, 792, 450, 44, [90, 60, 40, 0.3]);

// back frame
roundRectO(66, 372, 892, 290, 46, vgrad(372, 662, TEAL_LIGHT, TEAL_DARK));
// back cushions
const bc = (x, y, w, h) => {
  roundRectO(x, y, w, h, 32, vgrad(y, y + h, TEAL_LIGHT, TEAL));
  roundRect(x + 14, y + 14, w - 28, 10, 5, [150, 216, 204, 0.8]);
  capsule(x + w / 2, y + 20, x + w / 2, y + h - 18, 3, [20, 90, 94, 0.35]);
};
bc(104, 336, 372, 236);
bc(548, 336, 372, 236);
// seat cushions
const sc = (x, y, w, h) => {
  roundRectO(x, y, w, h, 26, vgrad(y, y + h, TEAL_LIGHT, TEAL));
  roundRect(x + 12, y + 10, w - 24, 8, 4, [156, 218, 206, 0.75]);
};
sc(112, 566, 360, 104);
sc(552, 566, 360, 104);
// base
roundRectO(88, 656, 848, 88, 26, vgrad(656, 744, TEAL, TEAL_DARK));
// rolled armrests
roundRectO(44, 486, 116, 250, 48, vgrad(486, 736, TEAL_LIGHT, TEAL_DARK));
ellipse(102, 500, 58, 34, TEAL_LIGHT);
roundRectO(864, 486, 116, 250, 48, vgrad(486, 736, TEAL_LIGHT, TEAL_DARK));
ellipse(922, 500, 58, 34, TEAL_LIGHT);
// wooden legs
for (const lx of [130, 330, 690, 890]) {
  roundRectO(lx - 16, 730, 32, 62, 10, [128, 82, 48]);
  capsule(lx - 8, 740, lx - 8, 780, 6, [162, 110, 66, 0.9]);
}

// ---------------------------------------------------------------- torn cushions
// right back cushion ripped open
(function tornBack() {
  const tear = [
    [612, 392], [672, 366], [706, 404], [760, 380], [778, 428], [838, 408],
    [842, 470], [888, 496], [842, 540], [770, 522], [730, 556], [666, 528],
    [630, 548], [600, 500], [622, 458], [590, 426],
  ];
  poly(tear, [26, 18, 14]);
  // torn fabric lips
  poly(tear.map(([x, y], i) => [x, y + (i % 2 ? 6 : -4)]), [36, 120, 118]);
  // stuffing bursting out
  stuffingCloud(736, 452, 66, 991, 8);
  stuffingCloud(830, 470, 48, 1234, 5);
  stuffingCloud(700, 400, 40, 777, 4);
  // shreds of fabric hanging
  poly([[630, 520], [666, 506], [672, 548], [640, 560]], [32, 128, 124]);
  poly([[790, 500], [828, 486], [812, 528], [776, 534]], [32, 128, 124]);
})();

// right seat cushion ripped open
(function tornSeat() {
  const tear = [
    [640, 596], [700, 578], [742, 606], [800, 588], [830, 618], [876, 610],
    [868, 652], [820, 664], [766, 650], [720, 668], [678, 648], [640, 656], [618, 626],
  ];
  poly(tear, [24, 16, 12]);
  stuffingCloud(748, 624, 58, 4242, 7);
  stuffingCloud(846, 632, 40, 909, 4);
  poly([[660, 634], [700, 620], [706, 660], [670, 668]], [30, 124, 120]);
  poly([[806, 640], [842, 628], [832, 666], [798, 670]], [30, 124, 120]);
})();

// ---------------------------------------------------------------- shredded cushion on the floor (lower right)
(function floorCushion() {
  const cx = 846, cy = 874;
  ellipse(cx + 10, cy + 34, 120, 30, [110, 70, 50, 0.25]);
  polyO([
    [cx - 104, cy - 26], [cx - 44, cy - 52], [cx + 30, cy - 44], [cx + 102, cy - 12],
    [cx + 96, cy + 22], [cx + 24, cy + 38], [cx - 52, cy + 32], [cx - 110, cy + 6],
  ], vgrad(cy - 50, cy + 40, TEAL_LIGHT, TEAL_DARK), 5);
  // torn opening + stuffing
  poly([
    [cx - 20, cy - 40], [cx + 22, cy - 50], [cx + 52, cy - 26], [cx + 40, cy + 6],
    [cx + 6, cy + 18], [cx - 30, cy + 4], [cx - 42, cy - 20],
  ], [26, 18, 14]);
  stuffingCloud(cx + 12, cy - 14, 44, 5150, 6);
  stuffingCloud(cx + 60, cy + 6, 30, 6161, 4);
  capsule(cx - 58, cy - 8, cx - 20, cy + 12, 5, [22, 96, 96]);
})();

// ---------------------------------------------------------------- fluff piles on the floor
tuft(300, 832, 66, 11);
tuft(356, 866, 52, 12);
tuft(250, 872, 48, 13);
tuft(160, 906, 40, 14);
tuft(420, 892, 46, 15);
tuft(660, 878, 52, 16);
tuft(730, 900, 40, 17);
tuft(590, 908, 34, 18);
tuft(940, 918, 34, 19);
tuft(60, 930, 30, 20);
tuft(500, 940, 28, 21);

// ---------------------------------------------------------------- the dog
// feathery tail, sweeping out to the right
(function tail() {
  const pts = [[630, 806], [712, 812], [776, 780], [812, 722], [820, 660]];
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, y0] = pts[i], [x1, y1] = pts[i + 1];
    capsuleO(x0, y0, x1, y1, 58 - i * 8, GOLD, 5);
  }
  const r = rng(77);
  for (let i = 0; i < 9; i++) {
    const t = i / 9;
    const x = 640 + t * 180, y = 800 - t * 130 + Math.sin(t * 3) * 18;
    ellipse(x, y, 26 + r() * 12, 20 + r() * 10, mixC(GOLD, GOLD_LIGHT, r() * 0.7), r() * 1.2 - 0.6);
  }
  // wag motion arcs
  arc(846, 690, 42, 58, -1.25, 1.35, 7, [92, 66, 48, 0.55]);
  arc(882, 706, 34, 48, -1.1, 1.2, 6, [92, 66, 48, 0.4]);
})();

// haunches and body
ellipseO(384, 748, 142, 136, vgrad(620, 890, GOLD, GOLD_DARK), 0, 5);
ellipseO(628, 748, 142, 136, vgrad(620, 890, GOLD, GOLD_DARK), 0, 5);
ellipseO(506, 592, 156, 196, vgrad(400, 800, GOLD_LIGHT, GOLD), 0, 5);
// puffed chest
ellipse(506, 646, 104, 154, rgrad(480, 600, 210, CREAM, [244, 214, 172]));
for (let i = 0; i < 7; i++) {
  const y = 560 + i * 32;
  capsule(506, y, 506, y + 16, 3, [214, 178, 132, 0.5]);
}

// front legs
capsuleO(452, 704, 372, 812, 66, vgrad(700, 840, GOLD_LIGHT, GOLD), 5);
capsuleO(560, 704, 602, 838, 66, vgrad(700, 840, GOLD_LIGHT, GOLD), 5);
// paws
ellipseO(348, 828, 58, 33, GOLD_LIGHT, 0, 5);
ellipseO(608, 848, 56, 32, GOLD_LIGHT, 0, 5);
// toe lines
for (let i = -1; i <= 1; i++) {
  capsule(330 + i * 22, 812, 326 + i * 24, 834, 3, [196, 136, 60, 0.8]);
  capsule(592 + i * 20, 832, 588 + i * 22, 852, 3, [196, 136, 60, 0.8]);
}

// ears (behind the head)
ellipseO(368, 372, 56, 118, vgrad(270, 480, EAR, [140, 88, 30]), -0.2, 5);
ellipseO(634, 370, 56, 118, vgrad(270, 480, EAR, [140, 88, 30]), 0.2, 5);
ellipse(362, 372, 30, 82, [206, 146, 74, 0.55], -0.2);
ellipse(640, 370, 30, 82, [206, 146, 74, 0.55], 0.2);

// head
ellipseO(500, 334, 132, 114, vgrad(228, 440, GOLD_LIGHT, GOLD), 0, 5);
// fur bumps along the head silhouette
for (const [bx, by, br] of [[420, 236, 26], [470, 222, 28], [524, 222, 28], [576, 238, 26]]) {
  ellipse(bx, by, br, br * 0.8, GOLD_LIGHT);
}
// muzzle
ellipseO(500, 400, 84, 60, vgrad(348, 456, [255, 246, 224], CREAM), 0, 5);
// nose
ellipseO(500, 370, 30, 22, NOSE, 0, 4);
ellipse(490, 363, 9, 6, [255, 255, 255, 0.55]);
// smug closed-mouth smile, one corner lifted
arc(500, 396, 42, 28, 0.3, Math.PI - 0.3, 6, [96, 56, 38]);
capsule(538, 424, 550, 413, 6, [96, 56, 38]);
capsule(462, 428, 451, 419, 6, [96, 56, 38]);

// eyes
ellipseO(452, 314, 31, 27, [255, 255, 255], 0, 4);
ellipseO(550, 314, 31, 27, [255, 255, 255], 0, 4);
// pupils clearly slid away to the left
ellipse(436, 318, 13, 14, NOSE);
ellipse(534, 318, 13, 14, NOSE);
ellipse(432, 313, 4.5, 4.5, [255, 255, 255, 0.9]);
ellipse(530, 313, 4.5, 4.5, [255, 255, 255, 0.9]);
// raised eyebrows
arc(452, 280, 36, 14, Math.PI * 1.12, Math.PI * 1.88, 8, [92, 54, 26]);
arc(552, 278, 36, 14, Math.PI * 1.12, Math.PI * 1.88, 8, [92, 54, 26]);

// rosy cheeks
ellipse(416, 384, 36, 22, BLUSH);
ellipse(590, 382, 36, 22, BLUSH);

// collar with a round gold tag
capsuleO(404, 458, 452, 486, 34, COLLAR, 4);
capsuleO(452, 486, 506, 498, 34, COLLAR, 4);
capsuleO(506, 498, 560, 486, 34, COLLAR, 4);
capsuleO(560, 486, 608, 458, 34, COLLAR, 4);
ellipseO(506, 532, 25, 25, TAG, 0, 4);
ellipse(498, 524, 8, 6, [255, 240, 190, 0.9]);

// ---------------------------------------------------------------- floating fluff
tuft(548, 220, 22, 401);   // stuck on top of the head
tuft(524, 358, 11, 402);   // stuck on the nose
tuft(186, 372, 34, 403);
tuft(292, 262, 28, 404);
tuft(236, 512, 30, 405);
tuft(760, 268, 30, 406);
tuft(920, 372, 34, 407);
tuft(700, 214, 24, 408);
tuft(120, 600, 24, 409);
tuft(950, 560, 26, 410);
tuft(420, 180, 20, 411);
// extra small tufts drifting about
tuft(352, 132, 16, 412);
tuft(884, 238, 18, 413);
tuft(78, 468, 18, 414);
tuft(706, 342, 14, 415);
tuft(972, 664, 16, 416);
// motion swirls around the drifting tufts
arc(222, 330, 26, 34, -2.4, 0.6, 5, [120, 96, 76, 0.5]);
arc(800, 320, 24, 30, -0.8, 2.0, 5, [120, 96, 76, 0.5]);
arc(160, 548, 20, 26, 1.2, 3.6, 5, [120, 96, 76, 0.45]);
arc(910, 470, 20, 24, -2.6, 0.2, 5, [120, 96, 76, 0.45]);

// ---------------------------------------------------------------- speech bubble
(function bubble() {
  const bx = 522, by = 58, bw = 468, bh = 118, br = 54, ow = 7;
  const tailOut = [[594, 150], [552, 244], [700, 152]];
  const tailIn = [[604, 168], [566, 230], [680, 172]];
  // drop shadow
  roundRect(bx + 10, by + 12, bw, bh, br, [90, 60, 40, 0.18]);
  // dark outline of bubble + tail
  roundRect(bx - ow, by - ow, bw + ow * 2, bh + ow * 2, br + ow, OUTLINE);
  poly(tailOut, OUTLINE);
  // white body
  roundRect(bx, by, bw, bh, br, [255, 255, 255]);
  poly(tailIn, [255, 255, 255]);
  // text
  const msg = "I DIDN'T TOUCH IT.";
  const sc = 4;
  drawText(msg, bx + (bw - textWidth(msg, sc)) / 2, by + (bh - 7 * sc) / 2, sc, [48, 32, 24]);
})();

// ---------------------------------------------------------------- little details
// paw prints in the fluff and on the rug
function pawPrint(x, y, s, c) {
  ellipse(x, y, s * 0.62, s * 0.5, c);
  ellipse(x - s * 0.5, y - s * 0.55, s * 0.2, s * 0.24, c);
  ellipse(x - s * 0.16, y - s * 0.72, s * 0.2, s * 0.24, c);
  ellipse(x + s * 0.2, y - s * 0.7, s * 0.2, s * 0.24, c);
  ellipse(x + s * 0.52, y - s * 0.5, s * 0.2, s * 0.24, c);
}
pawPrint(198, 958, 22, [150, 92, 66, 0.55]);
pawPrint(258, 992, 20, [150, 92, 66, 0.45]);
pawPrint(876, 976, 20, [150, 92, 66, 0.4]);
// two paw prints pressed into the fluff pile in front of the dog
for (const [ppx, ppy, pps] of [[462, 936, 30], [544, 962, 26]]) {
  pawPrint(ppx + 3, ppy + 4, pps, [176, 170, 158, 0.45]);
  pawPrint(ppx, ppy, pps, [214, 206, 194, 0.95]);
  pawPrint(ppx - 1, ppy - 2, pps * 0.9, [238, 232, 222, 0.9]);
}

// chewed corner on the floor cushion
for (let i = 0; i < 5; i++) {
  ellipse(756 + i * 9, 912 - i * 4, 7, 6, [26, 18, 14]);
  ellipse(758 + i * 9, 910 - i * 4, 4, 3, [250, 246, 236, 0.8]);
}
// tiny stuffing bits on the rug
(function bits() {
  const r = rng(2024);
  for (let i = 0; i < 16; i++) {
    const x = 140 + r() * 760, y = 880 + r() * 110;
    ellipse(x, y, 4 + r() * 5, 3 + r() * 4, [255, 253, 246, 0.85]);
  }
})();
// a couple of loose fluff strands
arc(364, 940, 40, 12, 0.2, 2.6, 3, [255, 253, 246, 0.9]);
arc(700, 954, 34, 10, 3.4, 5.9, 3, [255, 253, 246, 0.9]);

// ---------------------------------------------------------------- output
function validatePng(buffer) {
  const sig = [137, 80, 78, 71, 13, 10, 26, 10];
  for (let i = 0; i < sig.length; i++)
    if (buffer[i] !== sig[i]) throw new Error('invalid PNG signature');
  if (buffer.toString('ascii', 12, 16) !== 'IHDR') throw new Error('missing IHDR chunk');
  const w = buffer.readUInt32BE(16);
  const h = buffer.readUInt32BE(20);
  if (w !== 1024 || h !== 1024) throw new Error(`unexpected dimensions ${w}x${h}`);
  if (buffer.toString('ascii', buffer.length - 8, buffer.length - 4) !== 'IEND')
    throw new Error('missing IEND chunk');
  if (buffer.length >= 1048576) throw new Error(`entry.png too large: ${buffer.length} bytes`);
}

const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
fs.mkdirSync(outDir, { recursive: true });
const png = encodePNG(px, W, H);
validatePng(png);
fs.writeFileSync(path.join(outDir, 'entry.png'), png);
console.log(`entry.png ${W}x${H} ${png.length} bytes`);

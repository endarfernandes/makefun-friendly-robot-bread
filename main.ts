// One Image: A Friendly Robot Trying to Bake Bread
// A tiny earnest robot hoists a hilariously lopsided sourdough loaf overhead.
// Pure Node built-ins, deterministic, supersampled flat-vector rasterizer.
import * as fs from "node:fs";
import * as zlib from "node:zlib";

const W = 1024;
const S = 2; // supersample factor
const N = W * S;
const buf = new Uint8ClampedArray(N * N * 4);

type Col = number[]; // [r,g,b,a] 0..255
type Paint = Col | ((x: number, y: number) => Col);

function hex(h: string, a: number = 255): Col {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255, a];
}
function mix(c1: Col, c2: Col, t: number): Col {
  const k = Math.max(0, Math.min(1, t));
  return [
    c1[0] + (c2[0] - c1[0]) * k,
    c1[1] + (c2[1] - c1[1]) * k,
    c1[2] + (c2[2] - c1[2]) * k,
    c1[3] + (c2[3] - c1[3]) * k,
  ];
}
function vgrad(y0: number, y1: number, c1: Col, c2: Col): Paint {
  return (_x: number, y: number) => mix(c1, c2, (y - y0) / (y1 - y0));
}
function rgrad(cx: number, cy: number, r: number, c1: Col, c2: Col): Paint {
  return (x: number, y: number) =>
    mix(c1, c2, Math.hypot(x - cx, y - cy) / r);
}
function paintAt(p: Paint, x: number, y: number): Col {
  return typeof p === "function" ? (p as (x: number, y: number) => Col)(x, y) : p;
}
function blend(px: number, py: number, c: Col): void {
  if (px < 0 || py < 0 || px >= N || py >= N) return;
  const a = c[3] / 255;
  if (a <= 0) return;
  const i = (py * N + px) * 4;
  buf[i] = c[0] * a + buf[i] * (1 - a);
  buf[i + 1] = c[1] * a + buf[i + 1] * (1 - a);
  buf[i + 2] = c[2] * a + buf[i + 2] * (1 - a);
  buf[i + 3] = 255;
}
// Iterate a bounding box (in 1024-space); test(x,y) decides coverage.
function scan(
  x0: number, y0: number, x1: number, y1: number,
  test: (x: number, y: number) => boolean, p: Paint,
): void {
  const px0 = Math.max(0, Math.floor(x0 * S));
  const py0 = Math.max(0, Math.floor(y0 * S));
  const px1 = Math.min(N - 1, Math.ceil(x1 * S));
  const py1 = Math.min(N - 1, Math.ceil(y1 * S));
  for (let py = py0; py <= py1; py++) {
    const y = (py + 0.5) / S;
    for (let px = px0; px <= px1; px++) {
      const x = (px + 0.5) / S;
      if (test(x, y)) blend(px, py, paintAt(p, x, y));
    }
  }
}
function ellipse(
  cx: number, cy: number, rx: number, ry: number, p: Paint, rot: number = 0,
): void {
  const r = Math.max(rx, ry) + 2;
  const cs = Math.cos(rot), sn = Math.sin(rot);
  scan(cx - r, cy - r, cx + r, cy + r, (x, y) => {
    const dx = x - cx, dy = y - cy;
    const u = dx * cs + dy * sn, v = -dx * sn + dy * cs;
    return (u / rx) * (u / rx) + (v / ry) * (v / ry) <= 1;
  }, p);
}
function softEllipse(
  cx: number, cy: number, rx: number, ry: number, c: Col, maxA: number,
): void {
  scan(cx - rx, cy - ry, cx + rx, cy + ry, () => true, (x, y) => {
    const d = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2;
    if (d >= 1) return [0, 0, 0, 0];
    const f = (1 - d) * (1 - d);
    return [c[0], c[1], c[2], maxA * f];
  });
}
function rrect(
  x: number, y: number, w: number, h: number, rad: number, p: Paint,
): void {
  scan(x, y, x + w, y + h, (px, py) => {
    const qx = Math.max(x + rad - px, 0, px - (x + w - rad));
    const qy = Math.max(y + rad - py, 0, py - (y + h - rad));
    return qx * qx + qy * qy <= rad * rad;
  }, p);
}
function capsule(
  x1: number, y1: number, x2: number, y2: number, width: number, p: Paint,
): void {
  const r = width / 2;
  const dx = x2 - x1, dy = y2 - y1;
  const len2 = dx * dx + dy * dy || 1;
  scan(
    Math.min(x1, x2) - r - 1, Math.min(y1, y2) - r - 1,
    Math.max(x1, x2) + r + 1, Math.max(y1, y2) + r + 1,
    (x, y) => {
      let t = ((x - x1) * dx + (y - y1) * dy) / len2;
      t = Math.max(0, Math.min(1, t));
      const ex = x1 + dx * t - x, ey = y1 + dy * t - y;
      return ex * ex + ey * ey <= r * r;
    }, p,
  );
}
function polyline(pts: number[][], width: number, p: Paint): void {
  for (let i = 0; i + 1 < pts.length; i++) {
    capsule(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], width, p);
  }
}
function arc(
  cx: number, cy: number, r: number, a0: number, a1: number,
  width: number, p: Paint,
): void {
  const pts: number[][] = [];
  const steps = Math.max(8, Math.floor(Math.abs(a1 - a0) * r / 6));
  for (let i = 0; i <= steps; i++) {
    const a = a0 + (a1 - a0) * (i / steps);
    pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  polyline(pts, width, p);
}
// Deterministic RNG for flour / grain.
let seed = 20261217;
function rnd(): number {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 4294967296;
}
function speckles(
  cx: number, cy: number, rx: number, ry: number,
  count: number, c: Col, maxR: number,
): void {
  for (let i = 0; i < count; i++) {
    const a = rnd() * Math.PI * 2;
    const d = Math.sqrt(rnd());
    const x = cx + Math.cos(a) * rx * d;
    const y = cy + Math.sin(a) * ry * d;
    const r = 1 + rnd() * maxR;
    ellipse(x, y, r, r * (0.6 + rnd() * 0.5), [c[0], c[1], c[2], c[3] * (0.35 + rnd() * 0.65)]);
  }
}

// ---------- palette ----------
const CREAM = hex("#f8e7c8");
const WALL_TOP = hex("#f6dfba");
const WALL_BOT = hex("#eec493");
const ARCH = hex("#f9efd7");
const TERRA = hex("#c96f4a");
const TERRA_D = hex("#a85436");
const SAGE = hex("#9db38a");
const SAGE_D = hex("#7d9670");
const TEAL = hex("#4fa8a0");
const TEAL_L = hex("#79c6bc");
const TEAL_D = hex("#2f7d78");
const BRASS = hex("#d9a441");
const BRASS_L = hex("#f0c56b");
const INK = hex("#3d2c22");
const FLOUR = hex("#fffaf0");
const CRUST_L = hex("#e2a24f");
const CRUST = hex("#c97c33");
const CRUST_D = hex("#9a551f");
const CRUMB = hex("#f6dcab");
const PINK = hex("#f2a18e");
const WOOD = hex("#b07a4e");
const WOOD_D = hex("#8a5a36");

// ---------- scene ----------
function drawScene(): void {
  // warm kitchen wall
  scan(0, 0, W, W, () => true, vgrad(0, W, WALL_TOP, WALL_BOT));
  // storybook arch halo behind the hero
  rrect(150, 46, 724, 830, 362, ARCH);
  rrect(150, 46, 724, 830, 362, (x, y) => {
    // thin terracotta inner rim: fade paint away from the arch edge
    const dx = Math.max(150 + 362 - x, 0, x - (150 + 724 - 362));
    const dy = Math.max(46 + 362 - y, 0, y - (46 + 830 - 362));
    const d = Math.hypot(dx, dy);
    return d > 348 && d < 362 ? [TERRA[0], TERRA[1], TERRA[2], 90] : [0, 0, 0, 0];
  });
  // soft window glow behind the loaf
  softEllipse(512, 300, 430, 330, hex("#fff3d0"), 150);
  // hanging lamp, top-left corner (kept small, out of the silhouette)
  capsule(96, 0, 96, 96, 7, INK);
  ellipse(96, 128, 58, 34, vgrad(94, 162, TERRA, TERRA_D));
  ellipse(96, 150, 34, 14, hex("#ffd98a"));
  softEllipse(96, 190, 90, 70, hex("#ffdf9e"), 70);
  // (right wall kept empty: the loaf's drooping tip owns that space)

  // wooden counter
  scan(0, 842, W, W, () => true, vgrad(842, W, WOOD, WOOD_D));
  capsule(0, 842, W, 842, 10, hex("#c98f5c"));
  for (const py of [902, 958]) capsule(0, py, W, py, 4, [90, 58, 32, 90]);
  for (let i = 0; i < 26; i++) {
    const y = 862 + rnd() * 140;
    const x = rnd() * 900;
    capsule(x, y, x + 40 + rnd() * 90, y, 3, [120, 78, 44, 70]);
  }
  // hero ground shadow
  softEllipse(512, 884, 300, 46, hex("#5d3a20"), 150);
}

function handprint(x: number, y: number, s: number, flip: number): void {
  const c: Col = [255, 250, 240, 225];
  ellipse(x, y, 17 * s, 20 * s, c, flip * 0.3);
  const fingers = [[-16, -26], [-6, -32], [5, -33], [15, -27]];
  for (const f of fingers) {
    capsule(x + f[0] * s * flip, y - 8 * s, x + f[0] * 1.25 * s * flip, y + f[1] * s, 9 * s, c);
  }
  capsule(x - 14 * s * flip, y + 2 * s, x - 26 * s * flip, y - 8 * s, 9 * s, c); // thumb
}

function drawArms(): void {
  // raised arms, straining proudly under the loaf (drawn before loaf + body)
  const limbs: number[][][] = [
    [[398, 678], [318, 562], [332, 452]],
    [[626, 678], [706, 568], [690, 462]],
  ];
  for (const arm of limbs) {
    polyline(arm, 50, TEAL_D);
    polyline(arm, 38, vgrad(440, 700, TEAL_L, TEAL));
    // segmented robot-arm rings
    for (const t of [0.32, 0.58, 0.82]) {
      const x = arm[1][0] + (arm[2][0] - arm[1][0]) * t;
      const y = arm[1][1] + (arm[2][1] - arm[1][1]) * t;
      capsule(x - 19, y + 3, x + 19, y - 3, 7, [47, 125, 120, 220]);
      capsule(x - 19, y - 2, x + 19, y - 8, 3, [190, 232, 223, 160]);
    }
    ellipse(arm[1][0], arm[1][1], 23, 23, BRASS); // elbow joint
    ellipse(arm[1][0], arm[1][1], 14, 14, hex("#8a5a1e"));
    ellipse(arm[1][0], arm[1][1], 7, 7, BRASS_L);
  }
}

function drawLoaf(): void {
  // Hilariously lopsided: one huge bulging side, one sad flat drooping side.
  const parts: number[][] = [
    // cx, cy, rx, ry, rot
    [388, 288, 248, 172, -0.1], // heroic bulge
    [522, 364, 282, 112, 0.03], // base
    [706, 366, 164, 84, 0.3], // flat sad side, sagging
    [812, 428, 70, 44, 0.55], // drooping tip
  ];
  for (const p of parts) {
    ellipse(p[0], p[1] + 4, p[2] + 7, p[3] + 7, hex("#7c431c"), p[4]);
  }
  const crust = vgrad(120, 500, CRUST_L, CRUST_D);
  for (const p of parts) ellipse(p[0], p[1], p[2], p[3], crust, p[4]);
  // baked shading + sheen, kept inside the silhouette
  softEllipse(360, 225, 190, 95, hex("#f0b968"), 130);
  softEllipse(560, 455, 260, 55, hex("#7c431c"), 120);
  softEllipse(730, 395, 120, 45, hex("#8a4d1e"), 110);
  // fold crease where the heroic bulge gives up on the flat side
  arc(596, 330, 92, Math.PI * 0.62, Math.PI * 1.28, 8, [124, 67, 28, 85]);
  // one crooked score slash: cracked, irregular, following the bulge —
  // a jagged dark crack with torn crumb lobes of varying width, not a ribbon
  const slash: number[][] = [];
  const jag = [0, -7, 5, -11, 3, -6, 8, -4, 6, -9, 2, -5, 7, -3, 4, -6, 0];
  for (let i = 0; i <= 16; i++) {
    const t = i / 16;
    const x = 252 + (536 - 252) * t;
    const y = 262 + (226 - 262) * t - Math.sin(t * Math.PI) * 62 + jag[i];
    slash.push([x, y]);
  }
  polyline(slash.map((p) => [p[0], p[1] + 9]), 34, [110, 56, 22, 170]);
  polyline(slash, 27, CRUMB);
  // torn, uneven crumb surface: overlapping lobes, no clean ribbon edge
  for (let i = 0; i < slash.length; i++) {
    const t = i / (slash.length - 1);
    const wdt = 6 + Math.sin(t * Math.PI) * 8 + (i % 3 === 0 ? 2 : -1.5);
    ellipse(slash[i][0], slash[i][1] - 1, wdt + 13, wdt, [246, 220, 171, 200], -0.2 + (i % 4) * 0.13);
  }
  polyline(slash.map((p, i) => [p[0], p[1] - 5 + (i % 3) * 3]), 9, [251, 233, 194, 220]);
  // jagged crack line running through the opened crumb
  polyline(slash.map((p, i) => [p[0], p[1] + 3 + (i % 2 === 0 ? -4 : 4)]), 4, [146, 84, 34, 190]);
  // short crack notches tearing off the score edges
  for (const [bx, by, ex, ey] of [
    [322, 206, 310, 190], [404, 182, 400, 164], [472, 190, 484, 174],
    [360, 228, 350, 244], [444, 218, 454, 234],
  ]) capsule(bx, by, ex, ey, 3, [110, 56, 22, 105]);
  // a second, apologetic little slash on the flat side, sliding downhill
  const slash2: number[][] = [[618, 338], [648, 330], [678, 348], [706, 356], [722, 368]];
  polyline(slash2.map((p) => [p[0], p[1] + 7]), 24, [110, 56, 22, 160]);
  polyline(slash2, 19, CRUMB);
  polyline(slash2.map((p, i) => [p[0], p[1] + 2 + (i % 2 === 0 ? -3 : 3)]), 3.5, [146, 84, 34, 180]);
  capsule(660, 344, 652, 362, 4, [110, 56, 22, 130]);
  // flour dusting baked onto the crust: patchy, heavier on the bulge shoulder
  softEllipse(300, 330, 110, 60, FLOUR, 120);
  softEllipse(640, 300, 90, 42, FLOUR, 95);
  softEllipse(430, 168, 150, 46, FLOUR, 85);
  softEllipse(768, 400, 70, 34, FLOUR, 80);
  speckles(430, 300, 240, 130, 170, [255, 250, 240, 210], 4.5);
  speckles(700, 360, 140, 65, 70, [255, 250, 240, 190], 3.5);
  // two soft wavy steam ribbons (kept letter-free and gentle)
  for (const [sx, sy, len, amp, alpha] of [[622, 128, 78, 20, 200], [414, 112, 58, 15, 160]]) {
    const pts: number[][] = [];
    for (let i = 0; i <= 28; i++) {
      const t = i / 28;
      pts.push([sx + Math.sin(t * Math.PI * 2.2) * amp * (0.4 + t), sy - t * len]);
    }
    polyline(pts.map((p) => [p[0] + 4, p[1] + 4]), 15, [201, 111, 74, 110]);
    polyline(pts, 14, [255, 252, 244, alpha]);
    polyline(pts, 7, [255, 255, 252, alpha]);
  }
}

function drawHands(): void {
  // antenna poking out beside the flour cap, brass ball dusted with flour
  ellipse(582, 492, 17, 13, hex("#8a5a1e")); // mount
  polyline([[582, 488], [594, 454], [604, 440]], 9, hex("#5d4632"));
  polyline([[582, 488], [594, 454], [604, 440]], 4, BRASS_L);
  ellipse(608, 430, 20, 20, BRASS);
  ellipse(601, 422, 8, 8, BRASS_L);
  ellipse(614, 414, 15, 9, FLOUR, 0.35); // flour blob landed on the ball
  ellipse(600, 410, 9, 6, FLOUR, -0.2);
  speckles(608, 420, 18, 12, 16, [255, 250, 240, 230], 3);
  // thin, irregular flour dusting on the dome — accidental, not a chef hat:
  // patchy blobs with broken edges and a drip sliding down one side
  ellipse(452, 492, 50, 16, [255, 250, 240, 230], -0.16);
  ellipse(512, 482, 42, 14, FLOUR, 0.06);
  ellipse(560, 492, 32, 12, [255, 250, 240, 215], 0.3);
  ellipse(486, 474, 16, 8, [255, 250, 240, 200], -0.3); // stray clump
  ellipse(420, 500, 22, 11, [255, 250, 240, 200], -0.4);
  ellipse(588, 502, 17, 9, [255, 250, 240, 190], 0.5);
  capsule(432, 496, 424, 524, 13, [255, 250, 240, 210]); // flour drip
  speckles(505, 486, 100, 24, 60, [255, 250, 240, 220], 3.5);
  speckles(505, 478, 80, 16, 30, [232, 214, 188, 200], 2.5);
  // palms flattened hard against the loaf underside (squash shadow first),
  // fingers wrapping up over the lower front edge of the crust
  const hands = [[332, 452], [690, 462]];
  for (const h of hands) {
    softEllipse(h[0], h[1] - 26, 52, 26, hex("#7c431c"), 150); // squash shadow
    ellipse(h[0], h[1] - 18, 46, 15, [154, 85, 31, 120]); // crust bulging round palm
    for (const dx of [-24, -8, 8, 24]) {
      // finger: rises onto the crust front, tip curling slightly inward
      capsule(h[0] + dx, h[1] - 6, h[0] + dx * 1.08, h[1] - 44, 16, TEAL_D);
      capsule(h[0] + dx, h[1] - 8, h[0] + dx * 1.08, h[1] - 44, 12, TEAL_L);
      capsule(h[0] + dx * 1.08, h[1] - 44, h[0] + dx * 0.82, h[1] - 56, 11, TEAL_L);
      ellipse(h[0] + dx * 0.82, h[1] - 56, 6, 6, TEAL_L);
      capsule(h[0] + dx - 5, h[1] - 30, h[0] + dx + 5, h[1] - 30, 3, [47, 125, 120, 180]);
    }
    // flattened palm, wide and squashed, no gap to the loaf
    ellipse(h[0], h[1] + 4, 42, 27, TEAL_D);
    ellipse(h[0], h[1], 38, 24, vgrad(h[1] - 26, h[1] + 28, TEAL_L, TEAL));
    ellipse(h[0], h[1] - 16, 36, 10, TEAL_L); // palm pressed flat on crust
    speckles(h[0], h[1] - 14, 36, 26, 34, [255, 250, 240, 235], 4);
  }
}

function drawRobot(): void {
  // legs + short mechanical ankles + terracotta boots planted wide
  capsule(468, 792, 458, 836, 40, TEAL_D);
  capsule(556, 792, 568, 836, 40, TEAL_D);
  for (const ax of [442, 582]) {
    rrect(ax - 15, 828, 30, 26, 7, hex("#8a5a1e")); // ankle piston housing
    rrect(ax - 15, 828, 30, 10, 5, BRASS);
    ellipse(ax, 852, 13, 9, BRASS_L); // ankle ball joint
    capsule(ax - 15, 842, ax + 15, 842, 4, [93, 70, 50, 220]);
  }
  ellipse(446, 870, 56, 25, TERRA_D);
  ellipse(580, 870, 56, 25, TERRA_D);
  ellipse(446, 861, 52, 20, vgrad(842, 884, TERRA, TERRA_D));
  ellipse(580, 861, 52, 20, vgrad(842, 884, TERRA, TERRA_D));
  ellipse(424, 854, 18, 7, [255, 220, 190, 160]);
  ellipse(558, 854, 18, 7, [255, 220, 190, 160]);

  // round body, chest puffed with pride
  ellipse(512, 718, 156, 140, TEAL_D);
  ellipse(512, 712, 150, 135, vgrad(580, 850, TEAL_L, TEAL_D));
  softEllipse(452, 640, 80, 55, hex("#bfe8df"), 110);
  // body panel seam + rivets running round the shell
  arc(512, 712, 138, Math.PI * 0.08, Math.PI * 0.92, 5, [47, 125, 120, 200]);
  for (let i = 0; i <= 6; i++) {
    const a = Math.PI * (0.14 + i * 0.12);
    ellipse(512 + Math.cos(a) * 138, 712 + Math.sin(a) * 126, 5, 5, BRASS);
  }
  // sage apron, worn low so the chest panel stays visible above it
  ellipse(512, 798, 104, 62, vgrad(740, 858, hex("#b3c69c"), SAGE_D));
  capsule(438, 690, 450, 770, 13, SAGE_D); // apron straps
  capsule(586, 690, 574, 770, 13, SAGE_D);
  capsule(424, 772, 600, 772, 7, [95, 118, 84, 160]); // apron top seam
  // robot chest control panel below the head: gauge, glowing buttons, vents
  rrect(446, 698, 132, 102, 20, hex("#1e4a4a"));
  rrect(452, 704, 120, 90, 16, vgrad(704, 794, hex("#fff3da"), hex("#eed9ae")));
  for (const [rx, ry] of [[462, 714], [562, 714], [462, 784], [562, 784]]) {
    ellipse(rx, ry, 5, 5, BRASS);
    capsule(rx - 3, ry, rx + 3, ry, 2, [93, 70, 50, 255]);
  }
  // pressure gauge, needle straining into the red with effort
  ellipse(492, 740, 27, 27, BRASS);
  ellipse(492, 740, 21, 21, hex("#fffaf0"));
  arc(492, 740, 16, Math.PI * 0.95, Math.PI * 1.55, 5, SAGE);
  arc(492, 740, 16, Math.PI * 1.55, Math.PI * 2.05, 5, TERRA);
  capsule(492, 740, 505, 726, 5, INK);
  ellipse(492, 740, 5, 5, INK);
  // three glowing buttons
  const buttons: [number, string][] = [[722, "#e4572e"], [746, "#f0c56b"], [770, "#57c785"]];
  for (const [by, bc] of buttons) {
    softEllipse(540, by, 15, 15, hex(bc), 130);
    ellipse(540, by, 9, 9, hex(bc));
    ellipse(537, by - 3, 3.5, 3.5, [255, 255, 255, 220]);
  }
  capsule(468, 780, 512, 780, 5, [93, 70, 50, 160]); // vent slits
  capsule(468, 788, 512, 788, 5, [93, 70, 50, 160]);
  // ONE flour handprint, half on the apron edge, half on the teal shell
  handprint(424, 788, 0.9, 1);
  speckles(512, 790, 105, 60, 70, [255, 250, 240, 200], 3.5);
  softEllipse(612, 700, 34, 22, FLOUR, 110); // flour smudge on the shoulder shell

  // head dome
  ellipse(512, 584, 138, 124, TEAL_D);
  ellipse(512, 578, 132, 118, vgrad(462, 700, TEAL_L, TEAL));
  softEllipse(452, 512, 70, 42, hex("#c9efe6"), 120);
  // dome panel seam + rivets
  arc(512, 578, 120, Math.PI * 1.12, Math.PI * 1.88, 5, [47, 125, 120, 210]);
  for (let i = 0; i <= 4; i++) {
    const a = Math.PI * (1.2 + i * 0.15);
    ellipse(512 + Math.cos(a) * 120, 578 + Math.sin(a) * 108, 5, 5, BRASS);
  }
  // ear dials: brass rings with dark centres, tick marks and centre bolts
  for (const ex of [374, 650]) {
    ellipse(ex, 588, 34, 34, hex("#8a5a1e"));
    ellipse(ex, 588, 30, 30, BRASS);
    ellipse(ex, 588, 19, 19, hex("#1e4a4a"));
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      capsule(ex + Math.cos(a) * 22, 588 + Math.sin(a) * 22,
        ex + Math.cos(a) * 27, 588 + Math.sin(a) * 27, 4, [93, 70, 50, 255]);
    }
    ellipse(ex, 588, 8, 8, BRASS_L);
    capsule(ex - 5, 588, ex + 5, 588, 3, [93, 70, 50, 255]);
  }
  // dark visor screen inset in the dome — the decisive robot cue
  ellipse(512, 596, 108, 92, hex("#14333a"));
  ellipse(512, 592, 102, 86, vgrad(508, 680, hex("#26555e"), hex("#122e35")));
  softEllipse(462, 540, 62, 30, hex("#9fe8dc"), 70); // glass sheen
  capsule(428, 528, 486, 510, 10, [220, 255, 248, 90]); // screen glint
  // glowing eyes squeezed shut in bliss (^ ^), halo then bright core
  for (const ex of [466, 558]) {
    arc(ex, 608, 26, Math.PI * 1.06, Math.PI * 1.94, 20, [87, 231, 199, 90]);
    arc(ex, 608, 26, Math.PI * 1.06, Math.PI * 1.94, 12, hex("#7df0d4"));
    arc(ex, 608, 26, Math.PI * 1.12, Math.PI * 1.88, 5, hex("#eafff8"));
    // glowing raised brow
    arc(ex, 576, 27, Math.PI * 1.18, Math.PI * 1.82, 7, [125, 240, 212, 200]);
  }
  // blush as soft pink glow dots on the screen
  softEllipse(442, 636, 26, 17, hex("#ff9d8a"), 200);
  softEllipse(582, 636, 26, 17, hex("#ff9d8a"), 200);
  ellipse(442, 636, 15, 9, [255, 157, 138, 200]);
  ellipse(582, 636, 15, 9, [255, 157, 138, 200]);
  // glowing open proud smile with a little tongue light
  softEllipse(512, 650, 34, 24, hex("#7df0d4"), 90);
  ellipse(512, 650, 24, 18, hex("#0b2229"));
  ellipse(512, 658, 15, 9, hex("#ff9d8a"));
  rrect(486, 630, 52, 12, 6, hex("#173a41")); // flatten top of mouth into a grin
  arc(512, 638, 28, Math.PI * 0.1, Math.PI * 0.9, 10, hex("#7df0d4"));
  arc(512, 638, 28, Math.PI * 0.16, Math.PI * 0.84, 4, hex("#eafff8"));
  ellipse(512, 622, 6, 5, [125, 240, 212, 220]); // tiny nose light
  // flour smudge on one cheek of the shell + general dusting
  softEllipse(626, 648, 30, 20, FLOUR, 150);
  speckles(626, 648, 30, 20, 24, [255, 250, 240, 230], 3.5);
  speckles(512, 540, 125, 95, 50, [255, 250, 240, 170], 3);
}

function drawPropsAndFlour(): void {
  // tiny rolling pin, left on the counter
  capsule(108, 888, 150, 878, 15, WOOD_D);
  capsule(150, 878, 262, 856, 36, hex("#dcb083"));
  capsule(262, 856, 304, 848, 15, WOOD_D);
  speckles(206, 866, 55, 14, 30, [255, 250, 240, 220], 3);
  // open flour sack, right — a white mound spilling over the folded rim
  rrect(848, 766, 88, 104, 16, hex("#e6cf9f"));
  rrect(848, 766, 88, 104, 16, (x, y) =>
    y > 838 ? [198, 164, 110, 120] : [0, 0, 0, 0]);
  ellipse(892, 762, 46, 24, FLOUR);
  ellipse(892, 748, 30, 18, FLOUR);
  rrect(842, 772, 100, 20, 9, hex("#d9ba82"));
  speckles(892, 756, 42, 18, 36, [232, 214, 188, 220], 3);
  softEllipse(892, 884, 66, 16, FLOUR, 120);
  // flour footprints + a small puff cloud by the boots
  for (const fp of [[372, 902], [318, 922], [648, 904], [706, 924]]) {
    ellipse(fp[0], fp[1], 24, 11, [255, 250, 240, 170], 0.2);
    speckles(fp[0], fp[1], 26, 12, 14, [255, 250, 240, 200], 3);
  }
  softEllipse(338, 862, 74, 34, FLOUR, 130);
  softEllipse(692, 866, 64, 30, FLOUR, 110);
  speckles(512, 700, 330, 300, 110, [255, 250, 240, 150], 3); // flour in the air
  // gentle vignette + storybook grain
  scan(0, 0, W, W, () => true, (x, y) => {
    const d = Math.hypot(x - 512, y - 512) / 724;
    return [93, 58, 32, Math.max(0, d - 0.72) * 130];
  });
  for (let i = 0; i < 2600; i++) {
    const x = rnd() * W, y = rnd() * W;
    const light = rnd() > 0.5;
    ellipse(x, y, 1.4, 1.4, light ? [255, 248, 232, 26] : [90, 60, 35, 22]);
  }
}

// ---------- PNG encoding ----------
const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();
function crc32(data: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}
function encodePng(): Buffer {
  // box-downsample S x S -> 1024x1024 RGB
  const raw = Buffer.alloc(W * (1 + W * 3));
  for (let y = 0; y < W; y++) {
    const row = y * (1 + W * 3);
    raw[row] = 0; // filter: none
    for (let x = 0; x < W; x++) {
      let r = 0, g = 0, b = 0;
      for (let dy = 0; dy < S; dy++) {
        for (let dx = 0; dx < S; dx++) {
          const i = ((y * S + dy) * N + (x * S + dx)) * 4;
          r += buf[i]; g += buf[i + 1]; b += buf[i + 2];
        }
      }
      const o = row + 1 + x * 3;
      raw[o] = Math.round(r / (S * S));
      raw[o + 1] = Math.round(g / (S * S));
      raw[o + 2] = Math.round(b / (S * S));
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(W, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type RGB
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", idat),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

drawScene();
drawArms();
drawRobot();
drawLoaf();
drawHands();
drawPropsAndFlour();

const png = encodePng();
let out = "/output/entry.png";
try {
  fs.mkdirSync("/output", { recursive: true });
  fs.writeFileSync(out, png);
} catch {
  out = "./entry.png";
  fs.writeFileSync(out, png);
}
console.log(`wrote ${out} ${png.length} bytes ${W}x${W}`);

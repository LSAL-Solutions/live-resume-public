/** @jsxImportSource react */
// Ported from specs/harness-build.jsx (Claude Design, Harness Build), verbatim apart from its imports, its links, the
// frames for phones and upright iPads (TALL_AT below), and how it behaves where the design's UX review asked (specs/
// Landing UX Review.dc.html): the scroll's pacing (PACE), the rail, Play's bar, each plot's address, the visit kept for
// the tab, reduced motion (REDUCED) and the keyboard. The design runtime ran each file in its own scope with React
// passed in; here each is a module that imports React, and they still share names through window.
import React from 'react';
import * as ReactDOM from 'react-dom';
import { RESUMES } from '../../lib/resumes';
import '../../scripts/resume-menu';
import '../../styles/resume-menu.css';

// harness-build.jsx — Leo Coleman's live résumé on MyLiveResi.app: the harness and the platforms on it, built as a site.
// Monochrome pass. One authored clock (useComposition().T); everything is a pure function of T.

const W = 1920, H = 1080;
const HDR_H = 82, STAGE_BIAS = 0.3; // header height (the landing's bar: styles/build-topbar.css, FirstFrame.astro's H0), share of spare height above the stage
// Tall screens: phones, and iPads held upright. The design is one 16:9 composition, the words in a column on the left
// and the build on the right, scaled to fit, which leaves a strip on a screen taller than it is wide. There the words,
// the site plan and the plots' labels move to a layer of their own at the top, at sizes read on that screen, and the
// scene fills the space below them: the camera centres each build there (FIT, read by camFromParams). HarnessBuild
// measures the screen; HarnessPiece follows it.
// A phone held sideways is the same problem turned: the 16:9 frame fits, but at a scale too small to read, so the
// words take a column on the left at a legible scale and the scene the space to its right (the 'side' frame).
const TALL_AT = 1.2; // the frame turns tall where the screen is narrower than 1.2 : 1
const SIDE_BELOW = 0.47; // a wide screen whose 16:9 frame would draw below this scale takes the side frame
let FIT = null; // { cx, cy, s }: on a tall or side frame, where the camera puts the build and how much smaller it draws it
// phone: the small words grow and the headlines step down (Cap, PovCap, PlotRow); zoomUI: the controls, sized at SX for
// the desktop's scale, read larger (an upright phone has the height for it); short: a sideways phone's column
const TYPE = { phone: false, zoomUI: false, short: false };
const UIZ = () => (TYPE.zoomUI ? 1.28 : 1);
// Reduced motion (the device asks for it): the scene holds each build's finished frame while its captions step, with no
// camera flights and no scrubbing (specs/Landing UX Review.dc.html). HarnessBuild sets it from the media query.
let REDUCED = false;
// the scene's visible bounds in the composition on a tall or side frame: the speech bubbles stay inside them
let VIS = null;
const inVis = (x, w) => (VIS ? Math.max(VIS[0] + 16, Math.min(x, VIS[2] - w - 16)) : x);
const scaleFont = (f, m) => (m === 1 ? f : f.replace(/(\d+(?:\.\d+)?)px/g, (_, n) => (+n * m).toFixed(1) + 'px'));
const BG = '#f4f6f3', INK = '#14201a', MUTE = '#56635b';
const MONO = "Archivo, 'Helvetica Neue', Arial, sans-serif"; // the scenes' signs and annotations, in the site's Archivo (was DM Mono)
const SANS = "Archivo, 'Helvetica Neue', Arial, sans-serif";

// The only three curves in the piece.
const MOTION = {
  enter: (T, a, b) => animate({ start: a, end: b, ease: Easing.easeOutCubic })(T),
  settle: (T, a, b) => animate({ start: a, end: b, ease: Easing.easeOutBack })(T),
  glide: (T, a, b) => animate({ start: a, end: b, ease: Easing.easeInOutCubic })(T),
};
const lerp = (a, b, p) => a + (b - a) * p;
const lerp3 = (a, b, p) => [lerp(a[0], b[0], p), lerp(a[1], b[1], p), lerp(a[2], b[2], p)];
const dist3 = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
const hash = (i) => { const x = Math.sin(i * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
const DUO_LO = [20, 32, 26], DUO_HI = [255, 255, 255]; // ink → surface: the grayscale drawn in the site's ledger palette
const duo = (v) => { const p = Math.max(0, Math.min(255, v)) / 255; return [DUO_LO[0] + (DUO_HI[0] - DUO_LO[0]) * p, DUO_LO[1] + (DUO_HI[1] - DUO_LO[1]) * p, DUO_LO[2] + (DUO_HI[2] - DUO_LO[2]) * p]; };
const PAPER = [244, 246, 243];
const groundTo = (v, p) => { const a = duo(v), q = Math.max(0, Math.min(1, p)); return 'rgb(' + Math.round(PAPER[0] + (a[0] - PAPER[0]) * q) + ',' + Math.round(PAPER[1] + (a[1] - PAPER[1]) * q) + ',' + Math.round(PAPER[2] + (a[2] - PAPER[2]) * q) + ')'; };
const GBG = { a: [244, 246, 243], c: 'rgb(244,246,243)' }; // the ground colour this frame (label halos, fades)
const gray = (v) => { const d = duo(v); return 'rgb(' + Math.round(d[0]) + ',' + Math.round(d[1]) + ',' + Math.round(d[2]) + ')'; };

// ── World ───────────────────────────────────────────────────────────────
const PIT = { x: 18, y: 12.5, z: -8 };
const FLOOR = -7.6; // top of the BackendProtocol mat
const MAT = { x: 17.4, y: 8.3 };
const WALLS = [
  { n: [0, -1, 0], c: [0, PIT.y] },
  { n: [-1, 0, 0], c: [PIT.x, 0] },
  { n: [0, 1, 0], c: [0, -PIT.y] },
  { n: [1, 0, 0], c: [-PIT.x, 0] },
];
const PILE_T = 0.45, PILE_OFF = 0.22, PILE_BOT = -9.6, PILE_LEN = 10.6;
const PILES = (() => {
  const L = [], nL = 22, nS = 15;
  const wL = (2 * PIT.x + 2 * PILE_T) / nL, wS = (2 * PIT.y) / nS;
  for (let i = 0; i < nL; i++) { const o = (i % 2) * PILE_OFF, x0 = -PIT.x - PILE_T + i * wL; L.push({ w: 0, alt: i % 2, x0, x1: x0 + wL, y0: PIT.y + o, y1: PIT.y + o + PILE_T, cx: x0 + wL / 2, cy: PIT.y }); }
  for (let i = 0; i < nS; i++) { const o = (i % 2) * PILE_OFF, y1 = PIT.y - i * wS; L.push({ w: 1, alt: i % 2, x0: PIT.x + o, x1: PIT.x + o + PILE_T, y0: y1 - wS, y1, cx: PIT.x, cy: y1 - wS / 2 }); }
  for (let i = 0; i < nL; i++) { const o = (i % 2) * PILE_OFF, x1 = PIT.x + PILE_T - i * wL; L.push({ w: 2, alt: i % 2, x0: x1 - wL, x1, y0: -PIT.y - o - PILE_T, y1: -PIT.y - o, cx: x1 - wL / 2, cy: -PIT.y }); }
  for (let i = 0; i < nS; i++) { const o = (i % 2) * PILE_OFF, y0 = -PIT.y + i * wS; L.push({ w: 3, alt: i % 2, x0: -PIT.x - o - PILE_T, x1: -PIT.x - o, y0, y1: y0 + wS, cx: -PIT.x, cy: y0 + wS / 2 }); }
  return L;
})();
const WALERS = [[-2.4, -1.8], [-5.4, -4.8]];
const RAKERS = [
  { top: [-8, 11.8, -2.1], bot: [-8, 9.0, -7.3] }, { top: [8, 11.8, -2.1], bot: [8, 9.0, -7.3] },
  { top: [-8, -11.8, -2.1], bot: [-8, -9.0, -7.3] }, { top: [8, -11.8, -2.1], bot: [8, -9.0, -7.3] },
];
const OPS = ['ls', 'read', 'grep', 'glob', 'write', 'edit', 'delete', 'upload', 'download'];
const RODS = (() => {
  const r = [];
  for (let i = 0; i < 9; i++) for (let j = 0; j < 5; j++) {
    const b = Math.floor(i / 3);
    const n = 0.5 + 0.5 * Math.sin(i * 0.82 + j * 1.37 + 0.6) * Math.cos(i * 0.37 - j * 0.91);
    r.push({ i, j, b, x: 3.0 + i * 1.45 + b * 0.5, y: 2.3 + j * 1.3, h: Math.max(1.0, 1.2 + 4.6 * n + (hash(i * 13 + j * 7) - 0.5) * 1.0) });
  }
  return r;
})();
const RIDX = (i, j) => i * 5 + j;
const EDGES = (() => {
  const e = [];
  RODS.forEach((a, k) => {
    if (a.i < 8 && hash(k * 3 + 1) < 0.62) e.push([k, RIDX(a.i + 1, a.j)]);
    if (a.j < 4 && hash(k * 3 + 2) < 0.55) e.push([k, RIDX(a.i, a.j + 1)]);
    if (a.i < 8 && a.j < 4 && hash(k * 3 + 3) < 0.22) e.push([k, RIDX(a.i + 1, a.j + 1)]);
  });
  [[2, 30], [7, 41], [11, 33], [16, 38], [5, 22]].forEach((p) => e.push(p));
  e.sort((p, q) => (RODS[p[0]].i + RODS[p[0]].j) - (RODS[q[0]].i + RODS[q[0]].j));
  return e;
})();
const HITS = [RIDX(5, 2), RIDX(6, 3), RIDX(5, 3)];
const PIPE = [[-6, 7.6, -6.4], [-6, 11.3, -6.4], [-6, 11.3, 1.8], [-6, 13.6, 1.8], [-6, 14.6, 0.3], [-6, 32, 0.3]];
const SPOKES = [
  [-12.1, -6.6, FLOOR + 3.4], [-13.6, 5.1, FLOOR + 4.05], [-6, 5, FLOOR + 2.86],
  [5.2, 5, -1.4], [9.9, 5, -1.4], [14.6, 5, -1.4],
  [6.2, -5.1, FLOOR + 2.58], [13.6, -5.1, FLOOR + 2.4],
];

// ── Camera + projection (orthographic axonometric) ─────────────────────
function hermite(t, ts, vs) {
  const n = ts.length;
  if (!(t > ts[0])) return vs[0];
  if (t >= ts[n - 1]) return vs[n - 1];
  let i = 0;
  while (i < n - 2 && t > ts[i + 1]) i++;
  const h = ts[i + 1] - ts[i], u = (t - ts[i]) / h;
  const m = (k) => (k <= 0 || k >= n - 1) ? 0 : (vs[k + 1] - vs[k - 1]) / (ts[k + 1] - ts[k - 1]);
  const m0 = m(i) * h, m1 = m(i + 1) * h, u2 = u * u, u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * vs[i] + (u3 - 2 * u2 + u) * m0 + (-2 * u3 + 3 * u2) * vs[i + 1] + (u3 - u2) * m1;
}
function camParams(T, C) {
  // [time, yaw°, pitch°, scale, target x, y, z] — pulls back slightly between backends, pushes in on each build
  const K = [
    [0, 14, 38, 5.8, 82, -34, 0, 1500, 1 / 380],
    [1.7, -39, 28, 19, -6, -8, 1.5, 1120],
    [C.Shoring, -37, 36, 16, 0, 0, 0],
    [C.Excavate, -34, 42, 17, 0, 0, -1],
    [C.Excavate + 3, -32, 54, 19, 0, 0, -4],
    [C.Protocol + 1.8, -31, 58, 20, 0, 0, -6],
    [C.Sandbox, -30.5, 57, 24, -6, -3, -5.5],
    [C.Sandbox + 1.9, -30, 55, 36, -12.5, -5.2, -5.5],
    [C.State, -29.5, 55, 30, -13, 0, -5.5],
    [C.State + 1.4, -29, 54, 36, -13.6, 5.1, -5],
    [C.Nats, -28.5, 52, 28, -10, 6, -4.5],
    [C.Nats + 1.9, -28, 48, 26, -6, 9, -3],
    [C.Vector, -27.5, 50, 26, 2, 6, -4],
    [C.Vector + 2, -27, 50, 32, 9.8, 5, -4.5],
    [C.Store, -26.5, 54, 30, 9.8, 0, -5],
    [C.Store + 1.8, -26, 56, 34, 9.8, -5.1, -6],
    [C.Composite, -25, 54, 28, 4, -2, -4.5],
    [C.Composite + 1.2, -24.5, 53, 30, 0, 0, -3],
    [C.Composite + 3.6, -23, 51, 21, 0, 0.5, -3.5],
    [C.Foundation + 2.5, -20, 46, 20, 0, 1, -2.5],
    [C.Gate + 2.0, -22, 44, 30, 0, 0, 1.4],
    [C.Middleware + 2.0, -24, 42, 30, 0, 0, 4.8],
    [C.Tools + 2.0, -26, 41, 30, 0, 0, 8.2],
    [C.Knowledge + 2.0, -28, 40, 30, 0, 0, 11.6],
    [C.Profile + 2.0, -30, 39, 30, 0, 0, 15.0],
    [C.Agents + 2.2, -32, 38, 30, 0, 0, 18.4],
    [C.Comms + 2.4, -34, 35, 24, 0, 0, 21.5],
    [C.Office + 4, -40, 30, 15.5, 0, 0, 10.5, 1010],
    [C.Clean + 3.5, -32, 27, 15, 0, -2, 7, 1060],
    [C.Land + 3.5, -24, 23, 14, 0, -6, 6, 1080],
    [C.Facade + 4, -17, 19, 15.5, 0, -4, 9, 1080],
    [C.Trucks + 3.5, -12, 17, 17, 0, -12, 4, 1060],
    [C.MoveIn + 2.4, -9, 15, 36, 0, -12.5, 2.2, 1060],
    [C.MoveIn + 6, -7, 14, 27, 0, -4, 14, 1060],
    [C.Open + 4.5, -5, 12, 19, 0, -5, 9.5, 1060],
    [C.Recede + 3.5, -16, 28, 8.6, 4, -46, 4, 1120],
    [C.Piles + 2.6, -21, 35, 11, 4, -70, 2, 1150],
    [C.Dig + 2.2, -24, 44, 12.5, 4, -75, -1.5, 1150],
    [C.Dig + 4.2, -25, 50, 17, 3, -76, -3.5, 1150],
    [C.Scaffold + 4, -27, 38, 11, 4, -72, 4, 1150],
    [C.Towers + 2, -30, 32, 9.6, 8, -64, 8, 1150],
    [C.Desk + 2.4, -32, 30, 13, -3, -61, 10.5, 1150],
    [C.Wired + 3.5, -34, 29, 7.4, 4, -46, 9, 1120],
    [C.Strike + 3.5, -32, 32, 9.6, 10, -70, 4, 1120],
    [C.Bowl + 4.5, -27, 36, 11.5, 6, -74, 3, 1120],
    [C.Lot + 4.5, -22, 36, 10.5, 24, -76, 2, 1200],
    [C.Gates + 5, -16, 34, 13, 30, -75, 2, 1120],
    [C.Kickoff + 2.4, -12, 40, 13, 8, -76, 0, 1100],
    [C.Kickoff + 5.5, -9, 36, 10.8, 14, -66, 7, 1100],
    [C.Campus + 4.2, -62, 24, 11, AX.x + 2, AX.y + 2, 5, 1150, 1 / 95],
    [C.Rows + 2.6, -64, 32, 14, AX.x, AX.y, 1, 1150, 1 / 110],
    [C.Explore + 2.0, -67, 27, 19, AX.x - 2, AX.y - 12.5, 3, 1150, 1 / 120],
    [C.Build + 2.0, -69, 27, 18, AX.x - 2, AX.y + 12.5, 4.5, 1150, 1 / 120],
    [C.Focus + 2.4, -70, 22, 13, AX.x - 7, AX.y, 10, 1150, 1 / 110],
    [C.Week + 2.0, -71, 27, 17, AX.x + 11, AX.y, 2.5, 1150, 1 / 120],
    [C.Guides + 2.8, -72, 25, 11.5, AX.x + 8, AX.y, 6, 1150, 1 / 95],
    [C.Garden + 2.0, -72, 36, 17, AX.x + 3, AX.y, 1, 1150, 1 / 120],
    [C.Finish + 4.2, -72, 24, 12.5, AX.x + 2, AX.y + 2, 5, 1150, 1 / 95],
    [C.Arrive + 3.2, -73, 21, 16, AX.x + 16, AX.y + 14, 2, 1150, 1 / 110],
    [C.Review + 4.5, -75, 22, 13, AX.x + 1, AX.y + 1, 6, 1130, 1 / 90],
    [C.Lookout + 2.4, -28, 46, 6.2, 62, -30, 6, 1150, 1 / 140],
    [C.Lookout + 4.8, 14, 30, 9.5, 74, 2, 6, 1150, 1 / 110],
    [C.Claims + 3.0, 20, 24, 16, RS.x, RS.y, 12, 1150, 1 / 100],
    [C.Stack + 4.6, 23, 27, 15, RS.x - 4, RS.y - 4, 12, 1150, 1 / 100],
    [C.Evidence + 3.6, 14, 40, 6.4, 60, -16, 6, 1150, 1 / 170],
    [C.Facets + 3.0, 26, 22, 24, RS.x, RS.y, 27.5, 1150, 1 / 90],
    [C.Ask + 3.2, 28, 18, 26, RS.x + 0.5, RS.y - 0.5, 28.5, 1150, 1 / 90],
    [C.Cobalt + 4.2, 24, 26, 13, RS.x - 3, RS.y - 4, 13, 1150, 1 / 100],
    [C.Recruiters + 5.2, 21, 24, 14, RS.x + 1, RS.y - 5, 11, 1150, 1 / 100],
    [C.Hired + 4.8, 12, 40, 5.5, 60, -27, 6, 1190, 1 / 190],
    [C.Estate + 1.8, 6, 34, 12.5, UY.x - 4, UY.y + 2, 3, 1150, 1 / 120],
    [C.Estate + 2.6, 6, 34, 13.5, UY.x + 1, UY.y + 2, 3, 1150, 1 / 120],
    [C.Estate + 4.4, 7, 33, 14.5, UY.x + 1.5, UY.y + 2, 3, 1150, 1 / 120],
    [C.Trench + 1.5, -3, 52, 5.6, 104, -26, 0, 1260, 1 / 190],
    [C.Trench + 4.4, -4, 56, 5.0, 100, -30, 0, 1260, 1 / 200],
    [C.Switch + 1.4, 7, 31, 24, UY.x + 9, UY.y + 1, 2, 1150, 1 / 100],
    [C.Switch + 3.2, 8, 30, 27, UY.x + 9, UY.y + 1, 2, 1150, 1 / 100],
    [C.Console + 4.2, 4, 24, 17, UY.x - 6, UY.y + 6, 4, 1150, 1 / 100],
    [C.Writes + 3.2, -4, 22, 24, UY.x + 2, UY.y - 11, 2, 1150, 1 / 90],
    [C.Map + 1.6, 0, 30, 13, UY.x - 2, UY.y + 3, 4, 1150, 1 / 110],
    [C.Map + 5.2, 0, 87, 4.3, 60, -38, 0, 1180, 0],
    [C.Map + 13, 0, 88, 4.2, 60, -38, 0, 1180, 0],
  ];
  const ts = K.map((r) => r[0]);
  const k = (i) => hermite(T, ts, K.map((r) => r[i]));
  return [k(1), k(2), k(3), k(4), k(5), k(6), hermite(T, ts, K.map((r) => (r[7] == null ? 1180 : r[7]))), Math.max(0, hermite(T, ts, K.map((r) => (r[8] == null ? 0 : r[8]))))];
}
function camFromParams(p) {
  const th = p[0] * Math.PI / 180, ph = p[1] * Math.PI / 180, f = FIT;
  // a tall or side frame centres the build in the scene's own space (the design keeps the left third for the words)
  return { s: p[2] * (f ? f.s : 1), tx: p[3], ty: p[4], tz: p[5], cx: f ? f.cx : p[6], cy: f ? f.cy : 610, pz: p[7], lk: 1, ct: Math.cos(th), st: Math.sin(th), cp: Math.cos(ph), sp: Math.sin(ph) };
}
const mixParams = (a, b, u) => a.map((v, i) => (i === 2 ? Math.exp(lerp(Math.log(v), Math.log(b[i]), u)) : lerp(v, b[i], u)));
function camParamsFor(TG, C, pick, fly) {
  let p = camParams(TG, C);
  if (pick && pick.act !== 'all') { const a = ACT_BY[pick.act], ft = actStart(a, C) + a.ft; if (TG < ft) p = camParams(ft, C); }
  if (fly && fly.p < 1) p = mixParams(fly.from, p, MOTION.glide(fly.p, 0, 1));
  return p;
}
const camera = (T, C) => camFromParams(camParams(T, C));
function P(c, x, y, z) {
  const dx = x - c.tx, dy = y - c.ty, dz = z - c.tz;
  const X = dx * c.ct - dy * c.st, Y = dx * c.st + dy * c.ct;
  const k = c.pz ? 1 / Math.max(0.3, 1 + (Y * c.cp - dz * c.sp) * c.pz) : 1;
  c.lk = k;
  return [c.cx + c.s * k * X, c.cy - c.s * k * (Y * c.sp + dz * c.cp)];
}
function D(c, x, y, z) { // larger = farther from camera
  return ((x - c.tx) * c.st + (y - c.ty) * c.ct) * c.cp - (z - c.tz) * c.sp;
}
const faces = (c, n) => n[2] * c.sp - (n[0] * c.st + n[1] * c.ct) * c.cp > 1e-4;
const LIGHT = (() => { const v = [-0.45, -0.7, 1.25], m = Math.hypot(...v); return v.map((a) => a / m); })();
const shade = (n, tone) => gray(255 * tone * (0.62 + 0.38 * Math.max(0, n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2])));
const f1 = (v) => v.toFixed(1);
// The box round a path's data, read from its numbers (absolute M L H V C S Q T A, and Z); null where the data has a
// form this doesn't read, so the caller keeps the item. Cheap: one pass over the characters, no allocation.
function pathBox(d) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, i = 0, cmd = 77, idx = 0;
  const n = d.length;
  while (i < n) {
    const ch = d.charCodeAt(i);
    if (ch >= 65 && ch <= 90) { cmd = ch; idx = 0; i++; continue; }
    if (ch === 32 || ch === 44) { i++; continue; }
    if (!(ch === 45 || ch === 46 || (ch >= 48 && ch <= 57))) return null;
    let j = i + 1;
    while (j < n) { const cc = d.charCodeAt(j); if (cc === 46 || (cc >= 48 && cc <= 57)) j++; else break; }
    const v = +d.slice(i, j);
    i = j;
    if (v !== v) return null;
    let isX;
    if (cmd === 65) { const k = idx % 7; if (k === 5) isX = true; else if (k === 6) isX = false; else { idx++; continue; } } // A: rx ry rot large sweep x y
    else if (cmd === 72) isX = true; // H
    else if (cmd === 86) isX = false; // V
    else if (cmd === 90) { idx++; continue; } // Z
    else isX = idx % 2 === 0;
    if (isX) { if (v < x0) x0 = v; if (v > x1) x1 = v; } else { if (v < y0) y0 = v; if (v > y1) y1 = v; }
    idx++;
  }
  return x0 === Infinity || y0 === Infinity ? null : [x0, y0, x1, y1];
}
const COL = {
  glass: [[147, 182, 198], [127, 165, 184], [158, 192, 206]], warm: [250, 232, 196],
  lawn: [176, 201, 144], canopy: [[111, 154, 91], [130, 171, 105], [96, 140, 80]], trunk: [138, 106, 79],
  road: [118, 118, 116], walk: [219, 216, 209], plaza: [229, 223, 212],
  truck: [246, 244, 239], accent: [224, 113, 58], tire: duo(44), box: [201, 154, 102],
};
const QL = {
  carbon: [36, 37, 36], deepMineral: [48, 50, 51], bone: [238, 232, 222], mutedBone: [194, 185, 173], taupe: [168, 155, 140],
  clay: [168, 100, 76], mineral: [118, 150, 162], paleMineral: [155, 212, 207], reference: [180, 183, 147], context: [125, 129, 122],
  scenario: [245, 181, 159], forest: [104, 113, 90], olive: [138, 137, 103], sunset: [213, 150, 98],
  container: [231, 224, 214], high: [221, 213, 202], onVariant: [87, 79, 69], teal: [47, 111, 122],
};
const QFONT = { mono: "'IBM Plex Mono', ui-monospace, monospace", sans: "'Archivo', 'Helvetica Neue', Arial, sans-serif", serif: "'Newsreader', Georgia, serif" };
const rgb = (a, k = 1) => `rgb(${Math.min(255, Math.round(a[0] * k))},${Math.min(255, Math.round(a[1] * k))},${Math.min(255, Math.round(a[2] * k))})`;
const mix = (a, b, p) => [lerp(a[0], b[0], p), lerp(a[1], b[1], p), lerp(a[2], b[2], p)];
function poly(c, pts) {
  let d = '';
  for (let i = 0; i < pts.length; i++) { const p = P(c, pts[i][0], pts[i][1], pts[i][2]); d += (i ? 'L' : 'M') + f1(p[0]) + ' ' + f1(p[1]); }
  return d + 'Z';
}
function pl(c, pts) {
  let d = '';
  for (let i = 0; i < pts.length; i++) { const p = P(c, pts[i][0], pts[i][1], pts[i][2]); d += (i ? 'L' : 'M') + f1(p[0]) + ' ' + f1(p[1]); }
  return d;
}
const shadeRGB = (n, a) => { const l = Math.max(0, n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2]), f = 0.7 + 0.36 * l, w = (l - 0.5) * 0.07, q = (v) => Math.max(0, Math.min(255, Math.round(v))); return 'rgb(' + q(a[0] * f * (1 + w)) + ',' + q(a[1] * f * (1 + w * 0.3)) + ',' + q(a[2] * f * (1 - w * 1.2)) + ')'; };
const edgeOf = (a) => 'rgb(' + Math.round(a[0] * 0.5) + ',' + Math.round(a[1] * 0.5) + ',' + Math.round(a[2] * 0.53) + ')';
const circ = (x, y, r) => `M${f1(x - r)} ${f1(y)}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;

// box: b = [x0,x1,y0,y1,z0,z1]; opt {o, ghost, top}
function box(out, c, b, tone, opt) {
  const [x0, x1, y0, y1, z0, z1] = b;
  const o = opt && opt.o != null ? opt.o : 1;
  if (o <= 0.002 || x1 - x0 < 1e-3 || y1 - y0 < 1e-3 || z1 - z0 < 1e-3) return;
  const F = [
    [[0, 0, 1], [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]]],
    [[0, -1, 0], [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]]],
    [[0, 1, 0], [[x1, y1, z0], [x0, y1, z0], [x0, y1, z1], [x1, y1, z1]]],
    [[-1, 0, 0], [[x0, y1, z0], [x0, y0, z0], [x0, y0, z1], [x0, y1, z1]]],
    [[1, 0, 0], [[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]]],
  ];
  for (const [n, pts] of F) {
    if (!faces(c, n)) continue;
    if (opt && opt.ghost) out.push({ d: poly(c, pts), f: 'rgba(255,255,255,0.3)', s: INK, w: 1.1, o, dash: '5 4' });
    else out.push({ d: poly(c, pts), f: n[2] === 1 && opt && opt.top ? opt.top : (opt && opt.rgb ? shadeRGB(n, opt.rgb) : shade(n, tone)), s: opt && opt.rgb ? edgeOf(opt.rgb) : INK, w: opt && opt.rgb ? 0.9 : 1.1, o });
  }
}
function tube(out, c, a, b, r, tone, o = 1) {
  const d = pl(c, [a, b]), w = Math.max(1.5, 2 * r * c.s);
  out.push({ d, s: INK, w: w + 2.4, o });
  out.push({ d, s: gray(255 * tone), w, o });
}
function tubeLine(out, c, pts, r, tone, o = 1, mask) {
  if (pts.length < 2) return;
  const d = pl(c, pts), w = Math.max(1.5, 2 * r * c.s);
  out.push({ d, s: INK, w: w + 2.4, o, cap: 'round', mask });
  out.push({ d, s: gray(255 * tone), w, o, cap: 'round', mask });
}
function partial(pts, p) {
  const segs = pts.slice(1).map((q, i) => dist3(pts[i], q));
  let rem = Math.max(0, Math.min(1, p)) * segs.reduce((a, b) => a + b, 0);
  const out = [pts[0]];
  for (let i = 0; i < segs.length; i++) {
    if (rem >= segs[i]) { out.push(pts[i + 1]); rem -= segs[i]; }
    else { out.push(lerp3(pts[i], pts[i + 1], rem / segs[i])); break; }
  }
  return out;
}
function splitAtGround(pts) {
  const lo = [], hi = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    if (i > 0) {
      const q = pts[i - 1];
      if ((q[2] < 0) !== (p[2] < 0)) { const x = lerp3(q, p, (0 - q[2]) / (p[2] - q[2])); lo.push(x); hi.push(x); }
    }
    (p[2] < 0 ? lo : hi).push(p);
  }
  return [lo, hi];
}

// ── Dirt + site sign ──────────────────────────────────────────────────────
const MOUNDS = [[-27, -9, 3.6, 1.5], [-25.5, -2, 2.3, 0.9], [-3.2, -21.8, 2.2, 0.9], [-21, -24.5, 2.8, 1.1], [-12.5, -15.6, 1.7, 0.6], [27, 6, 3.4, 1.3], [25.5, 15.5, 2.3, 0.8],
  [-8, -24.5, 0.8, 0.35], [-26.5, -20, 0.9, 0.35], [-15, -23.8, 0.6, 0.25], [-1, -18.6, 0.7, 0.3]];
const SPOIL = [[28.5, -4, 4.6, 3.2], [26.5, -13.5, 3.2, 2.0], [22, -18.5, 2.4, 1.3]];
function mound(out, c, cx, cy, r, h, seed, o = 1, z0 = 0, col = null) {
  if (r <= 0.05 || h <= 0.05) return;
  const N = 9, ring = [];
  for (let k = 0; k < N; k++) {
    const a = (k / N) * Math.PI * 2 + seed, rr = r * (0.82 + 0.3 * hash(seed * 31 + k));
    ring.push([cx + rr * Math.cos(a), cy + rr * Math.sin(a) * 0.85, z0]);
  }
  const mid = ring.map((p) => [cx + (p[0] - cx) * 0.6, cy + (p[1] - cy) * 0.6, z0 + h * 0.62]);
  const apex = [cx + 0.12 * r, cy - 0.08 * r, z0 + h];
  const facet = (pts) => {
    const [a, b, d] = pts, u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], m = Math.hypot(...n) || 1;
    const nn = n.map((x) => x / m);
    if (faces(c, nn)) out.push({ d: poly(c, pts), f: col ? shadeRGB(nn, col) : shade(nn, 0.74), s: col ? 'rgba(30,30,30,0.5)' : gray(90), w: 0.8, o });
  };
  for (let k = 0; k < N; k++) {
    const k1 = (k + 1) % N;
    facet([ring[k], ring[k1], mid[k1], mid[k]]);
    facet([mid[k], mid[k1], apex]);
  }
}
const SIGN = { x0: 62, x1: 104, y: -108, z0: 6, z1: 27 };
// The sign stands on an empty site. Once a plot is built the site is no longer "coming soon", so it is down (owner,
// 2026-10-08), until the site is cleared.
function siteSign(c, TG, C, pick, fly, built) {
  if (built && built.length) return [];
  const lin = !pick || pick.act === 'all';
  const o = lin ? 1 - MOTION.enter(TG, 0.25, 0.9) : (fly ? Math.max(0, 1 - fly.p * 2.5) : 0);
  if (o <= 0) return [];
  const lift = lin ? MOTION.glide(TG, 0.15, 1.0) : 0;
  const dz = 18 * lift, x0 = SIGN.x0, x1 = SIGN.x1, y = SIGN.y, z0 = SIGN.z0 + dz, z1 = SIGN.z1 + dz, out = [], u = (x1 - x0) / 18;
  [[x0 - 2, y + 4, 3.4, 1.7], [x1 + 3, y + 5, 2.8, 1.3], [(x0 + x1) / 2 + 6, y + 6, 2, 0.9]].forEach((m, k) => mound(out, c, m[0], m[1], m[2], m[3], k + 91, o));
  [x0 + 3, x1 - 3].forEach((px) => box(out, c, [px - 0.5, px + 0.5, y + 0.6, y + 1.6, dz, z1 - 0.8], 0.62, { o }));
  box(out, c, [x0, x1, y, y + 0.6, z0, z1], 0.85, { o });
  out.push({ d: poly(c, [[x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0]]), f: rgb(EC.surface), s: INK, w: 1.4, o });
  const O = P(c, x0, y, z1), ex = P(c, x0 + u, y, z1), ey = P(c, x0, y, z1 - u);
  const m = [(ex[0] - O[0]) / 100, (ex[1] - O[1]) / 100, (ey[0] - O[0]) / 100, (ey[1] - O[1]) / 100, O[0], O[1]].map((v) => +v.toFixed(4));
  // its last line names the work, not a way through it: the site plan offers those (the UX review: the sign's "Scroll
  // to build" competed with the plan's three choices)
  out.push({ node: (
    <g transform={'matrix(' + m.join(' ') + ')'} opacity={o}>
      <rect x="0" y="0" width="1800" height="190" fill={INK} />
      <text x="90" y="128" fontFamily={MONO} fontSize="96" letterSpacing="16" fill={rgb(EC.paper)}>COMING SOON</text>
      <text x="86" y="412" fontFamily={ECF.display} fontWeight={700} fontSize="196" fill={INK}>Pardon our <tspan fill={rgb(EC.accent)}>dust.</tspan></text>
      <text x="92" y="540" fontFamily={SANS} fontSize="68" fill={MUTE}>Five builds break ground on one harness.</text>
      <rect x="90" y="640" width="1620" height="5" fill={INK} />
      <text x="90" y="790" fontFamily={MONO} fontSize="96" letterSpacing="16" fill={INK}>NOW BUILDING</text>
    </g>
  ) });
  return out;
}

// ── Piles ────────────────────────────────────────────────────────────────
function pileState(T, C, i) {
  const start = C.Shoring + 0.25 + i * (3.4 / (PILES.length - 1));
  if (T < start) return null;
  let bot = lerp(14, 1.0, MOTION.enter(T, start, start + 0.45));
  for (let k = 0; k < 3; k++) bot -= ((1.0 - PILE_BOT) / 3) * MOTION.enter(T, start + 0.5 + k * 0.2, start + 0.66 + k * 0.2);
  return { bot, top: bot + PILE_LEN, o: MOTION.enter(T, start, start + 0.18), land: start + 1.06 };
}

// ── Zones ────────────────────────────────────────────────────────────────
function sandboxZone(c, T, C) {
  const S = C.Sandbox, out = [];
  if (T < S) return out;
  const PX = [-16.8, -13.5, -10.2, -6.9], PW = 2.8, Y0 = -4.6, Y1 = -1.8, PH = 3.4;
  const pool = [];
  [0, 2, 3].forEach((k) => {
    const g = MOTION.enter(T, S + 0.1 + k * 0.12, S + 0.5 + k * 0.12);
    if (g > 0) pool.push({ b: [PX[k], PX[k] + PW, Y0, Y1, FLOOR, FLOOR + PH], o: g });
  });
  const rf = MOTION.enter(T, S + 2.5, S + 2.9);
  if (rf > 0) pool.push({ b: [PX[1], PX[1] + PW, Y0, Y1, FLOOR + (1 - rf) * 1.4, FLOOR + PH + (1 - rf) * 1.4], o: rf });
  pool.sort((p, q) => D(c, q.b[0] + 1.4, q.b[2] + 1.4, -5) - D(c, p.b[0] + 1.4, p.b[2] + 1.4, -5));
  pool.forEach((p) => box(out, c, p.b, 1, { ghost: true, o: p.o }));

  const g1 = MOTION.enter(T, S + 0.22, S + 0.62), sol = MOTION.enter(T, S + 0.75, S + 1.05);
  const lift = MOTION.glide(T, S + 1.05, S + 1.45), mv = MOTION.glide(T, S + 1.35, S + 2.05), lower = MOTION.settle(T, S + 1.95, S + 2.4);
  const y0 = lerp(Y0, -8.0, mv), dz = 4.0 * lift * (1 - lower);
  const cb = [PX[1], PX[1] + PW, y0, y0 + PW, FLOOR + dz, FLOOR + PH + dz];
  const podD = D(c, PX[1] + 1.4, y0 + 1.4, FLOOR + 1.7);

  const GX = [-14.0, -10.2], GY = [-8.5, -4.8], GH = 4.2;
  const xm = (GX[0] + GX[1]) / 2, ym = (GY[0] + GY[1]) / 2;
  const posts = [[GX[0], GY[0]], [xm, GY[0]], [GX[1], GY[0]], [GX[1], ym], [GX[1], GY[1]], [xm, GY[1]], [GX[0], GY[1]], [GX[0], ym]];
  const far = [], near = [];
  posts.forEach(([x, y], k) => {
    const p = MOTION.settle(T, S + 2.3 + k * 0.05, S + 2.65 + k * 0.05);
    if (p <= 0) return;
    const it = [];
    box(it, c, [x - 0.1, x + 0.1, y - 0.1, y + 0.1, FLOOR, FLOOR + GH * Math.min(p, 1.06)], 0.45);
    (D(c, x, y, -4) > podD ? far : near).push(...it);
  });
  const rp = MOTION.glide(T, S + 2.6, S + 3.05);
  if (rp > 0) {
    const cr = [[GX[0], GY[0]], [GX[1], GY[0]], [GX[1], GY[1]], [GX[0], GY[1]], [GX[0], GY[0]]];
    [FLOOR + GH, FLOOR + GH * 0.5].forEach((z) => {
      for (let k = 0; k < 4; k++) {
        const ep = Math.max(0, Math.min(1, rp * 4 - k));
        if (ep <= 0) continue;
        const A = [cr[k][0], cr[k][1], z], B = [cr[k + 1][0], cr[k + 1][1], z], M = lerp3(A, B, 0.5);
        (D(c, M[0], M[1], M[2]) > podD ? far : near).push({ d: pl(c, [A, lerp3(A, B, ep)]), s: INK, w: 1.8 });
      }
    });
  }
  out.push(...far);
  if (sol < 1 && g1 > 0) box(out, c, cb, 1, { ghost: true, o: g1 * (1 - sol) });
  if (sol > 0) box(out, c, cb, 0.8, { o: sol });
  out.push(...near);
  return out;
}

function stateZone(c, T, C) {
  const S = C.State, out = [];
  for (let i = 0; i < 15; i++) {
    const start = S + 0.15 + i * 0.1;
    if (T < start) break;
    const p = MOTION.settle(T, start, start + 0.4), q = 1 - p;
    const jx = (hash(i * 7 + 1) - 0.5) * 1.8 * q, jy = (hash(i * 7 + 2) - 0.5) * 1.8 * q;
    const z0 = FLOOR + i * 0.27 + 3.4 * q;
    box(out, c, [-16.6 + jx, -10.6 + jx, 2.3 + jy, 7.9 + jy, z0, z0 + 0.24], i % 2 ? 0.88 : 1, { o: MOTION.enter(T, start, start + 0.1) });
  }
  return out;
}

function natsBucket(c, T, C) {
  const N = C.Nats, out = [];
  const h = MOTION.enter(T, N + 0.1, N + 0.6);
  if (h <= 0) return out;
  box(out, c, [-8.7, -3.3, 2.4, 7.6, FLOOR, FLOOR + 2.6 * h], 0.72);
  const lp = MOTION.settle(T, N + 0.5, N + 0.9);
  if (lp > 0) {
    const z0 = FLOOR + 2.6 + (1 - lp) * 2.6;
    box(out, c, [-8.9, -3.1, 2.2, 7.8, z0, z0 + 0.26], 0.96, { o: MOTION.enter(T, N + 0.5, N + 0.6) });
    const zt = z0 + 0.26, dv = MOTION.enter(T, N + 0.85, N + 1.2);
    if (dv > 0) out.push({ d: pl(c, [[-7.0, 2.2, zt], [-7.0, 7.8, zt]]) + pl(c, [[-5.0, 2.2, zt], [-5.0, 7.8, zt]]) + pl(c, [[-8.9, 5.0, zt], [-3.1, 5.0, zt]]), s: INK, w: 1, o: dv });
  }
  return out;
}

function vectorZone(c, T, C) {
  const V = C.Vector, out = [];
  if (T < V) return { out, tops: null };
  const fade = 1 - MOTION.enter(T, C.Store, C.Store + 0.5);
  const hit = MOTION.enter(T, V + 3.05, V + 3.4) * fade;
  const tops = RODS.map((r) => {
    const st = V + 0.15 + (r.i + r.j) * 0.075;
    const p = T < st ? 0 : MOTION.settle(T, st, st + 0.6);
    return { r, p, z: FLOOR + r.h * p, o: MOTION.enter(T, st, st + 0.15) };
  });
  tops.map((t, k) => ({ t, k, d: D(c, t.r.x + 0.35, t.r.y + 0.35, FLOOR + 1) })).sort((p, q) => q.d - p.d).forEach(({ t, k }) => {
    if (t.p <= 0) return;
    const isHit = HITS.indexOf(k) >= 0 && hit > 0;
    box(out, c, [t.r.x, t.r.x + 0.7, t.r.y, t.r.y + 0.7, FLOOR, t.z], [1, 0.8, 0.92][t.r.b], { o: t.o, top: isHit ? gray(lerp(236, 40, hit)) : null });
  });
  let ed = '';
  EDGES.forEach(([p0, p1], k) => {
    const st = V + 1.5 + k * 0.022, p = MOTION.enter(T, st, st + 0.3);
    if (p <= 0) return;
    const A = [RODS[p0].x + 0.35, RODS[p0].y + 0.35, tops[p0].z], B = [RODS[p1].x + 0.35, RODS[p1].y + 0.35, tops[p1].z];
    ed += pl(c, [A, lerp3(A, B, p)]);
  });
  if (ed) out.push({ d: ed, s: INK, w: 1.4, o: 0.8 });
  return { out, tops };
}

function storeZone(c, T, C) {
  const S = C.Store, out = [];
  if (T < S) return out;
  const blocks = [], bw = 6.4 / 3, bd = 5.8 / 3, bh = 0.8;
  [[3.0, 0.84], [10.4, 0.96]].forEach(([bx, tone]) => {
    for (let k = 0; k < 27; k++) {
      const course = Math.floor(k / 9), row = Math.floor((k % 9) / 3), col = k % 3;
      const st = S + 0.2 + k * 0.065;
      if (T < st) continue;
      const p = MOTION.settle(T, st, st + 0.28), dz = (1 - p) * 1.6;
      const x0 = bx + col * bw + 0.05, y1 = -2.2 - row * bd - 0.05, z0 = FLOOR + course * bh + dz;
      blocks.push({ course, b: [x0, x0 + bw - 0.1, y1 - bd + 0.1, y1, z0, z0 + bh], tone, o: MOTION.enter(T, st, st + 0.1) });
    }
  });
  blocks.sort((p, q) => p.course - q.course || D(c, q.b[0], q.b[2], q.b[4]) - D(c, p.b[0], p.b[2], p.b[4]));
  blocks.forEach((bl) => box(out, c, bl.b, bl.tone, { o: bl.o }));
  const sp = MOTION.settle(T, S + 2.2, S + 2.6);
  if (sp > 0) {
    const z0 = FLOOR + 3 * bh + (1 - sp) * 2.6;
    box(out, c, [2.9, 9.5, -8.1, -2.1, z0, z0 + 0.18], 0.62, { o: MOTION.enter(T, S + 2.2, S + 2.32) });
  }
  return out;
}

function hubZone(c, T, C) {
  const S = C.Composite, out = [];
  const hp = MOTION.enter(T, S + 0.1, S + 0.9);
  if (hp <= 0) return out;
  const top = lerp(FLOOR, 1.0, hp);
  const collars = [-5.8, -4.4, -3.0, -1.6].map((rest, k) => {
    const st = S + 0.95 + k * 0.22;
    if (T < st) return null;
    const p = MOTION.settle(T, st, st + 0.45);
    return { z: rest + (1 - p) * 5.5, o: MOTION.enter(T, st, st + 0.1) };
  }).filter(Boolean).sort((p, q) => p.z - q.z);
  let z = FLOOR;
  collars.forEach((cl) => {
    box(out, c, [-1.3, 1.3, -1.3, 1.3, z, Math.min(top, cl.z - 0.22)], 0.5);
    box(out, c, [-1.7, 1.7, -1.7, 1.7, cl.z - 0.22, cl.z + 0.22], 1, { o: cl.o });
    z = Math.max(z, cl.z + 0.22);
  });
  box(out, c, [-1.3, 1.3, -1.3, 1.3, z, top], 0.5);
  return out;
}

// ── Overlay text ─────────────────────────────────────────────────────────
function Callout({ c, T, L }) {
  const so = MOTION.enter(T, L.at, L.at + 0.45) * (L.until != null ? 1 - MOTION.enter(T, L.until, L.until + 0.35) : 1);
  const o = Math.max(so, L.fin != null ? MOTION.enter(T, L.fin, L.fin + 0.45) : 0) * (L.out != null ? 1 - MOTION.enter(T, L.out, L.out + 0.4) : 1);
  if (o <= 0 || (L.wide && TYPE.phone)) return null; // wide: a label for the frames with room beside the building
  const [ax, ay] = P(c, L.a[0], L.a[1], L.a[2]);
  const dir = L.dx < 0 ? -1 : 1;
  // a phone's frame: a floor's label breaks at its first ' · ' into two short lines on a shorter leader, and every
  // label keeps inside the visible scene (VIS), over the building's edge if it must; its halo keeps it readable there
  let t = L.t, sub = L.s, small = !!L.small, split = false, tight = false;
  if (VIS && L.one && TYPE.phone) { const k = t.indexOf(' · '); if (k > 0) { sub = t.slice(k + 3); t = t.slice(0, k); split = true; } small = true; tight = true; }
  const ex = ax + (tight ? Math.sign(L.dx) * 44 : L.dx) * o, ey = ay + L.dy * o, tx = ex + dir * (tight ? 18 : 26);
  const anchor = dir < 0 ? 'end' : 'start';
  const showSub = !!sub && (!L.one || split);
  const fs = tight ? 17 : small ? 19 : L.one ? 21 : 23, fs2 = tight ? 15 : small ? 17 : 19, est = Math.max(t.length * fs * 0.62, showSub ? sub.length * fs2 * 0.62 : 0);
  let x = tx + dir * 10;
  if (VIS) { const x0 = anchor === 'end' ? x - est : x, cl = Math.max(VIS[0] + 12, Math.min(x0, VIS[2] - 12 - est)); x = anchor === 'end' ? cl + est : cl; }
  const halo = { stroke: BG, strokeWidth: 6, paintOrder: 'stroke', strokeLinejoin: 'round' };
  return (
    <g opacity={o}>
      <path d={`M${f1(ax)} ${f1(ay)}L${f1(ex)} ${f1(ey)}L${f1(tx)} ${f1(ey)}`} stroke={INK} strokeWidth={1.2} fill="none" />
      <circle cx={ax} cy={ay} r={3.6} fill={INK} />
      <text x={x} y={ey + (tight ? 4 : 7)} textAnchor={anchor} fontFamily={MONO} fontSize={fs} fontWeight={500} fill={INK} {...halo}>{t}</text>
      {showSub && <text x={x} y={ey + (tight ? 22 : small ? 29 : 33)} textAnchor={anchor} fontFamily={MONO} fontSize={fs2} fill={MUTE} {...halo}>{sub}</text>}
    </g>
  );
}

function callouts(C) {
  const r = RODS[RIDX(4, 2)], F = C.Foundation + 0.4;
  return [
    { at: C.Protocol + 2.5, until: C.Sandbox + 0.3, a: [-15.5, 0, FLOOR], dx: -150, dy: 40, t: 'BackendProtocol', s: 'nine operations, async twins' },
    { at: C.Sandbox + 2.5, until: C.State, fin: F, out: C.Gate, a: [-12.1, -6.6, FLOOR + 3.4], dx: -220, dy: 60, t: 'TeamSandbox', s: '/  default · one per team' },
    { at: C.State + 1.9, until: C.Nats, fin: F + 0.1, out: C.Gate, a: [-13.6, 5.1, FLOOR + 4.05], dx: -260, dy: -40, t: 'StateBackend', s: 'default without a sandbox' },
    { at: C.Nats + 1.0, until: C.Vector, fin: F + 0.2, out: C.Gate, a: [-6, 5, FLOOR + 2.86], dx: -60, dy: -300, t: 'BoardBackend', s: '/board/ · the work schema' },
    { at: C.Nats + 2.5, until: C.Vector, fin: F + 0.3, out: C.Gate, a: [-6, 26, 0.3], dx: 40, dy: -20, t: 'the estate console', s: 'reads the board live', small: true },
    { at: C.Vector + 1.5, until: C.Store, fin: F + 0.4, out: C.Gate, a: [r.x + 0.35, r.y + 0.35, FLOOR + r.h], dx: 60, dy: -190, t: 'VectorBackend', s: '/knowledge/ · /library/' },
    { at: C.Store + 2.4, until: C.Composite, fin: F + 0.5, out: C.Gate, a: [9.8, -5.1, FLOOR + 2.58], dx: 170, dy: 70, t: 'StoreBackend', s: '/memories/ · /skills/learned/ · /policies/' },
    { at: C.Composite + 1.8, out: C.Gate, a: [0, 0, 1.0], dx: -30, dy: 290, t: 'HarnessBackend', s: 'extends CompositeBackend' },
    { at: C.Office + 1.2, out: C.Clean, a: [-PLATE.x, -PLATE.y, 1.5 * STORY + 0.4], dx: -120, dy: 0, t: 'One builder', s: 'capabilities in a fixed order', wide: true },
    ...FLOOR_LABELS.map((t, i) => ({ at: C.Office + 0.4 + i * 0.12, out: C.Clean, a: [PLATE.x, PLATE.y, i * STORY + (i === FLOORS.length - 1 ? 3.2 : 1.9)], dx: 110, dy: 0, t, one: true })),
  ];
}

// In-stage components use the design system's values × SX, so they read at its size on the 1920 stage.
const SX = 1.5;
const LOOKS = {
  ql: () => ({ base: rgb(QL.carbon), hover: rgb(QL.clay), fg: rgb(QL.bone), font: '500 ' + 13 * SX + 'px/' + 18 * SX + 'px ' + QFONT.sans, r: 12 }),
  es: () => ({ base: rgb(ES.ink), hover: rgb(ES.sea), fg: rgb(ES.ground), font: '500 ' + 13 * SX + 'px/' + 18 * SX + 'px ' + QFONT.sans, r: 8 }),
  ax: () => ({ base: rgb(AXT.p), hover: rgb(AXT.onpc), fg: '#ffffff', font: '500 ' + 13 * SX + 'px/' + 18 * SX + 'px ' + AXF, r: 999 }),
  ec: () => ({ base: rgb(EC.accent), hover: null, fg: '#ffffff', font: '500 ' + 13 * SX + 'px/' + 18 * SX + 'px ' + ECF.sans, r: 6 * SX }),
};
function EcIcon({ kind = 'out', hov, size = 12 * SX }) {
  const t = hov ? (kind === 'play' || kind === 'send' ? 'translate(' + size / 6 + 'px,0)' : kind === 'down' ? 'translate(0,' + size / 6 + 'px)' : 'translate(' + size / 6 + 'px,' + -size / 6 + 'px)') : 'none';
  const d = kind === 'play' ? 'M3 1.5L10.5 6L3 10.5Z' : kind === 'down' ? 'M6 1V11M2 7L6 11L10 7' : kind === 'send' ? 'M1.5 6H10.5M7 2.5L10.5 6L7 9.5' : 'M3 9L9 3M4 3H9V8';
  return <svg width={size} height={size} viewBox="0 0 12 12" style={{ flex: 'none', transition: 'transform 200ms ease-out', transform: t }}><path d={d} fill={kind === 'play' ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={kind === 'play' ? 0 : 1.5} strokeLinecap="round" strokeLinejoin="round" /></svg>;
}
const ecButton = (bg) => ({ all: 'unset', boxSizing: 'border-box', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'space-between', gap: 16 * SX, minHeight: 44 * SX, padding: '0 ' + 16 * SX + 'px', borderRadius: 6 * SX, background: bg || rgb(EC.accent), color: '#ffffff', font: '500 ' + 13 * SX + 'px/' + 18 * SX + 'px ' + ECF.sans, textAlign: 'left', textDecoration: 'none' });
function EcButton({ label, onClick, icon = 'out' }) {
  const [hov, setHov] = React.useState(false);
  return <button onClick={onClick} onMouseEnter={() => setHov(true)} onMouseLeave={() => setHov(false)} style={ecButton()}><span>{label}</span><EcIcon kind={icon} hov={hov} /></button>;
}
function EcLink({ label, href, onClick, back, same }) {
  const [hov, setHov] = React.useState(false);
  const st = { all: 'unset', boxSizing: 'border-box', cursor: 'pointer', alignSelf: 'flex-start', display: 'inline-flex', alignItems: 'center', gap: 8 * SX, minHeight: 44 * SX, color: back ? (hov ? rgb(EC.ink) : rgb(EC.muted)) : rgb(EC.accent), font: '400 ' + 12 * SX + 'px/' + 16 * SX + 'px ' + ECF.sans, textDecoration: !back && hov ? 'underline' : 'none', textUnderlineOffset: 3 * SX, borderRadius: 4 * SX };
  const inner = back ? <span>{label}</span> : [<span key="l">{label}</span>, <EcIcon key="i" hov={hov} />];
  return href ? <a href={href} target={same ? undefined : '_blank'} rel="noopener noreferrer" onMouseEnter={() => setHov(true)} onMouseLeave={() => setHov(false)} style={st}>{inner}</a>
    : <button onClick={onClick} onMouseEnter={() => setHov(true)} onMouseLeave={() => setHov(false)} style={st}>{inner}</button>;
}
function EcChip({ label, onClick }) {
  const [hov, setHov] = React.useState(false);
  return <button onClick={onClick} onMouseEnter={() => setHov(true)} onMouseLeave={() => setHov(false)} style={{ all: 'unset', boxSizing: 'border-box', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', minHeight: 36 * SX, padding: '0 ' + 12 * SX + 'px', borderRadius: 6 * SX, background: rgb(EC.soft), color: hov ? rgb(EC.accent) : rgb(EC.ink), font: '500 ' + 13 * SX + 'px/' + 18 * SX + 'px ' + ECF.sans }}>{label}</button>;
}
function LiveLink({ href, label, T, at, look, secondary, same }) {
  const [hov, setHov] = React.useState(false);
  const p = MOTION.enter(T, at, at + 0.5);
  if (p <= 0 || !href) return null;
  const anim = { opacity: p, transform: 'translateY(' + ((1 - p) * 16).toFixed(1) + 'px)', pointerEvents: 'auto' };
  const st = secondary
    ? { display: 'inline-flex', alignItems: 'center', gap: 8 * SX, minHeight: 44 * SX, color: rgb(EC.accent), font: '400 ' + 12 * SX + 'px/' + 16 * SX + 'px ' + ECF.sans, textDecoration: hov ? 'underline' : 'none', textUnderlineOffset: 3 * SX, borderRadius: 4 * SX }
    : { display: 'inline-flex', alignItems: 'center', justifyContent: 'space-between', gap: 16 * SX, minHeight: 44 * SX, padding: '0 ' + 16 * SX + 'px', boxSizing: 'border-box', borderRadius: look.r, background: hov && look.hover ? look.hover : look.base, color: look.fg, font: look.font, textDecoration: 'none', transition: 'background 200ms ease-out' };
  return <a href={href} target={same ? undefined : '_blank'} rel="noopener noreferrer" onMouseEnter={() => setHov(true)} onMouseLeave={() => setHov(false)} style={Object.assign(st, anim)}><span>{label}</span><EcIcon hov={hov} /></a>;
}
function LiveButton({ cta, T, kind }) {
  const look = (LOOKS[kind] || LOOKS.ec)(), p = MOTION.enter(T, cta.at, cta.at + 0.5);
  // data-hb-cta: the Ask palette docks into the free space under these buttons, at their opacity
  return (
    <div data-hb-cta="1" data-o={p.toFixed(3)} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 16 * SX, marginTop: 12 * SX, zoom: UIZ() === 1 ? undefined : UIZ() }}>
      <LiveLink href={cta.href} label={cta.label || 'Explore demo'} T={T} at={cta.at} look={look} />
    </div>
  );
}

function Cap({ at, k, title, sub, items, ql, ax, ec, es, cta, dock, dockAct }) {
  const { T } = useComposition();
  // data-hb-dock: the Ask palette takes this space, flat on the canvas, at its opacity
  const dockMark = dock && cta ? <div data-hb-dock="1" data-act={dockAct || ''} data-o={MOTION.enter(T, at + 0.2, at + 0.9).toFixed(3)} style={{ position: 'absolute', width: 0, height: 0 }}></div> : null;
  const kp = MOTION.enter(T, at, at + 0.4), sp = MOTION.enter(T, at + 0.35, at + 0.8);
  const ty0 = es
    ? ES_CAP
    : ec
    ? EC_CAP
    : ql
    ? { k: `500 20px ${QFONT.mono}`, kt: '2.5px', kc: rgb(QL.onVariant), h: `500 68px/1.05 ${QFONT.serif}`, ht: '0', hc: rgb(QL.carbon), b: `400 26px/1.5 ${QFONT.sans}`, bc: rgb(QL.onVariant),
        it: `500 22px ${QFONT.mono}`, is: `400 21px/1.5 ${QFONT.sans}`, mark: rgb(QL.clay), ia: rgb(QL.carbon), im: rgb(QL.onVariant) }
    : ax
    ? { k: `500 20px ${AXF}`, kt: '1.6px', kc: rgb(AXT.variant), h: `500 66px/1.08 ${AXF}`, ht: '-0.5px', hc: rgb(AXT.on), b: `400 26px/1.5 ${AXF}`, bc: rgb(AXT.variant),
        it: `500 22px ${AXF}`, is: `400 21px/1.45 ${AXF}`, mark: rgb(AXT.p), ia: rgb(AXT.on), im: rgb(AXT.variant) }
    : EC_CAP;
  // on a phone the eyebrow, the lede and the steps grow to a size read there, and the headline steps down to fit
  const ty = TYPE.phone ? Object.assign({}, ty0, { k: scaleFont(ty0.k, 1.1), h: scaleFont(ty0.h, 0.8), b: scaleFont(ty0.b, 1.06), it: scaleFont(ty0.it, 1.14), is: scaleFont(ty0.is, 1.2) }) : ty0;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {dockMark}
      <div style={{ font: ty.k, letterSpacing: ty.kt, textTransform: 'uppercase', color: ty.kc, opacity: kp, transform: `translateX(${(1 - kp) * -14}px)` }}>{k}</div>
      <div style={{ font: ty.h, letterSpacing: ty.ht, color: ty.hc, display: 'flex', flexWrap: 'wrap', columnGap: '0.24em' }}>
        {title.split(' ').map((w, i) => {
          const p = MOTION.enter(T, at + 0.1 + i * 0.07, at + 0.55 + i * 0.07);
          return <span key={i} style={{ display: 'inline-block', opacity: p, transform: `translateY(${(1 - p) * 30}px)`, fontStyle: w[0] === '_' ? 'italic' : 'normal' }}>{w[0] === '_' ? w.slice(1) : w}</span>;
        })}
      </div>
      {sub && <div style={{ font: ty.b, color: ty.bc, maxWidth: 560, textWrap: 'pretty', opacity: sp }}>{sub}</div>}
      {cta && <LiveButton cta={cta} T={T} kind={ql ? 'ql' : ax ? 'ax' : ec ? 'ec' : es ? 'es' : 'hb'} />}
      {items && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18, marginTop: 10 }}>
          {items.map((it, i) => {
            const p = MOTION.enter(T, it.at, it.at + 0.45), nx = items[i + 1];
            const active = T >= it.at && (!nx || T < nx.at);
            return (
              <div key={i} style={{ display: 'flex', gap: 16, alignItems: 'flex-start', opacity: p, transform: `translateX(${(1 - p) * -18}px)` }}>
                <div style={{ width: 11, height: 11, marginTop: 8, flex: 'none', border: `1.6px solid ${ty.mark}`, background: active ? ty.mark : 'transparent', borderRadius: ql ? 3 : ax ? 6 : 2 }}></div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <div style={{ font: ty.it, color: ty.hc }}>{it.t}</div>
                  <div style={{ font: ty.is, color: active ? ty.ia : ty.im, maxWidth: 520, textWrap: 'pretty' }}>{it.s}</div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
// The last finale: Leo's point of view (live-resume, Profile / Point of view), set to fit the column left of the map.
const POV = [
  ['02', 'AI lets me design before I build.', 'In too many sprints, a user story that still needed design was designed and built at the same time, just to make the deadline. Now I can explore the architecture, refine the design, and work through the user experience before committing to an implementation.'],
  ['03', 'Teams deserve the same freedom.', 'AI gives a team reach across domains, so it can work together instead of as isolated specialists. A developer can propose a model change, a data scientist an infrastructure change, and specialists strengthen the work. We learn from each other and own the whole result.'],
  ['04', 'Notice something. Ask a question.', 'Newton’s falling apple and Einstein’s thought experiments are my reminders of this: observe, question, experiment, refine.'],
  ['05', 'Algorithms start in plain words.', 'You don’t need a mathematics degree to recognize the problem or propose an approach. AI helps me turn the idea into something testable faster, and subject-matter experts challenge the assumptions and evaluate the results.'],
];
function PovCap({ at, width = null, maxH = null }) {
  const { T } = useComposition();
  const a = (d) => MOTION.enter(T, at + d, at + d + 0.5);
  const rise = (d) => ({ opacity: a(d), transform: 'translateY(' + ((1 - a(d)) * 10).toFixed(1) + 'px)' });
  // width, maxH: a tall screen's column. There it starts at the top, its words read larger (zoom), and when it is
  // longer than the room above the map it scrolls on its own, fading out at its lower edge
  const zoom = width ? (TYPE.phone ? 1.42 : 1.12) : 1;
  const edge = 'linear-gradient(to bottom, transparent 0, #000 14px, #000 calc(100% - 44px), transparent)';
  const col = width && maxH ? { maxHeight: maxH / zoom, overflowY: 'auto', overscrollBehavior: 'contain', pointerEvents: 'auto', padding: '12px 0 36px', boxSizing: 'border-box', WebkitMaskImage: edge, maskImage: edge, scrollbarWidth: 'none' } : {};
  return (
    <div data-hb-pov="1" style={Object.assign({ marginTop: width ? 0 : -52, width: width ? width / zoom : 600, zoom: zoom === 1 ? undefined : zoom, display: 'flex', flexDirection: 'column' }, col)}>
      <div data-hb-dock="1" data-act="estate" data-o={a(0.2).toFixed(3)} style={{ position: 'absolute', width: 0, height: 0 }}></div>
      <div style={Object.assign({ font: '500 16px/22px ' + ECF.label, letterSpacing: '0.06em', textTransform: 'uppercase', color: rgb(EC.muted) }, rise(0))}>Profile / Point of view</div>
      <div style={Object.assign({ marginTop: 12, font: '700 48px/1.04 ' + ECF.display, letterSpacing: '-0.02em', color: rgb(EC.ink) }, rise(0.08))}>Pains, patterns,<br />and a point of view.</div>
      <p style={Object.assign({ margin: '14px 0 0', font: '400 17px/25px ' + ECF.body, color: rgb(EC.ink), textWrap: 'pretty' }, rise(0.18))}>A traditional résumé shows what I did but not how I think. After fourteen years, I want to share the decisions, tradeoffs, and opinions behind my work, and where I think we can go next. Years of experience matter to me for the judgment they build.</p>
      <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column' }}>
        {POV.map(([n, t, b], i) => (
          <div key={n} style={Object.assign({ display: 'grid', gridTemplateColumns: '38px minmax(0, 1fr)', columnGap: 10, padding: '9px 0', borderTop: i ? '1px solid ' + rgb(EC.rule) : 'none' }, rise(0.32 + i * 0.12))}>
            <span style={{ font: '500 13px/27px ' + ECF.label, color: rgb(EC.muted) }}>{n}</span>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
              <div style={{ font: '700 23px/28px ' + ECF.display, letterSpacing: '-0.01em', color: rgb(EC.ink) }}>{t}</div>
              <p style={{ margin: 0, font: '400 15.5px/22px ' + ECF.body, color: rgb(EC.ink), textWrap: 'pretty' }}>{b}</p>
            </div>
          </div>
        ))}
      </div>
      <div style={Object.assign({ marginTop: 6, paddingTop: 16, borderTop: '1px solid ' + rgb(EC.rule), font: '400 25px/31px ' + ECF.body, color: rgb(EC.ink), textWrap: 'pretty' }, rise(0.32 + POV.length * 0.12 + 0.1))}>
        The five builds put that thinking to work: working products, and the <span style={{ fontStyle: 'italic', color: rgb(EC.accent) }}>decisions behind them.</span>
      </div>
    </div>
  );
}
// endIds: finales that close the visit (nothing left to build) — there the Ask palette replaces the caption
function captionItems(C, endIds) {
  const items = captionList(C);
  if (!endIds || !endIds.length) return items;
  return items.map((it) => {
    const p = it.text && it.text.props;
    return p && p.cta && endIds.indexOf(p.cta.act) >= 0 ? Object.assign({}, it, { text: React.cloneElement(it.text, { dock: true, dockAct: p.cta.act }) }) : it;
  });
}
function captionList(C) {
  const c = (at, until, k, title, sub, items, cta) => ({ at, until, text: <Cap at={at} k={k} title={title} sub={sub} items={items} cta={cta} /> });
  const ca = (at, until, k, title, sub, items, cta) => ({ at, until, text: <Cap ax at={at} k={k} title={title} sub={sub} items={items} cta={cta} /> });
  const cs = (at, until, k, title, sub, items, cta) => ({ at, until, text: <Cap es at={at} k={k} title={title} sub={sub} items={items} cta={cta} /> });
  const ce = (at, until, k, title, sub, items, cta) => ({ at, until, text: <Cap ec at={at} k={k} title={title} sub={sub} items={items} cta={cta} /> });
  const cq = (at, until, k, title, sub, items, cta) => ({ at, until, text: <Cap ql at={at} k={k} title={title} sub={sub} items={items} cta={cta} /> });
  const G = C.Gate, M = C.Middleware, Tl = C.Tools, K = C.Knowledge, Pf = C.Profile, A = C.Agents, Cm = C.Comms;
  return [
    c(1.5, C.Shoring - 0.15, 'Harness · backend layer', 'Native first.', "Deep Agents' own backends carry most of the storage. The harness extends their composite and adds backends of its own: the sandbox, the board and vectors here, with tensors and Axis besides."),
    c(C.Shoring + 0.3, C.Excavate - 0.1, '01 · Shoring', 'Fence the dig.', 'Default-deny egress, a scoped Role, a quota. Only the harness’s own servers reach a sandbox.'),
    c(C.Excavate + 0.4, C.Protocol - 0.1, '01 · Bracing', 'Caps hold the walls.', 'CPU, memory and disk limits in the template. A sandbox that exceeds one is stopped, never grown.'),
    c(C.Protocol + 0.2, C.Sandbox - 0.1, '02 · BackendProtocol', 'One contract underneath.', 'Nine operations, each with an async twin. A sandbox adds a tenth: execute.'),
    c(C.Sandbox + 0.2, C.State - 0.1, '03 · TeamSandbox', 'Claimed from a warm pool.', 'The default mount: one sandbox a team’s agents share, per tenant, so what one fetches the others can read. A command cut off mid-run is never run twice.'),
    c(C.State + 0.2, C.Nats - 0.1, '04 · StateBackend', 'Layers of checkpoint.', 'Files in LangGraph state. Thread-scoped: gone when the thread is.'),
    c(C.Nats + 0.2, C.Vector - 0.1, '05 · BoardBackend', 'The board, as files.', 'Intents and changes in the work schema, read and written at /board/. The estate console reads them live.'),
    c(C.Vector + 0.2, C.Store - 0.1, '06 · VectorBackend', 'Found by meaning.', 'Passages embedded by Nemotron into pgvector: /knowledge/, which agents write, and /library/, which they only read.'),
    c(C.Store + 0.2, C.Composite - 0.1, '07 · StoreBackend', 'One row per file.', 'PostgresStore holds memory by scope, the skills an agent learns, and the operators’ read-only paths: /policies/, /skills/org/, /traces/.'),
    c(C.Composite + 0.2, C.Foundation - 0.1, '08 · HarnessBackend', 'One class ties it together.', 'Deep Agents’ CompositeBackend, extended: it checks every operation once (path, the mount’s rights, a 128 KiB write cap), then routes by path.'),
    c(C.Foundation + 0.2, G - 0.1, 'Foundation', 'One type, every backend.', 'Now the office goes up on top of it.'),
    c(G + 0.3, M - 0.1, '09 · Floor 1', 'Every entry is checked.', null, [
      { at: G + 0.9, t: 'Approvals', s: 'every tool call against the policy; a person is asked where it says ask' },
      { at: G + 1.8, t: 'Policy', s: 'the server’s Cedar policy, kept in the infra repo: the rules on the wall' },
      { at: G + 2.6, t: 'HarnessBackend', s: 'one class: the same core, the same checks' }]),
    c(M + 0.3, Tl - 0.1, '10 · Floor 2', 'Wrapped around every call.', null, [
      { at: M + 0.9, t: 'Middleware', s: 'Deep Agents’ and LangChain’s own classes, extended; the builder adds them to every agent' },
      { at: M + 2.2, t: 'Retry · routing · errors', s: 'read-only tools retry, mutating ones never; Switchyard picks the model, a failing endpoint is skipped' },
      { at: M + 2.9, t: 'HarnessBackend', s: 'routed once, through the same class' }]),
    c(Tl + 0.3, K - 0.1, '11 · Floor 3', 'Things to work with.', null, [
      { at: Tl + 0.9, t: 'Tools', s: 'MCP servers and the built-ins, each with an effect: read, edit, test, mutate, outward' },
      { at: Tl + 1.6, t: 'Sandbox execute', s: 'behind glass: code runs on the team’s sandbox pod, with no egress' },
      { at: Tl + 2.6, t: 'HarnessBackend', s: 'every file operation routes through the core' }]),
    c(K + 0.3, Pf - 0.1, '12 · Floor 4', 'What the team knows.', null, [
      { at: K + 0.9, t: 'Skills', s: 'playbooks loaded when needed; the ones it learns, kept at /skills/learned/' },
      { at: K + 1.6, t: 'Knowledge', s: 'searched by meaning across /knowledge/ and /library/' }]),
    c(Pf + 0.3, A - 0.1, '13 · Floor 5', 'The fit-out and the brief.', null, [
      { at: Pf + 0.9, t: 'Agent record', s: 'versioned: its model or route, tools, skills, members and memory' },
      { at: Pf + 1.8, t: 'System message', s: 'persona and role, the brief every agent reads first' }]),
    c(A + 0.3, Cm - 0.1, '14 · Floor 6', 'Room for the teams.', null, [
      { at: A + 0.9, t: 'Desks', s: 'members, run as async subagents; no team class' },
      { at: A + 2.2, t: 'Leader stations', s: 'one per team, on the plan route' }]),
    c(Cm + 0.3, C.Office - 0.1, '15 · Roof', 'Open to the world.', null, [
      { at: Cm + 0.9, t: 'Agent Protocol server', s: 'threads, runs, one stream per run' },
      { at: Cm + 1.5, t: 'A2A server', s: 'one card; every agent a skill, tagged by tenant' },
      { at: Cm + 2.0, t: 'Event streaming', s: 'every step, live, up the riser' }]),
    c(C.Office + 0.3, C.Clean - 0.1, 'Harness', 'The agent office.', 'Backends below, agents above, one harness through every floor.'),
    c(C.Clean + 0.3, C.Land - 0.1, '16 · Test', 'Clear the site.', null, [
      { at: C.Clean + 0.4, t: 'Unit tests', s: 'every mount\'s policy holds through the composite' },
      { at: C.Clean + 1.4, t: 'Contract tests', s: 'every response validates against openapi.json' }]),
    c(C.Land + 0.3, C.Facade - 0.1, '17 · Evaluate', 'Make it a place.', null, [
      { at: C.Land + 0.4, t: 'Traces', s: 'every run’s, kept; the harness reads them, never writes them' },
      { at: C.Land + 1.6, t: 'Tuning loop', s: 'failures become issues, and fixes draft pull requests with a test; a person merges' },
      { at: C.Land + 2.8, t: 'Fine-tuning playground', s: 'NeMo Gym, in a night window: curated sets from the lake, LoRA runs, adapters back to the lake' }]),
    c(C.Facade + 0.3, C.Trucks - 0.1, '18 · Harden', 'Glass goes on.', null, [
      { at: C.Facade + 0.4, t: 'Lost-reply checks', s: 'a command cut off mid-run is reported, never repeated' },
      { at: C.Facade + 2.6, t: 'Sweep', s: 'claims past their lifetime are released; none left behind' }]),
    c(C.Trucks + 0.3, C.MoveIn - 0.1, '19 · Deploy', 'The trucks arrive.', null, [
      { at: C.Trucks + 0.5, t: 'Flux rollout', s: 'CI builds the image, promote commits its digest, Flux applies it' },
      { at: C.Trucks + 2.0, t: 'One at a time', s: 'the server is recreated, with 35 seconds to finish' }]),
    c(C.MoveIn + 0.3, C.Open - 0.1, '20 · Production', 'The agents move in.', null, [
      { at: C.MoveIn + 0.4, t: 'Live traffic', s: 'real runs, through the policy, to their agents' },
      { at: C.MoveIn + 5.0, t: 'End to end', s: 'an approval asked and answered, on the SDK' }]),
    c(C.Open + 0.4, C.Recede - 0.1, 'Harness', 'Open for work.', 'Tested, evaluated and deployed: one harness through every floor.', null, { at: C.Open + 1.6, href: ACT_LINKS.harness.demo, label: ACT_LINKS.harness.label, act: 'harness' }),
    cq(C.Recede + 0.4, C.Piles - 0.1, '21 · Quantlay', 'A platform breaks ground.', 'quantlay.world and its iOS app: football forecasts, built on the same cluster as the harness.'),
    cq(C.Piles + 0.3, C.Dig - 0.1, '22 · quantlay-infra', 'Same fence, bigger dig.', null, [
      { at: C.Piles + 0.4, t: 'k3s-ha + Flux', s: 'the cluster, applied from Git' },
      { at: C.Piles + 2.4, t: 'BuildKit + ARC', s: 'CI lifts every image and commits its digest' }]),
    cq(C.Dig + 0.3, C.Scaffold - 0.1, '23 · Quantmodel', 'Down to the field.', null, [
      { at: C.Dig + 0.3, t: 'Source authority', s: 'canonical data, lineage and NFL contracts, by digest' },
      { at: C.Dig + 2.0, t: 'The field', s: 'one yard and one second stay physical units' },
      { at: C.Dig + 3.2, t: 'Twenty-two players', s: 'offense and defense on one joint ruler, h₂₂' }]),
    cq(C.Scaffold + 0.2, C.Towers - 0.1, '24 · The world', 'Build it, then predict.', null, [
      { at: C.Scaffold + 0.2, t: 'Build the world', s: 'the rulers h_O, h_D and the joint h₂₂' },
      { at: C.Scaffold + 1.6, t: 'Build its dynamics', s: 'VAMP finds the coherent flow ξ' },
      { at: C.Scaffold + 3.0, t: 'Propagate it', s: 'the simulator: 8,192 paths a game' },
      { at: C.Scaffold + 4.4, t: 'Predict from it', s: 'calibration enters once, at the end' }]),
    cq(C.Towers + 0.2, C.Desk - 0.1, '25 · The bus', 'A seat for every path.', null, [
      { at: C.Towers + 0.2, t: 'Populations', s: '8,192 retained paths a game, 512 on show' },
      { at: C.Towers + 1.2, t: 'Live conditions', s: 'the ESPN scoreboard and Open-Meteo kickoff weather' }]),
    cq(C.Desk + 0.2, C.Wired - 0.1, '26 · The Desk', 'Ask Quantlay.', null, [
      { at: C.Desk + 0.3, t: 'quantlay-agent', s: 'reads tensors through a read-only bus view' },
      { at: C.Desk + 1.2, t: 'quantlay.world', s: 'the week, the games, what if, what happened' },
      { at: C.Desk + 2.6, t: 'Law gate', s: 'registered knobs only, never a price or odds' }]),
    cq(C.Wired + 0.2, C.Strike - 0.1, '27 · Wired', 'Plugged into the harness.', null, [
      { at: C.Wired + 0.3, t: 'Model gateway', s: 'Ask Quantlay runs through agent-harness' },
      { at: C.Wired + 1.5, t: 'Research team', s: "the harness's football team, streamed step by step" }]),
    cq(C.Strike + 0.3, C.Bowl - 0.1, '28 · Test', 'Strike the scaffold.', null, [
      { at: C.Strike + 0.4, t: 'Test gate', s: 'ci/test_gate.py, against the known-failing list' },
      { at: C.Strike + 1.6, t: 'Visual goldens', s: '40 deterministic baselines, dark and light' }]),
    cq(C.Bowl + 0.3, C.Lot - 0.1, '29 · Attest', 'Seats for the week.', null, [
      { at: C.Bowl + 0.4, t: 'Publish the week', s: '16 games, 8,192 retained paths each' },
      { at: C.Bowl + 2.6, t: 'Receipts', s: 'every population digest-pinned and attested' }]),
    cq(C.Lot + 0.3, C.Gates - 0.1, '30 · Promote', 'Open the lot.', null, [
      { at: C.Lot + 0.4, t: 'Lab', s: 'CI commits the image digest to overlays/lab' },
      { at: C.Lot + 2.4, t: 'Prod', s: 'the same digest, merged to main, applied by Flux' }]),
    cq(C.Gates + 0.3, C.Kickoff - 0.1, '31 · Production', 'Doors open.', null, [
      { at: C.Gates + 0.4, t: 'quantlay.world', s: 'served from the cluster, with a rollback ready' },
      { at: C.Gates + 2.2, t: 'Readers', s: 'the week, the games, what if, what happened' }]),
    cq(C.Kickoff + 0.4, C.Campus - 0.1, 'Quantlay', 'Kickoff.', 'Built on the harness. Live on quantlay.world and in the iOS app.', null, { at: C.Kickoff + 1.6, href: ACT_LINKS.quantlay.demo, act: 'quantlay' }),
    ca(C.Campus + 0.6, C.Rows - 0.1, 'Axis Learning', 'A guide arrives each week.', 'She answers it on the web or in the iOS app. A grown-up reviews it, and the feedback comes back live.'),
    ca(C.Rows + 0.3, C.Explore - 0.1, '32 · Accounts', 'One household per row.', null, [
      { at: C.Rows + 0.4, t: 'Row-level security', s: 'households in Postgres, kept apart' },
      { at: C.Rows + 2.4, t: 'Auth0 and pairing', s: 'grown-ups sign in; her devices pair with a code' }]),
    ca(C.Explore + 0.2, C.Build - 0.1, '33 · Explore · K–5', 'A clear next step.', null, [
      { at: C.Explore + 0.3, t: 'Playful', s: 'a big next step and friendly shapes' },
      { at: C.Explore + 1.5, t: 'Short sessions', s: 'bouncy springs, drifting shapes' }]),
    ca(C.Build + 0.2, C.Focus - 0.1, '34 · Build · 6–8', 'More choice.', null, [
      { at: C.Build + 0.3, t: 'Balanced', s: 'subject choices, the week at a glance' },
      { at: C.Build + 2.2, t: 'Gentle prompts', s: 'make a connection before you check' }]),
    ca(C.Focus + 0.2, C.Week - 0.1, '35 · Focus · 9–12', 'Calm priorities.', null, [
      { at: C.Focus + 0.3, t: 'Quiet surfaces', s: 'priorities and recall' },
      { at: C.Focus + 1.2, t: 'Independent', s: 'answer on your own first, then check' }]),
    ca(C.Week + 0.2, C.Guides - 0.1, '36 · The week', 'What’s left, at a glance.', null, [
      { at: C.Week + 0.3, t: 'Due days', s: 'soonest due first; late ones say so' },
      { at: C.Week + 1.7, t: 'Feedback', s: 'what came back, live over NATS JetStream' }]),
    ca(C.Guides + 0.2, C.Garden - 0.1, '37 · Guides', 'Made from photos.', null, [
      { at: C.Guides + 0.3, t: 'Add from photos', s: 'a worksheet, a graded test, a spelling list' },
      { at: C.Guides + 1.05, t: 'The guide writer', s: 'Nemotron 3 Nano Omni writes the week' },
      { at: C.Guides + 1.8, t: 'Typed readout', s: 'the harness reads her answers three ways' }]),
    ca(C.Garden + 0.2, C.Finish - 0.1, '38 · Progress', 'Watch it grow.', null, [
      { at: C.Garden + 0.3, t: 'Sessions', s: 'done this week' },
      { at: C.Garden + 1.6, t: 'The streak', s: 'one stone for every study day' }]),
    ca(C.Finish + 0.3, C.Arrive - 0.1, '39 · Make it mine', 'The Axis palette.', null, [
      { at: C.Finish + 0.4, t: 'Indigo', s: 'for action' },
      { at: C.Finish + 1.2, t: 'Teal and coral', s: 'for learning moments' }]),
    ca(C.Arrive + 0.3, C.Review - 0.1, '40 · Production', 'axis-learning.app', null, [
      { at: C.Arrive + 0.4, t: 'Lab to prod', s: 'a merge to main deploys through quantlay-infra' },
      { at: C.Arrive + 2.9, t: 'Every style', s: 'Explore, Build and Focus, each to its own door' }]),
    ca(C.Review + 0.4, C.Lookout - 0.1, 'Axis Learning', 'Let’s grow.', 'Reviewed, stickered and back to her, live. Built on the harness.', null, { at: C.Review + 1.6, href: ACT_LINKS.axis.demo, act: 'axis' }),
    ce(C.Lookout + 1.2, C.Claims - 0.1, 'MyLiveResi.app', 'Is any of this _real?', 'A résumé a recruiter can use: open a project, try it, then ask an agent how it was built.'),
    ce(C.Claims + 0.2, C.Stack - 0.1, '41 · Claims', 'Every claim carries its evidence.', null, [
      { at: C.Claims + 0.3, t: 'Evidence IDs', s: 'a crawled page, a commit, an uploaded file, a timestamp' },
      { at: C.Claims + 1.8, t: 'The gate', s: 'no source, no claim; nothing public until the owner approves' }]),
    ce(C.Stack + 0.2, C.Evidence - 0.1, '42 · Selected work', 'The harness _first.', null, [
      { at: C.Stack + 0.35, t: '/harness', s: 'the drawing set, exploded by scroll' },
      { at: C.Stack + 1.65, t: '/quantlay', s: 'its Desk and the models behind the readings' },
      { at: C.Stack + 2.95, t: '/axis-learning', s: 'a week of guides, reviewed live' }]),
    ce(C.Evidence + 0.2, C.Facets - 0.1, '43 · Proof', 'Each one opens the _real thing.', null, [
      { at: C.Evidence + 0.3, t: 'Live stages', s: 'the running product, embedded in the page' },
      { at: C.Evidence + 1.9, t: 'Dated captures', s: 'for visitors a live view can’t reach' }]),
    ce(C.Facets + 0.2, C.Ask - 0.1, '44 · Depth', 'Four facets, _no score.', null, [
      { at: C.Facets + 0.6, t: 'Runs', s: 'does it run, and who runs the ground under it?' },
      { at: C.Facets + 1.1, t: 'Endures', s: 'has it been kept alive?' },
      { at: C.Facets + 1.6, t: 'Reasoned', s: 'can they say why, and catch what is wrong?' },
      { at: C.Facets + 2.1, t: 'Confirmed', s: 'who was there?' }]),
    ce(C.Ask + 0.2, C.Cobalt - 0.1, '45 · Ask', 'Ask how it was _built.', null, [
      { at: C.Ask + 0.3, t: 'Through the harness', s: 'Ask calls the model gateway: Nemotron 3 Nano Omni' },
      { at: C.Ask + 1.6, t: 'Grounded', s: 'approved claims only; “I don’t know, ask Leo.”' }]),
    ce(C.Cobalt + 0.3, C.Recruiters - 0.1, '46 · Editorial Cobalt', 'Paper, ink, _cobalt.', null, [
      { at: C.Cobalt + 0.4, t: 'DM Serif Display', s: 'for the voice' },
      { at: C.Cobalt + 1.4, t: 'DM Sans and DM Mono', s: 'for the work and its evidence' }]),
    ce(C.Recruiters + 0.3, C.Hired - 0.1, '47 · Production', 'A recruiter _asks.', null, [
      { at: C.Recruiters + 0.4, t: 'Namespace personal', s: 'Flux applies every push to main' },
      { at: C.Recruiters + 2.6, t: 'Nothing kept', s: 'no database; nothing about visitors is stored' }]),
    ce(C.Hired + 0.4, C.Estate - 0.1, 'MyLiveResi.app · Coming soon', 'This page is the _first.', 'Live résumés built from your real work, with an agent that only says what it can cite.', null, { at: C.Hired + 1.6, href: ACT_LINKS.resi.demo, act: 'resi' }),
    cs(C.Estate + 2.4, C.Trench - 0.1, 'Estate console', 'The ground under _everything.', 'The platform engineer’s view of the estate, built like a utility.'),
    cs(C.Trench + 1.4, C.Switch - 0.1, '48 · Sources', 'Reads from your _tools.', null, [
      { at: C.Trench + 1.6, t: 'Flux', s: 'what is applied, from Git' },
      { at: C.Trench + 2.6, t: 'k3s', s: 'what is actually running' },
      { at: C.Trench + 3.6, t: 'GitHub', s: 'what changed, and who changed it' }]),
    cs(C.Switch + 1.2, C.Console - 0.1, '49 · Services', 'Twelve services, one _yard.', null, [
      { at: C.Switch + 1.4, t: 'Readings', s: 'throughput, p99, errors, saturation' },
      { at: C.Switch + 2.4, t: 'SLOs', s: 'every service against its target' }]),
    cs(C.Console + 0.2, C.Writes - 0.1, '50 · The view', 'One screen for the _estate.', null, [
      { at: C.Console + 0.4, t: 'Maps', s: 'the estate, orbits, agents, crews, the router' },
      { at: C.Console + 2.2, t: 'Panels', s: 'the service, the team, the agent, the model' }]),
    cs(C.Writes + 0.2, C.Map - 0.1, '51 · Writes', 'Only through pull _requests.', null, [
      { at: C.Writes + 0.4, t: 'Dry run', s: 'every action shows its effect first' },
      { at: C.Writes + 1.4, t: 'Change ticket', s: 'every write path opens PR #N' }]),
    cs(C.Map + 4.0, C.Map + 8.6, '52 · Production', 'The whole estate, on one _screen.', null, [
      { at: C.Map + 4.4, t: 'Readings', s: 'every site, from its own tools' },
      { at: C.Map + 6.2, t: 'Flows', s: 'every connection, drawn as motion' }]),
    { at: C.Map + 8.8, until: undefined, text: <PovCap at={C.Map + 8.8} /> },
  ];
}

// ── The agent office: floors stacked onto the foundation ────────────────
const PLATE = { x: 12, y: 7 }, STORY = 3.4, SLAB = 0.4;
const FLOORS = ['Gate', 'Middleware', 'Tools', 'Knowledge', 'Profile', 'Agents', 'Comms'];
const FLOOR_LABELS = ['Approvals · Policy', 'Middleware', 'Tools · Sandbox execute', 'Skills · Knowledge', 'Agent record · System message', 'Agents · Teams', 'Agent Protocol · A2A · Events'];
const ROOF_Z = (FLOORS.length - 1) * STORY + 0.6;

function planeMatrix(c, x0, y, ztop) {
  const O = P(c, x0, y, ztop), ex = P(c, x0 + 1, y, ztop), ey = P(c, x0, y, ztop - 1);
  return [(ex[0] - O[0]) / 100, (ex[1] - O[1]) / 100, (ey[0] - O[0]) / 100, (ey[1] - O[1]) / 100, O[0], O[1]].map((v) => +v.toFixed(4)).join(' ');
}

function officeFloor(c, T, i, S, zt, C) {
  const objs = [];
  const add = (x, y, z, it) => { if (it.length) objs.push({ d: D(c, x, y, z), items: it }); };
  const flat = (it, k = 0) => objs.push({ d: 1e9 - k, items: it });
  if (i === 0) { // permissions: turnstile gates; policies: boards on the back wall
    for (let k = 0; k < 6; k++) {
      const x = -8.75 + k * 3.5, y = -5.4, pp = MOTION.settle(T, S + 0.9 + k * 0.08, S + 1.25 + k * 0.08);
      if (pp <= 0) continue;
      const it = [];
      [x - 0.9, x + 0.9].forEach((px) => box(it, c, [px - 0.14, px + 0.14, y - 0.25, y + 0.25, zt, zt + 1.3 * Math.min(pp, 1.05)], 0.55));
      const bp = MOTION.glide(T, S + 1.4 + k * 0.08, S + 1.7 + k * 0.08);
      if (bp > 0) box(it, c, [x - 0.76, lerp(x - 0.76, x + 0.76, bp), y - 0.06, y + 0.06, zt + 0.85, zt + 0.97], 0.95);
      add(x, y, zt + 0.6, it);
    }
    [-8, -3.4, 3.4, 8].forEach((x, k) => {
      const p = MOTION.settle(T, S + 1.8 + k * 0.12, S + 2.2 + k * 0.12);
      if (p <= 0) return;
      const it = [], h = 2.3 * Math.min(p, 1.04), y0 = 5.2;
      box(it, c, [x - 1.7, x + 1.7, y0, y0 + 0.3, zt, zt + h], 0.92);
      let d = '';
      [0, 1, 2, 3, 4, 5].forEach((j) => {
        const lp = MOTION.enter(T, S + 2.2 + k * 0.12 + j * 0.06, S + 2.5 + k * 0.12 + j * 0.06);
        if (lp <= 0) return;
        const w = (j === 0 ? 1.6 : 2.7 - hash(k * 9 + j) * 1.1) * lp, z = zt + h - 0.4 - j * 0.3;
        d += pl(c, [[x - 1.35, y0 - 0.01, z], [x - 1.35 + w, y0 - 0.01, z]]);
      });
      if (d) it.push({ d, s: INK, w: 1.6, o: 0.75 });
      add(x, y0, zt + 1, it);
    });
  } else if (i === 1) { // middleware: a service loop around the core, with modules on it
    const lz = zt + 1.9, loop = [[-6, -4, lz], [6, -4, lz], [6, 4, lz], [-6, 4, lz], [-6, -4, lz]];
    const lp = MOTION.glide(T, S + 0.9, S + 2.0);
    if (lp > 0) {
      [[-6, -4], [6, -4], [6, 4], [-6, 4]].forEach(([x, y], k) => { if (lp * 4 >= k) { const it = []; box(it, c, [x - 0.12, x + 0.12, y - 0.12, y + 0.12, zt, lz], 0.6); add(x, y, zt + 1, it); } });
      for (let k = 0; k < 4; k++) {
        const ep = Math.max(0, Math.min(1, lp * 4 - k));
        if (ep <= 0) continue;
        const A = loop[k], B = loop[k + 1], M = lerp3(A, B, 0.5), it = [];
        tubeLine(it, c, [A, lerp3(A, B, ep)], 0.34, 0.88);
        add(M[0], M[1], lz, it);
      }
    }
    [[[-6, 0], [-1.3, 0]], [[6, 0], [1.3, 0]], [[0, -4], [0, -1.3]], [[0, 4], [0, 1.3]]].forEach(([a, b], k) => {
      const p = MOTION.glide(T, S + 1.9 + k * 0.06, S + 2.25 + k * 0.06);
      if (p <= 0) return;
      const A = [a[0], a[1], lz], B = lerp3(A, [b[0], b[1], lz], p), it = [];
      tubeLine(it, c, [A, B], 0.22, 0.88);
      add((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, lz, it);
    });
    [[-3, -4], [3, -4], [6, 0]].forEach(([x, y], k) => {
      const p = MOTION.settle(T, S + 2.2 + k * 0.15, S + 2.55 + k * 0.15);
      if (p <= 0) return;
      const hh = 0.7 * Math.min(p, 1.08), it = [];
      box(it, c, [x - hh, x + hh, y - hh, y + hh, lz - hh * 0.85, lz + hh * 0.85], 0.66);
      add(x, y, lz - 0.5, it);
    });
  } else if (i === 2) { // tools on benches; code interpreter behind glass
    [[-5.6, -3.9], [-1.6, 0.1]].forEach(([y0, y1], k) => {
      const p = MOTION.settle(T, S + 0.9 + k * 0.15, S + 1.35 + k * 0.15);
      if (p <= 0) return;
      const sx = -(1 - p) * 5, it = [];
      box(it, c, [-10.6 + sx, -3.4 + sx, y0, y1, zt, zt + 0.9], 0.8, { o: MOTION.enter(T, S + 0.9 + k * 0.15, S + 1.05 + k * 0.15) });
      add(-7 + sx, (y0 + y1) / 2, zt + 0.45, it);
      for (let j = 0; j < 7; j++) {
        const st = S + 1.3 + (k * 7 + j) * 0.045, tp = MOTION.settle(T, st, st + 0.3);
        if (tp <= 0) continue;
        const x = -10.1 + j * 0.95, h = 0.35 + hash(k * 17 + j) * 1.1, dz = (1 - tp) * 1.4, it2 = [];
        box(it2, c, [x, x + 0.5, y0 + 0.55, y0 + 1.15, zt + 0.9 + dz, zt + 0.9 + dz + h], j % 2 ? 0.6 : 0.95);
        add(x + 0.25, y0 + 0.85, zt + 0.9 + h / 2 + dz, it2);
      }
    });
    const gp = MOTION.glide(T, S + 1.6, S + 2.1);
    if (gp > 0) {
      const it = [], ip = MOTION.settle(T, S + 2.0, S + 2.4);
      if (ip > 0) {
        const z0 = zt + (1 - ip) * 2.2, yf = -2.41;
        box(it, c, [5.6, 8.0, -2.4, -0.2, z0, z0 + 1.4], 0.5);
        if (T > S + 2.4) {
          let d = '';
          [[0.3, 1.4], [0.55, 0.9], [0.8, 1.7]].forEach(([dl, w], j) => { const lp = MOTION.enter(T, S + 2.4 + j * 0.15, S + 2.7 + j * 0.15); if (lp > 0) d += pl(c, [[5.85, yf, z0 + 1.4 - dl], [5.85 + w * lp, yf, z0 + 1.4 - dl]]); });
          if (d) it.push({ d, s: '#f2f2f0', w: 2, o: 0.9 });
          if (Math.floor(T * 2.5) % 2 === 0) it.push({ d: poly(c, [[5.85, yf, z0 + 0.42], [6.15, yf, z0 + 0.42], [6.15, yf, z0 + 0.18], [5.85, yf, z0 + 0.18]]), f: '#f2f2f0' });
        }
      }
      box(it, c, [4.2, 9.4, -3.6, 1.6, zt, zt + 2.7], 1, { ghost: true, o: gp });
      add(6.8, -1, zt + 1.3, it);
    }
  } else if (i === 3) { // skills on shelves; RAG cabinet with a drawer pulled
    [[-5.4, -4.4], [-1.4, -0.4]].forEach(([y0, y1], k) => {
      const bp = MOTION.settle(T, S + 0.8 + k * 0.1, S + 1.1 + k * 0.1);
      if (bp <= 0) return;
      const it = []; box(it, c, [-10.9, -3.4, y0 - 0.1, y1 + 0.1, zt, zt + 0.22], 0.7); add(-7, (y0 + y1) / 2, zt, it);
      for (let j = 0; j < 18; j++) {
        const st = S + 1.0 + (k * 18 + j) * 0.028, p = MOTION.settle(T, st, st + 0.3);
        if (p <= 0) continue;
        const x = -10.75 + j * 0.4, h = 1.0 + hash(k * 31 + j) * 0.9, dz = (1 - p) * 1.6, it2 = [];
        box(it2, c, [x, x + 0.34, y0, y1, zt + 0.22 + dz, zt + 0.22 + dz + h], [0.75, 0.97, 0.86][j % 3]);
        add(x + 0.17, (y0 + y1) / 2, zt + 0.22 + h / 2 + dz, it2);
      }
    });
    const cp = MOTION.settle(T, S + 1.6, S + 2.0);
    if (cp > 0) {
      const it = [], h = 2.4 * Math.min(cp, 1.04), X0 = 4, X1 = 9.6, Y0 = -2.2, Y1 = 0.2;
      box(it, c, [X0, X1, Y0, Y1, zt, zt + h], 0.86);
      if (cp >= 0.99) {
        let d = '';
        for (let q = 1; q < 4; q++) d += pl(c, [[X0 + q * 1.4, Y0 - 0.01, zt], [X0 + q * 1.4, Y0 - 0.01, zt + h]]);
        for (let r = 1; r < 3; r++) d += pl(c, [[X0, Y0 - 0.01, zt + r * 0.8], [X1, Y0 - 0.01, zt + r * 0.8]]);
        it.push({ d, s: INK, w: 1 });
      }
      const dp = MOTION.glide(T, S + 2.2, S + 2.7);
      if (dp > 0) box(it, c, [X0 + 1.5, X0 + 2.7, Y0 - 2.0 * dp, Y0, zt + 0.9, zt + 1.5], 0.97);
      add(6.8, -1, zt + 1.2, it);
    }
  } else if (i === 4) { // harness profile: the blueprint draws on; system message: the brief on a board
    let d = '';
    [[-11, -6, -4, -0.5], [-11, 0.5, -4, 6], [4, -6, 11, -0.5], [4, 0.5, 11, 6], [-2.2, -2.2, 2.2, 2.2]].forEach(([x0, y0, x1, y1], k) => {
      const p = MOTION.glide(T, S + 0.9 + k * 0.18, S + 1.5 + k * 0.18), z = zt + 0.01;
      if (p > 0) d += pl(c, partial([[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z], [x0, y0, z]], p));
    });
    if (d) flat([{ d, s: INK, w: 1.4, dash: '7 5', o: 0.8 }]);
    const sp = MOTION.settle(T, S + 1.8, S + 2.3);
    if (sp > 0) {
      const it = [], x0 = -3.6, x1 = 3.6, y = -6.0, h = Math.min(sp, 1.04), zb = zt + 0.6 * h, ztop = zt + 2.7 * h;
      [x0 + 0.8, x1 - 0.8].forEach((px) => box(it, c, [px - 0.12, px + 0.12, y + 0.2, y + 0.44, zt, ztop - 0.2], 0.55));
      box(it, c, [x0, x1, y, y + 0.2, zb, ztop], 0.85);
      it.push({ d: poly(c, [[x0, y, ztop], [x1, y, ztop], [x1, y, zb], [x0, y, zb]]), f: '#f8f8f6', s: INK, w: 1.2 });
      if (sp >= 0.98) {
        const lw = [560, 480, 600, 300].map((w, j) => w * MOTION.enter(T, S + 2.3 + j * 0.12, S + 2.6 + j * 0.12));
        it.push({ node: (
          <g transform={`matrix(${planeMatrix(c, x0, y, ztop)})`}>
            <rect x="0" y="0" width="720" height="48" fill={INK} />
            <text x="28" y="34" fontFamily={MONO} fontSize="28" fontWeight="500" letterSpacing="5" fill="#f8f8f6">SYSTEM MESSAGE</text>
            {lw.map((w, j) => <rect key={j} x="28" y={84 + j * 32} width={w} height="11" fill={MUTE} />)}
          </g>
        ) });
      }
      add(0, -6, zt + 1.5, it);
    }
  } else if (i === 5) { // desks in pods wait for the teams; agents move in on opening day
    [[-7.2, -2.6], [7.2, -2.6], [0, 4.2]].forEach(([px, py], pi) => {
      [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([sx, sy], k) => {
        const idx = pi * 4 + k, st = S + 0.9 + idx * 0.05, p = MOTION.settle(T, st, st + 0.3);
        if (p <= 0) return;
        const cx = px + sx * 0.92, cy = py + sy * 0.6, ax = px + sx * 2.1, it = [];
        box(it, c, [cx - 0.85, cx + 0.85, cy - 0.55, cy + 0.55, zt, zt + 0.75 * Math.min(p, 1.06)], 0.97);
        add(cx, cy, zt + 0.4, it);
        const cp = MOTION.settle(T, S + 1.5 + idx * 0.05, S + 1.85 + idx * 0.05);
        if (cp > 0) { const it2 = []; box(it2, c, [ax - 0.3, ax + 0.3, cy - 0.3, cy + 0.3, zt, zt + 0.45 * Math.min(cp, 1.06)], 0.5); add(ax, cy, zt + 0.2, it2); }
        const ag = MOTION.settle(T, C.MoveIn + 2.8 + idx * 0.2, C.MoveIn + 3.2 + idx * 0.2);
        if (ag > 0) add(ax, cy - 0.05, zt + 0.7, [{ node: cloudAgent('d' + idx, P(c, ax, cy, zt + 0.45), c.s * c.lk * 1.3 * Math.min(ag, 1.1), Math.min(1, ag * 3), { sit: true, flip: sx > 0, T, seed: idx }) }]);
      });
      const sp = MOTION.settle(T, S + 2.2 + pi * 0.12, S + 2.55 + pi * 0.12);
      if (sp > 0) {
        const sy = py - 1.9, it = [];
        box(it, c, [px - 0.7, px + 0.7, sy - 0.35, sy + 0.35, zt, zt + 0.8 * Math.min(sp, 1.06)], 0.62);
        add(px, sy, zt + 0.4, it);
        const sv = MOTION.settle(T, C.MoveIn + 5.0 + pi * 0.15, C.MoveIn + 5.4 + pi * 0.15);
        if (sv > 0) add(px, sy - 0.85, zt + 0.7, [{ node: cloudAgent('s' + pi, P(c, px, sy - 0.85, zt), c.s * c.lk * 1.3 * Math.min(sv, 1.1), Math.min(1, sv * 3), { sup: true, wave: true, T, seed: 7 + pi }) }]);
      }
      const op = MOTION.glide(T, S + 2.7 + pi * 0.1, S + 3.2 + pi * 0.1);
      if (op > 0) {
        const x0 = px - 3.0, x1 = px + 3.0, y0 = py - 2.6, y1 = py + 1.4, z = zt + 0.01;
        flat([{ d: pl(c, partial([[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z], [x0, y0, z]], op)), s: INK, w: 1.4, dash: '7 5' }], pi + 1);
      }
    });
  } else { // roof: Agent Protocol server, two A2A masts
    const pp = MOTION.settle(T, S + 0.9, S + 1.3);
    if (pp > 0) {
      const it = [], h = 2.2 * Math.min(pp, 1.04);
      box(it, c, [-3, 3, -2, 2, zt, zt + h], 0.8);
      if (pp >= 0.99) { let d = ''; for (let q = 0; q < 5; q++) d += pl(c, [[-2.4 + q * 0.5, -2.01, zt + 0.5], [-2.4 + q * 0.5, -2.01, zt + 1.7]]); it.push({ d, s: INK, w: 1.2 }); }
      add(0, 0, zt + 1.1, it);
    }
    [[-8.5, 3.5], [8.5, -3.5]].forEach(([x, y], k) => {
      const mp = MOTION.glide(T, S + 1.5 + k * 0.15, S + 2.0 + k * 0.15);
      if (mp <= 0) return;
      const it = [];
      box(it, c, [x - 0.14, x + 0.14, y - 0.14, y + 0.14, zt, zt + 4.6 * mp], 0.5);
      const hp = MOTION.settle(T, S + 1.95 + k * 0.15, S + 2.3 + k * 0.15);
      if (hp > 0) {
        box(it, c, [x - 0.9 * hp, x + 0.9 * hp, y - 0.08, y + 0.08, zt + 3.8, zt + 3.95], 0.7);
        box(it, c, [x - 0.32, x + 0.32, y - 0.32, y + 0.32, zt + 4.6, zt + 4.6 + 0.6 * Math.min(hp, 1.05)], 0.97);
      }
      add(x, y, zt + 2.3, it);
    });
  }
  return objs;
}

const ONE_CLASS = [
  [[-5.25, -5.4, 1.0], [5.25, -5.4, 1.0], [-3.4, 5.2, 1.8], [3.4, 5.2, 1.8]],
  [],
  [[-7, -4.75, 1.3], [-7, -0.75, 1.3], [6.8, -1, 1.6]],
];
const RISERS = [{ x: -10.4, y: -5.6, run: [[-1.6, -5.6], [-1.6, -1.3]] }, { x: 10.4, y: 5.4, run: [[1.6, 5.4], [1.6, 1.3]] }];

function officeBuild(c, T, C) {
  const items = [];
  if (!(T > C.Gate)) return items;
  for (let i = 0; i < FLOORS.length; i++) {
    const S = C[FLOORS[i]];
    if (!(T > S)) break;
    const lp = MOTION.settle(T, S + 0.05, S + 0.75), lo = MOTION.enter(T, S + 0.05, S + 0.4);
    const roof = i === FLOORS.length - 1, th = roof ? 0.6 : SLAB;
    const z0 = i * STORY + (1 - lp) * 16, zt = z0 + th;
    box(items, c, [-PLATE.x, PLATE.x, -PLATE.y, PLATE.y, z0, zt], roof ? 0.88 : 0.97, { o: lo, ghost: lo < 0.6 });
    if (T < S + 0.7) continue;
    const objs = officeFloor(c, T, i, S, zt, C);
    const top = (i + 1) * STORY;
    if (!roof) {
      // the core, with a collar on the one-class floors
      const cp = MOTION.enter(T, S + 0.6, S + 1.2), ctop = lerp(zt, top, cp);
      if (cp > 0) {
        const it = [], cl = i <= 2 ? MOTION.settle(T, S + 1.0, S + 1.4) : 0;
        if (cl > 0) {
          const zc = zt + 1.5 + (1 - cl) * 3;
          box(it, c, [-1.3, 1.3, -1.3, 1.3, zt, Math.min(ctop, zc)], 0.5);
          box(it, c, [-1.7, 1.7, -1.7, 1.7, zc, zc + 0.4], 1, { o: MOTION.enter(T, S + 1.0, S + 1.1) });
          if (ctop > zc + 0.4) box(it, c, [-1.3, 1.3, -1.3, 1.3, zc + 0.4, ctop], 0.5);
        } else box(it, c, [-1.3, 1.3, -1.3, 1.3, zt, ctop], 0.5);
        objs.push({ d: D(c, 0, 0, zt + 1.5), items: it });
      }
      const kp = MOTION.settle(T, S + 2.7, S + 3.1);
      if (kp > 0) [[-11.6, -6.6], [11.6, -6.6], [11.6, 6.6], [-11.6, 6.6]].forEach(([x, y]) => {
        const it = []; box(it, c, [x - 0.22, x + 0.22, y - 0.22, y + 0.22, zt, lerp(zt, top, Math.min(kp, 1))], 0.62);
        objs.push({ d: D(c, x, y, zt + 1.5), items: it });
      });
      // cable risers climb to the next floor once it lands, then run along the ceiling to the core
      const nx = C[FLOORS[i + 1]];
      if (T > nx + 0.7) RISERS.forEach((r, ri) => {
        const up = MOTION.glide(T, nx + 0.7, nx + 1.3), run = MOTION.glide(T, nx + 1.2, nx + 1.8), it = [];
        let d = '';
        [-0.22, 0, 0.22].forEach((ox) => { d += pl(c, [[r.x + ox, r.y, zt], [r.x + ox, r.y, lerp(zt, top, up)]]); });
        it.push({ d, s: '#3a3a3a', w: 1.5 });
        if (run > 0) {
          const zc = top - 0.35;
          it.push({ d: pl(c, partial([[r.x, r.y, zc], [r.run[0][0], r.run[0][1], zc], [r.run[1][0], r.run[1][1], zc]], run)), s: '#3a3a3a', w: 2.2 });
        }
        if (up >= 1) for (let j = 0; j < 2; j++) {
          const u = ((T - nx) * 0.55 + j / 2 + ri * 0.25) % 1, q = P(c, r.x, r.y, lerp(zt, top, u));
          it.push({ d: circ(q[0], q[1], 2.6), f: INK, o: 0.7 * Math.min(1, (1 - u) / 0.2) });
        }
        objs.push({ d: D(c, r.x, r.y, zt + 1.7), items: it });
      });
    }
    objs.sort((a, b) => b.d - a.d).forEach((o) => items.push(...o.items));
    // one harness class: the same routes out of the core as the foundation
    (ONE_CLASS[i] || []).forEach((tg, k) => {
      const p = MOTION.glide(T, S + 2.6 + k * 0.1, S + 3.0 + k * 0.1);
      if (p <= 0) return;
      const A = [0, 0, zt + 1.7], B = lerp3(A, [tg[0], tg[1], zt + tg[2]], p);
      items.push({ d: pl(c, [A, B]), s: INK, w: 1.8 });
      if (p >= 1) { const q = P(c, B[0], B[1], B[2]); items.push({ d: circ(q[0], q[1], 3.4), f: INK }); }
    });
    if (!roof && T > C.Facade) items.push(...facade(c, T, C, i, zt, top));
    if (i === 0 && T > C.Facade) items.push(...entrance(c, T, C));
    if (roof && T > C.Facade) items.push(...roofSign(c, T, C, zt));
  }
  const rp = MOTION.glide(T, C.Comms + 2.0, C.Comms + 3.0);
  if (rp > 0) tubeLine(items, c, [[12.7, -7.7, 0], [12.7, -7.7, lerp(0, ROOF_Z, rp)]], 0.3, 0.86);
  return items;
}

// ── Next site: the stadium ────────────────────────────────────────────────
const STAD = { x: 4, y: -76, rx: 24, ry: 14.5, n: 3.2, z: -4.4, bot: -6, top: 1.2 };
function sup(t, ox = 0) {
  const ct = Math.cos(t), st = Math.sin(t), e = 2 / STAD.n;
  return [STAD.x + (STAD.rx + ox) * Math.sign(ct) * Math.pow(Math.abs(ct), e), STAD.y + (STAD.ry + ox) * Math.sign(st) * Math.pow(Math.abs(st), e)];
}
const SUPN = 64;
const SPILES = (() => { const N = 96, L = []; for (let k = 0; k < N; k++) { const ox = 0.25 + (k % 2) * 0.2, A = sup((k / N) * Math.PI * 2, ox), B = sup(((k + 1) / N) * Math.PI * 2, ox); L.push({ k, cx: (A[0] + B[0]) / 2, cy: (A[1] + B[1]) / 2, a: Math.atan2(B[1] - A[1], B[0] - A[0]), hl: Math.hypot(B[0] - A[0], B[1] - A[1]) / 2 + 0.03, alt: k % 2 }); } return L; })();
const RINGS = [0, 1, 2, 3].map((k) => ({ d: 2 + 3 * k, lifts: 2 * (k + 1) }));
const SCAF_M = 36, LIFT = 1.5;
const CRANE = { x: STAD.x + 39, y: STAD.y + 3, h: 30, jib: 36, cj: 10 };
const LIGHTS = [Math.PI / 4, (3 * Math.PI) / 4, (5 * Math.PI) / 4, (7 * Math.PI) / 4].map((t) => sup(t, 15));
const TIER = (k) => ({ x0: STAD.x - 15, x1: STAD.x + 15, y0: STAD.y + STAD.ry + 2 + 3 * k, y1: STAD.y + STAD.ry + 5 + 3 * k, z: 3 + 3 * k });
const SITE_LINK_B = [STAD.x, STAD.y + STAD.ry + 12.5, 15.4];
const planeMatrixYZ = (c, x, y0, ztop) => { const O = P(c, x, y0, ztop), ex = P(c, x, y0 + 1, ztop), ey = P(c, x, y0, ztop - 1); return [(ex[0] - O[0]) / 100, (ex[1] - O[1]) / 100, (ey[0] - O[0]) / 100, (ey[1] - O[1]) / 100, O[0], O[1]].map((v) => +v.toFixed(4)).join(' '); };
const OFF22 = [[-0.6, -2], [-0.6, -1], [-0.6, 0], [-0.6, 1], [-0.6, 2], [-0.6, 2.9], [-2.2, 0], [-3.5, 0.2], [-0.6, -4.4], [-0.6, 4.4], [-1.3, -3.4]];
const DEF22 = [[0.6, -1.5], [0.6, -0.5], [0.6, 0.5], [0.6, 1.5], [2.2, -2], [2.2, 0], [2.2, 2], [0.9, -4.4], [0.9, 4.4], [4.6, -2.2], [4.6, 2.2]];
const sgray = (v) => duo(v);

function spileState(T, C, k) {
  const st = C.Piles + 0.3 + k * (3.6 / 95);
  if (T < st) return null;
  let bot = lerp(14, 1.0, MOTION.enter(T, st, st + 0.4));
  for (let j = 0; j < 3; j++) bot -= ((1.0 - STAD.bot) / 3) * MOTION.enter(T, st + 0.45 + j * 0.18, st + 0.6 + j * 0.18);
  return { bot, top: bot + (STAD.top - STAD.bot), o: MOTION.enter(T, st, st + 0.15) };
}

function stadiumBelow(c, T, C, below) {
  if (!(T > C.Recede)) return;
  const e = lerp(0, STAD.z, MOTION.glide(T, C.Dig + 0.1, C.Dig + 2.0));
  const ring = []; for (let k = 0; k < SUPN; k++) { const p = sup((k / SUPN) * Math.PI * 2); ring.push([p[0], p[1], e]); }
  const pf = MOTION.enter(T, C.Bowl + 3.2, C.Bowl + 4.4);
  below.push({ d: poly(c, ring), f: pf > 0 ? rgb(mix(duo(198), QL.mutedBone, pf)) : gray(198), o: pf > 0 ? 1 : Math.min(1, Math.max(0, -e / 1.5)) });
  if (e < -0.01) {
    SPILES.map((p) => ({ p, d: D(c, p.cx, p.cy, -2) })).sort((a, b) => b.d - a.d).forEach(({ p }) => {
      const st = spileState(T, C, p.k);
      if (st && Math.max(e, st.bot) < 0) obox(below, c, p.cx, p.cy, p.a, p.hl, 0.225, Math.max(e, st.bot), 0, sgray(p.alt ? 182 : 200));
    });
  }
  const wp = MOTION.glide(T, C.Dig + 1.4, C.Dig + 2.3);
  if (wp > 0) { const pts = []; for (let k = 0; k <= SUPN; k++) { const p = sup((k / SUPN) * Math.PI * 2, -0.3); pts.push([p[0], p[1], -1.6]); } tubeLine(below, c, partial(pts, wp), 0.28, 0.88); }
  const fp = MOTION.enter(T, C.Dig + 2.0, C.Dig + 2.9);
  if (fp > 0) {
    const hx = 11 * fp, hy = 5 * fp, z0 = STAD.z, z1 = STAD.z + 0.3;
    const fc = MOTION.enter(T, C.Bowl + 3.2, C.Bowl + 4.4);
    box(below, c, [STAD.x - hx, STAD.x + hx, STAD.y - hy, STAD.y + hy, z0, z1], 0.92, fc > 0 ? { rgb: mix([226, 226, 224], QL.forest, fc) } : undefined);
    const lp = MOTION.enter(T, C.Dig + 2.8, C.Dig + 3.4);
    if (lp > 0) {
      box(below, c, [STAD.x - 11, STAD.x - 9, STAD.y - 5, STAD.y + 5, z1, z1 + 0.02], 0.72, { o: lp, rgb: fc > 0 ? mix([174, 174, 172], QL.clay, fc) : null });
      box(below, c, [STAD.x + 9, STAD.x + 11, STAD.y - 5, STAD.y + 5, z1, z1 + 0.02], 0.72, { o: lp, rgb: fc > 0 ? mix([174, 174, 172], QL.mineral, fc) : null });
      let d = '';
      for (let j = 0; j <= 9; j++) { const x = STAD.x - 9 + j * 2; d += pl(c, [[x, STAD.y - 5, z1 + 0.03], [x, lerp(STAD.y - 5, STAD.y + 5, lp), z1 + 0.03]]); }
      below.push({ d, s: '#fafaf8', w: 1.4, o: 0.9 });
    }
  }
  if (T > C.Dig + 3.2) {
    const zf = STAD.z + 0.33, LOS = STAD.x - 1, r = Math.max(2.5, 0.3 * c.s);
    const at = ([dx, dy]) => P(c, LOS + dx, STAD.y + dy, zf);
    const cp = MOTION.glide(T, C.Dig + 3.9, C.Dig + 4.4);
    if (cp > 0) {
      let d = '';
      OFF22.forEach((o, k) => {
        let best = 0, bd = 1e9;
        DEF22.forEach((q, j) => { const dd = Math.hypot(o[0] - q[0], o[1] - q[1]); if (dd < bd) { bd = dd; best = j; } });
        const A = at(o), B = at(DEF22[best]);
        d += `M${f1(A[0])} ${f1(A[1])}L${f1(lerp(A[0], B[0], cp))} ${f1(lerp(A[1], B[1], cp))}`;
      });
      below.push({ d, s: INK, w: 1, o: 0.45 });
    }
    OFF22.concat(DEF22).forEach((p, k) => {
      const st = C.Dig + 3.2 + k * 0.03, pp = MOTION.settle(T, st, st + 0.3);
      if (pp <= 0) return;
      const q = at(p), off = k < 11;
      const tc2 = MOTION.enter(T, C.Bowl + 3.6, C.Bowl + 4.4);
      below.push({ d: circ(q[0], q[1], r * c.lk * Math.min(pp, 1.15)), f: tc2 > 0 ? rgb(mix(off ? duo(30) : [250, 250, 248], off ? QL.clay : QL.bone, tc2)) : off ? INK : '#fafaf8', s: INK, w: 1.3 });
    });
  }
}

function stadiumAbove(c, T, C, hi, flats, over) {
  if (!(T > C.Recede)) return;
  const R = C.Recede;
  const go = MOTION.enter(T, R + 0.8, R + 2.0) * (1 - MOTION.enter(T, C.Strike + 0.8, C.Strike + 2.0));
  if (go > 0) {
    let d = ''; const G = 60;
    for (let k = -G; k <= G; k += 5) d += pl(c, [[STAD.x + k, STAD.y - G, 0], [STAD.x + k, STAD.y + G, 0]]) + pl(c, [[STAD.x - G, STAD.y + k, 0], [STAD.x + G, STAD.y + k, 0]]);
    flats.push({ d, s: INK, w: 1, o: 0.09 * go, mask: 'url(#hb-fogmask2)', clip: 'url(#hb-stadclip)' });
  }
  const sv = MOTION.glide(T, R + 1.4, R + 3.2), svo = 1 - MOTION.enter(T, C.Piles + 3.0, C.Piles + 4.0);
  if (sv > 0 && svo > 0) { const pts = []; for (let k = 0; k <= SUPN; k++) { const p = sup((k / SUPN) * Math.PI * 2, 0.45); pts.push([p[0], p[1], 0.02]); } flats.push({ d: pl(c, partial(pts, sv)), s: INK, w: 1.6, o: svo, dash: '10 7' }); }
  const dg = MOTION.glide(T, C.Dig + 0.2, C.Dig + 2.2);
  const dgs = dg * (1 - MOTION.glide(T, C.Strike + 0.2, C.Strike + 1.4));
  if (dgs > 0) [[STAD.x - 33, STAD.y - 10, 3.2, 1.6], [STAD.x - 30, STAD.y - 18, 2.2, 1.0], [STAD.x + 30, STAD.y - 17, 2.6, 1.2]].forEach(([x, y, r, h], k) => { const it = []; mound(it, c, x, y, r * (0.4 + 0.6 * dgs), h * dgs, k + 21); hi.push({ d: D(c, x, y, h / 2), items: it }); });
  SPILES.forEach((p) => {
    const st = spileState(T, C, p.k);
    if (!st || st.top <= 0) return;
    const top = lerp(st.top, 0.03, MOTION.glide(T, C.Strike + 1.0, C.Strike + 2.0));
    const it = []; obox(it, c, p.cx, p.cy, p.a, p.hl, 0.225, Math.max(0, st.bot), top, sgray(p.alt ? 176 : 194), st.o);
    hi.push({ d: D(c, p.cx, p.cy, st.top / 2), items: it });
  });
  if (T > C.Scaffold) {
    const cD = D(c, STAD.x, STAD.y, 4);
    RINGS.forEach((rg, ri) => {
      const so = 1 - MOTION.enter(T, C.Bowl + 0.6 + ri * 0.55, C.Bowl + 1.2 + ri * 0.55);
      if (so <= 0) return;
      const S2 = { f: ['', '', ''], n: ['', '', ''] };
      const seg = (A, B, kind) => { const far = D(c, (A[0] + B[0]) / 2, (A[1] + B[1]) / 2, (A[2] + B[2]) / 2) > cD; S2[far ? 'f' : 'n'][kind] += pl(c, [A, B]); };
      const sw = Array.from({ length: rg.lifts }, (_, l) => MOTION.glide(T, C.Scaffold + 0.2 + ri * 1.4 + l * 0.3, C.Scaffold + 0.8 + ri * 1.4 + l * 0.3));
      const pts = Array.from({ length: SCAF_M }, (_, j) => sup((j / SCAF_M) * Math.PI * 2, rg.d));
      for (let j = 0; j < SCAF_M; j++) {
        let top = 0;
        for (let l = 0; l < rg.lifts; l++) { const f = Math.max(0, Math.min(1, sw[l] * SCAF_M - j)); if (f <= 0) break; top = (l + f) * LIFT; if (f < 1) break; }
        if (top > 0.01) seg([pts[j][0], pts[j][1], 0], [pts[j][0], pts[j][1], top], 0);
      }
      for (let l = 0; l < rg.lifts; l++) {
        const n = sw[l] * SCAF_M, z = (l + 1) * LIFT;
        for (let j = 0; j + 1 <= n && j < SCAF_M; j++) {
          const A = [pts[j][0], pts[j][1], z], P2 = pts[(j + 1) % SCAF_M], B = [P2[0], P2[1], z];
          seg(A, lerp3(A, B, Math.min(1, n - j - 1 + 1e-9 > 0 ? Math.min(1, n - j - 1) : 0)), 1);
          if (j % 4 === 0 && j + 2 <= n) seg([pts[j][0], pts[j][1], z - LIFT], B, 2);
          if (ri > 0 && j % 2 === 0 && l < RINGS[ri - 1].lifts) { const o = sup((j / SCAF_M) * Math.PI * 2, RINGS[ri - 1].d); seg(A, [o[0], o[1], z], 1); }
        }
      }
      const mk = (a) => [{ d: a[0], s: INK, w: 1.2, o: so }, { d: a[1], s: INK, w: 0.9, o: 0.8 * so }, { d: a[2], s: INK, w: 0.8, o: 0.5 * so }].filter((x) => x.d);
      hi.push({ d: D(c, STAD.x, STAD.y + STAD.ry + 30, 0), items: mk(S2.f) });
      hi.push({ d: D(c, STAD.x, STAD.y - STAD.ry - 30, 0), items: mk(S2.n) });
    });
  }
  const mp = MOTION.enter(T, C.Piles + 0.4, C.Piles + 2.4) * (1 - MOTION.glide(T, C.Strike + 1.2, C.Strike + 2.6));
  const crO = 1 - MOTION.enter(T, C.Strike + 2.3, C.Strike + 2.9);
  let hook = null;
  if (mp > 0.01 && crO > 0) {
    const it = [], H = CRANE.h * mp, X = CRANE.x, Y = CRANE.y;
    box(it, c, [X - 0.7, X + 0.7, Y - 0.7, Y + 0.7, 0, H], 0.86);
    let zz = '';
    for (let z = 0; z + 1.4 <= H; z += 1.4) zz += pl(c, [[X - 0.7, Y - 0.71, z], [X + 0.7, Y - 0.71, z + 1.4]]) + pl(c, [[X + 0.71, Y - 0.7, z], [X + 0.71, Y + 0.7, z + 1.4]]);
    if (zz) it.push({ d: zz, s: INK, w: 0.8, o: 0.7 });
    const jp = MOTION.settle(T, C.Piles + 2.3, C.Piles + 2.9);
    if (jp > 0) {
      const idle = Math.PI + 0.22 * Math.sin((T - C.Piles) * 0.35);
      const tw = (k) => { const tc = TIER(k); return Math.atan2((tc.y0 + tc.y1) / 2 - Y, STAD.x - X); };
      const tStart = C.Towers + 0.2, aim = MOTION.glide(T, tStart - 0.6, tStart), back = MOTION.glide(T, C.Towers + 2.8, C.Towers + 3.4);
      const kf = Math.max(0, Math.min(3, (T - tStart) / 0.6)), k0 = Math.floor(kf), k1 = Math.min(3, k0 + 1);
      let ang = lerp(idle, lerp(tw(k0), tw(k1), MOTION.glide(kf - k0, 0.5, 1)), aim);
      ang = lerp(ang, idle, back);
      const jr = 1 - MOTION.glide(T, C.Strike + 0.2, C.Strike + 1.3), fx = Math.cos(ang), fy = Math.sin(ang), J = Math.max(0.5, CRANE.jib * Math.min(jp, 1.04) * jr), Z = H;
      obox(it, c, X + fx * (J / 2 - 0.7), Y + fy * (J / 2 - 0.7), ang, J / 2, 0.45, Z, Z + 0.9, sgray(210));
      obox(it, c, X - fx * (CRANE.cj / 2), Y - fy * (CRANE.cj / 2), ang, CRANE.cj / 2, 0.45, Z, Z + 0.9, sgray(210));
      obox(it, c, X - fx * (CRANE.cj - 1.2), Y - fy * (CRANE.cj - 1.2), ang, 1.1, 0.9, Z - 1.6, Z, sgray(120));
      box(it, c, [X - 0.35, X + 0.35, Y - 0.35, Y + 0.35, Z + 0.9, Z + 4.4], 0.8);
      obox(it, c, X + fx * 1.4, Y + fy * 1.4, ang, 0.8, 0.8, Z - 1.6, Z, sgray(225));
      it.push({ d: pl(c, [[X + fx * J, Y + fy * J, Z + 0.9], [X, Y, Z + 4.4], [X - fx * CRANE.cj, Y - fy * CRANE.cj, Z + 0.9]]), s: INK, w: 1.1 });
      const tc = TIER(k0), dzt = (1 - MOTION.settle(T, tStart + k0 * 0.6, tStart + k0 * 0.6 + 0.55)) * 8;
      const tr = Math.min(J - 0.6, lerp(lerp(22, Math.hypot(STAD.x - X, (tc.y0 + tc.y1) / 2 - Y), aim), 22, back));
      const hz = lerp(lerp(18, tc.z + dzt + 2.2, aim), 18, back);
      const TX = X + fx * tr, TY = Y + fy * tr;
      if (jr > 0.3) {
        it.push({ d: pl(c, [[TX, TY, Z], [TX, TY, Math.min(hz, Z - 0.5)]]), s: INK, w: 1.1 });
        box(it, c, [TX - 0.3, TX + 0.3, TY - 0.3, TY + 0.3, Math.min(hz, Z - 0.5) - 0.6, Math.min(hz, Z - 0.5)], 0.5);
        hook = { x: TX, y: TY, z: hz - 0.6 };
      }
    }
    it.forEach((x) => { x.o = (x.o == null ? 1 : x.o) * crO; });
    hi.push({ d: D(c, X, Y, 10), items: it });
  }
  for (let k = 0; k < 4; k++) {
    const st = C.Towers + 0.2 + k * 0.6, p = MOTION.settle(T, st, st + 0.55);
    if (p <= 0) continue;
    const tc = TIER(k), dz = (1 - p) * 8, it = [];
    const tfo = 1 - MOTION.enter(T, C.Bowl + 0.5 + k * 0.55, C.Bowl + 0.9 + k * 0.55);
    if (tfo <= 0) continue;
    box(it, c, [tc.x0, tc.x1, tc.y0, tc.y1, tc.z - 0.5 + dz, tc.z + dz], 0.94, { o: MOTION.enter(T, st, st + 0.12) * tfo });
    if (p > 0.95) { let d = ''; [0.33, 0.66].forEach((f) => { const y = lerp(tc.y0, tc.y1, f); d += pl(c, [[tc.x0 + 0.3, y, tc.z + 0.01], [tc.x1 - 0.3, y, tc.z + 0.01]]); }); it.push({ d, s: INK, w: 0.9, o: 0.6 }); }
    if (hook && dz > 0.05) { const my = (tc.y0 + tc.y1) / 2; it.push({ d: pl(c, [[hook.x, hook.y, hook.z], [tc.x0 + 1, my, tc.z + dz]]) + pl(c, [[hook.x, hook.y, hook.z], [tc.x1 - 1, my, tc.z + dz]]), s: INK, w: 0.9 }); }
    hi.push({ d: D(c, (tc.x0 + tc.x1) / 2, (tc.y0 + tc.y1) / 2, tc.z), items: it });
  }
  LIGHTS.forEach(([x, y], k) => {
    const p = MOTION.glide(T, C.Towers + 1.2 + k * 0.2, C.Towers + 2.2 + k * 0.2);
    if (p <= 0) return;
    const it = [];
    box(it, c, [x - 0.3, x + 0.3, y - 0.3, y + 0.3, 0, 24 * p], 0.8);
    const hp = MOTION.settle(T, C.Towers + 2.1 + k * 0.2, C.Towers + 2.5 + k * 0.2);
    if (hp > 0) {
      const ang = Math.atan2(STAD.y - y, STAD.x - x) + Math.PI / 2, hw = 1.8 * Math.min(hp, 1.05), fx = Math.cos(ang), fy = Math.sin(ang);
      obox(it, c, x, y, ang, hw, 0.3, 24, 25.8, sgray(222));
      let d = '';
      for (let r = 0; r < 2; r++) for (let q2 = 0; q2 < 4; q2++) { const u = -hw + 0.45 + (q2 * (2 * hw - 0.9)) / 3, pp = P(c, x + fx * u, y + fy * u, 24.45 + r * 0.9); d += circ(pp[0], pp[1], 2.2); }
      const on = MOTION.enter(T, C.Kickoff + 0.3 + k * 0.12, C.Kickoff + 0.8 + k * 0.12);
      it.push({ d, f: on > 0 ? rgb(mix([250, 250, 248], [255, 246, 214], on)) : '#fafaf8', s: INK, w: 0.8 });
      if (on > 0) { const q = P(c, x, y, 24.9); over.push(<circle key={'gl' + k} cx={q[0]} cy={q[1]} r={c.s * c.lk * 5.5} fill="url(#hb-glow)" opacity={on} />); }
    }
    hi.push({ d: D(c, x, y, 10), items: it });
  });
  const pb = MOTION.settle(T, C.Desk + 0.3, C.Desk + 0.8);
  if (pb > 0) {
    const tc = TIER(3), x0 = STAD.x - 7, x1 = STAD.x + 7, y0 = tc.y0 + 0.3, y1 = tc.y1, z0 = tc.z, h = 3.6 * Math.min(pb, 1.04), it = [];
    box(it, c, [x0, x1, y0, y1, z0, z0 + h], 0.55);
    const gl = MOTION.enter(T, C.Desk + 0.7, C.Desk + 1.1);
    if (gl > 0) {
      it.push({ d: poly(c, [[x0 + 0.4, y0 - 0.01, z0 + 0.5], [x1 - 0.4, y0 - 0.01, z0 + 0.5], [x1 - 0.4, y0 - 0.01, z0 + h - 0.4], [x0 + 0.4, y0 - 0.01, z0 + h - 0.4]]), f: gray(214), s: INK, w: 1, o: gl });
      let mul = '';
      for (let k = 1; k < 6; k++) { const x = lerp(x0 + 0.4, x1 - 0.4, k / 6); mul += pl(c, [[x, y0 - 0.02, z0 + 0.5], [x, y0 - 0.02, z0 + h - 0.4]]); }
      it.push({ d: mul, s: INK, w: 0.9, o: gl * 0.7 });
    }
    const ag = MOTION.settle(T, C.Desk + 2.6, C.Desk + 3.0);
    if (ag > 0) it.push({ node: cloudAgent('desk', P(c, STAD.x, y0 - 0.3, z0 + 0.6), c.s * c.lk * 2.3 * Math.min(ag, 1.1), Math.min(1, ag * 3), { wave: true, T, seed: 3 }) });
    hi.push({ d: D(c, STAD.x, (y0 + y1) / 2, z0 + 1), items: it });
  }
  const sbp = MOTION.glide(T, C.Desk + 1.2, C.Desk + 1.9);
  if (sbp > 0) {
    const X = STAD.x - STAD.rx - 17, y0 = STAD.y - 7, y1 = STAD.y + 7, zb = 7, zt = 14, it = [];
    [y0 + 2.5, y1 - 2.5].forEach((y) => box(it, c, [X - 0.65, X - 0.05, y - 0.3, y + 0.3, 0, lerp(0, zb, sbp)], 0.6));
    const fp = MOTION.settle(T, C.Desk + 1.8, C.Desk + 2.25);
    if (fp > 0) {
      const dz = (1 - fp) * 3;
      const fin = MOTION.enter(T, C.Bowl + 3.0, C.Bowl + 3.6);
      box(it, c, [X - 0.7, X, y0, y1, zb + dz, zt + dz], 0.34, fin > 0 ? { rgb: mix(duo(87), QL.carbon, fin) } : undefined);
      const tp = MOTION.enter(T, C.Desk + 2.2, C.Desk + 2.7), ko = MOTION.enter(T, C.Kickoff + 0.6, C.Kickoff + 1.0);
      const fg = rgb(mix([244, 244, 242], QL.bone, fin)), fg2 = rgb(mix([207, 207, 204], QL.mutedBone, fin));
      if (tp > 0) it.push({ node: (
        <g transform={`matrix(${planeMatrixYZ(c, X + 0.01, y0, zt + dz)})`} opacity={tp}>
          <g opacity={1 - ko}>
            <text x="700" y="330" textAnchor="middle" fontFamily={QFONT.serif} fontSize="250" fontWeight="500" fill={fg}>Quantlay</text>
            <rect x="140" y="400" width={1120 * tp} height="6" fill={fin > 0 ? rgb(QL.clay) : fg} opacity={fin > 0 ? 1 : 0.5} />
            <text x="700" y="540" textAnchor="middle" fontFamily={QFONT.mono} fontSize="62" fontWeight="500" letterSpacing="10" fill={fg2}>WEEK 1 · 16 GAMES · 8,192 PATHS</text>
          </g>
          {ko > 0 && (
            <g opacity={ko}>
              <text x="700" y="300" textAnchor="middle" fontFamily={QFONT.mono} fontSize="230" fontWeight="600" letterSpacing="30" fill={rgb(QL.bone)}>DEN · KC</text>
              <rect x="140" y="380" width="1120" height="6" fill={rgb(QL.clay)} />
              <text x="700" y="530" textAnchor="middle" fontFamily={QFONT.mono} fontSize="70" fontWeight="500" letterSpacing="14" fill={rgb(QL.paleMineral)}>KICKOFF · WEEK 1</text>
            </g>
          )}
        </g>
      ) });
    }
    hi.push({ d: D(c, X, STAD.y, 9), items: it });
  }
  const lk = MOTION.glide(T, C.Wired + 0.2, C.Wired + 1.5);
  if (lk > 0) {
    const A = [0, 0, ROOF_Z + 2.4], B = SITE_LINK_B, pts = [];
    for (let k = 0; k <= 40; k++) { const u = k / 40, p = lerp3(A, B, u); p[2] += 14 * Math.sin(Math.PI * u); pts.push(p); }
    over.push(<path key="lk" d={pl(c, partial(pts, lk))} stroke={INK} strokeWidth={1.8} strokeDasharray="8 6" fill="none" opacity={oldLinks(T, C)} />);
    if (lk >= 1) {
      const po = MOTION.enter(T, C.Wired + 1.5, C.Wired + 1.9);
      for (let j = 0; j < 4; j++) {
        const u = ((T - C.Wired - 1.5) * 0.35 + j / 4) % 1, pt = partial(pts, u).pop(), q = P(c, pt[0], pt[1], pt[2]);
        over.push(<path key={'lp' + j} d={circ(q[0], q[1], 5)} fill={INK} opacity={oldLinks(T, C) * po * Math.min(1, (1 - u) / 0.2, u / 0.08)} />);
      }
      const b = P(c, B[0], B[1], B[2]);
      over.push(<path key="lb" d={circ(b[0], b[1], 4)} fill={INK} opacity={oldLinks(T, C)} />);
    }
  }
}

// ── Stadium opening: the bowl, the lot, the readers ──────────────────────────
const BOWL_N = 48, FACADE_D = 14.2, FACADE_H = 12.8;
const BOWL = [0, 1, 2, 3].map((k) => ({ k, din: 2 + 3 * k, dout: 5 + 3 * k, z: 3 * (k + 1), zr: 3 * k, col: k < 2 ? QL.clay : QL.mineral }));
const CROWD_COLS = [QL.clay, QL.bone, QL.carbon, QL.mineral, QL.sunset, QL.paleMineral, QL.taupe, QL.olive];
const CAR_COLS = [QL.bone, QL.clay, QL.mineral, QL.olive, QL.sunset, QL.taupe, QL.paleMineral, QL.mutedBone, QL.scenario, QL.forest, QL.teal, QL.reference];
const LOT = { x0: 49, x1: 79, y0: -89, y1: -61, road: 47.5 };
const ROWS = [{ park: -65.5, aisle: -62 }, { park: -70.5, aisle: -74.5 }, { park: -78.5, aisle: -74.5 }, { park: -83.5, aisle: -87.5 }];
const STALL_X = (i) => 51.5 + i * 2.7;
const CARS = Array.from({ length: 20 }, (_, i) => { const row = i % 4, st = (Math.floor(i / 4) * 2 + (row % 2)) % 10; return { i, row, x: STALL_X(st), col: CAR_COLS[i % CAR_COLS.length] }; });
const GATE_E = [STAD.x + STAD.rx + FACADE_D + 0.6, STAD.y];
const GATE_N = [STAD.x, STAD.y + STAD.ry + FACADE_D + 0.6];
const STREES = [[-26, -58], [-26, -94], [-10, -102], [18, -102], [36, -100], [-30, -76], [40, -50], [-14, -46], [22, -46]];

function carPose(T, C, car) {
  const st = C.Lot + 0.4 + car.i * 0.2, rw = ROWS[car.row];
  if (T < st) return null;
  const pts = [[LOT.road, -24, 0], [LOT.road, rw.aisle, 0], [car.x, rw.aisle, 0], [car.x, rw.park, 0]];
  const u = MOTION.glide(T, st, st + 2.2), p = partial(pts, u).pop(), pv = partial(pts, Math.max(0, u - 0.015)).pop();
  const a = u > 0.002 ? Math.atan2(p[1] - pv[1], p[0] - pv[0]) : -Math.PI / 2;
  return { p, a, park: st + 2.2 };
}
function car(c, pose, col) {
  const out = [], { p, a } = pose, fx = Math.cos(a), fy = Math.sin(a);
  obox(out, c, p[0], p[1], a, 1.85, 0.85, 0.2, 0.95, col);
  obox(out, c, p[0] - fx * 0.25, p[1] - fy * 0.25, a, 1.0, 0.72, 0.95, 1.5, mix(col, QL.carbon, 0.45));
  return out;
}
function person(key, q, u, o, opt) {
  const { walk = false, ph = 0, col = QL.clay, flip = false, pack = null } = opt, sn = Math.sin(ph), by = walk ? -Math.abs(sn) * 0.05 : 0, a = walk ? sn * 0.14 : 0;
  const NS = { vectorEffect: 'non-scaling-stroke' };
  return (
    <g key={key} opacity={o} transform={`translate(${f1(q[0])} ${f1(q[1])}) scale(${flip ? -u : u} ${u})`}>
      {[[-0.07, a], [0.07, -a]].map(([x, d], k) => <path key={k} d={`M${x} ${-0.42 + by}L${x + d} -0.02`} stroke={INK} strokeWidth={1.5} strokeLinecap="round" {...NS} />)}
      {pack && <rect x={-0.27} y={-0.8 + by} width={0.16} height={0.34} rx={0.06} fill={rgb(pack)} stroke={INK} strokeWidth={1.1} {...NS} />}
      <rect x={-0.16} y={-0.84 + by} width={0.32} height={0.48} rx={0.14} fill={rgb(col)} stroke={INK} strokeWidth={1.2} {...NS} />
      <circle cx={0} cy={-1.0 + by} r={0.13} fill={rgb(QL.bone)} stroke={INK} strokeWidth={1.2} {...NS} />
    </g>
  );
}
function walk(T, st, pts, speed) {
  if (T < st) return null;
  const len = pts.slice(1).reduce((acc, q, i) => acc + dist3(pts[i], q), 0), u = Math.min(1, (T - st) / (len / speed));
  return { p: partial(pts, u).pop(), pv: partial(pts, Math.max(0, u - 0.02)).pop(), u, len, ph: (T - st) * 10 };
}

function bowlFinish(c, T, C, hi) {
  if (!(T > C.Bowl)) return;
  const B = C.Bowl, crowdOn = T > C.Gates;
  for (let j = 0; j < BOWL_N; j++) {
    const t0 = (j / BOWL_N) * Math.PI * 2, t1 = ((j + 1) / BOWL_N) * Math.PI * 2, it = [], aisle = j % 6 === 0;
    BOWL.forEach((r) => {
      const st = B + 0.2 + r.k * 0.55 + j * 0.012, p = MOTION.settle(T, st, st + 0.4);
      if (p <= 0) return;
      const dz = (1 - p) * 2.4, o = MOTION.enter(T, st, st + 0.12);
      const A0 = sup(t0, r.din), A1 = sup(t1, r.din), O0 = sup(t0, r.dout), O1 = sup(t1, r.dout);
      const ex = A1[0] - A0[0], ey = A1[1] - A0[1], m = Math.hypot(ex, ey) || 1, nIn = [-ey / m, ex / m, 0];
      if (faces(c, nIn)) it.push({ d: poly(c, [[A0[0], A0[1], r.zr + dz], [A1[0], A1[1], r.zr + dz], [A1[0], A1[1], r.z + dz], [A0[0], A0[1], r.z + dz]]), f: shadeRGB(nIn, QL.bone), s: INK, w: 0.8, o });
      it.push({ d: poly(c, [[A0[0], A0[1], r.z + dz], [A1[0], A1[1], r.z + dz], [O1[0], O1[1], r.z + dz], [O0[0], O0[1], r.z + dz]]), f: shadeRGB([0, 0, 1], aisle ? QL.mutedBone : r.col), s: 'rgba(36,37,36,0.55)', w: 0.8, o });
      if (p > 0.9 && !aisle) { const L0 = sup(t0, r.din + 1.5), L1 = sup(t1, r.din + 1.5); it.push({ d: pl(c, [[L0[0], L0[1], r.z + 0.01], [L1[0], L1[1], r.z + 0.01]]), s: 'rgba(36,37,36,0.3)', w: 0.8 }); }
      if (crowdOn && !aisle) {
        const cs = C.Gates + 0.4 + hash(r.k * 131 + j * 7) * 7.5;
        if (T > cs) {
          const rr = Math.max(1.3, 0.3 * c.s);
          let d = '';
          [0.25, 0.5, 0.75].forEach((f) => [r.din + 0.9, r.din + 2.1].forEach((dd) => { const pt = sup(lerp(t0, t1, f), dd), q = P(c, pt[0], pt[1], r.z + 0.25); d += circ(q[0], q[1], rr * c.lk); }));
          it.push({ d, f: rgb(CROWD_COLS[Math.floor(hash(r.k * 17 + j * 3) * CROWD_COLS.length)]), o: MOTION.enter(T, cs, cs + 0.4) });
        }
      }
    });
    const fs = B + 2.6 + j * 0.016, fp = MOTION.settle(T, fs, fs + 0.4);
    if (fp > 0) {
      const F0 = sup(t0, FACADE_D), F1 = sup(t1, FACADE_D), ex = F1[0] - F0[0], ey = F1[1] - F0[1], m = Math.hypot(ex, ey) || 1, nOut = [ey / m, -ex / m, 0];
      const h = FACADE_H * Math.min(fp, 1.03), o = MOTION.enter(T, fs, fs + 0.12), gate = j === 0 || j === BOWL_N - 1 || j === 11 || j === 12;
      if (faces(c, nOut)) {
        it.push({ d: poly(c, [[F0[0], F0[1], 0], [F1[0], F1[1], 0], [F1[0], F1[1], h], [F0[0], F0[1], h]]), f: shadeRGB(nOut, j % 3 === 0 ? QL.mutedBone : QL.bone), s: INK, w: 0.9, o });
        if (fp > 0.95) {
          it.push({ d: poly(c, [[F0[0], F0[1], h - 1.2], [F1[0], F1[1], h - 1.2], [F1[0], F1[1], h], [F0[0], F0[1], h]]), f: shadeRGB(nOut, QL.clay), s: INK, w: 0.9, o });
          if (gate) it.push({ d: poly(c, [[F0[0], F0[1], 0], [F1[0], F1[1], 0], [F1[0], F1[1], 4], [F0[0], F0[1], 4]]), f: rgb(QL.carbon), s: INK, w: 0.9, o });
        }
      }
      const G0 = sup(t0, FACADE_D - 0.4), G1 = sup(t1, FACADE_D - 0.4);
      it.push({ d: poly(c, [[G0[0], G0[1], h], [G1[0], G1[1], h], [F1[0], F1[1], h], [F0[0], F0[1], h]]), f: shadeRGB([0, 0, 1], QL.bone), s: INK, w: 0.8, o });
    }
    if (it.length) { const pm = sup((t0 + t1) / 2, 8); hi.push({ d: D(c, pm[0], pm[1], 1.5), items: it }); }
  }
}

function stadiumOpening(c, T, C, hi, flats, over) {
  if (!(T > C.Bowl)) return;
  bowlFinish(c, T, C, hi);
  const pz = MOTION.enter(T, C.Bowl + 3.4, C.Bowl + 4.4);
  if (pz > 0) {
    const outer = [], inner = [];
    for (let k = 0; k < SUPN; k++) { const t = (k / SUPN) * Math.PI * 2, a = sup(t, FACADE_D + 6 * pz), b = sup(-t, 0.5); outer.push([a[0], a[1], 0.01]); inner.push([b[0], b[1], 0.01]); }
    flats.push({ d: poly(c, outer) + poly(c, inner), f: rgb(QL.container), s: 'rgba(36,37,36,0.2)', w: 1, fr: 'evenodd', o: pz });
    const sk = FACADE_H / LIGHT[2], base = [];
    for (let k = 0; k < SUPN; k++) { const p = sup((-k / SUPN) * Math.PI * 2, FACADE_D); base.push([p[0], p[1], 0.02]); }
    [0.35, 0.7, 1].forEach((f) => { const ring = []; for (let k = 0; k < SUPN; k++) { const p = sup((k / SUPN) * Math.PI * 2, FACADE_D); ring.push([p[0] - LIGHT[0] * sk * f, p[1] - LIGHT[1] * sk * f, 0.02]); } flats.push({ d: poly(c, ring) + poly(c, base), f: '#242524', fr: 'evenodd', o: 0.035 * pz }); });
  }
  const lp = MOTION.enter(T, C.Lot + 0.0, C.Lot + 0.9);
  if (lp > 0) {
    const ry = lerp(-24, LOT.y0, lp);
    flats.push({ d: poly(c, [[LOT.road - 2, -23, 0.012], [LOT.road + 2, -23, 0.012], [LOT.road + 2, ry, 0.012], [LOT.road - 2, ry, 0.012]]), f: rgb(QL.deepMineral) });
    const lx = lerp(LOT.x0, LOT.x1, lp);
    flats.push({ d: poly(c, [[LOT.x0, LOT.y1, 0.012], [lx, LOT.y1, 0.012], [lx, LOT.y0, 0.012], [LOT.x0, LOT.y0, 0.012]]), f: rgb(QL.deepMineral), s: INK, w: 1 });
    const sl = MOTION.enter(T, C.Lot + 0.6, C.Lot + 1.4);
    if (sl > 0) {
      let d = '';
      [[-68, -63], [-73, -68], [-81, -76], [-86, -81]].forEach(([y0, y1]) => { for (let i = 0; i <= 10; i++) { const x = STALL_X(i) - 1.35; if (x < lx) d += pl(c, [[x, y0, 0.02], [x, y1, 0.02]]); } });
      d += pl(c, [[50.2, -68, 0.02], [Math.min(lx, 78.4), -68, 0.02]]) + pl(c, [[50.2, -81, 0.02], [Math.min(lx, 78.4), -81, 0.02]]);
      flats.push({ d, s: rgb(QL.bone), w: 1.4, o: sl * 0.85 });
    }
    [[50, -61.5], [78, -61.5], [50, -88.5], [78, -88.5], [64, -75]].forEach(([x, y], k) => {
      const p = MOTION.settle(T, C.Lot + 0.8 + k * 0.1, C.Lot + 1.2 + k * 0.1);
      if (p <= 0) return;
      const it = [], hgt = 6 * Math.min(p, 1.04);
      box(it, c, [x - 0.12, x + 0.12, y - 0.12, y + 0.12, 0, hgt], 1, { rgb: QL.context });
      box(it, c, [x - 0.7, x + 0.7, y - 0.25, y + 0.25, hgt, hgt + 0.25], 1, { rgb: QL.carbon });
      hi.push({ d: D(c, x, y, 2), items: it });
    });
  }
  STREES.forEach(([x, y], k) => {
    const p = MOTION.settle(T, C.Lot + 1.0 + k * 0.09, C.Lot + 1.45 + k * 0.09);
    if (p <= 0) return;
    const it = [], g = Math.min(p, 1.08);
    box(it, c, [x - 0.18, x + 0.18, y - 0.18, y + 0.18, 0, 1.3 * g], 1, { rgb: QL.taupe });
    mound(it, c, x, y, 1.6 * g, 3.1 * g, k + 41, 1, 1.0 * g, [QL.forest, QL.olive, QL.reference][k % 3]);
    hi.push({ d: D(c, x, y, 1.5), items: it });
  });
  CARS.forEach((cr) => { const pose = carPose(T, C, cr); if (pose) hi.push({ d: D(c, pose.p[0], pose.p[1], 0.8), items: car(c, pose, cr.col) }); });
  CARS.forEach((cr) => {
    const rw = ROWS[cr.row], n = 1 + (cr.i % 2);
    for (let k = 0; k < n; k++) {
      const jit = (hash(cr.i * 7 + k) - 0.5) * 3.2, st = C.Lot + 0.4 + cr.i * 0.2 + 2.5 + k * 0.35;
      const w = walk(T, st, [[cr.x + (k ? 1.3 : -1.3), rw.park, 0], [cr.x + (k ? 1.3 : -1.3), rw.aisle, 0], [LOT.road + 1.2, rw.aisle, 0], [GATE_E[0] + 1.8, GATE_E[1] + jit, 0], [GATE_E[0] - 0.4, GATE_E[1] + jit * 0.3, 0]], 3.4);
      if (!w) continue;
      const o = Math.min(1, (w.len * (1 - w.u)) / 0.9);
      if (o <= 0) continue;
      const q = P(c, w.p[0], w.p[1], w.p[2]), qv = P(c, w.pv[0], w.pv[1], w.pv[2]);
      hi.push({ d: D(c, w.p[0], w.p[1], 0.6), items: [{ node: person('u' + cr.i + k, q, c.s * c.lk * 1.5, o, { walk: w.u < 1, ph: w.ph, col: CROWD_COLS[(cr.i * 3 + k) % CROWD_COLS.length], flip: q[0] < qv[0] - 0.01 }) }] });
    }
  });
  [0, 1, 2].forEach((k) => {
    const w = walk(T, C.Lot + 0.6 + k * 0.5, [[-1.6 + k * 1.6, -12.4, 0], [-1.6 + k * 1.6, -20.5, 0], [GATE_N[0] - 1.4 + k * 1.4, GATE_N[1] + 1.6, 0], [GATE_N[0] - 1 + k, GATE_N[1] - 0.5, 0]], 3.8);
    if (!w) return;
    const o = Math.min(1, (w.len * (1 - w.u)) / 0.9);
    if (o <= 0) return;
    const q = P(c, w.p[0], w.p[1], w.p[2]), qv = P(c, w.pv[0], w.pv[1], w.pv[2]);
    hi.push({ d: D(c, w.p[0], w.p[1], 0.7), items: [{ node: cloudAgent('sa' + k, q, c.s * c.lk * 1.7, o, { walk: w.u < 1, ph: w.ph, T, seed: 20 + k, flip: q[0] < qv[0] - 0.01 }) }] });
  });
  const kb = MOTION.glide(T, C.Kickoff + 1.6, C.Kickoff + 3.3);
  if (kb > 0 && kb < 1) {
    const zf = STAD.z + 0.35, A = [STAD.x - 7, STAD.y, zf], Bk = [STAD.x + 8, STAD.y + 1.2, zf], pt = lerp3(A, Bk, kb);
    pt[2] += 9 * Math.sin(Math.PI * kb);
    const q = P(c, pt[0], pt[1], pt[2]), sh = P(c, pt[0], pt[1], zf);
    const br = Math.max(6, 0.5 * c.s);
    over.push(<ellipse key="bsh" cx={sh[0]} cy={sh[1]} rx={br * 0.7} ry={br * 0.28} fill="rgba(36,37,36,0.35)" />);
    over.push(<ellipse key="ball" cx={q[0]} cy={q[1]} rx={br} ry={br * 0.66} fill={rgb(QL.clay)} stroke={INK} strokeWidth={1.2} transform={`rotate(${f1(kb * 540)} ${f1(q[0])} ${f1(q[1])})`} />);
  }
}

// ── Axis Learning: the campus ───────────────────────────────────────────────
// Tokens from axis-study lib/theme/tokens.dart (axisTokens, light); type from lib/theme/type.dart (Roboto).
const AX = { x: 112, y: -46 };
const AXT = {
  surf: [252, 248, 255], low: [243, 239, 248], high: [238, 232, 244], highest: [231, 225, 238], on: [36, 35, 42], variant: [96, 94, 104],
  outlineV: [215, 210, 224], p: [80, 87, 183], pc: [228, 226, 255], onpc: [36, 36, 90], sc: [211, 237, 226], onsc: [36, 78, 66], sec: [63, 102, 91],
  t: [144, 74, 62], tc: [255, 219, 212], coral: [242, 164, 150], hl: [252, 239, 184], onhl: [90, 74, 18], glass: [192, 193, 255],
};
const AXF = "'Roboto', system-ui, sans-serif";
const ab = (out, c, u0, u1, v0, v1, z0, z1, tone, opt) => box(out, c, [AX.x + u0, AX.x + u1, AX.y + v0, AX.y + v1, z0, z1], tone, opt);
const aD = (c, u, v, z) => D(c, AX.x + u, AX.y + v, z);
const aP = (c, u, v, z) => P(c, AX.x + u, AX.y + v, z);
const apoly = (c, pts) => poly(c, pts.map(([u, v, z]) => [AX.x + u, AX.y + v, z]));
const apl = (c, pts) => pl(c, pts.map(([u, v, z]) => [AX.x + u, AX.y + v, z]));
const tint = (f, g, col, extra) => (f > 0 ? Object.assign({ rgb: mix(duo(g), col, f) }, extra) : extra);
const fill2 = (f, g, col) => (f > 0 ? rgb(mix(duo(g), col, f)) : gray(g));
const VAULT_U = [0, 1, 2, 3].map((k) => -9.5 + 5 * k);
const BUILD_MODS = (() => { const m = []; for (let l = 0; l < 3; l++) for (let iu = 0; iu < 4; iu++) for (let iv = 0; iv < 2; iv++) { if (l === 1 && iu === 0 && iv === 1) continue; if (l === 2 && !(iu === 1 || (iu === 2 && iv === 0))) continue; m.push({ l, iu, iv, k: m.length }); } return m; })();
const BLOCK_COLS = [AXT.sc, AXT.pc, AXT.hl];
const AX_TREES = [[-16.5, -25], [-16.5, -10], [-16.5, 8], [-16.5, 18], [25, -24], [29, -12], [27, 14], [6, -27], [-7, -28]];
const KID_PATH = [
  (j) => [[20, 23.6, 0], [20.4 + j * 0.6, -12.5, 0], [8.6, -12.5 + j * 0.5, 0]],
  (j) => [[20, 23.6, 0], [20.4 + j * 0.6, 12.5, 0], [8.6, 12.5 + j * 0.5, 0]],
  (j) => [[20, 23.6, 0], [20, 5.8 + j * 0.3, 0], [-2.4, 5.8 + j * 0.3, 0], [-2.8, 1 + j * 0.5, 0]],
];
const KID_COLS = [AXT.p, AXT.coral, AXT.sec, AXT.t, AXT.p, AXT.onsc, AXT.coral, AXT.p, AXT.sec];
const toW = (pts) => pts.map(([u, v, z]) => [AX.x + u, AX.y + v, z]);

function campusFlats(c, T, C, flats) {
  if (!(T > C.Campus)) return;
  const F = C.Finish, lw = MOTION.enter(T, F + 0.1, F + 1.2);
  if (lw > 0) flats.push({ d: apoly(c, [[-20, -32, 0.008], [34, -32, 0.008], [34, 22.6, 0.008], [-20, 22.6, 0.008]]), f: rgb(mix(AXT.sc, AXT.sec, 0.16)), s: 'rgba(36,78,66,0.25)', w: 1, o: lw });
  const rp = MOTION.enter(T, C.Campus + 0.6, C.Campus + 1.8);
  if (rp > 0) {
    const ex = lerp(72, 200, rp);
    flats.push({ d: poly(c, [[72, -23, 0.012], [ex, -23, 0.012], [ex, -14.6, 0.012], [72, -14.6, 0.012]]), f: rgb(COL.road) });
    flats.push({ d: pl(c, [[72, -18.8, 0.03], [ex, -18.8, 0.03]]), s: '#f4f2ea', w: 2.4, dash: '18 16' });
    const dp = MOTION.enter(T, C.Campus + 1.4, C.Campus + 2.4);
    if (dp > 0) flats.push({ d: apoly(c, [[18.6, 23, 0.014], [21.4, 23, 0.014], [21.4, lerp(23, -15, dp), 0.014], [18.6, lerp(23, -15, dp), 0.014]]), f: fill2(lw, 226, AXT.highest), s: 'rgba(0,0,0,0.18)', w: 1 });
  }
  const gp = MOTION.enter(T, C.Campus + 0.8, C.Campus + 2.0) * (1 - MOTION.enter(T, F + 0.2, F + 1.0));
  if (gp > 0) {
    let d = '';
    for (let k = -20; k <= 30; k += 5) d += apl(c, [[k, -30, 0.01], [k, 22, 0.01]]) + (Math.abs(k) <= 20 ? apl(c, [[-20, k, 0.01], [30, k, 0.01]]) : '');
    flats.push({ d, s: INK, w: 1, o: 0.08 * gp });
  }
  const sv = MOTION.glide(T, C.Campus + 1.6, C.Campus + 3.4), svo = 1 - MOTION.enter(T, C.Rows + 1.6, C.Rows + 2.6);
  if (sv > 0 && svo > 0) flats.push({ d: apl(c, partial([[-14, -20, 0.02], [14, -20, 0.02], [14, 20, 0.02], [-14, 20, 0.02], [-14, -20, 0.02]], sv)), s: INK, w: 1.6, dash: '10 7', o: svo });
  const fP = MOTION.enter(T, F + 0.2, F + 1.4);
  for (let r = 0; r < 8; r++) {
    const st = C.Rows + 0.3 + r * 0.26, p = MOTION.enter(T, st, st + 0.55);
    if (p <= 0) continue;
    const it = [];
    ab(it, c, -14, lerp(-14, 14, p), -20 + r * 5, -15 + r * 5, 0, 0.5, r % 2 ? 0.92 : 0.96, tint(fP, r % 2 ? 228 : 240, r % 2 ? AXT.high : AXT.low));
    flats.push(...it);
  }
  const rl = MOTION.glide(T, C.Rows + 2.3, C.Rows + 3.1);
  if (rl > 0) {
    let d = '';
    for (let r = 1; r < 8; r++) d += apl(c, partial([[-14, -20 + r * 5, 0.52], [14, -20 + r * 5, 0.52]], rl));
    flats.push({ d, s: fP > 0 ? rgb(AXT.outlineV) : INK, w: 1.2, dash: '5 5', o: fP > 0 ? 0.9 : 0.55 });
  }
  const cg = MOTION.enter(T, C.Garden, C.Garden + 0.6), fGd = MOTION.enter(T, F + 0.4, F + 1.6);
  if (cg > 0) flats.push({ d: apoly(c, [[-2.6, -6.4, 0.53], [9.4, -6.4, 0.53], [9.4, 6.4, 0.53], [-2.6, 6.4, 0.53]]), f: fill2(fGd, 222, mix(AXT.sc, AXT.sec, 0.12)), s: 'rgba(0,0,0,0.2)', w: 1, o: cg });
  for (let i = 0; i < 7; i++) {
    const p = MOTION.settle(T, C.Garden + 1.6 + i * 0.14, C.Garden + 1.95 + i * 0.14);
    if (p <= 0) continue;
    const pts = [], uc = 9 - i * 1.6, r = 0.5 * Math.min(p, 1.1);
    for (let a = 0; a < 12; a++) { const t = (a / 12) * Math.PI * 2; pts.push([uc + r * Math.cos(t), -5.5 + r * 0.8 * Math.sin(t), 0.55]); }
    flats.push({ d: apoly(c, pts), f: fill2(fGd, 205, AXT.hl), s: INK, w: 0.9 });
  }
  const sh = MOTION.enter(T, F + 1.0, F + 2.0);
  if (sh > 0) {
    const H = 23, dx = (-LIGHT[0] / LIGHT[2]) * H, dy = (-LIGHT[1] / LIGHT[2]) * H;
    flats.push({ d: apoly(c, [[-12, -5, 0.56], [-3, -5, 0.56], [-3 + dx, -5 + dy, 0.56], [-3 + dx, 5 + dy, 0.56], [-12 + dx, 5 + dy, 0.56], [-12, 5, 0.56]]), f: '#000', o: 0.08 * sh });
  }
}

function campusObjects(c, T, C, hi, over, labels) {
  if (!(T > C.Campus)) return;
  const F = C.Finish;
  // Explore (K–5): walls rise on bouncy springs, barrel vaults drop, round windows pop
  const E0 = C.Explore, fE = MOTION.enter(T, F + 0.3, F + 1.5);
  VAULT_U.forEach((uc, k) => {
    const wp = MOTION.settle(T, E0 + 0.15 + k * 0.12, E0 + 0.55 + k * 0.12);
    if (wp <= 0) return;
    const it = [], u0 = uc - 2.5, u1 = uc + 2.5;
    ab(it, c, u0 + 0.02, u1 - 0.02, -18, -7, 0.5, 0.5 + 4 * Math.min(wp, 1.08), 0.93, tint(fE, 238, AXT.pc));
    const ww = MOTION.settle(T, E0 + 1.6 + k * 0.1, E0 + 2.0 + k * 0.1);
    if (ww > 0 && faces(c, [0, -1, 0])) [-1.2, 1.2].forEach((du) => { const pts = []; for (let a = 0; a < 14; a++) { const t = (a / 14) * Math.PI * 2; pts.push([uc + du + 0.75 * ww * Math.cos(t), -18.03, 2.5 + 0.75 * ww * Math.sin(t)]); } it.push({ d: apoly(c, pts), f: fill2(fE, 170, AXT.glass), s: INK, w: 1 }); });
    if (k === 3 && ww > 0 && faces(c, [1, 0, 0])) { const pts = [[8.03, -14, 0.5], [8.03, -11, 0.5]]; for (let a = 0; a <= 8; a++) { const t = (a / 8) * Math.PI; pts.push([8.03, -12.5 + 1.5 * Math.cos(t), 2.8 + 1.5 * Math.sin(t)]); } it.push({ d: apoly(c, pts), f: fill2(fE, 90, AXT.p), s: INK, w: 1, o: Math.min(1, ww) }); }
    const vp = MOTION.settle(T, E0 + 0.7 + k * 0.22, E0 + 1.2 + k * 0.22);
    if (vp > 0) {
      const z0 = 4.5 + (1 - vp) * 5, r = 2.5, vo = MOTION.enter(T, E0 + 0.7 + k * 0.22, E0 + 0.8 + k * 0.22), vc = fE > 0 ? mix(duo(236), AXT.coral, fE) : null;
      for (let i = 0; i < 8; i++) {
        const a0 = (Math.PI * i) / 8, a1 = (Math.PI * (i + 1)) / 8, am = (a0 + a1) / 2, n = [Math.cos(am), 0, Math.sin(am)];
        if (!faces(c, n)) continue;
        it.push({ d: apoly(c, [[uc + r * Math.cos(a0), -18, z0 + r * Math.sin(a0)], [uc + r * Math.cos(a1), -18, z0 + r * Math.sin(a1)], [uc + r * Math.cos(a1), -7, z0 + r * Math.sin(a1)], [uc + r * Math.cos(a0), -7, z0 + r * Math.sin(a0)]]), f: vc ? shadeRGB(n, vc) : shade(n, 0.95), s: INK, w: 0.9, o: vo });
      }
      if (faces(c, [0, -1, 0])) { const pts = []; for (let i = 0; i <= 12; i++) { const a = (Math.PI * i) / 12; pts.push([uc + r * Math.cos(a), -18.01, z0 + r * Math.sin(a)]); } it.push({ d: apoly(c, pts), f: vc ? shadeRGB([0, -1, 0], mix(vc, duo(255), 0.3)) : shade([0, -1, 0], 0.97), s: INK, w: 0.9, o: vo }); }
    }
    hi.push({ d: aD(c, uc, -12.5, 3), items: it });
  });
  // Build (6–8): modules stack like blocks, balanced springs
  const B0 = C.Build, fB = MOTION.enter(T, F + 0.5, F + 1.7), wb = MOTION.enter(T, B0 + 2.2, B0 + 2.6);
  BUILD_MODS.forEach((m) => {
    const st = B0 + 0.2 + m.k * 0.11;
    if (T < st) return;
    const p = lerp(MOTION.glide(T, st, st + 0.4), MOTION.settle(T, st, st + 0.4), 0.45);
    const sh = m.l > 0 ? ((m.iu + m.l) % 2 ? 0.45 : -0.25) : 0;
    const u0 = -12 + m.iu * 5 + 0.15 + sh, u1 = u0 + 4.7, v0 = 7 + m.iv * 5.5 + 0.15, v1 = v0 + 5.2, z0 = 0.5 + m.l * 3.3 + (1 - p) * 3.5, z1 = z0 + 3.2, it = [];
    ab(it, c, u0, u1, v0, v1, z0, z1, 0.9, tint(fB, 232, BLOCK_COLS[(m.iu + m.iv + m.l) % 3], { o: MOTION.enter(T, st, st + 0.1) }));
    if (wb > 0) {
      if (faces(c, [1, 0, 0])) it.push({ d: apoly(c, [[u1 + 0.02, v0 + 0.5, z0 + 1.0], [u1 + 0.02, v1 - 0.5, z0 + 1.0], [u1 + 0.02, v1 - 0.5, z0 + 2.3], [u1 + 0.02, v0 + 0.5, z0 + 2.3]]), f: fill2(fB, 175, AXT.glass), s: INK, w: 0.9, o: wb });
      if (faces(c, [0, -1, 0])) it.push({ d: apoly(c, [[u0 + 0.5, v0 - 0.02, z0 + 1.0], [u1 - 0.5, v0 - 0.02, z0 + 1.0], [u1 - 0.5, v0 - 0.02, z0 + 2.3], [u0 + 0.5, v0 - 0.02, z0 + 2.3]]), f: fill2(fB, 175, AXT.glass), s: INK, w: 0.9, o: wb });
    }
    hi.push({ d: aD(c, (u0 + u1) / 2, (v0 + v1) / 2, z0 + 1.6), items: it });
  });
  // Focus (9–12): the tower rises calmly, fins slide up, crown, sign, sticker
  const F0 = C.Focus, fF = MOTION.enter(T, F + 0.7, F + 1.9), tp = MOTION.glide(T, F0 + 0.15, F0 + 1.5);
  if (tp > 0) {
    const it = [], top = 0.5 + 22 * tp;
    ab(it, c, -12, -3, -5, 5, 0.5, top, 0.95, tint(fF, 240, AXT.low));
    if (tp >= 1) { let d = ''; for (let z = 3.9; z < 22; z += 3.4) d += apl(c, [[-2.99, -5, z], [-2.99, 5, z]]) + apl(c, [[-12, -5.01, z], [-3, -5.01, z]]); it.push({ d, s: INK, w: 0.8, o: 0.4 }); }
    for (let j = 0; j < 9; j++) { const fp = MOTION.glide(T, F0 + 1.1 + j * 0.07, F0 + 1.9 + j * 0.07); if (fp > 0) { const v = -4.4 + j * 1.1; ab(it, c, -3, -2.6, v - 0.12, v + 0.12, 0.5, 0.5 + 21.5 * fp, 0.7, tint(fF, 180, AXT.p)); } }
    for (let j = 0; j < 8; j++) { const fp = MOTION.glide(T, F0 + 1.3 + j * 0.07, F0 + 2.1 + j * 0.07); if (fp > 0) { const u = -11.3 + j * 1.15; ab(it, c, u - 0.12, u + 0.12, -5.4, -5, 0.5, 0.5 + 21.5 * fp, 0.7, tint(fF, 180, AXT.p)); } }
    const cp2 = MOTION.glide(T, F0 + 2.2, F0 + 2.8);
    if (cp2 > 0) { const z0 = 22.5 + (1 - cp2) * 3; ab(it, c, -12.4, -2.6, -5.4, 5.4, z0, z0 + 0.6, 0.86, tint(fF, 225, AXT.onpc, { o: cp2 })); }
    const sg = MOTION.settle(T, F + 2.0, F + 2.5);
    if (sg > 0) {
      ab(it, c, -2.56, -2.42, -4.6, 4.6, 19.6, 22.1, 0.5, { rgb: AXT.p, o: Math.min(1, sg) });
      it.push({ node: (
        <g transform={`matrix(${planeMatrixYZ(c, AX.x - 2.4, AX.y - 4.6, 22.1)})`} opacity={Math.min(1, sg)}>
          <text x="460" y="166" textAnchor="middle" fontFamily={AXF} fontSize="112" fontWeight="500" letterSpacing="-1" fill="#ffffff">Axis Learning</text>
        </g>
      ) });
    }
    const st2 = MOTION.settle(T, C.Review + 0.6, C.Review + 1.2);
    if (st2 > 0) {
      const star = Array.from({ length: 10 }, (_, i) => { const a = -Math.PI / 2 + (i * Math.PI) / 5, r = i % 2 ? 66 : 158; return `${i ? "L" : "M"}${(460 + r * Math.cos(a)).toFixed(1)} ${(640 + r * Math.sin(a)).toFixed(1)}`; }).join('') + 'Z';
      it.push({ node: (
        <g transform={`matrix(${planeMatrixYZ(c, AX.x - 2.4, AX.y - 4.6, 22.1)})`}>
          <g transform={`translate(460 700) scale(${st2.toFixed(3)}) translate(-460 -700)`}>
            <circle cx="460" cy="700" r="250" fill={rgb(AXT.coral)} stroke={INK} strokeWidth="7" />
            <path d={star} fill={rgb(AXT.hl)} stroke={INK} strokeWidth="7" strokeLinejoin="round" />
            <text x="460" y="880" textAnchor="middle" fontFamily={AXF} fontSize="58" fontWeight="700" letterSpacing="6" fill={rgb(AXT.onpc)}>GOT IT</text>
          </g>
        </g>
      ) });
    }
    hi.push({ d: aD(c, -7.5, 0, 8), items: it });
  }
  // The week strip: a pergola of seven bays; the days light in turn
  const W0 = C.Week, fW = MOTION.enter(T, F + 0.9, F + 2.0);
  let minPost = Infinity;
  for (let k = 0; k < 8; k++) {
    const vk = -17.5 + k * 5, pp = MOTION.settle(T, W0 + 0.15 + k * 0.06, W0 + 0.5 + k * 0.06);
    if (pp <= 0) continue;
    [10, 12.5].forEach((u) => { const it = [], d = aD(c, u, vk, 1.8); ab(it, c, u - 0.13, u + 0.13, vk - 0.13, vk + 0.13, 0, 3.7 * Math.min(pp, 1.05), 0.6, tint(fW, 150, AXT.p)); hi.push({ d, items: it }); minPost = Math.min(minPost, d); });
  }
  if (T > W0 + 0.7) {
    const it = [];
    for (let k = 0; k < 8; k++) { const vk = -17.5 + k * 5, bp = MOTION.glide(T, W0 + 0.7 + k * 0.05, W0 + 1.0 + k * 0.05); if (bp > 0) ab(it, c, 9.85, lerp(9.85, 12.65, bp), vk - 0.12, vk + 0.12, 3.6, 3.82, 0.75, tint(fW, 170, AXT.p)); }
    const rp = MOTION.glide(T, W0 + 1.0, W0 + 1.7);
    if (rp > 0) [10, 12.5].forEach((u) => ab(it, c, u - 0.1, u + 0.1, -17.5, lerp(-17.5, 17.5, rp), 3.82, 4.0, 0.75, tint(fW, 170, AXT.p)));
    for (let d = 0; d < 7; d++) {
      const dp = MOTION.settle(T, W0 + 1.7 + d * 0.16, W0 + 2.05 + d * 0.16);
      if (dp <= 0) continue;
      const v0 = -17.5 + d * 5, z = 4.0 + (1 - dp) * 1.6;
      ab(it, c, 9.9, 12.6, v0 + 0.25, v0 + 4.75, z, z + 0.14, 0.92, tint(fW, 236, d < 3 ? AXT.sc : d === 3 ? AXT.hl : AXT.pc, { o: MOTION.enter(T, W0 + 1.7 + d * 0.16, W0 + 1.8 + d * 0.16) }));
      const lo = MOTION.enter(T, W0 + 2.0 + d * 0.16, W0 + 2.3 + d * 0.16) * (1 - MOTION.enter(T, C.Arrive, C.Arrive + 0.6));
      if (labels && lo > 0) { const q = aP(c, 11.25, v0 + 2.5, 5.0); over.push(<text key={'wd' + d} x={q[0]} y={q[1]} textAnchor="middle" fontFamily={AXF} fontSize={19} fontWeight={500} fill={d === 3 ? rgb(AXT.onhl) : rgb(AXT.variant)} opacity={lo} stroke={GBG.c} strokeWidth={5} paintOrder="stroke">{'MTWTFSS'[d]}</text>); }
    }
    hi.push({ d: Math.min(minPost, aD(c, 11.2, 0, 3.8)) - 0.05, items: it });
  }
  // Guides: a photo drops in and becomes a stack of sheets; the harness link arcs over
  const G0 = C.Guides, fG = MOTION.enter(T, F + 1.0, F + 2.0), pl0 = MOTION.settle(T, G0 + 0.1, G0 + 0.5);
  if (pl0 > 0) {
    const it = [], SX = AX.x + 17.25, SY = AX.y;
    ab(it, c, 15, 19.5, -2.6, 2.6, 0, 0.6 * Math.min(pl0, 1.05), 0.82, tint(fG, 210, AXT.highest));
    const ph = MOTION.glide(T, G0 + 0.3, G0 + 1.1), pho = 1 - MOTION.enter(T, G0 + 1.1, G0 + 1.4);
    if (ph > 0 && pho > 0) {
      const z = lerp(14, 0.9, ph), a = lerp(0.9, 0.08, ph), cx = SX + Math.sin(ph * Math.PI * 2) * 1.2 * (1 - ph), fx = Math.cos(a), fy = Math.sin(a);
      obox(it, c, cx, SY, a, 1.6, 1.25, z, z + 0.08, [250, 250, 248], pho);
      it.push({ d: poly(c, [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([uu, vv]) => [cx + fx * 1.35 * uu - fy * 1.0 * vv, SY + fy * 1.35 * uu + fx * 1.0 * vv, z + 0.09])), f: rgb(AXT.variant), o: pho });
    }
    for (let i = 0; i < 12; i++) {
      const st = G0 + 1.05 + i * 0.09;
      if (T < st) break;
      const p = MOTION.settle(T, st, st + 0.3), z = 0.6 + i * 0.16 + (1 - p) * 2.4, a = (hash(i * 5 + 3) - 0.5) * 0.4;
      obox(it, c, SX, SY, a, 1.9, 1.45, z, z + 0.12, fG > 0 ? mix([250, 250, 248], i % 4 === 0 ? AXT.pc : i % 4 === 2 ? AXT.tc : [255, 255, 255], fG) : [250, 250, 248], MOTION.enter(T, st, st + 0.08));
    }
    hi.push({ d: aD(c, 17.25, 0, 1.2), items: it });
  }
  const lk = MOTION.glide(T, G0 + 1.8, G0 + 2.9);
  if (lk > 0) {
    const A0 = [0, 0, ROOF_Z + 2.4], B1 = [AX.x + 17.25, AX.y, 3.0], pts = [];
    for (let k = 0; k <= 48; k++) { const u = k / 48, p = lerp3(A0, B1, u); p[2] += 7 * Math.sin(Math.PI * u); pts.push(p); }
    const lc = fG > 0 ? rgb(mix(duo(30), AXT.p, fG)) : INK;
    over.push(<path key="axlk" d={pl(c, partial(pts, lk))} stroke={lc} strokeWidth={1.8} strokeDasharray="8 6" fill="none" opacity={oldLinks(T, C)} />);
    if (lk >= 1) for (let j = 0; j < 4; j++) {
      const u = ((T - G0 - 2.9) * 0.3 + j / 4) % 1, pt = partial(pts, u).pop(), q = P(c, pt[0], pt[1], pt[2]);
      over.push(<path key={'axp' + j} d={circ(q[0], q[1], 5)} fill={lc} opacity={oldLinks(T, C) * MOTION.enter(T, G0 + 2.9, G0 + 3.3) * Math.min(1, (1 - u) / 0.2, u / 0.08)} />);
    }
  }
  // Progress: planters fill and grow
  const Gd = C.Garden, fGd = MOTION.enter(T, F + 0.4, F + 1.6);
  [-3.5, 0, 3.5].forEach((vc, bi) => {
    const bp = MOTION.settle(T, Gd + 0.2 + bi * 0.12, Gd + 0.55 + bi * 0.12);
    if (bp <= 0) return;
    const it = [], bt = 0.52 + 0.45 * Math.min(bp, 1.05);
    ab(it, c, -1, 8, vc - 0.9, vc + 0.9, 0.52, bt, 0.84, tint(fGd, 214, AXT.tc));
    for (let j = 0; j < 6; j++) {
      const st = Gd + 0.7 + (bi * 6 + j) * 0.05, p = MOTION.settle(T, st, st + 0.45);
      if (p <= 0) continue;
      const g = Math.min(p, 1.1), col = fGd > 0 ? mix(duo(200), j % 3 === 1 ? AXT.coral : j % 3 === 2 ? mix(AXT.sc, AXT.sec, 0.4) : AXT.sec, fGd) : null;
      mound(it, c, AX.x - 0.2 + j * 1.5, AX.y + vc, 0.62 * g, 1.2 * g, bi * 6 + j + 81, 1, bt, col);
    }
    hi.push({ d: aD(c, 3.5, vc, 1), items: it });
  });
  // Opening day: trees, the bus, the students to their doors
  AX_TREES.forEach(([u, v], k) => {
    const p = MOTION.settle(T, F + 1.2 + k * 0.08, F + 1.65 + k * 0.08);
    if (p <= 0) return;
    const it = [], g = Math.min(p, 1.08), x = AX.x + u, y = AX.y + v;
    box(it, c, [x - 0.18, x + 0.18, y - 0.18, y + 0.18, 0, 1.4 * g], 1, { rgb: AXT.variant });
    mound(it, c, x, y, 1.7 * g, 3.3 * g, k + 61, 1, 1.1 * g, [AXT.sec, mix(AXT.sc, AXT.sec, 0.4), AXT.coral][k % 3]);
    hi.push({ d: D(c, x, y, 1.5), items: it });
  });
  const bs = C.Arrive + 0.1;
  if (T > bs && T < C.Review + 3.5) {
    const u1 = MOTION.glide(T, bs, bs + 2.6), u2 = MOTION.glide(T, C.Review + 1.0, C.Review + 3.5);
    const x = lerp(lerp(-30, AX.x + 20, u1), 190, u2), y = -21, it = [], col = mix(AXT.hl, AXT.coral, 0.22);
    [[-2.3, 1.05], [-2.3, -1.05], [2.3, 1.05], [2.3, -1.05]].map(([f, sd]) => [x + f, y + sd]).sort((p, q) => D(c, q[0], q[1], 0.4) - D(c, p[0], p[1], 0.4)).forEach((w) => obox(it, c, w[0], w[1], 0, 0.42, 0.2, 0, 0.85, COL.tire));
    obox(it, c, x, y, 0, 3.4, 1.15, 0.5, 2.9, col);
    obox(it, c, x, y, 0, 3.42, 1.17, 1.4, 1.65, AXT.p);
    obox(it, c, x - 0.3, y, 0, 3.0, 1.17, 1.95, 2.55, [70, 74, 120]);
    hi.push({ d: D(c, x, y, 1.6), items: it });
  }
  for (let i = 0; i < 9; i++) {
    const g = Math.floor(i / 3), j = i % 3, w = walk(T, C.Arrive + 2.9 + i * 0.32, toW(KID_PATH[g](j)), 3.0);
    if (!w) continue;
    const o = Math.min(1, (w.len * (1 - w.u)) / 0.8);
    if (o <= 0) continue;
    const q = P(c, w.p[0], w.p[1], w.p[2]), qv = P(c, w.pv[0], w.pv[1], w.pv[2]);
    hi.push({ d: D(c, w.p[0], w.p[1], 0.5), items: [{ node: person('ak' + i, q, c.s * c.lk * 1.6 * [0.62, 0.8, 0.96][g], o, { walk: w.u < 1, ph: w.ph, col: KID_COLS[i], flip: q[0] < qv[0] - 0.01, pack: i % 2 ? AXT.t : AXT.p }) }] });
  }
  const gw = MOTION.enter(T, C.Arrive + 2.6, C.Arrive + 3.0);
  if (gw > 0) { const gx = AX.x + 18.6, gy = AX.y - 5.5, q = P(c, gx, gy, 0); hi.push({ d: D(c, gx, gy, 0.6), items: [{ node: person('agu', q, c.s * c.lk * 1.75, gw, { col: AXT.onsc }) }] }); }
  const hw = walk(T, C.Arrive + 3.9, toW(KID_PATH[2](1)), 3.0);
  if (hw) {
    const o = Math.min(1, (hw.len * (1 - hw.u)) / 0.8);
    if (o > 0) { const q = P(c, hw.p[0] + 0.9, hw.p[1] - 0.6, 0), qv = P(c, hw.pv[0] + 0.9, hw.pv[1] - 0.6, 0); hi.push({ d: D(c, hw.p[0] + 0.9, hw.p[1] - 0.6, 0.5), items: [{ node: cloudAgent('axh', q, c.s * c.lk * 1.5, o, { walk: hw.u < 1, ph: hw.ph, T, seed: 41, flip: q[0] < qv[0] - 0.01 }) }] }); }
  }
}

// ── Live Résumé: the lookout ────────────────────────────────────────────────
// The site's own design system, as the landing has it (styles/landing.css): the ledger palette, Archivo for display, labels and
// controls, Source Serif 4 for running text. It was the old résumé's Editorial Cobalt; the products' own worlds (QL, AX, ES)
// keep their palettes. ECF: display = headlines (Archivo 700), sans = controls, label = eyebrows (uppercase), body = text.
const RS = { x: 80, y: 18 };
const EC = { paper: [244, 246, 243], surface: [255, 255, 255], ink: [20, 32, 26], muted: [86, 99, 91], accent: [30, 107, 58], soft: [225, 236, 224], rule: [214, 221, 213], raised: [41, 56, 47] };
const ECF = { display: "Archivo, 'Helvetica Neue', Arial, sans-serif", sans: "Archivo, 'Helvetica Neue', Arial, sans-serif", label: "Archivo, 'Helvetica Neue', Arial, sans-serif", body: "'Source Serif 4', Georgia, 'Times New Roman', serif" };
const EC_CAP = { k: '500 20px ' + ECF.label, kt: '0.06em', kc: rgb(EC.muted), h: '700 74px/1.04 ' + ECF.display, ht: '-0.02em', hc: rgb(EC.ink), b: '400 26px/1.5 ' + ECF.body, bc: rgb(EC.muted), it: '700 22px ' + ECF.sans, is: '400 21px/1.45 ' + ECF.body, mark: rgb(EC.accent), ia: rgb(EC.ink), im: rgb(EC.muted) };
const CORE_H = 2.2, CORE_Z0 = 0.6, CORE_SEG = 6, CORE_SEGH = 4.3, CORE_TOP = CORE_Z0 + CORE_SEG * CORE_SEGH;
const DECK_L = 9.5, DECK_W = 2.3, PLINTH_R = 11, ASK_HALF = 5.2, ASK_COLH = 4.2;
const DECKS = [
  { route: '/harness', z: 18.2, to: [0, 0, ROOF_Z + 1.2], col: EC.raised },
  { route: '/quantlay', z: 13.4, to: SITE_LINK_B, col: QL.clay },
  { route: '/axis-learning', z: 8.6, to: [AX.x - 7.5, AX.y, 23.2], col: AXT.p },
].map((d, k) => Object.assign({}, d, { k, a: Math.atan2(d.to[1] - RS.y, d.to[0] - RS.x) }));
const FACETS = [['RUNS', -1, -1], ['ENDURES', 1, -1], ['REASONED', 1, 1], ['CONFIRMED', -1, 1]];
const REC_COLS = [EC.ink, EC.accent, EC.muted, EC.raised];
const RS_LAMPS = [[-2.6, -10], [2.6, -10], [-2.6, -3.5], [2.6, -3.5], [-2.6, 3], [2.6, 3]];
// The timeline holds 50 sections, so the résumé act is two (build, finale); its beats are authored offsets.
function withSubCues(CUES) {
  const C = Object.assign({}, CUES);
  if (C.Backends != null) { C.Sandbox = C.Backends + 0; C.State = C.Backends + 3.5; C.Nats = C.Backends + 6; C.Vector = C.Backends + 9.5; C.Store = C.Backends + 13.5; }
  if (C.Estate != null) { C.Trench = C.Estate + 4.5; C.Switch = C.Trench + 4.5; C.Console = C.Switch + 3.5; C.Writes = C.Console + 4.5; }
  if (C.Lookout != null) { C.Claims = C.Lookout + 5; C.Stack = C.Claims + 3.5; C.Evidence = C.Stack + 5; C.Facets = C.Evidence + 4; C.Ask = C.Facets + 3.5; }
  if (C.Cobalt != null) { C.Recruiters = C.Cobalt + 4.5; C.Hired = C.Recruiters + 5.5; }
  return C;
}
const oldLinks = (T, C) => (C.Lookout != null ? 1 - 0.75 * MOTION.enter(T, C.Lookout + 0.5, C.Lookout + 2.5) : 1);
const ecTone = (f, g, col) => (f > 0 ? mix(duo(g), col, f) : duo(g));
const ecFill = (f, g, col) => (f > 0 ? rgb(mix(duo(g), col, f)) : gray(g));

function resumeFlats(c, T, C, flats) {
  if (!(T > C.Lookout)) return;
  const L0 = C.Lookout, fp = MOTION.enter(T, C.Cobalt + 0.2, C.Cobalt + 1.4);
  const gp = MOTION.enter(T, L0 + 1.6, L0 + 2.8) * (1 - MOTION.enter(T, C.Cobalt + 0.2, C.Cobalt + 1.0));
  if (gp > 0) {
    let d = '';
    for (let k = -20; k <= 20; k += 4) d += pl(c, [[RS.x + k, RS.y - 20, 0.01], [RS.x + k, RS.y + 20, 0.01]]) + pl(c, [[RS.x - 20, RS.y + k, 0.01], [RS.x + 20, RS.y + k, 0.01]]);
    flats.push({ d, s: INK, w: 1, o: 0.08 * gp });
  }
  const pz = MOTION.enter(T, C.Cobalt + 0.4, C.Cobalt + 1.4);
  if (pz > 0) {
    const outer = [], inner = [];
    for (let k = 0; k < 48; k++) { const t = (k / 48) * Math.PI * 2, R = PLINTH_R + 5 * pz; outer.push([RS.x + Math.cos(t) * R, RS.y + Math.sin(t) * R, 0.012]); inner.push([RS.x + Math.cos(-t) * PLINTH_R, RS.y + Math.sin(-t) * PLINTH_R, 0.012]); }
    flats.push({ d: poly(c, outer) + poly(c, inner), f: rgb(EC.paper), s: rgb(EC.rule), w: 1.2, fr: 'evenodd', o: pz });
  }
  const dp = MOTION.enter(T, L0 + 2.6, L0 + 3.6);
  if (dp > 0) { const y1 = lerp(-13.4, RS.y - PLINTH_R + 0.4, dp); flats.push({ d: poly(c, [[RS.x - 1.7, -13.4, 0.014], [RS.x + 1.7, -13.4, 0.014], [RS.x + 1.7, y1, 0.014], [RS.x - 1.7, y1, 0.014]]), f: ecFill(fp, 226, EC.paper), s: fp > 0 ? rgb(EC.rule) : 'rgba(0,0,0,0.18)', w: 1 }); }
  const sv = MOTION.glide(T, L0 + 2.2, L0 + 3.6), svo = 1 - MOTION.enter(T, C.Claims + 1.0, C.Claims + 2.0);
  if (sv > 0 && svo > 0) { const pts = []; for (let k = 0; k <= 64; k++) { const t = -Math.PI / 2 + (k / 64) * Math.PI * 2; pts.push([RS.x + Math.cos(t) * (PLINTH_R + 0.8), RS.y + Math.sin(t) * (PLINTH_R + 0.8), 0.02]); } flats.push({ d: pl(c, partial(pts, sv)), s: INK, w: 1.6, dash: '10 7', o: svo }); }
  const pp = MOTION.enter(T, L0 + 3.4, L0 + 4.8);
  if (pp > 0) {
    const r = PLINTH_R * pp, N = 48, top = [];
    for (let k = 0; k < N; k++) {
      const t0 = (k / N) * Math.PI * 2, t1 = ((k + 1) / N) * Math.PI * 2, tm = (t0 + t1) / 2, nn = [Math.cos(tm), Math.sin(tm), 0];
      const a0 = [RS.x + Math.cos(t0) * r, RS.y + Math.sin(t0) * r], a1 = [RS.x + Math.cos(t1) * r, RS.y + Math.sin(t1) * r];
      top.push([a0[0], a0[1], 0.6]);
      if (faces(c, nn)) flats.push({ d: poly(c, [[a0[0], a0[1], 0], [a1[0], a1[1], 0], [a1[0], a1[1], 0.6], [a0[0], a0[1], 0.6]]), f: fp > 0 ? shadeRGB(nn, mix(duo(214), EC.paper, fp)) : shade(nn, 0.84) });
    }
    flats.push({ d: poly(c, top), f: ecFill(fp, 234, EC.surface), s: fp > 0 ? rgb(EC.rule) : INK, w: 1.1 });
    if (fp > 0) {
      boxShadow(flats, c, RS.x - CORE_H, RS.x + CORE_H, RS.y - CORE_H, RS.y + CORE_H, CORE_TOP, 0.62, 0.09 * fp);
      const k2 = (CORE_TOP + 2.5) / LIGHT[2], ox = -LIGHT[0] * k2, oy = -LIGHT[1] * k2, A = ASK_HALF;
      flats.push({ d: poly(c, [[RS.x - A + ox, RS.y - A + oy, 0.62], [RS.x + A + ox, RS.y - A + oy, 0.62], [RS.x + A + ox, RS.y + A + oy, 0.62], [RS.x - A + ox, RS.y + A + oy, 0.62]]), f: '#14201a', o: 0.07 * fp });
    }
  }
}

function coreItems(c, T, C, fc) {
  const it = [];
  for (let k = 0; k < CORE_SEG; k++) {
    const st = C.Claims + 0.2 + k * 0.42;
    if (T < st) break;
    const p = MOTION.settle(T, st, st + 0.36), z0 = CORE_Z0 + k * CORE_SEGH + (1 - p) * 2.6, z1 = z0 + CORE_SEGH - 0.06;
    box(it, c, [RS.x - CORE_H, RS.x + CORE_H, RS.y - CORE_H, RS.y + CORE_H, z0, z1], 0.5, { rgb: fc > 0 ? mix(duo(128), EC.ink, fc) : undefined, o: MOTION.enter(T, st, st + 0.1) });
    const tk = MOTION.enter(T, st + 0.3, st + 0.5);
    if (tk <= 0) continue;
    const tf = fc > 0 ? rgb(mix(duo(236), EC.accent, fc)) : gray(236), lf = fc > 0 ? rgb(mix(duo(205), EC.muted, fc)) : gray(205);
    if (faces(c, [0, -1, 0])) {
      const y = RS.y - CORE_H - 0.02;
      it.push({ d: poly(c, [[RS.x - 1.5, y, z1 - 1.4], [RS.x - 0.9, y, z1 - 1.4], [RS.x - 0.9, y, z1 - 0.8], [RS.x - 1.5, y, z1 - 0.8]]), f: tf, o: tk });
      it.push({ d: pl(c, [[RS.x - 0.6, y, z1 - 1.1], [RS.x + 1.5, y, z1 - 1.1]]), s: lf, w: 2, o: tk });
    }
    if (faces(c, [-1, 0, 0])) {
      const x = RS.x - CORE_H - 0.02;
      it.push({ d: poly(c, [[x, RS.y + 1.5, z1 - 1.4], [x, RS.y + 0.9, z1 - 1.4], [x, RS.y + 0.9, z1 - 0.8], [x, RS.y + 1.5, z1 - 0.8]]), f: tf, o: tk });
      it.push({ d: pl(c, [[x, RS.y + 0.6, z1 - 1.1], [x, RS.y - 1.5, z1 - 1.1]]), s: lf, w: 2, o: tk });
    }
  }
  return it;
}

function deckState(T, C, d) {
  const st = C.Stack + 0.35 + d.k * 1.3;
  if (T < st) return null;
  const ride = MOTION.glide(T, st, st + 0.7), ex = MOTION.settle(T, st + 0.6, st + 1.35), turn = MOTION.glide(T, st + 0.6, st + 1.25);
  return { st, z: lerp(CORE_Z0 + 0.4, d.z, ride), L: lerp(1.3, DECK_L, ex), a: lerp(-Math.PI * 0.64, d.a, turn), th: lerp(0.22, 0.5, Math.min(1, ex)), o: MOTION.enter(T, st, st + 0.15) };
}
function deckItems(c, T, d, s, fd) {
  const it = [], f = [Math.cos(s.a), Math.sin(s.a)], n = [-f[1], f[0]], r0 = CORE_H * 0.92, r1 = r0 + s.L, rm = r0 + s.L / 2;
  const cx = RS.x + f[0] * rm, cy = RS.y + f[1] * rm;
  obox(it, c, cx, cy, s.a, s.L / 2, DECK_W, s.z - 0.24, s.z, ecTone(fd, 150, d.col), s.o);
  obox(it, c, cx, cy, s.a, s.L / 2, DECK_W, s.z, s.z + s.th, ecTone(fd, 238, EC.surface), s.o);
  const ro = MOTION.enter(T, s.st + 1.2, s.st + 1.6);
  if (ro > 0) {
    const zr = s.z + s.th, W = DECK_W - 0.1, rr = r1 - 0.1, ra = r0 + 0.5;
    const Q = (r, w, z) => [RS.x + f[0] * r + n[0] * w, RS.y + f[1] * r + n[1] * w, z];
    const gf = ecFill(fd, 240, EC.soft), gs = fd > 0 ? rgb(mix(duo(30), EC.accent, fd)) : INK;
    [[Q(ra, -W, zr), Q(rr, -W, zr)], [Q(rr, -W, zr), Q(rr, W, zr)], [Q(rr, W, zr), Q(ra, W, zr)]].forEach(([A, B]) => {
      it.push({ d: poly(c, [A, B, [B[0], B[1], zr + 1.05], [A[0], A[1], zr + 1.05]]), f: gf, s: gs, w: 0.8, o: 0.45 * ro });
    });
  }
  return it;
}

function pavilion(c, T, C, fa, back, mid, front) {
  const sp = MOTION.settle(T, C.Facets + 0.1, C.Facets + 0.6);
  if (sp <= 0) return;
  const zf = CORE_TOP + (1 - sp) * 3 + 0.5, H = ASK_HALF;
  box(back, c, [RS.x - H, RS.x + H, RS.y - H, RS.y + H, zf - 0.5, zf], 0.92, { rgb: fa > 0 ? mix(duo(235), EC.surface, fa) : undefined, o: MOTION.enter(T, C.Facets + 0.1, C.Facets + 0.2) });
  const cD = D(c, RS.x, RS.y, zf);
  FACETS.forEach(([name, sx, sy], k) => {
    const cp = MOTION.glide(T, C.Facets + 0.6 + k * 0.5, C.Facets + 1.15 + k * 0.5);
    if (cp <= 0) return;
    const x = RS.x + sx * (H - 0.45), y = RS.y + sy * (H - 0.45);
    box(D(c, x, y, zf) > cD ? back : front, c, [x - 0.2, x + 0.2, y - 0.2, y + 0.2, zf, zf + ASK_COLH * cp], 0.55, { rgb: fa > 0 ? mix(duo(120), EC.accent, fa) : undefined });
  });
  const gw = MOTION.enter(T, C.Ask + 0.5, C.Ask + 1.1);
  if (gw > 0) {
    const g = H - 0.45, z1 = zf + ASK_COLH, gf = ecFill(fa, 242, EC.soft), gs = fa > 0 ? rgb(mix(duo(40), EC.accent, fa)) : INK;
    [[[-g, -g], [g, -g], [0, -1]], [[g, -g], [g, g], [1, 0]], [[g, g], [-g, g], [0, 1]], [[-g, g], [-g, -g], [-1, 0]]].forEach(([a, b, nn]) => {
      const q = [[RS.x + a[0], RS.y + a[1], zf], [RS.x + b[0], RS.y + b[1], zf], [RS.x + b[0], RS.y + b[1], z1], [RS.x + a[0], RS.y + a[1], z1]];
      (faces(c, [nn[0], nn[1], 0]) ? front : back).push({ d: poly(c, q), f: gf, s: gs, w: 0.9, o: 0.38 * gw });
    });
  }
  const ag = MOTION.settle(T, C.Ask + 1.2, C.Ask + 1.6);
  if (ag > 0) mid.push({ node: cloudAgent('rsag', P(c, RS.x - 1, RS.y - H + 1.6, zf), c.s * c.lk * 2.1 * Math.min(ag, 1.1), Math.min(1, ag * 3), { wave: true, T, seed: 9 }) });
  const rp = MOTION.settle(T, C.Ask + 0.1, C.Ask + 0.6);
  if (rp > 0) {
    const zr = zf + ASK_COLH + (1 - rp) * 3, R = H + 0.3;
    box(front, c, [RS.x - R, RS.x + R, RS.y - R, RS.y + R, zr, zr + 0.8], 0.8, { rgb: fa > 0 ? mix(duo(200), EC.ink, fa) : undefined, o: MOTION.enter(T, C.Ask + 0.1, C.Ask + 0.2) });
    const so = MOTION.enter(T, C.Cobalt + 1.4, C.Cobalt + 2.0);
    if (so > 0 && faces(c, [0, -1, 0])) front.push({ node: (
      <g transform={'matrix(' + planeMatrix(c, RS.x - R, RS.y - R - 0.01, zr + 0.8) + ')'} opacity={so}>
        <text x={R * 100} y="63" textAnchor="middle" fontFamily={ECF.display} fontWeight={700} fontSize="60" fill={rgb(EC.paper)}>MyLiveResi<tspan>.app</tspan></text>
      </g>
    ) });
  }
}

function resumeLinks(c, T, C, over, labels) {
  const fc = MOTION.enter(T, C.Cobalt + 0.6, C.Cobalt + 1.6), col = fc > 0 ? rgb(mix(duo(30), EC.accent, fc)) : INK;
  const lf = C.Estate != null ? 1 - 0.75 * MOTION.enter(T, C.Estate + 0.5, C.Estate + 2.5) : 1;
  const rlf = C.Estate != null ? 1 - MOTION.enter(T, C.Estate + 0.2, C.Estate + 1.0) : 1;
  DECKS.forEach((d) => {
    const lk = MOTION.glide(T, C.Evidence + 0.3 + d.k * 0.6, C.Evidence + 1.6 + d.k * 0.6);
    if (lk <= 0) return;
    const r = CORE_H * 0.92 + DECK_L - 0.4, A = [RS.x + Math.cos(d.a) * r, RS.y + Math.sin(d.a) * r, d.z + 0.8], B = d.to, pts = [];
    const hgt = 3 + 0.05 * Math.hypot(B[0] - A[0], B[1] - A[1]);
    for (let k = 0; k <= 40; k++) { const u = k / 40, p = lerp3(A, B, u); p[2] += hgt * Math.sin(Math.PI * u); pts.push(p); }
    over.push(<path key={'rsl' + d.k} d={pl(c, partial(pts, lk))} stroke={col} strokeWidth={2.4} strokeDasharray="1 7" strokeLinecap="round" fill="none" opacity={lf} />);
    if (lk < 1) return;
    const b = P(c, B[0], B[1], B[2]);
    over.push(<rect key={'rsb' + d.k} x={b[0] - 5} y={b[1] - 5} width={10} height={10} fill={col} opacity={lf} transform={'rotate(45 ' + f1(b[0]) + ' ' + f1(b[1]) + ')'} />);
    const em = d.k === 1 ? MOTION.enter(T, C.Recruiters + 2.6, C.Recruiters + 3.0) * (1 - MOTION.enter(T, C.Recruiters + 5.0, C.Recruiters + 5.5)) : 0;
    const po = MOTION.enter(T, C.Evidence + 1.6 + d.k * 0.6, C.Evidence + 2.0 + d.k * 0.6);
    for (let j = 0; j < 3; j++) {
      const u = ((T - C.Evidence) * 0.3 + j / 3 + d.k * 0.11) % 1, pt = partial(pts, u).pop(), q = P(c, pt[0], pt[1], pt[2]);
      over.push(<circle key={'rsp' + d.k + '_' + j} cx={q[0]} cy={q[1]} r={4 + em * 2.5} fill={col} opacity={lf * po * Math.min(1, (1 - u) / 0.2, u / 0.08)} />);
    }
    const lo = MOTION.enter(T, C.Evidence + 1.5 + d.k * 0.6, C.Evidence + 2.0 + d.k * 0.6);
    if (labels && lo > 0) over.push(<text key={'rsr' + d.k} x={b[0] + 14} y={b[1] - 12} fontFamily={ECF.label} fontWeight={500} fontSize={18} fill={col} opacity={lo * rlf} stroke={GBG.c} strokeWidth={5} paintOrder="stroke">{d.route}</text>);
  });
}

function ecBubble(key, q, dx, dy, eyebrow, text, chip, o) {
  const w = Math.max(text.length * 11.2, eyebrow.length * 9.6, chip ? chip.length * 10 + 30 : 0) + 44, h = chip ? 128 : 92;
  const x = inVis(q[0] + dx, w), y = q[1] + dy - h + (1 - o) * 10;
  return (
    <g key={key} opacity={o}>
      <path d={'M' + f1(q[0]) + ' ' + f1(q[1]) + 'L' + f1(x + 22) + ' ' + f1(y + h)} stroke={rgb(EC.muted)} strokeWidth={1.4} />
      <circle cx={q[0]} cy={q[1]} r={3.5} fill={rgb(EC.accent)} />
      <g transform={'translate(' + f1(x) + ' ' + f1(y) + ')'}>
        <rect width={w} height={h} rx={12} fill={rgb(EC.surface)} stroke={rgb(EC.rule)} strokeWidth={1.5} />
        <text x={22} y={34} fontFamily={ECF.label} fontWeight={500} fontSize={15} letterSpacing="0.6" fill={rgb(EC.muted)}>{eyebrow}</text>
        <text x={22} y={68} fontFamily={ECF.sans} fontSize={22} fontWeight={500} fill={rgb(EC.ink)}>{text}</text>
        {chip ? <g transform={'translate(22 ' + (h - 44) + ')'}><rect width={chip.length * 10 + 24} height={28} rx={4} fill={rgb(EC.soft)} /><text x={12} y={19} fontFamily={ECF.label} fontWeight={500} fontSize={16} fill={rgb(EC.accent)}>{chip}</text></g> : null}
      </g>
    </g>
  );
}

const MLR_SIGN = { x0: RS.x + 3.6, x1: RS.x + 12.6, y: -6.5, z0: 3.2, z1: 8.2 };
function mlrSign(c, T, C) {
  const st = C.Lookout + 3.0, pp = MOTION.glide(T, st, st + 0.6);
  if (pp <= 0) return [];
  const { x0, x1, y, z0, z1 } = MLR_SIGN, out = [], fc = MOTION.enter(T, C.Cobalt + 0.4, C.Cobalt + 1.4);
  const bp = MOTION.settle(T, st + 0.5, st + 0.95), dz = (1 - bp) * 3, bo = MOTION.enter(T, st + 0.5, st + 0.6);
  [x0 + 1.4, x1 - 1.4].forEach((px) => box(out, c, [px - 0.2, px + 0.2, y + 0.3, y + 0.7, 0, (z1 - 0.4) * pp], 0.62, fc > 0 ? { rgb: mix(duo(150), EC.ink, fc) } : undefined));
  if (bo <= 0) return out;
  box(out, c, [x0, x1, y, y + 0.3, z0 + dz, z1 + dz], 0.85, { o: bo });
  out.push({ d: poly(c, [[x0, y, z1 + dz], [x1, y, z1 + dz], [x1, y, z0 + dz], [x0, y, z0 + dz]]), f: rgb(EC.surface), s: INK, w: 1.4, o: bo });
  const l1 = MOTION.enter(T, st + 0.9, st + 1.3), l2 = MOTION.enter(T, st + 1.2, st + 1.6), l3 = MOTION.enter(T, st + 1.5, st + 1.9);
  const acc = fc > 0 ? rgb(mix(EC.ink, EC.accent, fc)) : rgb(EC.ink);
  out.push({ node: (
    <g transform={'matrix(' + planeMatrix(c, x0, y - 0.01, z1 + dz) + ')'} opacity={bo}>
      <rect x="0" y="0" width="900" height="110" fill={rgb(EC.ink)} />
      <text x="50" y="74" fontFamily={ECF.label} fontWeight={500} fontSize="54" letterSpacing="9" fill={rgb(EC.paper)} opacity={l1}>COMING SOON</text>
      <text x="48" y="258" fontFamily={ECF.display} fontWeight={700} fontSize="108" fill={rgb(EC.ink)} opacity={l2}>MyLiveResi<tspan fill={acc}>.app</tspan></text>
      <rect x="50" y="314" width={800 * l3} height="5" fill={acc} />
      <text x="50" y="404" fontFamily={ECF.sans} fontSize="36" fill={rgb(EC.muted)} opacity={l3}>Live résumés, built from your real work.</text>
    </g>
  ) });
  return out;
}

function resumeObjects(c, T, C, hi, over, labels) {
  if (!(T > C.Lookout)) return;
  const fin = (k) => MOTION.enter(T, C.Cobalt + 0.2 + k * 0.22, C.Cobalt + 1.2 + k * 0.22);
  const coreD = D(c, RS.x, RS.y, CORE_Z0), core = coreItems(c, T, C, fin(3));
  if (core.length) hi.push({ d: coreD, items: core });
  DECKS.forEach((d) => {
    const s = deckState(T, C, d);
    if (!s) return;
    const rm = CORE_H * 0.92 + s.L / 2;
    hi.push({ d: Math.min(D(c, RS.x + Math.cos(s.a) * rm, RS.y + Math.sin(s.a) * rm, s.z), coreD - 0.01), items: deckItems(c, T, d, s, fin(d.k)) });
  });
  const sgn = mlrSign(c, T, C);
  if (sgn.length) hi.push({ d: D(c, (MLR_SIGN.x0 + MLR_SIGN.x1) / 2, MLR_SIGN.y, 4), items: sgn });
  const back = [], mid = [], front = [], pD = D(c, RS.x, RS.y, CORE_TOP);
  pavilion(c, T, C, fin(4), back, mid, front);
  if (back.length) hi.push({ d: pD, items: back });
  if (mid.length) hi.push({ d: pD - 0.001, items: mid });
  if (front.length) hi.push({ d: pD - 0.002, items: front });
  RS_LAMPS.forEach(([u, y], k) => {
    const p = MOTION.settle(T, C.Cobalt + 1.0 + k * 0.08, C.Cobalt + 1.4 + k * 0.08);
    if (p <= 0) return;
    const it = [], x = RS.x + u, h = 4 * Math.min(p, 1.04);
    box(it, c, [x - 0.1, x + 0.1, y - 0.1, y + 0.1, 0, h], 1, { rgb: EC.ink });
    box(it, c, [x - 0.35, x + 0.35, y - 0.35, y + 0.35, h, h + 0.22], 1, { rgb: EC.accent });
    hi.push({ d: D(c, x, y, 2), items: it });
  });
  for (let j = 0; j < 4; j++) {
    const st = C.Recruiters + 0.2 + j * 0.5;
    const w = walk(T, st, [[RS.x - 0.9 + j * 0.6, -8, 0], [RS.x - 0.9 + j * 0.6, RS.y - PLINTH_R - 0.3, 0], [RS.x - 1.2 + j * 0.8, RS.y - PLINTH_R + 0.7, 0.6], [RS.x - 1.2 + j * 0.8, RS.y - CORE_H - 0.5, 0.6]], 4.2);
    if (!w) continue;
    const o = Math.min(1, (T - st) / 0.35, (w.len * (1 - w.u)) / 0.8);
    if (o <= 0) continue;
    const qv = P(c, w.pv[0], w.pv[1], w.pv[2]), q = P(c, w.p[0], w.p[1], w.p[2]);
    hi.push({ d: D(c, w.p[0], w.p[1], 0.6), items: [{ node: person('rc' + j, q, c.s * c.lk * 1.6, o, { walk: w.u < 1, ph: w.ph, col: REC_COLS[j], flip: q[0] < qv[0] - 0.01 }) }] });
  }
  resumeLinks(c, T, C, over, labels);
  const fc = fin(4), zl = CORE_TOP + 0.5 + ASK_COLH * 0.6, cq = P(c, RS.x, RS.y, zl);
  if (labels) FACETS.forEach(([name, sx, sy], k) => {
    const lo = MOTION.enter(T, C.Facets + 0.9 + k * 0.5, C.Facets + 1.3 + k * 0.5) * (1 - MOTION.enter(T, C.Recruiters, C.Recruiters + 0.5));
    if (lo <= 0) return;
    const q = P(c, RS.x + sx * (ASK_HALF - 0.45), RS.y + sy * (ASK_HALF - 0.45), zl), dx = q[0] - cq[0], dy = q[1] - cq[1], m = Math.hypot(dx, dy) || 1;
    over.push(<text key={'rsf' + k} x={q[0] + (dx / m) * 74} y={q[1] + (dy / m) * 34 + 6} textAnchor="middle" fontFamily={ECF.label} fontWeight={500} fontSize={17} letterSpacing="0.7" fill={fc > 0 ? rgb(mix(duo(30), EC.accent, fc)) : INK} opacity={lo} stroke={GBG.c} strokeWidth={5} paintOrder="stroke">{name}</text>);
  });
  const bf = 1 - MOTION.enter(T, C.Hired + 0.2, C.Hired + 0.7);
  const qo = MOTION.enter(T, C.Recruiters + 1.6, C.Recruiters + 2.0) * bf, ao = MOTION.enter(T, C.Recruiters + 2.6, C.Recruiters + 3.0) * bf;
  if (qo > 0) over.push(ecBubble('rsq', P(c, RS.x + 1, RS.y - PLINTH_R + 1, 2.2), 36, -6, 'RECRUITER', 'Does Quantlay actually run?', null, qo));
  if (ao > 0) over.push(ecBubble('rsa', P(c, RS.x + ASK_HALF - 0.5, RS.y - ASK_HALF + 0.5, CORE_TOP + 2.6), 40, -10, 'ASK · FROM APPROVED CLAIMS', 'Yes. Five models on a three-node cluster.', '↳ quantlay.world', ao));
}

// ── Estate console: the utility yard ────────────────────────────────────────
// Tokens from estate-dashboard lib/theme/estate_theme.dart; type: Archivo, Newsreader, IBM Plex Mono.
const UY = { x: 160, y: 6 };
const ES = { ground: [251, 250, 247], paper: [255, 255, 255], quiet: [239, 236, 230], hairline: [227, 223, 215], border: [217, 213, 205], ink: [42, 40, 37], muted: [110, 106, 99], tonal: [220, 215, 205], ember: [200, 65, 43], sea: [47, 95, 138], brass: [176, 137, 47], ok: [46, 125, 79] };
const ES_NODE = [[42, 127, 140], [122, 78, 155], [91, 127, 42], [74, 95, 168], [47, 95, 138]];
const ES_CAP = { k: '500 20px ' + QFONT.mono, kt: '2px', kc: rgb(ES.muted), h: '500 68px/1.05 ' + QFONT.serif, ht: '0', hc: rgb(ES.ink), b: '400 26px/1.5 ' + QFONT.sans, bc: rgb(ES.muted), it: '500 22px ' + QFONT.mono, is: '400 21px/1.5 ' + QFONT.sans, mark: rgb(ES.sea), ia: rgb(ES.ink), im: rgb(ES.muted) };
const ESTATE_URL = '#'; // the console's public visitor URL is still open
const eb = (out, c, u0, u1, v0, v1, z0, z1, tone, opt) => box(out, c, [UY.x + u0, UY.x + u1, UY.y + v0, UY.y + v1, z0, z1], tone, opt);
const eD = (c, u, v, z) => D(c, UY.x + u, UY.y + v, z);
const eP = (c, u, v, z) => P(c, UY.x + u, UY.y + v, z);
const etone = (f, g, col, o) => (f > 0 ? { rgb: mix(duo(g), col, f), o } : o == null ? undefined : { o });
const SERVICES = ['public-dns', 'entra-id', 'hub-fw', 'vpn-gw', 'lb-web', 'web-svc', 'api-svc', 'redis-api', 'events', 'sql-prod', 'dbx-etl', 'adls-lake'];
const CABS = SERVICES.map((name, k) => ({ name, k, u: 5 + (k % 4) * 3, v: -4.5 + Math.floor(k / 4) * 4.5, st: name === 'api-svc' ? 'bad' : name === 'sql-prod' ? 'warn' : 'ok' }));
const TRENCHES = [
  { pts: [[144.5, 11], [97, 16]], at: 0.0, meter: true },
  { pts: [[146, -2], [146, -10], [44, -10]], at: 0.3, meter: false },
  { pts: [[44, -10], [33, -10], [13.4, -4.5]], at: 1.9, meter: true },
  { pts: [[44, -10], [44, -73], [42.6, -75.5]], at: 2.0, meter: true },
  { pts: [[150, -2], [150, -30], [136, -30]], at: 0.6, meter: true },
];
const FENCE = [[[-16, -8], [-1.4, -8]], [[3.0, -8], [16, -8]], [[16, -8], [16, 16]], [[16, 16], [-16, 16]], [[-16, 16], [-16, -8]]];
const ES_SITES = [
  { name: 'agent-harness', x: 0, y: 4, r: 30, b: [-32, 32, -12.6, 26], path: 'K3S › AGENT-HARNESS', read: 'thr 320/s · p99 140 ms' },
  { name: 'quantlay', x: 4, y: -76, r: 46, b: [-40, 80, -110, -40], path: 'K3S › QUANTLAY', read: 'thr 1.8k/s · p99 210 ms' },
  { name: 'axis-learning', x: 112, y: -50, r: 28, b: [92, 146, -78, -23.4], path: 'K3S › AXIS-LEARNING', read: 'thr 210/s · p99 38 ms' },
  { name: 'myliveresi', x: 80, y: 18, r: 16, b: [64, 96, 2, 34], path: 'K3S › PERSONAL', read: 'thr 60/s · p99 120 ms' },
  { name: 'estate-console', x: 160, y: 10, r: 18, b: [144, 176, -14, 22], path: 'K3S › QUANTLAY-OPS', read: 'SOURCES 9/9 · 1 needs you' },
];

function esBubble(key, q, dx, dy, eyebrow, text, o) {
  const w = Math.max(text.length * 12.2, eyebrow.length * 9.6) + 44, hh = 88, x = inVis(q[0] + dx, w), y = q[1] + dy - hh + (1 - o) * 10;
  return (
    <g key={key} opacity={o}>
      <path d={'M' + f1(q[0]) + ' ' + f1(q[1]) + 'L' + f1(x + 20) + ' ' + f1(y + hh)} stroke={rgb(ES.muted)} strokeWidth={1.4} />
      <circle cx={q[0]} cy={q[1]} r={3.5} fill={rgb(ES.sea)} />
      <g transform={'translate(' + f1(x) + ' ' + f1(y) + ')'}>
        <rect width={w} height={hh} rx={8} fill={rgb(ES.paper)} stroke={rgb(ES.border)} strokeWidth={1.5} />
        <text x={20} y={32} fontFamily={QFONT.mono} fontSize={14} letterSpacing="1.4" fill={rgb(ES.muted)}>{eyebrow}</text>
        <text x={20} y={64} fontFamily={QFONT.mono} fontSize={21} fontWeight={500} fill={rgb(ES.ink)}>{text}</text>
      </g>
    </g>
  );
}

function estateFlats(c, T, C, flats) {
  if (!(T > C.Estate)) return;
  const E = C.Estate, fM = MOTION.enter(T, C.Map + 0.2, C.Map + 1.4);
  const gp = MOTION.enter(T, E + 1.2, E + 2.4) * (1 - MOTION.enter(T, C.Map + 0.2, C.Map + 1.0));
  if (gp > 0) {
    let d = '';
    for (let k = -20; k <= 20; k += 4) d += pl(c, [[UY.x + k, UY.y - 20, 0.01], [UY.x + k, UY.y + 20, 0.01]]) + pl(c, [[UY.x - 20, UY.y + k, 0.01], [UY.x + 20, UY.y + k, 0.01]]);
    flats.push({ d, s: INK, w: 1, o: 0.08 * gp });
  }
  const dp = MOTION.enter(T, E + 2.8, E + 3.8);
  if (dp > 0) flats.push({ d: poly(c, [[UY.x - 1.4, UY.y - 20.6, 0.014], [UY.x + 3, UY.y - 20.6, 0.014], [UY.x + 3, lerp(UY.y - 20.6, UY.y - 8, dp), 0.014], [UY.x - 1.4, lerp(UY.y - 20.6, UY.y - 8, dp), 0.014]]), f: ecFill(fM, 222, ES.hairline), s: 'rgba(0,0,0,0.18)', w: 1 });
  const sv = MOTION.glide(T, E + 2.2, E + 4.0), svo = 1 - MOTION.enter(T, C.Switch + 0.8, C.Switch + 1.6);
  if (sv > 0 && svo > 0) flats.push({ d: pl(c, partial([[-16, -8], [16, -8], [16, 16], [-16, 16], [-16, -8]].map(([u, v]) => [UY.x + u, UY.y + v, 0.02]), sv)), s: INK, w: 1.6, dash: '10 7', o: svo });
  const pp = MOTION.enter(T, C.Switch, C.Switch + 0.6);
  if (pp > 0) flats.push({ d: poly(c, [[-16, -8], [16, -8], [16, 16], [-16, 16]].map(([u, v]) => [UY.x + u, UY.y + lerp(-8, v, pp), 0.016])), f: ecFill(fM, 228, ES.quiet), s: fM > 0 ? rgb(ES.border) : 'rgba(0,0,0,0.25)', w: 1 });
  if (fM > 0) boxShadow(flats, c, UY.x - 15.2, UY.x - 0.4, UY.y + 3.8, UY.y + 13.2, 7.6, 0.02, 0.09 * fM);
  TRENCHES.forEach((tr) => {
    const t0 = C.Trench + tr.at, cut = MOTION.glide(T, t0, t0 + 1.6);
    if (cut <= 0) return;
    const pts = tr.pts.map(([x, y]) => [x, y, 0.02]), bf = MOTION.enter(T, t0 + 2.2, t0 + 2.8), lay = MOTION.glide(T, t0 + 0.6, t0 + 2.2);
    flats.push({ d: pl(c, partial(pts, cut)), s: fM > 0 ? rgb(mix(duo(168), ES.tonal, fM)) : gray(lerp(70, 168, bf)), w: Math.max(3, 0.9 * c.s) });
    if (lay > 0) flats.push({ d: pl(c, partial(pts, lay)), s: fM > 0 ? rgb(mix(duo(60), ES.sea, fM)) : gray(lerp(235, 60, bf)), w: Math.max(1.6, 0.22 * c.s) });
  });
}

function estateYard(c, T, C, hi, over, labels) {
  if (!(T > C.Estate)) return;
  const fM = MOTION.enter(T, C.Map + 0.2, C.Map + 1.4), INKF = fM > 0 ? rgb(mix(duo(30), ES.ink, fM)) : INK;
  TRENCHES.forEach((tr, k) => {
    if (!tr.meter) return;
    const t0 = C.Trench + tr.at, p = MOTION.settle(T, t0 + 2.2, t0 + 2.6);
    if (p <= 0) return;
    const [x, y] = tr.pts[tr.pts.length - 1], it = [], hgt = 1.5 * Math.min(p, 1.05);
    box(it, c, [x - 0.45, x + 0.45, y - 0.45, y + 0.45, 0, hgt], 0.9, etone(fM, 232, ES.paper));
    const on = MOTION.enter(T, t0 + 2.6, t0 + 2.8);
    if (on > 0) box(it, c, [x - 0.2, x + 0.2, y - 0.2, y + 0.2, hgt, hgt + 0.18], 1, { rgb: fM > 0 ? mix(duo(250), ES.sea, fM) : duo(250), o: on });
    hi.push({ d: D(c, x, y, 0.8), items: it });
  });
  const fp = MOTION.glide(T, C.Switch + 0.3, C.Switch + 1.5);
  if (fp > 0) FENCE.forEach(([A, B], k) => {
    const L = Math.hypot(B[0] - A[0], B[1] - A[1]), n = Math.floor((L * fp) / 2), E = [lerp(A[0], B[0], fp), lerp(A[1], B[1], fp)];
    let d = pl(c, [[UY.x + A[0], UY.y + A[1], 1.0], [UY.x + E[0], UY.y + E[1], 1.0]]) + pl(c, [[UY.x + A[0], UY.y + A[1], 1.9], [UY.x + E[0], UY.y + E[1], 1.9]]);
    for (let i = 0; i <= n; i++) { const f = Math.min(1, (i * 2) / L), q = [lerp(A[0], B[0], f), lerp(A[1], B[1], f)]; d += pl(c, [[UY.x + q[0], UY.y + q[1], 0], [UY.x + q[0], UY.y + q[1], 2.0]]); }
    hi.push({ d: eD(c, (A[0] + B[0]) / 2, (A[1] + B[1]) / 2, 1), items: [{ d, s: INKF, w: 1, o: 0.7 }] });
  });
  CABS.forEach((cb) => {
    const st = C.Switch + 0.7 + cb.k * 0.11, p = MOTION.settle(T, st, st + 0.4);
    if (p <= 0) return;
    const it = [], dz = (1 - p) * 3;
    eb(it, c, cb.u - 1.1, cb.u + 1.1, cb.v - 0.7, cb.v + 0.7, 0.3 + dz, 2.7 + dz, 0.9, etone(fM, 232, ES.paper, MOTION.enter(T, st, st + 0.1)));
    if (p > 0.95 && faces(c, [0, -1, 0])) { let d = ''; for (let i = 0; i < 3; i++) { const z = 1.1 + i * 0.4; d += pl(c, [[UY.x + cb.u - 0.7, UY.y + cb.v - 0.72, z], [UY.x + cb.u + 0.7, UY.y + cb.v - 0.72, z]]); } it.push({ d, s: INKF, w: 0.9, o: 0.5 }); }
    const lo = MOTION.enter(T, C.Switch + 2.2 + cb.k * 0.06, C.Switch + 2.4 + cb.k * 0.06);
    if (lo > 0) { const col = cb.st === 'bad' ? ES.ember : cb.st === 'warn' ? ES.brass : ES.ok, pulse = cb.st === 'bad' ? 0.55 + 0.45 * Math.sin(T * 6) : 1; eb(it, c, cb.u - 0.35, cb.u + 0.35, cb.v - 0.25, cb.v + 0.25, 2.7, 2.95, 1, { rgb: fM > 0 ? mix(duo(248), col, fM) : duo(248), o: lo * pulse }); }
    hi.push({ d: eD(c, cb.u, cb.v, 1.5), items: it });
    const lb = MOTION.enter(T, C.Switch + 2.4, C.Switch + 2.9) * (1 - MOTION.enter(T, C.Console, C.Console + 0.5));
    if (labels && lb > 0 && cb.st !== 'ok') {
      const q = eP(c, cb.u, cb.v, 2.95), bad = cb.st === 'bad', ex = q[0] + (bad ? 30 : -30), ey = q[1] + (bad ? 0 : -30);
      over.push(
        <g key={'escl' + cb.k} opacity={lb}>
          <path d={'M' + f1(q[0]) + ' ' + f1(q[1]) + 'L' + f1(ex) + ' ' + f1(ey)} stroke={INK} strokeWidth={1.3} />
          <circle cx={q[0]} cy={q[1]} r={3} fill={INK} />
          <text x={ex + (bad ? 6 : -6)} y={ey + 6} textAnchor={bad ? 'start' : 'end'} fontFamily={QFONT.mono} fontSize={17} fill={INK} stroke={GBG.c} strokeWidth={5} paintOrder="stroke">{bad ? 'api-svc · err 3.2%' : 'sql-prod · sat 92%'}</text>
        </g>
      );
    }
  });
  const K = C.Console, cbp = MOTION.settle(T, K + 0.1, K + 0.5);
  if (cbp > 0) {
    const it = [], wp = MOTION.enter(T, K + 2.0, K + 2.6);
    eb(it, c, -15.4, -0.2, 3.6, 13.4, 0, 0.4 * Math.min(cbp, 1.05), 0.9, etone(fM, 224, ES.quiet));
    if (wp < 1) for (let i = 0; i < 6; i++) for (let j = 0; j < 2; j++) {
      const u = -14.6 + i * 2.72, v = j ? 12.6 : 4.4, p = MOTION.glide(T, K + 0.4 + (i + j * 6) * 0.05, K + 1.0 + (i + j * 6) * 0.05);
      if (p > 0) eb(it, c, u - 0.15, u + 0.15, v - 0.15, v + 0.15, 0.4, 0.4 + 6.8 * p, 0.6);
    }
    const p1 = MOTION.settle(T, K + 1.2, K + 1.55);
    if (p1 > 0 && wp < 1) eb(it, c, -15, -0.6, 4, 13, 3.8 + (1 - p1) * 2, 4.1 + (1 - p1) * 2, 0.85);
    if (wp > 0) eb(it, c, -15, -0.6, 4, 13, 0.4, 7.2, 0.94, etone(fM, 242, ES.paper, wp));
    const p2 = MOTION.settle(T, K + 1.55, K + 1.9);
    if (p2 > 0) eb(it, c, -15.2, -0.4, 3.8, 13.2, 7.2 + (1 - p2) * 2, 7.6 + (1 - p2) * 2, 0.8, etone(fM, 200, ES.ink));
    if (wp > 0 && faces(c, [0, -1, 0])) {
      const y = UY.y + 3.97, X0 = UY.x - 14.6, X1 = UY.x - 1.0;
      it.push({ d: poly(c, [[X0, y, 0.9], [X1, y, 0.9], [X1, y, 6.9], [X0, y, 6.9]]), f: fM > 0 ? rgb(mix(duo(196), [186, 204, 222], fM)) : gray(196), s: INKF, w: 1, o: wp });
      let d = ''; for (let k = 1; k < 10; k++) { const x = lerp(X0, X1, k / 10); d += pl(c, [[x, y - 0.01, 0.9], [x, y - 0.01, 6.9]]); }
      d += pl(c, [[X0, y - 0.01, 3.9], [X1, y - 0.01, 3.9]]);
      it.push({ d, s: INKF, w: 0.9, o: 0.6 * wp });
    }
    const rs = MOTION.settle(T, K + 2.8, K + 3.4);
    if (rs > 0) {
      const g = Math.min(rs, 1.05);
      eb(it, c, -3.2, -2.9, 10.5, 10.8, 7.6, 7.6 + 3.2 * g, 0.6, etone(fM, 120, ES.ink));
      eb(it, c, -7.5, -5.5, 9.5, 11.5, 7.6, 7.6 + 1.2 * g, 0.88, etone(fM, 226, ES.quiet));
      eb(it, c, -12.5, -11, 10, 11.5, 7.6, 7.6 + 0.8 * g, 0.88, etone(fM, 226, ES.quiet));
    }
    const sg = MOTION.settle(T, C.Map + 0.6, C.Map + 1.1);
    if (sg > 0) {
      eb(it, c, -14.6, -7.4, 3.86, 3.96, 7.7, 8.9, 0.5, { rgb: ES.ink, o: Math.min(1, sg) });
      if (faces(c, [0, -1, 0])) it.push({ node: (
        <g transform={'matrix(' + planeMatrix(c, UY.x - 14.6, UY.y + 3.84, 8.9) + ')'} opacity={Math.min(1, sg)}>
          <text x="360" y="92" textAnchor="middle" fontFamily={QFONT.serif} fontSize="92" fontWeight="500" fill={rgb(ES.ground)}>Estate</text>
        </g>
      ) });
    }
    hi.push({ d: eD(c, -7.8, 8.5, 3), items: it });
  }
  const G = C.Writes, gh = MOTION.settle(T, G + 0.2, G + 0.6);
  if (gh > 0) {
    const it = [], g = Math.min(gh, 1.05);
    eb(it, c, 3.6, 6.2, -13.4, -10.8, 0, 2.6 * g, 0.92, etone(fM, 236, ES.paper));
    eb(it, c, 3.4, 6.4, -13.6, -10.6, 2.6 * g, 2.6 * g + 0.3, 0.7, etone(fM, 150, ES.brass));
    if (gh > 0.9 && faces(c, [0, -1, 0])) it.push({ d: poly(c, [[UY.x + 4.1, UY.y - 13.42, 1.0], [UY.x + 5.7, UY.y - 13.42, 1.0], [UY.x + 5.7, UY.y - 13.42, 2.0], [UY.x + 4.1, UY.y - 13.42, 2.0]]), f: fM > 0 ? rgb(mix(duo(190), [186, 204, 222], fM)) : gray(190), s: INKF, w: 0.9 });
    const bp = MOTION.settle(T, G + 0.5, G + 0.9);
    if (bp > 0) {
      eb(it, c, 3.0, 3.35, -12.2, -11.85, 0, 1.2 * Math.min(bp, 1.05), 0.6, etone(fM, 120, ES.ink));
      const up = MOTION.glide(T, G + 1.6, G + 2.0) * (1 - MOTION.glide(T, G + 2.7, G + 3.1)), a = up * 1.35, L = 4.3;
      const A = [UY.x + 3.17, UY.y - 12.02, 1.05], B = [A[0] - L * Math.cos(a), A[1], A[2] + L * Math.sin(a)];
      it.push({ d: pl(c, [A, lerp3(A, B, Math.min(1, bp))]), s: fM > 0 ? rgb(mix(duo(40), ES.ember, fM)) : INK, w: Math.max(3, 0.22 * c.s) });
    }
    hi.push({ d: eD(c, 4.9, -12.1, 1.3), items: it });
    const bo = MOTION.enter(T, G + 1.2, G + 1.6) * (1 - MOTION.enter(T, C.Map + 0.2, C.Map + 0.6));
    if (bo > 0) over.push(esBubble('espr', eP(c, 4.9, -12.1, 3.2), 34, -12, 'CHANGE · DRY RUN ✓', 'PR #214 opened', bo));
  }
}

function estateMap(c, T, C, over, dx = 0) {
  const wp = MOTION.enter(T, C.Map + 3.0, C.Map + 4.4);
  if (wp <= 0) return;
  const ink = rgb(ES.ink), mute = rgb(ES.muted);
  if (!FIT) over.push(<rect key="esw" x={0} y={0} width={W} height={H} fill={rgb(ES.ground)} opacity={0.86 * wp} />);
  ES_SITES.forEach((st, k) => {
    const bo = MOTION.enter(T, C.Map + 3.6 + k * 0.15, C.Map + 4.2 + k * 0.15), b = st.b;
    if (bo > 0) {
      over.push(<path key={'esb' + k} d={pl(c, [[b[0], b[2], 0], [b[1], b[2], 0], [b[1], b[3], 0], [b[0], b[3], 0], [b[0], b[2], 0]])} stroke={rgb(ES.border)} strokeWidth={1.4} strokeDasharray="6 5" fill="none" opacity={bo} />);
      const tl = P(c, b[0], b[3], 0);
      over.push(<text key={'esbl' + k} x={tl[0] + 6} y={tl[1] - 8} fontFamily={QFONT.mono} fontSize={13} letterSpacing="1.2" fill={mute} opacity={bo}>{st.path}</text>);
    }
    for (let r = 0; r < 3; r++) {
      const co = MOTION.enter(T, C.Map + 4.0 + k * 0.12 + r * 0.15, C.Map + 4.6 + k * 0.12 + r * 0.15);
      if (co <= 0) continue;
      const R = st.r * (0.5 + r * 0.25), pts = [];
      for (let a = 0; a <= 48; a++) { const t = (a / 48) * Math.PI * 2; pts.push([st.x + Math.cos(t) * R, st.y + Math.sin(t) * R * 0.85, 0]); }
      over.push(<path key={'esc' + k + '_' + r} d={pl(c, pts)} stroke={rgb(ES.tonal)} strokeWidth={1.2} fill="none" opacity={co} />);
    }
  });
  const fo = MOTION.enter(T, C.Map + 4.4, C.Map + 5.2);
  if (fo > 0) TRENCHES.forEach((tr, k) => over.push(<path key={'esf' + k} d={pl(c, tr.pts.map(([x, y]) => [x, y, 0]))} stroke={rgb(ES.sea)} strokeWidth={2.2} strokeDasharray="2 9" strokeDashoffset={-T * 26} strokeLinecap="round" fill="none" opacity={fo} />));
  ES_SITES.forEach((st, k) => {
    const so = MOTION.settle(T, C.Map + 4.6 + k * 0.18, C.Map + 5.0 + k * 0.18);
    if (so <= 0) return;
    const q = P(c, st.x, st.y, 0), r = 20 * Math.min(so, 1.1), alert = k === 4;
    over.push(
      <g key={'ess' + k} opacity={Math.min(1, so * 2)} style={{ pointerEvents: 'none' }}>
        <circle cx={q[0]} cy={q[1]} r={34} fill="transparent" />
        {!alert && so >= 1 && !REDUCED && (
          <circle cx={q[0]} cy={q[1]} r={r + 4} fill="none" stroke={rgb(ES_NODE[k])} strokeWidth={1.4} opacity={0}>
            <animate attributeName="r" values={(r + 4) + ';' + (r + 15)} dur="2.8s" begin={(k * 0.45).toFixed(2) + 's'} repeatCount="indefinite" />
            <animate attributeName="opacity" values="0.55;0" dur="2.8s" begin={(k * 0.45).toFixed(2) + 's'} repeatCount="indefinite" />
          </circle>
        )}
        {alert && <circle cx={q[0]} cy={q[1]} r={r + 6 + 8 * ((T * 0.8) % 1)} fill="none" stroke={rgb(ES.ember)} strokeWidth={1.6} opacity={1 - ((T * 0.8) % 1)} />}
        <circle cx={q[0]} cy={q[1]} r={r} fill={rgb(ES.paper)} stroke={ink} strokeWidth={2} />
        <circle cx={q[0]} cy={q[1]} r={r * 0.4} fill={rgb(alert ? ES.ember : ES_NODE[k])} />
        <text x={q[0] + 30} y={q[1] - 2} fontFamily={QFONT.mono} fontSize={18} fontWeight={500} fill={ink} stroke={rgb(ES.ground)} strokeWidth={4} paintOrder="stroke">{st.name}</text>
        <text x={q[0] + 30} y={q[1] + 20} fontFamily={QFONT.mono} fontSize={14} fill={mute} stroke={rgb(ES.ground)} strokeWidth={4} paintOrder="stroke">{st.read}</text>
      </g>
    );
  });
  over.push(
    <g key="esh" opacity={wp} transform={'translate(' + f1(dx) + ' 0)'}>
      <text x={760} y={64} fontFamily={QFONT.mono} fontSize={15} letterSpacing="2" fill={ink}>ESTATE · MAP · ALL SCOPES</text>
      <circle cx={1712} cy={59} r={5} fill={rgb(ES.ok)} />
      <text x={1860} y={64} textAnchor="end" fontFamily={QFONT.mono} fontSize={15} letterSpacing="2" fill={ink}>SOURCES 9/9</text>
      <path d="M760 82H1860" stroke={rgb(ES.hairline)} strokeWidth={1.5} />
      <text x={1860} y={1046} textAnchor="end" fontFamily={QFONT.mono} fontSize={13} letterSpacing="1.4" fill={mute}>VALUES ARE SIMULATED</text>
    </g>
  );
}

// ── Site plan: five plots, built in any order ───────────────────────────
const NONE = [];
const ACTS = [
  { id: 'harness', n: '01', name: 'The harness', line: 'Models, a gateway and sandboxes, under one office.', headline: 'The harness, from the ground _up.', start: 'Site', finale: 'Clean', end: 'Recede', ft: 1.7, gs: 1.0 },
  { id: 'quantlay', n: '02', name: 'Quantlay', line: 'Football forecasts, on the same cluster.', headline: 'A stadium for every _forecast.', start: 'Recede', finale: 'Strike', end: 'Campus', ft: 3.5, gs: 1.0 },
  { id: 'axis', n: '03', name: 'Axis Learning', line: 'A study guide every week, reviewed live.', headline: 'A campus that grows with _her.', start: 'Campus', finale: 'Finish', end: 'Lookout', ft: 4.2, gs: 1.0 },
  { id: 'resi', n: '04', name: 'MyLiveResi.app', line: 'Live résumés from real work. Coming soon.', headline: 'A résumé you can _ask.', start: 'Lookout', finale: 'Cobalt', end: 'Estate', ft: 4.8, gs: 2.0 },
  { id: 'estate', n: '05', name: 'Estate console', line: 'The platform engineer’s view of all of it.', headline: 'The ground under _everything.', start: 'Estate', finale: 'Map', end: null, ft: 4.4, gs: 1.5 },
];
const ACT_BY = {};
ACTS.forEach((a) => { ACT_BY[a.id] = a; });
// Explore demo = the running thing. This page is only the animation: nothing here opens another page of this site but the
// landing (the harness's notes, and the live résumé) and the console's visitor view, on this origin.
const ACT_LINKS = {
  harness: { demo: '/#notes', label: 'Read the notes' },
  quantlay: { demo: 'https://quantlay.world' },
  axis: { demo: 'https://axis-learning.app/demo/' },
  resi: { demo: '/' },
  estate: { demo: '/console/?demo=tour&from=resume' },
};
const actStart = (a, C) => C[a.start] || 0;
const actEnd = (a, C, dur) => (a.end && C[a.end] != null ? C[a.end] : dur);
const builtT = (a, C) => (a.id === 'estate' ? C.Map + 2.9 : C[a.end] - 0.01);
function actTimes(TG, C, pick, built) {
  const o = {};
  ACTS.forEach((a) => {
    const b = built.indexOf(a.id) >= 0;
    if (pick && pick.act !== 'all' && pick.act !== a.id) o[a.id] = b ? builtT(a, C) : actStart(a, C) - 0.01;
    else if (pick && pick.act === a.id) o[a.id] = TG;
    else o[a.id] = TG;
  });
  return o;
}
function actAt(T, C) { for (let i = ACTS.length - 1; i > 0; i--) if (T >= actStart(ACTS[i], C)) return ACTS[i].id; return ACTS[0].id; }
// The scroll's pacing (specs/Landing UX Review.dc.html, 7 October 2026: "about 28 screens at one steady rate; trim act
// 1", "scroll drives the finales, with a 1.5 s assist", "the ending appears on arrival", "picked plots: no 1.4×"). The
// design gave 52 screens, act 1 a third of them, and each finale under two screens for 15–25 s of play that ran on its
// own once scrolling stopped, which on a phone, where every swipe ends in a stop, read as a page moving at a snail's
// pace. Now every build scrolls at one rate of story per screen, each finale has a short stretch of its own that scroll
// drives too, and the ending a last step. A plan's segments are [y0, y1, t0, t1, kind] in vh of scrolling: kind 0
// scrolls the story; 1 is a finale (resting inside one eases on to its next key moment over PACE.assist seconds); 2 is
// the ending: the point of view coming in, after which the estate's map plays on by itself, behind it and the way back.
const PACE = { build: 0.086, finale: 125, ending: 40, assist: 1.5 };
// The end of the visit, after the estate's Map cue: the point of view comes in (its caption, in captionList) and its
// words are in END.read later. The way back shows then, while the map keeps moving behind both (the review: "bring in
// the point of view and the end bar within 2 s of arriving, while the map keeps animating behind").
const END = { pov: 8.8, read: 1.4 };
const povAt = (C) => C.Map + END.pov;
// where a picked plot's end bar shows, or the full story's (a: null)
const endAt = (a, C, dur) => (a && a.end ? actEnd(a, C, dur) - 0.45 : povAt(C) + 1.0);
function scrollPlan(C, dur, act) {
  const segs = [];
  let y = 0;
  const add = (t0, t1, vh, kind) => { if (t1 > t0 && vh > 0) { segs.push([y, y + vh, t0, t1, kind]); y += vh; } };
  (act ? [act] : ACTS).forEach((a, i) => {
    const s0 = !act && i === 0 ? 0 : actStart(a, C), f = C[a.finale];
    add(s0, f, (f - s0) / PACE.build, 0);
    if (a.end) add(f, actEnd(a, C, dur) - (act ? 0.12 : 0), PACE.finale, 1);
    else { add(f, povAt(C), Math.min(PACE.finale, (povAt(C) - f) / 0.12), 1); add(povAt(C), Math.min(dur, povAt(C) + END.read), PACE.ending, 2); }
  });
  return { segs, total: y };
}
// a story time's place in a plan, in vh of scrolling
function planY(plan, t) {
  for (const g of plan.segs) if (t <= g[3]) return g[0] + Math.max(0, Math.min(1, (t - g[2]) / (g[3] - g[2]))) * (g[1] - g[0]);
  return plan.total;
}
// a finale's key moments: the scenes, sub-cues and captions (extra) that start inside it, then its end
const keyMoments = (C, t0, t1, extra = NONE) => Array.from(new Set(Object.values(C).concat(extra).filter((v) => v > t0 + 0.05 && v < t1 - 0.05).concat(t1))).sort((x, y) => x - y);
// Reduced motion: the still the scene holds for a playhead T. The site plan at the start; then each build's finished
// frame (builtT, as the plan draws a built plot), the estate's being the visit's last; a picked plot opens on its first.
function stillT(T, C, pick, dur) {
  const fa = pick && pick.act !== 'all' ? ACT_BY[pick.act] : null;
  if (!fa && T < 0.6) return 0;
  if (fa && T < actStart(fa, C) + 0.35) return actStart(fa, C);
  const a = fa || ACT_BY[actAt(T, C)];
  return a.end ? builtT(a, C) : dur;
}
// Reduced motion: the caption the visit is in, or the last one before it, as it stands once its words are in.
function settledT(T, items) {
  const its = items.filter((it) => it && isFinite(+it.at)).sort((a, b) => a.at - b.at);
  let k = -1;
  for (let i = 0; i < its.length; i++) { if (T >= its[i].at) k = i; else break; }
  if (k < 0) return T;
  const it = its[k], p = (it.text && it.text.props) || {};
  let s = 1.2;
  if (p.items && p.items.length) s = Math.max(s, p.items[p.items.length - 1].at - it.at + 0.6);
  if (p.cta) s = Math.max(s, p.cta.at - it.at + 0.8);
  if (it.text && it.text.type === PovCap) s = 1.6;
  const until = typeof it.until === 'number' && isFinite(it.until) ? it.until : its[k + 1] ? its[k + 1].at : Infinity;
  return Math.max(it.at + 0.2, Math.min(it.at + s, until - 0.2));
}
// The captions. With reduced motion they show as they stand (settledT), whatever still the scene holds.
function HeldCaptions({ comp, items, style }) {
  if (!REDUCED) return <Captions items={items} style={style} />;
  return <CompositionContext.Provider value={Object.assign({}, comp, { T: settledT(comp.T, items) })}><Captions items={items} style={style} /></CompositionContext.Provider>;
}
// Neutral surfaces from each platform's tokens; the effect each one arrives with.
const ACT_BG = { harness: EC.paper, quantlay: QL.bone, axis: AXT.high, resi: EC.surface, estate: ES.quiet };
const ACT_FX = { harness: 'iso', quantlay: 'horizon', axis: 'mask', resi: 'zdepth', estate: 'shear' };
const BG_WIPE = 2.6;
function bgState(TG, C, pick, fly) {
  const solid = (id) => ({ from: id, to: id, u: 1 });
  let from, to, u, cam0, cam1;
  if (fly && fly.p < 1 && fly.bg) {
    to = fly.to || (pick && pick.act !== 'all' ? pick.act : 'harness'); from = fly.bg; u = fly.p;
    if (from === to) return solid(to);
    cam0 = camFromParams(fly.from); cam1 = camFromParams(camParamsFor(TG, C, pick, null));
  } else if (pick && pick.act !== 'all') return solid(pick.act);
  else {
    let i = ACTS.length - 1;
    while (i > 0 && !(TG >= actStart(ACTS[i], C))) i--;
    if (i === 0) return solid('harness');
    const b = actStart(ACTS[i], C);
    u = (TG - b) / BG_WIPE;
    if (u >= 1) return solid(ACTS[i].id);
    from = ACTS[i - 1].id; to = ACTS[i].id;
    cam0 = camFromParams(camParams(b, C)); cam1 = camFromParams(camParams(b + BG_WIPE, C));
  }
  const P0 = PLOT[to], q0 = P(cam0, P0.cx, P0.cy, 0), q1 = P(cam1, P0.cx, P0.cy, 0);
  let dx = q1[0] - q0[0], dy = q1[1] - q0[1], m = Math.hypot(dx, dy);
  if (m < 40) { dx = 0; dy = -1; m = 1; }
  return { from, to, u: Math.max(0, Math.min(1, u)), dir: [dx / m, dy / m], A: [Math.max(0, Math.min(W, q1[0])), Math.max(0, Math.min(H, q1[1]))] };
}
const ptsD = (pts) => 'M' + pts.map((p) => f1(p[0]) + ' ' + f1(p[1])).join('L') + 'Z';
function halfPlane(dd, e, skew, cx, cy, L) {
  const n = [-dd[1], dd[0]], c0 = cx * dd[0] + cy * dd[1], E0 = [cx + dd[0] * (e - c0), cy + dd[1] * (e - c0)];
  const a = [E0[0] + n[0] * L + dd[0] * skew * L, E0[1] + n[1] * L + dd[1] * skew * L], b = [E0[0] - n[0] * L - dd[0] * skew * L, E0[1] - n[1] * L - dd[1] * skew * L];
  return { d: ptsD([a, b, [b[0] - dd[0] * 2 * L, b[1] - dd[1] * 2 * L], [a[0] - dd[0] * 2 * L, a[1] - dd[1] * 2 * L]]), line: 'M' + f1(a[0]) + ' ' + f1(a[1]) + 'L' + f1(b[0]) + ' ' + f1(b[1]) };
}
function bgFx(bg, uid, ext) {
  const X0 = ext ? ext[0] : 0, Y0 = ext ? ext[1] : 0, X1 = ext ? ext[2] : W, Y1 = ext ? ext[3] : H, EW = X1 - X0, EH = Y1 - Y0, CX = (X0 + X1) / 2, CY = (Y0 + Y1) / 2, L = 4200 + EW + EH;
  const cA = ACT_BG[bg.from], cB = ACT_BG[bg.to], full = (col) => <rect key="bg" x={X0 - 60} y={Y0 - 60} width={EW + 120} height={EH + 120} fill={rgb(col)} />;
  if (bg.from === bg.to || bg.u >= 1) return [full(cB)];
  if (bg.u <= 0) return [full(cA)];
  const u = bg.u, d = bg.dir, A = bg.A, B = rgb(cB), E = rgb(mix(cB, EC.ink, 0.055)), fx = ACT_FX[bg.to], out = [full(cA)];
  const CORN = [[X0, Y0], [X1, Y0], [X1, Y1], [X0, Y1]];
  const span = (dd) => { const v = CORN.map((p) => p[0] * dd[0] + p[1] * dd[1]); return [Math.min(...v), Math.max(...v)]; };
  if (fx === 'iso' || fx === 'shear') {
    const dd = fx === 'iso' ? [(Math.sign(d[0]) || 1) * Math.SQRT1_2, (Math.sign(d[1]) || 1) * Math.SQRT1_2] : d;
    const ez = MOTION.glide(u, 0, 1), sp = span(dd), e = lerp(sp[0] - 160, sp[1] + 160, ez);
    const sk = fx === 'shear' ? 0.1 * (MOTION.glide(Math.min(1, u + 0.02), 0, 1) - MOTION.glide(Math.max(0, u - 0.02), 0, 1)) / 0.04 : 0;
    const hp = (ee) => halfPlane(dd, ee, sk, CX, CY, L), front = hp(e), back = hp(e - 70);
    out.push(<path key="f" d={front.d} fill={E} />, <path key="b" d={back.d} fill={B} />);
    if (fx === 'shear') [120, 176, 256].forEach((g, k) => out.push(<path key={'r' + k} d={hp(e - g).line} stroke={E} strokeWidth={1.5} opacity={[0.6, 0.38, 0.2][k]} fill="none" />));
    else {
      const NK = Math.ceil((EW + EH) / 64) + 2;
      const gl = [[0.866, 0.5], [0.866, -0.5]].map((t) => { const nn = [-t[1], t[0]], o2 = 96 * ez * (dd[0] * nn[0] + dd[1] * nn[1]); let p = ''; for (let k = -NK; k <= NK; k++) { const r = k * 64 + o2, q = [CX + nn[0] * r, CY + nn[1] * r]; p += 'M' + f1(q[0] - t[0] * L) + ' ' + f1(q[1] - t[1] * L) + 'L' + f1(q[0] + t[0] * L) + ' ' + f1(q[1] + t[1] * L); } return p; }).join('');
      out.push(<clipPath key="cp" id={'hb-bgc-' + uid}><path d={back.d} /></clipPath>, <path key="g" d={gl} stroke={E} strokeWidth={1} opacity={0.55} fill="none" clipPath={'url(#hb-bgc-' + uid + ')'} />);
    }
  } else if (fx === 'horizon') {
    const ez = MOTION.glide(u, 0, 1), up = d[1] <= 0, yt = lerp(Y1 + 40, Y0 - 180, ez), ins = (1 - ez) * 480, tl = d[0] * 100 * (1 - ez);
    const tz = (dy) => [[X0 - 80, Y1 + 80], [X1 + 80, Y1 + 80], [X1 + 80 - ins, yt + dy + tl], [X0 - 80 + ins, yt + dy - tl]];
    const fl = (pts) => (up ? pts : pts.map((p) => [p[0], Y0 + Y1 - p[1]]));
    out.push(<path key="f" d={ptsD(fl(tz(0)))} fill={E} />, <path key="b" d={ptsD(fl(tz(56)))} fill={B} />);
  } else if (fx === 'mask') {
    const ez = MOTION.enter(u, 0, 1), c0 = [A[0] - d[0] * 260 + d[0] * 180 * ez, A[1] - d[1] * 260 + d[1] * 180 * ez];
    const r = ez * (Math.max(...CORN.map((p) => Math.hypot(p[0] - c0[0], p[1] - c0[1]))) + 60);
    out.push(<circle key="f" cx={c0[0]} cy={c0[1]} r={r} fill={E} />);
    if (r > 24) out.push(<circle key="b" cx={c0[0]} cy={c0[1]} r={r - 22} fill={B} />);
  } else {
    const ez = MOTION.glide(u, 0, 1), sc = Math.exp(lerp(Math.log(0.06), Math.log(2.5 * Math.max(EW / W, EH / H)), ez)), cz = [lerp(A[0], CX, ez), lerp(A[1], CY, ez)];
    const w = W * sc, h = H * sc, rx = Math.max(6, 24 * sc);
    out.push(<rect key="f" x={cz[0] - w / 2 - 14} y={cz[1] - h / 2 - 14} width={w + 28} height={h + 28} rx={rx + 10} fill={E} />, <rect key="b" x={cz[0] - w / 2} y={cz[1] - h / 2} width={w} height={h} rx={rx} fill={B} />);
  }
  return out;
}
// The viewport frame: a soft-edged window (one mask = horizontal × vertical feathers).
const FR_IN = { harness: [34, 56], quantlay: [14, 104], axis: [56, 44], resi: [150, 26], estate: [26, 84] };
function frameDefs(sfx, fr, ext, FE) {
  const fx = Math.min(0.49, FE / Math.max(1, fr[2] - fr[0])), fy = Math.min(0.49, FE / Math.max(1, fr[3] - fr[1]));
  const bx = ext[0] - 600, by = ext[1] - 600, bw = ext[2] - ext[0] + 1200, bh = ext[3] - ext[1] + 1200;
  const st = (o) => [<stop key="a" offset={0} stopColor="#fff" stopOpacity={0} />, <stop key="b" offset={o} stopColor="#fff" stopOpacity={1} />, <stop key="c" offset={1 - o} stopColor="#fff" stopOpacity={1} />, <stop key="d" offset={1} stopColor="#fff" stopOpacity={0} />];
  return [
    <linearGradient key="gh" id={'hb-fh' + sfx} gradientUnits="userSpaceOnUse" x1={fr[0]} y1={0} x2={fr[2]} y2={0}>{st(fx)}</linearGradient>,
    <linearGradient key="gv" id={'hb-fv' + sfx} gradientUnits="userSpaceOnUse" x1={0} y1={fr[1]} x2={0} y2={fr[3]}>{st(fy)}</linearGradient>,
    <mask key="mv" id={'hb-frameV' + sfx} maskUnits="userSpaceOnUse" x={bx} y={by} width={bw} height={bh}><rect x={bx} y={by} width={bw} height={bh} fill={'url(#hb-fv' + sfx + ')'} /></mask>,
    <mask key="mf" id={'hb-frame' + sfx} maskUnits="userSpaceOnUse" x={bx} y={by} width={bw} height={bh}><g mask={'url(#hb-frameV' + sfx + ')'}><rect x={bx} y={by} width={bw} height={bh} fill={'url(#hb-fh' + sfx + ')'} /></g></mask>,
  ];
}
function boxShadow(flats, c, x0, x1, y0, y1, Hh, z, o) {
  const k = Hh / LIGHT[2], dx = -LIGHT[0] * k, dy = -LIGHT[1] * k;
  flats.push({ d: poly(c, [[x0, y0, z], [x1, y0, z], [x1 + dx, y0 + dy, z], [x1 + dx, y1 + dy, z], [x0 + dx, y1 + dy, z], [x0, y1, z]]), f: '#14201a', o });
}
const BP = { line: 'rgb(30,107,58)', soft: 'rgb(225,236,224)' };
function stadGhost(it, c, o, w) {
  const N = 48, top = [], inner = [];
  for (let k = 0; k <= N; k++) { const t = (k / N) * Math.PI * 2, p = sup(t, FACADE_D), q = sup(-t, 11); top.push([p[0], p[1], 12.8]); inner.push([q[0], q[1], 12.8]); }
  it.push({ d: poly(c, top) + poly(c, inner), f: BP.soft, fr: 'evenodd', o: 0.4 * o });
  let d = pl(c, top) + pl(c, inner);
  for (let k = 0; k < 16; k++) { const p = sup((k / 16) * Math.PI * 2, FACADE_D); d += pl(c, [[p[0], p[1], 0], [p[0], p[1], 12.8]]); }
  LIGHTS.forEach((L) => { d += pl(c, [[L[0], L[1], 0], [L[0], L[1], 24]]) + pl(c, [[L[0] - 1.6, L[1], 24], [L[0] + 1.6, L[1], 24]]); });
  it.push({ d, s: BP.line, w, o: 0.8 * o });
}
const PLOT = {
  harness: { cx: 0, cy: 0, lx: 0, ly: 0, top: 22, foot: () => [[-20, -14], [20, -14], [20, 14], [-20, 14]], boxes: [[-12, 12, -7, 7, 0, 21.6]] },
  quantlay: { cx: STAD.x, cy: STAD.y, lx: STAD.x, ly: STAD.y + 6, top: 13, foot: () => Array.from({ length: 48 }, (_, k) => sup((k / 48) * Math.PI * 2, FACADE_D + 1.5)), boxes: [[STAD.x - 11, STAD.x + 11, STAD.y - 5, STAD.y + 5, 0, 0.4]], extra: stadGhost },
  axis: { cx: AX.x, cy: AX.y, lx: AX.x - 7.5, ly: AX.y, top: 23, foot: () => [[AX.x - 14, AX.y - 20], [AX.x + 14, AX.y - 20], [AX.x + 14, AX.y + 20], [AX.x - 14, AX.y + 20]], boxes: [[AX.x - 12, AX.x + 8, AX.y - 18, AX.y - 7, 0, 7], [AX.x - 12, AX.x + 8, AX.y + 7, AX.y + 18, 0, 10.4], [AX.x - 12, AX.x - 3, AX.y - 5, AX.y + 5, 0, 23]] },
  resi: { cx: RS.x, cy: RS.y, lx: RS.x, ly: RS.y, top: 32, foot: () => Array.from({ length: 48 }, (_, k) => [RS.x + Math.cos((k / 48) * Math.PI * 2) * (PLINTH_R + 1), RS.y + Math.sin((k / 48) * Math.PI * 2) * (PLINTH_R + 1)]), boxes: [[RS.x - 2.2, RS.x + 2.2, RS.y - 2.2, RS.y + 2.2, 0.6, CORE_TOP], [RS.x - ASK_HALF, RS.x + ASK_HALF, RS.y - ASK_HALF, RS.y + ASK_HALF, CORE_TOP + 0.5, CORE_TOP + 1.3 + ASK_COLH]] },
  estate: { cx: UY.x, cy: UY.y + 4, lx: UY.x - 7.8, ly: UY.y + 8.5, top: 8, foot: () => [[UY.x - 16, UY.y - 8], [UY.x + 16, UY.y - 8], [UY.x + 16, UY.y + 16], [UY.x - 16, UY.y + 16]], boxes: [[UY.x - 15.2, UY.x - 0.4, UY.y + 3.8, UY.y + 13.2, 0, 7.6], [UY.x + 3.9, UY.x + 15.1, UY.y - 5.2, UY.y + 9.7, 0, 2.7], [UY.x + 3.6, UY.x + 6.2, UY.y - 13.4, UY.y - 10.8, 0, 2.9]] },
};
function ghostBox(it, c, b, o, w) {
  const x0 = b[0], x1 = b[1], y0 = b[2], y1 = b[3], z0 = b[4], z1 = b[5];
  const V = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]];
  [[[0, -1, 0], [0, 1, 5, 4]], [[1, 0, 0], [1, 2, 6, 5]], [[0, 1, 0], [2, 3, 7, 6]], [[-1, 0, 0], [3, 0, 4, 7]]].forEach((f) => { if (faces(c, f[0])) it.push({ d: poly(c, f[1].map((i) => V[i])), f: BP.soft, o: 0.28 * o }); });
  it.push({ d: poly(c, [V[4], V[5], V[6], V[7]]), f: BP.soft, o: 0.45 * o });
  let d = '';
  [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]].forEach((e) => { d += pl(c, [V[e[0]], V[e[1]]]); });
  it.push({ d, s: BP.line, w, o: 0.8 * o });
}
function plotGhosts(c, AT, C, hi, flats, hov, focusId, overview, gmul) {
  ACTS.forEach((a) => {
    const P0 = PLOT[a.id], s0 = actStart(a, C), g = 1 - MOTION.enter(AT[a.id], s0 + a.gs, s0 + a.gs + 1.2), h = hov === a.id;
    const o = g * (overview || a.id === focusId ? 1 : 0.55) * (gmul ? gmul(a.id) : 1), foot = P0.foot().map((p) => [p[0], p[1], 0.03]);
    if (o > 0.002) {
      flats.push({ d: poly(c, foot), f: BP.soft, o: (h ? 0.95 : 0.6) * o });
      flats.push({ d: poly(c, foot), s: BP.line, w: h ? 2.4 : 1.5, dash: '9 6', o });
      const it = [];
      P0.boxes.forEach((b) => ghostBox(it, c, b, o, h ? 1.6 : 1.1));
      if (P0.extra) P0.extra(it, c, o, h ? 1.6 : 1.1);
      hi.push({ d: D(c, P0.cx, P0.cy, 4), items: it });
    } else if (h) flats.push({ d: poly(c, foot), s: BP.line, w: 2.4, dash: '9 6', o: 1 });
  });
}
const ital = (str, col) => str.split(' ').map((w, i, arr) => <span key={i} style={{ color: w[0] === '_' && col ? col : undefined }}>{(w[0] === '_' ? w.slice(1) : w) + (i < arr.length - 1 ? ' ' : '')}</span>);
const EYEBROW = { font: '500 ' + 12 * SX + 'px/' + 16 * SX + 'px ' + ECF.label, letterSpacing: '0.06em', textTransform: 'uppercase', color: rgb(EC.muted) };
const MONOS = { harness: 'AH', quantlay: 'QL', axis: 'AL', resi: 'MR', estate: 'ES' };

// map: from the composition into the layer the markers draw in (a tall screen's own layer); size: that layer's size
function PlotMarkers({ c, o, built, hov, setHov, onPick, map = (q) => q, size = [W, H], bare = false }) {
  return (
    <svg width={size[0]} height={size[1]} viewBox={'0 0 ' + size[0] + ' ' + size[1]} style={{ position: 'absolute', left: 0, top: 0, display: 'block', pointerEvents: 'none', opacity: o }}>
      {ACTS.map((a) => {
        const P0 = PLOT[a.id], b = built.indexOf(a.id) >= 0, h = hov === a.id;
        const foot = P0.foot().map((p) => map(P(c, p[0], p[1], 0)));
        const an = map(P(c, P0.lx, P0.ly, P0.top)), lx = an[0], ly = an[1] - 58, w = Math.round(a.name.length * 11 + (b ? 108 : 64));
        return (
          <g key={a.id} style={{ pointerEvents: o > 0.5 ? 'all' : 'none', cursor: 'pointer' }} onClick={() => onPick(a.id)} onMouseEnter={() => setHov(a.id)} onMouseLeave={() => setHov(null)}>
            <path d={'M' + foot.map((p) => f1(p[0]) + ' ' + f1(p[1])).join('L') + 'Z'} fill="rgba(0,0,0,0)" />
            {!bare && <path d={'M' + f1(an[0]) + ' ' + f1(an[1]) + 'L' + f1(lx) + ' ' + f1(ly + 20)} stroke={BP.line} strokeWidth={1.4} />}
            <circle cx={an[0]} cy={an[1]} r={4} fill={BP.line} />
            {!bare && <g transform={'translate(' + f1(lx - w / 2) + ' ' + f1(ly - 20) + ')'}>
              <rect width={w} height={40} rx={8} fill={h ? BP.line : rgb(EC.surface)} stroke={BP.line} strokeWidth={1.5} />
              <text x={14} y={26} fontFamily={ECF.label} fontWeight={500} fontSize={15} fill={h ? '#ffffff' : BP.line}>{a.n}</text>
              <text x={42} y={27} fontFamily={ECF.display} fontWeight={700} fontSize={21} fill={h ? '#ffffff' : rgb(EC.ink)}>{a.name}</text>
              {b && <text x={w - 14} y={26} textAnchor="end" fontFamily={ECF.label} fontWeight={500} fontSize={13} letterSpacing="0.8" fill={h ? '#ffffff' : BP.line}>BUILT</text>}
            </g>}
          </g>
        );
      })}
    </svg>
  );
}

// compact: a phone's row, the name alone
function PlotRow({ a, b, h, setHov, onPick, compact = false }) {
  return (
    <button onClick={() => onPick(a.id)} onMouseEnter={() => setHov(a.id)} onMouseLeave={() => setHov(null)}
      style={{ all: 'unset', boxSizing: 'border-box', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 16 * SX, minHeight: 44 * SX, padding: (compact ? 5 : 14) * SX + 'px 0', borderBottom: SX + 'px solid ' + rgb(EC.rule) }}>
      <span style={{ flex: 'none', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 34 * SX, height: 34 * SX, borderRadius: 10 * SX, background: rgb(EC.ink), color: rgb(EC.paper), font: '400 ' + 12 * SX + 'px/' + 16 * SX + 'px ' + ECF.sans, letterSpacing: '0.02em' }}>{MONOS[a.id]}</span>
      <span style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
        <span style={{ font: '700 ' + 16 * SX + 'px/' + 24 * SX + 'px ' + ECF.sans, color: h ? rgb(EC.accent) : rgb(EC.ink) }}>{a.name}</span>
        {!compact && <span style={{ font: '400 ' + 11 * SX + 'px/' + 16 * SX + 'px ' + ECF.body, color: rgb(EC.muted) }}>{a.line}</span>}
      </span>
      {b && <span style={Object.assign({}, EYEBROW, { color: rgb(EC.accent) })}>Built</span>}
      <span style={{ color: rgb(EC.ink), display: 'inline-flex' }}><EcIcon hov={h} /></span>
    </button>
  );
}
function SitePlanUI({ o, built, hov, setHov, onPick, onPlayAll, onClear, box = null }) {
  const z = box ? UIZ() : 1, w = box ? Math.min(660 * z, box.width) : 660;
  return (
    <div data-hb-ui={box ? '1' : undefined} style={{ position: 'absolute', left: box ? box.left : 120, top: box ? box.top : 80, width: w, opacity: o, transform: 'translateY(' + ((1 - o) * -12).toFixed(1) + 'px)', pointerEvents: o > 0.5 ? 'auto' : 'none' }}>
    <div style={{ width: w / z, zoom: z === 1 ? undefined : z, display: 'flex', flexDirection: 'column', gap: 10 * SX }}>
      <div style={EYEBROW}>Watch the build</div>
      <div style={{ font: scaleFont('700 54px/1.06 ' + ECF.display, 1 / z), letterSpacing: '-0.02em', color: rgb(EC.ink) }}>{ital('Five builds, one _harness.', rgb(EC.accent))}</div>
      {!(box && TYPE.short) && <div style={{ font: '400 ' + 16 * SX + 'px/' + 24 * SX + 'px ' + ECF.body, color: rgb(EC.muted) }}>Pick a plot, scroll to build in order, or play it all.</div>}
      <div style={{ display: 'flex', flexDirection: 'column', borderTop: SX + 'px solid ' + rgb(EC.rule) }}>
        {ACTS.map((a) => <PlotRow key={a.id} a={a} b={built.indexOf(a.id) >= 0} h={hov === a.id} setHov={setHov} onPick={onPick} compact={!!box && TYPE.phone} />)}
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 16 * SX, marginTop: 6 * SX }}>
        <EcButton label="Play the full build" icon="play" onClick={onPlayAll} />
        <span style={Object.assign({}, EYEBROW, { color: rgb(EC.ink), display: 'inline-flex', alignItems: 'center', gap: 6 * SX })}>or scroll <EcIcon kind="down" size={11 * SX} /></span>
      </div>
      {built.length > 0 && <EcLink back label="Clear the site ↺" onClick={onClear} />}
    </div>
    </div>
  );
}

function FocusCard({ a, o, onPlay, onPlan, box = null }) {
  const L = ACT_LINKS[a.id];
  const z = box ? UIZ() : 1, w = box ? Math.min(640 * z, box.width) : 640;
  return (
    <div data-hb-ui={box ? '1' : undefined} style={{ position: 'absolute', left: box ? box.left : 120, top: box ? box.top : 112, width: w, opacity: o, transform: 'translateY(' + ((1 - o) * 14).toFixed(1) + 'px)', pointerEvents: o > 0.5 ? 'auto' : 'none' }}>
    <div style={{ width: w / z, zoom: z === 1 ? undefined : z, display: 'flex', flexDirection: 'column', gap: 12 * SX }}>
      <div style={EYEBROW}>{MONOS[a.id] + ' · ' + a.name}</div>
      <div style={{ font: scaleFont('700 68px/1.05 ' + ECF.display, TYPE.phone ? 0.8 / z : 1), letterSpacing: '-0.02em', color: rgb(EC.ink), textWrap: 'pretty' }}>{ital(a.headline, rgb(EC.accent))}</div>
      <div style={{ font: '400 ' + 16 * SX + 'px/' + 24 * SX + 'px ' + ECF.body, color: rgb(EC.muted), maxWidth: 560 }}>{a.line}</div>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 16 * SX, marginTop: 4 * SX }}>
        <EcButton label="Play this build" icon="play" onClick={onPlay} />
        <span style={Object.assign({}, EYEBROW, { color: rgb(EC.ink), display: 'inline-flex', alignItems: 'center', gap: 6 * SX })}>or scroll to build <EcIcon kind="down" size={11 * SX} /></span>
      </div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 24 * SX }}>
        <EcLink label={L.label || 'Explore demo'} href={L.demo} />
      </div>
      <EcLink back label="← Site plan" onClick={onPlan} />
    </div>
    </div>
  );
}

function EndBar({ pick, built, onPlan, onPick, box = null }) {
  const cur = pick && pick.act !== 'all' ? pick.act : null, i0 = cur ? ACTS.findIndex((a) => a.id === cur) : -1;
  let next = null;
  if (cur) for (let k = 1; k < ACTS.length; k++) { const a = ACTS[(i0 + k) % ACTS.length]; if (built.indexOf(a.id) < 0) { next = a; break; } }
  return (
    <div data-hb-endbar="1" style={{ position: 'absolute', left: box ? box.left : 120, bottom: box ? box.bottom : 64, transition: REDUCED ? 'none' : 'bottom 200ms ease', maxWidth: box ? box.width : undefined, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12 * SX, pointerEvents: 'auto' }}>
      <div style={{ zoom: box && UIZ() !== 1 ? UIZ() : undefined, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12 * SX }}>
        <EcChip label={cur ? '← Site plan' : '↑ Back to the site plan'} onClick={onPlan} />
        {next && <EcButton label={'Next: ' + next.name} onClick={() => onPick(next.id)} />}
      </div>
    </div>
  );
}

const ROLEQ = 'Is Leo open to a role right now?';
const ASK_CTX = {
  plan: { label: 'the site plan', status: 'Answers from the résumé and every project write-up', prompts: ['What does the agent harness do?', 'What runs on the three DGX Spark nodes?', 'Which build should I start with?', ROLEQ] },
  harness: { label: 'the harness', status: 'Answers from the résumé and the harness write-up', prompts: ['What runs on the three DGX Spark nodes?', 'What does a sandbox fence?', 'How do the backends fit together?', ROLEQ] },
  quantlay: { label: 'Quantlay', status: 'Answers from the résumé and the Quantlay write-up', prompts: ['Does Ask ever quote a price or an edge?', 'Where do the 8,192 paths come from?', 'How were the models adapted for Quantlay?', ROLEQ] },
  axis: { label: 'Axis Learning', status: 'Answers from the résumé and the Axis Learning write-up', prompts: ['How does a photo become this week’s guide?', 'How does the review loop work?', 'Who can see a child’s answers?', ROLEQ] },
  resi: { label: 'MyLiveResi.app', status: 'Answers from the résumé and the MyLiveResi.app plan', prompts: ['What is MyLiveResi.app?', 'How does the agent stay grounded?', 'What does a pass cost?', ROLEQ] },
  estate: { label: 'the estate console', status: 'Answers from the résumé and the estate console write-up', prompts: ['How does a change become a pull request?', 'Can the console change the cluster directly?', 'What on the map is simulated?', ROLEQ] },
};
// The notes live on the server (src/lib/ask-notes.ts): ask-bridge.js sends only the conversation and this prompt's
// last line, what the visitor is looking at.
const ASK_SYSTEM = '';

function ChatChip({ label, onClick }) {
  const [hov, setHov] = React.useState(false);
  return <button onClick={onClick} onMouseEnter={() => setHov(true)} onMouseLeave={() => setHov(false)} style={{ all: 'unset', boxSizing: 'border-box', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', minHeight: 36, padding: '0 12px', borderRadius: 10, background: rgb(EC.soft), color: hov ? rgb(EC.accent) : rgb(EC.ink), font: '500 13px/18px ' + ECF.sans, textAlign: 'left' }}>{label}</button>;
}
// The Ask panel, per live-resume src/styles/chat.css; copy from src/lib/content.ts.
function AskPanel({ focus, open, setOpen }) {
  const [msgs, setMsgs] = React.useState([]);
  const [q, setQ] = React.useState('');
  const [busy, setBusy] = React.useState(false);
  const [lh, setLh] = React.useState(false);
  const listRef = React.useRef(null), ctxRef = React.useRef(null);
  const ctx = ASK_CTX[focus] || ASK_CTX.plan;
  React.useEffect(() => { const el = listRef.current; if (el) el.scrollTop = el.scrollHeight; }, [msgs, busy, open]);
  React.useEffect(() => { const el = ctxRef.current; if (el && el.animate && !(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)) el.animate([{ opacity: 0, transform: 'translateY(4px)' }, { opacity: 1, transform: 'none' }], { duration: 360, easing: 'ease-out' }); }, [focus, open]);
  const send = async (text) => {
    const t0 = String(text || '').trim();
    if (!t0 || busy) return;
    const next = msgs.concat([{ role: 'user', text: t0 }]);
    setMsgs(next); setQ('');
    if (/talk to leo/i.test(t0)) { setMsgs(next.concat([{ role: 'assistant', text: 'You can reach Leo directly from the Profile on his live résumé — use Talk to Leo above.' }])); return; }
    setBusy(true);
    let out = '';
    try {
      if (!window.claude || !window.claude.complete) throw new Error('offline');
      let hist = next.slice(-8);
      if (hist[0].role !== 'user') hist = hist.slice(1);
      out = await window.claude.complete({ system: ASK_SYSTEM + '\n\nThe visitor is looking at ' + ctx.label + '.', max_tokens: 320, messages: hist.map((m) => ({ role: m.role, content: m.text })) });
    } catch (e) { out = 'I can’t reach the model right now. Try again in a moment, or talk to Leo directly.'; }
    setMsgs((m) => m.concat([{ role: 'assistant', text: String(out || '').trim() || 'I don’t know. Ask Leo directly.' }]));
    setBusy(false);
  };
  const S = { surface: rgb(EC.surface), paper: rgb(EC.paper), ink: rgb(EC.ink), muted: rgb(EC.muted), rule: rgb(EC.rule), accent: rgb(EC.accent) };
  const bubble = { maxWidth: '88%', padding: '12px 14px', boxSizing: 'border-box', font: '400 14px/22px ' + ECF.body, whiteSpace: 'pre-wrap' };
  const agent = Object.assign({}, bubble, { alignSelf: 'flex-start', background: S.surface, border: '1px solid ' + S.rule, borderRadius: '12px 12px 12px 4px', color: S.ink });
  const user = Object.assign({}, bubble, { alignSelf: 'flex-end', background: S.ink, borderRadius: '12px 12px 4px 12px', color: S.paper });
  if (!open) return (
    <button onClick={() => setOpen(true)} onMouseEnter={() => setLh(true)} onMouseLeave={() => setLh(false)}
      style={{ all: 'unset', boxSizing: 'border-box', cursor: 'pointer', position: 'absolute', right: 24, bottom: 24, zIndex: 5, display: 'inline-flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, minHeight: 44, padding: '0 16px', borderRadius: 10, background: S.accent, color: '#ffffff', font: '500 13px/18px ' + ECF.sans }}>
      <span>Ask Leo’s agent</span><EcIcon size={12} hov={lh} />
    </button>
  );
  const off = busy || !q.trim();
  return (
    <div style={{ position: 'absolute', right: 24, bottom: 24, zIndex: 5, width: 380, maxWidth: 'calc(100% - 48px)', height: 'min(600px, calc(100% - 48px))', boxSizing: 'border-box', display: 'flex', flexDirection: 'column', background: S.surface, border: '1px solid ' + S.rule, borderRadius: 12, overflow: 'hidden', fontFamily: ECF.sans, color: S.ink, boxShadow: '0 12px 32px rgba(20,32,26,0.12)' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, padding: '14px 16px', borderBottom: '1px solid ' + S.rule }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <p style={{ margin: 0, font: '500 11px/16px ' + ECF.label, letterSpacing: '0.06em', textTransform: 'uppercase', color: S.muted }}>Ask</p>
          <p style={{ margin: 0, font: '700 14px/22px ' + ECF.sans, color: S.ink }}>Leo's agent</p>
          <div ref={ctxRef} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span style={{ width: 8, height: 8, borderRadius: 4, background: S.accent, flex: 'none' }}></span>
            <span style={{ font: '400 11px/16px ' + ECF.body, color: S.muted }}>{ctx.status}</span>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center' }}>
          <a href={'/#profile'} target="_blank" rel="noopener noreferrer" style={{ flex: 'none', display: 'inline-flex', alignItems: 'center', minHeight: 44, padding: '0 4px', font: '500 13px/18px ' + ECF.sans, color: S.accent, textDecoration: 'none', borderRadius: 4 }}>Talk to Leo</a>
          <button onClick={() => setOpen(false)} aria-label="Close" style={{ all: 'unset', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 44, height: 44, borderRadius: 4, color: S.muted, font: '400 20px/1 ' + ECF.sans }}>×</button>
        </div>
      </div>
      <div ref={listRef} style={{ flex: 1, minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 12, padding: 16, background: S.paper }}>
        <div style={agent}>Hi — I can answer questions about Leo's work: the models, the harness, the platform and the product decisions behind each project. Ask anything, or start with one of these.</div>
        {msgs.map((m, i) => <div key={i} style={m.role === 'user' ? user : agent}>{m.text}</div>)}
        {busy && <div style={Object.assign({}, agent, { color: S.muted })}>Checking the write-ups…</div>}
        {!msgs.length && <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>{ctx.prompts.map((p) => <ChatChip key={p} label={p} onClick={() => send(p)} />)}</div>}
      </div>
      <form onSubmit={(e) => { e.preventDefault(); send(q); }} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '12px 16px 8px', borderTop: '1px solid ' + S.rule, background: S.surface }}>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ask about the work…" aria-label="Ask a question about Leo's work" style={{ flex: 1, minWidth: 0, height: 44, padding: '0 14px', boxSizing: 'border-box', border: '1px solid ' + S.rule, borderRadius: 10, background: S.surface, font: '400 14px/22px ' + ECF.body, color: S.ink, outline: 'none' }} />
        <button type="submit" disabled={off} aria-label="Send question" style={{ all: 'unset', boxSizing: 'border-box', flex: 'none', width: 44, height: 44, borderRadius: 10, background: S.accent, color: '#ffffff', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', cursor: off ? 'default' : 'pointer', opacity: off ? 0.5 : 1 }}><EcIcon kind="send" size={12} /></button>
      </form>
      <p style={{ margin: 0, padding: '0 16px 12px', font: '400 11px/16px ' + ECF.body, color: S.muted, background: S.surface }}>Say “talk to Leo” at any time to reach him directly.</p>
    </div>
  );
}


// ── Opening day ─────────────────────────────────────────────────────────
function facade(c, T, C, i, zt, top) {
  const out = [], FY = -PLATE.y + 0.15, FX = PLATE.x - 0.15, FW = PLATE.y - 0.15;
  const bays = [];
  for (let j = 0; j < 10; j++) bays.push({ n: [0, -1, 0], a: [-FX + j * (2 * FX / 10), FY], b: [-FX + (j + 1) * (2 * FX / 10), FY], j });
  for (let j = 0; j < 6; j++) bays.push({ n: [1, 0, 0], a: [FX, -FW + j * (2 * FW / 6)], b: [FX, -FW + (j + 1) * (2 * FW / 6)], j: j + 10 });
  const warm = i === 5 ? MOTION.enter(T, C.MoveIn + 3.0, C.MoveIn + 5.5) * 0.35 : 0;
  bays.forEach((bb) => {
    if (!faces(c, bb.n)) return;
    const st = C.Facade + 0.25 + i * 0.42 + bb.j * 0.02, p = MOTION.settle(T, st, st + 0.42);
    if (p <= 0) return;
    const dz = (1 - p) * 2.6, door = i === 0 && (bb.j === 4 || bb.j === 5);
    const col = door ? [84, 112, 128] : mix(COL.glass[Math.floor(hash(i * 31 + bb.j) * 3)], COL.warm, warm);
    out.push({ d: poly(c, [[bb.a[0], bb.a[1], zt + 0.02 + dz], [bb.b[0], bb.b[1], zt + 0.02 + dz], [bb.b[0], bb.b[1], top - 0.02 + dz], [bb.a[0], bb.a[1], top - 0.02 + dz]]),
      f: rgb(col), s: '#3e4b52', w: 1, o: MOTION.enter(T, st, st + 0.15) * (door ? 0.85 : 0.62) });
  });
  return out;
}
function entrance(c, T, C) {
  const out = [], cp = MOTION.settle(T, C.Facade + 0.5, C.Facade + 0.9);
  if (cp > 0) box(out, c, [-3.4, 3.4, -9.2, -6.85, 2.7 + (1 - cp) * 2, 3.0 + (1 - cp) * 2], 1, { rgb: duo(70), o: MOTION.enter(T, C.Facade + 0.5, C.Facade + 0.6) });
  const bp = MOTION.settle(T, C.Open + 0.3, C.Open + 0.9);
  if (bp > 0) {
    const h = Math.min(bp, 1.05);
    out.push({ node: (
      <g transform={`matrix(${planeMatrix(c, -2.8, -9.22, 2.7)})`}>
        <rect x="0" y="0" width="560" height={80 * h} fill={rgb(COL.accent)} />
        {h > 0.85 && <text x="280" y="56" textAnchor="middle" fontFamily={MONO} fontSize="44" fontWeight="500" letterSpacing="10" fill="#fff">NOW OPEN</text>}
      </g>
    ) });
  }
  return out;
}
function roofSign(c, T, C, zt) {
  const out = [], sp = MOTION.settle(T, C.Facade + 3.0, C.Facade + 3.5);
  if (sp <= 0) return out;
  const zb = zt + (1 - sp) * 3, ztop = zb + 1.7, on = MOTION.enter(T, C.Open + 0.8, C.Open + 1.6);
  box(out, c, [-6, 6, -7.2, -6.9, zb, ztop], 1, { rgb: duo(52), o: MOTION.enter(T, C.Facade + 3.0, C.Facade + 3.15) });
  const tc = rgb(mix(duo(150), [255, 244, 214], on));
  out.push({ node: (
    <g transform={`matrix(${planeMatrix(c, -6, -7.21, ztop)})`}>
      <text x="600" y="130" textAnchor="middle" fontFamily={MONO} fontSize="118" fontWeight="500" letterSpacing="34" fill={tc} stroke={on > 0.5 ? 'rgba(255,214,140,0.5)' : 'none'} strokeWidth="6" paintOrder="stroke">HARNESS</text>
    </g>
  ) });
  return out;
}

const TREES = [[-22, -9], [-25, 2], [-21, 13], [-12, 21], [0, 23], [12, 21], [22, 13], [25, 2], [22, -9], [-11, -10.6], [11, -10.6]];
const WALKERS = (() => { const w = []; for (let k = 0; k < 2; k++) for (let m = 0; m < 5; m++) w.push({ k, m, carry: m % 2 === 0, stay: k === 1 && m >= 3, jit: (hash(k * 11 + m) - 0.5) * 1.6 }); return w; })();
const TRUCK_X = [-6.2, 6.4];

function truckPose(T, C, k) {
  const xp = TRUCK_X[k], st = C.Trucks + 0.1 + k * 0.7;
  if (T < st) return null;
  const u1 = MOTION.glide(T, st, st + 2.0), u2 = MOTION.glide(T, st + 2.0, st + 3.1);
  let x = lerp(-62, xp - 4.6, u1), y = -21.2, a = 0;
  if (u2 > 0) { x = lerp(xp - 4.6, xp, u2); y = lerp(-21.2, -19.6, u2); a = lerp(0, -Math.PI / 2, u2); }
  const lv = C.Open + 1.4 + k * 0.5, u3 = MOTION.glide(T, lv, lv + 1.0), u4 = MOTION.glide(T, lv + 0.9, lv + 3.2);
  if (u3 > 0) { a = lerp(-Math.PI / 2, 0, u3); x = lerp(xp, xp + 4.2, u3); y = lerp(-19.6, -21.2, u3); }
  if (u4 > 0) x = lerp(xp + 4.2, 72, u4);
  return { x, y, a };
}
function obox(out, c, cx, cy, a, hl, hw, z0, z1, col, o = 1) {
  const fx = Math.cos(a), fy = Math.sin(a), sx = -fy, sy = fx;
  const Q = [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([u, v]) => [cx + fx * hl * u + sx * hw * v, cy + fy * hl * u + sy * hw * v]);
  const sides = [[0, 1, [fx, fy, 0]], [1, 2, [-sx, -sy, 0]], [2, 3, [-fx, -fy, 0]], [3, 0, [sx, sy, 0]]];
  sides.forEach(([i, j, n]) => { if (faces(c, n)) out.push({ d: poly(c, [[Q[i][0], Q[i][1], z0], [Q[j][0], Q[j][1], z0], [Q[j][0], Q[j][1], z1], [Q[i][0], Q[i][1], z1]]), f: shadeRGB(n, col), s: INK, w: 1, o }); });
  out.push({ d: poly(c, Q.map((q) => [q[0], q[1], z1])), f: shadeRGB([0, 0, 1], col), s: INK, w: 1, o });
}
function truck(c, pose) {
  const out = [], { x, y, a } = pose, fx = Math.cos(a), fy = Math.sin(a);
  const at = (f, sd = 0) => [x + fx * f - fy * sd, y + fy * f + fx * sd];
  [[-2.3, 1.15], [-2.3, -1.15], [2.4, 1.15], [2.4, -1.15]].map(([f, sd]) => ({ f, sd, p: at(f, sd) }))
    .sort((p, q) => D(c, q.p[0], q.p[1], 0.4) - D(c, p.p[0], p.p[1], 0.4))
    .forEach((w) => obox(out, c, w.p[0], w.p[1], a, 0.45, 0.2, 0, 0.9, COL.tire));
  const cg = at(-0.9), cb = at(2.55);
  const parts = [
    { d: D(c, cg[0], cg[1], 2), f: (o) => { obox(o, c, cg[0], cg[1], a, 2.5, 1.3, 0.55, 3.5, COL.truck); obox(o, c, cg[0], cg[1], a, 2.52, 1.32, 1.75, 2.1, COL.accent); } },
    { d: D(c, cb[0], cb[1], 1.5), f: (o) => {
      obox(o, c, cb[0], cb[1], a, 0.95, 1.25, 0.55, 2.6, COL.accent);
      const n = [fx, fy, 0];
      if (faces(c, n)) { const w0 = at(3.51, -1.0), w1 = at(3.51, 1.0); o.push({ d: poly(c, [[w0[0], w0[1], 1.6], [w1[0], w1[1], 1.6], [w1[0], w1[1], 2.45], [w0[0], w0[1], 2.45]]), f: '#4f6672', s: INK, w: 1 }); }
    } },
  ];
  parts.sort((p, q) => q.d - p.d).forEach((p) => p.f(out));
  return out;
}
function walkerState(T, C, w) {
  const xp = TRUCK_X[w.k], st = C.MoveIn + 0.2 + w.k * 0.35 + w.m * 0.5;
  if (T < st) return null;
  const side = w.m % 2 ? 0.45 : -0.45;
  const pts = w.stay
    ? [[xp + side, -16.4, 0.55], [xp + side, -15.4, 0], [w.m === 3 ? -3.2 : 3.4, -11.0, 0]]
    : [[xp + side, -16.4, 0.55], [xp + side, -15.4, 0], [xp * 0.45 + w.jit, -11.6, 0], [w.jit * 0.3, -7.3, 0]];
  const len = pts.slice(1).reduce((acc, q, i) => acc + dist3(pts[i], q), 0);
  const u = Math.min(1, (T - st) / (len / 2.8));
  const p = partial(pts, u).pop(), pv = partial(pts, Math.max(0, u - 0.02)).pop();
  return { p, pv, walk: u < 1, o: w.stay ? 1 : 1 - Math.max(0, Math.min(1, (p[1] + 8.3) / 0.9)), ph: (T - st) * 10 };
}

function openingDay(c, T, C, hi, flats) {
  if (!(T > C.Land)) return;
  const L = C.Land, mask = 'url(#hb-fogmask)';
  const lp = MOTION.enter(T, L + 0.1, L + 1.3);
  if (lp > 0) {
    const sx = 32 * lp, y0 = lerp(-2, -12.6, lp), y1 = lerp(10, 26, lp);
    flats.push({ d: poly(c, [[-sx, y0, 0.01], [sx, y0, 0.01], [sx, y1, 0.01], [-sx, y1, 0.01]]), f: rgb(COL.lawn), s: 'rgba(60,90,50,0.35)', w: 1, o: Math.min(1, lp * 2) });
    const H = ROOF_Z + 0.6, dx = -LIGHT[0] / LIGHT[2] * H, dy = -LIGHT[1] / LIGHT[2] * H;
    flats.push({ d: poly(c, [[-PLATE.x, -PLATE.y, 0.02], [PLATE.x, -PLATE.y, 0.02], [PLATE.x + dx, -PLATE.y + dy, 0.02], [PLATE.x + dx, PLATE.y + dy, 0.02], [-PLATE.x + dx, PLATE.y + dy, 0.02], [-PLATE.x, PLATE.y, 0.02]]), f: '#000', o: 0.1 * lp });
  }
  const rp = MOTION.enter(T, L + 0.6, L + 1.8);
  if (rp > 0) {
    const ex = 72 * rp;
    flats.push({ d: poly(c, [[-ex, -23, 0.01], [ex, -23, 0.01], [ex, -14.6, 0.01], [-ex, -14.6, 0.01]]), f: rgb(COL.road), mask });
    flats.push({ d: poly(c, [[-ex, -14.6, 0.02], [ex, -14.6, 0.02], [ex, -13.4, 0.02], [-ex, -13.4, 0.02]]), f: rgb(COL.walk), s: 'rgba(0,0,0,0.25)', w: 1, mask });
    flats.push({ d: pl(c, [[-ex, -18.8, 0.03], [ex, -18.8, 0.03]]), s: '#f4f2ea', w: 2.4, dash: '18 16', mask });
  }
  const pp = MOTION.enter(T, L + 1.2, L + 1.8);
  if (pp > 0) {
    let d = '';
    for (let k = 1; k < 10; k++) d += pl(c, [[-6.5 + k * 1.3, -13.4, 0.03], [-6.5 + k * 1.3, -7, 0.03]]);
    for (let k = 1; k < 5; k++) d += pl(c, [[-6.5, -13.4 + k * 1.28, 0.03], [6.5, -13.4 + k * 1.28, 0.03]]);
    flats.push({ d: poly(c, [[-6.5, -13.4, 0.025], [6.5, -13.4, 0.025], [6.5, -7, 0.025], [-6.5, -7, 0.025]]), f: rgb(COL.plaza), s: 'rgba(0,0,0,0.3)', w: 1, o: pp });
    flats.push({ d, s: 'rgba(0,0,0,0.12)', w: 1, o: pp });
  }
  TREES.forEach(([x, y], k) => {
    const p = MOTION.settle(T, L + 1.5 + k * 0.08, L + 1.95 + k * 0.08);
    if (p <= 0) return;
    const it = [], g = Math.min(p, 1.08);
    box(it, c, [x - 0.18, x + 0.18, y - 0.18, y + 0.18, 0, 1.3 * g], 1, { rgb: COL.trunk });
    mound(it, c, x, y, 1.5 * g, 2.9 * g, k + 3, 1, 1.0 * g, COL.canopy[k % 3]);
    hi.push({ d: D(c, x, y, 1.5), items: it });
  });
  [0, 1].forEach((k) => { const pose = truckPose(T, C, k); if (pose && pose.x < 70) hi.push({ d: D(c, pose.x, pose.y, 1.6), items: truck(c, pose) }); });
  WALKERS.forEach((w, i) => {
    const st = walkerState(T, C, w);
    if (!st || st.o <= 0) return;
    const q = P(c, st.p[0], st.p[1], st.p[2]), qv = P(c, st.pv[0], st.pv[1], st.pv[2]);
    hi.push({ d: D(c, st.p[0], st.p[1], 0.7), items: [{ node: cloudAgent('w' + i, q, c.s * c.lk * 1.7, st.o, { walk: st.walk, carry: w.carry && !w.stay, wave: w.stay && !st.walk, flip: q[0] < qv[0] - 0.01, ph: st.ph, T, seed: i * 3 }) }] });
  });
}

// A cloud with arms and legs — the plain cloud icon, drawn in the same ink line as everything else.
function cloudAgent(key, q, u, o, opt) {
  const { walk = false, carry = false, wave = false, sit = false, sup = false, flip = false, ph = 0, T = 0, seed = 0 } = opt;
  const sc = u * (sup ? 1.1 : 1), sn = Math.sin(ph), by = walk ? -Math.abs(sn) * 0.06 : 0;
  const blink = ((T * 0.9 + seed * 0.37) % 4) < 0.12, a = walk ? sn * 0.16 : 0, wy = Math.sin(T * 9 + seed) * 0.06;
  const NS = { vectorEffect: 'non-scaling-stroke' };
  const L = (d, k, w = 1.5) => <path key={k} d={d} stroke={INK} strokeWidth={w} fill="none" strokeLinecap="round" strokeLinejoin="round" {...NS} />;
  const fill = sup ? '#dcdcd9' : '#fbfbfa';
  const shapes = [
    { t: 'c', x: -0.26, y: -0.6 + by, r: 0.2 }, { t: 'c', x: 0.06, y: -0.72 + by, r: 0.28 }, { t: 'c', x: 0.34, y: -0.58 + by, r: 0.19 },
    { t: 'r', x: -0.48, y: -0.64 + by, w: 1.0, h: 0.3, rx: 0.15 },
  ];
  const shape = (sh, k, props) => sh.t === 'c' ? <circle key={k} cx={sh.x} cy={sh.y} r={sh.r} {...props} /> : <rect key={k} x={sh.x} y={sh.y} width={sh.w} height={sh.h} rx={sh.rx} {...props} />;
  return (
    <g key={key} opacity={o} transform={`translate(${f1(q[0])} ${f1(q[1])}) scale(${flip ? -sc : sc} ${sc})`}>
      {!sit && [[-0.14, a, -1], [0.18, -a, 1]].map(([x, d, f], k) => L(`M${x} ${-0.36 + by}L${x + d} -0.02l${0.07 * f} 0`, 'l' + k))}
      {!carry && !wave && L(`M-0.46 ${-0.5 + by}L-0.62 ${-0.32 + by - (walk ? sn * 0.05 : 0)}`, 'al')}
      {!carry && L(wave ? `M0.5 ${-0.56 + by}L0.7 ${-0.9 + wy}` : `M0.5 ${-0.5 + by}L0.66 ${-0.32 + by + (walk ? sn * 0.05 : 0)}`, 'ar')}
      {wave && L(`M-0.46 ${-0.5 + by}L-0.62 ${-0.32 + by}`, 'al2')}
      {shapes.map((sh, k) => shape(sh, 'o' + k, { fill: 'none', stroke: INK, strokeWidth: 2.8, ...NS }))}
      {shapes.map((sh, k) => shape(sh, 'f' + k, { fill }))}
      {[-0.08, 0.16].map((x, k) => <ellipse key={'e' + k} cx={x} cy={-0.6 + by} rx={0.032} ry={blink ? 0.006 : 0.046} fill={INK} />)}
      {carry && (
        <g>
          <rect x={-0.3} y={-0.58 + by} width={0.6} height={0.4} fill="#e6cfae" stroke={INK} strokeWidth={1.3} {...NS} />
          {L(`M-0.3 ${-0.47 + by}H0.3`, 'tape', 1)}
          {L(`M-0.46 ${-0.5 + by}L-0.3 ${-0.4 + by}M0.5 ${-0.5 + by}L0.3 ${-0.4 + by}`, 'arms')}
        </g>
      )}
    </g>
  );
}

// ── The piece ────────────────────────────────────────────────────────────
function officeOverlay(c, T, C) {
  const out = [], S = C.Comms;
  if (!(T > S + 2.2)) return out;
  const fo = MOTION.enter(T, S + 2.2, S + 2.6);
  [[-8.5, 3.5], [8.5, -3.5]].forEach(([x, y], k) => {
    const q = P(c, x, y, ROOF_Z + 5.0);
    for (let j = 0; j < 3; j++) {
      const u = ((T - S - 2.2) * 0.7 + j / 3 + k * 0.17) % 1, r = 14 + u * 70;
      out.push(<ellipse key={'a' + k + j} cx={q[0]} cy={q[1]} rx={r} ry={r * 0.45} fill="none" stroke={INK} strokeWidth={1.3} opacity={fo * (1 - u) * 0.7} />);
    }
  });
  if (T > S + 3.0) {
    const po = MOTION.enter(T, S + 3.0, S + 3.4);
    for (let j = 0; j < 5; j++) {
      const u = ((T - S - 3.0) * 0.45 + j / 5) % 1, q = P(c, 12.7, -7.7, u * ROOF_Z);
      out.push(<path key={'r' + j} d={circ(q[0], q[1], 5)} fill={INK} opacity={po * Math.min(1, (1 - u) / 0.2)} />);
    }
  }
  return out;
}

function HarnessPiece({ lay = null, bgHost = null, uiHost = null, labels = true, captions = true, pick = null, built = NONE, fly = null, dur = 0, onPick, onPlan, onPlay, onPlayAll, onClear }) {
  const comp = useComposition(), CUES = comp.CUES, TP = comp.T; // TP: where the visit stands, by the scroll or Play
  // Under the estate map's wash the five builds are dimmed to a seventh and the camera all but still, and they are the
  // dearest thing in the frame to redraw (every path's data rebuilt, parsed and laid out). There they are redrawn
  // every third frame and kept between, a drift of well under a pixel; the map itself draws every frame.
  const keptRef = React.useRef({ n: 0, layers: {}, acts: {} });
  keptRef.current.n++;
  const C = React.useMemo(() => withSubCues(CUES), [CUES]);
  // TG: the time the scene draws, the visit's own, or with reduced motion the still it holds (stillT)
  const TG = REDUCED ? stillT(TP, C, pick, dur) : TP;
  const [hov, setHov] = React.useState(null);
  // a tall screen (lay.tall, from HarnessBuild): the camera centres the build in the space below the words
  const tall = lay && lay.tall ? lay.tall : null;
  const side = !!(tall && tall.mode === 'side');
  FIT = tall ? { cx: ((side ? tall.cx : lay.aw / 2) - lay.ox) / lay.k, cy: (tall.cy - lay.oy) / lay.k, s: tall.s } : null;
  TYPE.phone = !!(tall && tall.phone); TYPE.zoomUI = TYPE.phone && !side; TYPE.short = side;
  const AT = actTimes(TG, C, pick, built);
  const c = camFromParams(camParamsFor(TG, C, pick, fly));
  // the room for the site plan's drawing: below the list and above the Ask button; on a short phone it is too small for
  // the plots' labels (the list carries them), and the drawing takes the corner beside the button too
  // the room for the site plan's drawing: below the list and above the Ask button; on a short phone it is too small for
  // the plots' labels (the list carries them), and the drawing takes the corner beside the button too
  // the browser's bar over the foot (lay.vb): the site plan opens at the top of the page and the visit ends at its foot,
  // where a phone's bars show, so the plan's drawing and the closing map keep above them
  const foot = (lay && lay.vb) || 0;
  const planTop = side ? HDR_H + 12 : tall ? tall.top + 16 : 0, planLabels = !tall || lay.ah - foot - 84 - planTop >= 180, planBot = side ? lay.ah - foot - 72 : tall ? lay.ah - foot - (planLabels ? 84 : 16) : 0;
  const roomW = side ? lay.aw - tall.colW - tall.pad : tall ? lay.aw - 2 * tall.pad : 0;
  // Fit a group of points (they scale with the camera) and labels (fixed boxes beside a point: [point, x0, x1, y0, y1]
  // in the layer's units, the composition's on a tall screen) to a room on screen, by weight wt: a few steps, since
  // the labels keep their size.
  const fitTo = (pts, lbls, top, bot, wt) => {
    const box = (f) => {
      const xs = [], ys = [], at = (q) => [c.cx + (q[0] - c.cx) * f, c.cy + (q[1] - c.cy) * f];
      pts.forEach((q) => { const r = at(q); xs.push(r[0]); ys.push(r[1]); });
      lbls.forEach(([q, x0, x1, y0, y1]) => { const r = at(q); xs.push(r[0] + x0, r[0] + x1); ys.push(r[1] + y0, r[1] + y1); });
      return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    };
    const room = [Math.max(1, roomW / lay.k * 0.96), Math.max(1, (bot - top) / lay.k * 0.92)];
    let f = 1;
    for (let i = 0; i < 4; i++) { const b = box(f); f = Math.min(1.4, f * Math.min(room[0] / Math.max(1, b[2] - b[0]), room[1] / Math.max(1, b[3] - b[1]))); }
    f = lerp(1, f, wt);
    const b = box(f), mid = [c.cx, ((top + bot) / 2 - lay.oy) / lay.k];
    c.s *= f;
    c.cx += (mid[0] - (b[0] + b[2]) / 2) * wt;
    c.cy += (mid[1] - (b[1] + b[3]) / 2) * wt;
  };
  if (tall) {
    // the site plan, on a tall screen: the design sets the five plots off to the right of its words; here they are
    // fitted to the width and centred below the words, easing back to the design's camera as it flies into a build
    const plan = !pick || pick.act === 'all';
    const wt = (plan ? 1 - MOTION.glide(TG, 0.3, 1.7) : 0) * (fly && fly.p < 1 ? (pick ? 1 - MOTION.glide(fly.p, 0, 0.5) : MOTION.glide(fly.p, 0.5, 1)) : 1);
    if (wt > 0) {
      const pts = [], lbls = [];
      ACTS.forEach((a) => {
        const P0 = PLOT[a.id], an = P(c, P0.lx, P0.ly, P0.top), hw = (a.name.length * 11 + 64) / 2;
        P0.foot().forEach((q) => pts.push(P(c, q[0], q[1], 0)));
        pts.push(an);
        if (planLabels) lbls.push([an, -hw, hw, -78, -38]); // PlotMarkers: 58 above the anchor, 40 high
      });
      fitTo(pts, lbls, planTop, planBot, wt);
    }
    // the estate's map at the end of the visit: its five sites and their names, fitted below the point of view
    const wm = (!pick || pick.act === 'all' || pick.act === 'estate') ? MOTION.glide(AT.estate, C.Map + 2.4, C.Map + 4.4) : 0;
    if (wm > 0) {
      const pts = [], lbls = [];
      ES_SITES.forEach((st) => {
        const b = st.b, q = P(c, st.x, st.y, 0);
        [[b[0], b[2]], [b[1], b[2]], [b[1], b[3]], [b[0], b[3]]].forEach(([x, y]) => pts.push(P(c, x, y, 0)));
        lbls.push([q, -34, 30 + Math.max(st.name.length * 11, st.read.length * 8.6), -34, 34]); // estateMap: the site's names
      });
      fitTo(pts, lbls, planTop, (side ? lay.ah - 72 : lay.ah - 84) - foot, wm);
    }
  }
  const ext = lay ? [-lay.ox / lay.k, -lay.oy / lay.k, (lay.aw - lay.ox) / lay.k, (lay.ah - lay.oy) / lay.k] : [0, 0, W, H];
  VIS = tall ? [side ? (tall.colW - lay.ox) / lay.k : ext[0], ext[1], ext[2], ext[3]] : null;
  // a tall frame: while the office's floor labels show, the building eases left to leave them room on the right
  // (a phone's frame also draws the office closer then, so the floors stand far enough apart for two-line labels)
  if (tall && !side) { const lab = MOTION.enter(TG, C.Office + 0.2, C.Office + 1.0) * (1 - MOTION.enter(TG, C.Clean - 0.3, C.Clean + 0.4)); if (lab > 0) { c.cx -= (TYPE.phone ? 0.17 : 0.08) * (ext[2] - ext[0]) * lab; if (TYPE.phone) c.s *= 1 + 0.3 * lab; } }
  const bgS = bgState(TG, C, pick, fly);
  GBG.a = mix(ACT_BG[bgS.from], ACT_BG[bgS.to], bgS.u); GBG.c = rgb(GBG.a);
  if (typeof window !== 'undefined') { window.__hbBg = rgb(ACT_BG[bgS.u >= 0.5 ? bgS.to : bgS.from]); window.__hbT = TG; window.__hbTP = TP; window.__hbTime = comp.time; }
  const T = AT.harness;
  const fa = pick && pick.act !== 'all' ? ACT_BY[pick.act] : null;
  const overview = (!pick || pick.act === 'all') && TG < 0.5;
  // the site plan, a picked plot's card and the end bar follow the visit (TP); with reduced motion they cut, not fade
  const overO = onPick && !pick ? (REDUCED ? +(TP < 0.3) : 1 - MOTION.enter(TP, 0.12, 0.45)) : 0;
  const focusO = fa && pick.mode === 'focus' ? (REDUCED ? +(TP < actStart(fa, C) + 0.2) : (1 - MOTION.enter(TP, actStart(fa, C) + 0.05, actStart(fa, C) + 0.35)) * (fly ? Math.max(0, fly.p * 2 - 1) : 1)) : 0;
  const showEnd = !!onPlan && dur > 0 && TP >= endAt(fa, C, dur);
  // the visit ends at the last finale: the whole story's (estate), or a picked plot's when nothing else is left to build
  const endIds = !onPick ? [] : !fa ? ['estate'] : ACTS.every((a) => a.id === fa.id || built.indexOf(a.id) >= 0) ? [fa.id] : [];
  // a linear scroll from the plan rebuilds from scratch: what was built fades back to blueprint
  const RT = !pick && built.length ? MOTION.enter(TG, 0.3, 0.9) : 1;
  const gmul = (id) => (RT < 1 && built.indexOf(id) >= 0 ? RT : 1);
  // the view opens into the space around the 16:9 frame at each final position, and closes as the next build starts
  let ap, hc = 0;
  if (fly && fly.p < 1) ap = pick ? 1 - MOTION.glide(fly.p, 0, 0.6) : MOTION.glide(fly.p, 0.4, 1);
  else {
    const a = fa || ACT_BY[actAt(TG, C)], e = actEnd(a, C, dur) - (fa && a.end ? 0.12 : 0), s0 = actStart(a, C);
    const open = a.end || dur ? MOTION.glide(TG, e - 4.2, e - 2.6) : 0;
    const close = fa ? 0 : a.id === 'harness' ? 1 - MOTION.glide(TG, 0.25, 1.0) : 1 - MOTION.glide(TG, s0, s0 + 1.2);
    ap = Math.max(open, close);
    hc = Math.max(open, fa || a.id !== 'harness' ? close : 0);
  }
  if (typeof window !== 'undefined') window.__hbHc = hc;
  const esWash = MOTION.enter(AT.estate, C.Map + 3.0, C.Map + 4.4);
  const gk = 0.35 * Math.max(0, Math.min(0.6, Math.max((ext[2] - ext[0]) / W, (ext[3] - ext[1]) / H) - 1));
  c.s *= 1 + gk * ap;
  c.pz += (1 / 1500) * (1 - ap);
  // the end of the visit: the caption gives way to Ask, so the estate map moves to the middle of its frame
  const endDx = 0; // the map keeps its place; Ask floats over the page when its button is pressed
  c.cx += endDx;
  const curA = fa ? fa.id : actAt(TG, C);
  let ins = FR_IN[curA];
  if (!fa) { const i = ACTS.findIndex((a) => a.id === curA); if (i > 0) { const s1 = actStart(ACTS[i], C), uu = MOTION.glide(TG, s1, s1 + BG_WIPE), pv = FR_IN[ACTS[i - 1].id]; ins = [lerp(pv[0], ins[0], uu), lerp(pv[1], ins[1], uu)]; } }
  const cN = camFromParams(camParamsFor(TG + 0.6, C, pick, fly));
  cN.s *= 1 + gk * ap;
  cN.cx += endDx;
  const PL = PLOT[curA], q0 = P(c, PL.cx, PL.cy, 0), q1 = P(cN, PL.cx, PL.cy, 0), lx0 = Math.min(40, ins[0]), ly0 = Math.min(24, ins[1]);
  const lead = [Math.max(-lx0, Math.min(lx0, (q1[0] - q0[0]) * 0.18)), Math.max(-ly0, Math.min(ly0, (q1[1] - q0[1]) * 0.18))];
  const FE = 96, frB = side ? [(tall.colW - lay.ox) / lay.k + lead[0], (HDR_H + 4 - lay.oy) / lay.k + lead[1], ext[2] - 8 + lead[0], ext[3] - 12 + lead[1]]
    : tall ? [ext[0] + 8 + lead[0], (tall.top - lay.oy) / lay.k + lead[1], ext[2] - 8 + lead[0], ext[3] - 16 + lead[1]] : [ins[0] + lead[0], ins[1] + lead[1], W - ins[0] + lead[0], H - ins[1] + lead[1]], frF = [ext[0] - FE - 30, lay ? ext[1] + HDR_H / lay.k - FE * 0.25 : ext[1] - FE - 30, ext[2] + FE + 30, ext[3] + FE + 30];
  const fr = frB.map((v, i) => lerp(v, frF[i], ap));
  const below = [], above = [], over = [];
  const e = lerp(0, PIT.z, MOTION.glide(T, C.Excavate + 0.1, C.Excavate + 2.4));

  // pit floor (soil), descending as the pit is dug
  below.push({ d: poly(c, [[-PIT.x, -PIT.y, e], [PIT.x, -PIT.y, e], [PIT.x, PIT.y, e], [-PIT.x, PIT.y, e]]), f: gray(200), o: Math.min(1, Math.max(0, -e / 2)) });
  const ig = 1 - MOTION.enter(T, C.Excavate, C.Excavate + 0.9);
  if (ig > 0) {
    let d = '';
    for (let k = -15; k <= 15; k += 5) d += pl(c, [[k, -PIT.y, e], [k, PIT.y, e]]);
    for (let k = -10; k <= 10; k += 5) d += pl(c, [[-PIT.x, k, e], [PIT.x, k, e]]);
    below.push({ d, s: INK, w: 1, o: 0.09 * ig });
  }

  // sheet-pile walls, inner faces revealed as the soil drops
  const pst = PILES.map((p, i) => pileState(T, C, i));
  if (e < -0.01) {
    WALLS.map((w, wi) => ({ w, wi, d: D(c, w.c[0], w.c[1], -3) })).sort((a, b) => b.d - a.d).forEach(({ w, wi }) => {
      if (!faces(c, w.n)) return;
      PILES.map((p, i) => ({ p, i, d: D(c, p.cx, p.cy, -3) })).filter((o) => o.p.w === wi).sort((a, b) => b.d - a.d).forEach(({ p, i }) => {
        const s = pst[i];
        if (!s) return;
        const za = Math.max(e, s.bot);
        if (za < 0) box(below, c, [p.x0, p.x1, p.y0, p.y1, za, 0], p.alt ? 0.7 : 0.8);
      });
    });
  }

  // walers
  const wl = [MOTION.glide(T, C.Excavate + 1.2, C.Excavate + 2.0), MOTION.glide(T, C.Excavate + 2.0, C.Excavate + 2.8)];
  const walers = [];
  WALERS.forEach(([z0, z1], li) => {
    const p = wl[li];
    if (p <= 0) return;
    walers.push({ n: WALLS[0].n, b: [-PIT.x, lerp(-PIT.x, PIT.x, p), PIT.y - 0.7, PIT.y, z0, z1] });
    walers.push({ n: WALLS[1].n, b: [PIT.x - 0.7, PIT.x, lerp(PIT.y, -PIT.y, p), PIT.y, z0, z1] });
    walers.push({ n: WALLS[2].n, b: [lerp(PIT.x, -PIT.x, p), PIT.x, -PIT.y, -PIT.y + 0.7, z0, z1] });
    walers.push({ n: WALLS[3].n, b: [-PIT.x, -PIT.x + 0.7, -PIT.y, lerp(-PIT.y, PIT.y, p), z0, z1] });
  });
  walers.filter((w) => faces(c, w.n))
    .sort((a, b) => D(c, (b.b[0] + b.b[1]) / 2, (b.b[2] + b.b[3]) / 2, -3) - D(c, (a.b[0] + a.b[1]) / 2, (a.b[2] + a.b[3]) / 2, -3))
    .forEach((w) => box(below, c, w.b, 0.9, { o: 1 - MOTION.enter(T, C.Clean + 0.2, C.Clean + 0.8) }));

  // BackendProtocol mat: nine strips, one per operation
  const sw = (2 * MAT.x) / 9;
  const strips = OPS.map((op, i) => {
    const st = C.Protocol + 0.3 + i * 0.2;
    return { i, st, p: MOTION.enter(T, st, st + 0.65), x0: -MAT.x + i * sw + 0.04 };
  });
  strips.slice().sort((a, b) => D(c, b.x0, 0, -6.6) - D(c, a.x0, 0, -6.6)).forEach((s) => {
    if (s.p > 0) box(below, c, [s.x0, s.x0 + sw - 0.08, lerp(MAT.y, -MAT.y, s.p), MAT.y, PIT.z, FLOOR], s.i % 2 ? 0.9 : 0.97);
  });

  if (e < -0.05) {
    const zf = strips.some((st) => st.p > 0) ? FLOOR : e, k = -zf / LIGHT[2];
    const dx = Math.min(-LIGHT[0] * k, 2 * PIT.x), dy = Math.min(-LIGHT[1] * k, 2 * PIT.y);
    below.push({ d: poly(c, [[-PIT.x, -PIT.y, zf], [PIT.x, -PIT.y, zf], [PIT.x, -PIT.y + dy, zf], [-PIT.x + dx, -PIT.y + dy, zf], [-PIT.x + dx, PIT.y, zf], [-PIT.x, PIT.y, zf]]), f: '#000', o: 0.08 });
  }
  // everything standing on the floor, painter-sorted as objects
  const objs = [];
  const obj = (x, y, z, items) => { if (items.length) objs.push({ d: D(c, x, y, z), items }); };
  RAKERS.forEach((r, k) => {
    const fp = MOTION.settle(T, C.Excavate + 2.6 + k * 0.1, C.Excavate + 3.0 + k * 0.1);
    if (fp > 0) { const it = []; box(it, c, [r.bot[0] - 0.6, r.bot[0] + 0.6, r.bot[1] - 0.6, r.bot[1] + 0.6, PIT.z, PIT.z + 0.7 * Math.min(fp, 1.05)], 0.92); obj(r.bot[0], r.bot[1], -6.4, it); }
    const st = C.Excavate + 2.75 + k * 0.1, rp = MOTION.settle(T, st, st + 0.6);
    if (rp > 0) {
      const dz = (1 - rp) * 7 + 9 * MOTION.glide(T, C.Clean + 0.1, C.Clean + 1.0), it = [];
      tube(it, c, [r.top[0], r.top[1], r.top[2] + dz], [r.bot[0], r.bot[1], r.bot[2] + dz], 0.32, 0.8, MOTION.enter(T, st, st + 0.15) * (1 - MOTION.enter(T, C.Clean + 0.5, C.Clean + 1.0)));
      obj((r.top[0] + r.bot[0]) / 2, (r.top[1] + r.bot[1]) / 2, -4, it);
    }
  });
  obj(-12, -4.5, -5.5, sandboxZone(c, T, C));
  obj(-13.6, 5.1, -5.5, stateZone(c, T, C));
  obj(-6, 5, -6.3, natsBucket(c, T, C));
  const vz = vectorZone(c, T, C);
  obj(9.8, 5, -5.5, vz.out);
  obj(9.8, -5.1, -6.5, storeZone(c, T, C));
  obj(0, 0, -3, hubZone(c, T, C));

  // NATS conduit: in-pit run is an object at the back wall; the surface run draws above ground
  const pp = MOTION.glide(T, C.Nats + 0.7, C.Nats + 2.4);
  let pipeHi = [];
  if (pp > 0) {
    const [lo, hi] = splitAtGround(partial(PIPE, pp));
    const it = []; tubeLine(it, c, lo, 0.28, 0.86); obj(-6, 11.3, -2, it);
    pipeHi = hi;
  }
  objs.sort((a, b) => b.d - a.d).forEach((o) => below.push(...o.items));

  // routes: hub to every backend
  SPOKES.forEach((tgt, k) => {
    const st = C.Composite + 2.0 + k * 0.12, p = MOTION.glide(T, st, st + 0.5);
    if (p <= 0) return;
    const a = [0, 0, -0.6], b = lerp3(a, tgt, p);
    below.push({ d: pl(c, [a, b]), s: INK, w: 1.8, dash: k === 1 ? '6 5' : undefined });
    if (p >= 1) { const q = P(c, tgt[0], tgt[1], tgt[2]); below.push({ d: circ(q[0], q[1], 3.4), f: INK }); }
  });
  // the one boundary: the survey line returns around everything the core routes to
  const bl = MOTION.glide(T, C.Composite + 3.0, C.Composite + 4.2);
  if (bl > 0) {
    const z = -1.0, X = MAT.x + 0.3, Y = MAT.y + 0.3;
    below.push({ d: pl(c, partial([[-X, Y, z], [X, Y, z], [X, -Y, z], [-X, -Y, z], [-X, Y, z]], bl)), s: INK, w: 1.6, dash: '10 7' });
  }

  // backfill: the ring between building and shoring fills to grade
  const bf = MOTION.glide(T, C.Clean + 0.8, C.Clean + 2.6), fz = lerp(PIT.z, 0, bf);
  if (bf > 0) {
    const ring = [[-PIT.x, -PIT.y], [PIT.x, -PIT.y], [PIT.x, PIT.y], [-PIT.x, PIT.y]].map(([x, y]) => [x, y, fz]);
    const plate = [[-PLATE.x, -PLATE.y], [-PLATE.x, PLATE.y], [PLATE.x, PLATE.y], [PLATE.x, -PLATE.y]].map(([x, y]) => [x, y, fz]);
    below.push({ d: poly(c, ring) + poly(c, plate), f: rgb(mix(duo(200), GBG.a, bf)), fr: 'evenodd' });
    WALLS.forEach((w, wi) => {
      if (!faces(c, w.n)) return;
      PILES.map((p, i) => ({ p, i, d: D(c, p.cx, p.cy, -3) })).filter((o) => o.p.w === wi).sort((a, b) => b.d - a.d).forEach(({ p, i }) => {
        const st = pst[i];
        if (st && fz < 0) box(below, c, [p.x0, p.x1, p.y0, p.y1, Math.max(fz, st.bot), 0], p.alt ? 0.7 : 0.8);
      });
    });
  }
  if (bf >= 1) below.length = 0;
  // A finished build's geometry, in buckets of its own: under the map (keptRef) two frames in three reuse the last
  // frame's; the estate, which still moves there, and the map itself are computed every frame.
  const mapStill = AT.estate > C.Map + 5.4;
  const actBuckets = (id, fn) => {
    const kept = keptRef.current, held = kept.acts[id];
    if (mapStill && held && kept.n % 3 !== 0) return held;
    const b = { below: [], hi: [], flats: [], over: [] };
    fn(b);
    kept.acts[id] = b;
    return b;
  };
  const bQ = actBuckets('quantlay', (b) => { stadiumBelow(c, AT.quantlay, C, b.below); stadiumAbove(c, AT.quantlay, C, b.hi, b.flats, b.over); stadiumOpening(c, AT.quantlay, C, b.hi, b.flats, b.over); });
  below.push(...bQ.below);

  // ── above ground ──
  const sv = MOTION.glide(T, 1.2, 2.8), svFade = 1 - MOTION.enter(T, C.Shoring + 3.4, C.Shoring + 4.4);
  if (sv > 0 && svFade > 0) {
    above.push({ d: pl(c, partial([[-PIT.x, PIT.y, 0], [PIT.x, PIT.y, 0], [PIT.x, -PIT.y, 0], [-PIT.x, -PIT.y, 0], [-PIT.x, PIT.y, 0]], sv)), s: INK, w: 1.6, o: svFade, dash: '10 7' });
    [[-PIT.x - 1.8, PIT.y + 1.8], [PIT.x + 1.8, PIT.y + 1.8], [PIT.x + 1.8, -PIT.y - 1.8], [-PIT.x - 1.8, -PIT.y - 1.8]].forEach(([x, y], k) => {
      const p = MOTION.settle(T, 1.4 + k * 0.2, 1.8 + k * 0.2);
      if (p <= 0) return;
      const b0 = P(c, x, y, 0), t0 = P(c, x, y, 2.6 * p);
      above.push({ d: `M${f1(b0[0])} ${f1(b0[1])}L${f1(t0[0])} ${f1(t0[1])}`, s: INK, w: 1.6, o: svFade });
      above.push({ d: `M${f1(t0[0])} ${f1(t0[1])}l15 5l-15 5Z`, f: INK, o: svFade * Math.min(1, p) });
    });
  }
  const dimO = MOTION.enter(T, 2.3, 3.0) * (1 - MOTION.enter(T, C.Shoring + 0.6, C.Shoring + 1.6));
  if (dimO > 0) {
    const tick = (q) => `M${f1(q[0] - 6)} ${f1(q[1] + 6)}L${f1(q[0] + 6)} ${f1(q[1] - 6)}`;
    const fy = -PIT.y - 4.5, rx = PIT.x + 4.5;
    const a = P(c, -PIT.x, fy, 0), b = P(c, PIT.x, fy, 0), r0 = P(c, rx, -PIT.y, 0), r1 = P(c, rx, PIT.y, 0);
    above.push({ d: pl(c, [[-PIT.x, fy, 0], [PIT.x, fy, 0]]) + pl(c, [[-PIT.x, -PIT.y - 1.3, 0], [-PIT.x, fy - 0.8, 0]]) + pl(c, [[PIT.x, -PIT.y - 1.3, 0], [PIT.x, fy - 0.8, 0]]) + tick(a) + tick(b), s: INK, w: 1.1, o: dimO });
    above.push({ d: pl(c, [[rx, -PIT.y, 0], [rx, PIT.y, 0]]) + pl(c, [[PIT.x + 1.3, -PIT.y, 0], [rx + 0.8, -PIT.y, 0]]) + pl(c, [[PIT.x + 1.3, PIT.y, 0], [rx + 0.8, PIT.y, 0]]) + tick(r0) + tick(r1), s: INK, w: 1.1, o: dimO });
    const m0 = P(c, 0, fy, 0), m1 = P(c, rx, 0, 0);
    over.push(<text key="dimA" x={m0[0]} y={m0[1] + 30} textAnchor="middle" fontFamily={MONO} fontSize={19} fill={MUTE} opacity={dimO}>{(2 * PIT.x).toFixed(2)}</text>);
    over.push(<text key="dimB" x={m1[0] + 16} y={m1[1] + 26} fontFamily={MONO} fontSize={19} fill={MUTE} opacity={dimO}>{(2 * PIT.y).toFixed(2)}</text>);
  }
  // impact rings as each pile seats
  pst.forEach((s, i) => {
    if (!s || T < s.land || T > s.land + 0.6) return;
    const p = MOTION.enter(T, s.land, s.land + 0.6), r = 0.6 + 2.8 * p, pc = PILES[i];
    const pts = []; for (let a = 0; a < 20; a++) pts.push([pc.cx + r * Math.cos(a / 20 * Math.PI * 2), pc.cy + r * Math.sin(a / 20 * Math.PI * 2), 0]);
    above.push({ d: poly(c, pts), s: INK, w: 1.2, o: 0.55 * (1 - p) });
  });
  // pile heads above grade + the surface conduit, depth-sorted
  const hi = [];
  PILES.forEach((p, i) => {
    const s = pst[i];
    if (!s || s.top <= 0) return;
    const cut = MOTION.glide(T, C.Clean + 1.6, C.Clean + 2.6), top = lerp(s.top, 0.02, cut), po = s.o * (1 - MOTION.enter(T, C.Clean + 2.3, C.Clean + 2.9));
    if (po <= 0) return;
    const it = []; box(it, c, [p.x0, p.x1, p.y0, p.y1, Math.max(0, s.bot), top], p.alt ? 0.68 : 0.76, { o: po });
    hi.push({ d: D(c, p.cx, p.cy, s.top / 2), items: it });
  });
  MOUNDS.forEach(([x, y, r, h], k) => { const sk = (1 - MOTION.glide(T, C.Clean + 0.2 + k * 0.05, C.Clean + 1.4 + k * 0.05)) * gmul('harness'); if (sk <= 0) return; const it = []; mound(it, c, x, y, r * (0.5 + 0.5 * sk), h * sk, k + 1); hi.push({ d: D(c, x, y, h / 2), items: it }); });
  const ep = MOTION.glide(T, C.Excavate + 0.2, C.Excavate + 2.6);
  const sk2 = 1 - MOTION.glide(T, C.Clean + 0.4, C.Clean + 1.8);
  if (ep > 0 && sk2 > 0) SPOIL.forEach(([x, y, r, h], k) => { const it = []; mound(it, c, x, y, r * (0.4 + 0.6 * ep) * (0.5 + 0.5 * sk2), h * ep * sk2, k + 7); hi.push({ d: D(c, x, y, h / 2), items: it }); });
  const signItems = siteSign(c, TG, C, pick, fly, built);
  const bH = actBuckets('harness', (b) => { const it = officeBuild(c, T, C); if (it.length) b.hi.push({ d: D(c, 0, 0, 0), items: it }); openingDay(c, T, C, b.hi, b.flats); });
  const bA = actBuckets('axis', (b) => { campusFlats(c, AT.axis, C, b.flats); campusObjects(c, AT.axis, C, b.hi, b.over, labels); });
  const bR = actBuckets('resi', (b) => { resumeFlats(c, AT.resi, C, b.flats); resumeObjects(c, AT.resi, C, b.hi, b.over, labels); });
  const flats = [];
  hi.push(...bH.hi, ...bQ.hi, ...bA.hi, ...bR.hi);
  flats.push(...bH.flats, ...bQ.flats, ...bA.flats, ...bR.flats);
  over.push(...bQ.over, ...bA.over, ...bR.over);
  estateFlats(c, AT.estate, C, flats);
  estateYard(c, AT.estate, C, hi, over, labels);
  estateMap(c, AT.estate, C, over, endDx);
  plotGhosts(c, AT, C, hi, flats, hov, fa ? fa.id : actAt(TG, C), overview || !!(fly && !pick), gmul);
  if (pipeHi.length > 1) { const it = []; tubeLine(it, c, pipeHi, 0.28, 0.86, 1 - MOTION.enter(T, C.Clean + 1.2, C.Clean + 2.2), 'url(#hb-fogmask)'); hi.push({ d: D(c, -6, 14, 1), items: it }); }
  hi.sort((a, b) => b.d - a.d).forEach((o) => above.push(...o.items));

  // ── overlay: pulses, query, labels ──
  if (T > C.Nats + 2.3) {
    const segs = PIPE.slice(1).map((q, i) => dist3(PIPE[i], q)), total = segs.reduce((a, b) => a + b, 0);
    const po = MOTION.enter(T, C.Nats + 2.3, C.Nats + 2.7) * (1 - MOTION.enter(T, C.Gate, C.Gate + 0.5));
    for (let k = 0; k < 4; k++) {
      const u = ((T - C.Nats - 2.3) * 0.16 + k / 4) % 1;
      const pt = partial(PIPE, u).pop(), q = P(c, pt[0], pt[1], pt[2]);
      const o = po * Math.min(1, (1 - u) / 0.35);
      over.push(<path key={'pz' + k} d={circ(q[0], q[1], 5)} fill={INK} opacity={o} />);
      over.push(<path key={'pr' + k} d={circ(q[0], q[1], 11)} fill="none" stroke={INK} strokeWidth={1.2} opacity={o * 0.5} />);
    }
  }
  if (vz.tops) {
    const qd = MOTION.glide(T, C.Vector + 2.5, C.Vector + 3.0), qf = 1 - MOTION.enter(T, C.Store, C.Store + 0.5);
    if (qd > 0 && qf > 0) {
      const hx = HITS.reduce((a, k) => a + RODS[k].x + 0.3, 0) / 3, hy = HITS.reduce((a, k) => a + RODS[k].y + 0.3, 0) / 3;
      const Q = [hx, hy, lerp(FLOOR + 12, FLOOR + 8.4, qd)], q = P(c, Q[0], Q[1], Q[2]);
      const lp = MOTION.enter(T, C.Vector + 2.95, C.Vector + 3.35);
      if (lp > 0) {
        let d = '';
        HITS.forEach((k) => { const B = [RODS[k].x + 0.3, RODS[k].y + 0.3, vz.tops[k].z]; d += pl(c, [Q, lerp3(Q, B, lp)]); });
        over.push(<path key="ql" d={d} stroke={INK} strokeWidth={1.4} strokeDasharray="4 4" fill="none" opacity={qf} />);
      }
      over.push(<path key="qp" d={circ(q[0], q[1], 7)} fill={INK} opacity={qd * qf} />);
      over.push(<path key="qr" d={circ(q[0], q[1], 14)} fill="none" stroke={INK} strokeWidth={1.2} opacity={qd * qf * 0.5} />);
      if (labels) over.push(<text key="qt" x={q[0] - 24} y={q[1] + 7} textAnchor="end" fontFamily={MONO} fontSize={21} fill={INK} opacity={qd * qf} stroke={GBG.c} strokeWidth={6} paintOrder="stroke">“how did the pass rush do?”</text>);
    }
  }
  over.push(...officeOverlay(c, T, C));
  if (labels) {
    const opOut = 1 - MOTION.enter(T, C.Sandbox + 0.3, C.Sandbox + 0.8);
    if (opOut > 0) strips.forEach((s) => {
      const o = MOTION.enter(T, s.st + 0.5, s.st + 0.8) * opOut;
      if (o <= 0) return;
      const q = P(c, s.x0 + sw / 2, -6.2, FLOOR);
      over.push(<text key={'op' + s.i} x={q[0]} y={q[1] + 6} textAnchor="middle" fontFamily={MONO} fontSize={18} fill={INK} opacity={o} stroke={GBG.c} strokeWidth={5} paintOrder="stroke">{OPS[s.i]}</text>);
    });
    callouts(C).forEach((L, k) => over.push(<Callout key={'co' + k} c={c} T={T} L={L} />));
  }

  // ground plane with the pit cut out; site grid fades into the page
  const bigR = 'M' + (ext[0] - 400) + ' ' + (ext[1] - 400) + 'H' + (ext[2] + 400) + 'V' + (ext[3] + 400) + 'H' + (ext[0] - 400) + 'Z';
  const hole = [[-PIT.x, -PIT.y], [PIT.x, -PIT.y], [PIT.x, PIT.y], [-PIT.x, PIT.y]].map(([x, y]) => P(c, x, y, 0));
  const stadHole = AT.quantlay > C.Recede ? 'M' + Array.from({ length: SUPN }, (_, k) => { const p = sup((k / SUPN) * Math.PI * 2); return P(c, p[0], p[1], 0); }).map((p) => f1(p[0]) + ' ' + f1(p[1])).join('L') + 'Z' : '';
  const groundD = bigR + 'M' + hole.map((p) => f1(p[0]) + ' ' + f1(p[1])).join('L') + 'Z' + stadHole;
  const so = P(c, STAD.x, STAD.y, 0);
  let gridD = '';
  const GL = 70;
  for (let k = -GL; k <= GL; k += 5) {
    if (Math.abs(k) < PIT.x) gridD += pl(c, [[k, -GL, 0], [k, -PIT.y, 0]]) + pl(c, [[k, PIT.y, 0], [k, GL, 0]]); else gridD += pl(c, [[k, -GL, 0], [k, GL, 0]]);
    if (Math.abs(k) < PIT.y) gridD += pl(c, [[-GL, k, 0], [-PIT.x, k, 0]]) + pl(c, [[PIT.x, k, 0], [GL, k, 0]]); else gridD += pl(c, [[-GL, k, 0], [GL, k, 0]]);
  }
  const o0 = P(c, 0, 0, 0), frx = c.s * 58;

  // An item wholly outside the visible scene (ext, with room for its stroke) is left out: the browser parses and lays
  // out every path it is given, seen or not, and in a close-up most of the estate is out of view. Items with a mask,
  // a clip or a node of their own are kept as they are.
  const cull = [ext[0] - 40, ext[1] - 40, ext[2] + 40, ext[3] + 40];
  const inView = (it) => {
    if (it.node || it.mask || it.clip || !it.d) return true;
    const b = pathBox(it.d);
    if (!b) return true;
    const m = (it.w || 0) + 2;
    return !(b[2] + m < cull[0] || b[0] - m > cull[2] || b[3] + m < cull[1] || b[1] - m > cull[3]);
  };
  const draw = (items, key) => items.map((it, i) => !inView(it) ? null : it.node ? <React.Fragment key={key + i}>{it.node}</React.Fragment> : (
    <path key={key + i} d={it.d} fill={it.f || 'none'} stroke={it.s || 'none'} strokeWidth={it.w || 0}
      opacity={it.o == null ? 1 : it.o} strokeLinejoin="round" strokeLinecap={it.cap || 'butt'}
      strokeDasharray={it.dash} mask={it.mask} fillRule={it.fr} clipPath={it.clip} />
  ));
  // the builds' layers, drawn with dr under the key prefix k; under the map (keptRef) two frames in three reuse the last
  const layersOf = (dr, k) => {
    const kept = keptRef.current, mapStill = AT.estate > C.Map + 5.4, held = kept.layers[k];
    if (mapStill && held && kept.n % 3 !== 0) return held;
    const L = { below: dr(below, k + 'b'), flats: dr(flats, k + 'f'), above: dr(above, k + 'a'), sign: dr(signItems, k + 's') };
    kept.layers[k] = L;
    return L;
  };

  let builtLayer = null, builtOver = null;
  if (RT < 1) {
    const bB = [], fB = [], hB = [], oB = [], has = (id) => built.indexOf(id) >= 0, Tb = (id) => builtT(ACT_BY[id], C);
    if (has('harness')) { const Th = Tb('harness'), it = officeBuild(c, Th, C); if (it.length) hB.push({ d: D(c, 0, 0, 0), items: it }); openingDay(c, Th, C, hB, fB); oB.push(...officeOverlay(c, Th, C)); }
    if (has('quantlay')) { const Tq = Tb('quantlay'); stadiumBelow(c, Tq, C, bB); stadiumAbove(c, Tq, C, hB, fB, oB); stadiumOpening(c, Tq, C, hB, fB, oB); }
    if (has('axis')) { const Ta = Tb('axis'); campusFlats(c, Ta, C, fB); campusObjects(c, Ta, C, hB, oB, labels); }
    if (has('resi')) { const Tr = Tb('resi'); resumeFlats(c, Tr, C, fB); resumeObjects(c, Tr, C, hB, oB, labels); }
    if (has('estate')) { const Te = Tb('estate'); estateFlats(c, Te, C, fB); estateYard(c, Te, C, hB, oB, labels); }
    const aB = [];
    hB.sort((a, b) => b.d - a.d).forEach((o) => aB.push(...o.items));
    builtLayer = <g opacity={1 - RT}>{draw(bB, 'bb')}{draw(fB, 'bf')}{draw(aB, 'ba')}</g>;
    builtOver = <g opacity={1 - RT}>{oB}</g>;
  }
  // the scene's own definitions: the glow, the fog and the ground's cut-outs
  const sceneDefs = (
    <React.Fragment>
      <radialGradient id="hb-glow">
        <stop offset="0" stopColor="#fff6d6" stopOpacity="0.9" />
        <stop offset="0.35" stopColor="#ffe9b8" stopOpacity="0.35" />
        <stop offset="1" stopColor="#ffe9b8" stopOpacity="0" />
      </radialGradient>
      <radialGradient id="hb-fog">
        <stop offset="0" stopColor="#fff" />
        <stop offset="0.45" stopColor="#fff" />
        <stop offset="1" stopColor="#000" />
      </radialGradient>
      <mask id="hb-fogmask2" maskUnits="userSpaceOnUse" x={ext[0]} y={ext[1]} width={ext[2] - ext[0]} height={ext[3] - ext[1]}>
        <rect width={W} height={H} fill="#000" />
        <ellipse cx={so[0]} cy={so[1]} rx={c.s * 52} ry={c.s * 52 * Math.max(0.45, c.sp)} fill="url(#hb-fog)" />
      </mask>
      <clipPath id="hb-groundclip"><path d={groundD} clipRule="evenodd" /></clipPath>
      <clipPath id="hb-stadclip"><path d={bigR + stadHole} clipRule="evenodd" /></clipPath>
      <mask id="hb-fogmask" maskUnits="userSpaceOnUse" x={ext[0]} y={ext[1]} width={ext[2] - ext[0]} height={ext[3] - ext[1]}>
        <rect width={W} height={H} fill="#000" />
        <ellipse cx={o0[0]} cy={o0[1]} rx={frx} ry={frx * Math.max(0.45, c.sp)} fill="url(#hb-fog)" />
      </mask>
    </React.Fragment>
  );
  // A tall screen: the whole scene draws in the page-sized layer behind (bgHost), framed below the words, with its
  // labels; the words, the site plan, the plots' labels and the buttons draw in the layer above (uiHost), at the
  // layer's own scale, over a ground that fades into the scene where the words end.
  let LT, LM, LP; // the builds' layers in the tall, the main and the portal svg
  if (tall) {
    // the fogs as gradient strokes (hb-fogstroke, hb-fogstroke2 in the defs below) in place of their masks
    const FOG_STROKE = { 'url(#hb-fogmask)': 'url(#hb-fogstroke)', 'url(#hb-fogmask2)': 'url(#hb-fogstroke2)' };
    const drawT = (items, key) => draw(items.map((it) => it.mask && FOG_STROKE[it.mask] ? Object.assign({}, it, { mask: undefined, s: FOG_STROKE[it.mask] }) : it), key);
    const uiK = tall.tk, uiW = lay.aw / uiK, uiH = lay.ah / uiK, pad = tall.pad / uiK, capTop = (HDR_H + tall.gap) / uiK;
    const capW = side ? (tall.colW - tall.pad - 12) / uiK : uiW - 2 * pad;
    const toUI = (q) => [(q[0] * lay.k + lay.ox) / uiK, (q[1] * lay.k + lay.oy) / uiK];
    // the ground behind the words: down to where they end (tall), or across the column (side)
    const vb = ext[0] + ' ' + ext[1] + ' ' + (ext[2] - ext[0]) + ' ' + (ext[3] - ext[1]);
    const povH = ((side ? lay.ah - 16 : lay.ah * 0.62) - HDR_H - tall.gap) / uiK; // the point of view's room: the column, or above the map as a caption's is
    const items = captionItems(C, endIds).map((it) => (it.text && it.text.type === PovCap ? Object.assign({}, it, { text: React.cloneElement(it.text, { width: capW, maxH: povH }) }) : it));
    const portal = typeof ReactDOM !== 'undefined' && ReactDOM.createPortal;
    return (
      <div data-screen-label={'t=' + Math.floor(TG) + 's'} style={{ position: 'absolute', inset: 0 }}>
        {bgHost && portal ? ReactDOM.createPortal(
          <svg width={lay.aw} height={lay.ah} viewBox={vb} style={{ position: 'absolute', left: 0, top: 0, display: 'block' }}>
            <defs>
              {sceneDefs}
              <radialGradient id="hb-fogstroke" gradientUnits="userSpaceOnUse" cx={o0[0]} cy={o0[1]} r={frx} gradientTransform={'translate(0 ' + f1(o0[1]) + ') scale(1 ' + Math.max(0.45, c.sp).toFixed(3) + ') translate(0 ' + f1(-o0[1]) + ')'}>
                <stop offset="0" stopColor={INK} />
                <stop offset="0.45" stopColor={INK} />
                <stop offset="1" stopColor={INK} stopOpacity="0" />
              </radialGradient>
              <radialGradient id="hb-fogstroke2" gradientUnits="userSpaceOnUse" cx={so[0]} cy={so[1]} r={c.s * 52} gradientTransform={'translate(0 ' + f1(so[1]) + ') scale(1 ' + Math.max(0.45, c.sp).toFixed(3) + ') translate(0 ' + f1(-so[1]) + ')'}>
                <stop offset="0" stopColor={INK} />
                <stop offset="0.45" stopColor={INK} />
                <stop offset="1" stopColor={INK} stopOpacity="0" />
              </radialGradient>
            </defs>
            {bgFx(bgS, 'pt', ext)}
            {/* no frame mask here: on a tall screen the frame is the screen, and Safari paints a mask of the whole page
                into its own buffer every frame; the grid's fog is a gradient stroke for the same reason */}
            <g>
              {(LT = layersOf(drawT, 'p')).below}
              <g clipPath="url(#hb-groundclip)">{bgFx(bgS, 'ph', ext)}</g>
              <path d={gridD} stroke="url(#hb-fogstroke)" strokeWidth={1} opacity={0.09 * (1 - MOTION.enter(T, C.Clean + 1.5, C.Clean + 3.0)) * gmul('harness')} fill="none" />
              {LT.flats}
              {LT.above}
              {builtLayer}
              {LT.sign}
            </g>
            {esWash > 0 && <rect x={ext[0]} y={ext[1]} width={ext[2] - ext[0]} height={ext[3] - ext[1]} fill={rgb(ES.ground)} opacity={0.86 * esWash} />}
            {over}{builtOver}
          </svg>, bgHost) : null}
        {uiHost && portal ? ReactDOM.createPortal(
          <div style={{ position: 'absolute', inset: 0 }}>
            {/* the ground behind the words, as a CSS gradient of this frame's ground colour (GBG): the act's wipe
                passes under the words unseen, and a gradient costs Safari nothing per frame where a masked SVG wash
                was a buffer of the whole page */}
            <div style={{ position: 'absolute', left: 0, top: 0, width: lay.aw, height: lay.ah, pointerEvents: 'none', background: side
              ? 'linear-gradient(to right, ' + GBG.c + ' ' + (tall.colW - 12) + 'px, transparent ' + (tall.colW + 40) + 'px)'
              : 'linear-gradient(to bottom, ' + GBG.c + ' ' + (tall.top - 8) + 'px, transparent ' + (tall.top + 44) + 'px)' }}></div>
            <div style={{ position: 'absolute', left: 0, top: 0, width: uiW, height: uiH, transform: 'scale(' + uiK + ')', transformOrigin: '0 0' }}>
              {overO > 0 && <PlotMarkers c={c} o={overO} built={built} hov={hov} setHov={setHov} onPick={onPick} map={toUI} size={[uiW, uiH]} bare={!planLabels} />}
              {captions && <HeldCaptions comp={comp} items={items} style={{ left: pad, top: capTop, right: 'auto', bottom: 'auto', width: capW, textAlign: 'left', font: 'inherit', color: INK, textShadow: 'none' }} />}
              {overO > 0 && <SitePlanUI o={overO} built={built} hov={hov} setHov={setHov} onPick={onPick} onPlayAll={onPlayAll} onClear={onClear} box={{ left: pad, top: capTop, width: capW }} />}
              {focusO > 0 && <FocusCard a={fa} o={focusO} onPlay={onPlay} onPlan={onPlan} box={{ left: pad, top: capTop, width: capW }} />}
              {showEnd && <EndBar pick={pick} built={built} onPlan={onPlan} onPick={onPick} box={{ left: pad, bottom: ((side ? 14 : 84) + foot) / uiK, width: capW }} />}
            </div>
          </div>, uiHost) : null}
      </div>
    );
  }
  return (
    <div data-screen-label={'t=' + Math.floor(TG) + 's'} style={{ position: 'absolute', inset: 0, background: GBG.c, overflow: 'hidden' }}>
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} style={{ position: 'absolute', inset: 0, display: 'block' }}>
        <defs>
          {frameDefs('', fr, ext, FE)}
          {sceneDefs}
        </defs>
        {bgFx(bgS, 'lo', ext)}
        <g mask="url(#hb-frame)">
        {(LM = layersOf(draw, '')).below}
        <g clipPath="url(#hb-groundclip)">{bgFx(bgS, 'hi', ext)}</g>
        <path d={gridD} stroke={INK} strokeWidth={1} opacity={0.09 * (1 - MOTION.enter(T, C.Clean + 1.5, C.Clean + 3.0)) * gmul('harness')} fill="none" mask="url(#hb-fogmask)" />
        {LM.flats}
        {LM.above}
        {builtLayer}
        {LM.sign}
        </g>
      </svg>
      {bgHost && lay && typeof ReactDOM !== 'undefined' && ReactDOM.createPortal ? ReactDOM.createPortal(
        <svg width={lay.aw} height={lay.ah} viewBox={ext[0] + ' ' + ext[1] + ' ' + (ext[2] - ext[0]) + ' ' + (ext[3] - ext[1])} style={{ position: 'absolute', left: 0, top: 0, display: 'block' }}>
          <defs>{frameDefs('-p', fr, ext, FE)}</defs>
          {bgFx(bgS, 'pt', ext)}
          {ap > 0.002 && (
            <g mask="url(#hb-frame-p)">
              {(LP = layersOf(draw, 'p')).below}
              <g clipPath="url(#hb-groundclip)">{bgFx(bgS, 'ph', ext)}</g>
              <path d={gridD} stroke={INK} strokeWidth={1} opacity={0.09 * (1 - MOTION.enter(T, C.Clean + 1.5, C.Clean + 3.0)) * gmul('harness')} fill="none" mask="url(#hb-fogmask)" />
              {LP.flats}
              {LP.above}
              {builtLayer}
              {LP.sign}
            </g>
          )}
          {esWash > 0 && <rect x={ext[0]} y={ext[1]} width={ext[2] - ext[0]} height={ext[3] - ext[1]} fill={rgb(ES.ground)} opacity={0.86 * esWash} />}
        </svg>, bgHost) : null}
      {captions && (
        <svg width={W} height={H} viewBox={'0 0 ' + W + ' ' + H} style={{ position: 'absolute', inset: 0, display: 'block', pointerEvents: 'none' }}>
          <defs>
            <linearGradient id="hb-capg" x1="0" y1="0" x2="820" y2="0" gradientUnits="userSpaceOnUse">
              <stop offset="0" stopColor="#fff" stopOpacity="0.92" />
              <stop offset="0.38" stopColor="#fff" stopOpacity="0.7" />
              <stop offset="1" stopColor="#fff" stopOpacity="0" />
            </linearGradient>
            <mask id="hb-capmask" maskUnits="userSpaceOnUse" x={ext[0]} y={ext[1]} width={ext[2] - ext[0]} height={ext[3] - ext[1]}><rect width="820" height={H} fill="url(#hb-capg)" /></mask>
          </defs>
          <g mask="url(#hb-capmask)">{bgFx(bgS, 'cap', ext)}</g>
        </svg>
      )}
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} style={{ position: 'absolute', inset: 0, display: 'block', pointerEvents: 'none' }}>{over}{builtOver}</svg>
      {captions && (
        <HeldCaptions comp={comp} items={captionItems(C, endIds)} style={{ left: 120, top: 104, right: 'auto', bottom: 'auto', width: 640, textAlign: 'left', font: 'inherit', color: INK, textShadow: 'none' }} />
      )}
      {overO > 0 && (
        <svg width={W} height={H} viewBox={'0 0 ' + W + ' ' + H} style={{ position: 'absolute', inset: 0, display: 'block', pointerEvents: 'none', opacity: overO }}>
          <defs>
            <linearGradient id="hb-plang" x1="0" y1="0" x2="1080" y2="0" gradientUnits="userSpaceOnUse">
              <stop offset="0" stopColor="#fff" stopOpacity="0.98" />
              <stop offset="0.78" stopColor="#fff" stopOpacity="0.96" />
              <stop offset="1" stopColor="#fff" stopOpacity="0" />
            </linearGradient>
            <mask id="hb-planmask" maskUnits="userSpaceOnUse" x="0" y="0" width={W} height={H}><rect width="1080" height={H} fill="url(#hb-plang)" /></mask>
          </defs>
          <g mask="url(#hb-planmask)">{bgFx(bgS, 'plan', ext)}</g>
        </svg>
      )}
      {overO > 0 && <PlotMarkers c={c} o={overO} built={built} hov={hov} setHov={setHov} onPick={onPick} />}
      {overO > 0 && <SitePlanUI o={overO} built={built} hov={hov} setHov={setHov} onPick={onPick} onPlayAll={onPlayAll} onClear={onClear} />}
      {focusO > 0 && <FocusCard a={fa} o={focusO} onPlay={onPlay} onPlan={onPlan} />}
      {showEnd && <EndBar pick={pick} built={built} onPlan={onPlan} onPick={onPick} />}
    </div>
  );
}

// ── App shell: scroll-scrubbed (landing page) or autoplay ───────────────
// The cues and length of the play timeline (each scene's dur: what the scroll seeks). aDur is the authored length
// (each scene's nat, or its dur): the composition's own clock (useComposition().T and its CUES) runs on that one.
function cueTableFrom(svg) {
  const cue = {};
  let acc = 0, aAcc = 0;
  try { JSON.parse((svg && svg.getAttribute('data-om-timeline-scenes')) || window.OM_SCENES).forEach((s0) => { if (!(s0.name in cue)) cue[s0.name] = acc; acc += s0.dur; aAcc += typeof s0.nat === 'number' && s0.nat > 0 ? s0.nat : s0.dur; }); } catch (e) {}
  return { C: withSubCues(cue), dur: acc, aDur: aAcc };
}

// The progress rail (specs/Landing UX Review.dc.html: "a slim five-part progress rail at the edge, with the current
// build filling. Clicking a part jumps there, which also gives you a way back from anywhere"). One part per build,
// filling as the story plays; the current build's name shows while the story moves, and any part's under a mouse;
// tapping a part flies there. It reads the playhead itself (curRef), so the page doesn't render for it every frame.
function ProgressRail({ curRef, C, dur, onJump, narrow, lift = 0 }) {
  const ref = React.useRef(null);
  const [hv, setHv] = React.useState(null);
  React.useEffect(() => {
    let raf, last = '', movedAt = -1e9, prevT = null;
    const spans = ACTS.map((a, i) => [i === 0 ? 0.6 : actStart(a, C), ACTS[i + 1] ? actStart(ACTS[i + 1], C) : dur]);
    const loop = (ts) => {
      const T = curRef.current, el = ref.current;
      if (el && typeof T === 'number') {
        if (prevT == null || Math.abs(T - prevT) > 0.01) { if (prevT != null) movedAt = ts; prevT = T; }
        const cur = T < 0.6 ? -1 : spans.findIndex(([, e], i) => T < e || i === spans.length - 1);
        const fills = spans.map(([s0, e]) => Math.max(0, Math.min(1, (T - s0) / (e - s0))));
        const show = ts - movedAt < 1400 ? 1 : 0;
        const key = fills.map((f) => f.toFixed(3)).join() + '|' + cur + '|' + show;
        if (key !== last) {
          last = key;
          el.querySelectorAll('[data-part]').forEach((n, i) => {
            n.querySelector('[data-fill]').style.transform = 'scaleY(' + fills[i].toFixed(3) + ')';
            n.querySelector('[data-bar]').style.width = i === cur ? '4px' : '3px';
            n.style.setProperty('--show', i === cur ? show : 0);
          });
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [curRef, C, dur]);
  return (
    <nav ref={ref} aria-label="The five builds" style={{ position: 'absolute', right: narrow ? 0 : 8, top: HDR_H + 18, bottom: (narrow ? 96 : 100) + lift, transition: REDUCED ? 'none' : 'bottom 200ms ease', width: 28, zIndex: 4, display: 'flex', flexDirection: 'column', gap: 6 }}>
      {ACTS.map((a) => (
        <button key={a.id} data-part="1" type="button" aria-label={'Go to ' + a.n + ' · ' + a.name} onClick={() => { setHv(null); onJump(a.id); }}
          onPointerEnter={(e) => { if (e.pointerType === 'mouse') setHv(a.id); }} onPointerLeave={() => setHv(null)}
          style={{ all: 'unset', position: 'relative', flex: '1 1 0', minHeight: 24, cursor: 'pointer', display: 'flex', justifyContent: 'center', '--show': 0 }}>
          <span data-bar="1" style={{ position: 'relative', width: 3, height: '100%', borderRadius: 2, background: 'rgba(20,32,26,0.14)', overflow: 'hidden', transition: 'width 200ms ease-out' }}>
            <span data-fill="1" style={{ position: 'absolute', inset: 0, background: rgb(EC.accent), transformOrigin: 'top', transform: 'scaleY(0)' }}></span>
          </span>
          <span aria-hidden="true" style={{ position: 'absolute', right: 26, top: -2, whiteSpace: 'nowrap', padding: '3px 8px', borderRadius: 6, background: rgb(EC.surface), boxShadow: 'inset 0 0 0 1px ' + rgb(EC.rule), font: '500 11px/16px ' + ECF.label, letterSpacing: '0.06em', textTransform: 'uppercase', color: rgb(EC.ink), opacity: hv === a.id ? 1 : 'var(--show)', transition: 'opacity 240ms ease', pointerEvents: 'none' }}>{a.n + ' · ' + a.name}</span>
        </button>
      ))}
    </nav>
  );
}

// The bar while Play runs (specs/Landing UX Review.dc.html: "Play has no way out" … "a slim bar while playing: pause,
// progress with act ticks, skip to the next act, and ← Site plan"). Space pauses and Escape leaves, as with a video. Like
// the rail, it reads the playhead itself (curRef). at: the build Play is in.
const clock = (s) => { const t = Math.max(0, Math.round(s)); return Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0'); };
function PlayBar({ curRef, C, dur, act, at, paused, onPause, onSkip, onSeek, onExit, narrow, right, lift = 0 }) {
  const fillRef = React.useRef(null), timeRef = React.useRef(null), trackRef = React.useRef(null);
  const s0 = act ? actStart(act, C) : 0, e0 = act && act.end ? actEnd(act, C, dur) - 0.12 : dur, len = Math.max(0.001, e0 - s0);
  const ticks = (act ? [C[act.finale]] : ACTS.slice(1).map((a) => actStart(a, C))).map((t) => (t - s0) / len).filter((u) => u > 0 && u < 1);
  React.useEffect(() => {
    let raf, last = '';
    const loop = () => {
      const T = Math.max(s0, Math.min(e0, curRef.current || 0)), key = T.toFixed(2);
      if (key !== last) {
        last = key;
        if (fillRef.current) fillRef.current.style.transform = 'scaleX(' + ((T - s0) / len).toFixed(4) + ')';
        if (timeRef.current) timeRef.current.textContent = clock(T - s0) + ' / ' + clock(len);
        if (trackRef.current) { trackRef.current.setAttribute('aria-valuenow', String(Math.round(T - s0))); trackRef.current.setAttribute('aria-valuetext', clock(T - s0) + ' of ' + clock(len)); }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [curRef, s0, e0, len]);
  const seekAt = (x) => { const r = trackRef.current.getBoundingClientRect(); onSeek(s0 + Math.max(0, Math.min(1, (x - r.left) / Math.max(1, r.width))) * len); };
  const keys = (e) => {
    const T = Math.max(s0, Math.min(e0, curRef.current || 0)), step = { ArrowLeft: -5, ArrowDown: -5, ArrowRight: 5, ArrowUp: 5, PageDown: -15, PageUp: 15 }[e.key];
    if (step != null) { e.preventDefault(); onSeek(Math.max(s0, Math.min(e0, T + step))); }
    else if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); onSeek(e.key === 'Home' ? s0 : e0); }
  };
  const i = act ? -1 : ACTS.findIndex((a) => a.id === at), next = act ? null : ACTS[Math.max(0, i) + 1] || null;
  const skip = next ? 'Next: ' + next.name : 'Skip to the end';
  const S = { surface: rgb(EC.surface), ink: rgb(EC.ink), muted: rgb(EC.muted), rule: rgb(EC.rule), accent: rgb(EC.accent), soft: rgb(EC.soft) };
  const btn = { all: 'unset', boxSizing: 'border-box', cursor: 'pointer', flex: 'none', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8, minWidth: 44, height: 44, padding: '0 10px', borderRadius: 10, font: '500 13px/18px ' + ECF.sans, color: S.ink, whiteSpace: 'nowrap' };
  const pad = 'clamp(24px, 6.667vw, 96px)';
  return (
    <div role="group" aria-label="Play" data-hb-playbar="1" style={{ position: 'absolute', zIndex: 4, left: narrow ? 16 : pad, right: narrow ? 16 : undefined, bottom: (narrow ? 88 : 24) + lift, transition: REDUCED ? 'none' : 'bottom 200ms ease', width: narrow ? undefined : 'min(600px, calc(100% - ' + pad + ' - ' + (368 + right) + 'px))', boxSizing: 'border-box', display: 'flex', alignItems: 'center', gap: narrow ? 2 : 6, height: 52, padding: '0 4px', borderRadius: 12, background: S.surface, boxShadow: 'inset 0 0 0 1px ' + S.rule + ', 0 12px 32px rgba(20,32,26,0.12)', fontFamily: ECF.sans }}>
      <button type="button" onClick={onPause} aria-label={paused ? 'Play' : 'Pause'} aria-keyshortcuts="Space" style={btn}>
        <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">{paused ? <path d="M3.5 2L12 7L3.5 12Z" fill="currentColor" /> : <path d="M3.5 2.5h2.4v9H3.5zM8.1 2.5h2.4v9H8.1z" fill="currentColor" />}</svg>
      </button>
      <div ref={trackRef} role="slider" tabIndex={0} aria-label="Where Play is" aria-valuemin={0} aria-valuemax={Math.round(len)} onKeyDown={keys}
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); seekAt(e.clientX); }} onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) seekAt(e.clientX); }}
        style={{ position: 'relative', flex: '1 1 auto', minWidth: 60, height: 44, cursor: 'pointer', touchAction: 'none', borderRadius: 6 }}>
        <span style={{ position: 'absolute', left: 0, right: 0, top: 20, height: 4, borderRadius: 2, background: 'rgba(20,32,26,0.12)', overflow: 'hidden' }}>
          <span ref={fillRef} style={{ position: 'absolute', inset: 0, background: S.accent, transformOrigin: 'left', transform: 'scaleX(0)' }}></span>
        </span>
        {ticks.map((u, k) => <span key={k} aria-hidden="true" style={{ position: 'absolute', left: (u * 100).toFixed(3) + '%', top: 16, width: 2, height: 12, marginLeft: -1, borderRadius: 1, background: S.ink, opacity: 0.4 }}></span>)}
      </div>
      {!narrow && <span ref={timeRef} style={{ flex: 'none', minWidth: 76, textAlign: 'right', font: '500 11px/16px ' + ECF.label, letterSpacing: '0.06em', color: S.muted }}></span>}
      <button type="button" onClick={onSkip} aria-label={skip} style={btn}>
        {narrow ? <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M2.5 2.5L8.5 7L2.5 11.5ZM9.6 2.5h2.2v9H9.6z" fill="currentColor" /></svg> : <span>{skip}</span>}
      </button>
      <button type="button" onClick={onExit} aria-label="Leave Play for the site plan" aria-keyshortcuts="Escape" style={Object.assign({}, btn, { background: S.soft })}>{narrow ? <span aria-hidden="true" style={{ font: '400 20px/1 ' + ECF.sans }}>×</span> : '← Site plan'}</button>
    </div>
  );
}

// A word from the page, for a moment: "Replaying all five from the ground up" as the full story starts over what was
// built (the review). Under the header on a wide screen; above the controls at the foot of a tall one.
function Notice({ notice, tall, low }) {
  const [on, setOn] = React.useState(false);
  React.useEffect(() => {
    if (!notice) return;
    setOn(true);
    const id = setTimeout(() => setOn(false), 3200);
    return () => clearTimeout(id);
  }, [notice]);
  return (
    <div role="status" style={Object.assign({ position: 'absolute', left: '50%', transform: 'translateX(-50%)', zIndex: 4, pointerEvents: 'none', opacity: on ? 1 : 0, transition: REDUCED ? 'none' : 'opacity 240ms ease' }, tall ? { bottom: low } : { top: HDR_H + 12 })}>
      {notice && <span style={{ display: 'inline-flex', alignItems: 'center', minHeight: 32, padding: '0 12px', borderRadius: 10, background: rgb(EC.surface), boxShadow: 'inset 0 0 0 1px ' + rgb(EC.rule) + ', 0 8px 24px rgba(20,32,26,0.08)', font: '500 11px/16px ' + ECF.label, letterSpacing: '0.06em', textTransform: 'uppercase', color: rgb(EC.ink), whiteSpace: 'nowrap' }}>{on ? notice.text : ''}</span>}
    </div>
  );
}

// The visit, kept for this tab (sessionStorage): which plot is open, what is built, where the scroll or Play stands. A
// demo's way back, the browser's Back and a reload return to the same spot (the review: "Coming back costs the
// whole journey", "BUILT marks reset on reload"). A plot's address (#harness, #quantlay…) opens that plot.
const VISIT = 'hb-visit';
const REPLAY = 'Replaying all five from the ground up';
const plotOf = (hash) => { const id = String(hash || '').replace(/^#/, ''); return ACT_BY[id] ? id : null; };
const urlFor = (id) => location.pathname + location.search + (id ? '#' + id : '');
function readVisit() { try { const v = JSON.parse(sessionStorage.getItem(VISIT) || 'null'); return v && v.v === 1 ? v : null; } catch (e) { return null; } }
function writeVisit(v) { try { sessionStorage.setItem(VISIT, JSON.stringify(v)); } catch (e) {} }
// The landing scrolls the page itself, as any page does, so a phone's browser bars give way as it goes (owner,
// 2026-10-08: the native scroll, "where the search bar goes away"). Its length is taken against the large viewport
// (100lvh), which stays put while those bars come and go; with a bar showing, the last bit of scroll just reads as the end.
let LVH = 0;
const lvh = () => {
  if (!LVH) { const d = document.createElement('div'); d.style.cssText = 'position:fixed;top:0;width:0;height:100lvh;visibility:hidden;pointer-events:none'; document.body.appendChild(d); LVH = d.offsetHeight || window.innerHeight; d.remove(); }
  return LVH;
};
if (typeof window !== 'undefined') window.addEventListener('resize', () => { LVH = 0; });
const PAGE = {
  get el() { return document.scrollingElement || document.documentElement; },
  get top() { return this.el.scrollTop; },
  set top(y) { this.el.scrollTop = y; },
  get max() { return Math.max(0, this.el.scrollHeight - lvh()); },
};
function bootVisit() {
  const v = readVisit(), id = plotOf(location.hash);
  const built = v && Array.isArray(v.built) ? v.built.filter((x) => ACT_BY[x]) : NONE;
  const kept = v && v.pick && (ACT_BY[v.pick.act] || v.pick.act === 'all') ? { act: v.pick.act, mode: v.pick.mode === 'play' || v.pick.act === 'all' ? 'play' : 'focus' } : null;
  // an address opens its plot, where this visit left it if it was there
  const pick = id ? (kept && kept.act === id ? kept : { act: id, mode: 'focus' }) : kept;
  const here = !!v && (!id || !!(kept && kept.act === id));
  return { built, pick, paused: !!(pick && pick.mode === 'play'), prog: here ? +v.prog || 0 : 0, t: here && typeof v.t === 'number' ? v.t : null };
}

// The résumé menu, as components/ResumeMenu.astro draws it in the first frame and on the landing: a <details> of the general
// résumés (lib/resumes.ts); scripts/resume-menu.ts closes it on Escape or a click outside.
function ResumeMenu() {
  return (
    <details className="rmenu hb-wide" data-rmenu="">
      <summary className="hb-link">Résumé (PDF)<svg className="rmenu-chev" width="10" height="10" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 4.5L6 7.5L9 4.5" /></svg></summary>
      <ul className="rmenu-panel">
        {RESUMES.map((r) => <li key={r.href}><a href={r.href}>{r.role}</a></li>)}
      </ul>
    </details>
  );
}

// The top bar is the landing's header (components/landing/Header.astro; the classes are styles/build-topbar.css, which
// FirstFrame.astro uses too), so this page doesn't read as a separate site: the same name, role and links. The name goes to
// the landing, and Ask my agent opens the Ask palette here. Its height is HDR_H.
function SiteHeader({ right = 0 }) {
  const ref = React.useRef(null);
  // A phone: iOS pins a fixed box to the layout viewport, which moves under a pinch and a pan, so the header went with
  // the page. It keeps its place at the top of the visible viewport instead (the page always has its frame), by the
  // visible viewport's offset and the inverse of its scale; at scale 1 with no offset it is left alone.
  React.useEffect(() => {
    const vv = window.visualViewport, el = ref.current;
    if (!vv || !el || !(window.matchMedia && window.matchMedia('(pointer: coarse)').matches)) return;
    let last = '';
    const on = () => {
      const z = vv.scale || 1, ox = Math.round(vv.offsetLeft || 0), oy = Math.round(vv.offsetTop || 0);
      const tf = Math.abs(z - 1) > 0.001 || ox || oy ? 'translate(' + ox + 'px, ' + oy + 'px) scale(' + (1 / z).toFixed(4) + ')' : '';
      if (tf !== last) { last = tf; el.style.transform = tf; el.style.transformOrigin = '0 0'; }
    };
    vv.addEventListener('resize', on); vv.addEventListener('scroll', on); window.addEventListener('scroll', on);
    on();
    return () => { vv.removeEventListener('resize', on); vv.removeEventListener('scroll', on); window.removeEventListener('scroll', on); el.style.transform = ''; };
  }, []);
  return (
    <header ref={ref} className="hb-top" style={{ right, height: HDR_H }}>
      <div className="hb-top-in">
        <div className="hb-id">
          <a className="hb-name" href="/">Leo Coleman</a>
          <div className="hb-role">Applied AI engineer<span className="hb-city">, Holly Springs, NC</span></div>
        </div>
        <nav className="hb-nav" aria-label="Contact">
          <a className="hb-link hb-wide" href="/#experience">Experience</a>
          <button className="hb-link hb-mid" type="button" onClick={() => window.dispatchEvent(new CustomEvent('hb-ask', { detail: 'toggle' }))}>Ask my agent</button>
          <ResumeMenu />
          <a className="hb-link hb-wide" href="https://www.linkedin.com/in/leo-coleman-a6815296/">LinkedIn</a>
          <a className="hb-btn" href="mailto:lcoleman0422@yahoo.com">Email Leo</a>
        </nav>
      </div>
    </header>
  );
}

function HarnessBuild() {
  const [t, setTweak] = useTweaks(window.TWEAK_DEFAULTS || { motionEditor: true, mode: 'Scroll', labels: true, captions: true });
  const scroll = t.mode === 'Scroll';
  const scRef = React.useRef(null);
  // where the visit stands as the page opens: a plot's address, this tab's visit so far, or the site plan (bootVisit)
  const boot = React.useMemo(bootVisit, []);
  const [pick, setPick] = React.useState(boot.pick);
  const [built, setBuilt] = React.useState(boot.built);
  const [paused, setPaused] = React.useState(boot.paused);
  const [notice, setNotice] = React.useState(null);
  const [playDone, setPlayDone] = React.useState(false);
  const [reduced, setReduced] = React.useState(() => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches));
  REDUCED = reduced;
  React.useEffect(() => {
    const mq = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)');
    if (!mq) return;
    const on = () => setReduced(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  const [fly, setFly] = React.useState(null);
  const [focus, setFocus] = React.useState('plan');
  const [atPlan, setAtPlan] = React.useState(true);
  const [askOpen, setAskOpen] = React.useState(false);
  const [colW, setColW] = React.useState(0), [colA, setColA] = React.useState(0);
  React.useEffect(() => {
    const from = colRef.current, to = colW, t0 = performance.now();
    // at the end, a resize nudge makes the engine's Stage re-fit even where its ResizeObserver lags
    const step = () => { const p = Math.min(1, (performance.now() - t0) / 450), v = from + (to - from) * (1 - Math.pow(1 - p, 3)); colRef.current = v; setColA(v); if (measureRef.current) measureRef.current(); if (p >= 1) setTimeout(() => window.dispatchEvent(new Event('resize')), 30); return p >= 1; };
    if (Math.abs(to - from) < 0.5 || step()) return;
    const id = setInterval(() => { if (step()) clearInterval(id); }, 16);
    return () => clearInterval(id);
  }, [colW]);
  React.useEffect(() => { const on = (e) => { const d = e.detail || {}; setAskOpen(!!d.open); setColW(d.open && !d.overlay ? d.w || 0 : 0); }; window.addEventListener('hb-ask-state', on); return () => window.removeEventListener('hb-ask-state', on); }, []);
  const stageBox = React.useRef(null);
  const [lay, setLay] = React.useState(null);
  const [bgHost, setBgHost] = React.useState(null);
  const [uiHost, setUiHost] = React.useState(null);
  const uiRef = React.useRef(null), capRef = React.useRef(null), sboxRef = React.useRef(null);
  const setUi = React.useCallback((el) => { uiRef.current = el; setUiHost(el); }, []);
  const viewRef = React.useRef(null);
  const [sbox, setSbox] = React.useState(null);
  sboxRef.current = sbox;
  const colRef = React.useRef(0), measureRef = React.useRef(null);
  React.useEffect(() => {
    const el = stageBox.current;
    if (!el) return;
    const measure = () => {
      const vw = viewRef.current ? viewRef.current.clientWidth : el.clientWidth, vh = viewRef.current ? viewRef.current.clientHeight : el.clientHeight + HDR_H, aw = Math.max(1, vw - colRef.current), ah = el.clientHeight;
      if (!(aw > 0 && ah > 0)) return;
      if (aw / ah >= TALL_AT) {
        const k = Math.min(aw / W, ah / H);
        if (k >= SIDE_BELOW) {
          const w = W * k, h = H * k;
          setSbox({ left: (aw - w) / 2, top: (ah - h) * STAGE_BIAS, w, h, aw, vh, tall: null });
          return;
        }
        // A sideways phone: the words in a column on the left at a scale read there, the scene centred to its right.
        const tk = Math.max(0.46, Math.min(0.6, ah / 620)), colW = Math.max(320, Math.min(540, aw * 0.46));
        const cx = colW + (aw - colW) / 2, cy = HDR_H + ah / 2, w = W * tk, h = H * tk;
        setSbox({ left: cx - w / 2, top: cy - HDR_H - h / 2, w, h, aw, vh,
          tall: { mode: 'side', tk, phone: true, top: HDR_H, cx, cy, colW, s: Math.min(1, (aw - colW) / tk / 1160, ah / tk / 1000), pad: Math.max(24, Math.min(96, aw * 0.06667)), gap: 10 } });
        return;
      }
      // A tall screen. The words and controls take a scale read at this width (a phone's, or an upright iPad's, like the
      // desktop's), and so does the scene, which is centred in the space below the words: capRef, where they end,
      // measured as they change. The composition's box is centred on that space, so the camera's anchor is its middle.
      const phone = aw < 640, tk = phone ? Math.max(0.54, Math.min(0.62, aw / 700)) : Math.max(0.62, Math.min(0.8, aw / 1040));
      const cap = capRef.current != null ? capRef.current : vh * (phone ? 0.46 : 0.38);
      const top = Math.min(vh - 150, cap + 10), cy = top + (vh - top) * 0.48;
      const w = W * tk, h = H * tk;
      setSbox({ left: (aw - w) / 2, top: cy - HDR_H - h / 2, w, h, aw, vh,
        tall: { mode: 'top', tk, phone, top, cy, s: Math.min(1.15, aw / tk / 1160), pad: Math.max(24, Math.min(96, aw * 0.06667)), gap: phone ? 18 : 36 } });
    };
    measureRef.current = measure;
    measure();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    if (ro) ro.observe(el);
    window.addEventListener('resize', measure);
    return () => { if (ro) ro.disconnect(); window.removeEventListener('resize', measure); };
  }, []);
  React.useEffect(() => {
    let raf, cur = null, seen = 0, prev = null;
    const loop = (ts) => {
      const dt = prev == null ? 1 / 60 : Math.min(0.1, (ts - prev) / 1000);
      prev = ts;
      const host = uiRef.current, sb = sboxRef.current;
      if (host && sb && sb.tall && sb.tall.mode === 'top') {
        const top0 = host.getBoundingClientRect().top, now = performance.now();
        let b = 0;
        // a caption keeps the lower 38% for the scene; the site plan (the list a visitor picks from) may take more
        host.querySelectorAll('[data-om-caption], [data-hb-ui]').forEach((el) => {
          if ((parseFloat(getComputedStyle(el).opacity) || 0) < 0.25) return;
          const r = el.getBoundingClientRect();
          if (r.height > 0) b = Math.max(b, Math.min(r.bottom - top0 + 6, sb.vh * (el.hasAttribute('data-hb-ui') ? 0.8 : 0.62)));
        });
        if (b > 0) seen = now;
        // between captions the scene stays put; once none has shown for a while, it rises to the middle
        if (b > 0 || now - seen > 900) {
          const target = Math.max(sb.vh * 0.3, b);
          cur = cur == null || REDUCED ? target : cur + (target - cur) * (1 - Math.pow(0.88, dt * 60));
          if (Math.abs(target - cur) < 0.5) cur = target;
          if (capRef.current == null || Math.abs(cur - capRef.current) >= 0.5) { capRef.current = cur; if (measureRef.current) measureRef.current(); }
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);
  React.useEffect(() => {
    let raf, n = 0, lastKey = '';
    const loop = () => {
      if (n++ % 2 === 0) {
        const box = viewRef.current, svg = box && box.querySelector('[data-om-exportable-video-with-duration-secs]');
        if (box && svg) {
          const a = box.getBoundingClientRect(), r = svg.getBoundingClientRect();
          if (r.width > 0 && a.width > 0) {
            const v = { k: r.width / W, ox: r.left - a.left, oy: r.top - a.top, aw: a.width, ah: a.height };
            const key = [v.k.toFixed(4), v.ox.toFixed(1), v.oy.toFixed(1), v.aw.toFixed(1), v.ah.toFixed(1)].join();
            if (key !== lastKey) { lastKey = key; setLay(v); }
          }
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);
  const pickRef = React.useRef(null), flyRef = React.useRef(null), curRef = React.useRef(0), jumpRef = React.useRef(false), focusRef = React.useRef('plan'), planRef = React.useRef(true);
  const seekRef = React.useRef(null), holdRef = React.useRef(false), pausedRef = React.useRef(boot.paused), doneRef = React.useRef(false);
  const restoreRef = React.useRef(boot.prog > 0 || boot.t != null ? boot : null), popSkip = React.useRef(0), askOpenRef = React.useRef(false);
  const builtRef = React.useRef(NONE);
  builtRef.current = built;
  pausedRef.current = paused;
  askOpenRef.current = askOpen;
  pickRef.current = pick;
  flyRef.current = fly;
  const base = React.useMemo(() => cueTableFrom(null), []);
  // the captions' starts, on the play clock: key moments a finale's assist can ease to. Not the design's: each caption's
  // items are key moments too, once faded in (Cap fades one in over 0.45 s), so resting in a finale stops on every item
  // in turn instead of gliding past them to the next scene.
  const capAt = React.useMemo(() => captionList(base.C).flatMap((it) => [it.at].concat(((it.text && it.text.props && it.text.props.items) || []).map((x) => x.at + 0.5))), [base]);
  const capAtRef = React.useRef(capAt);
  capAtRef.current = capAt;
  const svgEl = () => scRef.current && scRef.current.querySelector('[data-om-exportable-video-with-duration-secs]');
  const camNow = () => camParamsFor(curRef.current, cueTableFrom(svgEl()).C, pickRef.current, flyRef.current);
  const bgNow = () => { const pk = pickRef.current; if (pk && pk.act !== 'all') return pk.act; const T0 = curRef.current; return T0 < 0.6 ? 'harness' : actAt(T0, cueTableFrom(svgEl()).C); };
  const startFly = (from, bg, to) => {
    if (REDUCED) { setFly(null); return; } // no camera flights: the next still cuts in
    const t0 = performance.now();
    const step = (now) => { const p = Math.min(1, (now - t0) / 1600); setFly(p < 1 ? { from, bg, to, p } : null); if (p < 1) requestAnimationFrame(step); };
    setFly({ from, bg, to, p: 0 });
    requestAnimationFrame(step);
  };
  const finished = () => {
    const pk = pickRef.current, tb = cueTableFrom(svgEl()), T0 = curRef.current;
    const done = (a) => T0 >= (a.end ? actEnd(a, tb.C, tb.dur) - 0.6 : povAt(tb.C));
    if (!pk || pk.act === 'all') return done(ACT_BY.estate) ? ACTS.map((a) => a.id) : [];
    return done(ACT_BY[pk.act]) ? [pk.act] : [];
  };
  // The address follows the visit: a plot has its own (#axis) and Play all an entry of its own, so Back returns to the
  // plan from either; plot to plot stays one step from the plan. depth: the entries this visit added above the plan.
  const toAddress = (next) => {
    const st = history.state, d = st && st.hb ? st.depth || 0 : 0;
    if (!next) {
      if (d > 0) { popSkip.current++; history.go(-d); }
      else if (plotOf(location.hash) || (st && st.play)) history.replaceState(null, '', urlFor(null));
      return;
    }
    const s1 = { hb: 1, depth: Math.max(1, d), play: next.act === 'all' }, url = urlFor(next.act === 'all' ? null : next.act);
    if (d > 0) history.replaceState(s1, '', url); else history.pushState(s1, '', url);
  };
  // pop: the browser has moved the address already (Back, Forward)
  const go = (next, pop) => {
    const from = camNow(), bg = bgNow(), add = finished();
    if (add.length) setBuilt((b) => Array.from(new Set(b.concat(add))));
    jumpRef.current = true;
    setPick(next);
    setPaused(false);
    if (!pop) toAddress(next);
    PAGE.top = 0;
    startFly(from, bg);
  };
  const goRef = React.useRef(go);
  goRef.current = go;
  const say = (text) => setNotice({ text, at: performance.now() });
  const sayRef = React.useRef(say);
  sayRef.current = say;
  const onPick = (id) => go({ act: id, mode: 'focus' });
  // the rail: the story scrolls to where that build begins (Play seeks there), and the camera flies over
  const onJump = (id) => {
    const a = ACT_BY[id], t0 = id === 'harness' ? 1.7 : actStart(a, base.C) + 0.05;
    const from = camNow(), bg = bgNow();
    if (pickRef.current && pickRef.current.mode === 'play') { seekRef.current = t0; startFly(from, bg, id); return; }
    const plan = scrollPlan(base.C, base.dur, null);
    jumpRef.current = true;
    PAGE.top = (planY(plan, t0) / plan.total) * PAGE.max;
    startFly(from, bg, id);
  };
  const onPlan = () => go(null);
  const onPlay = () => { setPaused(false); setPick((p) => (p ? Object.assign({}, p, { mode: 'play' }) : p)); };
  // the full story, from the ground up: what was built keeps its marks on the plan (the review), and the page says so
  const onPlayAll = () => { if (builtRef.current.length) say(REPLAY); jumpRef.current = true; setPaused(false); toAddress({ act: 'all', mode: 'play' }); setPick({ act: 'all', mode: 'play' }); };
  const onClear = () => setBuilt(NONE);
  // Play's bar: on to the next build (the full story), or to the end of this one, where its end bar is
  const onSkip = () => {
    const pk = pickRef.current, a = pk && pk.act !== 'all' ? ACT_BY[pk.act] : null;
    if (!pk) return;
    if (!a) { const i = ACTS.findIndex((x) => x.id === actAt(curRef.current, base.C)); if (ACTS[i + 1]) { onJump(ACTS[i + 1].id); return; } }
    seekRef.current = a && a.end ? actEnd(a, base.C, base.dur) - 0.12 : povAt(base.C) + END.read;
    startFly(camNow(), bgNow(), a ? a.id : 'estate');
  };

  // a finger or a pointer on the page: no assist starts while someone is holding it
  React.useEffect(() => {
    const down = () => { holdRef.current = true; }, up = () => { holdRef.current = false; };
    const opts = { passive: true };
    ['touchstart', 'pointerdown'].forEach((e) => window.addEventListener(e, down, opts));
    ['touchend', 'touchcancel', 'pointerup', 'pointercancel'].forEach((e) => window.addEventListener(e, up, opts));
    return () => { ['touchstart', 'pointerdown'].forEach((e) => window.removeEventListener(e, down, opts)); ['touchend', 'touchcancel', 'pointerup', 'pointercancel'].forEach((e) => window.removeEventListener(e, up, opts)); };
  }, []);
  // the browser's bars over the foot of the view (a phone's toolbar while it shows): what is pinned there sits above them
  const vbNow = () => {
    const vv = window.visualViewport, h = viewRef.current ? viewRef.current.clientHeight : lvh();
    return vv && h ? Math.max(0, Math.min(140, Math.round(h - vv.height - vv.offsetTop))) : 0; // not the keyboard
  };
  const [vb, setVb] = React.useState(vbNow);
  React.useEffect(() => {
    const vv = window.visualViewport;
    const on = () => { const b = vbNow(); setVb((x) => (Math.abs(x - b) > 1 ? b : x)); };
    on();
    if (vv) { vv.addEventListener('resize', on); vv.addEventListener('scroll', on); }
    window.addEventListener('resize', on);
    return () => { if (vv) { vv.removeEventListener('resize', on); vv.removeEventListener('scroll', on); } window.removeEventListener('resize', on); };
  }, []);
  // Back and Forward: a plot's address opens it, the plan's closes what is open; Forward into Play opens it paused
  React.useEffect(() => {
    const onPop = () => {
      if (popSkip.current > 0) { popSkip.current--; return; }
      const id = plotOf(location.hash), pk = pickRef.current, st = history.state;
      if (id) { if (!pk || pk.act !== id) goRef.current({ act: id, mode: 'focus' }, true); }
      else if (st && st.play) { if (!pk || pk.act !== 'all') { goRef.current({ act: 'all', mode: 'play' }, true); setPaused(true); } }
      else if (pk) goRef.current(null, true);
    };
    window.addEventListener('popstate', onPop);
    // the page opened on a plot or in Play (its address, or this visit): the address says so
    if (boot.pick) history.replaceState({ hb: 1, depth: 0, play: boot.pick.act === 'all' }, '', urlFor(boot.pick.act === 'all' ? null : boot.pick.act));
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  // the visit, kept as it changes and as the page goes away (bootVisit reads it back); not before its spot is restored
  React.useEffect(() => {
    let last = '';
    const save = () => {
      const pk = pickRef.current, max = PAGE.max;
      if (restoreRef.current || window.__hbHold) return;
      const v = { v: 1, pick: pk ? { act: pk.act, mode: pk.mode } : null, built: builtRef.current, prog: max > 0 ? +Math.min(1, PAGE.top / max).toFixed(5) : 0, t: +(+curRef.current || 0).toFixed(3) };
      const k = JSON.stringify(v);
      if (k !== last) { last = k; writeVisit(v); }
    };
    const id = setInterval(save, 800);
    const onHide = () => { if (document.visibilityState === 'hidden') save(); };
    window.addEventListener('pagehide', save);
    document.addEventListener('visibilitychange', onHide);
    return () => { clearInterval(id); window.removeEventListener('pagehide', save); document.removeEventListener('visibilitychange', onHide); };
  }, []);
  // The page scrolls itself, so the keyboard scrolls the story from the start (the review: "The keyboard can't scroll
  // until you click"), and the browser restores no position of its own: the visit does (bootVisit). The page's own first
  // frame (FirstFrame.astro) gives way once this one has drawn.
  React.useEffect(() => {
    if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
    requestAnimationFrame(() => requestAnimationFrame(() => { const ff = document.getElementById('hb-first'); if (ff) ff.remove(); }));
  }, []);
  // Play's keys, as with a video: Space pauses, Escape leaves (Ask takes Escape first while it is open)
  const inPlay = !!(pick && pick.mode === 'play');
  React.useEffect(() => {
    if (!inPlay) return;
    const onKey = (e) => {
      const el = e.target, tag = el && el.tagName;
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || tag === 'INPUT' || tag === 'TEXTAREA' || (el && el.isContentEditable)) return;
      if ((e.key === ' ' && tag !== 'BUTTON' && tag !== 'A') || e.key === 'k') { e.preventDefault(); setPaused((p) => !p); }
      else if (e.key === 'Escape' && !askOpenRef.current) { e.preventDefault(); goRef.current(null); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [inPlay]);
  React.useEffect(() => {
    if (!scroll) return;
    let raf, cur = null, last = null, auto = null, autoSeg = -1, prev = null, lastProg = null, lastKey = '', boot = 0;
    let lastTop = null, movedAt = 0, armed = false, assist = null;
    const tick = (ts) => {
      // the page is held still under Ask's sheet (AskChat.jsx): the playhead waits with it
      if (window.__hbHold) { prev = null; raf = requestAnimationFrame(tick); return; }
      const dt = prev == null ? 0 : Math.min(0.1, (ts - prev) / 1000);
      prev = ts;
      const sc = scRef.current;
      const svg = sc && sc.querySelector('[data-om-exportable-video-with-duration-secs]');
      if (svg) {
        const dur = +svg.getAttribute('data-om-exportable-video-with-duration-secs') || 1;
        const cue = cueTableFrom(svg).C;
        const pk = pickRef.current, a = pk && pk.act !== 'all' ? ACT_BY[pk.act] : null;
        const s0 = a ? actStart(a, cue) : 0, e0 = a ? actEnd(a, cue, dur) - (a.end ? 0.12 : 0) : dur;
        const key = pk ? pk.act + ':' + pk.mode : 'linear';
        if (key !== lastKey) { auto = null; autoSeg = -1; lastProg = null; lastKey = key; }
        // the visit's spot, once, as the page opens: the scroll where it stood, or Play's playhead (paused)
        const rs = restoreRef.current;
        if (rs) {
          restoreRef.current = null;
          if (pk && pk.mode === 'play') { if (rs.t != null) seekRef.current = rs.t; }
          else if (rs.prog > 0 && PAGE.max > 0) { PAGE.top = rs.prog * PAGE.max; lastTop = PAGE.top; }
          jumpRef.current = true;
        }
        const jump = jumpRef.current;
        jumpRef.current = false;
        if (pk && pk.mode === 'play') {
          let c0 = cur == null || jump ? (a ? s0 : 0) : cur;
          if (seekRef.current != null) { c0 = seekRef.current; seekRef.current = null; } // the rail, while Play runs
          c0 = Math.max(s0, Math.min(e0, c0));
          cur = pausedRef.current ? c0 : Math.min(e0, c0 + dt);
        } else {
          // the plan (scrollPlan): where the scroll stands, in vh, and the segment it is in
          const plan = scrollPlan(cue, dur, a);
          const max = PAGE.max, top = PAGE.top;
          const prog = max > 0 ? Math.min(1, Math.max(0, top / max)) : 0;
          const yv = prog * plan.total;
          let gi = plan.segs.findIndex((g) => yv < g[1]);
          if (gi < 0) gi = plan.segs.length - 1;
          const g = plan.segs[gi];
          const lin = g[2] + Math.min(1, Math.max(0, (yv - g[0]) / (g[1] - g[0]))) * (g[3] - g[2]);
          let target;
          if (g[4] !== 2 || REDUCED) { target = lin; auto = null; autoSeg = -1; }
          else {
            // the ending: from the point of view on, the map plays on by itself to the end, behind it and the way back
            if (autoSeg !== gi || auto == null || (lastProg != null && prog < lastProg - 1e-4)) { auto = Math.max(g[2], Math.min(Math.max(lin, g[2]), cur == null || jump ? g[2] : cur)); autoSeg = gi; }
            else auto = Math.min(dur, auto + dt);
            target = Math.max(lin, auto);
          }
          // a finale: when the scroll rests inside one, and nobody is holding the page, it eases on to the next key
          // moment over PACE.assist seconds, once, until the visitor scrolls again; any scroll of theirs takes over
          if (lastTop == null || Math.abs(top - (assist ? assist.at : lastTop)) > 1.5) { movedAt = ts; armed = true; assist = null; }
          lastTop = top;
          if (assist) {
            const u = Math.min(1, (ts - assist.t0) / (PACE.assist * 1000)), e = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
            PAGE.top = assist.from + (assist.to - assist.from) * e;
            assist.at = lastTop = PAGE.top;
            if (u >= 1) assist = null;
          } else if (g[4] === 1 && armed && !REDUCED && !holdRef.current && ts - movedAt > 280 && max > 0) {
            armed = false;
            const next = keyMoments(cue, g[2], g[3], capAtRef.current).find((k) => k > lin + 0.25);
            if (next != null) {
              const to = (planY(plan, next) / plan.total) * max;
              if (to > top + 2) assist = { from: top, to, t0: ts, at: top };
            }
          }
          lastProg = prog;
          // the playhead follows the scroll, the same per second at any frame rate
          if (jump || cur == null || REDUCED) cur = target;
          else { cur = cur + (target - cur) * (1 - Math.pow(0.88, dt * 60)); if (Math.abs(target - cur) < 0.002) cur = target; }
        }
        curRef.current = cur;
        // Play is over once its end bar is in: the bar gives way to it
        const done = !!(pk && pk.mode === 'play' && cur >= endAt(a, cue, dur) - 0.02);
        if (done !== doneRef.current) { doneRef.current = done; setPlayDone(done); }
        // scroll is the source of truth: if anything else moved the playhead (a restored position), put it back. The
        // composition reports the play clock cur runs on (__hbTime); its scene clock (__hbT) runs on authored time
        const drift = typeof window.__hbTime === 'number' && Math.abs(window.__hbTime - cur) > 0.05;
        if (boot++ < 75 || drift || last == null || Math.abs(cur - last) > 1e-4) {
          last = cur;
          svg.dispatchEvent(new CustomEvent('data-om-seek-to-time-frame', { detail: { time: cur } }));
        }
        const f = a ? a.id : (!pk && cur < 0.6 ? 'plan' : actAt(cur, cue));
        window.__hbFocus = f;
        if (f !== focusRef.current) { focusRef.current = f; setFocus(f); }
        const ap = !pk && cur < 0.6;
        if (ap !== planRef.current) {
          planRef.current = ap;
          setAtPlan(ap);
          // the full story starts over what was built: the marks stay on the plan, and the page says it starts afresh
          if (!ap && !pk && !jump && builtRef.current.length) sayRef.current(REPLAY);
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [scroll]);

  const pa = pick && pick.act !== 'all' ? ACT_BY[pick.act] : null;
  const playing = !!(pick && pick.mode === 'play');
  const vh = Math.round(scrollPlan(base.C, base.dur, pa).total) + 100;
  const free = scroll && !playing;
  const narrow = !!(sbox && sbox.aw < 640), tallF = !!(sbox && sbox.tall && sbox.tall.mode === 'top');
  return (
    <div ref={scRef} data-hb-root="" style={{ position: 'relative', background: BG }}>
      <div style={{ position: 'relative', height: free ? vh + 'vh' : '100lvh' }}>
        <div ref={viewRef} style={{ position: 'sticky', top: 0, left: 0, width: '100%', height: '100lvh', overflow: 'hidden' }}>
          <div ref={setBgHost} style={{ position: 'absolute', inset: 0, overflow: 'hidden', pointerEvents: 'none', background: BG }}></div>
          <div ref={stageBox} style={{ position: 'absolute', left: 0, right: colA, top: HDR_H, bottom: 0, pointerEvents: sbox && sbox.tall && scroll ? 'none' : undefined }}>
            <div style={sbox && scroll ? { position: 'absolute', left: sbox.left, top: sbox.top, width: sbox.w, height: sbox.h } : { position: 'absolute', inset: 0 }}>
              <CompositionStage key={t.mode} width={W} height={H} bg={sbox && sbox.tall && scroll ? 'transparent' : BG} outerBg="transparent" shadow={false} bare={scroll}
                autoplay={!scroll} scenes={window.OM_SCENES} playback={window.OM_PLAYBACK}>
                <HarnessPiece lay={sbox && scroll ? { k: sbox.w / W, ox: sbox.left, oy: HDR_H + sbox.top, aw: sbox.aw, ah: sbox.vh, tall: sbox.tall, vb } : lay} bgHost={bgHost} uiHost={scroll ? uiHost : null} labels={t.labels} captions={t.captions} pick={scroll ? pick : null} built={built} fly={fly} dur={base.aDur}
                  onPick={scroll ? onPick : undefined} onPlan={scroll ? onPlan : undefined} onPlay={onPlay} onPlayAll={onPlayAll} onClear={onClear} />
              </CompositionStage>
            </div>
          </div>
          <div ref={setUi} style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}></div>
          {scroll && !pa && <ProgressRail curRef={curRef} C={base.C} dur={base.dur} onJump={onJump} narrow={narrow} lift={vb} />}
          {scroll && playing && !playDone && <PlayBar curRef={curRef} C={base.C} dur={base.dur} act={pa} at={focus} paused={paused} onPause={() => setPaused((x) => !x)} onSkip={onSkip} onSeek={(x) => { seekRef.current = x; }} onExit={onPlan} narrow={narrow} right={colA} lift={vb} />}
          {scroll && <Notice notice={notice} tall={tallF} low={(narrow && playing ? 152 : 88) + vb} />}
          <SiteHeader right={colA} />
        </div>
      </div>
      <TweaksPanel>
        <TweakSection label="Playback" />
        <TweakRadio label="Mode" value={t.mode} options={['Scroll', 'Play']} onChange={(v) => setTweak('mode', v)} />
        <TweakToggle label="Motion editor" value={t.motionEditor} onChange={(v) => setTweak('motionEditor', v)} />
        <TweakSection label="Overlay" />
        <TweakToggle label="Labels" value={t.labels} onChange={(v) => setTweak('labels', v)} />
        <TweakToggle label="Captions" value={t.captions} onChange={(v) => setTweak('captions', v)} />
      </TweaksPanel>
    </div>
  );
}

Object.assign(window, { HarnessBuild, HarnessPiece });

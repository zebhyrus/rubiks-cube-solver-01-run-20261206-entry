// Two-phase Kociemba solver for rubiks-cube-solver-01-run-20261206.
// One run solves 10 cubes from MAKEFUN_INPUT_DIR/<id>/cube.txt and writes
// MAKEFUN_OUTPUT_DIR/<id>/solution.txt per cube (moves separated by spaces).
// Deterministic: pruning tables are built at runtime by BFS in a fixed move
// order, and every search is bounded by node count, never by the clock.
// Node 22 runs this file as-is (plain JavaScript in a .ts file).

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const FACES = 'URFDLB';
const MOVE_NAMES = [];
for (let f = 0; f < 6; f++)
  for (let p = 0; p < 3; p++) MOVE_NAMES.push(FACES[f] + ['', '2', "'"][p]);
// Move number m: face = (m / 3) | 0, power = m % 3 (0 quarter, 1 half, 2 counter).
// Phase-2 (G1) moves: U U2 U' D D2 D' R2 L2 F2 B2.
const P2_MOVES = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16];

// Corner slots URF UFL ULB UBR DFR DLF DBL DRB; edge slots UR UF UL UB DR DF DL DB FR FL BL BR.
const URF = 0, UFL = 1, ULB = 2, UBR = 3, DFR = 4, DLF = 5, DBL = 6, DRB = 7;
const UR = 0, UF = 1, UL = 2, UB = 3, DR = 4, DF = 5, DL = 6, DB = 7, FR = 8, FL = 9, BL = 10, BR = 11;

// The six face turns as cubie permutations and orientation deltas (the kit's
// shared cube model: newCp[to] = oldCp[cp[to]], newCo[to] = (oldCo[cp[to]] +
// co[to]) % 3; same for edges mod 2). A quarter turn applies once, a half
// turn twice, a counter turn three times.
const BASIC = [
  { cp: [UBR, URF, UFL, ULB, DFR, DLF, DBL, DRB], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [UB, UR, UF, UL, DR, DF, DL, DB, FR, FL, BL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [DFR, UFL, ULB, URF, DRB, DLF, DBL, UBR], co: [2, 0, 0, 1, 1, 0, 0, 2],
    ep: [FR, UF, UL, UB, BR, DF, DL, DB, DR, FL, BL, UR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [UFL, DLF, ULB, UBR, URF, DFR, DBL, DRB], co: [1, 2, 0, 0, 2, 1, 0, 0],
    ep: [UR, FL, UL, UB, DR, FR, DL, DB, UF, DF, BL, BR], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [URF, UFL, ULB, UBR, DLF, DBL, DRB, DFR], co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [UR, UF, UL, UB, DF, DL, DB, DR, FR, FL, BL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [URF, ULB, DBL, UBR, DFR, UFL, DLF, DRB], co: [0, 1, 2, 0, 0, 2, 1, 0],
    ep: [UR, UF, BL, UB, DR, DF, FL, DB, FR, UL, DL, BR], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [URF, UFL, UBR, DRB, DFR, DLF, ULB, DBL], co: [0, 0, 1, 2, 0, 0, 2, 1],
    ep: [UR, UF, UL, BR, DR, DF, DL, BL, FR, FL, UB, DB], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];

const f = (face, n) => 9 * FACES.indexOf(face) + n - 1;
const CORNER_FACELET = [
  [f('U', 9), f('R', 1), f('F', 3)], [f('U', 7), f('F', 1), f('L', 3)],
  [f('U', 1), f('L', 1), f('B', 3)], [f('U', 3), f('B', 1), f('R', 3)],
  [f('D', 3), f('F', 9), f('R', 7)], [f('D', 1), f('L', 9), f('F', 7)],
  [f('D', 7), f('B', 9), f('L', 7)], [f('D', 9), f('R', 9), f('B', 7)],
];
const EDGE_FACELET = [
  [f('U', 6), f('R', 2)], [f('U', 8), f('F', 2)], [f('U', 4), f('L', 2)], [f('U', 2), f('B', 2)],
  [f('D', 6), f('R', 8)], [f('D', 2), f('F', 8)], [f('D', 4), f('L', 8)], [f('D', 8), f('B', 8)],
  [f('F', 6), f('R', 4)], [f('F', 4), f('L', 6)], [f('B', 6), f('L', 4)], [f('B', 4), f('R', 6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

// Parse a 54-letter Kociemba facelet string into cubie form { cp, co, ep, eo }.
function parseCube(s) {
  if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  const seenC = new Set(), seenE = new Set();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const col1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
    const col2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
    const j = CORNER_COLOR.findIndex((cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === col1 && cc[2] === col2);
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j);
    cp[i] = j; co[i] = ori;
  }
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]], b = s[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
    let o = 0;
    if (j < 0) { j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a); o = 1; }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j);
    ep[i] = j; eo[i] = o;
  }
  return { cp, co, ep, eo };
}

// Apply one basic face turn (face 0..5) `times` times to a cubie state, in place.
function applyFace(cube, face, times) {
  const m = BASIC[face];
  for (let k = 0; k < times; k++) {
    const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
    for (let to = 0; to < 8; to++) { const from = m.cp[to]; cp[to] = cube.cp[from]; co[to] = (cube.co[from] + m.co[to]) % 3; }
    for (let to = 0; to < 12; to++) { const from = m.ep[to]; ep[to] = cube.ep[from]; eo[to] = (cube.eo[from] + m.eo[to]) % 2; }
    cube.cp = cp; cube.co = co; cube.ep = ep; cube.eo = eo;
  }
}

// Apply move number m to a cubie state, in place.
function applyMove(cube, m) {
  applyFace(cube, (m / 3) | 0, (m % 3) + 1);
}

// --- combinatorics -------------------------------------------------------
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
const BINOM = [];
for (let n = 0; n <= 12; n++) {
  BINOM.push(new Array(6).fill(0));
  for (let k = 0; k <= 5; k++) BINOM[n][k] = k === 0 ? 1 : n < k ? 0 : BINOM[n - 1][k - 1] + BINOM[n - 1][k];
}

// Permutation rank (Lehmer code) of an array holding a permutation of 0..n-1.
function permRank(a) {
  const n = a.length;
  let r = 0;
  for (let i = 0; i < n; i++) {
    let c = 0;
    for (let j = i + 1; j < n; j++) if (a[j] < a[i]) c++;
    r += c * FACT[n - 1 - i];
  }
  return r;
}
// Inverse of permRank: write the permutation of 0..n-1 with rank r into out.
function permUnrank(r, n, out) {
  const avail = [];
  for (let i = 0; i < n; i++) avail.push(i);
  for (let i = 0; i < n; i++) {
    const fac = FACT[n - 1 - i];
    const c = (r / fac) | 0;
    r -= c * fac;
    out[i] = avail.splice(c, 1)[0];
  }
}

// --- coordinates ---------------------------------------------------------
// twist: sum co[i]*3^i, i = 0..6 (0..2186). flip: sum eo[i]*2^i, i = 0..10 (0..2047).
// slice: colex rank of the 4 positions holding the slice edges FR FL BL BR
// (values 8..11) among the 12 edge positions (0..494); solved cube is 494.
// corners: permutation rank of cp (0..40319). edges: permutation rank of the
// 8 U/D edges ep[0..7] (0..40319). slice2: permutation rank of the 4 slice
// edges ep[8..11] mapped to 0..3 (0..23).
function twistOf(co) { let t = 0; for (let i = 6; i >= 0; i--) t = t * 3 + co[i]; return t; }
function coOf(t, co) {
  let sum = 0;
  for (let i = 0; i < 7; i++) { co[i] = t % 3; t = (t / 3) | 0; sum += co[i]; }
  co[7] = (3 - (sum % 3)) % 3;
}
function flipOf(eo) { let t = 0; for (let i = 10; i >= 0; i--) t = t * 2 + eo[i]; return t; }
function eoOf(t, eo) {
  let sum = 0;
  for (let i = 0; i < 11; i++) { eo[i] = t % 2; t = (t / 2) | 0; sum += eo[i]; }
  eo[11] = sum % 2;
}
function sliceOf(ep) {
  let r = 0, k = 0;
  for (let i = 0; i < 12; i++) if (ep[i] >= 8) { r += BINOM[i][++k]; }
  return r;
}
function slicePosOf(s, pos) {
  // Inverse colex rank: positions p0 < p1 < p2 < p3 with rank s.
  let rem = s;
  for (let k = 4; k >= 1; k--) {
    let p = k - 1;
    while (BINOM[p + 1][k] <= rem) p++;
    pos[k - 1] = p;
    rem -= BINOM[p][k];
  }
}
function cornersOf(cp) { return permRank(cp); }
function edgesOf(ep) { return permRank(ep.slice(0, 8)); }
function slice2Of(ep) {
  const a = [ep[8] - 8, ep[9] - 8, ep[10] - 8, ep[11] - 8];
  return permRank(a);
}

// --- move tables (built once at startup, deterministic) -------------------
// twistMove[2187][18], flipMove[2048][18], sliceMove[495][18],
// cornersMove[40320][10], edgesMove[40320][10], slice2Move[24][10].
// Each entry is computed by decoding the coordinate, applying the move to the
// cubie state, and re-encoding: no table is copied from anywhere.
const N_TWIST = 2187, N_FLIP = 2048, N_SLICE = 495, N_CORN = 40320, N_EDGES = 40320, N_SLICE2 = 24;

function buildMoveTables() {
  const twistMove = new Uint16Array(N_TWIST * 18);
  const flipMove = new Uint16Array(N_FLIP * 18);
  const sliceMove = new Uint16Array(N_SLICE * 18);
  const cornersMove = new Uint16Array(N_CORN * 10);
  const edgesMove = new Uint16Array(N_EDGES * 10);
  const slice2Move = new Uint16Array(N_SLICE2 * 10);
  const co = new Array(8), eo = new Array(12), ep = new Array(12);
  const cp = new Array(8);
  // twist: orientation only; the move's co delta does not depend on cp.
  for (let t = 0; t < N_TWIST; t++) {
    coOf(t, co);
    for (let m = 0; m < 18; m++) {
      const face = (m / 3) | 0, times = (m % 3) + 1, b = BASIC[face];
      const nc = co.slice();
      for (let k = 0; k < times; k++) {
        const oc = nc.slice();
        for (let to = 0; to < 8; to++) nc[to] = (oc[b.cp[to]] + b.co[to]) % 3;
      }
      twistMove[t * 18 + m] = twistOf(nc);
    }
  }
  // flip: orientation only.
  for (let t = 0; t < N_FLIP; t++) {
    eoOf(t, eo);
    for (let m = 0; m < 18; m++) {
      const face = (m / 3) | 0, times = (m % 3) + 1, b = BASIC[face];
      const ne = eo.slice();
      for (let k = 0; k < times; k++) {
        const oe = ne.slice();
        for (let to = 0; to < 12; to++) ne[to] = (oe[b.ep[to]] + b.eo[to]) % 2;
      }
      flipMove[t * 18 + m] = flipOf(ne);
    }
  }
  // slice: positions of the slice edges only.
  const pos = new Array(4);
  for (let s = 0; s < N_SLICE; s++) {
    slicePosOf(s, pos);
    const isSlice = new Array(12).fill(false);
    for (const p of pos) isSlice[p] = true;
    for (let m = 0; m < 18; m++) {
      const face = (m / 3) | 0, times = (m % 3) + 1, b = BASIC[face];
      const cur = isSlice.slice();
      for (let k = 0; k < times; k++) {
        const oc = cur.slice();
        for (let to = 0; to < 12; to++) cur[to] = oc[b.ep[to]];
      }
      const nep = new Array(12).fill(0);
      let w = 8;
      for (let i = 0; i < 12; i++) if (cur[i]) nep[i] = w++;
      sliceMove[s * 18 + m] = sliceOf(nep);
    }
  }
  // corners: permutation of cp under the 10 phase-2 moves.
  for (let c = 0; c < N_CORN; c++) {
    permUnrank(c, 8, cp);
    for (let j = 0; j < 10; j++) {
      const m = P2_MOVES[j], face = (m / 3) | 0, times = (m % 3) + 1, b = BASIC[face];
      const nc = cp.slice();
      for (let k = 0; k < times; k++) {
        const oc = nc.slice();
        for (let to = 0; to < 8; to++) nc[to] = oc[b.cp[to]];
      }
      cornersMove[c * 10 + j] = permRank(nc);
    }
  }
  // edges (U/D edges) and slice2: full 12-edge state, U/D values 0..7 at
  // positions 0..7 and slice values 8..11 at positions 8..11; phase-2 moves
  // never mix the two groups, so both tables come from one application.
  for (let e = 0; e < N_EDGES; e++) {
    permUnrank(e, 8, ep);
    for (let i = 8; i < 12; i++) ep[i] = i;
    for (let j = 0; j < 10; j++) {
      const m = P2_MOVES[j], face = (m / 3) | 0, times = (m % 3) + 1, b = BASIC[face];
      const ne = ep.slice();
      for (let k = 0; k < times; k++) {
        const oe = ne.slice();
        for (let to = 0; to < 12; to++) ne[to] = oe[b.ep[to]];
      }
      edgesMove[e * 10 + j] = permRank(ne.slice(0, 8));
    }
  }
  const tmp4 = new Array(4);
  for (let s = 0; s < N_SLICE2; s++) {
    permUnrank(s, 4, tmp4);
    for (let i = 0; i < 8; i++) ep[i] = i;
    for (let i = 8; i < 12; i++) ep[i] = 8 + tmp4[i - 8];
    for (let j = 0; j < 10; j++) {
      const m = P2_MOVES[j], face = (m / 3) | 0, times = (m % 3) + 1, b = BASIC[face];
      const ne = ep.slice();
      for (let k = 0; k < times; k++) {
        const oe = ne.slice();
        for (let to = 0; to < 12; to++) ne[to] = oe[b.ep[to]];
      }
      slice2Move[s * 10 + j] = permRank([ne[8] - 8, ne[9] - 8, ne[10] - 8, ne[11] - 8]);
    }
  }
  return { twistMove, flipMove, sliceMove, cornersMove, edgesMove, slice2Move };
}

// --- pruning tables (BFS from solved, fixed move order) --------------------
// flipSlicePrun[flip * 495 + slice] and twistSlicePrun[twist * 495 + slice]:
// exact phase-1 distance in the projected space (admissible heuristic).
// sliceCornersPrun[slice2 * 40320 + corners] and sliceEdgesPrun[slice2 * 40320
// + edges]: exact phase-2 distance in the projected space. Solved slice is
// 494, solved twist/flip/corners/edges/slice2 are 0.
const SOLVED_SLICE = 494;

function bfsPrune(size, start, next) {
  const dist = new Int8Array(size).fill(-1);
  const queue = new Int32Array(size);
  let head = 0, tail = 0;
  dist[start] = 0;
  queue[tail++] = start;
  while (head < tail) {
    const cur = queue[head++];
    const d = dist[cur];
    for (let m = 0; m < next[1]; m++) {
      const nxt = next[0](cur, m);
      if (dist[nxt] < 0) { dist[nxt] = d + 1; queue[tail++] = nxt; }
    }
  }
  return dist;
}

function buildPruningTables(t) {
  const flipSlicePrun = bfsPrune(N_FLIP * N_SLICE, 0 * N_SLICE + SOLVED_SLICE, [
    (cur, m) => {
      const flip = (cur / N_SLICE) | 0, slice = cur % N_SLICE;
      return t.flipMove[flip * 18 + m] * N_SLICE + t.sliceMove[slice * 18 + m];
    }, 18,
  ]);
  const twistSlicePrun = bfsPrune(N_TWIST * N_SLICE, 0 * N_SLICE + SOLVED_SLICE, [
    (cur, m) => {
      const twist = (cur / N_SLICE) | 0, slice = cur % N_SLICE;
      return t.twistMove[twist * 18 + m] * N_SLICE + t.sliceMove[slice * 18 + m];
    }, 18,
  ]);
  const sliceCornersPrun = bfsPrune(N_SLICE2 * N_CORN, 0 * N_CORN + 0, [
    (cur, j) => {
      const s2 = (cur / N_CORN) | 0, c = cur % N_CORN;
      return t.slice2Move[s2 * 10 + j] * N_CORN + t.cornersMove[c * 10 + j];
    }, 10,
  ]);
  const sliceEdgesPrun = bfsPrune(N_SLICE2 * N_EDGES, 0 * N_EDGES + 0, [
    (cur, j) => {
      const s2 = (cur / N_EDGES) | 0, e = cur % N_EDGES;
      return t.slice2Move[s2 * 10 + j] * N_EDGES + t.edgesMove[e * 10 + j];
    }, 10,
  ]);
  return { flipSlicePrun, twistSlicePrun, sliceCornersPrun, sliceEdgesPrun };
}

// --- search ----------------------------------------------------------------
const LIMIT = {}; // thrown when the node budget for one cube is spent.
const LEVEL_DONE = {}; // thrown when a phase-1 level's enumeration budget is spent.
let NODES = 0;
let NODE_LIMIT = 50000000; // nodes per cube; ~14M nodes/s here.
let LEVEL_NODES = Infinity; // node count at which this level's enumeration stops.
const DEBUG = process.env.DEBUG_SOLVER === '1';

// Phase-1 DFS: collect up to maxSols solutions of length exactly `depth`.
// Skips a move on the same face as the previous one. Prunes with the two
// phase-1 tables. Throws LIMIT when the node budget is spent.
function dfs1(ctx, twist, flip, slice, depth, prevFace, path, sols, maxSols) {
  if (++NODES > NODE_LIMIT) throw LIMIT;
  if (NODES > LEVEL_NODES) throw LEVEL_DONE;
  const h = Math.max(
    ctx.flipSlicePrun[flip * N_SLICE + slice],
    ctx.twistSlicePrun[twist * N_SLICE + slice],
  );
  if (h > depth) return;
  if (depth === 0) {
    if (twist === 0 && flip === 0 && slice === SOLVED_SLICE) sols.push(path.slice());
    return;
  }
  for (let m = 0; m < 18; m++) {
    if (((m / 3) | 0) === prevFace) continue;
    path.push(m);
    dfs1(ctx,
      ctx.twistMove[twist * 18 + m],
      ctx.flipMove[flip * 18 + m],
      ctx.sliceMove[slice * 18 + m],
      depth - 1, (m / 3) | 0, path, sols, maxSols);
    path.pop();
    if (sols.length >= maxSols || NODES > NODE_LIMIT) return;
  }
}

// Phase-2 DFS: true when a solution of length exactly `depth` is found, with
// the moves appended to `path`. Moves are the 10 G1 moves (P2_MOVES order).
function dfs2(ctx, corners, edges, s2, depth, prevFace, path) {
  if (++NODES > NODE_LIMIT) throw LIMIT;
  const h = Math.max(
    ctx.sliceCornersPrun[s2 * N_CORN + corners],
    ctx.sliceEdgesPrun[s2 * N_EDGES + edges],
  );
  if (h > depth) return false;
  if (depth === 0) return corners === 0 && edges === 0 && s2 === 0;
  for (let j = 0; j < 10; j++) {
    const face = (P2_MOVES[j] / 3) | 0;
    if (face === prevFace) continue;
    path.push(P2_MOVES[j]);
    if (dfs2(ctx,
      ctx.cornersMove[corners * 10 + j],
      ctx.edgesMove[edges * 10 + j],
      ctx.slice2Move[s2 * 10 + j],
      depth - 1, face, path)) return true;
    path.pop();
    if (NODES > NODE_LIMIT) return false;
  }
  return false;
}

// Solve one cube. Returns the move numbers, or null when the node budget ran
// out before any full solution was found (the caller then retries bigger).
// Phase-1 solutions are collected per first move (18 subtrees), so the tried
// paths are diverse instead of sharing one DFS prefix; each level's
// enumeration is capped by nodes (not by a small solution count), because the
// winning path is usually found by ranking ALL of a level's solutions by
// their phase-2 lower bound. The ranked paths are then tried in phase 2 in
// order of increasing lower bound, so a good total is found early and
// tightens the bound for the rest.
function solveCube(cube, ctx) {
  const twist = twistOf(cube.co), flip = flipOf(cube.eo), slice = sliceOf(cube.ep);
  const lb1 = Math.max(
    ctx.flipSlicePrun[flip * N_SLICE + slice],
    ctx.twistSlicePrun[twist * N_SLICE + slice],
  );
  let best = Infinity, bestMoves = null;
  try {
    for (let d1 = lb1; d1 < best; d1++) {
      const sols = [];
      LEVEL_NODES = NODES + 20000000;
      try {
        if (d1 === 0) {
          sols.push([]); // cube already in G1: empty phase 1.
        } else for (let m0 = 0; m0 < 18; m0++) {
          const sub = [];
          dfs1(ctx,
            ctx.twistMove[twist * 18 + m0],
            ctx.flipMove[flip * 18 + m0],
            ctx.sliceMove[slice * 18 + m0],
            d1 - 1, (m0 / 3) | 0, [m0], sub, 20000);
          for (const s of sub) sols.push(s);
          if (NODES > NODE_LIMIT) break;
        }
      } catch (e) {
        if (e !== LEVEL_DONE) throw e;
      }
      LEVEL_NODES = Infinity;
      // Rank the phase-1 paths by their phase-2 lower bound, cheapest first.
      const ranked = [];
      for (const s1 of sols) {
        const c2 = { cp: cube.cp.slice(), co: cube.co.slice(), ep: cube.ep.slice(), eo: cube.eo.slice() };
        for (const m of s1) applyMove(c2, m);
        const corners = cornersOf(c2.cp), edges = edgesOf(c2.ep), s2 = slice2Of(c2.ep);
        const lb2 = Math.max(
          ctx.sliceCornersPrun[s2 * N_CORN + corners],
          ctx.sliceEdgesPrun[s2 * N_EDGES + edges],
        );
        ranked.push({ s1, corners, edges, s2, lb2 });
      }
      ranked.sort((a, b) => (a.lb2 - b.lb2) || (a.s1.length - b.s1.length));
      for (const r of ranked) {
        if (NODES > NODE_LIMIT) break;
        if (d1 + r.lb2 >= best) continue;
        for (let d2 = r.lb2; d2 < best - d1; d2++) {
          const path = [];
          if (dfs2(ctx, r.corners, r.edges, r.s2, d2, -1, path)) {
            best = d1 + d2;
            bestMoves = r.s1.concat(path);
            break;
          }
          if (NODES > NODE_LIMIT) break;
        }
      }
      if (NODES > NODE_LIMIT) break;
    }
  } catch (e) {
    if (e !== LIMIT) throw e;
  }
  return bestMoves;
}

// --- driver ----------------------------------------------------------------
const INPUT_DIR = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

const ctx = buildMoveTables();
const prun = buildPruningTables(ctx);
Object.assign(ctx, prun);

for (const id of readdirSync(INPUT_DIR).sort()) {
  const facelets = readFileSync(join(INPUT_DIR, id, 'cube.txt'), 'utf8').trim();
  const cube = parseCube(facelets);
  if (cube === null) throw new Error('no cube in ' + id + '/cube.txt');
  const t0 = Date.now();
  NODES = 0;
  NODE_LIMIT = 50000000;
  let moves = solveCube(cube, ctx);
  if (moves === null) {
    // Budget spent before any full solution: retry once, much bigger.
    // Phase 2 from any G1 state always solves, so this terminates.
    NODES = 0;
    NODE_LIMIT = 150000000;
    moves = solveCube(cube, ctx);
  }
  if (DEBUG) {
    // eslint-disable-next-line no-console
    console.error(id + ': ' + (moves === null ? 'UNSOLVED' : moves.length + ' moves') +
      ' nodes=' + NODES + ' ms=' + (Date.now() - t0));
  }
  mkdirSync(join(OUTPUT_DIR, id), { recursive: true });
  writeFileSync(
    join(OUTPUT_DIR, id, 'solution.txt'),
    (moves === null ? '' : moves.map((m) => MOVE_NAMES[m]).join(' ')) + '\n',
  );
}

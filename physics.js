// The Beekeeper's Round v0.5.0 — pure deterministic sim.
// No DOM, no canvas, no Math.random. A hexagonal comb hangs in a
// timber hive frame; tap a comb cell to rotate it 60 degrees
// clockwise (1 turn) and route honey from the hive entrance to
// every brood/flower target cell before the turn budget runs out.
//
// Hex grid: axial coords (q, r). Directions 0..5 clockwise from
// east: 0 E, 1 NE, 2 NW, 3 W, 4 SW, 5 SE. A cell's channel mask
// is a bitmask over those directions; rotating a cell by one tap
// rotates its mask by one direction step. Level data stores each
// cell's authored (solved-orientation) mask plus `rot`, the
// scramble offset the hive starts in; the live mask is
// rotateMask(mask, rot + taps).
//
// Depth systems bind at M4, one at a time then combined:
//   nectar  — every rotation drinks from a limited nectar stock;
//             wasteful turning runs the stock dry ("nectar-dry").
//             Sealing drinks no nectar, so stock is what makes a
//             seal worth its turn.
//   wax seal— seal a cell's orientation for 1 turn from a limited
//             stock; sealed cells refuse rotation ("sealed-cell")
//             and shrug off the season gust.
//   season  — a deadline turn (the last winning turn) plus gusts:
//             at a named turn a gust knocks a named unsealed cell
//             back two steps widdershins. Fixing it costs two
//             turns and two nectar; sealing it first costs one
//             turn and no nectar. The deadline is what makes that
//             saved turn matter.
//   wasp    — a wasp hole: honey channelled into it leaks the
//             round away ("wasp-leak"), so the ORDER cells are
//             turned in becomes a decision, not just the count.

export const VERSION = '0.5.0';

export const DIRS = [
  { q: 1, r: 0, name: 'E' },
  { q: 1, r: -1, name: 'NE' },
  { q: 0, r: -1, name: 'NW' },
  { q: -1, r: 0, name: 'W' },
  { q: -1, r: 1, name: 'SW' },
  { q: 0, r: 1, name: 'SE' },
];

export function maskOf(dirs) {
  return dirs.reduce((m, d) => m | (1 << d), 0);
}

export function rotateMask(mask, steps) {
  const k = ((steps % 6) + 6) % 6;
  return ((mask << k) | (mask >> (6 - k))) & 0x3f;
}

// Smallest rotation that maps the mask onto itself (straight = 3,
// a symmetric Y tee = 2, bends and T tees = 6).
export function maskPeriod(mask) {
  for (let k = 1; k <= 6; k++) if (rotateMask(mask, k) === mask) return k;
  return 6;
}

export function cellKey(q, r) { return `${q},${r}`; }

// ------------------------------------------------------------------
// Hives. kind: 'entrance' | 'target' | 'comb' | 'decoy' | 'wasp'.
// rotatable cells are the puzzle; entrance/target/decoy are fixed.
// par is solver-certified in tests (solveLevel), never by formula;
// budget = par + 3 so flailing cannot win. M2: 12 hives with
// escalating composition — tee forks, threefold (Y) cells,
// four-arm cross comb, decoy frames, up to four targets. M4 binds
// the depth systems one at a time (nectar hive 4, wax seal + gust
// hive 5, season hive 6, wasp hole hive 7) then combined with
// tightening stock; par counts every turn the systems force
// (rotations + seals), so pars rise strictly 14..25 from hive 3.
// ------------------------------------------------------------------
export const LEVELS = [
  {
    id: 1,
    name: "First Frame",
    hint: "Tap a comb cell to turn it. Honey must reach the brood cell.",
    budget: 13,
    par: 10,
    cells: [
      { id: 'entrance', q: -4, r: 1, kind: 'entrance', mask: [0], rot: 0, rotatable: false, label: "Hive entrance" },
      { id: 'a', q: -3, r: 1, kind: 'comb', mask: [0, 3], rot: 2, rotatable: true },
      { id: 'b', q: -2, r: 1, kind: 'comb', mask: [1, 3], rot: 4, rotatable: true },
      { id: 'c', q: -1, r: 0, kind: 'comb', mask: [0, 4], rot: 4, rotatable: true },
      { id: 'd', q: 0, r: 0, kind: 'comb', mask: [0, 3], rot: 2, rotatable: true },
      { id: 'e', q: 1, r: 0, kind: 'comb', mask: [3, 5], rot: 5, rotatable: true },
      { id: 'f', q: 1, r: 1, kind: 'comb', mask: [2, 3], rot: 5, rotatable: true },
      { id: 'g', q: 0, r: 1, kind: 'comb', mask: [0, 3], rot: 2, rotatable: true },
      { id: 'h', q: -1, r: 1, kind: 'comb', mask: [0, 5], rot: 5, rotatable: true },
      { id: 'brood', q: -1, r: 2, kind: 'target', mask: [2], rot: 0, rotatable: false, label: "Brood cell" },
    ],
  },
  {
    id: 2,
    name: "The Split Comb",
    hint: "A tee cell forks the honey. Both brood cells must drink.",
    budget: 15,
    par: 12,
    cells: [
      { id: 'entrance', q: -4, r: 0, kind: 'entrance', mask: [0], rot: 0, rotatable: false, label: "Hive entrance" },
      { id: 'a', q: -3, r: 0, kind: 'comb', mask: [0, 3], rot: 1, rotatable: true },
      { id: 'b', q: -2, r: 0, kind: 'comb', mask: [3, 5], rot: 5, rotatable: true },
      { id: 'c', q: -2, r: 1, kind: 'comb', mask: [0, 2], rot: 4, rotatable: true },
      { id: 'd', q: -1, r: 1, kind: 'comb', mask: [0, 3, 5], rot: 4, rotatable: true },
      { id: 'e', q: 0, r: 1, kind: 'comb', mask: [1, 3], rot: 5, rotatable: true },
      { id: 'f', q: 1, r: 0, kind: 'comb', mask: [0, 4], rot: 5, rotatable: true },
      { id: 'brood-east', q: 2, r: 0, kind: 'target', mask: [3], rot: 0, rotatable: false, label: "Near brood" },
      { id: 'g', q: -1, r: 2, kind: 'comb', mask: [0, 2], rot: 4, rotatable: true },
      { id: 'h', q: 0, r: 2, kind: 'comb', mask: [0, 3], rot: 2, rotatable: true },
      { id: 'brood-south', q: 1, r: 2, kind: 'target', mask: [3], rot: 0, rotatable: false, label: "Far brood" },
    ],
  },
  {
    id: 3,
    name: "Decoy Frames",
    hint: "Not every frame carries honey. Mind the decoys.",
    budget: 17,
    par: 14,
    cells: [
      { id: 'entrance', q: -4, r: 2, kind: 'entrance', mask: [0], rot: 0, rotatable: false, label: "Hive entrance" },
      { id: 'a', q: -3, r: 2, kind: 'comb', mask: [0, 3], rot: 1, rotatable: true },
      { id: 'b', q: -2, r: 2, kind: 'comb', mask: [1, 3], rot: 5, rotatable: true },
      { id: 'c', q: -1, r: 1, kind: 'comb', mask: [0, 4], rot: 5, rotatable: true },
      { id: 'd', q: 0, r: 1, kind: 'comb', mask: [0, 3, 5], rot: 3, rotatable: true },
      { id: 'e', q: 1, r: 1, kind: 'comb', mask: [3, 5], rot: 5, rotatable: true },
      { id: 'f', q: 1, r: 2, kind: 'comb', mask: [0, 2], rot: 4, rotatable: true },
      { id: 'flower', q: 2, r: 2, kind: 'target', mask: [3], rot: 0, rotatable: false, label: "Clover flower" },
      { id: 'g', q: 0, r: 2, kind: 'comb', mask: [2, 5], rot: 1, rotatable: true },
      { id: 'h', q: 0, r: 3, kind: 'comb', mask: [0, 2], rot: 4, rotatable: true },
      { id: 'brood', q: 1, r: 3, kind: 'target', mask: [3], rot: 0, rotatable: false, label: "Brood cell" },
      { id: 'decoy-1', q: -3, r: 0, kind: 'decoy', mask: [0, 5], rot: 0, rotatable: false, label: "Decoy frame" },
      { id: 'decoy-2', q: -1, r: 4, kind: 'decoy', mask: [0, 3], rot: 0, rotatable: false, label: "Decoy frame" },
      { id: 'decoy-3', q: 3, r: 2, kind: 'decoy', mask: [0, 3], rot: 0, rotatable: false, label: "Decoy frame" },
      { id: 'decoy-4', q: 1, r: -1, kind: 'decoy', mask: [4, 5], rot: 0, rotatable: false, label: "Decoy frame" },
    ],
  },
  {
    id: 4,
    name: "Clover Bend",
    hint: "Nectar is counted now: every turn of comb drinks one. Waste none.",
    budget: 18,
    par: 15,
    systems: { nectar: 16 },
    cells: [
      { id: 'entrance', q: -4, r: -1, kind: 'entrance', mask: [0], rot: 0, rotatable: false, label: "Hive entrance" },
      { id: 'a', q: -3, r: -1, kind: 'comb', mask: [0, 3], rot: 1, rotatable: true },
      { id: 'b', q: -2, r: -1, kind: 'comb', mask: [3, 5], rot: 3, rotatable: true },
      { id: 'c', q: -2, r: 0, kind: 'comb', mask: [0, 2], rot: 5, rotatable: true },
      { id: 'd', q: -1, r: 0, kind: 'comb', mask: [1, 3], rot: 4, rotatable: true },
      { id: 'e', q: 0, r: -1, kind: 'comb', mask: [0, 4], rot: 4, rotatable: true },
      { id: 'f', q: 1, r: -1, kind: 'comb', mask: [3, 5], rot: 5, rotatable: true },
      { id: 'g', q: 1, r: 0, kind: 'comb', mask: [2, 4], rot: 3, rotatable: true },
      { id: 'h', q: 0, r: 1, kind: 'comb', mask: [0, 1, 5], rot: 5, rotatable: true },
      { id: 'brood', q: 1, r: 1, kind: 'target', mask: [3], rot: 0, rotatable: false, label: "Brood cell" },
      { id: 'flower', q: 0, r: 2, kind: 'target', mask: [2], rot: 0, rotatable: false, label: "Clover flower" },
      { id: 'decoy-1', q: -1, r: 2, kind: 'decoy', mask: [0, 3], rot: 0, rotatable: false, label: "Decoy frame" },
      { id: 'decoy-2', q: 2, r: -1, kind: 'decoy', mask: [3, 5], rot: 0, rotatable: false, label: "Decoy frame" },
    ],
  },
  {
    id: 5,
    name: "The Forked Meadow",
    hint: "A gust will knock cell 3 back two steps at turn 10. Seal it in wax first, or pay two turns to fix it.",
    budget: 20,
    par: 17,
    systems: { seals: 2, gusts: [{ turn: 10, cell: 'c' }] },
    cells: [
      { id: 'entrance', q: -4, r: 1, kind: 'entrance', mask: [0], rot: 0, rotatable: false, label: "Hive entrance" },
      { id: 'a', q: -3, r: 1, kind: 'comb', mask: [1, 3], rot: 5, rotatable: true },
      { id: 'b', q: -2, r: 0, kind: 'comb', mask: [0, 4], rot: 5, rotatable: true },
      { id: 'c', q: -1, r: 0, kind: 'comb', mask: [0, 3, 5], rot: 3, rotatable: true },
      { id: 'd', q: 0, r: 0, kind: 'comb', mask: [1, 3, 5], rot: 1, rotatable: true },
      { id: 'e', q: 1, r: -1, kind: 'comb', mask: [0, 4], rot: 2, rotatable: true },
      { id: 'brood-north', q: 2, r: -1, kind: 'target', mask: [3], rot: 0, rotatable: false, label: "North brood" },
      { id: 'f', q: 0, r: 1, kind: 'comb', mask: [0, 2], rot: 4, rotatable: true },
      { id: 'g', q: 1, r: 1, kind: 'comb', mask: [0, 3], rot: 1, rotatable: true },
      { id: 'flower', q: 2, r: 1, kind: 'target', mask: [3], rot: 0, rotatable: false, label: "Clover flower" },
      { id: 'h', q: -1, r: 1, kind: 'comb', mask: [2, 5], rot: 1, rotatable: true },
      { id: 'brood-south', q: -1, r: 2, kind: 'target', mask: [2], rot: 0, rotatable: false, label: "South brood" },
      { id: 'decoy-1', q: 2, r: 0, kind: 'decoy', mask: [3, 5], rot: 0, rotatable: false, label: "Decoy frame" },
      { id: 'decoy-2', q: -3, r: 3, kind: 'decoy', mask: [0, 1], rot: 0, rotatable: false, label: "Decoy frame" },
    ],
  },
  {
    id: 6,
    name: "Queen's Stair",
    hint: "The season ends at turn 20, and a gust knocks cell 6 at turn 11. Sealing is quicker than fixing.",
    budget: 21,
    par: 18,
    systems: { nectar: 19, seals: 2, deadline: 20, gusts: [{ turn: 11, cell: 'f' }] },
    cells: [
      { id: 'entrance', q: -4, r: 3, kind: 'entrance', mask: [0], rot: 0, rotatable: false, label: "Hive entrance" },
      { id: 'a', q: -3, r: 3, kind: 'comb', mask: [1, 3], rot: 4, rotatable: true },
      { id: 'b', q: -2, r: 2, kind: 'comb', mask: [0, 4], rot: 5, rotatable: true },
      { id: 'c', q: -1, r: 2, kind: 'comb', mask: [1, 3], rot: 2, rotatable: true },
      { id: 'd', q: 0, r: 1, kind: 'comb', mask: [0, 4], rot: 4, rotatable: true },
      { id: 'e', q: 1, r: 1, kind: 'comb', mask: [0, 3, 5], rot: 5, rotatable: true },
      { id: 'f', q: 1, r: 2, kind: 'comb', mask: [2, 4], rot: 3, rotatable: true },
      { id: 'g', q: 0, r: 3, kind: 'comb', mask: [1, 3], rot: 4, rotatable: true },
      { id: 'h', q: -1, r: 3, kind: 'comb', mask: [0, 3], rot: 1, rotatable: true },
      { id: 'brood', q: -2, r: 3, kind: 'target', mask: [0], rot: 0, rotatable: false, label: "Brood cell" },
      { id: 'flower', q: 2, r: 1, kind: 'target', mask: [3], rot: 0, rotatable: false, label: "Clover flower" },
      { id: 'decoy-1', q: 0, r: -1, kind: 'decoy', mask: [0, 3], rot: 0, rotatable: false, label: "Decoy frame" },
      { id: 'decoy-2', q: 2, r: 3, kind: 'decoy', mask: [3, 4], rot: 0, rotatable: false, label: "Decoy frame" },
      { id: 'decoy-3', q: -4, r: 0, kind: 'decoy', mask: [0, 5], rot: 0, rotatable: false, label: "Decoy frame" },
    ],
  },
  {
    id: 7,
    name: "The Long Frame",
    hint: "A wasp hole waits under cell 5. Honey in there ends the round — set cell 5 before you connect it.",
    budget: 22,
    par: 19,
    systems: { nectar: 20, seals: 3, deadline: 21, wasp: true, gusts: [{ turn: 12, cell: 'h' }] },
    cells: [
      { id: 'entrance', q: -4, r: 0, kind: 'entrance', mask: [0], rot: 0, rotatable: false, label: "Hive entrance" },
      { id: 'a', q: -3, r: 0, kind: 'comb', mask: [3, 5], rot: 3, rotatable: true },
      { id: 'b', q: -3, r: 1, kind: 'comb', mask: [0, 2], rot: 5, rotatable: true },
      { id: 'c', q: -2, r: 1, kind: 'comb', mask: [0, 3], rot: 1, rotatable: true },
      { id: 'd', q: -1, r: 1, kind: 'comb', mask: [1, 3, 5], rot: 1, rotatable: true },
      { id: 'e', q: 0, r: 0, kind: 'comb', mask: [0, 4], rot: 2, rotatable: true },
      { id: 'f', q: 1, r: 0, kind: 'comb', mask: [3, 5], rot: 4, rotatable: true },
      { id: 'g', q: 1, r: 1, kind: 'comb', mask: [2, 4], rot: 3, rotatable: true },
      { id: 'h', q: 0, r: 2, kind: 'comb', mask: [0, 1], rot: 4, rotatable: true },
      { id: 'brood', q: 1, r: 2, kind: 'target', mask: [3], rot: 0, rotatable: false, label: "Brood cell" },
      { id: 'flower', q: -1, r: 2, kind: 'target', mask: [2], rot: 0, rotatable: false, label: "Clover flower" },
      { id: 'decoy-1', q: 2, r: 0, kind: 'decoy', mask: [3, 5], rot: 0, rotatable: false, label: "Decoy frame" },
      { id: 'wasp', q: 0, r: -1, kind: 'wasp', mask: [5], rot: 0, rotatable: false, label: "Wasp hole" },
      { id: 'decoy-2', q: -2, r: -1, kind: 'decoy', mask: [0, 5], rot: 0, rotatable: false, label: "Decoy frame" },
      { id: 'decoy-3', q: 0, r: 3, kind: 'decoy', mask: [0, 3], rot: 0, rotatable: false, label: "Decoy frame" },
    ],
  },
  {
    id: 8,
    name: "The Cross Comb",
    hint: "Cross comb, a wasp hole under it, a gust on cell 8 at turn 12. The nectar will not cover fixing it — seal.",
    budget: 23,
    par: 20,
    systems: { nectar: 20, seals: 2, deadline: 22, wasp: true, gusts: [{ turn: 12, cell: 'h' }] },
    cells: [
      { id: 'entrance', q: -4, r: 1, kind: 'entrance', mask: [0], rot: 0, rotatable: false, label: "Hive entrance" },
      { id: 'a', q: -3, r: 1, kind: 'comb', mask: [0, 3], rot: 1, rotatable: true },
      { id: 'b', q: -2, r: 1, kind: 'comb', mask: [1, 3], rot: 2, rotatable: true },
      { id: 'c', q: -1, r: 0, kind: 'comb', mask: [0, 4], rot: 5, rotatable: true },
      { id: 'd', q: 0, r: 0, kind: 'comb', mask: [0, 1, 3, 5], rot: 2, rotatable: true },
      { id: 'e', q: 1, r: -1, kind: 'comb', mask: [0, 4], rot: 4, rotatable: true },
      { id: 'brood-north', q: 2, r: -1, kind: 'target', mask: [3], rot: 0, rotatable: false, label: "North brood" },
      { id: 'f', q: 1, r: 0, kind: 'comb', mask: [0, 3], rot: 1, rotatable: true },
      { id: 'flower', q: 2, r: 0, kind: 'target', mask: [3], rot: 0, rotatable: false, label: "Clover flower" },
      { id: 'g', q: 0, r: 1, kind: 'comb', mask: [2, 4], rot: 5, rotatable: true },
      { id: 'h', q: -1, r: 2, kind: 'comb', mask: [1, 3], rot: 3, rotatable: true },
      { id: 'brood-south', q: -2, r: 2, kind: 'target', mask: [0], rot: 0, rotatable: false, label: "South brood" },
      { id: 'wasp', q: 0, r: -1, kind: 'wasp', mask: [0, 4, 5], rot: 0, rotatable: false, label: "Wasp hole" },
      { id: 'decoy-1', q: 1, r: 2, kind: 'decoy', mask: [3, 4], rot: 0, rotatable: false, label: "Decoy frame" },
      { id: 'decoy-2', q: -3, r: -1, kind: 'decoy', mask: [0, 5], rot: 0, rotatable: false, label: "Decoy frame" },
    ],
  },
  {
    id: 9,
    name: "The Threefold Cell",
    hint: "Nectar is exact, and the gust takes cell 7 at turn 13. Seal it and waste nothing.",
    budget: 24,
    par: 21,
    systems: { nectar: 20, seals: 2, deadline: 22, wasp: true, gusts: [{ turn: 13, cell: 'g' }] },
    cells: [
      { id: 'entrance', q: -4, r: 2, kind: 'entrance', mask: [0], rot: 0, rotatable: false, label: "Hive entrance" },
      { id: 'a', q: -3, r: 2, kind: 'comb', mask: [1, 3], rot: 4, rotatable: true },
      { id: 'b', q: -2, r: 1, kind: 'comb', mask: [0, 4], rot: 3, rotatable: true },
      { id: 'c', q: -1, r: 1, kind: 'comb', mask: [1, 3, 5], rot: 1, rotatable: true },
      { id: 'd', q: 0, r: 0, kind: 'comb', mask: [0, 4], rot: 4, rotatable: true },
      { id: 'e', q: 1, r: 0, kind: 'comb', mask: [0, 3, 5], rot: 1, rotatable: true },
      { id: 'brood-east', q: 2, r: 0, kind: 'target', mask: [3], rot: 0, rotatable: false, label: "East brood" },
      { id: 'f', q: -1, r: 2, kind: 'comb', mask: [2, 4], rot: 4, rotatable: true },
      { id: 'g', q: -2, r: 3, kind: 'comb', mask: [1, 3], rot: 3, rotatable: true },
      { id: 'brood-west', q: -3, r: 3, kind: 'target', mask: [0], rot: 0, rotatable: false, label: "West brood" },
      { id: 'h', q: 1, r: 1, kind: 'comb', mask: [2, 5], rot: 1, rotatable: true },
      { id: 'flower', q: 1, r: 2, kind: 'target', mask: [2], rot: 0, rotatable: false, label: "Clover flower" },
      { id: 'wasp', q: 0, r: 2, kind: 'wasp', mask: [1, 3], rot: 0, rotatable: false, label: "Wasp hole" },
      { id: 'decoy-2', q: 2, r: 2, kind: 'decoy', mask: [3, 4], rot: 0, rotatable: false, label: "Decoy frame" },
    ],
  },
  {
    id: 10,
    name: "Decoy Apiary",
    hint: "Two gusts — cells 1 and 5, at turns 9 and 16. Two seals. Plan the order of work.",
    budget: 26,
    par: 23,
    systems: { nectar: 22, seals: 2, deadline: 24, wasp: true, gusts: [{ turn: 9, cell: 'a' }, { turn: 16, cell: 'e' }] },
    cells: [
      { id: 'entrance', q: -4, r: 0, kind: 'entrance', mask: [0], rot: 0, rotatable: false, label: "Hive entrance" },
      { id: 'a', q: -3, r: 0, kind: 'comb', mask: [1, 3], rot: 4, rotatable: true },
      { id: 'b', q: -2, r: -1, kind: 'comb', mask: [0, 4], rot: 2, rotatable: true },
      { id: 'c', q: -1, r: -1, kind: 'comb', mask: [0, 3, 5], rot: 3, rotatable: true },
      { id: 'd', q: 0, r: -1, kind: 'comb', mask: [1, 3, 5], rot: 1, rotatable: true },
      { id: 'e', q: 1, r: -2, kind: 'comb', mask: [0, 4], rot: 3, rotatable: true },
      { id: 'brood-north', q: 2, r: -2, kind: 'target', mask: [3], rot: 0, rotatable: false, label: "North brood" },
      { id: 'f', q: 0, r: 0, kind: 'comb', mask: [0, 2], rot: 2, rotatable: true },
      { id: 'g', q: 1, r: 0, kind: 'comb', mask: [0, 3], rot: 1, rotatable: true },
      { id: 'flower', q: 2, r: 0, kind: 'target', mask: [3], rot: 0, rotatable: false, label: "Clover flower" },
      { id: 'h', q: -1, r: 0, kind: 'comb', mask: [2, 5], rot: 1, rotatable: true },
      { id: 'brood-south', q: -1, r: 1, kind: 'target', mask: [2], rot: 0, rotatable: false, label: "South brood" },
      { id: 'decoy-1', q: -3, r: 2, kind: 'decoy', mask: [0, 1], rot: 0, rotatable: false, label: "Decoy frame" },
      { id: 'decoy-2', q: 2, r: 1, kind: 'decoy', mask: [3, 4], rot: 0, rotatable: false, label: "Decoy frame" },
      { id: 'decoy-3', q: 1, r: 2, kind: 'decoy', mask: [2, 3], rot: 0, rotatable: false, label: "Decoy frame" },
      { id: 'wasp', q: -1, r: -2, kind: 'wasp', mask: [4, 5], rot: 0, rotatable: false, label: "Wasp hole" },
    ],
  },
  {
    id: 11,
    name: "The Keeper's Knot",
    hint: "Gusts on cells 2 and 3, and the wasp hole watches cells 2, 3 and 4. Untie it in the right order.",
    budget: 27,
    par: 24,
    systems: { nectar: 23, seals: 2, deadline: 25, wasp: true, gusts: [{ turn: 10, cell: 'b' }, { turn: 17, cell: 'c' }] },
    cells: [
      { id: 'entrance', q: -4, r: 1, kind: 'entrance', mask: [0], rot: 0, rotatable: false, label: "Hive entrance" },
      { id: 'a', q: -3, r: 1, kind: 'comb', mask: [1, 3], rot: 1, rotatable: true },
      { id: 'b', q: -2, r: 0, kind: 'comb', mask: [0, 4], rot: 3, rotatable: true },
      { id: 'c', q: -1, r: 0, kind: 'comb', mask: [0, 1, 3, 5], rot: 3, rotatable: true },
      { id: 'd', q: 0, r: -1, kind: 'comb', mask: [0, 4], rot: 5, rotatable: true },
      { id: 'e', q: 1, r: -1, kind: 'comb', mask: [1, 3], rot: 2, rotatable: true },
      { id: 'brood-north', q: 2, r: -2, kind: 'target', mask: [4], rot: 0, rotatable: false, label: "North brood" },
      { id: 'f', q: 0, r: 0, kind: 'comb', mask: [0, 3], rot: 1, rotatable: true },
      { id: 'g', q: 1, r: 0, kind: 'comb', mask: [0, 3], rot: 1, rotatable: true },
      { id: 'flower', q: 2, r: 0, kind: 'target', mask: [3], rot: 0, rotatable: false, label: "Clover flower" },
      { id: 'h', q: -1, r: 1, kind: 'comb', mask: [2, 5], rot: 1, rotatable: true },
      { id: 'brood-south', q: -1, r: 2, kind: 'target', mask: [2], rot: 0, rotatable: false, label: "South brood" },
      { id: 'decoy-1', q: 1, r: 2, kind: 'decoy', mask: [3, 4], rot: 0, rotatable: false, label: "Decoy frame" },
      { id: 'decoy-2', q: -3, r: 3, kind: 'decoy', mask: [0, 1], rot: 0, rotatable: false, label: "Decoy frame" },
      { id: 'decoy-3', q: 2, r: -1, kind: 'decoy', mask: [3, 5], rot: 0, rotatable: false, label: "Decoy frame" },
      { id: 'wasp', q: -1, r: -1, kind: 'wasp', mask: [0, 4, 5], rot: 0, rotatable: false, label: "Wasp hole" },
    ],
  },
  {
    id: 12,
    name: "The Keeper's Round",
    hint: "The whole round on one frame: exact nectar, two gusts, a wasp hole, the season at turn 26. Finish it clean.",
    budget: 28,
    par: 25,
    systems: { nectar: 23, seals: 2, deadline: 26, wasp: true, gusts: [{ turn: 10, cell: 'a' }, { turn: 18, cell: 'f' }] },
    cells: [
      { id: 'entrance', q: -4, r: 2, kind: 'entrance', mask: [0], rot: 0, rotatable: false, label: "Hive entrance" },
      { id: 'a', q: -3, r: 2, kind: 'comb', mask: [1, 3], rot: 3, rotatable: true },
      { id: 'b', q: -2, r: 1, kind: 'comb', mask: [0, 4], rot: 2, rotatable: true },
      { id: 'c', q: -1, r: 1, kind: 'comb', mask: [1, 2, 3, 4], rot: 4, rotatable: true },
      { id: 'd', q: 0, r: 0, kind: 'comb', mask: [0, 4, 5], rot: 1, rotatable: true },
      { id: 'e', q: 1, r: 0, kind: 'comb', mask: [3, 5], rot: 4, rotatable: true },
      { id: 'f', q: 1, r: 1, kind: 'comb', mask: [0, 2], rot: 3, rotatable: true },
      { id: 'brood-east', q: 2, r: 1, kind: 'target', mask: [3], rot: 0, rotatable: false, label: "East brood" },
      { id: 'g', q: 0, r: 1, kind: 'comb', mask: [2, 5], rot: 1, rotatable: true },
      { id: 'flower', q: 0, r: 2, kind: 'target', mask: [2], rot: 0, rotatable: false, label: "Clover flower" },
      { id: 'h', q: -2, r: 2, kind: 'comb', mask: [1, 4], rot: 1, rotatable: true },
      { id: 'brood-west', q: -3, r: 3, kind: 'target', mask: [1], rot: 0, rotatable: false, label: "West brood" },
      { id: 'brood-north', q: -1, r: 0, kind: 'target', mask: [5], rot: 0, rotatable: false, label: "North brood" },
      { id: 'wasp', q: 2, r: -1, kind: 'wasp', mask: [4], rot: 0, rotatable: false, label: "Wasp hole" },
      { id: 'decoy-2', q: 0, r: -2, kind: 'decoy', mask: [0, 5], rot: 0, rotatable: false, label: "Decoy frame" },
      { id: 'decoy-3', q: -4, r: -1, kind: 'decoy', mask: [0, 1], rot: 0, rotatable: false, label: "Decoy frame" },
      { id: 'decoy-4', q: 2, r: 3, kind: 'decoy', mask: [3, 4], rot: 0, rotatable: false, label: "Decoy frame" },
    ],
  },
];

export function levelById(id) {
  return LEVELS.find((l) => l.id === id) || LEVELS[0];
}

export function cellDef(level, id) {
  return level.cells.find((c) => c.id === id) || null;
}

export function rotatableCells(level) {
  return level.cells.filter((c) => c.rotatable);
}

export function targetCells(level) {
  return level.cells.filter((c) => c.kind === 'target');
}

// Live channel mask of a cell given the state's rotation offsets.
export function liveMask(cell, rots) {
  return rotateMask(maskOf(cell.mask), cell.rot + (rots[cell.id] || 0));
}

// Flood honey from the entrance across mutually-open channels.
// Returns the set of connected cell ids. This shows where honey
// IS — never which cells to turn (no oracle).
const byKeyCache = new WeakMap();
export function connectedCells(level, rots) {
  let byKey = byKeyCache.get(level);
  if (!byKey) {
    byKey = new Map(level.cells.map((c) => [cellKey(c.q, c.r), c]));
    byKeyCache.set(level, byKey);
  }
  const entrance = level.cells.find((c) => c.kind === 'entrance');
  const seen = new Set();
  if (!entrance) return seen;
  const queue = [entrance];
  seen.add(entrance.id);
  while (queue.length) {
    const cell = queue.shift();
    const mask = liveMask(cell, rots);
    for (let d = 0; d < 6; d++) {
      if (!(mask & (1 << d))) continue;
      const nq = cell.q + DIRS[d].q;
      const nr = cell.r + DIRS[d].r;
      const next = byKey.get(cellKey(nq, nr));
      if (!next || seen.has(next.id)) continue;
      const opp = (d + 3) % 6;
      if (!(liveMask(next, rots) & (1 << opp))) continue;
      seen.add(next.id);
      queue.push(next);
    }
  }
  return seen;
}

export function targetsConnected(level, rots) {
  const seen = connectedCells(level, rots);
  return targetCells(level).filter((t) => seen.has(t.id)).length;
}

export function isSolved(level, rots) {
  const targets = targetCells(level);
  if (targets.length === 0) return false;
  const seen = connectedCells(level, rots);
  return targets.every((t) => seen.has(t.id));
}

// Honey reaching a wasp hole leaks (seeded M4 hazard).
export function waspLeak(level, rots) {
  const seen = connectedCells(level, rots);
  return level.cells.some((c) => c.kind === 'wasp' && seen.has(c.id));
}

export function gustsOf(level) {
  return (level.systems && level.systems.gusts) || [];
}

export function sealsStockOf(level) {
  const systems = level.systems || {};
  if (typeof systems.seals === 'number') return systems.seals;
  if (systems.seal) return Infinity;
  return 0;
}

export function createGame(level) {
  const rots = {};
  for (const c of level.cells) rots[c.id] = 0;
  const systems = level.systems || {};
  const stock = sealsStockOf(level);
  return {
    levelId: level.id,
    turns: 0,
    rots,
    sealed: [],
    sealsLeft: stock > 0 ? stock : null,
    nectar: typeof systems.nectar === 'number' ? systems.nectar : null,
    gustsFired: [],
    status: 'playing', // 'playing' | 'won' | 'failed'
    failReason: null,
    connected: [...connectedCells(level, rots)],
    targets: targetsConnected(level, rots),
  };
}

export function scoreFor(level, state) {
  const spare = Math.max(0, level.budget - state.turns);
  const base = state.targets * 250;
  if (state.status !== 'won') return base;
  // Conserving nectar (seal rather than fix) and wax both pay,
  // so the systems show up in the score, not only in failure.
  const nectarBonus = state.nectar === null ? 0 : state.nectar * 50;
  const sealBonus = state.sealsLeft === null || !Number.isFinite(state.sealsLeft)
    ? 0 : state.sealsLeft * 25;
  return 1000 + base + spare * 100 + nectarBonus + sealBonus;
}

export function rankFor(level, state) {
  if (state.status !== 'won') return null;
  if (state.turns <= level.par) return 'S';
  if (state.turns <= level.par + 2) return 'A';
  return 'B';
}

export const DENIALS = {
  'unknown-cell': 'No comb cell there to turn.',
  'fixed-cell': 'That frame is pinned fast — it cannot turn.',
  'sealed-cell': 'Wax-sealed. That cell will not turn again.',
  'hive-ended': 'This round is over. Start the frame fresh.',
  'nectar-dry': 'The nectar stock is dry — no more turning.',
  'unknown-action': 'The bees do not know that move.',
  'seal-unavailable': 'No wax seals left on this frame.',
  'already-sealed': 'Already sealed in wax.',
};

function denied(state, code) {
  return { ok: false, denial: code, message: DENIALS[code], state };
}

function cloneState(state) {
  return {
    ...state,
    rots: { ...state.rots },
    sealed: [...state.sealed],
    gustsFired: [...state.gustsFired],
    connected: [...state.connected],
  };
}

// Settle the board after a change: honey flood, wasp leak, win.
// With final=true also apply the end-of-turn failures (season,
// budget, nectar dead-end, sealed shut). The gust fires between
// the two settles in applyAction, so a winning turn is never
// stolen by weather, and a gust can still leak or (rarely) feed.
function settle(level, state, final) {
  const systems = level.systems || {};
  const seen = connectedCells(level, state.rots);
  state.connected = [...seen];
  state.targets = targetCells(level).filter((t) => seen.has(t.id)).length;
  if (systems.wasp && waspLeak(level, state.rots)) {
    state.status = 'failed';
    state.failReason = 'wasp-leak';
    return state;
  }
  if (targetCells(level).length > 0 && targetCells(level).every((t) => seen.has(t.id))) {
    if (typeof systems.deadline === 'number' && state.turns > systems.deadline) {
      state.status = 'failed';
      state.failReason = 'season-turned';
    } else {
      state.status = 'won';
    }
    return state;
  }
  if (!final) return state;
  if (typeof systems.deadline === 'number' && state.turns >= systems.deadline) {
    state.status = 'failed';
    state.failReason = 'season-turned';
    return state;
  }
  if (state.turns >= level.budget) {
    state.status = 'failed';
    state.failReason = 'budget-spent';
    return state;
  }
  const pendingGusts = gustsOf(level).filter((g) => g.turn > state.turns).length;
  if (state.nectar !== null && state.nectar <= 0 &&
      (pendingGusts === 0 || !state.sealsLeft)) {
    // No turning left and no way to reach a gust that might help:
    // the round is dead even if turns remain on the budget.
    state.status = 'failed';
    state.failReason = 'nectar-dry';
    return state;
  }
  const rot = rotatableCells(level);
  if (rot.length > 0 && rot.every((c) => state.sealed.includes(c.id))) {
    state.status = 'failed';
    state.failReason = 'sealed-shut';
  }
  return state;
}

// One tap, one turn. Actions: {type:'rotate', cell} and
// {type:'seal', cell}. Denied work changes nothing, costs no
// turn, and names the reason. A gust scheduled for the turn just
// spent knocks its named cell back two steps unless that cell is
// wax-sealed; the event says which happened.
export function applyAction(level, state, action) {
  if (!action || typeof action.type !== 'string') return denied(state, 'unknown-action');
  if (state.status !== 'playing') return denied(state, 'hive-ended');

  let next;
  const events = { gust: null };
  if (action.type === 'rotate') {
    const cell = cellDef(level, action.cell);
    if (!cell) return denied(state, 'unknown-cell');
    if (!cell.rotatable) return denied(state, 'fixed-cell');
    if (state.sealed.includes(cell.id)) return denied(state, 'sealed-cell');
    if (state.nectar !== null && state.nectar <= 0) return denied(state, 'nectar-dry');
    next = cloneState(state);
    next.rots[cell.id] = (next.rots[cell.id] || 0) + 1;
    next.turns += 1;
    if (next.nectar !== null) next.nectar -= 1;
    events.rotated = cell.id;
  } else if (action.type === 'seal') {
    const cell = cellDef(level, action.cell);
    if (!cell) return denied(state, 'unknown-cell');
    if (!cell.rotatable) return denied(state, 'fixed-cell');
    if (state.sealed.includes(cell.id)) return denied(state, 'already-sealed');
    if (!state.sealsLeft) return denied(state, 'seal-unavailable');
    next = cloneState(state);
    next.sealed.push(cell.id);
    if (Number.isFinite(next.sealsLeft)) next.sealsLeft -= 1;
    next.turns += 1;
    events.sealed = cell.id;
  } else {
    return denied(state, 'unknown-action');
  }

  const before = state.targets;
  settle(level, next, false);
  if (next.status === 'playing') {
    gustsOf(level).forEach((gust, i) => {
      if (gust.turn !== next.turns || next.gustsFired.includes(i)) return;
      next.gustsFired.push(i);
      if (next.sealed.includes(gust.cell)) {
        events.gust = { cell: gust.cell, blocked: true };
      } else {
        next.rots[gust.cell] = (next.rots[gust.cell] || 0) - 2;
        events.gust = { cell: gust.cell, blocked: false };
      }
    });
    if (events.gust) settle(level, next, false);
    if (next.status === 'playing') settle(level, next, true);
  }
  events.newlyConnected = next.connected.filter((id) => !state.connected.includes(id));
  events.targetsGained = Math.max(0, next.targets - before);
  events.won = next.status === 'won';
  events.failed = next.status === 'failed';
  return { ok: true, state: next, events };
}

// Every public rotation a bot may take. (Sealing is a deliberate
// keeper decision; bots that never seal must still fail.)
export function allActions(level) {
  return rotatableCells(level).map((c) => ({ type: 'rotate', cell: c.id }));
}

// Exact solver. Branch-and-bound over each rotatable cell's final
// orientation gives the minimum rotations; each gust then forces
// at least one extra turn (seal it for 1 turn, or fix/pre-offset
// for 2 turns and 2 nectar — gust cells are chosen so the gust
// can never do the work for free). Par is rotations plus that
// forced cost, certified by constructing an action order that
// seals each gust cell before its gust, never leaks into a wasp
// hole on the way, and replays through applyAction at par.
// Returns { par, route, actions, assignment, rotations } or null
// when the systems make the hive unwinnable (stock too tight,
// deadline before par, no safe order).
export function solveLevel(level) {
  const cells = rotatableCells(level);
  const periods = cells.map((c) => maskPeriod(maskOf(c.mask)));
  let best = Infinity;
  let bestAssign = null;
  const assign = new Array(cells.length).fill(0);

  function dfs(i, cost) {
    if (cost >= best) return;
    if (i === cells.length) {
      const rots = {};
      for (const c of level.cells) rots[c.id] = 0;
      cells.forEach((c, j) => { rots[c.id] = assign[j]; });
      if (isSolved(level, rots) && !(level.systems && level.systems.wasp && waspLeak(level, rots))) {
        best = cost;
        bestAssign = [...assign];
      }
      return;
    }
    for (let k = 0; k < periods[i]; k++) {
      assign[i] = k;
      dfs(i + 1, cost + k);
    }
    assign[i] = 0;
  }
  dfs(0, 0);
  if (!bestAssign) return null;

  const systems = level.systems || {};
  const gusts = gustsOf(level);
  const sealable = Math.min(sealsStockOf(level), gusts.length);
  const par = best + 2 * gusts.length - sealable;
  const rotations = best + 2 * (gusts.length - sealable);
  if (par > level.budget) return null;
  if (typeof systems.deadline === 'number' && par > systems.deadline) return null;
  if (typeof systems.nectar === 'number' && rotations > systems.nectar) return null;

  const assignment = Object.fromEntries(cells.map((c, j) => [c.id, bestAssign[j]]));
  const actions = orderActions(level, cells, assignment, par);
  if (!actions) return null;
  return {
    par,
    rotations,
    route: actions.filter((a) => a.type === 'rotate').map((a) => a.cell),
    actions,
    assignment,
  };
}

// Find a safe order for the solver's rotations + seals: gust
// cells sealed (at their solved orientation) before their gust
// turn or fixed with two extra taps, wasp holes never fed en
// route, nectar and deadline honoured. Depth-first with memo;
// heuristics seal as soon as a gust cell is set, work gust cells
// early, and otherwise turn downstream cells before the upstream
// cells that would connect honey into them.
function orderActions(level, cells, assignment, par) {
  const systems = level.systems || {};
  const gusts = gustsOf(level);
  const gustByCell = new Map(gusts.map((g) => [g.cell, g]));
  const hasWasp = level.cells.some((c) => c.kind === 'wasp');
  if (gusts.length === 0 && !hasWasp) {
    const actions = [];
    for (const c of cells) {
      for (let k = 0; k < assignment[c.id]; k++) actions.push({ type: 'rotate', cell: c.id });
    }
    return actions;
  }

  // Distance from the entrance in the solved comb (downstream last
  // to connect, so turn those cells first).
  const solvedRots = {};
  for (const c of level.cells) solvedRots[c.id] = assignment[c.id] || 0;
  const byKey = new Map(level.cells.map((c) => [cellKey(c.q, c.r), c]));
  const dist = new Map();
  const entrance = level.cells.find((c) => c.kind === 'entrance');
  if (entrance) {
    dist.set(entrance.id, 0);
    const queue = [entrance];
    while (queue.length) {
      const cell = queue.shift();
      const mask = liveMask(cell, solvedRots);
      for (let d = 0; d < 6; d++) {
        if (!(mask & (1 << d))) continue;
        const next = byKey.get(cellKey(cell.q + DIRS[d].q, cell.r + DIRS[d].r));
        if (!next || dist.has(next.id)) continue;
        if (!(liveMask(next, solvedRots) & (1 << ((d + 3) % 6)))) continue;
        dist.set(next.id, dist.get(cell.id) + 1);
        queue.push(next);
      }
    }
  }

  const n = cells.length;
  const taps = new Array(n).fill(0);
  const sealed = new Set();
  const actions = [];
  const failed = new Set();
  const sealsStock = sealsStockOf(level);

  function turns() {
    return taps.reduce((a, b) => a + b, 0) + sealed.size;
  }
  function effectiveRots() {
    const t = turns();
    const rots = {};
    for (const c of level.cells) rots[c.id] = 0;
    cells.forEach((c, i) => {
      let v = taps[i];
      const gust = gustByCell.get(c.id);
      if (gust && t >= gust.turn && !sealed.has(c.id)) v -= 2;
      rots[c.id] = v;
    });
    return rots;
  }
  function targetTaps(i) {
    const c = cells[i];
    const gust = gustByCell.get(c.id);
    return assignment[c.id] + (gust && !sealed.has(c.id) ? 2 : 0);
  }

  function search() {
    const t = turns();
    if (t > par) return false;
    if (typeof systems.deadline === 'number' && t > systems.deadline) return false;
    if (typeof systems.nectar === 'number' &&
        taps.reduce((a, b) => a + b, 0) > systems.nectar) return false;
    const rots = effectiveRots();
    if (systems.wasp && waspLeak(level, rots)) return false;
    if (t === par) return isSolved(level, rots);
    const key = taps.join(',') + '|' + [...sealed].sort().join(',');
    if (failed.has(key)) return false;

    const candidates = [];
    // Seal a set gust cell before its gust.
    cells.forEach((c, i) => {
      const gust = gustByCell.get(c.id);
      if (gust && !sealed.has(c.id) && taps[i] === assignment[c.id] &&
          t < gust.turn && sealed.size < sealsStock) {
        candidates.push({ type: 'seal', cell: c.id, i, rank: 0 });
      }
    });
    // Rotations: gust cells first (earliest gust), then downstream.
    const tapIdx = cells.map((c, i) => i)
      .filter((i) => taps[i] < targetTaps(i) && !sealed.has(cells[i].id));
    tapIdx.sort((a, b) => {
      const ga = gustByCell.get(cells[a].id);
      const gb = gustByCell.get(cells[b].id);
      const ka = ga && !sealed.has(cells[a].id) ? ga.turn : 999;
      const kb = gb && !sealed.has(cells[b].id) ? gb.turn : 999;
      if (ka !== kb) return ka - kb;
      return (dist.get(cells[b].id) || 0) - (dist.get(cells[a].id) || 0);
    });
    for (const i of tapIdx) candidates.push({ type: 'rotate', cell: cells[i].id, i, rank: 1 });

    for (const cand of candidates) {
      if (cand.type === 'seal') sealed.add(cand.cell);
      else taps[cand.i]++;
      actions.push({ type: cand.type, cell: cand.cell });
      if (search()) return true;
      actions.pop();
      if (cand.type === 'seal') sealed.delete(cand.cell);
      else taps[cand.i]--;
    }
    failed.add(key);
    return false;
  }

  return search() ? actions : null;
}

// Seeded RNG for bot tests (never used by the sim itself).
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

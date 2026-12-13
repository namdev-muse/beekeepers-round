// The Beekeeper's Round v0.2.0 — pure deterministic sim.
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
// Depth systems are SEEDED here at M1 (defined + unit-tested,
// locked in the UI as "?" chips; M4 binds them into hives):
//   nectar  — every rotation drinks from a limited nectar stock;
//             wasteful turning runs the stock dry ("nectar-dry").
//   wax seal— seal a cell's orientation for 1 turn; sealed cells
//             refuse rotation ("sealed-cell").
//   season  — a deadline turn: finish after it and the season has
//             turned ("season-turned"), budget to spare or not.
//   wasp    — a wasp hole: honey channelled into it leaks the
//             round away ("wasp-leak"). Not in M1 hives.

export const VERSION = '0.2.0';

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
// budget = par + 3 so flailing cannot win. M2: 12 hives, pars
// re-tuned to a real curve (10 / 12 teaching pair, then strictly
// rising 14..23 from hive 3) with escalating composition — tee
// forks, threefold (Y) cells, four-arm cross comb, decoy frames,
// up to four targets. Each hive carries `seed` figures for the M4
// systems (nectar stock / wax seals / season deadline) that will
// bind later: nectar and season sit inside the budget, so wasteful
// turning will run dry / miss the season once they bind.
// ------------------------------------------------------------------
export const LEVELS = [
  {
    id: 1,
    name: "First Frame",
    hint: "Tap a comb cell to turn it. Honey must reach the brood cell.",
    budget: 13,
    par: 10,
    seed: { nectar: 11, seals: 1, season: 12 },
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
    seed: { nectar: 13, seals: 1, season: 14 },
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
    seed: { nectar: 15, seals: 1, season: 16 },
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
    hint: "The channel bends back on itself. Follow the amber, not the straight line.",
    budget: 18,
    par: 15,
    seed: { nectar: 16, seals: 1, season: 17 },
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
    hint: "Two forks, three thirsty cells. One tee turned wrong starves two.",
    budget: 19,
    par: 16,
    seed: { nectar: 17, seals: 1, season: 18 },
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
    hint: "Up the stair, then down again. The queen keeps her brood at both ends.",
    budget: 20,
    par: 17,
    seed: { nectar: 18, seals: 1, season: 19 },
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
    hint: "A long frame, worked end to end. Do not spend turns re-turning settled comb.",
    budget: 21,
    par: 18,
    seed: { nectar: 19, seals: 2, season: 20 },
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
      { id: 'decoy-2', q: -2, r: -1, kind: 'decoy', mask: [0, 5], rot: 0, rotatable: false, label: "Decoy frame" },
      { id: 'decoy-3', q: 0, r: 3, kind: 'decoy', mask: [0, 3], rot: 0, rotatable: false, label: "Decoy frame" },
    ],
  },
  {
    id: 8,
    name: "The Cross Comb",
    hint: "One cell, four channels. The cross comb feeds three ways at once.",
    budget: 22,
    par: 19,
    seed: { nectar: 20, seals: 2, season: 21 },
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
      { id: 'decoy-1', q: 1, r: 2, kind: 'decoy', mask: [3, 4], rot: 0, rotatable: false, label: "Decoy frame" },
      { id: 'decoy-2', q: -3, r: -1, kind: 'decoy', mask: [0, 5], rot: 0, rotatable: false, label: "Decoy frame" },
    ],
  },
  {
    id: 9,
    name: "The Threefold Cell",
    hint: "A threefold cell opens every other edge. Half a turn is a whole different comb.",
    budget: 23,
    par: 20,
    seed: { nectar: 21, seals: 2, season: 22 },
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
      { id: 'decoy-1', q: 0, r: 2, kind: 'decoy', mask: [0, 3], rot: 0, rotatable: false, label: "Decoy frame" },
      { id: 'decoy-2', q: 2, r: 2, kind: 'decoy', mask: [3, 4], rot: 0, rotatable: false, label: "Decoy frame" },
    ],
  },
  {
    id: 10,
    name: "Decoy Apiary",
    hint: "Half these frames are painted on. Trust only channels that meet.",
    budget: 24,
    par: 21,
    seed: { nectar: 22, seals: 2, season: 23 },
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
      { id: 'decoy-4', q: -1, r: -2, kind: 'decoy', mask: [0, 5], rot: 0, rotatable: false, label: "Decoy frame" },
    ],
  },
  {
    id: 11,
    name: "The Keeper's Knot",
    hint: "A knot of comb: cross, fork, and three thirsty cells. Untie it one turn at a time.",
    budget: 25,
    par: 22,
    seed: { nectar: 23, seals: 2, season: 24 },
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
    ],
  },
  {
    id: 12,
    name: "The Keeper's Round",
    hint: "The whole round on one frame: cross, fork, decoys, four to feed. Finish it clean.",
    budget: 26,
    par: 23,
    seed: { nectar: 24, seals: 2, season: 25 },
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
      { id: 'decoy-1', q: 2, r: -1, kind: 'decoy', mask: [3, 4], rot: 0, rotatable: false, label: "Decoy frame" },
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

export function createGame(level) {
  const rots = {};
  for (const c of level.cells) rots[c.id] = 0;
  const systems = level.systems || {};
  return {
    levelId: level.id,
    turns: 0,
    rots,
    sealed: [],
    nectar: typeof systems.nectar === 'number' ? systems.nectar : null,
    status: 'playing', // 'playing' | 'won' | 'failed'
    failReason: null,
    connected: [...connectedCells(level, rots)],
    targets: targetsConnected(level, rots),
  };
}

export function scoreFor(level, state) {
  const spare = Math.max(0, level.budget - state.turns);
  const base = state.targets * 250;
  return state.status === 'won' ? 1000 + base + spare * 100 : base;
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
  'seal-unavailable': 'No wax seal to spend on this frame.',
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
    connected: [...state.connected],
  };
}

function refresh(level, state) {
  const seen = connectedCells(level, state.rots);
  state.connected = [...seen];
  state.targets = targetCells(level).filter((t) => seen.has(t.id)).length;
  const systems = level.systems || {};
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
  if (typeof systems.deadline === 'number' && state.turns > systems.deadline) {
    state.status = 'failed';
    state.failReason = 'season-turned';
    return state;
  }
  if (state.turns >= level.budget) {
    state.status = 'failed';
    state.failReason = 'budget-spent';
  }
  return state;
}

// One tap, one turn. Actions: {type:'rotate', cell} and the seeded
// {type:'seal', cell}. Denied work changes nothing, costs no turn,
// and names the reason.
export function applyAction(level, state, action) {
  if (!action || typeof action.type !== 'string') return denied(state, 'unknown-action');
  if (state.status !== 'playing') return denied(state, 'hive-ended');
  const systems = level.systems || {};

  if (action.type === 'rotate') {
    const cell = cellDef(level, action.cell);
    if (!cell) return denied(state, 'unknown-cell');
    if (!cell.rotatable) return denied(state, 'fixed-cell');
    if (state.sealed.includes(cell.id)) return denied(state, 'sealed-cell');
    if (state.nectar !== null && state.nectar <= 0) return denied(state, 'nectar-dry');
    const next = cloneState(state);
    next.rots[cell.id] = (next.rots[cell.id] || 0) + 1;
    next.turns += 1;
    if (next.nectar !== null) next.nectar -= 1;
    const before = state.targets;
    refresh(level, next);
    return {
      ok: true,
      state: next,
      events: {
        rotated: cell.id,
        newlyConnected: next.connected.filter((id) => !state.connected.includes(id)),
        targetsGained: Math.max(0, next.targets - before),
        won: next.status === 'won',
        failed: next.status === 'failed',
      },
    };
  }

  if (action.type === 'seal') {
    if (!systems.seal) return denied(state, 'seal-unavailable');
    const cell = cellDef(level, action.cell);
    if (!cell) return denied(state, 'unknown-cell');
    if (!cell.rotatable) return denied(state, 'fixed-cell');
    if (state.sealed.includes(cell.id)) return denied(state, 'already-sealed');
    const next = cloneState(state);
    next.sealed.push(cell.id);
    next.turns += 1;
    refresh(level, next);
    return { ok: true, state: next, events: { sealed: cell.id, won: next.status === 'won', failed: next.status === 'failed' } };
  }

  return denied(state, 'unknown-action');
}

// Every public action a bot may take (rotations of rotatable cells).
export function allActions(level) {
  return rotatableCells(level).map((c) => ({ type: 'rotate', cell: c.id }));
}

// Exact solver: branch-and-bound over each rotatable cell's final
// orientation. A cell turned k extra times costs k, so par is the
// minimum total taps over all solving orientation assignments.
// Returns { par, route } where route is a list of cell ids to tap,
// or null when unsolvable. Rotatable count is capped at 8 by
// design so this stays exact and fast.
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
  const route = [];
  cells.forEach((c, j) => {
    for (let k = 0; k < bestAssign[j]; k++) route.push(c.id);
  });
  return { par: best, route, assignment: Object.fromEntries(cells.map((c, j) => [c.id, bestAssign[j]])) };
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

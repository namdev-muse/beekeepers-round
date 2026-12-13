// The Beekeeper's Round v0.3.0 — smoke tests for the pure sim:
// masks, connectivity, solver-certified pars, named denials,
// scoring/ranks, and the seeded depth systems (nectar, wax seal,
// season deadline, wasp leak) that M4 will bind into hives.
// Run: node tests/smoke.js
import {
  VERSION, LEVELS, DIRS, maskOf, rotateMask, maskPeriod, liveMask,
  connectedCells, targetsConnected, isSolved, waspLeak, createGame,
  applyAction, allActions, scoreFor, rankFor, solveLevel,
  rotatableCells, targetCells, DENIALS,
} from '../physics.js';

let passed = 0; let failed = 0;
function check(name, cond, extra) {
  if (cond) { passed++; console.log('  PASS ' + name); }
  else { failed++; console.error('  FAIL ' + name + (extra !== undefined ? ' — ' + extra : '')); }
}

check('version is 0.3.0', VERSION === '0.3.0');
check('twelve hives at M2', LEVELS.length === 12);
check('par strictly rises from hive 3 (14..23)',
  LEVELS.slice(2).every((l, i, a) => i === 0 || l.par > a[i - 1].par) &&
  LEVELS[2].par === 14 && LEVELS[11].par === 23,
  LEVELS.map((l) => l.par).join('/'));
check('teaching pair sits below the curve', LEVELS[0].par < LEVELS[1].par && LEVELS[1].par < LEVELS[2].par);
check('every hive seeds the M4 systems inside its budget',
  LEVELS.every((l) => l.seed && l.seed.nectar > l.par && l.seed.nectar < l.budget &&
    l.seed.season > l.par && l.seed.season < l.budget && l.seed.seals >= 1));
check('composition escalates: late hives carry 3+ targets and decoys',
  LEVELS.slice(7).every((l) => targetCells(l).length >= 3 &&
    l.cells.some((c) => c.kind === 'decoy')));
check('six hex directions', DIRS.length === 6);
check('opposite directions pair up',
  DIRS.every((d, i) => DIRS[(i + 3) % 6].q === -d.q && DIRS[(i + 3) % 6].r === -d.r));

// Masks.
check('maskOf builds bits', maskOf([0, 3]) === 0b001001);
check('rotateMask steps clockwise', rotateMask(maskOf([0]), 1) === maskOf([1]));
check('rotateMask wraps', rotateMask(maskOf([5]), 1) === maskOf([0]));
check('rotateMask full turn is identity', rotateMask(maskOf([1, 4]), 6) === maskOf([1, 4]));
check('straight period is 3', maskPeriod(maskOf([0, 3])) === 3);
check('bend period is 6', maskPeriod(maskOf([3, 1])) === 6);
check('T tee period is 6', maskPeriod(maskOf([3, 0, 5])) === 6);
check('Y tee period is 2', maskPeriod(maskOf([1, 3, 5])) === 2);

// Level shape.
for (const level of LEVELS) {
  const rot = rotatableCells(level);
  check(`L${level.id}: rotatable cells <= 8 (exact solver)`, rot.length <= 8, rot.length);
  check(`L${level.id}: has entrance + targets`,
    level.cells.some((c) => c.kind === 'entrance') && targetCells(level).length >= 1);
  check(`L${level.id}: cell ids unique`,
    new Set(level.cells.map((c) => c.id)).size === level.cells.length);
  check(`L${level.id}: cell coords unique`,
    new Set(level.cells.map((c) => `${c.q},${c.r}`)).size === level.cells.length);
  check(`L${level.id}: budget is par + small slack`,
    level.budget > level.par && level.budget - level.par <= 4,
    `par ${level.par} budget ${level.budget}`);
  const st = createGame(level);
  check(`L${level.id}: starts unsolved, no target fed`,
    st.status === 'playing' && st.targets === 0 && !isSolved(level, st.rots));
  check(`L${level.id}: honey starts at the entrance`,
    st.connected.includes('entrance'));
}

// Solver-certified pars + route replay through public inputs.
for (const level of LEVELS) {
  const sol = solveLevel(level);
  check(`L${level.id}: solver finds a route`, !!sol);
  check(`L${level.id}: certified par matches level par`, sol.par === level.par,
    `solver ${sol.par} level ${level.par}`);
  check(`L${level.id}: route length equals par`, sol.route.length === sol.par);
  let st = createGame(level);
  for (const cellId of sol.route) {
    const r = applyAction(level, st, { type: 'rotate', cell: cellId });
    if (!r.ok) { check(`L${level.id}: route step ${cellId} accepted`, false, r.denial); break; }
    st = r.state;
  }
  check(`L${level.id}: solver route wins at par through public inputs`,
    st.status === 'won' && st.turns === level.par, `${st.status} turns ${st.turns}`);
  check(`L${level.id}: par win ranks S`, rankFor(level, st) === 'S');
  check(`L${level.id}: all targets fed on win`,
    st.targets === targetCells(level).length);
  check(`L${level.id}: win score beats base`, scoreFor(level, st) > 1000);
}

// Connectivity is mutual: a channel pointing at a closed edge flows nowhere.
{
  const level = LEVELS[0];
  const st = createGame(level);
  const seen = connectedCells(level, st.rots);
  check('scrambled hive: honey does not reach the brood', !seen.has('brood'));
  check('targetsConnected agrees', targetsConnected(level, st.rots) === 0);
}

// Named denials: no turn cost, no state change, named reason.
{
  const level = LEVELS[0];
  const st = createGame(level);
  const cases = [
    [{ type: 'rotate', cell: 'nope' }, 'unknown-cell'],
    [{ type: 'rotate', cell: 'entrance' }, 'fixed-cell'],
    [{ type: 'rotate', cell: 'brood' }, 'fixed-cell'],
    [{ type: 'dance', cell: 'a' }, 'unknown-action'],
    [null, 'unknown-action'],
    [{ type: 'seal', cell: 'a' }, 'seal-unavailable'],
  ];
  for (const [action, code] of cases) {
    const r = applyAction(level, st, action);
    check(`denial ${code} named + free`,
      !r.ok && r.denial === code && r.state.turns === 0 && !!DENIALS[code],
      JSON.stringify(r));
  }
  const decoyLevel = LEVELS[2];
  const rd = applyAction(decoyLevel, createGame(decoyLevel),
    { type: 'rotate', cell: 'decoy-1' });
  check('denial fixed-cell on decoy frame', !rd.ok && rd.denial === 'fixed-cell');
  // After the round ends, everything is refused.
  const sol = solveLevel(level);
  let won = createGame(level);
  for (const id of sol.route) won = applyAction(level, won, { type: 'rotate', cell: id }).state;
  const after = applyAction(level, won, { type: 'rotate', cell: 'a' });
  check('denial hive-ended after win', !after.ok && after.denial === 'hive-ended');
}

// Budget fail + rank bands.
{
  const level = LEVELS[0];
  let st = createGame(level);
  const acts = allActions(level);
  let i = 0;
  while (st.status === 'playing') {
    st = applyAction(level, st, acts[i % acts.length]).state;
    i++;
  }
  check('spending the budget without feeding fails the round',
    st.status === 'failed' && st.failReason === 'budget-spent' && st.turns === level.budget);
  check('failed round has no rank', rankFor(level, st) === null);
  // A win two turns over par ranks A; at budget ranks B.
  const sol = solveLevel(level);
  let slow = createGame(level);
  slow = applyAction(level, slow, { type: 'rotate', cell: 'a' }).state;
  slow = applyAction(level, slow, { type: 'rotate', cell: 'a' }).state;
  slow = applyAction(level, slow, { type: 'rotate', cell: 'a' }).state; // straight: back to start
  for (const id of sol.route) slow = applyAction(level, slow, { type: 'rotate', cell: id }).state;
  check('win at par+3 (budget) ranks B',
    slow.status === 'won' && slow.turns === level.budget && rankFor(level, slow) === 'B',
    `${slow.status} ${slow.turns}`);
}

// Seeded depth systems (M4 binds them; rules unit-tested now).
{
  const base = LEVELS[0];
  // Nectar stock: rotations drink it dry.
  const nectarLevel = { ...base, systems: { nectar: 2 } };
  let st = createGame(nectarLevel);
  check('nectar stock seeded', st.nectar === 2);
  st = applyAction(nectarLevel, st, { type: 'rotate', cell: 'a' }).state;
  st = applyAction(nectarLevel, st, { type: 'rotate', cell: 'a' }).state;
  const dry = applyAction(nectarLevel, st, { type: 'rotate', cell: 'a' });
  check('nectar-dry denial when stock spent',
    !dry.ok && dry.denial === 'nectar-dry' && dry.state.turns === 2);
  check('no nectar system = no stock limit', createGame(base).nectar === null);

  // Wax seal: costs a turn, then the cell refuses rotation.
  const sealLevel = { ...base, systems: { seal: true } };
  let ss = createGame(sealLevel);
  const sealed = applyAction(sealLevel, ss, { type: 'seal', cell: 'a' });
  check('sealing costs a turn', sealed.ok && sealed.state.turns === 1);
  ss = sealed.state;
  const rot = applyAction(sealLevel, ss, { type: 'rotate', cell: 'a' });
  check('sealed-cell denial', !rot.ok && rot.denial === 'sealed-cell' && rot.state.turns === 1);
  const again = applyAction(sealLevel, ss, { type: 'seal', cell: 'a' });
  check('already-sealed denial', !again.ok && again.denial === 'already-sealed');
  const sealFixed = applyAction(sealLevel, ss, { type: 'seal', cell: 'entrance' });
  check('sealing a pinned frame denied', !sealFixed.ok && sealFixed.denial === 'fixed-cell');

  // Season deadline: solving after it still fails.
  const seasonLevel = { ...base, systems: { deadline: base.par - 1 } };
  const sol = solveLevel(base);
  let ds = createGame(seasonLevel);
  for (const id of sol.route) ds = applyAction(seasonLevel, ds, { type: 'rotate', cell: id }).state;
  check('season-turned when fed after the deadline',
    ds.status === 'failed' && ds.failReason === 'season-turned', ds.status);
  const roomyLevel = { ...base, systems: { deadline: base.budget } };
  let rs = createGame(roomyLevel);
  for (const id of sol.route) rs = applyAction(roomyLevel, rs, { type: 'rotate', cell: id }).state;
  check('feeding before the deadline wins', rs.status === 'won');

  // Wasp hole: honey channelled in leaks the round away.
  const waspLevel = {
    ...base,
    systems: { wasp: true },
    cells: base.cells.map((c) => c.id === 'brood'
      ? { ...c, kind: 'wasp', label: 'Wasp hole' }
      : c),
  };
  let ws = createGame(waspLevel);
  check('no leak before honey arrives', !waspLeak(waspLevel, ws.rots));
  for (const id of sol.route) ws = applyAction(waspLevel, ws, { type: 'rotate', cell: id }).state;
  check('wasp-leak fails the round', ws.status === 'failed' && ws.failReason === 'wasp-leak');
  check('solver avoids wasp leaks', solveLevel(waspLevel) === null ||
    !waspLeak(waspLevel, Object.fromEntries(
      Object.entries(solveLevel(waspLevel).assignment))));
}

// Immutability: applyAction never mutates the input state.
{
  const level = LEVELS[0];
  const st = createGame(level);
  const snapshot = JSON.stringify(st);
  applyAction(level, st, { type: 'rotate', cell: 'a' });
  check('applyAction does not mutate input state', JSON.stringify(st) === snapshot);
}

// liveMask honours scramble + taps.
{
  const cell = LEVELS[0].cells.find((c) => c.id === 'a');
  const st = createGame(LEVELS[0]);
  check('liveMask applies scramble offset',
    liveMask(cell, st.rots) === rotateMask(maskOf(cell.mask), cell.rot));
}

console.log(`smoke: ${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);

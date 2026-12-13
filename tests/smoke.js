// The Beekeeper's Round v0.4.0 — smoke tests for the pure sim:
// masks, connectivity, solver-certified pars, named denials,
// scoring/ranks, and the M4 depth systems bound into hives
// (nectar stock, wax seals, season gusts + deadline, wasp holes)
// with ablation checks that each system changes optimal play.
// Run: node tests/smoke.js
import {
  VERSION, LEVELS, DIRS, maskOf, rotateMask, maskPeriod, liveMask,
  connectedCells, targetsConnected, isSolved, waspLeak, createGame,
  applyAction, allActions, scoreFor, rankFor, solveLevel,
  rotatableCells, targetCells, DENIALS, gustsOf, sealsStockOf,
} from '../physics.js';

let passed = 0; let failed = 0;
function check(name, cond, extra) {
  if (cond) { passed++; console.log('  PASS ' + name); }
  else { failed++; console.error('  FAIL ' + name + (extra !== undefined ? ' — ' + extra : '')); }
}

check('version is 0.4.0', VERSION === '0.4.0');
check('twelve hives at M2', LEVELS.length === 12);
check('par strictly rises from hive 3 (14..25, systems counted)',
  LEVELS.slice(2).every((l, i, a) => i === 0 || l.par > a[i - 1].par) &&
  LEVELS[2].par === 14 && LEVELS[11].par === 25,
  LEVELS.map((l) => l.par).join('/'));
check('teaching pair sits below the curve', LEVELS[0].par < LEVELS[1].par && LEVELS[1].par < LEVELS[2].par);
// M4 binds systems one at a time, then combined.
check('hives 1-3 are the core only (sealed pages)',
  LEVELS.slice(0, 3).every((l) => !l.systems));
check('hive 4 binds nectar alone',
  typeof LEVELS[3].systems.nectar === 'number' && !LEVELS[3].systems.seals &&
  !LEVELS[3].systems.deadline && gustsOf(LEVELS[3]).length === 0);
check('hive 5 binds wax seal + gust alone',
  LEVELS[4].systems.seals >= 1 && gustsOf(LEVELS[4]).length === 1 &&
  LEVELS[4].systems.nectar === undefined && !LEVELS[4].systems.deadline);
check('hive 6 adds the season deadline',
  typeof LEVELS[5].systems.deadline === 'number' &&
  LEVELS[5].systems.deadline < LEVELS[5].budget && !LEVELS[5].systems.wasp);
check('hives 7-12 carry wasp holes; 10-12 carry two gusts',
  LEVELS.slice(6).every((l) => l.systems.wasp &&
    l.cells.some((c) => c.kind === 'wasp')) &&
  LEVELS.slice(9).every((l) => gustsOf(l).length === 2));
check('gust cells can never be solved by the gust for free',
  LEVELS.every((l) => gustsOf(l).every((g) => {
    const cell = l.cells.find((c) => c.id === g.cell);
    const need = solveLevel(l).assignment[g.cell];
    return cell.rotatable && need >= 1 && need <= 3 &&
      maskPeriod(maskOf(cell.mask)) === 6 && g.turn < l.par;
  })));
check('nectar never below solver rotations, deadline never before par',
  LEVELS.every((l) => {
    const sol = solveLevel(l);
    return (l.systems?.nectar === undefined || l.systems.nectar >= sol.rotations) &&
      (l.systems?.deadline === undefined || l.systems.deadline >= l.par);
  }));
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
  check(`L${level.id}: actions length equals par`, sol.actions.length === sol.par);
  let st = createGame(level);
  for (const action of sol.actions) {
    const r = applyAction(level, st, action);
    if (!r.ok) { check(`L${level.id}: action ${action.type} ${action.cell} accepted`, false, r.denial); break; }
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

// M4 depth systems, bound into real hives.
{
  // Nectar: rotations drink it; sealing does not. Hive 9 stock is
  // exact, so the fix-the-gust route (2 extra rotations) starves
  // while the seal route wins — and without nectar it would win.
  const h9 = LEVELS[8];
  const sol9 = solveLevel(h9);
  check('hive 9 nectar is exact for the seal route',
    h9.systems.nectar === sol9.rotations);
  const fixActions = sol9.actions.filter((a) => a.type === 'rotate');
  // Fix route: same rotations plus two extra taps on the gust cell.
  const gustCell = gustsOf(h9)[0].cell;
  const fixRoute = [...fixActions,
    { type: 'rotate', cell: gustCell }, { type: 'rotate', cell: gustCell }];
  let fs = createGame(h9);
  for (const a of fixRoute) {
    const r = applyAction(h9, fs, a);
    if (!r.ok) break;
    fs = r.state;
  }
  check('ablation: fix route starves on exact nectar (seal is load-bearing)',
    fs.status !== 'won', `${fs.status} ${fs.failReason}`);
  const h9NoNectar = { ...h9, systems: { ...h9.systems, nectar: undefined } };
  let ns = createGame(h9NoNectar);
  for (const a of fixRoute) ns = applyAction(h9NoNectar, ns, a).state;
  check('ablation: same fix route wins with nectar removed',
    ns.status === 'won', `${ns.status} ${ns.turns}`);
  check('ablation: solver says hive 9 unwinnable with no seals + exact nectar',
    solveLevel({ ...h9, systems: { ...h9.systems, seals: 0 } }) === null);
  check('nectar-dry is a fail state, not a soft-lock',
    fs.status === 'failed' && fs.failReason === 'nectar-dry',
    `${fs.status} ${fs.failReason}`);

  // Wax seal stock: sealing costs a turn, no nectar, then refuses.
  const h5 = LEVELS[4];
  let ss = createGame(h5);
  check('seal stock dealt', ss.sealsLeft === h5.systems.seals);
  const sealed = applyAction(h5, ss, { type: 'seal', cell: 'c' });
  check('sealing costs a turn', sealed.ok && sealed.state.turns === 1 &&
    sealed.state.sealsLeft === h5.systems.seals - 1);
  ss = sealed.state;
  const rot = applyAction(h5, ss, { type: 'rotate', cell: 'c' });
  check('sealed-cell denial', !rot.ok && rot.denial === 'sealed-cell' && rot.state.turns === 1);
  const again = applyAction(h5, ss, { type: 'seal', cell: 'c' });
  check('already-sealed denial', !again.ok && again.denial === 'already-sealed');
  const sealFixed = applyAction(h5, ss, { type: 'seal', cell: 'entrance' });
  check('sealing a pinned frame denied', !sealFixed.ok && sealFixed.denial === 'fixed-cell');
  // Spend the whole stock, then one more.
  ss = applyAction(h5, ss, { type: 'seal', cell: 'a' }).state;
  const noSeals = applyAction(h5, ss, { type: 'seal', cell: 'b' });
  check('seal-unavailable when stock spent',
    !noSeals.ok && noSeals.denial === 'seal-unavailable');
  check('no seal system = no stock', createGame(LEVELS[0]).sealsLeft === null);
  check('sealsStockOf reads the level', sealsStockOf(h5) === h5.systems.seals);

  // Gust: knocks the named cell back two steps at its turn unless
  // sealed. Replay hive 5 two ways up to the gust turn.
  const gust5 = gustsOf(h5)[0];
  const sol5 = solveLevel(h5);
  let gs = createGame(h5);
  for (const a of sol5.actions.slice(0, gust5.turn)) gs = applyAction(h5, gs, a).state;
  check('gust blocked by wax on the solver route',
    gs.gustsFired.length === 1 && gs.rots[gust5.cell] === sol5.assignment[gust5.cell]);
  let us = createGame(h5);
  const unsealedActions = sol5.actions.filter((a) => a.type === 'rotate');
  for (const a of unsealedActions.slice(0, gust5.turn)) {
    us = applyAction(h5, us, a).state;
  }
  check('gust knocks unsealed cell back two steps',
    us.gustsFired.length === 1 &&
    us.rots[gust5.cell] === sol5.assignment[gust5.cell] - 2,
    `rots ${us.rots[gust5.cell]} want ${sol5.assignment[gust5.cell] - 2}`);

  // Season deadline: the last winning turn. A slow route that
  // wastes two seals wins hive 7 without the deadline and fails
  // season-turned with it (ablation).
  const h7 = LEVELS[6];
  const sol7 = solveLevel(h7);
  // Waste three turns before the final tap: a spare seal plus
  // spinning the threefold cell full circle (nectar covers it).
  const slowRoute = [
    ...sol7.actions.slice(0, -1),
    { type: 'seal', cell: 'g' },
    { type: 'rotate', cell: 'd' }, { type: 'rotate', cell: 'd' },
    sol7.actions[sol7.actions.length - 1],
  ];
  let ds = createGame(h7);
  for (const a of slowRoute) {
    const r = applyAction(h7, ds, a);
    if (!r.ok) break;
    ds = r.state;
  }
  check('ablation: slow route fails season-turned before budget',
    ds.status === 'failed' && ds.failReason === 'season-turned' &&
    ds.turns <= h7.budget, `${ds.status} ${ds.failReason} turn ${ds.turns}`);
  const h7NoSeason = { ...h7, systems: { ...h7.systems, deadline: undefined } };
  let ws2 = createGame(h7NoSeason);
  for (const a of slowRoute) ws2 = applyAction(h7NoSeason, ws2, a).state;
  check('ablation: same slow route wins with season removed',
    ws2.status === 'won', `${ws2.status} ${ws2.turns}`);

  // Wasp hole: order matters. Hive 9 naive cell-order play leaks;
  // the solver order does not (replayed above for every hive).
  const naive9 = [];
  for (const c of rotatableCells(h9)) {
    for (let k = 0; k < sol9.assignment[c.id]; k++) {
      naive9.push({ type: 'rotate', cell: c.id });
    }
    if (gustsOf(h9).some((g) => g.cell === c.id)) {
      naive9.push({ type: 'seal', cell: c.id });
    }
  }
  let ls = createGame(h9);
  for (const a of naive9) {
    const r = applyAction(h9, ls, a);
    if (!r.ok) break;
    ls = r.state;
    if (ls.status !== 'playing') break;
  }
  check('wasp hole punishes naive order on hive 9',
    ls.status === 'failed' && ls.failReason === 'wasp-leak',
    `${ls.status} ${ls.failReason} turn ${ls.turns}`);
  check('solver final state never leaks',
    LEVELS.every((l) => {
      const sol = solveLevel(l);
      const rots = {};
      for (const c of l.cells) rots[c.id] = sol.assignment[c.id] || 0;
      return !waspLeak(l, rots);
    }));

  // Sealing everything shut is a named fail, not a soft-lock.
  const h5b = { ...h5, systems: { seals: 8, gusts: [] } };
  let shut = createGame(h5b);
  for (const c of rotatableCells(h5b)) {
    shut = applyAction(h5b, shut, { type: 'seal', cell: c.id }).state;
  }
  check('sealed-shut fail when every cell is waxed wrong',
    shut.status === 'failed' && shut.failReason === 'sealed-shut',
    `${shut.status} ${shut.failReason}`);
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

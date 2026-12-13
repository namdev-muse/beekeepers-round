// The Beekeeper's Round v0.5.0 — bot harness. The solver route
// (rotations + wax seals, in a wasp-safe order) must clear every
// hive at exactly par through public inputs; random,
// always-same-cell, rotate-in-order, never-seal and no-input bots
// must fail. One-strategy play must never win (depth gate).
// Run: node tests/bot.js
import {
  LEVELS, createGame, applyAction, allActions, solveLevel,
  rotatableCells, mulberry32, gustsOf,
} from '../physics.js';

let passed = 0; let failed = 0;
function check(name, cond, extra) {
  if (cond) { passed++; console.log('  PASS ' + name); }
  else { failed++; console.error('  FAIL ' + name + (extra !== undefined ? ' — ' + extra : '')); }
}

for (const level of LEVELS) {
  const acts = allActions(level);

  // Solver bot: wins at exactly par.
  const sol = solveLevel(level);
  let st = createGame(level);
  for (const action of sol.actions) st = applyAction(level, st, action).state;
  check(`L${level.id}: solver bot wins at par ${level.par}`,
    st.status === 'won' && st.turns === level.par, `${st.status} ${st.turns}`);

  // Random-act bot: 0/500 seeded trials.
  let wins = 0;
  let fedTotal = 0;
  for (let trial = 0; trial < 500; trial++) {
    const rng = mulberry32(7919 * level.id + trial);
    let s = createGame(level);
    while (s.status === 'playing') {
      s = applyAction(level, s, acts[Math.floor(rng() * acts.length)]).state;
    }
    if (s.status === 'won') wins++;
    fedTotal += s.targets;
  }
  check(`L${level.id}: random bot wins 0/500`, wins === 0, `wins=${wins}`);
  console.log(`       (random bot fed ${(fedTotal / 500).toFixed(2)} targets avg — flailing gets nowhere)`);

  // Always-rotate-the-same-cell bot, every cell.
  let sameWins = 0;
  for (const act of acts) {
    let s = createGame(level);
    while (s.status === 'playing') s = applyAction(level, s, act).state;
    if (s.status === 'won') sameWins++;
  }
  check(`L${level.id}: always-same-cell bot fails (${acts.length} cells tried)`,
    sameWins === 0, `wins=${sameWins}`);

  // Rotate-in-order bot (and reverse order).
  for (const [label, order] of [['in-order', acts], ['reverse-order', [...acts].reverse()]]) {
    let s = createGame(level);
    let i = 0;
    while (s.status === 'playing') {
      s = applyAction(level, s, order[i % order.length]).state;
      i++;
    }
    check(`L${level.id}: rotate-${label} bot fails`, s.status === 'failed', s.status);
  }

  // Never-seal bot: solver rotations only, fixing gusts by hand.
  // On hives where nectar binds (8+) that must fail; early system
  // hives (5-7) forgive it by design (cheap-failure teaching).
  if (gustsOf(level).length) {
    let s2 = createGame(level);
    const fix = [...sol.actions.filter((a) => a.type === 'rotate')];
    for (const g of gustsOf(level)) {
      fix.push({ type: 'rotate', cell: g.cell }, { type: 'rotate', cell: g.cell });
    }
    for (const a of fix) {
      const r = applyAction(level, s2, a);
      if (!r.ok) break;
      s2 = r.state;
      if (s2.status !== 'playing') break;
    }
    if (level.id >= 8) {
      check(`L${level.id}: never-seal bot fails (nectar binds)`,
        s2.status !== 'won', `${s2.status} ${s2.failReason}`);
    } else {
      console.log(`       (L${level.id}: never-seal fix route ${s2.status} — teaching hive forgives)`);
    }
  }

  // No-input bot: the round never resolves itself.
  const idle = createGame(level);
  check(`L${level.id}: no-input bot never wins`,
    idle.status === 'playing' && idle.targets === 0);

  // Every rotatable cell matters: freezing any one at its scramble
  // (never tapping it) makes the hive unsolvable within budget —
  // checked by solving the reduced puzzle exactly.
  for (const frozen of rotatableCells(level)) {
    const reduced = {
      ...level,
      cells: level.cells.map((c) => c.id === frozen.id ? { ...c, rotatable: false } : c),
    };
    check(`L${level.id}: cell ${frozen.id} is load-bearing`,
      solveLevel(reduced) === null);
  }
}

console.log(`bot: ${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);

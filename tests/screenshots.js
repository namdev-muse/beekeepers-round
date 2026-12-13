// The Beekeeper's Round v0.5.0 — capture the README / scorecard
// evidence set into docs/screenshots/: menu, active play at three
// sizes, hive 2 tee split, hive 3 decoys, complete, game-over, and
// a rotate motion pair.
// Run: node tests/screenshots.js
import path from 'node:path';
import { launchGame, makeChecker, GAME_DIR } from './browser-harness.js';
import { LEVELS, solveLevel, gustsOf, rotatableCells } from '../physics.js';

const OUT = path.join(GAME_DIR, 'docs', 'screenshots');
const { check, summary } = makeChecker('screenshots');

// Human order for evidence shots: work cells 1-8 in order, sealing
// each gust cell as it is set, so honey is visibly flowing
// mid-frame (the solver's wasp-safe order connects only at the end).
function humanActions(level) {
  const sol = solveLevel(level);
  const acts = [];
  for (const c of rotatableCells(level)) {
    for (let k = 0; k < sol.assignment[c.id]; k++) {
      acts.push({ type: 'rotate', cell: c.id });
    }
    if (gustsOf(level).some((g) => g.cell === c.id)) {
      acts.push({ type: 'seal', cell: c.id });
    }
  }
  return acts;
}

async function snap(game, name) {
  const ok = await game.shot(path.join(OUT, name));
  check(`captured ${name}`, ok);
}

{
  const game = await launchGame({ width: 1280, height: 720 });
  const { page } = game;
  try {
    await game.goto();
    await page.waitForTimeout(1800);
    await snap(game, 'menu-1280x720.png');
    await page.click('#btn-play');
    await page.waitForTimeout(800);
    // Mid-frame state: replay the first half of the solver route so
    // honey is visibly flowing through part of the comb.
    const route = solveLevel(LEVELS[0]).route;
    const half = route.slice(0, Math.floor(route.length * 0.55));
    await page.evaluate((cells) => {
      for (const id of cells) window.__beekeepers.rotate(id);
    }, half);
    await page.waitForTimeout(1600);
    await snap(game, 'gameplay-1280x720.png');
    // Motion sequence (M3): anticipation/lift -> overshoot turn ->
    // honey wave arriving -> settled, bees gathering.
    await game.goto('?level=2&unlock=1');
    await page.waitForTimeout(700);
    const routeM = solveLevel(LEVELS[1]).route;
    await page.evaluate((cells) => {
      for (const id of cells) window.__beekeepers.rotate(id);
    }, routeM.slice(0, 8));
    await page.waitForTimeout(1500);
    await page.evaluate((id) => window.__beekeepers.rotate(id), routeM[8]);
    await page.waitForTimeout(70);
    await snap(game, 'motion-a-lift-1280x720.png');
    await page.waitForTimeout(130);
    await snap(game, 'motion-b-turn-1280x720.png');
    await page.waitForTimeout(260);
    await snap(game, 'motion-c-flow-1280x720.png');
    await page.waitForTimeout(700);
    await snap(game, 'motion-d-settle-1280x720.png');
    // Finish hive 1 for the complete screen.
    await game.goto('?level=1&unlock=1');
    await page.waitForTimeout(700);
    await page.evaluate((cells) => {
      for (const id of cells) window.__beekeepers.rotate(id);
    }, route);
    await page.waitForTimeout(2200);
    await snap(game, 'complete-1280x720.png');

    // Hive 2: tee split, one branch fed.
    await game.goto('?level=2&unlock=1');
    await page.waitForTimeout(700);
    const route2 = solveLevel(LEVELS[1]).route;
    await page.evaluate((cells) => {
      for (const id of cells) window.__beekeepers.rotate(id);
    }, route2.slice(0, 9));
    await page.waitForTimeout(1400);
    await snap(game, 'hive2-split-1280x720.png');

    // Hive 3: decoy frames, mid-route.
    await game.goto('?level=3&unlock=1');
    await page.waitForTimeout(700);
    const route3 = solveLevel(LEVELS[2]).route;
    await page.evaluate((cells) => {
      for (const id of cells) window.__beekeepers.rotate(id);
    }, route3.slice(0, 10));
    await page.waitForTimeout(1400);
    await snap(game, 'hive3-decoys-1280x720.png');

    // Hive 5: wax seal placed, gust marker over cell 3.
    await game.goto('?level=5&unlock=1');
    await page.waitForTimeout(700);
    const actions5 = humanActions(LEVELS[4]);
    await page.evaluate((acts) => {
      for (const a of acts) window.__beekeepers.act(a);
    }, actions5.slice(0, 11));
    await page.waitForTimeout(1400);
    await snap(game, 'hive5-seal-gust-1280x720.png');

    // Hive 7: wasp hole under cell 5, season sky warming.
    await game.goto('?level=7&unlock=1');
    await page.waitForTimeout(700);
    const actions7 = humanActions(LEVELS[6]);
    await page.evaluate((acts) => {
      for (const a of acts) window.__beekeepers.act(a);
    }, actions7.slice(0, 8));
    await page.waitForTimeout(1400);
    await snap(game, 'hive7-wasp-1280x720.png');

    // Hive 8: cross comb feeding three ways, mid-route.
    await game.goto('?level=8&unlock=1');
    await page.waitForTimeout(700);
    // Solver order here: human cell-order leaks into hive 8's wasp hole.
    const actions8 = solveLevel(LEVELS[7]).actions;
    await page.evaluate((acts) => {
      for (const a of acts) window.__beekeepers.act(a);
    }, actions8.slice(0, 15));
    await page.waitForTimeout(1400);
    await snap(game, 'hive8-cross-1280x720.png');

    // Hive 12: the full round, late-game state.
    await game.goto('?level=12&unlock=1');
    await page.waitForTimeout(700);
    const actions12 = humanActions(LEVELS[11]);
    await page.evaluate((acts) => {
      for (const a of acts) window.__beekeepers.act(a);
    }, actions12.slice(0, 12));
    await page.waitForTimeout(1400);
    await snap(game, 'hive12-round-1280x720.png');

    // Game over: spend the budget turning in order.
    await game.goto('?level=1&unlock=1');
    await page.waitForTimeout(700);
    await page.evaluate(() => {
      const cells = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
      let i = 0;
      while (window.__beekeepers.info().status === 'playing' && i < 40) {
        window.__beekeepers.rotate(cells[i % cells.length]);
        i++;
      }
    });
    await page.waitForTimeout(1600);
    await snap(game, 'gameover-1280x720.png');
    check('1280x720 set: zero errors', game.errors.length === 0, game.errors.join(' | '));
  } finally {
    await game.close();
  }
}

for (const [w, h, label] of [[2560, 1080, '2560x1080'], [1080, 2340, '1080x2340']]) {
  const game = await launchGame({ width: w, height: h });
  const { page } = game;
  try {
    if (label === '1080x2340') {
      await game.goto();
      await page.waitForTimeout(1600);
      await snap(game, 'menu-1080x2340.png');
    }
    await game.goto('?level=2&unlock=1');
    await page.waitForTimeout(900);
    const route2 = solveLevel(LEVELS[1]).route;
    await page.evaluate((cells) => {
      for (const id of cells) window.__beekeepers.rotate(id);
    }, route2.slice(0, 9));
    await page.waitForTimeout(1400);
    await snap(game, `gameplay-${label}.png`);
    check(`${label}: zero errors`, game.errors.length === 0, game.errors.join(' | '));
  } finally {
    await game.close();
  }
}
process.exit(summary() > 0 ? 1 : 0);

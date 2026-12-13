// The Beekeeper's Round v0.4.0 — tail check: deep links, portrait
// fit and HUD overflow at the size-sweep viewports, split out from
// render-check so it runs on its own.
// Run: node tests/tail-check.js
import path from 'node:path';
import os from 'node:os';
import { launchGame, makeChecker } from './browser-harness.js';

const SHOTS = path.join(os.tmpdir(), 'beekeepers-round-tail-check');
const { check, summary } = makeChecker('tail-check');

async function overflowReport(page) {
  return page.evaluate(() => {
    const bad = [];
    const vw = window.innerWidth; const vh = window.innerHeight;
    document.querySelectorAll(
      '#hud .hud-rail > *, #ledger, #controls-line, .panel, .hive-card').forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return;
      const style = getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') return;
      if (r.left < -2 || r.top < -2 || r.right > vw + 2 || r.bottom > vh + 2) {
        bad.push(`${el.id || el.className} [${Math.round(r.left)},${Math.round(r.top)}..${Math.round(r.right)},${Math.round(r.bottom)}] vs ${vw}x${vh}`);
      }
    });
    return bad;
  });
}

for (const [w, h, label] of [[1280, 720, '1280x720'], [2560, 1080, '2560x1080'], [1080, 2340, '1080x2340']]) {
  const game = await launchGame({ width: w, height: h });
  try {
    await game.goto('?level=2&unlock=1');
    const inf = await game.page.evaluate(() => window.__beekeepers.info());
    check(`${label}: deep link ?level=2 starts hive 2`,
      inf.levelId === 2 && inf.screen === 'playing');
    await game.page.evaluate(() => {
      window.__beekeepers.rotate('a');
      window.__beekeepers.rotate('b');
    });
    await game.page.waitForTimeout(800);
    const bad = await overflowReport(game.page);
    check(`${label}: no HUD/ledger overflow`, bad.length === 0, bad.join('; '));
    await game.shot(path.join(SHOTS, `gameplay-${label}.png`));
    check(`${label}: zero console/page errors`, game.errors.length === 0, game.errors.join(' | '));
  } finally {
    await game.close();
  }
}

// Hive 12 (cross + fork + decoys, four targets, widest board)
// fits landscape + portrait.
for (const [w, h, label] of [[1280, 720, '1280x720'], [1080, 2340, '1080x2340']]) {
  const game = await launchGame({ width: w, height: h });
  try {
    await game.goto('?level=12&unlock=1');
    const inf = await game.page.evaluate(() => window.__beekeepers.info());
    check(`${label}: deep link ?level=12 starts hive 12`,
      inf.levelId === 12 && inf.targetsTotal === 4);
    await game.page.waitForTimeout(600);
    const bad = await overflowReport(game.page);
    check(`${label}: hive 12 HUD/ledger no overflow`, bad.length === 0, bad.join('; '));
    await game.shot(path.join(SHOTS, `hive12-${label}.png`));
    check(`${label}: hive 12 zero errors`, game.errors.length === 0, game.errors.join(' | '));
  } finally {
    await game.close();
  }
}

// Menu at portrait + unlock deep link.
{
  const game = await launchGame({ width: 1080, height: 2340 });
  try {
    await game.goto('?unlock=1');
    const inf = await game.page.evaluate(() => window.__beekeepers.info());
    check('portrait menu: ?unlock=1 unlocks all hives', inf.unlocked === 12);
    const bad = await overflowReport(game.page);
    check('portrait menu: panel fits', bad.length === 0, bad.join('; '));
    await game.shot(path.join(SHOTS, 'menu-1080x2340.png'));
    check('portrait menu: zero errors', game.errors.length === 0, game.errors.join(' | '));
  } finally {
    await game.close();
  }
}
process.exit(summary() > 0 ? 1 : 0);

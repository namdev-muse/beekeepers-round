// The Beekeeper's Round v0.3.0 — headless render check: menu over
// the live apiary, screens, settings/accessibility toggles, a full
// solver playthrough of hive 1 through the public hooks at par,
// named denials, keyboard play, pause/restart, budget fail + retry,
// deep links, sealed ledger chips, zero console errors.
// Run: node tests/render-check.js
import { launchGame, makeChecker } from './browser-harness.js';
import { LEVELS, solveLevel } from '../physics.js';

const { check, summary } = makeChecker('render-check');
const game = await launchGame({ width: 1280, height: 720 });
const { page } = game;
const info = () => page.evaluate(() => window.__beekeepers.info());

try {
  await game.goto();
  let inf = await info();
  check('menu screen over live apiary', inf.screen === 'menu', JSON.stringify(inf));
  check('version is 0.3.0', inf.version === '0.3.0');
  const menuText = await page.locator('#screen-menu').innerText();
  check('menu title is The Beekeeper\'s Round',
    /Beekeeper/.test(menuText) && /Round/.test(menuText));
  check('no engine or version text on the menu', !/three\.js|0\.2\.0/i.test(menuText));
  check('12 hive cards', await page.locator('.hive-card').count() === 12);
  check('primary action is Begin the round',
    /Begin the round/.test(await page.locator('#btn-play').innerText()));
  check('menu fits 720p without scrolling',
    await page.evaluate(() => {
      const el = document.querySelector('.panel-menu');
      return el.scrollHeight <= el.clientHeight + 2 &&
        el.getBoundingClientRect().bottom <= window.innerHeight;
    }));
  check('later hives sealed before unlock',
    await page.locator('.hive-card:disabled').count() === 11);

  // How / settings screens + accessibility toggles.
  await page.click('#btn-how');
  await page.waitForTimeout(350);
  check('how-to overlay opens', await page.locator('#screen-how.open').count() === 1);
  const howText = await page.locator('#screen-how').innerText();
  check('how-to teaches turn/flow/win + sealed pages',
    /Turn/.test(howText) && /hive entrance/.test(howText) &&
    /brood and flower/.test(howText) && /nectar/.test(howText) &&
    /wax seals/.test(howText));
  await page.click('#btn-how-back');
  await page.waitForTimeout(300);
  await page.click('#btn-settings');
  await page.waitForTimeout(350);
  check('settings overlay opens', await page.locator('#screen-settings.open').count() === 1);
  await page.check('#set-text');
  await page.check('#set-contrast');
  check('large-text + contrast toggles apply',
    await page.evaluate(() =>
      document.body.classList.contains('large-text') &&
      document.body.classList.contains('contrast')));
  await page.uncheck('#set-text');
  await page.uncheck('#set-contrast');
  check('shake/flash/music/sfx toggles present and on',
    await page.evaluate(() =>
      ['set-shake', 'set-flash', 'set-music', 'set-sfx']
        .every((id) => document.getElementById(id).checked)));
  check('volume slider present',
    await page.evaluate(() => !!document.getElementById('set-volume')));
  await page.click('#btn-settings-back');
  await page.waitForTimeout(300);

  // Start hive 1.
  await page.click('#btn-play');
  await page.waitForTimeout(700);
  inf = await info();
  check('play starts hive 1', inf.screen === 'playing' && inf.levelId === 1 && inf.turn === 0,
    JSON.stringify(inf));
  check('HUD + ledger visible',
    await page.evaluate(() =>
      !document.getElementById('hud').classList.contains('hidden') &&
      !document.getElementById('ledger').classList.contains('hidden')));
  const ledgerText = await page.locator('#ledger').innerText();
  check('ledger names the brood cell as thirsty',
    /Brood cell/.test(ledgerText) && /thirsty/.test(ledgerText));
  check('sealed depth chips shown as ? pages',
    /\? Nectar/.test(ledgerText) && /\? Wax seal/.test(ledgerText) &&
    /\? Season/.test(ledgerText));
  await page.click('#chip-nectar');
  await page.waitForTimeout(250);
  check('sealed chip explains itself by toast',
    /sealed page/i.test(await page.locator('#toast-text').innerText()));

  // Named denial through the public hook: pinned entrance.
  const denial = await page.evaluate(() => window.__beekeepers.rotate('entrance'));
  inf = await info();
  check('rotating pinned entrance denied by name, no turn spent',
    denial.ok === false && denial.denial === 'fixed-cell' && inf.turn === 0,
    JSON.stringify(denial));
  check('denial feedback counted', inf.feedback.denials >= 1);

  // Keyboard play: number key rotates, arrows choose, Enter rotates.
  await page.keyboard.press('1');
  await page.waitForTimeout(250);
  inf = await info();
  check('key 1 rotates first cell, one turn', inf.turn === 1, JSON.stringify(inf));
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(250);
  inf = await info();
  check('arrows + Enter rotates chosen cell', inf.turn === 2 && inf.selected === 'b',
    JSON.stringify(inf));

  // Rapid number keys land on exactly the cells named, in order,
  // even while earlier turns are still animating (M3 queue).
  const beforeRapid = await info();
  await page.keyboard.press('3');
  await page.keyboard.press('1');
  await page.keyboard.press('3');
  // Headless frame clamping slows tween time; wait for the queue
  // to drain rather than assuming real-time animation.
  for (let i = 0; i < 25 && (await info()).queuedTurns > 0; i++) {
    await page.waitForTimeout(200);
  }
  inf = await info();
  check('rapid keys 3-1-3 turn exactly c,a,c',
    inf.turn === beforeRapid.turn + 3 &&
    inf.rots.c === (beforeRapid.rots.c || 0) + 2 &&
    inf.rots.a === (beforeRapid.rots.a || 0) + 1 &&
    inf.queuedTurns === 0,
    JSON.stringify(inf.rots));

  // Restart is instant and clean.
  await page.keyboard.press('r');
  await page.waitForTimeout(400);
  inf = await info();
  check('R restarts the frame fresh', inf.turn === 0 && inf.status === 'playing');

  // Pause / resume.
  await page.keyboard.press('p');
  await page.waitForTimeout(300);
  check('P pauses', (await info()).screen === 'paused' &&
    await page.locator('#screen-pause.open').count() === 1);
  await page.click('#btn-resume');
  await page.waitForTimeout(300);
  check('resume returns to play', (await info()).screen === 'playing');

  // Mute toggle.
  await page.keyboard.press('m');
  await page.waitForTimeout(200);
  check('M mutes', (await info()).settings.muted === true);
  await page.keyboard.press('m');
  await page.waitForTimeout(200);
  check('M unmutes', (await info()).settings.muted === false);

  // Full solver playthrough of hive 1 at par via public hooks.
  const route = solveLevel(LEVELS[0]).route;
  await page.evaluate((cells) => {
    for (const id of cells) window.__beekeepers.rotate(id);
  }, route);
  await page.waitForTimeout(1400);
  inf = await info();
  check('solver route wins hive 1 at par in browser',
    inf.status === 'won' && inf.turn === inf.par && inf.targets === inf.targetsTotal,
    JSON.stringify(inf));
  check('complete overlay shows rank S',
    await page.locator('#screen-complete.open').count() === 1 &&
    (await page.locator('#complete-rank').innerText()) === 'S');
  check('win unlocks hive 2', inf.unlocked >= 2);
  check('connect + win feedback counted',
    inf.feedback.connects >= 1 && inf.feedback.wins >= 1);
  check('bees gather at the fed cell', inf.beesGathered >= 3,
    `beesGathered=${inf.beesGathered}`);

  // Next frame button starts hive 2.
  await page.click('#btn-next');
  await page.waitForTimeout(600);
  inf = await info();
  check('next frame starts hive 2', inf.levelId === 2 && inf.screen === 'playing');

  // Budget fail: rotate in order until the round is spent.
  await page.evaluate(() => {
    const cells = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
    let i = 0;
    while (window.__beekeepers.info().status === 'playing' && i < 40) {
      window.__beekeepers.rotate(cells[i % cells.length]);
      i++;
    }
  });
  await page.waitForTimeout(1200);
  inf = await info();
  check('spending the budget fails the round',
    inf.status === 'failed' && inf.failReason === 'budget-spent', JSON.stringify(inf));
  check('game-over overlay opens',
    await page.locator('#screen-gameover.open').count() === 1);
  await page.click('#btn-retry');
  await page.waitForTimeout(500);
  inf = await info();
  check('retry restarts hive 2 fresh',
    inf.levelId === 2 && inf.turn === 0 && inf.screen === 'playing');

  // Deep links.
  await game.goto('?level=3&unlock=1');
  inf = await info();
  check('deep link ?level=3 starts hive 3, unlock=1 opens all',
    inf.levelId === 3 && inf.screen === 'playing' && inf.unlocked === 12,
    JSON.stringify(inf));

  // Final frame: exactly one way back to the round list (M2 blemish).
  await game.goto('?level=12&unlock=1');
  await page.waitForTimeout(600);
  const route12 = solveLevel(LEVELS[11]).route;
  await page.evaluate((cells) => {
    for (const id of cells) window.__beekeepers.rotate(id);
  }, route12);
  await page.waitForTimeout(1800);
  inf = await info();
  check('hive 12 solver route wins at par', inf.status === 'won' && inf.turn === inf.par,
    JSON.stringify(inf));
  check('final complete screen has one back button, no duplicate',
    await page.evaluate(() => {
      const btns = [...document.querySelectorAll('#screen-complete .btn')]
        .filter((b) => b.offsetParent !== null &&
          /Back to the round list/.test(b.textContent));
      return btns.length === 1;
    }));

  check('zero console/page errors', game.errors.length === 0, game.errors.join(' | '));
} finally {
  await game.close();
}
process.exit(summary() > 0 ? 1 : 0);

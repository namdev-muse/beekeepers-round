# Devlog — The Beekeeper's Round

## v0.2.0 — M2 level craft (2026-12-13)

Twelve hives on the round. The M1 pars (16 / 18 / 18) pretended at
a curve that was not there, so M2 re-tuned honestly: teaching pair
10 / 12, then solver par rises strictly 14 → 23 from hive 3 to
hive 12, budgets par + 3 throughout. Composition escalates with
the numbers — tee forks (hive 2), decoy frames (3), an S-bend
back on itself (4), two forks feeding three cells (5), a stair
that returns over its own path (6), a long frame (7), a four-arm
cross comb feeding three ways (8), a threefold Y cell that opens
every other edge (9), a decoy apiary (10), cross + fork knot
(11), and the Keeper's Round itself: cross, fork, four decoys,
four cells to feed (12). Every hive: exact-solver par, every
rotatable cell load-bearing, random bot 0/500, one-strategy bots
fail — all asserted in `tests/bot.js`. Scrambles stay deliberately
unbalanced. Each frame now carries seeded M4 figures (nectar
stock, wax seals, season turn — all inside the budget, so they
will bite when they bind), readable on the ledger's sealed-page
chips. Menu hive cards became a compact two-column stack of hive
boxes so all twelve frames sit on the round list.

## v0.1.0 — M1 core (2026-12-13, local build)

First frame of the round. Game #43, the first 3D game of the next
loop, chained from the Madder & Indigo finale. Built locally by the
finale chain step; repository creation, browser upload, GitHub
Pages and the first live FUN playtest belong to the first milestone
run — no live claim is made here.

What shipped in the tree:

- **Core verb:** tap a hexagonal comb cell to turn it 60° clockwise
  (1 turn). Honey floods from the hive entrance across mutually
  open channels; feed every brood/flower cell within the turn
  budget. Glowing channels show where honey is, never where it
  should go (no oracle).
- **Three hives, teach by doing:** First Frame (straight + bend),
  The Split Comb (tee fork to two brood cells), Decoy Frames
  (larger comb, pinned decoys). Eight rotatable cells each so the
  exact solver stays fast; pars 16 / 18 / 18, budgets par + 3,
  solver-certified in tests. Scrambles are deliberately unbalanced
  (some cells need four taps) so a random bot's balanced tap counts
  cannot flail into the unique solution — asserted 0/500 per hive,
  alongside always-same-cell, rotate-in-order and no-input bots.
  Every rotatable cell is load-bearing (freezing any one makes the
  hive unsolvable — checked exactly).
- **Named denials:** pinned frame, unknown cell, round over —
  refused by name, no turn spent, denial buzz + small shake.
- **Depth systems seeded** (defined + unit-tested in `physics.js`,
  locked in the UI as "?" ledger chips, M4 binds them): nectar
  stock, wax seals, season deadline + wasp-hole leak.
- **Presentation:** sunlit apiary over a live animated menu —
  stacked hive boxes, clover meadow, trees, drifting clouds,
  fourteen bees with fluttering wings; the comb board hangs in a
  timber hive frame on easel legs. ACES tone mapping, soft shadows,
  procedural wax/timber/meadow canvas textures. Custom UI kit:
  ledger-sheet panels, wax-seal primary button, stencilled hive
  labels, comb-cell chips, hive-box level cards. Juice: cell turn
  tween with pop, honey glow pulse, pollen bursts, fed-cell pops,
  trauma shake on denial, generative Web Audio (wooden tap, hum
  lift per fed cell, denial buzz, win chime, plucked music).
  Accessibility toggles: volume/shake/flash/music/sfx/large
  text/high contrast.

Known gaps (honest): not yet live, no real-browser FUN playtest yet
(that gate belongs to the first milestone run), only 3 of the
planned 12 hives, depth systems not yet bound into hives, PEAK
scorecard pass is M5.

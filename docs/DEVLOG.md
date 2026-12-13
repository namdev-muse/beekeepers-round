# Devlog — The Beekeeper's Round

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

# Devlog — The Beekeeper's Round

## v1.0.0 — M6 release gate (2026-12-14)

Release only: no gameplay, feel or UI changes from the playtested
v0.5.0 build. The M5 visual scorecard met the PEAK bar (2.6
average, no category below 2; hero, world and UI at 3, lighting
the honest 2), so the gate opens on the final live playthrough.
Twelve hives, pars 10/12 then strictly 14 to 25, nectar stock,
wax seals against the season gust, the turning-season deadline
and wasp holes all bound and interacting. Morning in the apiary,
and the round is complete.

## v0.5.0 — M5 PEAK graphics + menu max-out (2026-12-14)

The display pass, judged first. The flat clear-colour sky is now a
gradient dome (zenith to meadow haze) with the sun herself in it,
both warmed and lowered by the turning season; layered hills, a
split-rail fence, a stone path and big foreground clover give the
shot a back, middle and front. Trees are flat-shaded in three
greens with branches and blossom; hive boxes gained roof ridges,
landing boards, handholds and a stencilled comb mark; swallows
stitch the sky and pollen motes drift between keeper and comb.
The frame itself: the wax-wallpaper backboard became a painted
sage board with a faint comb watermark and stitched border, so
cells read against it; inner trim, brass corner brackets, hanging
chains and a stencilled HIVE N name plate make it joined
joinery. Every channel now runs in a carved dark groove with
rounded end caps and a hub ring, wet honey is glossier, and each
rotatable cell carries its own deterministic wax tint and rim.
The menu is a showpiece ledger sheet with wax-seal corners, a
gradient title, the keeper's tally (frames fed, best ranks) and a
preview of the three systems that bind later; hive cards wear a
terracotta roofline and a wax rank badge. The M4 toast now sits
clear of the controls line. No gameplay, par or sim changes —
visual scorecard in the milestone log.

## v0.4.0 — M4 depth systems bind (2026-12-13)

The sealed pages open, one system at a time, then combined under
pressure. Hive 4 binds **nectar stock**: every rotation drinks
one, sealing drinks none, and running dry is a named fail rather
than a soft-lock. Hive 5 binds **wax seals + the season gust**: at
a named turn a gust knocks a named cell back two steps
widdershins — seal it first (seal chip then tap, S, or right-click)
for one turn and no nectar, or fix it for two turns and two
nectar. Gust cells are chosen so the gust can never solve a cell
for free. Hive 6 adds the **season deadline**, the last winning
turn, with the sun visibly dropping and the sky warming as it
nears. Hive 7 adds **wasp holes**: honey channelled in leaks the
round, so the order cells are turned in becomes a decision —
wasp placements were searched so a leak is genuinely reachable in
normal play yet a safe order always exists. Hives 8-12 combine
everything with tightening stock: exact nectar on 9 and 12, two
gusts on 10-12, deadlines one turn past par. Par now counts every
forced turn (rotations + seals) and rises strictly 14 -> 25; the
exact solver certifies par and constructs a wasp-safe action
order that replays through the public inputs. Ablation evidence in
the test suite: the never-seal fix route starves on exact nectar
but wins with nectar removed, hive 9 is solver-unwinnable with no
seals, a slow route fails season-turned but wins without the
season, and naive cell-order play leaks into hive 9's wasp hole.
In the world: sealed cells wear a stamped wax cap, gust cells
carry a swirling leaf marker until the gust spends itself, the
wasp herself watches from her hole, ledger chips go live with a
nectar meter and an arming seal stamp, and conserving nectar or
wax pays in the score.

## v0.3.0 — M3 feel & juice (2026-12-13)

The comb now answers every tap in under a second, and says what
happened. Turns queue per cell and play as distinct 60-degree
tweens — lift toward the keeper, easeOutBack overshoot, settle
click — so rapid number keys can never blur into the wrong cell
(the M1 blemish, asserted in render-check: keys 3-1-3 turn
exactly c,a,c). Each rotatable cell wears a stamped brass badge
with its number key, taps land on fat non-rotating hit proxies,
and the cell under the cursor lifts inside a sage ring before
you commit. Honey no longer flips the whole route at once: it
lights cell-by-cell along its actual path, staggered by BFS
distance from the entrance, with a droplet burst and an amber
ring where a target starts drinking; break a fed route and the
honey retreats instantly with a named "thirsty again" pop and a
falling tone. Bees gather and orbit fed cells, scatter when the
round is spent while the honey drains back out of the comb.
Denied work wiggles the pinned cell and shakes the ledger.
Audio identity: every numbered cell knocks at its own pentatonic
pitch, an ambient bee hum lifts in pitch and swell as cells
drink, low-daylight warnings tick at three turns left, buttons
tick on hover. HUD numbers pulse on change, the rank badge
stamps in, the score counts up, and the final frame's complete
screen no longer shows two identical back buttons (M2 blemish).
Motion-sequence evidence (lift -> turn -> flow -> settle) lives
in docs/screenshots/motion-*.png.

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

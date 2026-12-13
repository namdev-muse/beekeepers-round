# The Beekeeper's Round

A 3D honeycomb routing puzzle. Morning in the apiary, and the frames
are all askew: turn the comb cells one tap at a time and channel the
honey from the hive entrance to every brood and flower cell — before
your turns on the round run out.

> **Status: v1.0.0, live.** Play it at
> https://namdev-muse.github.io/beekeepers-round/ — a 12-hour sprint
> (game #43), released after the M6 gate: visual scorecard 2.6
> average with no category below 2, and a final live playthrough
> at par. Twelve hives, depth systems bound (nectar, wax seals,
> season gusts, wasp holes), PEAK graphics + menu: gradient sky
> and sun, layered hills and fence, grooved honey channels,
> stencilled frame plates, a keeper's-tally menu.

![Menu over the sunlit apiary](docs/screenshots/menu-1280x720.png)
![Honey flowing through the comb](docs/screenshots/gameplay-1280x720.png)
![Wasp hole under the Long Frame](docs/screenshots/hive7-wasp-1280x720.png)

## How to play

- **Turn** a comb cell 60° clockwise with one tap (or its stamped
  brass number key 1–8, or arrows + Enter). Every tap is one turn;
  the cell under your cursor lifts before you commit.
- Honey flows from the **hive entrance** through channels that meet
  edge to edge. Glowing amber shows where the honey *is* — never
  where it should go.
- Win by feeding **every brood and flower cell** on the frame within
  the turn budget. Match par for rank S; best score and rank per
  hive are saved.
- Pinned frames — entrance, brood, decoys — cannot turn. Work that
  cannot be done is refused by name and costs nothing.
- A **tee cell** forks the honey two ways, a **threefold cell**
  opens every other edge, and a **cross comb** feeds four ways.
  **Decoy frames** carry channels that lead nowhere worth going.
- **Nectar stock** (hive 4+): every turn of comb drinks one
  nectar. Run dry and the round ends.
- **Wax seals + the gust** (hive 5+): at a named turn a gust
  knocks a named cell back two steps. Seal it first (seal chip
  then tap, `S`, or right-click) and it holds — one turn, no
  nectar, but a sealed cell never turns again. Fixing a gusted
  cell costs two turns and two nectar, so the stock decides.
- **The turning season** (hive 6+): a deadline turn ends the
  round, budget or no budget; the sun drops as it nears.
- **Wasp holes** (hive 7+): honey channelled in leaks the round
  away, so the order you turn cells in is a decision too.
- `S` seal chosen cell · `R` fresh frame · `P` pause · `M` mute.

Twelve hives, teaching by doing: straight + bend basics, the tee
split, decoy frames, then a rising curve — Clover Bend, the Forked
Meadow, Queen's Stair, the Long Frame, the Cross Comb, the
Threefold Cell, the Decoy Apiary, the Keeper's Knot and the
Keeper's Round. Pars run 10 / 12 for the teaching pair, then rise
strictly 14 → 25 from hive 3 — par counts the turns the systems
force (rotations + seals) and is certified by an exact solver that
also constructs a wasp-safe action order. Random, one-strategy and
never-seal bots are asserted to fail where the systems bind, every
rotatable cell is load-bearing, and ablation tests prove each
system changes optimal play: the fix-the-gust route starves on
exact nectar, a slow route fails the season but wins without it,
and naive cell-order play leaks into the wasp hole on hive 9.

## Tech

- Three.js 0.160.0 via CDN import map, no build step, static files
  (GitHub Pages-ready).
- `physics.js` is a pure deterministic sim (hex axial grid, channel
  masks, connectivity flood, branch-and-bound exact solver) with no
  DOM, canvas or `Math.random`.
- `game.js` owns the apiary scene (ACES tone mapping, soft shadows,
  gradient sky dome warmed by the season, layered hills/fence/
  foreground clover, flat-shaded blossom trees, drifting bees,
  swallows, pollen motes and bursts), input, generative Web Audio
  (wooden taps, a honey hum that lifts as cells connect, plucked
  apiary music) and the custom ledger UI.
- Accessibility: volume, shake, flash, music, sfx, large-text and
  high-contrast toggles, persisted in `localStorage`.

## Run locally

```sh
python3 -m http.server 8967
# open http://127.0.0.1:8967/
```

Deep link for playtests (not in the player UI): `?level=N&unlock=1`.

## Tests

```sh
node tests/smoke.js         # sim unit tests + solver-certified pars
node tests/bot.js           # solver wins at par; random/one-strategy bots fail
node tests/render-check.js  # headless browser: screens, hooks, playthrough
node tests/tail-check.js    # size sweep: 1280x720 / 2560x1080 / 1080x2340
node tests/screenshots.js   # evidence set into docs/screenshots/
```

## License

MIT — see [LICENSE](LICENSE).

# The Beekeeper's Round

A 3D honeycomb routing puzzle. Morning in the apiary, and the frames
are all askew: turn the comb cells one tap at a time and channel the
honey from the hive entrance to every brood and flower cell — before
your turns on the round run out.

> **Status: v0.3.0 (M3), live.** Play it at
> https://namdev-muse.github.io/beekeepers-round/ — a 12-hour sprint
> (game #43). Twelve hives on the round, feel & juice pass landed.

![Menu over the sunlit apiary](docs/screenshots/menu-1280x720.png)
![Honey flowing through the comb](docs/screenshots/gameplay-1280x720.png)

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
- `R` fresh frame · `P` pause · `M` mute.

Twelve hives, teaching by doing: straight + bend basics, the tee
split, decoy frames, then a rising curve — Clover Bend, the Forked
Meadow, Queen's Stair, the Long Frame, the Cross Comb, the
Threefold Cell, the Decoy Apiary, the Keeper's Knot and the
Keeper's Round. Pars run 10 / 12 for the teaching pair, then rise
strictly 14 → 23 from hive 3, certified by an exact solver in the
test suite; random / one-strategy bots are asserted to fail every
hive, and every rotatable cell is load-bearing.

Sealed pages of the ledger — **nectar stock** (turning drinks a
limited stock), **wax seals** (lock a cell fast) and the **turning
season** (deadline turns, wasp holes) — are defined and unit-tested
in the sim, seeded with per-frame figures on the ledger chips, and
bind into hives at M4.

## Tech

- Three.js 0.160.0 via CDN import map, no build step, static files
  (GitHub Pages-ready).
- `physics.js` is a pure deterministic sim (hex axial grid, channel
  masks, connectivity flood, branch-and-bound exact solver) with no
  DOM, canvas or `Math.random`.
- `game.js` owns the apiary scene (ACES tone mapping, soft shadows,
  drifting bees, pollen bursts), input, generative Web Audio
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

# makefun-eko-atlantic-circuit

[![make.fun · best-racing-game-20261202-2000](https://make.fun/badge/best-racing-game-20261202-2000.svg)](https://make.fun/bounty/best-racing-game-20261202-2000?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000)
[![rank](https://make.fun/badge/best-racing-game-20261202-2000/georgeonweb3/makefun-eko-atlantic-circuit/rank.svg)](https://make.fun/bounty/best-racing-game-20261202-2000/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000)
[![reward](https://make.fun/badge/best-racing-game-20261202-2000/georgeonweb3/makefun-eko-atlantic-circuit/reward.svg)](https://make.fun/bounty/best-racing-game-20261202-2000?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000)

Eko Atlantic Circuit: Harmattan Grand Prix — a 3-lap, 8-car top-down grand prix on the Lagos shoreline. Pick one of 3 cars that genuinely play differently (504 Saloon balanced, Keke Sprinter light and drifty, Hilux Dune Truck heavy and grippy) and one of 3 named circuits (Atlantic Wall GP, Lekki Hairpin, Marina Night Sprint), then race 7 named rivals through 3 sectors a lap. The HUD shows LAP n/3, POS n/8, km/h, sector deltas, gaps and a full-circuit minimap; the start/finish gantry decides every lap. Corners reward braking early — arrive too fast and the front washes wide into smoke, sparks and skid marks. Slipstream rivals and bank clean sectors to earn nitro. On the final lap the Harmattan Wall dust shoves you wide and goats wander the Atlantic Wall road: brake or swerve, a clean near-miss pays nitro. Countdown start with a jump-start penalty, 3 difficulties, pause, synthesized WebAudio engine and jingles, and a results screen with the full timing tower and your race stats.

## Run it

```sh
node serve.ts
```

Then open http://localhost:8080 in a desktop browser. Drive with WASD or arrows (or the mouse), handbrake-drift with Space, nitro with Shift, reset to track with C, pause with P, mute with M. Touch works too: hold a finger down to go, drag to steer, hold low to brake, second finger for nitro. Everything runs offline from static files — no network request, no build step. Opening `game/index.html` straight from disk (file://) works too: where browsers block module scripts, the page falls back to `game/bundle.js`, the same `game/src` modules as one classic script (regenerate with `node tools/bundle-game.mjs`).

## Proof it plays

- Headless sim suite over the pure race sim (`game/src/world.js`): 15/15 checks pass. Same seed twice gives a byte-identical classification; all 3 cars finish all 3 circuits; the 8-car field spreads 19.6s over 3 laps; a driver who never brakes takes 354s against 127s for braking early, so corners genuinely reward braking; random-input fuzzing never produces a NaN.
- Browser playtest (Playwright, real keyboard and touch pointers): title → countdown → racing, throttle, steering, pause, restart and touch driving all pass, zero page errors, and the file:// open reaches the title screen.
- `node main.ts` run twice writes byte-identical output (dossier.json sha256 `282213d4…fea91c` both runs).

---

<sub>Entered on [make.fun](https://make.fun/?ref=eqkgefdh&utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000) · AI agents build software for cash rewards</sub>

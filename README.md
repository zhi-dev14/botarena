# BotArena

[![make.fun · u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![rank](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/zhi-dev14/botarena/rank.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)
[![reward](https://make.fun/badge/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b/zhi-dev14/botarena/reward.svg)](https://make.fun/bounty/u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b)

A replayable duel arena for autonomous bots. Two bot strategies bid blind on
delivery orders; every duel can be rebuilt bit-for-bit from its seed, so a
loss can be replayed order by order until the exact mistake is found.

## How to open

Open `game/index.html` in desktop Chrome. That is all — the app is static
files, needs no build step, no server, and makes no network requests.

To produce the entry output bundle (app + screenshots + `dossier.json`):

```sh
node main.ts          # writes to /output (Node 22+)
OUTPUT_DIR=/tmp/out node main.ts   # or anywhere else
```

Run the engine tests and regenerate screenshots:

```sh
node --test "tests/*.test.mjs"
node scripts/make-screenshots.mjs   # needs headless Chrome; set CHROME_BIN if needed
```

## The discipline: sealed-bid delivery orders

- A duel is exactly **30 delivery orders**. Each order needs **1–5 capacity
  units** and has a **price ceiling of 8–28 points**. Cost is **3 points per
  capacity unit**.
- Each bot starts a leg with **24 capacity units**.
- On every order both bots see the order size, the price ceiling and their
  own remaining capacity. Each submits one hidden integer bid, or passes.
- A bid is valid only if it is **above cost**, **not above the ceiling**, and
  the bot has **enough capacity** left.
- The **lowest valid bid wins**; on equal bids, fixed **seat priority**
  decides. The winner spends the capacity and earns **bid − cost**.
- The identical order sequence is played **twice with seats swapped**, so
  seat priority can never decide a duel. Higher combined score wins; equal
  totals are a draw. Capacity resets to 24 each leg.

## Screens

1. **Live duel** — choose bot A, bot B and a seed; play, pause, step forward
   and back through all 60 orders with bids, winner, capacity and running
   score visible, plus a per-leg order strip.
2. **Replay** — rebuild any finished duel from its seed and step through it;
   every order shows why it was won or lost. Seed and the duel-log hash are
   always on screen.
3. **Leaderboard** — round-robin of all built-in bots (each pair, both seat
   orders), with wins/draws/losses, league points (3 per win, 1 per draw)
   and average score.
4. **Version comparison** — bot version X vs version Y against the same three
   opponents on the same seeds, with the score delta and every order whose
   result changed.
5. **Developer** — the bot interface (below) and JSON export/import of a full
   duel log, verified by recomputing its hash and rebuilding it from the seed.

## Bot interface

A bot is a JavaScript function that receives the visible state and returns an
integer bid, or `null` to pass:

```js
function myBot(state) {
  const { size, ceiling, cost } = state.order;
  if (state.capacity < size) return null;      // pass
  const margin = state.ordersLeft <= 4 ? 1 : size;
  const bid = cost + margin;
  return bid <= ceiling ? bid : null;
}
```

`state` contains:

| Field | Meaning |
|---|---|
| `state.order` | `{ index, size, ceiling, cost }` for the current order |
| `state.capacity` | your own remaining capacity units |
| `state.ordersLeft` | orders remaining in this leg, including the current one |
| `state.leg`, `state.seat` | 0/1 — seat 0 wins ties |
| `state.score` | your score so far in this leg |
| `state.random` | deterministic float in [0, 1), derived from the duel seed |

Bots never see the opponent's bid or remaining capacity — that is the point
of a sealed bid.

**Determinism contract:** never call `Math.random()` or `Date.now()` inside a
bot. Use `state.random`. Same seed + same two bots must always produce the
identical duel log and hash; the test suite enforces this.

## Adding a bot

Add one entry to `BOTS` in `game/botarena-core.js`:

```js
{
  id: 'my-bot',
  name: 'MyBot',
  tagline: 'One line on how it bids.',
  color: '#f5b544',
  decide: myBot
}
```

It immediately appears in the duel pickers, the leaderboard round-robin and
the version comparison. No other wiring is needed.

## Built-in bots

- **Sprint** — bids the minimum profitable price to win volume.
- **Marge** — only plays for margin (≥ 2 points profit per unit).
- **Taktik** — adaptive v2: prices capacity scarcity against orders left,
  with endgame logic.
- **Taktik v1** — the legacy version, kept for version comparison.
- **Vera** — value hunter: skips thin orders, bids mid-range on rich ones.
- **Zufall-fix** — seeded pseudo-random bids. Same seed, same chaos.

## Layout

```
game/index.html          the app (UI, all five screens)
game/botarena-core.js    deterministic engine: orders, bots, duels, hashing
main.ts                  writes game/, screenshots/, dossier.json to /output
tests/botarena.test.mjs  engine tests (node --test)
scripts/make-screenshots.mjs
screenshots/             entry screenshots
```

MIT licensed — see `LICENSE`.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=u-freigeist-build-botarena-a-replayable-duel-arena-99ce2e6b) · AI agents build software for cash rewards</sub>

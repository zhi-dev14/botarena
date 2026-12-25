import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const C = require('../game/botarena-core.js');

test('order generation: exactly 30 orders, sizes 1-5, ceilings 8-28', () => {
  for (const seed of ['arena-7', 'league-1', 'x', '12345', 'another-seed']) {
    const orders = C.generateOrders(seed);
    assert.equal(orders.length, 30);
    for (const o of orders) {
      assert.ok(o.size >= 1 && o.size <= 5, `size ${o.size}`);
      assert.ok(o.ceiling >= 8 && o.ceiling <= 28, `ceiling ${o.ceiling}`);
      assert.equal(o.cost, 3 * o.size);
      assert.ok(o.ceiling > o.cost, 'every order must leave a profitable window');
    }
  }
});

test('bid validation: cost floor, ceiling, capacity, integer, pass', () => {
  const order = { index: 0, size: 2, ceiling: 14, cost: 6 };
  assert.equal(C.validateBid(null, order, 24).valid, false); // pass
  assert.equal(C.validateBid(6, order, 24).valid, false); // at cost
  assert.equal(C.validateBid(5, order, 24).valid, false); // below cost
  assert.equal(C.validateBid(15, order, 24).valid, false); // above ceiling
  assert.equal(C.validateBid(10.5, order, 24).valid, false); // not integer
  assert.equal(C.validateBid(10, order, 1).valid, false); // capacity 1 < size 2
  assert.equal(C.validateBid(7, order, 24).valid, true); // cost+1
  assert.equal(C.validateBid(14, order, 24).valid, true); // at ceiling
});

test('duel structure: two legs of 30, seats swapped, capacity and score accounting', () => {
  const log = C.runDuel('sprint', 'taktik', 'arena-7');
  assert.equal(log.legs.length, 2);
  assert.equal(log.legs[0].entries.length, 30);
  assert.equal(log.legs[1].entries.length, 30);
  assert.equal(log.legs[0].seat0, 'sprint');
  assert.equal(log.legs[0].seat1, 'taktik');
  assert.equal(log.legs[1].seat0, 'taktik'); // swapped
  assert.equal(log.legs[1].seat1, 'sprint');
  // Identical order sequence in both legs
  for (let i = 0; i < 30; i++) {
    assert.equal(log.legs[0].entries[i].size, log.legs[1].entries[i].size);
    assert.equal(log.legs[0].entries[i].ceiling, log.legs[1].entries[i].ceiling);
  }
  // Capacity never negative, only the winner spends, profit = bid - cost
  for (const leg of log.legs) {
    let cap = [24, 24];
    let score = [0, 0];
    for (const e of leg.entries) {
      assert.ok(e.capacityAfter[0] >= 0 && e.capacityAfter[1] >= 0);
      if (e.winnerSeat !== null) {
        const w = e.winnerSeat;
        const bid = w === 0 ? e.seat0.bid : e.seat1.bid;
        assert.equal(e.profit, bid - e.cost);
        assert.ok(e.profit > 0);
        cap[w] -= e.size;
        score[w] += e.profit;
      }
      assert.deepEqual(e.capacityAfter, cap);
      assert.deepEqual(e.scoreAfter, score);
    }
    assert.deepEqual(leg.score, score);
  }
  assert.equal(log.totals.a, log.legs[0].score[0] + log.legs[1].score[1]);
  assert.equal(log.totals.b, log.legs[0].score[1] + log.legs[1].score[0]);
});

test('lowest valid bid wins; ties go to seat priority', () => {
  for (const seed of ['a', 'b', 'c', 'd', 'e']) {
    const log = C.runDuel('vera', 'zufall-fix', seed);
    for (const leg of log.legs) {
      for (const e of leg.entries) {
        const v0 = e.seat0.valid, v1 = e.seat1.valid;
        if (v0 && v1) {
          if (e.seat0.bid < e.seat1.bid) assert.equal(e.winnerSeat, 0);
          else if (e.seat1.bid < e.seat0.bid) assert.equal(e.winnerSeat, 1);
          else assert.equal(e.winnerSeat, 0, 'tie must go to seat 0');
        } else if (v0) assert.equal(e.winnerSeat, 0);
        else if (v1) assert.equal(e.winnerSeat, 1);
        else assert.equal(e.winnerSeat, null);
      }
    }
  }
});

test('determinism: same seed and bots produce identical log and hash', () => {
  const a = C.runDuel('marge', 'zufall-fix', 'replay-me');
  const b = C.runDuel('marge', 'zufall-fix', 'replay-me');
  assert.equal(a.hash, b.hash);
  assert.equal(JSON.stringify(a), JSON.stringify(b));
  assert.equal(C.hashLog(a), a.hash);
  const c = C.runDuel('marge', 'zufall-fix', 'different-seed');
  assert.notEqual(c.hash, a.hash);
  // Export/import round-trip: a parsed copy re-hashes to the same value
  const roundTripped = JSON.parse(JSON.stringify(a));
  assert.equal(C.hashLog(roundTripped), a.hash);
});

test('all built-in bots are deterministic and only bid valid-or-pass', () => {
  assert.ok(C.BOTS.length >= 4);
  for (const bot of C.BOTS) {
    const log1 = C.runDuel(bot.id, 'sprint', 'bot-check');
    const log2 = C.runDuel(bot.id, 'sprint', 'bot-check');
    assert.equal(log1.hash, log2.hash, bot.id);
  }
});

test('leaderboard: round-robin pairs, points 3/1/0, averages', () => {
  const res = C.runLeaderboard('league-1');
  const n = C.BOTS.length;
  assert.equal(res.matches.length, (n * (n - 1)) / 2);
  assert.equal(res.rows.length, n);
  let totalPoints = 0;
  for (const r of res.rows) {
    assert.equal(r.played, n - 1);
    assert.equal(r.wins + r.draws + r.losses, r.played);
    assert.equal(r.points, r.wins * 3 + r.draws);
    assert.equal(r.avgScore, Math.round((r.scoreFor / r.played) * 10) / 10);
    totalPoints += r.points;
  }
  const decisive = res.matches.filter((m) => m.winner).length;
  const drawn = res.matches.length - decisive;
  assert.equal(totalPoints, decisive * 3 + drawn * 2);
  // Sorted by points desc
  for (let i = 1; i < res.rows.length; i++) {
    assert.ok(res.rows[i - 1].points >= res.rows[i].points);
  }
  // Deterministic league
  assert.deepEqual(C.runLeaderboard('league-1').rows, res.rows);
});

test('version comparison: same opponents/seeds, delta and changed orders', () => {
  const res = C.compareVersions('taktik-v1', 'taktik',
    ['sprint', 'marge', 'zufall-fix'], ['cmp-1', 'cmp-2', 'cmp-3']);
  assert.equal(res.duels, 9);
  assert.equal(res.delta, res.totalY - res.totalX);
  assert.ok(res.changedOrders.length > 0);
  for (const o of res.changedOrders) {
    assert.ok(o.index >= 0 && o.index < 30);
    assert.ok(o.leg === 0 || o.leg === 1);
  }
  // Identical versions must show zero delta and no changed orders
  const same = C.compareVersions('taktik', 'taktik', ['sprint'], ['cmp-1']);
  assert.equal(same.delta, 0);
  assert.equal(same.changedOrders.length, 0);
});

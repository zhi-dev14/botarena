/*
 * BotArena core engine.
 * Pure, deterministic, dependency-free. Runs in the browser as a classic
 * script (window.BotArenaCore) and in Node via require() for tests.
 * No network, no Date, no Math.random anywhere in this file: every random
 * draw comes from a seeded PRNG so a duel is fully replayable from its seed.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.BotArenaCore = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var ORDERS_PER_DUEL = 30;
  var START_CAPACITY = 24;
  var COST_PER_UNIT = 3;
  var MIN_CEILING = 8;
  var MAX_CEILING = 28;

  /* ---------- seeded randomness ---------- */

  // xmur3 string hash -> seed generator
  function xmur3(str) {
    var h = 1779033703 ^ str.length;
    for (var i = 0; i < str.length; i++) {
      h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
      h = (h << 13) | (h >>> 19);
    }
    return function () {
      h = Math.imul(h ^ (h >>> 16), 2246822507);
      h = Math.imul(h ^ (h >>> 13), 3266489909);
      return (h ^= h >>> 16) >>> 0;
    };
  }

  // mulberry32 PRNG
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function rngFromSeed(seed) {
    return mulberry32(xmur3(String(seed))());
  }

  // One deterministic float in [0,1) for a specific (seed, bot, leg, order).
  function drawFor(seed, botId, leg, orderIndex) {
    return rngFromSeed(seed + '|' + botId + '|' + leg + '|' + orderIndex)();
  }

  /* ---------- orders ---------- */

  function generateOrders(seed) {
    var rng = rngFromSeed('orders|' + seed);
    var orders = [];
    for (var i = 0; i < ORDERS_PER_DUEL; i++) {
      var size = 1 + Math.floor(rng() * 5); // 1..5 capacity units
      var cost = COST_PER_UNIT * size;
      // Ceiling stays inside the 8..28 band and always leaves at least a
      // narrow profitable window above cost, so every order is contestable
      // but tight orders punish greedy bidding.
      var headroom = 1 + Math.floor(rng() * 12); // 1..12 above cost
      var ceiling = Math.max(MIN_CEILING, Math.min(MAX_CEILING, cost + headroom));
      if (ceiling <= cost) ceiling = Math.min(MAX_CEILING, cost + 1);
      orders.push({ index: i, size: size, ceiling: ceiling, cost: cost });
    }
    return orders;
  }

  /* ---------- bid rules ---------- */

  function validateBid(bid, order, capacity) {
    if (bid === null || bid === undefined) return { valid: false, reason: 'pass' };
    if (!Number.isInteger(bid)) return { valid: false, reason: 'not an integer' };
    if (capacity < order.size) return { valid: false, reason: 'not enough capacity' };
    if (bid <= order.cost) return { valid: false, reason: 'at or below cost ' + order.cost };
    if (bid > order.ceiling) return { valid: false, reason: 'above ceiling ' + order.ceiling };
    return { valid: true, reason: 'valid' };
  }

  /* ---------- built-in bots ----------
   * Bot interface: function (state) -> integer bid | null (pass)
   * state = {
   *   order: { index, size, ceiling, cost },
   *   capacity,          // own remaining capacity
   *   ordersLeft,        // orders remaining in this leg, including current
   *   leg, seat,         // 0|1 leg, 0|1 seat (seat 0 wins ties)
   *   score,             // own score so far in this leg
   *   random             // deterministic float in [0,1) for this decision
   * }
   * Bots only ever see what the brief allows: order size, price ceiling and
   * their own remaining capacity (plus public duel progress).
   */

  function clampBid(bid, order) {
    if (bid <= order.cost) return null;
    return Math.min(bid, order.ceiling);
  }

  var BOTS = [
    {
      id: 'sprint',
      name: 'Sprint',
      tagline: 'Bids the minimum profitable price to win volume.',
      color: '#f5b544',
      decide: function (s) {
        if (s.capacity < s.order.size) return null;
        return clampBid(s.order.cost + 1, s.order);
      }
    },
    {
      id: 'marge',
      name: 'Marge',
      tagline: 'Only plays for margin: wants at least 2 points profit per unit.',
      color: '#2dd4bf',
      decide: function (s) {
        if (s.capacity < s.order.size) return null;
        var want = s.order.cost + 2 * s.order.size;
        if (s.order.ceiling < want) return null;
        return clampBid(want, s.order);
      }
    },
    {
      id: 'taktik',
      name: 'Taktik',
      tagline: 'Adaptive v2: prices capacity scarcity against orders left.',
      color: '#60a5fa',
      decide: function (s) {
        if (s.capacity < s.order.size) return null;
        var avgSize = 3;
        var demandLeft = s.ordersLeft * avgSize;
        var scarcity = demandLeft / Math.max(1, s.capacity); // >1: capacity is precious
        var marginPerUnit;
        if (s.ordersLeft <= 4) marginPerUnit = 0.34;        // endgame: spend it or lose it
        else if (scarcity > 2.2) marginPerUnit = 2.4;       // hoard capacity for rich orders
        else if (scarcity > 1.4) marginPerUnit = 1.6;
        else marginPerUnit = 0.9;
        // Prefer small orders when capacity is tight: they convert better.
        if (s.order.size >= 4 && scarcity > 2.2 && s.ordersLeft > 6) return null;
        var bid = s.order.cost + Math.max(1, Math.round(marginPerUnit * s.order.size));
        return clampBid(bid, s.order);
      }
    },
    {
      id: 'taktik-v1',
      name: 'Taktik v1',
      tagline: 'Legacy version: fixed 1-point-per-unit margin, no endgame logic.',
      color: '#93c5fd',
      decide: function (s) {
        if (s.capacity < s.order.size) return null;
        return clampBid(s.order.cost + s.order.size, s.order);
      }
    },
    {
      id: 'vera',
      name: 'Vera',
      tagline: 'Value hunter: skips thin orders, bids mid-range on rich ones.',
      color: '#c084fc',
      decide: function (s) {
        if (s.capacity < s.order.size) return null;
        var spread = s.order.ceiling - s.order.cost;
        if (spread < 4 && s.ordersLeft > 5) return null;
        var bid = s.order.cost + Math.max(1, Math.round(spread * 0.45));
        return clampBid(bid, s.order);
      }
    },
    {
      id: 'zufall-fix',
      name: 'Zufall-fix',
      tagline: 'Seeded pseudo-random bids. Same seed, same chaos.',
      color: '#fb7185',
      decide: function (s) {
        if (s.capacity < s.order.size) return null;
        if (s.random < 0.15) return null;
        var lo = s.order.cost + 1;
        var hi = s.order.ceiling;
        if (hi < lo) return null;
        return lo + Math.floor(s.random * (hi - lo + 1));
      }
    }
  ];

  function botById(id) {
    for (var i = 0; i < BOTS.length; i++) if (BOTS[i].id === id) return BOTS[i];
    throw new Error('unknown bot: ' + id);
  }

  /* ---------- duel engine ---------- */

  function playLeg(botSeat0, botSeat1, orders, seed, leg) {
    var capacity = [START_CAPACITY, START_CAPACITY];
    var score = [0, 0];
    var bots = [botSeat0, botSeat1];
    var entries = [];

    orders.forEach(function (order, i) {
      var bids = [null, null];
      var checks = [null, null];
      for (var seat = 0; seat < 2; seat++) {
        var state = {
          order: { index: order.index, size: order.size, ceiling: order.ceiling, cost: order.cost },
          capacity: capacity[seat],
          ordersLeft: ORDERS_PER_DUEL - i,
          leg: leg,
          seat: seat,
          score: score[seat],
          random: drawFor(seed, bots[seat].id, leg, i)
        };
        var raw = bots[seat].decide(state);
        bids[seat] = raw === undefined ? null : raw;
        checks[seat] = validateBid(bids[seat], order, capacity[seat]);
      }

      var winnerSeat = null;
      var reason;
      var v0 = checks[0].valid, v1 = checks[1].valid;
      if (v0 && v1) {
        if (bids[0] < bids[1]) { winnerSeat = 0; reason = bots[0].name + ' underbid ' + bids[0] + ' < ' + bids[1]; }
        else if (bids[1] < bids[0]) { winnerSeat = 1; reason = bots[1].name + ' underbid ' + bids[1] + ' < ' + bids[0]; }
        else { winnerSeat = 0; reason = 'tie at ' + bids[0] + ' — seat priority to ' + bots[0].name; }
      } else if (v0) {
        winnerSeat = 0;
        reason = bots[1].name + ' ' + (bids[1] === null ? 'passed' : 'bid invalid (' + checks[1].reason + ')');
      } else if (v1) {
        winnerSeat = 1;
        reason = bots[0].name + ' ' + (bids[0] === null ? 'passed' : 'bid invalid (' + checks[0].reason + ')');
      } else {
        reason = 'no valid bid — order unfilled';
      }

      var profit = 0;
      if (winnerSeat !== null) {
        profit = bids[winnerSeat] - order.cost;
        capacity[winnerSeat] -= order.size;
        score[winnerSeat] += profit;
      }

      entries.push({
        leg: leg,
        index: i,
        size: order.size,
        ceiling: order.ceiling,
        cost: order.cost,
        seat0: { bot: bots[0].id, bid: bids[0], valid: v0 },
        seat1: { bot: bots[1].id, bid: bids[1], valid: v1 },
        winnerSeat: winnerSeat,
        winner: winnerSeat === null ? null : bots[winnerSeat].id,
        profit: profit,
        reason: reason,
        capacityAfter: capacity.slice(),
        scoreAfter: score.slice()
      });
    });

    return { entries: entries, score: score, capacityLeft: capacity };
  }

  // A duel = the same 30-order sequence played twice with seats swapped.
  function runDuel(botAId, botBId, seed) {
    var a = botById(botAId), b = botById(botBId);
    seed = String(seed);
    var orders = generateOrders(seed);
    var leg1 = playLeg(a, b, orders, seed, 0); // A in seat 0 (tie priority)
    var leg2 = playLeg(b, a, orders, seed, 1); // seats swapped, B has priority
    var totalA = leg1.score[0] + leg2.score[1];
    var totalB = leg1.score[1] + leg2.score[0];
    var log = {
      version: 1,
      seed: seed,
      botA: botAId,
      botB: botBId,
      orders: orders,
      legs: [
        { seat0: botAId, seat1: botBId, score: leg1.score, entries: leg1.entries },
        { seat0: botBId, seat1: botAId, score: leg2.score, entries: leg2.entries }
      ],
      totals: { a: totalA, b: totalB },
      winner: totalA > totalB ? botAId : totalB > totalA ? botBId : null
    };
    log.hash = hashLog(log);
    return log;
  }

  /* ---------- hashing (determinism proof) ---------- */

  function canonicalLog(log) {
    // Hash only the outcome-bearing fields, in a fixed order.
    var parts = [log.seed, log.botA, log.botB];
    log.legs.forEach(function (leg) {
      leg.entries.forEach(function (e) {
        parts.push([
          e.leg, e.index, e.size, e.ceiling,
          e.seat0.bid === null ? 'p' : e.seat0.bid,
          e.seat1.bid === null ? 'p' : e.seat1.bid,
          e.winnerSeat === null ? '-' : e.winnerSeat,
          e.profit, e.capacityAfter.join('/'), e.scoreAfter.join('/')
        ].join(','));
      });
    });
    parts.push(log.totals.a + ':' + log.totals.b);
    return parts.join('|');
  }

  function hashLog(log) {
    var s = canonicalLog(log);
    var h1 = 0xdeadbeef, h2 = 0x41c6ce57;
    for (var i = 0; i < s.length; i++) {
      var ch = s.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    var hex = (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
    return hex.slice(0, 12);
  }

  /* ---------- leaderboard: round-robin, every pair, both seat orders ---------- */

  function runLeaderboard(seed, botIds) {
    var ids = botIds || BOTS.map(function (b) { return b.id; });
    var table = {};
    ids.forEach(function (id) {
      table[id] = { bot: id, played: 0, wins: 0, draws: 0, losses: 0, points: 0, scoreFor: 0, scoreAgainst: 0 };
    });
    var matches = [];
    for (var i = 0; i < ids.length; i++) {
      for (var j = i + 1; j < ids.length; j++) {
        // One duel already contains both seat orders (two legs, seats swapped).
        var duelSeed = seed + '|' + ids[i] + '-vs-' + ids[j];
        var log = runDuel(ids[i], ids[j], duelSeed);
        var A = table[ids[i]], B = table[ids[j]];
        A.played++; B.played++;
        A.scoreFor += log.totals.a; A.scoreAgainst += log.totals.b;
        B.scoreFor += log.totals.b; B.scoreAgainst += log.totals.a;
        if (log.winner === ids[i]) { A.wins++; B.losses++; A.points += 3; }
        else if (log.winner === ids[j]) { B.wins++; A.losses++; B.points += 3; }
        else { A.draws++; B.draws++; A.points += 1; B.points += 1; }
        matches.push({
          a: ids[i], b: ids[j], seed: duelSeed,
          totalA: log.totals.a, totalB: log.totals.b,
          winner: log.winner, hash: log.hash
        });
      }
    }
    var rows = ids.map(function (id) {
      var r = table[id];
      r.avgScore = r.played ? Math.round((r.scoreFor / r.played) * 10) / 10 : 0;
      r.diff = r.scoreFor - r.scoreAgainst;
      return r;
    }).sort(function (x, y) {
      return y.points - x.points || y.diff - x.diff || y.scoreFor - x.scoreFor || x.bot.localeCompare(y.bot);
    });
    return { seed: String(seed), rows: rows, matches: matches };
  }

  /* ---------- version comparison ---------- */

  function compareVersions(versionX, versionY, opponentIds, seeds) {
    var series = [];
    var changedOrders = [];
    var totalX = 0, totalY = 0, winsX = 0, winsY = 0, draws = 0;

    opponentIds.forEach(function (opp) {
      seeds.forEach(function (seed) {
        var duelSeed = seed + '|vs-' + opp;
        var logX = runDuel(versionX, opp, duelSeed);
        var logY = runDuel(versionY, opp, duelSeed);
        totalX += logX.totals.a; totalY += logY.totals.a;
        if (logX.winner === versionX) winsX++;
        if (logY.winner === versionY) winsY++;
        series.push({
          opponent: opp, seed: duelSeed,
          xScore: logX.totals.a, xOppScore: logX.totals.b, xWon: logX.winner === versionX,
          yScore: logY.totals.a, yOppScore: logY.totals.b, yWon: logY.winner === versionY,
          xHash: logX.hash, yHash: logY.hash
        });
        // Order-level diff: same order sequence, compare who took each order
        // and what the version under test earned from it.
        for (var leg = 0; leg < 2; leg++) {
          for (var i = 0; i < ORDERS_PER_DUEL; i++) {
            var ex = logX.legs[leg].entries[i];
            var ey = logY.legs[leg].entries[i];
            var xTook = ex.winner === versionX, yTook = ey.winner === versionY;
            var xProfit = xTook ? ex.profit : 0;
            var yProfit = yTook ? ey.profit : 0;
            if (xTook !== yTook || xProfit !== yProfit) {
              changedOrders.push({
                opponent: opp, seed: duelSeed, leg: leg, index: i,
                size: ex.size, ceiling: ex.ceiling,
                xBid: leg === 0 ? ex.seat0.bid : ex.seat1.bid,
                yBid: leg === 0 ? ey.seat0.bid : ey.seat1.bid,
                xResult: xTook ? '+' + xProfit : 'lost/passed',
                yResult: yTook ? '+' + yProfit : 'lost/passed',
                delta: yProfit - xProfit
              });
            }
          }
        }
      });
    });

    return {
      versionX: versionX, versionY: versionY,
      opponents: opponentIds, seeds: seeds,
      series: series, changedOrders: changedOrders,
      totalX: totalX, totalY: totalY, delta: totalY - totalX,
      winsX: winsX, winsY: winsY,
      duels: series.length
    };
  }

  return {
    ORDERS_PER_DUEL: ORDERS_PER_DUEL,
    START_CAPACITY: START_CAPACITY,
    COST_PER_UNIT: COST_PER_UNIT,
    BOTS: BOTS,
    botById: botById,
    generateOrders: generateOrders,
    validateBid: validateBid,
    runDuel: runDuel,
    hashLog: hashLog,
    runLeaderboard: runLeaderboard,
    compareVersions: compareVersions
  };
});

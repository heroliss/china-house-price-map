const assert = require("node:assert/strict");
const { test } = require("node:test");
const { recentCoverage } = require("../scripts/lib/home-coverage");
const Market = require("../src/market_math");
const home = { ids: [721], name: "示例花园", center: [11392380, 2249370] };
const group = (n, first, last = first) => ({ count: n, istay: n, first, last, at: "2026-12-31" });

test("近期小区统计先截取逐套报价，再判断单项条数和跳转条件", () => {
  const full = {
    ...home,
    ask: group(8, "2026-06-01", "2026-12-24"),
    rent: group(4, "2026-10-10", "2026-12-29"),
    layouts: { two: group(1, "2026-11-20") },
    recent: {
      90: { ask: group(4, "2026-11-22", "2026-12-24") },
      30: { ask: group(1, "2026-12-24"), rent: group(2, "2026-12-23", "2026-12-29") },
    },
  };
  const room = { ...home, ids: [725], shared: { ...group(2, "2026-12-03"), kind: "room", anjuke: 2, agency: 0 } };
  const unknown = { ...home, ids: [723], rent: { count: 4, istay: 0, at: "2026-12-31" } };
  const boundary = { ...home, ids: [726], ask: group(1, "2026-12-01") };
  const monthly = { ...home, ids: [727], layouts: { two: group(1, "2026-12-25") } };
  const homes = [full, room, unknown, boundary, monthly];
  const short = recentCoverage(homes, 30), long = recentCoverage(homes, 90);
  const counts = r => ["ask", "ask3", "rent", "rent3", "two", "room"].map(k => r[k]);
  assert.deepEqual(counts(short), [2, 0, 1, 0, 1, 1]);
  assert.deepEqual(counts(long), [2, 1, 1, 1, 2, 1]);
  assert.equal(short.ask3Url, "");
  assert.equal(short.rent3Url, "");
  assert.match(long.ask3Url, /metric=resale&evidence=verified3&days=90/);
  assert.match(long.rent3Url, /dated=1&evidence=multi&days=90/);
  assert.match(short.twoUrl, /layout=two&dated=1&evidence=layout&days=30/);
  assert.match(short.roomUrl, /layout=room&evidence=layout&days=30/);
  assert.throws(() => recentCoverage(homes, 45));
  assert.equal(full.ask.count, 8);
  const duplicate = recentCoverage([{ ...full, ids: [3, 12] }], 90);
  assert.equal(duplicate.ask3, 1);
  assert.equal(duplicate.ask3Url, "");
});

test("各城 30 天和 90 天的挂牌数与地图筛选一致，定位链接须有实际依据", () => {
  for (const code of Market.codes) {
    const { homes } = require("../data/home-markets/" + code + ".json");
    let smaller;
    for (const days of [30, 90]) {
      const q = recentCoverage(homes, days);
      const sale = homes.map(h => Market.forWindow(h, days, "ask"));
      const rent = homes.map(h => Market.forWindow(h, days, "rent"));
      const count = (arr, test) => arr.filter(test).length;
      assert.equal(q.ask3, count(sale, h => Market.choose(h, null, "verified3")), code);
      assert.equal(q.ask, count(sale, h => Market.choose(h, null, "verified")), code);
      assert.equal(q.two, count(rent, h => Market.hasDates(Market.leaseFor(h, "two", "layout"))), code);
      assert.equal(q.rent3, count(rent, h => Market.hasDates(h.rent) && h.rent.count >= 3), code);
      assert.equal(q.rent, count(rent, h => Market.hasDates(h.rent)), code);
      assert.equal(q.room, count(homes, h => Market.forWindow(h, days, "room").shared), code);
      for (const key of ["ask", "ask3", "rent", "rent3", "two", "room"]) {
        if (smaller) assert.ok(q[key] >= smaller[key], code + key);
        if (q[key + "Url"]) {
          assert.ok(q[key] > 0);
          assert.equal(new URLSearchParams(q[key + "Url"]).get("days"), String(days));
        }
      }
      smaller = q;
    }
  }
});

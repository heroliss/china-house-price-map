const assert = require("node:assert/strict");
const test = require("node:test");
const Market = require("../src/market_math");
const { estimatePrice } = require("../src/atlas_math");

const target = { x: 0, y: 0, norm: "目标小区" };
const seed = (i, h, x = .12 * (i + 1)) => ({
  x, y: 0, norm: "样本" + i, ...Market.neighborhoodSample(h),
});
const quotes = (size, home) => Array.from({ length: size }, (_, i) => seed(i, home));
const sale = data => Market.estimateSale(50000, target, Market.splitEvidence([], data), 1, [], estimatePrice);
const lease = (data, inferred = false) => Market.estimateRent(60000, 1.2, target, data, 1, target.norm, null, inferred);

test("扩至三公里时成交、出售挂牌分别达到门槛，不能跨口径补足笔数", () => {
  const home = { deal: { count: 2, value: 30000 }, ask: { count: 2, value: 43000 } };
  assert.equal(Market.comparable(home), null);
  const peers = quotes(6, home);
  assert.equal(Market.splitEvidence([], peers).quotes.length, 0);
  const result = sale(peers);
  assert.deepEqual(result, { basis: "deal", price: 30000, samples: 6, radius: 3, nearest: 120, observations: 12, boards: 0,
    listing: { basis: "ask", price: 43000, samples: 6, radius: 3, nearest: 120, observations: 12, boards: 0 } });
  const low = quotes(6, { deal: { count: 1, value: 30000 }, ask: { count: 1, value: 43000 } });
  assert.equal(sale(low).basis, "district");
  assert.equal(sale(quotes(6, { ask: home.ask })).basis, "ask");
  const strict = quotes(6, { deal: home.deal, ask: { ...home.ask, count: 3 } });
  assert.equal(sale(strict).basis, "ask");
  assert.equal(sale(strict).radius, undefined);
});

test("排除重复小区、自身和三公里外样本。大量房源不能替代所需的邻居数", () => {
  const home = { contract: { count: 2, value: 35000 } };
  const peers = quotes(5, home);
  const last = seed(5, home);
  for (const extra of [peers[0], { ...last, norm: target.norm }, { ...last, x: 3 }]) {
    assert.equal(sale([...peers, extra]).basis, "district");
  }
  const sparse = quotes(6, { contract: { count: 1, value: 35000 } });
  sparse[0] = seed(0, { contract: { count: 100, value: 35000 } });
  assert.equal(sale(sparse).basis, "district");
  const distant = quotes(8, home).map(t => ({ ...t, x: 1.5 }));
  assert.equal(sale(distant).basis, "district");
  distant[0].x = 1.45;
  assert.equal(sale(distant).basis, "deal");
  assert.equal(sale(distant).nearest, 1450);
  assert.equal(sale([...peers, { ...last, x: 2.4 }]).price, 35000);
});

test("扩大范围估租只接收有日期的带面积整租，缺售价时降低租售比的权重", () => {
  const dates = { count: 2, value: 100, istay: 0, anjuke: 2 };
  const peers = quotes(6, { rent: dates });
  const estimate = lease(peers);
  assert.deepEqual(estimate, { value: 77.5, samples: 6, radius: 3, observations: 12, nearest: 120, paired: 0, undated: 0 });
  assert.equal(lease(peers, true).value, 84.3);
  assert.equal(lease(peers.slice(1)), null);
  assert.equal(lease([...peers.slice(1), peers[2]]), null);
  assert.equal(lease([{ ...peers[0], norm: target.norm }, ...peers.slice(1)]), null);
  for (const h of [
    { rent: { ...dates, anjuke: 0 } }, { rent: { ...dates, largeOnly: true } },
    { rentEstimate: estimate }, { layouts: { two: dates } }, { ijRents: [dates] },
    { usage: { kind: "用途核查" }, rent: dates }, { village: {}, rent: dates },
    { program: {}, rent: dates }, { name: "学生宿舍", rent: dates },
  ]) assert.equal(Market.neighborhoodSample(h), null);
});

const test = require("node:test");
const assert = require("node:assert/strict");
const { buildTopologicalLayerPaths, dpSimplify, ringToSvgPath } = require("../src/topo_simplify");
const polygon = points => ({ geometry: { type: "Polygon", coordinates: [points] } });

test("共边两侧及反向轮廓使用相同坐标", () => {
  const left = polygon([[0,0],[2,0],[2.05,1],[2.4,2],[2,4],[0,4]]);
  const right = polygon([[2,4],[2.4,2],[2.05,1],[2,0],[5,0],[5,4]]);
  const { featurePaths, outlinePaths } = buildTopologicalLayerPaths([left, right], [right], p => p, .2);
  assert.match(featurePaths[0], /M2 0L2.4 2L2 4/);
  assert.match(featurePaths[1], /M2 4L2.4 2L2 0/);
  assert.equal(featurePaths[1], outlinePaths[0]);
});

test("小岛前三点共线或取整后折叠时还原边界，不输出零面积路径", () => {
  const island = polygon([[0,0],[.01,0],[.02,0],[.02,.006],[0,.006],[0,0]]);
  const { featurePaths } = buildTopologicalLayerPaths([island], [], p => p, .48);
  assert.equal(featurePaths[0], "M0 0L0.01 0L0.02 0L0.02 0.006L0 0.006Z");
  assert.equal(ringToSvgPath([[0,0],[0,1],[0,2]], 2), "");
  assert.equal(ringToSvgPath([[0,0],[0,0],[0,1],[1,0],[0,0]], 2), "M0 0L0 1L1 0Z");
  assert.throws(() => buildTopologicalLayerPaths([island], [], () => [NaN,1]), /无效坐标/);
});

test("简化保留线段端点外的折返，长线段不会递归爆栈", () => {
  const points = [[0,0], [3,0], [1,0]];
  assert.deepEqual(dpSimplify(points, .1), points);
  assert.deepEqual(dpSimplify(Array.from({ length: 60000 }, (_, i) => [i, .001]), .01), [[0,.001],[59999,.001]]);
});

test("地名索引和浏览器共用含孔边界，拒绝同区重名和区外点", () => {
  const { parseSvgPathRings, pointInRings2D, placeKey, uniquePlace, clipConvexPolyHalfPlane } = require("../src/map_geometry");
  const { rings } = parseSvgPathRings("M0 0L10 0L10 10L0 10ZM2 2L4 2L4 4L2 4Z");
  const inside = ({ x, y }) => pointInRings2D(x, y, rings);
  const a = { x: 1, y: 1 }, b = { x: 3, y: 3 }, c = { x: 8, y: 6 };
  assert.equal(uniquePlace([a, b, { x: 11, y: 9 }], inside), a);
  assert.equal(uniquePlace([a, c], inside), null);
  assert.equal(placeKey("后海社区"), "后海");
  assert.notEqual(placeKey("南山中心区"), "南山");
  const cell = clipConvexPolyHalfPlane(rings[0], 5, 4, -1, 0);
  assert.ok(cell.length === 4 && cell.every(([x]) => x <= 5));
});

const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const History = require("../../src/home_history");

// Edition-specific transcriptions. A correction requires a fresh review of
// the source pages, not a build-time rewrite of these checksums.
const digests = {
  "gz-rent-2025": "d17a21865f85a23df5e38d9ec891a9198c1873c4f1f682a580844c62513e3585",
  "jm-rent-2025": "a51112a4fefb5187814a572074b71fcf43e2e61aad26344c7470eb88b6308efd",
  "sz-rent-2022": "7620b7811fcef03432878e2fe66f82986d017e31ed8a7d5aa2faaf0649323f14",
  "sz-sale-2021": "336ad9351c38f7069990834bbda4e177fffe97c68575344f9d5cc6862619632c",
  "sz-village-2022": "3ed3426dbefc1ed5cee0860826f74f95d584dd0d4cc363dfcacba01721c586fb",
  "zs-rent-2024": "649e78c6bbca824efe402f322a114e7fbf8867d09da9fdcb90bdde72d390b2a0",
};

function checkEdition(doc, key) {
  assert.ok(History.validate(doc, key), key + " 的版本、地址或价格列异常");
  assert.equal(createHash("sha256").update(JSON.stringify(doc)).digest("hex"), digests[key],
    key + " 的历史原表转写发生变化，需复核");
}

function verifyHomeHistory(json) {
  assert.deepEqual(Object.keys(History.editions).sort(), Object.keys(digests).sort());
  for (const key of Object.keys(History.editions)) checkEdition(json("data/home-history/" + key + ".json"), key);
}

module.exports = { checkEdition, verifyHomeHistory };

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

// A candidate is self-contained. In the published tree, the map and the
// reader have separate asset directories so only the reader fetches both.
function lookupDirectory(folder) {
  const root = path.resolve(folder);
  return path.basename(root) === "home-markets" && path.basename(path.dirname(root)) === "data" ?
    path.join(path.dirname(root), "home-lookup") : path.join(root, "lookup");
}

// Keep one canonical encoding for import, verification and publication.
// A duplicate key hidden by JSON.parse must never survive to the public file.
function encodeMarket({ homes, ...info }) {
  return JSON.stringify(info).slice(0, -1) + ',"homes":[\n' + homes.map(h => JSON.stringify(h)).join(",\n") + "\n]}\n";
}

const current = file => fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;

function publishFiles(files) {
  const staged = [], written = [], temporary = new Set();
  function stage(file, text) {
    const out = fs.openSync(file, "wx");
    temporary.add(file);
    try {
      fs.writeFileSync(out, text);
    } finally {
      fs.closeSync(out);
    }
    assert.ok(fs.readFileSync(file, "utf8") === text, "暂存分片写入不完整");
  }
  try {
    // Write both versions before changing a single public path. If space
    // runs out, restoring a previous version only needs an atomic rename.
    for (const t of files) {
      assert.ok(current(t.target) === t.before, "分片在核对期间已修改");
      const prefix = t.target + "." + process.pid;
      const file = prefix + ".candidate", backup = prefix + ".previous";
      if (t.before === null) fs.mkdirSync(path.dirname(t.target), { recursive: true });
      stage(file, t.text);
      if (t.before !== null) stage(backup, t.before);
      staged.push({ t, file, backup });
    }
    for (const item of staged) {
      const { t, file } = item;
      assert.ok(current(t.target) === t.before, "分片在暂存期间已修改");
      assert.ok(fs.readFileSync(file, "utf8") === t.text, "待发布文件已变化");
      fs.renameSync(file, t.target);
      temporary.delete(file);
      written.push(item);
    }
  } catch (error) {
    const failures = [];
    for (const { t, backup } of written.reverse()) {
      temporary.delete(backup);
      try {
        assert.ok(fs.readFileSync(t.target, "utf8") === t.text, "回滚前分片已变化 " + t.target);
        if (t.before === null) fs.unlinkSync(t.target);
        else fs.renameSync(backup, t.target);
      } catch (restore) {
        const info = t.before === null ? "需核查新增分片 " + t.target : "保留原分片 " + backup;
        failures.push(new Error(info, { cause: restore }));
      }
    }
    if (failures.length) throw new AggregateError(failures, "小区分片回滚未完成，请核查原始备份", { cause: error });
    throw error;
  } finally {
    for (const file of temporary) fs.rmSync(file, { force: true });
  }
}

module.exports = { current, encodeMarket, lookupDirectory, publishFiles };

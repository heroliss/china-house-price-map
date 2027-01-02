// Keep the original OSM feature and name for attribution. Only append
// a reviewed phase or section while both the id and source name match.
// Prefix-preserving names stay in the same search-index bucket.
function reviewedHomeName(sections, name, id) {
  const row = sections.get(id);
  return row && row.base === name && row.name.startsWith(name) ? row.name : name;
}

// 保护门牌范围与复合编号。保留一个分隔符，使 1-2 区始终不同于 12 区。
// 商标中的 IV、II 也不能在一个英文单词内被拆成数字。
function cleanHomeLabel(name) {
  return String(name || "")
    .replace(/([0-9０-９])[·・.\-_\s()（）【】[\]]+(?=[0-9０-９])/g, "$1/")
    .replace(/([十拾])[·・.\-_\s()（）【】[\]]+(?=[一二三四五六七八九壹贰叁肆伍陆柒捌玖])/g, "$1/")
    .replace(/[·・.\-_\s()（）【】[\]]+/g, "")
    .replace(/[ⅠⅡⅢⅣ]/g, n => String(n.charCodeAt(0) - 0x215f))
    .replace(/(^|[^A-Za-z])(III|IV|II)(?=[期区号栋])/g, (_, prefix, n) => prefix + (n === "IV" ? 4 : n.length))
    .replace(/([0-9０-９])(?=[一二三四五六七八九十壹贰叁肆伍陆柒捌玖拾两]+[期区号栋])/g, "$1/")
    .toLowerCase();
}

const projectDigits = "〇一二三四五六七八九";
const formalDigits = "零壹贰叁肆伍陆柒捌玖";
const phaseWords = /[零〇一二三四五六七八九十百千万壹贰叁肆伍陆柒捌玖拾佰仟两]+(?=[期区号栋])/g;
function projectNumber(token) {
  const simple = token.replace(/[零壹贰叁肆伍陆柒捌玖两拾]/g, s => s === "两" ? "二" :
    s === "拾" ? "十" : projectDigits[formalDigits.indexOf(s)]);
  if (/^[一二三四五六七八九]$/.test(simple)) return String(projectDigits.indexOf(simple));
  if (!/^[一二三四五六七八九]?十[一二三四五六七八九]?$/.test(simple)) return token;
  const [high, low] = simple.split("十");
  return String((high ? projectDigits.indexOf(high) : 1) * 10 + (low ? projectDigits.indexOf(low) : 0));
}

// 价格源仍使用原有的单字分期键。扩展的编号比对只能用于已独立核对的
// 目录记录与同区唯一地块，不能改变来源内部的去重或合并两组价格。
function normalizeCommName(name) {
  const s = cleanHomeLabel(name).replace(phaseWords, token =>
    /^[壹一贰二两叁三肆四伍五]$/.test(token) ? projectNumber(token) : token);
  return s.length > 4 ? s.replace(/小区$/, "") : s;
}

function projectSpelling(name) {
  return cleanHomeLabel(name)
    .replace(/[０-９]/g, n => String.fromCharCode(n.charCodeAt(0) - 0xfee0))
    .replace(phaseWords, projectNumber);
}

function numberedName(name) {
  if (!/[期区号栋]/.test(name)) return "";
  const s = projectSpelling(name);
  return /(?:^|[^\d])[1-9]\d?(?:期|区|号院|号|栋)/.test(s) && !s.includes("/") ? s : "";
}

function sameNumberedName(name, source) {
  const label = numberedName(name);
  return !!label && label === numberedName(source) && normalizeCommName(name) !== normalizeCommName(source);
}

function verifiedNameMatch(entries, district) {
  if (!entries?.size) return null;
  let closest = null, general = null, ambiguous = false;
  for (const record of entries.values()) {
    if (district && record.sk === district) {
      if (closest && closest.item.id !== record.item.id) return null;
      if (!closest || record.pIdx >= 0) closest = record;
    } else if (record.sk) ambiguous = true;
    else {
      if (general && general.item.id !== record.item.id) ambiguous = true;
      general = record;
    }
  }
  return closest || (ambiguous ? null : general);
}

function sampleDay(raw) {
  if (typeof raw !== "string" || !Number.isFinite(Date.parse(raw))) return "";
  return new Date(Date.parse(raw) + 8 * 3600000).toISOString().slice(0, 10);
}

// Use one real point nearest to the centre of a compact group. A scattered
// homonym must not be used as a price location. For board anchors we require
// two distinct homes and a strict local majority.
function homeAnchor(points, scale, board = false) {
  const count = points?.length;
  if (!count || (board && count < 2) || !(scale > 0) || count > 120) return null;
  let best = null, support = 0, bestSum = Infinity;
  for (const point of points) {
    const radius = (board ? 1.5 : .8) * scale / (111.32 * Math.cos(point.lat * Math.PI / 180));
    let near = 0, sum = 0;
    for (const other of points) {
      const d2 = (point.x - other.x) ** 2 + (point.y - other.y) ** 2;
      if (d2 > radius * radius) {
        if (!board) return null;
        continue;
      }
      near++;
      sum += d2;
    }
    if (near > support || (near === support && sum < bestSum)) {
      best = point; support = near; bestSum = sum;
    }
  }
  return support > count / 2 ? best : null;
}

if (typeof module !== "undefined" && module.exports) module.exports = { numberedName, sameNumberedName, reviewedHomeName, normalizeCommName, verifiedNameMatch, sampleDay, homeAnchor };

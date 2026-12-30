const { cleanHtml, parsePrice, normalizeChange } = require("./sources");

// A city page mixes districts, submarkets, and recommendations. Keep a single
// list item together and accept only district links for the requested city.
// The caller also checks these marketing names against mapped district names.
function parseFangDistrictRows(html, code) {
  const rows = new Map();
  const add = (name, price, mom = "--%") => {
    if (name && price && !rows.has(name)) rows.set(name, { name, price, mom });
  };
  for (const [, li] of html.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)) {
    const match = li.match(/^\s*<a\b[^>]*href=["']https?:\/\/m\.fang\.com\/fangjia\/([a-z0-9]+)_list_\d+\/?["'][^>]*>\s*<h3>([^<]+)<\/h3>/i);
    if (!match || match[1] !== code) continue;
    const price = li.match(/<div class="price">\s*<span>([\d,]+)<\/span>[^<]*<\/div>/i);
    if (!price) continue;
    const change = li.slice(price.index + price[0].length).match(/^\s*<span class="([^"]+)">([^<]+)<\/span>/i);
    add(cleanHtml(match[2]), parsePrice(price[1]), normalizeChange(change?.[2], change?.[1]));
  }
  const labels = html.match(/labelStyles=([^"]+)/)?.[1] || "";
  for (const item of labels.split("|")) {
    const label = item.match(/^([^,]+?)\s+([\d,]+)元\//);
    if (label) add(cleanHtml(label[1]), parsePrice(label[2]));
  }
  return [...rows.values()];
}

module.exports = { parseFangDistrictRows };

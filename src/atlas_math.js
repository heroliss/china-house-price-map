// Pure functions shared by the site and the Node regression tests.
const AtlasMath = (() => {
  const priceColors = ["#325da5", "#258ec5", "#0eb5af", "#88cd82", "#f3d35d", "#f89138", "#df4545", "#961c50"];
  const priceBreaks = [0, 4200, 5000, 6000, 7500, 10500, 16000, 30000, 250000];

  // Keep the operator's route colour. Pick the stronger of black and white in linear sRGB.
  function badgeColors(input) {
    const cl = typeof input === "string" && /^#[0-9a-f]{6}$/i.test(input) ? input : "#0369a1";
    const channel = i => {
      const v = parseInt(cl.slice(i, i + 2), 16) / 255;
      return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4;
    };
    const luminance = .2126 * channel(1) + .7152 * channel(3) + .0722 * channel(5);
    const dark = (luminance + .05) / .05;
    const light = 1.05 / (luminance + .05);
    return { cl, ink: dark > light ? "#000000" : "#ffffff" };
  }

  function quantile(sorted, fraction) {
    if (!sorted.length) return null;
    const pos = Math.max(0, Math.min(1, fraction)) * (sorted.length - 1);
    const i = Math.floor(pos);
    return sorted[i] + (sorted[Math.min(i + 1, sorted.length - 1)] - sorted[i]) * (pos - i);
  }

  function median(values) {
    return quantile(values.filter(Number.isFinite).sort((a, b) => a - b), .5);
  }

  function bin(value, { breaks, colors }) {
    if (!Number.isFinite(value)) return -1;
    for (let i = 1; i < colors.length; i++) if (value < breaks[i]) return i - 1;
    return colors.length - 1;
  }

  // Split at gaps between *different* values. Ties always have the same fill.
  // For small or heavily repeated samples, fall back to the bounded scale.
  function localBreaks(sorted) {
    if (sorted.length < 8) return null;
    const gaps = [];
    for (let i = 1; i < sorted.length; i++) if (sorted[i] > sorted[i - 1]) gaps.push(i);
    if (gaps.length < 7) return null;
    const stops = [];
    let g = 0;
    for (let k = 1; k <= 7; k++) {
      const target = sorted.length * k / 8;
      const last = gaps.length - (8 - k);
      while (g < last && Math.abs(gaps[g + 1] - target) < Math.abs(gaps[g] - target)) g++;
      const j = gaps[g++];
      const a = sorted[j - 1], b = sorted[j];
      // Round in the gap only, so a neat tick can never reclassify an observation.
      const step = 10 ** Math.floor(Math.log10(b - a));
      stops.push(Math.max(a + Number.EPSILON, Math.min(b, Math.ceil(((a + b) / 2) / step) * step)));
    }
    return stops;
  }

  // Spatial hysteresis. Measure movement from a fixed geographic anchor, never
  // from the previous animation frame. Repainting the same frame cannot drift.
  function stabilityRadius(percentValue) {
    const s = percent(percentValue, 0) / 100;
    return s * (.4 + .5 * s);
  }

  function stableStops(anchor, view, signature, stops, strength, precision = 1) {
    const hold = stabilityRadius(strength);
    const next = { ...view, signature, stops };
    const fresh = { anchor: hold ? next : null, stops, blend: 1 };
    if (!hold || !anchor || anchor.signature !== signature || !view.w || !view.h) return fresh;
    const pan = Math.max(Math.abs(view.cx - anchor.cx) / anchor.w, Math.abs(view.cy - anchor.cy) / anchor.h);
    const zoom = Math.max(Math.abs(Math.log2(view.w / anchor.w)), Math.abs(Math.log2(view.h / anchor.h)));
    const delta = Math.max(pan, zoom * 1.8);
    // A stationary first load may acquire a better sample from pending shards.
    if (delta < 1e-8 || !Number.isFinite(delta)) return fresh;
    if (delta <= hold) return { anchor, stops: anchor.stops, blend: 0 };
    const t = (delta - hold) / (.08 + percent(strength, 0) * .0086);
    if (t >= 1) return fresh;
    const blend = t * t * (3 - 2 * t);
    // The same convex weight on every internal boundary preserves their order.
    const mixed = stops.map((v, i) => anchor.stops[i] * (1 - blend) + v * blend);
    const tidy = mixed.map(v => Math.round(v * precision) / precision);
    const ordered = tidy.every((v, i) => !i || v > tidy[i - 1]);
    return { anchor, stops: ordered ? tidy : mixed, blend };
  }

  function readScaleStops(raw, unit) {
    if (typeof raw !== "string" || raw.length > 150) return null;
    const parts = raw.split(",");
    if (parts.length !== 7 || !parts.every(s => /^-?\d{1,7}(?:\.\d{1,9})?$/.test(s))) return null;
    const stops = parts.map(Number);
    const cap = unit === "元/㎡" ? 2e6 : unit === "元/月" ? 1e6 : 1000;
    return stops.every((v, i) => Math.abs(v) <= cap && (!i || v > stops[i-1]) &&
      (cap <= 1000 || v > 0)) ? stops : null;
  }

  // One slot for every calendar month, including gaps. Months are YYYY-MM.
  function monthsEndingAt(last, size = 12) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(last)) return [];
    const end = Number(last.slice(0, 4)) * 12 + Number(last.slice(-2)) - 1;
    return Array.from({ length: size }, (_, i) => {
      const n = end - size + i + 1;
      return Math.floor(n / 12) + "-" + String(1 + n % 12).padStart(2, "0");
    });
  }

  function alignedTrends(series) {
    const data = series.map(rows => new Map(rows.filter(row => row[1] > 0).map(row => [row[0], row[1]])));
    const end = series.map(rows => rows.at(-1)?.[0]).filter(Boolean).sort().at(-1);
    const months = monthsEndingAt(end);
    const common = months.filter(m => data.length && data.every(values => values.has(m)));
    if (common.length < 2) return null;
    const range = months.slice(months.indexOf(common[0]), months.indexOf(common.at(-1)) + 1);
    const indices = data.map(row => range.map(m => row.has(m) ? Number((100 * row.get(m) / row.get(common[0])).toFixed(1)) : null));
    return { months: range, indices };
  }

  function trendValue(series, month, firstMonth, col, anchor, cumulative) {
    if (!series?.length) return null;
    const current = series.find(row => row[0] === month)?.[col];
    if (!(current > 0)) return null;
    if (cumulative) {
      const first = series.find(row => row[0] === firstMonth)?.[col];
      return first > 0 ? Number(((current / first - 1) * 100).toFixed(1)) : null;
    }
    const last = series.findLast(row => row[col] > 0)?.[col];
    return Math.round(current * (anchor && last ? anchor / last : 1));
  }

  // An unlisted polygon is an area estimate. Names, sizes and amenities do not
  // create a premium or a discount. Neighbouring observations have a bounded influence.
  function estimatePrice(base, point, pins, kmPerUnit, boards = [], evidence = null) {
    if (!Number.isFinite(base) || base <= 0) return null;
    // Mercator units differ by latitude. Inputs are already scoped to one
    // district. Fade smoothly to zero near 2 km so a map edge cannot set a price.
    let amount = Math.log(base);
    for (const [list, board] of [[boards, true], [pins, false]]) {
      let weight = 0, total = 0, max = 0, count = 0, nearest = Infinity;
      for (const item of list || []) {
        if (!item || !Number.isFinite(item.p) || item.p <= 0) continue;
        const d2 = (point.x - item.x) ** 2 + (point.y - item.y) ** 2;
        if (!(d2 * kmPerUnit * kmPerUnit < 4)) continue;
        const distance = Math.sqrt(d2) * kmPerUnit;
        const w = Math.min(1, (2 - distance) / .4) * Math.exp(-distance / (board ? .85 : .55));
        total += w * Math.log(Math.max(base * .5, Math.min(base * 2, item.p)));
        weight += w;
        max = Math.max(max, w);
        nearest = Math.min(nearest, distance);
        count++;
      }
      if (evidence) {
        evidence[board ? "boards" : "samples"] = count;
        if (!board && count) evidence.nearest = Math.round(nearest * 1000);
      }
      if (!weight) continue;
      // Keep a district prior and limit a lone price's influence. Averaging
      // log prices makes upward and downward price ratios comparable.
      const rest = weight - max;
      const blend = board ? Math.min(.64, weight / (weight + .45)) :
        Math.min(.84, weight / (weight + .35), (.31 * max + 1.6 * rest) / (1 + rest));
      amount += (total / weight - amount) * blend;
    }
    return Math.max(100, Math.round(Math.exp(amount) / 100) * 100);
  }

  // Reserve most of the track for the current interval. The short tails keep
  // access to the rest of the national domain even after zooming in.
  function sliderScale(min, max, low, high) {
    const start = Math.min(min, low), end = Math.max(max, high);
    if (![start, end, low, high].every(Number.isFinite) || high <= low) return null;
    const left = start === low ? 0 : 180, right = end === high ? 1000 : 820;
    const lerp = (x, a, b, c, d) => c + (x - a) / (b - a) * (d - c);
    const position = v => {
      if (v <= start) return 0;
      if (v >= end) return 1000;
      if (v < low) return Math.round(lerp(v, start, low, 0, left));
      if (v > high) return Math.round(lerp(v, high, end, right, 1000));
      return Math.round(lerp(v, low, high, left, right));
    };
    const value = p => {
      if (p < left) return lerp(Math.max(0, p), 0, left, start, low);
      if (p > right) return lerp(Math.min(1000, p), right, 1000, high, end);
      return lerp(p, left, right, low, high);
    };
    return { position, value };
  }

  function percent(value, fallback) {
    if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
    return Math.min(100, Math.max(0, Math.round(value)));
  }
  function withinLimits(r, limits) {
    if (limits.income != null && !(Number.isFinite(r.priceToIncome) && r.priceToIncome > 0 && r.priceToIncome <= limits.income)) return false;
    if (limits.yield != null && !(Number.isFinite(r.rentYield) && r.rentYield >= limits.yield)) return false;
    if (limits.drawdown != null && !(Number.isFinite(r.drawdownPct) && -r.drawdownPct >= limits.drawdown)) return false;
    return true;
  }

  return { withinLimits, badgeColors, priceColors, priceBreaks, quantile, median, bin, localBreaks, stabilityRadius, stableStops, readScaleStops, monthsEndingAt, alignedTrends, trendValue, estimatePrice, sliderScale, percent };
})();
if (typeof module !== "undefined" && module.exports) module.exports = AtlasMath;

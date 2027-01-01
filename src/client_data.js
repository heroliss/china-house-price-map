// Bounded requests for same-origin assets. Share work between the map, a deep link and
// the search panel. A bad response must not create a permanent empty cache or a render loop.
const assetQueue = new Map(), assetBackoff = new Map();
function assetPaused(url) {
  return (assetBackoff.get(url) || 0) > Date.now();
}

function loadAsset(url, validate = data => data != null) {
  if (assetQueue.has(url)) return assetQueue.get(url);
  if (assetPaused(url)) return Promise.resolve(null);
  const promise = (async () => {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(15000), cache: assetBackoff.has(url) ? "reload" : "default" });
      if (!response.ok) throw new Error("HTTP " + response.status);
      const payload = await response.json();
      if (!await validate(payload)) throw new Error("数据格式错误");
      assetBackoff.delete(url);
      return payload;
    } catch (err) {
      assetBackoff.set(url, Date.now() + 25000);
      console.warn("地图数据暂不可用", url, err.message);
      return null;
    } finally {
      assetQueue.delete(url);
    }
  })();
  assetQueue.set(url, promise);
  return promise;
}

function safeWorkerOrigin() {
  const raw = new URLSearchParams(location.search).get("worker");
  if (!raw) return "";
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:" || u.username || u.password || u.search || u.hash || u.pathname !== "/") return "";
    return u.origin;
  } catch (_) { return ""; }
}

// A URL parameter by itself cannot enable requests to a third-party server.
const optionalWorker = safeWorkerOrigin();
let liveExtras = false;
let extrasController = null;
const extrasToggle = document.getElementById("liveExtras");
function initExtrasControl() {
  const hint = document.getElementById("extrasHint");
  hint.textContent = "开启后，" + (optionalWorker ? "小区查询经 " + optionalWorker + "，" : "") +
    "浏览位置可能发送给地图与房产服务。仅本次生效。";
  extrasToggle.checked = false;
  extrasToggle.onchange = () => {
    liveExtras = extrasToggle.checked;
    extrasController?.abort();
    extrasController = liveExtras ? new AbortController() : null;
    if (liveExtras) {
      activePlateSlug = "";
      discoveredDistrictAttempted.clear();
      microGlobalPauseUntil = 0;
      microCellCooldown.clear();
      if (activeId) mountDistrictPlatesUI(placeById.get(activeId));
      scheduleTransform({ forceLabels: true });
      showToast("已允许按需补充附近数据");
    } else {
      clearTimeout(revGeoDwellTimer);
      microDetailQueue.length = 0;
      microDetailQueuedSet.clear();
      showToast("已停止新的外部附近查询");
    }
  };
}

function timedFetch(url, options = {}, duration = 12000) {
  if (!liveExtras || !extrasController) return Promise.reject(new Error("外部查询未启用"));
  const signal = AbortSignal.any([extrasController.signal, AbortSignal.timeout(duration)]);
  return fetch(url, { ...options, signal, credentials: "omit", referrerPolicy: "no-referrer" });
}

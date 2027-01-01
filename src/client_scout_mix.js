// 自选组合只影响当前页的设施显示，不新增筛房条件或保存用户位置。
let mixedKinds = new Set();
function scoutOptions() {
  return Object.entries(osmCatalog).filter(([k, st]) => st.group &&
    (scoutGroup === "mix" ? mixedKinds.has(k) : scoutGroup === "all" || st.group === scoutGroup));
}
function scoutCategoryKey() {
  return scoutGroup === "mix" ? ["mix", ...mixedKinds].join(".") : scoutGroup;
}
function scoutCategoryTitle() {
  return scoutGroup === "mix" ? "自选 " + mixedKinds.size + " 类" : scoutGroups[scoutGroup][0];
}
function mixDescription() {
  const groups = new Set([...mixedKinds].map(k => osmCatalog[k].group));
  const notes = ["点图例可单看一类，再点恢复组合。"];
  if (groups.has("environment")) notes.push("设施位置不能说明噪声或排放情况。");
  if (groups.has("study")) notes.push("学校位置不代表招生范围。");
  if (groups.has("transit")) notes.push("站点距离为直线距离，请核实入口和路线。");
  if (groups.has("nature")) notes.push("景点位置不代表从房间可见。");
  return notes.join("");
}
function applyScoutMix(kinds, focus = "", fromLink = false) {
  const choices = new Set(kinds);
  const ordered = Object.keys(osmCatalog).filter(k => osmCatalog[k].group && choices.has(k));
  if (!ordered.length || ordered.length !== kinds.length || (focus && !choices.has(focus))) return;
  mixedKinds = new Set(ordered);
  setScoutFilter("mix", focus, fromLink);
}
function initScoutMix() {
  const dialog = scoutNode("scoutMix"), start = scoutNode("scoutMixOpen");
  const list = scoutNode("scoutMixList"), apply = scoutNode("scoutMixApply");
  const clear = scoutNode("scoutMixClear"), total = scoutNode("scoutMixCount");
  const presets = [...dialog.querySelectorAll("[data-mix-kinds]")];
  let pending;
  function repaint() {
    for (const b of list.querySelectorAll("[data-mix-kind]")) {
      b.setAttribute("aria-pressed", String(pending.has(b.dataset.mixKind)));
    }
    for (const b of list.querySelectorAll("[data-mix-group]")) {
      const keys = b.dataset.mixGroup.split(" ");
      const n = keys.filter(k => pending.has(k)).length;
      const title = b.querySelector("strong").textContent;
      const action = n === keys.length ? "移除" : "全选";
      b.querySelector("small").textContent = action + " " + keys.length;
      b.setAttribute("aria-label", `${action}${title}，已选 ${n} 类，共 ${keys.length} 类`);
    }
    for (const b of presets) {
      const keys = b.dataset.mixKinds.split(" ");
      b.setAttribute("aria-pressed", String(keys.length === pending.size && keys.every(k => pending.has(k))));
    }
    apply.disabled = clear.disabled = !pending.size;
    total.textContent = pending.size ? "已选 " + pending.size + " 类" : "请至少选一类";
  }
  start.onclick = () => {
    const { counts } = scoutInView(visibleContentBounds());
    const initial = scoutKind && osmCatalog[scoutKind]?.group ? [scoutKind] :
      scoutGroup === "all" ? ["exit", "bus", "market", "shop", "park", "hospital"] :
        scoutOptions().map(([k]) => k);
    pending = new Set(mixedKinds.size ? mixedKinds : initial);
    list.innerHTML = Object.entries(scoutGroups).map(([group, [name]]) => {
      const options = Object.entries(osmCatalog).filter(([, st]) => st.group === group);
      if (!options.length) return "";
      const keys = options.map(([k]) => k).join(" ");
      const header = `<h3><button type="button" data-mix-group="${keys}"><strong>${name}</strong><small></small></button></h3>`;
      return `<section aria-label="${name}">${header}<div>` + options.map(([kind, st]) => {
        const n = counts.get(kind) || 0;
        const description = n ? "视野内 " + n + " 处" : "当前视野暂未收录，仍可选择";
        return `<button type="button" data-mix-kind="${kind}" title="${st.label} · ${description}" aria-label="${st.label}，${description}">${scoutBadge(kind)}<span>${st.short}</span></button>`;
      }).join("") + "</div></section>";
    }).join("");
    repaint();
    dialog.showModal();
    list.scrollTop = 0;
    (presets.find(b => b.getAttribute("aria-pressed") === "true") || presets[0]).focus({ preventScroll: true });
  };
  for (const b of presets) b.onclick = () => {
    pending = new Set(b.dataset.mixKinds.split(" "));
    repaint();
  };
  list.onclick = event => {
    const group = event.target.closest("[data-mix-group]")?.dataset.mixGroup;
    if (group) {
      const keys = group.split(" ");
      const remove = keys.every(k => pending.has(k));
      for (const k of keys) {
        if (remove) pending.delete(k);
        else pending.add(k);
      }
      repaint();
      return;
    }
    const kind = event.target.closest("[data-mix-kind]")?.dataset.mixKind;
    if (!kind) return;
    if (pending.has(kind)) pending.delete(kind);
    else pending.add(kind);
    repaint();
  };
  clear.onclick = () => {
    pending.clear();
    repaint();
    list.querySelector("[data-mix-kind]")?.focus();
  };
  scoutNode("scoutMixCancel").onclick = () => dialog.close();
  apply.onclick = () => {
    if (!pending.size) return;
    dialog.close();
    applyScoutMix([...pending]);
    start.focus({ preventScroll: true });
    start.scrollIntoView({ block: "nearest" });
  };
}

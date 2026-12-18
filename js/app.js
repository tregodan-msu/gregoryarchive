// Public viewer for an archive. Field names, labels and views come from the site config.
import { applyPhotoTheme, VIEW } from "./data.js?v=7b9413c31c";
import { addBase, areaMatcher } from "./maps.js?v=7b9413c31c";
import { CFG, ROLE, GROUP, NOUN, LINK_PATH, label, titleOf, captionOf, thumbImgs, loadThumbs, loadArchive, thumbUrl, fullUrl, downloadUrl, attachFallback,
  getValue, valuesOf, sortKeyFor, DERIVED, uri, boxPhoto, fmtYear, parseYearInput, toCSV, download, esc, fmtN, debounce, rooted } from "./data.js?v=7b9413c31c";
import { Lightbox } from "./lightbox.js?v=7b9413c31c";
import { Linked } from "./linked.js?v=7b9413c31c";
import { hasText, textReady, loadText, searchable, addTextFields } from "./fulltext.js?v=7b9413c31c";
import { ChartsView } from "./chartsview.js?v=7b9413c31c";
import { Suggest } from "./suggest.js?v=7b9413c31c";
import { TableView, columnSort, valueOf } from "./table.js?v=7b9413c31c";
import { numKey, hasObjects, objectOf, group, describe, setRecords, setLinks } from "./objects.js?v=7b9413c31c";
import { Filters, RANGES, RANGE_KEYS, rangeOn, inRange, rangeFields, spanChips, pickSpan, readRange } from "./filters.js?v=7b9413c31c";

const $ = (s, el = document) => el.querySelector(s);
const VIEWS = (CFG.views || ["gallery", "table", "charts"]).filter((v) => v !== "boxes" || GROUP).filter((v) => v !== "map" || ROLE.geo || CFG.map);
// Combined site: a collection can have a view of its own that shows its groups by their covers (Notebooks). Which ones:
// "shelf" in that collection's site.json "group"; build.py puts them in CFG.shelves. The view's name is the collection's key.
const SHELVES = CFG.shelves || [];
const shelfOf = (view) => SHELVES.find((s) => s.view === view);
VIEWS.splice(1, 0, ...SHELVES.map((s) => s.view));
const GROUPABLE = CFG.groupable || [];
const SORT_LIST = CFG.sorts || [["box", "Catalogue order"], ["title", "Title A–Z"]];
const DEF_SORT = SORT_LIST[0][0], DEF_GROUP = GROUP ? GROUP.field : GROUPABLE[0] || "";
const ONE = NOUN.one, MANY = NOUN.many, G_ONE = (GROUP && GROUP.items && GROUP.items[0]) || ONE, G_MANY = (GROUP && GROUP.items && GROUP.items[1]) || MANY, Cap = (w) => w[0].toUpperCase() + w.slice(1);
const SITE_TITLE = CFG.pageTitle || CFG.siteTitle;
const VN = CFG.names || {}; // view names set in the site's editor (Tools → Names of views), saved as sites/<site>/names.json

let DB = null;
let filtered = [];
let objects = null;  // gallery, one result per object: the groups in "filtered" (objects.js)
const S = {
  view: "gallery", mode: "boxes", q: "", f: {}, geo: false, ...Object.fromEntries(RANGE_KEYS.map((k) => [k, null])),
  sort: DEF_SORT, size: 200, group: DEF_GROUP, id: null, src: null, charts: null, ft: false, obj: hasObjects(),
};
// Combined site: records come from several collections (r._src). A link may name the collection (#colorslides/<ID>).
const SOURCES = CFG.hubSources || [];
const isOpen = (r) => r._id === S.id && (!S.src || !r._src || r._src === S.src);

// ------------------------------------------------------------------ URL state
// An ID that was merged into another record (the records' "Former IDs" column) still opens that record.
const currentId = (id) => (id && DB && DB.aliases && DB.aliases[id]) || id;
function readHash() {
  const h = decodeURIComponent(location.hash.slice(1));
  const slide = h.match(new RegExp("^(slide|" + [LINK_PATH, ...SOURCES].join("|") + ")\\/([^/?]+)$"));
  if (slide) { S.view = "gallery"; S.id = currentId(slide[2]); S.src = SOURCES.includes(slide[1]) ? slide[1] : null; return; }
  const [view, qs] = location.hash.slice(1).split("?");
  const p = new URLSearchParams(qs || "");
  S.view = view === "board" ? "boxes" : VIEWS.includes(view) ? view : VIEWS[0];
  S.mode = view === "board" ? "board" : p.get("mode") || "boxes";
  S.q = p.get("q") || "";
  S.f = {};
  for (const [k, v] of p) if (k.startsWith("f.")) (S.f[k.slice(2)] ||= new Set()).add(v);
  if (shelfOf(S.view)) setFilter(CFG.typeField, shelfOf(S.view).type);
  const yr = (k) => (p.has(k) ? parseInt(p.get(k), 10) : null);
  for (const k of RANGE_KEYS) S[k] = yr(k);
  S.geo = p.get("geo") === "1";
  S.sort = p.get("sort") || DEF_SORT;
  S.cols = p.get("cols") ? p.get("cols").split("|") : null; S.colsFor = null;
  S.group = p.get("group") || DEF_GROUP;
  S.size = +(p.get("size") || 200);
  S.id = currentId(p.get("id"));
  S.src = p.get("src");
  S.charts = p.get("charts");
  S.ft = hasText() && p.get("ft") !== "0";  // on unless switched off
  S.obj = hasObjects() && p.get("obj") !== "0";
}
function hashString() {
  const p = new URLSearchParams();
  if (S.view === "boxes" && S.mode !== "boxes") p.set("mode", S.mode);
  if (S.q) p.set("q", S.q);
  if (hasText() && !S.ft) p.set("ft", "0");
  if (hasObjects() && !S.obj) p.set("obj", "0");
  for (const [k, set] of Object.entries(S.f)) for (const v of set) p.append("f." + k, v);
  for (const k of RANGE_KEYS) if (S[k] != null) p.set(k, S[k]);
  if (S.geo) p.set("geo", "1");
  if (S.sort !== DEF_SORT) p.set("sort", S.sort);
  if (S.view === "table" && table && table.linkCols()) p.set("cols", table.linkCols());
  if (S.view === "boxes" && S.mode === "board" && S.group !== DEF_GROUP) p.set("group", S.group);
  if (S.size !== 200) p.set("size", S.size);
  if (S.id) p.set("id", S.id);
  if (S.id && S.src) p.set("src", S.src);
  if (S.view === "charts" && S.charts) p.set("charts", S.charts);
  const qs = p.toString();
  return "#" + S.view + (qs ? "?" + qs : "");
}
let writingHash = false;
function writeHash(push) {
  const h = hashString();
  if (h === location.hash) return;
  writingHash = true;
  history[push ? "pushState" : "replaceState"](null, "", h);
  writingHash = false;
}

// ------------------------------------------------------------------ filtering
// An artifact number typed in the search box ("IRP 69-245", "ia1419") is that object however it is written: it always matches, and
// comes before the records that only mention it. CFG.numberSame: prefixes the team wrote for another series (IRP = IPR).
const NUM_FIELDS = ["_id", ROLE.title, ROLE.id, "Inventory number", "INVENTORY NUMBER"];
const isNumber = (q) => /^[A-Za-zΣ]{1,4}[\s_-]*\d[\d\s_-]*[a-z]?$/i.test(q);
let numQ = null, numFound = null;  // the last number looked for: {exact: is this record that object?, names: does this text name it?}
function exactTest() {
  if (!DB || !isNumber(S.q)) return null;
  if (numQ === S.q) return numFound;
  numQ = S.q; const k = numKey(S.q);
  const exact = (r) => (r._nums ??= new Set(NUM_FIELDS.map((f) => r[f]).filter((v) => v && String(v).length < 40).map(numKey))).has(k);
  if (!DB.records.some(exact)) return (numFound = null);  // no such object: an ordinary search
  const [head, ...rest] = k.toLowerCase().split(" "), ways = [head, ...Object.entries(CFG.numberSame || {}).filter(([, v]) => v.toLowerCase() === head).map(([x]) => x.toLowerCase())];
  const rx = new RegExp(`(?<![a-zσ])(?:${ways.join("|")})${rest.map((x) => "[\\s._-]*0*" + x).join("")}(?!\\d)`);
  return (numFound = { exact, names: (t) => rx.test(t) });
}
function searchTest() {
  const toks = S.q.toLowerCase().split(/\s+/).filter(Boolean), ft = S.ft && textReady(), num = exactTest();
  if (num) return (r) => num.exact(r) || num.names(r._text) || (ft && num.names(r._full ??= searchable(r)));  // "IC 950" is one thing, not "ic" and "950"
  return (r) => {
    for (const t of toks) if (!r._text.includes(t) && !(ft && (r._full ??= searchable(r)).includes(t))) return false;
    return true;
  };
}
function makeTest(skipFacet, noWords) {
  const facets = Object.entries(S.f).filter(([k, s]) => s.size && k !== skipFacet), words = noWords ? () => true : searchTest(), ranges = RANGES.filter((g) => g.key !== skipFacet && rangeOn(S, g));
  return (r) => {
    for (const [k, s] of facets) if (!valuesOf(r, k).some((v) => s.has(v))) return false;
    for (const g of ranges) if (!inRange(S, g, r)) return false;
    return !(S.geo && r._lat == null) && words(r);
  };
}
// Sort keys used in site.json "sorts": box (catalogue order), title, subjOld/subjNew (main date),
// photoOld/photoNew (created date), loc (location), "f:<field>" (A–Z) and "n:<field>" (numeric).
const CF = ROLE.created ? ROLE.created.field : "";
const byText = (f) => (a, b) => (a[f] || "~").localeCompare(b[f] || "~", undefined, { numeric: true });
const byNum = (f) => { const n = (r) => { const v = parseFloat(r[f]); return Number.isFinite(v) ? v : 1e12; }; return (a, b) => n(a) - n(b); };
const SORTS = {
  box: null,
  title: (a, b) => titleOf(a).localeCompare(titleOf(b), undefined, { numeric: true }),
  subjOld: (a, b) => (a._sy ?? 1e9) - (b._sy ?? 1e9),
  subjNew: (a, b) => (b._sy ?? -1e9) - (a._sy ?? -1e9),
  photoOld: (a, b) => (a._cy ?? 1e9) - (b._cy ?? 1e9) || (a[CF] || "").localeCompare(b[CF] || ""),
  photoNew: (a, b) => (b._cy ?? -1e9) - (a._cy ?? -1e9) || (b[CF] || "").localeCompare(a[CF] || ""),
  loc: byText(ROLE.location),
};
for (const [k] of SORT_LIST) if (!(k in SORTS)) SORTS[k] = k.startsWith("n:") ? byNum(k.slice(2)) : k.startsWith("f:") ? byText(k.slice(2)) : null;
// the sort menu, plus the column sorted by a click on its heading in the table
const sortList = () => { const m = /^([cd]):(.+)$/.exec(S.sort); return m ? [...SORT_LIST, [S.sort, `${label(m[2])} ${m[1] === "c" ? "▲" : "▼"}`]] : SORT_LIST; };
function sortMenu() { const h = sortList().map(([k, l]) => `<option value="${esc(k)}">${esc(l)}</option>`).join(""), el = $("#sort"); if (el.dataset.h !== h) { el.dataset.h = h; el.innerHTML = h; } }
function recompute() {
  filtered = DB.records.filter(makeTest());
  // sorted by a column that none of these records have (another type was chosen): back to the usual order
  if (filtered.length && /^[cd]:/.test(S.sort) && !filtered.some((r) => valueOf(r, S.sort.slice(2)))) S.sort = DEF_SORT;
  const by = SORTS[S.sort] || columnSort(S.sort, filtered);
  if (by) filtered.sort((a, b) => by(a, b) || a._i - b._i);
  if (S.view === "table" && S.sort === DEF_SORT && table) filtered = [...filtered.filter((r) => !table.bare(r)), ...filtered.filter((r) => table.bare(r))];
  const exact = exactTest()?.exact;
  if (exact) { const first = filtered.filter(exact); if (first.length) filtered = first.concat(filtered.filter((r) => !exact(r))); }
  objects = null;  // in the gallery only; the arrows of the viewer then go through one object's scans before the next object
  if (hasObjects() && S.view === "gallery") { const g = group(filtered); objects = { ...g, on: S.obj }; if (S.obj) filtered = g.list; }
}
function setFilter(field, value) { S.f[field] = new Set([value]); }

// ------------------------------------------------------------------ filter bar (dropdowns with search) and the panel with all filters
let filters = null;  // made once the records are in
// The Type bar: every type as a button, always visible. A click switches that type on or off (several can be on);
// with none on, every type is shown. The counts follow the other filters.
function renderTypeBar() {
  const bar = $("#typebar"), T = CFG.typeField;
  if (!bar || !T || !DB.fields.includes(T)) return;
  const t = makeTest(T), counts = new Map();
  for (const r of DB.records) { const v = getValue(r, T); if (v && !counts.has(v)) counts.set(v, 0); }
  for (const r of DB.records) if (t(r)) { const v = getValue(r, T); if (v) counts.set(v, counts.get(v) + 1); }
  const sel = S.f[T] || new Set();
  bar.innerHTML = `<span class="flabel">${esc(label(T))}</span>` + [...counts].sort((a, b) => a[0].localeCompare(b[0])).map(([v, n]) =>
    `<button class="tbtn ${sel.has(v) ? "on" : ""}" data-type="${esc(v)}" aria-pressed="${sel.has(v)}">${esc(v)}<small>${fmtN(n)}</small></button>`).join("");
  bar.hidden = false;
  if (!bar.dataset.bound) {
    bar.dataset.bound = "1";
    bar.addEventListener("click", (e) => {
      const b = e.target.closest("[data-type]"); if (!b) return;
      const set = (S.f[T] ||= new Set()), v = b.dataset.type;
      set.has(v) ? set.delete(v) : set.add(v);
      if (!set.size) delete S.f[T];
      const shelf = shelfOf(S.view);  // a collection's own view shows only that collection
      if (shelf && !(set.size === 1 && set.has(shelf.type))) S.view = "gallery";
      closePop(); update({ push: true }); if (filters.isOpen) { filters.body(); filters.place(); }
    });
  }
}
function renderFilterBar() {
  if (!filters) return;
  renderTypeBar();
  const btn = (key, label, n) => `<button class="fbtn ${n ? "on" : ""}" data-pop="${esc(key)}" aria-haspopup="true">${esc(label)}${n ? `<b>${n}</b>` : ""}<span class="caret">▾</span></button>`;
  const T = CFG.typeField, n = chips().filter((c) => c.f !== T && c.k !== "q").length;
  $("#filters").innerHTML =
    `<button class="fbtn mega-btn ${filters.isOpen ? "open" : ""} ${n ? "on" : ""}" data-mega aria-expanded="${filters.isOpen}" aria-controls="mega"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M7 12h10M10 18h4"/></svg><span class="w-d">All filters</span><span class="w-p">Filters</span>${n ? `<b>${n}</b>` : ""}</button>` +
    filters.main().map((f) => (f.key ? btn(f.key, f.label, rangeOn(S, f) ? 1 : 0) : btn(f, label(f), S.f[f]?.size || 0))).join("");
  // what is on, in words, each removable (the type shows in the bar above)
  const on = chips().filter((c) => !T || c.f !== T);
  $("#chips").innerHTML = on.length ? on.map((c) => `<button class="chip" data-chip="${esc(c.k)}" aria-label="Remove ${esc(c.label)}">${esc(c.label)}<span aria-hidden="true">×</span></button>`).join("") + `<button class="link" data-clearall>Clear all</button>` : "";
  $("#chips").hidden = !on.length;
  const per = objects && objects.on && objects.dup, allObj = per && filtered.every(objectOf);
  for (const el of document.querySelectorAll(".objsw.wide, .objsw.narrow")) el.remove();
  if (objects && objects.dup) {  // the switch: beside the types, on a phone with the filters that are on (and in the Filters sheet)
    $("#typebar").insertAdjacentHTML("beforeend", objSwitch("wide"));
    if (on.length) $("#chips").insertAdjacentHTML("afterbegin", objSwitch("narrow"));
  }
  $("#count").innerHTML = (per ? `<b>${fmtN(objects.groups.length)}</b><span class="of"> ${allObj ? (objects.groups.length === 1 ? "object" : "objects") : "results"} · ${fmtN(filtered.length)} records</span>`
    : `<b>${fmtN(filtered.length)}</b><span class="of"> of ${fmtN(DB.records.length)}</span>`) + `${S.q && S.ft && textWait ? " · reading the texts…" : ""}`;
}
// every filter that is on, as {k: key to remove it by, label, f: field}; the viewer's own bar shows the same list
function chips() {
  const out = [];
  if (S.q) out.push({ k: "q", label: `“${S.q}”` });
  for (const [f, set] of Object.entries(S.f)) for (const v of set) out.push({ k: "f\u0001" + f + "\u0001" + v, f, label: f === CFG.typeField || (GROUP && f === GROUP.field) ? v : `${label(f)}: ${v}` });
  for (const g of RANGES) if (rangeOn(S, g)) out.push({ k: g.key, label: `${g.label}: ${S[g.a] != null && S[g.a] === S[g.b] ? fmtYear(S[g.a]) : `${S[g.a] != null ? fmtYear(S[g.a]) : "…"}–${S[g.b] != null ? fmtYear(S[g.b]) : "…"}`}` });
  if (S.geo) out.push({ k: "geo", label: "With map location" });
  return out;
}
function dropChip(k) {
  const g = RANGES.find((x) => x.key === k);
  if (k === "q") S.q = ""; else if (k === "geo") S.geo = false; else if (g) S[g.a] = S[g.b] = null;
  else { const [, f, v] = k.split("\u0001"); if (S.f[f]) { S.f[f].delete(v); if (!S.f[f].size) delete S.f[f]; } }
}
const clearAll = () => Object.assign(S, { q: "", f: {}, geo: false, ...Object.fromEntries(RANGE_KEYS.map((k) => [k, null])) });

const objSwitch = (cls) => objects && objects.dup ? `<span class="objsw seg ${cls}" role="group" aria-label="One result per">${[[1, "Objects", "One result per object: its cards, drawings and coin record together"], [0, "All records", "Every card, drawing and coin record on its own"]].map(([v, t, tip]) => `<button data-obj="${v}" class="${!!v === S.obj ? "on" : ""}" aria-pressed="${!!v === S.obj}" title="${tip}">${t}</button>`).join("")}</span>` : "";

let popKey = null, popQuery = "";
function openPop(key, anchor) {
  filters.hide();
  popKey = key; popQuery = "";
  const pop = $("#pop"); pop.hidden = false;
  const b = (anchor || $(`[data-pop="${CSS.escape(key)}"]`)).getBoundingClientRect();
  pop.style.left = Math.max(8, Math.min(b.left, innerWidth - 330)) + "px";
  pop.style.top = b.bottom + 6 + "px";
  renderPop(true);
}
function closePop() { popKey = null; $("#pop").hidden = true; }
function renderPop(focus) {
  const pop = $("#pop");
  if (!popKey) return;
  const range = RANGES.find((g) => g.key === popKey);
  if (range) {
    pop.dataset.field = popKey; const counted = filters.counts([]);
    pop.innerHTML = `<div class="pop-h">${esc(range.label)}</div>${rangeFields(S, range)}${spanChips(S, range, counted.spans.get(range.key), counted.years.get(range.key))}
      ${ROLE.geo && range === RANGES[0] ? `<label class="check"><input type="checkbox" id="geoOnly" ${S.geo ? "checked" : ""}> Only ${MANY} with a map location</label>` : ""}
      <div class="pop-f"><button class="link" data-popclear>Clear</button></div>`;
    if (focus) pop.querySelector("input")?.focus();
    return;
  }
  const field = popKey, t = makeTest(field), counts = new Map();
  for (const r of DB.records) if (t(r)) for (const v of valuesOf(r, field)) if (v) counts.set(v, (counts.get(v) || 0) + 1);
  const sel = S.f[field] || new Set();
  const sk = sortKeyFor(field);
  let items = [...counts];
  items.sort(GROUP && field === GROUP.field && sk ? (a, b) => sk(a[0]) - sk(b[0]) || a[0].localeCompare(b[0]) : (a, b) => b[1] - a[1]);
  for (const v of sel) if (!counts.has(v)) items.unshift([v, 0]);
  const q = popQuery.toLowerCase();
  const shown = (q ? items.filter(([v]) => v.toLowerCase().includes(q)) : items);
  const selFirst = shown.filter(([v]) => sel.has(v)).concat(shown.filter(([v]) => !sel.has(v)));
  const list = selFirst.slice(0, 300);
  if (!pop.querySelector(".pop-q") || pop.dataset.field !== field) {
    pop.dataset.field = field;
    pop.innerHTML = `<div class="pop-h">${esc(label(field))}<span>${fmtN(counts.size)} values</span></div>
      <input class="pop-q" placeholder="Search ${esc(label(field).toLowerCase())}…" autocomplete="off">
      <ul class="pop-list"></ul>
      <div class="pop-f"><button class="link" data-popclear>Clear</button><span class="muted small pop-n"></span></div>`;
    if (focus) pop.querySelector(".pop-q").focus();
  }
  pop.querySelector(".pop-list").innerHTML = list.map(([v, n]) => `<li><label><input type="checkbox" value="${esc(v)}" ${sel.has(v) ? "checked" : ""}><span class="fv">${esc(v)}</span><span class="fn">${fmtN(n)}</span></label></li>`).join("") || `<li class="muted small">No matches</li>`;
  pop.querySelector(".pop-n").textContent = shown.length > 300 ? `Showing 300 of ${fmtN(shown.length)} — search to narrow` : sel.size ? `${sel.size} selected` : "";
}
function bindPop() {
  const pop = $("#pop");
  $("#filters").addEventListener("click", (e) => {
    if (e.target.closest("[data-mega]")) { e.stopPropagation(); closePop(); filters.isOpen ? filters.hide() : filters.show(); return; }
    const b = e.target.closest("[data-pop]");
    if (b) { e.stopPropagation(); popKey === b.dataset.pop ? closePop() : openPop(b.dataset.pop, b); }
  });
  for (const id of ["#typebar", "#chips", "#mega"]) $(id).addEventListener("click", (e) => {
    const b = e.target.closest("[data-obj]"); if (!b) return;
    S.obj = b.dataset.obj === "1"; update({ push: true }); if (filters.isOpen) filters.body();
  }, true);
  $("#chips").addEventListener("click", (e) => {
    const c = e.target.closest("[data-chip]");
    if (c) dropChip(c.dataset.chip); else if (e.target.closest("[data-clearall]")) clearAll(); else return;
    update({ push: true }); if (filters.isOpen) filters.body();
  });
  pop.addEventListener("click", (e) => {
    e.stopPropagation();
    const sp = e.target.closest("[data-span]");
    if (sp) { pickSpan(S, sp); update(); renderPop(); return; }
    if (e.target.closest("[data-popclear]")) {
      const g = RANGES.find((x) => x.key === popKey);
      if (g) { S[g.a] = S[g.b] = null; if (g === RANGES[0]) S.geo = false; } else delete S.f[popKey];
      update(); renderPop();
    }
  });
  pop.addEventListener("change", (e) => {
    if (e.target.id === "geoOnly") { S.geo = e.target.checked; return update(); }
    if (readRange(S, e.target)) { update(); const k = popKey; setTimeout(() => popKey === k && renderPop(), 250); return; }
    const cb = e.target.closest(".pop-list input[type=checkbox]"); if (!cb) return;
    const set = (S.f[popKey] ||= new Set());
    cb.checked ? set.add(cb.value) : set.delete(cb.value);
    if (!set.size) delete S.f[popKey];
    update(); renderPop();
  });
  pop.addEventListener("input", debounce((e) => { if (e.target.matches(".pop-q")) { popQuery = e.target.value; renderPop(); } }, 120));
  pop.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.dataset.year) e.target.blur(); if (e.key === "Escape") closePop(); });
  document.addEventListener("click", (e) => { if (!popKey) return; if (!e.target.closest("#pop") && !e.target.closest("[data-pop]")) closePop(); });
  addEventListener("resize", () => closePop());
}

// What is written on the cards and pages is searched with the other fields. It is fetched once the records show; "Full text" in
// the search box leaves it out (only the catalog's own fields are searched then), and tries again if it couldn't be loaded.
let textWait = false, textAdded = false;
async function getText() {
  if (!hasText() || textAdded) return textAdded;
  const b = $("#ft"); textWait = true; b.classList.add("wait");
  try { await loadText(); if (!textAdded) { addTextFields(DB); textAdded = true; } }
  catch { b.title = "The texts couldn’t be loaded. Click to try again."; }
  textWait = false; b.classList.remove("wait");
  if ((S.q && S.ft) || S.view === "table") update({ keepScroll: true }); else syncInputs();
  if (lb.rec && !lb.el.hidden) lb.renderInfo(true);
  return textAdded;
}
function syncInputs() {
  if (hasText()) {
    const b = $("#ft"), on = S.ft && (textWait || textAdded); b.classList.toggle("on", on); b.setAttribute("aria-pressed", on);
    if (textAdded) b.title = S.ft ? "Searching what is written on the cards and pages too. Click to search the catalog fields only" : "Search what is written on the cards and pages too";
  }
  if ($("#q").value.trim() !== S.q) $("#q").value = S.q;  // not while typing: it would take away the space just typed
  sortMenu(); $("#sort").value = S.sort; $("#size").value = S.size;
  document.querySelectorAll("#views a").forEach((a) => a.classList.toggle("on", a.dataset.v === S.view));
  const tab = document.querySelector("#views a.on"), strip = $("#views");  // phones: the tab row scrolls, keep the current tab in sight
  if (tab && strip.scrollWidth > strip.clientWidth) strip.scrollLeft = tab.offsetLeft - (strip.clientWidth - tab.offsetWidth) / 2;
  $("#sizeCtl").hidden = S.view !== "gallery";
  $("#colsBtn").hidden = S.view !== "table"; $('[data-x="table"]').hidden = S.view !== "table"; if (S.view !== "table") table?.leave();
  $("#sortCtl").hidden = !["gallery", "table", "boxes"].includes(S.view);
}

// ------------------------------------------------------------------ update cycle
let currentView = null;
function update({ push = false, keepScroll = false } = {}) {
  const sh = shelfOf(S.view); if (sh && !S.f[CFG.typeField]) setFilter(CFG.typeField, sh.type);  // also after "Clear filters"
  recompute();
  syncInputs(); renderFilterBar();
  writeHash(push);
  renderView(keepScroll);
}
function renderView(keepScroll) {
  const view = $("#view");
  if (currentView && currentView.destroy) currentView.destroy();
  view.className = "view view-" + S.view + (shelfOf(S.view) ? " view-shelf" : "");
  currentView = ({ gallery: Gallery, boxes: Boxes, shelf: Shelf, table: Table, map: MapView, charts: Charts })[shelfOf(S.view) ? "shelf" : S.view](view, keepScroll);
}
function openRecord(list, idx) { S.id = list[idx]._id; S.src = (SOURCES.length && list[idx]._src) || null; writeHash(); lb.open(list, idx); }
// Filters and sort changed inside the viewer are the page's own (S): the gallery behind follows, and so does the link.
function viewerChange(fn) { fn(); if (S.view === "charts") S.view = "gallery"; update({ push: true }); return filtered; }
const lb = new Lightbox({
  onClose: () => { S.id = null; writeHash(); document.title = SITE_TITLE; },
  onIndex: (r) => { S.id = r._id; S.src = (SOURCES.length && r._src) || null; writeHash(); document.title = `${titleOf(r)} — ${CFG.siteTitle}`; },
  onJump: () => history.pushState(null, "", location.hash),  // a linked record is a step of its own, so the browser's Back returns too
  words: () => S.q.toLowerCase().split(/\s+/).filter(Boolean),
  set: {
    get sorts() { return sortList(); }, sort: () => S.sort,
    setSort: (k) => viewerChange(() => { S.sort = k; }),
    // a linked value narrows what is already filtered (other filters stay; this field becomes just this value)
    filter: (field, value) => viewerChange(() => setFilter(field, value)),
    chips, remove: (k) => viewerChange(() => dropChip(k)), clear: () => viewerChange(clearAll),
  },
});
// Nothing found: which filter stands in the way, each with a button that takes it off and says what that gives
function empty() {
  const keep = { ...S }, f = S.f, ways = [];
  if (chips().length > 1) for (const c of chips()) {
    S.f = Object.fromEntries(Object.entries(f).map(([k, v]) => [k, new Set(v)]));
    dropChip(c.k); const t = makeTest(); let n = 0; for (const r of DB.records) if (t(r)) n++;
    Object.assign(S, keep); S.f = f;
    if (n) ways.push([c, n]);
  }
  return `<div class="empty"><h3>No ${MANY} match</h3><p>${ways.length ? "Nothing has all of these together. Take one off:" : "Try removing a filter or searching for something broader."}</p>
    ${ways.sort((a, b) => b[1] - a[1]).map(([c, n]) => `<button class="btn" data-drop="${esc(c.k)}">Without ${esc(c.label)} <small>${fmtN(n)} ${n === 1 ? ONE : MANY}</small></button>`).join("")}
    <button class="${ways.length ? "link" : "btn"}" data-drop="">Clear all filters</button></div>`;
}

// ------------------------------------------------------------------ Gallery (virtualized)
function Gallery(root, keepScroll, list = filtered) {
  const prev = keepScroll ? Gallery.scroll || 0 : 0;
  root.innerHTML = list.length ? `<div class="vscroll"><div class="vinner"></div></div>` : empty();
  if (!list.length) return {};
  const sc = $(".vscroll", root), inner = $(".vinner", root), live = new Map();
  const groups = objects && objects.on && list === filtered ? objects.groups : null, N = groups ? groups.length : list.length;
  const GAP = 14, CAP = groups && list.some(objectOf) ? 72 : 52;
  let cols, cw, ch;
  const layout = () => {
    const w = sc.clientWidth - GAP;
    cols = Math.max(1, Math.floor(w / (S.size + GAP)));
    cw = (w - GAP * cols) / cols; ch = cw * 0.78 + CAP;
    inner.style.height = Math.ceil(N / cols) * (ch + GAP) + GAP + "px";
    for (const [, el] of live) el.remove(); live.clear(); draw();
  };
  const draw = () => {
    const top = sc.scrollTop, h = sc.clientHeight;
    const r0 = Math.max(0, Math.floor(top / (ch + GAP)) - 2), r1 = Math.ceil((top + h) / (ch + GAP)) + 2;
    const i0 = r0 * cols, i1 = Math.min(N, r1 * cols);
    for (const [i, el] of live) if (i < i0 || i >= i1) { el.remove(); live.delete(i); }
    const frag = document.createDocumentFragment();
    for (let i = i0; i < i1; i++) {
      if (live.has(i)) continue;
      const g = groups && groups[i], r = list[g ? g.at : i], o = g && g.key ? describe(r) : null, el = document.createElement("button");
      el.className = "card" + (o ? " obj" : "") + (g && g.n > 1 ? " stack" : ""); el.dataset.i = g ? g.at : i;
      el.style.cssText = `left:${GAP + (i % cols) * (cw + GAP)}px;top:${GAP + Math.floor(i / cols) * (ch + GAP)}px;width:${cw}px;height:${ch}px`;
      el.innerHTML = `<div class="thumb${CFG.cardPair ? " pair" : ""}">${thumbImgs(r)}</div>` + (g && g.n > 1 ? `<span class="nsc" title="${g.n} records of this object">${g.n}</span>` : "")
        + (o ? `<div class="cap"><b>${esc(o.title)}</b><small${o.differ ? ' title="The records of this number describe different things"' : ""}>${esc(o.line)}</small><small class="has" title="${esc(o.has.replace(/page/, "notebook page"))}">${esc(o.has)}</small></div>` : `<div class="cap"><b>${esc(titleOf(r))}</b><small>${esc(captionOf(r))}</small></div>`);
      loadThumbs(el, r, (img) => img.classList.add("in"));
      live.set(i, el); frag.appendChild(el);
    }
    inner.appendChild(frag);
  };
  let raf = 0;
  sc.addEventListener("scroll", () => { Gallery.scroll = sc.scrollTop; if (!raf) raf = requestAnimationFrame(() => { raf = 0; draw(); }); }, { passive: true });
  inner.addEventListener("click", (e) => { const c = e.target.closest(".card"); if (c) openRecord(list, +c.dataset.i); });
  const ro = new ResizeObserver(layout); ro.observe(sc);
  layout(); sc.scrollTop = prev;
  return { destroy: () => ro.disconnect() };
}

// ------------------------------------------------------------------ Slide Boxes: box overview + board
function groupRecords(field) {
  const groups = new Map();
  for (const r of filtered) { const v = getValue(r, field) || "(blank)"; (groups.get(v) || groups.set(v, []).get(v)).push(r); }
  const sk = sortKeyFor(field);
  const keys = [...groups.keys()].sort(sk ? (a, b) => sk(a) - sk(b) || a.localeCompare(b) : (a, b) => groups.get(b).length - groups.get(a).length);
  if (groups.has("(blank)")) { keys.splice(keys.indexOf("(blank)"), 1); keys.push("(blank)"); }  // what isn't recorded comes last
  return { groups, keys };
}
// "group": {"map": true} adds a Map tab beside the area cards (needs "map" in site.json).
const GROUP_MAP = !!(GROUP && GROUP.map && CFG.map);
function Boxes(root) {
  if (S.mode === "map" && !GROUP_MAP) S.mode = "boxes";
  const seg = (m, t) => `<button data-mode="${m}" class="${S.mode === m ? "on" : ""}">${esc(t)}</button>`;
  const head = `<div class="subbar"><div class="seg">${seg("boxes", VN.tabGroups || GROUP.tab || GROUP.nav)}${GROUP_MAP ? seg("map", VN.tabMap || "Map") : ""}${seg("board", VN.tabBoard || "Board")}</div>
    ${S.mode === "board" ? `<label class="ctl">Group by <select id="group">${GROUPABLE.map((g) => `<option value="${esc(g)}" ${g === S.group ? "selected" : ""}>${esc(label(g))}</option>`).join("")}</select></label>` : `<span class="muted small">${esc(S.mode === "map" ? `Each pin is a ${GROUP.one || "place"}, sized by how many ${MANY} match. Click one to see them.` : GROUP.hint || "")}</span>`}</div>`;
  if (S.mode === "map") {
    root.innerHTML = head + `<div class="mapbox"></div>`;
    bindSub(root);
    return AreaMap($(".mapbox", root));
  }
  if (!filtered.length) { root.innerHTML = head + empty(); bindSub(root); return {}; }
  const r = S.mode === "board" ? Board(root, head) : BoxGrid(root, head);
  bindSub(root);
  return r;
}
function bindSub(root) {
  root.querySelectorAll("[data-mode]").forEach((b) => (b.onclick = () => { S.mode = b.dataset.mode; update({ push: true }); }));
  const g = $("#group", root); if (g) g.onchange = (e) => { S.group = e.target.value; update(); };
}
const blankName = (field) => `${label(field)} not recorded`;
const boxParts = (k) => { if (k === "(blank)") return ["", blankName(GROUP.field)]; if (!GROUP.numbered) return ["", k]; const mm = k.match(/^\s*(\d+[A-Za-z]?)\s+(.*)$/); return mm ? [mm[1], mm[2]] : ["", k]; };
function BoxGrid(root, head) {
  const { groups, keys } = groupRecords(GROUP.field);
  root.innerHTML = head + `<div class="boxscroll"><div class="boxgrid">${keys.map((k, i) => {
    const list = groups.get(k), [num, name] = boxParts(k);
    return `<button class="boxcard" data-b="${i}">
      <div class="boxcover"><img class="boxphoto" loading="lazy" alt="${esc(k)}" data-box="${i}"></div>
      <div class="boxstrip">${list.slice(0, 4).map((_, j) => `<img loading="lazy" data-r="${j}" alt="">`).join("")}</div>
      <div class="boxlabel"><b>${num ? `<span class="boxtag">${esc(num)}</span>` : ""}${esc(name)}</b><small>${fmtN(list.length)} ${list.length === 1 ? G_ONE : G_MANY}</small></div>
    </button>`;
  }).join("")}</div></div>`;
  root.querySelectorAll(".boxcard").forEach((card) => {
    const k = keys[+card.dataset.b], list = groups.get(k);
    card.querySelectorAll("img[data-r]").forEach((im) => { const r = list[+im.dataset.r]; attachFallback(im, r); im.src = thumbUrl(r); });
    const photo = card.querySelector(".boxphoto");
    // no box photo yet -> show a 2x2 mosaic of the box's slides instead
    photo.onerror = () => { const c = photo.parentElement; c.classList.add("mosaic"); card.classList.add("nophoto"); c.innerHTML = list.slice(0, 4).map(() => "<img alt=''>").join(""); c.querySelectorAll("img").forEach((im, j) => { attachFallback(im, list[j]); im.src = thumbUrl(list[j]); }); };
    const src = boxPhoto(k, true); src ? (photo.src = src) : photo.onerror();
  });
  $(".boxgrid", root).onclick = (e) => { const c = e.target.closest(".boxcard"); if (!c) return; const k = keys[+c.dataset.b]; if (k === "(blank)") return openRecord(groups.get(k), 0); setFilter(GROUP.field, k); S.view = "gallery"; update({ push: true }); };
  return {};
}
// A collection's groups by their covers (Notebooks): a cover opens that notebook's pages, in order, in the gallery.
function Shelf(root) {
  const sh = shelfOf(S.view), groups = new Map();
  for (const r of filtered) if (r[CFG.typeField] === sh.type) { const v = r[sh.field]; if (v) (groups.get(v) || groups.set(v, []).get(v)).push(r); }
  for (const list of groups.values()) list.sort((a, b) => a._i - b._i);
  const keys = [...groups.keys()].sort((a, b) => groups.get(a)[0]._i - groups.get(b)[0]._i);
  if (!keys.length) { root.innerHTML = empty(); return {}; }
  const years = (list) => { const y = list.map((r) => r._cy).filter(Boolean); if (!y.length) return ""; const a = Math.min(...y), b = Math.max(...y); return a === b ? `${a}` : `${a}–${b}`; };
  root.innerHTML = `<div class="subbar"><span class="muted small">${fmtN(keys.length)} ${esc(keys.length === 1 ? sh.one : sh.plural)}. ${esc(sh.hint || "")}</span></div>
    <div class="boxscroll"><div class="boxgrid shelf">${keys.map((k, i) => {
    const list = groups.get(k), name = list[0][sh.title] || k;
    return `<button class="boxcard" data-b="${i}" title="${esc(name)}">
      <div class="boxcover"><img loading="lazy" alt="" data-c="${i}"></div>
      <div class="boxlabel"><b>${esc(name)}</b><small>${[name === k ? "" : esc(k), years(list), `${fmtN(list.length)} ${esc(sh.items[list.length === 1 ? 0 : 1])}`].filter(Boolean).join(" · ")}</small></div>
    </button>`;
  }).join("")}</div></div>`;
  root.querySelectorAll("img[data-c]").forEach((im) => {
    const k = keys[+im.dataset.c], first = groups.get(k)[0];
    const page = () => { im.parentElement.classList.add("page"); attachFallback(im, first); im.src = thumbUrl(first); };  // no cover photo: the first page
    if (!sh.covers[k]) return page();
    im.onerror = page; im.src = sh.covers[k];
  });
  $(".boxgrid", root).onclick = (e) => {
    const c = e.target.closest(".boxcard"); if (!c) return;
    setFilter(sh.field, keys[+c.dataset.b]); S.sort = DEF_SORT; S.view = "gallery"; update({ push: true });
  };
  return {};
}
function Board(root, head) {
  const { groups, keys } = groupRecords(S.group);
  const PAGE = 30;
  root.innerHTML = head + `<div class="board">${keys.map((k, ci) => `
    <section class="col" data-c="${ci}">
      <header>${S.group === GROUP.field && GROUP.photos ? `<img class="colphoto" alt="" data-cp="${ci}">` : ""}<div class="colt"><h3 title="${esc(k)}">${S.group === GROUP.field && boxParts(k)[0] ? `<span class="boxtag">${esc(boxParts(k)[0])}</span>${esc(boxParts(k)[1])}` : esc(k === "(blank)" ? blankName(S.group) : k)}</h3><span>${fmtN(groups.get(k).length)} ${S.group === GROUP.field ? G_MANY : MANY} · <button class="link" data-only="${ci}" title="Open these in the gallery">Open</button></span></div></header>
      <div class="col-body" data-n="0"></div>
    </section>`).join("")}</div>`;
  const fill = (body, ci) => {
    const list = groups.get(keys[ci]), n = +body.dataset.n, end = Math.min(list.length, n + PAGE);
    body.querySelector(".more")?.remove();
    const frag = document.createDocumentFragment();
    for (let i = n; i < end; i++) {
      const r = list[i], el = document.createElement("button");
      el.className = "kcard"; el.dataset.c = ci; el.dataset.i = i;
      el.innerHTML = (CFG.cardPair ? `<div class="kthumb">${thumbImgs(r)}</div>` : thumbImgs(r)) + `<b>${esc(titleOf(r))}</b><small>${esc(captionOf(r, ROLE.boardCaption))}</small>`;
      el.querySelectorAll("img").forEach((im) => (im.loading = "lazy")); loadThumbs(el, r);
      frag.appendChild(el);
    }
    if (end < list.length) { const m = document.createElement("button"); m.className = "more btn ghost"; m.textContent = `Show more (${fmtN(list.length - end)} left)`; frag.appendChild(m); }
    body.appendChild(frag); body.dataset.n = end;
  };
  root.querySelectorAll("img[data-cp]").forEach((im) => { const k = keys[+im.dataset.cp]; im.onerror = () => { const r = groups.get(k)[0]; im.onerror = () => im.remove(); im.src = thumbUrl(r); }; im.src = boxPhoto(k, true); });
  const board = $(".board", root);
  const io = new IntersectionObserver((ents) => ents.forEach((e) => {
    if (e.isIntersecting) { io.unobserve(e.target); fill(e.target.querySelector(".col-body"), +e.target.dataset.c); }
  }), { root: board, rootMargin: "0px 600px" });
  root.querySelectorAll(".col").forEach((c) => io.observe(c));
  // each column scrolls on its own; load more slides as it nears the bottom
  root.querySelectorAll(".col-body").forEach((body) => body.addEventListener("scroll", () => {
    if (body.querySelector(".more") && body.scrollTop + body.clientHeight > body.scrollHeight - 400) fill(body, +body.closest(".col").dataset.c);
  }, { passive: true }));
  board.onclick = (e) => {
    const k = e.target.closest(".kcard");
    if (k) return openRecord(groups.get(keys[+k.dataset.c]), +k.dataset.i);
    const m = e.target.closest(".more");
    if (m) return fill(m.parentElement, +m.closest(".col").dataset.c);
    const o = e.target.closest("[data-only]");
    if (o) { const v = keys[+o.dataset.only]; if (v === "(blank)") return; setFilter(S.group, v); S.view = "gallery"; update({ push: true }); }
  };
  return { destroy: () => io.disconnect() };
}

// ------------------------------------------------------------------ Table (js/table.js)
let table = null;  // made once the records are in
function Table(root) {
  if (!filtered.length) { root.innerHTML = empty(); table.body(); return {}; }
  const v = table.render(root); table.body(); return v;
}

// ------------------------------------------------------------------ Map
// Map of named areas: one marker per area, sized by how many matching records it holds, labelled with the area's name.
// Area positions live in the combined site's places.json and are set in an archive's editor (Tools → Area pins on the map).
// A source archive ("map": {"from": "isthmia", "field": "Region"}) maps its own place names onto those labels with
// the shared areas.json, so "East Field Hoard" counts towards East Field and "Tower 10 (Loukos)" towards Tower 10.
const AREA_OF = areaMatcher(CFG.areas);
function AreaMap(root) {
  const M = CFG.map, field = M.field || GROUP.field;
  const places = CFG.places || {};
  const areas = new Map(); // label -> { list, raw: Set of the field's values, by: {sub-place or archive: n} }
  for (const r of filtered) {
    const v = r[field]; if (!v || /^\s*unknown\s*$/i.test(v)) continue;
    const a = AREA_OF(v) || v;
    let c = areas.get(a); if (!c) areas.set(a, (c = { list: [], raw: new Set(), by: {} }));
    c.list.push(r); c.raw.add(v);
    const sub = r.Archive || v;
    c.by[sub] = (c.by[sub] || 0) + 1;
  }
  const names = [...new Set([...areas.keys(), ...Object.keys(places)])].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  root.innerHTML = `<div class="mapwrap"><div id="map"></div><div class="map-note"></div></div>`;
  if (!window.L) { $(".map-note", root).textContent = "Map library is still loading… switch views and back in a moment."; return {}; }
  const map = L.map($("#map", root), { maxZoom: 22 }).setView(M.center || [37.9166, 22.9932], M.zoom || 17);
  addBase(map, M);
  const group = L.layerGroup().addTo(map), accent = (CFG.theme && CFG.theme.accent) || "#9a4f24";
  const placed = names.filter((n) => places[n]);
  const unplaced = names.filter((n) => !places[n] && areas.get(n));
  const lost = unplaced.reduce((t, n) => t + areas.get(n).list.length, 0);
  const noArea = filtered.length - [...areas.values()].reduce((t, c) => t + c.list.length, 0);
  $(".map-note", root).innerHTML = `${fmtN(placed.length)} of ${fmtN(names.length)} areas are on the map` +
    (lost ? ` · <span title="${esc(unplaced.join(", "))}">${fmtN(lost)} matching ${lost === 1 ? ONE : MANY} in areas not placed yet</span>` : "") +
    (noArea ? ` · ${fmtN(noArea)} with no area recorded` : "");
  // breakdown by archive (combined site) or by the place names recorded (e.g. Theater Court, Theater Orchestra); hidden when it would just repeat the area
  const by = (c, n) => { const e = Object.entries(c.by).sort((a, b) => b[1] - a[1]); return e.length > 1 || (e[0] && e[0][0] !== n) ? e : []; };
  for (const n of placed) {
    const c = areas.get(n) || { list: [], by: {} }, k = c.list.length;
    const m = L.circleMarker(places[n], { radius: Math.max(7, Math.min(34, 5 + Math.sqrt(k) * 1.6)), weight: 2, color: "#fff", fillColor: accent, fillOpacity: k ? 0.9 : 0.35 });
    m.bindTooltip(`${esc(n)}${k ? ` · ${fmtN(k)}` : ""}`, { permanent: true, direction: "top", className: "map-label" + (k ? "" : " empty"), offset: [0, -8] });
    m.bindPopup(() => `<div class="mpop area"><b>${esc(n)}</b><small>${k ? `${fmtN(k)} ${k === 1 ? ONE : MANY}` : "No matching " + MANY}</small>
      ${k ? `<div class="mpop-strip">${c.list.slice(0, 4).map((_, j) => `<img alt="" data-area-r="${esc(n)}" data-j="${j}">`).join("")}</div>` : ""}
      ${by(c, n).length ? `<ul class="mpop-by">${by(c, n).slice(0, 6).map(([s, v]) => `<li><span>${esc(s)}</span><i>${fmtN(v)}</i></li>`).join("")}${by(c, n).length > 6 ? `<li class="muted">+ ${by(c, n).length - 6} more</li>` : ""}</ul>` : ""}
      ${k ? `<button class="btn primary" data-area="${esc(n)}">Show ${k === 1 ? "this " + ONE : `these ${fmtN(k)} ${MANY}`}</button>` : ""}</div>`, { minWidth: 230, maxWidth: 280 });
    group.addLayer(m);
  }
  map.on("popupopen", (e) => e.popup.getElement().querySelectorAll("img[data-area-r]").forEach((im) => {
    const r = areas.get(im.dataset.areaR).list[+im.dataset.j]; attachFallback(im, r); im.src = thumbUrl(r);
  }));
  root.onclick = (e) => {
    const im = e.target.closest("img[data-area-r]");
    if (im) return openRecord(areas.get(im.dataset.areaR).list, +im.dataset.j);
    const t = e.target.closest("[data-area]");
    if (t) { S.f[field] = new Set(areas.get(t.dataset.area).raw); S.view = "gallery"; update({ push: true }); }
  };
  const pts = placed.map((n) => places[n]);
  if (pts.length > 1) map.fitBounds(L.latLngBounds(pts).pad(0.25), { maxZoom: 19 });
  return { destroy: () => map.remove() };
}

function MapView(root) {
  if (CFG.map && CFG.map.areas) return AreaMap(root);
  const pts = filtered.filter((r) => r._lat != null);
  root.innerHTML = `<div class="mapwrap"><div id="map"></div><div class="map-note">${fmtN(pts.length)} of ${fmtN(filtered.length)} matching ${MANY} have a map location${pts.length < filtered.length ? " · add coordinates in the editor to place more" : ""}.</div></div>`;
  if (!window.L) { $(".map-note", root).textContent = "Map library is still loading… switch views and back in a moment."; return {}; }
  const map = L.map($("#map", root), { worldCopyJump: true, maxZoom: 22 }).setView([38.5, 24], 5);
  addBase(map);
  const cluster = L.markerClusterGroup ? L.markerClusterGroup({ maxClusterRadius: 45 }) : L.layerGroup();
  pts.forEach((r, k) => {
    const m = L.circleMarker([r._lat, r._lng], { radius: 6, weight: 2, color: "#fff", fillColor: (CFG.theme && CFG.theme.accent) || "#9a4f24", fillOpacity: 0.95 });
    m.bindPopup(() => `<div class="mpop"><img src="${esc(thumbUrl(r))}" alt=""><b>${esc(titleOf(r))}</b><small>${esc(r[ROLE.location] || "")}</small><button class="btn" data-pk="${k}">Open</button></div>`, { minWidth: 220 });
    cluster.addLayer(m);
  });
  map.addLayer(cluster);
  if (pts.length) map.fitBounds(L.latLngBounds(pts.map((r) => [r._lat, r._lng])).pad(0.2), { maxZoom: 12 });
  root.onclick = (e) => { const b = e.target.closest("[data-pk]"); if (b) openRecord(pts, +b.dataset.pk); };
  return { destroy: () => map.remove() };
}

// ------------------------------------------------------------------ Charts
let chartsView = null;
function Charts(root) {
  chartsView ||= new ChartsView({
    get records() { return filtered; },
    get fields() { return DB.fields; },
    openRecords: (list, i) => openRecord(list, i),
    applyFilter: (pairs) => { for (const [f, v] of pairs) setFilter(f, v); S.view = "gallery"; update({ push: true }); },
    filterSummary: () => describeFilters(),
    setHashCharts: (encoded) => { S.charts = encoded; writeHash(); },
    initialHash: S.charts,
  });
  chartsView.mount(root);
  return { destroy: () => chartsView.unmount() };
}
function describeFilters() {
  const parts = [];
  if (S.q) parts.push(`search “${S.q}”`);
  for (const [k, set] of Object.entries(S.f)) if (set.size) parts.push(`${label(k)}: ${[...set].join(", ")}`);
  for (const g of RANGES) if (rangeOn(S, g)) parts.push(`${g.label.toLowerCase()} ${S[g.a] != null ? fmtYear(S[g.a]) : "…"}–${S[g.b] != null ? fmtYear(S[g.b]) : "…"}`);
  if (S.geo) parts.push("with map location");
  return parts.join(" · ") || "All " + MANY;
}

// ------------------------------------------------------------------ events
// header, view tabs and sort menu from the site config
function chrome() {
  document.title = SITE_TITLE;
  const NAMES = { gallery: VN.gallery || "Gallery", boxes: VN.boxes || (GROUP ? GROUP.nav : ""), table: VN.table || "Table", map: VN.map || "Map", charts: VN.charts || "Charts" };
  for (const s of SHELVES) NAMES[s.view] = s.nav;
  // static pages (site.json "pages") are the site's home: the first one is the landing page, and its tab leads the nav.
  // They are real pages, not hash views. Without CFG.root (a site with no Info pages) the viewer is the home and there is no tab.
  const PG = CFG.root && CFG.pages && CFG.pages.list && CFG.pages.list.length ? CFG.pages : null;
  $("#views").innerHTML = (PG ? `<a class="ext" href="${esc(CFG.root)}">${esc(PG.tab || "About")}</a>` : "")
    + VIEWS.map((v) => `<a data-v="${v}" href="#${v}">${esc(NAMES[v])}</a>`).join("");
  if (PG) $("#brand").href = CFG.root;  // the name in the header goes home, like the Info tab
  if (CFG.searchPlaceholder) $("#q").placeholder = CFG.searchPlaceholder;
}
function bind() {
  chrome(); applyPhotoTheme();
  const typed = debounce(() => update(), 180);
  $("#q").addEventListener("input", (e) => { S.q = e.target.value.trim(); typed(); });  // kept at once: a click that follows quickly must not lose it
  if (hasText()) { const b = $("#ft"); b.hidden = false; b.parentElement.classList.add("hasft"); b.onclick = () => { if (!textAdded) { S.ft = true; getText(); } else S.ft = !S.ft; update(); }; }
  $("#sort").onchange = (e) => { S.sort = e.target.value; update(); };
  $("#size").oninput = debounce((e) => { S.size = +e.target.value; writeHash(); renderView(true); }, 60);
  $("#views").onclick = (e) => { const a = e.target.closest("a[data-v]"); if (!a) return; e.preventDefault(); S.view = a.dataset.v; S.id = null; filters?.hide(); closePop();
    const sh = shelfOf(S.view); if (sh) { setFilter(CFG.typeField, sh.type); delete S.f[sh.field]; }  // every notebook, not just the open one
    update({ push: true }); };
  if (!CFG.root) $("#brand").onclick = (e) => { e.preventDefault(); clearAll(); update({ push: true }); };
  $("#view").addEventListener("click", (e) => { const b = e.target.closest("[data-drop]"); if (!b) return; b.dataset.drop ? dropChip(b.dataset.drop) : clearAll(); update({ push: true }); });
  bindPop();
  $("#exportBtn").onclick = (e) => { e.stopPropagation(); $("#exportMenu").hidden = !$("#exportMenu").hidden; };
  document.addEventListener("click", () => ($("#exportMenu").hidden = true));
  $("#exportMenu").onclick = async (e) => {
    const x = e.target.closest("[data-x]")?.dataset.x;
    const name = CFG.exportName || CFG.key || "archive", urlFields = new Set(ROLE.images.map((im) => im.urlField).filter(Boolean));
    // "…All": every record in the archive, whatever is filtered; the others: what is shown now
    if (/^(csv|json)/.test(x || "") && hasText() && !(await getText())) alert("The transcriptions couldn’t be loaded, so this file is without them.");
    const set = x && x.endsWith("All") ? DB.records : filtered, file = name + (x && x.endsWith("All") ? "-all" : "");
    if (x === "csv" || x === "csvAll") download(file + ".csv", toCSV(set, DB.fields.filter((f) => !urlFields.has(f))));
    if (x === "json" || x === "jsonAll") download(file + ".json", JSON.stringify(set.map((r) => { const o = { ID: r._id, URI: uri(r) }; for (const f of DB.fields) if (r[f]) o[f] = r[f]; ROLE.images.forEach((im, k) => { const u = downloadUrl(r, k); if (u) o[(ROLE.images.length > 1 ? (im.label || "Image " + (k + 1)) + " " : "Image ") + "URL"] = u; }); return o; }), null, 1), "application/json");
    if (x === "table") table.csv();
    if (x === "link") { try { await navigator.clipboard.writeText(location.href); } catch {} }
  };
  const moved = () => { readHash(); update(); openFromHash(); };
  let popped = "";  // one step back fires both events: the second would open the viewer again and lose its zoom
  addEventListener("popstate", () => { popped = location.href; moved(); });
  addEventListener("hashchange", (e) => { const seen = popped === e.newURL; popped = ""; if (!writingHash && !seen) moved(); });
}
function openFromHash() {
  if (!S.id) return lb.close();
  if (lb.backTo(isOpen)) return;
  let i = filtered.findIndex(isOpen);
  if (i < 0) { const r = DB.records.find(isOpen); if (!r) return; return lb.open([r], 0); }
  lb.open(filtered, i);
}

// Linked objects beside the image (the combined site). Loaded after the records, so it never holds up the page.
async function loadLinks(open) {
  if (!CFG.links) return;
  try {
    const res = await fetch(rooted(CFG.links), { cache: "no-cache" }); if (!res.ok) return;
    const by = new Map(DB.records.map((r) => [r._src + "\u0001" + r._id, r])), links = await res.json();
    if (hasObjects()) { setLinks(links); if (S.view === "gallery" && lb.el.hidden) renderView(true); }  // the cards now say how many photographs and pages there are
    lb.setLinked(new Linked(links, { find: (s, id) => by.get(s + "\u0001" + id), open: (r) => lb.showRecord(r) }));
    lb.all = () => DB.records;
    if (open) lb.toggleLinked(true);
  } catch (e) { console.warn("links", e); }
}

(async function main() {
  const beside = /\?linked$/.test(location.hash);  // #notebooks/<ID>?linked opens the page with the side pane
  if (beside) history.replaceState(null, "", location.hash.replace(/\?linked$/, ""));
  readHash(); bind();
  try { DB = await loadArchive(); setRecords(DB.records); S.id = currentId(S.id); }
  catch (e) { $("#view").innerHTML = `<div class="empty"><h3>Couldn’t load the archive</h3><p>${esc(e.message)}</p></div>`; return; }
  filters = new Filters({ S, records: () => DB.records, fields: () => DB.fields, one: ONE, many: MANY, count: () => filtered.length,
    base: () => { const words = searchTest(); return (r) => !(S.geo && r._lat == null) && words(r); },
    any: () => chips().length > 0, clear: () => { clearAll(); update({ push: true }); }, update: () => update(), opened: () => renderFilterBar(), extra: () => objSwitch("sheet") });
  table = new TableView({ S, usualSort: DEF_SORT, db: () => DB, list: () => filtered, update: () => update({ keepScroll: true }), open: (i) => openRecord(filtered, i),
    draw: () => { writeHash(); renderView(true); } });
  new Suggest($("#q"), { S, records: () => DB.records, fields: () => filters.fields(true), test: () => makeTest(null, true), numberKey: numKey, update: () => update({ push: true }) });
  update();
  openFromHash();
  loadLinks(beside);
  getText();
})();

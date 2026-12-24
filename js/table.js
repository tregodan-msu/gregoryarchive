// The table view: rows, and the Columns panel. Each type of record has columns of its own (the first of its ready-made sets in
// site.json "table"."sets", else the site's columns), and a visitor's choice, order and widths are kept per type in this browser.
// A link carries the columns when they differ from the standard ones (cols=…). The panel's groups and explanations are the data
// dictionary (data/fields.json, scripts/dictionary.py).
import { CFG, VIEW, ROLE, label, titleOf, uri, thumbUrl, attachFallback, download, rooted, esc, fmtN, debounce } from "./data.js?v=2a70fce9e0";

const $ = (s, el = document) => el.querySelector(s);
const T = CFG.typeField, TC = CFG.table || {}, KEY = (CFG.storageKey || CFG.key || "ga") + "-table2";
const BASE = (VIEW.tableFields && VIEW.tableFields.length ? VIEW.tableFields : null) || TC.cols || ["ID", ROLE.title, "URI"];
const WIDTH = { ID: 110, URI: 90, ...(TC.widths || {}) }, RH = 46, IMG = 64, MIN = 60;
const PHONE = matchMedia("(max-width: 860px)");
let mine = {}; try { mine = JSON.parse(localStorage.getItem(KEY)) || {}; } catch {}
const keep = () => { try { localStorage.setItem(KEY, JSON.stringify(mine)); } catch {} };

// ---------------------------------------------------------------- sorting by a column: "c:Field" up, "d:Field" down; blanks always last
const AZ = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
const DATED = new Set([ROLE.date && ROLE.date.field, "hasProductionDate", "Date of Subject"].filter(Boolean));
export const valueOf = (r, c) => (c === "ID" ? r._id : c === "URI" ? uri(r) : r[c] == null ? "" : String(r[c]));
export function columnSort(key, records) {
  const m = /^([cd]):(.+)$/.exec(key); if (!m) return null;
  const c = m[2], down = m[1] === "d" ? -1 : 1, seen = [];
  for (const r of records) { const v = valueOf(r, c); if (v) { seen.push(v); if (seen.length > 300) break; } }
  const numbers = seen.length && seen.filter((v) => /^-?\d*\.?\d+$/.test(v)).length > seen.length * 0.8;
  const of = DATED.has(c) && records.some((r) => r._sy != null && r[c]) ? (r) => (r[c] ? r._sy : null) : numbers ? (r) => { const n = parseFloat(r[c]); return Number.isFinite(n) ? n : null; } : (r) => valueOf(r, c) || null;
  const val = new Map(records.map((r) => [r, of(r)]));
  return (a, b) => { const x = val.get(a), y = val.get(b); return x == null || y == null ? (x == null) - (y == null) : down * (typeof x === "number" ? x - y : AZ.compare(x, y)); };
}

// host: {S, db(), list(): the records shown, update(), draw(): the table again, open(i)}
export class TableView {
  constructor(host) {
    this.h = host; this.el = $("#cols"); this.q = ""; this.empty = false; this.info = null; this.bind();
  }
  // ---------------------------------------------------------------- which columns
  type() { const s = T && this.h.S.f[T]; return s && s.size === 1 ? [...s][0] : ""; }
  known(list) { return list.filter((c, i) => list.indexOf(c) === i && (c === "ID" || c === "URI" || this.h.db().fields.includes(c))); }
  sets() { return ((TC.sets || {})[this.type()] || []).map(([name, list]) => [name, this.known(list)]).filter(([, l]) => l.length); }
  standard() { const s = this.sets(); return s.length ? s[0][1] : this.known(BASE); }
  cols() {
    const { S } = this.h, t = this.type();
    if (S.cols) { if (S.colsFor == null) S.colsFor = t; if (S.colsFor !== t) S.cols = null; }  // a link's columns are for the type it was made with
    const l = S.cols && S.cols.includes("all") ? this.all(S.cols.filter((c) => c !== "all")) : this.known(S.cols || (mine[t] && mine[t].cols) || []);
    return l.length ? l : this.standard();
  }
  // a record with none of its type's essentials (a card not read yet): after the others, in the usual order only
  bare(r) { const s = this.sets(); return s.length > 0 && s[0][1].slice(1).every((c) => !valueOf(r, c)); }
  // every column with data: the ones given first (else the standard ones), then the rest in the dictionary's order
  all(first) { const n = this.fill(); return [...new Set([...this.known(first.length ? first : this.standard()), ...this.order()])].filter((c) => n.get(c)); }
  // in a link: nothing for the standard columns, "all" for every column with data (after the names of any moved to the front), else names
  linkCols() {
    const c = this.cols(), s = c.join("|"); if (s === this.standard().join("|")) return ""; if (c.length < 12) return s;
    const n = this.fill(), o = this.order(), d = c.filter((x) => n.get(x)), same = (first) => this.all(first).join("|") === d.join("|");
    if (same([])) return "all";
    let k = d.length; while (k > 1 && (k === d.length || o.indexOf(d[k - 1]) < o.indexOf(d[k]))) k--;
    return same(d.slice(0, k)) ? [...d.slice(0, k), "all"].join("|") : s;
  }
  set(list) {
    const t = this.type(), std = this.standard(), l = this.known(list); this.h.S.cols = null;
    const m = (mine[t] ||= {}); if (!l.length || l.join("|") === std.join("|")) delete m.cols; else m.cols = l;
    keep(); this.h.draw(); this.body();
  }
  width(c) { const m = mine[this.type()]; return (m && m.w && m.w[c]) || Math.max(WIDTH[c] || 140, ...label(c).split(/[\s/-]+/).map((w) => Math.min(220, w.length * 9.2 + 28))); }  // wide enough for the longest word of the heading
  setWidth(c, w) { const m = (mine[this.type()] ||= {}); (m.w ||= {}); if (w) m.w[c] = Math.round(w); else delete m.w[c]; keep(); }
  // two collections can call different columns the same (Inventory number of coins and of cards): then the group is named too
  name(c, among) { const n = label(c), twin = among.some((x) => x !== c && label(x) === n); return twin ? `${n} (${this.info && this.info[c] ? this.info[c].g : c})` : n; }

  // ---------------------------------------------------------------- the table
  render(root) {
    this.load(); document.body.classList.toggle("cols-open", !this.el.hidden); this.place();
    const { S } = this.h, list = this.h.list(), cols = this.cols(), ws = cols.map((c) => this.width(c)), sorted = /^([cd]):(.+)$/.exec(S.sort);
    root.innerHTML = `<div class="tscroll"><table class="grid" aria-label="Records" aria-rowcount="${list.length + 1}" style="width:${IMG + ws.reduce((a, b) => a + b, 0)}px"><colgroup><col style="width:${IMG}px">${ws.map((w) => `<col style="width:${w}px">`).join("")}</colgroup><thead><tr><th class="tc-img"><span class="sr">Open the record</span></th>${cols.map((c, j) => {
      const dir = sorted && sorted[2] === c ? sorted[1] : "", n = this.name(c, cols);
      return `<th data-c="${esc(c)}" class="${j ? "" : "stick"}" aria-sort="${dir === "c" ? "ascending" : dir === "d" ? "descending" : "none"}"><button title="${esc(n)}: click to sort, drag to move">${esc(n)}<i aria-hidden="true">${dir === "c" ? "▲" : dir === "d" ? "▼" : ""}</i></button><span class="rz" title="Drag to change the width; double-click for the usual one"></span></th>`;
    }).join("")}</tr></thead><tbody></tbody></table></div>`;
    const sc = $(".tscroll", root), tb = $("tbody", root);
    const cell = (r, c) => { const v = valueOf(r, c); return /^https?:\/\/\S+$/.test(v) ? `<a href="${esc(v)}" target="_blank" rel="noopener" data-stop>Open ↗</a>` : esc(v); };
    const draw = () => {
      const i0 = Math.max(0, Math.floor(sc.scrollTop / RH) - 10), i1 = Math.min(list.length, i0 + Math.ceil(sc.clientHeight / RH) + 20);
      let h = `<tr style="height:${i0 * RH}px"></tr>`;
      for (let i = i0; i < i1; i++) h += `<tr data-i="${i}" aria-rowindex="${i + 2}"><td class="tc-img"><button class="tc-open" data-open="${i}" aria-label="Open ${esc(titleOf(list[i]))}"><img loading="lazy" alt="" data-r="${i}"></button></td>${cols.map((c, j) => `<td${j ? "" : ' class="stick"'} title="${esc(valueOf(list[i], c).slice(0, 1500))}">${cell(list[i], c)}</td>`).join("")}</tr>`;
      const at = tb.contains(document.activeElement) && document.activeElement.dataset.open;  // the rows are written anew while scrolling
      tb.innerHTML = h + `<tr style="height:${(list.length - i1) * RH}px"></tr>`;
      tb.querySelectorAll("img").forEach((im) => { const r = list[+im.dataset.r]; attachFallback(im, r); im.src = thumbUrl(r); });
      if (at) tb.querySelector(`[data-open="${at}"]`)?.focus({ preventScroll: true });
    };
    tb.addEventListener("keydown", (e) => {  // up and down from row to row; Enter opens
      const b = e.target.closest(".tc-open"); if (!b) return;
      const i = +b.dataset.open, page = Math.max(1, Math.floor(sc.clientHeight / RH) - 2);
      const to = { ArrowDown: i + 1, ArrowUp: i - 1, PageDown: i + page, PageUp: i - page, Home: 0, End: list.length - 1 }[e.key]; if (to === undefined) return;
      e.preventDefault();
      const j = Math.max(0, Math.min(list.length - 1, to)), y = j * RH, room = sc.clientHeight - $("thead", root).offsetHeight - RH;
      if (y < sc.scrollTop) sc.scrollTop = y; else if (y > sc.scrollTop + room) sc.scrollTop = y - room;
      draw(); tb.querySelector(`[data-open="${j}"]`)?.focus({ preventScroll: true });
    });
    let raf = 0;
    sc.addEventListener("scroll", () => { this.left = sc.scrollLeft; this.top = sc.scrollTop; if (!raf) raf = requestAnimationFrame(() => { raf = 0; draw(); }); }, { passive: true });
    tb.addEventListener("click", (e) => { if (e.target.closest("[data-stop]")) return; const tr = e.target.closest("tr[data-i]"); if (tr) this.h.open(+tr.dataset.i); });
    this.heads(root, cols);
    if (this.last === list) { sc.scrollLeft = this.left || 0; sc.scrollTop = this.top || 0; } this.last = list;
    draw();
    const ro = new ResizeObserver(() => draw()); ro.observe(sc);
    return { destroy: () => ro.disconnect() };
  }
  heads(root, cols) {
    const tr = $("thead tr", root), table = $("table", root);
    tr.addEventListener("dblclick", (e) => { const z = e.target.closest(".rz"); if (z) { this.setWidth(z.parentElement.dataset.c, 0); this.h.draw(); } });
    tr.addEventListener("click", (e) => {
      const b = e.target.closest("th button"); if (!b || this.dragged) { this.dragged = false; return; }
      const c = b.parentElement.dataset.c, { S } = this.h;  // up, down, then back to the usual order
      S.sort = S.sort === "c:" + c ? "d:" + c : S.sort === "d:" + c ? this.h.usualSort : "c:" + c; this.h.update();
      [...document.querySelectorAll("#view th")].find((t) => t.dataset.c === c)?.querySelector("button").focus({ preventScroll: true });
    });
    tr.addEventListener("pointerdown", (e) => {
      const th = e.target.closest("th[data-c]"); if (!th || e.button) return; this.dragged = false;
      const c = th.dataset.c, j = cols.indexOf(c), x0 = e.clientX;
      if (e.target.closest(".rz")) {
        e.preventDefault(); const w0 = this.width(c), col = table.querySelectorAll("col")[j + 1], all = table.offsetWidth; let w = w0;
        const move = (m) => { w = Math.max(MIN, w0 + m.clientX - x0); col.style.width = w + "px"; table.style.width = all - w0 + w + "px"; };
        return track(move, () => { if (w !== w0) this.setWidth(c, w); });
      }
      if (e.pointerType === "touch") return;  // a finger scrolls; the order is changed in the panel
      let over = null;
      track((m) => {
        if (!this.dragged && Math.abs(m.clientX - x0) < 7) return; this.dragged = true; th.classList.add("drag");
        const t = document.elementsFromPoint(m.clientX, th.getBoundingClientRect().top + 8).find((x) => x.matches?.("th[data-c]")); tr.querySelectorAll(".to-l,.to-r").forEach((x) => x.classList.remove("to-l", "to-r")); over = null;
        if (t && t !== th) { const b = t.getBoundingClientRect(), after = m.clientX > b.left + b.width / 2; t.classList.add(after ? "to-r" : "to-l"); over = [t.dataset.c, after]; }
      }, () => { th.classList.remove("drag"); if (over) this.move(c, over[0], over[1]); setTimeout(() => (this.dragged = false), 0); });
    });
  }
  move(c, to, after) { const l = this.cols().filter((x) => x !== c); l.splice(l.indexOf(to) + (after ? 1 : 0), 0, c); this.set(l); }
  csv() {
    const cols = this.cols(), q = (v) => (/[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
    const head = [...cols.map((c) => this.name(c, cols)), ...(cols.includes("URI") ? [] : ["Permanent link"])], more = cols.includes("URI") ? [] : ["URI"];
    download(`${CFG.exportName || CFG.key || "archive"}-table.csv`, "\ufeff" + [head, ...this.h.list().map((r) => [...cols, ...more].map((c) => valueOf(r, c)))].map((l) => l.map(q).join(",")).join("\r\n"));
  }

  // ---------------------------------------------------------------- the Columns panel
  async load() {
    if (this.info || this.wait || !CFG.fieldInfo) return; this.wait = true;
    try { this.info = await (await fetch(rooted(CFG.fieldInfo), { cache: "no-cache" })).json(); if (this.h.S.view !== "table") return; if (this.cols().length >= 12) this.h.draw(); this.body(); } catch { this.info = null; }
  }
  toggle(open = this.el.hidden) {
    this.el.hidden = !open; document.body.classList.toggle("cols-open", open); $("#colsBtn").setAttribute("aria-expanded", open);
    if (!open) return $("#colsBtn").focus({ preventScroll: true });
    this.q = ""; this.empty = false;
    this.el.innerHTML = `<div class="cp-h"><b>Columns</b><small></small><button class="mg-x" data-cp="close" aria-label="Close">×</button></div>
      <input class="mg-q" type="search" placeholder="Find a column…" aria-label="Find a column" autocomplete="off"><div class="cp-b"></div>
      <div class="cp-f"><button class="link" data-cp="reset">Standard columns</button><button class="btn" data-cp="csv">Download table</button><button class="btn primary" data-cp="close">Done</button></div>`;
    this.place(); this.body(); (PHONE.matches ? $(".mg-x", this.el) : $(".mg-q", this.el)).focus();
  }
  place() { if (!this.el.hidden) this.el.style.top = PHONE.matches ? "" : $("#view").getBoundingClientRect().top + "px"; }
  fill() {  // how many of the records shown have each column
    const list = this.h.list(); if (this.fillOf === list && this.fillN === this.h.db().fields.length) return this.filled;
    const m = new Map(this.h.db().fields.map((f) => [f, 0])); for (const r of list) for (const f of m.keys()) if (r[f]) m.set(f, m.get(f) + 1);
    m.set("ID", list.length); m.set("URI", list.length); this.fillOf = list; this.fillN = this.h.db().fields.length; return (this.filled = m);
  }
  order() {  // every column there is, in the dictionary's order
    const order = this.info ? Object.keys(this.info) : [], at = (c) => (order.indexOf(c) + 1) || 999;
    return ["ID", ...this.h.db().fields.filter((f) => f !== "ID" && f !== "URI"), "URI"].sort((a, b) => at(a) - at(b));
  }
  listed() {  // the columns the panel offers now, by group
    const n = this.fill(), on = this.cols(), q = this.q.toLowerCase(), groups = new Map();
    for (const c of this.order()) {
      if (!this.empty && !n.get(c) && !on.includes(c) && !q) continue;
      const i = this.info && this.info[c]; if (q && !(label(c) + " " + c + " " + (i ? i.is : "")).toLowerCase().includes(q)) continue;
      const g = i ? i.g : this.info ? "Other" : "All columns"; (groups.get(g) || groups.set(g, []).get(g)).push(c);
    }
    return groups;
  }
  body() {
    if (this.el.hidden) return;
    const box = $(".cp-b", this.el), top = box.scrollTop, act = document.activeElement, key = box.contains(act) ? act.dataset.k : null;
    const n = this.fill(), total = this.h.list().length || 1, on = this.cols(), groups = this.listed(), offered = [...groups.values()].flat(), hidden = ["ID", ...this.h.db().fields, "URI"].filter((c, i, a) => a.indexOf(c) === i && !n.get(c) && !on.includes(c)).length;
    const tick = (list, k, name, cls) => { const c = list.filter((x) => on.includes(x)).length; return `<label class="${cls}"><input type="checkbox" data-all="${esc(k)}" data-k="g:${esc(k)}" ${c === list.length ? "checked" : ""} ${c && c < list.length ? 'data-some="1"' : ""}><span>${esc(name)}</span><small>${c} of ${list.length}</small></label>`; };
    const pct = (c) => { const p = (100 * n.get(c)) / total; return p && p < 1 ? "<1%" : Math.round(p) + "%"; };
    const sets = this.sets(), same = (l) => l.join("|") === on.join("|"), full = ["ID", ...this.h.db().fields, "URI"].filter((c, i, a) => a.indexOf(c) === i && n.get(c));
    box.innerHTML = (this.q ? "" : (sets.length ? `<h4>Ready-made sets</h4><div class="cp-sets">${sets.map(([name, l], i) => `<button data-set="${i}" data-k="s:${i}" class="${same(l) ? "on" : ""}" aria-pressed="${same(l)}">${esc(name)}</button>`).join("")}</div>` : "")
      + `<h4>Shown, in this order</h4><ol class="cp-on">${on.map((c) => `<li data-c="${esc(c)}"><button class="gr" data-k="m:${esc(c)}" aria-label="${esc(this.name(c, on))}: drag, or move with the arrow keys">⠿</button><span>${esc(this.name(c, on))}</span><button class="rm" data-rm="${esc(c)}" data-k="r:${esc(c)}" aria-label="Remove ${esc(this.name(c, on))}">×</button></li>`).join("")}</ol>`)
      + (offered.length ? tick(offered, "", this.q ? "All that match" : `All ${this.empty ? "columns" : "columns with data"}`, "cp-all") : `<p class="muted">No column matches “${esc(this.q)}”.</p>`)
      + [...groups].map(([g, l]) => tick(l, g, g, "cp-g") + l.map((c) => { const i = this.info && this.info[c], nm = this.name(c, offered); return `<label class="cp-c" title="${esc(i ? i.is : nm)}"><input type="checkbox" data-col="${esc(c)}" data-k="c:${esc(c)}" ${on.includes(c) ? "checked" : ""}><span>${esc(nm)}${i && this.q ? `<em>${esc(i.is)}</em>` : ""}</span><s><u style="width:${(100 * n.get(c)) / total}%"></u></s><small>${pct(c)}</small></label>`; }).join("")).join("")
      + (!this.q && (hidden || this.empty) ? `<button class="link" data-cp="empty" data-k="empty">${this.empty ? "Hide the empty columns" : `Show the ${hidden} columns that are empty here`}</button>` : "")
      + (CFG.fieldPage ? `<p class="cp-dd"><a href="${esc(rooted(CFG.fieldPage))}" target="_blank" rel="noopener">What the columns mean</a></p>` : "");
    box.querySelectorAll("[data-some]").forEach((i) => (i.indeterminate = true));
    $(".cp-h small", this.el).textContent = `${on.length} shown${this.type() ? " · " + this.type() : ""}`;
    $('[data-cp="reset"]', this.el).hidden = same(this.standard());
    box.scrollTop = top; this.full = full;
    if (key) [...box.querySelectorAll("[data-k]")].find((e) => e.dataset.k === key)?.focus({ preventScroll: true });
  }
  bind() {
    const el = this.el;
    $("#colsBtn").onclick = (e) => { e.stopPropagation(); $("#exportMenu").hidden = true; this.toggle(); };
    el.addEventListener("click", (e) => {
      const b = e.target.closest("button"); if (!b) return;
      if (b.dataset.cp === "close") return this.toggle(false);
      if (b.dataset.cp === "reset") return this.set([]);
      if (b.dataset.cp === "csv") return this.csv();
      if (b.dataset.cp === "empty") { this.empty = !this.empty; return this.body(); }
      if (b.dataset.set) return this.set(this.sets()[+b.dataset.set][1]);
      if (b.dataset.rm) return this.set(this.cols().filter((c) => c !== b.dataset.rm));
    });
    el.addEventListener("change", (e) => {
      const i = e.target, on = this.cols();
      if (i.dataset.col) return this.set(i.checked ? [...on, i.dataset.col] : on.filter((c) => c !== i.dataset.col));
      if (i.dataset.all != null) { const g = this.listed(), l = i.dataset.all ? g.get(i.dataset.all) : [...g.values()].flat(); this.set(i.checked ? [...on, ...l.filter((c) => !on.includes(c))] : on.filter((c) => !l.includes(c))); }
    });
    el.addEventListener("input", debounce((e) => { if (e.target.matches(".mg-q")) { this.q = e.target.value.trim(); this.body(); } }, 120));
    el.addEventListener("keydown", (e) => {
      const li = e.target.closest(".gr") && e.target.closest("li"); if (!li || !/^Arrow/.test(e.key)) return;
      const on = this.cols(), j = on.indexOf(li.dataset.c), k = j + (/Up|Left/.test(e.key) ? -1 : 1); e.preventDefault();
      if (k >= 0 && k < on.length) this.move(on[j], on[k], k > j);
    });
    el.addEventListener("pointerdown", (e) => {
      const g = e.target.closest(".gr"); if (!g) return; e.preventDefault(); g.focus();
      const li = g.closest("li"), ol = li.parentElement; li.classList.add("drag");
      track((m) => { const t = document.elementFromPoint(ol.getBoundingClientRect().left + 40, m.clientY)?.closest(".cp-on li"); if (t && t !== li) { const b = t.getBoundingClientRect(); t[m.clientY > b.top + b.height / 2 ? "after" : "before"](li); } },
        () => { li.classList.remove("drag"); const l = [...ol.children].map((x) => x.dataset.c); if (l.join("|") !== this.cols().join("|")) this.set(l); });
    });
    document.addEventListener("keydown", (e) => {
      if (el.hidden) return;
      if (e.key === "Escape" && !document.body.classList.contains("lb-open")) { e.preventDefault(); this.toggle(false); }
      if (e.key === "Tab" && PHONE.matches) { const f = [...el.querySelectorAll("button, input, a")].filter((x) => x.offsetParent), i = f.indexOf(document.activeElement); if (e.shiftKey ? i <= 0 : i === f.length - 1) { e.preventDefault(); f[e.shiftKey ? f.length - 1 : 0]?.focus(); } }
    });
    addEventListener("resize", () => this.place());
  }
  leave() { if (!this.el.hidden) { this.el.hidden = true; document.body.classList.remove("cols-open"); } }
}
function track(move, end) {
  const up = () => { removeEventListener("pointermove", move); removeEventListener("pointerup", up); removeEventListener("pointercancel", up); document.body.classList.remove("dragging"); end(); };
  addEventListener("pointermove", move); addEventListener("pointerup", up); addEventListener("pointercancel", up); document.body.classList.add("dragging");
}

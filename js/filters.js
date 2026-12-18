// "All filters": one panel with every filter of the archive. A mega menu under the filter bar on a desktop, a full-screen sheet on
// a phone (the same markup; css/app.css does the rest). Every tick works at once, so the results behind it and the counts follow.
// Which filters show, in which order and under which heading: "filters" in site.json (README, "Filters").
import { CFG, ROLE, label, valuesOf, sortKeyFor, fmtYear, parseYearInput, esc, fmtN, debounce, centuryOf, centuryLabel } from "./data.js?v=7b9413c31c";

const FC = CFG.filters || {}, HIDE = new Set(FC.hide || []), ONLY = FC.only || {}, T = CFG.typeField;
const TOP = 6, LONG = 300, AZ = new Intl.Collator(undefined, { numeric: true });
const $ = (s, el = document) => el.querySelector(s);
export const PHONE = matchMedia("(max-width: 860px)");

// Ranges of years behave like filters too. Their spans(r) are the years a record has, as [from, to]: the date of the object, then the
// year of the record. A combined site has several kinds of year (site.json "filters"."years": excavated, inventoried, photographed):
// each is a range of its own, and the general one matches a record by any of them. a, b: the names in the state and in links.
const num = (v) => { const n = parseInt(v, 10); return n || null; }, one = (y) => (y == null ? [] : [[y, y]]);
const KINDS = FC.years || [];
export const RANGES = [
  ROLE.date && { key: "__date", a: "sy0", b: "sy1", label: FC.dateLabel || ROLE.date.label || "Date", spans: (r) => (r._sy == null ? [] : [[r._sy, r._ey]]), ph: ["e.g. 500 BC", "e.g. 1453"] },
  ROLE.created && { key: "__created", year: true, any: KINDS.length > 0, a: "cy0", b: "cy1", label: FC.yearLabel || ROLE.created.label || "Year",
    spans: KINDS.length ? (r) => [...new Set([r._cy, ...KINDS.map((k) => num(r[k]))])].filter((y) => y != null).map((y) => [y, y]) : (r) => one(r._cy), ph: ["1965", "2023"] },
  ...KINDS.map((k) => ({ key: k, year: true, a: "y0." + k, b: "y1." + k, label: k, spans: (r) => one(num(r[k])), ph: ["from", "to"] })),
].filter(Boolean);
export const RANGE_KEYS = RANGES.flatMap((g) => [g.a, g.b]);
export const rangeOn = (S, g) => S[g.a] != null || S[g.b] != null;
export const inRange = (S, g, r) => g.spans(r).some(([lo, hi]) => (S[g.a] == null || hi >= S[g.a]) && (S[g.b] == null || lo <= S[g.b]));

// host: {S, records(), fields(), base(): test of everything that is not a filter (the search), update(), count(), clear()}
export class Filters {
  constructor(host) { this.h = host; this.open = new Set(); this.all = new Set(); this.q = ""; this.el = $("#mega"); this.bind(); }

  // ---------------------------------------------------------------- which filters are worth showing
  // field -> Map(type -> the values it has, up to two): a filter with one value can't narrow anything
  index() {
    if (this.idx) return this.idx;
    const fs = CFG.facetFields.filter((f) => f !== T && !HIDE.has(f) && this.h.fields().includes(f)), idx = new Map(fs.map((f) => [f, new Map()]));
    this.rangeTypes = new Map(RANGES.map((g) => [g.key, new Set()]));
    for (const r of this.h.records()) {
      const t = T ? r[T] : "";
      for (const f of fs) for (const v of valuesOf(r, f)) if (v) { const m = idx.get(f); let s = m.get(t); if (!s) m.set(t, (s = new Set())); if (s.size < 2) s.add(v); }
      for (const g of RANGES) if (g.spans(r).length) this.rangeTypes.get(g.key).add(t);
    }
    return (this.idx = idx);
  }
  types() { return [...((T && this.h.S.f[T]) || [])]; }
  shows(f, anyType) {
    const S = this.h.S, m = this.index().get(f); if (!m) return false;
    if (S.f[f]?.size) return true;
    const picked = this.types();
    const ts = [...m.keys()].filter((t) => (!picked.length || picked.includes(t)) && (!ONLY[f] || ONLY[f].includes(t)));
    if (T && !picked.length && !anyType && ts.length < 2) return false;  // one type's own filter waits until that type is chosen
    return new Set(ts.flatMap((t) => [...m.get(t)])).size > 1;
  }
  fields(anyType) { return [...this.index().keys()].filter((f) => this.shows(f, anyType)); }
  ranges() {
    this.index(); const p = this.types(), has = (g) => { const ts = this.rangeTypes.get(g.key); return p.length ? p.some((t) => ts.has(t)) : ts.size > 0; };
    const kinds = RANGES.filter((g) => g.year && !g.any && has(g)).length;  // "any year" says nothing more where there is one kind
    return RANGES.filter((g) => rangeOn(this.h.S, g) || (has(g) && !(g.any && kinds < 2)));
  }
  // the few in the bar itself: the chosen type's own list, else the general one
  main() {  // [field or range]
    const p = this.types(), list = (FC.main || {})[p.length === 1 ? p[0] : ""] || (FC.main || {})[""], rs = this.ranges();
    const range = (k) => rs.find((g) => g.key === k);
    if (!list) return [...this.fields().slice(0, 4), ...rs];
    return list.map((k) => range(k) || (this.shows(k) ? k : null)).filter(Boolean);
  }

  // ---------------------------------------------------------------- counts: how many records each value would give, with the other filters on
  counts(fields) {
    const S = this.h.S, base = this.h.base(), on = Object.entries(S.f).filter(([, s]) => s.size), rs = RANGES.filter((g) => rangeOn(S, g));
    const out = new Map(fields.map((f) => [f, new Map()])), spans = new Map(RANGES.map((g) => [g.key, new Map()]));
    const add = (f, r) => { const m = out.get(f); if (m) for (const v of valuesOf(r, f)) if (v) m.set(v, (m.get(v) || 0) + 1); };
    const years = new Map(RANGES.filter((g) => g.year).map((g) => [g.key, new Map()])), up = (m, k) => m.set(k, (m.get(k) || 0) + 1);
    const span = (g, r) => {  // decades and single years, or centuries; a record counts once in each
      const m = spans.get(g.key), all = g.spans(r); if (!all.length) return;
      if (g.year) { for (const d of new Set(all.map(([y]) => Math.floor(y / 10)))) up(m, d); for (const [y] of all) up(years.get(g.key), y); return; }
      const [lo, hi] = all[0], a = centuryOf(lo || 1), b = centuryOf(hi || 1);
      for (let k = a; k <= b && k - a < 40; k++) if (k) up(m, k);
    };
    for (const r of this.h.records()) {
      let miss = null, n = 0;
      for (const [f, s] of on) if (!valuesOf(r, f).some((v) => s.has(v))) { miss = f; if (++n > 1) break; }
      if (n < 2) for (const g of rs) if (!inRange(S, g, r)) { miss = g.key; if (++n > 1) break; }
      if (n > 1 || !base(r)) continue;
      if (n) { const g = RANGES.find((x) => x.key === miss); g ? span(g, r) : add(miss, r); }
      else { for (const f of fields) add(f, r); for (const g of RANGES) span(g, r); }
    }
    return { out, spans, years };
  }

  // ---------------------------------------------------------------- the panel
  get isOpen() { return !this.el.hidden; }
  show() { this.q = ""; this.all.clear(); this.open.clear(); this.el.hidden = false; this.draw(); this.place(); document.body.classList.add("mega-open"); this.h.opened(true); (PHONE.matches ? $(".mg-x", this.el) : $(".mg-q", this.el)).focus(); }
  hide(focus) { if (!this.isOpen) return; this.el.hidden = true; document.body.classList.remove("mega-open"); this.h.opened(false); if (focus) $("[data-mega]")?.focus(); }
  place() { this.el.style.top = PHONE.matches ? "" : $("#fbar").getBoundingClientRect().bottom + "px"; this.el.style.setProperty("--mg-top", $("#fbar").getBoundingClientRect().bottom + "px"); }
  draw() {
    this.el.innerHTML = `<div class="mg-h"><b>Filters</b><input class="mg-q" type="search" placeholder="Find a value in any filter…" aria-label="Find in all filters" autocomplete="off"><button class="mg-x" data-mgclose aria-label="Close the filters">×</button></div>
      <div class="mg-b"></div>
      <div class="mg-f"><button class="link" data-mgclear>Clear all</button><button class="btn primary" data-mgclose></button></div>`;
    this.body();
  }
  body() {
    const S = this.h.S, box = $(".mg-b", this.el), top = box.scrollTop, act = document.activeElement, key = box.contains(act) ? act.dataset.k : null;
    const q = this.q.toLowerCase(), fields = this.fields(!!q), { out, spans, years } = this.counts(fields);
    const ranges = q ? [] : this.ranges(), groups = FC.groups || [["", [...fields, ...RANGES.map((g) => g.key)]]], seen = new Set(groups.flatMap((g) => g[1]));
    const rest = fields.filter((f) => !seen.has(f)), html = [];
    for (const [name, keys] of [...groups, [FC.groups ? "Other" : "", rest]]) {
      const inner = keys.map((k) => { const g = ranges.find((x) => x.key === k); return g ? this.range(g, spans.get(k), years.get(k)) : fields.includes(k) ? this.field(k, out.get(k), q) : ""; }).join("");
      if (inner) html.push(`<section class="mg-g${name ? "" : " flat"}">${name ? `<h3>${esc(name)}</h3>` : ""}${inner}</section>`);
    }
    box.innerHTML = (q ? "" : this.h.extra?.() || "") + html.join("") || `<p class="muted">${q ? `No filter has “${esc(this.q)}”. The search box at the top of the page also looks in the text of the records.` : "No filters for what is shown."}</p>`;
    if (T && !q && !this.types().length) box.insertAdjacentHTML("beforeend", `<p class="mg-tip muted">Choose a type above for its own filters, such as a coin’s mint or a card’s object. Finding a word here looks in all of them.</p>`);
    box.scrollTop = top;
    if (key) [...box.querySelectorAll("[data-k]")].find((e) => e.dataset.k === key)?.focus({ preventScroll: true });
    this.foot();
  }
  foot() { const n = this.h.count(); $(".mg-f .primary", this.el).textContent = n ? `Show ${fmtN(n)} ${n === 1 ? this.h.one : this.h.many}` : "No matches"; $("[data-mgclear]", this.el).hidden = !this.h.any(); }
  head(k, name, n, opened) { return `<button class="mg-fh" data-fold="${esc(k)}" data-k="h:${esc(k)}" aria-expanded="${opened}"><span>${esc(name)}</span>${n ? `<b>${n}</b>` : ""}<i aria-hidden="true">▾</i></button>`; }
  field(f, counts, q) {
    const sel = this.h.S.f[f] || new Set(), sk = sortKeyFor(f);
    let items = [...counts]; for (const v of sel) if (!counts.has(v)) items.push([v, 0]);
    if (q) { items = items.filter(([v]) => v.toLowerCase().includes(q)); if (!items.length && !label(f).toLowerCase().includes(q)) return ""; if (!items.length) items = [...counts]; }
    items.sort((a, b) => sel.has(b[0]) - sel.has(a[0]) || b[1] - a[1] || (sk ? sk(a[0]) - sk(b[0]) : AZ.compare(a[0], b[0])));
    const full = this.all.has(f), list = items.slice(0, full ? LONG : Math.max(TOP, sel.size)), opened = !!q || this.open.has(f) || !!sel.size;
    const more = items.length > list.length && !full ? `<button class="link mg-all" data-all="${esc(f)}" data-k="a:${esc(f)}">All ${fmtN(items.length)}</button>`
      : full ? `<button class="link mg-all" data-all="${esc(f)}" data-k="a:${esc(f)}">Fewer</button>${items.length > LONG ? `<small class="muted"> ${LONG} of ${fmtN(items.length)}; find a word above for the rest</small>` : ""}` : "";
    return `<div class="mg-s${opened ? " open" : ""}">${this.head(f, label(f), sel.size, opened)}<div class="mg-v"><ul class="pop-list${full ? " full" : ""}">${list.map(([v, n]) =>
      `<li><label><input type="checkbox" data-f="${esc(f)}" value="${esc(v)}" data-k="v:${esc(f)}:${esc(v)}" ${sel.has(v) ? "checked" : ""}><span class="fv" title="${esc(v)}">${esc(v)}</span><span class="fn">${fmtN(n)}</span></label></li>`).join("") || `<li class="muted small">None in what is shown</li>`}</ul>${more}</div></div>`;
  }
  range(g, m, ys) {
    const S = this.h.S, on = rangeOn(S, g), opened = on || this.open.has(g.key);
    return `<div class="mg-s${opened ? " open" : ""}">${this.head(g.key, g.label, on ? 1 : 0, opened)}<div class="mg-v">${rangeFields(S, g)}${spanChips(S, g, m, ys)}${ROLE.geo && g === RANGES[0] ? `<label class="check"><input type="checkbox" data-geo ${S.geo ? "checked" : ""}> Only ${esc(this.h.many)} with a map location</label>` : ""}</div></div>`;
  }

  bind() {
    const el = this.el, S = this.h.S, again = () => { this.h.update(); this.body(); };
    el.addEventListener("click", (e) => {
      e.stopPropagation();
      const hit = (s) => e.target.closest(s);
      if (hit("[data-mgclose]")) return this.hide(true);
      if (hit("[data-mgclear]")) { this.h.clear(); return this.body(); }
      const fold = hit("[data-fold]"), all = hit("[data-all]"), sp = hit("[data-span]");
      if (fold && PHONE.matches) { const k = fold.dataset.fold, o = fold.parentElement.classList.toggle("open"); fold.setAttribute("aria-expanded", o); o ? this.open.add(k) : this.open.delete(k); }
      if (all) { const k = all.dataset.all; this.all.has(k) ? this.all.delete(k) : this.all.add(k); this.open.add(k); this.body(); }
      if (sp) { pickSpan(S, sp); this.open.add(sp.dataset.span); again(); }
    });
    el.addEventListener("change", (e) => {
      if ("geo" in e.target.dataset) { S.geo = e.target.checked; return again(); }
      const cb = e.target.closest("input[type=checkbox]");
      if (cb) { const k = cb.dataset.f, set = (S.f[k] ||= new Set()); cb.checked ? set.add(cb.value) : set.delete(cb.value); if (!set.size) delete S.f[k]; this.open.add(k); return again(); }
      // a year typed: the panel is redrawn a moment later, so that the click that left the field still lands
      if (readRange(S, e.target)) { this.h.update(); this.foot(); setTimeout(() => this.isOpen && this.body(), 250); }
    });
    el.addEventListener("input", debounce((e) => { if (e.target.matches(".mg-q")) { this.q = e.target.value.trim(); this.body(); } }, 150));
    document.addEventListener("keydown", (e) => {
      if (!this.isOpen) return;
      if (e.key === "Escape") { e.preventDefault(); this.hide(true); }
      if (e.key === "Tab" && PHONE.matches) {  // the sheet covers the page: keep the focus in it
        const f = [...el.querySelectorAll("button, input")].filter((x) => x.offsetParent), i = f.indexOf(document.activeElement);
        if (e.shiftKey ? i <= 0 : i === f.length - 1) { e.preventDefault(); f[e.shiftKey ? f.length - 1 : 0]?.focus(); }
      }
    });
    // the path, not the target: a button of those bars is already redrawn (and out of the page) by the time the click gets here
    document.addEventListener("click", (e) => { if (this.isOpen && !e.composedPath().some((x) => x.matches?.("[data-mega], #typebar, #chips"))) this.hide(); });
    addEventListener("resize", () => this.isOpen && this.place());
  }
}

// ------------------------------------------------------------------ year ranges, shared by the panel and the bar's own pop-ups
export function rangeFields(S, g) {
  const box = (k, i) => `<input data-year="${k}" data-k="y:${k}" aria-label="${esc(g.label)} ${i ? "to" : "from"}" placeholder="${esc(g.ph[i])}" value="${S[k] != null ? esc(fmtYear(S[k])) : ""}">`;
  return `<div class="range-row">${box(g.a, 0)}<span>to</span>${box(g.b, 1)}</div>`;
}
// decades or centuries as one-click choices; inside one decade its single years too (the same click again goes back a step)
export function spanChips(S, g, m, ys) {
  const A = S[g.a], B = S[g.b], dec = g.year && A != null && B != null && Math.floor(A / 10) === Math.floor(B / 10) ? Math.floor(A / 10) : null;
  const chip = (a, b, text, n, back) => { const on = A === a && B === b; return `<button data-span="${esc(g.key)}" data-a="${on ? back?.[0] ?? "" : a}" data-b="${on ? back?.[1] ?? "" : b}" data-k="s:${esc(g.key)}:${a}:${b}" class="${on ? "on" : ""}" aria-pressed="${on}">${esc(text)}<small>${fmtN(n)}</small></button>`; };
  const main = [...m].sort((x, y) => x[0] - y[0]).map(([k, n]) => g.year ? chip(k * 10, k * 10 + 9, k * 10 + "s", n) : k > 0 ? chip((k - 1) * 100 + 1, k * 100, centuryLabel(k), n) : chip(k * 100, (k + 1) * 100 - 1, centuryLabel(k), n));
  const single = dec == null ? [] : [...ys].filter(([y]) => Math.floor(y / 10) === dec).sort((x, y) => x[0] - y[0]).map(([y, n]) => chip(y, y, String(y), n, [dec * 10, dec * 10 + 9]));
  return `<div class="spans">${main.join("")}</div>${single.length ? `<div class="spans years" role="group" aria-label="Years of the ${dec * 10}s">${single.join("")}</div>` : ""}`;
}
export function pickSpan(S, b) {
  const g = RANGES.find((x) => x.key === b.dataset.span), v = (x) => (x === "" ? null : +x);
  S[g.a] = v(b.dataset.a); S[g.b] = v(b.dataset.b);
}
export function readRange(S, input) {
  const k = input.dataset && input.dataset.year; if (!k) return false;
  S[k] = parseYearInput(input.value); return true;
}

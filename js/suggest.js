// Suggestions under the search box: what is typed, as a filter ("north" → Northeast Gate · Area), a year, or an object's number.
// Picking one replaces those words by the filter; the other words stay in the search. Enter without picking searches as always.
import { CFG, label, valuesOf, esc, fmtN } from "./data.js?v=2a70fce9e0";
import { RANGES } from "./filters.js?v=2a70fce9e0";

const MAX = 7, PER_FIELD = 2, T = CFG.typeField;
const fold = (s) => String(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const ORDER = [T, ...((CFG.filters || {}).groups || []).flatMap((g) => g[1])].filter(Boolean);
const FREE = ["Subject", "Subject of Observation"];  // free text: long lists of words, and areas that the Area filter has already
const rank = (f) => { const i = ORDER.indexOf(f); return i < 0 ? 50 : FREE.includes(f) || f === "Notebook" ? 40 : i; };

// host: {S, records(), fields(): the filters on offer, test(): the filters that are on, without the search, numberKey(text), update(),
//   results(text) (optional): while it gives {n, items: [{thumb, main, side, open()}], all()}, the list shows those instead (the viewer:
//   what matches, each opened where it is; no filter is added). Enter opens the first; the last line, all(), shows every match in the gallery.}
export class Suggest {
  constructor(input, host) {
    this.in = input; this.h = host; this.items = []; this.at = -1; this.key = null;
    this.el = document.createElement("ul"); this.el.className = "qsugg"; this.el.id = "sugg"; this.el.hidden = true;
    this.el.setAttribute("role", "listbox"); this.el.setAttribute("aria-label", "Suggestions");
    input.parentElement.appendChild(this.el);
    for (const [k, v] of Object.entries({ role: "combobox", "aria-autocomplete": "list", "aria-controls": "sugg", "aria-expanded": "false" })) input.setAttribute(k, v);
    input.addEventListener("input", () => { clearTimeout(this.t); this.t = setTimeout(() => this.show(), 90); });
    input.addEventListener("keydown", (e) => this.keydown(e));
    input.addEventListener("blur", () => setTimeout(() => this.hide(), 150));
    this.el.addEventListener("pointerdown", (e) => e.preventDefault());  // keeps the focus in the box, so that the blur doesn't close the list first
    this.el.addEventListener("click", (e) => { const li = e.target.closest("[data-i]"); if (li) this.pick(+li.dataset.i); });
  }
  // every value of every filter with how many records have it, among what the other filters leave
  values() {
    const { S } = this.h, key = JSON.stringify([Object.entries(S.f).map(([k, s]) => [k, ...s]), RANGES.map((g) => [S[g.a], S[g.b]]), S.geo]);
    if (key === this.key) return this.list;
    const test = this.h.test(), fs = [...(T ? [T] : []), ...this.h.fields()], m = new Map(fs.map((f) => [f, new Map()])), nums = new Map();
    this.years = new Map(RANGES.filter((g) => g.year).map((g) => [g.key, new Map()]));
    for (const r of this.h.records()) {
      if (!test(r)) continue;
      for (const f of fs) for (const v of valuesOf(r, f)) if (v && !S.f[f]?.has(v)) { const c = m.get(f); c.set(v, (c.get(v) || 0) + 1); }
      for (const g of RANGES) if (g.year) for (const [y] of g.spans(r)) { const c = this.years.get(g.key); c.set(y, (c.get(y) || 0) + 1); }
      const n = r["Inventory number"] || r["INVENTORY NUMBER"]; if (n) { const k = this.h.numberKey(n), o = nums.get(k); o ? o.n++ : nums.set(k, { name: String(n).replace(/_/g, " ").replace(/([ -])0+(?=\d)/g, "$1"), n: 1 }); }
    }
    this.nums = nums; this.key = key;
    return (this.list = [...m].flatMap(([f, c]) => [...c].map(([v, n]) => ({ f, v, n, t: fold(v) }))));
  }
  find(text) {
    const all = this.values(), words = text.trim().split(/\s+/).filter(Boolean), out = [];
    if (!words.length || text.trim().length < 2) return out;
    const num = /^[A-Za-zΣ]{2,4}[\s_-]*\d[\d\s_-]*$/.test(text.trim()) ? this.h.numberKey(text) : "";
    if (num) {
      const hits = [...this.nums].filter(([k]) => k.startsWith(num)).sort((a, b) => (b[0] === num) - (a[0] === num) || a[0].length - b[0].length || (a[0] < b[0] ? -1 : 1)).slice(0, 5);
      if (hits.length) return hits.map(([, o]) => ({ q: o.name, main: o.name, side: "Object", n: o.n }));
    }
    // all the words first, then fewer and fewer of the last ones ("lamp north": no filter has both, so "north")
    for (let i = 0; i < words.length && !out.length; i++) {
      const part = words.slice(i).join(" "), q = fold(part), rest = words.slice(0, i).join(" "), y = /^(1[89]|20)\d\d(s?)$/.exec(part);
      if (q.length < 2) break;
      if (y) {
        const a = parseInt(part, 10), b = y[2] ? a + 9 : a;
        for (const g of RANGES) if (g.year) { let n = 0; for (const [k, c] of this.years.get(g.key)) if (k >= a && k <= b) n += c; if (n) out.push({ g, a, b, rest, main: part, side: g.label, n }); }
        if (out.length) return out;
      }
      const per = new Map(), score = (x) => x.t === q ? 0 : x.t.startsWith(q) ? 1 : new RegExp("(^|[^\\p{L}\\p{N}])" + q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "u").test(x.t) ? 2 : 9;
      const hits = all.filter((x) => x.t.includes(q)).map((x) => [score(x), x]).filter(([s]) => s < 9)
        .sort((a, b) => a[0] - b[0] || rank(a[1].f) - rank(b[1].f) || b[1].n - a[1].n);
      for (const [, x] of hits) { const n = per.get(x.f) || 0, free = FREE.includes(x.f); if (n >= PER_FIELD || (free && (x.v.length > 40 || out.some((o) => fold(o.main) === x.t)))) continue; per.set(x.f, n + 1); out.push({ ...x, rest, main: x.v, side: label(x.f) }); if (out.length === MAX) break; }
    }
    return out;
  }
  show() {
    const text = this.in.value, here = document.activeElement === this.in; this.at = -1;
    this.res = (here && this.h.results && this.h.results(text)) || null;
    if (this.res) return this.showResults(text);
    this.items = here ? this.find(text) : [];
    if (!this.items.length) return this.hide();
    const mark = fold(text.trim().split(/\s+/).pop()), hl = (s) => { const i = fold(s).indexOf(mark); return i < 0 || fold(s).length !== s.length ? esc(s) : esc(s.slice(0, i)) + "<b>" + esc(s.slice(i, i + mark.length)) + "</b>" + esc(s.slice(i + mark.length)); };
    this.el.innerHTML = this.items.map((x, i) => `<li role="option" id="sg${i}" data-i="${i}" aria-selected="false"><span class="sg-m">${hl(x.main)}</span><span class="sg-s">${esc(x.side)}</span><span class="sg-n">${fmtN(x.n)}</span></li>`).join("")
      + `<li class="sg-all" role="option" id="sg${this.items.length}" data-i="${this.items.length}" aria-selected="false"><span class="sg-m">Search everything for “${esc(text.trim())}”</span></li>`;
    this.el.hidden = false; this.in.setAttribute("aria-expanded", "true"); this.in.removeAttribute("aria-activedescendant");
  }
  // the viewer's list: objects and records that match, with their pictures
  showResults(text) {
    const { items, n } = this.res; this.items = items;
    if (!text.trim()) return this.hide();
    this.el.innerHTML = items.map((x, i) => `<li role="option" class="sg-r" id="sg${i}" data-i="${i}" aria-selected="false"><span class="sg-t">${x.thumb ? `<img src="${esc(x.thumb)}" alt="" loading="lazy">` : ""}</span><span class="sg-m">${esc(x.main)}</span><span class="sg-s">${esc(x.side)}</span></li>`).join("")
      + (n ? `<li class="sg-all" role="option" id="sg${items.length}" data-i="${items.length}" aria-selected="false"><span class="sg-m">See all ${fmtN(n)} in the gallery</span></li>`
           : items.length ? "" : `<li class="sg-none" aria-disabled="true"><span class="sg-m">Nothing found for “${esc(text.trim())}”</span></li>`);
    this.el.hidden = false; this.in.setAttribute("aria-expanded", "true"); this.in.removeAttribute("aria-activedescendant");
  }
  hide() { clearTimeout(this.t); this.el.hidden = true; this.in.setAttribute("aria-expanded", "false"); this.in.removeAttribute("aria-activedescendant"); }
  keydown(e) {
    if (e.key === "Enter") { const first = this.res && this.res.items.length ? 0 : -1; if (!this.el.hidden && Math.max(this.at, first) >= 0) { e.preventDefault(); this.pick(Math.max(this.at, first)); } else this.hide(); return; }
    if (this.el.hidden) return;
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); return this.hide(); }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault(); const n = this.items.length + (this.res && !this.res.n ? 0 : 1); if (!n) return;
    this.at = (this.at + (e.key === "ArrowDown" ? 1 : this.at < 0 ? 0 : -1) + n) % n;
    [...this.el.children].forEach((li, i) => { li.classList.toggle("on", i === this.at); li.setAttribute("aria-selected", i === this.at); });
    this.in.setAttribute("aria-activedescendant", "sg" + this.at);
  }
  pick(i) {
    const x = this.items[i], { S } = this.h; this.hide();
    if (this.res) { this.in.blur(); return x ? x.open() : this.res.all(); }  // the viewer: open it there; the last line: all of them, in the gallery
    if (!x) return this.in.blur();  // "search everything": the results already show
    if (x.q) S.q = x.q; else S.q = x.rest;
    if (x.g) { S[x.g.a] = x.a; S[x.g.b] = x.b; } else if (x.f) (S.f[x.f] ||= new Set()).add(x.v);
    this.in.value = S.q; this.h.update();
  }
}

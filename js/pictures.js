// The page "Drawings and photos" (scripts/pictures.py): search and filters over data/pictures.json, forty entries at a time.
// The search is in the address (?trench=RB+77-2&kind=Plan), so it can be bookmarked and sent.
(async () => {
  const box = document.getElementById("pics"), SHOW = 40;
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
  let D;
  try { const r = await fetch(box.dataset.src); if (!r.ok) throw 0; D = await r.json(); }
  catch (e) { box.firstElementChild.textContent = "The list could not be loaded. Reload the page to try again."; return; }

  const plural = { "Photograph": "Photos", "Plan": "Plans", "Section": "Sections", "Wall or feature": "Walls and features", "Object or detail": "Objects and details", "Other drawing": "Other drawings" };
  const rows = D.books.flatMap(([notebook, area, year, list]) => list.map(([scan, page, kind, what, caption, trench, trenchHow, date, dateHow, film, frame, photo]) =>
    ({ notebook, area, year, scan, page, kind: D.kinds[kind], what, caption, trench, trenchHow, date, dateHow, film, frame, photo,
      words: [what, caption, area, trench.join(" "), film, notebook, scan].join(" ").toLowerCase() })));
  const FILTERS = [["year", "Year", (r) => [r.year]], ["area", "Area", (r) => [r.area]], ["trench", "Trench", (r) => r.trench], ["notebook", "Notebook", (r) => [r.notebook]],
    ["date", "Date", (r) => [r.date]], ["film", "Film", (r) => [r.film]]];
  const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const day = (d) => { const [y, m, n] = d.split("-"); return `${+n} ${MONTHS[m - 1]} ${y}`; };
  const by = new Intl.Collator("en", { numeric: true }).compare;
  const state = { q: "", kind: "" }; FILTERS.forEach(([k]) => { state[k] = ""; });
  let shown = SHOW, hits = [];

  // the controls
  box.replaceChildren();
  const kinds = el("div", "pic-kinds"); kinds.setAttribute("role", "group"); kinds.setAttribute("aria-label", "Kind");
  const form = el("div", "pic-form"), label = (id, text, ctl) => { const l = el("label", "", text); l.htmlFor = ctl.id = "pic-" + id; l.append(ctl); return l; };
  const q = el("input"); q.type = "search"; q.placeholder = "For example: hypocaust doorway"; q.autocomplete = "off";
  const ql = label("q", "Search descriptions and captions", q); ql.className = "wide"; form.append(ql);
  const sel = {};
  for (const [k, name] of FILTERS) form.append(label(k, name, sel[k] = el("select")));
  const bar = el("div", "pic-bar"), count = el("b"), clear = el("button", "btn", "Clear"), csv = el("a", "btn", "Download all (CSV)");
  count.setAttribute("role", "status"); clear.type = "button"; csv.href = box.dataset.csv; csv.setAttribute("download", ""); bar.append(count, clear, csv);
  const list = el("ol", "pic-list"), none = el("p", "muted", "Nothing matches. Try fewer words, or press Clear."), more = el("button", "btn pic-more", "Show more"); more.type = "button";
  box.append(kinds, form, bar, list, none, more);

  const fits = (r, but) => state.q.toLowerCase().split(/\s+/).every((w) => r.words.includes(w)) && (but === "kind" || !state.kind || r.kind === state.kind)
    && FILTERS.every(([k, , of]) => k === but || !state[k] || of(r).includes(state[k]));

  function entry(r) {
    const li = el("li"), text = el("div"), facts = el("div", "pic-facts");
    text.append(el("h3", "", r.what.charAt(0).toUpperCase() + r.what.slice(1)));
    if (r.caption) text.append(el("p", "", (r.kind === "Photograph" ? "Caption: " : "Written there: ") + r.caption));
    const say = (v, how, many) => (v ? (how === "earlier" ? "Probably " : "") + v : how === "several" ? `Several ${many} on the page` : "");
    for (const t of [say(r.trench.join(", "), r.trenchHow, "trenches"), say(r.date && day(r.date), r.dateHow, "dates"), !r.trench.length && r.area]) if (t) facts.append(el("div", "", t));
    const to = (id, t) => { const a = el("a", "", t); a.href = box.dataset.open + id.split("/").map(encodeURIComponent).join("/"); return a; };
    if (r.film) { const f = el("div", "", r.photo ? "" : `Film ${r.film}, frame ${r.frame}`); if (r.photo) f.append(to("photos/" + r.photo, `Negative ${r.film}, frame ${r.frame}`)); facts.append(f); }
    facts.append(to("notebooks/" + r.scan, r.notebook + (r.page ? ", " + r.page : "")));
    const k = el("div"); k.append(el("span", "pic-kind", r.kind === "Photograph" ? "Photo" : r.kind));
    li.append(k, text, facts);
    return li;
  }

  function draw() {
    const ofKind = rows.filter((r) => fits(r, "kind"));
    hits = ofKind.filter((r) => !state.kind || r.kind === state.kind);
    kinds.replaceChildren(...["", ...D.kinds].map((k) => {
      const b = el("button", "btn" + (state.kind === k ? " primary" : ""), (k ? plural[k] : "All") + " "); b.type = "button";
      b.append(el("b", "", (k ? ofKind.filter((r) => r.kind === k).length : ofKind.length).toLocaleString("en")));
      b.setAttribute("aria-pressed", state.kind === k);
      b.onclick = () => { set({ kind: k }); kinds.children[["", ...D.kinds].indexOf(k)].focus(); };
      return b;
    }));
    for (const [k, , of] of FILTERS) {  // each list offers what the other choices leave
      const v = [...new Set(rows.filter((r) => fits(r, k)).flatMap(of))].filter(Boolean).sort(by);
      if (state[k] && !v.includes(state[k])) v.unshift(state[k]);
      sel[k].replaceChildren(new Option("All", ""), ...v.map((x) => new Option(k === "date" ? day(x) : x, x)));
      sel[k].value = state[k];
    }
    count.textContent = hits.length === 1 ? "1 entry" : hits.length.toLocaleString("en") + " entries";
    list.replaceChildren(...hits.slice(0, shown).map(entry));
    none.hidden = hits.length > 0; more.hidden = hits.length <= shown;
  }
  function set(change) {
    Object.assign(state, change); shown = SHOW;
    const p = new URLSearchParams(Object.entries(state).filter(([, v]) => v));
    history.replaceState(null, "", location.pathname + (String(p) ? "?" + p : "") + location.hash);
    draw();
  }
  let wait = 0;
  q.oninput = () => { clearTimeout(wait); wait = setTimeout(() => set({ q: q.value.trim() }), 150); };
  for (const [k] of FILTERS) sel[k].onchange = () => set({ [k]: sel[k].value });
  clear.onclick = () => { q.value = ""; set(Object.fromEntries(Object.keys(state).map((k) => [k, ""]))); q.focus(); };
  more.onclick = () => { const at = shown; shown += SHOW; list.append(...hits.slice(at, shown).map(entry)); more.hidden = hits.length <= shown; list.children[at].querySelector("a").focus({ preventScroll: true }); };
  for (const [k, v] of new URLSearchParams(location.search)) if (k in state) state[k] = v;
  q.value = state.q;
  draw();
})();

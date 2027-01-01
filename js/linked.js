// The side pane of the full-screen viewer: the objects linked with the record on screen, with their cards, photographs,
// drawings and notebook pages, beside it. The links are data/links.json (scripts/build_links.py says where they come from).
import { VIEW, nameOf, thumbUrl, mediumUrl, imageCount, imageLabel, rooted, uri, esc } from "./data.js?v=eff3e7fed5";
import { wheelZoom, keepInside, fitted } from "./panzoom.js?v=eff3e7fed5";
import { hasText, textReady, loadText, textOf, statusOf, showText } from "./fulltext.js?v=eff3e7fed5";

const HOW = { named: ["Named on this card", "The card on screen names this object"], read: ["Read on the page", "The number was read on this page"], index: ["In the notebook’s index", "The notebook’s own index of finds gives this page"], card: ["Cited by the card", "The object’s inventory card gives this page"], coin: ["Cited by the coin catalog", "The coin catalog gives this page"], caption: ["Named in the caption", "The slide’s caption gives this number"] };
// a link to a record of this site: a click opens it in the viewer (with Back), Ctrl/Cmd + click in a new tab
const recLink = (r, html, cls = "") => `<a class="${cls}" href="#${esc(uri(r).split("#")[1])}" data-ls="${esc(r._src)}" data-lp="${esc(r._id)}">${html}</a>`;
const num = (k) => k.replace(/\d+/g, (d) => d.padStart(6, "0"));
// the object view's strip: the sources of an object grouped by kind, in this order
const GROUPS = [["Card", "Cards"], ["Photo", "Photos"], ["Drawing", "Drawings"], ["Slide", "Slides"], ["Notebook", "Notebook pages"], ["Named", "Named on cards"]];
const FOLD = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M5 12h14"/></svg>`;

// a number as in links.json, without leading zeros but with the year's: "08-003" -> "08-3", "0969" -> "969" (norm() in scripts/build_links.py)
const bare = (n) => n.replace(/^0+(?=\d+$)/, "").replace(/-0+(?=\d)/, "-");
export class Linked {
  // find(src, id) -> record or undefined; open(record) shows it in the main viewer
  constructor(data, { find, open }) {
    this.find = find; this.open = open; this.data = data;
    this.byRec = new Map(); this.onPage = new Map();
    for (const [k, o] of Object.entries(data.objects)) if (o.rec) this.byRec.set(o.rec.join("\u0001"), k);
    for (const [p, list] of Object.entries(data.pages)) for (const [k, how] of list) (this.onPage.get(k) || this.onPage.set(k, []).get(k)).push([p, how]);
    this.slides = new Map();  // object -> slides that name it
    for (const [src, recs] of Object.entries(data.recs || {})) if (["colorslides", "gregory"].includes(src)) for (const [id, list] of Object.entries(recs)) for (const [k] of list) (this.slides.get(k) || this.slides.set(k, []).get(k)).push([src, id]);
    this.citing = new Map();  // object -> cards that name it
    for (const [id, list] of Object.entries((data.recs || {}).inventory || {})) for (const [k, how] of list) if ("named" in how) (this.citing.get(k) || this.citing.set(k, []).get(k)).push(id);
    this.el = document.createElement("aside"); this.el.className = "lb-linked"; this.el.setAttribute("aria-label", "Linked objects");
    this.el.addEventListener("click", (e) => {
      const o = e.target.closest("[data-lo]"), it = e.target.closest("[data-li]"), g = e.target.closest("[data-lp]");
      if (o) this.pick(o.dataset.lo);
      else if (it) { this.k = +it.dataset.li; this.render(); }
      else if (g && !(e.metaKey || e.ctrlKey || e.shiftKey)) { e.preventDefault(); const r = this.find(g.dataset.ls, g.dataset.lp); if (r) this.open(r); }
    });
    this.zoomer();
  }
  // the links of a record: [[object, how], …]; a coin is an object itself, a card or a slide belongs to objects
  of(r) {
    const self = this.byRec.get(r._src + "\u0001" + r._id);
    if (self) return this.items(self, r).length ? [[self, {}]] : [];
    const own = this.data.recs && this.data.recs[r._src] && this.data.recs[r._src][r._id];
    if (own) return own.filter(([k]) => this.items(k, r).length);  // nothing beside the record itself: no link
    return (r._src === "notebooks" && this.data.pages[r._id]) || [];
  }
  // the objects a record is or names, also those with nothing beside the record itself (the object view still shows it): the View by switch
  objs(r) {
    const self = this.byRec.get(r._src + "\u0001" + r._id); if (self) return [self];
    const own = this.data.recs && this.data.recs[r._src] && this.data.recs[r._src][r._id];
    if (own) return own.map(([k]) => k).filter((k) => this.items(k, {}).length);
    return ((r._src === "notebooks" && this.data.pages[r._id]) || []).map(([k]) => k);
  }
  // objects for the search box in the viewer: by number ("ipg 68-2" → IPG 68-2…, IPG 68-20…), else by the words of their type and card text
  search(text, max) {
    const norm = (s) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[\s_.-]+/g, " ").replace(/(^| )0+(?=\d)/g, "$1").trim();
    const same = Object.fromEntries(Object.entries(this.data.same || {}).map(([a, b]) => [a.toLowerCase(), b.toLowerCase()]));
    let q = norm(text); const [head, ...rest] = q.split(" "); if (same[head]) q = [same[head], ...rest].join(" ");
    const words = q.split(" ").filter(Boolean), byNum = [], byWord = [];
    if (!words.length) return [];
    for (const [k, o] of Object.entries(this.data.objects)) {
      const nk = norm(k);
      if (nk === q || nk.startsWith(q + " ") || (/\d$/.test(q) ? nk.startsWith(q) : false)) byNum.push(k);
      else if (byWord.length < max) { const hay = norm([k, o.type, o.text].filter(Boolean).join(" ")); if (words.every((w) => hay.includes(w))) byWord.push(k); }
    }
    const num = (k) => k.replace(/\d+/g, (d) => d.padStart(6, "0"));
    return [...byNum.sort((a, b) => (norm(a) !== q) - (norm(b) !== q) || num(a).localeCompare(num(b))), ...byWord].filter((k) => this.items(k, {}).length).slice(0, max)
      .map((k) => { const o = this.data.objects[k] || {}, it = this.items(k, {})[0]; return { key: k, type: o.type || "", thumb: it && (it.s || it.m) }; });
  }
  pick(key) { this.cur = key; this.k = 0; this.render(); this.onPick && this.onPick(); }
  places(r) { return (r._src === "notebooks" && this.data.places && this.data.places[r._id]) || []; }
  show(r) {
    const list = this.of(r);
    if (!list.some(([k]) => k === this.cur)) this.cur = list.length ? list[0][0] : null;  // stay on an object that the next page has too
    this.rec = r; this.list = list; this.k = 0;
    if (this.el.isConnected && this.el.offsetParent) this.render();
    return list.length;
  }
  // everything there is to see of an object, without what is on screen already.
  // l: what it is (Card 1, Photo, Notebook), n: its name, r: its record, if it has one on this site
  items(key, r) {
    const o = this.data.objects[key] || { items: [] }, out = o.items.filter((x) => !x.r || x.r[0] !== r._src || x.r[1] !== r._id).map((x) => this.named(key, x)), rec = o.rec && this.find(...o.rec);
    if (rec && rec !== r) for (let k = 0; k < imageCount(rec); k++) if (mediumUrl(rec, k)) out.push({ l: imageCount(rec) > 1 ? imageLabel(k) : "Photo", n: nameOf(rec), s: thumbUrl(rec, k), m: mediumUrl(rec, k), r: o.rec });
    for (const [p] of this.onPage.get(key) || []) { const pr = this.find("notebooks", p); if (pr && pr !== r) out.push({ l: "Notebook", s: thumbUrl(pr), m: mediumUrl(pr), n: nameOf(pr), r: ["notebooks", p] }); }
    for (const [s, id] of this.slides.get(key) || []) { const sr = this.find(s, id); if (sr && sr !== r) out.push({ l: "Slide", s: thumbUrl(sr), m: mediumUrl(sr), n: nameOf(sr), r: [s, id] }); }
    for (const id of this.citing.get(key) || []) { const cr = this.find("inventory", id); if (cr && cr !== r) out.push({ l: "Named on", s: thumbUrl(cr), m: mediumUrl(cr), n: nameOf(cr), r: ["inventory", id] }); }
    return out;
  }
  // a number in the page text ("IRP 69-28") -> the object it opens in the pane, or "" if there is nothing to show
  objectOf(kind, n, letter, r) {
    const k = `${(this.data.same || {})[kind] || kind} ${bare(n)}`, on = this.of(r).map(([x]) => x);
    return [k + (letter || ""), k].find((x) => on.includes(x) || (r._src === "notebooks" && this.data.objects[x] && this.items(x, r).length)) || "";
  }
  named(key, x) {
    const r = x.r && this.find(...x.r), [kind] = x.l.split(" "), file = decodeURIComponent(x.o.split("/").pop()).replace(/\.\w+$/, "");
    if (r) return { ...x, l: /^\w+( \d+)?$/.test(x.l) ? x.l : kind, n: nameOf(r) };
    if (kind === "Photo") return { ...x, l: kind, n: x.l.includes("#") ? x.l.slice(6) : file };  // "Photo 67-BW-8 #5"; a whole film's pictures go by file name
    return { ...x, n: kind === "Drawing" ? key : file };
  }
  // the name of an item as a link: to its record, or (photographs, drawings) to the picture itself in a new tab
  link(x, cls) {
    const r = x.r && this.find(...x.r), html = `<small>${esc(x.l)}</small> ${esc(x.n)}`;
    return r ? recLink(r, html, cls) : `<a class="${cls}" href="${esc(rooted(x.m || x.o))}" target="_blank" rel="noopener" title="Open the picture in a new tab">${html} ↗</a>`;
  }
  // the pane's header: what it shows (the objects linked with the record on screen), and a button to fold it away
  head() {
    const n = this.list.length, what = this.rec._src === "notebooks" ? "page" : "record";
    return `<div class="lb-ph" data-k="linked"><b>Linked</b><span class="lb-ph-t">${n ? `${n} ${n === 1 ? "object" : "objects"} on this ${what}` : `to this ${what}`}</span>` +
      (this.cur && this.data.objects[this.cur] && VIEW.objectView !== false ? `<button class="lk-obj" data-a="object" title="Everything about ${esc(this.cur)} in one view (O)">Object view</button>` : "") +
      `<button class="lb-ph-x" data-a="linked" title="Fold away (L)" aria-label="Fold the Linked pane away">${FOLD}</button></div>`;
  }
  render() {
    const { el, list, cur, rec } = this;
    if (this.dossier && cur) return this.renderDossier();
    if (!list.length && !cur) { el.innerHTML = this.head() + `<p class="lk-none">Nothing is linked to this ${rec._src === "notebooks" ? "page" : "record"} yet.</p>`; return; }
    const o = this.data.objects[cur] || { items: [], facts: [] }, how = (list.find(([k]) => k === cur) || [0, {}])[1], items = this.items(cur, rec);
    const it = items[(this.k = Math.min(this.k, Math.max(0, items.length - 1)))], cat = o.rec && this.find(...o.rec);
    const pages = (this.onPage.get(cur) || []).filter(([p]) => p !== rec._id && this.find("notebooks", p)).sort((a, b) => num(a[0]).localeCompare(num(b[0])));
    el.innerHTML = this.head() + `
      ${list.length > 1 ? `<div class="lk-objs" role="group" aria-label="Objects on this ${rec._src === "notebooks" ? "page" : "record"}">${list.map(([k]) => `<button data-lo="${esc(k)}" class="${k === cur ? "on" : ""}">${esc(k)}</button>`).join("")}</div>` : ""}
      ${rec._src === "notebooks" && !this.places(rec).length ? `<p class="lk-hint">The numbers on this page can’t be clicked yet. Use the list here.</p>` : ""}
      <div class="lk-title"><h3>${esc(cur)}</h3><span>${esc(how.read || how.index || o.type || "")}</span></div>
      ${it ? `<div class="lk-cap">${this.link(it, "")}</div>` : ""}
      <div class="lk-view" title="Double-click or pinch to zoom, drag to move">${it ? `<img alt="${esc(cur + ", " + it.l)}" draggable="false">` : `<p class="lk-none">No card, photograph or drawing found yet.</p>`}</div>
      ${items.length ? `<div class="lk-items">${items.map((x, i) => `<div class="${i === this.k ? "on" : ""}"><button data-li="${i}" title="Show it here" aria-label="Show ${esc(x.l + " " + x.n)} here"><img loading="lazy" alt=""></button>${this.link(x, "")}</div>`).join("")}</div>` : ""}
      <div class="lk-text">
        ${Object.keys(how).filter((h) => HOW[h]).map((h) => `<b class="lk-how by-${h}" title="${esc(HOW[h][1])}">${esc(HOW[h][0])}</b>`).join("")}${o.unchecked ? `<b class="lk-how by-un" title="Read from the card by computer; nobody has checked it yet">Card text not checked yet</b>` : ""}
        ${o.text ? `<p>${esc(o.text)}</p>` : ""}
        ${(o.facts || []).length ? `<dl>${o.facts.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}</dl>` : ""}
        ${cat && cat !== rec ? recLink(cat, "Catalog record", "lk-go") : ""}
        ${pages.length ? `<div class="lk-head">Notebook pages</div>${pages.map(([p]) => { const r = this.find("notebooks", p); return recLink(r, esc(nameOf(r)), "lk-go"); }).join("")}` : ""}
      </div>`;
    const fall = (im, urls) => { urls = urls.filter(Boolean).map(rooted); im.onerror = () => { const n = urls.shift(); n ? (im.src = n) : im.classList.add("broken"); }; im.onerror(); };
    el.querySelectorAll(".lk-items img").forEach((im, i) => fall(im, [items[i].s, items[i].m, items[i].o]));
    this.img = el.querySelector(".lk-view img");
    if (!it || this.shown !== it.m) { this.z = 1; this.x = this.y = 0; }  // the same card on the next page stays as it was
    this.shown = it && it.m;
    if (this.img) { this.img.onload = () => this.place(); if (this.z > 1) this.place(); }
    if (it) fall(this.img, [it.m, it.o]);
  }
  // ---------------------------------------------------------------- the object view
  // One object on the whole width of the viewer: every source of it (cards, photographs, drawings, slides, notebook pages, the cards
  // that name it) in a strip grouped by kind, the one chosen large, and beside it what is known of the object and every passage that names it.
  renderDossier() {
    const { el, list, cur, rec } = this, o = this.data.objects[cur] || { items: [], facts: [] }, items = this.items(cur, {});
    const it = items[(this.k = Math.min(this.k, Math.max(0, items.length - 1)))], cat = o.rec && this.find(...o.rec);
    const groups = GROUPS.map(([w, name]) => [name, items.map((x, i) => [x, i]).filter(([x]) => x.l.split(" ")[0] === w)]);
    const rest = items.map((x, i) => [x, i]).filter(([x]) => !GROUPS.some(([w]) => x.l.split(" ")[0] === w));
    if (rest.length) groups.push(["Other", rest]);
    const thumb = ([x, i]) => `<button data-li="${i}" class="${i === this.k ? "on" : ""}" title="${esc(x.l + " · " + x.n)}"><img loading="lazy" alt="">${cap(x)}</button>`;
    // a card by its number on the object; a notebook page as notebook and page, on two lines
    function cap(x) { const m = /^(.*), (p+\. .*)$/.exec(x.n); return /^Card \d+$/.test(x.l) ? `<span>${esc(x.l)}</span>` : m ? `<span>${esc(m[2])}</span><small>${esc(m[1])}</small>` : `<span>${esc(x.n)}</span>`; }
    const ms = this.mentions(cur);
    const what = rec._src === "notebooks" ? "page" : "record";
    el.innerHTML = `
      <div class="lb-ph" data-k="linked"><b>Object</b><span class="lb-ph-t">${esc(cur)}${o.type ? " · " + esc(o.type) : ""}</span>
        <button class="lk-obj" data-a="object" title="Back to the ${what} (O, Esc)">← Back to the ${what}</button></div>
      ${list.length > 1 ? `<div class="lk-objs dz-objs" role="group" aria-label="Objects on this ${what}"><span>On this ${what}:</span>${list.map(([k]) => `<button data-lo="${esc(k)}" class="${k === cur ? "on" : ""}">${esc(k)}</button>`).join("")}</div>` : ""}
      <div class="dz-strip" aria-label="Sources of ${esc(cur)}">${groups.filter(([, g]) => g.length).map(([name, g]) => `<div class="dz-group"><b>${esc(name)} · ${g.length}</b><div>${g.map(thumb).join("")}</div></div>`).join("") || `<p class="lk-none">No card, photograph or drawing found yet.</p>`}</div>
      <div class="dz-main">
        <section class="dz-stage" aria-label="Source">
          <div class="lb-ph" data-k="scan"><b>Source</b><span class="lb-ph-t">${it ? `${esc(it.l)} · ${esc(it.n)}` : ""}</span>${it ? this.openLink(it) : ""}</div>
          <div class="lk-view" title="Double-click or pinch to zoom, drag to move">${it ? `<img alt="${esc(cur + ", " + it.l)}" draggable="false">` : `<p class="lk-none">Nothing to show yet.</p>`}</div>
        </section>
        <section class="dz-side" aria-label="About ${esc(cur)}">
          <div class="lb-ph" data-k="fields"><b>About</b><span class="lb-ph-t">${esc(cur)}</span></div>
          <div class="lk-text dz-about">
            ${o.unchecked ? `<b class="lk-how by-un" title="Read from the card by computer; nobody has checked it yet">Card text not checked yet</b>` : ""}
            ${o.text ? `<p>${esc(o.text)}</p>` : ""}
            ${(o.facts || []).length ? `<dl>${o.facts.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("")}</dl>` : ""}
            ${cat ? recLink(cat, "Catalog record", "lk-go") : ""}
            ${!o.text && !(o.facts || []).length && !cat ? `<p class="lk-none">Nothing is known of it beyond its sources yet.</p>` : ""}
          </div>
          <div class="lb-ph" data-k="text"><b>Mentions</b><span class="lb-ph-t">${ms.length ? `${ms.length} ${ms.length === 1 ? "page or card names" : "pages and cards name"} it` : "none found yet"}</span></div>
          <div class="dz-mentions">${this.renderMentions(cur, ms)}</div>
        </section>
      </div>`;
    const fall = (im, urls) => { urls = urls.filter(Boolean).map(rooted); im.onerror = () => { const n = urls.shift(); n ? (im.src = n) : im.classList.add("broken"); }; im.onerror(); };
    el.querySelectorAll(".dz-strip img").forEach((im) => { const x = items[+im.parentNode.dataset.li]; fall(im, [x.s, x.m, x.o]); });
    this.img = el.querySelector(".lk-view img");
    if (!it || this.shown !== it.m) { this.z = 1; this.x = this.y = 0; }
    this.shown = it && it.m;
    if (this.img) { this.img.onload = () => this.place(); if (this.z > 1) this.place(); }
    if (it) fall(this.img, [it.m, it.o]);
    const on = el.querySelector(".dz-strip .on"); on && on.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
  // the object view's "Open": the source's own record in the viewer, or a picture without a record in a new tab
  openLink(x) {
    const r = x.r && this.find(...x.r);
    return r ? recLink(r, "Open " + (r._src === "notebooks" ? "the page" : r._src === "inventory" ? "the card" : "the record"), "lk-obj")
      : `<a class="lk-obj" href="${esc(rooted(x.m || x.o))}" target="_blank" rel="noopener" title="Open the picture in a new tab">Open the picture ↗</a>`;
  }
  // the notebook pages and cards that name an object: [[record, how], …], in the order of the pages
  mentions(key) {
    const pages = (this.onPage.get(key) || []).map(([p, how]) => [this.find("notebooks", p), how]);
    const cards = (this.citing.get(key) || []).map((id) => [this.find("inventory", id), { named: 1 }]);
    return [...pages, ...cards].filter(([r]) => r).sort((a, b) => num(a[0]._id).localeCompare(num(b[0]._id)));
  }
  // the lines of a text where the object's number is written, with the line before and after, the number marked
  excerpt(r, key) {
    const x = textOf(r); if (!x) return null;
    const same = this.data.same || {}, norm = (kind, n, letter) => `${same[kind] || kind} ${bare(n)}`;
    const hit = (kind, n, letter) => (norm(kind, n) + (letter || "") === key || norm(kind, n) === key ? key : "");
    const lines = x.t.split("\n"), html = lines.map((l) => showText(l, [], hit).replace(/<button class="pt-num"[^>]*>([\s\S]*?)<\/button>/g, '<mark class="dz-hit">$1</mark>'));
    const at = html.map((h, i) => (h.includes("dz-hit") ? i : -1)).filter((i) => i >= 0).slice(0, 3);
    if (!at.length) return { x, html: "" };
    const keep = new Set(at.flatMap((i) => [i - 1, i, i + 1]).filter((i) => i >= 0 && i < lines.length && lines[i].trim() && !/^-- /.test(lines[i]) || at.includes(i)));
    let out = "", last = -2;
    for (const i of [...keep].sort((a, b) => a - b)) { out += (last >= 0 && i > last + 1 ? "<span class='dz-gap'>…</span>\n" : "") + html[i] + "\n"; last = i; }
    return { x, html: out.trim() };
  }
  renderMentions(key, ms) {
    if (!ms.length) return `<p class="lk-none">No notebook page or card names it yet.</p>`;
    if (hasText() && !textReady()) { loadText().then(() => this.dossier && this.cur === key && this.render(), () => {}); return `<p class="lk-none">Loading the texts…</p>`; }
    return ms.map(([r, how]) => {
      const e = hasText() ? this.excerpt(r, key) : null;
      const badges = Object.keys(how).filter((h) => HOW[h]).map((h) => `<b class="lk-how by-${h}" title="${esc(HOW[h][1])}">${esc(h === "named" ? "Names it" : HOW[h][0])}</b>`).join("");
      const body = e && e.html ? `<div class="pt">${e.html}</div>` : `<p class="lk-hint">${e ? "The number is not written out in the text; linked " + (how.index ? "by the notebook’s index." : how.card ? "by the object’s card." : "by its reading.") : "The text of this " + (r._src === "notebooks" ? "page" : "card") + " has not been read yet."}</p>`;
      return `<article class="dz-m"><div>${recLink(r, esc(nameOf(r)), "dz-m-name")} ${badges}</div>${body}${e && e.x ? `<small>${esc(statusOf(e.x))}</small>` : ""}</article>`;
    }).join("");
  }
  place() {
    if (!this.img) return;
    if (this.z <= 1) { this.z = 1; this.x = this.y = 0; }
    const [w, h] = fitted(this.img);
    [this.x, this.y] = keepInside(this.x, this.y, w * this.z, h * this.z, this.img.clientWidth, this.img.clientHeight);
    this.img.style.transform = `translate(${this.x}px,${this.y}px) scale(${this.z})`;
  }
  // double click, pinch and drag in the pane's own picture. The wheel scrolls the pane; it zooms with Ctrl or Cmd, and while the picture is zoomed
  zoomer() {
    const el = this.el, box = (e) => e.target.closest(".lk-view");
    const zoom = (e, z) => {
      const b = box(e).getBoundingClientRect(), px = e.clientX - b.left - b.width / 2, py = e.clientY - b.top - b.height / 2;
      z = Math.max(1, Math.min(8, z)); this.x = px - (px - this.x) * z / this.z; this.y = py - (py - this.y) * z / this.z; this.z = z; this.place();
    };
    let d = null;
    el.addEventListener("wheel", (e) => { if (!box(e) || !this.img || !(e.ctrlKey || e.metaKey || this.z > 1)) return; e.preventDefault(); zoom(e, this.z * wheelZoom(e)); }, { passive: false });
    el.addEventListener("dblclick", (e) => { if (box(e) && this.img) zoom(e, this.z > 1 ? 1 : 2.5); });
    el.addEventListener("pointerdown", (e) => { if (box(e) && this.img && this.z > 1) { d = [e.clientX - this.x, e.clientY - this.y]; box(e).setPointerCapture(e.pointerId); } });
    el.addEventListener("pointermove", (e) => { if (d) { this.x = e.clientX - d[0]; this.y = e.clientY - d[1]; this.place(); } });
    for (const t of ["pointerup", "pointercancel"]) el.addEventListener(t, () => (d = null));
  }
}

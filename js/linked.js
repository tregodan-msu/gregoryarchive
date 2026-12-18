// The side pane of the full-screen viewer: the objects linked with the record on screen, with their cards, photographs,
// drawings and notebook pages, beside it. The links are data/links.json (scripts/build_links.py says where they come from).
import { nameOf, thumbUrl, mediumUrl, imageCount, imageLabel, rooted, uri, esc } from "./data.js?v=7b9413c31c";
import { wheelZoom, keepInside, fitted } from "./panzoom.js?v=7b9413c31c";

const HOW = { named: ["Named on this card", "The card on screen names this object"], read: ["Read on the page", "The number was read on this page"], index: ["In the notebook’s index", "The notebook’s own index of finds gives this page"], card: ["Cited by the card", "The object’s inventory card gives this page"], coin: ["Cited by the coin catalog", "The coin catalog gives this page"], caption: ["Named in the caption", "The slide’s caption gives this number"] };
// a link to a record of this site: a click opens it in the viewer (with Back), Ctrl/Cmd + click in a new tab
const recLink = (r, html, cls = "") => `<a class="${cls}" href="#${esc(uri(r).split("#")[1])}" data-ls="${esc(r._src)}" data-lp="${esc(r._id)}">${html}</a>`;
const num = (k) => k.replace(/\d+/g, (d) => d.padStart(6, "0"));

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
    const k = `${(this.data.same || {})[kind] || kind} ${n.replace(/(^|-)0+(?=\d)/g, "$1")}`, on = this.of(r).map(([x]) => x);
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
  render() {
    const { el, list, cur, rec } = this;
    if (!list.length && !cur) { el.innerHTML = `<p class="lk-none">Nothing is linked to this ${rec._src === "notebooks" ? "page" : "record"} yet.</p>`; return; }
    const o = this.data.objects[cur] || { items: [], facts: [] }, how = (list.find(([k]) => k === cur) || [0, {}])[1], items = this.items(cur, rec);
    const it = items[(this.k = Math.min(this.k, Math.max(0, items.length - 1)))], cat = o.rec && this.find(...o.rec);
    const pages = (this.onPage.get(cur) || []).filter(([p]) => p !== rec._id && this.find("notebooks", p)).sort((a, b) => num(a[0]).localeCompare(num(b[0])));
    el.innerHTML = `
      ${list.length > 1 ? `<div class="lk-head">On this ${rec._src === "notebooks" ? "page" : "record"}: ${list.length}</div><div class="lk-objs">${list.map(([k]) => `<button data-lo="${esc(k)}" class="${k === cur ? "on" : ""}">${esc(k)}</button>`).join("")}</div>` : ""}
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

// Fullscreen single-image viewer: next/prev, rotate, zoom + pan, all metadata,
// download, keyboard, filmstrip, shareable link. Ported from the Airtable extension.
import { handle, lost, seen } from "./focus.js?v=2a70fce9e0";
import { CFG, ROLE, GROUP, VIEW, viewerPrefs, saveViewerPref, currentBg, applyPhotoTheme, label, titleOf, nameOf, imageCount, imageLabel, fullUrl, mediumUrl, thumbUrl, downloadUrl, originalsHidden, attachFallback, esc, fmtN, uri, rooted } from "./data.js?v=2a70fce9e0";
import { hasText, hasTextTab, loadText, textReady, textOf, statusOf, showText, FIELD } from "./fulltext.js?v=2a70fce9e0";
import { analyze, screenPpm, setScreenPpm, DEFAULT_PPM, scaleSvg } from "./imgtools.js?v=2a70fce9e0";
import { wheelZoom, keepInside, fitted } from "./panzoom.js?v=2a70fce9e0";
import { hasObjects, objectOf, describe } from "./objects.js?v=2a70fce9e0";

const ICON = {
  prev: '<path d="M15 18l-6-6 6-6"/>', next: '<path d="M9 18l6-6-6-6"/>',
  rotL: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>',
  rotR: '<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>',
  zin: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3M11 8v6M8 11h6"/>',
  zout: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3M8 11h6"/>',
  fit: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.01"/>',
  dl: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  fs: '<path d="M8 3H3v5M16 3h5v5M8 21H3v-5M16 21h5v-5"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16v4z"/>',
  bg: '<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor"/>',
  linked: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M13 4v16M16 9h2M16 13h2"/>',
  ruler: '<rect x="2" y="8" width="20" height="8" rx="1"/><path d="M6 8v3M10 8v4M14 8v3M18 8v4"/>',
  fold: '<path d="M5 12h14"/>',
};
// Desktop: the viewer is a row of panes, each with a header that says what it shows. A pane folded away becomes a narrow
// labeled strip in its place (a click opens it again). The layouts are named sets of open panes; the picture is always there.
const LAYOUTS = [
  ["read", "Read", "The picture and the text written on it", { info: 0, text: 1, linked: 0 }],
  ["compare", "Compare", "The picture and everything linked to it", { info: 0, text: 0, linked: 1 }],
  ["catalog", "Catalog", "The picture and its fields", { info: 1, text: 0, linked: 0 }],
  ["all", "Everything", "Every pane open", { info: 1, text: 1, linked: 1 }],
];
const PANE_KEY = { info: "fields", text: "text", linked: "linked" };  // the color of each kind of pane (app.css --k-…)
const fold = (a, name, key) => `<button class="lb-ph-x" data-a="${a}" title="Fold away (${key})" aria-label="Fold the ${name} pane away">${svg("fold")}</button>`;
const svg = (k) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICON[k]}</svg>`;

export class Lightbox {
  // set (optional): lets the viewer narrow and reorder the records it steps through without closing:
  //   { sorts: [[key, label]], sort: () => key, setSort(key), chips: () => [{ k, label }], remove(k), clear(), filter(field, value) }
  //   setSort / remove / clear / filter change the page's own filters and sort, then hand back the new list (see setList).
  // belowTop: the viewer opens under the page's own top bar (name, search, views), which stays in sight; its own header is the
  //   second row (layouts and tools). Fullscreen (F) still covers everything.
  constructor({ onFilter, onClose, onIndex, onJump, onEdit, fieldsFor, set, edit, words, belowTop } = {}) {
    this.belowTop = !!belowTop;
    this.words = words || (() => []);  // what is being searched for, marked in the page text
    this.set = set || null;
    this.onJump = onJump; this.trail = [];  // where Back returns to, after following links in the Linked pane
    // the editor passes `edit` ({get, set, dirty, readonly, textarea, status, save, note: HTML shown above the picture}): the info panel then shows every
    // field as an input, empty ones too, and a Save button; nothing else about the viewer changes
    this.edit = edit || null;
    this.onFilter = onFilter; this.onClose = onClose; this.onIndex = onIndex; this.onEdit = onEdit;
    this.fieldsFor = fieldsFor || ((r) => Object.keys(r).filter((k) => !k.startsWith("_")));
    this.list = []; this.i = 0; this.k = 0; this.rot = 0; this.zoom = 1; this.tx = 0; this.ty = 0;
    // what a visitor sets stays set from image to image and from visit to visit (viewerPrefs, kept in this browser):
    // info panel open / closed and its tab, the fields they chose, which side of a two-sided record, background, scale bar.
    // Zoom and position stay while moving through images (this.keep) and start again from "fit" when the viewer is reopened.
    const P = viewerPrefs();
    this.showInfo = P.info ?? matchMedia("(min-width: 800px)").matches;
    this.showText = P.text ?? true;  // the Text pane beside the picture (desktop; on a phone the text is a tab of the information panel)
    this.wide = matchMedia("(min-width: 861px)");  // panes side by side, with headers and layouts
    this.allFields = P.tab ? P.tab === "all" : VIEW.infoDefault !== "key";
    this.myFields = Array.isArray(P.fields) ? P.fields : null;  // the visitor's own pick of fields, instead of the site's key fields
    this.choosing = false;
    this.sideK = +P.side || 0;
    this.keep = null;  // null = fit; {life: 2} = 200% of actual size (records with a known size); {z: 2.5} = 2.5 × the fitted view
    this.bg = currentBg();
    this.scaleOn = viewerPrefs().scale ?? VIEW.scaleOn !== false;
    this.meas = null; this.mode = "fit";
    this.build();
    // the Image pane's full screen begins or ends: its button follows (the picture is refitted by the ResizeObserver)
    document.addEventListener("fullscreenchange", () => {
      const on = document.fullscreenElement === this.stage, b = this.el.querySelector('[data-a="imgfs"]');  // the Image pane's button: Full screen or Exit
      b.querySelector("span").textContent = on ? "Exit" : "Full screen"; b.setAttribute("aria-pressed", on);
      b.title = on ? "Leave full screen (Esc)" : "The picture full screen (arrow keys: previous / next)";
    });
  }

  build() {
    const el = (this.el = document.createElement("div"));
    el.className = "lb"; el.hidden = true; el.tabIndex = -1; el.setAttribute("role", "dialog");
    if (!this.belowTop) el.setAttribute("aria-modal", "true");  // below the top bar, that bar stays in use; the rest of the page is inert (cover)
    el.innerHTML = `
      <header class="lb-head">
        <div class="lb-title"><button class="lb-back" data-a="back" hidden></button><span class="lb-pos"></span><h2></h2></div>
        <div class="lb-viewby" role="group" aria-label="View by" hidden><span>View by</span><button data-a="bypage">Page</button><button data-a="byobject">Object</button></div>
        <div class="lb-layouts" role="group" aria-label="Layout" hidden></div>
        <div class="lb-sides" hidden></div>
        <div class="lb-tools">
          <button data-a="rotL" title="Rotate left (Shift+R)">${svg("rotL")}</button>
          <button data-a="rotR" title="Rotate right (R)">${svg("rotR")}</button>
          <button data-a="zout" title="Zoom out (−)">${svg("zout")}</button>
          <label class="lb-zoom" title="Zoom"><span>Fit</span><select aria-label="Zoom"></select></label>
          <button data-a="zin" title="Zoom in (+)">${svg("zin")}</button>
          <button data-a="fit" title="Fit (0)">${svg("fit")}</button>
          <span class="sep"></span>
          <button data-a="scale" title="Scale bar (M)" hidden>${svg("ruler")}</button>
          <button data-a="bg" title="Black / white background (B)">${svg("bg")}</button>
          <button data-a="info" title="Information (I)">${svg("info")}</button>
          <button data-a="linked" class="lb-linkbtn" title="Linked objects, side by side (L)" hidden>${svg("linked")}<span></span></button>
          <button data-a="edit" title="Edit record (E)" hidden>${svg("edit")}</button>
          <a data-a="dl" title="Download original" target="_blank" rel="noopener">${svg("dl")}</a>
          <button data-a="link" title="Copy permanent link">${svg("link")}</button>
          <button data-a="fs" title="Fullscreen (F)">${svg("fs")}</button>
          <button data-a="close" title="Close (Esc)">${svg("close")}</button>
        </div>
      </header>
      <div class="lb-note" hidden></div>
      <div class="lb-body">
        <button class="lb-rail" data-a="info" data-k="fields" hidden><i></i><span>Fields</span></button>
        <aside class="lb-info" aria-label="Fields"><div class="lb-ph" data-k="fields"><b>Fields</b><span class="lb-ph-t"></span>${fold("info", "Fields", "I")}</div><div class="lb-info-tabs"><button data-t="key">Key fields</button><button data-t="all">All fields</button><button data-t="text" hidden>Page text</button></div><div class="lb-sum" hidden></div><div class="lb-choose"></div><dl></dl></aside>
        <div class="lb-split" data-split="info" role="separator" aria-orientation="vertical" aria-label="Width of the information column" tabindex="0" title="Drag to resize, double-click to reset"></div>
        <button class="lb-nav prev" data-a="prev" title="Previous (←)" aria-label="Previous">${svg("prev")}</button>
        <div class="lb-stage">
          <div class="lb-ph lb-stage-h" data-k="scan"><b>Image</b><span class="lb-ph-t"></span><button class="lb-fsbtn" data-a="imgfs" title="The picture full screen (arrow keys: previous / next)">${svg("fs")}<span>Full screen</span></button></div>
          <button class="lb-fsnav prev" data-a="prev" title="Previous (←)" aria-label="Previous">${svg("prev")}</button>
          <button class="lb-fsnav next" data-a="next" title="Next (→)" aria-label="Next">${svg("next")}</button>
          <img class="lb-img" alt="" draggable="false">
          <div class="lb-spots"></div>
          <div class="lb-spin"></div>
          <div class="lb-res"></div>
          <div class="lb-scale" hidden></div>
          <div class="lb-cal" hidden></div>
        </div>
        <button class="lb-nav next" data-a="next" title="Next (→)" aria-label="Next">${svg("next")}</button>
        <div class="lb-split" data-split="text" role="separator" aria-orientation="vertical" aria-label="Width of the text column" tabindex="0" title="Drag to resize, double-click to reset"></div>
        <aside class="lb-text" aria-label="Text"><div class="lb-ph" data-k="text"><b>Text</b><span class="lb-ph-t"></span>${fold("text", "Text", "T")}</div><div class="lb-text-body"></div></aside>
        <button class="lb-rail" data-a="text" data-k="text" hidden><i></i><span>Text</span></button>
      </div>
      <footer class="lb-strip"></footer>
      <div class="lb-toast" hidden></div><p class="sr" role="status"></p>`;
    document.body.appendChild(el);
    this.img = el.querySelector(".lb-img");
    this.stage = el.querySelector(".lb-stage");
    if (this.onEdit) el.querySelector('[data-a="edit"]').hidden = false;

    el.addEventListener("click", (e) => {
      const lay = e.target.closest("[data-lay]");
      if (lay) { this.layout(lay.dataset.lay); return; }
      const b = e.target.closest("[data-a]");
      if (b) { if (b.dataset.a !== "dl") e.preventDefault(); this.act(b.dataset.a); return; }
      const t = e.target.closest("[data-t]");
      if (t) {
        this.choosing = false; this.textTab = t.dataset.t === "text";
        if (!this.textTab) { this.allFields = t.dataset.t === "all"; saveViewerPref("tab", this.allFields ? "all" : "key"); }
        this.renderInfo(); return;
      }
      const pk = e.target.closest("[data-pk]");
      if (pk) {
        if (pk.dataset.pk === "toggle") this.choosing = !this.choosing;
        else { if (pk.dataset.pk === "reset") { this.myFields = null; saveViewerPref("fields", null); } this.choosing = false; }
        this.renderInfo(); return;
      }
      if (this.choosing && !e.target.closest(".lb-choose")) { this.choosing = false; this.renderInfo(); }
      const f = e.target.closest("[data-ff]");
      if (f && this.set) { e.preventDefault(); this.setList(this.set.filter(f.dataset.ff, f.dataset.fv), `${label(f.dataset.ff)}: ${f.dataset.fv}`); return; }
      if (f && this.onFilter) { this.onFilter(f.dataset.ff, f.dataset.fv); this.close(); return; }
      const ch = e.target.closest("[data-chip]");
      if (ch && this.set) { this.setList(ch.dataset.chip === "*" ? this.set.clear() : this.set.remove(ch.dataset.chip)); return; }
      const sd = e.target.closest("[data-side]");
      if (sd) { this.side(+sd.dataset.side); return; }
      const s = e.target.closest("[data-si]");
      if (s) this.go(+s.dataset.si);
    });
    el.addEventListener("change", (e) => {
      const c = e.target.closest("[data-pf]"); if (!c) return;
      const all = this.fieldsFor(this.rec), on = new Set(this.keyFields());
      c.checked ? on.add(c.value) : on.delete(c.value);
      this.myFields = [...this.keyFields().filter((f) => on.has(f)), ...all.filter((f) => on.has(f) && !this.keyFields().includes(f))];
      this.allFields = false; saveViewerPref("fields", this.myFields); saveViewerPref("tab", "key");
      this.renderInfo(true);  // the fields below follow each tick; the open list stays as it is
    });
    this.zsel = el.querySelector(".lb-zoom select");
    this.zsel.addEventListener("change", () => { const v = this.zsel.value; this.zsel.value = ""; this.zoomTo(v); });
    // what a click or key redraws keeps the focus (after the handler above has run)
    el.addEventListener("click", (e) => { const b = e.target.closest("button, a, [tabindex]"); if (!el.hidden && b && lost()) this.refocus(handle(b)); });
    this.keyHandler = (e) => { const had = el.contains(document.activeElement) && handle(document.activeElement); this.key(e); if (had && !el.hidden && lost()) this.refocus(had); };
    this.wide.addEventListener("change", () => { if (!this.el.hidden) this.refresh(); });
    this.el.querySelector(".lb-text-body").addEventListener("click", (e) => this.numClick(e));
    this.splits();
    new ResizeObserver(() => { if (!this.el.hidden) { this.apply(); this.splitValues(); } }).observe(this.stage);  // the window, or a panel beside it, changed size

    // pan + wheel zoom
    let drag = null;
    this.stage.addEventListener("pointerdown", (e) => {
      if (e.target.closest("button, .lb-cal, .lb-ph")) return;
      drag = { x: e.clientX, y: e.clientY, tx: this.tx, ty: this.ty, moved: false };
      this.stage.setPointerCapture(e.pointerId);
    });
    this.stage.addEventListener("pointermove", (e) => {
      if (!drag) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (Math.abs(dx) + Math.abs(dy) > 4) drag.moved = true;
      if (this.zoom !== 1) { this.tx = drag.tx + dx; this.ty = drag.ty + dy; this.apply(); }
    });
    this.stage.addEventListener("pointerup", (e) => {
      if (!drag) return;
      const dx = e.clientX - drag.x;
      if (this.zoom === 1 && drag.moved && Math.abs(dx) > 60) this.go(this.i + (dx < 0 ? 1 : -1)); // swipe
      drag = null;
    });
    el.addEventListener("change", (e) => {
      const inp = e.target.closest("[data-ef]"); if (!inp || !this.edit) return;
      this.edit.set(this.rec, inp.dataset.ef, inp.value);
      inp.classList.toggle("dirty", this.edit.dirty(this.rec, inp.dataset.ef));
      this.renderEditStatus();
    });
    el.addEventListener("click", (e) => {
      if (!e.target.closest("[data-es]") || !this.edit) return;
      if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
      setTimeout(() => Promise.resolve(this.edit.save()).then(() => { if (!this.el.hidden) this.renderInfo(); }), 0);
    });
    this.stage.addEventListener("dblclick", (e) => { if (e.target.closest("button, .lb-cal")) return; this.zoom !== 1 ? this.fit() : this.setZoom(2.5, e); });
    this.stage.addEventListener("wheel", (e) => { if (e.target.closest(".lb-cal")) return; e.preventDefault(); this.setZoom(this.zoom * wheelZoom(e), e); }, { passive: false });
  }

  refocus(sel) { const find = (s) => s && [...this.el.querySelectorAll(s)].find(seen);
    const b = find(sel) || find((/\[data-a="[^"]+"\]/.exec(sel) || [])[0]);  // a folded pane's button and its rail share the action
    (b || this.el).focus({ preventScroll: true }); }
  // The page under the viewer can't be reached while it is covered; the top bar can, unless the viewer covers that too (css, low windows).
  cover(on) {
    for (const x of document.body.children) {
      if (x === this.el || /^(SCRIPT|STYLE)$/.test(x.tagName) || x.matches(".top") && !matchMedia("(max-height: 480px)").matches) continue;
      if (on && !x.inert) { x.inert = true; x.dataset.covered = ""; } else if (!on && "covered" in x.dataset) { x.inert = false; delete x.dataset.covered; }
    }
  }

  open(list, index) {
    const fresh = this.el.hidden;
    if (fresh && this.belowTop) { this.opener = lost() ? null : document.activeElement; this.openerSel = handle(this.opener); }
    this.trail = []; this.list = list; this.el.hidden = false; document.body.classList.add("lb-open");
    this.el.classList.toggle("sub", this.belowTop);
    document.addEventListener("keydown", this.keyHandler);
    this.el.classList.toggle("noinfo", !this.showInfo); this.el.classList.toggle("panes", this.wide.matches);
    this.theme();
    this.keep = null; this.zoom = 1; this.tx = this.ty = 0;
    this.go(index, true);
    if (this.belowTop) { this.cover(true); if (fresh && !document.activeElement?.closest("#q") || lost()) this.el.focus({ preventScroll: true }); }
  }
  close() {
    if (this.el.hidden) return;
    const back = this.belowTop && (lost() || this.el.contains(document.activeElement));
    if (document.fullscreenElement && document.fullscreenElement === this.stage) document.exitFullscreen().catch(() => {});
    this.object(false);
    this.el.hidden = true; document.body.classList.remove("lb-open");
    document.removeEventListener("keydown", this.keyHandler);
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    if (this.belowTop) this.cover(false);
    this.onClose && this.onClose();
    if (!back) return;  // closed from the top bar: the focus stays there
    const o = this.opener;
    const to = seen(o) ? o : this.openerSel && [...document.querySelectorAll("#view " + this.openerSel)].find(seen) || document.querySelector("#view");
    to?.focus({ preventScroll: seen(o) });
  }
  get rec() { return this.list[this.i]; }
  // side pane with the objects linked with this record (js/linked.js); only on a site that has data/links.json
  setLinked(linked) {
    this.linked = linked; this.showLinked = viewerPrefs().linked ?? false;
    const s = document.createElement("div");
    s.className = "lb-split"; s.dataset.split = "linked"; s.tabIndex = 0; s.title = "Drag to resize, double-click to reset";
    for (const [k, v] of [["role", "separator"], ["aria-orientation", "vertical"], ["aria-label", "Width of the linked column"]]) s.setAttribute(k, v);
    const rail = document.createElement("button");
    rail.className = "lb-rail"; rail.dataset.a = "linked"; rail.dataset.k = "linked"; rail.hidden = true; rail.innerHTML = "<i></i><span>Linked</span><em></em>";
    this.el.querySelector(".lb-body").append(s, linked.el, rail);
    this.spots = this.el.querySelector(".lb-spots");
    linked.onPick = () => this.markSpots();
    this.spots.addEventListener("click", (e) => {
      const b = e.target.closest("[data-sp]"); if (!b) return;
      if (!this.showLinked) this.toggleLinked(true);
      linked.pick(b.dataset.sp);
    });
    this.el.querySelector(".lb-info dl").addEventListener("click", (e) => this.numClick(e));
    if (!this.el.hidden) this.refresh();
  }
  // an artifact number in the page text: show its object in the Linked pane
  numClick(e) {
    const b = e.target.closest("[data-num]"), linked = this.linked; if (!b || !linked) return;
    if (!this.showLinked) this.toggleLinked(true);
    linked.pick(b.dataset.num);
    if (matchMedia("(max-width: 799px)").matches) { this.showInfo = false; this.el.classList.add("noinfo"); const t = linked.el.querySelector(".lk-title"); t && t.scrollIntoView({ block: "start" }); }  // on a phone the text lies over the pane
  }
  renderLinked() {
    if (!this.linked) return;
    const b = this.el.querySelector('[data-a="linked"]'), n = this.linked.of(this.rec).length;
    this.el.classList.toggle("haslinked", this.showLinked && (n > 0 || this.rec._src === "notebooks"));  // paging through a notebook, the pane stays put
    b.hidden = !n && this.rec._src !== "notebooks"; b.classList.toggle("on", this.showLinked); b.querySelector("span").textContent = this.linkWords(this.rec, n) || "Linked";
    b.disabled = !n && !this.showLinked;
    this.linked.show(this.rec);
    // artifact and photo numbers on the page that can be clicked
    this.spots.innerHTML = "<div>" + this.linked.places(this.rec).map(([k, x0, y0, x1, y1]) =>
      `<button data-sp="${esc(k)}" title="${esc(k)}" aria-label="Show ${esc(k)}" style="left:${x0 * 100}%;top:${y0 * 100}%;width:${(x1 - x0) * 100}%;height:${(y1 - y0) * 100}%"></button>`).join("") + "</div>";
    this.markSpots(); this.placeSpots(); this.renderSummary(); this.renderPanes();
  }
  // what the Linked button and the summary say: the gallery's own words for an object ("2 cards · 2 photos · 3 pages"),
  // else the object a photograph or page names, or how many it names
  linkWords(r, n) {
    const has = hasObjects() && objectOf(r) ? describe(r).has : "";
    if (has && n) return has;
    if (!n) return "";
    return n === 1 ? this.linked.of(r)[0][0] : `${n} objects`;
  }
  // the top of the info panel: what the object is, where and when it was found, and everything linked with it
  renderSummary() {
    const box = this.el.querySelector(".lb-sum"), r = this.rec; if (!box || !r) return;
    const n = this.linked ? this.linked.of(r).length : 0, obj = hasObjects() && objectOf(r) ? describe(r) : null;
    const off = this.edit || this.el.classList.contains("showtext");  // not over the page text, not in the editor
    if (off || (!obj && !n)) { box.hidden = true; box.innerHTML = ""; return; }
    const trench = r.Trench && !(obj && obj.line.includes(r.Trench)) ? r.Trench : "";
    const line = obj ? [...obj.line.split(" · "), trench].filter(Boolean).map((x) => `<span class="nb">${esc(x)}</span>`).join(" · ") : "";  // a part never breaks inside
    box.hidden = false;
    box.innerHTML = (obj ? `<b>${esc(obj.title)}</b>${line ? `<span>${line}</span>` : ""}` : "") +
      (n ? `<button data-a="showlinked" class="${this.showLinked ? "on" : ""}" title="See everything linked with it, side by side (L)">${obj ? "" : "Linked: "}${esc(this.linkWords(r, n))}<i>→</i></button>` : "");
  }
  markSpots() { this.spots.querySelectorAll("[data-sp]").forEach((b) => b.classList.toggle("on", this.showLinked && b.dataset.sp === this.linked.cur));
    this.el.querySelectorAll("[data-num]").forEach((b) => b.classList.toggle("on", this.showLinked && b.dataset.num === this.linked.cur)); }
  // the layer lies exactly on the picture: same box, same zoom, position and rotation
  placeSpots() {
    if (!this.spots) return;
    const im = this.img, box = this.spots.firstChild, k = im.naturalWidth ? Math.min(im.clientWidth / im.naturalWidth, im.clientHeight / im.naturalHeight) : 0;
    this.spots.style.transform = im.style.transform;
    this.spots.style.setProperty("--px", 1 / (this.zoom * this.rotFit()) + "px");  // one screen pixel, whatever the zoom
    if (box) { box.style.width = im.naturalWidth * k + "px"; box.style.height = im.naturalHeight * k + "px"; }
  }
  toggleLinked(on = !this.showLinked) { this.showLinked = on; saveViewerPref("linked", on); this.renderLinked(); this.apply(); }

  // ---------------------------------------------------------------- panes and layouts (desktop)
  // which panes this record can have: Text where its collection has transcriptions, Linked where something is linked
  canText(r = this.rec) { return !!r && hasText() && !this.edit && hasTextTab(r); }
  canLinked(r = this.rec) { return !!(this.linked && r && (this.linked.of(r).length || r._src === "notebooks")); }
  // the layouts this site offers: those that need text only where there is text, those that need links only where there are links
  layouts() {
    const text = hasText() && !this.edit, linked = !!this.linked;
    const list = LAYOUTS.filter(([k]) => k === "catalog" || (k === "read" ? text : k === "compare" ? linked : text || linked));
    return list.length > 1 ? list : [];
  }
  layout(k) {
    const L = LAYOUTS.find((x) => x[0] === k); if (!L) return;
    const p = L[3]; this.showInfo = !!p.info; this.showText = !!p.text; this.showLinked = !!p.linked;
    saveViewerPref("info", this.showInfo); saveViewerPref("text", this.showText); saveViewerPref("linked", this.showLinked);
    this.refresh();
  }
  nextLayout() {
    const list = this.layouts(); if (!list.length) return;
    const i = list.findIndex(([k]) => k === this.activeLayout()), [k, name] = list[(i + 1) % list.length];
    this.layout(k); this.toast("Layout: " + name);
  }
  // the layout whose panes are the ones open now; none once a pane has been opened or folded by hand
  activeLayout() {
    const text = hasText() && !this.edit, linked = !!this.linked;
    const on = this.layouts().find(([, , , p]) => !!p.info === this.showInfo && (!text || !!p.text === this.showText) && (!linked || !!p.linked === this.showLinked));
    return on ? on[0] : "";
  }
  refresh() {
    if (!this.rec) return;
    this.el.classList.toggle("noinfo", !this.showInfo);
    this.renderInfo(); this.renderLinked(); this.renderTextPane(); this.renderPanes(); this.apply();
  }
  renderPanes() {
    const r = this.rec, wide = this.wide.matches, c = this.el.classList; if (!r) return;
    c.toggle("panes", wide);
    const q = (s) => this.el.querySelector(s), n = this.linked ? this.linked.of(r).length : 0;
    q('.lb-rail[data-k="fields"]').hidden = !wide || this.showInfo;
    q('.lb-rail[data-k="text"]').hidden = !wide || !this.canText(r) || this.showText;
    const lr = q('.lb-rail[data-k="linked"]');
    if (lr) { lr.hidden = !wide || !this.canLinked(r) || this.showLinked; lr.querySelector("em").textContent = n || ""; lr.title = (this.linkWords(r, n) || "Linked") + " (L)"; }
    q('.lb-rail[data-k="fields"]').title = "Fields (I)"; q('.lb-rail[data-k="text"]').title = "Text (T)";
    q(".lb-info .lb-ph-t").textContent = nameOf(r);
    q(".lb-stage-h .lb-ph-t").textContent = imageCount(r) > 1 ? `${nameOf(r)} · ${imageLabel(this.k) || "Image " + (this.k + 1)}` : nameOf(r);
    this.renderViewBy();
    const bar = q(".lb-layouts"), list = wide && !(this.linked && this.linked.dossier) ? this.layouts() : [], on = this.activeLayout();
    bar.hidden = !list.length;
    bar.innerHTML = list.map(([k, name, what, p]) => {
      const parts = [["scan", 3], ...Object.keys(p).filter((x) => p[x] && (x === "info" || (x === "text" ? hasText() : !!this.linked))).map((x) => [PANE_KEY[x], 2])];
      return `<button data-lay="${k}" class="${k === on ? "on" : ""}" aria-pressed="${k === on}" title="${esc(what)} (V: next layout)"><span class="lb-glyph" aria-hidden="true">${parts.map(([kk, f]) => `<i data-k="${kk}" style="flex:${f}"></i>`).join("")}</span><span class="lb-lay-n">${esc(name)}</span></button>`;
    }).join("");
  }
  // The object view: the object shown in the Linked pane (linked.cur) on the whole width, with all its sources and mentions.
  // The record on screen stays the viewer's record; Page (or O, Esc) returns to it as it was.
  // Switched off per site with "objectView": false in site.json "viewer" (Isthmia, 20 Dec 2026: not ready yet): every way in comes here.
  object(on = !(this.linked && this.linked.dossier)) {
    const L = this.linked; if (!L || (on && (!L.cur || VIEW.objectView === false))) return;
    if (on === L.dossier) return;
    L.dossier = on; L.k = 0; L.z = 1; L.shown = null;
    this.el.classList.toggle("dossier", on);
    L.render(); this.renderPanes();
    if (!on) { this.renderLinked(); this.apply(); }
  }
  // an object picked in the search box: its object view (from the record's own view too; Page returns to the record)
  openObject(key) {
    const L = this.linked; if (!L || !key) return;
    L.cur = key; L.k = 0; L.shown = null;
    if (L.dossier) { L.render(); this.renderViewBy(); } else this.object(true);
  }
  // the View by switch in the header, left of the layouts: on records with linked objects, and always on a notebook page (one that names no
  // object yet has Object greyed out, so the switch stays in the same place from page to page)
  renderViewBy() {
    const r = this.rec, L = this.linked, box = this.el.querySelector(".lb-viewby"); if (!r) return;
    const n = L ? L.objs(r).length : 0, on = !!(L && L.dossier);  // also an object with nothing but this record: the object view still shows it
    box.hidden = !(n || (L && r._src === "notebooks")) || !!this.edit || VIEW.objectView === false;
    box.querySelector('[data-a="byobject"]').disabled = !n;
    box.querySelector('[data-a="bypage"]').classList.toggle("on", !on); box.querySelector('[data-a="byobject"]').classList.toggle("on", on);
    box.querySelector('[data-a="bypage"]').setAttribute("aria-pressed", !on); box.querySelector('[data-a="byobject"]').setAttribute("aria-pressed", on);
    box.querySelector('[data-a="byobject"]').title = n ? `Everything about ${on ? L.cur : (L.cur || L.objs(r)[0])} in one view (O)` : "No object is named on this page yet";
    box.querySelector('[data-a="bypage"]').textContent = r._src === "notebooks" ? "Page" : "Record";
  }
  // the Text pane: what is written on the picture, beside it (desktop)
  renderTextPane() {
    const r = this.rec, box = this.el.querySelector(".lb-text-body"); if (!r) return;
    const on = this.wide.matches && this.canText(r) && this.showText;
    this.el.classList.toggle("hastext", on);
    this.el.querySelector(".lb-text .lb-ph-t").textContent = on ? nameOf(r) : "";
    if (!on) { box.innerHTML = ""; return; }
    this.renderText(r, box, () => this.renderTextPane());
  }
  // Follow a link from the Linked pane. Where we were (record, list, zoom, object shown beside it) is kept for Back.
  // A record outside the list on screen opens among its neighbours (the pages of its notebook, the other cards).
  showRecord(r) {
    const L = this.linked;
    const dossier = !!(L && L.dossier), k = L && L.k;
    if (dossier) this.object(false);  // a source opened from the object view: back to the viewer's own panes (Back returns to the object view)
    this.trail.push({ r: this.rec, list: this.list, rot: this.rot, keep: this.keep, tx: this.tx, ty: this.ty, cur: L && L.cur, k, dossier });
    this.onJump && this.onJump();
    let list = this.list;
    if (!list.includes(r)) {
      const book = (x) => x._id.split("_Page_")[0];
      list = (this.all ? this.all() : [r]).filter((x) => x._src === r._src && (r._src !== "notebooks" || book(x) === book(r)));
      if (!list.includes(r)) list = [r];
    }
    this.keep = null; this.list = list; this.go(list.indexOf(r));
    if (L) L.el.scrollTop = 0;
  }
  back() {
    const t = this.trail.pop(); if (!t) return;
    const L = this.linked;
    if (L && L.dossier) this.object(false);
    this.list = t.list.includes(t.r) ? t.list : [t.r, ...t.list];
    if (L) L.cur = t.cur;
    this.keep = t.keep; this.go(this.list.indexOf(t.r));
    this.rot = t.rot; this.tx = t.tx; this.ty = t.ty; if (t.keep) this.restore(); this.apply();
    if (L && L.list.length && L.cur === t.cur) { L.k = t.k; if (L.el.offsetParent) L.render(); }
    if (L && t.dossier && t.cur) { L.cur = t.cur; this.object(true); L.k = t.k || 0; L.render(); }
  }
  // the browser's Back button: true if it leads to where the last link was followed
  backTo(is) { const t = this.trail[this.trail.length - 1]; if (this.el.hidden || !t || !is(t.r)) return false; this.back(); return true; }

  // ---------------------------------------------------------------- the width of the columns
  // Drag a boundary, or focus it and use the arrow keys; double-click puts it back. Kept in this browser (info in pixels,
  // linked as a share of the window, so it suits another screen too). Not on phones, where the columns are stacked.
  // where each divider stands, for screen readers: the width of its pane as a share of the viewer
  splitValues() {
    const all = this.el.querySelector(".lb-body").clientWidth || 1;
    this.el.querySelectorAll(".lb-split").forEach((s) => {
      const p = this.el.querySelector(".lb-" + s.dataset.split), v = Math.round(100 * (p ? p.offsetWidth : 0) / all);
      for (const [k, x] of [["valuemin", 0], ["valuemax", 100], ["valuenow", v], ["valuetext", v + "% of the viewer"]]) s.setAttribute("aria-" + k, x);
    });
  }
  splits() {
    this.splitValues();
    const el = this.el, body = el.querySelector(".lb-body"), P = viewerPrefs(), MIN = { info: 180, text: 240, linked: 260 };
    const pane = (k) => el.querySelector(".lb-" + k), dir = (k) => (k === "info" ? 1 : -1);  // info is left of the picture, text and linked right
    const px = (k) => k !== "linked";  // info and text in pixels, linked as a share of the window
    const use = (k, v) => { el.classList.toggle("w-" + k, !!v); v ? el.style.setProperty("--w-" + k, px(k) ? v + "px" : v * 100 + "%") : el.style.removeProperty("--w-" + k); };
    const size = (k, w) => {
      const room = pane(k).offsetWidth + this.stage.offsetWidth - 240;  // the picture keeps at least 240 px
      w = Math.max(MIN[k], Math.min(room, w));
      const v = px(k) ? Math.round(w) : w / body.clientWidth;
      use(k, v); this.linked && this.linked.place(); return v;
    };
    use("info", P.wInfo); use("text", P.wText); use("linked", P.wLinked);
    const key = { info: "wInfo", text: "wText", linked: "wLinked" };
    let d = null;
    body.addEventListener("pointerdown", (e) => {
      const s = e.target.closest(".lb-split"); if (!s || e.button) return;
      const k = s.dataset.split; e.preventDefault(); s.setPointerCapture(e.pointerId); s.focus({ preventScroll: true });
      d = { s, k, x: e.clientX, w: pane(k).offsetWidth, v: null }; el.classList.add("splitting");
    });
    body.addEventListener("pointermove", (e) => { if (d && Math.abs(e.clientX - d.x) + (d.v ? 9 : 0) > 2) d.v = size(d.k, d.w + (e.clientX - d.x) * dir(d.k)); });
    for (const t of ["pointerup", "pointercancel"]) body.addEventListener(t, () => { if (!d) return; if (d.v) saveViewerPref(key[d.k], d.v); d = null; el.classList.remove("splitting"); });
    body.addEventListener("dblclick", (e) => { const s = e.target.closest(".lb-split"); if (s) { use(s.dataset.split, null); saveViewerPref(key[s.dataset.split], null); this.linked && this.linked.place(); } });
    body.addEventListener("keydown", (e) => {
      const s = e.target.closest(".lb-split"), dx = { ArrowLeft: -24, ArrowRight: 24 }[e.key]; if (!s || !dx) return;
      e.preventDefault(); e.stopPropagation();
      const k = s.dataset.split; saveViewerPref(key[k], size(k, pane(k).offsetWidth + dx * dir(k)));
    });
  }
  // A new set of records after a filter or sort change made in the viewer: stay on the image being shown.
  setList(list, said) {
    const r = this.rec; if (!r || !list) return;
    let i = list.indexOf(r);
    if (i < 0) { list = [r, ...list]; i = 0; }  // the image on screen is outside the filters (opened by its link): keep it, first in line
    this.list = list; this.i = i;
    for (const t of this.trail) t.list = list;  // Back then returns to that record in the new set
    this.renderPos(); this.renderInfo(); this.renderStrip(); this.prefetch();
    if (said) this.toast(`${fmtN(list.length)} with ${said}`);
  }
  renderPos() {
    const t = this.trail[this.trail.length - 1], b = this.el.querySelector(".lb-back");
    b.hidden = !t; this.el.classList.toggle("away", !!t);  // with Back showing, the layout buttons go without their names
    if (t) { b.textContent = "← Back to " + nameOf(t.r); b.title = "Back to where you were (Backspace)"; }
    this.el.querySelector(".lb-pos").textContent = `${fmtN(this.i + 1)} / ${fmtN(this.list.length)}`;
    const said = `${titleOf(this.rec)}, ${fmtN(this.i + 1)} of ${fmtN(this.list.length)}`;
    this.el.setAttribute("aria-label", said);  // read when the viewer opens; the status, when it goes on to another record
    clearTimeout(this.saying); this.saying = setTimeout(() => { const p = this.el.querySelector("p.sr"); if (p.textContent !== said) p.textContent = said; }, 400);
  }

  go(i, first) {
    if (!this.list.length) return;
    i = (i + this.list.length) % this.list.length;
    if (this.linked && this.linked.dossier && this.list[i] !== this.rec) this.object(false);  // another record: the viewer's own panes again
    this.i = i; this.rot = 0;
    const r = this.rec;
    this.k = Math.min(this.sideK, Math.max(0, imageCount(r) - 1));  // stay on the side last chosen (obverse / reverse)
    if (!this.keep) { this.zoom = 1; this.tx = this.ty = 0; }       // else zoom and position carry over (restore(), once the image is in)
    this.choosing = false;
    this.renderPos();
    this.el.querySelector("h2").textContent = titleOf(r);
    this.renderSides(r);
    this.loadImage(r);
    this.renderInfo(); this.renderStrip(); this.renderTextPane(); this.renderLinked(); this.renderNote();
    this.prefetch();
    this.onIndex && this.onIndex(r, i);
  }

  // records with several images (coin obverse / reverse): a switch in the header, S key flips
  renderSides(r) {
    const n = imageCount(r), box = this.el.querySelector(".lb-sides");
    box.hidden = n < 2;
    box.innerHTML = n < 2 ? "" : Array.from({ length: n }, (_, k) => `<button data-side="${k}" class="${k === this.k ? "on" : ""}">${esc(imageLabel(k) || "Image " + (k + 1))}</button>`).join("");
  }
  side(k) {
    const r = this.rec, n = imageCount(r); if (n < 2) return;
    this.k = this.sideK = (k + n) % n; saveViewerPref("side", this.sideK);
    this.rot = 0; if (!this.keep) { this.zoom = 1; this.tx = this.ty = 0; }
    this.renderSides(r); this.loadImage(r); this.renderPanes();
  }
  loadImage(r) {
    const k = this.k, img = this.img, med = mediumUrl(r, k), full = fullUrl(r, k);
    img.alt = [r[CFG.typeField], nameOf(r), imageCount(r) > 1 && imageLabel(k)].filter(Boolean).join(", ");  // "Coin, Corinth, View 1"
    const dl = this.el.querySelector('[data-a="dl"]'); dl.href = downloadUrl(r, k);
    dl.title = originalsHidden() ? "Download image (1600 px)" : "Download original";
    this.el.classList.add("loading");
    img.onload = () => { this.el.classList.remove("loading"); this.restore(); this.apply(); };
    attachFallback(img, r, k);
    this.measure(r, k, med);
    img.src = med; this.res = !full || med === full ? "full" : "medium"; // no original to switch to when hidden
    this.el.querySelector(".lb-res").textContent = this.res === "full" ? "" : "Preview · zoom in for full resolution";
  }
  upgrade() {
    // switch to the original scan when zooming past fit
    if (this.res === "full") return;
    const r = this.rec, k = this.k, full = fullUrl(r, k), pre = new Image();
    this.res = "full";
    this.el.querySelector(".lb-res").textContent = "Loading full resolution…";
    pre.onload = () => { if (this.rec === r && this.k === k) { this.img.src = full; this.el.querySelector(".lb-res").textContent = ""; } };
    pre.src = full;
  }
  prefetch() {
    for (const d of [1, -1, 2]) {
      const r = this.list[(this.i + d + this.list.length) % this.list.length];
      if (r) new Image().src = mediumUrl(r);
    }
  }

  // Two tabs: Key fields (left) and All fields (right). Under Key fields, a small "Choose fields" dropdown: a tick list
  // of every field, the visitor's own choice of key fields, kept in this browser. The viewer in the editor is the same.
  renderInfo(keepChooser) {
    const r = this.rec; if (!r) return;
    const ch = this.el.querySelector(".lb-choose"), canText = this.canText(r) && !this.wide.matches, text = canText && this.textTab;  // the tab is for phones; on a desktop the text has its own pane
    this.el.querySelector('[data-t="text"]').hidden = !canText;
    this.el.querySelectorAll("[data-t]").forEach((b) => b.classList.toggle("on", b.dataset.t === (text ? "text" : this.allFields ? "all" : "key")));
    this.el.classList.toggle("showtext", !!text);
    if (text) { ch.hidden = true; this.renderSummary(); return this.renderText(r, this.el.querySelector(".lb-info dl"), () => this.textTab && this.renderInfo()); }
    ch.hidden = this.allFields;
    if (this.allFields) this.choosing = false;
    if (!keepChooser || !this.choosing) {
      const on = new Set(this.keyFields());
      ch.innerHTML = `<button class="lb-choose-btn ${this.choosing ? "on" : ""}" data-pk="toggle" aria-expanded="${this.choosing}">Choose fields${this.myFields ? " (your choice)" : ""}<span>▾</span></button>` +
        (this.choosing ? `<div class="lb-pick">${this.fieldsFor(r).map((f) => `<label><input type="checkbox" data-pf value="${esc(f)}" ${on.has(f) ? "checked" : ""}> ${esc(label(f))}</label>`).join("")}
          <div class="lb-pick-actions"><button data-pk="reset">Site’s choice</button><button data-pk="done" class="on">Done</button></div></div>` : "");
    }
    // "Uncertain" (what the team settled as not knowable, admin page To decide) shows under Key fields too
    const fields = this.allFields ? this.fieldsFor(r) : [...(r.Uncertain && !this.keyFields().includes("Uncertain") ? ["Uncertain"] : []), ...this.keyFields()];
    if (this.edit) {
      const E = this.edit, known = new Set(this.fieldsFor(r));
      const row = (f) => {
        const v = esc(E.get(r, f)), cls = E.dirty(r, f) ? ' class="dirty"' : "";
        if (!known.has(f) || E.readonly(f)) return `<dt>${esc(label(f))}</dt><dd>${v}</dd>`;
        return `<dt>${esc(label(f))}</dt><dd>${E.textarea(f) ? `<textarea rows="2" data-ef="${esc(f)}"${cls}>${v}</textarea>` : `<input data-ef="${esc(f)}" value="${v}"${cls}>`}</dd>`;
      };
      this.el.querySelector(".lb-info dl").innerHTML = `<dt>ID</dt><dd>${esc(r._id)}</dd>` + fields.map(row).join("") +
        `<div class="lb-edit-actions"><span class="lb-edit-n"></span><button data-es>Save</button></div>`;
      this.renderEditStatus();
      this.renderSummary();
      return;
    }
    const filterable = new Set([...CFG.facetFields, ...(CFG.linkFields || []), GROUP && GROUP.field].filter(Boolean));
    // the worklog's findings about this record: each label (a filter) with its sentence; "Finding notes" is shown as part of it
    const where = String(r._findings || "").split("\n");
    const findings = () => `<dt>${esc(label("Findings"))}</dt><dd class="lb-findings">${String(r["Finding notes"]).split("\n").map((x, i) => { const m = /^\[([^\]]+)\] ([\s\S]*)$/.exec(x); return m ? `<p><a href="#" data-ff="Findings" data-fv="${esc(m[1])}" title="Show only records with this finding">${esc(m[1])}</a> ${esc(m[2])}${where[i] && CFG.worklog ? ` <a class="lb-more" href="${esc(rooted(CFG.worklog + where[i]))}" target="_blank" rel="noopener">Read more</a>` : ""}</p>` : ""; }).join("")}<small>From the worklog: this record is named in these findings. Not checked by a person.</small></dd>`;
    const shown = !this.allFields && hasObjects() && objectOf(r) ? describe(r).title : "";  // the summary above names it already
    const rows = fields.filter((f) => r[f] != null && String(r[f]).trim() !== "" && !(f === "Finding notes" && fields.includes("Findings")) && !(f === ROLE.title && r[f] === shown)).map((f) => {
      if ((f === "Findings" || f === "Finding notes") && r["Finding notes"]) return findings();
      if (f === FIELD) return `<dt>${esc(label(f))}</dt><dd><div class="pt">${showText(r[f], this.words())}</div></dd>`;
      const v = esc(r[f]);
      const val = filterable.has(f) && (this.onFilter || this.set) ? `<a href="#" data-ff="${esc(f)}" data-fv="${v}" title="${this.set ? "Show only records" : "Show all"} with this ${esc(label(f))}">${v}</a>` : /^https?:\/\//.test(r[f]) ? `<a href="${v}" target="_blank" rel="noopener">${v}</a>` : v;
      return f === "Uncertain" ? `<dt class="lb-doubt">${esc(label(f))}</dt><dd class="lb-doubt">${val}</dd>` : `<dt>${esc(label(f))}</dt><dd>${val}</dd>`;
    });
    // the ID line is skipped when the ID is a visible field already (e.g. a coin's inventory number)
    if (r._id && !String(r._id).startsWith("r")) rows.push(...(r[ROLE.id] === r._id ? [] : [`<dt>ID</dt><dd>${esc(r._id)}</dd>`]), `<dt>Permanent link</dt><dd><a href="${esc(uri(r))}" target="_blank" rel="noopener">${esc(uri(r))}</a></dd>`);
    if (r._lat != null) rows.push(`<dt>Map</dt><dd><a href="https://www.openstreetmap.org/?mlat=${r._lat}&mlon=${r._lng}#map=14/${r._lat}/${r._lng}" target="_blank" rel="noopener">Open in OpenStreetMap</a></dd>`);
    // site.json "reportEmail": visitors can tell the team about a mistake (an email with the record's permanent link); they never edit
    if (CFG.reportEmail && r._id) rows.push(`<dt>Something wrong?</dt><dd><a href="mailto:${esc(CFG.reportEmail)}?subject=${encodeURIComponent(`${CFG.siteTitle || "Isthmia"}: ${nameOf(r)}`)}&body=${encodeURIComponent(`Record: ${uri(r)}\n\nWhat looks wrong:\n`)}">Report a problem with this record</a></dd>`);
    this.el.querySelector(".lb-info dl").innerHTML = rows.join("") || "<dd class='muted'>No metadata for this record.</dd>";
    this.renderSummary();
  }

  // "Page text" tab: what is written on a notebook page, fetched the first time it is asked for
  // into the information panel's Page text tab (phone) or the Text pane (desktop); again() draws it once the texts are in
  renderText(r, dl, again) {
    if (!textReady()) {
      dl.innerHTML = "<dd class='muted'>Loading the text…</dd>";
      loadText().then(() => this.rec === r && again(), () => { dl.innerHTML = "<dd class='muted'>The text couldn’t be loaded.</dd>"; });
      return;
    }
    const x = textOf(r);
    dl.innerHTML = x ? `<b class="lk-how ${x.by ? "by-index" : "by-un"}">${esc(statusOf(x))}</b><div class="pt">${showText(x.t, this.words(), this.linked && ((kind, n, letter) => this.linked.objectOf(kind, n, letter, r)))}</div>`
      : "<dd class='muted'>The text of this page has not been read yet.</dd>";
  }

  // open questions about this record (editor only): above the picture, so they show with the panel closed too
  renderNote() {
    const h = this.edit && this.edit.note && this.rec ? this.edit.note(this.rec) : "", n = this.el.querySelector(".lb-note");
    n.innerHTML = h; n.hidden = !h;
  }
  renderEditStatus() {
    const n = this.el.querySelector(".lb-edit-n"); if (!n || !this.edit) return;
    const s = this.edit.status();
    n.textContent = s.text; this.el.querySelector("[data-es]").disabled = !s.dirty;
  }

  // fields on the "Key fields" tab: the visitor's own pick, else the site's (editor → Tools → Fields shown), else site.json keyFields
  keyFields() { return this.myFields || (VIEW.fields && VIEW.fields.length ? VIEW.fields : CFG.keyFields) || []; }

  renderStrip() {
    const n = this.list.length, out = [];
    for (let d = -7; d <= 7; d++) {
      if (n < 15 && (d < -Math.floor((n - 1) / 2) || d > Math.ceil((n - 1) / 2))) continue;
      const j = (this.i + d + n) % n, r = this.list[j];
      out.push(`<button data-si="${j}" class="${d === 0 ? "on" : ""}"${d === 0 ? ' aria-current="true"' : ""} aria-label="${esc(nameOf(r))}"><img loading="lazy" src="${esc(thumbUrl(r))}" alt=""${r._cut === 0 ? ' class="keep"' : ""}></button>`);
    }
    const strip = this.el.querySelector(".lb-strip"), had = strip.contains(document.activeElement);
    strip.innerHTML = out.join("");
    if (had) strip.querySelector(".on")?.focus({ preventScroll: true });
    strip.querySelectorAll("img").forEach((im, k) => attachFallback(im, this.list[+strip.children[k].dataset.si]));
  }

  // ---------------------------------------------------------------- background, cut-out, scale
  theme() {
    const c = this.el.classList, light = this.bg === "light";
    c.toggle("light", light); c.toggle("dark", !light);
    c.toggle("cut", !!VIEW.removeBg);
    this.el.querySelector('[data-a="scale"]').hidden = !VIEW.scale;
    this.el.querySelector('[data-a="scale"]').classList.toggle("on", this.scaleOn);
  }
  // Reads the photo to find the object and build the cut-out. Until (or unless) that works,
  // the "cutfb" class hides the backdrop with a blend / filter, and the scale uses the estimate.
  measure(r, k, url) {
    this.meas = null; this.setMask(null);
    const cut = !!VIEW.removeBg && r._cut !== 0; // combined sites mark which records have a plain backdrop
    const want = cut || (VIEW.scale && this.diameter());
    this.el.classList.toggle("cutfb", cut);
    if (!want || !url) return;
    analyze(url, VIEW.bgTolerance).then((m) => {
      if (this.rec !== r || this.k !== k || this.el.hidden) return;
      this.meas = m;
      if (m.ok && cut) { this.setMask(m.mask); this.el.classList.remove("cutfb"); }
      else if (m.reason === "busy") this.el.classList.remove("cutfb"); // a full-frame photo: nothing to hide
      this.restore(); this.apply();
    });
  }
  setMask(url) {
    const st = this.img.style, v = url ? `url("${url}")` : "";
    st.webkitMaskImage = st.maskImage = v;
    st.webkitMaskRepeat = st.maskRepeat = url ? "no-repeat" : "";
    st.webkitMaskPosition = st.maskPosition = url ? "center" : "";
  }
  // millimetres of the object in this record, or null
  diameter() {
    if (!VIEW.scale || !this.rec) return null;
    const v = parseFloat(String(this.rec[VIEW.scale.field] ?? "").replace(",", "."));
    return v > 0 ? v * ({ cm: 10, m: 1000 }[VIEW.scale.unit] || 1) : null;
  }
  // screen pixels per millimetre of the object at zoom 1 (image fitted to the stage), or null
  ppmAtFit() {
    const d = this.diameter(), im = this.img;
    if (!d || !im.naturalWidth) return null;
    const k = Math.min(im.clientWidth / im.naturalWidth, im.clientHeight / im.naturalHeight);
    const measured = this.meas && this.meas.ok;
    const objPx = measured ? this.meas.size * im.naturalWidth : (VIEW.scale.fill || 0.8) * Math.min(im.naturalWidth, im.naturalHeight);
    return { ppm: (objPx * k * this.rotFit()) / d, approx: !measured };
  }
  rotFit() {
    // when turned sideways, shrink so the whole rotated image still fits the stage
    const im = this.img;
    if (Math.abs(this.rot) % 180 !== 90 || !im.naturalWidth) return 1;
    const W = im.clientWidth, H = im.clientHeight, k = Math.min(W / im.naturalWidth, H / im.naturalHeight);
    return Math.min(W / (im.naturalHeight * k), H / (im.naturalWidth * k), 1);
  }

  apply() {
    const im = this.img, fit = this.rotFit();
    if (im.naturalWidth) {
      const s = this.zoom * fit, [w, h] = fitted(im), side = Math.abs(this.rot) % 180 === 90;
      [this.tx, this.ty] = keepInside(this.tx, this.ty, (side ? h : w) * s, (side ? w : h) * s, im.clientWidth, im.clientHeight);
    }
    im.style.transform = `translate(${this.tx}px, ${this.ty}px) rotate(${this.rot}deg) scale(${this.zoom * fit})`;
    if (im.naturalWidth && im.style.maskImage) {
      const k = Math.min(im.clientWidth / im.naturalWidth, im.clientHeight / im.naturalHeight);
      im.style.webkitMaskSize = im.style.maskSize = `${im.naturalWidth * k}px ${im.naturalHeight * k}px`;
    }
    this.placeSpots();
    this.stage.classList.toggle("zoomed", this.zoom !== 1);

    // zoom read-out and menu: % of real size when the object's size is known, else % of the fitted view
    const f = this.ppmAtFit(), life = f ? (f.ppm * this.zoom) / screenPpm() : null;
    const pct = life != null ? life * 100 : this.zoom * 100;
    this.el.querySelector(".lb-zoom span").textContent = (this.zoom === 1 ? "Fit · " : "") + (pct >= 10 ? Math.round(pct) : pct.toFixed(1)) + "%";
    const menuKey = f ? "life" : "plain";
    if (this.zsel.dataset.k !== menuKey) {
      this.zsel.dataset.k = menuKey;
      this.zsel.innerHTML = `<option value="" disabled selected>${f ? "Zoom (% of actual size)" : "Zoom"}</option><option value="fit">Fit to screen</option>` +
        (f ? `<option value="l0.5">50%</option><option value="l1">Actual size (100%)</option><option value="l2">200%</option><option value="l4">400%</option><option value="l8">800%</option><option value="l16">1600%</option><option value="cal">Calibrate screen size…</option>`
           : `<option value="z1.5">150%</option><option value="z2.5">250%</option><option value="z4">400%</option><option value="z8">800%</option>`);
    }
    // scale bar
    const sc = this.el.querySelector(".lb-scale"), show = !!(f && this.scaleOn);
    sc.hidden = !show;
    if (show) {
      const key = `${(f.ppm * this.zoom).toFixed(3)}|${f.approx}|${this.stage.clientWidth}`;
      if (sc.dataset.k !== key) {
        sc.dataset.k = key;
        sc.innerHTML = scaleSvg(f.ppm * this.zoom, Math.min(300, this.stage.clientWidth * 0.45), f.approx);
        sc.title = f.approx ? "Approximate scale: this photo could not be measured, so the object is assumed to fill a set share of the frame." : "Scale worked out from the recorded diameter.";
      }
    }
  }
  fit() { this.keep = null; this.zoom = 1; this.tx = 0; this.ty = 0; this.apply(); }
  // remember the zoom just chosen: as a share of actual size where the record's size is known (so every coin
  // then shows at the same real scale), else as a multiple of the fitted view
  remember() {
    if (this.zoom === 1) { this.keep = null; return; }
    const f = this.ppmAtFit();
    this.keep = f ? { life: (f.ppm * this.zoom) / screenPpm(), z: this.zoom } : { z: this.zoom };
  }
  // put the remembered zoom back on a newly loaded image (called when it loads and again when it has been measured)
  restore() {
    if (!this.keep) return;
    const f = this.keep.life ? this.ppmAtFit() : null, max = this.diameter() ? 40 : 8, min = this.diameter() ? 0.02 : 1;
    this.zoom = Math.max(min, Math.min(max, f ? (this.keep.life * screenPpm()) / f.ppm : this.keep.z));
    if (this.zoom > 1.2) this.upgrade();
  }
  zoomTo(v) {
    if (v === "fit") return this.fit();
    if (v === "cal") return this.calibrate();
    if (v[0] === "z") return this.setZoom(+v.slice(1));
    const f = this.ppmAtFit(); if (!f) return;
    this.tx = this.ty = 0;
    this.setZoom((+v.slice(1) * screenPpm()) / f.ppm);
    if (f.approx) this.toast("Approximate: this photo could not be measured");
  }
  // one-off per device: match an on-screen box to a real bank card so "actual size" is true to life
  calibrate() {
    const box = this.el.querySelector(".lb-cal"); let ppm = screenPpm();
    box.hidden = false;
    box.innerHTML = `<b>Calibrate this screen</b><p>Hold a bank card (85.6 mm wide) against the screen and drag the slider until the box is exactly as wide as the card.</p>
      <div class="lb-card"></div><input type="range" min="2" max="9" step="0.005" value="${ppm}" aria-label="Box width">
      <div class="lb-cal-actions"><button data-c="reset">Reset</button><button data-c="ok">Done</button></div>`;
    const card = box.querySelector(".lb-card"), draw = () => { card.style.width = 85.6 * ppm + "px"; card.style.height = 53.98 * ppm + "px"; };
    draw();
    box.querySelector("input").oninput = (e) => { ppm = +e.target.value; draw(); };
    box.querySelector('[data-c="reset"]').onclick = () => { ppm = DEFAULT_PPM; box.querySelector("input").value = ppm; draw(); };
    box.querySelector('[data-c="ok"]').onclick = () => { setScreenPpm(Math.abs(ppm - DEFAULT_PPM) < 0.003 ? null : ppm); box.hidden = true; this.apply(); };
  }
  setZoom(z, e) {
    z = Math.max(this.diameter() ? 0.02 : 1, Math.min(this.diameter() ? 40 : 8, z));  // smaller than the screen only where actual size matters
    if (e && (z - 1) * (this.zoom - 1) < 0) z = 1;  // passing the fitted size: stop there
    if (e && e.clientX != null) {
      const b = this.stage.getBoundingClientRect();
      const cx = e.clientX - b.left - b.width / 2, cy = e.clientY - b.top - b.height / 2;
      this.tx = cx - (cx - this.tx) * (z / this.zoom); this.ty = cy - (cy - this.ty) * (z / this.zoom);
    } else { this.tx *= z / this.zoom; this.ty *= z / this.zoom; }
    this.zoom = z; if (z === 1) { this.tx = this.ty = 0; }
    if (z > 1.2) this.upgrade();
    this.apply();
    this.remember();
  }

  async act(a) {
    switch (a) {
      case "prev": return this.go(this.i - 1);
      case "next": return this.go(this.i + 1);
      case "back": return this.back();
      case "rotL": this.rot -= 90; return this.apply();
      case "rotR": this.rot += 90; return this.apply();
      case "zin": return this.setZoom(this.zoom * 1.5);
      case "zout": return this.setZoom(this.zoom / 1.5);
      case "fit": return this.fit();
      case "bg": this.bg = this.bg === "light" ? "dark" : "light"; saveViewerPref("bg", this.bg); this.theme(); applyPhotoTheme(); return;
      case "scale": this.scaleOn = !this.scaleOn; saveViewerPref("scale", this.scaleOn); this.theme(); return this.apply();
      case "info": this.showInfo = !this.showInfo; saveViewerPref("info", this.showInfo); this.el.classList.toggle("noinfo", !this.showInfo); this.renderPanes(); return;
      case "text": this.showText = !this.showText; saveViewerPref("text", this.showText); this.renderTextPane(); return this.renderPanes();
      case "linked": return this.toggleLinked();
      case "object": return this.object();
      case "bypage": return this.object(false);
      case "byobject": {
        const L = this.linked; if (!L) return;
        if (!L.cur) { const list = L.objs(this.rec); if (!list.length) return; L.cur = list[0]; }
        return this.object(true);
      }
      case "showlinked": {  // the summary's button: open the pane; on a phone the info lies over it, so it steps aside
        if (!this.showLinked) this.toggleLinked(true);
        if (matchMedia("(max-width: 799px)").matches) { this.showInfo = false; this.el.classList.add("noinfo"); }
        return;
      }
      case "edit": return this.onEdit && this.onEdit(this.rec);
      case "close": return this.close();
      case "fs":
        try { document.fullscreenElement ? await document.exitFullscreen() : await this.el.requestFullscreen(); } catch {}
        return;
      // the Image pane on its own, full screen, for any record (a notebook page, a slide, a card…); the arrows go on to the next
      case "imgfs":
        try { document.fullscreenElement ? await document.exitFullscreen() : await this.stage.requestFullscreen(); } catch {}
        return;
      case "link":
        try { await navigator.clipboard.writeText(uri(this.rec)); this.toast("Permanent link copied"); }
        catch { this.toast(uri(this.rec)); }
    }
  }
  toast(msg) {
    const t = this.el.querySelector(".lb-toast"); t.textContent = msg; t.hidden = false;
    clearTimeout(this._tt); this._tt = setTimeout(() => (t.hidden = true), 2200);
  }
  key(e) {
    if (e.target.closest("input, textarea, select")) return;
    const k = e.key, D = this.linked && this.linked.dossier;
    if (D && (k === "ArrowRight" || k === "ArrowLeft")) { const L = this.linked, n = L.items(L.cur, {}).length; if (n) { L.k = (L.k + (k === "ArrowRight" ? 1 : -1) + n) % n; L.render(); } }  // the next source of the object
    else if (D && k === "Escape" && document.fullscreenElement) return;  // the browser leaves full screen; the object view stays
    else if (D && (k === "Escape" || k === "o")) this.object(false);
    else if (k === "o" && this.linked && this.linked.objs(this.rec).length) this.act("byobject");
    else if (k === "ArrowRight" || k === "j") this.act("next");
    else if (k === "ArrowLeft" || k === "k") this.act("prev");
    else if (k === "Backspace" && this.trail.length) this.act("back");
    else if (k === "Escape") { if (!document.fullscreenElement) this.close(); }
    else if (k === "r") this.act("rotR");
    else if (k === "R") this.act("rotL");
    else if (k === "+" || k === "=") this.act("zin");
    else if (k === "-" || k === "_") this.act("zout");
    else if (k === "0") this.act("fit");
    else if (k === "i") this.act("info");
    else if (k === "t" && this.wide.matches && this.canText()) this.act("text");
    else if (k === "v" && this.wide.matches) this.nextLayout();
    else if (k === "l" && this.linked && !this.el.querySelector('[data-a="linked"]').hidden) this.act("linked");
    else if (k === "f") this.act("fs");
    else if (k === "e" && this.onEdit) this.act("edit");
    else if (k === "s") this.side(this.k + 1);
    else if (k === "b") this.act("bg");
    else if (k === "m" && VIEW.scale) this.act("scale");
    else if (k === "1" && this.diameter()) this.zoomTo("l1");
    else return;
    e.preventDefault();
  }
}

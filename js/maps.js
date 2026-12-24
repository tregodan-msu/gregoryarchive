// Map backgrounds shared by the public map view and the editor's pin placer.
import { CFG, rooted, esc } from "./data.js?v=2a70fce9e0";

const PHOTO_KEY = "isthmia-map-base";
const store = { get: () => { try { return localStorage.getItem(PHOTO_KEY); } catch { return null; } }, set: (v) => { try { localStorage.setItem(PHOTO_KEY, v); } catch {} } };

// Background for maps, from "map.base" in site.json:
//   { "type": "osm" }                         street map, no key needed
//   { "type": "google", "key": "…" }          Google satellite (Map Tiles API key, restricted to this site's address)
//   { "type": "esri", "key": "…" }            Esri World Imagery (ArcGIS API key)
//   { "type": "xyz", "url": "https://…/{z}/{x}/{y}.jpg", "attribution": "…" }   any other tile server
// plus optional "overlay": { "url": "plan.jpg", "bounds": [[south, west], [north, east]], "opacity": 0.8 } for your own site plan or air photo,
// and optional "photo": { "url": "img/site-photo.jpg", "bounds": [[s, w], [n, e]], "label": "Site photo", "default": false }:
// one orthomosaic of the whole site that visitors switch to with the Map | Site photo buttons.
// Returns { tiles, photo, mode(), setMode("map" | "photo") }.
export async function addBase(map, M = CFG.map || {}) {
  const tiles = await addTiles(map, M);
  if (M.overlay && M.overlay.url) L.imageOverlay(rooted(M.overlay.url), M.overlay.bounds, { opacity: M.overlay.opacity ?? 0.85 }).addTo(map);
  return photoToggle(map, M, tiles);
}

// The tile background alone ("map.base" above).
export async function addTiles(map, M) {
  const b = M.base || { type: "osm" };
  const osm = () => L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxNativeZoom: 19, maxZoom: 22, attribution: "© OpenStreetMap contributors" });
  let layer;
  try {
    if (b.type === "google" && b.key) {
      const r = await fetch("https://tile.googleapis.com/v1/createSession?key=" + encodeURIComponent(b.key), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ mapType: "satellite", language: "en-US", region: "US" }) });
      const sess = await r.json(); if (!sess.session) throw new Error("no session");
      layer = L.tileLayer(`https://tile.googleapis.com/v1/2dtiles/{z}/{x}/{y}?session=${sess.session}&key=${encodeURIComponent(b.key)}`, { maxNativeZoom: 20, maxZoom: 22, attribution: "Imagery © Google" });
      const logo = L.control({ position: "bottomleft" }); logo.onAdd = () => Object.assign(L.DomUtil.create("div", "map-google"), { textContent: "Google" }); logo.addTo(map);
    } else if (b.type === "esri" && b.key) layer = L.tileLayer("https://ibasemaps-api.arcgis.com/arcgis/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}?token=" + encodeURIComponent(b.key), { maxNativeZoom: 19, maxZoom: 22, attribution: "Powered by Esri · Imagery © Esri, Maxar, Earthstar Geographics" });
    else if (b.type === "xyz" && b.url) layer = L.tileLayer(b.url, { maxNativeZoom: b.maxNativeZoom || 19, maxZoom: 22, attribution: b.attribution || "" });
  } catch (e) { console.warn("Map background unavailable, using the street map:", e); }
  return (layer || osm()).addTo(map);
}

function photoToggle(map, M, tiles) {
  const P = M.photo && M.photo.url && M.photo.bounds ? M.photo : null;
  const base = { tiles, photo: null, mode: () => "map", setMode: () => {} };
  if (!P) return base;
  // the photo sits above the tiles; around its edges the street map stays visible, faded, so areas off the photo keep their context
  const photo = L.imageOverlay(rooted(P.url), P.bounds, { opacity: 1, className: "map-photo", attribution: P.attribution || "" });
  let mode = "map";
  const ctl = L.control({ position: "topright" });
  ctl.onAdd = () => {
    const d = L.DomUtil.create("div", "map-basebtns seg");
    d.innerHTML = `<button data-base="map">Map</button><button data-base="photo">${P.label || "Site photo"}</button>`;
    L.DomEvent.disableClickPropagation(d);
    d.onclick = (e) => { const t = e.target.closest("[data-base]"); if (t) { setMode(t.dataset.base, true); store.set(t.dataset.base); } };
    return d;
  };
  ctl.addTo(map);
  function setMode(m, fly) {
    mode = m === "photo" ? "photo" : "map";
    map.getContainer().classList.toggle("photo-mode", mode === "photo");
    ctl.getContainer().querySelectorAll("[data-base]").forEach((x) => x.classList.toggle("on", x.dataset.base === mode));
    if (mode === "photo") {
      photo.addTo(map);
      // bring the photo into view if the map is looking elsewhere
      const pb = photo.getBounds(), vb = map.getBounds();
      if (fly && !vb.contains(pb.getCenter())) map.fitBounds(pb, { maxZoom: 19 });
    } else photo.remove();
  }
  setMode(store.get() || (P.default ? "photo" : "map"));
  return Object.assign(base, { photo, mode: () => mode, setMode });
}

// Area names → the label each record's place belongs to, from the combined site's areas.json
// ({"Roman Bath": ["R. Bath", "Bath"], "Tower #": []}; # stands for a number). Same rules as scripts/build_hub.py:
// the longest matching spelling wins, so "Fortress West Stairway" → Fortress and "Tower 10 (Loukos)" → Tower 10.
export function areaMatcher(areas) {
  if (!areas || !Object.keys(areas).length) return (t) => t || "";
  const rx = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const rules = [];
  for (const [name, aliases] of Object.entries(areas))
    for (const a of new Set([name, ...(aliases || [])])) {
      const pat = a.split(/\s+/).filter(Boolean).map(rx).join("\\s*").replace("\\#", "#").replace("#", "(\\d+)");
      rules.push([a.length, new RegExp("(?<![A-Za-z0-9])" + pat + "(?![A-Za-z0-9])", "i"), name]);
    }
  rules.sort((x, y) => y[0] - x[0]);
  const cache = new Map();
  return (text) => {
    if (cache.has(text)) return cache.get(text);
    let out = "";
    for (const [, re, name] of rules) { const m = re.exec(text || ""); if (m) { out = name.includes("#") ? name.replace("#", m[1]) : name; break; } }
    cache.set(text, out);
    return out;
  };
}

// Swipe between the map and an air photo: the photo shows left of a line that visitors drag with the slider,
// the map right of it. "map.photo" is today's site photo; "map.layers" (sites/<home>/layers.json, fitted to that photo)
// adds older air photos as choices beside it: [{ url, label, bounds, credit, record }].
// Returns { tiles, destroy() }. The chosen photo and slider position are remembered in the visitor's browser.
const SWIPE_KEY = "isthmia-map-swipe";
export async function addSwipe(map, M = CFG.map || {}) {
  const tiles = await addTiles(map, M);
  const photos = [];
  if (M.photo && M.photo.url && M.photo.bounds) photos.push({ ...M.photo, label: M.photo.label === "Site photo" || !M.photo.label ? "Today" : M.photo.label });
  for (const l of M.layers || []) if (l.url && l.bounds) photos.push(l);
  if (!photos.length) return { tiles, destroy() {} };
  let saved = {}; try { saved = JSON.parse(localStorage.getItem(SWIPE_KEY) || "{}"); } catch {}
  let pick = Math.max(0, photos.findIndex((p) => p.label === saved.photo)), value = Number.isFinite(saved.v) ? saved.v : 50;
  const over = photos.map((p) => L.imageOverlay(rooted(p.url), p.bounds, { className: "map-swipe-photo", attribution: p.credit ? esc(p.credit) : "" }));
  const line = L.DomUtil.create("div", "map-swipe-line", map.getContainer());
  const ctl = L.control({ position: "topright" });
  ctl.onAdd = () => {
    const d = L.DomUtil.create("div", "map-swipe");
    d.innerHTML = `<button data-v="0">Map</button><input type="range" min="0" max="100" step="1" aria-label="Swipe between the map and the air photo">`
      + `<span class="seg">${photos.map((p, i) => `<button data-p="${i}" title="${esc(p.credit || "")}">${esc(p.label)}</button>`).join("")}</span>`;
    L.DomEvent.disableClickPropagation(d); L.DomEvent.disableScrollPropagation(d);
    d.querySelector("input").oninput = (e) => { value = +e.target.value; clip(); keep(); };
    d.onclick = (e) => {
      const b = e.target.closest("button"); if (!b) return;
      if (b.dataset.v) value = 0;
      else { pick = +b.dataset.p; if (value < 5) value = 100; show(); }
      clip(); keep();
    };
    return d;
  };
  ctl.addTo(map);
  const box = ctl.getContainer();
  function keep() { try { localStorage.setItem(SWIPE_KEY, JSON.stringify({ photo: photos[pick].label, v: value })); } catch {} }
  function show() {
    over.forEach((o, i) => (i === pick ? o.addTo(map) : o.remove()));
    box.querySelectorAll("[data-p]").forEach((b) => b.classList.toggle("on", +b.dataset.p === pick));
    over[pick].once("load", clip);
  }
  function clip() {
    box.querySelector("input").value = value;
    box.querySelector("[data-v]").classList.toggle("on", value === 0);
    const c = map.getContainer().getBoundingClientRect(), x = c.width * value / 100, el = over[pick].getElement();
    line.style.left = x + "px"; line.hidden = value <= 0 || value >= 100;
    map.getContainer().classList.toggle("swipe-photo", value >= 50);
    if (!el) return;
    const r = el.getBoundingClientRect();  // the photo is cut where the line crosses it, in its own pixels
    el.style.clipPath = value >= 100 ? "" : `inset(0 ${Math.max(0, r.right - (c.left + x))}px 0 0)`;
  }
  show(); clip();
  const ev = "move zoom zoomanim zoomend resize viewreset";
  map.on(ev, clip);
  return { tiles, bounds: L.latLngBounds(photos[0].bounds), destroy() { map.off(ev, clip); line.remove(); } };
}

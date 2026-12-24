// One result per object (gallery): the cards, drawings, object photographs and coin record that carry the same artifact number stand together as one card.
// Nothing in the records is merged: they only stand together, and "All records" shows them one by one. Excavation photographs and notebook
// pages stay results of their own (one can show several objects); they are counted on the object's card. Which types are records of
// one object, the best picture first: "objects": {"types": [...]} in site.json.
import { CFG, titleOf } from "./data.js?v=2a70fce9e0";

const OC = CFG.objects || null, T = CFG.typeField, TYPES = OC ? OC.types : [];
export const hasObjects = () => !!OC;
// An artifact number however it is written: "IRP_69-0245" → "IPR 69 245". CFG.numberSame: prefixes the team wrote for another series.
export const numKey = (v) => { const p = String(v || "").toUpperCase().match(/[A-ZΣ]+|\d+/g) || []; if (p[0] && CFG.numberSame) p[0] = CFG.numberSame[p[0]] || p[0]; return p.map((x) => x.replace(/^0+(?=\d)/, "")).join(" "); };
const number = (r) => r["Inventory number"] || r["INVENTORY NUMBER"] || "";
export const objectOf = (r) => (r._obj ??= OC && TYPES.includes(r[T]) && number(r) ? numKey(number(r)) : "");
const name = (r) => String(number(r)).replace(/_/g, " ").replace(/([ -])0+(?=\d)/g, "$1");

let all = null, extra = new Map();  // object → every record of it, filtered or not; object → {photos, slides, pages}
export function setRecords(records) { all = new Map(); for (const r of records) { const k = objectOf(r); if (k) (all.get(k) || all.set(k, []).get(k)).push(r); } }
// from data/links.json, which arrives after the records
export function setLinks(links) {
  extra = new Map();
  const at = (k) => { const n = numKey(k); return extra.get(n) || extra.set(n, { photos: new Set(), slides: new Set(), pages: new Set() }).get(n); };
  for (const [k, o] of Object.entries(links.objects || {})) for (const { r } of o.items || []) if (r) { if (r[0] === "photos") at(k).photos.add(r[1]); else if (r[0] === "colorslides" || r[0] === "gregory") at(k).slides.add(r[0] + r[1]); }
  for (const [id, list] of Object.entries(links.pages || {})) for (const [k] of list) at(k).pages.add(id);
}

const note = (r) => /note/i.test(r._id) ? 1 : 0;
const order = (a, b) => TYPES.indexOf(a[T]) - TYPES.indexOf(b[T]) || note(a) - note(b) || !a["Object type"] - !b["Object type"] || a._i - b._i;
/** list in its order → {list: the same records with those of one object side by side, groups: [{at, n, key}], dup: are there any to group} */
export function group(list) {
  const by = new Map(), groups = [];
  for (const r of list) { const k = objectOf(r), g = k && by.get(k); if (g) g.recs.push(r); else { const x = { key: k, recs: [r] }; if (k) by.set(k, x); groups.push(x); } }
  const out = [];
  for (const g of groups) { if (g.recs.length > 1) g.recs.sort(order); g.at = out.length; g.n = g.recs.length; out.push(...g.recs); delete g.recs; }
  return { list: out, groups, dup: groups.length < list.length };
}

const many = (n, one) => `${n} ${one}${n === 1 ? "" : "s"}`;
/** What an object's card says: {title, line, has, differ}. line: every description its records give, so that a number used for two things shows both. */
export function describe(r) {
  const k = objectOf(r), recs = (all && all.get(k)) || [r], coin = recs.find((x) => x["INVENTORY NUMBER"]), types = [];
  for (const x of recs) { const v = x["Object type"]; if (v && !types.some((t) => t.toLowerCase() === v.toLowerCase())) types.push(v); }
  const get = (f) => r[f] || (recs.find((x) => x[f]) || {})[f] || "", count = (t) => recs.filter((x) => x[T] === t).length, e = extra.get(k);
  const line = coin ? [name(coin), coin.Date || "", get("Area")] : [types.join(" / ") || (count("Inventory card") ? "" : count("Drawing") ? "Drawing" : "Object photo"), get("Date found").split(";")[0], get("Area")];
  const has = [count("Inventory card") && many(count("Inventory card"), "card"), count("Drawing") && many(count("Drawing"), "drawing"), (count("Object photo") + (e?.photos.size || 0)) && many(count("Object photo") + (e?.photos.size || 0), "photo"), e?.slides.size && many(e.slides.size, "slide"), e?.pages.size && many(e.pages.size, "page")];
  return { title: coin ? titleOf(coin) : name(r), line: line.filter(Boolean).join(" · "), has: has.filter(Boolean).join(" · "), differ: types.length > 1 };
}

// What is written on the scans (data/text.json, from sites/<site>/readings/*.txt; scripts/transcriptions.py). It comes after the
// records, so it never holds up the page, and is then a field of each record like any other: searched, in the table, exported.
import { CFG, rooted, esc } from "./data.js?v=2a70fce9e0";

let wait = null, DATA = null;
export const hasText = () => !!CFG.texts;
export const textReady = () => !!DATA;
export function loadText() {
  return (wait ||= fetch(rooted(CFG.texts), { cache: "no-cache" }).then((r) => { if (!r.ok) throw new Error("text " + r.status); return r.json(); })
    .then((d) => (DATA = d)).catch((e) => { wait = null; throw e; }));
}
export const FIELD = "Transcription", STATUS = "Transcription status";
export const hasTextTab = (r) => (CFG.textSources || []).includes(r._src || CFG.key);
// the same words as status() in scripts/transcriptions.py
export const statusOf = (x) => (!x ? "Not transcribed yet" : x.by ? "Checked by " + x.by : x.typed ? "Typed in the record" : "Read by computer, not checked");
export function addTextFields(db) {
  for (const r of db.records) if (hasTextTab(r)) { const x = textOf(r); r[STATUS] = statusOf(x); if (x) r[FIELD] = x.t; }
  for (const f of [STATUS, FIELD]) if (!db.fields.includes(f)) db.fields.push(f);
}
const key = (r) => (r._src || CFG.key) + "/" + r._id;
export const textOf = (r) => (DATA && DATA[key(r)]) || null;  // {t: the text, by: who checked it}
// words only, for searching: without the marks, and with words broken over two lines joined
export const searchable = (r) => { const x = textOf(r); return x ? x.t.replace(/-\n/g, "").replace(/~~|\^|\{(red|pencil):|[{}]|\[\?\]/g, " ").replace(/\s+/g, " ").toLowerCase() : ""; };

// the marks (see "How to write it down" on the editor's text page) as they look on the page
// objectOf(kind, number, letter) -> the object an artifact number opens, or "": those become buttons (not crossed out or uncertain ones)
const NUM = /(?<![A-Za-zΣ])(I(?!I)[A-ZΣ]{1,2})([\s-])(\d\d-\d+|\d{3,4})([a-z](?![a-z]))?(?![\d-])(?!\s?<span class='pt-q')(?!\[illegible)(?![^<]*>)/g;
export function showText(t, words = [], objectOf = null) {
  let h = esc(t)
    .replace(/^-- (.+)$/gm, "<b class='pt-page'>$1</b>")
    .replace(/\{red: ([^}]*)\}/g, "<span class='pt-red'>$1</span>").replace(/\{pencil: ([^}]*)\}/g, "<span class='pt-pencil'>$1</span>")
    .replace(/~~([\s\S]*?)~~/g, "<s>$1</s>").replace(/\^([^^\n]+)\^/g, "<span class='pt-add'>$1</span>")
    .replace(/\[\?\]/g, "<span class='pt-q' title='Uncertain reading'>[?]</span>").replace(/\[(sketch|note|in a red box|written up)([^\]]*)\]/g, "<span class='pt-note'>[$1$2]</span>");
  if (objectOf) h = h.split(/(<s>[\s\S]*?<\/s>)/).map((x, i) => i % 2 ? x : x.replace(NUM, (all, kind, gap, n, letter) => { const k = objectOf(kind, n, letter); return k ? `<button class="pt-num" data-num="${esc(k)}" title="Show ${esc(k)} beside the page">${all}</button>` : all; })).join("");
  for (const w of words.filter((x) => x.length > 1)) h = h.replace(new RegExp(esc(w).replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?![^<]*>)", "gi"), "<mark>$&</mark>");
  return h;
}

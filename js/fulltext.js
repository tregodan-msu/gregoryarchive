// The text of notebook pages (data/text.json, from sites/<site>/readings/*.txt). Fetched only when a visitor asks for it:
// "Full text" in the search box, or the "Page text" tab of the viewer.
import { CFG, rooted, esc } from "./data.js";

let wait = null, DATA = null;
export const hasText = () => !!CFG.texts;
export const textReady = () => !!DATA;
export function loadText() {
  return (wait ||= fetch(rooted(CFG.texts), { cache: "no-cache" }).then((r) => { if (!r.ok) throw new Error("text " + r.status); return r.json(); })
    .then((d) => (DATA = d)).catch((e) => { wait = null; throw e; }));
}
const key = (r) => (r._src || CFG.key) + "/" + r._id;
export const textOf = (r) => (DATA && DATA[key(r)]) || null;  // {t: the text, by: who checked it}
// words only, for searching: without the marks, and with words broken over two lines joined
export const searchable = (r) => { const x = textOf(r); return x ? x.t.replace(/-\n/g, "").replace(/~~|\^|\{(red|pencil):|[{}]|\[\?\]/g, " ").replace(/\s+/g, " ").toLowerCase() : ""; };

// the marks (see "How to write it down" on the editor's text page) as they look on the page
export function showText(t, words = []) {
  let h = esc(t)
    .replace(/^-- (.+)$/gm, "<b class='pt-page'>$1</b>")
    .replace(/\{red: ([^}]*)\}/g, "<span class='pt-red'>$1</span>").replace(/\{pencil: ([^}]*)\}/g, "<span class='pt-pencil'>$1</span>")
    .replace(/~~([\s\S]*?)~~/g, "<s>$1</s>").replace(/\^([^^\n]+)\^/g, "<span class='pt-add'>$1</span>")
    .replace(/\[\?\]/g, "<span class='pt-q' title='Uncertain reading'>[?]</span>").replace(/\[(sketch|note|in a red box|written up)([^\]]*)\]/g, "<span class='pt-note'>[$1$2]</span>");
  for (const w of words.filter((x) => x.length > 1)) h = h.replace(new RegExp(esc(w).replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?![^<]*>)", "gi"), "<mark>$&</mark>");
  return h;
}

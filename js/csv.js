// CSV in the same dialect as Python's csv module ("\n" line ends): the records in sites/<site>/data/records/ (js/store.js,
// admin/decide/).
export function parseCSV(text) {
  const rows = []; let row = [], f = "", i = 0, q = false;
  if (text.charCodeAt(0) === 0xfeff) i = 1;
  for (; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; }
      else f += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(f); f = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(f); rows.push(row); row = []; f = ""; }
    else f += c;
  }
  if (f !== "" || row.length) { row.push(f); rows.push(row); }
  return rows;
}
const cell = (v) => { v = v == null ? "" : String(v); return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
export function toCSV(headers, rows) {
  let s = headers.map(cell).join(",") + "\n";
  for (const r of rows) s += headers.map((h) => cell(r[h])).join(",") + "\n";
  return s;
}

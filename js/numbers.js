// Artifact numbers in the text of a page or card, for the viewer: the same ones that numbers() in scripts/build_links.py finds (change both).
// No imports, so that the two can be compared outside the browser.

// "IA 1419", "IC 70-26", also with raised dots, full stops, spaces or nothing between ("IC·70·26", "IPR-71.67a", "IL 68 - 2", "IC69-28") or broken
// over two lines at a hyphen; "IC6927" is IC 69-27. Not crossed out or uncertain ones, nor "IS 72.5 M"
const NUM = /(?<![A-Za-zΣ])(?!I[ST][ \t]*[·.-]?[ \t]*\d\d[ \t]*\.)(I(?!I)[A-ZΣ]{1,2})([\s-]|[ \t]*[·.-][ \t]*|[ \t]*-[ \t]*\n[ \t]*|[ \t]+(?=\d\d[ \t]*[·.-])|)(\d\d-\d+|[05-9]\d[ \t]*(?:[·.]|-(?:[ \t]*\n)?)[ \t]*\d+|\d{4}(?=-\d{4}(?!\d))|\d{3}(?=-\d{3}(?!\d))|\d{3,4}(?!-))([a-z](?![a-z]))?(?!\d)(?![A-Za-z]?\s?<span class='pt-q')(?!\[(?:illegible|…))(?![^<]*>)/g;
const SERIES = /^I(?:P[BGHLR]?|RP|[ACLMST]|Σ)$/;
// what can follow a number with a year: ", 39 & 40", ", 72-13", " -14 -27", " to 54", "-85", "/162" (NEXT in build_links.py; the text is HTML here)
const NEXT = /(?:\s?[a-oq-zA-H](?:\s?[-+]\s?[a-zA-H])?(?![A-Za-z]))?(?<sep>\s*[,;]\s*(?:(?:and|&amp;)\s*)?|\s*(?:&amp;|\+)\s*|\s+and\s+-?|\s+-(?=\d)|(?<to>\s+(?:to|thru|through)\s+|\s*-\s*)|\s?\/)(?:(?<y>\d\d)-)?(?<n>\d{1,3})(?<l>[a-z](?![a-z]|\s?[-+]\s?[a-z]\b))?(?![\d%°]|[./:]\d|[A-Za-z]?\s?(?:\[(?:illegible|…|\?)|<span class='pt-q')|\s*(?:mm?|cm|kg|gr?|frag\w*|pieces?|pcs|coins?|others?|sherds?|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec|JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)[A-Za-z]*)\b)/y;
// what can follow one without: ", 2007", ", and 2010-2012", "-924"
const MORE = /(?:,\s(?:and\s)?(\d{3,4})(?:-(\d{3,4}))?(?![\d.-])|-(\d{3,4})(?!\d))/y;

// the numbers written after the one that ends at this place: [[from, to, number], …]. Of a range only its ends are written, so only those are here
function after(h, at, n) {
  const out = [], m0 = /^(\d\d)-(\d+)$/.exec(n);
  if (!m0) {
    for (let m; (MORE.lastIndex = at, m = MORE.exec(h)); at = MORE.lastIndex) {
      const end = MORE.lastIndex, last = m[2] || m[3];
      if (m[3] ? out.length || m[3].length !== n.length || +m[3] <= +n || m[3] - n > 60 : m[1].length !== n.length) break;
      if (m[1]) { const s = at + m[0].indexOf(m[1]); out.push([s, s + m[1].length, m[1]]); }
      if (last && last.length === n.length) out.push([end - last.length, end, last]);
    }
    return out;
  }
  let year = m0[1], last = +m0[2];
  for (let m; (NEXT.lastIndex = at, m = NEXT.exec(h)); at = NEXT.lastIndex) {
    const { y, n: d, l = "", to } = m.groups, x = +d, sep = m.groups.sep.trim().replace("&amp;", "&"), end = NEXT.lastIndex, from = end - l.length - d.length;
    if (to && (!y || y === year)) {  // a range: "to 54", "- 27", "through 76-23"
      if (!(x > last && x - last <= 100)) break;
      out.push([from - (y ? 3 : 0), from + d.length, `${year}-${x}`]);
    } else if (to) break;
    else if (y && y !== year && (+y < 50 || x > +y)) {  // "5, 8, 12-15": a range in a list; "50, 80-85" could be either
      if (+y >= 50 || x <= +y) break;
      out.push([from - 3, from - 1, `${year}-${+y}`], [from, from + d.length, `${year}-${x}`]);
    } else if ((sep === "/" && (y || x !== last + 1)) || (["&", "+", "and"].includes(sep) && !y && x < 10 && x < last)) break;  // "6/67"; "+ 1 frag."
    else { year = y || year; out.push([from - (y ? 3 : 0), end, `${year}-${x}`, l]); }
    last = x;
  }
  return out;
}

// every number in a piece of HTML text: wrap(kind, number, letter, as written) -> what stands in its place
export function eachNumber(h, wrap) {
  let out = "", done = 0;
  NUM.lastIndex = 0;
  for (let m; (m = NUM.exec(h)); ) {
    const [all, kind, gap, raw, letter] = m, n = (gap ? raw : raw.replace(/^([5-9]\d)(\d\d)$/, "$1-$2")).replace(/[ \t]*[·.-]\s*/, "-");
    out += h.slice(done, m.index) + wrap(kind, n, letter, all);
    done = m.index + all.length;
    if (SERIES.test(kind)) for (const [from, to, x, l] of after(h, done, n)) {
      out += h.slice(done, from) + wrap(kind, x, l || undefined, h.slice(from, to));
      done = to;
    }
    NUM.lastIndex = done;
  }
  return out + h.slice(done);
}

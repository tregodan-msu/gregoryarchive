// Info pages: the menus stay in view (css .page-top). This only tells links how much of the page they cover, shows the current
// page in the submenu on a phone, marks the section being read, turns a page's stories into a slider, and puts arrows on rows that
// scroll sideways (js/more.js). The pages work without it.

(function () {
  const top = document.querySelector(".page-top"), $ = (s) => top.querySelector(s);
  const into = (row, a) => { row.scrollLeft = a.offsetLeft - row.offsetLeft - 48; };
  const covered = () => top.offsetHeight + (parseFloat(getComputedStyle(top).top) || 0);
  const pad = () => { document.documentElement.style.scrollPaddingTop = covered() + 14 + "px"; };
  pad(); addEventListener("resize", pad);
  top.querySelectorAll(".views, .page-nav, .page-sections").forEach((r) => moreArrows(r));
  const on = $(".page-nav .on"); if (on) into($(".page-nav"), on);
  const row = $(".page-sections"); if (!row) return;
  const links = [...row.querySelectorAll("a")];
  let now = null, wait = 0;
  const mark = () => {
    wait = 0;
    const y = covered() + 40;
    const a = links.filter((l) => { const h = document.getElementById(decodeURIComponent(l.hash.slice(1))); return h && h.offsetParent && h.getBoundingClientRect().top <= y; }).pop() || null;
    if (a === now) return;
    if (now) { now.classList.remove("on"); now.removeAttribute("aria-current"); }
    if (a) { a.classList.add("on"); a.setAttribute("aria-current", "true"); into(row, a); }
    now = a;
  };
  addEventListener("scroll", () => { wait = wait || requestAnimationFrame(mark); }, { passive: true });
  addEventListener("DOMContentLoaded", mark); addEventListener("load", mark);
})();

// Stories (<div class="stories"> with one <article class="lead" data-note="…"> each): one in view, a list of all titles beside it.
addEventListener("DOMContentLoaded", () => document.querySelectorAll(".stories").forEach((box) => {
  const all = [...box.querySelectorAll(".lead")]; if (all.length < 2) return;
  const el = (tag, cls, text) => { const e = document.createElement(tag); e.className = cls; if (text) e.textContent = text; return e; };
  const now = el("div", "st-now"), list = el("div", "st-list");
  const said = el("p", "sr"); said.setAttribute("role", "status");
  list.setAttribute("role", "group"); list.setAttribute("aria-label", "Places to start");
  let at = 0;
  const show = (i) => {
    at = (i + all.length) % all.length;
    all.forEach((a, k) => a.classList.toggle("on", k === at));
    [...list.children].forEach((b, k) => { b.classList.toggle("on", k === at); b.setAttribute("aria-pressed", k === at); });
    const b = list.children[at]; list.scrollLeft = b.offsetLeft - list.offsetLeft - 48;
    [at, at + 1].forEach((k) => { const m = all[k % all.length].querySelector("img"); if (m) m.loading = "eager"; });  // the next picture is ready
  };
  const say = () => { said.textContent = `${all[at].querySelector("h3").textContent}, story ${at + 1} of ${all.length}`; };
  all.forEach((a, i) => {
    const b = el("button", ""); b.type = "button"; b.append(el("b", "", a.querySelector("h3").textContent));
    if (a.dataset.note) b.append(el("small", "", a.dataset.note));
    b.onclick = () => { show(i); say(); }; list.append(b);
  });
  for (const [cls, sign, name, d] of [["prev", "‹", "Previous story", -1], ["next", "›", "Next story", 1]]) {
    const b = el("button", "st-go " + cls, sign); b.type = "button"; b.setAttribute("aria-label", name); b.onclick = () => { show(at + d); say(); }; now.append(b);
  }
  now.append(...all); box.replaceChildren(list, now, said); box.classList.add("live"); moreArrows(list); show(0);
}));

// The trail (one object in five places): a row to swipe on a phone; an arrow goes one picture on.
addEventListener("DOMContentLoaded", () => document.querySelectorAll(".trail").forEach((row) =>
  moreArrows(row, "pics", () => row.children[1].offsetLeft - row.children[0].offsetLeft)));

// The box "Find a field" of the Data dictionary: shows the fields that have every word typed, and says how many.
addEventListener("DOMContentLoaded", () => {
  const q = document.getElementById("ddq"); if (!q) return;
  const parts = [...document.querySelectorAll(".dd")], fields = parts.flatMap((d) => [...d.children]), said = document.getElementById("ddn");
  const text = new Map(fields.map((f) => [f, f.textContent.toLowerCase()]));
  let wait = 0;
  const find = () => {
    const words = q.value.toLowerCase().split(/\s+/).filter(Boolean);
    fields.forEach((f) => { f.hidden = !words.every((w) => text.get(f).includes(w)); });
    parts.forEach((d) => { d.hidden = d.previousElementSibling.hidden = [...d.children].every((f) => f.hidden); });
    const n = fields.filter((f) => !f.hidden).length;
    clearTimeout(wait); wait = setTimeout(() => { said.textContent = words.length ? (n ? `${n} of ${fields.length} fields` : "No field has these words") : `${fields.length} fields`; }, 300);
  };
  q.addEventListener("input", find);
  document.querySelectorAll(".page-sections a").forEach((a) => a.addEventListener("click", () => { if (q.value && !a.hash.endsWith("find-a-field")) { q.value = ""; find(); } }));
});

// A box that scrolls sideways (a wide table, a strip of pictures) can be reached and scrolled with the keyboard, but only while it scrolls.
addEventListener("DOMContentLoaded", () => {
  const boxes = document.querySelectorAll(".tw, .strip"), look = () => boxes.forEach((b) => { if (b.scrollWidth > b.clientWidth + 1) b.tabIndex = 0; else b.removeAttribute("tabindex"); });
  look(); addEventListener("resize", look); addEventListener("load", look);
});

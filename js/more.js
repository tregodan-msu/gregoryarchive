// For the Info pages (a plain script) and the viewer (a module): that is why it hangs on globalThis.
// A row wider than the screen gets an arrow at each edge that has more to see. step(row) = how far one tap goes.
globalThis.moreArrows = function (row, cls = "menu", step = (r) => r.clientWidth * 0.7) {
  const box = document.createElement("div"); box.className = "more " + cls;
  row.replaceWith(box); box.append(row);
  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  const [prev, next] = [["prev", "‹", "Show earlier", -1], ["next", "›", "Show more", 1]].map(([side, sign, name, d]) => {
    const b = document.createElement("button"); b.type = "button"; b.className = "more-go " + side; b.textContent = sign; b.hidden = true;
    b.title = name; b.tabIndex = -1; b.setAttribute("aria-hidden", "true");  // for touch and mouse: with keys and screen readers every link in the row is in reach
    b.onmousedown = (e) => e.preventDefault();
    b.onclick = () => row.scrollBy({ left: d * step(row), behavior: calm.matches ? "auto" : "smooth" });
    box.append(b); return b;
  });
  const look = () => { const left = row.scrollWidth - row.clientWidth; prev.hidden = row.scrollLeft < 5; next.hidden = row.scrollLeft > left - 5; };
  row.addEventListener("scroll", look, { passive: true });
  row.addEventListener("focusin", (e) => {
    const a = e.target.getBoundingClientRect(), r = row.getBoundingClientRect();
    if (a.left < r.left + 48) row.scrollLeft -= r.left + 48 - a.left; else if (a.right > r.right - 48) row.scrollLeft += Math.min(a.right - r.right + 48, a.left - r.left - 48);
  });
  const size = new ResizeObserver(look), watch = () => { size.disconnect(); size.observe(row); [...row.children].forEach((c) => size.observe(c)); };
  watch(); new MutationObserver(watch).observe(row, { childList: true });  // the Type bar is written anew with every filter
};

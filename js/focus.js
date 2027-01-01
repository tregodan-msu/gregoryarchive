// Keyboard focus that survives a redraw. Much of the viewer is written anew with innerHTML; the focused button is then gone and
// the browser puts the focus back at the top of the page.

// a selector that finds the same control again, from its data attributes and id
export function handle(el) {
  if (!el || el === document.body || !el.dataset) return "";
  if (el.id) return "#" + CSS.escape(el.id);
  const d = [...el.attributes].filter((a) => a.name.startsWith("data-")).map((a) => `[${a.name}="${CSS.escape(a.value)}"]`).join("");
  return d && el.tagName.toLowerCase() + d;
}
export const seen = (el) => !!el && el.isConnected && el.getClientRects().length > 0 && !el.disabled;
// true also while the focus is still on a control that has just been hidden: the browser drops it a moment later
export const lost = () => { const a = document.activeElement; return !a || a === document.body || !seen(a); };

// runs fn; if that took the focused control away, focuses its successor in root, or else what other(control) names
export function keepFocus(fn, root = document, other = () => null) {
  const was = document.activeElement, sel = handle(was), place = was && was.closest && ["#typebar", "#filters", "#chips", "#view"].find((s) => was.closest(s));
  const out = fn();
  if (!was || was === document.body || !lost()) return out;
  const next = sel && [...root.querySelectorAll(sel)].find(seen) || other(place);
  if (next) next.focus({ preventScroll: true });
  return out;
}

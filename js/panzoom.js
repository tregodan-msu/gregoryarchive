// Zooming and moving a picture, the same way everywhere: the full-screen viewer, its side pane (linked.js) and admin/text/.

// How much one wheel event zooms: in proportion to the movement, so a trackpad (many small events) is as steady as a mouse
// wheel (a few big ones). Sideways movement does nothing. A pinch arrives as a wheel event with ctrlKey and small numbers.
export function wheelZoom(e) {
  const dy = e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1), max = e.ctrlKey ? 20 : 120;
  return Math.exp(-Math.max(-max, Math.min(max, dy)) * (e.ctrlKey ? 0.01 : 0.0013));
}
// Keeps a picture in its frame: centred in a direction in which it fits, else movable only until its edge is reached.
// w, h: the picture's size on screen; W, H: the frame's. Returns [x, y].
export function keepInside(x, y, w, h, W, H) {
  const lim = (v, a, b) => { const m = Math.max(0, (a - b) / 2); return Math.max(-m, Math.min(m, v)) || 0; };
  return [lim(x, w, W), lim(y, h, H)];
}
// the size of an <img> with object-fit: contain, before any zoom
export function fitted(im) {
  const k = im.naturalWidth ? Math.min(im.clientWidth / im.naturalWidth, im.clientHeight / im.naturalHeight) : 0;
  return k ? [im.naturalWidth * k, im.naturalHeight * k] : [im.clientWidth, im.clientHeight];
}

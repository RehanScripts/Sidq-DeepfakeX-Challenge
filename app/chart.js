const NS = 'http://www.w3.org/2000/svg';
const node = (tag, attrs, text) => {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  if (text != null) el.textContent = text;
  return el;
};

// A bar chart of reports over time.
export function barChart(buckets, label, time) {
  const W = 560, H = 210, base = 172, step = W / buckets.length;
  const max = Math.max(4, ...buckets.map((b) => b.count));
  const svg = node('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'img', 'aria-label': label });
  buckets.forEach((b, i) => {
    const x = i * step + 6, w = step - 12, height = (b.count / max) * 140;
    if (b.count) {
      svg.append(node('rect', { x, y: base - height, width: w, height, rx: 3, class: 'bar' }),
        node('text', { x: x + w / 2, y: base - height - 7, 'text-anchor': 'middle', class: 'val' }, b.count));
    }
    if (i % 2 === 0) svg.append(node('text', { x: x + w / 2, y: base + 24, 'text-anchor': 'middle' }, time(b.from)));
  });
  svg.append(node('line', { x1: 0, x2: W, y1: base, y2: base }));
  return svg;
}

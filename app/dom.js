// h('button', { class: 'btn', onclick }, 'Text') builds a DOM element.
// Text is always added as text, never as HTML.
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value' || k === 'checked') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  return fill(el, ...children);
}

// Replaces everything inside an element. Skips null and false, so conditions can be written inline.
export function fill(el, ...children) {
  el.replaceChildren(...children.flat(Infinity).filter((c) => c != null && c !== false));
  return el;
}

export const options = (list, selected) =>
  Object.entries(list).map(([id, v]) => h('option', { value: id, selected: id === selected }, v.en));

export const field = (label, control) => h('label', { class: 'field' }, h('span', {}, label), control);
export const clock = (ms) => new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
export const money = (n) => Number(n).toLocaleString('en');

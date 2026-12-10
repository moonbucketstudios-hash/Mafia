// Minimal DOM morphing. Re-rendering a view as an HTML string and morphing it into the live DOM keeps unchanged
// nodes in place, so focus, hover, scroll, running CSS animations and already-parsed portraits survive the
// 10-second state refresh. Keys: data-key, data-pk (portrait key) or id.

// A node marked data-morph-skip (a sheet hosted in the phone's screen) is not the view's to diff: it stays put.
const skip = (n) => !!n && n.nodeType === 1 && n.hasAttribute('data-morph-skip');

const keyOf = (n) => (n.nodeType === 1 ? n.getAttribute('data-key') || n.getAttribute('data-pk') || n.id || null : null);

function same(a, b) {
  return a.nodeType === b.nodeType && a.nodeName === b.nodeName && keyOf(a) === keyOf(b);
}

// Bookkeeping attributes written by the live layer that a re-render must not wipe.
const KEEP = new Set(['data-cd-fired']);

function syncAttrs(a, b) {
  for (let i = a.attributes.length - 1; i >= 0; i--) {
    const name = a.attributes[i].name;
    if (!b.hasAttribute(name) && !KEEP.has(name)) a.removeAttribute(name);
  }
  for (const at of b.attributes) if (a.getAttribute(at.name) !== at.value) a.setAttribute(at.name, at.value);
}

function morphNode(a, b) {
  if (a.nodeType !== 1) {
    if (a.nodeValue !== b.nodeValue) a.nodeValue = b.nodeValue;
    return;
  }
  // A portrait with the same key is the same picture: skip its (large) subtree entirely.
  if (a.hasAttribute('data-pk') && a.firstChild) { syncAttrs(a, b); return; }
  // Live counters/countdowns own their text between renders (the ticker rewrites it every frame/second).
  const live = a.hasAttribute('data-live') || a.hasAttribute('data-cd');
  syncAttrs(a, b);
  if (live && a.firstChild) return;
  if ((a.nodeName === 'INPUT' || a.nodeName === 'TEXTAREA') && document.activeElement !== a && a.value !== b.value) a.value = b.value;
  morphChildren(a, b);
}

function morphChildren(from, to) {
  let a = from.firstChild;
  let b = to.firstChild;
  while (b) {
    const nextB = b.nextSibling;
    while (skip(a)) a = a.nextSibling;
    if (!a) {
      from.appendChild(b);
    } else if (same(a, b)) {
      morphNode(a, b);
      a = a.nextSibling;
    } else {
      const k = keyOf(b);
      let match = null;
      if (k) for (let c = a.nextSibling; c; c = c.nextSibling) if (keyOf(c) === k && same(c, b)) { match = c; break; }
      if (match) {
        from.insertBefore(match, a);
        morphNode(match, b);
      } else if (!k && a.nodeType === b.nodeType && a.nodeName === b.nodeName && !keyOf(a)) {
        morphNode(a, b);
        a = a.nextSibling;
      } else {
        from.insertBefore(b, a);
      }
    }
    b = nextB;
  }
  while (a) {
    const next = a.nextSibling;
    if (!skip(a)) from.removeChild(a);
    a = next;
  }
}

/** Morphs the children of `root` to match `html`. */
export function morph(root, html) {
  const tpl = document.createElement('template');
  tpl.innerHTML = html;
  morphChildren(root, tpl.content);
}

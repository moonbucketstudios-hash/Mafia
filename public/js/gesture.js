// Gestures for the play stage (PLAN §4.8): pointer capture with recognizers for tap, hold (down and up times), swipe
// (direction, velocity, a 40 px threshold), drag (path samples every 50 ms) and rotate (the cumulative angle around a
// centre). The classifiers are pure functions (test/gesture.test.js); capture() wires them to one element.
//
// capture() makes its element the only place with touch-action: none (the page around it still scrolls and zooms),
// and stops the long-press menu, text selection and image drags on it. A thumb that drifts off the element still
// counts: the pointer is captured from the press to the release. Every input is timed when the finger touched (the
// event's own timeStamp), not when its handler got to run, so a busy main thread never makes an honest tap late.

/** A press shorter than this (and still inside the slop) is a tap; longer is a hold. */
export const TAP_MAX_MS = 300;
/** How far a press may wander and still be a tap or a hold (px). */
export const SLOP_PX = 12;
/** The least travel that makes a swipe (px). */
export const SWIPE_MIN_PX = 40;
/** A move faster than this (from press to release) is a swipe; slower is a drag (ms). */
export const SWIPE_MAX_MS = 700;
/** Drag paths are sampled this often (ms). */
export const DRAG_EVERY_MS = 50;

/**
 * What a finished press was: 'tap' | 'hold' | 'swipe' | 'drag'. `dx`, `dy`: travel from the press (px); `ms`: how long
 * it lasted.
 */
export function classify({ dx = 0, dy = 0, ms = 0 } = {}, { tapMax = TAP_MAX_MS, slop = SLOP_PX, swipeMin = SWIPE_MIN_PX, swipeMax = SWIPE_MAX_MS } = {}) {
  if (Math.hypot(dx, dy) < slop) return ms <= tapMax ? 'tap' : 'hold';
  // A swipe is measured the way swipeOf measures it, along the longer axis, so every swipe has a direction.
  if (Math.max(Math.abs(dx), Math.abs(dy)) >= swipeMin && ms <= swipeMax) return 'swipe';
  return 'drag';
}

/**
 * The swipe in a press's travel, or null below the threshold: { dir: 'left'|'right'|'up'|'down', distance (px),
 * velocity (px/ms) }. The longer axis decides the direction.
 */
export function swipeOf({ dx = 0, dy = 0, ms = 0 } = {}, { min = SWIPE_MIN_PX } = {}) {
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  const distance = Math.max(ax, ay);
  if (distance < min) return null;
  const dir = ax >= ay ? (dx < 0 ? 'left' : 'right') : (dy < 0 ? 'up' : 'down');
  return { dir, distance, velocity: distance / Math.max(1, ms) };
}

/** A hold between two times: { down, up, ms } (times rounded to whole ms, never negative length). */
export function holdOf(down, up) {
  const d = Math.round(down);
  const u = Math.max(d, Math.round(up));
  return { down: d, up: u, ms: u - d };
}

/**
 * A drag path sampler: feed it every pointer position ({ t, x, y }); it keeps the first one and then one at least
 * `every` ms after the last kept, and end() adds the release point. Returns { push(p) → kept?, end(p), path }.
 */
export function sampler(every = DRAG_EVERY_MS) {
  const path = [];
  return {
    path,
    push(p) {
      const last = path[path.length - 1];
      if (last && p.t - last.t < every) return false;
      path.push({ t: Math.round(p.t), x: p.x, y: p.y });
      return true;
    },
    end(p) {
      const last = path[path.length - 1];
      // Compared in whole ms, the way the path keeps them: times stay strictly increasing.
      if (!last || Math.round(p.t) > last.t) path.push({ t: Math.round(p.t), x: p.x, y: p.y });
      return path;
    }
  };
}

/** Screen angle of (x, y) around (cx, cy) in degrees, clockwise from three o'clock (y grows downwards). */
export const angleAt = (cx, cy, x, y) => (Math.atan2(y - cy, x - cx) * 180) / Math.PI;

/** The short way from one angle to the next, in (-180, 180]: positive is clockwise. */
export function turnBetween(a, b) {
  let d = (b - a) % 360;
  if (d > 180) d -= 360;
  if (d <= -180) d += 360;
  return d;
}

/**
 * Cumulative rotation (degrees, clockwise positive) of a list of points around a centre: every step is taken the short
 * way, so whole turns add up (two laps clockwise = 720).
 */
export function rotationOf(points, cx, cy) {
  let total = 0;
  let prev = null;
  for (const p of points) {
    const a = angleAt(cx, cy, p.x, p.y);
    if (prev != null) total += turnBetween(prev, a);
    prev = a;
  }
  return total;
}

/**
 * How long ago an event happened (ms), from its own timeStamp: the time a handler that ran late must take off its
 * clock. 0 when the browser gives no usable stamp (none, or one on another time base).
 */
export function eventAge(e, now = performance.now()) {
  const age = now - Number(e?.timeStamp);
  return Number.isFinite(age) && age > 0 && age < 1000 ? age : 0;
}

/**
 * Wires the recognizers to `el` with pointer capture. Handlers (all optional), each given an info object:
 *   press({ t, x, y, id })             the moment the pointer goes down (timing games use this, not the release)
 *   release({ t, x, y, dx, dy, ms, cancelled, id })
 *   tap(info) | hold({ down, up, ms }) | swipe({ dir, distance, velocity, t }) | drag({ path })   after a release
 *   move({ t, x, y, dx, dy, path })    while pressed, sampled every `every` ms
 *   rotate({ t, angle, delta })        while pressed, when `center` is given (cumulative degrees, clockwise)
 * Positions are in px from the element's top-left. `clock()` gives the time base (performance.now() by default; the
 * stage passes its "ms since GO"); every time is the event's own (clock() less eventAge(e)). One pointer at a time,
 * unless `multi`: a second finger takes over (the first is released as cancelled), so a thumb resting on the stage
 * never blocks a tap. With `multi: true` every pointer is followed on its own (id tells them apart). Returns
 * { pressed, destroy() }.
 */
export function capture(el, handlers = {}, { clock = () => performance.now(), center = null, every = DRAG_EVERY_MS, swipeMin = SWIPE_MIN_PX, multi = false } = {}) {
  const active = new Map(); // pointerId → { id, t0, x0, y0, sampler, c, angle, turned }
  const local = (e) => {
    const r = el.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const timeOf = (e) => clock() - eventAge(e);
  const stop = (e) => e.preventDefault();

  const end = (a, e, cancelled) => {
    active.delete(a.id);
    const t = timeOf(e);
    const { x, y } = e.clientX == null ? { x: a.x0, y: a.y0 } : local(e);
    const info = { t, x, y, dx: x - a.x0, dy: y - a.y0, ms: t - a.t0, cancelled, id: a.id };
    handlers.release?.(info);
    if (cancelled) return;
    const kind = classify(info, { swipeMin });
    const swipe = kind === 'swipe' ? swipeOf(info, { min: swipeMin }) : null;
    if (kind === 'tap') handlers.tap?.(info);
    else if (kind === 'hold') handlers.hold?.(holdOf(a.t0, t));
    else if (swipe) handlers.swipe?.({ ...swipe, t });
    else handlers.drag?.({ path: a.sampler.end({ t, x, y }) });
  };

  const down = (e) => {
    if (active.has(e.pointerId) || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.preventDefault();
    // One pointer at a time: the newest finger takes over from one still resting on the stage.
    if (!multi) {
      for (const a of [...active.values()]) {
        try { el.releasePointerCapture?.(a.id); } catch { /* already gone */ }
        end(a, { timeStamp: e.timeStamp }, true); // at the new press, where the old finger last was
      }
    }
    try { el.setPointerCapture(e.pointerId); } catch { /* the pointer is already gone */ }
    const t = timeOf(e);
    const { x, y } = local(e);
    const s = sampler(every);
    s.push({ t, x, y });
    const c = typeof center === 'function' ? center() : center;
    active.set(e.pointerId, { id: e.pointerId, t0: t, x0: x, y0: y, sampler: s, c, angle: c ? angleAt(c.x, c.y, x, y) : 0, turned: 0 });
    handlers.press?.({ t, x, y, id: e.pointerId });
  };

  const move = (e) => {
    const a = active.get(e.pointerId);
    if (!a) return;
    const t = timeOf(e);
    const { x, y } = local(e);
    if (a.c) {
      const ang = angleAt(a.c.x, a.c.y, x, y);
      const delta = turnBetween(a.angle, ang);
      a.angle = ang;
      a.turned += delta;
      if (delta) handlers.rotate?.({ t, angle: a.turned, delta });
    }
    if (a.sampler.push({ t, x, y })) handlers.move?.({ t, x, y, dx: x - a.x0, dy: y - a.y0, path: a.sampler.path });
  };

  const up = (e, cancelled = false) => {
    const a = active.get(e.pointerId);
    if (a) end(a, e, cancelled);
  };
  const cancel = (e) => up(e, true);

  el.style.touchAction = 'none';
  el.style.userSelect = 'none';
  el.style.webkitUserSelect = 'none';
  el.style.webkitTouchCallout = 'none';
  el.addEventListener('pointerdown', down);
  el.addEventListener('pointermove', move);
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', cancel);
  el.addEventListener('lostpointercapture', cancel);
  for (const type of ['contextmenu', 'selectstart', 'dragstart']) el.addEventListener(type, stop);
  return {
    /** Whether a pointer is down right now. */
    get pressed() { return active.size > 0; },
    destroy() {
      active.clear();
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', cancel);
      el.removeEventListener('lostpointercapture', cancel);
      for (const type of ['contextmenu', 'selectstart', 'dragstart']) el.removeEventListener(type, stop);
    }
  };
}

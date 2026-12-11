// Loads the browser modules (public/js) under node for render tests. They import /shared/... by absolute URL, so a
// resolve hook maps that onto the repo, and the few globals they touch at load time (document, window, localStorage)
// are stubbed. Import this first, then load client modules with `load()` (a dynamic import, after the hook).
import { register } from 'node:module';
import { readFileSync } from 'node:fs';

export const ROOT = new URL('..', import.meta.url);
register('data:text/javascript,' + encodeURIComponent(
  `export async function resolve(spec, ctx, next) {
    return next(spec.startsWith('/shared/') ? ${JSON.stringify(ROOT.href)} + spec.slice(1) : spec, ctx);
  }`
));

/** This "browser's" localStorage. */
export const storage = new Map();
const classList = { add() {}, remove() {}, toggle() {}, contains: () => false };
globalThis.document = { addEventListener() {}, querySelector: () => null, querySelectorAll: () => [], documentElement: { classList, style: { setProperty() {}, removeProperty() {} } } };
globalThis.window = {
  localStorage: { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, String(v)), removeItem: (k) => storage.delete(k) },
  matchMedia: () => ({ matches: false, addEventListener() {} }),
  addEventListener() {}
};

/** A module from the repo, by its path from the root ('public/js/pocket.js'). */
export const load = (path) => import(new URL(path, ROOT).href);
/** A file's source, by its path from the root. */
export const src = (path) => readFileSync(new URL(path, ROOT), 'utf8');

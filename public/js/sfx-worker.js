// Renders sound effects off the main thread for sfx.js: { id, name, rate, variant } in, the samples back as a
// transferred Float32Array ({ id, data }), or { id, error }.
import { renderSound } from './sfx-synth.js';

self.onmessage = (e) => {
  const { id, name, rate, variant } = e.data || {};
  try {
    const data = renderSound(name, rate, variant);
    self.postMessage({ id, data }, [data.buffer]);
  } catch (err) {
    self.postMessage({ id, error: String(err?.message || err) });
  }
};

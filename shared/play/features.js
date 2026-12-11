// Which Release 1 play features are live (docs/plays/README.md). Each one is false until its package ships: the
// package that replaces its kind stub (server/game/kinds/<file>.js) flips its own line to true in the same commit.
// Until then everything that talks about the feature stays silent: its phone text (PLAY_TEXTS in shared/content.js)
// is left out of PHONE_TEXTS, and the client can use the same switch to keep its hooks quiet.
export const LIVE = Object.freeze({
  work: true, // Work It (P1a): live
  tip: true, // Street Tips (P2): live
  squeeze: true, // The Squeeze (P3): live, sends nico.squeeze
  chase: true, // The Getaway (P4): live, sends nico.wheel
  yard: true // Do Your Time (P5): live, sends jail.call
});

/** True once a play feature has shipped. */
export const isLive = (feature) => typeof feature === 'string' && Object.hasOwn(LIVE, feature) && LIVE[feature] === true;

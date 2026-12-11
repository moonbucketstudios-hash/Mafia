// Which Release 1 play features are live (docs/plays/README.md). Each one is false until its package ships: the
// package that replaces its kind stub (server/game/kinds/<file>.js) flips its own line to true in the same commit.
// Until then everything that talks about the feature stays silent: its phone text (PLAY_TEXTS in shared/content.js)
// is left out of PHONE_TEXTS, and the client can use the same switch to keep its hooks quiet.
export const LIVE = Object.freeze({
  work: true, // Work It (P1a): live
  tip: false, // Street Tips (P2)
  squeeze: false, // The Squeeze (P3): sends nico.squeeze
  chase: false, // The Getaway (P4): sends nico.wheel
  yard: false // Do Your Time (P5): sends jail.call
});

/** True once a play feature has shipped. */
export const isLive = (feature) => typeof feature === 'string' && Object.hasOwn(LIVE, feature) && LIVE[feature] === true;

// Work It (docs/plays/work.md): not open yet. The Work It package (P1a) replaces this file with the real kind and flips
// its line in shared/play/features.js in the same commit. Until then every call is refused with "Not open yet.", and
// the optional hooks (housekeeping, onCollect, take) are absent, so nothing of it runs in the game.
import { GameError } from '../errors.js';

function notOpen() {
  throw new GameError('Not open yet.', 'not_open');
}

export default {
  kind: 'work',
  stub: true,
  start: notOpen,
  finish: notOpen,
  forfeit: notOpen,
  expire: notOpen,
  next: notOpen,
  pass: notOpen
};

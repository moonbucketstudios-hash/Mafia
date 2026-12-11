// The game's refusal: an action the rules do not allow. Routes answer it with HTTP 400 and its message. It lives in
// its own module so the play kinds (server/game/kinds) can throw it without importing the engine at load time;
// engine.js re-exports it, so `import { GameError } from './engine.js'` keeps working everywhere.
export class GameError extends Error {
  constructor(message, code) {
    super(message);
    this.name = 'GameError';
    this.status = 400;
    if (code) this.code = code;
  }
}

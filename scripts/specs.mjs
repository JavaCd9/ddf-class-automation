/* All automated classes in one place. */
import { norm } from "./common.mjs";
import * as W from "./specs-warrior.mjs";
import * as M from "./specs-martial.mjs";
import * as P from "./specs-priest.mjs";
import * as D from "./specs-devilforged.mjs";
import * as U from "./specs-universal.mjs";

export const CLASSES = [W.CLASS, M.CLASS, P.CLASS, D.CLASS];
export const CLASS_FEATURES = { ...W.FEATURES, ...M.FEATURES, ...P.FEATURES, ...D.FEATURES };
const CLASS_ALIASES = { ...W.ALIASES, ...M.ALIASES, ...P.ALIASES, ...D.ALIASES };
export const UNIVERSAL = U.UNIVERSAL;
export const EXTRA_REACTIONS = U.EXTRA_REACTIONS;
const UNIVERSAL_ALIASES = U.ALIASES;
export { PRIEST_SPELLS, DOMAIN_SPELLS } from "./specs-priest.mjs";

/** The spec key for a class feature name (or null). */
export function classKey(name) {
  const n = norm(name);
  const k = CLASS_ALIASES[n] ?? n;
  return k in CLASS_FEATURES ? k : null;
}
export function universalKey(name) {
  const n = norm(name);
  const k = UNIVERSAL_ALIASES[n] ?? n;
  return k in UNIVERSAL ? k : null;
}
/** Fighting style names (Warrior Fighting Style choices). */
export const FIGHTING_STYLES = ["aiming", "close quarters shooter", "defense", "dueling", "great weapon fighting", "interception", "mariner",
  "protection", "thrown weapon fighting", "two weapon fighting"];

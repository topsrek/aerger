// Gemeinsame Hilfen der Regeltests.
import { Game, rules, type Rules } from '../src/core/game';

/** Reproduzierbarer Zufall für Testpartien (mulberry32). */
export function seeded(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { next, int: (min: number, max: number) => min + Math.floor(next() * (max - min)), bool: () => next() < 0.5 };
}
export const randomRules = (r: ReturnType<typeof seeded>): Rules => rules({
  rest: r.bool(), capture: r.bool(), hard: r.bool(), absolute: r.bool(), noJump: r.bool(), enterOnOne: r.bool(), repeatOnOne: r.bool(),
});

export function position(own: number[], die: number, r: Partial<Rules> = {}, ...opponents: [number, number, number][]) {
  const state = new Game();
  state.rules = rules(r);
  own.forEach((at, i) => state.setPosition(0, i, at));
  for (const [p, i, d] of opponents) state.setPosition(p, i, d);
  state.roll(die);
  return state;
}
export const moves = (state: Game) => state.legalMoves();
/** Schnelle Prüfung für heiße Schleifen (expect ist dort zu langsam). */
export function check(condition: boolean, message: string) { if (!condition) throw new Error(message); }
export const range = (n: number, from = 0) => Array.from({ length: n }, (_, i) => from + i);

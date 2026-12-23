// Zufallsstellungen gegen die übersetzte Originalroutine. In vier Teile zu je 50000 Stellungen
// zerlegt, weil Vitest Dateien parallel ausführt.
import { describe, expect, it } from 'vitest';
import { Game, Kind } from '../../src/core/game';
import { check, randomRules, range, seeded } from '../helpers';
import { originalLegalMoves } from '../originalMoveCheck';

export const compare = (part: number) => describe('Abgleich mit der Originalroutine seg13', () => {
  it(`identisch mit seg13:1140/043d/0e32 in 50000 Stellungen (Teil ${part} von 4)`, () => {
    const r = seeded(20261102 + part);
    let quirk = 0;
    for (let sample = 0; sample < 50_000; sample++) {
      const players = r.bool() ? 4 : 6;
      const state = new Game(players);
      state.rules = randomRules(r);
      const track = state.trackLength, stride = track / players, me = r.int(0, players), die = r.int(1, 7);
      const used = new Set<number>();
      for (let p = 0; p < players; p++) {
        if (p !== me && r.int(0, 5) === 0) { state.kinds[p] = Kind.Inactive; continue; }
        const usedGoal = new Set<number>();
        for (let i = 0; i < 4; i++) {
          const kind = r.int(0, 10);
          if (kind < 3) continue;
          if (kind < 5) { const slot = r.int(0, 4); if (!usedGoal.has(slot)) { usedGoal.add(slot); state.setPosition(p, i, track + slot); } continue; }
          let distance = r.int(0, track);
          if (r.bool()) {
            const hot = p === me ? [0, die, 2 * die, 3 * die, track - 1, track - 2, track - die] : [0, die, 2 * die, 3 * die, 3, 4];
            distance = (me * stride + hot[r.int(0, hot.length)] - p * stride + 2 * track) % track;
          }
          const sq = state.square(p, distance);
          if (!used.has(sq)) { used.add(sq); state.setPosition(p, i, distance); }
        }
      }
      state.restoreTurn(me, die, true, 1);
      const native = state.legalMoves();
      check(native.join() === originalLegalMoves(state, false).join(), `Zugprüfung weicht von seg13:043d ab: ${players} Spieler, Spieler ${me + 1}, Wurf ${die}, ${JSON.stringify(state.rules)}`);
      if (JSON.stringify(native) !== JSON.stringify(originalLegalMoves(state))) {
        quirk++;
        check(state.rules.capture && range(4).some(i => state.position(me, i) === track - 1), 'Abweichung außerhalb des Randfalls seg13:0e32.');
      }
    }
    expect(quirk).toBeGreaterThan(0);
  });
});

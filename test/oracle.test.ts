// Abgleich der Zugprüfung mit der übersetzten Originalroutine (eigene Datei: läuft parallel zu den übrigen).
import { describe, expect, it } from 'vitest';
import { Game, rules } from '../src/core/game';
import { check, moves, position, seeded } from './helpers';
import { originalLegalMoves } from './originalMoveCheck';

describe('Abgleich mit der Originalroutine seg13', () => {
  it('20 komplette Sechs-Spieler-Partien mit Sonderregeln', () => {
    for (let seed = 0; seed < 20; seed++) {
      const state = new Game(6);
      state.rules = rules({ rest: true, capture: true, hard: seed % 2 === 0, absolute: seed % 2 === 1, noJump: true, enterOnOne: true, repeatOnOne: true });
      const r = seeded(seed);
      for (let turn = 0; turn < 50000 && !state.finished; turn++) {
        state.roll(r.int(1, 7));
        const legal = state.legalMoves();
        if (legal.length === 0) state.pass(); else state.move(legal[r.int(0, legal.length)]);
        const occupied = new Set<number>();
        for (let p = 0; p < 6; p++)
          for (let i = 0; i < 4; i++) {
            const at = state.position(p, i);
            check(at >= -1 && at <= 51, 'Sechserbrett: Grenzen.');
            if (at >= 0 && at < 48) { check(!occupied.has(state.square(p, at)), 'Sechserbrett: Feldbelegung.'); occupied.add(state.square(p, at)); }
          }
      }
      expect(new Set(state.winners).size).toBe(6);
    }
  });

  it('Schlagen beim Raussetzen erlaubt jeden Schlagzug (seg13:0dc7)', () => {
    expect(moves(position([5, -1, -1, -1], 6, { capture: true }, [3, 0, 10], [1, 0, 1]))).toEqual([0, 1, 2, 3]);
    expect(moves(position([5, -1, -1, -1], 6, { capture: true, hard: true }, [3, 0, 10], [1, 0, 1]))).toEqual([0, 1, 2, 3]);
    expect(moves(position([5, -1, -1, -1], 6, {}, [3, 0, 10], [1, 0, 1]))).toEqual([1, 2, 3]);
    expect(moves(position([5, -1, -1, -1], 6, { capture: true }, [1, 0, 1]))).toEqual([1, 2, 3]);
  });

  it('Randfall seg13:0e32 (Figur auf dem letzten Bahnfeld) wird bewusst nicht nachgebildet', () => {
    const phantom = position([39, 5, -1, -1], 2, { capture: true }, [3, 0, 11]);
    expect(phantom.legalMoves()).toEqual([0, 1]);
    expect(originalLegalMoves(phantom)).toEqual([]);
    expect(originalLegalMoves(phantom, false)).toEqual([0, 1]);
  });
});

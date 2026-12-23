// Spielstärke der Computergegner (eigene Datei: läuft parallel zu den übrigen).
import { describe, expect, it } from 'vitest';
import { Game, Kind, rules } from '../src/core/game';
import { chooseMove } from '../src/core/strategy';
import { seeded } from './helpers';

describe('Computerstärken', () => {
  it('Schwer gewinnt meistens gegen Normal und Leicht', () => {
    let hardWins = 0;
    const games = 200;
    for (let seed = 0; seed < games; seed++) {
      const g = new Game(4, seed % 4), r = seeded(1000 + seed);
      g.rules = rules({ firstWinnerEnds: true });
      g.kinds.fill(Kind.Computer);
      const strengths = ['hard', 'normal', 'easy', 'normal'] as const;
      for (let turn = 0; turn < 50000 && !g.finished; turn++) {
        g.roll(r.int(1, 7));
        if (g.legalMoves().length === 0) g.pass(); else g.move(chooseMove(g, strengths[g.player], r.next));
      }
      if (g.winner === 0) hardWins++;
    }
    expect(hardWins / games).toBeGreaterThan(0.3);   // Zufall wäre 0,25
  });
});

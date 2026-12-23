// Datensicherheit: Browser-Speicher voll, gesperrt oder beschädigt; Ablauf nach Fehlern.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Game, isGameData, Kind } from '../src/core/game';
import { OriginalRandom } from '../src/core/random';

class FakeStorage {
  data = new Map<string, string>();
  limit = Infinity;
  blocked = false;
  private guard() { if (this.blocked) throw new Error('SecurityError'); }
  getItem(k: string) { this.guard(); return this.data.get(k) ?? null; }
  removeItem(k: string) { this.guard(); this.data.delete(k); }
  setItem(k: string, v: string) {
    this.guard();
    const others = [...this.data].reduce((n, [key, value]) => n + (key === k ? 0 : key.length + value.length), 0);
    if (others + k.length + v.length > this.limit) throw new Error('QuotaExceededError');
    this.data.set(k, v);
  }
  keys(part: string) { return [...this.data.keys()].filter(k => k.includes(part)); }
}
let storage: FakeStorage;
/** Lädt die Module frisch, wie nach dem Neuladen der Seite. */
async function boot() {
  vi.resetModules();
  const { Controller } = await import('../src/ui/controller');
  return new Controller();
}
const humans = { players: Array.from({ length: 6 }, (_, i) => ({ name: `S${i + 1}`, kind: i < 2 ? Kind.Human : Kind.Inactive, strength: 'normal' })), speedHuman: 3, speedComputer: 3 };
const json = (key: string) => JSON.parse(storage.data.get(key)!);

beforeEach(() => {
  vi.useFakeTimers();
  storage = new FakeStorage();
  vi.stubGlobal('localStorage', storage);
  storage.setItem('aerger.settings.v1', JSON.stringify(humans));
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

/** Spielt mit zwei Menschen n Schritte (Würfe und Züge). */
async function play(c: Awaited<ReturnType<typeof boot>>, n: number) {
  for (let i = 0; i < n && c.view.playing && !c.view.winnersOpen; i++) {
    if (c.game!.awaitingMove) c.moveRequest(c.humanMoves[0]); else c.rollRequest();
    await vi.advanceTimersByTimeAsync(5);
  }
}

describe('Autosave', () => {
  it('setzt Partie und Rückgängig-Verlauf nach dem Neuladen fort', async () => {
    const a = await boot();
    a.newGame(); await play(a, 60);
    const before = a.game!.snapshot();
    const b = await boot();
    expect(b.game!.snapshot()).toEqual(before);
    let steps = 0;
    while (b.canUndo) { b.undo(); steps++; }
    expect(steps).toBeGreaterThan(50);
    expect(b.game!.snapshot().pieces.flat().every(at => at === -1)).toBe(true);
  });

  it('übernimmt Stand und Verlauf der Fassung 1.0', async () => {
    const g = new Game(4), undo = [g.snapshot()];
    g.roll(6);
    storage.setItem('aerger.save.v1', JSON.stringify({ game: g.snapshot(), undo, shownDie: 6 }));
    const c = await boot();
    expect([c.view.playing, c.view.shownDie, c.canUndo]).toEqual([true, 6, true]);
    c.undo();
    expect(c.game!.snapshot()).toEqual(undo[0]);
  });

  it('schreibt den Verlauf nur, wenn er sich ändert', async () => {
    storage.setItem('aerger.settings.v1', JSON.stringify({ ...humans, players: humans.players.map((p, i) => ({ ...p, kind: i === 0 ? Kind.Human : i < 4 ? Kind.Computer : Kind.Inactive })) }));
    const c = await boot();
    c.newGame();
    for (let i = 0; i < 40; i++) { if (c.humanTurn) await play(c, 1); else break; }
    const set = vi.spyOn(storage, 'setItem');
    for (let i = 0; i < 50 && !c.humanTurn; i++) await vi.advanceTimersByTimeAsync(5);
    const keys = set.mock.calls.map(([k]) => k);
    expect(keys).toContain('aerger.save.v1');
    expect(keys).not.toContain('aerger.undo.v1');
  });

  it('mischt keinen Verlauf einer anderen Partie hinein', async () => {
    const a = await boot();
    a.newGame(); await play(a, 10);
    storage.setItem('aerger.undo.v1', JSON.stringify({ ...json('aerger.undo.v1'), run: 'andere' }));
    expect((await boot()).canUndo).toBe(false);
  });
});

describe('Beschädigte Daten', () => {
  it('hebt einen kaputten Spielstand auf, statt ihn zu löschen, und meldet es', async () => {
    const broken = JSON.stringify({ game: { ...new Game(4).snapshot(), pieces: [[1, 2]] }, undo: [], shownDie: 0 });
    for (const text of [broken, '{"game":', '[]', 'null']) {
      storage.data.delete('aerger.save.v1');
      storage.keys('beschaedigt').forEach(k => storage.data.delete(k));
      storage.setItem('aerger.save.v1', text);
      const c = await boot();
      expect([c.view.playing, c.view.notice]).toEqual([false, 'damaged']);
      expect(storage.keys('save.v1.beschaedigt').map(k => storage.data.get(k))).toEqual([text]);
      expect((await boot()).view.notice).toBeNull();   // nur einmal melden
    }
  });

  it('behält lesbare Spielstände und legt nur das Original der Liste beiseite', async () => {
    const good = { id: 'a', name: 'Gut', saved: new Date(0).toISOString(), game: new Game(4).snapshot() };
    const text = JSON.stringify([good, { ...good, id: 'b', game: { playerCount: 5 } }]);
    storage.setItem('aerger.slots.v1', text);
    const c = await boot();
    expect(c.slots().map(s => s.id)).toEqual(['a']);
    expect(storage.data.get(storage.keys('slots.v1.beschaedigt')[0])).toBe(text);
  });

  it('ersetzt unmögliche Einstellungen durch die Voreinstellung', async () => {
    storage.setItem('aerger.settings.v1', JSON.stringify({ speedComputer: 9, board: 5, volume: null, players: [null, { name: 7, kind: 2 }], rules: { rest: true, capture: 'ja' }, colorblind: true }));
    const s = (await boot()).settings;
    expect([s.speedComputer, s.board, s.volume, s.players.length, s.players[1].name, s.players[1].kind]).toEqual([1, 4, 0.8, 6, 'Spieler 2', Kind.Inactive]);
    expect([s.rules.rest, s.rules.capture, s.colorblind]).toEqual([true, false, true]);
  });

  it('weist beschädigte Dateien ab, ohne die laufende Partie anzurühren', async () => {
    const c = await boot();
    c.newGame(); await play(c, 8);
    const before = c.game!.snapshot();
    const file = (game: unknown) => new TextEncoder().encode(JSON.stringify({ format: 'aerger-2', game }));
    for (const change of [{ player: 7 }, { die: 9 }, { winners: [0, 0] }, { kinds: [0, 0, 5, 0, 0, 0] }, { names: null }, { pieces: [[]] }, { rules: null }])
      expect(() => c.importFile(file({ ...before, ...change }))).toThrow();
    expect(c.game!.snapshot()).toEqual(before);
    c.importFile(file(before));
    expect(c.game!.snapshot().pieces).toEqual(before.pieces);
  });

  it('jeder Stand einer echten Partie besteht die Prüfung', () => {
    for (const board of [4, 6] as const) {
      const g = new Game(board), r = new OriginalRandom(board);
      while (!g.finished) {
        g.roll(r.next(6) + 1);
        expect(isGameData(JSON.parse(JSON.stringify(g.snapshot())))).toBe(true);
        if (g.legalMoves().length) g.move(g.legalMoves()[0]); else g.pass();
        expect(isGameData(g.snapshot())).toBe(true);
      }
    }
  });
});

describe('Speicher voll oder gesperrt', () => {
  it('opfert zuerst den Verlauf, nie den Spielstand', async () => {
    const c = await boot();
    c.newGame(); await play(c, 5);
    storage.limit = 4000;
    await play(c, 60);
    expect(json('aerger.save.v1').game).toEqual(c.game!.snapshot());
    expect(storage.data.has('aerger.undo.v1')).toBe(false);
    expect([c.view.notice, c.canUndo]).toEqual([null, true]);
  });

  it('meldet genau einmal, wenn gar nichts mehr geht, und spielt weiter', async () => {
    const c = await boot();
    storage.blocked = true;
    c.newGame();
    expect(c.view.notice).toBe('notSaved');
    c.closeNotice(); await play(c, 20);
    expect(c.view.notice).toBeNull();
    expect(c.game!.transitions).toBeGreaterThan(0);
  });

  it('sagt nicht „Gespeichert“, wenn es nicht stimmt', async () => {
    const c = await boot();
    c.newGame(); await play(c, 3);
    storage.blocked = true;
    c.saveSlot('Wichtig');
    expect(c.view.notice).toBe('notSaved');
    expect(c.view.toast).not.toBe('Gespeichert');
    expect(c.slots().map(s => s.name)).toEqual(['Wichtig']);   // bis zum Schließen noch ladbar
  });

  it('behält alle automatischen Sicherungen', async () => {
    const c = await boot();
    for (let i = 0; i < 9; i++) { c.newGame(); await play(c, 60); vi.advanceTimersByTime(1000); }
    expect(c.slots().filter(s => s.auto).length).toBe(8);
  });
});

describe('Ablauf', () => {
  it('fängt sich nach einem Fehler im Zug wieder', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const c = await boot();
    c.newGame();
    vi.spyOn(c.game!, 'roll').mockImplementationOnce(() => { throw new Error('Test'); });
    c.rollRequest(); await vi.advanceTimersByTimeAsync(5);
    c.rollRequest(); await vi.advanceTimersByTimeAsync(5);
    expect(c.game!.attempts + c.game!.transitions + Number(c.game!.awaitingMove)).toBeGreaterThan(0);
  });

  it('hält nach mehreren Fehlern in Folge mit einem Hinweis an', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    storage.setItem('aerger.settings.v1', JSON.stringify({ ...humans, players: humans.players.map(p => ({ ...p, kind: Kind.Computer })) }));
    const c = await boot();
    c.newGame();
    const roll = vi.spyOn(c.game!, 'roll').mockImplementation(() => { throw new Error('Test'); });
    c.subscribe(() => { if (c.view.notice) c.setModal(true); });
    await vi.advanceTimersByTimeAsync(5000);
    expect([c.view.notice, roll.mock.calls.length]).toEqual(['failure', 3]);
  });

  it('zählt Statistik auch für Namen wie __proto__ und constructor', async () => {
    storage.setItem('aerger.settings.v1', JSON.stringify({ ...humans, players: humans.players.map((p, i) => ({ ...p, name: ['__proto__', 'constructor'][i] ?? p.name })) }));
    const c = await boot();
    c.newGame(); await play(c, 20);
    expect(({} as Record<string, unknown>).rolls).toBeUndefined();
    const again = await boot();
    expect(Object.keys(again.stats).sort()).toEqual(['__proto__', 'constructor']);
    expect(Object.values(again.stats).every(s => s.rolls > 0)).toBe(true);
  });

  it('überschreibt die Statistik eines zweiten Fensters nicht', async () => {
    const a = await boot(), b = await boot();
    a.newGame(); await play(a, 6);
    const rolls = () => Object.values(json('aerger.stats.v1') as Record<string, { rolls: number }>).reduce((n, s) => n + s.rolls, 0);
    const first = rolls();
    b.newGame(); await play(b, 6);
    expect(rolls()).toBeGreaterThan(first);
  });
});

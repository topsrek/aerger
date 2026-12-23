// Einstellungen, Autosave und Statistik im localStorage.
// Grundsatz: Es geht nichts still verloren. Beschädigte Daten werden unter einem eigenen Schlüssel
// aufgehoben und gemeldet; ist der Speicher voll oder gesperrt, gelten die Daten bis zum Schließen weiter.
import { isGameData, Kind, ORIGINAL_RULES, rules, type GameData, type Rules } from '../core/game';
import type { Strength } from '../core/strategy';

export type Speed = 0 | 1 | 2 | 3;

export interface PlayerSetup { name: string; kind: Kind; strength: Strength }

export interface Settings {
  players: PlayerSetup[];
  board: 4 | 6;
  rules: Rules;
  speedHuman: Speed;
  speedComputer: Speed;
  /** Computer auf Turbo, sobald alle Menschen im Ziel sind. */
  fastWithoutHumans: boolean;
  speech: boolean;
  effects: boolean;
  volume: number;
  showMoves: boolean;
  /** Brettgröße als Anteil der freien Fläche (0.35 … 1). */
  boardScale: number;
  /** Seitenleiste nur mit Symbolen. */
  sidebarCollapsed: boolean;
  colorblind: boolean;
  autoMove: boolean;
  allowUndo: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  players: Array.from({ length: 6 }, (_, p) => ({ name: `Spieler ${p + 1}`, kind: p === 0 ? Kind.Human : Kind.Computer, strength: 'normal' as Strength })),
  board: 4,
  rules: rules(),
  speedHuman: 1,
  speedComputer: 1,
  fastWithoutHumans: true,
  speech: true,
  effects: true,
  volume: 0.8,
  showMoves: true,
  boardScale: 1,
  sidebarCollapsed: false,
  colorblind: false,
  autoMove: false,
  allowUndo: true,
};

export interface SavedGame {
  game: GameData;
  shownDie: number;
  /** Schnappschüsse als JSON-Text, ältester zuerst: so muss beim Sichern nichts neu umgewandelt werden. */
  undo: string[];
}

export interface PlayerStats {
  games: number; wins: number; places: number[]; rolls: number; sixes: number; captures: number; captured: number;
}
export type Stats = Record<string, PlayerStats>;

const KEYS = { settings: 'aerger.settings.v1', save: 'aerger.save.v1', undo: 'aerger.undo.v1', stats: 'aerger.stats.v1', slots: 'aerger.slots.v1' };

/** Was sich nicht in den Browser-Speicher schreiben ließ; hat beim Lesen Vorrang. */
const unsaved = new Map<string, string | null>();
let damaged = false;
/** true, wenn seit dem letzten Aufruf beschädigte Daten beiseitegelegt wurden. */
export function takeDamaged() { const d = damaged; damaged = false; return d; }

function readText(key: string): string | null {
  if (unsaved.has(key)) return unsaved.get(key)!;
  try { return localStorage.getItem(key); } catch { return null; }
}
/** Liefert false, wenn der Text nur bis zum Schließen der Seite erhalten bleibt. */
function writeText(key: string, text: string | null): boolean {
  try {
    if (text === null) localStorage.removeItem(key); else localStorage.setItem(key, text);
    unsaved.delete(key);
    return true;
  } catch { unsaved.set(key, text); return false; }
}
const write = (key: string, value: unknown) => writeText(key, value === null ? null : JSON.stringify(value));

/** Hebt den beschädigten Text unter eigenem Namen auf und ersetzt ihn durch das, was noch brauchbar ist. */
function setAside(key: string, text: string, usable: unknown) {
  damaged = true;
  try {
    localStorage.removeItem(key);   // zuerst Platz schaffen: beide Fassungen passen evtl. nicht zugleich hinein
    try { localStorage.setItem(`${key}.beschaedigt.${Date.now().toString(36)}`, text); } catch { localStorage.setItem(key, text); return; }
  } catch { return; }
  write(key, usable);
}

/** Liest einen Schlüssel; parse wirft, wenn alles unbrauchbar ist, bzw. meldet complete = false, wenn etwas fehlt. */
function read<T>(key: string, empty: T, parse: (value: unknown) => { value: T; complete: boolean }): T {
  const text = readText(key);
  if (!text) return empty;
  let result: { value: T; complete: boolean };
  try { result = parse(JSON.parse(text)); } catch { result = { value: empty, complete: false }; }
  if (!result.complete) setAside(key, text, result.value);
  return result.value;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const oneOf = <T,>(v: unknown, allowed: readonly T[], fallback: T): T => allowed.includes(v as T) ? v as T : fallback;
const inRange = (v: unknown, min: number, max: number, fallback: number) => typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;
const SPEEDS: readonly Speed[] = [0, 1, 2, 3];

/** Fehlende oder unmögliche Werte (alte Fassung, von Hand geändert) bekommen ihre Voreinstellung. */
export function completeSettings(stored: Record<string, unknown>): Settings {
  const d = structuredClone(DEFAULT_SETTINGS);
  const list = Array.isArray(stored.players) ? stored.players : [];
  const flags = ['fastWithoutHumans', 'speech', 'effects', 'showMoves', 'sidebarCollapsed', 'colorblind', 'autoMove', 'allowUndo'] as const;
  const storedRules = isObject(stored.rules) ? stored.rules : {};
  return {
    ...stored,
    players: d.players.map((p, i) => {
      const own = isObject(list[i]) ? list[i] : {};
      return {
        name: typeof own.name === 'string' ? own.name : p.name,
        kind: oneOf(own.kind, [Kind.Human, Kind.Computer, Kind.Inactive], p.kind),
        strength: oneOf<Strength>(own.strength, ['easy', 'normal', 'hard'], p.strength),
      };
    }),
    board: oneOf<4 | 6>(stored.board, [4, 6], d.board),
    rules: rules(Object.fromEntries(Object.keys(ORIGINAL_RULES).filter(k => typeof storedRules[k] === 'boolean').map(k => [k, storedRules[k]]))),
    speedHuman: oneOf(stored.speedHuman, SPEEDS, d.speedHuman),
    speedComputer: oneOf(stored.speedComputer, SPEEDS, d.speedComputer),
    volume: inRange(stored.volume, 0, 1, d.volume),
    boardScale: inRange(stored.boardScale, 0.35, 1, d.boardScale),
    ...Object.fromEntries(flags.map(k => [k, typeof stored[k] === 'boolean' ? stored[k] : d[k]])) as Pick<Settings, typeof flags[number]>,
  };
}

export const loadSettings = (): Settings => read(KEYS.settings, completeSettings({}), v => {
  if (!isObject(v)) throw new Error('Einstellungen');
  return { value: completeSettings(v), complete: true };
});
export const saveSettings = (s: Settings) => write(KEYS.settings, s);

// Spielstand und Rückgängig-Verlauf liegen getrennt: Der Stand (unter 1 kB) wird nach jedem
// Schritt geschrieben, der lange Verlauf nur, wenn er sich ändert. „run“ hält beide zusammen.
export function loadGame(): SavedGame | null {
  let run: unknown;
  const saved = read<SavedGame | null>(KEYS.save, null, v => {
    if (!isObject(v) || !isGameData(v.game)) throw new Error('Spielstand');
    run = v.run;
    // Fassungen bis 1.0 legten den Verlauf mit in den Spielstand.
    const undo = Array.isArray(v.undo) ? v.undo.map(entry => JSON.stringify(entry)) : [];
    return { value: { game: v.game, shownDie: inRange(v.shownDie, 0, 6, 0), undo }, complete: true };
  });
  if (saved && typeof run === 'string') {
    saved.undo = read<string[]>(KEYS.undo, [], v => {
      if (!isObject(v) || !Array.isArray(v.entries)) throw new Error('Verlauf');
      return { value: v.run === run ? v.entries.map(entry => JSON.stringify(entry)) : [], complete: true };
    });
  }
  return saved;
}
export const saveGame = (run: string, game: GameData, shownDie: number) => write(KEYS.save, { run, game, shownDie });
export const saveUndo = (run: string, entries: string[]) => writeText(KEYS.undo, `{"run":${JSON.stringify(run)},"entries":[${entries.join(',')}]}`);
export function clearGame() { writeText(KEYS.save, null); clearUndo(); }
export const clearUndo = () => { writeText(KEYS.undo, null); };
/** Legt den laufenden Spielstand beiseite (Rettungsanker, falls er die Anzeige zum Absturz bringt). */
export function setGameAside() {
  for (const key of [KEYS.save, KEYS.undo]) { const text = readText(key); if (text) setAside(key, text, null); }
}

/** Gespeicherter Spielstand in der App (Browser-Speicher), neuester zuerst. */
export interface SaveSlot { id: string; name: string; saved: string; game: GameData; /** automatisch beim Ersetzen der Partie gesichert */ auto?: boolean }
const isSlot = (v: unknown): v is SaveSlot => isObject(v) && typeof v.id === 'string' && typeof v.name === 'string'
  && typeof v.saved === 'string' && isGameData(v.game);
export const loadSlots = (): SaveSlot[] => read<SaveSlot[]>(KEYS.slots, [], v => {
  if (!Array.isArray(v)) throw new Error('Spielstände');
  const value = v.filter(isSlot);
  return { value, complete: value.length === v.length };
});
export const saveSlots = (slots: SaveSlot[]) => write(KEYS.slots, slots);

// Ohne Prototyp: Spieler dürfen auch „constructor“ oder „__proto__“ heißen.
const noStats = (): Stats => Object.create(null) as Stats;
export const loadStats = (): Stats => read(KEYS.stats, noStats(), v => {
  if (!isObject(v)) throw new Error('Statistik');
  const value = noStats();
  let complete = true;
  const count = (n: unknown) => inRange(n, 0, Number.MAX_SAFE_INTEGER, 0);
  for (const [name, s] of Object.entries(v)) {
    if (!isObject(s)) { complete = false; continue; }
    const places = Array.isArray(s.places) ? s.places : [];
    value[name] = {
      games: count(s.games), wins: count(s.wins), places: emptyStats().places.map((_, i) => count(places[i])),
      rolls: count(s.rolls), sixes: count(s.sixes), captures: count(s.captures), captured: count(s.captured),
    };
  }
  return { value, complete };
});
export const saveStats = (s: Stats) => write(KEYS.stats, s);
export const clearStats = () => { writeText(KEYS.stats, null); };
export const emptyStats = (): PlayerStats => ({ games: 0, wins: 0, places: [0, 0, 0, 0, 0, 0], rolls: 0, sixes: 0, captures: 0, captured: 0 });

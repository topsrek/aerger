// Ablauftests im echten Browser gegen den gebauten Stand (vorher: npm run build).
//   node test/e2e/play.mjs [url]     ohne url: eigener Server auf einem freien Port
// Jeder Abschnitt hat sein eigenes Browserprofil; mehrere laufen gleichzeitig.
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { createApp } from '../../server/server.mjs';

const PARALLEL = 4;
let url = process.argv[2], server;
if (!url) {
  server = createApp(fileURLToPath(new URL('../../dist/', import.meta.url)));
  await new Promise(done => server.listen(0, '127.0.0.1', done));
  url = `http://localhost:${server.address().port}/`;
}
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe' });
const settings = (players, extra = {}) => ({ players: players.map((kind, i) => ({ name: `S${i + 1}`, kind, strength: ['easy', 'normal', 'hard', 'normal'][i % 4] })), speedComputer: 3, speedHuman: 3, ...extra });
const sections = [];
/** run bekommt die Seite, ok/fail zum Melden und fresh(einstellungen) für einen leeren Start. */
const section = (name, run) => sections.push({ name, run });

async function runSection({ name, run }) {
  const lines = [];
  const ok = msg => lines.push(`  ok      ${msg}`);
  const fail = msg => { lines.push(`  FEHLER  ${msg}`); process.exitCode = 1; };
  const ctx = await browser.newContext({ viewport: { width: 1100, height: 760 } });
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', e => errors.push(e.message));
  p.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  const fresh = async s => {
    await p.goto(url);
    await p.evaluate(s => { localStorage.clear(); localStorage.setItem('aerger.settings.v1', JSON.stringify(s)); }, s);
    await p.reload();
    await p.waitForSelector('.stage');
    await p.waitForTimeout(200);   // Tastatur-Handler hängen sich nach dem ersten Zeichnen an
  };
  const started = Date.now();
  try { await run({ p, ctx, ok, fail, fresh, errors }); } catch (e) { fail(e.stack ?? String(e)); }
  if (errors.length) fail(`Konsolenfehler:\n${errors.join('\n')}`);
  await ctx.close();
  console.log(`${name} (${((Date.now() - started) / 1000).toFixed(1)} s)\n${lines.join('\n')}`);
}
const saved = p => p.evaluate(() => JSON.parse(localStorage.getItem('aerger.save.v1')));

section('Vier Computer, Turbo: Partie läuft bis zum Gewinnerdialog', async ({ p, ok, fail, fresh }) => {
  await fresh(settings([1, 1, 1, 1, 2, 2]));
  await p.keyboard.press('F2');
  const t0 = Date.now();
  await p.waitForSelector('.bw-dialog[aria-label="Gewinner"]', { timeout: 120_000 }).catch(() => fail('kein Gewinner nach 120 s'));
  ok(`erster Sieger nach ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  for (let k = 0; k < 4 && await p.locator('.stage .piece').count(); k++) {
    await p.locator('.bw-dialog button', { hasText: 'OK' }).click();
    await p.waitForTimeout(50);
    await p.waitForFunction(() => document.querySelector('.bw-dialog[aria-label="Gewinner"]') || !document.querySelector('.stage .piece'), null, { timeout: 120_000 });
  }
  const stats = await p.evaluate(() => JSON.parse(localStorage.getItem('aerger.stats.v1') ?? '{}'));
  const games = Object.values(stats).reduce((n, s) => n + s.games, 0);
  if (games !== 4) fail(`Statistik zählt ${games} statt 4 Teilnahmen`); else ok(`Statistik: ${JSON.stringify(Object.fromEntries(Object.entries(stats).map(([k, v]) => [k, `${v.wins}/${v.games}`])))}`);
  if (await p.locator('.stage .piece').count()) fail('nach Spielende sollte das Titelbild erscheinen');
});

section('Mensch gegen Computer: würfeln, ziehen, rückgängig, Autosave', async ({ p, ok, fail, fresh }) => {
  await fresh(settings([0, 1, 2, 2, 2, 2]));
  await p.keyboard.press('F2');
  let moved = false;
  for (let i = 0; i < 200 && !moved; i++) {
    await p.waitForFunction(() => document.querySelector('.stage')?.classList.contains('cursor-dice') || document.querySelector('.piece.movable'), null, { timeout: 10_000 });
    if (await p.locator('.piece.movable').count()) {
      const before = await saved(p);
      await p.locator('.piece.movable .body').first().click();   // der Rahmen dreht sich, die Figur steht
      await p.waitForTimeout(150);
      await p.keyboard.press('Control+z');
      await p.waitForTimeout(150);
      const after = await saved(p);
      if (JSON.stringify(after.game.pieces) !== JSON.stringify(before.game.pieces) || !after.game.awaitingMove || after.game.die !== before.game.die) fail('1. Zurück: Zug nicht zurückgenommen oder Wurf weg');
      else ok(`1. Zurück (Zug weg, Wurf ${after.game.die} bleibt)`);
      await p.keyboard.press('Control+z');
      await p.waitForTimeout(150);
      if ((await saved(p)).game.awaitingMove) fail('2. Zurück: Wurf nicht zurückgenommen'); else ok('2. Zurück (Wurf weg, neu würfeln)');
      moved = true;
    } else await p.keyboard.press('Space');
  }
  if (!moved) fail('keine Zugmöglichkeit erreicht');
  const before = await saved(p), undo = await p.evaluate(() => window.aerger.canUndo);
  await p.reload();
  await p.waitForSelector('.stage .piece');
  await p.waitForTimeout(300);
  const pieces = await p.locator('.stage .piece').count(), again = await saved(p);
  if (pieces !== 8 || again.game.pieces.toString() !== before.game.pieces.toString()) fail(`Autosave: nach Reload ${pieces} Figuren`);
  else if (await p.evaluate(() => window.aerger.canUndo) !== undo) fail('Autosave: Rückgängig-Verlauf nach Reload weg');
  else ok('Autosave samt Verlauf');
});

section('Rückgängig gilt auch während der Computerzüge', async ({ p, ok, fail, fresh }) => {
  await fresh(settings([0, 1, 1, 1, 2, 2], { speedComputer: 1 }));
  await p.keyboard.press('F2');
  const during = await p.evaluate(async () => {
    const c = window.aerger, sleep = ms => new Promise(r => setTimeout(r, ms));
    c.updateSettings({ speedComputer: 3 });   // bis zum ersten eigenen Zug schnell, danach im normalen Tempo
    for (let i = 0; i < 2400; i++) {
      await sleep(20);
      if (!c.humanTurn) continue;
      if (!c.game.awaitingMove) { c.rollRequest(); continue; }
      const m = c.humanMoves;
      if (!m.length) continue;
      if (c.game.die === 6) { c.moveRequest(m[0]); await sleep(100); continue; }   // nach einer 6 bleibt man dran
      c.updateSettings({ speedComputer: 1 });
      const before = JSON.stringify(c.game.snapshot().pieces);
      c.moveRequest(m[0]);
      for (let k = 0; k < 100 && c.game.player === 0; k++) await sleep(20);
      const can = c.canUndo;
      c.undo();
      return { can, back: JSON.stringify(c.game.snapshot().pieces) === before && c.game.player === 0 };
    }
    return 'kein Zug';
  });
  if (!during.can || !during.back) fail(JSON.stringify(during)); else ok('nimmt den eigenen Zug zurück');
});

section('Leiste, Fokus, Brettgröße, Einklappen', async ({ p, ok, fail, fresh }) => {
  await fresh(settings([0, 1, 1, 1, 2, 2]));
  await p.click('.tb-button.primary');
  await p.keyboard.press('Space');
  await p.waitForTimeout(300);
  const afterSpace = await p.evaluate(() => ({ dialog: !!document.querySelector('.bw-dialog'), rolled: window.aerger.game.awaitingMove || window.aerger.game.attempts > 0 || window.aerger.game.player !== 0 }));
  if (afterSpace.dialog || !afterSpace.rolled) fail(`Leertaste nach Leistenklick: ${JSON.stringify(afterSpace)}`); else ok('Leertaste würfelt nach Leistenklick');
  await p.click('.tb-button.primary');
  await p.waitForSelector('.bw-dialog');
  const focused = await p.evaluate(() => document.activeElement.textContent);
  if (focused !== 'Ja') fail(`Fokus im Bestätigungsdialog auf "${focused}"`); else ok('Dialogfokus');
  await p.keyboard.press('Escape');

  // Griff an der Ecke: kleiner ziehen, bleibt nach Neuladen, Doppelklick = ganz.
  const width = () => p.evaluate(() => document.querySelector('.stage').getBoundingClientRect().width);
  const full = await width(), grip = await p.locator('.resize-grip').boundingBox();
  await p.mouse.move(grip.x + 10, grip.y + 10); await p.mouse.down();
  await p.mouse.move(grip.x - 150, grip.y - 150, { steps: 5 }); await p.mouse.up();
  const small = await width();
  await p.reload(); await p.waitForSelector('.stage'); await p.waitForTimeout(200);
  const kept = await width();
  await p.locator('.resize-grip').dblclick(); await p.waitForTimeout(100);
  const back = await width();
  if (!(small < full * 0.8) || Math.abs(kept - small) > 2 || Math.abs(back - full) > 2) fail(`Brettgröße: ${full} → ${small} → ${kept} → ${back}`);
  else ok(`Brettgröße (${Math.round(full)} → ${Math.round(small)} px)`);

  // Einklappen: nur Symbole, Zustand bleibt gespeichert.
  const barWidth = () => p.evaluate(() => document.querySelector('.toolbar').getBoundingClientRect().width);
  const open = await barWidth();
  await p.locator('.tb-button', { hasText: 'Einklappen' }).click();
  const shut = await barWidth();
  await p.reload(); await p.waitForSelector('.toolbar'); await p.waitForTimeout(200);
  const keptShut = await barWidth();
  await p.locator('.tb-button[title="Leiste aufklappen"]').click();
  if (!(shut < open / 2) || Math.abs(keptShut - shut) > 1 || Math.abs(await barWidth() - open) > 1) fail(`Einklappen: ${open} → ${shut} → ${keptShut}`);
  else ok(`Einklappen (${Math.round(open)} → ${Math.round(shut)} px)`);
});

section('Spielstand in der App speichern und laden, Rangliste', async ({ p, ok, fail, fresh }) => {
  await fresh(settings([0, 1, 1, 1, 2, 2]));
  await p.keyboard.press('F2');
  await p.waitForTimeout(300);
  await p.evaluate(() => window.aerger.rollRequest());   // ein Wurf: die Partie hat begonnen
  await p.waitForTimeout(300);
  await p.keyboard.press('Control+s');
  await p.waitForSelector('.bw-dialog.saves input');
  await p.locator('.bw-dialog.saves input').fill('Testspiel');
  const pieces = () => p.evaluate(() => window.aerger.game.snapshot().pieces.toString());
  const before = await pieces();
  await p.keyboard.press('Enter');
  await p.waitForTimeout(150);
  await p.keyboard.press('F2'); await p.locator('.bw-dialog button', { hasText: 'Ja' }).click();
  await p.waitForTimeout(800);
  await p.keyboard.press('Control+o');
  await p.locator('.slot', { hasText: 'Testspiel' }).click();
  await p.locator('.bw-buttons button', { hasText: 'Laden' }).click();
  const slot = await p.evaluate(() => window.aerger.slots().find(s => s.name === 'Testspiel').game.pieces.toString());
  if (slot !== before) fail('Spielstand weicht vom Spiel ab'); else ok('Spielstand in der App');
  const autos = await p.evaluate(() => window.aerger.slots().filter(s => s.auto).length);
  if (autos < 1) fail('Beim Ersetzen der Partie wurde nichts automatisch gesichert'); else ok(`Auto-Sicherung (${autos})`);
  await p.locator('.tb-button', { hasText: 'Rangliste' }).click();
  await p.waitForSelector('.bw-dialog.winners');
  if (await p.locator('.bw-dialog.winners button', { hasText: 'Ende' }).count()) fail('Rangliste von Hand zeigt „Ende“'); else ok('Rangliste ohne Ende');
  await p.keyboard.press('Escape');
});

section('Turbo, sobald alle Menschen im Ziel sind', async ({ p, ok, fail, fresh }) => {
  await fresh(settings([0, 1, 1, 1, 2, 2], { speedHuman: 1, speedComputer: 1 }));
  await p.keyboard.press('F2');
  const turbo = await p.evaluate(() => {
    const c = window.aerger, before = c.speedOf(1);
    c.game.winners.push(0);
    const after = c.speedOf(1);
    c.updateSettings({ fastWithoutHumans: false });
    return [before, after, c.speedOf(1)];
  });
  if (turbo.join() !== '1,3,1') fail(`Tempo ${turbo}`); else ok('Tempo wechselt');
});

section('Geschlagene Figur fliegt sichtbar ins Haus', async ({ p, ok, fail, fresh }) => {
  await fresh(settings([0, 0, 0, 0, 2, 2], { speedHuman: 1 }));
  const seen = await p.evaluate(async () => {
    const c = window.aerger, places = new Set();
    c.newGame();
    c.game.setPosition(0, 0, 5); c.game.setPosition(1, 0, 38);   // steht drei Felder vor Gelb
    c.game.roll(3); c.emit();
    c.moveRequest(0);
    for (const t0 = performance.now(); performance.now() - t0 < 1700;) {
      await new Promise(requestAnimationFrame);
      const el = document.querySelector('.piece.flying');
      if (el) places.add(getComputedStyle(el).transform);
    }
    return places.size;
  });
  if (seen < 10) fail(`nur ${seen} Zwischenstellungen`); else ok(`${seen} Zwischenstellungen`);
});

section('Beschädigter Spielstand: Hinweis statt weißer Seite, Original bleibt', async ({ p, ok, fail, fresh }) => {
  await fresh(settings([0, 1, 1, 1, 2, 2]));
  await p.evaluate(() => localStorage.setItem('aerger.save.v1', '{"game":{"playerCount":4,"pieces":[]}}'));
  await p.reload();
  await p.locator('.bw-dialog', { hasText: 'beschädigt' }).locator('button', { hasText: 'OK' }).click();
  await p.keyboard.press('F2');
  await p.waitForSelector('.stage .piece');
  const kept = await p.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('aerger.save.v1.beschaedigt')).length);
  if (kept !== 1) fail(`${kept} aufgehobene Fassungen`); else ok('gemeldet, aufgehoben, neues Spiel möglich');
});

section('Anzeigefehler: Rettungsschirm statt weißer Seite', async ({ p, ok, fail, fresh, errors }) => {
  await fresh(settings([0, 1, 1, 1, 2, 2]));
  await p.keyboard.press('F2');
  await p.waitForSelector('.stage .piece');
  await p.evaluate(() => { try { window.aerger.game.names[0] = null; window.aerger.emit(); } catch { /* beabsichtigt */ } });
  await p.locator('.crash button', { hasText: 'Weiterspielen' }).click();
  await p.waitForSelector('.stage .piece');
  if (await p.locator('.crash').count()) fail('Rettungsschirm bleibt stehen'); else ok('ein Klick führt zurück in die Partie');
  errors.length = 0;   // der Fehler war beabsichtigt
});

section('Offline schon nach dem ersten Besuch', async ({ p, ctx, ok, fail, errors }) => {
  await p.goto(url);
  await p.evaluate(() => caches.open('fremdes-projekt'));
  await p.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 15_000 });
  await ctx.setOffline(true);
  await p.reload();
  await p.waitForSelector('.stage', { timeout: 5000 });
  await p.keyboard.press('F2');
  await p.waitForSelector('.stage .piece', { timeout: 5000 });
  const sounds = await p.evaluate(async () => (await fetch('./sounds/14.wav')).ok);
  if (!sounds) fail('Klänge fehlen offline'); else ok('startet und spielt ohne Netz, samt Klängen');
  if (!await p.evaluate(() => caches.has('fremdes-projekt'))) fail('Cache eines anderen Projekts gelöscht'); else ok('fremde Caches bleiben');
  await ctx.setOffline(false);
  errors.length = 0;   // Netzfehler sind hier beabsichtigt
});

const queue = [...sections];
await Promise.all(Array.from({ length: PARALLEL }, async () => { while (queue.length) await runSection(queue.shift()); }));
await browser.close();
server?.close();
if (!process.exitCode) console.log('E2E OK');

import { BOT_LEVELS, botAvg, botId, botVisit, isBot } from '../../domain/bot';
import { html, nothing, svg, type TemplateResult } from 'lit-html';
import { checkoutRoute } from '../../domain/checkout';
import { dartLabel, dartValue } from '../../domain/darts';
import {
  AT, CT, atcAt, hitNeed, atwPoints, atwState, atwVisit, singleOnly, c80State, c80Visit, criState, criVisit, coState, currentPlayer, hitState, hsState, hsVisit, isCo, isOver, x01Cur, hitTargetDart, hitVisit, summarize, winnerOf, wuHits, wuPoints, wuState, wuTarget, wuVisit,
  DD_UNKNOWN, doubleRange, liveDarts, x01BullDue, x01BullVisit, x01CheckTotal, x01EvalDarts, x01LegAvgs, x01State, x01VisitFromDarts, x01VisitFromTotal,
} from '../../domain/engine';
import type { AtcCfg, C80Cfg, CoCfg, CriCfg, Dart, Game, GameType, HsCfg, InputMode, Summary, Visit, WuCfg, WuHits, X01Cfg, X01Summary } from '../../domain/types';
import { canCorrect, correctVisit, gameBefore, hitDarts } from '../../domain/correct';
import { drawOrder, nextOrder, startWith } from '../../domain/order';
import { S, active, emit, finishGame, me, ownPlayers, player, pname as storeName, setCur } from '../../data/store';

/** Name einer Spielseite: im Doppel der Teamname, sonst der Spieler */
/** Spiel, das gerade nur angezeigt wird (Live-Ansicht anderer Geräte) */
let RO: Game | null = null;
const pname = (p: string | null | undefined) => (p && (RO?.names?.[p] ?? S.cur?.names?.[p] ?? (U.result as { g?: Game } | null)?.g?.names?.[p])) || storeName(p);
import { adopt, applyState, boardVisit, closeTurn, detach, newTurn, recog, recogGame, recogPct, reopen, setEntry, shownDarts, turnCall, visitCall, type BoardState, type BoardTurn } from '../../domain/board';
import { BOARD_UI, board, boardOpts, canStart, resetDetection, setBoard, setBoardOpt, setVoiceLang, startDetection, starting, voiceLang, type BoardOpts } from '../../data/board';
import { say, warmVoice, type VoiceLang } from '../../lib/voice';
import { ALIGN_NAMES, ALIGN_TO, homography, type Pt } from '../../domain/homography';
import { addRecog, recogStat } from '../../data/recog';
import { getAlign, setAlign } from '../boardlive';
import { targetBoard, targetFrame } from '../target';
import { fmt, uuid } from '../../lib/util';
import { U, choose, rerender, toast } from '../core';
import { addGuest, addOwn, countPrivateToggle } from '../players';
import { gameHeat } from './heat';
import { atcTries, c80Tries, gameTable, x01Report } from './report';

export const GN: Record<GameType, string> = { x01: 'X01', cri: 'Cricket', atc: 'Around the Clock', atw: 'Around the World', bob: "Bob's 27", hs: 'Highscore', c121: '121', c170: '170', c80: 'Check80', wu: 'Warmup' };
const GD: Record<GameType, string> = {
  x01: '301 bis 2001. Checkout-Vorschläge, Double Out.',
  cri: '15 bis 20 und Bull schließen, Punkte auf offene Felder. Statistik: Marks pro Runde.',
  atc: '1 bis 20 und Bull der Reihe nach, wahlweise nur Single, Doppel oder Triple. Jedes Feld 1- bis 5-mal treffen.',
  atw: 'Je Runde drei Darts auf ein Feld, von 1 bis Bull. Single zählt 1, Doppel 2, Triple 3 Punkte. Die meisten Punkte gewinnen.',
  bob: 'Start mit 27 Punkten, jede Runde ein Doppel. Treffer bringen Punkte, Fehlrunden kosten sie.',
  hs: '10, 20, 30 oder 50 Runden auf Punkte. Wer am Ende die meisten hat, gewinnt.',
  c121: 'Checkout ab 121 mit 9 Darts. Geschafft: nächstes Mal 122, sonst zurück. Double Out.',
  c170: 'Jeder Versuch von 170 mit 9 Darts. Gezählt wird, wie oft du checkst. Double Out.',
  c80: 'Zufallszahlen von 2 bis 80 mit einer Aufnahme checken. Nur „Check“ oder „Kein Check“ tippen, die Versuche je Zahl werden gezählt.',
  wu: '1. Dart aufs Bull. Getroffen: weiter auf die Mitte. Sonst Triple und Doppel der getroffenen Zahl. Die meisten Punkte gewinnen.',
};

// ------------------------------------------------------------------ Einstellungen je Gerät
const MODE_KEY = 'dartclub.input';
export const inputMode = (): InputMode => { try { return (localStorage.getItem(MODE_KEY) as InputMode) || 'visit'; } catch { return 'visit'; } };
export const setInputMode = (m: InputMode) => { try { localStorage.setItem(MODE_KEY, m); } catch { /* egal */ } };

const T = () => (U.tr ??= {
  gt: 'x01' as GameType, sel: [] as string[], inp: '', mod: 1, stats: true, restMode: false, draw: false,
  cfg: { x01: { start: 501, legs: 1, dout: true, bull51: false }, cri: { rounds: 20 }, atc: { v: 'D', hits: 1 }, atw: {}, bob: {}, hs: { rounds: 20 }, c121: { attempts: 20, safe: true }, c170: { attempts: 20 }, c80: { rounds: 10 }, wu: { rounds: 10 } } as Record<GameType, any>,
});

// ------------------------------------------------------------------ Spielablauf
/** Frühere Aufnahme korrigieren: game = laufendes Spiel, i = gewählte Aufnahme, g = Stand davor (nur für die Eingabe) */
interface Edit { game: string; i: number | null; g?: Game; turn?: BoardTurn; fix?: number | null }
const editing = (g: Game) => !!T().edit && (T().edit as Edit).g === g;

function persist(g: Game) {
  if (editing(g)) return rerender();
  S.cur = g; emit();
}

function afterVisit(g: Game) {
  const done = isOver(g);
  if (!done) return persist(g);
  S.cur = null;                                   // erst Spiel schließen, dann speichern (löst Neuzeichnen aus)
  U.result = { g, win: winnerOf(g) };
  if (!g.tournament) { T().sel = nextOrder(g.pids); T().draw = false; }   // Folgespiel: standardmäßig fängt der Nächste an
  finishGame(g, true);
  setCur(null);
}

function push(g: Game, v: Visit) {
  if (editing(g)) return void applyEdit(v);
  announce(g, visitCall(g, v));
  g.visits.push(v); g.buf = [];
  if (board.on && !g.tournament) {
    closeTurn((g.board ??= newTurn()));
    if (board.link !== 'ready') g.board.manual = true;
  }
  if (g.type === 'x01') {
    if (v.finish) {
      const s = x01State(g);
      if (!s.winner) toast(`${pname(v.playerId)} gewinnt das Leg`);
    } else if (v.bust) toast('Überworfen');
  } else if (isCo(g)) {
    const P = coState(g).players[v.playerId], one = g.pids.length > 1 ? pname(v.playerId) + ': ' : '';
    if (v.finish) toast(`${one}Check ${v.target}!${g.type === 'c121' ? ' Weiter mit ' + P.target : ''}`);
    else if (P.vis === 0) toast(`${one}${v.target} nicht geschafft${g.type === 'c121' ? ', zurück auf ' + P.target : ''}`);
    else if (v.bust) toast('Überworfen');
  } else if (g.type === 'c80') {
    const P = c80State(g).players[v.playerId], one = g.pids.length > 1 ? pname(v.playerId) + ': ' : '';
    if (v.finish) toast(`${one}${v.target} gecheckt!${P.target ? ' Nächste Zahl: ' + P.target : ' Alle Zahlen geschafft!'}`);
    else toast(`${one}${v.target} bleibt stehen · nächster Versuch: ${P.tries + 1}`);
  }
  afterVisit(g);
  if (S.cur === g && x01BullDue(g)) void bullOff(g);
  // Schon während des Computerwurfs geworfene Darts jetzt übernehmen
  if (S.cur === g && isBot(v.playerId) && board.last?.darts.length) onBoard(board.last);
}

/** 51 Darts je Spieler ohne Check: das Leg wird ausgebullt */
async function bullOff(g: Game) {
  const w = await choose('51 Darts – Ausbullen!', 'Niemand hat nach 51 Darts gecheckt. Wer hat das Ausbullen gewonnen und damit das Leg?',
    g.pids.map(p => ({ v: p, l: pname(p) })), true);
  if (!w) { toast('Ausbullen offen – nach der nächsten Aufnahme wird erneut gefragt'); return; }
  if (S.cur !== g || !x01BullDue(g)) return;
  push(g, x01BullVisit(g, w));
}

/** Rückgängig: entfernt immer den zuletzt eingegebenen Dart bzw. die letzte Aufnahme */
function undo(g: Game) {
  if (isBot(currentPlayer(g))) { if (botTimer) { clearTimeout(botTimer); botTimer = null; } g.buf = []; }
  // Am Board: die laufende Aufnahme wird Dart für Dart korrigiert, eine gebuchte kommt vollständig zurück
  const atBoard = boardActive(g);
  if (atBoard && g.buf?.length) return toast('Zum Korrigieren den Dart antippen, frühere Aufnahmen über „Korrigieren“');
  if (g.buf?.length) { g.buf.pop(); return persist(g); }
  // Aufnahmen des Computers mit zurücknehmen, bis die letzte eigene Aufnahme weg ist
  while (g.visits.length && isBot(g.visits[g.visits.length - 1].playerId)) g.visits.pop();
  const v = g.visits.pop();
  if (!v) { toast('Nichts rückgängig zu machen'); return persist(g); }
  // Erkennungsquote: die Aufnahme zählt erst wieder, wenn sie korrigiert gebucht ist
  const at = g.visits.length, reads = g.reads?.[at];
  if (reads) { addRecog(recog(reads), -1); delete g.reads![at]; }
  if (atBoard && reads) { reopen((g.board ??= newTurn()), reads, v.darts?.length ?? 0); g.buf = shownDarts(g, g.board); }
  else if (v.darts && v.darts.length) g.buf = atBoard ? [...v.darts] : v.darts.slice(0, -1);
  T().inp = '';
  persist(g);
}

/** Korrigierte Aufnahme einsetzen und alles danach neu rechnen; fällt dabei etwas weg, vorher fragen */
async function applyEdit(v: Visit) {
  const t = T(), e = t.edit as Edit, i = e.i!, g = S.cur;
  if (!g || g.id !== e.game || i >= g.visits.length) { t.edit = null; return rerender(); }
  let c = correctVisit(g, i, v);
  const n = (k: number) => (k === 1 ? 'eine spätere Aufnahme' : `${k} spätere Aufnahmen`);
  const notes = [
    c.cut ? html`<b>Ab hier geht es neu weiter:</b> ${n(c.cut)} ${c.cut === 1 ? 'passt' : 'passen'} nicht mehr zum Spielstand und ${c.cut === 1 ? 'fällt' : 'fallen'} weg.` : null,
    c.bust ? html`Durch den neuen Rest ${c.bust === 1 ? 'ist' : 'sind'} ${n(c.bust)} überworfen.` : null,
    c.unsure ? html`Beim Überwerfen sind die Punkte nicht gespeichert, ${n(c.unsure)} ${c.unsure === 1 ? 'bleibt' : 'bleiben'} deshalb überworfen. Bitte prüfen.` : null,
  ].filter(x => x !== null);
  if (notes.length && await choose('Korrektur übernehmen?', html`${notes.map((x, k) => html`${k ? html`<br>` : nothing}${x}`)}`, [
    { v: 'y', l: 'Übernehmen', cls: 'pri' }, { v: 'n', l: 'Abbrechen' }]) !== 'y') return;
  if (S.cur !== g || t.edit !== e) return;
  c = correctVisit(g, i, v);                       // das Board kann inzwischen weitergezählt haben
  if (botTimer) { clearTimeout(botTimer); botTimer = null; g.buf = []; }
  const fromBoard = !!g.board && shownDarts(g, g.board).join() === (g.buf ?? []).join();
  // Erkennungsquote: Korrektur mitzählen, weggefallene Aufnahmen abziehen
  for (const [k, r] of Object.entries(g.reads ?? {})) {
    if (Number(k) === i && e.turn) { addRecog(recog(r), -1); addRecog(recog(e.turn.entries)); g.reads![i] = e.turn.entries; }
    else if (Number(k) >= c.visits.length) { addRecog(recog(r), -1); delete g.reads![Number(k)]; }
  }
  g.visits = c.visits;
  // Angefangene Aufnahme behalten, wenn sie noch zum neuen Stand passt
  if (c.cut) { g.buf = []; t.fix = null; if (g.board) closeTurn(g.board); }
  else if (fromBoard) g.buf = shownDarts(g, g.board!);
  else if (g.type === 'atc' || g.type === 'bob') g.buf = hitDarts(g, g.buf ?? []);
  else if ((g.type === 'x01' || isCo(g)) && x01EvalDarts(g, g.buf ?? []).state !== 'open') g.buf = [];
  t.inp = ''; t.mod = 1;
  t.edit = c.cut ? null : { game: g.id, i: null } satisfies Edit;
  toast('Aufnahme korrigiert');
  afterVisit(g);
  if (S.cur === g && c.cut && x01BullDue(g)) void bullOff(g);
}

async function x01Total(g: Game, score: number) {
  const chk = x01CheckTotal(g, score);
  if (chk.kind === 'invalid') return toast(chk.message);
  const r = x01Cur(g).rest;
  let used = 3, dd = 0;
  if (chk.kind === 'finish') {
    const u = await choose(`Check! ${r} ausgemacht`, 'Wie viele Darts hast du für diese Aufnahme gebraucht?',
      [1, 2, 3].map(n => ({ v: n, l: String(n), disabled: n < chk.minDarts })), true);
    if (u === null) return;
    used = u;
    // Keine Nachfrage mehr nach Darts aufs Doppel: nur wenn es eindeutig ist (z. B. Rest 40 mit 1 Dart),
    // wird der Wert übernommen, sonst als unbekannt (-1) gespeichert. Die Checkout-Quote kommt dann aus Einzeldart-Eingaben.
    if (chk.askDouble) { const [lo, hi] = doubleRange(r, true, used); dd = lo === hi ? lo : DD_UNKNOWN; }
  } else if (chk.askDouble) {
    const [, hi] = doubleRange(r, false);
    dd = hi > 0 ? DD_UNKNOWN : 0;
  }
  T().inp = '';
  push(g, x01VisitFromTotal(g, score, used, dd));
}

/** Treffer in der laufenden Aufnahme (Around the Clock, Bob's 27) */
const bufHits = (g: Game) => (g.buf ?? []).filter(d => d !== 'M').length;

function addDart(g: Game, d: Dart) {
  const buf = (g.buf ??= []);
  if (g.type === 'x01' || isCo(g) || g.type === 'c80') {
    buf.push(d);
    const v = x01VisitFromDarts(g, buf);
    if (v) push(g, v); else persist(g);
    return;
  }
  if (g.type === 'cri') { if (buf.length < 3) { buf.push(d); persist(g); } return; }
  if (g.type === 'hs') { buf.push(d); if (buf.length >= 3) push(g, hsVisit(g, buf)); else persist(g); return; }
  if (g.type === 'atw') { buf.push(d); if (buf.length >= 3) push(g, atwVisit(g, buf)); else persist(g); return; }
  if (g.type === 'wu') {
    buf.push(d);
    if (wuTarget(buf)) return persist(g);
    if (buf.length === 1) toast('Kein Feld getroffen: Runde mit 0 Punkten');
    return push(g, wuVisit(g, buf));
  }
  // Around the Clock, Bob: Treffer oder daneben
  buf.push(d);
  if (buf.length >= 3 || (g.type === 'atc' && atcAt(g, bufHits(g)).done)) push(g, hitVisit(g, buf));
  else persist(g);
}

// ------------------------------------------------------------------ Board-Modus (Dart-Erkennung über OpenDarts)
/** Darts kommen vom Board: nur im Training, nie im Turnier, und nur solange die Verbindung steht */
const boardActive = (g: Game) => board.on && board.link === 'ready' && !g.tournament;
const syncBuf = (g: Game) => { g.buf = shownDarts(g, g.board!); announce(g, turnCall(g, g.board!)); persist(g); };

function commitBoard(g: Game) {
  const v = boardVisit(g, g.board!.entries.map(e => e.d));
  T().fix = null;
  const reads = g.board!.entries;
  if (reads.length) { (g.reads ??= {})[g.visits.length] = reads; addRecog(recog(reads)); }
  push(g, v);
}

/** Meldung vom Board (auch wenn gerade eine andere Seite offen ist) */
export function onBoard(s: BoardState) {
  const g = S.cur;
  if (!g || g.tournament) return;
  const cp = currentPlayer(g);
  if (isBot(cp)) return;                           // Darts zählen erst, wenn wieder ein Mensch dran ist
  adopt(g, (g.board ??= newTurn()));
  const r = applyState(g.board, s);
  if (r === 'end') commitBoard(g);
  else if (r === 'changed') syncBuf(g);
}

/** Punkte ansagen, je Aufnahme nur einmal; nach einer Korrektur noch einmal mit dem richtigen Wert */
let said: { g: Game['id']; n: number; call: string } | null = null;
function announce(g: Game, call: string | null) {
  if (call === null || !board.on || !boardOpts.voice || g.tournament) return;
  if (said && said.g === g.id && said.n === g.visits.length && said.call === call) return;
  said = { g: g.id, n: g.visits.length, call };
  void say(call, voiceLang);
}

const LINK: Record<string, string> = {
  connecting: 'Board wird verbunden …', offline: 'Keine Verbindung zu OpenDarts. Läuft es auf diesem Rechner?',
  paused: 'OpenDarts ist angehalten.', camera: 'OpenDarts meldet ein Kameraproblem.',
};
/** Hinweis, wenn das Board eingeschaltet, aber nicht bereit ist: es geht mit der normalen Eingabe weiter */
const boardNote = () => {
  if (!board.on || board.link === 'ready') return nothing;
  if (starting.on) return html`<div class="bnote">OpenDarts startet. Bitte noch nicht werfen, das Board muss leer sein.</div>`;
  const stopped = canStart();
  return html`<div class="bnote">${LINK[board.link] ?? ''}${stopped && starting.failed ? ' Der Start hat nicht geklappt.' : ''}
    ${stopped ? html`<button @click=${startDetection}>Board ist leer: starten</button>` : nothing}
    ${board.link === 'connecting' ? nothing : html`<a href=${BOARD_UI} target="_blank" rel="noopener">OpenDarts öffnen</a>`}</div>`;
};

/**
 * OpenDarts prüft beim Start nicht, ob das Board leer ist. Steckt noch ein Dart, erkennt es danach das Ziehen nicht
 * und verschluckt Aufnahmen. Deshalb nie ohne Rückfrage starten.
 */
async function askStart() {
  if (!canStart()) return;
  if (await choose('Ist das Board leer?', 'Zieh alle Darts, bevor die Erkennung startet. Sonst werden Würfe nicht gezählt.', [
    { v: 'y', l: 'Board ist leer: starten', cls: 'pri' }, { v: 'n', l: 'Ohne Erkennung spielen' }]) === 'y') startDetection();
}

/** Ziehen nicht erkannt: volle Aufnahme buchen, sonst die erkannten Darts zum Ergänzen stehen lassen, dann neu einlesen */
function reread(g: Game) {
  const t = g.board!;
  if (t.entries.length >= 3 && !t.entries.some(e => e.unread)) commitBoard(g);
  else { detach(t); if (t.entries.length) toast('Fehlende Darts mit + nachtragen'); persist(g); }
  resetDetection();
}

/** Around the World: Feld der laufenden Runde, es zählt ganz */
const atwTarget = (g: Game): Dart => { const s = atwState(g); return 'S' + AT[Math.min(AT.length - 1, s.players[g.pids[s.turn]].rounds)]; };
const atwBuf = (g: Game, darts: Dart[]) => { const s = atwState(g); return atwPoints(s.players[g.pids[s.turn]].rounds, darts); };
const points = (n: number) => `${n} ${n === 1 ? 'Punkt' : 'Punkte'}`;

/** Board von vorne: Live-Bild einer Kamera, entzerrt. Solange es nicht eingerichtet ist, das Foto aus OpenDarts mit den Einstichen. */
function boardView(g: Game) {
  const now = g.type === 'atc' ? atcAt(g, bufHits(g)) : null, only = singleOnly(g);
  const target = g.type === 'wu' ? wuTarget(g.buf ?? []) : g.type === 'atw' ? atwTarget(g) : g.type === 'bob' ? hitTargetDart(g, hitState(g).players[currentPlayer(g)].i) : now && !now.done ? hitTargetDart(g, now.i) : null;
  const drawn = target ? html`<div class="bview">${targetBoard(target, only)}</div>` : nothing;
  if (!boardOpts.view) return drawn;
  const al = getAlign(), t = T();
  const setup = html`<button class="lnk" @click=${() => { t.align = { cam: al?.cam ?? 0, pts: [] }; rerender(); }}>${al ? 'Live-Bild neu ausrichten' : '📷 Live-Bild einrichten'}</button>`;
  if (al) return html`<div class="bview"><board-live cam=${al.cam} pts=${JSON.stringify(al.pts)}
    >${target ? html`<svg class="over" viewBox="-228 -228 456 456" aria-hidden="true">${targetFrame(target, only)}</svg>` : nothing}</board-live>${setup}</div>`;
  const spots = board.spots.filter(s => s.visit === board.last?.visit);
  return html`<div class="bview">${!board.photo ? (target ? targetBoard(target, only) : nothing) : html`<svg viewBox="-228 -228 456 456" role="img" aria-label="Board von vorne">
    <clipPath id="bclip"><circle r="227"/></clipPath><image href=${board.photo} x="-235" y="-235" width="470" height="470" clip-path="url(#bclip)"/>
    ${target ? targetFrame(target, only) : nothing}${spots.map(s => svg`<g transform=${`translate(${s.x} ${-s.y})`}><circle class="halo" r="13"/><circle class="tip" r="4"/><text x="17" y="-9">${s.i + 1}</text></g>`)}</svg>`}${setup}</div>`;
}

/** Live-Bild ausrichten: vier Felder antippen, daraus ergibt sich die Ansicht von vorne */
function alignView(al: { cam: number; pts: Pt[] }) {
  const t = T(), n = al.pts.length;
  const close = () => { t.align = null; rerender(); };
  const tap = (e: MouseEvent) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    al.pts.push([(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]);
    if (al.pts.length < 4) return rerender();
    if (homography(al.pts, ALIGN_TO)) { setAlign({ ...al }); toast('Live-Bild eingerichtet'); return close(); }
    al.pts = []; toast('Das passt nicht zusammen, bitte noch einmal von vorn'); rerender();
  };
  return html`<div class="card balign"><h3>Tippe im Bild auf die Mitte vom Doppelfeld ${ALIGN_NAMES[n]}</h3>
    <p class="mut small">Nacheinander Doppel 20, 6, 3 und 11, also der schmale äußere Ring. Nimm die Kamera, die das Board am besten zeigt.</p>
    <div class="rs">${[0, 1, 2].map(i => html`<button class=${al.cam === i ? 'pri' : ''} @click=${() => { al.cam = i; al.pts = []; rerender(); }}>Kamera ${i + 1}</button>`)}
      <button ?disabled=${!n} @click=${() => { al.pts.pop(); rerender(); }}>↶ Punkt zurück</button>
      ${getAlign() ? html`<button @click=${() => { setAlign(null); close(); }}>Foto statt Live-Bild</button>` : nothing}<button @click=${close}>Abbrechen</button></div>
    <div class="bpick" @click=${tap}><board-live cam=${al.cam}></board-live>${al.pts.map((p, i) => html`<i style="left:${p[0] * 100}%;top:${p[1] * 100}%">${ALIGN_NAMES[i]}</i>`)}</div></div>`;
}

const OPT: [keyof BoardOpts, string][] = [['auto', '▶ Beim Spielstart starten'], ['view', '📷 Board von vorne'], ['voice', '🔊 Punkte ansagen']];
const VOICES: [VoiceLang, string][] = [['de', 'Stimme: Deutsch'], ['en', 'Stimme: Englisch']];
const boardOptions = () => html`<div class="seg sel bopt">${OPT.map(([k, l]) => html`<button class=${boardOpts[k] ? 'on' : ''} aria-pressed=${boardOpts[k]}
    @click=${() => { setBoardOpt(k, !boardOpts[k]); if (k === 'voice' && boardOpts.voice) void say('180', voiceLang); rerender(); }}>${l}</button>`)}</div>
  ${boardOpts.voice ? html`<div class="seg sel bopt" role="group" aria-label="Stimme der Ansage">${VOICES.map(([k, l]) => html`<button class=${voiceLang === k ? 'on' : ''} aria-pressed=${voiceLang === k}
    @click=${() => { setVoiceLang(k); void say('180', k); rerender(); }}>${l}</button>`)}</div>` : nothing}
  <p class="mut small">${boardOpts.auto ? 'Ist OpenDarts beim Spielstart angehalten, fragt die App kurz, ob das Board leer ist, und startet es.' : 'OpenDarts bei leerem Board selbst starten.'}</p>`;

/** Erkennungsquote aus dem eigenen Konto, auch auf Geräten ohne Board */
function recogCard() {
  const { all, today, since } = recogStat();
  if (!all.n) return !board.on ? nothing : html`<p class="mut small">Erkennungsquote: erscheint nach der ersten Aufnahme am Board.</p>`;
  const p = recogPct(all);
  return html`<div class="recog"><b>${p.ok}</b> erkannt · Fehlerquote ${p.bad}
    <p class="mut small">${all.bad} von ${all.n} Darts korrigiert, nachgetragen oder nicht lesbar, seit ${new Date(since + 'T12:00').toLocaleDateString('de-DE')}.${today.n > 0 ? ` Heute: ${recogPct(today).ok} von ${today.n} Darts erkannt.` : ''}</p></div>`;
}
const recogLine = (g: Game) => {
  const r = recogGame(g);
  return r.n ? html`<p class="mut small">🎯 Erkennung in diesem Spiel: ${recogPct(r).ok} (${r.bad} von ${r.n} Darts falsch oder nicht erkannt)</p>` : nothing;
};

function boardInput(g: Game) {
  const t = T(), cp = currentPlayer(g), turn = (g.board ??= newTurn());
  adopt(g, turn);
  const E = turn.entries, n = E.length, fix = t.fix as number | null;
  const x01 = g.type === 'x01' || isCo(g) || g.type === 'c80', e = x01 ? x01EvalDarts(g, E.map(x => x.d)) : null;
  const sum = E.reduce((a, x) => a + dartValue(x.d), 0);
  const wu = g.type === 'wu' ? wuTarget(E.map(x => x.d)) : null;
  const line = E.some(x => x.unread) ? 'Dart nicht erkannt: bitte antippen' : !n ? 'Bereit, wirf!'
    : e?.state === 'finish' ? 'Check! Darts ziehen' : e?.state === 'bust' ? 'Überworfen! Darts ziehen' : g.type === 'atc' || g.type === 'bob' ? `${bufHits(g)} Treffer` : g.type === 'atw' ? points(atwBuf(g, E.map(x => x.d))) : g.type === 'wu' ? `${points(wuPoints(wuHits(E.map(x => x.d))))}${wu ? ` · jetzt ${wuAim(wu)}` : ''}` : `Aufnahme ${sum}${e && liveDarts(g).length ? ` · Rest ${e.rest}` : ''}`;
  const put = (d: Dart) => { setEntry(turn, fix!, d); t.fix = null; syncBuf(g); };
  return html`<div class="card inp"><div class="mut small">${pname(cp)} wirft · 🎯 Board</div>
    <div class="vis bvis ${typeof fix === 'number' ? 'edit' : ''}">${[0, 1, 2].map(i => { const x = E[i]; return html`<button class="${x ? 'in' : ''} ${x?.unread ? 'bad' : ''} ${fix === i ? 'fix' : ''}" ?disabled=${i > n}
      title=${x ? 'Dart korrigieren' : 'Fehlenden Dart eintragen'} @click=${() => { t.fix = fix === i ? null : i; t.mod = 1; rerender(); }}>${x ? (x.unread ? '?' : dartLabel(x.d)) : i === n ? '+' : ''}</button>`; })}</div>
    <div class="adsum">${line}</div>
    ${fix !== null && fix !== undefined ? html`<div class="mut small">${fix < n ? `Dart ${fix + 1} korrigieren` : `Dart ${fix + 1} nachtragen`}</div>${dartsPad(g, put)}`
      : html`<div class="bbtn"><button @click=${() => commitBoard(g)}>Aufnahme jetzt übernehmen</button>
        <button title="Wenn das Ziehen nicht erkannt wurde oder Darts nicht zählen" @click=${() => reread(g)}>↻ Board ist leer: neu einlesen</button></div>
        <p class="bhint">Gezählt wird, sobald du die Darts ziehst. Falscher Dart? Antippen. Fehlende Darts zählen als daneben.</p>`}</div>`;
}

/** Computer am Zug: nach kurzer Pause Dart für Dart werfen (sichtbar), dann die Aufnahme buchen */
let botTimer: ReturnType<typeof setTimeout> | null = null;
function scheduleBot(g: Game) {
  const cp = currentPlayer(g);
  if (botTimer || g.type !== 'x01' || !cp || !isBot(cp) || winnerOf(g) || document.querySelector('#dlg .ov')) return;
  const cur = x01Cur(g), darts = botVisit(cur.rest, (g.cfg as X01Cfg).dout, botAvg(cp));
  const step = (i: number) => {
    botTimer = setTimeout(() => {
      botTimer = null;
      if (S.cur !== g || currentPlayer(g) !== cp) return;
      if (i < darts.length) { g.buf = darts.slice(0, i + 1); rerender(); return step(i + 1); }
      const v = x01VisitFromDarts(g, darts);
      g.buf = [];
      if (v) { if (g.inputMode !== 'darts') delete v.darts; push(g, v); } else persist(g);
    }, i === 0 ? 700 : 550);
  };
  step(0);
}

function newGame(type: GameType, cfg: any, pids: string[], tournament?: Game['tournament'], stats = true, names?: Record<string, string>): Game {
  return { id: uuid(), type, cfg: prepCfg(type, cfg), pids: [...pids], visits: [], startedAt: new Date().toISOString(), inputMode: inputMode(), tournament, stats, names, buf: [] };
}
/** Spielabhängige Vorbereitung der Konfiguration (z. B. Zufallszahlen für Check80) */
function prepCfg(type: GameType, cfg: any) {
  const c = { ...cfg };
  if (type === 'c80') c.targets = Array.from({ length: c.rounds }, () => 2 + Math.floor(Math.random() * 79));
  return c;
}
export function startGame(type: GameType, cfg: any, pids: string[], tournament?: Game['tournament'], stats = true, names?: Record<string, string>) {
  U.result = null; T().inp = '';
  const g = newGame(type, cfg, pids, tournament, stats, names);
  T().fix = null; T().align = null;
  // Darts, die beim Start noch im Board stecken, gehören nicht zum neuen Spiel
  if (!tournament && board.last?.darts.length) g.board = { ...newTurn(), done: board.last.visit };
  setCur(g);
  if (!tournament && board.on) { if (boardOpts.auto) void askStart(); if (boardOpts.voice) void warmVoice(voiceLang); }
}

/** Auslosen, Ergebnis anzeigen und dann mit der gelosten Reihenfolge starten */
/** Computergegner mit wählbarer Stärke (nur X01) */
async function addBot() {
  const t = T();
  if (t.sel.length >= 4) return toast('Maximal 4 Spieler');
  const v = await choose('Computergegner', 'Wie stark soll der Computer spielen? Die Zahl ist sein ungefährer 3-Dart-Durchschnitt.',
    BOT_LEVELS.map(l => ({ v: String(l.avg), l: `Ø ${l.avg} · ${l.label}`, cls: "lvl" })), true);
  if (!v) return;
  let n = 1;
  while (t.sel.includes(botId(Number(v), n))) n++;
  t.sel.push(botId(Number(v), n)); rerender();
}

async function drawAndStart(type: GameType, cfg: any, pids: string[], stats: boolean) {
  const order = drawOrder(pids);
  T().sel = order; T().draw = false;
  await choose('Ausgelost', html`<b>${pname(order[0])}</b> fängt an.${order.length > 2 ? html`<br>Reihenfolge: ${order.map(pname).join(' → ')}` : nothing}`,
    [{ v: 'go', l: 'Los geht’s', cls: 'pri' }]);
  startGame(type, cfg, order, undefined, stats);
}

/** Nach dem Spiel selbst bestimmen, wer anfängt (oder neu losen) */
async function chooseStarter(g: Game) {
  const v = await choose('Wer fängt an?', g.pids.length > 2 ? 'Die anderen folgen in der bisherigen Reihenfolge. Beim Auslosen wird die ganze Reihenfolge neu gelost.' : '',
    [...g.pids.map(p => ({ v: p, l: pname(p) })), { v: '\u0000draw', l: '🎲 Auslosen' }], true);
  if (v === null) return;
  if (v === '\u0000draw') return drawAndStart(g.type, g.cfg, g.pids, g.stats !== false);
  startGame(g.type, g.cfg, startWith(g.pids, v), undefined, g.stats !== false);
}

// ------------------------------------------------------------------ Ansichten
function setupView() {
  const t = T(), c = t.cfg[t.gt], mine = me();
  // Nach einem Wechsel der Anmeldung können ausgewählte (eigene) Spieler fehlen
  if (S.players.length && t.sel.some((p: string) => !isBot(p) && !player(p))) t.sel = t.sel.filter((p: string) => isBot(p) || player(p));
  const own = ownPlayers(), withOwn = own.some(p => t.sel.includes(p.id));
  const seg = (k: string, vals: [unknown, string][]) => html`<div class="seg sel">${vals.map(([v, l]) =>
    html`<button class=${c[k] === v ? 'on' : ''} @click=${() => { c[k] = v; rerender(); }}>${l}</button>`)}</div>`;
  const opts: Record<GameType, TemplateResult> = {
    x01: html`<div><label>Startpunkte</label>${seg('start', [[301, '301'], [501, '501'], [701, '701'], [1001, '1001'], [1501, '1501'], [2001, '2001']])}</div>
      <div><label>Legs zum Sieg</label>${seg('legs', [[1, '1'], [2, '2'], [3, '3'], [5, '5'], [7, '7'], [9, '9'], [11, '11'], [13, '13']])}</div>
      <div><label>Finish</label>${seg('dout', [[true, 'Double Out'], [false, 'Single Out']])}</div>
      <div><label>Nach 51 Darts ohne Check</label>${seg('bull51', [[false, 'Weiterspielen'], [true, 'Ausbullen']])}</div>`,
    cri: html`<div><label>Rundenlimit</label>${seg('rounds', [[10, '10'], [20, '20'], [99, 'ohne']])}</div>`,
    atc: html`<div><label>Zielfelder</label>${seg('v', [['S', 'Ganzes Segment'], ['E', 'Nur Single'], ['D', 'Nur Doppel'], ['T', 'Nur Triple']])}</div>
      <div><label>Treffer je Feld</label>${seg('hits', [1, 2, 3, 4, 5].map(n => [n, `${n}×`]))}${c.v === 'E' ? html`<p class="mut small">Doppel und Triple zählen nicht, beim Bull nur der äußere Ring.</p>` : nothing}</div>`,
    atw: html`<p class="mut small">Feste Regeln: 21 Runden mit je drei Darts, 1 bis 20 und dann Bull. Nur Treffer im Feld der Runde zählen: Single 1, Doppel 2, Triple 3, beim Bull 1 und Bullseye 2.</p>`,
    bob: html`<p class="mut small">Feste Regeln: D1 bis D20, dann Bull.</p>`,
    c121: html`<div><label>Versuche</label>${seg('attempts', [[10, '10'], [20, '20'], [30, '30'], [50, '50']])}</div>
      <div><label>Safehouse</label>${seg('safe', [[true, 'Ja'], [false, 'Nein']])}<p class="mut small">Mit Safehouse wird ein Check mit höchstens 3 Darts zur neuen Basis, auf die du bei einem Fehlversuch zurückfällst.</p></div>`,
    c170: html`<div><label>Versuche</label>${seg('attempts', [[10, '10'], [20, '20'], [30, '30'], [50, '50']])}</div>`,
    c80: html`<div><label>Zahlen</label>${seg('rounds', [[10, '10'], [20, '20']])}<p class="mut small">Für alle Spieler dieselben Zufallszahlen. Pro Aufnahme ein Versuch, Double Out. Die Zahl bleibt stehen, bis sie gecheckt ist. Eingegeben wird nur „Check“ (mit wie vielen Darts) oder „Kein Check“, die Versuche je Zahl landen in der Statistik.</p></div>`,
    wu: html`<div><label>Runden</label>${seg('rounds', [[10, '10'], [20, '20'], [30, '30']])}<p class="mut small">Der 1. Dart geht immer aufs Bull. Trifft er die 25 oder das Bull, gehen auch die anderen beiden auf die Mitte: 25 zählt 1, Bull 3 Punkte. Trifft er eine andere Zahl, geht der 2. Dart ins Triple und der 3. ins Doppel dieser Zahl: ein Treffer zählt 1 Punkt, beide zusammen 4. Trifft er kein Feld, bringt die Runde 0 Punkte.</p></div>`,
    hs: html`<div><label>Runden</label>${seg('rounds', [[10, '10'], [20, '20'], [30, '30'], [50, '50']])}</div>`,
  };
  const toggle = async (pid: string) => {
    const i = t.sel.indexOf(pid);
    if (i >= 0) { t.sel.splice(i, 1); return rerender(); }
    if (t.sel.length >= 4) return toast('Maximal 4 Spieler');
    t.sel.push(pid); rerender();
  };
  const mode = inputMode();
  return html`<div class="head"><h2>Training</h2><span class="mut small">${mine ? 'Angemeldet als ' + mine.name : 'Vereinsgerät'}</span></div>
    <div class="games">${(Object.keys(GN) as GameType[]).map(k => html`<button class="gc card ${t.gt === k ? 'on' : ''}" @click=${() => { t.gt = k; rerender(); }}><h3>${GN[k]}</h3><p>${GD[k]}</p></button>`)}</div>
    <div class="card" style="margin-top:12px"><div class="opt">${opts[t.gt as GameType]}
      ${t.gt !== 'cri' && t.gt !== 'c80' ? html`<div><label>Eingabe</label><div class="seg sel">
        <button class=${mode === 'visit' ? 'on' : ''} @click=${() => { setInputMode('visit'); rerender(); }}>Aufnahme gesamt${t.gt === 'x01' ? ' (z. B. 60)' : ''}</button>
        <button class=${mode === 'darts' ? 'on' : ''} @click=${() => { setInputMode('darts'); rerender(); }}>Jeder Dart einzeln${t.gt === 'x01' ? ' (z. B. T20)' : ''}</button></div>
        <p class="mut small">Gilt für dieses Gerät und lässt sich im Spiel umschalten.${t.gt === 'x01' ? ' Die Checkout-Quote wird nur bei Einzeldarts erfasst; bei Aufnahmen fragt die App nach einem Check nur noch, wie viele Darts es waren.' : ''}${t.gt === 'atc' ? ' Wie viele Darts du je Zahl brauchst, zeigt die Statistik nur bei Einzeldarts oder mit der Dart-Erkennung.' : ''}</p></div>` : nothing}
      <div><label>Dart-Erkennung am Board</label><div class="seg sel">
        <button class=${board.on ? '' : 'on'} @click=${() => { setBoard(false); rerender(); }}>Aus</button>
        <button class=${board.on ? 'on' : ''} @click=${() => { setBoard(true); rerender(); }}>🎯 OpenDarts</button></div>
        ${board.on ? board.link === 'ready' ? html`<p class="mut small">Board verbunden. Die Darts werden im Training automatisch eingetragen.</p>` : boardNote()
          : html`<p class="mut small">Nur für den Rechner am Board, auf dem OpenDarts läuft. Gilt für dieses Gerät, Turniere bleiben unverändert.</p>`}
        ${board.on ? boardOptions() : nothing}${recogCard()}</div>
      <div><label>Spieler (bis 4, Reihenfolge = Wurfreihenfolge)</label><div class="seg sel">
        ${active().map(p => { const i = t.sel.indexOf(p.id); return html`<button class=${i >= 0 ? 'on' : ''} @click=${() => toggle(p.id)}>${i >= 0 ? `${i + 1}. ` : ''}${p.name}${p.kind === 'gast' ? ' (Gast)' : ''}</button>`; })}
        <button @click=${async () => { const id = await addGuest(); if (id && t.sel.length < 4) t.sel.push(id); rerender(); }} class="addbtn" title="Gast ohne Konto mitspielen lassen">👤 + Gast</button>
        ${t.gt === 'x01' ? html`${t.sel.filter(isBot).map((b: string) => html`<button class="on botsel" title="Computer entfernen" @click=${() => toggle(b)}>🖥 ${t.sel.indexOf(b) + 1}. ${pname(b)} ✕</button>`)}
          <button class="addbtn bot" title="Computergegner mit wählbarer Stärke" @click=${addBot}>🖥 + Computer</button>` : nothing}</div></div>
      ${mine ? html`<div><label>Eigene Spieler (nicht im Verein, nur für dich sichtbar)</label><div class="seg sel">
        ${own.map(p => { const i = t.sel.indexOf(p.id); return html`<button class=${i >= 0 ? 'on' : ''} @click=${() => toggle(p.id)}>${i >= 0 ? `${i + 1}. ` : ''}${p.name}</button>`; })}
        <button @click=${async () => { const id = await addOwn(); if (id && t.sel.length < 4) t.sel.push(id); rerender(); }} class="addbtn" title="Mitspieler von außerhalb des Vereins dauerhaft anlegen">👤 + Eigener Spieler</button></div>
        ${withOwn ? html`<p class="mut small">Dieses Spiel steht nur unter Statistik → Eigene Spieler${mine.countPrivate ? '. Deine Werte zählen zusätzlich in deiner normalen Statistik.' : ' und zählt nicht in der normalen Statistik.'}</p>${countPrivateToggle()}` : nothing}</div>` : nothing}
      ${t.sel.length > 1 ? html`<div><label>Wer fängt an?</label><div class="seg sel">
        ${t.sel.map((p: string, i: number) => html`<button class=${!t.draw && i === 0 ? 'on' : ''} @click=${() => { t.sel = startWith(t.sel, p); t.draw = false; rerender(); }}>${pname(p)}</button>`)}
        <button class=${t.draw ? 'on' : ''} @click=${() => { t.draw = true; rerender(); }}>🎲 Auslosen</button></div>
        <p class="mut small">${t.draw ? `Beim Start wird ausgelost, wer anfängt${t.sel.length > 2 ? ', und die ganze Reihenfolge' : ''}.`
          : `Reihenfolge: ${t.sel.map(pname).join(' → ')}. Im nächsten Spiel fängt automatisch der Nächste an.`}</p></div>` : nothing}
      <div><label>Statistik</label><div class="seg sel">
        <button class=${t.stats ? 'on' : ''} @click=${() => { t.stats = true; rerender(); }}>Zählt für die Statistik</button>
        <button class=${t.stats ? '' : 'on'} @click=${() => { t.stats = false; rerender(); }}>Nur zum Spaß</button></div>
        ${t.stats ? nothing : html`<p class="mut small">Das Spiel wird nicht in die Statistik und die Durchschnitte übernommen, z. B. beim Spielen mit Freunden zu Hause.</p>`}</div>
      <div><button class="pri wide" ?disabled=${!t.sel.length} @click=${() => t.draw && t.sel.length > 1 ? drawAndStart(t.gt, t.cfg[t.gt], t.sel, t.stats) : startGame(t.gt, t.cfg[t.gt], t.sel, undefined, t.stats)}>Spiel starten</button></div></div></div>`;
}

const pStats = (g: Game, sum: Record<string, Summary>, p: string) => {
  const s: any = sum[p];
  if (g.type === 'x01') return `Ø ${fmt(s.darts ? (s.pts / s.darts) * 3 : NaN)} · ${s.darts} Darts`;
  if (g.type === 'cri') return `MPR ${fmt(s.rounds ? s.marks / s.rounds : NaN, 2)} · Runde ${s.rounds}`;
  if (g.type === 'c80') return `${s.n} von ${s.total} · ${s.visits} Versuche`;
  if (isCo(g)) return `${s.checks} von ${s.att} gecheckt${s.checks ? ' · Ø ' + fmt(s.cDarts / s.checks, 1) + ' Darts' : ''}`;
  if (g.type === 'atw') return `Ø ${fmt(s.rounds ? s.pts / s.rounds : NaN, 2)} pro Runde · ${s.darts} Darts`;
  if (g.type === 'wu') return `Ø ${fmt(s.rounds ? s.pts / s.rounds : NaN, 2)} pro Runde`;
  if (g.type === 'hs') return `Ø ${fmt(s.darts ? (s.pts / s.darts) * 3 : NaN)} · Runde ${s.rounds}/${(g.cfg as HsCfg).rounds}`;
  return `${s.hits} Treffer · ${s.darts} Darts`;
};

function dartsPad(g: Game, put: (d: Dart) => void = d => addDart(g, d)) {
  const t = T(), mod = t.mod as 1 | 2 | 3;
  const tap = (n: number) => { const m = n === 25 && mod === 3 ? 2 : mod; t.mod = 1; put(n === 0 ? 'M' : ['', 'S', 'D', 'T'][m] + n); };
  return html`<div class="mods">${[[1, 'Single'], [2, 'Double'], [3, 'Triple']].map(([m, l]) =>
      html`<button class=${mod === m ? 'on' : ''} @click=${() => { t.mod = mod === m ? 1 : m; rerender(); }}>${l}</button>`)}</div>
    <div class="dgrid">${Array.from({ length: 20 }, (_, i) => i + 1).map(n => html`<button @click=${() => tap(n)}>${n}</button>`)}
      <button @click=${() => tap(25)}>${mod >= 2 ? 'Bull' : '25'}</button><button class="miss" @click=${() => tap(0)}>Daneben</button></div>`;
}

function slots(darts: Dart[]) {
  return html`<div class="vis">${[0, 1, 2].map(i => html`<span class=${darts[i] ? 'in' : ''}>${darts[i] ? dartLabel(darts[i]) : ''}</span>`)}</div>`;
}

/** Around the World: Punkte der Aufnahme oder jeden Dart einzeln */
function atwInput(g: Game) {
  const s = atwState(g), cp = g.pids[s.turn], i = s.players[cp].rounds, n = AT[i], bull = n === 25, buf = g.buf ?? [];
  const btn = (m: 1 | 2 | 3, l: string) => html`<button @click=${() => addDart(g, ['', 'S', 'D', 'T'][m] + n)}>${l}<small>${points(m)}</small></button>`;
  return html`<div class="card"><div class="tgt wb"><div><div class="mut">${pname(cp)} wirft auf</div><div class="num">${bull ? 'Bull' : n}</div>
      <div class="mut">Runde ${i + 1} von ${AT.length}</div></div>${targetBoard(atwTarget(g))}</div>
    ${g.inputMode === 'darts' ? html`${slots(buf)}
      <div class="hits atw">${btn(1, bull ? 'Bull' : 'Single')}${btn(2, bull ? 'Bullseye' : 'Doppel')}${bull ? nothing : btn(3, 'Triple')}<button @click=${() => addDart(g, 'M')}>Daneben<small>0 Punkte</small></button></div>`
    : html`<div class="hits five">${Array.from({ length: bull ? 7 : 10 }, (_, k) => html`<button @click=${() => push(g, atwVisit(g, k))}>${k}</button>`)}</div>
      <p class="mut small" style="text-align:center">Punkte dieser Aufnahme: ${bull ? 'Bull 1, Bullseye 2' : 'Single 1, Doppel 2, Triple 3'}</p>`}</div>`;
}

const wuAim = (d: Dart) => (d === 'S25' ? 'aufs Bull' : `${d[0] === 'T' ? 'Triple' : 'Doppel'} ${d.slice(1)}`);

/** Warmup von Hand: wie oft 25 und Bull bzw. Triple und Doppel getroffen, die Punkte rechnet die App */
function wuCount(g: Game) {
  const t = T(), key = `${g.id}:${g.visits.length}`;
  if (t.wu?.key !== key) t.wu = { key, h: { s25: 0, bull: 0, t: 0, d: 0 } };
  const h = t.wu.h as WuHits;
  const set = (k: keyof WuHits, n: number) => {
    h[k] = n;
    // Unmögliches gar nicht erst zulassen: Mitte oder Triple/Doppel, zusammen höchstens drei Darts auf die Mitte
    if (n && (k === 's25' || k === 'bull')) { h.t = h.d = 0; const o = k === 'bull' ? 's25' : 'bull'; h[o] = Math.min(h[o], 3 - n); }
    else if (n) h.s25 = h.bull = 0;
    rerender();
  };
  const row = (k: keyof WuHits, l: string, max: number) => html`<b>${l}</b><div class="wun" role="group" aria-label=${l}>${Array.from({ length: max + 1 }, (_, n) =>
    html`<button class=${h[k] === n ? 'on' : ''} aria-pressed=${h[k] === n} @click=${() => set(k, n)}>${n}</button>`)}</div>`;
  return html`<div class="wuc"><p class="mut small">1. Dart in der Mitte: Treffer aller drei Darts</p>${row('s25', '25', 3)}${row('bull', 'Bull', 3)}
      <p class="mut small">1. Dart auf einer anderen Zahl</p>${row('t', 'Triple', 1)}${row('d', 'Doppel', 1)}</div>
    <button class="pri wide" @click=${() => push(g, wuVisit(g, { ...h }))}>Runde eintragen · ${points(wuPoints(h))}</button>`;
}

/** Warmup: Treffer der Runde oder Dart für Dart, das Ziel ergibt sich aus dem 1. Dart */
function wuInput(g: Game) {
  const s = wuState(g), cp = g.pids[s.turn], buf = g.buf ?? [], target = wuTarget(buf) ?? 'S25', bull = target === 'S25';
  const btn = (d: Dart, l: string, sub: string) => html`<button @click=${() => addDart(g, d)}>${l}<small>${sub}</small></button>`;
  const mid = html`${btn('S25', '25', points(1))}${btn('D25', 'Bull', points(3))}`;
  return html`<div class="card"><div class="tgt wb"><div><div class="mut">${pname(cp)} wirft${g.inputMode === 'darts' ? ` Dart ${buf.length + 1} auf` : ' zuerst auf'}</div>
      <div class="num">${bull ? 'Bull' : dartLabel(target)}</div><div class="mut">Runde ${s.players[cp].rounds + 1} von ${(g.cfg as WuCfg).rounds}</div></div>${targetBoard(target)}</div>
    ${g.inputMode !== 'darts' ? wuCount(g)
    : html`${slots(buf)}${buf.length ? html`<div class="hits atw">${bull ? mid : btn(target, 'Treffer', wuAim(target))}${btn('M', 'Daneben', 'kein Punkt')}</div>`
      : html`<div class="hits atw">${mid}</div><p class="mut small" style="text-align:center">Oder welche Zahl hat der 1. Dart getroffen?</p>
        <div class="dgrid wu">${Array.from({ length: 20 }, (_, i) => i + 1).map(n => html`<button @click=${() => addDart(g, 'S' + n)}>${n}</button>`)}
          <button class="miss" @click=${() => addDart(g, 'M')}>Kein Feld getroffen</button></div>`}`}</div>`;
}

function hsInput(g: Game) {
  const t = T(), cp = currentPlayer(g), s = hsState(g), R = (g.cfg as HsCfg).rounds;
  const head = html`<div class="mut small">${pname(cp)} wirft · Runde ${s.round} von ${R}</div>`;
  if (g.inputMode === 'darts') {
    const buf = g.buf ?? [], sum = buf.reduce((a, d) => a + dartValue(d), 0);
    return html`<div class="card inp">${head}${slots(buf)}<div class="adsum">${buf.length ? `Aufnahme ${sum}` : 'Ersten Dart antippen'}</div>${dartsPad(g)}</div>`;
  }
  const enter = (n: number) => { try { t.inp = ''; push(g, hsVisit(g, n)); } catch (e) { toast((e as Error).message); } };
  const key = (v: string) => {
    if (v === 'b') t.inp = t.inp.slice(0, -1);
    else if (v === 'ok') return enter(Number(t.inp || 0));
    else if (t.inp.length < 3) t.inp = (t.inp + v).replace(/^0+(?=\d)/, '');
    rerender();
  };
  U.keyHandler = key;
  return html`<div class="card inp">${head}
    <div class="disp">${t.inp || html`<span class="mut">0</span>`}</div>
    <div class="quick">${[26, 41, 45, 60, 81, 85, 100, 121, 140, 180].map(n => html`<button @click=${() => enter(n)}>${n}</button>`)}</div>
    <div class="kp">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => html`<button @click=${() => key(String(n))}>${n}</button>`)}
      <button aria-label="Löschen" @click=${() => key('b')}>⌫</button><button @click=${() => key('0')}>0</button><button class="ok" @click=${() => key('ok')}>OK</button></div>
    <p class="mut small">Tastatur geht auch: Zahl tippen, Enter. Leeres OK zählt als 0 Punkte.</p></div>`;
}

function x01Input(g: Game) {
  const t = T(), cp = currentPlayer(g), mode = g.inputMode;
  if (isBot(cp)) {
    const buf = g.buf ?? [], e = x01EvalDarts(g, buf);
    return html`<div class="card inp botturn"><div class="mut small">${pname(cp)} wirft …</div>${slots(buf)}
      <div class="adsum">${buf.length ? `Aufnahme ${e.sum} · Rest ${e.rest}` : 'Zielt …'}</div>
      <p class="mut small">Mit „Rückgängig“ nimmst du deine letzte Aufnahme samt Computerwurf zurück.</p></div>`;
  }
  if (mode === 'darts') {
    const buf = g.buf ?? [], e = x01EvalDarts(g, buf);
    return html`<div class="card inp"><div class="mut small">${pname(cp)} wirft · Dart ${Math.min(3, buf.length + 1)} von 3</div>
      ${slots(buf)}<div class="adsum">${buf.length ? `Aufnahme ${e.sum} · Rest ${e.rest}` : 'Ersten Dart antippen'}</div>${dartsPad(g)}</div>`;
  }
  const rest = x01Cur(g).rest, canCheck = x01CheckTotal(g, rest).kind === 'finish';
  const key = (v: string) => {
    if (v === 'b') t.inp = t.inp.slice(0, -1);
    else if (v === 'ok') {
      // Rest-Modus: eingegeben wird, was danach noch steht (120 übrig, 80 geworfen → 40 eingeben)
      if (t.restMode) {
        if (t.inp === '') return toast('Bitte den Rest eingeben');
        const left = Number(t.inp);
        if (left > rest) return toast(`Der Rest kann nicht größer als ${rest} sein`);
        return x01Total(g, rest - left);
      }
      return x01Total(g, Number(t.inp || 0));
    }
    else if (t.inp.length < 3) t.inp = (t.inp + v).replace(/^0+(?=\d)/, '');
    rerender();
  };
  U.keyHandler = key;
  // Rest ist in einer Aufnahme checkbar → ein Tipp auf "Check" trägt genau den Rest ein, danach nur noch die Rückfragen
  return html`<div class="card inp"><div class="inphead"><span class="mut small">${pname(cp)} wirft · ${t.restMode ? `Rest nach der Aufnahme (steht auf ${rest})` : 'Punkte dieser Aufnahme'}</span>
      <span class="seg mini"><button class=${t.restMode ? '' : 'on'} @click=${() => { t.restMode = false; t.inp = ''; rerender(); }}>Punkte</button><button class=${t.restMode ? 'on' : ''} @click=${() => { t.restMode = true; t.inp = ''; rerender(); }}>Rest</button></span></div>
    <div class="disprow ${canCheck ? 'has' : ''}">${canCheck ? html`<button class="checkbtn" @click=${() => { t.inp = ''; x01Total(g, rest); }}>✓ Check ${rest}</button>` : nothing}
      <div class="disp ${t.restMode ? 'restm' : ''}">${t.inp || html`<span class="mut">${t.restMode ? 'Rest' : '0'}</span>`}</div></div>
    <div class="quick">${[26, 41, 45, 60, 81, 85, 100, 121, 140, 180].map(n => html`<button @click=${() => x01Total(g, n)}>${n}</button>`)}</div>
    <div class="kp">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => html`<button @click=${() => key(String(n))}>${n}</button>`)}
      <button aria-label="Löschen" @click=${() => key('b')}>⌫</button><button @click=${() => key('0')}>0</button><button class="ok" @click=${() => key('ok')}>OK</button></div>
    <p class="mut small">Tastatur geht auch: Zahl tippen, Enter. Leeres OK zählt als 0 Punkte. Mit „Rest“ gibst du statt der Punkte ein, was danach noch übrig ist.</p></div>`;
}

/** Check80: keine Punkte, nur „Check“ (mit 1–3 Darts) oder „Kein Check“ */
function c80Input(g: Game) {
  const s = c80State(g), pid = g.pids[s.turn], P = s.players[pid], target = P.target!;
  const min = checkoutRoute(target)?.length ?? 3;
  const go = (d: 0 | 1 | 2 | 3) => push(g, c80Visit(g, d));
  U.keyHandler = (v: string) => { if (v === '0') go(0); else if ('123'.includes(v) && Number(v) >= min) go(Number(v) as 1 | 2 | 3); };
  return html`<div class="card inp"><div class="mut small">${pname(pid)} wirft auf <b>${target}</b> · ${P.tries + 1}. Versuch bei dieser Zahl</div>
    <div class="c80btn">${([1, 2, 3] as const).map(d => html`<button class="checkbtn" ?disabled=${d < min} @click=${() => go(d)}>✓ Check<br><small>mit ${d} ${d === 1 ? 'Dart' : 'Darts'}</small></button>`)}</div>
    <button class="miss wide c80miss" @click=${() => go(0)}>✗ Kein Check</button>
    <p class="mut small">Tastatur: 1–3 = Check mit so vielen Darts, 0 = kein Check.</p></div>`;
}

/** Die letzten Aufnahmen eines Spielers im laufenden Leg, neueste zuerst (überworfen = durchgestrichen) */
function lastScores(g: Game, pid: string, leg?: number, n = 5) {
  const vs = g.visits.filter(v => v.playerId === pid && (leg === undefined || v.leg === leg)).slice(-n).reverse();
  if (!vs.length) return html`<div class="last"><span class="mut">noch keine Aufnahme</span></div>`;
  return html`<div class="last ${n > 5 ? 'l10' : ''}">${vs.map((v, i) => html`<span class=${`${i ? '' : 'new'}${v.bust ? ' bust' : ''}${v.score >= 100 ? ' hi' : ''}`} title=${v.bust ? 'überworfen' : ''}>${v.bust ? 'Bust' : v.finish && !v.dartsThrown ? 'Bull' : v.score}</span>`)}</div>`;
}

/** Liste aller Aufnahmen, neueste zuerst; eine antippen und ändern */
function editList(g: Game) {
  const t = T(), count: Record<string, number> = {};
  const rows = g.visits.map((v, i) => ({ v, i, n: (count[v.playerId + ':' + (g.type === 'x01' ? v.leg : '')] = (count[v.playerId + ':' + (g.type === 'x01' ? v.leg : '')] ?? 0) + 1) }));
  const legs = g.type === 'x01' && g.visits.some(v => v.leg > 0);
  const val = (v: Visit) => (v.bust ? 'Bust' : g.type === 'c80' ? (v.finish ? '✓ Check' : 'Kein Check') : g.type === 'cri' ? `${v.score} ${v.score === 1 ? 'Mark' : 'Marks'}`
    : g.type === 'atc' || g.type === 'bob' ? `${v.score} Treffer` : g.type === 'atw' || g.type === 'wu' ? points(v.score) : String(v.score));
  return html`<div class="card vlist"><div class="inphead"><b>Welche Aufnahme ist falsch?</b><button class="pri" @click=${() => { t.edit = null; t.inp = ''; rerender(); }}>Fertig</button></div>
    <div class="vrows">${rows.filter(r => canCorrect(r.v)).reverse().map(({ v, i, n }) => html`<button @click=${() => openEdit(g, i)}>
      <span class="vn"><b>${pname(v.playerId)}</b><small>${legs ? `Leg ${v.leg + 1} · ` : ''}${n}. Aufnahme</small></span>
      <span class="ds">${v.darts?.length ? v.darts.map(d => dartLabel(d)).join(' · ') : ''}</span><b class="sc ${v.bust ? 'bust' : ''}">${val(v)}${v.finish && g.type !== 'c80' ? ' ✓' : ''}</b><span aria-hidden="true">✎</span></button>`)}</div>
    <p class="mut small">Spätere Aufnahmen bleiben stehen, der Spielstand wird neu berechnet.</p></div>`;
}

function openEdit(g: Game, i: number) {
  const t = T(), v = g.visits[i], reads = g.reads?.[i], before = gameBefore(g, i);
  const e: Edit = { game: g.id, i, g: before, fix: null };
  before.inputMode = 'visit';
  if (reads || v.darts) {
    before.inputMode = 'darts';
    e.turn = newTurn();
    reopen(e.turn, reads ?? v.darts!.map(d => ({ d })), v.darts?.length ?? 0);
  }
  t.edit = e; t.inp = ''; t.mod = 1; rerender();
}

/** Aufnahme mit Einzeldarts: den falschen Dart antippen und ersetzen, wie am Board */
function editDarts(e: Edit, raw: boolean) {
  const t = T(), g = e.g!, E = e.turn!.entries, n = E.length, fix = e.fix, hits = (g.type === 'atc' || g.type === 'bob') && !raw;
  const shown = hits ? hitDarts(g, E.map(x => x.d)) : E.map(x => x.d);
  const put = (d: Dart) => { setEntry(e.turn!, fix!, d); e.fix = null; t.mod = 1; rerender(); };
  const done = () => push(g, hits ? hitVisit(g, shown) : boardVisit(g, shown));
  return html`<div class="card inp"><div class="mut small">Falschen Dart antippen und neu eingeben</div>
    <div class="vis bvis ${typeof fix === 'number' ? 'edit' : ''}">${[0, 1, 2].map(i => html`<button class="${E[i] ? 'in' : ''} ${fix === i ? 'fix' : ''}" ?disabled=${i > n}
      title=${E[i] ? 'Dart korrigieren' : 'Fehlenden Dart eintragen'} @click=${() => { e.fix = fix === i ? null : i; t.mod = 1; rerender(); }}>${E[i] ? dartLabel(shown[i]) : i === n ? '+' : ''}</button>`)}</div>
    ${typeof fix !== 'number' ? html`<button class="pri wide" @click=${done}>Aufnahme übernehmen</button>`
      : hits ? html`<div class="hits two"><button class="pri" @click=${() => put('S1')}>Treffer</button><button @click=${() => put('M')}>Daneben</button></div>` : dartsPad(g, put)}</div>`;
}

function editView(g: Game, e: Edit) {
  const t = T(), back = () => { t.edit = { game: g.id, i: null } satisfies Edit; t.inp = ''; rerender(); };
  U.keyHandler = null;
  if (e.i === null || !e.g) return html`<div class="gbar"><h2>Korrigieren</h2></div>${editList(g)}`;
  const v = g.visits[e.i], raw = !!g.reads?.[e.i];
  if (e.turn) { const d = e.turn.entries.map(x => x.d); e.g.buf = g.type === 'atc' || g.type === 'bob' ? shownDarts(e.g, raw ? e.turn : { ...e.turn, entries: hitDarts(e.g, d).map(x => ({ d: x })) }) : d; }
  const was = v.darts?.length ? v.darts.map(d => dartLabel(d)).join(' · ') : v.bust ? 'überworfen' : g.type === 'c80' ? (v.finish ? 'Check' : 'kein Check') : g.type === 'atc' || g.type === 'bob' ? `${v.score} Treffer` : points(v.score);
  return html`<div class="gbar"><h2>Korrigieren: ${pname(v.playerId)}</h2><div class="rs"><button @click=${back}>← Andere Aufnahme</button><button @click=${() => { t.edit = null; t.inp = ''; rerender(); }}>Abbrechen</button></div></div>
    <p class="vwas">Bisher eingetragen: <b>${was}</b> <span class="mut small">Angezeigt wird der Stand vor dieser Aufnahme.</span></p>
    ${gameView(e.g, e.turn ? editDarts(e, raw) : undefined)}`;
}

function gameView(g: Game, editInp?: TemplateResult): TemplateResult {
  const t = T(), edit = !RO && editing(g);
  if (!RO && !edit && t.edit) {
    const e = t.edit as Edit;
    if (e.game === g.id && g.visits.length > (e.i ?? 0)) return editView(g, e);
    t.edit = null;
  }
  const cp = currentPlayer(g), sum = summarize(g);
  if (!RO && !edit) scheduleBot(g);
  if (!RO) U.keyHandler = null;
  const switchMode = () => { g.inputMode = g.inputMode === 'darts' ? 'visit' : 'darts'; g.buf = []; t.inp = ''; setInputMode(g.inputMode); persist(g); };
  const tour = g.tournament && S.tournaments.find(x => x.id === g.tournament!.id);
  const bar = html`${tour ? html`<div class="lg">${tour.name} · Turnierspiel</div>` : nothing}
    <div class="gbar"><h2>${GN[g.type]}${g.type === 'x01' ? ` ${(g.cfg as X01Cfg).start} ${(g.cfg as X01Cfg).dout ? 'DO' : 'SO'} · Leg ${x01State(g).leg + 1}` : ''}${g.type === 'atc' ? ' · ' + { S: 'Segment', E: 'Nur Single', D: 'Doppel', T: 'Triple' }[(g.cfg as AtcCfg).v] : ''}${hitNeed(g) > 1 ? ` · ${hitNeed(g)}×` : ''}${g.type === 'hs' || g.type === 'wu' ? ` · ${(g.cfg as HsCfg | WuCfg).rounds} Runden` : ''}${g.type === 'c80' ? ` · ${(g.cfg as C80Cfg).targets.length} Zahlen` : ''}${isCo(g) ? ` · ${(g.cfg as CoCfg).attempts} Versuche${g.type === 'c121' && (g.cfg as CoCfg).safe ? ' · Safehouse' : ''}` : ''}</h2>
    ${RO ? nothing : html`<div class="rs">${g.type !== 'cri' && g.type !== 'c80' && !boardActive(g) ? html`<button title="Eingabeart wechseln" @click=${switchMode}>${g.inputMode === 'darts' ? 'Einzeldarts ⇄' : 'Aufnahme ⇄'}</button>` : nothing}
      ${g.visits.length === 0 && g.pids.length > 1 ? html`<button title="Wer anfängt, solange noch nicht geworfen wurde" @click=${() => swapStarter(g)}>⇄ Anwurf tauschen</button>` : nothing}
      ${g.visits.some(canCorrect) ? html`<button title="Eine frühere Aufnahme ändern" @click=${() => { t.edit = { game: g.id, i: null } satisfies Edit; t.inp = ''; t.fix = null; rerender(); }}>✎ Korrigieren</button>` : nothing}
      <button @click=${() => undo(g)}>↶ Rückgängig</button><button class="dang" @click=${() => abort(g)}>Beenden</button></div>`}</div>`;
  let sb: TemplateResult, inp: TemplateResult;
  if (g.type === 'x01') {
    const s = x01State(g), c = g.cfg as X01Cfg, la = x01LegAvgs(g);
    const buf = liveDarts(g), live = buf.length ? x01EvalDarts(g, buf) : null;
    sb = html`<div class="sb">${g.pids.map((p, i) => {
      const x = s.players[p], isCur = i === s.turn, rest = isCur && live && live.state !== 'bust' ? live.rest : x.rest;
      const left = isCur ? 3 - buf.length : 3, r0 = c.dout ? checkoutRoute(rest) : null, ro = r0 && r0.length <= left ? r0 : null;
      return html`<div class="pc ${isCur ? 'cur' : ''}"><div class="nm"><span>${pname(p)}</span>${c.legs > 1 ? html`<span class="legsn" title="gewonnene Legs (${c.legs} zum Sieg)"><small>Legs</small><b>${x.legs}</b></span>` : nothing}</div>
        <div class="big">${rest}</div><div class="co">${ro ? ro.join(' · ') : ''}</div>
        <div class="avgs"><span><small>Ø Leg</small><b>${fmt(la[p][s.leg] ?? NaN)}</b></span><span><small>Ø Spiel</small><b>${fmt((sum[p] as X01Summary).darts ? ((sum[p] as X01Summary).pts / (sum[p] as X01Summary).darts) * 3 : NaN)}</b></span></div>
        <div class="cnt"><span><small>100+</small><b>${(sum[p] as X01Summary).n100}</b></span><span><small>140+</small><b>${(sum[p] as X01Summary).n140}</b></span><span><small>180</small><b>${(sum[p] as X01Summary).n180}</b></span></div>
        ${lastScores(g, p, s.leg)}
        <div class="st">${(sum[p] as X01Summary).darts} Darts</div></div>`;
    })}</div>`;
    inp = RO ? (nothing as any) : x01Input(g);
  } else if (isCo(g)) {
    const s = coState(g), buf = liveDarts(g), live = buf.length ? x01EvalDarts(g, buf) : null;
    sb = html`<div class="sb">${g.pids.map((p, i) => {
      const x = s.players[p], isCur = i === s.turn, rest = isCur && live && live.state !== 'bust' ? live.rest : x.rest;
      const left = isCur ? 3 * (3 - x.vis) - buf.length : 9 - 3 * x.vis, r0 = checkoutRoute(rest), ro = r0 && r0.length <= left ? r0 : null;
      const fin = x.att >= (g.cfg as CoCfg).attempts;
      return html`<div class="pc ${isCur ? 'cur' : ''} ${fin ? 'out' : ''}"><div class="nm"><span>${pname(p)}</span><span>Ziel ${x.target}${g.type === 'c121' && x.base > 121 ? ' · Basis ' + x.base : ''}</span></div>
        <div class="big">${fin ? '✓' : rest}</div><div class="co">${fin ? 'fertig' : ro ? ro.join(' · ') : ''}</div>
        <div class="st">${fin ? '' : `Versuch ${x.att + 1}/${(g.cfg as CoCfg).attempts} · Aufnahme ${x.vis + 1}/3 · `}${pStats(g, sum, p)}</div></div>`;
    })}</div>`;
    inp = RO ? (nothing as any) : x01Input(g);
  } else if (g.type === 'c80') {
    const s = c80State(g), N = (g.cfg as C80Cfg).targets.length;
    sb = html`<div class="sb">${g.pids.map((p, i) => {
      const x = s.players[p], isCur = i === s.turn && !s.over, rest = x.target, ro = rest ? checkoutRoute(rest) : null;
      return html`<div class="pc ${isCur ? 'cur' : ''} ${x.done ? 'out' : ''}"><div class="nm"><span>${pname(p)}</span><span>${x.idx}/${N} gecheckt</span></div>
        <div class="big">${x.done ? '✓' : rest}</div><div class="co">${x.done ? 'alle geschafft' : ro ? ro.join(' · ') : ''}</div>
        ${x.done ? nothing : html`<div class="cnt"><span><small>Versuch bei ${rest}</small><b>${x.tries + 1}</b></span><span><small>Zahl</small><b>${x.idx + 1}/${N}</b></span><span><small>Versuche gesamt</small><b>${x.visits}</b></span></div>`}
        <div class="c80ov" aria-label="Übersicht der Zahlen">${(g.cfg as C80Cfg).targets.map((n, k) => {
          const d = x.per[k], cur = k === x.idx && !x.done;
          return html`<span class=${d ? 'ok' : cur ? 'now' : ''} title=${d ? `${n} nach ${d[1]} ${d[1] === 1 ? 'Versuch' : 'Versuchen'} gecheckt` : cur ? `${n}: ${x.tries + 1}. Versuch` : `${n}: noch offen`}>
            <b>${n}</b><small>${d ? `✓ ${d[1]}×` : cur ? `${x.tries + 1}. V.` : ''}</small></span>`;
        })}</div></div>`;
    })}</div>`;
    inp = RO ? (nothing as any) : c80Input(g);
  } else if (g.type === 'hs') {
    const s = hsState(g), lead = Math.max(...g.pids.map(p => s.players[p].pts));
    sb = html`<div class="sb">${g.pids.map((p, i) => {
      const x = s.players[p];
      return html`<div class="pc ${i === s.turn ? 'cur' : ''}"><div class="nm"><span>${pname(p)}</span><span>${x.pts === lead && x.pts > 0 ? '▲ vorn' : ''}</span></div>
        <div class="big">${x.pts}</div><div class="co">${x.rounds}/${(g.cfg as HsCfg).rounds} Runden</div>
        ${lastScores(g, p, undefined, 10)}
        <div class="st">${pStats(g, sum, p)}</div></div>`;
    })}</div>`;
    inp = RO ? (nothing as any) : hsInput(g);
  } else if (g.type === 'atw' || g.type === 'wu') {
    const wu = g.type === 'wu', s = wu ? wuState(g) : atwState(g), N = wu ? (g.cfg as WuCfg).rounds : AT.length, lead = Math.max(...g.pids.map(p => s.players[p].pts));
    sb = html`<div class="sb">${g.pids.map((p, i) => {
      const x = s.players[p], fin = x.rounds >= N;
      return html`<div class="pc ${i === s.turn ? 'cur' : ''} ${fin ? 'out' : ''}"><div class="nm"><span>${pname(p)}</span><span>${x.pts === lead && x.pts > 0 ? '▲ vorn' : ''}</span></div>
        <div class="big">${x.pts}</div><div class="co">${fin ? 'fertig' : `${wu ? '' : `Ziel ${dartLabel('S' + AT[x.rounds]).replace('25', 'Bull')} · `}Runde ${x.rounds + 1}/${N}`}</div>
        ${lastScores(g, p)}
        <div class="st">${pStats(g, sum, p)}</div></div>`;
    })}</div>`;
    inp = RO ? (nothing as any) : wu ? wuInput(g) : atwInput(g);
  } else if (g.type === 'cri') {
    const s = criState(g), buf = g.buf ?? [];
    const mk = (n: number) => ['', '/', 'X', '⊗'][n];
    sb = html`<div class="card"><table class="crt"><thead><tr><th></th>${g.pids.map((p, i) => html`<th style=${i === s.turn ? 'color:var(--g)' : ''}>${pname(p)}</th>`)}</tr></thead>
      <tbody>${CT.map(n => html`<tr><td>${n === 25 ? 'Bull' : n}</td>${g.pids.map(p => html`<td class=${s.players[p].m[n] >= 3 ? 'cl' : ''}>${mk(s.players[p].m[n])}</td>`)}</tr>`)}
      <tr class="pts"><td>Pkt</td>${g.pids.map(p => html`<td>${s.players[p].pts}</td>`)}</tr></tbody></table>
      <p class="mut small">${g.pids.map(p => pname(p) + ': ' + pStats(g, sum, p)).join(' · ')} · Limit ${(g.cfg as CriCfg).rounds === 99 ? 'ohne' : (g.cfg as CriCfg).rounds + ' Runden'}</p></div>`;
    const commit = () => { const d = [...buf]; while (d.length < 3) d.push('M'); push(g, criVisit(g, d)); };
    inp = RO ? (nothing as any) : html`<div class="card"><div class="mut small">${pname(cp)} wirft · Dart ${Math.min(3, buf.length + 1)} von 3</div>${slots(buf)}
      <div class="cgrid">${CT.map(n => html`<b>${n === 25 ? 'Bull' : n}</b>${[1, 2, 3].map(m => n === 25 && m === 3 ? html`<span></span>`
        : html`<button ?disabled=${buf.length >= 3} @click=${() => addDart(g, ['', 'S', 'D', 'T'][m] + n)}>${['', 'Single', 'Double', 'Triple'][m]}</button>`)}`)}</div>
      <div class="rs" style="margin-top:10px"><button ?disabled=${buf.length >= 3} @click=${() => addDart(g, 'M')}>Daneben</button><button class="pri" style="flex:1" @click=${commit}>Aufnahme fertig</button></div></div>`;
  } else {
    const s = hitState(g), P = s.players[cp], tl = (i: number) => dartLabel(hitTargetDart(g, i)), buf = g.buf ?? [];
    const around = g.type === 'atc', only = singleOnly(g), need = hitNeed(g), now = around ? atcAt(g, bufHits(g)) : null, curI = now ? now.i : P.i;
    const dots = (got: number) => html`<span class="hdots" role="img" aria-label=${`${got} von ${need} Treffern`}>${Array.from({ length: need }, (_, k) => html`<i class=${k < got ? 'on' : ''}></i>`)}</span>`;
    sb = html`<div class="sb">${g.pids.map((p, i) => {
      const x = s.players[p], fin = x.done || x.out, live = i === s.turn ? now : null, at = live?.i ?? x.i;
      // Bob's 27: der Punktestand ist die Hauptsache, das Ziel steht darunter
      if (g.type === 'bob') return html`<div class="pc bob ${i === s.turn ? 'cur' : ''} ${fin ? 'out' : ''}"><div class="nm"><span>${pname(p)}</span><span>Punkte</span></div>
        <div class="big">${x.out ? 'raus' : x.score}</div><div class="co">${x.out ? '' : fin ? 'fertig' : `Ziel ${tl(x.i)} · Runde ${x.i + 1}/${AT.length}`}</div><div class="st">${pStats(g, sum, p)}</div></div>`;
      return html`<div class="pc ${i === s.turn ? 'cur' : ''} ${fin ? 'out' : ''}"><div class="nm"><span>${pname(p)}</span><span>${(live?.done ? 21 : at) + '/21'}</span></div>
        <div class="big">${fin ? '✓' : tl(at)}</div>${need > 1 && !fin ? dots(live ? live.got : x.hits % need) : nothing}<div class="st">${pStats(g, sum, p)}</div></div>`;
    })}</div>`;
    const val = AT[P.i] === 25 ? 50 : AT[P.i] * 2;
    inp = RO ? (nothing as any) : html`<div class="card"><div class="tgt wb"><div><div class="mut">${pname(cp)} wirft auf</div><div class="num">${tl(curI)}</div>
      ${now && need > 1 ? html`${dots(now.got)}<div class="mut">${now.got} von ${need} Treffern</div>` : nothing}
      ${g.type === 'bob' ? html`<div class="mut">Treffer bringt ${val} Punkte, keiner kostet ${val}</div>` : nothing}</div>${targetBoard(hitTargetDart(g, curI), only)}</div>
      ${g.inputMode === 'darts' ? html`${slots(buf.map(d => (d === 'M' ? 'M' : d)))}
        <div class="hits two"><button class="pri" @click=${() => addDart(g, hitTargetDart(g, curI))}>Treffer</button><button @click=${() => addDart(g, 'M')}>Daneben</button></div>
        <p class="mut small" style="text-align:center">Jeden Dart einzeln eintragen</p>`
      : html`<div class="hits">${[0, 1, 2, 3].map(n => html`<button @click=${() => push(g, hitVisit(g, n))}>${n}</button>`)}</div>
        <p class="mut small" style="text-align:center">Treffer in dieser Aufnahme${need > 1 ? ` (nach ${need} Treffern geht es ein Feld weiter)` : around ? ' (jeder Treffer rückt ein Feld weiter)' : ''}</p>`}</div>`;
  }
  if (edit) return html`<div class="gm vedit ${g.type === 'x01' && g.pids.length === 2 ? 'duo' : ''}">${sb}${editInp ?? inp}</div>`;
  // Board verbunden: gleiche Eingabe für alle Spielarten; sonst normale Eingabe mit Hinweis
  if (!RO && !g.tournament && board.on) {
    if (boardActive(g)) {
      if (!isBot(cp)) { U.keyHandler = null; inp = boardInput(g); }
      inp = html`<div class="binp">${inp}${boardView(g)}</div>`;
    } else if (!isBot(cp)) inp = html`<div class="binp">${boardNote()}${inp}</div>`;
  }
  if (!RO && t.align && boardActive(g)) return html`${bar}${alignView(t.align)}`;   // Würfe zählen im Hintergrund weiter
  // 1 gegen 1 bei X01: großes Scoreboard (Tablet quer, Bildschirmspiegelung)
  return html`${bar}<div class="gm ${g.type === 'x01' && g.pids.length === 2 ? 'duo' : ''}">${sb}${inp}</div>`;
}

/** Vor dem ersten Wurf: Anwurf tauschen (2 Spieler) bzw. wählen, wer anfängt (3–4 Spieler) */
async function swapStarter(g: Game) {
  if (g.visits.length) return;
  let pids: string[];
  if (g.pids.length === 2) pids = [g.pids[1], g.pids[0]];
  else {
    const v = await choose('Wer fängt an?', '', g.pids.map(p => ({ v: p, l: pname(p) })), true);
    if (!v) return;
    pids = startWith(g.pids, v);
  }
  // Turnierspiel: die Zuordnung Spieler → Turnierplatz muss mitwandern
  if (g.tournament?.slots && g.pids.length === 2) g.tournament.slots = [g.tournament.slots[1], g.tournament.slots[0]];
  g.pids = pids; g.buf = []; T().inp = '';
  persist(g);
  toast(`${pname(pids[0])} wirft an`);
}

async function abort(g: Game) {
  const v = await choose('Spiel beenden?', 'Bisherige Würfe in die Statistik übernehmen oder verwerfen?', [
    { v: 's', l: 'Speichern und beenden', cls: 'pri' }, { v: 'd', l: 'Verwerfen', cls: 'dang' }, { v: 'x', l: 'Weiterspielen' }]);
  if (!v || v === 'x') return;
  if (v === 's' && g.visits.length) finishGame(g, false);
  setCur(null);
}

function resultView() {
  const { g, win } = U.result as { g: Game; win: string | null };
  return html`<div class="head"><h2>${win ? pname(win) + ' gewinnt' : 'Spiel beendet'}</h2><span class="mut">${GN[g.type]} · ${g.stats === false ? 'nur zum Spaß, nicht in der Statistik' : g.pids.some(p => player(p)?.owner) ? 'gespeichert unter Statistik → Eigene Spieler' : 'in der Statistik gespeichert'}</span></div>
    ${gameTable(g, win, pname)}
    ${g.type === 'x01' ? x01Report(g, p => pname(p), Math.max(1, Math.round((Date.now() - Date.parse(g.startedAt)) / 60000))) : nothing}
    ${g.type === 'c80' ? c80Tries(g, pname) : g.type === 'atc' ? atcTries(g, pname) : nothing}
    ${recogLine(g)}
    <div class="rs" style="margin-top:14px">
      ${g.tournament ? html`<button class="pri" @click=${() => { U.result = null; U.tv = g.tournament!.id; if (location.hash.slice(1) === 'turniere') rerender(); else location.hash = 'turniere'; }}>Zurück zum Turnier</button>`
        : html`<button class="pri" @click=${() => startGame(g.type, g.cfg, nextOrder(g.pids), undefined, g.stats !== false)}>Nochmal${g.pids.length > 1 ? ` · ${pname(nextOrder(g.pids)[0])} fängt an` : ''}</button>
          ${g.pids.length > 1 ? html`<button @click=${() => chooseStarter(g)}>Nochmal, Anwurf wählen</button>` : nothing}`}
      <button @click=${() => { U.result = null; rerender(); }}>Anderes Spiel</button>
      ${g.stats === false ? nothing : html`<button @click=${() => { U.result = null; U.st = { per: 90, ...(U.st ?? {}), t: g.type, p: g.pids.includes(S.who?.player ?? '') ? S.who!.player : g.pids[0] }; location.hash = 'statistik'; }}>Zur Statistik</button>`}</div>
    ${gameHeat(g, pname)}
`;
}

export function trainingView() {
  if (S.cur) return gameView(S.cur);
  U.keyHandler = null;
  if (U.result) return resultView();
  return setupView();
}

/** Tastatur: Ziffern und Enter für die Summeneingabe, bei Einzeldarts nichts */
addEventListener('keydown', e => {
  const h = location.hash.slice(1);
  if (!(h === 'training' || (h === 'turniere' && S.cur?.tournament)) || !S.cur || document.querySelector('#dlg .ov')) return;
  if ((e.target as HTMLElement).tagName === 'INPUT') return;
  const k = U.keyHandler as ((v: string) => void) | null;
  if (!k) return;
  if (/^\d$/.test(e.key)) k(e.key);
  else if (e.key === 'Backspace') k('b');
  else if (e.key === 'Enter') { e.preventDefault(); k('ok'); }
});


/** Nur-Anzeige eines laufenden Spiels (Live-Ansicht): gleiche Spielerkarten, ohne Eingabe */
export function liveBoard(g: Game) {
  RO = g;
  try { return gameView(g); } finally { RO = null; }
}

import type { BoardTurn, Entry } from './board';

export type GameType = 'x01' | 'cri' | 'atc' | 'atw' | 'bob' | 'hs' | 'c121' | 'c170' | 'c80' | 'wu';
export type InputMode = 'visit' | 'darts';

/** Ein Dart in Kurzschreibweise: S20, D16, T19, S25 (Single Bull), D25 (Bull), M (daneben). */
export type Dart = string;

/** bull51: nach 51 Darts je Spieler ohne Check wird das Leg ausgebullt */
export interface X01Cfg { start: number; legs: number; dout: boolean; bull51?: boolean }
export interface CriCfg { rounds: number }
/** S = ganzes Segment, E = nur Einfach (Single), D/T = nur Doppel/Triple; hits = nötige Treffer je Feld (1–5, fehlt bei älteren Spielen = 1) */
export interface AtcCfg { v: 'S' | 'E' | 'D' | 'T'; hits?: number }
/** Around the World: feste Regeln, je Feld (1–20, Bull) eine Aufnahme auf Punkte */
export type AtwCfg = Record<string, never>;
export type BobCfg = Record<string, never>;
/** Warmup: 10, 20 oder 30 Runden, der 1. Dart geht immer aufs Bull */
export interface WuCfg { rounds: number }
/** Highscore: feste Rundenzahl, höchste Gesamtpunktzahl gewinnt */
export interface HsCfg { rounds: number }
/** Checkout-Training 121/170: Versuche à 9 Darts, Double Out. safe = Safehouse bei 121 */
export interface CoCfg { attempts: number; safe?: boolean }
/** Check80: Zufallszahlen 2–80 (beim Start festgelegt, für alle gleich), je Aufnahme ein Versuch */
export interface C80Cfg { rounds: number; targets: number[] }
export type GameCfg = X01Cfg | CriCfg | AtcCfg | AtwCfg | BobCfg | HsCfg | CoCfg | C80Cfg | WuCfg;

/** Eine Aufnahme. Die Felder entsprechen 1:1 der Tabelle visits. */
export interface Visit {
  seq: number;
  playerId: string;
  leg: number;
  /** X01: gezählte Punkte (0 bei Bust); Cricket: Marks; ATC/Bob: Treffer */
  score: number;
  /** Einzeldarts, falls dartweise eingegeben */
  darts?: Dart[];
  dartsThrown: number;
  doubleDarts: number;
  bust: boolean;
  finish: boolean;
  restBefore?: number;
  /** ATC/ATW/Bob: Zielfeld-Index, C80: Zahl, Warmup: Treffer der Runde (wuUnpack) */
  target?: number;
  /** Board-Modus: Einstich je Dart in Wurfreihenfolge, null = nicht oder falsch erkannt */
  spots?: (XY | null)[];
}

/** Einstich in mm ab Bullmitte (x nach rechts, y nach oben) */
export type XY = [x: number, y: number];

export interface Game {
  id: string;
  type: GameType;
  cfg: GameCfg;
  pids: string[];
  visits: Visit[];
  startedAt: string;
  inputMode: InputMode;
  /** slots = Turnier-Teilnehmerplätze in Spielreihenfolge (bei Ersatzspielern ≠ pids) */
  tournament?: { id: string; matchKey: string; slots?: [string, string] };
  /** false = Spiel wird gespeichert, fließt aber nicht in die Statistik ein (z. B. Spaß zu Hause) */
  stats?: boolean;
  /** Anzeigenamen je Seite, z. B. Doppel "Anna & Ben" (Schlüssel = pid) */
  names?: Record<string, string>;
  /** Darts der laufenden, noch nicht abgeschlossenen Aufnahme */
  buf?: Dart[];
  /** Board-Modus: Herkunft der Darts in buf (nur auf dem Gerät am Board) */
  board?: BoardTurn;
  /** Board-Modus: Darts der gebuchten Aufnahmen mit Herkunft, Schlüssel = Position in visits (Erkennungsquote) */
  reads?: Record<number, Entry[]>;
}

export interface X01Summary {
  pts: number; darts: number; f9p: number; f9d: number;
  /** n60 = 60–79, n80 = 80–99 Punkte; fehlen, wenn die Quelle keine einzelnen Aufnahmen liefert */
  n60?: number; n80?: number; n100: number; n140: number; n180: number;
  coH: number; coD: number; hi: number; best: number; legsW: number; legsP: number;
}
export interface CriSummary { marks: number; rounds: number; pts: number }
/** need = nötige Treffer je Feld (fehlt bei älteren Spielen = 1) */
/**
 * v = Zielfelder wie in der Einstellung. per = je geworfener Zahl [Zahl, Darts, Treffer]; fehlt, wenn die Reihenfolge der
 * Darts nicht bekannt ist (Eingabe als Aufnahme mit 1 oder 2 Treffern)
 */
export interface AtcSummary { hits: number; darts: number; fin: number; need?: number; v?: AtcCfg['v']; per?: [number, number, number][] }
/** Around the World: Punkte (Single 1, Doppel 2, Triple 3) aus rounds Runden */
/** per = Punkte je Zahl [Zahl, Punkte] */
export interface AtwSummary { pts: number; darts: number; rounds: number; per?: [number, number][] }
/** Treffer einer Warmup-Runde: Darts in 25 und Bull, Triple und Doppel je 0 oder 1 */
export interface WuHits { s25: number; bull: number; t: number; d: number }
/** n25/nBull/nT/nD = gezählte Treffer im ganzen Spiel */
export interface WuSummary { pts: number; darts: number; rounds: number; n25: number; nBull: number; nT: number; nD: number }
export interface BobSummary { score: number; hits: number; darts: number; out: number }
/** pts/darts wie bei X01, damit der 3-Dart-Ø gleich berechnet wird */
/** n60 = 60–79, n80 = 80–99 Punkte (fehlen bei älteren Spielen → zählen als 0) */
export interface HsSummary { pts: number; darts: number; rounds: number; hi: number; n60?: number; n80?: number; n100: number; n140: number; n180: number }
/** att Versuche, checks geschafft, cDarts Darts der geschafften Versuche, best höchster Check, coD Darts aufs Doppel */
export interface CoSummary { att: number; checks: number; darts: number; cDarts: number; best: number; coD: number; top: number }
/**
 * n Zahlen gecheckt von total, visits/darts gebraucht, first = im ersten Versuch gecheckt.
 * per = Versuche je Zahl: [Zahl, Versuche, 1 = gecheckt / 0 = offen geblieben] (ab Dez. 2026, ältere Spiele ohne)
 */
export interface C80Summary { n: number; total: number; visits: number; darts: number; first: number; coD: number; per?: [number, number, 0 | 1][] }
export type Summary = X01Summary | CriSummary | AtcSummary | AtwSummary | BobSummary | HsSummary | CoSummary | C80Summary | WuSummary;

export type GameType = 'x01' | 'cri' | 'atc' | 'bob' | 'hs' | 'c121' | 'c170';
export type InputMode = 'visit' | 'darts';

/** Ein Dart in Kurzschreibweise: S20, D16, T19, S25 (Single Bull), D25 (Bull), M (daneben). */
export type Dart = string;

export interface X01Cfg { start: number; legs: number; dout: boolean }
export interface CriCfg { rounds: number }
export interface AtcCfg { v: 'S' | 'D' | 'T' }
export type BobCfg = Record<string, never>;
/** Highscore: feste Rundenzahl, höchste Gesamtpunktzahl gewinnt */
export interface HsCfg { rounds: number }
/** Checkout-Training 121/170: Versuche à 9 Darts, Double Out. safe = Safehouse bei 121 */
export interface CoCfg { attempts: number; safe?: boolean }
export type GameCfg = X01Cfg | CriCfg | AtcCfg | BobCfg | HsCfg | CoCfg;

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
  target?: number;
}

export interface Game {
  id: string;
  type: GameType;
  cfg: GameCfg;
  pids: string[];
  visits: Visit[];
  startedAt: string;
  inputMode: InputMode;
  tournament?: { id: string; matchKey: string };
  /** Darts der laufenden, noch nicht abgeschlossenen Aufnahme */
  buf?: Dart[];
}

export interface X01Summary {
  pts: number; darts: number; f9p: number; f9d: number;
  n100: number; n140: number; n180: number;
  coH: number; coD: number; hi: number; best: number; legsW: number; legsP: number;
}
export interface CriSummary { marks: number; rounds: number; pts: number }
export interface AtcSummary { hits: number; darts: number; fin: number }
export interface BobSummary { score: number; hits: number; darts: number; out: number }
/** pts/darts wie bei X01, damit der 3-Dart-Ø gleich berechnet wird */
export interface HsSummary { pts: number; darts: number; rounds: number; hi: number; n100: number; n140: number; n180: number }
/** att Versuche, checks geschafft, cDarts Darts der geschafften Versuche, best höchster Check, coD Darts aufs Doppel */
export interface CoSummary { att: number; checks: number; darts: number; cDarts: number; best: number; coD: number; top: number }
export type Summary = X01Summary | CriSummary | AtcSummary | BobSummary | HsSummary | CoSummary;

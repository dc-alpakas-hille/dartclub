import { html, nothing } from 'lit-html';
import { METRIC, avg3, kpis, regression, type Rec, type Source } from '../../domain/stats';
import type { GameType } from '../../domain/types';
import { S, active, player } from '../../data/store';
import { WD, addDays, dShort, fmt, parseYmd, today } from '../../lib/util';
import { U, rerender } from '../core';
import { GN } from './training';

const LIGA_KEY = 'dartclub.liga';
const withLiga = () => { try { return localStorage.getItem(LIGA_KEY) === '1'; } catch { return false; } };

/** Einträge eines Spielers: Training/Turniere aus games, Liga aus liga_stats */
export function recs(pid: string, type: GameType, from: string, only?: 'liga' | 'train'): Rec[] {
  const out: Rec[] = [];
  if (only !== 'liga') for (const g of S.games) {
    if (g.type !== type || g.date < from || !g.pl[pid] || !g.inStats) continue;
    const s = g.pl[pid].summary;
    out.push({ date: g.date, type, source: (g.source === 'tournament' ? 'tour' : 'train') as Source, s, y: METRIC[type].v(s) });
  }
  if (type === 'x01' && (only === 'liga' || (!only && withLiga()))) for (const l of S.liga) {
    if (l.playerId !== pid || l.date < from) continue;
    out.push({ date: l.date, type, source: 'liga', s: l.summary, y: METRIC.x01.v(l.summary), label: l.label ?? undefined });
  }
  return out.filter(r => Number.isFinite(r.y)).sort((a, b) => a.date.localeCompare(b.date));
}

const st = () => (U.st ??= { p: null as string | null, t: 'x01' as GameType, per: 90 });

let ro: ResizeObserver | null = null;
function drawChart() {
  const s = document.getElementById('ch') as SVGSVGElement | null;
  if (!s) return;
  const q = st(), from = q.per ? addDays(today(), -q.per) : '0000', l = recs(q.p!, q.t, from), M = METRIC[q.t as GameType];
  const W = s.clientWidth, H = s.clientHeight;
  if (!W || !l.length) { s.innerHTML = ''; return; }
  const pl = 46, pr = 14, pt = 14, pb = 30;
  const xs = l.map(p => +parseYmd(p.date)), x0 = Math.min(...xs), x1 = Math.max(...xs);
  let y0 = Math.min(...l.map(p => p.y)), y1 = Math.max(...l.map(p => p.y));
  const pd = (y1 - y0) * 0.15 || 1; y0 -= pd; y1 += pd;
  const X = (x: number) => pl + ((x - x0) / (x1 - x0 || 1)) * (W - pl - pr), Y = (y: number) => pt + (1 - (y - y0) / (y1 - y0)) * (H - pt - pb);
  let h = [y0 + pd, (y0 + y1) / 2, y1 - pd].map(v => `<line x1="${pl}" x2="${W - pr}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line)"/><text x="${pl - 8}" y="${Y(v) + 4}" text-anchor="end" font-size="12" fill="var(--mut)">${fmt(v, M.dec)}</text>`).join('');
  const r = W < 520 ? 3 : 4;
  h += l.map(p => { const cx = X(+parseYmd(p.date)), cy = Y(p.y);
    return p.source === 'liga' ? `<rect x="${cx - r - 1}" y="${cy - r - 1}" width="${2 * r + 2}" height="${2 * r + 2}" fill="var(--y)" opacity=".85"/>`
      : `<circle cx="${cx}" cy="${cy}" r="${r}" fill="var(--g)" opacity=".55"/>`; }).join('');
  const rg = regression(l);
  if (rg) { const ya = rg.a + rg.b * (x0 / 864e5), yb = rg.a + rg.b * (x1 / 864e5); h += `<line x1="${X(x0)}" y1="${Y(ya)}" x2="${X(x1)}" y2="${Y(yb)}" stroke="var(--r)" stroke-width="3" stroke-linecap="round"/>`; }
  h += `<text x="${pl}" y="${H - 8}" font-size="12" fill="var(--mut)">${dShort(l[0].date)}</text><text x="${W - pr}" y="${H - 8}" font-size="12" text-anchor="end" fill="var(--mut)">${dShort(l[l.length - 1].date)}</text>`;
  s.innerHTML = h;
}
export function afterStatRender() {
  const s = document.getElementById('ch');
  if (!s) return;
  ro?.disconnect(); ro = new ResizeObserver(drawChart); ro.observe(s); drawChart();
}

export function statistikView() {
  const q = st(), act = active();
  if (!q.p || !act.some(p => p.id === q.p)) q.p = (S.who?.player && act.some(p => p.id === S.who!.player)) ? S.who.player : act[0]?.id ?? null;
  if (!q.p) return html`<p class="card">Noch keine Spieler.</p>`;
  const pp = player(q.p)!, t = q.t as GameType, from = q.per ? addDays(today(), -q.per) : '0000', M = METRIC[t];
  const l = recs(q.p, t, from), rg = regression(l);
  let trend = 'Noch zu wenige Einheiten für einen Trend';
  if (rg && l.length) {
    const span = (+parseYmd(l[l.length - 1].date) - +parseYmd(l[0].date)) / 864e5, dv = rg.b * span;
    trend = `${pp.name}: ${dv >= 0 ? '+' : '−'}${fmt(Math.abs(dv), M.dec)} ${M.unit} ${q.per ? 'in ' + q.per + ' Tagen' : 'seit dem Start'}`;
  }
  const seg = <V,>(cur: V, vals: [V, string][], set: (v: V) => void) => html`<div class="seg">${vals.map(([v, lab]) => html`<button class=${cur === v ? 'on' : ''} @click=${() => { set(v); rerender(); }}>${lab}</button>`)}</div>`;
  const liga = withLiga();
  let rank = html``;
  if (t === 'x01') {
    const a30 = addDays(today(), -30), a60 = addDays(today(), -60);
    const rows = act.filter(p => p.kind !== 'gast').map(p => {
      const c = recs(p.id, 'x01', a30), pr = recs(p.id, 'x01', a60).filter(x => x.date < a30);
      return { p, a: avg3(c), d: avg3(c) - avg3(pr), n: c.length };
    }).filter(r => r.n).sort((a, b) => b.a - a.a);
    rank = html`<section class="card" style="margin-top:14px"><h3 class="h3">Vereinsrangliste X01, letzte 30 Tage${liga ? ' (inkl. Liga)' : ''}</h3>
      <table class="t stack"><thead><tr><th>Spieler</th><th class="r">3-Dart-Ø</th><th class="r">Veränderung zum Vormonat</th><th class="r">Einheiten</th></tr></thead>
      <tbody>${rows.map(r => html`<tr><td data-l="Spieler">${r.p.name}</td><td class="r" data-l="3-Dart-Ø">${fmt(r.a)}</td>
        <td class="r ${r.d >= 0 ? 'up' : 'down'}" data-l="Veränderung">${Number.isFinite(r.d) ? (Math.abs(r.d) < 0.05 ? '±' : r.d > 0 ? '+' : '−') + fmt(Math.abs(r.d)) : '–'}</td><td class="r" data-l="Einheiten">${r.n}</td></tr>`)}</tbody></table></section>`;
  }
  const groups: [string, string][] = [['liga', 'Ligaspieler'], ['mitglied', 'Vereinsmitglieder'], ['gast', 'Gäste heute']];
  const cmp = () => {
    const tr = recs(q.p!, 'x01', from, 'train'), lg = recs(q.p!, 'x01', from, 'liga');
    const av = (x: Rec[]) => (x.length ? fmt(avg3(x)) : '–');
    return html`<p class="cmp"><span>Training <b>${av(tr)}</b></span><span>Liga <b>${av(lg)}</b></span><span class="mut">3-Dart-Ø im Zeitraum, Liga aus 3K (${lg.length} ${lg.length === 1 ? "Spiel" : "Spiele"})</span></p>`;
  };
  return html`<div class="head"><h2>Statistik</h2>
      <select aria-label="Spieler" @change=${(e: Event) => { q.p = (e.target as HTMLSelectElement).value; rerender(); }}>
        ${groups.map(([k, lab]) => { const ps = act.filter(p => p.kind === k); return ps.length ? html`<optgroup label=${lab}>${ps.map(p => html`<option value=${p.id} ?selected=${p.id === q.p}>${p.name}</option>`)}</optgroup>` : nothing; })}
      </select></div>
    <div class="ctl">${seg<GameType>(t, Object.entries(GN) as [GameType, string][], v => { q.t = v; })}${seg<number>(q.per, [[30, '30 Tage'], [90, '90 Tage'], [0, 'Alles']], v => { q.per = v; })}
      ${t === 'x01' ? html`<button class="tog ${liga ? 'on' : ''}" role="switch" aria-checked=${liga} @click=${() => { try { localStorage.setItem(LIGA_KEY, liga ? '0' : '1'); } catch { /* egal */ } rerender(); }}><i></i>Ligaspiele einbeziehen</button>` : nothing}</div>
    ${t === 'x01' && pp.kind === 'liga' ? cmp() : nothing}
    ${pp.kind === 'gast' ? html`<p class="mut small">Gast: Diese Statistik wird morgen gelöscht.</p>` : nothing}
    <h3 class="trend">${trend}</h3>
    <p class="mut small">Grüne Punkte sind Training und Turniere${t === 'x01' && liga ? ', gelbe Quadrate Ligaspiele aus 3K' : ''}. Die rote Linie zeigt den Trend. Zählt zu Hause und im Vereinsheim gleichermaßen.</p>
    <div class="kpis">${l.length ? kpis(t, l, fmt).map(k => html`<div class="card kpi"><span>${k.label}</span><div class="num">${k.value}</div></div>`) : html`<p class="mut">Keine Einheiten im Zeitraum.</p>`}</div>
    <div class="card"><div class="fig"><svg id="ch" role="img" aria-label=${'Verlauf ' + M.unit}></svg></div></div>
    <section class="card" style="margin-top:14px"><h3 class="h3">Letzte Einheiten</h3>
      <table class="t"><thead><tr><th>Datum</th><th>Art</th><th class="r">${M.unit}</th></tr></thead>
      <tbody>${l.slice(-8).reverse().map(x => html`<tr><td>${WD[parseYmd(x.date).getDay()]}, ${dShort(x.date)}</td><td>${{ train: 'Training', tour: 'Turnier', liga: 'Liga' }[x.source]}${x.label ? html`<span class="mut small"> · ${x.label}</span>` : ''}</td><td class="r">${fmt(x.y, M.dec)}</td></tr>`)}</tbody></table></section>
    ${rank}`;
}

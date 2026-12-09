import { html, nothing } from 'lit-html';
import { S, archiveTeam, isAdmin, resolve3k, saveTeam, syncLiga, type Resolved, type Team } from '../../data/store';
import { U, confirm, rerender, toast } from '../core';

/** Admin-Bereich "Mannschaften & Saison": anlegen, auf neue 3K-Saison umstellen, auflösen */
interface Form { id: string | null; name: string; league: string; need: number; link: string; r: Resolved | null; keep: boolean; oldLabel: string; busy: boolean }

const portal = (t: Team) => (t.threek_event && t.threek_participant ? `https://portal.3k-darts.com/frontend/events/${t.threek_org ?? 0}/event/${t.threek_event}/participants/${t.threek_participant}` : '');
const year = new Date().getFullYear();

function open(t: Team | null) {
  U.tf3 = {
    id: t?.id ?? null, name: t?.name ?? 'DC Alpakas Hille', league: t?.league ?? '', need: t?.need ?? 4,
    link: t ? portal(t) : '', r: null, keep: !!t?.threek_event, oldLabel: t ? `${t.league} ${year}` : '', busy: false,
  } satisfies Form;
  rerender();
}

function form(f: Form) {
  const t = f.id ? S.allTeams.find(x => x.id === f.id) : null;
  const newSeason = !!t?.threek_event && !!f.r && f.r.event !== t.threek_event;
  const check = async () => {
    if (!f.link.trim()) return toast('Bitte den 3K-Link einfügen');
    f.busy = true; rerender();
    try {
      f.r = await resolve3k(f.link.trim()); f.keep = false;
      if (!f.id && f.r.league && !f.league) f.league = f.r.league;
      if (f.r.team) f.name = f.r.team;
    } catch (e) { f.r = null; toast((e as Error).message); }
    f.busy = false; rerender();
  };
  const save = async () => {
    if (!f.name.trim() || !f.league.trim()) return toast('Bitte Mannschaftsname und Liga angeben');
    if (!f.keep && f.link.trim() && !f.r) return toast('Bitte den 3K-Link erst prüfen');
    const r = f.keep && t?.threek_event ? { backend: t.threek_backend!, event: t.threek_event, participant: t.threek_participant!, org: t.threek_org! } : f.r;
    if (newSeason && !await confirm('Auf die neue Saison umstellen?', `${t!.league} wandert als „${f.oldLabel || t!.league}“ ins Archiv unter Ligen. Termine, Kader und Ligawerte kommen ab jetzt aus der neuen Saison. Wer im neuen 3K-Kader fehlt, wird beim Abgleich aus der Mannschaft genommen; Spiele und Statistik bleiben erhalten.`, 'Umstellen')) return;
    f.busy = true; rerender();
    try {
      await saveTeam({ id: f.id, name: f.name.trim(), league: f.league.trim(), need: f.need, r, oldLabel: f.oldLabel });
      U.tf3 = null; toast('Gespeichert');
      if (r && (!t || r.event !== t.threek_event)) { toast('Hole Kader und Termine von 3K …'); syncLiga(true).then(() => toast('Abgleich fertig')).catch(e => toast((e as Error).message)); }
    } catch (e) { toast((e as Error).message); }
    f.busy = false; rerender();
  };
  const inp = (id: string, l: string, v: string, set: (s: string) => void, ph = '') => html`<div><label for=${id}>${l}</label><input type="text" id=${id} .value=${v} placeholder=${ph} autocomplete="off" @input=${(e: Event) => set((e.target as HTMLInputElement).value)}></div>`;
  return html`<section class="card opt tform"><h3>${t ? `${t.league} bearbeiten` : 'Neue Mannschaft'}</h3>
    <div><label for="tl">3K-Link der Mannschaft</label>
      <div class="rs"><input type="url" id="tl" style="flex:1;min-width:0" .value=${f.link} placeholder="https://portal.3k-darts.com/frontend/events/…/participants/…"
        @input=${(e: Event) => { f.link = (e.target as HTMLInputElement).value; f.r = null; f.keep = false; }}>
        <button ?disabled=${f.busy} @click=${check}>Prüfen</button></div>
      <p class="mut small">Bei 3K die Seite eurer Mannschaft öffnen (Liga → Teilnehmer → euer Team) und den Link aus der Adresszeile kopieren. Ohne Link gibt es keinen automatischen Abgleich.</p>
      ${f.r ? html`<p class="ok small">✓ Gefunden: <b>${f.r.team || 'Mannschaft'}</b>${f.r.league ? ` · ${f.r.league}` : ''} · ${f.r.members} Spieler im Kader · ${f.r.matches} Spiele</p>`
        : f.keep && t?.threek_event ? html`<p class="mut small">Aktuell verknüpft: Liga ${t.threek_event}, Mannschaft ${t.threek_participant}.</p>` : nothing}</div>
    ${inp('tn3', 'Liga (so heißt sie in der App)', f.league, v => { f.league = v; }, 'z. B. MKL B Liga')}
    ${inp('tm3', 'Mannschaftsname', f.name, v => { f.name = v; }, 'z. B. DC Alpakas Hille 2')}
    <div><label>Spieler pro Spieltag</label><div class="seg sel">${[2, 3, 4, 5, 6, 8].map(n => html`<button class=${f.need === n ? 'on' : ''} @click=${() => { f.need = n; rerender(); }}>${n}</button>`)}</div></div>
    ${newSeason ? html`<div><label for="to3">Name der bisherigen Saison im Archiv</label><input type="text" id="to3" .value=${f.oldLabel} @input=${(e: Event) => { f.oldLabel = (e.target as HTMLInputElement).value; }}>
      <p class="mut small">Neue 3K-Liga erkannt. Die bisherige Saison bleibt unter „Ligen → Frühere Saisons“ abrufbar.</p></div>` : nothing}
    <div class="rs"><button class="pri" ?disabled=${f.busy} @click=${save}>${newSeason ? 'Auf neue Saison umstellen' : 'Speichern'}</button><button @click=${() => { U.tf3 = null; rerender(); }}>Abbrechen</button></div></section>`;
}

export function mannschaftenSection() {
  if (!isAdmin()) return nothing;
  const f = U.tf3 as Form | null;
  const act = S.allTeams.filter(t => !t.archived), arch = S.allTeams.filter(t => t.archived);
  const toggle = async (t: Team, on: boolean) => {
    if (on && !await confirm(`${t.league} auflösen?`, 'Die Mannschaft verschwindet aus Terminen, Filtern und dem 3K-Abgleich. Spieler, Spiele und Statistik bleiben erhalten, die Liga bleibt unter „Ligen“ im Archiv. Wiederherstellen ist jederzeit möglich.', 'Auflösen', true)) return;
    try { await archiveTeam(t.id, on); toast(on ? 'Mannschaft aufgelöst' : 'Mannschaft wiederhergestellt'); } catch (e) { toast((e as Error).message); }
  };
  return html`<details class="card mteams" ?open=${!!f}><summary><b>Mannschaften & Saison</b> <span class="mut small">· nur Admins</span></summary>
    <p class="mut small">Hier legst du Mannschaften an, stellst sie zur neuen Saison auf die neue 3K-Liga um oder löst sie auf.</p>
    ${act.map(t => html`<div class="prow"><span><b>${t.league}</b> · ${t.name}<br><span class="mut small">${t.threek_event ? html`3K verknüpft · <a href=${portal(t)} target="_blank" rel="noopener">Seite bei 3K</a>` : 'ohne 3K-Abgleich'} · mind. ${t.need} Spieler</span></span>
      <span class="rs"><button @click=${() => open(t)}>Bearbeiten / neue Saison</button><button class="lnk dang" @click=${() => toggle(t, true)}>Auflösen</button></span></div>`)}
    ${arch.length ? html`<p class="mut small" style="margin-top:10px">Aufgelöst:</p>${arch.map(t => html`<div class="prow"><span class="mut">${t.league} · ${t.name}</span><button @click=${() => toggle(t, false)}>Wiederherstellen</button></div>`)}` : nothing}
    ${f ? form(f) : html`<div class="rs" style="margin-top:10px"><button class="pri" @click=${() => open(null)}>+ Mannschaft hinzufügen</button></div>`}
  </details>`;
}

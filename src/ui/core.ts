import { html, nothing, render, type TemplateResult } from 'lit-html';

/** Ansichtszustand, der nicht gespeichert werden muss (Filter, Auswahl, Eingaben). */
export const U: Record<string, any> = {};

let rerenderFn: () => void = () => {};
export const setRerender = (f: () => void) => { rerenderFn = f; };
export const rerender = () => rerenderFn();

// ------------------------------------------------------------------ Toast
let toastTimer: ReturnType<typeof setTimeout> | undefined;
export function toast(msg: string) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
}

// ------------------------------------------------------------------ Dialoge
let onCancel: (() => void) | null = null;
function show(tpl: TemplateResult | null) {
  const host = document.getElementById('dlg')!;
  render(tpl ? html`<div class="ov show" @click=${(e: Event) => { if (e.target === e.currentTarget) cancel(); }}>
      <div class="box" role="dialog" aria-modal="true">${tpl}</div></div>` : nothing, host);
}
export function closeDialog() { onCancel = null; show(null); }
function cancel() { const f = onCancel; closeDialog(); f?.(); }
addEventListener('keydown', e => { if (e.key === 'Escape' && onCancel) cancel(); });

export const dialogOpen = () => !!document.querySelector('#dlg .ov');

/** Auswahl aus Knöpfen. Liefert den Wert oder null bei Abbruch. */
export function choose<T extends string | number>(title: string, text: string | TemplateResult, options: { v: T; l: string; cls?: string; disabled?: boolean }[], grid = false): Promise<T | null> {
  return new Promise(res => {
    onCancel = () => res(null);
    show(html`<h3>${title}</h3>${text ? html`<p>${text}</p>` : nothing}
      <div class=${grid ? 'kp' : 'rs'}>${options.map(o => html`<button class=${o.cls ?? ''} ?disabled=${o.disabled} @click=${() => { closeDialog(); res(o.v); }}>${o.l}</button>`)}</div>
      ${grid ? html`<p><button @click=${cancel}>Abbrechen</button></p>` : nothing}`);
  });
}

export const confirm = (title: string, text: string, yes: string, danger = false) =>
  choose(title, text, [{ v: 'y', l: yes, cls: danger ? 'dang' : 'pri' }, { v: 'n', l: 'Abbrechen' }]).then(v => v === 'y');

/** Texteingabe */
export function prompt(title: string, text: string, placeholder = '', value = ''): Promise<string | null> {
  return new Promise(res => {
    onCancel = () => res(null);
    const ok = () => { const v = (document.getElementById('dlg-in') as HTMLInputElement).value.trim(); closeDialog(); res(v); };
    show(html`<h3>${title}</h3>${text ? html`<p class="mut small">${text}</p>` : nothing}
      <input type="text" id="dlg-in" .value=${value} placeholder=${placeholder} autocomplete="off" @keydown=${(e: KeyboardEvent) => { if (e.key === 'Enter') ok(); }}>
      <div class="rs" style="margin-top:12px"><button class="pri" @click=${ok}>OK</button><button @click=${cancel}>Abbrechen</button></div>`);
    setTimeout(() => (document.getElementById('dlg-in') as HTMLInputElement | null)?.focus(), 40);
  });
}

/** PIN-Eingabe mit Ziffernblock (4 Stellen) */
export function pinPad(title: string, hint = ''): Promise<string | null> {
  return new Promise(res => {
    let v = '';
    onCancel = () => res(null);
    const draw = () => show(html`<h3>${title}</h3>
      <div class="pin">${[0, 1, 2, 3].map(i => html`<i class=${i < v.length ? 'f' : ''}></i>`)}</div>
      <div class="kp">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => html`<button @click=${() => key(String(n))}>${n}</button>`)}
        <button aria-label="Abbrechen" @click=${cancel}>✕</button><button @click=${() => key('0')}>0</button><button aria-label="Löschen" @click=${() => key('b')}>⌫</button></div>
      ${hint ? html`<p class="mut small">${hint}</p>` : nothing}`);
    const key = (k: string) => {
      if (k === 'b') v = v.slice(0, -1); else v += k;
      if (v.length === 4) { closeDialog(); res(v); return; }
      draw();
    };
    const kb = (e: KeyboardEvent) => {
      if (!dialogOpen()) { removeEventListener('keydown', kb); return; }
      if (/^\d$/.test(e.key)) key(e.key); else if (e.key === 'Backspace') key('b');
    };
    addEventListener('keydown', kb);
    draw();
  });
}

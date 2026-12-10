import { S } from '../data/store';

/** Darstellung je Gerät: automatisch (Systemeinstellung), hell oder dunkel. Vereinsgeräte starten dunkel. */
export type Theme = 'auto' | 'light' | 'dark';
const KEY = 'dartclub.theme';

export function theme(): Theme {
  const v = localStorage.getItem(KEY);
  if (v === 'auto' || v === 'light' || v === 'dark') return v;
  return S.who?.device ? 'dark' : 'auto';
}
export function setTheme(v: Theme) { localStorage.setItem(KEY, v); applyTheme(); }
export function applyTheme(viewer = false) {
  const v = viewer && !localStorage.getItem(KEY) ? 'dark' : theme(), root = document.documentElement;
  if (v === 'auto') delete root.dataset.theme; else root.dataset.theme = v;
  root.style.colorScheme = v === 'auto' ? 'light dark' : v;
}

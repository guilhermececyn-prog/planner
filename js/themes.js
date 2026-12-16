// Temas e escala da interface (telas pequenas até 4K).
import { state, clamp } from './core.js';

// mode: base clara/escura · accent: cor de destaque padrão · pv: cores da miniatura
export const THEMES = [
  { id: 'oceano', name: 'Oceano', mode: 'dark', accent: '#0a84ff', pv: ['#070b1a', '#121843', '#0a84ff', '#bf5af2', '#30d158'] },
  { id: 'nuvem', name: 'Nuvem', mode: 'light', accent: '#0a84ff', pv: ['#e6ecfb', '#f6ecfc', '#0a84ff', '#bf5af2', '#30d158'] },
  { id: 'aurora', name: 'Aurora', mode: 'dark', accent: '#2dd4a0', pv: ['#03120f', '#0a2b2a', '#19c39b', '#4f8cff', '#a259ff'] },
  { id: 'por-do-sol', name: 'Pôr do sol', mode: 'dark', accent: '#ff7a59', pv: ['#1a0a12', '#3b1033', '#ff5f6d', '#ffb347', '#b05cff'] },
  { id: 'neon', name: 'Neon', mode: 'dark', accent: '#00e5ff', pv: ['#05010f', '#170533', '#00e5ff', '#ff2bd6', '#7a5cff'] },
  { id: 'grafite', name: 'Grafite', mode: 'dark', accent: '#8ab4ff', pv: ['#0d0e11', '#1b1d24', '#5b6b8c', '#3b3f4c', '#6b5b8c'] },
  { id: 'oled', name: 'OLED preto', mode: 'dark', accent: '#0a84ff', pv: ['#000', '#000', '#0a84ff', '#000', '#000'] },
  { id: 'sakura', name: 'Sakura', mode: 'light', accent: '#ff3b7f', pv: ['#fdeef5', '#f1e8ff', '#ff8fb8', '#ffc58a', '#c9a6ff'] },
  { id: 'areia', name: 'Areia', mode: 'light', accent: '#c8742e', pv: ['#f6f0e6', '#eadfcb', '#e9b872', '#d98b6c', '#9bb58a'] },
];
export const ACCENTS = ['#0a84ff', '#30d158', '#ff9f0a', '#ff453a', '#bf5af2', '#64d2ff', '#ff375f', '#ffd60a'];
export const SCALES = ['auto', 1, 1.25, 1.5, 1.75, 2, 2.5];

const mq = matchMedia('(prefers-color-scheme: dark)');
export const themeById = id => THEMES.find(t => t.id === id);
export const resolveTheme = () => {
  const id = state.settings.theme;
  if (id === 'auto') return themeById(mq.matches ? 'oceano' : 'nuvem');
  if (id === 'light') return themeById('nuvem');
  return themeById(id) || themeById('oceano');
};

export function applyTheme() {
  const t = resolveTheme(), r = document.documentElement;
  const accent = state.settings.accent || t.accent;
  r.dataset.theme = t.mode;
  r.dataset.skin = t.id;
  r.style.setProperty('--accent', accent);
  r.style.setProperty('--viz1', accent);
  r.classList.toggle('no-anim', state.settings.anim === false);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t.pv[0]);
}
mq.addEventListener('change', applyTheme);
document.addEventListener('planner:theme', applyTheme);

/* ---------- Escala ---------- */
// Referência de projeto: 1920×1080 = 1×. Em 4K sem escalonamento do Windows, a interface chega a ~2×.
export function computeScale() {
  const s = state.settings.uiScale;
  if (s && s !== 'auto') return clamp(Number(s) || 1, 0.75, 3);
  const w = innerWidth, h = innerHeight;
  if (w < 1920 && h < 1080) return 1;
  return Math.round(clamp(Math.min(w / 1920, h / 1080), 1, 2.6) * 20) / 20;
}
export function applyScale() {
  const s = computeScale(), r = document.documentElement;
  r.style.fontSize = (16 * s) + 'px';
  r.style.setProperty('--ui', s);
  const eff = innerWidth / s;
  for (const n of [720, 899, 1000]) r.classList.toggle('w-' + n, eff <= n);
  r.classList.toggle('w-min900', eff >= 900);
  return s;
}
addEventListener('resize', () => { applyScale(); document.dispatchEvent(new Event('planner:resize')); });

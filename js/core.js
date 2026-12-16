// Núcleo: utilidades, estado (local-first), ícones, sheets/modais e toast.

export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
export const pad = n => String(n).padStart(2, '0');
export const dkey = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const fromKey = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
export const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
export const startOfWeek = d => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate()); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; };
export const fmt = (d, o) => new Intl.DateTimeFormat('pt-BR', o).format(d);
export const toMin = hhmm => { const [h, m] = (hhmm || '0:0').split(':').map(Number); return h * 60 + (m || 0); };
export const fromMin = m => `${pad(Math.floor(m / 60) % 24)}:${pad(m % 60)}`;
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const COLORS = ['#0a84ff', '#30d158', '#ff9f0a', '#ff453a', '#bf5af2', '#64d2ff', '#ff375f', '#ffd60a'];

/* ---------- Estado persistente (localStorage) ---------- */
const KEY = 'planner.v1';
const defaults = () => ({
  v: 1,
  tasks: [], events: [], habits: [], notes: [], goals: [],
  days: {}, reviews: {}, focusLog: [],
  timer: { mode: 'focus', running: false, endsAt: 0, remaining: 25 * 60, cycles: 0, taskId: '' },
  music: { volume: 0.8, shuffle: false, repeat: 0, viz: 'bars' },
  settings: { theme: 'auto', accent: '', uiScale: 'auto', anim: true, name: '', agentUrl: '', focusMin: 25, shortMin: 5, longMin: 15 },
});

function load() {
  const base = defaults();
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (raw && typeof raw === 'object') {
      for (const k of Object.keys(base)) {
        if (raw[k] === undefined) continue;
        base[k] = (base[k] && !Array.isArray(base[k]) && typeof base[k] === 'object') ? { ...base[k], ...raw[k] } : raw[k];
      }
    }
  } catch (e) { console.warn('Falha ao ler dados', e); }
  return base;
}

export const state = load();
export const ui = { view: 'today', weekOff: 0, taskFilter: 'today', project: '', noteId: null, noteTab: 'notes', noteQ: '', reviewOff: 0 };

const listeners = new Set();
export const onChange = fn => { listeners.add(fn); return () => listeners.delete(fn); };
// Ponto de extensão para sincronização em nuvem futura: hooks.afterSave.push(state => ...)
export const hooks = { afterSave: [] };
let timer = null, dirty = false;

function persist() {
  if (!dirty) return;
  dirty = false;
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { console.warn('Falha ao salvar', e); }
  hooks.afterSave.forEach(f => { try { f(state); } catch (e) { console.warn(e); } });
}
export function commit(fn, { render = true } = {}) {
  fn(state);
  dirty = true;
  clearTimeout(timer);
  timer = setTimeout(persist, 150);
  if (render) listeners.forEach(f => f());
}
addEventListener('pagehide', persist);
document.addEventListener('visibilitychange', () => { if (document.hidden) persist(); });

export function ensureDay(k) {
  if (!state.days[k]) state.days[k] = { focus: '', prios: [{ t: '', d: false }, { t: '', d: false }, { t: '', d: false }], journal: '', mood: 0 };
  return state.days[k];
}
export const getDay = k => state.days[k] || { focus: '', prios: [{ t: '', d: false }, { t: '', d: false }, { t: '', d: false }], journal: '', mood: 0 };

export function exportData() {
  persist();
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `planner-backup-${dkey()}.json`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
export function importData(text) {
  const raw = JSON.parse(text);
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.tasks)) throw new Error('Arquivo inválido');
  const base = defaults();
  commit(s => { for (const k of Object.keys(base)) s[k] = raw[k] === undefined ? base[k] : (base[k] && !Array.isArray(base[k]) && typeof base[k] === 'object') ? { ...base[k], ...raw[k] } : raw[k]; });
}

/* ---------- IndexedDB mínimo (handles de pastas) ---------- */
const dbp = new Promise((res, rej) => {
  const r = indexedDB.open('planner-kv', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('kv');
  r.onsuccess = () => res(r.result);
  r.onerror = () => rej(r.error);
});
const tx = async (mode, fn) => { const db = await dbp; return new Promise((res, rej) => { const t = db.transaction('kv', mode); const q = fn(t.objectStore('kv')); t.oncomplete = () => res(q?.result); t.onerror = () => rej(t.error); }); };
export const idb = {
  get: k => tx('readonly', s => s.get(k)).catch(() => undefined),
  set: (k, v) => tx('readwrite', s => s.put(v, k)).catch(() => undefined),
  del: k => tx('readwrite', s => s.delete(k)).catch(() => undefined),
};

/* ---------- Ícones (traço, estilo SF) ---------- */
const P = {
  sun: '<circle cx="12" cy="12" r="4.5"/><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6"/>',
  calendar: '<rect x="3.5" y="5" width="17" height="15.5" rx="3"/><path d="M8 3v4M16 3v4M3.5 10h17"/>',
  tasks: '<path d="M9 6h11M9 12h11M9 18h11"/><path d="M3.5 6l1.2 1.2L7 4.8M3.5 12l1.2 1.2L7 10.8M3.5 18l1.2 1.2L7 16.8"/>',
  habits: '<circle cx="12" cy="12" r="8.5"/><path d="M8 12.5l2.7 2.7L16.3 9"/>',
  notes: '<path d="M6 3h9l4 4v13a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z"/><path d="M14.5 3v4.5H19M8.5 12h7M8.5 16h5"/>',
  focus: '<circle cx="12" cy="13" r="8"/><path d="M12 8.5V13l3 2M9.5 2.5h5"/>',
  goals: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.2"/>',
  review: '<path d="M4 12a8 8 0 0 1 13.7-5.6L20 8.5M20 4v4.5h-4.5M20 12a8 8 0 0 1-13.7 5.6L4 15.5M4 20v-4.5h4.5"/>',
  music: '<path d="M9 18V5.5l11-2V16"/><circle cx="6.5" cy="18" r="2.8"/><circle cx="17.5" cy="16" r="2.8"/>',
  system: '<rect x="5" y="5" width="14" height="14" rx="3"/><rect x="9" y="9" width="6" height="6" rx="1"/><path d="M9 2.5v2.5M15 2.5v2.5M9 19v2.5M15 19v2.5M2.5 9H5M2.5 15H5M19 9h2.5M19 15h2.5"/>',
  panel: '<rect x="2.5" y="4" width="19" height="13" rx="3"/><path d="M8 21h8M12 17v4"/>',
  settings: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2.2"/><circle cx="9" cy="17" r="2.2"/>',
  more: '<circle cx="5.5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="18.5" cy="12" r="1.4"/>',
  check: '<path d="M5 12.5l4.2 4.2L19 7"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  play: '<path d="M7 4.8v14.4a.8.8 0 0 0 1.2.7l11.3-7.2a.8.8 0 0 0 0-1.4L8.2 4.1A.8.8 0 0 0 7 4.8z" fill="currentColor"/>',
  pause: '<rect x="6" y="4.5" width="4.2" height="15" rx="1.3" fill="currentColor"/><rect x="13.8" y="4.5" width="4.2" height="15" rx="1.3" fill="currentColor"/>',
  next: '<path d="M5 5.5v13l9-6.5zM17.5 5v14" stroke-linejoin="round"/>',
  prev: '<path d="M19 5.5v13L10 12zM6.5 5v14" stroke-linejoin="round"/>',
  shuffle: '<path d="M3 7h3.5c5 0 5 10 10.5 10H21M3 17h3.5c1.6 0 2.8-.7 3.7-1.8M13.8 8.8C14.7 7.7 15.7 7 17 7h4M18.5 4.5L21 7l-2.5 2.5M18.5 14.5L21 17l-2.5 2.5"/>',
  repeat: '<path d="M4 11V9.5A2.5 2.5 0 0 1 6.5 7H20M17 4l3 3-3 3M20 13v1.5a2.5 2.5 0 0 1-2.5 2.5H4M7 14l-3 3 3 3"/>',
  folder: '<path d="M3 7.5A2.5 2.5 0 0 1 5.5 5H9l2 2.5h7.5A2.5 2.5 0 0 1 21 10v7.5a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5z"/>',
  back: '<path d="M14.5 5l-7 7 7 7"/>',
  chev: '<path d="M9.5 5l7 7-7 7"/>',
  star: '<path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9L12 17l-5.2 2.7 1-5.9L3.5 9.7l5.9-.8z"/>',
  trash: '<path d="M4 7h16M9.5 7V4.5h5V7M6.5 7l.8 12.5h9.4L17.5 7"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
  expand: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  vol: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4zM15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  lock: '<rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/>',
};
export const ic = (n, size = 22) => `<svg class="ic" style="width:${size / 16}rem;height:${size / 16}rem" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[n] || ''}</svg>`;

/* Anel de progresso (SVG). pct 0..1 */
const C = 2 * Math.PI * 44;
export const ringSvg = (pct, { color = 'var(--accent)', w = 9, attr = '', cls = '' } = {}) =>
  `<svg class="ring ${cls}" viewBox="0 0 100 100"><circle class="trk" cx="50" cy="50" r="44" stroke-width="${w}"/><circle class="prg" cx="50" cy="50" r="44" stroke-width="${w}" stroke="${color}" stroke-dasharray="${C.toFixed(2)}" stroke-dashoffset="${(C * (1 - clamp(pct, 0, 1))).toFixed(2)}" transform="rotate(-90 50 50)" ${attr}/></svg>`;
export const RING_C = C;

/* ---------- Registro de ações (delegação de eventos) ---------- */
export const actions = {};

/* ---------- Sheets ---------- */
function fieldHtml(values) {
  return f => {
    const v = values[f.name] ?? f.value ?? '';
    const lab = f.label ? `<span>${esc(f.label)}</span>` : '';
    const ph = esc(f.placeholder || '');
    const type = f.type || 'text';
    if (type === 'color') {
      return `<div class="field">${lab}<div class="swatches">${COLORS.map(c => `<label><input type="radio" name="${f.name}" value="${c}" ${c === (v || COLORS[0]) ? 'checked' : ''}><i style="--c:${c}"></i></label>`).join('')}</div></div>`;
    }
    let inp;
    if (type === 'textarea') inp = `<textarea name="${f.name}" rows="${f.rows || 3}" placeholder="${ph}">${esc(v)}</textarea>`;
    else if (type === 'select') inp = `<select name="${f.name}">${f.options.map(([val, l]) => `<option value="${esc(val)}" ${String(val) === String(v) ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
    else inp = `<input name="${f.name}" type="${type}" value="${esc(v)}" placeholder="${ph}" ${f.required ? 'required' : ''} ${f.min != null ? `min="${f.min}"` : ''} ${f.max != null ? `max="${f.max}"` : ''} ${f.list ? `list="${f.list}"` : ''}>`;
    return `<label class="field ${f.half ? 'half' : ''}">${lab}${inp}</label>`;
  };
}

export function closeSheet() {
  const root = $('#sheet-root');
  if (!root.firstChild) return;
  root.classList.remove('open');
  setTimeout(() => { if (!root.classList.contains('open')) root.innerHTML = ''; }, 220);
}
actions.closeSheet = closeSheet;

export function openSheet({ title, fields = [], values = {}, submit = 'Salvar', onSubmit, onDelete, extra = '', body = '' }) {
  const root = $('#sheet-root');
  root.innerHTML = `<div class="sheet-bg" data-act="closeSheet"></div>
  <form class="sheet glass" autocomplete="off">
    <header><h3>${esc(title)}</h3><button type="button" class="icon-btn" data-act="closeSheet" aria-label="Fechar">${ic('close', 18)}</button></header>
    <div class="fields">${fields.map(fieldHtml(values)).join('')}${body}</div>${extra}
    ${onSubmit || onDelete ? `<footer>${onDelete ? `<button type="button" class="btn danger" data-sheet-del>Excluir</button>` : ''}<span class="grow"></span>${onSubmit ? `<button class="btn primary">${esc(submit)}</button>` : ''}</footer>` : ''}
  </form>`;
  const form = $('form', root);
  form.addEventListener('submit', e => { e.preventDefault(); const data = Object.fromEntries(new FormData(form)); closeSheet(); onSubmit?.(data); });
  $('[data-sheet-del]', root)?.addEventListener('click', () => { closeSheet(); onDelete?.(); });
  requestAnimationFrame(() => root.classList.add('open'));
  if (!matchMedia('(pointer: coarse)').matches) setTimeout(() => $('input:not([type=radio]),textarea', form)?.focus(), 60);
  return form;
}

export function confirmSheet(message, label = 'Confirmar') {
  return new Promise(res => {
    let done = false;
    const form = openSheet({ title: message, body: '', onSubmit: () => { done = true; res(true); }, submit: label });
    const obs = new MutationObserver(() => { if (!document.body.contains(form)) { obs.disconnect(); if (!done) res(false); } });
    obs.observe($('#sheet-root'), { childList: true });
  });
}

let toastT;
export function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastT);
  toastT = setTimeout(() => el.classList.remove('show'), 2600);
}

/* ---------- Helpers de domínio ---------- */
export function dueInfo(due) {
  if (!due) return null;
  const t = dkey(), tm = dkey(addDays(new Date(), 1)), y = dkey(addDays(new Date(), -1));
  if (due === t) return { label: 'Hoje', cls: 'today' };
  if (due === tm) return { label: 'Amanhã', cls: '' };
  if (due === y) return { label: 'Ontem', cls: 'late' };
  const d = fromKey(due);
  return { label: fmt(d, { day: 'numeric', month: 'short' }).replace('.', ''), cls: due < t ? 'late' : '' };
}
export const PRIO = [['0', 'Sem prioridade'], ['1', 'Baixa'], ['2', 'Média'], ['3', 'Alta']];
export const PRIO_COLOR = ['', '#64d2ff', '#ff9f0a', '#ff453a'];

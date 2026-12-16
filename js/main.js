import { state, ui, commit, onChange, actions, ensureDay, dkey, $, ic, esc, openSheet, closeSheet } from './core.js';
import * as focus from './focus.js';
import * as music from './music.js';
import { startMonitor, paintMonitor } from './monitor.js';
import * as V from './views.js';
import { applyTheme, applyScale } from './themes.js';
import { initSync, readCfgFrom } from './sync.js';
import { toast } from './core.js';
import { initOutlook } from './outlook.js';
import { initFeed } from './feed.js';

const VIEWS = {
  today: { label: 'Hoje', icon: 'sun', render: V.viewToday },
  week: { label: 'Semana', icon: 'calendar', render: V.viewWeek, mount: V.mountWeek },
  tasks: { label: 'Tarefas', icon: 'tasks', render: V.viewTasks },
  habits: { label: 'Hábitos', icon: 'habits', render: V.viewHabits },
  notes: { label: 'Notas', icon: 'notes', render: V.viewNotes },
  focus: { label: 'Foco', icon: 'focus', render: V.viewFocus },
  goals: { label: 'Metas', icon: 'goals', render: V.viewGoals },
  review: { label: 'Revisão', icon: 'review', render: V.viewReview },
  music: { label: 'Música', icon: 'music', render: music.renderMusicView, mount: music.mountMusic },
  system: { label: 'Seu PC', icon: 'system', render: V.viewSystem },
  panel: { label: 'Painel', icon: 'panel', render: V.viewPanel },
  settings: { label: 'Ajustes', icon: 'settings', render: V.viewSettings },
};
const PRIMARY = ['today', 'week', 'tasks', 'habits'];

/* ---------- Navegação ---------- */
function navHtml() {
  const item = (k, cls = '') => `<button class="nav-i ${ui.view === k ? 'on' : ''} ${cls}" data-act="go" data-view="${k}">${ic(VIEWS[k].icon, 24)}<span>${VIEWS[k].label}</span></button>`;
  const more = !PRIMARY.includes(ui.view) ? ' on' : '';
  return `<div class="brand"><i></i><b>Planner</b></div>
    ${Object.keys(VIEWS).filter(k => k !== 'settings').map(k => item(k, PRIMARY.includes(k) ? '' : 'sec')).join('')}
    <button class="nav-i more${more}" data-act="moreMenu">${ic('more', 24)}<span>Mais</span></button>
    <span class="grow"></span>${item('settings', 'sec foot')}`;
}
actions.moreMenu = () => openSheet({
  title: 'Mais',
  body: `<div class="qa-grid">${Object.keys(VIEWS).filter(k => !PRIMARY.includes(k)).map(k => `<button type="button" class="qa ${ui.view === k ? 'on' : ''}" data-act="go" data-view="${k}">${ic(VIEWS[k].icon, 26)}<span>${VIEWS[k].label}</span></button>`).join('')}</div>`,
});
actions.go = el => {
  closeSheet();
  const v = el.dataset.view;
  if (!VIEWS[v]) return;
  if (location.hash.slice(1) === v) { ui.view = v; render(); } else location.hash = v;
};

function route() {
  const v = location.hash.slice(1);
  ui.view = VIEWS[v] ? v : 'today';
  render();
  const main = $('#view');
  main.scrollTop = 0;
  main.classList.add('enter');
  setTimeout(() => main.classList.remove('enter'), 900);
}
addEventListener('hashchange', route);

let wakeLock = null;
async function setWake(on) {
  try {
    if (on && 'wakeLock' in navigator && !wakeLock) { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', () => { wakeLock = null; }); }
    else if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch { /* ignore */ }
}

/* ---------- Render ---------- */
function render() {
  const v = VIEWS[ui.view];
  document.body.dataset.view = ui.view;
  document.body.classList.toggle('panel-mode', ui.view === 'panel');
  setWake(ui.view === 'panel');
  const main = $('#view');
  const keepScroll = main.dataset.v === ui.view ? main.scrollTop : 0;
  const wkScroll = $('.wk-scroll')?.scrollTop;
  const editing = document.activeElement?.closest?.('#view') && document.activeElement.matches('input,textarea') ? document.activeElement : null;
  main.innerHTML = v.render();
  main.dataset.v = ui.view;
  main.scrollTop = keepScroll;
  if (ui.view === 'week' && wkScroll) { const s = $('.wk-scroll'); if (s) { s.dataset.set = 1; s.scrollTop = wkScroll; } }
  $('#nav').innerHTML = navHtml();
  renderMini();
  v.mount?.();
  paintMonitor(); focus.paint();
  if (ui.view === 'music' || ui.view === 'panel') music.mountMusic();
  void editing;
}
function renderMini() {
  const el = $('#mini');
  const html = music.miniHtml();
  el.hidden = !html || ui.view === 'music' || ui.view === 'panel';
  el.innerHTML = html;
  document.body.classList.toggle('has-mini', !el.hidden);
  music.drawViz();
}
onChange(render);
const onMusicUi = () => { if (ui.view === 'music') music.refreshNow(); else if (ui.view === 'panel') render(); else renderMini(); };
music.onRefresh(onMusicUi);

/* ---------- Delegação de eventos ---------- */
document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  const fn = actions[el.dataset.act];
  if (!fn) return;
  if (el.tagName === 'A') e.preventDefault();
  fn(el, e);
});
document.addEventListener('keydown', e => {
  if (e.key === 'Enter' && e.target.matches('[data-enter]')) { e.preventDefault(); actions[e.target.dataset.enter]?.(e.target); e.target.value = ''; }
  if (e.key === 'Escape') closeSheet();
});

// Campos que salvam sem re-renderizar (não perdem o foco)
document.addEventListener('change', e => {
  const t = e.target;
  if (t.dataset.day) commit(() => { ensureDay(t.dataset.k)[t.dataset.day] = t.value; }, { render: false });
  else if (t.dataset.prio) commit(() => { ensureDay(dkey()).prios[+t.dataset.prio].t = t.value; }, { render: false });
  else if (t.dataset.review) commit(s => { const w = t.dataset.w; s.reviews[w] = { ...(s.reviews[w] || {}), [t.dataset.review]: t.value }; }, { render: false });
  else if (t.dataset.setting) {
    const k = t.dataset.setting;
    commit(s => { s.settings[k] = t.type === 'number' ? Math.max(1, Number(t.value) || 1) : t.value; }, { render: false });
    if (k === 'agentUrl') startMonitor();
    if (['focusMin', 'shortMin', 'longMin'].includes(k) && !state.timer.running) focus.reset();
  } else if (t.matches('[data-timer-task]')) focus.setTask(t.value);
  else if (t.matches('[data-import]')) V.importFile(t);
  else if (t.id === 'music-files') music.onFilesChosen(t, false);
  else if (t.id === 'music-folder') music.onFilesChosen(t, true);
});
document.addEventListener('input', e => {
  const t = e.target;
  if (t.matches('[data-note-title]')) editNote({ title: t.value });
  else if (t.matches('[data-note-body]')) editNote({ body: t.value });
  else if (t.matches('[data-note-q]')) { ui.noteQ = t.value; clearTimeout(editTimer.q); editTimer.q = setTimeout(() => { commit(() => {}); const i = $('[data-note-q]'); i?.focus(); i?.setSelectionRange(i.value.length, i.value.length); }, 200); }
  else if (t.matches('[data-music-q]')) { music.lib.q = t.value; music.refreshLib(); }
  else if (t.matches('input[data-np="seek"]')) music.seekTo(t.value / 1000);
  else if (t.matches('input[data-np="vol"]')) music.setVolume(t.value / 100);
});
const editTimer = {};
function editNote(patch) {
  commit(s => { const n = s.notes.find(x => x.id === ui.noteId); if (n) { Object.assign(n, patch); n.updatedAt = Date.now(); } }, { render: false });
  clearTimeout(editTimer.n);
  // atualiza a lista lateral sem tirar o foco do editor
  editTimer.n = setTimeout(() => {
    const n = state.notes.find(x => x.id === ui.noteId); const row = $(`.nlist .item[data-id="${ui.noteId}"]`);
    if (n && row) row.querySelector('.grow').innerHTML = `<div class="t">${n.pinned ? '📌 ' : ''}${esc(n.title || 'Sem título')}</div><div class="meta">${esc((n.body || '').slice(0, 70)) || 'Vazia'}</div>`;
  }, 300);
}
document.addEventListener('planner:resize', () => { if (!$('#sheet-root').firstChild) render(); });

/* ---------- Relógios ---------- */
setInterval(() => { focus.tick(); }, 250);
setInterval(() => {
  const c = $('[data-clock]');
  if (c) { const d = new Date(); c.textContent = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; }
}, 1000);
setInterval(() => {
  if (ui.view === 'panel') { const r = document.documentElement.style; r.setProperty('--sx', (Math.random() * 6 - 3).toFixed(1) + 'px'); r.setProperty('--sy', (Math.random() * 6 - 3).toFixed(1) + 'px'); }
}, 120000);
setInterval(() => {
  // atualiza "agora" na agenda / linha do tempo sem atrapalhar digitação ou arrasto
  if (!['today', 'week', 'panel'].includes(ui.view)) return;
  if (document.activeElement?.matches('input,textarea,select') || $('#sheet-root').firstChild || $('.wk-ev.drag')) return;
  render();
}, 60000);

/* ---------- Inicialização ---------- */
applyScale();
applyTheme();
if (location.hash.startsWith('#cfg=') && readCfgFrom(location.hash)) {
  history.replaceState(null, '', location.pathname + location.search + '#settings');
  setTimeout(() => toast('Projeto configurado. Entre com e-mail e senha em Ajustes.'), 900);
}
initSync({ structure: () => commit(() => {}) });
initOutlook(() => render());
initFeed(() => render());
music.initMusic(onMusicUi);
startMonitor();
route();
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

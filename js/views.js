// Telas do planner. Cada view devolve HTML; as ações ficam registradas em `actions`.
import {
  state, ui, commit, ensureDay, getDay, actions, esc, ic, ringSvg, uid, dkey, fromKey, addDays, startOfWeek, fmt, pad, toMin, fromMin, clamp,
  openSheet, confirmSheet, toast, dueInfo, PRIO, PRIO_COLOR, COLORS, exportData, importData, $, $$,
} from './core.js';
import * as focus from './focus.js';
import * as music from './music.js';
import { mon, restartMonitor } from './monitor.js';
const isWin = /Windows/i.test(navigator.userAgent);
const agentBtn = (cls = 'btn') => isWin ? `<button class="${cls}" data-act="agentStart">Iniciar agente</button>` : '';
import { renderSyncCard } from './sync.js';
import { feedCard } from './feed.js';
import { allEvents, ext, mirror, removeRemote, patchExt, renderOutlookCard } from './outlook.js';
import { THEMES, ACCENTS, SCALES, themeById, resolveTheme, applyTheme, applyScale, computeScale } from './themes.js';

const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
const todayKey = () => dkey();

/* =============== TAREFAS (helpers) =============== */
const openTasks = () => state.tasks.filter(t => !t.done);
const goalName = id => state.goals.find(g => g.id === id)?.title || '';

function taskItem(t, { showProject = true } = {}) {
  const due = dueInfo(t.due);
  const meta = [
    due && !t.done ? `<span class="tag ${due.cls}">${due.label}</span>` : '',
    showProject && t.project ? `<span class="tag">${esc(t.project)}</span>` : '',
    t.goalId && goalName(t.goalId) ? `<span class="tag goal">${ic('goals', 12)} ${esc(goalName(t.goalId))}</span>` : '',
  ].join('');
  return `<div class="item ${t.done ? 'done' : ''}">
    <button class="check ${t.done ? 'on' : ''}" data-act="toggleTask" data-id="${t.id}" aria-label="Concluir">${ic('check', 16)}</button>
    <div class="grow" data-act="editTask" data-id="${t.id}"><div class="t">${PRIO_COLOR[t.prio] ? `<i class="pdot" style="background:${PRIO_COLOR[t.prio]}"></i>` : ''}${esc(t.title)}</div>${meta ? `<div class="meta">${meta}</div>` : ''}</div></div>`;
}
const sortTasks = (a, b) => (a.due || '9999').localeCompare(b.due || '9999') || (b.prio - a.prio) || a.createdAt - b.createdAt;

function taskSheet(t) {
  const isNew = !t.id;
  openSheet({
    title: isNew ? 'Nova tarefa' : 'Editar tarefa',
    values: { ...t, prio: String(t.prio || 0) },
    fields: [
      { name: 'title', label: 'Tarefa', required: true, placeholder: 'O que precisa ser feito?' },
      { name: 'due', label: 'Prazo', type: 'date', half: true },
      { name: 'prio', label: 'Prioridade', type: 'select', options: PRIO, half: true },
      { name: 'project', label: 'Projeto', placeholder: 'Ex.: Casa, Trabalho, Estudos', list: 'projects' },
      { name: 'goalId', label: 'Meta', type: 'select', options: [['', 'Nenhuma'], ...state.goals.map(g => [g.id, g.title])] },
    ],
    body: `<datalist id="projects">${[...new Set(state.tasks.map(x => x.project).filter(Boolean))].map(p => `<option value="${esc(p)}">`).join('')}</datalist>`,
    onSubmit: d => commit(s => {
      const clean = { title: d.title.trim(), due: d.due || '', prio: +d.prio || 0, project: (d.project || '').trim(), goalId: d.goalId || '' };
      if (isNew) s.tasks.push({ id: uid(), done: false, doneAt: 0, createdAt: Date.now(), ...clean });
      else Object.assign(s.tasks.find(x => x.id === t.id), clean);
    }),
    onDelete: isNew ? null : () => commit(s => { s.tasks = s.tasks.filter(x => x.id !== t.id); }),
  });
}
actions.newTask = () => taskSheet({ due: ui.view === 'today' ? todayKey() : '', prio: 0, project: ui.project || '' });
actions.editTask = el => { const t = state.tasks.find(x => x.id === el.dataset.id); if (t) taskSheet(t); };
actions.toggleTask = el => commit(s => { const t = s.tasks.find(x => x.id === el.dataset.id); t.done = !t.done; t.doneAt = t.done ? Date.now() : 0; });
actions.addTask = el => {
  const title = el.value.trim();
  if (!title) return;
  commit(s => s.tasks.push({ id: uid(), title, done: false, doneAt: 0, createdAt: Date.now(), due: el.dataset.due === 'today' ? todayKey() : '', prio: 0, project: ui.project || '', goalId: '' }));
  setTimeout(() => $(`[data-enter="addTask"]`)?.focus(), 30);
};

/* =============== HOJE =============== */
export function viewToday() {
  const now = new Date(), k = todayKey(), day = getDay(k), h = now.getHours();
  const greet = h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite';
  const name = state.settings.name ? `, ${esc(state.settings.name)}` : '';
  const tasks = openTasks().filter(t => t.due && t.due <= k).sort(sortTasks);
  const inbox = openTasks().filter(t => !t.due).sort(sortTasks).slice(0, 5);
  const doneToday = state.tasks.filter(t => t.done && dkey(new Date(t.doneAt)) === k).length;
  const evs = allEvents().filter(e => e.date === k).sort((a, b) => a.start.localeCompare(b.start));
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const st = focus.todayStats();
  const habitRings = state.habits.map(hb => {
    const done = !!hb.log[k];
    return `<button class="hab-mini ${done ? 'on' : ''}" data-act="toggleHabit" data-id="${hb.id}" data-k="${k}" style="--c:${hb.color}"><span class="em">${esc(hb.emoji || '•')}</span><small>${esc(hb.name)}</small></button>`;
  }).join('') || '<p class="muted">Crie hábitos na aba Hábitos.</p>';
  const prios = day.prios.map((p, i) => `<div class="item prio ${p.d ? 'done' : ''}"><button class="check ${p.d ? 'on' : ''}" data-act="togglePrio" data-i="${i}" aria-label="Concluir">${ic('check', 16)}</button><input class="plain grow" data-prio="${i}" value="${esc(p.t)}" placeholder="Prioridade ${i + 1}"></div>`).join('');
  const moods = ['😞', '😕', '😐', '🙂', '😄'].map((m, i) => `<button class="mood ${day.mood === i + 1 ? 'on' : ''}" data-act="setMood" data-v="${i + 1}" aria-label="Humor ${i + 1}">${m}</button>`).join('');
  return `<header class="page-head"><div><p class="eyebrow">${cap(fmt(now, { weekday: 'long', day: 'numeric', month: 'long' }))}</p><h1>${greet}${name}</h1></div>
    <div class="head-stats"><span class="pill">${doneToday} concluída${doneToday === 1 ? '' : 's'} hoje</span><span class="pill">${st.minutes} min de foco</span></div></header>
  <div class="grid">
    <section class="card glass span2 hero"><h3>Foco do dia</h3><input class="plain big" data-day="focus" data-k="${k}" value="${esc(day.focus)}" placeholder="Qual é a coisa mais importante de hoje?">
      <div class="prios">${prios}</div></section>
    <section class="card glass timer-card"><h3>Pomodoro <span class="muted" data-timer-mode></span></h3>
      <div class="timer-mini"><div class="ring-wrap">${ringSvg(0, { attr: 'data-timer-ring' })}<b data-timer-text>25:00</b></div>
      <div class="col"><button class="btn primary" data-act="timerToggle" data-timer-btn>Iniciar</button><button class="btn ghost" data-act="go" data-view="focus">Abrir</button></div></div></section>
    <section class="card glass"><div class="card-head"><h3>Agenda de hoje</h3><button class="icon-btn" data-act="newEvent" data-date="${k}" aria-label="Novo evento">${ic('plus', 18)}</button></div>
      <div class="list">${evs.map(e => {
    const live = toMin(e.start) <= nowMin && nowMin < toMin(e.end);
    return `<div class="item ev ${live ? 'live' : ''}" data-act="editEvent" data-id="${e.id}" style="--c:${e.color}"><i class="bar-c"></i><div class="grow"><div class="t">${esc(e.title)}</div><div class="meta">${e.start} – ${e.end}${live ? ' · agora' : ''}</div></div></div>`;
  }).join('') || '<p class="muted pad">Nada agendado. Dia livre.</p>'}</div></section>
    ${feedCard()}
    <section class="card glass"><h3>Agenda Outlook</h3><p class="muted">Seus compromissos do Outlook/Teams: próximo evento, horários livres e horas em reunião.</p>
      <a class="btn primary" href="${esc(state.settings.outlookUrl || 'https://claude.ai/artifact/9qWg6jh6qkdeqQQFRffTnS')}" target="_blank" rel="noopener">Abrir agenda Outlook</a></section>
    <section class="card glass span2"><div class="card-head"><h3>Tarefas de hoje</h3><button class="icon-btn" data-act="newTask" aria-label="Nova tarefa">${ic('plus', 18)}</button></div>
      <input class="quick" data-enter="addTask" data-due="today" placeholder="Adicionar tarefa para hoje e dar Enter…">
      <div class="list">${tasks.map(t => taskItem(t)).join('') || '<p class="muted pad">Nenhuma tarefa para hoje.</p>'}</div>
      ${inbox.length ? `<h4>Inbox</h4><div class="list">${inbox.map(t => taskItem(t)).join('')}</div>` : ''}</section>
    <section class="card glass"><h3>Hábitos de hoje</h3><div class="hab-row">${habitRings}</div></section>
    <section class="card glass"><div class="card-head"><h3>Seu PC</h3><span class="muted" data-mon-status></span></div>
      ${agentBtn('btn if-off')}
      <div class="mon-mini">${['cpu', 'mem', 'gpu'].map(m => `<div class="gauge"><div class="ring-wrap sm">${ringSvg(0, { attr: `data-mon-ring="${m}"`, color: m === 'mem' ? '#bf5af2' : m === 'gpu' ? '#30d158' : 'var(--accent)' })}<b data-mon="${m}">—</b></div><small>${m === 'mem' ? 'RAM' : m.toUpperCase()}</small></div>`).join('')}</div>
      <canvas class="spark" data-spark="cpu"></canvas></section>
    <section class="card glass"><h3>Diário</h3><input class="plain" data-day="journal" data-k="${k}" value="${esc(day.journal)}" placeholder="Uma linha sobre o seu dia…"><div class="moods">${moods}</div></section>
  </div>`;
}
actions.togglePrio = el => commit(s => { const p = ensureDay(todayKey()).prios[+el.dataset.i]; p.d = !p.d; });
actions.setMood = el => commit(s => { const d = ensureDay(todayKey()); d.mood = d.mood === +el.dataset.v ? 0 : +el.dataset.v; });
actions.timerToggle = () => focus.toggle();

/* =============== SEMANA =============== */
const HH = 52, H0 = 6, H1 = 24;
const rem = px => (px / 16) + 'rem';
function eventSheet(e) {
  const isNew = !e.id, newId = isNew ? uid() : e.id;
  openSheet({
    title: isNew ? 'Novo evento' : 'Editar evento', values: e,
    fields: [
      { name: 'title', label: 'Título', required: true },
      { name: 'date', label: 'Dia', type: 'date', required: true },
      { name: 'start', label: 'Início', type: 'time', half: true, required: true },
      { name: 'end', label: 'Fim', type: 'time', half: true, required: true },
      { name: 'color', label: 'Cor', type: 'color' },
    ],
    onSubmit: d => { commit(s => {
      let end = d.end; if (toMin(end) <= toMin(d.start)) end = fromMin(Math.min(1439, toMin(d.start) + 30));
      const v = { title: d.title.trim(), date: d.date, start: d.start, end, color: d.color };
      if (isNew) s.events.push({ id: newId, ...v }); else Object.assign(s.events.find(x => x.id === e.id), v);
    }); mirror(newId); },
    onDelete: isNew ? null : () => { const ol = e.ol; commit(s => { s.events = s.events.filter(x => x.id !== e.id); }); removeRemote(ol); },
  });
}
actions.newEvent = el => {
  const start = el?.dataset?.start || fromMin(Math.max(toMin(`${new Date().getHours() + 1}:00`), 6 * 60));
  eventSheet({ title: '', date: el?.dataset?.date || todayKey(), start, end: fromMin(toMin(start) + 60), color: COLORS[0] });
};
function extSheet(x) {
  if (x.feed) { openSheet({ title: x.title, body: `<p>${x.date} · ${x.start}–${x.end}</p>${x.loc ? `<p class="muted">${esc(x.loc)}</p>` : ''}<p class="muted">Evento do Outlook trazido pelo Claude. Para mudar, edite no Outlook.</p>` }); return; }
  const safe = u => typeof u === 'string' && u.startsWith('https://');
  openSheet({
    title: 'Evento do Outlook', values: x,
    fields: [
      { name: 'title', label: 'Título', required: true }, { name: 'date', label: 'Dia', type: 'date', required: true },
      { name: 'start', label: 'Início', type: 'time', half: true, required: true }, { name: 'end', label: 'Fim', type: 'time', half: true, required: true },
    ],
    body: `<div class="row gap wrap">${safe(x.join) ? `<a class="btn primary" href="${esc(x.join)}" target="_blank" rel="noopener">Entrar no Teams</a>` : ''}${safe(x.link) ? `<a class="btn" href="${esc(x.link)}" target="_blank" rel="noopener">Abrir no Outlook</a>` : ''}</div>`,
    onSubmit: d => { const end = toMin(d.end) <= toMin(d.start) ? fromMin(Math.min(1439, toMin(d.start) + 30)) : d.end; patchExt(x, { title: d.title.trim(), date: d.date, start: d.start, end }); },
    onDelete: async () => { if (await confirmSheet('Excluir do Outlook? Convidados serão avisados.', 'Excluir')) removeRemote(x.olId); },
  });
}
actions.editEvent = el => { const e = allEvents().find(x => x.id === el.dataset.id); if (!e) return; if (e.ext) extSheet(e); else eventSheet(e); };
actions.weekPrev = () => { ui.weekOff--; commit(() => {}); };
actions.weekNext = () => { ui.weekOff++; commit(() => {}); };
actions.weekToday = () => { ui.weekOff = 0; commit(() => {}); };
actions.wkSlot = (el, e) => {
  if (e.target.closest('.wk-ev')) return;
  const rc = el.getBoundingClientRect(), pxh = rc.height / (H1 - H0);
  const min = Math.floor(((e.clientY - rc.top) / pxh * 60 + H0 * 60) / 30) * 30;
  actions.newEvent({ dataset: { date: el.dataset.date, start: fromMin(clamp(min, H0 * 60, 23 * 60)) } });
};

export function viewWeek() {
  const mon0 = addDays(startOfWeek(new Date()), ui.weekOff * 7), k = todayKey(), now = new Date();
  const days = [...Array(7)].map((_, i) => addDays(mon0, i));
  const hours = [...Array(H1 - H0)].map((_, i) => `<div class="wk-h" style="height:${rem(HH)}"><span>${pad(H0 + i)}:00</span></div>`).join('');
  const cols = days.map(d => {
    const key = dkey(d), evs = allEvents().filter(e => e.date === key);
    const dueT = openTasks().filter(t => t.due === key);
    const nowLine = key === k && now.getHours() >= H0 ? `<i class="wk-now" style="top:${rem(((now.getHours() * 60 + now.getMinutes()) / 60 - H0) * HH)}"></i>` : '';
    return `<div class="wk-col ${key === k ? 'today' : ''}" data-act="wkSlot" data-date="${key}" style="height:${rem((H1 - H0) * HH)}">
      ${evs.map(e => {
      const top = (toMin(e.start) / 60 - H0) * HH, hgt = Math.max(24, (toMin(e.end) - toMin(e.start)) / 60 * HH - 2);
      return `<div class="wk-ev" data-id="${e.id}"${e.ext ? ' data-ext="1"' : ''} style="top:${rem(top)};height:${rem(hgt)};--c:${e.color}"><b>${esc(e.title)}</b><small>${e.start}–${e.end}</small>${e.ext ? '' : '<i class="rs"></i>'}</div>`;
    }).join('')}${nowLine}</div>`;
  }).join('');
  const heads = days.map(d => {
    const key = dkey(d), due = openTasks().filter(t => t.due === key);
    return `<div class="wk-head ${key === k ? 'today' : ''}"><small>${cap(fmt(d, { weekday: 'short' }).replace('.', ''))}</small><b>${d.getDate()}</b>${due.length ? `<span class="due-chip" data-act="go" data-view="tasks" title="${due.length} tarefa(s)">${due.length} tarefa${due.length > 1 ? 's' : ''}</span>` : '<span class="due-chip empty"></span>'}</div>`;
  }).join('');
  const label = `${fmt(mon0, { day: 'numeric', month: 'short' }).replace('.', '')} – ${fmt(addDays(mon0, 6), { day: 'numeric', month: 'short', year: 'numeric' }).replace('.', '')}`;
  return `<header class="page-head"><div><p class="eyebrow">Semana</p><h1>${label}</h1></div>
    <div class="row gap"><button class="icon-btn glass" data-act="weekPrev" aria-label="Anterior">${ic('back', 18)}</button><button class="btn" data-act="weekToday">Hoje</button><button class="icon-btn glass" data-act="weekNext" aria-label="Próxima">${ic('chev', 18)}</button><button class="btn primary" data-act="newEvent">${ic('plus', 16)} Evento</button></div></header>
  <section class="card glass wk"><div class="wk-scroll"><div class="wk-grid"><div class="wk-gutter"><div class="wk-head sp"></div></div>${heads}
    <div class="wk-gutter">${hours}</div>${cols}</div></div></section>`;
}
export function mountWeek() {
  const sc = $('.wk-scroll');
  const col0 = $('.wk-col'), pxh = col0 ? col0.offsetHeight / (H1 - H0) : HH;
  if (sc && !sc.dataset.set) { sc.dataset.set = 1; sc.scrollTop = Math.max(0, ((Math.min(new Date().getHours(), 20) - 1) - H0) * pxh); }
  $$('.wk-ev').forEach(el => { if (el.dataset.ext) el.addEventListener('click', () => { const x = allEvents().find(v => v.id === el.dataset.id); if (x) extSheet(x); }); else el.addEventListener('pointerdown', onEvDown); });
}
function onEvDown(e) {
  const el = e.currentTarget, id = el.dataset.id, ev = state.events.find(x => x.id === id);
  if (!ev) return;
  const resize = e.target.classList.contains('rs');
  const cols = $$('.wk-col'), rects = cols.map(c => c.getBoundingClientRect());
  const orig = cols.findIndex(c => c.contains(el)), sx = e.clientX, sy = e.clientY;
  const dur = toMin(ev.end) - toMin(ev.start), h0 = el.offsetHeight, pxh = rects[0].height / (H1 - H0);
  let moved = false, dMin = 0, ci = orig;
  el.setPointerCapture(e.pointerId);
  const move = m => {
    const dx = m.clientX - sx, dy = m.clientY - sy;
    if (!moved && Math.hypot(dx, dy) < 6) return;
    moved = true; el.classList.add('drag');
    dMin = Math.round(dy / pxh * 60 / 15) * 15;
    if (resize) { el.style.height = Math.max(pxh * .35, h0 + dMin / 60 * pxh) + 'px'; return; }
    const c = rects.findIndex(r => m.clientX >= r.left && m.clientX < r.right); if (c >= 0) ci = c;
    el.style.transform = `translate(${rects[ci].left - rects[orig].left}px,${dMin / 60 * pxh}px)`;
  };
  const up = () => {
    el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up);
    if (!moved) { eventSheet(ev); return; }
    commit(s => {
      const t = s.events.find(x => x.id === id);
      if (resize) t.end = fromMin(clamp(toMin(t.end) + dMin, toMin(t.start) + 15, 1439));
      else { const ns = clamp(toMin(t.start) + dMin, 0, 1440 - dur); t.start = fromMin(ns); t.end = fromMin(ns + dur); t.date = cols[ci].dataset.date; }
    });
    mirror(id);
  };
  el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
}

/* =============== TAREFAS =============== */
const FILTERS = [['inbox', 'Inbox'], ['today', 'Hoje'], ['next', 'Próximas'], ['all', 'Todas'], ['done', 'Concluídas']];
export function viewTasks() {
  const k = todayKey();
  const projects = [...new Set(state.tasks.map(t => t.project).filter(Boolean))].sort();
  let list = state.tasks.filter(t => !ui.project || t.project === ui.project);
  switch (ui.taskFilter) {
    case 'inbox': list = list.filter(t => !t.done && !t.due); break;
    case 'today': list = list.filter(t => !t.done && t.due && t.due <= k); break;
    case 'next': list = list.filter(t => !t.done && t.due && t.due > k); break;
    case 'done': list = list.filter(t => t.done).sort((a, b) => b.doneAt - a.doneAt); break;
    default: list = list.filter(t => !t.done);
  }
  if (ui.taskFilter !== 'done') list.sort(sortTasks);
  const count = f => state.tasks.filter(t => !t.done && (f === 'inbox' ? !t.due : f === 'today' ? t.due && t.due <= k : f === 'next' ? t.due && t.due > k : f === 'all')).length;
  return `<header class="page-head"><div><p class="eyebrow">${openTasks().length} em aberto</p><h1>Tarefas</h1></div><button class="btn primary" data-act="newTask">${ic('plus', 16)} Nova</button></header>
  <div class="seg">${FILTERS.map(([f, l]) => `<button class="${ui.taskFilter === f ? 'on' : ''}" data-act="taskFilter" data-f="${f}">${l}${f !== 'done' ? `<sup>${count(f)}</sup>` : ''}</button>`).join('')}</div>
  ${projects.length ? `<div class="chips"><span class="chip ${!ui.project ? 'on' : ''}" data-act="taskProject" data-p="">Todos</span>${projects.map(p => `<span class="chip ${ui.project === p ? 'on' : ''}" data-act="taskProject" data-p="${esc(p)}">${esc(p)}</span>`).join('')}</div>` : ''}
  <section class="card glass"><input class="quick" data-enter="addTask" data-due="${ui.taskFilter === 'today' ? 'today' : ''}" placeholder="Nova tarefa e Enter…">
    <div class="list">${list.map(t => taskItem(t)).join('') || '<div class="empty-state">' + ic('tasks', 40) + '<p>Nada por aqui.</p></div>'}</div></section>`;
}
actions.taskFilter = el => { ui.taskFilter = el.dataset.f; commit(() => {}); };
actions.taskProject = el => { ui.project = el.dataset.p; commit(() => {}); };

/* =============== HÁBITOS =============== */
const streak = h => { let d = new Date(), n = 0; if (!h.log[dkey(d)]) d = addDays(d, -1); while (h.log[dkey(d)]) { n++; d = addDays(d, -1); } return n; };
const weekDone = h => { const m = startOfWeek(new Date()); let n = 0; for (let i = 0; i < 7; i++) if (h.log[dkey(addDays(m, i))]) n++; return n; };
function habitSheet(h) {
  const isNew = !h.id;
  openSheet({
    title: isNew ? 'Novo hábito' : 'Editar hábito', values: { ...h, target: h.target || 5 },
    fields: [
      { name: 'name', label: 'Nome', required: true, placeholder: 'Ex.: Beber 2L de água' },
      { name: 'emoji', label: 'Emoji', half: true, placeholder: '💧' },
      { name: 'target', label: 'Meta (dias/semana)', type: 'number', min: 1, max: 7, half: true },
      { name: 'color', label: 'Cor', type: 'color' },
    ],
    onSubmit: d => commit(s => {
      const v = { name: d.name.trim(), emoji: (d.emoji || '').trim().slice(0, 4), target: clamp(+d.target || 5, 1, 7), color: d.color };
      if (isNew) s.habits.push({ id: uid(), log: {}, ...v }); else Object.assign(s.habits.find(x => x.id === h.id), v);
    }),
    onDelete: isNew ? null : () => commit(s => { s.habits = s.habits.filter(x => x.id !== h.id); }),
  });
}
actions.newHabit = () => habitSheet({ name: '', emoji: '', target: 5, color: COLORS[1] });
actions.editHabit = el => habitSheet(state.habits.find(h => h.id === el.dataset.id));
actions.toggleHabit = el => commit(s => { const h = s.habits.find(x => x.id === el.dataset.id), k = el.dataset.k; if (h.log[k]) delete h.log[k]; else h.log[k] = 1; });

export function viewHabits() {
  const mon0 = startOfWeek(new Date()), days = [...Array(7)].map((_, i) => addDays(mon0, i)), t = todayKey();
  const cards = state.habits.map(h => {
    const wd = weekDone(h), pct = wd / h.target;
    return `<section class="card glass habit" style="--c:${h.color}">
      <div class="habit-top"><div class="ring-wrap sm">${ringSvg(pct, { color: h.color })}<b>${esc(h.emoji || '•')}</b></div>
        <div class="grow" data-act="editHabit" data-id="${h.id}"><h3>${esc(h.name)}</h3><p class="muted">${wd}/${h.target} esta semana · 🔥 ${streak(h)} dia${streak(h) === 1 ? '' : 's'}</p></div></div>
      <div class="week-dots">${days.map(d => { const k = dkey(d); return `<button class="wd ${h.log[k] ? 'on' : ''} ${k === t ? 'today' : ''}" data-act="toggleHabit" data-id="${h.id}" data-k="${k}" ${k > t ? 'disabled' : ''}><small>${cap(fmt(d, { weekday: 'narrow' }))}</small><span>${d.getDate()}</span></button>`; }).join('')}</div></section>`;
  }).join('');
  const total = state.habits.reduce((a, h) => a + Math.min(1, weekDone(h) / h.target), 0);
  return `<header class="page-head"><div><p class="eyebrow">${state.habits.length ? Math.round(total / state.habits.length * 100) + '% das metas da semana' : 'Constância'}</p><h1>Hábitos</h1></div><button class="btn primary" data-act="newHabit">${ic('plus', 16)} Novo</button></header>
  <div class="grid">${cards || `<div class="empty-state card glass span2">${ic('habits', 40)}<p>Crie seu primeiro hábito para acompanhar a semana.</p></div>`}</div>`;
}

/* =============== NOTAS / DIÁRIO =============== */
actions.noteTab = el => { ui.noteTab = el.dataset.t; commit(() => {}); };
actions.newNote = () => { const id = uid(); commit(s => s.notes.push({ id, title: '', body: '', pinned: false, updatedAt: Date.now() })); ui.noteId = id; commit(() => {}); setTimeout(() => $('[data-note-title]')?.focus(), 50); };
actions.openNote = el => { ui.noteId = el.dataset.id; commit(() => {}); };
actions.noteBack = () => { ui.noteId = null; commit(() => {}); };
actions.notePin = () => commit(s => { const n = s.notes.find(x => x.id === ui.noteId); if (n) n.pinned = !n.pinned; });
actions.noteDelete = async () => {
  if (!(await confirmSheet('Excluir esta nota?', 'Excluir'))) return;
  commit(s => { s.notes = s.notes.filter(x => x.id !== ui.noteId); }); ui.noteId = null; commit(() => {});
};
export function viewNotes() {
  const q = ui.noteQ.toLowerCase();
  const notes = state.notes.filter(n => !q || (n.title + n.body).toLowerCase().includes(q)).sort((a, b) => (b.pinned - a.pinned) || b.updatedAt - a.updatedAt);
  const sel = state.notes.find(n => n.id === ui.noteId);
  const head = `<header class="page-head"><div><p class="eyebrow">${state.notes.length} nota${state.notes.length === 1 ? '' : 's'}</p><h1>${ui.noteTab === 'notes' ? 'Notas' : 'Diário'}</h1></div>${ui.noteTab === 'notes' ? `<button class="btn primary" data-act="newNote">${ic('plus', 16)} Nova</button>` : ''}</header>
  <div class="seg"><button class="${ui.noteTab === 'notes' ? 'on' : ''}" data-act="noteTab" data-t="notes">Notas</button><button class="${ui.noteTab === 'journal' ? 'on' : ''}" data-act="noteTab" data-t="journal">Diário</button></div>`;
  if (ui.noteTab === 'journal') {
    const entries = Object.entries(state.days).filter(([, d]) => d.journal || d.focus).sort((a, b) => b[0].localeCompare(a[0]));
    return head + `<section class="card glass"><div class="list">${entries.map(([k, d]) => `<div class="item"><div class="jd"><b>${fromKey(k).getDate()}</b><small>${fmt(fromKey(k), { month: 'short' }).replace('.', '')}</small></div><div class="grow"><div class="t">${esc(d.journal || '—')}</div>${d.focus ? `<div class="meta">Foco: ${esc(d.focus)}</div>` : ''}</div><span class="mood-s">${['', '😞', '😕', '😐', '🙂', '😄'][d.mood] || ''}</span></div>`).join('') || '<div class="empty-state"><p>Escreva uma linha sobre o dia na tela Hoje.</p></div>'}</div></section>`;
  }
  return head + `<div class="notes ${sel ? 'has-sel' : ''}">
    <section class="card glass nlist"><label class="search">${ic('search', 18)}<input type="search" data-note-q placeholder="Buscar notas" value="${esc(ui.noteQ)}"></label>
      <div class="list">${notes.map(n => `<div class="item ${n.id === ui.noteId ? 'sel' : ''}" data-act="openNote" data-id="${n.id}"><div class="grow"><div class="t">${n.pinned ? '📌 ' : ''}${esc(n.title || 'Sem título')}</div><div class="meta">${esc((n.body || '').slice(0, 70)) || 'Vazia'}</div></div></div>`).join('') || '<p class="muted pad">Nenhuma nota.</p>'}</div></section>
    <section class="card glass neditor">${sel ? `<div class="row between"><button class="icon-btn only-small" data-act="noteBack" aria-label="Voltar">${ic('back', 18)}</button><span class="grow"></span><button class="icon-btn ${sel.pinned ? 'on' : ''}" data-act="notePin" aria-label="Fixar">${ic('star', 18)}</button><button class="icon-btn" data-act="noteDelete" aria-label="Excluir">${ic('trash', 18)}</button></div>
      <input class="plain big" data-note-title value="${esc(sel.title)}" placeholder="Título">
      <textarea class="plain area" data-note-body placeholder="Escreva aqui…">${esc(sel.body)}</textarea>` : `<div class="empty-state">${ic('notes', 40)}<p>Selecione ou crie uma nota.</p></div>`}</section></div>`;
}

/* =============== FOCO =============== */
export function viewFocus() {
  const t = state.timer, st = focus.todayStats();
  const week = [...Array(7)].map((_, i) => { const d = addDays(new Date(), i - 6), k = dkey(d); return { d, min: state.focusLog.filter(x => x.date === k).reduce((a, b) => a + b.min, 0) }; });
  const max = Math.max(60, ...week.map(w => w.min));
  const tasks = openTasks().sort(sortTasks);
  return `<header class="page-head"><div><p class="eyebrow">Pomodoro</p><h1>Foco</h1></div></header>
  <div class="grid focus-grid">
    <section class="card glass focus-main"><div class="seg">${Object.entries(focus.MODES).map(([m, v]) => `<button class="${t.mode === m ? 'on' : ''}" data-act="timerMode" data-m="${m}">${v.label}</button>`).join('')}</div>
      <div class="ring-wrap xl">${ringSvg(0, { w: 6, attr: 'data-timer-ring' })}<div class="rt"><b data-timer-text>25:00</b><small data-timer-mode></small></div></div>
      <div class="row gap center"><button class="btn primary lg" data-act="timerToggle" data-timer-btn>Iniciar</button><button class="btn lg" data-act="timerReset">Zerar</button><button class="btn lg ghost" data-act="timerSkip">Pular</button></div>
      <label class="field"><span>Trabalhando em</span><select data-timer-task><option value="">— sem tarefa —</option>${tasks.map(x => `<option value="${x.id}" ${t.taskId === x.id ? 'selected' : ''}>${esc(x.title)}</option>`).join('')}</select></label></section>
    <section class="card glass"><h3>Hoje</h3><div class="stats"><div><b>${st.sessions}</b><small>sessões</small></div><div><b>${st.minutes}</b><small>minutos</small></div><div><b>${t.cycles || 0}</b><small>ciclo</small></div></div>
      <h4>Últimos 7 dias</h4><div class="bars">${week.map(w => `<div class="b"><i style="height:${Math.max(4, w.min / max * 100)}%"></i><small>${cap(fmt(w.d, { weekday: 'narrow' }))}</small><em>${w.min || ''}</em></div>`).join('')}</div></section>
    <section class="card glass"><h3>Durações (min)</h3><div class="fields"><label class="field half"><span>Foco</span><input type="number" min="1" max="180" data-setting="focusMin" value="${state.settings.focusMin}"></label><label class="field half"><span>Pausa curta</span><input type="number" min="1" max="60" data-setting="shortMin" value="${state.settings.shortMin}"></label><label class="field half"><span>Pausa longa</span><input type="number" min="1" max="90" data-setting="longMin" value="${state.settings.longMin}"></label></div></section>
  </div>`;
}
actions.timerMode = el => focus.setMode(el.dataset.m);
actions.timerReset = () => focus.reset();
actions.timerSkip = () => focus.skip();

/* =============== METAS =============== */
const goalProgress = g => {
  const ts = state.tasks.filter(t => t.goalId === g.id);
  return ts.length ? { pct: ts.filter(t => t.done).length / ts.length, auto: true, n: ts.length, d: ts.filter(t => t.done).length } : { pct: clamp((+g.progress || 0) / 100, 0, 1), auto: false, n: 0, d: 0 };
};
function goalSheet(g) {
  const isNew = !g.id;
  const q = Math.floor(new Date().getMonth() / 3) + 1;
  openSheet({
    title: isNew ? 'Nova meta' : 'Editar meta', values: g,
    fields: [
      { name: 'title', label: 'Meta', required: true, placeholder: 'Ex.: Ler 12 livros' },
      { name: 'why', label: 'Por quê?', type: 'textarea', rows: 2 },
      { name: 'period', label: 'Período', half: true, placeholder: `T${q} ${new Date().getFullYear()}` },
      { name: 'progress', label: 'Progresso manual (%)', type: 'number', min: 0, max: 100, half: true },
      { name: 'color', label: 'Cor', type: 'color' },
    ],
    onSubmit: d => commit(s => {
      const v = { title: d.title.trim(), why: d.why || '', period: d.period || '', progress: clamp(+d.progress || 0, 0, 100), color: d.color };
      if (isNew) s.goals.push({ id: uid(), ...v }); else Object.assign(s.goals.find(x => x.id === g.id), v);
    }),
    onDelete: isNew ? null : () => commit(s => { s.goals = s.goals.filter(x => x.id !== g.id); s.tasks.forEach(t => { if (t.goalId === g.id) t.goalId = ''; }); }),
  });
}
actions.newGoal = () => { const q = Math.floor(new Date().getMonth() / 3) + 1; goalSheet({ title: '', why: '', period: `T${q} ${new Date().getFullYear()}`, progress: 0, color: COLORS[4] }); };
actions.editGoal = el => goalSheet(state.goals.find(g => g.id === el.dataset.id));
export function viewGoals() {
  const cards = state.goals.map(g => {
    const p = goalProgress(g);
    return `<section class="card glass goal" data-act="editGoal" data-id="${g.id}" style="--c:${g.color}"><div class="ring-wrap md">${ringSvg(p.pct, { color: g.color })}<b>${Math.round(p.pct * 100)}%</b></div>
      <div class="grow"><span class="tag">${esc(g.period || 'Meta')}</span><h3>${esc(g.title)}</h3>${g.why ? `<p class="muted">${esc(g.why)}</p>` : ''}<p class="muted">${p.auto ? `${p.d}/${p.n} tarefas ligadas` : 'Progresso manual — ligue tarefas para calcular sozinho'}</p></div></section>`;
  }).join('');
  return `<header class="page-head"><div><p class="eyebrow">${state.goals.length} meta${state.goals.length === 1 ? '' : 's'}</p><h1>Metas</h1></div><button class="btn primary" data-act="newGoal">${ic('plus', 16)} Nova</button></header>
  <div class="grid">${cards || `<div class="empty-state card glass span2">${ic('goals', 40)}<p>Defina metas do trimestre e ligue tarefas a elas.</p></div>`}</div>`;
}

/* =============== REVISÃO SEMANAL =============== */
actions.reviewPrev = () => { ui.reviewOff--; commit(() => {}); };
actions.reviewNext = () => { if (ui.reviewOff < 0) ui.reviewOff++; commit(() => {}); };
actions.reviewRate = el => commit(s => { const w = dkey(addDays(startOfWeek(new Date()), ui.reviewOff * 7)); s.reviews[w] = { ...(s.reviews[w] || {}), rate: +el.dataset.v }; });
export function viewReview() {
  const m0 = addDays(startOfWeek(new Date()), ui.reviewOff * 7), wk = dkey(m0), end = addDays(m0, 6), r = state.reviews[wk] || {};
  const inW = ts => { const d = new Date(ts); return d >= m0 && d < addDays(m0, 7); };
  const done = state.tasks.filter(t => t.done && inW(t.doneAt)).length;
  const habitPct = state.habits.length ? Math.round(state.habits.reduce((a, h) => { let n = 0; for (let i = 0; i < 7; i++) if (h.log[dkey(addDays(m0, i))]) n++; return a + Math.min(1, n / h.target); }, 0) / state.habits.length * 100) : 0;
  const fmin = state.focusLog.filter(x => { const d = fromKey(x.date); return d >= m0 && d < addDays(m0, 7); }).reduce((a, b) => a + b.min, 0);
  const evs = allEvents().filter(e => { const d = fromKey(e.date); return d >= m0 && d < addDays(m0, 7); }).length;
  const late = openTasks().filter(t => t.due && t.due < dkey()).length;
  const Q = [['wins', 'O que deu certo?', 'Vitórias e coisas das quais você se orgulha'], ['lessons', 'O que aprendi / o que travou?', 'Obstáculos, ajustes necessários'], ['next', 'Foco da próxima semana', 'As 3 coisas que mais importam']];
  return `<header class="page-head"><div><p class="eyebrow">Revisão semanal</p><h1>${fmt(m0, { day: 'numeric', month: 'short' }).replace('.', '')} – ${fmt(end, { day: 'numeric', month: 'short' }).replace('.', '')}</h1></div>
    <div class="row gap"><button class="icon-btn glass" data-act="reviewPrev" aria-label="Semana anterior">${ic('back', 18)}</button><button class="icon-btn glass" data-act="reviewNext" aria-label="Próxima semana" ${ui.reviewOff >= 0 ? 'disabled' : ''}>${ic('chev', 18)}</button></div></header>
  <div class="stat-row"><div class="card glass stat"><b>${done}</b><small>tarefas concluídas</small></div><div class="card glass stat"><b>${habitPct}%</b><small>metas de hábitos</small></div><div class="card glass stat"><b>${fmin}</b><small>min de foco</small></div><div class="card glass stat"><b>${evs}</b><small>eventos</small></div><div class="card glass stat ${late ? 'warn' : ''}"><b>${late}</b><small>atrasadas agora</small></div></div>
  <div class="grid">${Q.map(([k, q, ph]) => `<section class="card glass"><h3>${q}</h3><textarea class="plain area" data-review="${k}" data-w="${wk}" rows="5" placeholder="${ph}">${esc(r[k] || '')}</textarea></section>`).join('')}
    <section class="card glass"><h3>Como foi a semana?</h3><div class="moods big">${[1, 2, 3, 4, 5].map(v => `<button class="mood ${r.rate === v ? 'on' : ''}" data-act="reviewRate" data-v="${v}">${['😞', '😕', '😐', '🙂', '😄'][v - 1]}</button>`).join('')}</div></section></div>`;
}

/* =============== SISTEMA =============== */
export function viewSystem() {
  return `<header class="page-head"><div><p class="eyebrow" data-mon-status>Agente offline</p><h1>Seu PC</h1></div><span class="dot" data-mon-dot></span></header>
  <div class="off-card card glass if-off"><h3>${ic('system', 20)} Conecte o agente</h3><p>O navegador não consegue ler o processamento do PC sozinho. Rode o agente no Windows (um arquivo, sem instalar nada além do Node.js):</p>
    ${isWin ? `<p>Toque para ligar o agente no PC:</p><div class="row gap">${agentBtn('btn primary')}</div><p class="muted">Na primeira vez, rode <b>instalar-botao-agente.bat</b> (uma vez) e permita a abertura do Planner Agente no navegador.</p>` : ''}
    <pre>node agent\\agent.js</pre><p class="muted">Ou dê dois cliques em <b>iniciar-agente.bat</b>. Depois abra <b>http://localhost:7799</b>. O endereço pode ser ajustado em Ajustes.</p></div>
  <div class="grid sys">
    <section class="card glass big-gauge"><div class="card-head"><h3>Processador</h3><span class="muted" data-mon="cputxt"></span></div><div class="g-row"><div class="ring-wrap lg">${ringSvg(0, { attr: 'data-mon-ring="cpu"', w: 8 })}<b data-mon="cpu">—</b></div><canvas class="spark tall" data-spark="cpu"></canvas></div><div class="cores" data-cores></div></section>
    <section class="card glass big-gauge"><div class="card-head"><h3>Memória</h3><span class="muted" data-mon="memtxt"></span></div><div class="g-row"><div class="ring-wrap lg">${ringSvg(0, { attr: 'data-mon-ring="mem"', w: 8, color: '#bf5af2' })}<b data-mon="mem">—</b></div><canvas class="spark tall" data-spark="mem"></canvas></div></section>
    <section class="card glass big-gauge"><div class="card-head"><h3>Placa de vídeo</h3><span class="muted" data-mon="gputxt"></span></div><div class="g-row"><div class="ring-wrap lg">${ringSvg(0, { attr: 'data-mon-ring="gpu"', w: 8, color: '#30d158' })}<b data-mon="gpu">—</b></div><canvas class="spark tall" data-spark="gpu"></canvas></div><p class="muted">Temperatura: <b data-mon="gputemp">—</b></p></section>
    <section class="card glass"><h3>Discos</h3><div data-disks></div><p class="muted">Ligado há <b data-mon="uptime">—</b> · <span data-mon="host"></span></p></section>
  </div>`;
}

/* =============== PAINEL (cockpit) =============== */
export function viewPanel() {
  const now = new Date(), k = todayKey(), day = getDay(k);
  const evs = allEvents().filter(e => e.date === k && toMin(e.end) > now.getHours() * 60 + now.getMinutes()).sort((a, b) => a.start.localeCompare(b.start)).slice(0, 4);
  const tasks = openTasks().filter(t => t.due && t.due <= k).sort(sortTasks).slice(0, 6);
  const prios = day.prios.filter(p => p.t);
  const hb = state.habits.map(h => `<button class="hab-mini ${h.log[k] ? 'on' : ''}" data-act="toggleHabit" data-id="${h.id}" data-k="${k}" style="--c:${h.color}"><span class="em">${esc(h.emoji || '•')}</span></button>`).join('');
  return `<div class="panel">
    <header class="p-top"><div><div class="p-clock" data-clock>${pad(now.getHours())}:${pad(now.getMinutes())}</div><div class="p-date">${cap(fmt(now, { weekday: 'long', day: 'numeric', month: 'long' }))}</div></div>
      <div class="row gap"><span class="pill"><i class="dot" data-mon-dot></i> <span data-mon-status>Agente offline</span></span>${agentBtn('btn if-off')}<button class="icon-btn glass" data-act="themeNext" aria-label="Trocar tema">${ic('settings', 18)}</button><button class="icon-btn glass" data-act="panelFull" aria-label="Tela cheia">${ic('expand', 18)}</button><button class="icon-btn glass" data-act="go" data-view="today" aria-label="Sair do painel">${ic('close', 18)}</button></div></header>
    <section class="card glass p-sys">${[['cpu', 'CPU', 'var(--accent)'], ['mem', 'RAM', '#bf5af2'], ['gpu', 'GPU', '#30d158']].map(([m, l, c]) => `<div class="p-gauge"><div class="ring-wrap lg">${ringSvg(0, { attr: `data-mon-ring="${m}"`, color: c, w: 8 })}<b data-mon="${m}">—</b></div><div class="grow"><h4>${l}</h4><small class="muted" data-mon="${m === 'cpu' ? 'cputxt' : m === 'mem' ? 'memtxt' : 'gputxt'}"></small><canvas class="spark" data-spark="${m}"></canvas></div></div>`).join('')}</section>
    <section class="card glass p-music">${music.hasTrack() ? music.nowHtml('panel') : `<div class="empty-state">${ic('music', 40)}<p>Nada tocando</p><button class="btn" data-act="go" data-view="music">Abrir biblioteca</button></div>`}</section>
    <section class="card glass p-day"><div class="card-head"><h3>Hoje</h3><div class="row gap-s">${hb}</div></div>
      ${day.focus ? `<p class="p-focus">${esc(day.focus)}</p>` : ''}
      ${prios.length ? `<div class="list">${day.prios.map((p, i) => p.t ? `<div class="item prio ${p.d ? 'done' : ''}"><button class="check ${p.d ? 'on' : ''}" data-act="togglePrio" data-i="${i}">${ic('check', 16)}</button><div class="grow"><div class="t">${esc(p.t)}</div></div></div>` : '').join('')}</div>` : ''}
      <h4>Próximos</h4><div class="list">${evs.map(e => `<div class="item ev" style="--c:${e.color}"><i class="bar-c"></i><div class="grow"><div class="t">${esc(e.title)}</div><div class="meta">${e.start} – ${e.end}</div></div></div>`).join('') || '<p class="muted pad">Sem mais eventos hoje.</p>'}</div>
      <h4>Tarefas</h4><div class="list">${tasks.map(t => taskItem(t, { showProject: false })).join('') || '<p class="muted pad">Tudo em dia.</p>'}</div></section>
    <section class="card glass p-timer"><h3>Pomodoro · <span class="muted" data-timer-mode></span></h3><div class="ring-wrap xl">${ringSvg(0, { w: 6, attr: 'data-timer-ring' })}<div class="rt"><b data-timer-text>25:00</b></div></div><div class="row gap center"><button class="btn primary" data-act="timerToggle" data-timer-btn>Iniciar</button><button class="btn" data-act="timerReset">Zerar</button></div></section>
  </div>`;
}
actions.panelFull = () => { document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.().catch(() => toast('Tela cheia indisponível aqui.')); };

/* =============== AJUSTES =============== */
export function viewSettings() {
  const s = state.settings, cur = resolveTheme();
  const tile = (id, name, pv, on) => `<button class="theme-tile ${on ? 'on' : ''}" data-act="setTheme" data-v="${id}" aria-label="${esc(name)}" style="--p0:${pv[0]};--p1:${pv[1]};--c1:${pv[2]};--c2:${pv[3]};--c3:${pv[4]};--ac:${pv[2]}"><div class="pv"><i></i><i></i><i></i><b></b></div><span>${esc(name)}</span></button>`;
  const autoPv = [themeById('oceano').pv, themeById('nuvem').pv];
  const accent = s.accent || cur.accent;
  const eff = computeScale();
  return `<header class="page-head"><div><p class="eyebrow">Planner</p><h1>Ajustes</h1></div></header>
  <div class="grid">
    <section class="card glass span2"><h3>Tema</h3><div class="themes">
      <button class="theme-tile ${s.theme === 'auto' ? 'on' : ''}" data-act="setTheme" data-v="auto" aria-label="Automático" style="--p0:${autoPv[0][0]};--p1:${autoPv[1][1]};--c1:${autoPv[0][2]};--c2:${autoPv[1][3]};--c3:${autoPv[0][4]};--ac:${autoPv[0][2]}"><div class="pv"><i></i><i></i><i></i><b></b></div><span>Automático</span></button>
      ${THEMES.map(t => tile(t.id, t.name, t.pv, s.theme === t.id)).join('')}</div>
      <h4>Cor de destaque</h4><div class="swatches"><button class="sw ${!s.accent ? 'on' : ''}" style="--c:${cur.accent}" data-act="setAccent" data-v="" aria-label="Padrão do tema" title="Padrão do tema"></button>${ACCENTS.map(c => `<button class="sw ${s.accent === c ? 'on' : ''}" style="--c:${c}" data-act="setAccent" data-v="${c}" aria-label="${c}"></button>`).join('')}<label class="sw custom ${s.accent && !ACCENTS.includes(s.accent) ? 'on' : ''}" title="Cor personalizada"><input type="color" data-accent-custom value="${/^#[0-9a-f]{6}$/i.test(accent) ? accent : '#0a84ff'}" aria-label="Cor personalizada"></label></div>
      <label class="field"><span>Seu nome</span><input data-setting="name" value="${esc(s.name)}" placeholder="Para a saudação"></label></section>
    ${renderSyncCard()}
    ${renderOutlookCard()}
    <section class="card glass"><h3>Tamanho da interface</h3><p class="muted">No Automático, o app amplia sozinho em telas grandes (2K, 4K, OLED 3,5K) e continua nítido.</p>
      <div class="seg wrap">${SCALES.map(v => `<button class="${String(s.uiScale) === String(v) ? 'on' : ''}" data-act="setScale" data-v="${v}">${v === 'auto' ? 'Auto' : Math.round(v * 100) + '%'}</button>`).join('')}</div>
      <p class="muted scale-note">Agora: <b>${Math.round(eff * 100)}%</b> · janela ${innerWidth}×${innerHeight} (${(devicePixelRatio || 1).toFixed(2).replace(/\.?0+$/, '')}× de densidade)</p></section>
    <section class="card glass"><h3>Efeitos</h3><div class="seg"><button class="${s.anim !== false ? 'on' : ''}" data-act="setAnim" data-v="1">Fundo animado</button><button class="${s.anim === false ? 'on' : ''}" data-act="setAnim" data-v="0">Fundo parado</button></div>
      <p class="muted">Fundo parado economiza bateria e GPU. O tema <b>OLED preto</b> apaga o fundo por completo, e no Painel a tela se desloca alguns pixels de tempos em tempos para poupar o OLED.</p></section>
    <section class="card glass"><h3>Agenda Outlook</h3><p class="muted">Link da página Agenda Outlook (aberta dentro do Claude). Deixe vazio para usar o padrão.</p>
      <label class="field"><span>URL</span><input data-setting="outlookUrl" value="${esc(s.outlookUrl || '')}" placeholder="https://claude.ai/artifact/9qWg6jh6qkdeqQQFRffTnS"></label></section>
    <section class="card glass"><h3>Agente do PC</h3><p class="muted">Endereço do agente que envia CPU/RAM/GPU. Deixe vazio para usar o padrão (localhost:7799).</p>
      <label class="field"><span>URL do agente</span><input data-setting="agentUrl" value="${esc(s.agentUrl)}" placeholder="http://localhost:7799"></label>
      <div class="row gap">${agentBtn()}<button class="btn" data-act="agentReconnect">Reconectar</button><span class="muted" data-mon-status></span></div></section>
    <section class="card glass"><h3>Dados</h3><p class="muted">Tudo fica salvo neste aparelho. Faça um backup para levar ao outro dispositivo ou guardar. A sincronização em nuvem entra numa próxima etapa.</p>
      <div class="row gap wrap"><button class="btn" data-act="exportData">Exportar backup</button><label class="btn">Importar<input type="file" accept="application/json,.json" data-import hidden></label><button class="btn danger" data-act="resetAll">Apagar tudo</button></div></section>
    <section class="card glass"><h3>Instalar como app</h3><p><b>iPhone / iPad:</b> abra no Safari → botão Compartilhar → <i>Adicionar à Tela de Início</i>.</p><p><b>Windows:</b> abra no Edge ou no Chrome → menu → <i>Instalar Planner</i> (ou o ícone de instalar na barra de endereço).</p></section>
  </div>`;
}
actions.setTheme = el => { commit(s => { s.settings.theme = el.dataset.v; }, { render: false }); applyTheme(); commit(() => {}); };
actions.themeNext = () => {
  const ids = ['auto', ...THEMES.map(t => t.id)], i = ids.indexOf(state.settings.theme);
  const n = ids[(i + 1) % ids.length];
  commit(s => { s.settings.theme = n; }, { render: false }); applyTheme(); commit(() => {});
  toast('Tema: ' + (n === 'auto' ? 'Automático' : themeById(n).name));
};
actions.setAccent = el => { commit(s => { s.settings.accent = el.dataset.v; }, { render: false }); applyTheme(); commit(() => {}); };
actions.setScale = el => { const v = el.dataset.v; commit(s => { s.settings.uiScale = v === 'auto' ? 'auto' : Number(v); }, { render: false }); applyScale(); commit(() => {}); };
actions.setAnim = el => { commit(s => { s.settings.anim = el.dataset.v === '1'; }, { render: false }); applyTheme(); commit(() => {}); };
actions.agentReconnect = () => restartMonitor();
actions.agentStart = () => {
  if (mon.ok) return toast('O agente já está ligado.');
  const a = document.createElement('a'); a.href = 'planner-agente://iniciar'; document.body.append(a); a.click(); a.remove();
  toast('Iniciando o agente…');
  [1500, 3500, 6000, 9000].forEach(t => setTimeout(() => { if (!mon.ok) restartMonitor(); }, t));
  setTimeout(() => toast(mon.ok ? 'Agente ligado.' : 'Não conectou. Rode instalar-botao-agente.bat uma vez e permita a abertura no navegador.'), 10500);
};
actions.exportData = () => exportData();
actions.resetAll = async () => {
  if (!(await confirmSheet('Apagar todos os dados deste aparelho?', 'Apagar tudo'))) return;
  localStorage.removeItem('planner.v1'); location.reload();
};
export function importFile(input) {
  const f = input.files[0]; input.value = '';
  if (!f) return;
  f.text().then(t => { importData(t); toast('Backup importado.'); }).catch(() => toast('Arquivo de backup inválido.'));
}

/* =============== Captura rápida (FAB) =============== */
actions.quickAdd = () => {
  openSheet({
    title: 'Adicionar',
    body: `<div class="qa-grid">${[['newTask', 'tasks', 'Tarefa'], ['newEvent', 'calendar', 'Evento'], ['newNote', 'notes', 'Nota'], ['newHabit', 'habits', 'Hábito'], ['newGoal', 'goals', 'Meta']].map(([a, i, l]) => `<button type="button" class="qa" data-act="qa" data-to="${a}">${ic(i, 26)}<span>${l}</span></button>`).join('')}</div>`,
  });
};
actions.qa = el => {
  const to = el.dataset.to;
  $('#sheet-root').classList.remove('open'); $('#sheet-root').innerHTML = '';
  if (to === 'newNote') { ui.noteTab = 'notes'; ui.view = 'notes'; location.hash = 'notes'; }
  actions[to]({ dataset: {} });
};

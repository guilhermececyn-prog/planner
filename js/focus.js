// Timer de foco (Pomodoro) global: continua rodando em qualquer tela.
import { state, commit, dkey, $$, RING_C, toast } from './core.js';

export const MODES = {
  focus: { label: 'Foco', key: 'focusMin' },
  short: { label: 'Pausa curta', key: 'shortMin' },
  long: { label: 'Pausa longa', key: 'longMin' },
};
export const modeSecs = m => Math.max(1, Number(state.settings[MODES[m].key]) || 25) * 60;
export const remaining = () => {
  const t = state.timer;
  return t.running ? Math.max(0, Math.round((t.endsAt - Date.now()) / 1000)) : t.remaining;
};
export const mmss = s => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;

export function toggle() {
  commit(s => {
    const t = s.timer;
    if (t.running) { t.remaining = Math.max(0, Math.round((t.endsAt - Date.now()) / 1000)); t.running = false; }
    else { if (t.remaining <= 0) t.remaining = modeSecs(t.mode); t.endsAt = Date.now() + t.remaining * 1000; t.running = true; }
  });
  if (state.timer.running && 'Notification' in window && Notification.permission === 'default') Notification.requestPermission().catch(() => {});
}
export function reset() { commit(s => { s.timer.running = false; s.timer.remaining = modeSecs(s.timer.mode); }); }
export function setMode(m) { commit(s => { s.timer.mode = m; s.timer.running = false; s.timer.remaining = modeSecs(m); }); }
export function skip() { finish(false); }
export function setTask(id) { commit(s => { s.timer.taskId = id || ''; }, { render: false }); }

function finish(log = true) {
  const wasFocus = state.timer.mode === 'focus';
  commit(s => {
    const t = s.timer;
    let next = 'focus';
    if (wasFocus) {
      if (log) s.focusLog.push({ date: dkey(), min: Number(s.settings.focusMin) || 25, task: t.taskId || '', at: Date.now() });
      t.cycles = (t.cycles || 0) + 1;
      next = t.cycles % 4 === 0 ? 'long' : 'short';
    }
    t.mode = next; t.running = false; t.remaining = modeSecs(next);
  });
  if (log) { chime(); notify(wasFocus); }
}

function notify(wasFocus) {
  const msg = wasFocus ? 'Sessão de foco concluída. Hora de uma pausa.' : 'Pausa encerrada. Vamos focar?';
  toast(msg);
  try { if ('Notification' in window && Notification.permission === 'granted') new Notification('Planner', { body: msg }); } catch { /* ignore */ }
  navigator.vibrate?.([200, 100, 200]);
}

let actx;
function chime() {
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    [659.25, 880, 1318.5].forEach((f, i) => {
      const o = actx.createOscillator(), g = actx.createGain();
      o.type = 'sine'; o.frequency.value = f;
      const t0 = actx.currentTime + i * 0.16;
      g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.18, t0 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.6);
      o.connect(g).connect(actx.destination); o.start(t0); o.stop(t0 + 0.65);
    });
  } catch { /* ignore */ }
}

export function paint() {
  const t = state.timer, r = remaining(), total = modeSecs(t.mode);
  const txt = mmss(r);
  $$('[data-timer-text]').forEach(e => { if (e.textContent !== txt) e.textContent = txt; });
  $$('[data-timer-ring]').forEach(e => { e.style.strokeDashoffset = (RING_C * (1 - (total ? 1 - r / total : 0))).toFixed(2); });
  $$('[data-timer-mode]').forEach(e => { e.textContent = MODES[t.mode].label; });
  $$('[data-timer-btn]').forEach(e => { const l = t.running ? 'Pausar' : (r < total ? 'Continuar' : 'Iniciar'); if (e.dataset.lbl !== l) { e.dataset.lbl = l; e.textContent = l; } });
  document.title = t.running ? `${txt} · ${MODES[t.mode].label}` : 'Planner';
}

export function tick() {
  const t = state.timer;
  if (t.running && Date.now() >= t.endsAt) finish(true);
  paint();
}

export function todayStats() {
  const k = dkey();
  const list = state.focusLog.filter(x => x.date === k);
  return { sessions: list.length, minutes: list.reduce((a, b) => a + b.min, 0) };
}

// Monitor do PC: recebe métricas do agente local (agent/agent.js) via SSE.
import { state, $$, esc, RING_C } from './core.js';

export const mon = {
  ok: false,
  last: null,
  hist: { cpu: [], mem: [], gpu: [] },
};
const MAX = 90;
let es = null, retry = null, base = '';

export function agentBase() {
  const s = (state.settings.agentUrl || '').trim().replace(/\/$/, '');
  if (s) return s;
  // Se o app está sendo servido pelo próprio agente, usa a mesma origem.
  if (location.port === '7799') return location.origin;
  return 'http://localhost:7799';
}

export function startMonitor() {
  stop();
  base = agentBase();
  try {
    es = new EventSource(base + '/stream');
  } catch { schedule(); return; }
  es.onmessage = ev => {
    try { onSample(JSON.parse(ev.data)); } catch { /* ignore */ }
  };
  es.onerror = () => {
    stop();
    if (mon.ok) { mon.ok = false; paintMonitor(); }
    schedule();
  };
}
export function restartMonitor() { mon.ok = false; mon.last = null; mon.hist = { cpu: [], mem: [], gpu: [] }; startMonitor(); paintMonitor(); }
function stop() { if (es) { es.close(); es = null; } clearTimeout(retry); }
function schedule() { clearTimeout(retry); retry = setTimeout(startMonitor, 5000); }

function push(k, v) { const a = mon.hist[k]; a.push(v); if (a.length > MAX) a.shift(); }
function onSample(s) {
  mon.ok = true; mon.last = s;
  push('cpu', s.cpu.load); push('mem', s.mem.pct); push('gpu', s.gpu ? s.gpu.load : 0);
  paintMonitor();
}

const gb = b => (b / 1024 ** 3).toLocaleString('pt-BR', { maximumFractionDigits: 1 });
const pctTxt = v => `${Math.round(v)}%`;
function uptimeTxt(s) { const d = Math.floor(s / 86400), h = Math.floor(s % 86400 / 3600), m = Math.floor(s % 3600 / 60); return d ? `${d}d ${h}h` : `${h}h ${m}m`; }
const level = v => v >= 90 ? 'var(--danger)' : v >= 75 ? 'var(--warn)' : null;

function setText(sel, txt) { $$(sel).forEach(e => { if (e.textContent !== txt) e.textContent = txt; }); }
function setRing(k, pct) { $$(`[data-mon-ring="${k}"]`).forEach(e => { e.style.strokeDashoffset = (RING_C * (1 - Math.min(1, Math.max(0, pct / 100)))).toFixed(2); const c = level(pct); e.style.stroke = c || ''; }); }

export function spark(canvas, data, color) {
  const dpr = Math.min(3, devicePixelRatio || 1);
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (!w || !h) return;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
  const c = canvas.getContext('2d');
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.clearRect(0, 0, w, h);
  if (data.length < 2) return;
  const step = w / (MAX - 1), x0 = w - (data.length - 1) * step;
  const pts = data.map((v, i) => [x0 + i * step, h - 3 - (Math.min(100, v) / 100) * (h - 6)]);
  const path = () => { c.beginPath(); pts.forEach(([x, y], i) => i ? c.lineTo(x, y) : c.moveTo(x, y)); };
  const g = c.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, color + '66'); g.addColorStop(1, color + '00');
  path(); c.lineTo(w, h); c.lineTo(x0, h); c.closePath(); c.fillStyle = g; c.fill();
  path(); c.strokeStyle = color; c.lineWidth = 2; c.lineJoin = 'round'; c.stroke();
}

const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim() || '#0a84ff';

export function paintMonitor() {
  document.body.classList.toggle('agent-off', !mon.ok);
  const s = mon.last;
  setText('[data-mon-status]', mon.ok ? `Conectado · ${s.host}` : 'Agente offline');
  $$('[data-mon-dot]').forEach(e => e.classList.toggle('on', mon.ok));
  if (!s) {
    ['cpu', 'mem', 'gpu'].forEach(k => { setText(`[data-mon="${k}"]`, '—'); setRing(k, 0); });
    $$('[data-spark]').forEach(cv => spark(cv, [], '#888888'));
    return;
  }
  setText('[data-mon="cpu"]', pctTxt(s.cpu.load));
  setText('[data-mon="mem"]', pctTxt(s.mem.pct));
  setText('[data-mon="memtxt"]', `${gb(s.mem.used)} / ${gb(s.mem.total)} GB`);
  setText('[data-mon="cputxt"]', `${s.cpu.cores.length} threads · ${s.cpu.model}`);
  setText('[data-mon="host"]', s.host);
  setText('[data-mon="uptime"]', uptimeTxt(s.uptime));
  if (s.gpu) {
    setText('[data-mon="gpu"]', pctTxt(s.gpu.load));
    setText('[data-mon="gputxt"]', `${s.gpu.name} · ${(s.gpu.memUsed / 1024).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}/${(s.gpu.memTotal / 1024).toLocaleString('pt-BR', { maximumFractionDigits: 0 })} GB`);
    setText('[data-mon="gputemp"]', s.gpu.temp != null ? `${s.gpu.temp}°C` : '—');
  } else {
    setText('[data-mon="gpu"]', '—'); setText('[data-mon="gputxt"]', 'GPU não detectada (NVIDIA)'); setText('[data-mon="gputemp"]', '—');
  }
  setRing('cpu', s.cpu.load); setRing('mem', s.mem.pct); setRing('gpu', s.gpu ? s.gpu.load : 0);
  const accent = css('--accent');
  $$('[data-spark]').forEach(cv => {
    const k = cv.dataset.spark;
    spark(cv, mon.hist[k] || [], k === 'mem' ? '#bf5af2' : k === 'gpu' ? '#30d158' : accent);
  });
  $$('[data-cores]').forEach(box => {
    const n = s.cpu.cores.length;
    if (box.children.length !== n) box.innerHTML = s.cpu.cores.map(() => '<i><b></b></i>').join('');
    [...box.children].forEach((el, i) => { const v = s.cpu.cores[i]; el.firstChild.style.height = Math.max(3, v) + '%'; el.firstChild.style.background = level(v) || ''; el.title = `Thread ${i + 1}: ${Math.round(v)}%`; });
  });
  $$('[data-disks]').forEach(box => {
    box.innerHTML = s.disks.map(d => {
      const used = d.total - d.free, p = d.total ? used / d.total * 100 : 0;
      return `<div class="disk"><div class="row between"><b>${esc(d.mount)}</b><span class="muted">${gb(d.free)} GB livres de ${gb(d.total)} GB</span></div><div class="bar"><i style="width:${p.toFixed(1)}%;${p > 90 ? 'background:var(--danger)' : ''}"></i></div></div>`;
    }).join('') || '<p class="muted">Sem dados de disco.</p>';
  });
}

// Canal do Claude: uma rotina diária grava a agenda do Outlook e as prioridades sugeridas no Supabase
// (tabela planner_feed). O app lê, mostra a agenda (só neste aparelho) e preenche prioridades vazias.
import { state, commit, ensureDay, dkey, toast, actions, esc } from './core.js';
import { feedApi, configured, signedIn } from './sync.js';
import { feedEv } from './outlook.js';

const FK = 'planner.feed.v1';
const read = () => { try { return JSON.parse(localStorage.getItem(FK)) || {}; } catch { return {}; } };
let f = read(), busy = false, rerender = () => {}, lastCtx = '';
const DATE = /^\d{4}-\d{2}-\d{2}$/, TIME = /^\d{2}:\d{2}$/;
const str = (v, n) => typeof v === 'string' ? v.slice(0, n) : '';

export const feedState = () => {
  const ok = configured() && signedIn();
  const pending = f.req && (!f.ran || new Date(f.req) > new Date(f.ran));
  const t = f.ran ? new Date(f.ran).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '';
  return { ok, pending, ran: t, summary: str(f.data?.summary, 220), day: f.data?.date || '' };
};

function applyFeed() {
  const d = f.data || {};
  feedEv.length = 0;
  for (const x of Array.isArray(d.events) ? d.events.slice(0, 200) : []) {
    if (!DATE.test(x?.date) || !TIME.test(x?.start) || !TIME.test(x?.end)) continue;
    feedEv.push({ id: 'cl:' + str(x.id, 80), ext: true, feed: true, title: str(x.title, 120) || '(sem título)', date: x.date, start: x.start, end: x.end, color: '#bf5af2', loc: str(x.loc, 80) });
  }
  if (d.date === dkey() && Array.isArray(d.prios) && d.prioAt) {
    const day = ensureDay(dkey());
    if (day.feedPrioAt !== d.prioAt) {
      commit(s => {
        const dd = ensureDay(dkey());
        d.prios.slice(0, 3).forEach((t, i) => { if (!dd.prios[i].t && typeof t === 'string') dd.prios[i].t = t.slice(0, 120); });
        if (!dd.focus && typeof d.focus === 'string') dd.focus = d.focus.slice(0, 160);
        dd.feedPrioAt = d.prioAt;
      });
    }
  }
}

export async function refreshFeed() {
  if (busy || !configured() || !signedIn()) return;
  busy = true;
  try {
    const rows = await feedApi('/rest/v1/planner_feed?select=data,req_at,ran_at&id=eq.1');
    const r = rows?.[0];
    if (r) { f = { data: r.data, req: r.req_at, ran: r.ran_at }; localStorage.setItem(FK, JSON.stringify(f)); }
    applyFeed(); await pushCtx();
  } catch { /* offline ou tabela ainda não criada: ignora */ }
  busy = false; rerender();
}

// Fotografia das tarefas em aberto para a rotina sugerir prioridades (vai só para o seu Supabase).
async function pushCtx() {
  const tasks = state.tasks.filter(t => !t.done).slice(0, 60).map(t => ({ t: t.title.slice(0, 100), due: t.due || '', p: t.prio || 0, pj: t.project || '' }));
  const j = JSON.stringify(tasks);
  if (j === lastCtx) return;
  await feedApi('/rest/v1/planner_feed?id=eq.1', { method: 'PATCH', body: { ctx: { at: new Date().toISOString(), tasks } }, headers: { Prefer: 'return=minimal' } });
  lastCtx = j;
}

export async function requestSync() {
  if (!configured() || !signedIn()) return toast('Ative a sincronização em Ajustes primeiro.');
  try {
    await pushCtx();
    const at = new Date().toISOString();
    await feedApi('/rest/v1/planner_feed?id=eq.1', { method: 'PATCH', body: { req_at: at }, headers: { Prefer: 'return=minimal' } });
    f.req = at; localStorage.setItem(FK, JSON.stringify(f));
    toast('Pedido enviado. O Claude atualiza na próxima rodada.'); rerender();
  } catch (e) { toast(/relation|planner_feed/.test(e.message) ? 'Falta rodar supabase/feed.sql no Supabase.' : e.message); }
}
actions.feedSync = requestSync;

export function feedCard() {
  const s = feedState();
  const msg = !s.ok ? 'Ative a sincronização em Ajustes para usar.' : s.pending ? 'Pedido enviado, aguardando o Claude…' : s.ran ? `Atualizado às ${s.ran}` : 'Ainda sem dados do Claude.';
  return `<section class="card glass"><h3>Agenda e prioridades do Claude</h3>${s.summary ? `<p>${esc(s.summary)}</p>` : ''}<p class="muted">${esc(msg)}</p>
    <div class="row gap wrap"><button class="btn primary" data-act="feedSync" ${s.ok ? '' : 'disabled'}>Sincronizar agenda</button></div></section>`;
}

export function initFeed(render) {
  rerender = render;
  refreshFeed();
  setInterval(() => { if (!document.hidden) refreshFeed(); }, 120000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshFeed(); });
}

// Integração com o Outlook/Microsoft 365 via Microsoft Graph (OAuth2 PKCE, sem servidor).
// - Eventos do Outlook ficam só neste aparelho (não vão para o Supabase).
// - Eventos criados/editados/apagados no planner são espelhados no Outlook.
import { state, commit, actions, esc, toast, $, dkey, fromKey, addDays, pad, uid } from './core.js';

const KEY = 'planner.outlook.v1', EKEY = 'planner.outlook.events', PKEY = 'planner.outlook.pkce';
const SCOPES = 'Calendars.ReadWrite offline_access';
const WTZ = 'E. South America Standard Time';
const GRAPH = 'https://graph.microsoft.com/v1.0';
const read = k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
let cfg = Object.assign({ clientId: '', tenant: 'organizations', push: true, access: '', refresh: '', exp: 0, last: 0 }, read(KEY) || {});
const saveCfg = () => localStorage.setItem(KEY, JSON.stringify(cfg));
export let ext = read(EKEY) || [];
let rerender = () => {}, busy = false, status = '';

export const connected = () => !!(cfg.clientId && cfg.refresh);
export const feedEv = [];
export const allEvents = () => {
  const mine = new Set(state.events.map(e => e.ol).filter(Boolean));
  return state.events.concat(ext.filter(x => !mine.has(x.olId)), feedEv);
};
export const redirectUri = () => location.origin + location.pathname.replace(/index\.html$/, '');
const setStatus = s => { status = s; document.querySelectorAll('[data-ol-status]').forEach(e => { e.textContent = s; }); };

/* ---------- OAuth PKCE ---------- */
const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const rnd = n => b64(crypto.getRandomValues(new Uint8Array(n)));
const authority = () => `https://login.microsoftonline.com/${encodeURIComponent(cfg.tenant || 'organizations')}/oauth2/v2.0`;

async function login() {
  if (!cfg.clientId) return toast('Informe o Client ID primeiro.');
  if (!crypto?.subtle) return toast('Este endereço não permite login (precisa de HTTPS).');
  const verifier = rnd(48), state_ = rnd(16);
  const challenge = b64(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  localStorage.setItem(PKEY, JSON.stringify({ verifier, state: state_, ru: redirectUri(), t: Date.now() }));
  const q = new URLSearchParams({ client_id: cfg.clientId, response_type: 'code', redirect_uri: redirectUri(), response_mode: 'query', scope: SCOPES, state: state_, code_challenge: challenge, code_challenge_method: 'S256', prompt: 'select_account' });
  location.href = `${authority()}/authorize?${q}`;
}
async function tokenReq(body) {
  const r = await fetch(`${authority()}/token`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: cfg.clientId, scope: SCOPES, ...body }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error_description || j.error || ('HTTP ' + r.status));
  cfg.access = j.access_token; cfg.refresh = j.refresh_token || cfg.refresh; cfg.exp = Date.now() + (j.expires_in || 3600) * 1000; saveCfg();
}
async function handleRedirect() {
  const q = new URLSearchParams(location.search);
  if (!q.has('state') || !(q.has('code') || q.has('error'))) return false;
  const p = read(PKEY); if (!p || p.state !== q.get('state')) return false;
  localStorage.removeItem(PKEY);
  history.replaceState(null, '', location.pathname + (location.hash || '#settings'));
  if (q.has('error')) { toast('Microsoft: ' + (q.get('error_description') || q.get('error')).slice(0, 140)); return true; }
  try { await tokenReq({ grant_type: 'authorization_code', code: q.get('code'), redirect_uri: p.ru, code_verifier: p.verifier }); toast('Outlook conectado.'); }
  catch (e) { toast('Falha ao conectar: ' + e.message.slice(0, 140)); }
  return true;
}
async function token() {
  if (cfg.access && cfg.exp > Date.now() + 60000) return cfg.access;
  if (!cfg.refresh) throw new Error('Não conectado');
  try { await tokenReq({ grant_type: 'refresh_token', refresh_token: cfg.refresh }); }
  catch (e) { cfg.access = ''; cfg.refresh = ''; saveCfg(); setStatus('Sessão expirou — entre de novo'); rerender(); throw e; }
  return cfg.access;
}

/* ---------- Graph ---------- */
async function graph(path, { method = 'GET', body } = {}) {
  const r = await fetch(path.startsWith('http') ? path : GRAPH + path, {
    method, headers: { Authorization: 'Bearer ' + await token(), 'Content-Type': 'application/json', Prefer: `outlook.timezone="${WTZ}", IdType="ImmutableId"` },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (r.status === 204) return null;
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error?.message || ('HTTP ' + r.status));
  return j;
}
const wire = e => ({ subject: e.title, start: { dateTime: `${e.date}T${e.start}:00`, timeZone: WTZ }, end: { dateTime: `${e.date}T${e.end}:00`, timeZone: WTZ } });

function mapEvent(r) {
  if (r.isAllDay || r.isCancelled || !r.start?.dateTime) return null;
  const sd = r.start.dateTime.slice(0, 10), ed = r.end.dateTime.slice(0, 10);
  const join = r.onlineMeeting?.joinUrl || '';
  return { id: 'ol:' + r.id, olId: r.id, ext: true, title: r.subject || '(sem título)', date: sd, start: r.start.dateTime.slice(11, 16),
    end: ed > sd ? '23:59' : r.end.dateTime.slice(11, 16), color: '#0a84ff', link: r.webLink || '', join, free: r.showAs === 'free' };
}
export async function refresh() {
  if (!connected() || busy) return;
  busy = true; setStatus('Atualizando…');
  try {
    const a = addDays(new Date(), -7), b = addDays(new Date(), 60); a.setHours(0, 0, 0, 0); b.setHours(0, 0, 0, 0);
    let url = `/me/calendarView?startDateTime=${encodeURIComponent(a.toISOString())}&endDateTime=${encodeURIComponent(b.toISOString())}&$top=100&$select=id,subject,start,end,isAllDay,showAs,isCancelled,webLink,onlineMeeting`;
    const out = [];
    for (let i = 0; i < 10 && url; i++) { const j = await graph(url); out.push(...(j.value || [])); url = j['@odata.nextLink']; }
    ext = out.map(mapEvent).filter(Boolean);
    localStorage.setItem(EKEY, JSON.stringify(ext));
    cfg.last = Date.now(); saveCfg();
    setStatus('Em dia · ' + new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }));
  } catch (e) { setStatus('Erro: ' + String(e.message).slice(0, 80)); }
  busy = false; rerender();
}

/* ---------- Espelhar eventos do planner no Outlook ---------- */
export async function mirror(id) {
  if (!connected() || !cfg.push) return;
  const ev = state.events.find(x => x.id === id); if (!ev) return;
  try {
    if (ev.ol) await graph(`/me/events/${encodeURIComponent(ev.ol)}`, { method: 'PATCH', body: wire(ev) });
    else { const j = await graph('/me/events', { method: 'POST', body: wire(ev) }); commit(s => { const t = s.events.find(x => x.id === id); if (t) t.ol = j.id; }, { render: false }); }
    refresh();
  } catch (e) { toast('Não enviei ao Outlook: ' + String(e.message).slice(0, 100)); }
}
export async function removeRemote(olId) {
  if (!connected() || !olId) return;
  try { await graph(`/me/events/${encodeURIComponent(olId)}`, { method: 'DELETE' }); refresh(); }
  catch (e) { toast('Não apaguei no Outlook: ' + String(e.message).slice(0, 100)); }
}
export async function patchExt(x, v) {
  try { await graph(`/me/events/${encodeURIComponent(x.olId)}`, { method: 'PATCH', body: wire(v) }); toast('Atualizado no Outlook.'); }
  catch (e) { toast('Falha: ' + String(e.message).slice(0, 100)); }
  refresh();
}
async function pushAll() {
  const todo = state.events.filter(e => !e.ol && e.date >= dkey());
  let n = 0;
  for (const e of todo) { await mirror(e.id); n++; }
  toast(n ? `${n} evento(s) enviados ao Outlook.` : 'Nada novo para enviar.');
}

/* ---------- UI (Ajustes) ---------- */
export function renderOutlookCard() {
  const head = '<h3>Outlook / Microsoft 365</h3>';
  if (!cfg.clientId) return `<section class="card glass">${head}<p class="muted">Mostra a sua agenda do Outlook no planner e envia ao Outlook os eventos criados aqui. Registre um app no Microsoft Entra (tipo <b>Aplicativo de página única</b>) com este endereço de redirecionamento:</p>
    <label class="field"><span>Redirect URI</span><input readonly value="${esc(redirectUri())}" onclick="this.select()"></label>
    <label class="field"><span>Client ID (ID do aplicativo)</span><input data-ol-client placeholder="00000000-0000-0000-0000-000000000000"></label>
    <label class="field"><span>Tenant (ID do diretório ou “organizations”)</span><input data-ol-tenant value="${esc(cfg.tenant)}"></label>
    <div class="row gap"><button class="btn primary" data-act="olSave">Salvar</button></div></section>`;
  if (!connected()) return `<section class="card glass">${head}<p class="muted">Client ID salvo. Entre com a sua conta da empresa.</p>
    <div class="row gap wrap"><button class="btn primary" data-act="olLogin">Entrar com Microsoft</button><button class="btn" data-act="olReset">Trocar Client ID</button></div><p class="muted" data-ol-status>${esc(status)}</p></section>`;
  return `<section class="card glass">${head}<p class="muted" data-ol-status>${esc(status || 'Conectado')}</p>
    <div class="seg"><button class="${cfg.push ? 'on' : ''}" data-act="olPush" data-v="1">Enviar meus eventos ao Outlook</button><button class="${cfg.push ? '' : 'on'}" data-act="olPush" data-v="0">Só ler</button></div>
    <p class="muted">Eventos do Outlook ficam só neste aparelho e não vão para a nuvem do planner.</p>
    <div class="row gap wrap"><button class="btn" data-act="olRefresh">Atualizar agora</button><button class="btn" data-act="olPushAll">Enviar eventos futuros do planner</button><button class="btn danger" data-act="olLogout">Sair</button></div></section>`;
}
actions.olSave = () => {
  const id = $('[data-ol-client]')?.value.trim(), t = $('[data-ol-tenant]')?.value.trim() || 'organizations';
  if (!/^[0-9a-f-]{36}$/i.test(id || '')) return toast('Client ID inválido (36 caracteres com hifens).');
  cfg.clientId = id; cfg.tenant = t; saveCfg(); rerender();
};
actions.olLogin = login;
actions.olReset = () => { cfg.clientId = ''; saveCfg(); rerender(); };
actions.olLogout = () => { cfg.access = cfg.refresh = ''; cfg.exp = 0; saveCfg(); ext = []; localStorage.removeItem(EKEY); setStatus(''); rerender(); };
actions.olRefresh = refresh;
actions.olPush = el => { cfg.push = el.dataset.v === '1'; saveCfg(); rerender(); };
actions.olPushAll = pushAll;

export async function initOutlook(render) {
  rerender = render;
  await handleRedirect();
  if (!connected()) return;
  refresh();
  setInterval(() => { if (!document.hidden) refresh(); }, 300000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - cfg.last > 60000) refresh(); });
}

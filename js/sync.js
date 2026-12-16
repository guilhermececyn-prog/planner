// Sincronização em nuvem (Supabase) — local-first.
// O app continua funcionando 100% offline; a nuvem só junta as alterações dos aparelhos.
// Sem SDK: usa apenas a API REST (Auth + PostgREST). Merge item a item (último a editar vence),
// com "lápides" para exclusões. Configurações do aparelho (tema, escala etc.) NÃO sincronizam.
import { state, commit, hooks, toast, esc, $, $$, actions, openSheet } from './core.js';

const KEY = 'planner.sync.v1';
const COLS = ['tasks', 'events', 'habits', 'notes', 'goals'];
const MAPS = ['days', 'reviews'];
const TOMB_TTL = 90 * 864e5;

const saved = (() => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } })();
export const cfg = { url: '', anon: '', session: null, uid: '', last: {}, u: {}, tomb: {}, init: false, lastSync: 0, ...saved };
export const st = { status: 'off', msg: '' }; // off | idle | syncing | error
let busy = false, again = false, applying = false, timer = null, onStatus = () => {}, onStructure = () => {};

const persistCfg = () => { try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch { /* ignore */ } };
export const configured = () => !!(cfg.url && cfg.anon);
export const signedIn = () => !!cfg.session?.access_token;

function setStatus(status, msg = '') {
  st.status = status; st.msg = msg;
  $$('[data-sync-status]').forEach(e => { e.textContent = label(); });
  $$('[data-sync-err]').forEach(e => { e.textContent = status === 'error' || msg ? msg : ''; });
  onStatus(st);
}
export function label() {
  if (!configured()) return 'Desligada';
  if (!signedIn()) return 'Não conectado';
  if (st.status === 'syncing') return 'Sincronizando…';
  if (st.status === 'error') return 'Erro — tentando de novo';
  const t = cfg.lastSync ? new Date(cfg.lastSync).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '';
  return t ? `Em dia · ${t}` : 'Conectado';
}

/* ---------- utilitários de merge ---------- */
const stable = v => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x)) ? Object.keys(x).sort().reduce((o, kk) => (o[kk] = x[kk], o), {}) : x);
const hash = v => { const s = stable(v); let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h) ^ s.charCodeAt(i); return (h >>> 0).toString(36) + s.length; };
const clone = v => JSON.parse(JSON.stringify(v));
const split = k => { const i = k.indexOf('/'); return [k.slice(0, i), k.slice(i + 1)]; };

function flatten() {
  const E = {};
  for (const c of COLS) for (const it of state[c]) E[`${c}/${it.id}`] = it;
  for (const m of MAPS) for (const [k, v] of Object.entries(state[m])) E[`${m}/${k}`] = v;
  for (const f of state.focusLog) E[`focus/${f.at}`] = f;
  return E;
}

// Marca quando cada item foi alterado/removido neste aparelho.
function stamp(E) {
  const now = Date.now(), hs = {};
  for (const k in E) hs[k] = hash(E[k]);
  if (!cfg.init) {
    for (const k in E) { cfg.last[k] = hs[k]; cfg.u[k] = E[k].updatedAt || E[k].createdAt || E[k].at || 0; }
    cfg.init = true; return;
  }
  for (const k in E) if (cfg.last[k] !== hs[k]) { cfg.last[k] = hs[k]; cfg.u[k] = now; delete cfg.tomb[k]; }
  for (const k of Object.keys(cfg.last)) if (!(k in E)) { delete cfg.last[k]; delete cfg.u[k]; cfg.tomb[k] = now; }
}

function applyLocal({ upsert, remove }) {
  const typing = document.activeElement?.matches?.('input,textarea');
  applying = true;
  commit(s => {
    for (const k of remove) {
      const [c, id] = split(k);
      if (COLS.includes(c)) s[c] = s[c].filter(x => x.id !== id);
      else if (MAPS.includes(c)) delete s[c][id];
      else if (c === 'focus') s.focusLog = s.focusLog.filter(x => String(x.at) !== id);
    }
    for (const [k, v] of Object.entries(upsert)) {
      const [c, id] = split(k), nv = clone(v);
      if (COLS.includes(c)) { const i = s[c].findIndex(x => x.id === id); if (i >= 0) s[c][i] = nv; else s[c].push(nv); }
      else if (MAPS.includes(c)) s[c][id] = nv;
      else if (c === 'focus' && !s.focusLog.some(x => String(x.at) === id)) s.focusLog.push(nv);
    }
    s.tasks.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
    s.focusLog.sort((a, b) => a.at - b.at);
  }, { render: !typing });
  applying = false;
}

/* ---------- API ---------- */
async function api(path, { method = 'GET', body, headers = {}, auth = true } = {}) {
  const h = { apikey: cfg.anon, 'Content-Type': 'application/json', ...headers };
  if (auth && cfg.session) h.Authorization = 'Bearer ' + cfg.session.access_token;
  let r;
  try { r = await fetch(cfg.url + path, { method, headers: h, body: body ? JSON.stringify(body) : undefined }); }
  catch { const e = new Error('Sem conexão com o servidor.'); e.offline = true; throw e; }
  if (!r.ok) {
    let msg = '';
    try { const j = await r.json(); msg = j.msg || j.message || j.error_description || j.error || ''; } catch { /* ignore */ }
    const e = new Error(pt(msg) || `Erro ${r.status}`); e.status = r.status; throw e;
  }
  if (r.status === 204) return null;
  return r.json().catch(() => null);
}
function pt(m) {
  const s = String(m || '').toLowerCase();
  if (s.includes('invalid login')) return 'E-mail ou senha incorretos.';
  if (s.includes('not confirmed')) return 'Confirme o e-mail (link enviado) antes de entrar.';
  if (s.includes('already registered') || s.includes('already been registered')) return 'Este e-mail já tem conta. Use Entrar.';
  if (s.includes('signups not allowed') || s.includes('signup is disabled')) return 'Novos cadastros estão desligados neste projeto.';
  if (s.includes('password') && s.includes('6')) return 'A senha precisa de pelo menos 6 caracteres.';
  if (s.includes('rate limit')) return 'Muitas tentativas. Aguarde um pouco.';
  if (s.includes('relation') && s.includes('planner_state')) return 'Tabela não encontrada: rode o arquivo supabase/schema.sql no SQL Editor.';
  return m;
}
function setSession(j) {
  cfg.session = { access_token: j.access_token, refresh_token: j.refresh_token, expires_at: j.expires_at || Math.floor(Date.now() / 1000) + (j.expires_in || 3600), user: j.user ? { id: j.user.id, email: j.user.email } : cfg.session?.user };
  if (cfg.uid && cfg.uid !== cfg.session.user.id) { cfg.init = false; cfg.last = {}; cfg.u = {}; cfg.tomb = {}; }
  cfg.uid = cfg.session.user.id;
  persistCfg();
}
async function ensureToken() {
  const s = cfg.session;
  if (!s) throw new Error('Entre com seu e-mail em Ajustes.');
  if (s.expires_at * 1000 - Date.now() > 60000) return;
  try { setSession(await api('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: s.refresh_token }, auth: false })); }
  catch (e) { if (e.offline) throw e; cfg.session = null; persistCfg(); onStructure(); throw new Error('Sessão expirada. Entre de novo em Ajustes.'); }
}

export async function feedApi(path, opts) { await ensureToken(); return api(path, opts); }

/* ---------- sincronização ---------- */
export async function sync() {
  if (!configured() || !signedIn()) return;
  if (!navigator.onLine) return;
  if (busy) { again = true; return; }
  busy = true; setStatus('syncing');
  try {
    await ensureToken();
    const uid = cfg.session.user.id;
    const E = flatten(); stamp(E);
    const rows = await api(`/rest/v1/planner_state?select=data&user_id=eq.${uid}`);
    const remote = rows?.[0]?.data || null;
    const R = remote?.items || {}, RT = remote?.tomb || {};
    const keys = new Set([...Object.keys(E), ...Object.keys(R), ...Object.keys(cfg.tomb), ...Object.keys(RT)]);
    const items = {}, tomb = {}, up = { upsert: {}, remove: [] }, now = Date.now();
    for (const k of keys) {
      const c = [];
      if (k in E) c.push({ src: 'L', t: cfg.u[k] || 0, v: E[k] });
      if (k in R) c.push({ src: 'R', t: R[k].u || 0, v: R[k].v });
      if (k in cfg.tomb) c.push({ src: 'L', t: cfg.tomb[k], del: true });
      if (k in RT) c.push({ src: 'R', t: RT[k], del: true });
      c.sort((a, b) => (b.t - a.t) || (a.src === 'R' ? -1 : 1) || ((a.del ? 1 : 0) - (b.del ? 1 : 0)));
      const w = c[0];
      if (w.del) {
        if (now - w.t < TOMB_TTL) tomb[k] = w.t;
        if (k in E) up.remove.push(k);
      } else {
        items[k] = { v: w.v, u: w.t };
        if (w.src === 'R' && (!(k in E) || hash(E[k]) !== hash(w.v))) up.upsert[k] = w.v;
      }
    }
    if (up.remove.length || Object.keys(up.upsert).length) applyLocal(up);
    for (const k of up.remove) { delete cfg.last[k]; delete cfg.u[k]; }
    for (const [k, v] of Object.entries(up.upsert)) { cfg.last[k] = hash(v); cfg.u[k] = items[k].u; delete cfg.tomb[k]; }
    for (const k of up.remove) cfg.tomb[k] = tomb[k] || now;
    cfg.tomb = { ...tomb };
    const doc = { v: 1, items, tomb };
    if (stable(doc) !== stable({ v: 1, items: R, tomb: RT })) {
      await api('/rest/v1/planner_state?on_conflict=user_id', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: { user_id: uid, data: doc, updated_at: new Date().toISOString() } });
    }
    cfg.lastSync = Date.now(); persistCfg();
    setStatus('idle');
  } catch (e) {
    if (e.offline) setStatus('idle', '');
    else setStatus('error', e.message || 'Falha ao sincronizar.');
    if (!e.offline && !cfg.session) setStatus('off', e.message);
  } finally {
    busy = false;
    persistCfg();
    if (again) { again = false; schedule(500); }
  }
}
let dueAt = 0;
// Mantém sempre o disparo mais cedo (um adiamento de edição não atropela uma sincronização já pedida).
export function schedule(ms = 2500) {
  const at = Date.now() + ms;
  if (timer && dueAt <= at) return;
  clearTimeout(timer); dueAt = at;
  timer = setTimeout(() => { timer = null; dueAt = 0; sync(); }, ms);
}

export function initSync({ status, structure }) {
  onStatus = status || onStatus; onStructure = structure || onStructure;
  hooks.afterSave.push(() => { if (!applying && signedIn()) schedule(2500); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && signedIn()) schedule(400); });
  addEventListener('online', () => signedIn() && schedule(400));
  setInterval(() => { if (!document.hidden && signedIn()) schedule(0); }, 60000);
  if (signedIn()) schedule(800);
}

/* ---------- link de configuração (para o outro aparelho) ---------- */
export const makeLink = () => `${location.origin}${location.pathname}#cfg=${encodeURIComponent(btoa(JSON.stringify({ u: cfg.url, k: cfg.anon })))}`;
export function readCfgFrom(text) {
  const m = String(text || '').match(/cfg=([^&\s]+)/);
  if (!m) return false;
  try {
    const j = JSON.parse(atob(decodeURIComponent(m[1])));
    if (!/^(https:\/\/[^\s/]+|http:\/\/(localhost|127\.0\.0\.1)(:\d+)?)/.test(j.u) || !j.k) return false;
    cfg.url = j.u.replace(/\/+$/, ''); cfg.anon = j.k; persistCfg();
    return true;
  } catch { return false; }
}

/* ---------- UI (cartão em Ajustes) ---------- */
export function renderSyncCard() {
  let body;
  if (!configured()) {
    body = `<p class="muted">Sincronize PC e iPhone com um projeto gratuito do Supabase (passo a passo no README).</p>
      <label class="field"><span>Project URL</span><input data-sync-url placeholder="https://xxxx.supabase.co" autocapitalize="off" autocorrect="off" spellcheck="false"></label>
      <label class="field"><span>Chave anon (public)</span><input data-sync-anon placeholder="eyJ…" autocapitalize="off" autocorrect="off" spellcheck="false"></label>
      <div class="row gap wrap"><button class="btn primary" data-act="syncSaveCfg">Salvar projeto</button></div>
      <label class="field"><span>Ou cole o link de configuração de outro aparelho</span><input data-sync-link placeholder="https://…#cfg=…" autocapitalize="off" autocorrect="off" spellcheck="false"></label>
      <div class="row gap wrap"><button class="btn" data-act="syncPasteLink">Usar link</button></div>`;
  } else if (!signedIn()) {
    body = `<p class="muted">Projeto: ${esc(cfg.url.replace('https://', ''))}</p>
      <label class="field"><span>E-mail</span><input type="email" data-sync-email autocomplete="username" autocapitalize="off" value="${esc(cfg.session?.user?.email || '')}"></label>
      <label class="field"><span>Senha</span><input type="password" data-sync-pass autocomplete="current-password"></label>
      <div class="row gap wrap"><button class="btn primary" data-act="syncSignIn">Entrar</button><button class="btn" data-act="syncSignUp">Criar conta</button><button class="btn ghost" data-act="syncReset">Trocar projeto</button></div>`;
  } else {
    body = `<p>Conectado como <b>${esc(cfg.session.user.email || '')}</b></p>
      <p class="muted">Tarefas, eventos, hábitos, notas, metas, diário, revisões e histórico de foco sincronizam sozinhos. Tema, escala e música ficam em cada aparelho.</p>
      <div class="row gap wrap"><button class="btn primary" data-act="syncNow">Sincronizar agora</button><button class="btn" data-act="syncLink">Link para outro aparelho</button><button class="btn ghost" data-act="syncSignOut">Sair</button></div>`;
  }
  return `<section class="card glass span2"><div class="card-head"><h3>Sincronização na nuvem</h3><span class="muted" data-sync-status>${esc(label())}</span></div>${body}<p class="muted sync-err" data-sync-err>${esc(st.msg || '')}</p></section>`;
}

const val = sel => ($(sel)?.value || '').trim();
actions.syncSaveCfg = () => {
  const url = val('[data-sync-url]').replace(/\/+$/, ''), anon = val('[data-sync-anon]');
  if (!/^(https:\/\/[^\s/]+\.[^\s/]+|http:\/\/(localhost|127\.0\.0\.1)(:\d+)?)/.test(url) || anon.length < 20) { setStatus('off', 'Confira o Project URL (https://…) e a chave anon.'); return; }
  cfg.url = url; cfg.anon = anon; persistCfg(); setStatus('off'); onStructure();
};
actions.syncPasteLink = () => {
  if (readCfgFrom(val('[data-sync-link]'))) { setStatus('off'); toast('Projeto configurado. Agora entre com e-mail e senha.'); onStructure(); }
  else setStatus('off', 'Link inválido. Copie de novo o link de configuração.');
};
async function auth(kind) {
  const email = val('[data-sync-email]'), password = $('[data-sync-pass]')?.value || '';
  if (!email || !password) { setStatus('off', 'Preencha e-mail e senha.'); return; }
  setStatus('syncing', '');
  try {
    if (kind === 'up') {
      const j = await api('/auth/v1/signup', { method: 'POST', body: { email, password }, auth: false });
      if (j?.access_token) setSession(j);
      else { setStatus('off', 'Conta criada. Confirme o e-mail (link enviado) e depois toque em Entrar.'); return; }
    } else {
      setSession(await api('/auth/v1/token?grant_type=password', { method: 'POST', body: { email, password }, auth: false }));
    }
    toast('Conectado. Sincronizando…');
    onStructure(); schedule(200);
  } catch (e) { setStatus('off', e.message); }
}
actions.syncSignIn = () => auth('in');
actions.syncSignUp = () => auth('up');
actions.syncNow = () => { toast('Sincronizando…'); schedule(0); };
actions.syncSignOut = () => { cfg.session = null; persistCfg(); setStatus('off'); onStructure(); };
actions.syncReset = () => { Object.assign(cfg, { url: '', anon: '', session: null, uid: '', last: {}, u: {}, tomb: {}, init: false, lastSync: 0 }); persistCfg(); setStatus('off'); onStructure(); };
actions.syncLink = () => {
  const link = makeLink();
  navigator.clipboard?.writeText(link).then(() => toast('Link copiado.')).catch(() => {});
  openSheet({ title: 'Link de configuração', body: `<p class="muted">Contém só o endereço e a chave pública do projeto (nunca a senha). No outro aparelho, abra o link ou cole em Ajustes → Sincronização.</p><textarea readonly rows="5" onclick="this.select()" style="width:100%">${esc(link)}</textarea>` });
};

// Player de música: pastas do PC (File System Access API), visualizador e controles.
import { state, commit, $, $$, esc, ic, idb, toast, uid, actions, clamp } from './core.js';

const AUDIO_EXT = /\.(mp3|flac|m4a|aac|ogg|oga|opus|wav|weba)$/i;
const SKIP_DIR = /^(\$|\.|System Volume Information|node_modules)/i;
const collator = new Intl.Collator('pt-BR', { numeric: true, sensitivity: 'base' });
const supported = typeof window.showDirectoryPicker === 'function';

/* ---------- Diretórios abstratos (pasta real ou virtual) ---------- */
function fsDir(handle, path) {
  return {
    name: handle.name, path,
    async list() {
      const dirs = [], files = [];
      for await (const [name, h] of handle.entries()) {
        if (h.kind === 'directory') { if (!SKIP_DIR.test(name)) dirs.push(fsDir(h, path + '/' + name)); }
        else if (AUDIO_EXT.test(name)) files.push({ name, path: path + '/' + name, getFile: () => h.getFile() });
      }
      dirs.sort((a, b) => collator.compare(a.name, b.name));
      files.sort((a, b) => collator.compare(a.name, b.name));
      return { dirs, files };
    },
  };
}
function virtualDir(name, path, node) {
  return {
    name, path,
    async list() {
      const dirs = [...node.dirs.entries()].map(([n, nd]) => virtualDir(n, path + '/' + n, nd)).sort((a, b) => collator.compare(a.name, b.name));
      const files = node.files.map(f => ({ name: f.name, path: path + '/' + f.name, getFile: async () => f })).sort((a, b) => collator.compare(a.name, b.name));
      return { dirs, files };
    },
  };
}
function buildVirtual(fileList, rootName) {
  const root = { dirs: new Map(), files: [] };
  for (const f of fileList) {
    if (!AUDIO_EXT.test(f.name)) continue;
    const parts = (f.webkitRelativePath || f.name).split('/');
    parts.shift(); // remove o nome da pasta raiz
    parts.pop();
    let node = root;
    for (const p of parts) { if (!node.dirs.has(p)) node.dirs.set(p, { dirs: new Map(), files: [] }); node = node.dirs.get(p); }
    node.files.push(f);
  }
  return virtualDir(rootName, rootName, root);
}

async function* walk(dir) {
  const { dirs, files } = await dir.list();
  for (const f of files) yield f;
  for (const d of dirs) yield* walk(d);
}

/* ---------- Estado ---------- */
export const lib = { roots: [], rootId: null, trail: [], dirs: [], files: [], q: '', index: null, indexing: false, loading: false };
export const player = {
  audio: new Audio(), queue: [], i: -1, history: [], ctx: null, analyser: null, freq: null, wave: null,
  meta: { title: '', artist: '', album: '', cover: '' }, url: '', raf: 0,
};
const A = player.audio;
A.preload = 'auto'; A.crossOrigin = 'anonymous'; A.playsInline = true;

export const current = () => player.queue[player.i] || null;
export const hasTrack = () => !!current();

/* ---------- Inicialização ---------- */
export async function initMusic(onUi) {
  A.volume = clamp(state.music.volume, 0, 1);
  A.addEventListener('play', () => { startViz(); onUi(); });
  A.addEventListener('pause', () => { onUi(); });
  A.addEventListener('ended', () => next(true));
  A.addEventListener('timeupdate', paintTime);
  A.addEventListener('loadedmetadata', paintTime);
  A.addEventListener('error', () => { toast('Não consegui tocar este arquivo.'); setTimeout(() => next(true), 800); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && !A.paused) startViz(); });
  setupMediaSession();
  const saved = (await idb.get('music-roots')) || [];
  for (const r of saved) {
    let perm = 'prompt';
    try { perm = await r.handle.queryPermission({ mode: 'read' }); } catch { /* ignore */ }
    lib.roots.push({ id: r.id, name: r.name, handle: r.handle, dir: fsDir(r.handle, r.name), perm, persisted: true });
  }
  onUi();
}
const saveRoots = () => idb.set('music-roots', lib.roots.filter(r => r.persisted).map(r => ({ id: r.id, name: r.name, handle: r.handle })));

/* ---------- Biblioteca ---------- */
async function load(dir) {
  lib.loading = true; refreshLib();
  try { const r = await dir.list(); lib.dirs = r.dirs; lib.files = r.files; }
  catch (e) { toast('Não consegui ler esta pasta.'); lib.dirs = []; lib.files = []; }
  lib.loading = false; refreshLib();
}
const cwd = () => lib.trail[lib.trail.length - 1];

actions.musicAddFolder = async () => {
  try {
    const handle = await window.showDirectoryPicker({ id: 'planner-music', mode: 'read', startIn: 'music' });
    const dupe = lib.roots.find(r => r.persisted && r.name === handle.name);
    if (dupe) { toast('Esta pasta já está na biblioteca.'); return; }
    const root = { id: uid(), name: handle.name, handle, dir: fsDir(handle, handle.name), perm: 'granted', persisted: true };
    lib.roots.push(root); await saveRoots(); lib.index = null;
    await openRoot(root.id);
  } catch (e) { if (e.name !== 'AbortError') toast('Não foi possível abrir a pasta.'); }
};
actions.musicFiles = el => { $('#music-files').click(); };
actions.musicFolderInput = el => { $('#music-folder').click(); };
export function onFilesChosen(input, asFolder) {
  const files = [...input.files];
  input.value = '';
  if (!files.length) return;
  const name = asFolder ? (files[0].webkitRelativePath.split('/')[0] || 'Pasta') : 'Arquivos soltos';
  const dir = asFolder ? buildVirtual(files, name) : virtualDir(name, name, { dirs: new Map(), files: files.filter(f => AUDIO_EXT.test(f.name)) });
  const root = { id: uid(), name, dir, perm: 'granted', persisted: false, session: true };
  lib.roots.push(root);
  openRoot(root.id);
}
async function openRoot(id) {
  const root = lib.roots.find(r => r.id === id);
  if (!root) return;
  if (root.perm !== 'granted') {
    try { root.perm = await root.handle.requestPermission({ mode: 'read' }); } catch { /* ignore */ }
    if (root.perm !== 'granted') { toast('Permissão negada para esta pasta.'); refreshLib(); return; }
  }
  lib.rootId = id; lib.trail = [root.dir]; lib.q = '';
  await load(root.dir);
}
actions.musicRoot = el => openRoot(el.dataset.id);
actions.musicRemoveRoot = async el => {
  const id = el.dataset.id;
  lib.roots = lib.roots.filter(r => r.id !== id);
  if (lib.rootId === id) { lib.rootId = null; lib.trail = []; lib.dirs = []; lib.files = []; }
  lib.index = null; await saveRoots(); refreshLib();
};
actions.musicOpenDir = async el => { const d = lib.dirs[+el.dataset.i]; if (!d) return; lib.trail.push(d); lib.q = ''; await load(d); };
actions.musicCrumb = async el => { lib.trail = lib.trail.slice(0, +el.dataset.i + 1); lib.q = ''; await load(cwd()); };
actions.musicUp = async () => { if (lib.trail.length > 1) { lib.trail.pop(); lib.q = ''; await load(cwd()); } };

actions.musicPlay = el => {
  const list = el.dataset.src === 'search' ? lib._results : lib.files;
  const i = +el.dataset.i;
  if (!list[i]) return;
  playQueue(list, i);
};
actions.musicPlayAll = async el => {
  const d = cwd(); if (!d) return;
  const shuffle = el.dataset.shuffle === '1';
  toast('Lendo pasta e subpastas…');
  const all = [];
  for await (const f of walk(d)) { all.push(f); if (all.length > 20000) break; }
  if (!all.length) { toast('Nenhuma música encontrada.'); return; }
  commit(s => { s.music.shuffle = shuffle; }, { render: false });
  playQueue(all, shuffle ? Math.floor(Math.random() * all.length) : 0);
};
actions.musicIndex = async () => {
  if (lib.indexing) return;
  lib.indexing = true; refreshLib();
  const idx = [];
  try {
    for (const r of lib.roots) {
      if (r.perm !== 'granted') continue;
      for await (const f of walk(r.dir)) { idx.push(f); if (idx.length % 500 === 0) { lib.indexCount = idx.length; refreshLib(); } }
    }
    lib.index = idx; toast(`${idx.length} músicas indexadas.`);
  } catch { toast('Falha ao indexar.'); }
  lib.indexing = false; refreshLib();
};
actions.musicSearch = () => { /* tratado em input */ };

/* ---------- Reprodução ---------- */
function ensureGraph() {
  if (player.ctx) { player.ctx.state === 'suspended' && player.ctx.resume().catch(() => {}); return; }
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    const ctx = new AC();
    const src = ctx.createMediaElementSource(A);
    const an = ctx.createAnalyser();
    an.fftSize = 2048; an.smoothingTimeConstant = 0.8; an.minDecibels = -90; an.maxDecibels = -12;
    src.connect(an); an.connect(ctx.destination);
    Object.assign(player, { ctx, analyser: an, freq: new Uint8Array(an.frequencyBinCount), wave: new Uint8Array(an.fftSize) });
  } catch (e) { console.warn('WebAudio indisponível', e); }
}

export function playQueue(list, i) {
  player.queue = list.slice(); player.history = [];
  playIndex(i);
}
async function playIndex(i) {
  if (i < 0 || i >= player.queue.length) return;
  ensureGraph();
  player.i = i;
  const t = player.queue[i];
  try {
    const file = await t.getFile();
    if (player.i !== i) return;
    if (player.url) URL.revokeObjectURL(player.url);
    player.url = URL.createObjectURL(file);
    A.src = player.url;
    setMeta(guess(t), '');
    refreshAll();
    await A.play();
    readTags(file).then(tags => {
      if (player.queue[player.i] !== t || !tags) return;
      setMeta({ title: tags.title || player.meta.title, artist: tags.artist || player.meta.artist, album: tags.album || '' }, tags.cover || '');
      refreshAll();
    });
  } catch (e) { if (e.name !== 'AbortError') { console.warn(e); toast('Não consegui tocar este arquivo.'); } }
}
function guess(t) {
  let n = t.name.replace(AUDIO_EXT, '').replace(/_/g, ' ').replace(/^\d{1,3}[\s.\-_]+/, '').trim();
  const m = n.match(/^(.+?)\s+-\s+(.+)$/);
  return m ? { artist: m[1], title: m[2], album: '' } : { title: n, artist: '', album: '' };
}
function setMeta(m, cover) {
  if (player.meta.cover && player.meta.cover !== cover) URL.revokeObjectURL(player.meta.cover);
  player.meta = { title: m.title || '', artist: m.artist || '', album: m.album || '', cover: cover || '' };
  if ('mediaSession' in navigator) {
    try {
      navigator.mediaSession.metadata = new MediaMetadata({ title: player.meta.title, artist: player.meta.artist, album: player.meta.album, artwork: cover ? [{ src: cover, sizes: '512x512' }] : [] });
    } catch { /* ignore */ }
  }
}
export function toggle() {
  if (!hasTrack()) return;
  ensureGraph();
  A.paused ? A.play().catch(() => {}) : A.pause();
}
export function next(auto = false) {
  const q = player.queue; if (!q.length) return;
  const { shuffle, repeat } = state.music;
  if (auto && repeat === 2) { A.currentTime = 0; A.play().catch(() => {}); return; }
  player.history.push(player.i);
  let n;
  if (shuffle && q.length > 1) { do { n = Math.floor(Math.random() * q.length); } while (n === player.i); }
  else { n = player.i + 1; if (n >= q.length) { if (repeat === 1 || !auto) n = 0; else { A.pause(); A.currentTime = 0; refreshAll(); return; } } }
  playIndex(n);
}
export function prev() {
  if (A.currentTime > 4 || !player.history.length) { A.currentTime = 0; return; }
  playIndex(player.history.pop());
}
actions.musicToggle = toggle;
actions.musicNext = () => next(false);
actions.musicPrev = prev;
actions.musicShuffle = () => { commit(s => { s.music.shuffle = !s.music.shuffle; }); };
actions.musicRepeat = () => { commit(s => { s.music.repeat = (s.music.repeat + 1) % 3; }); };
actions.musicViz = () => { const m = ['bars', 'wave', 'ring']; commit(s => { s.music.viz = m[(m.indexOf(s.music.viz) + 1) % 3]; }, { render: false }); drawViz(); };
export const seekTo = pct => { if (isFinite(A.duration)) A.currentTime = A.duration * pct; };
export const setVolume = v => {
  A.volume = clamp(v, 0, 1);
  commit(s => { s.music.volume = A.volume; }, { render: false });
  $$('input[data-np="vol"]').forEach(e => e.style.setProperty('--p', A.volume * 100 + '%'));
};

function setupMediaSession() {
  if (!('mediaSession' in navigator)) return;
  const set = (a, f) => { try { navigator.mediaSession.setActionHandler(a, f); } catch { /* ignore */ } };
  set('play', () => toggle()); set('pause', () => toggle());
  set('previoustrack', () => prev()); set('nexttrack', () => next(false));
  set('seekto', d => { if (d.seekTime != null) A.currentTime = d.seekTime; });
}

/* ---------- Tags (ID3v2 e FLAC) ---------- */
const dec = (bytes, enc) => {
  try {
    if (enc === 1) {
      if (bytes[0] === 0xFE && bytes[1] === 0xFF) return new TextDecoder('utf-16be').decode(bytes.subarray(2));
      if (bytes[0] === 0xFF && bytes[1] === 0xFE) return new TextDecoder('utf-16le').decode(bytes.subarray(2));
      return new TextDecoder('utf-16le').decode(bytes);
    }
    return new TextDecoder(enc === 0 ? 'windows-1252' : enc === 2 ? 'utf-16be' : 'utf-8').decode(bytes);
  } catch { return ''; }
};
const clean = s => s.replace(/\0+$/g, '').replace(/\0/g, ' / ').trim();
const syncsafe = (b, o) => (b[o] << 21) | (b[o + 1] << 14) | (b[o + 2] << 7) | b[o + 3];
const be32 = (b, o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
const le32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;

function parseApic(body) {
  const enc = body[0];
  let p = 1, mimeEnd = p;
  while (mimeEnd < body.length && body[mimeEnd] !== 0) mimeEnd++;
  const mime = new TextDecoder('latin1').decode(body.subarray(p, mimeEnd)) || 'image/jpeg';
  p = mimeEnd + 2; // terminador + tipo da imagem
  if (enc === 1 || enc === 2) { while (p + 1 < body.length && !(body[p] === 0 && body[p + 1] === 0)) p += 2; p += 2; }
  else { while (p < body.length && body[p] !== 0) p++; p += 1; }
  const data = body.subarray(p);
  if (data.length < 100) return '';
  return URL.createObjectURL(new Blob([data], { type: mime.includes('/') ? mime : 'image/' + mime }));
}

async function readTags(file) {
  try {
    const head = new Uint8Array(await file.slice(0, 10).arrayBuffer());
    if (head[0] === 0x49 && head[1] === 0x44 && head[2] === 0x33) {
      const ver = head[3];
      if (ver < 3) return null;
      const size = syncsafe(head, 6);
      const buf = new Uint8Array(await file.slice(10, 10 + Math.min(size, 8 * 1024 * 1024)).arrayBuffer());
      let p = 0; const out = {};
      if (head[5] & 0x40) p += ver === 4 ? syncsafe(buf, 0) : be32(buf, 0) + 4;
      while (p + 10 <= buf.length) {
        const id = String.fromCharCode(buf[p], buf[p + 1], buf[p + 2], buf[p + 3]);
        if (!/^[A-Z0-9]{4}$/.test(id)) break;
        const fs = ver === 4 ? syncsafe(buf, p + 4) : be32(buf, p + 4);
        const body = buf.subarray(p + 10, p + 10 + fs);
        p += 10 + fs;
        if (!fs) continue;
        if (id === 'TIT2') out.title = clean(dec(body.subarray(1), body[0]));
        else if (id === 'TPE1') out.artist = clean(dec(body.subarray(1), body[0]));
        else if (id === 'TALB') out.album = clean(dec(body.subarray(1), body[0]));
        else if (id === 'APIC' && !out.cover) out.cover = parseApic(body);
      }
      return out;
    }
    if (head[0] === 0x66 && head[1] === 0x4C && head[2] === 0x61 && head[3] === 0x43) { // fLaC
      const buf = new Uint8Array(await file.slice(0, 6 * 1024 * 1024).arrayBuffer());
      let p = 4, last = false; const out = {};
      while (!last && p + 4 <= buf.length) {
        last = !!(buf[p] & 0x80);
        const type = buf[p] & 0x7F, len = (buf[p + 1] << 16) | (buf[p + 2] << 8) | buf[p + 3];
        const body = buf.subarray(p + 4, p + 4 + len);
        p += 4 + len;
        if (type === 4) {
          let o = 4 + le32(body, 0);
          const n = le32(body, o); o += 4;
          for (let i = 0; i < n && o + 4 <= body.length; i++) {
            const l = le32(body, o); o += 4;
            const kv = new TextDecoder().decode(body.subarray(o, o + l)); o += l;
            const eq = kv.indexOf('=');
            const k = kv.slice(0, eq).toUpperCase(), v = kv.slice(eq + 1);
            if (k === 'TITLE') out.title = v; else if (k === 'ARTIST') out.artist = out.artist || v; else if (k === 'ALBUM') out.album = v;
          }
        } else if (type === 6 && !out.cover) {
          let o = 4; const ml = be32(body, o); o += 4;
          const mime = new TextDecoder().decode(body.subarray(o, o + ml)); o += ml;
          const dl = be32(body, o); o += 4 + dl + 16;
          const dataLen = be32(body, o); o += 4;
          if (dataLen > 100 && o + dataLen <= body.length) out.cover = URL.createObjectURL(new Blob([body.subarray(o, o + dataLen)], { type: mime || 'image/jpeg' }));
        }
      }
      return out;
    }
  } catch (e) { console.warn('tags', e); }
  return null;
}

/* ---------- Visualizador ---------- */
const cache = { t: 0, a: '#0a84ff', b: '#bf5af2' };
function colors() {
  if (performance.now() - cache.t > 1500) {
    const cs = getComputedStyle(document.documentElement);
    cache.a = cs.getPropertyValue('--viz1').trim() || '#0a84ff';
    cache.b = cs.getPropertyValue('--viz2').trim() || '#bf5af2';
    cache.t = performance.now();
  }
  return cache;
}
function fitCanvas(cv) {
  const dpr = Math.min(3, devicePixelRatio || 1);
  const w = cv.clientWidth, h = cv.clientHeight;
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
  return { w, h, dpr };
}
function bandValues(n) {
  const f = player.freq, out = new Float32Array(n);
  if (!f || !player.analyser) return out;
  player.analyser.getByteFrequencyData(f);
  const top = f.length * 0.72, lo = 2;
  for (let i = 0; i < n; i++) {
    const a = lo * Math.pow(top / lo, i / n), b = lo * Math.pow(top / lo, (i + 1) / n);
    let s = 0, c = 0;
    for (let k = Math.floor(a); k <= Math.max(Math.floor(a), Math.ceil(b) - 1); k++) { s += f[k]; c++; }
    out[i] = (s / Math.max(1, c)) / 255;
  }
  return out;
}
function drawOne(cv) {
  const { w, h, dpr } = fitCanvas(cv);
  if (!w || !h) return;
  const c = cv.getContext('2d');
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.clearRect(0, 0, w, h);
  const { a, b } = colors();
  const mode = cv.dataset.viz === 'mini' ? 'bars' : state.music.viz;
  const mini = cv.dataset.viz === 'mini';
  const g = c.createLinearGradient(0, h, 0, 0);
  g.addColorStop(0, a); g.addColorStop(1, b);
  if (mode === 'bars') {
    const n = mini ? 14 : Math.max(24, Math.min(96, Math.floor(w / 11)));
    const v = bandValues(n), gap = mini ? 2 : Math.max(2, w / n * 0.28), bw = (w - gap * (n - 1)) / n;
    c.fillStyle = g;
    for (let i = 0; i < n; i++) {
      const val = Math.pow(v[i], 1.35);
      const bh = Math.max(mini ? 2 : 3, val * (mini ? h : h * 0.5));
      const x = i * (bw + gap), r = Math.min(bw / 2, 6);
      c.beginPath();
      if (mini) c.roundRect(x, h - bh, bw, bh, r);
      else c.roundRect(x, h / 2 - bh, bw, bh * 2, r);
      c.fill();
    }
  } else if (mode === 'wave' && player.analyser) {
    player.analyser.getByteTimeDomainData(player.wave);
    const d = player.wave, step = Math.max(1, Math.floor(d.length / w));
    c.lineWidth = 3; c.lineJoin = 'round'; c.strokeStyle = g; c.shadowColor = a; c.shadowBlur = 14;
    c.beginPath();
    for (let x = 0; x < w; x++) { const y = (d[Math.min(d.length - 1, x * step)] / 255) * h; x ? c.lineTo(x, y) : c.moveTo(x, y); }
    c.stroke();
  } else if (mode === 'ring') {
    const n = 90, v = bandValues(n), cx = w / 2, cy = h / 2, r0 = Math.min(w, h) * 0.24, rot = performance.now() / 9000;
    const gr = c.createLinearGradient(0, 0, w, h); gr.addColorStop(0, a); gr.addColorStop(1, b);
    c.strokeStyle = gr; c.lineCap = 'round'; c.lineWidth = Math.max(2, Math.min(w, h) * 0.014);
    for (let i = 0; i < n; i++) {
      const ang = rot + (i / n) * Math.PI * 2, len = 4 + Math.pow(v[i], 1.3) * Math.min(w, h) * 0.26;
      c.beginPath(); c.moveTo(cx + Math.cos(ang) * r0, cy + Math.sin(ang) * r0); c.lineTo(cx + Math.cos(ang) * (r0 + len), cy + Math.sin(ang) * (r0 + len)); c.stroke();
    }
  } else {
    c.strokeStyle = a; c.globalAlpha = 0.4; c.lineWidth = 2; c.beginPath(); c.moveTo(0, h / 2); c.lineTo(w, h / 2); c.stroke(); c.globalAlpha = 1;
  }
}
export function drawViz() { $$('canvas[data-viz]').forEach(drawOne); }
function startViz() {
  if (player.raf || document.hidden) return;
  const loop = () => {
    if (A.paused || document.hidden) { player.raf = 0; return; }
    drawViz();
    player.raf = requestAnimationFrame(loop);
  };
  player.raf = requestAnimationFrame(loop);
}

/* ---------- Interface ---------- */
const fmtT = s => { if (!isFinite(s)) return '0:00'; s = Math.floor(s); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const hue = s => { let h = 0; for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) % 360; return h; };
export const artStyle = () => {
  const m = player.meta;
  if (m.cover) return `background-image:url('${m.cover}')`;
  const h = hue(m.title + m.artist);
  return `background:linear-gradient(135deg,hsl(${h} 70% 55%),hsl(${(h + 60) % 360} 70% 45%))`;
};

export function paintTime() {
  const cur = A.currentTime || 0, dur = A.duration || 0;
  $$('[data-np="cur"]').forEach(e => { e.textContent = fmtT(cur); });
  $$('[data-np="dur"]').forEach(e => { e.textContent = fmtT(dur); });
  $$('input[data-np="seek"]').forEach(e => { if (document.activeElement !== e) e.value = dur ? (cur / dur) * 1000 : 0; e.style.setProperty('--p', (dur ? cur / dur * 100 : 0) + '%'); });
  if ('mediaSession' in navigator && dur && isFinite(dur)) { try { navigator.mediaSession.setPositionState({ duration: dur, position: Math.min(cur, dur), playbackRate: 1 }); } catch { /* ignore */ } }
}

let refreshHook = () => {};
export const onRefresh = f => { refreshHook = f; };
function refreshAll() { refreshHook(); }

const playBtn = () => ic(A.paused ? 'play' : 'pause', 26);

export function miniHtml() {
  const t = current();
  if (!t) return '';
  const m = player.meta;
  return `<div class="mini-art" style="${artStyle()}" data-act="go" data-view="music"></div>
    <div class="mini-info" data-act="go" data-view="music"><b>${esc(m.title || t.name)}</b><span>${esc(m.artist || 'Desconhecido')}</span></div>
    <canvas data-viz="mini" class="mini-viz"></canvas>
    <button class="icon-btn" data-act="musicPrev" aria-label="Anterior">${ic('prev', 20)}</button>
    <button class="icon-btn big" data-act="musicToggle" aria-label="Tocar/Pausar">${playBtn()}</button>
    <button class="icon-btn" data-act="musicNext" aria-label="Próxima">${ic('next', 20)}</button>`;
}

export function nowHtml(variant = 'full') {
  const t = current(), m = player.meta;
  const { shuffle, repeat } = state.music;
  const title = t ? (m.title || t.name) : 'Nada tocando';
  const sub = t ? [m.artist, m.album].filter(Boolean).join(' · ') || '—' : 'Escolha uma pasta e toque uma música';
  return `<div class="np v-${variant}">
    <div class="np-art ${t ? '' : 'empty'}" style="${t ? artStyle() : ''}">${t ? '' : ic('music', 56)}</div>
    <div class="np-meta"><h2 data-np="title">${esc(title)}</h2><p data-np="sub">${esc(sub)}</p></div>
    <canvas data-viz="${variant}" class="viz" data-act="musicViz" title="Toque para trocar o visual"></canvas>
    <div class="seek"><span data-np="cur">0:00</span><input type="range" min="0" max="1000" value="0" data-np="seek" aria-label="Posição"><span data-np="dur">0:00</span></div>
    <div class="ctrls">
      <button class="icon-btn ${shuffle ? 'on' : ''}" data-act="musicShuffle" aria-label="Aleatório">${ic('shuffle', 20)}</button>
      <button class="icon-btn" data-act="musicPrev" aria-label="Anterior">${ic('prev', 26)}</button>
      <button class="icon-btn play" data-act="musicToggle" aria-label="Tocar/Pausar">${playBtn()}</button>
      <button class="icon-btn" data-act="musicNext" aria-label="Próxima">${ic('next', 26)}</button>
      <button class="icon-btn ${repeat ? 'on' : ''}" data-act="musicRepeat" aria-label="Repetir">${ic('repeat', 20)}${repeat === 2 ? '<sup>1</sup>' : ''}</button>
    </div>
    ${variant === 'full' ? `<div class="vol">${ic('vol', 18)}<input type="range" min="0" max="100" value="${Math.round(A.volume * 100)}" data-np="vol" aria-label="Volume"></div>` : ''}
  </div>`;
}

function libHtml() {
  const roots = lib.roots.map(r => `<span class="chip ${r.id === lib.rootId ? 'on' : ''}" data-act="musicRoot" data-id="${r.id}">${r.perm !== 'granted' ? ic('lock', 14) : ic('folder', 14)} ${esc(r.name)}<button class="x" data-act="musicRemoveRoot" data-id="${r.id}" aria-label="Remover">×</button></span>`).join('');
  const add = supported
    ? `<button class="btn" data-act="musicAddFolder">${ic('plus', 16)} Adicionar pasta</button>`
    : `<button class="btn" data-act="musicFiles">${ic('plus', 16)} Escolher músicas</button><button class="btn" data-act="musicFolderInput">${ic('folder', 16)} Escolher pasta</button>`;
  let body = '';
  const q = lib.q.trim().toLowerCase();
  if (!lib.roots.length) {
    body = `<div class="empty-state">${ic('folder', 40)}<p>${supported ? 'Adicione as pastas de música do seu PC. Elas ficam salvas neste navegador.' : 'Este navegador não permite guardar pastas. Escolha músicas ou uma pasta a cada sessão. No Windows, use o Edge ou o Chrome para salvar suas pastas.'}</p></div>`;
  } else if (!lib.trail.length) {
    body = `<div class="empty-state"><p>Escolha uma pasta acima.</p></div>`;
  } else {
    const crumbs = lib.trail.map((d, i) => `<button class="crumb" data-act="musicCrumb" data-i="${i}">${esc(d.name)}</button>`).join('<span class="sep">›</span>');
    let rows = '';
    if (q && lib.index) {
      const res = lib.index.filter(f => f.path.toLowerCase().includes(q)).slice(0, 300);
      lib._results = res;
      rows = res.map((f, i) => trackRow(f, i, 'search', f.path.split('/').slice(-2, -1)[0])).join('') || '<p class="muted pad">Nada encontrado.</p>';
    } else {
      const dirs = lib.dirs.map((d, i) => ({ d, i })).filter(x => !q || x.d.name.toLowerCase().includes(q));
      const files = lib.files.map((f, i) => ({ f, i })).filter(x => !q || x.f.name.toLowerCase().includes(q));
      rows = dirs.map(({ d, i }) => `<div class="item" data-act="musicOpenDir" data-i="${i}"><span class="ico">${ic('folder', 20)}</span><div class="grow"><div class="t">${esc(d.name)}</div></div>${ic('chev', 16)}</div>`).join('')
        + files.map(({ f, i }) => trackRow(f, i, 'dir')).join('');
      if (!rows) rows = lib.loading ? '<p class="muted pad">Carregando…</p>' : '<p class="muted pad">Pasta vazia.</p>';
    }
    body = `<div class="crumbs">${lib.trail.length > 1 ? `<button class="icon-btn" data-act="musicUp" aria-label="Voltar">${ic('back', 18)}</button>` : ''}${crumbs}</div>
      <div class="row wrap gap">
        <button class="btn primary" data-act="musicPlayAll" data-shuffle="0">${ic('play', 14)} Tocar tudo</button>
        <button class="btn" data-act="musicPlayAll" data-shuffle="1">${ic('shuffle', 16)} Aleatório</button>
        <button class="btn ghost" data-act="musicIndex">${lib.indexing ? `Indexando… ${lib.indexCount || 0}` : lib.index ? `Reindexar (${lib.index.length})` : 'Indexar para busca'}</button>
      </div>
      <div class="list">${rows}</div>`;
  }
  return `<div class="chips">${roots}${add}</div>
    <label class="search">${ic('search', 18)}<input type="search" placeholder="${lib.index ? 'Buscar em toda a biblioteca' : 'Filtrar nesta pasta'}" value="${esc(lib.q)}" data-music-q></label>
    ${body}`;
}
function trackRow(f, i, src, sub = '') {
  const cur = current(), on = cur && cur.path === f.path;
  const name = f.name.replace(AUDIO_EXT, '');
  return `<div class="item ${on ? 'playing' : ''}" data-act="musicPlay" data-src="${src}" data-i="${i}"><span class="ico">${on ? '<span class="eq"><i></i><i></i><i></i></span>' : ic('music', 18)}</span><div class="grow"><div class="t">${esc(name)}</div>${sub ? `<div class="meta">${esc(sub)}</div>` : ''}</div></div>`;
}

export function renderMusicView() {
  return `<header class="page-head"><h1>Música</h1><p class="muted">Biblioteca do seu PC · toque no visualizador para trocar o estilo</p></header>
  <div class="music-grid">
    <section class="card glass" id="np-wrap">${nowHtml('full')}</section>
    <section class="card glass" id="lib">${libHtml()}</section>
  </div>
  <input type="file" id="music-files" accept="audio/*,.flac,.mp3,.m4a,.ogg,.opus,.wav" multiple hidden>
  <input type="file" id="music-folder" webkitdirectory multiple hidden>`;
}
export function mountMusic() {
  paintTime(); drawViz();
  $$('input[data-np="vol"]').forEach(e => { e.value = Math.round(A.volume * 100); e.style.setProperty('--p', A.volume * 100 + '%'); });
}
export function refreshNow() {
  const w = $('#np-wrap');
  if (w) { w.innerHTML = nowHtml('full'); mountMusic(); }
  refreshLib();
}
export function refreshLib() {
  const el = $('#lib');
  if (el) {
    const sc = el.querySelector('.list')?.scrollTop;
    const focused = document.activeElement?.matches('[data-music-q]');
    el.innerHTML = libHtml();
    if (focused) { const i = $('[data-music-q]', el); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }
    if (sc) { const l = el.querySelector('.list'); if (l) l.scrollTop = sc; }
  }
}

#!/usr/bin/env node
/*
 * Agente do Planner — lê CPU, RAM, GPU (NVIDIA) e discos do PC e envia ao app.
 * Sem dependências: só precisa do Node.js 18+.
 *
 *   node agent/agent.js
 *
 * Também serve o próprio app em http://localhost:7799 (instale como PWA por lá).
 * Variáveis: PORT (padrão 7799) · HOST (padrão 127.0.0.1; use 0.0.0.0 para liberar na rede local).
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFile } = require('child_process');

const PORT = Number(process.env.PORT) || 7799;
const HOST = process.env.HOST || '127.0.0.1';
const ROOT = path.resolve(__dirname, '..');
const IS_WIN = process.platform === 'win32';

/* ---------- CPU ---------- */
let prev = os.cpus().map(c => ({ ...c.times }));
function sampleCpu() {
  const cur = os.cpus();
  const cores = cur.map((c, i) => {
    const p = prev[i] || c.times;
    const sum = o => o.user + o.nice + o.sys + o.idle + o.irq;
    const total = sum(c.times) - sum(p);
    const idle = c.times.idle - p.idle;
    return total > 0 ? Math.round((1 - idle / total) * 1000) / 10 : 0;
  });
  prev = cur.map(c => ({ ...c.times }));
  const load = cores.length ? Math.round(cores.reduce((a, b) => a + b, 0) / cores.length * 10) / 10 : 0;
  return { model: (cur[0]?.model || 'CPU').replace(/\s+/g, ' ').replace(/\(R\)|\(TM\)/g, '').trim(), load, cores, speed: cur[0]?.speed || 0 };
}

/* ---------- GPU (NVIDIA via nvidia-smi, opcional) ---------- */
let gpu = null, gpuFailUntil = 0, gpuBusy = false;
function sampleGpu() {
  if (gpuBusy || Date.now() < gpuFailUntil) return;
  gpuBusy = true;
  execFile('nvidia-smi', ['--query-gpu=name,utilization.gpu,memory.used,memory.total,temperature.gpu', '--format=csv,noheader,nounits'], { timeout: 2500, windowsHide: true }, (err, out) => {
    gpuBusy = false;
    if (err || !out) { gpu = null; gpuFailUntil = Date.now() + 60000; return; }
    const [name, load, used, total, temp] = out.split('\n')[0].split(',').map(s => s.trim());
    gpu = { name: name.replace(/NVIDIA |GeForce /g, ''), load: Number(load) || 0, memUsed: Number(used) || 0, memTotal: Number(total) || 0, temp: temp && !isNaN(temp) ? Number(temp) : null };
  });
}

/* ---------- Discos ---------- */
let disks = [];
function sampleDisks() {
  const mounts = IS_WIN ? 'CDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map(l => l + ':\\') : ['/'];
  const out = [];
  for (const m of mounts) {
    try {
      if (IS_WIN && !fs.existsSync(m)) continue;
      const s = fs.statfsSync(m);
      out.push({ mount: IS_WIN ? m.slice(0, 2) : m, total: s.blocks * s.bsize, free: s.bavail * s.bsize });
    } catch { /* ignora */ }
  }
  disks = out;
}

function snapshot() {
  const total = os.totalmem(), free = os.freemem();
  return {
    t: Date.now(), host: os.hostname(), platform: process.platform, uptime: Math.round(os.uptime()),
    cpu: sampleCpu(),
    mem: { total, used: total - free, pct: Math.round((1 - free / total) * 1000) / 10 },
    gpu, disks,
  };
}

/* ---------- Servidor ---------- */
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };
const clients = new Set();

function cors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Private-Network', 'true');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', '*');
}

const server = http.createServer((req, res) => {
  cors(res);
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/stats') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    return res.end(JSON.stringify(snapshot()));
  }
  if (url.pathname === '/stream') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
    res.write(`data: ${JSON.stringify(snapshot())}\n\n`);
    clients.add(res);
    req.on('close', () => clients.delete(res));
    return;
  }
  // Arquivos estáticos do app (somente pastas do app, nunca o agente em si).
  let rel = decodeURIComponent(url.pathname);
  if (rel === '/') rel = '/index.html';
  const file = path.normalize(path.join(ROOT, rel));
  const inApp = file.startsWith(ROOT + path.sep) && !file.startsWith(path.join(ROOT, 'agent') + path.sep) && !path.basename(file).startsWith('.');
  if (!inApp || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end('Não encontrado'); }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
  fs.createReadStream(file).pipe(res);
});

setInterval(() => {
  if (!clients.size) return;
  sampleGpu();
  const msg = `data: ${JSON.stringify(snapshot())}\n\n`;
  for (const c of clients) c.write(msg);
}, 1000);
sampleDisks();
setInterval(sampleDisks, 60000);
sampleGpu();

server.listen(PORT, HOST, () => {
  console.log(`\n  Agente do Planner rodando\n  App:    http://localhost:${PORT}\n  Stats:  http://localhost:${PORT}/stats\n  (Ctrl+C para parar)\n`);
});
server.on('error', e => {
  if (e.code === 'EADDRINUSE') console.error(`A porta ${PORT} já está em uso — o agente provavelmente já está rodando.`);
  else console.error(e);
  process.exit(1);
});

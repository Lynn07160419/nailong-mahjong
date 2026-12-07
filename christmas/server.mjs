import http from 'node:http';
import { createReadStream, existsSync, readFileSync, realpathSync } from 'node:fs';
import { mkdir, writeFile, rename, stat } from 'node:fs/promises';
import { resolve, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes, randomUUID, createHash } from 'node:crypto';
import { networkInterfaces } from 'node:os';
import { TYPES, COLORS, treePoint } from './shared.js';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.woff2': 'font/woff2' };
const ASSETS = new Set([...Object.values(TYPES).map(t => t.image).filter(Boolean), '/assets/ui/icon-64.png']);
const PUBLIC = new Set(['index.html', 'app.js', 'styles.css', 'scene3d.js', 'shared.js', 'art.js', 'motion.js', 'favicon.svg']);
const fail = (status, message) => Object.assign(new Error(message), { status });
const hash = value => createHash('sha256').update(value).digest('hex');
const text = (value, length, field, required = false) => {
  if (typeof value !== 'string') throw fail(400, `请填写${field}`);
  const result = value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim();
  if ([...result].length > length) throw fail(400, `${field}最多 ${length} 个字`);
  if (required && !result) throw fail(400, `请填写${field}`);
  return result;
};
const number = (value, min, max) => {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) throw fail(400, '挂件位置或大小无效');
  return value;
};
const activeOrnaments = state => state.ornaments.filter(item => !item.deletedAt);
function checkCapacity(state, owner) {
  const active = activeOrnaments(state);
  if (active.length >= 160) throw fail(409, '树上已经挂满啦，先取下一个自己的挂件吧');
  if (active.filter(item => item.owner === owner).length >= 30) throw fail(409, '你已挂了 30 个，先取下一个再挂吧');
}
function localAddress(interfaces) {
  const virtual = /^(?:lo\d*$|utun|tun|tap|vpn|ppp|awdl|llw|bridge|br-|docker|veth|virbr|vmnet|vboxnet|vethernet|tailscale|zt|wg|ham|ipsec|gif|stf)/i;
  const candidates = [];
  for (const [name, entries] of Object.entries(interfaces)) {
    if (virtual.test(name)) continue;
    for (const entry of entries || []) {
      if (entry.internal || !['IPv4', 4].includes(entry.family)) continue;
      const parts = entry.address.split('.').map(Number);
      if (parts.length !== 4 || parts.some(part => !Number.isInteger(part) || part < 0 || part > 255)) continue;
      const [a, b] = parts;
      if (a === 0 || a === 127 || a >= 224 || (a === 169 && b === 254) || (a === 198 && [18, 19].includes(b)) || (a === 100 && b >= 64 && b <= 127)) continue;
      const privateAddress = a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
      candidates.push({ address: entry.address, privateAddress });
    }
  }
  return candidates.sort((a, b) => Number(b.privateAddress) - Number(a.privateAddress))[0]?.address;
}

export function createChristmasServer({
  dataDir = process.env.CHRISTMAS_DATA_DIR || resolve(ROOT, '.data/christmas'),
  rateLimit = 90,
  publicOrigin = process.env.CHRISTMAS_PUBLIC_ORIGIN,
  secureCookie = process.env.CHRISTMAS_SECURE_COOKIE === '1',
  getNetworkInterfaces = networkInterfaces,
} = {}) {
  const file = resolve(dataDir, 'tree.json');
  let publicUrl;
  if (publicOrigin) {
    const url = new URL(publicOrigin);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('CHRISTMAS_PUBLIC_ORIGIN 必须是 HTTP 或 HTTPS 网站地址');
    publicUrl = url.origin + url.pathname.replace(/\/?$/, '/');
  }
  let state = { version: 1, revision: 0, ornaments: [] };
  if (existsSync(file)) {
    state = JSON.parse(readFileSync(file, 'utf8'));
    if (state.version !== 1 || !Array.isArray(state.ornaments) || !Number.isInteger(state.revision)) throw new Error('圣诞树存档格式不正确，已停止启动以保留原文件');
  }
  const streams = new Map();
  const rates = new Map();
  let queue = Promise.resolve();
  const view = owner => ({
    revision: state.revision,
    ornaments: activeOrnaments(state).map(({ owner: creator, hearts, requestId, deletedAt, ...item }) => ({ ...item, mine: creator === owner, hearts: hearts.length, liked: hearts.includes(owner) })),
  });
  const broadcast = () => {
    for (const [res, owner] of streams) {
      if (res.writableLength > 256_000) { res.destroy(); streams.delete(res); continue; }
      res.write(`event: tree\ndata: ${JSON.stringify(view(owner))}\n\n`);
    }
  };
  const mutate = fn => {
    const operation = queue.then(async () => {
      const next = structuredClone(state);
      const beforeCleanup = next.ornaments.length;
      const cutoff = Date.now() - 24 * 60 * 60 * 1000;
      next.ornaments = next.ornaments.filter(item => !item.deletedAt || Date.parse(item.deletedAt) > cutoff);
      const changed = fn(next);
      if (changed === false && beforeCleanup === next.ornaments.length) return;
      next.revision++;
      await mkdir(dataDir, { recursive: true });
      await writeFile(file + '.tmp', JSON.stringify(next), { mode: 0o600 });
      await rename(file + '.tmp', file);
      state = next;
      broadcast();
    });
    queue = operation.catch(() => {});
    return operation;
  };
  function session(req, res) {
    let token = /(?:^|;\s*)naiwa_tree=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie || '')?.[1];
    if (!token || secureCookie) {
      token ||= randomBytes(32).toString('hex');
      res.setHeader('Set-Cookie', `naiwa_tree=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000${secureCookie ? '; Secure' : ''}`);
    }
    return hash(token);
  }
  async function body(req) {
    if (!req.headers['content-type']?.startsWith('application/json')) throw fail(415, '请使用 JSON 请求');
    const chunks = []; let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 12_000) throw fail(413, '留言太长了');
      chunks.push(chunk);
    }
    try {
      const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error();
      return parsed;
    } catch { throw fail(400, '请求格式不正确'); }
  }
  function send(res, code, data) {
    res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(data));
  }
  function shareUrl(req) {
    if (publicUrl) return publicUrl;
    const url = new URL(`${req.socket.encrypted ? 'https' : 'http'}://${req.headers.host || 'localhost'}`);
    if (url.username || url.password || url.pathname !== '/' || url.search || url.hash) throw fail(400, '邀请地址无效');
    const loopback = url.hostname === 'localhost' || url.hostname.endsWith('.localhost') || ['[::1]', '::1'].includes(url.hostname) || /^127\./.test(url.hostname);
    if (loopback) {
      const address = localAddress(getNetworkInterfaces());
      if (address) {
        url.hostname = address;
        url.port ||= String(req.socket.localPort);
      }
    }
    return url.origin + '/';
  }
  const server = http.createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    try {
      const path = new URL(req.url, 'http://localhost').pathname;
      if (path.startsWith('/api/')) {
        if (req.headers['sec-fetch-site'] === 'cross-site' || (req.headers.origin && new URL(req.headers.origin).host !== req.headers.host)) throw fail(403, '请从圣诞树页面操作');
        if (path === '/api/share' && req.method === 'GET') return send(res, 200, { url: shareUrl(req) });
        const owner = session(req, res);
        if (path === '/api/tree' && req.method === 'GET') return send(res, 200, view(owner));
        if (path === '/api/events' && req.method === 'GET') {
          if (streams.size >= 100) throw fail(503, '小屋有点热闹，请稍后再来');
          res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
          res.write(`retry: 2000\nevent: tree\ndata: ${JSON.stringify(view(owner))}\n\n`);
          streams.set(res, owner);
          req.on('close', () => streams.delete(res));
          return;
        }
        if (path !== '/api/action' || req.method !== 'POST') throw fail(404, '没有这个接口');
        const bucket = rates.get(owner) || { at: Date.now(), count: 0 };
        if (Date.now() - bucket.at > 60_000) { bucket.at = Date.now(); bucket.count = 0; }
        bucket.count++;
        rates.set(owner, bucket);
        if (bucket.count > rateLimit) throw fail(429, '动作有点快，休息一小会再试');
        const data = await body(req);
        let receipt;
        await mutate(next => {
          if (data.action === 'add') {
            const requestId = text(data.requestId, 64, '请求编号', true);
            const existing = next.ornaments.find(item => item.owner === owner && item.requestId === requestId);
            if (existing) { receipt = { action: 'add', id: existing.id }; return false; }
            checkCapacity(next, owner);
            if (!Object.hasOwn(TYPES, data.type) || !COLORS.includes(data.color)) throw fail(400, '请选择一个挂件');
            const p = treePoint(number(data.x, 0, 100), number(data.y, 0, 100));
            const id = randomUUID();
            next.ornaments.push({ id, requestId, owner, type: data.type, color: data.color, ...p, size: number(data.size, .65, 1.45), rotation: number(data.rotation, -60, 60), name: text(data.name, 16, '名字', true), message: text(data.message, 160, '留言'), hearts: [], createdAt: new Date().toISOString() });
            receipt = { action: 'add', id };
            return;
          }
          const item = next.ornaments.find(item => item.id === data.id);
          if (!item) throw fail(404, '这个挂件已经被取下了');
          receipt = { action: data.action, id: item.id };
          if (data.action === 'heart') {
            if (item.deletedAt) throw fail(404, '这个挂件已经被取下了');
            if (typeof data.liked !== 'boolean') throw fail(400, '爱心状态无效');
            const liked = item.hearts.includes(owner);
            if (liked === data.liked) return false;
            if (data.liked) {
              if (item.hearts.length >= 5000) throw fail(409, '已经收到好多爱心啦');
              item.hearts.push(owner);
            } else item.hearts = item.hearts.filter(id => id !== owner);
            return;
          }
          if (item.owner !== owner) throw fail(403, '只能修改自己的挂件');
          if (data.action === 'remove') {
            if (item.deletedAt) return false;
            item.deletedAt = new Date().toISOString();
            return;
          }
          if (data.action === 'restore') {
            if (!item.deletedAt) return false;
            checkCapacity(next, owner);
            delete item.deletedAt;
            return;
          }
          if (data.action !== 'edit') throw fail(400, '不支持这个操作');
          if (item.deletedAt) throw fail(404, '这个挂件已经被取下了');
          if (data.type !== undefined) {
            if (!Object.hasOwn(TYPES, data.type)) throw fail(400, '请选择一个挂件');
            item.type = data.type;
          }
          if (data.color !== undefined) {
            if (!COLORS.includes(data.color)) throw fail(400, '请选择挂件颜色');
            item.color = data.color;
          }
          if (data.message !== undefined) item.message = text(data.message, 160, '留言');
          if (data.name !== undefined) item.name = text(data.name, 16, '名字', true);
          if (data.x !== undefined || data.y !== undefined) Object.assign(item, treePoint(number(data.x, 0, 100), number(data.y, 0, 100)));
          if (data.size !== undefined) item.size = number(data.size, .65, 1.45);
          if (data.rotation !== undefined) item.rotation = number(data.rotation, -60, 60);
        });
        return send(res, 200, { ...view(owner), receipt });
      }
      if (!['GET', 'HEAD'].includes(req.method)) throw fail(405, '不支持这个操作');
      const publicName = path === '/' ? 'index.html' : path.slice(1);
      let asset;
      if (PUBLIC.has(publicName)) asset = resolve(ROOT, 'christmas', publicName);
      else if (['/vendor/three/three.module.js', '/vendor/three/three.core.js'].includes(path)) asset = resolve(ROOT, 'node_modules/three/build', path.split('/').pop());
      else if (ASSETS.has(path)) asset = resolve(ROOT, '.' + path);
      else throw fail(404, '没有找到页面');
      const info = await stat(asset);
      res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; font-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
      res.writeHead(200, { 'Content-Type': MIME[extname(asset)], 'Content-Length': info.size, 'Cache-Control': 'no-cache' });
      if (req.method === 'HEAD') return res.end();
      createReadStream(asset).on('error', () => res.destroy()).pipe(res);
    } catch (error) {
      if (res.headersSent) return res.end();
      if (!error.status && error.code !== 'ENOENT') console.error('Christmas:', error);
      send(res, error.status || (error.code === 'ENOENT' ? 404 : 500), { error: error.status ? error.message : '暂时没有保存成功，请再试一次' });
    }
  });
  server.requestTimeout = 15_000;
  const heartbeat = setInterval(() => {
    for (const res of streams.keys()) res.write(': heartbeat\n\n');
    for (const [owner, bucket] of rates) if (Date.now() - bucket.at > 120_000) rates.delete(owner);
  }, 20_000);
  heartbeat.unref();
  return {
    server,
    async close() {
      clearInterval(heartbeat);
      for (const res of streams.keys()) res.end();
      await queue;
      await new Promise(done => server.close(done));
    },
  };
}

if (process.argv[1] && existsSync(resolve(process.argv[1])) && realpathSync(resolve(process.argv[1])) === fileURLToPath(import.meta.url)) {
  const app = createChristmasServer();
  const host = process.env.CHRISTMAS_HOST || '0.0.0.0';
  const port = Number(process.env.CHRISTMAS_PORT || 4175);
  app.server.listen(port, host, () => {
    const boundPort = app.server.address().port;
    console.log(`奶蛙圣诞树 Local: http://127.0.0.1:${boundPort}/`);
    const address = host === '0.0.0.0' && localAddress(networkInterfaces());
    if (address) console.log(`Network: http://${address}:${boundPort}/`);
  });
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, async () => { await app.close(); process.exit(0); });
}

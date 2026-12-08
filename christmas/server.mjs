import http from 'node:http';
import { createReadStream, existsSync, readFileSync, realpathSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import { resolve, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { networkInterfaces } from 'node:os';
import { TYPES, COLORS, treePoint } from './shared.js';
import { ChristmasStore } from './store.mjs';
import { createIdentity } from './identity.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.woff2': 'font/woff2' };
const ASSETS = new Set([...Object.values(TYPES).map(t => t.image).filter(Boolean), '/assets/ui/icon-64.png']);
// Post-processing add-ons for the glow effect. Their bare 'three' import is rewritten to the vendored module.
const ADDONS = new Set(['postprocessing/EffectComposer.js', 'postprocessing/RenderPass.js', 'postprocessing/UnrealBloomPass.js', 'postprocessing/OutputPass.js', 'postprocessing/ShaderPass.js', 'postprocessing/MaskPass.js', 'postprocessing/Pass.js', 'shaders/CopyShader.js', 'shaders/LuminosityHighPassShader.js', 'shaders/OutputShader.js', 'environments/RoomEnvironment.js']);
// Trees made before names were asked for are all called 我的圣诞树; visitors see whose tree it is instead.
export const displayTreeName = (name, ownerName = '') => name === '我的圣诞树' ? (ownerName ? `${ownerName}的圣诞树` : '朋友的圣诞树') : name;
const PUBLIC = new Set(['index.html', 'boot.js', 'app.js', 'styles.css', 'scene3d.js', 'shared.js', 'art.js', 'motion.js', 'personal.js', 'snow.js', 'turn-gesture.js', 'favicon.svg']);
const fail = (status, message) => Object.assign(new Error(message), { status });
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
  dataDir = process.env.CHRISTMAS_DATA_DIR || resolve(ROOT, '.data/christmas'), rateLimit = 90,
  publicOrigin = process.env.CHRISTMAS_PUBLIC_ORIGIN, secureCookie = process.env.CHRISTMAS_SECURE_COOKIE === '1',
  getNetworkInterfaces = networkInterfaces, now = Date.now, sessionMaxAge = 30 * 86400000, authRateLimit = 12,
  trustProxy = process.env.CHRISTMAS_TRUST_PROXY === '1',
} = {}) {
  let publicUrl;
  if (publicOrigin) {
    const url = new URL(publicOrigin);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('CHRISTMAS_PUBLIC_ORIGIN 必须是 HTTP 或 HTTPS 网站地址');
    publicUrl = url.origin + url.pathname.replace(/\/?$/, '/');
  }
  const store = new ChristmasStore(dataDir), identities = createIdentity({ store, secureCookie, now, sessionMaxAge, authRateLimit, trustProxy });
  const streams = new Map(), rates = new Map();
  function selectedTree(url) {
    const id = url.searchParams.has('tree') ? url.searchParams.get('tree') : 'shared';
    if (!id || url.searchParams.getAll('tree').length > 1 || !store.tree(id)) throw fail(404, '这棵圣诞树没有找到，请确认邀请链接');
    return id;
  }
  function broadcast(treeIds) {
    for (const [res, stream] of streams) {
      if (!identities.valid(stream.identity) || res.writableLength > 256000) { res.end(); streams.delete(res); continue; }
      if (treeIds.includes(stream.treeId)) res.write(`event: tree\ndata: ${JSON.stringify(store.view(stream.treeId, stream.identity))}\n\n`);
    }
  }
  function closeRevoked(hashes) {
    for (const [res, stream] of streams) if (hashes.includes(stream.identity.sessionHash) || hashes.includes(stream.identity.anonymousHash)) { res.end(); streams.delete(res); }
  }
  function capacity(treeId, owner) {
    if (store.get('SELECT COUNT(*) AS count FROM ornaments WHERE tree_id = ? AND deleted_at IS NULL', treeId).count >= 160) throw fail(409, '树上已经挂满啦，先取下一个自己的挂件吧');
    if (store.get('SELECT COUNT(*) AS count FROM ornaments WHERE tree_id = ? AND owner = ? AND deleted_at IS NULL', treeId, owner).count >= 30) throw fail(409, '你已挂了 30 个，先取下一个再挂吧');
  }
  function perform(treeId, identity, data) {
    return store.transaction(() => {
      const tree = store.tree(treeId), owner = identity.owner, isOwner = identity.user?.id === tree.owner_id;
      const cleaned = store.run('DELETE FROM ornaments WHERE tree_id = ? AND deleted_at IS NOT NULL AND deleted_at <= ?', treeId, new Date(now() - 86400000).toISOString()).changes;
      let changed = false, id = data.id;
      if (data.action === 'settings') {
        if (!isOwner) throw fail(403, '只有树主人可以设置这棵树');
        const name = data.name === undefined ? tree.name : text(data.name, 32, '树的名字', true), theme = data.theme === undefined ? tree.theme : data.theme;
        if (!['forest', 'pink', 'blue'].includes(theme)) throw fail(400, '请选择树的颜色');
        changed = name !== tree.name || theme !== tree.theme; id = treeId;
        if (changed) store.run('UPDATE trees SET name = ?, theme = ? WHERE id = ?', name, theme, treeId);
      } else if (data.action === 'add') {
        const requestId = text(data.requestId, 64, '请求编号', true);
        const existing = store.get('SELECT id FROM ornaments WHERE tree_id = ? AND owner = ? AND request_id = ?', treeId, owner, requestId);
        if (existing) id = existing.id;
        else {
          capacity(treeId, owner);
          if (!Object.hasOwn(TYPES, data.type) || !COLORS.includes(data.color)) throw fail(400, '请选择一个挂件');
          id = randomUUID();
          store.insertOrnament(treeId, { id, owner, requestId, type: data.type, color: data.color, ...treePoint(number(data.x, 0, 100), number(data.y, 0, 100)), size: number(data.size, .65, 1.45), rotation: number(data.rotation, -60, 60), name: text(data.name, 16, '署名', true), message: text(data.message, 160, '祝福'), createdAt: new Date(now()).toISOString() });
          changed = true;
        }
      } else {
        const item = typeof id === 'string' && store.get('SELECT * FROM ornaments WHERE id = ? AND tree_id = ?', id, treeId);
        if (!item) throw fail(404, '它已经被取下了');
        if (data.action === 'heart') {
          if (item.deleted_at) throw fail(404, '它已经被取下了');
          if (typeof data.liked !== 'boolean') throw fail(400, '爱心状态无效');
          const liked = Boolean(store.get('SELECT 1 FROM hearts WHERE ornament_id = ? AND owner = ?', id, owner));
          if (data.liked !== liked) {
            if (data.liked) {
              // Hearts belong to wishes; a decoration without words has nothing to thank.
              if (!item.message) throw fail(409, '装饰没有祝福，不能送爱心');
              if (store.get('SELECT COUNT(*) AS count FROM hearts WHERE ornament_id = ?', id).count >= 5000) throw fail(409, '已经收到好多爱心啦');
              store.run('INSERT INTO hearts VALUES (?, ?)', id, owner);
            } else store.run('DELETE FROM hearts WHERE ornament_id = ? AND owner = ?', id, owner);
            changed = true;
          }
        } else {
          const mine = item.owner === owner;
          if (!mine && !isOwner) throw fail(403, '只能修改自己的挂件');
          if (data.action === 'remove') { if (!item.deleted_at) { store.run('UPDATE ornaments SET deleted_at = ? WHERE id = ?', new Date(now()).toISOString(), id); changed = true; } }
          else if (data.action === 'restore') { if (item.deleted_at) { capacity(treeId, item.owner); store.run('UPDATE ornaments SET deleted_at = NULL WHERE id = ?', id); changed = true; } }
          else if (data.action === 'edit') {
            if (item.deleted_at) throw fail(404, '它已经被取下了');
            if (!mine && ['name', 'message', 'type', 'color'].some(key => data[key] !== undefined)) throw fail(403, '树主人可以调整位置，祝福和署名只能由作者修改');
            const patch = {};
            if (data.type !== undefined) { if (!Object.hasOwn(TYPES, data.type)) throw fail(400, '请选择一个挂件'); patch.type = data.type; }
            if (data.color !== undefined) { if (!COLORS.includes(data.color)) throw fail(400, '请选择挂件颜色'); patch.color = data.color; }
            if (data.message !== undefined) patch.message = text(data.message, 160, '祝福');
            if (data.name !== undefined) patch.name = text(data.name, 16, '署名', true);
            if (data.x !== undefined || data.y !== undefined) Object.assign(patch, treePoint(number(data.x, 0, 100), number(data.y, 0, 100)));
            if (data.size !== undefined) patch.size = number(data.size, .65, 1.45);
            if (data.rotation !== undefined) patch.rotation = number(data.rotation, -60, 60);
            const keys = Object.keys(patch).filter(key => patch[key] !== item[key]);
            if (keys.length) { store.run(`UPDATE ornaments SET ${keys.map(key => key + ' = ?').join(', ')} WHERE id = ?`, ...keys.map(key => patch[key]), id); changed = true; }
          } else throw fail(400, '不支持这个操作');
        }
      }
      if (changed || cleaned) store.run('UPDATE trees SET revision = revision + 1 WHERE id = ?', treeId);
      return { receipt: { action: data.action, id }, changed: Boolean(changed || cleaned) };
    });
  }
  async function body(req) {
    if (!req.headers['content-type']?.startsWith('application/json')) throw fail(415, '请使用 JSON 请求');
    const chunks = []; let size = 0;
    for await (const chunk of req) { size += chunk.length; if (size > 12000) throw fail(413, '内容太长了'); chunks.push(chunk); }
    try { const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8')); if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error(); return parsed; }
    catch { throw fail(400, '请求格式不正确'); }
  }
  function send(res, code, data) { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(data)); }
  function shareUrl(req, treeId, explicit) {
    let url;
    if (publicUrl) url = new URL(publicUrl);
    else {
      url = new URL(`${req.socket.encrypted ? 'https' : 'http'}://${req.headers.host || 'localhost'}`);
      if (url.username || url.password || url.pathname !== '/' || url.search || url.hash) throw fail(400, '邀请地址无效');
      const loopback = url.hostname === 'localhost' || url.hostname.endsWith('.localhost') || ['[::1]', '::1'].includes(url.hostname) || /^127\./.test(url.hostname);
      if (loopback) { const address = localAddress(getNetworkInterfaces()); if (address) { url.hostname = address; url.port ||= String(req.socket.localPort); } }
    }
    if (explicit || treeId !== 'shared') url.searchParams.set('tree', treeId);
    return url.href;
  }
  const server = http.createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Referrer-Policy', 'same-origin');
    try {
      const url = new URL(req.url, 'http://localhost'), path = url.pathname;
      if (path.startsWith('/api/')) {
        let originOkay = true;
        if (req.headers.origin) { try { originOkay = new URL(req.headers.origin).host === req.headers.host; } catch { originOkay = false; } }
        if (req.headers['sec-fetch-site'] === 'cross-site' || !originOkay) throw fail(403, '请从圣诞树页面操作');
        if (path === '/api/share' && req.method === 'GET') { const treeId = selectedTree(url); return send(res, 200, { url: shareUrl(req, treeId, url.searchParams.has('tree')) }); }
        const identity = identities.resolve(req, res);
        if (path === '/api/session' && req.method === 'GET') return send(res, 200, identities.session(identity));
        if (/^\/api\/auth\/(register|login|logout|recover|question|security)$/.test(path) && req.method === 'POST') {
          const result = await identities.auth(path.split('/').at(-1), await body(req), req, res, identity);
          closeRevoked(result.revoked); broadcast(result.changed); return send(res, 200, result.data);
        }
        if (!['/api/tree', '/api/events', '/api/action'].includes(path)) throw fail(404, '没有这个接口');
        const treeId = selectedTree(url);
        if (path === '/api/tree' && req.method === 'GET') return send(res, 200, store.view(treeId, identity));
        if (path === '/api/events' && req.method === 'GET') {
          if (streams.size >= 100) throw fail(503, '人有点多，请稍后再来');
          res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
          res.write(`retry: 2000\nevent: tree\ndata: ${JSON.stringify(store.view(treeId, identity))}\n\n`);
          streams.set(res, { identity, treeId }); req.on('close', () => streams.delete(res)); return;
        }
        if (path !== '/api/action' || req.method !== 'POST') throw fail(404, '没有这个接口');
        const bucket = rates.get(identity.owner) || { at: now(), count: 0 };
        if (now() - bucket.at > 60000) { bucket.at = now(); bucket.count = 0; }
        bucket.count++; rates.set(identity.owner, bucket); if (bucket.count > rateLimit) throw fail(429, '动作有点快，休息一小会再试');
        const data = await body(req);
        if (!identities.valid(identity)) throw fail(401, '登录状态已更新，请刷新后再试');
        const viewer = req.headers['x-tree-viewer'];
        if (viewer !== undefined && viewer !== identity.viewerKey) return send(res, 409, { ...store.view(treeId, identity), error: '账号已切换，请重新打开祝福再试', code: 'IDENTITY_CHANGED' });
        const result = perform(treeId, identity, data); if (result.changed) broadcast([treeId]);
        return send(res, 200, { ...store.view(treeId, identity), receipt: result.receipt });
      }
      if (!['GET', 'HEAD'].includes(req.method)) throw fail(405, '不支持这个操作');
      const publicName = path === '/' ? 'index.html' : path.slice(1); let asset, addon = false;
      if (PUBLIC.has(publicName)) asset = resolve(ROOT, 'christmas', publicName);
      else if (path.startsWith('/vendor/three/addons/') && ADDONS.has(path.slice('/vendor/three/addons/'.length))) { asset = resolve(ROOT, 'node_modules/three/examples/jsm', path.slice('/vendor/three/addons/'.length)); addon = true; }
      else if (['/vendor/three/three.module.js', '/vendor/three/three.core.js'].includes(path)) asset = resolve(ROOT, 'node_modules/three/build', path.split('/').pop());
      else if (ASSETS.has(path)) asset = resolve(ROOT, '.' + path); else throw fail(404, '没有找到页面');
      const info = await stat(asset);
      // Establish the browser's visitor identity before its initial parallel API requests.
      if (publicName === 'index.html' && req.method === 'GET') identities.resolve(req, res);
      const cacheControl = publicName === 'index.html' ? 'private, no-store' : 'no-cache';
      res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; font-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
      if (publicName !== 'index.html') {
        const etag = `W/"${info.size.toString(16)}-${info.mtimeMs.toString(16)}"`;
        res.setHeader('ETag', etag); res.setHeader('Cache-Control', cacheControl);
        const matches = (req.headers['if-none-match'] || '').split(',').some(value => value.trim() === '*' || value.trim().replace(/^W\//, '') === etag.slice(2));
        if (matches) { res.writeHead(304); return res.end(); }
      }
      if (publicName === 'index.html' && url.searchParams.has('tree')) {
        // A broken invite still gets the real page, which explains itself, rather than raw JSON.
        const ids = url.searchParams.getAll('tree'), found = ids.length === 1 && ids[0] && store.tree(ids[0]);
        if (!found) { const page = readFileSync(asset); res.writeHead(404, { 'Content-Type': MIME['.html'], 'Content-Length': page.length, 'Cache-Control': cacheControl }); return res.end(req.method === 'HEAD' ? undefined : page); }
        const tree = found, escape = value => String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
        const owner = tree.owner_name && tree.owner_name !== '圣诞小伙伴' ? tree.owner_name : '';
        const title = escape(displayTreeName(tree.name, owner)), description = escape(`来${owner || (tree.id === 'shared' ? '奶蛙' : '朋友')}的树上，写一句祝福吧。`);
        const html = readFileSync(asset, 'utf8').replace(/<title>[\s\S]*?<\/title>/, `<title>${title} · 奶蛙圣诞小屋</title>`).replace(/<meta name="description"[^>]*>/, `<meta name="description" content="${description}">`).replace('</head>', `<meta property="og:title" content="${title}"><meta property="og:description" content="${description}"></head>`);
        res.writeHead(200, { 'Content-Type': MIME['.html'], 'Content-Length': Buffer.byteLength(html), 'Cache-Control': cacheControl }); return res.end(req.method === 'HEAD' ? undefined : html);
      }
      if (addon) {
        const code = readFileSync(asset, 'utf8').replace(/from 'three';/g, "from '../../three.module.js';");
        res.writeHead(200, { 'Content-Type': MIME['.js'], 'Content-Length': Buffer.byteLength(code), 'Cache-Control': cacheControl }); return res.end(req.method === 'HEAD' ? undefined : code);
      }
      res.writeHead(200, { 'Content-Type': MIME[extname(asset)], 'Content-Length': info.size, 'Cache-Control': cacheControl });
      if (req.method === 'HEAD') return res.end(); createReadStream(asset).on('error', () => res.destroy()).pipe(res);
    } catch (error) {
      if (res.headersSent) return res.end();
      if (!error.status && error.code !== 'ENOENT') console.error('Christmas:', error);
      if (error.retryAfter) res.setHeader('Retry-After', String(error.retryAfter));
      send(res, error.status || (error.code === 'ENOENT' ? 404 : 500), { error: error.status ? error.message : '暂时没有保存成功，请再试一次' });
    }
  });
  server.requestTimeout = 15000;
  const heartbeat = setInterval(() => {
    for (const [res, stream] of streams) { if (!identities.valid(stream.identity)) { res.end(); streams.delete(res); } else res.write(': heartbeat\n\n'); }
    for (const [owner, bucket] of rates) if (now() - bucket.at > 120000) rates.delete(owner);
  }, 20000); heartbeat.unref();
  return { server, async close() { clearInterval(heartbeat); for (const res of streams.keys()) res.end(); await new Promise(done => server.close(done)); store.close(); } };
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

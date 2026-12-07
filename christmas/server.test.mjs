import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createChristmasServer } from './server.mjs';
import { ChristmasStore } from './store.mjs';

function storedTree(dataDir) {
  const store = new ChristmasStore(dataDir);
  try { return { ornaments: store.all('SELECT * FROM ornaments').map(row => ({ ...row, requestId: row.request_id, createdAt: row.created_at, deletedAt: row.deleted_at, hearts: store.all('SELECT owner FROM hearts WHERE ornament_id = ?', row.id).map(heart => heart.owner) })) }; }
  finally { store.close(); }
}

async function setup(t, options = {}) {
  const dataDir = await mkdtemp(join(tmpdir(), 'naiwa-christmas-'));
  const settings = { dataDir, rateLimit: 1000, publicOrigin: '', secureCookie: false, getNetworkInterfaces: () => ({}), ...options };
  let app = createChristmasServer(settings);
  await new Promise(done => app.server.listen(0, '127.0.0.1', done));
  let base = `http://127.0.0.1:${app.server.address().port}`;
  const request = async (path, cookie, data, extra = {}) => {
    const response = await fetch(base + path, { method: data ? 'POST' : 'GET', headers: { ...(cookie ? { cookie } : {}), ...(data ? { 'Content-Type': 'application/json' } : {}), ...extra }, ...(data ? { body: JSON.stringify(data) } : {}) });
    return { response, data: (response.headers.get('content-type') || '').includes('application/json') ? await response.json() : await response.text() };
  };
  const visitor = async () => (await request('/api/tree')).response.headers.get('set-cookie').split(';')[0];
  t.after(async () => { await app.close(); await rm(dataDir, { recursive: true, force: true }); });
  return {
    request, visitor, dataDir, get base() { return base; },
    async restart() { await app.close(); app = createChristmasServer(settings); app.server.listen(0, '127.0.0.1'); await once(app.server, 'listening'); base = `http://127.0.0.1:${app.server.address().port}`; },
  };
}
const gift = (requestId, extra = {}) => ({ action: 'add', requestId, type: 'nai', color: 'red', x: 50, y: 40, size: 1, rotation: 0, name: '小林', message: '圣诞快乐，祝你天天开心！', ...extra });

test('静态素材可校验缓存，页面与个人接口始终重新读取', async t => {
  const { base } = await setup(t);
  for (const path of ['/snow.js', '/vendor/three/three.core.js', '/assets/ui/naiwa.webp']) {
    const first = await fetch(base + path), etag = first.headers.get('etag');
    assert.equal(first.status, 200); assert.ok(etag); await first.arrayBuffer();
    const cached = await fetch(base + path, { headers: { 'If-None-Match': etag } });
    assert.equal(cached.status, 304); assert.equal(await cached.text(), '');
    const stale = await fetch(base + path, { headers: { 'If-None-Match': '"old-version"' } });
    assert.equal(stale.status, 200); await stale.arrayBuffer();
  }
  for (const path of ['/', '/?tree=shared', '/api/session', '/api/tree?tree=shared']) {
    const response = await fetch(base + path, { headers: { 'If-None-Match': '*' } });
    assert.equal(response.status, 200); assert.equal(response.headers.get('etag'), null);
    assert.match(response.headers.get('cache-control'), /no-store/); await response.arrayBuffer();
  }
});

test('两个访客共享留言，只有作者能改动，爱心可取消且不会重复累计', async t => {
  const { request, visitor } = await setup(t);
  const alice = await visitor(), bob = await visitor();
  const created = await request('/api/action', alice, gift('first'));
  assert.equal(created.response.status, 200);
  const item = created.data.ornaments[0];
  assert.deepEqual(created.data.receipt, { action: 'add', id: item.id });
  assert.equal(item.mine, true);
  assert.equal('owner' in item, false);
  assert.equal('requestId' in item, false);
  const other = await request('/api/tree', bob);
  assert.equal(other.data.ornaments[0].message, '圣诞快乐，祝你天天开心！');
  assert.equal(other.data.ornaments[0].mine, false);
  for (const action of ['edit', 'remove', 'restore']) {
    const denied = await request('/api/action', bob, { action, id: item.id, message: '替换留言' });
    assert.equal(denied.response.status, 403);
  }
  for (let i = 0; i < 2; i++) {
    const result = await request('/api/action', bob, { action: 'heart', id: item.id, liked: true });
    assert.equal(result.data.ornaments[0].hearts, 1);
    assert.equal(result.data.ornaments[0].liked, true);
  }
  const unliked = await request('/api/action', bob, { action: 'heart', id: item.id, liked: false });
  assert.equal(unliked.data.ornaments[0].hearts, 0);
  const edited = await request('/api/action', alice, { action: 'edit', id: item.id, message: '一起过圣诞', x: 65, y: 65, rotation: 15, size: 1.2 });
  assert.equal(edited.data.ornaments[0].message, '一起过圣诞');
  assert.equal(edited.data.ornaments[0].x, 65);
  assert.equal(edited.data.ornaments[0].size, 1.2);
  const removed = await request('/api/action', alice, { action: 'remove', id: item.id });
  assert.equal(removed.data.ornaments.length, 0);
});

test('并发写入、重复提交及服务重启不会丢掉留言', async t => {
  const app = await setup(t), cookie = await app.visitor();
  const responses = await Promise.all(Array.from({ length: 12 }, (_, i) => app.request('/api/action', cookie, gift('parallel-' + i))));
  assert.ok(responses.every(result => result.response.status === 200));
  const repeated = await app.request('/api/action', cookie, gift('parallel-0'));
  assert.deepEqual(repeated.data.receipt, responses[0].data.receipt);
  assert.equal((await app.request('/api/tree', cookie)).data.ornaments.length, 12);
  const stored = storedTree(app.dataDir);
  assert.equal(stored.ornaments.length, 12);
  await app.restart();
  const restored = await app.request('/api/tree', cookie);
  assert.equal(restored.data.revision, 12);
  assert.ok(restored.data.ornaments.every(item => item.mine));
  assert.equal(restored.data.ornaments.length, 12);
});

test('取下和撤回幂等，重启后仍保留原位置、留言和爱心，其他访客不能撤回', async t => {
  const app = await setup(t), alice = await app.visitor(), bob = await app.visitor();
  const added = await app.request('/api/action', alice, gift('undo', { x: 63, y: 63, size: 1.2, rotation: 24 }));
  const id = added.data.receipt.id;
  await app.request('/api/action', bob, { action: 'heart', id, liked: true });
  const original = (await app.request('/api/tree', alice)).data.ornaments[0];
  const removed = await app.request('/api/action', alice, { action: 'remove', id });
  assert.equal(removed.response.status, 200);
  assert.deepEqual(removed.data.receipt, { action: 'remove', id });
  assert.deepEqual(removed.data.ornaments, []);
  assert.deepEqual((await app.request('/api/tree', bob)).data.ornaments, []);
  const again = await app.request('/api/action', alice, { action: 'remove', id });
  assert.equal(again.data.revision, removed.data.revision);
  assert.deepEqual(again.data.receipt, removed.data.receipt);
  const stored = storedTree(app.dataDir);
  assert.equal(stored.ornaments.length, 1);
  assert.ok(Number.isFinite(Date.parse(stored.ornaments[0].deletedAt)));
  assert.equal(stored.ornaments[0].hearts.length, 1);
  for (const action of ['remove', 'restore', 'edit']) assert.equal((await app.request('/api/action', bob, { action, id, message: '不能替换' })).response.status, 403);
  assert.equal((await app.request('/api/action', bob, { action: 'heart', id, liked: false })).response.status, 404);
  assert.equal((await app.request('/api/action', alice, { action: 'edit', id, message: '已取下' })).response.status, 404);
  await app.restart();
  const restored = await app.request('/api/action', alice, { action: 'restore', id });
  assert.equal(restored.response.status, 200);
  assert.deepEqual(restored.data.receipt, { action: 'restore', id });
  assert.deepEqual(restored.data.ornaments[0], original);
  assert.equal((await app.request('/api/tree', bob)).data.ornaments[0].liked, true);
  const restoredAgain = await app.request('/api/action', alice, { action: 'restore', id });
  assert.equal(restoredAgain.data.revision, restored.data.revision);
  assert.deepEqual(restoredAgain.data.receipt, restored.data.receipt);
});

test('同一次添加的并发重试只有一个挂件，取下后重试也不会重新创建', async t => {
  const app = await setup(t), alice = await app.visitor(), bob = await app.visitor();
  const attempts = await Promise.all(Array.from({ length: 6 }, () => app.request('/api/action', alice, gift('same-request'))));
  const id = attempts[0].data.receipt.id;
  for (const result of attempts) {
    assert.equal(result.response.status, 200);
    assert.deepEqual(result.data.receipt, { action: 'add', id });
    assert.equal(result.data.revision, 1);
    assert.equal(result.data.ornaments.length, 1);
  }
  const removed = await app.request('/api/action', alice, { action: 'remove', id });
  const retry = await app.request('/api/action', alice, gift('same-request'));
  assert.deepEqual(retry.data.receipt, { action: 'add', id });
  assert.equal(retry.data.revision, removed.data.revision);
  assert.deepEqual(retry.data.ornaments, []);
  const otherOwner = await app.request('/api/action', bob, gift('same-request'));
  assert.notEqual(otherOwner.data.receipt.id, id);
  assert.equal(otherOwner.data.ornaments.length, 1);
});

test('挂件容量只计仍在树上的挂件，撤回也遵守容量限制', async t => {
  const app = await setup(t), owner = await app.visitor();
  const added = await Promise.all(Array.from({ length: 30 }, (_, i) => app.request('/api/action', owner, gift('limit-' + i))));
  assert.ok(added.every(result => result.response.status === 200));
  assert.equal((await app.request('/api/action', owner, gift('overflow'))).response.status, 409);
  const oldId = added[0].data.receipt.id;
  await app.request('/api/action', owner, { action: 'remove', id: oldId });
  const replacement = await app.request('/api/action', owner, gift('replacement'));
  assert.equal(replacement.response.status, 200);
  assert.equal(replacement.data.ornaments.length, 30);
  assert.equal((await app.request('/api/action', owner, { action: 'restore', id: oldId })).response.status, 409);
  await app.request('/api/action', owner, { action: 'remove', id: replacement.data.receipt.id });
  const restored = await app.request('/api/action', owner, { action: 'restore', id: oldId });
  assert.equal(restored.response.status, 200);
  assert.equal(restored.data.ornaments.length, 30);
});

test('整棵树满载后，取下会释放位置，撤回不能挤占其他已挂好的心意', async t => {
  const app = await setup(t), cookie = await app.visitor();
  const added = await app.request('/api/action', cookie, gift('global-limit'));
  const id = added.data.receipt.id;
  const original = storedTree(app.dataDir).ornaments[0], store = new ChristmasStore(app.dataDir);
  try { store.transaction(() => { for (let i = 0; i < 159; i++) store.insertOrnament('shared', { ...original, id: `other-${i}`, requestId: `other-${i}`, owner: `visitor-${i}`, hearts: [] }); }); } finally { store.close(); }
  await app.restart();
  assert.equal((await app.request('/api/action', cookie, gift('global-overflow'))).response.status, 409);
  await app.request('/api/action', cookie, { action: 'remove', id });
  const replacement = await app.request('/api/action', cookie, gift('global-replacement'));
  assert.equal(replacement.response.status, 200);
  assert.equal(replacement.data.ornaments.length, 160);
  assert.equal((await app.request('/api/action', cookie, { action: 'restore', id })).response.status, 409);
  await app.request('/api/action', cookie, { action: 'remove', id: replacement.data.receipt.id });
  assert.equal((await app.request('/api/action', cookie, { action: 'restore', id })).response.status, 200);
});

test('写入时清理超过一天的已取下挂件，不影响仍在树上的心意', async t => {
  const app = await setup(t), cookie = await app.visitor();
  const added = await app.request('/api/action', cookie, gift('expired'));
  const id = added.data.receipt.id;
  await app.request('/api/action', cookie, { action: 'remove', id });
  const store = new ChristmasStore(app.dataDir);
  try { store.run('UPDATE ornaments SET deleted_at = ? WHERE id = ?', new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString(), id); } finally { store.close(); }
  await app.restart();
  const fresh = await app.request('/api/action', cookie, gift('fresh'));
  assert.equal(fresh.data.ornaments.length, 1);
  const cleaned = storedTree(app.dataDir);
  assert.equal(cleaned.ornaments.length, 1);
  assert.equal(cleaned.ornaments[0].id, fresh.data.receipt.id);
  assert.equal((await app.request('/api/action', cookie, { action: 'restore', id })).response.status, 404);
});

test('SSE 将新增留言即时同步给另一个访客', async t => {
  const app = await setup(t), alice = await app.visitor(), bob = await app.visitor();
  const controller = new AbortController();
  t.after(() => controller.abort());
  const stream = await fetch(app.base + '/api/events', { headers: { cookie: bob }, signal: controller.signal });
  assert.equal(stream.headers.get('content-type'), 'text/event-stream; charset=utf-8');
  const reader = stream.body.getReader(), decoder = new TextDecoder();
  const first = decoder.decode((await reader.read()).value);
  assert.match(first, /event: tree/);
  await app.request('/api/action', alice, gift('live'));
  const update = decoder.decode((await reader.read()).value);
  const payload = JSON.parse(update.match(/data: (.+)/)[1]);
  assert.equal(payload.ornaments.length, 1);
  assert.equal(payload.ornaments[0].mine, false);
  const id = payload.ornaments[0].id;
  await app.request('/api/action', alice, { action: 'remove', id });
  const removal = JSON.parse(decoder.decode((await reader.read()).value).match(/data: (.+)/)[1]);
  assert.deepEqual(removal.ornaments, []);
  await app.request('/api/action', alice, { action: 'restore', id });
  const restoration = JSON.parse(decoder.decode((await reader.read()).value).match(/data: (.+)/)[1]);
  assert.equal(restoration.ornaments[0].id, id);
  assert.equal('deletedAt' in restoration.ornaments[0], false);
  controller.abort();
});

test('本机分享自动选择实际 LAN 地址，过滤虚拟接口、链路本地和基准测试地址', async t => {
  const ipv4 = (address, internal = false) => ({ address, family: 'IPv4', internal });
  const app = await setup(t, { getNetworkInterfaces: () => ({
    lo0: [ipv4('127.0.0.1', true)],
    utun0: [ipv4('10.0.0.9')],
    'vEthernet (WSL)': [ipv4('172.20.0.1')],
    docker0: [ipv4('172.17.0.1')],
    en1: [ipv4('198.18.0.1'), ipv4('198.19.2.1'), ipv4('169.254.10.12'), ipv4('100.100.2.3')],
    en0: [{ address: 'fe80::1', family: 'IPv6', internal: false }, ipv4('192.168.2.50')],
  }) });
  const response = await app.request('/api/share');
  assert.equal(response.response.status, 200);
  assert.deepEqual(response.data, { url: `http://192.168.2.50:${new URL(app.base).port}/` });
  assert.equal(response.response.headers.get('set-cookie'), null);
  const publicRequest = await new Promise((resolve, reject) => {
    const request = http.get(app.base + '/api/share', { headers: { Host: 'tree.example.com:4175' } }, response => {
      const chunks = [];
      response.on('data', chunk => chunks.push(chunk));
      response.on('end', () => resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))));
      response.on('error', reject);
    });
    request.on('error', reject);
  });
  assert.deepEqual(publicRequest, { url: 'http://tree.example.com:4175/' });
});

test('分享优先使用配置的公共地址，没有 LAN 时保留当前本机地址', async t => {
  const publicApp = await setup(t, { publicOrigin: 'https://tree.example.com', getNetworkInterfaces: () => { throw new Error('无需查询网卡'); } });
  assert.deepEqual((await publicApp.request('/api/share')).data, { url: 'https://tree.example.com/' });
  const localApp = await setup(t);
  assert.deepEqual((await localApp.request('/api/share')).data, { url: localApp.base + '/' });
});

test('部署环境可启用 Secure Cookie 和公共邀请地址', async t => {
  const oldSecure = process.env.CHRISTMAS_SECURE_COOKIE, oldOrigin = process.env.CHRISTMAS_PUBLIC_ORIGIN;
  process.env.CHRISTMAS_SECURE_COOKIE = '1';
  process.env.CHRISTMAS_PUBLIC_ORIGIN = 'https://christmas.example.com';
  let app;
  try { app = await setup(t, { secureCookie: undefined, publicOrigin: undefined }); }
  finally {
    if (oldSecure === undefined) delete process.env.CHRISTMAS_SECURE_COOKIE; else process.env.CHRISTMAS_SECURE_COOKIE = oldSecure;
    if (oldOrigin === undefined) delete process.env.CHRISTMAS_PUBLIC_ORIGIN; else process.env.CHRISTMAS_PUBLIC_ORIGIN = oldOrigin;
  }
  const result = await app.request('/api/tree');
  assert.match(result.response.headers.get('set-cookie'), /; Secure(?:;|$)/);
  assert.match(result.response.headers.get('set-cookie'), /; HttpOnly/);
  const cookie = result.response.headers.get('set-cookie').split(';')[0];
  const existingSession = await app.request('/api/tree', cookie);
  assert.equal(existingSession.response.headers.get('set-cookie').split(';')[0], cookie);
  assert.match(existingSession.response.headers.get('set-cookie'), /; Secure(?:;|$)/);
  assert.deepEqual((await app.request('/api/share')).data, { url: 'https://christmas.example.com/' });
  const local = await setup(t);
  assert.doesNotMatch((await local.request('/api/tree')).response.headers.get('set-cookie'), /; Secure(?:;|$)/);
});

test('验证输入、阻止跨站写入，并且不公开存档或服务器源码', async t => {
  const { request, visitor } = await setup(t), cookie = await visitor();
  const variants = [{ type: '__proto__' }, { color: 'unknown' }, { size: -4 }, { rotation: null }, { x: '50' }, { message: '字'.repeat(161) }, { name: '   ' }, { requestId: '' }];
  for (let i = 0; i < variants.length; i++) assert.equal((await request('/api/action', cookie, gift('invalid-' + i, variants[i]))).response.status, 400);
  assert.equal((await request('/api/action', cookie, gift('cross-site'), { Origin: 'https://example.com' })).response.status, 403);
  for (const path of ['/server.mjs', '/server.test.mjs', '/.data/christmas/tree.json', '/assets/../package.json', '/package.json']) assert.equal((await request(path, cookie)).response.status, 404);
  const html = await request('/', cookie);
  assert.equal(html.response.status, 200);
  assert.match(html.data, /奶蛙的/);
  assert.doesNotMatch(html.data, /奶娃/);
  const clamped = await request('/api/action', cookie, gift('clamped', { x: 0, y: 0 }));
  assert.equal(clamped.data.ornaments[0].x, 44);
  assert.equal(clamped.data.ornaments[0].y, 18);
});

test('按网络字节拆开的中文留言保持完整，3D 文件可加载', async t => {
  const app = await setup(t), cookie = await app.visitor();
  const bytes = Buffer.from(JSON.stringify(gift('utf8', { message: '奶蛙圣诞快乐，愿每一份心意都被看见。' })));
  const result = await new Promise((resolve, reject) => {
    const req = http.request(app.base + '/api/action', { method: 'POST', headers: { Cookie: cookie, 'Content-Type': 'application/json' } }, res => {
      const chunks = []; res.on('data', chunk => chunks.push(chunk)); res.on('end', () => resolve(JSON.parse(Buffer.concat(chunks).toString())));
    });
    req.on('error', reject);
    let i = 0;
    function writeChunk() { if (i === bytes.length) return req.end(); req.write(bytes.subarray(i, ++i)); setImmediate(writeChunk); }
    writeChunk();
  });
  assert.equal(result.ornaments[0].message, '奶蛙圣诞快乐，愿每一份心意都被看见。');
  for (const path of ['/scene3d.js', '/motion.js', '/styles.css', '/vendor/three/three.module.js', '/vendor/three/three.core.js']) assert.equal((await app.request(path, cookie)).response.status, 200);
});

test('响应丢失后的重试保留同一挂件，并能保存后来修改的文字和角色', async t => {
  const { request, visitor } = await setup(t);
  const alice = await visitor(), bob = await visitor();
  const first = await request('/api/action', alice, gift('lost-response'));
  const retry = await request('/api/action', alice, gift('lost-response', { message: '后来补上的心意', type: 'egg' }));
  assert.equal(retry.data.receipt.id, first.data.receipt.id);
  assert.equal(retry.data.ornaments.length, 1);
  const id = retry.data.receipt.id;
  assert.equal((await request('/api/action', bob, { action: 'edit', id, type: 'egg' })).response.status, 403);
  const saved = await request('/api/action', alice, { action: 'edit', id, message: '后来补上的心意', name: '冬日小伙伴', type: 'egg', color: 'gold' });
  assert.deepEqual([saved.data.ornaments[0].message, saved.data.ornaments[0].type, saved.data.ornaments[0].color], ['后来补上的心意', 'egg', 'gold']);
  assert.equal((await request('/api/action', alice, { action: 'edit', id, type: 'unknown' })).response.status, 400);
  assert.equal((await request('/api/tree', alice)).data.ornaments[0].type, 'egg');
});

test('生产current软链接启动会监听HTTP端口，而不是提前退出', { timeout: 10000 }, async t => {
  const temp = await mkdtemp(join(tmpdir(), 'naiwa-launch-'));
  const current = join(temp, 'current');
  await symlink(fileURLToPath(new URL('../', import.meta.url)), current, 'dir');
  const child = spawn(process.execPath, [join(current, 'christmas/server.mjs')], {
    env: { ...process.env, CHRISTMAS_HOST: '127.0.0.1', CHRISTMAS_PORT: '0', CHRISTMAS_DATA_DIR: join(temp, 'data') },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) { const exited = once(child, 'exit'); child.kill('SIGTERM'); await exited; }
    await rm(temp, { recursive: true, force: true });
  });
  const base = await new Promise((resolve, reject) => {
    let stdout = '', stderr = '';
    child.stdout.on('data', chunk => { stdout += chunk; const match = stdout.match(/Local: (http:\/\/127\.0\.0\.1:\d+)\//); if (match) resolve(match[1]); });
    child.stderr.on('data', chunk => { stderr += chunk; });
    child.on('error', reject);
    child.once('exit', code => reject(new Error(`服务在监听前退出 (${code}): ${stderr}`)));
  });
  const response = await fetch(base + '/api/tree');
  assert.equal(response.status, 200);
  assert.equal((await response.json()).revision, 0);
  assert.equal(child.exitCode, null);
});

test('HTTPS子路径发布保留邀请路径，所有页面相对素材在反代路径下可加载', async t => {
  const app = await setup(t, { publicOrigin: 'https://tree.example.com/christmas/' });
  assert.deepEqual((await app.request('/api/share')).data, { url: 'https://tree.example.com/christmas/' });
  const proxy = http.createServer((req, res) => {
    if (req.url === '/christmas') { res.writeHead(308, { Location: '/christmas/' }); res.end(); return; }
    if (!req.url.startsWith('/christmas/')) { res.writeHead(404); res.end(); return; }
    const upstream = http.request(new URL(req.url.slice('/christmas'.length), app.base), { method: req.method, headers: req.headers }, response => { res.writeHead(response.statusCode, response.headers); response.pipe(res); });
    upstream.on('error', () => { res.writeHead(502); res.end(); }); req.pipe(upstream);
  });
  await new Promise(done => proxy.listen(0, '127.0.0.1', done));
  t.after(() => new Promise(done => proxy.close(done)));
  const base = `http://127.0.0.1:${proxy.address().port}/christmas/`;
  const page = await fetch(base), html = await page.text();
  assert.equal(page.status, 200);
  const resources = [...new Set([...html.matchAll(/(?:src|href)="(\.\/[^\"]+)"/g)].map(match => match[1]))];
  assert.ok(resources.includes('./app.js'));
  for (const resource of [...resources, './scene3d.js', './shared.js', './motion.js', './vendor/three/three.module.js', './vendor/three/three.core.js']) {
    const url = new URL(resource, base); assert.ok(url.pathname.startsWith('/christmas/'));
    const response = await fetch(url); assert.equal(response.status, 200, url.pathname); await response.arrayBuffer();
  }
  const visitor = await fetch(base + 'api/tree'); const cookie = visitor.headers.get('set-cookie').split(';')[0]; await visitor.json();
  const added = await fetch(base + 'api/action', { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookie, Origin: new URL(base).origin }, body: JSON.stringify(gift('nested-proxy')) });
  assert.equal(added.status, 200); assert.equal((await added.json()).ornaments.length, 1);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { createChristmasServer } from './server.mjs';
import { ChristmasStore } from './store.mjs';
import { clientAddress, passwordWork, createIdentity } from './identity.mjs';

const password = 'careful winter password 123';
const security = { question: '我第一只宠物叫什么？', answer: '小 白' };
const gift = (requestId, extra = {}) => ({ action: 'add', requestId, type: 'nai', color: 'red', x: 50, y: 40, size: 1, rotation: 0, name: '访客小雪', message: '愿这个冬天温暖。', ...extra });
const endpoint = (route, tree) => `/api/${route}${tree ? '?tree=' + encodeURIComponent(tree) : ''}`;
async function setup(t, options = {}, legacy = null) {
  const dataDir = await mkdtemp(join(tmpdir(), 'naiwa-accounts-'));
  if (legacy) await writeFile(join(dataDir, 'tree.json'), JSON.stringify(legacy));
  const settings = { dataDir, rateLimit: 1000, authRateLimit: 1000, publicOrigin: '', secureCookie: false, getNetworkInterfaces: () => ({}), ...options };
  let app = createChristmasServer(settings), base;
  async function listen() { await new Promise(done => app.server.listen(0, '127.0.0.1', done)); base = `http://127.0.0.1:${app.server.address().port}`; }
  await listen();
  t.after(async () => { await app.close(); await rm(dataDir, { recursive: true, force: true }); });
  function client(initial = '') {
    const jar = new Map(initial.split(';').map(value => value.trim().split('=')).filter(([key, value]) => key && value));
    return {
      cookie() { return [...jar].map(([key, value]) => `${key}=${value}`).join('; '); },
      async request(path, data, headers = {}) {
        const response = await fetch(base + path, { method: data === undefined ? 'GET' : 'POST', headers: { Cookie: this.cookie(), ...(data === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers }, ...(data === undefined ? {} : { body: JSON.stringify(data) }) });
        for (const cookie of response.headers.getSetCookie()) { const [name, value] = cookie.split(';')[0].split('='); if (value) jar.set(name, value); else jar.delete(name); }
        const result = response.headers.get('content-type')?.includes('application/json') ? await response.json() : await response.text();
        return { status: response.status, data: result, headers: response.headers };
      },
      register(username, name) { return this.request('/api/auth/register', { username, password, ...security, ...(name === undefined ? {} : { name }) }); },
      login(username, supplied = password) { return this.request('/api/auth/login', { username, password: supplied }); },
      tree(tree) { return this.request(endpoint('tree', tree)); },
      act(tree, data) { return this.request(endpoint('action', tree), data); },
    };
  }
  async function stream(person, tree) {
    const controller = new AbortController();
    const response = await fetch(base + endpoint('events', tree), { headers: { Cookie: person.cookie() }, signal: controller.signal });
    const reader = response.body.getReader(), decoder = new TextDecoder(); let buffer = '';
    t.after(() => controller.abort());
    return {
      close: () => controller.abort(),
      async next() {
        for (;;) {
          const end = buffer.indexOf('\n\n');
          if (end >= 0) { const event = buffer.slice(0, end); buffer = buffer.slice(end + 2); const data = event.match(/^data: (.+)$/m); if (data) return JSON.parse(data[1]); continue; }
          const result = await reader.read(); if (result.done) return null; buffer += decoder.decode(result.value, { stream: true });
        }
      },
    };
  }
  return { client, stream, dataDir, get base() { return base; }, async restart() { await app.close(); app = createChristmasServer(settings); await listen(); } };
}

test('每账号一棵树，同账号双设备共用，默认公开资料不暴露登录账号', async t => {
  const app = await setup(t), alice = app.client(), alicePhone = app.client(), bob = app.client(), guest = app.client();
  const a = await alice.register('13800138000');
  assert.equal(a.status, 200); assert.equal(a.data.user.name, '圣诞小伙伴'); assert.equal('recoveryCode' in a.data, false); assert.equal(a.data.needsSecurity, false);
  assert.equal(a.data.viewerKey, a.data.user.id); assert.match(a.data.treeId, /^[A-Za-z0-9_-]{24}$/);
  const a2 = await alicePhone.login('13800138000');
  assert.equal(a2.data.treeId, a.data.treeId); assert.equal(a2.data.user.id, a.data.user.id); assert.equal('recoveryCode' in a2.data, false);
  const b = await bob.register('冬日_B', '小林'); assert.notEqual(b.data.treeId, a.data.treeId);
  const publicA = await guest.tree(a.data.treeId);
  assert.equal(publicA.data.tree.name, '我的圣诞树'); assert.equal(publicA.data.tree.ownerName, '圣诞小伙伴'); assert.equal(publicA.data.user, null);
  assert.equal(JSON.stringify(publicA.data).includes('13800138000'), false);
  assert.equal((await guest.tree(b.data.treeId)).data.tree.name, '小林的圣诞树');
  assert.equal((await alice.tree(a.data.treeId)).data.tree.isOwner, true);
  assert.equal((await bob.tree(a.data.treeId)).data.tree.isOwner, false);
  assert.equal((await app.client().register('冬日_b')).status, 409);
  assert.equal((await app.client().login('13800138000', 'wrong password')).status, 401);
  const own = await alice.act(a.data.treeId, gift('own'));
  assert.equal((await alicePhone.tree(a.data.treeId)).data.ornaments[0].mine, true);
  assert.equal(own.data.ornaments[0].authorTreeId, a.data.treeId);
  await alice.request('/api/auth/logout', {});
  assert.equal((await alice.request('/api/session')).data.user, null);
  assert.equal((await alicePhone.request('/api/session')).data.user.id, a.data.user.id);
});

test('树主人可摆放取下访客挂件，但不能改留言；跨树请求和未知树严格隔离', async t => {
  const app = await setup(t), alice = app.client(), bob = app.client(), visitor = app.client();
  const a = (await alice.register('tree-alice')).data, b = (await bob.register('tree-bob')).data;
  const created = await visitor.act(a.treeId, gift('same-client-id'));
  const id = created.data.receipt.id, guestItem = created.data.ornaments[0];
  assert.equal(guestItem.mine, true); assert.equal(guestItem.authorTreeId, null);
  const ownerItem = (await alice.tree(a.treeId)).data.ornaments[0];
  assert.equal(ownerItem.mine, false); assert.equal(ownerItem.canArrange, true); assert.equal(ownerItem.canRemove, true);
  const otherItem = (await bob.tree(a.treeId)).data.ornaments[0];
  assert.equal(otherItem.canArrange, false); assert.equal(otherItem.canRemove, false);
  assert.equal((await alice.act(a.treeId, { action: 'edit', id, x: 60, y: 60, size: 1.2, rotation: 15 })).status, 200);
  for (const patch of [{ message: '替别人改字' }, { name: '改署名' }, { type: 'egg' }, { color: 'gold' }]) assert.equal((await alice.act(a.treeId, { action: 'edit', id, ...patch })).status, 403);
  assert.equal((await bob.act(a.treeId, { action: 'remove', id })).status, 403);
  assert.equal((await alice.act(b.treeId, { action: 'remove', id })).status, 404);
  assert.equal((await alice.act(a.treeId, { action: 'remove', id })).status, 200);
  assert.equal((await visitor.act(a.treeId, { action: 'restore', id })).status, 200);
  assert.equal((await visitor.act(a.treeId, { action: 'edit', id, message: '作者更新' })).status, 200);
  const inB = await visitor.act(b.treeId, gift('same-client-id'));
  assert.notEqual(inB.data.receipt.id, id); assert.equal(inB.data.ornaments.length, 1);
  assert.equal((await visitor.act(a.treeId, gift('same-client-id'))).data.receipt.id, id);
  for (const route of ['tree', 'events', 'share']) assert.equal((await visitor.request(endpoint(route, 'missing-tree'))).status, 404);
  assert.equal((await visitor.act('missing-tree', gift('no-fallback'))).status, 404);
  assert.equal((await visitor.tree()).data.ornaments.length, 0);
  assert.equal((await visitor.request('/?tree=missing-tree')).status, 404);
  assert.equal((await visitor.request('/api/tree?tree=')).status, 404);
  const settings = await alice.act(a.treeId, { action: 'settings', name: '给小伙伴的冬日树', theme: 'pink' });
  assert.equal(settings.status, 200); assert.equal(settings.data.tree.theme, 'pink'); assert.equal(settings.data.receipt.id, a.treeId);
  assert.equal((await visitor.tree(a.treeId)).data.tree.name, '给小伙伴的冬日树');
  assert.equal((await bob.act(a.treeId, { action: 'settings', theme: 'blue' })).status, 403);
  assert.equal((await alice.act(a.treeId, { action: 'settings', name: '字'.repeat(33) })).status, 400);
});

test('登录合并访客在各树的留言和爱心，旋转旧访客凭证，退出不留下账号归属', async t => {
  const app = await setup(t), account = app.client(), other = app.client(), browser = app.client();
  const a = (await account.register('merge-alice')).data, b = (await other.register('merge-bob')).data;
  const target = (await other.act(b.treeId, gift('target'))).data.receipt.id;
  const oldViewer = (await browser.request('/api/session')).data.viewerKey;
  const onA = (await browser.act(a.treeId, gift('guest-a'))).data.receipt.id;
  const onB = (await browser.act(b.treeId, gift('guest-b'))).data.receipt.id;
  await browser.act(b.treeId, { action: 'heart', id: target, liked: true });
  await account.act(b.treeId, { action: 'heart', id: target, liked: true });
  const oldAnonymousCookie = browser.cookie();
  const login = await browser.login('merge-alice'); assert.equal(login.data.viewerKey, a.user.id);
  for (const [treeId, id] of [[a.treeId, onA], [b.treeId, onB]]) {
    const item = (await account.tree(treeId)).data.ornaments.find(item => item.id === id);
    assert.equal(item.mine, true); assert.equal(item.authorTreeId, a.treeId);
  }
  assert.equal((await browser.tree(b.treeId)).data.ornaments.find(item => item.id === target).hearts, 1);
  const stale = app.client(oldAnonymousCookie);
  assert.equal((await stale.tree(a.treeId)).data.ornaments.find(item => item.id === onA).mine, false);
  assert.equal((await stale.act(a.treeId, { action: 'edit', id: onA, message: '旧凭证修改' })).status, 403);
  const oldAccountCookie = browser.cookie();
  const loggedOut = await browser.request('/api/auth/logout', {});
  assert.equal(loggedOut.data.user, null); assert.notEqual(loggedOut.data.viewerKey, oldViewer); assert.notEqual(loggedOut.data.viewerKey, a.user.id);
  assert.equal((await app.client(oldAccountCookie).request('/api/session')).data.user, null);
  assert.equal((await browser.tree(a.treeId)).data.ornaments.find(item => item.id === onA).mine, false);
  assert.equal((await account.tree(a.treeId)).data.ornaments.find(item => item.id === onA).mine, true);
});

test('密保问题找回：答案忽略大小写空格，错误答案拒绝，成功后撤销所有设备旧会话，重启后持续保存', async t => {
  const app = await setup(t), a = app.client(), second = app.client(), recovery = app.client();
  const registered = (await a.register('recover-user', '阿雪')).data;
  await second.login('recover-user');
  const firstCookie = a.cookie(), secondCookie = second.cookie();
  const newPassword = '  new managed password 🔑  ';
  assert.equal((await recovery.request('/api/auth/question', { username: 'Recover-User' })).data.question, security.question);
  // Unknown accounts get a stable decoy question, so the form does not reveal who is registered.
  const decoy = (await recovery.request('/api/auth/question', { username: 'nobody-here' })).data.question;
  assert.ok(decoy.length > 2); assert.equal((await recovery.request('/api/auth/question', { username: 'nobody-here' })).data.question, decoy);
  assert.equal((await recovery.request('/api/auth/recover', { username: 'nobody-here', answer: '小白', password: newPassword })).status, 401);
  assert.equal((await recovery.request('/api/auth/recover', { username: 'recover-user', answer: '小黑', password: newPassword })).status, 401);
  assert.equal((await recovery.request('/api/auth/recover', { username: 'recover-user', answer: 'x', password: newPassword })).status, 400);
  const restored = await recovery.request('/api/auth/recover', { username: 'recover-user', answer: ' 小白。', password: newPassword });
  assert.equal(restored.status, 200); assert.equal(restored.data.treeId, registered.treeId); assert.equal('recoveryCode' in restored.data, false);
  for (const cookie of [firstCookie, secondCookie]) assert.equal((await app.client(cookie).request('/api/session')).data.user, null);
  assert.equal((await app.client().login('recover-user')).status, 401);
  assert.equal((await app.client().login('recover-user', newPassword)).status, 200);
  await recovery.act(registered.treeId, gift('survives-restart'));
  const store = new ChristmasStore(app.dataDir);
  try {
    const row = store.get('SELECT * FROM users WHERE id = ?', registered.user.id);
    assert.match(row.password_hash, /^scrypt\$32768\$/); assert.equal(row.password_hash.includes(newPassword), false);
    assert.match(row.security_hash, /^scrypt\$32768\$/); assert.equal(row.security_hash.includes('小白'), false);
  } finally { store.close(); }
  await app.restart();
  assert.equal((await recovery.request('/api/session')).data.treeId, registered.treeId);
  assert.equal((await recovery.tree(registered.treeId)).data.ornaments.length, 1);
  assert.equal((await app.client().login('recover-user', newPassword)).data.treeId, registered.treeId);
});

test('注册必须设密保；老账号可用旧找回码一次，登录后凭当前密码补设密保', async t => {
  const app = await setup(t);
  assert.equal((await app.client().request('/api/auth/register', { username: 'no-question', password })).status, 400);
  assert.equal((await app.client().request('/api/auth/register', { username: 'short-answer', password, question: '我的外号？', answer: '小' })).status, 400);
  const legacy = app.client(); await legacy.register('legacy-user');
  const code = 'abcd1234-abcd1234-abcd1234-abcd1234-abcd1234';
  const store = new ChristmasStore(app.dataDir);
  try { store.run('UPDATE users SET security_question = NULL, security_hash = NULL, recovery_hash = ? WHERE username_key = ?', createHash('sha256').update(code.replace(/-/g, '')).digest('hex'), 'legacy-user'); }
  finally { store.close(); }
  assert.equal((await legacy.request('/api/session')).data.needsSecurity, true);
  const restored = app.client(), fresh = 'brand new password 456';
  assert.equal((await restored.request('/api/auth/recover', { username: 'legacy-user', recoveryCode: code, password: fresh })).status, 200);
  assert.equal((await app.client().request('/api/auth/recover', { username: 'legacy-user', recoveryCode: code, password })).status, 401, 'an old code works once');
  assert.equal((await restored.request('/api/auth/security', { username: 'legacy-user', password: 'wrong password 000', question: '我出生的城市是？', answer: '杭州' })).status, 401);
  assert.equal((await app.client().request('/api/auth/security', { username: 'legacy-user', password: fresh, question: '我出生的城市是？', answer: '杭州' })).status, 401, 'must be signed in');
  const saved = await restored.request('/api/auth/security', { username: 'legacy-user', password: fresh, question: '我出生的城市是？', answer: '杭州' });
  assert.equal(saved.status, 200); assert.equal(saved.data.needsSecurity, false);
  assert.equal((await app.client().request('/api/auth/question', { username: 'legacy-user' })).data.question, '我出生的城市是？');
  assert.equal((await app.client().request('/api/auth/recover', { username: 'legacy-user', answer: '杭州', password })).status, 200);
});

test('账号会话到期不能继续修改；认证防跨站、限制猜测，保留密码管理器输入', async t => {
  let clock = Date.now();
  const app = await setup(t, { now: () => clock, sessionMaxAge: 30000, secureCookie: true });
  const user = app.client(), result = await user.register('到期_账号');
  for (const cookie of result.headers.getSetCookie()) { assert.match(cookie, /HttpOnly/); assert.match(cookie, /SameSite=Lax/); assert.match(cookie, /Secure/); }
  const session = (await user.request('/api/session')).data; assert.equal('recoveryCode' in session, false); assert.equal(session.needsSecurity, false);
  const item = (await user.act(result.data.treeId, gift('expires'))).data.receipt.id;
  clock += 31000;
  assert.equal((await user.request('/api/session')).data.user, null);
  assert.equal((await user.act(result.data.treeId, { action: 'edit', id: item, message: '过期修改' })).status, 403);
  assert.equal((await app.client().request('/api/auth/register', { username: '跨站账号', password }, { Origin: 'https://evil.example' })).status, 403);
  assert.equal((await app.client().request('/api/auth/login', { username: '到期_账号', password }, { 'Sec-Fetch-Site': 'cross-site' })).status, 403);
  for (const [username, supplied] of [['a', password], ['with space', password], ['够长账号', 'short'], ['另个账号', 'x'.repeat(129)]]) assert.equal((await app.client().request('/api/auth/register', { username, password: supplied })).status, 400);
  const limited = await setup(t, { authRateLimit: 2 });
  assert.equal((await limited.client().login('unknown-name')).status, 401);
  assert.equal((await limited.client().login('unknown-name')).status, 401);
  assert.equal((await limited.client().login('unknown-name')).status, 429);
});

test('每树独立SSE与去重，退出时旧账号事件流失效', { timeout: 10000 }, async t => {
  const app = await setup(t), a = app.client(), b = app.client();
  const at = (await a.register('sse-a')).data.treeId, bt = (await b.register('sse-b')).data.treeId;
  const sa = await app.stream(a, at), sb = await app.stream(b, bt);
  assert.equal((await sa.next()).tree.id, at); assert.equal((await sb.next()).tree.id, bt);
  await a.act(at, gift('same-request'));
  const updateA = await sa.next(); assert.equal(updateA.tree.id, at); assert.equal(updateA.ornaments.length, 1);
  const pendingB = sb.next(); await b.act(bt, gift('same-request'));
  const updateB = await pendingB; assert.equal(updateB.tree.id, bt); assert.equal(updateB.revision, 1); assert.equal(updateB.ornaments.length, 1);
  assert.notEqual(updateA.ornaments[0].id, updateB.ornaments[0].id);
  const ending = sa.next(); await a.request('/api/auth/logout', {}); assert.equal(await ending, null);
  sb.close();
});

test('旧JSON只迁移一次并保留原文备份，旧访客仍能管理 shared 内容', async t => {
  const token = 'a'.repeat(64), owner = createHash('sha256').update(token).digest('hex');
  const legacy = { version: 1, revision: 17, ornaments: [{ id: 'legacy-gift', owner, requestId: 'legacy-client', type: 'nai', color: 'red', x: 50, y: 40, size: 1, rotation: 0, name: '以前的署名', message: '迁移后还在', createdAt: new Date().toISOString(), hearts: [owner] }] };
  const app = await setup(t, {}, legacy), old = app.client('naiwa_tree=' + token);
  const state = await old.tree('shared');
  assert.equal(state.data.revision, 17); assert.equal(state.data.ornaments[0].mine, true); assert.equal(state.data.ornaments[0].liked, true);
  assert.equal(await readFile(join(app.dataDir, 'tree.json.v1-backup'), 'utf8'), JSON.stringify(legacy));
  const registered = await old.register('legacy-owner');
  assert.equal((await old.tree('shared')).data.ornaments[0].authorTreeId, registered.data.treeId);
  await old.act('shared', { action: 'edit', id: 'legacy-gift', message: 'SQLite 已更新' });
  assert.equal(await readFile(join(app.dataDir, 'tree.json'), 'utf8'), JSON.stringify(legacy));
  await writeFile(join(app.dataDir, 'tree.json'), '{bad old file'); await app.restart();
  assert.equal((await old.tree('shared')).data.ornaments[0].message, 'SQLite 已更新');
  assert.equal((await old.request('/api/session')).data.treeId, registered.data.treeId);
  assert.equal((await app.client('naiwa_tree=' + token).tree('shared')).data.ornaments[0].mine, false);
});

test('个人分享保留HTTPS子路径，只含公开tree ID，HTML元数据安全转义', async t => {
  const app = await setup(t, { publicOrigin: 'https://tree.example.com/christmas/' }), owner = app.client(), guest = app.client();
  const account = (await owner.register('private-login-88', '小雪')).data;
  const name = '<树> & "星光"'; await owner.act(account.treeId, { action: 'settings', name });
  const shared = await guest.request(endpoint('share', account.treeId));
  assert.deepEqual(shared.data, { url: `https://tree.example.com/christmas/?tree=${account.treeId}` });
  assert.equal(shared.headers.get('set-cookie'), null);
  assert.equal(shared.data.url.includes(account.user.id), false); assert.equal(shared.data.url.includes('private-login-88'), false);
  const html = (await guest.request('/?tree=' + account.treeId)).data;
  assert.match(html, /<title>&lt;树&gt; &amp; &quot;星光&quot;/); assert.match(html, /property="og:title"/); assert.equal(html.includes('private-login-88'), false);
  for (const path of ['/identity.mjs', '/store.mjs', '/accounts.test.mjs', '/christmas.sqlite']) assert.equal((await guest.request(path)).status, 404);
});

test('同一访客在不同树各有30个位置，主人恢复也按原作者容量计算', async t => {
  const app = await setup(t), a = app.client(), b = app.client(), visitor = app.client();
  const at = (await a.register('capacity-a')).data.treeId, bt = (await b.register('capacity-b')).data.treeId;
  await visitor.request('/api/session');
  const first = await visitor.act(at, gift('first'));
  for (let i = 1; i < 30; i++) assert.equal((await visitor.act(at, gift('a-' + i))).status, 200);
  for (let i = 0; i < 30; i++) assert.equal((await visitor.act(bt, gift('b-' + i))).status, 200);
  assert.equal((await visitor.act(at, gift('over'))).status, 409);
  const id = first.data.receipt.id; await a.act(at, { action: 'remove', id });
  assert.equal((await visitor.act(at, gift('replacement'))).status, 200);
  assert.equal((await a.act(at, { action: 'restore', id })).status, 409);
  assert.equal((await visitor.tree(bt)).data.ornaments.length, 30);
});

test('只信任显式配置的loopback反代，真实访客IP配额隔离，伪造头不能绕过直连限流', async t => {
  const proxy = await setup(t, { trustProxy: true, authRateLimit: 1 });
  for (const ip of ['192.0.2.1', '192.0.2.2']) {
    for (let i = 0; i < 10; i++) assert.equal((await proxy.client().request('/api/auth/login', { username: `user-${ip.replaceAll('.', '')}-${i}`, password: 'short' }, { 'X-Real-IP': ip })).status, 400);
    assert.equal((await proxy.client().request('/api/auth/login', { username: 'one-more-' + ip.replaceAll('.', ''), password: 'short' }, { 'X-Real-IP': ip })).status, 429);
  }
  const direct = await setup(t, { trustProxy: false, authRateLimit: 1 });
  for (let i = 0; i < 10; i++) assert.equal((await direct.client().request('/api/auth/login', { username: 'direct-' + i, password: 'short' }, { 'X-Real-IP': '192.0.2.' + (i + 1) })).status, 400);
  assert.equal((await direct.client().request('/api/auth/login', { username: 'direct-over', password: 'short' }, { 'X-Real-IP': '192.0.2.99' })).status, 429);
  const request = { socket: { remoteAddress: '203.0.113.10' }, headers: { 'x-real-ip': '192.0.2.50' } };
  assert.equal(clientAddress(request, true), '203.0.113.10');
  request.socket.remoteAddress = '127.0.0.1'; request.headers['x-real-ip'] = '192.0.2.1, 192.0.2.2';
  assert.equal(clientAddress(request, true), '127.0.0.1');
});

test('HTML响应先建立访客身份，首次并行API使用同一个viewerKey', async t => {
  const app = await setup(t), browser = app.client();
  const html = await browser.request('/');
  assert.match(html.headers.get('set-cookie'), /^naiwa_tree=/); assert.equal(html.headers.get('cache-control'), 'private, no-store');
  const [session, tree] = await Promise.all([browser.request('/api/session'), browser.tree()]);
  assert.equal(session.data.viewerKey, tree.data.viewerKey);
  assert.equal(session.headers.get('set-cookie'), null); assert.equal(tree.headers.get('set-cookie'), null);
});

test('密码计算最多两项并行、32项等待，同IP只能占4项，完成后释放配额', async () => {
  let release, running = 0, maximum = 0;
  const gate = new Promise(resolve => { release = resolve; });
  const work = async () => { running++; maximum = Math.max(maximum, running); await gate; running--; };
  const tasks = Array.from({ length: 34 }, (_, i) => passwordWork('queued-ip-' + i, work));
  await Promise.resolve(); assert.equal(running, 2);
  assert.throws(() => passwordWork('one-too-many', work), error => error.status === 429 && error.retryAfter === 2);
  release(); await Promise.all(tasks); await new Promise(setImmediate); assert.equal(maximum, 2);
  let resume; const pending = new Promise(resolve => { resume = resolve; });
  const sameIp = Array.from({ length: 4 }, () => passwordWork('same-ip', () => pending));
  assert.throws(() => passwordWork('same-ip', () => pending), error => error.status === 429);
  resume(); await Promise.all(sameIp); await new Promise(setImmediate);
  await passwordWork('same-ip', async () => {});
});

test('真实并发登录过载返回可重试响应，静态页面仍可响应', async t => {
  const app = await setup(t), browser = app.client();
  await browser.request('/');
  const attempts = Array.from({ length: 8 }, (_, i) => app.client(browser.cookie()).login('burst-unknown-' + i));
  const page = await browser.request('/styles.css'); assert.equal(page.status, 200);
  const responses = await Promise.all(attempts);
  assert.ok(responses.some(result => result.status === 429));
  assert.ok(responses.some(result => result.status === 401));
  for (const result of responses.filter(result => result.status === 429)) assert.equal(result.headers.get('retry-after'), '2');
});

test('密码校验等待期间退出，较早的登录不能在稍后重新登录', async t => {
  const app = await setup(t), account = app.client(), visitor = app.client();
  await account.register('late-login-user'); await visitor.request('/api/session');
  const store = new ChristmasStore(app.dataDir), identity = createIdentity({ store, secureCookie: false });
  const req = { socket: { remoteAddress: '127.0.0.1' }, headers: { cookie: visitor.cookie() } };
  const headers = new Map(), res = { getHeader: name => headers.get(name), setHeader: (name, value) => headers.set(name, value) };
  const previous = identity.resolve(req, res);
  let release; const gate = new Promise(resolve => { release = resolve; });
  const blockers = [passwordWork('block-a', () => gate), passwordWork('block-b', () => gate)];
  try {
    const login = identity.auth('login', { username: 'late-login-user', password }, req, res, previous);
    const rejected = assert.rejects(login, error => error.status === 409);
    const logout = await identity.auth('logout', {}, req, res, previous); assert.equal(logout.data.user, null);
    release(); await Promise.all(blockers); await rejected;
  } finally { release(); await Promise.all(blockers); store.close(); }
});

test('跨标签账号切换后拒绝旧viewer写入，返回当前完整视图且不产生任何树变更', async t => {
  const app = await setup(t), alice = app.client(), bob = app.client();
  const a = (await alice.register('viewer-alice')).data, b = (await bob.register('viewer-bob')).data;
  const id = (await bob.act(b.treeId, gift('existing'))).data.receipt.id;
  const removedId = (await bob.act(b.treeId, gift('removed'))).data.receipt.id;
  await bob.act(b.treeId, { action: 'remove', id: removedId });
  const before = (await bob.tree(b.treeId)).data;
  const path = endpoint('action', b.treeId), staleHeader = { 'X-Tree-Viewer': a.viewerKey };
  for (const data of [
    gift('must-not-create'),
    { action: 'edit', id, message: '不能写到新账号', name: '错误署名' },
    { action: 'heart', id, liked: true },
    { action: 'settings', name: '不能改新账号的树', theme: 'blue' },
    { action: 'remove', id },
    { action: 'restore', id: removedId },
  ]) {
    const result = await bob.request(path, data, staleHeader);
    assert.equal(result.status, 409);
    assert.equal(result.data.code, 'IDENTITY_CHANGED');
    assert.equal(result.data.error, '账号已切换，请重新打开祝福再试');
    assert.deepEqual(result.data, { ...before, error: result.data.error, code: 'IDENTITY_CHANGED' });
    assert.deepEqual((await bob.tree(b.treeId)).data, before);
  }
  const validHeader = { 'X-Tree-Viewer': b.viewerKey };
  assert.equal((await bob.request(path, gift('valid-viewer'), validHeader)).status, 200);
  assert.equal((await bob.request(path, { action: 'edit', id, message: '新账号确认的修改' }, validHeader)).status, 200);
  assert.equal((await bob.request(path, { action: 'heart', id, liked: true }, validHeader)).status, 200);
  const settings = await bob.request(path, { action: 'settings', name: '已确认身份的树', theme: 'blue' }, validHeader);
  assert.equal(settings.status, 200); assert.equal(settings.data.tree.name, '已确认身份的树');
  assert.equal(settings.data.ornaments.find(item => item.id === id).liked, true);
  assert.equal((await bob.act(b.treeId, gift('legacy-no-header'))).status, 200);
});

test('装饰不带祝福不能收爱心，补上祝福后就能收', async t => {
  const app = await setup(t), owner = app.client(), visitor = app.client();
  const tree = (await owner.register('decor-owner')).data.treeId;
  const decoration = (await visitor.act(tree, gift('plain-decoration', { message: '' }))).data.receipt.id;
  assert.equal((await owner.act(tree, { action: 'heart', id: decoration, liked: true })).status, 409);
  assert.equal((await visitor.act(tree, { action: 'edit', id: decoration, message: '补上一句圣诞快乐' })).status, 200);
  const liked = await owner.act(tree, { action: 'heart', id: decoration, liked: true });
  assert.equal(liked.status, 200); assert.equal(liked.data.ornaments.find(item => item.id === decoration).hearts, 1);
});

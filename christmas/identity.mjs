import { randomBytes, randomUUID, createHash, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { isIP } from 'node:net';

const derive = promisify(scrypt);
const digest = value => createHash('sha256').update(value).digest('hex');
const fail = (status, message) => Object.assign(new Error(message), { status });
const passwordQueue = [], passwordClients = new Map();
let passwordWorkers = 0;
export function passwordWork(address, work) {
  if ((passwordClients.get(address) || 0) >= 4 || (passwordWorkers >= 2 && passwordQueue.length >= 32)) throw Object.assign(fail(429, '登录的人有点多，请稍后再试'), { retryAfter: 2 });
  passwordClients.set(address, (passwordClients.get(address) || 0) + 1);
  return new Promise((resolve, reject) => {
    passwordQueue.push({ address, work, resolve, reject });
    function drain() {
      while (passwordWorkers < 2 && passwordQueue.length) {
        const task = passwordQueue.shift(); passwordWorkers++;
        Promise.resolve().then(task.work).then(task.resolve, task.reject).finally(() => {
          passwordWorkers--;
          const remaining = passwordClients.get(task.address) - 1;
          if (remaining) passwordClients.set(task.address, remaining); else passwordClients.delete(task.address);
          drain();
        });
      }
    }
    drain();
  });
}
const publicUser = user => user ? { id: user.id, username: user.username, name: user.name } : null;
const cookieValue = (req, name) => new RegExp(`(?:^|;\\s*)${name}=([a-f0-9]{64})(?:;|$)`).exec(req.headers.cookie || '')?.[1];
const normalizeUsername = value => {
  if (typeof value !== 'string') throw fail(400, '请填写账号');
  const username = value.normalize('NFKC').trim();
  if (!/^[\p{Script=Han}A-Za-z0-9_-]{2,24}$/u.test(username)) throw fail(400, '账号用 2–24 个中文字、英文字母、数字、下划线或短横线');
  return username;
};
const passwordValue = value => {
  if (typeof value !== 'string' || [...value].length < 8 || [...value].length > 128) throw fail(400, '密码需要 8–128 个字符');
  return value;
};
async function passwordHash(password) {
  const salt = randomBytes(16).toString('hex');
  const key = await derive(password, salt, 32, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  return `scrypt$32768$${salt}$${key.toString('hex')}`;
}
async function passwordMatches(password, encoded) {
  const [, , salt = '0'.repeat(32), expected = '0'.repeat(64)] = (encoded || '').split('$');
  const key = await derive(password, salt, 32, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  const stored = Buffer.from(expected, 'hex');
  return stored.length === key.length && timingSafeEqual(stored, key);
}
const recoveryValue = value => typeof value === 'string' ? value.toLowerCase().replace(/[\s-]/g, '') : '';
const recoveryCode = () => randomBytes(20).toString('hex').match(/.{8}/g).join('-');
export function clientAddress(req, trustProxy = false) {
  const remote = req.socket.remoteAddress || 'unknown';
  const loopback = remote === '::1' || /^127\./.test(remote) || /^::ffff:127\./i.test(remote);
  const forwarded = req.headers['x-real-ip'];
  return trustProxy && loopback && typeof forwarded === 'string' && isIP(forwarded) ? forwarded : remote;
}

export function createIdentity({ store, secureCookie, now = Date.now, sessionMaxAge = 30 * 86400000, authRateLimit = 12, trustProxy = false }) {
  const attempts = new Map();
  function setCookie(res, name, token, maxAge) {
    const value = `${name}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secureCookie ? '; Secure' : ''}`;
    const existing = res.getHeader('Set-Cookie');
    res.setHeader('Set-Cookie', [...(Array.isArray(existing) ? existing : existing ? [existing] : []).filter(item => !item.startsWith(name + '=')), value]);
  }
  function freshAnonymous(res) {
    const token = randomBytes(32).toString('hex'), hash = digest(token);
    store.run('INSERT INTO anonymous_tokens VALUES (?, 0, ?)', hash, now());
    setCookie(res, 'naiwa_tree', token, 31536000);
    return hash;
  }
  function resolve(req, res) {
    const token = cookieValue(req, 'naiwa_session'), sessionHash = token && digest(token);
    const account = sessionHash && store.userForSession(sessionHash, now());
    let anonymousToken = cookieValue(req, 'naiwa_tree'), anonymousHash = anonymousToken && digest(anonymousToken);
    if (anonymousHash) {
      const record = store.get('SELECT revoked FROM anonymous_tokens WHERE hash = ?', anonymousHash);
      if (record?.revoked) anonymousHash = null;
      else if (!record) store.run('INSERT INTO anonymous_tokens VALUES (?, 0, ?)', anonymousHash, now());
    }
    if (!anonymousHash) anonymousHash = freshAnonymous(res);
    else if (secureCookie) setCookie(res, 'naiwa_tree', anonymousToken, 31536000);
    if (token && !account) setCookie(res, 'naiwa_session', '', 0);
    else if (token && secureCookie) setCookie(res, 'naiwa_session', token, Math.floor(sessionMaxAge / 1000));
    const user = publicUser(account), owner = user ? 'user:' + user.id : anonymousHash;
    return { owner, user, anonymousHash, sessionHash: account ? sessionHash : null, viewerKey: user ? user.id : 'guest_' + digest('viewer:' + owner).slice(0, 32) };
  }
  const session = identity => ({ user: identity.user, treeId: store.myTree(identity.user?.id), viewerKey: identity.viewerKey });
  function limited(req, username) {
    const time = now(), keys = [`ip:${clientAddress(req, trustProxy)}`, `user:${username.toLowerCase()}`];
    for (const [key, item] of attempts) if (item.until <= time) attempts.delete(key);
    for (const key of keys) {
      const entry = attempts.get(key) || { count: 0, until: time + 10 * 60 * 1000 };
      entry.count++; attempts.set(key, entry);
      if (entry.count > (key.startsWith('ip:') ? authRateLimit * 10 : authRateLimit)) throw fail(429, '尝试有点多，请过 10 分钟再试');
    }
  }
  function issue(req, res, previous, user, { code, revokeAll = false } = {}) {
    if (store.get('SELECT revoked FROM anonymous_tokens WHERE hash = ?', previous.anonymousHash)?.revoked !== 0 || (previous.sessionHash && !store.userForSession(previous.sessionHash, now()))) throw fail(409, '登录状态已更新，请再试一次');
    const revoked = [previous.anonymousHash, previous.sessionHash].filter(Boolean);
    const token = randomBytes(32).toString('hex'), sessionHash = digest(token);
    const changed = store.mergeAnonymous(previous.anonymousHash, user.id);
    store.run('UPDATE anonymous_tokens SET revoked = 1 WHERE hash = ?', previous.anonymousHash);
    if (previous.sessionHash) store.run('DELETE FROM sessions WHERE hash = ?', previous.sessionHash);
    if (revokeAll) {
      revoked.push(...store.all('SELECT hash FROM sessions WHERE user_id = ?', user.id).map(item => item.hash));
      store.run('DELETE FROM sessions WHERE user_id = ?', user.id);
    }
    store.run('DELETE FROM sessions WHERE expires_at <= ?', now());
    store.run('INSERT INTO sessions VALUES (?, ?, ?, ?)', sessionHash, user.id, now() + sessionMaxAge, now());
    freshAnonymous(res);
    setCookie(res, 'naiwa_session', token, Math.floor(sessionMaxAge / 1000));
    const identity = { user: publicUser(user), viewerKey: user.id };
    return { data: { ...session(identity), ...(code ? { recoveryCode: code } : {}) }, changed, revoked };
  }
  async function auth(kind, data, req, res, previous) {
    if (kind === 'logout') return store.transaction(() => {
      if (previous.sessionHash) store.run('DELETE FROM sessions WHERE hash = ?', previous.sessionHash);
      store.run('UPDATE anonymous_tokens SET revoked = 1 WHERE hash = ?', previous.anonymousHash);
      const anonymousHash = freshAnonymous(res); setCookie(res, 'naiwa_session', '', 0);
      return { data: { user: null, treeId: null, viewerKey: 'guest_' + digest('viewer:' + anonymousHash).slice(0, 32) }, changed: [], revoked: [previous.sessionHash, previous.anonymousHash].filter(Boolean) };
    });
    const username = normalizeUsername(data.username), key = username.toLowerCase();
    limited(req, username);
    const password = passwordValue(data.password);
    if (kind === 'register') {
      const hasName = typeof data.name === 'string' && Boolean(data.name.trim());
      const name = data.name === undefined || data.name === '' ? '圣诞小伙伴' : typeof data.name === 'string' ? data.name.trim() : '';
      if (!name || [...name].length > 24 || /[\u0000-\u001f\u007f]/.test(name)) throw fail(400, '昵称请用 1–24 个字');
      const encoded = await passwordWork(clientAddress(req, trustProxy), () => passwordHash(password)), code = recoveryCode();
      return store.transaction(() => {
        if (store.get('SELECT id FROM users WHERE username_key = ?', key)) throw fail(409, '这个账号已经有人用了，换一个吧');
        const user = { id: randomUUID(), username, name };
        store.run('INSERT INTO users VALUES (?, ?, ?, ?, ?, ?, ?)', user.id, key, username, name, encoded, digest(recoveryValue(code)), now());
        store.run('INSERT INTO trees(id, owner_id, name) VALUES (?, ?, ?)', randomBytes(18).toString('base64url'), user.id, hasName ? `${name}的圣诞树` : '我的圣诞树');
        return issue(req, res, previous, user, { code });
      });
    }
    const user = store.get('SELECT * FROM users WHERE username_key = ?', key);
    if (kind === 'login') {
      if (!await passwordWork(clientAddress(req, trustProxy), () => passwordMatches(password, user?.password_hash)) || !user) throw fail(401, '账号或密码不正确');
      return store.transaction(() => {
        if (store.get('SELECT password_hash FROM users WHERE id = ?', user.id)?.password_hash !== user.password_hash) throw fail(401, '密码已更新，请用新密码登录');
        return issue(req, res, previous, user);
      });
    }
    if (kind === 'recover') {
      const supplied = Buffer.from(digest(recoveryValue(data.recoveryCode)), 'hex'), expected = Buffer.from(user?.recovery_hash || '0'.repeat(64), 'hex');
      if (!user || !timingSafeEqual(supplied, expected)) throw fail(401, '账号或找回码不正确');
      const encoded = await passwordWork(clientAddress(req, trustProxy), () => passwordHash(password)), code = recoveryCode();
      return store.transaction(() => {
        // Only one concurrent request can consume a recovery code.
        if (store.get('SELECT recovery_hash FROM users WHERE id = ?', user.id)?.recovery_hash !== user.recovery_hash) throw fail(401, '这个找回码已使用，请使用新找回码');
        store.run('UPDATE users SET password_hash = ?, recovery_hash = ? WHERE id = ?', encoded, digest(recoveryValue(code)), user.id);
        return issue(req, res, previous, user, { code, revokeAll: true });
      });
    }
    throw fail(404, '没有这个接口');
  }
  return { resolve, session, auth, valid: identity => identity.sessionHash ? Boolean(store.userForSession(identity.sessionHash, now())) : store.get('SELECT revoked FROM anonymous_tokens WHERE hash = ?', identity.anonymousHash)?.revoked === 0 };
}

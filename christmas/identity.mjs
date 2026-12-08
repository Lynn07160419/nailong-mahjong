import { randomBytes, randomUUID, createHash, createHmac, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { isIP } from 'node:net';
import { SECURITY_QUESTIONS } from './shared.js';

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
// Accounts no longer receive recovery codes; this unusable value fills the legacy column.
const unusableRecovery = () => digest('unused:' + randomBytes(32).toString('hex'));
// Security questions: shown to anyone who types a username, so unknown names get a stable decoy.
const securityQuestion = value => {
  const question = typeof value === 'string' ? value.trim() : '';
  if ([...question].length < 2 || [...question].length > 40 || /[\u0000-\u001f\u007f]/.test(question)) throw fail(400, '密保问题请写 2–40 个字');
  return question;
};
// Answers ignore case, spaces and punctuation so “Xiao Hong” and “xiaohong。” both match.
const securityAnswer = value => {
  const answer = typeof value === 'string' ? value.normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{S}]/gu, '') : '';
  if ([...answer].length < 2 || [...answer].length > 40) throw fail(400, '密保答案请写 2–40 个字');
  return answer;
};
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
  const session = identity => ({
    user: identity.user, treeId: store.myTree(identity.user?.id), viewerKey: identity.viewerKey,
    ...(identity.user ? { needsSecurity: !store.get('SELECT security_hash FROM users WHERE id = ?', identity.user.id)?.security_hash } : {}),
  });
  const decoyQuestion = key => SECURITY_QUESTIONS[createHmac('sha256', store.secret('decoy')).update(key).digest()[0] % SECURITY_QUESTIONS.length];
  function limited(req, username) {
    const time = now(), keys = [`ip:${clientAddress(req, trustProxy)}`, `user:${username.toLowerCase()}`];
    for (const [key, item] of attempts) if (item.until <= time) attempts.delete(key);
    for (const key of keys) {
      const entry = attempts.get(key) || { count: 0, until: time + 10 * 60 * 1000 };
      entry.count++; attempts.set(key, entry);
      if (entry.count > (key.startsWith('ip:') ? authRateLimit * 10 : authRateLimit)) throw fail(429, '尝试有点多，请过 10 分钟再试');
    }
  }
  function issue(req, res, previous, user, { revokeAll = false } = {}) {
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
    return { data: session(identity), changed, revoked };
  }
  async function auth(kind, data, req, res, previous) {
    if (kind === 'logout') return store.transaction(() => {
      if (previous.sessionHash) store.run('DELETE FROM sessions WHERE hash = ?', previous.sessionHash);
      store.run('UPDATE anonymous_tokens SET revoked = 1 WHERE hash = ?', previous.anonymousHash);
      const anonymousHash = freshAnonymous(res); setCookie(res, 'naiwa_session', '', 0);
      return { data: { user: null, treeId: null, viewerKey: 'guest_' + digest('viewer:' + anonymousHash).slice(0, 32) }, changed: [], revoked: [previous.sessionHash, previous.anonymousHash].filter(Boolean) };
    });
    const username = normalizeUsername(data.username), key = username.toLowerCase();
    if (kind === 'question') {
      const user = store.get('SELECT security_question FROM users WHERE username_key = ?', key);
      return { data: { question: user?.security_question || decoyQuestion(key) }, changed: [], revoked: [] };
    }
    limited(req, username);
    const password = passwordValue(data.password);
    if (kind === 'security') {
      // Signed-in owners set or change their question; the current password confirms it is them.
      const user = previous.sessionHash && store.userForSession(previous.sessionHash, now());
      if (!user || user.username_key !== key) throw fail(401, '请先登录自己的账号');
      const question = securityQuestion(data.question), answer = securityAnswer(data.answer);
      if (!await passwordWork(clientAddress(req, trustProxy), () => passwordMatches(password, user.password_hash))) throw fail(401, '当前密码不正确');
      const encoded = await passwordWork(clientAddress(req, trustProxy), () => passwordHash(answer));
      return store.transaction(() => {
        // The password checks above take time: save only if this session is still signed in with the same password.
        const current = store.userForSession(previous.sessionHash, now());
        if (!current || current.id !== user.id || current.password_hash !== user.password_hash) throw fail(401, '登录状态已经变了，请重新登录后再设置');
        store.run('UPDATE users SET security_question = ?, security_hash = ? WHERE id = ?', question, encoded, user.id);
        return { data: session({ user: publicUser(user), viewerKey: user.id }), changed: [], revoked: [] };
      });
    }
    if (kind === 'register') {
      const hasName = typeof data.name === 'string' && Boolean(data.name.trim());
      const name = data.name === undefined || data.name === '' ? '圣诞小伙伴' : typeof data.name === 'string' ? data.name.trim() : '';
      if (!name || [...name].length > 24 || /[\u0000-\u001f\u007f]/.test(name)) throw fail(400, '昵称请用 1–24 个字');
      const question = securityQuestion(data.question), answer = securityAnswer(data.answer);
      if (store.get('SELECT id FROM users WHERE username_key = ?', key)) throw fail(409, '这个账号已经有人用了，换一个吧');
      const encoded = await passwordWork(clientAddress(req, trustProxy), () => passwordHash(password));
      const answerHash = await passwordWork(clientAddress(req, trustProxy), () => passwordHash(answer));
      return store.transaction(() => {
        if (store.get('SELECT id FROM users WHERE username_key = ?', key)) throw fail(409, '这个账号已经有人用了，换一个吧');
        const user = { id: randomUUID(), username, name };
        store.run('INSERT INTO users(id, username_key, username, name, password_hash, recovery_hash, created_at, security_question, security_hash) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', user.id, key, username, name, encoded, unusableRecovery(), now(), question, answerHash);
        store.run('INSERT INTO trees(id, owner_id, name) VALUES (?, ?, ?)', randomBytes(18).toString('base64url'), user.id, hasName ? `${name}的圣诞树` : '我的圣诞树');
        return issue(req, res, previous, user);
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
      if (typeof data.recoveryCode === 'string' && data.recoveryCode) {
        // Accounts created before security questions may still use the code they saved once.
        const supplied = Buffer.from(digest(recoveryValue(data.recoveryCode)), 'hex'), expected = Buffer.from(user?.recovery_hash || '0'.repeat(64), 'hex');
        if (!user || !timingSafeEqual(supplied, expected)) throw fail(401, '账号或找回码不正确');
      } else {
        const answer = securityAnswer(data.answer);
        // Compare against a dummy hash for unknown accounts so timing does not reveal them.
        const matched = await passwordWork(clientAddress(req, trustProxy), () => passwordMatches(answer, user?.security_hash));
        if (!user || !user.security_hash || !matched) throw fail(401, '账号或密保答案不正确');
      }
      const encoded = await passwordWork(clientAddress(req, trustProxy), () => passwordHash(password));
      return store.transaction(() => {
        // Only one concurrent request can complete a reset with the same proof.
        // ...and only while the answer that was checked is still the account's answer.
        const current = store.get('SELECT password_hash, recovery_hash, security_hash FROM users WHERE id = ?', user.id);
        if (current?.password_hash !== user.password_hash || current?.recovery_hash !== user.recovery_hash) throw fail(401, '密码刚刚已重设，请用新密码登录');
        if ((current?.security_hash || null) !== (user.security_hash || null)) throw fail(401, '密保刚刚被修改，请用新的答案再试');
        store.run('UPDATE users SET password_hash = ?, recovery_hash = ? WHERE id = ?', encoded, unusableRecovery(), user.id);
        return issue(req, res, previous, user, { revokeAll: true });
      });
    }
    throw fail(404, '没有这个接口');
  }
  return { resolve, session, auth, valid: identity => identity.sessionHash ? Boolean(store.userForSession(identity.sessionHash, now())) : store.get('SELECT revoked FROM anonymous_tokens WHERE hash = ?', identity.anonymousHash)?.revoked === 0 };
}

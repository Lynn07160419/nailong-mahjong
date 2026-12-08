import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, existsSync, readFileSync, copyFileSync, chmodSync, constants } from 'node:fs';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';

export class ChristmasStore {
  constructor(dataDir) {
    mkdirSync(dataDir, { recursive: true });
    this.path = resolve(dataDir, 'christmas.sqlite');
    this.db = new DatabaseSync(this.path);
    chmodSync(this.path, 0o600);
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, username_key TEXT NOT NULL UNIQUE, username TEXT NOT NULL, name TEXT NOT NULL, password_hash TEXT NOT NULL, recovery_hash TEXT NOT NULL, created_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS trees (id TEXT PRIMARY KEY, owner_id TEXT UNIQUE REFERENCES users(id), name TEXT NOT NULL, theme TEXT NOT NULL DEFAULT 'forest', revision INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS anonymous_tokens (hash TEXT PRIMARY KEY, revoked INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);
      CREATE TABLE IF NOT EXISTS ornaments (id TEXT PRIMARY KEY, tree_id TEXT NOT NULL REFERENCES trees(id), owner TEXT NOT NULL, request_id TEXT NOT NULL, type TEXT NOT NULL, color TEXT NOT NULL, x REAL NOT NULL, y REAL NOT NULL, size REAL NOT NULL, rotation REAL NOT NULL, name TEXT NOT NULL, message TEXT NOT NULL, created_at TEXT NOT NULL, deleted_at TEXT, UNIQUE(tree_id, owner, request_id));
      CREATE INDEX IF NOT EXISTS ornaments_tree ON ornaments(tree_id, deleted_at);
      CREATE INDEX IF NOT EXISTS ornaments_owner ON ornaments(owner);
      CREATE TABLE IF NOT EXISTS hearts (ornament_id TEXT NOT NULL REFERENCES ornaments(id) ON DELETE CASCADE, owner TEXT NOT NULL, PRIMARY KEY(ornament_id, owner));
      CREATE INDEX IF NOT EXISTS hearts_owner ON hearts(owner);
    `);
    this.statements = new Map();
    // Security questions replace recovery codes; older databases gain the two columns in place.
    const columns = this.db.prepare('PRAGMA table_info(users)').all().map(column => column.name);
    if (!columns.includes('security_question')) this.db.exec('ALTER TABLE users ADD COLUMN security_question TEXT; ALTER TABLE users ADD COLUMN security_hash TEXT;');
    try { this.migrateLegacy(dataDir); } catch (error) { this.db.close(); throw error; }
  }
  // A per-installation secret, created once and kept in the database.
  secret(name) {
    const key = 'secret:' + name, existing = this.get('SELECT value FROM meta WHERE key = ?', key);
    if (existing) return existing.value;
    const value = randomUUID() + randomUUID(); this.run('INSERT OR IGNORE INTO meta VALUES (?, ?)', key, value);
    return this.get('SELECT value FROM meta WHERE key = ?', key).value;
  }
  statement(sql) { if (!this.statements.has(sql)) this.statements.set(sql, this.db.prepare(sql)); return this.statements.get(sql); }
  get(sql, ...args) { return this.statement(sql).get(...args); }
  all(sql, ...args) { return this.statement(sql).all(...args); }
  run(sql, ...args) { return this.statement(sql).run(...args); }
  transaction(fn) {
    this.db.exec('BEGIN IMMEDIATE');
    try { const value = fn(); this.db.exec('COMMIT'); return value; }
    catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }
  migrateLegacy(dataDir) {
    if (this.get("SELECT value FROM meta WHERE key = 'schema'")) return;
    const file = resolve(dataDir, 'tree.json');
    let legacy = { revision: 0, ornaments: [] };
    if (existsSync(file)) {
      legacy = JSON.parse(readFileSync(file, 'utf8'));
      if (legacy.version !== 1 || !Number.isInteger(legacy.revision) || !Array.isArray(legacy.ornaments)) throw new Error('圣诞树存档格式不正确，已停止迁移以保留原文件');
      const backup = resolve(dataDir, 'tree.json.v1-backup');
      if (!existsSync(backup)) copyFileSync(file, backup, constants.COPYFILE_EXCL);
    }
    this.transaction(() => {
      this.run('INSERT INTO trees(id, name, revision) VALUES (?, ?, ?)', 'shared', '奶蛙的圣诞树', legacy.revision);
      for (const item of legacy.ornaments) {
        if (!item.id || typeof item.owner !== 'string' || !Array.isArray(item.hearts)) throw new Error('圣诞树挂件存档格式不正确，已停止迁移');
        this.insertOrnament('shared', item);
        for (const owner of new Set(item.hearts)) this.run('INSERT INTO hearts VALUES (?, ?)', item.id, owner);
      }
      this.run("INSERT INTO meta VALUES ('schema', '2')");
    });
  }
  insertOrnament(treeId, item) {
    this.run('INSERT INTO ornaments VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', item.id, treeId, item.owner, item.requestId || `legacy-${item.id}`, item.type, item.color, item.x, item.y, item.size, item.rotation, item.name, item.message, item.createdAt, item.deletedAt || null);
  }
  tree(id) { return this.get('SELECT t.*, u.name AS owner_name FROM trees t LEFT JOIN users u ON u.id = t.owner_id WHERE t.id = ?', id); }
  myTree(userId) { return userId ? this.get('SELECT id FROM trees WHERE owner_id = ?', userId)?.id || null : null; }
  userForSession(hash, now) { return this.get('SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.hash = ? AND s.expires_at > ?', hash, now); }
  view(treeId, identity) {
    const tree = this.tree(treeId), isOwner = Boolean(identity.user && tree.owner_id === identity.user.id);
    const rows = this.all(`SELECT o.*, a.id AS author_tree_id,
      (SELECT COUNT(*) FROM hearts h WHERE h.ornament_id = o.id) AS hearts,
      EXISTS(SELECT 1 FROM hearts h WHERE h.ornament_id = o.id AND h.owner = ?) AS liked
      FROM ornaments o LEFT JOIN users u ON o.owner = 'user:' || u.id LEFT JOIN trees a ON a.owner_id = u.id
      WHERE o.tree_id = ? AND o.deleted_at IS NULL ORDER BY o.created_at, o.rowid`, identity.owner, treeId);
    return {
      revision: tree.revision,
      tree: { id: tree.id, name: tree.name, displayName: isOwner || tree.name !== '我的圣诞树' ? tree.name : tree.owner_name && tree.owner_name !== '圣诞小伙伴' ? `${tree.owner_name}的圣诞树` : '朋友的圣诞树', ownerName: tree.owner_name || '奶蛙', isOwner, theme: tree.theme },
      user: identity.user, myTreeId: this.myTree(identity.user?.id), viewerKey: identity.viewerKey,
      ornaments: rows.map(row => ({ id: row.id, type: row.type, color: row.color, x: row.x, y: row.y, size: row.size, rotation: row.rotation, name: row.name, message: row.message, createdAt: row.created_at, hearts: row.hearts, liked: Boolean(row.liked), mine: row.owner === identity.owner, canRemove: isOwner || row.owner === identity.owner, canArrange: isOwner || row.owner === identity.owner, authorTreeId: row.author_tree_id || null })),
    };
  }
  mergeAnonymous(anonymousHash, userId) {
    if (!anonymousHash || this.get('SELECT revoked FROM anonymous_tokens WHERE hash = ?', anonymousHash)?.revoked !== 0) return [];
    const owner = 'user:' + userId;
    const changed = this.all('SELECT DISTINCT tree_id FROM ornaments WHERE owner = ? UNION SELECT DISTINCT o.tree_id FROM hearts h JOIN ornaments o ON o.id = h.ornament_id WHERE h.owner = ?', anonymousHash, anonymousHash).map(row => row.tree_id);
    for (const item of this.all('SELECT id, tree_id, request_id FROM ornaments WHERE owner = ?', anonymousHash)) {
      // Preserve both pieces of content even if independently issued client ids collide.
      if (this.get('SELECT id FROM ornaments WHERE tree_id = ? AND owner = ? AND request_id = ?', item.tree_id, owner, item.request_id)) this.run('UPDATE ornaments SET request_id = ? WHERE id = ?', `merged-${randomUUID()}`, item.id);
    }
    this.run('UPDATE ornaments SET owner = ? WHERE owner = ?', owner, anonymousHash);
    this.run('INSERT OR IGNORE INTO hearts(ornament_id, owner) SELECT ornament_id, ? FROM hearts WHERE owner = ?', owner, anonymousHash);
    this.run('DELETE FROM hearts WHERE owner = ?', anonymousHash);
    this.run('UPDATE anonymous_tokens SET revoked = 1 WHERE hash = ?', anonymousHash);
    for (const id of changed) this.run('UPDATE trees SET revision = revision + 1 WHERE id = ?', id);
    return changed;
  }
  close() { this.db.close(); }
}

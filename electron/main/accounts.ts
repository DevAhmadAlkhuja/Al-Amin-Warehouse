import { randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import type { Database } from 'better-sqlite3';
import { roles, type AccountState, type LocalUser, type Role } from '../../shared/accounts';

const actors = new WeakMap<Database,{ id: string | null }>();
export function registerActor(db: Database) {
  const ref = { id: null as string | null };
  actors.set(db, ref);
  db.function('inventory_actor', () => ref.id);
}
const options = { N: 32768, r: 8, p: 2, maxmem: 64 * 1024 * 1024 };
const representation = /^scrypt1\$([a-f0-9]{32})\$([a-f0-9]{128})$/;
function derive(p: string, salt: Buffer) { return scryptSync(p, salt, 64, options); }
function hash(password: string): string {
  const salt = randomBytes(16);
  return 'scrypt1$' + salt.toString('hex') + '$' + derive(password, salt).toString('hex');
}
function verify(password: string, encoded: string): boolean {
  const form = representation.exec(encoded);
  const digest = derive(password, form ? Buffer.from(form[1], 'hex') : Buffer.alloc(16));
  return !!form && timingSafeEqual(digest, Buffer.from(form[2], 'hex'));
}
function object(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('بيانات الحساب غير صالحة.');
  return input as Record<string, unknown>;
}
function username(value: unknown): string {
  const str = typeof value === 'string' ? value.trim().normalize('NFKC').toLowerCase() : '';
  if (!/^[\p{L}\p{M}\p{N}_.-]{3,48}$/u.test(str)) throw new Error('اسم المستخدم يجب أن يتكون من 3 إلى 48 حرفاً أو رقماً دون مسافات.');
  return str;
}
function password(value: unknown, min: number): string {
  if (typeof value !== 'string' || value.length < min || value.length > 128 || value.includes('\0')) {
    throw new Error(min > 1 ? 'كلمة المرور يجب أن تتكون من 12 إلى 128 حرفاً.' : 'بيانات الدخول غير صحيحة.');
  }
  return value;
}
type Row = { id: string; name: string; username: string; role: Role; active: 0 | 1; password_hash?: string };
const columns = 'id, full_name AS name, username, role, is_active AS active';
function user(row: Row): LocalUser {
  return { id: row.id, name: row.name, username: row.username, role: row.role, active: row.active === 1 };
}
export function localAccounts(db: Database) {
  const actor = actors.get(db);
  if (!actor) throw new Error('No inventory actor context');
  let session: LocalUser | null = null;
  let failed = 0, notBefore = 0;
  const firstRun = () => !(db.prepare('SELECT 1 FROM users LIMIT 1').get());
  const state = (): AccountState => ({ firstRun: firstRun(), user: session });
  function requireRole(...allowed: Role[]) {
    if (!session) throw new Error('سجّل دخولك أولاً.');
    if (allowed.length && !allowed.includes(session.role)) throw new Error('صلاحيات حسابك لا تسمح بهذه العملية.');
    return session;
  }
  function audit(id: string, action: string) {
    db.prepare(`INSERT INTO audit_logs(id,user_id,entity_type,entity_id,action) VALUES (?, ?, 'user', ?, ?)`)
      .run(randomUUID(), actor?.id ?? id, id, action);
  }
  function insert(input: unknown, role: Role): LocalUser {
    const draft = object(input);
    const name = typeof draft.name === 'string' ? draft.name.trim() : '';
    if (name.length < 2 || name.length > 96) throw new Error('الاسم الكامل غير صالح.');
    const login = username(draft.username);
    const secret = password(draft.password, 12);
    if (db.prepare('SELECT 1 FROM users WHERE username = ?').get(login)) throw new Error('اسم المستخدم موجود مسبقاً.');
    const id = randomUUID();
    db.prepare('INSERT INTO users (id,full_name,username,password_hash,role) VALUES (?,?,?,?,?)')
      .run(id, name, login, hash(secret), role);
    audit(id, 'create');
    return { id, name, username: login, role, active: true };
  }
  function updateSession(value: LocalUser | null) {
    session = value;
    actor!.id = value?.id ?? null;
    return state();
  }
  return {
    state, requireRole,
    setup(input: unknown) {
      if (!firstRun()) throw new Error('تم إعداد حساب المدير مسبقاً.');
      return updateSession(db.transaction(() => insert(input, 'admin')).immediate());
    },
    signIn(input: unknown) {
      if (session) throw new Error('سجّل الخروج قبل تبديل الحساب.');
      if (notBefore > Date.now()) throw new Error('محاولات متكرّرة. انتظر قليلاً ثم جرّب مرة أخرى.');
      const draft = object(input);
      const row = db.prepare(`SELECT ${columns}, password_hash FROM users WHERE username = ?`)
        .get(username(draft.username)) as Row | undefined;
      const valid = verify(password(draft.password, 1), row?.password_hash ?? '');
      if (!valid || !row || row.active !== 1) {
        failed++;
        if (failed >= 5) notBefore = Date.now() + Math.min(60_000, 1000 * (2 ** Math.min(failed - 5, 6)));
        throw new Error('بيانات الدخول غير صحيحة.');
      }
      failed = 0;
      return updateSession(user(row));
    },
    signOut: () => updateSession(null),
    list() {
      requireRole('admin');
      return (db.prepare(`SELECT ${columns} FROM users ORDER BY full_name, username`).all() as Row[]).map(user);
    },
    create(input: unknown) {
      requireRole('admin');
      const draft = object(input);
      const role = roles.find(value => value === draft.role);
      if (!role) throw new Error('دور الحساب غير صالح.');
      return db.transaction(() => insert(draft, role)).immediate();
    },
    setActive(id: unknown, active: unknown) {
      const current = requireRole('admin');
      if (typeof id !== 'string' || id.length > 128 || typeof active !== 'boolean') throw new Error('طلب الحساب غير صالح.');
      if (current.id === id) throw new Error('لا يمكنك تعطيل حسابك الحالي.');
      return db.transaction(() => {
        if (!db.prepare('UPDATE users SET is_active = ? WHERE id = ?').run(Number(active), id).changes) {
          throw new Error('الحساب غير موجود.');
        }
        audit(id, active ? 'enable' : 'disable');
        return user(db.prepare(`SELECT ${columns} FROM users WHERE id = ?`).get(id) as Row);
      }).immediate();
    },
    setPassword(input: unknown) {
      const current = requireRole();
      const request = object(input);
      const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(current.id) as { password_hash: string };
      if (!verify(password(request.current, 1), row.password_hash)) throw new Error('كلمة المرور الحالية غير صحيحة.');
      const encoded = hash(password(request.password, 12));
      db.transaction(() => {
        db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(encoded, current.id);
        audit(current.id, 'change-password');
      }).immediate();
    },
  };
}

export function changeArchive(db: Database, id: string, action: 'archive'|'restore'|'delete'): boolean {
  return db.transaction(() => {
    if (action === 'delete') {
      const row = db.prepare('SELECT 1 FROM items WHERE id = ? AND is_archived = 1').get(id);
      if (!row || db.prepare('SELECT 1 FROM loans WHERE item_id = ? LIMIT 1').get(id)) {
        throw new Error('الحذف النهائي متاح لمادة مؤرشفة ليس لها سجل إعارات.');
      }
      db.prepare('DELETE FROM items WHERE id = ?').run(id);
      db.prepare(`INSERT INTO audit_logs(id,user_id,entity_type,entity_id,action)
        VALUES (?, inventory_actor(), 'item', ?, 'delete')`).run(randomUUID(), id);
      return true;
    }
    const next = Number(action === 'archive');
    return db.prepare('UPDATE items SET is_archived = ? WHERE id = ? AND is_archived <> ?').run(next, id, next).changes > 0;
  }).immediate();
}

import crypto from 'node:crypto';
import { distance, sanitizeText } from '../../utils/core.js';

export class AccessControlSystem {
  setCode(actor, target, newCode, currentCode = '') {
    if (!actor || !target) return { ok: false, error: 'Игрок или замок не найдены' };
    const lock = target.components.CodeLock;
    if (!lock?.enabled || !target.components.AccessControl?.lockable) return { ok: false, error: 'На объекте нет кодового замка' };
    if (distance(actor, target) > 3.2) return { ok: false, error: 'Замок слишком далеко' };
    const code = normalizeCode(newCode);
    if (!code) return { ok: false, error: 'Код должен состоять из 4–8 цифр' };
    const configured = Boolean(lock.codeHash && lock.salt);
    if (configured) {
      if (lock.ownerId !== actor.id) return { ok: false, error: 'Изменить код может только установивший его игрок' };
      if (!this.matches(lock, currentCode)) return { ok: false, error: 'Текущий код не подошёл' };
    }
    lock.salt = crypto.randomBytes(16).toString('hex');
    lock.codeHash = hashCode(lock.salt, code);
    lock.ownerId ||= actor.id;
    lock.locked = true;
    syncLockState(target, true);
    return { ok: true, configured: true, locked: true };
  }

  toggle(actor, target, suppliedCode) {
    if (!actor || !target) return { ok: false, error: 'Игрок или замок не найдены' };
    const lock = target.components.CodeLock;
    if (!lock?.enabled || !target.components.AccessControl?.lockable) return { ok: false, error: 'На объекте нет кодового замка' };
    if (distance(actor, target) > 3.2) return { ok: false, error: 'Замок слишком далеко' };
    if (!lock.codeHash || !lock.salt) return { ok: false, error: 'Сначала задайте кодовый замок' };
    if (!this.matches(lock, suppliedCode)) return { ok: false, error: 'Неверный код' };
    const locked = !Boolean(lock.locked);
    lock.locked = locked;
    syncLockState(target, locked);
    return { ok: true, locked };
  }

  matches(lock, suppliedCode) {
    const code = normalizeCode(suppliedCode);
    if (!code || !lock.codeHash || !lock.salt) return false;
    const expected = Buffer.from(lock.codeHash, 'hex');
    const actual = Buffer.from(hashCode(lock.salt, code), 'hex');
    return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
  }
}

function normalizeCode(value) {
  const code = sanitizeText(value, 8);
  return /^\d{4,8}$/.test(code) ? code : '';
}

function hashCode(salt, code) {
  return crypto.scryptSync(code, Buffer.from(salt, 'hex'), 32).toString('hex');
}

function syncLockState(entity, locked) {
  const access = entity.components.AccessControl;
  if (access) access.locked = locked;
  const codeLock = entity.components.CodeLock;
  if (codeLock) codeLock.locked = locked;
  const door = entity.components.Door;
  if (door) {
    door.locked = locked;
    if (locked) {
      door.open = false;
      if (entity.components.Physics) {
        entity.components.Physics.solid = true;
        entity.components.Physics.opaque = true;
      }
    }
  }
  const container = entity.components.Container;
  if (container) container.locked = locked;
}

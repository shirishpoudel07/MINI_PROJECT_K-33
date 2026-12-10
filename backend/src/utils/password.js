import crypto from 'node:crypto';

/**
 * Hash a password or temporary PIN using Node's native scrypt + random 16-byte salt.
 */
export function hashPassword(password) {
  const clean = String(password || '');
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(clean, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

/**
 * Verify a candidate password against a stored `salt:hash` string safely.
 */
export function verifyPassword(password, storedHash) {
  if (!password || !storedHash || !String(storedHash).includes(':')) return false;
  const [salt, keyHex] = String(storedHash).split(':');
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(String(password), salt, 64);
  const storedBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

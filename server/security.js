import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import argon2 from 'argon2';

const options = { type: argon2.argon2id, memoryCost: 65536, timeCost: 3, parallelism: 1 };
export const hashPassword = value => argon2.hash(value, options);
export async function verifyPassword(hash, value) {
  try { return await argon2.verify(hash, value); } catch { return false; }
}
export const newToken = () => randomBytes(32).toString('base64url');
export const tokenHash = value => createHash('sha256').update(value).digest();
export const bucketHash = (secret, value) => createHmac('sha256', secret).update('rate:' + value).digest();
export const csrfToken = (secret, token) => createHmac('sha256', secret).update('csrf:' + token).digest('base64url');
export function matchesSecret(expected, received) {
  if (typeof received !== 'string') return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(received);
  return a.length === b.length && timingSafeEqual(a, b);
}
export function validPassword(value) {
  return typeof value === 'string' && [...value].length >= 15 && [...value].length <= 128 &&
    Buffer.byteLength(value, 'utf8') <= 512;
}
export function publicUser(user) {
  return { id: String(user.id), nombre_usuario: user.nombre_usuario, roles: user.roles || [] };
}

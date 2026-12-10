import crypto from 'node:crypto';

/**
 * Detect Prisma database connectivity failures (e.g. local dev without remote Render DB access).
 */
export function isDbConnectionError(error) {
  if (!error) return false;
  const name = String(error.name || '');
  const code = String(error.code || '');
  const msg = String(error.message || '').toLowerCase();
  return (
    name === 'PrismaClientInitializationError' ||
    code === 'P1001' ||
    code === 'P1002' ||
    code === 'P1003' ||
    msg.includes("can't reach database server") ||
    msg.includes('econnrefused') ||
    msg.includes('etimedout') ||
    msg.includes('enotfound') ||
    msg.includes('connection timed out')
  );
}

export function getDoctorSeedPin() {
  return String(process.env.SEED_DOCTOR_PIN || process.env.SEED_DEFAULT_PIN || '').trim();
}

export function getPatientSeedPin() {
  return String(process.env.SEED_PATIENT_PIN || process.env.SEED_DEFAULT_PIN || '').trim();
}

export function safeCompareSecret(candidate, expected) {
  const a = Buffer.from(String(candidate || ''), 'utf8');
  const b = Buffer.from(String(expected || ''), 'utf8');
  if (!a.length || a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

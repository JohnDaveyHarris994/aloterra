export const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export const deepClone = (value) => structuredClone(value);

export function mergeDeep(base, override) {
  if (Array.isArray(override)) return deepClone(override);
  if (!override || typeof override !== 'object') return override === undefined ? deepClone(base) : override;
  const result = base && typeof base === 'object' && !Array.isArray(base) ? deepClone(base) : {};
  for (const [key, value] of Object.entries(override)) {
    result[key] = value && typeof value === 'object' && !Array.isArray(value)
      ? mergeDeep(result[key], value)
      : deepClone(value);
  }
  return result;
}

export function distance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function normalizeVector(x, y) {
  const length = Math.hypot(x, y);
  if (length <= 1) return { x, y };
  return { x: x / length, y: y / length };
}

export function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

export function safeInteger(value, fallback, min, max) {
  if (!Number.isSafeInteger(value)) return fallback;
  return clamp(value, min, max);
}

export function sanitizeText(value, maxLength = 280) {
  if (typeof value !== 'string') return '';
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim()
    .slice(0, maxLength);
}

export function isValidColor(value) {
  return typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value);
}

export function createId(prefix, counter) {
  return `${prefix}${counter.toString(36)}`;
}

export interface Person {
  name: string;
  email: string;
}

const BASE64URL = /^[A-Za-z0-9_-]+$/;

function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function stringsIn(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap(stringsIn);
  if (typeof value === 'object' && value !== null) return Object.values(value).flatMap(stringsIn);
  return [];
}

function decodeBase64Url(part: string): string {
  try {
    return atob(part.replaceAll('-', '+').replaceAll('_', '/'));
  } catch {
    return '';
  }
}

function isJwtNamingSomeone(text: string): boolean {
  const parts = text.split('.');
  if (parts.length !== 3 || !parts.every((part) => BASE64URL.test(part))) return false;
  const payload = parse(decodeBase64Url(parts[1]));
  return (
    typeof payload === 'object' && payload !== null && ('name' in payload || 'email' in payload)
  );
}

export function keysHoldingPersonalData(storage: Storage, person: Person): string[] {
  const keys: string[] = [];
  for (let index = 0; index < storage.length; index += 1) {
    const key = storage.key(index);
    const raw = key === null ? null : storage.getItem(key);
    if (key === null || raw === null) continue;
    const texts = [raw, ...stringsIn(parse(raw))];
    const holdsPersonalData = texts.some(
      (text) =>
        text.includes(person.name) || text.includes(person.email) || isJwtNamingSomeone(text),
    );
    if (holdsPersonalData) keys.push(key);
  }
  return keys;
}

import type { Page } from '@playwright/test';

export function keysHoldingPersonalData(
  page: Page,
  person: { name: string; email: string },
): Promise<string[]> {
  return page.evaluate(({ name, email }) => {
    const parse = (text: string): unknown => {
      try {
        return JSON.parse(text);
      } catch {
        return null;
      }
    };
    const stringsIn = (value: unknown): string[] => {
      if (typeof value === 'string') return [value];
      if (Array.isArray(value)) return value.flatMap(stringsIn);
      if (typeof value === 'object' && value !== null) {
        return Object.values(value).flatMap(stringsIn);
      }
      return [];
    };
    const decodeBase64Url = (part: string): string => {
      try {
        return atob(part.replaceAll('-', '+').replaceAll('_', '/'));
      } catch {
        return '';
      }
    };
    const isJwtNamingSomeone = (text: string): boolean => {
      const parts = text.split('.');
      if (parts.length !== 3 || !parts.every((part) => /^[A-Za-z0-9_-]+$/.test(part))) return false;
      const payload = parse(decodeBase64Url(parts[1]));
      return (
        typeof payload === 'object' && payload !== null && ('name' in payload || 'email' in payload)
      );
    };
    const keys: string[] = [];
    for (let index = 0; index < localStorage.length; index += 1) {
      const key = localStorage.key(index);
      const raw = key === null ? null : localStorage.getItem(key);
      if (key === null || raw === null) continue;
      const texts = [raw, ...stringsIn(parse(raw))];
      if (texts.some((t) => t.includes(name) || t.includes(email) || isJwtNamingSomeone(t))) {
        keys.push(key);
      }
    }
    return keys;
  }, person);
}

let counter = 0;

/** Unique id: random part from crypto when available, plus a counter for ordering in tests. */
export function newId(prefix: string): string {
  const rand =
    typeof globalThis.crypto?.randomUUID === 'function'
      ? globalThis.crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  return `${prefix}_${rand}${(++counter).toString(36)}`;
}

export const nowIso = () => new Date().toISOString();

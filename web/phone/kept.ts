/** What this device remembers by itself. */
export const kept = {
  get(key: string) { try { return localStorage.getItem(key); } catch { return null; } },
  set(key: string, value: string) { try { localStorage.setItem(key, value); } catch { /* private mode: it is just not remembered */ } },
};
export const buzz = (ms: number | number[]) => { navigator.vibrate?.(ms); };

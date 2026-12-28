import '@testing-library/jest-dom/vitest';
import { afterEach, vi } from 'vitest';
import { cleanup } from '@testing-library/react';

// Node 25+ has its own global localStorage, unusable unless Node starts with --localstorage-file, and it hides
// jsdom's. Give the tests a working in-memory one.
for (const name of ['localStorage', 'sessionStorage'] as const) {
  let works = false;
  try { works = typeof globalThis[name]?.clear === 'function'; } catch { /* a getter that throws */ }
  if (works) continue;
  const m = new Map<string, string>();
  const store: Storage = {
    getItem: (k) => (m.has(k) ? m.get(k)! : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: (k) => { m.delete(k); },
    clear: () => m.clear(),
    key: (i) => [...m.keys()][i] ?? null,
    get length() { return m.size; },
  };
  Object.defineProperty(globalThis, name, { configurable: true, value: store });
  Object.defineProperty(window, name, { configurable: true, value: store });
}

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.useRealTimers();
});

// Browser APIs jsdom does not provide.
class Observer { observe() {} unobserve() {} disconnect() {} takeRecords() { return []; } }
Object.assign(globalThis, { ResizeObserver: Observer, IntersectionObserver: Observer });
window.matchMedia ??= ((query: string) => ({
  matches: false, media: query, onchange: null,
  addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false,
})) as unknown as typeof window.matchMedia;
Object.defineProperty(navigator, 'mediaDevices', {
  configurable: true,
  value: { getUserMedia: () => Promise.resolve({ getTracks: () => [] }) },
});
window.HTMLElement.prototype.scrollIntoView ??= () => {};
// CodeMirror measures text ranges.
const emptyRect = { x: 0, y: 0, width: 0, height: 0, top: 0, left: 0, right: 0, bottom: 0, toJSON: () => ({}) };
Range.prototype.getClientRects ??= (() => Object.assign([], { item: () => null })) as unknown as Range['getClientRects'];
Range.prototype.getBoundingClientRect ??= (() => emptyRect) as unknown as Range['getBoundingClientRect'];

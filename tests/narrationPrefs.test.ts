import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  clampNarrationVolume,
  readNarrationMuted,
  readNarrationVolume,
  writeNarrationMuted,
  writeNarrationVolume,
} from '../src/app/narrationPrefs.ts';

class MemoryStorage {
  map = new Map<string, string>();
  getItem(k: string) {
    return this.map.has(k) ? (this.map.get(k) as string) : null;
  }
  setItem(k: string, v: string) {
    this.map.set(k, String(v));
  }
  removeItem(k: string) {
    this.map.delete(k);
  }
}

const GAME_A = '490e48fa-8c1b-42fc-a988-b320777cbe14';
const GAME_B = 'cfa17379-0000-4000-8000-000000000001';
const LEGACY = 'trivia.narration.muted';

let store: MemoryStorage;
beforeEach(() => {
  store = new MemoryStorage();
  (globalThis as { localStorage?: unknown }).localStorage = store;
});
afterEach(() => {
  delete (globalThis as { localStorage?: unknown }).localStorage;
});

describe('narration mute (per game)', () => {
  it('a new computer starts with narration on', () => {
    expect(readNarrationMuted(GAME_A)).toBe(false);
  });

  it('muting one game leaves the other games speaking', () => {
    writeNarrationMuted(GAME_A, true);
    expect(readNarrationMuted(GAME_A)).toBe(true);
    expect(readNarrationMuted(GAME_B)).toBe(false);
  });

  it('a game with no choice of its own inherits the old global mute', () => {
    store.setItem(LEGACY, '1');
    expect(readNarrationMuted(GAME_A)).toBe(true);
    expect(readNarrationMuted(GAME_B)).toBe(true);
  });

  it("a game's own choice beats the old global mute, both ways", () => {
    store.setItem(LEGACY, '1');
    writeNarrationMuted(GAME_A, false);
    expect(readNarrationMuted(GAME_A)).toBe(false);
    expect(readNarrationMuted(GAME_B)).toBe(true);

    store.setItem(LEGACY, '0');
    writeNarrationMuted(GAME_B, true);
    expect(readNarrationMuted(GAME_B)).toBe(true);
  });

  it('never writes the old global key', () => {
    writeNarrationMuted(GAME_A, true);
    writeNarrationMuted(GAME_B, false);
    expect(store.map.has(LEGACY)).toBe(false);
    expect([...store.map.keys()].sort()).toEqual(
      [`trivia.narration.muted.${GAME_A}`, `trivia.narration.muted.${GAME_B}`].sort(),
    );
  });
});

describe('narration volume (one per computer)', () => {
  it('defaults to full', () => {
    expect(readNarrationVolume()).toBe(1);
  });

  it('round-trips and stays between 0 and 1', () => {
    writeNarrationVolume(0.35);
    expect(readNarrationVolume()).toBe(0.35);
    writeNarrationVolume(7);
    expect(readNarrationVolume()).toBe(1);
    writeNarrationVolume(-2);
    expect(readNarrationVolume()).toBe(0);
  });

  it('a garbage stored value reads as full', () => {
    store.setItem('trivia.narration.volume', 'loud');
    expect(readNarrationVolume()).toBe(1);
    expect(clampNarrationVolume(Number.NaN)).toBe(1);
  });
});

describe('without storage', () => {
  it('reads the defaults and writes nothing, without throwing', () => {
    delete (globalThis as { localStorage?: unknown }).localStorage;
    expect(readNarrationMuted(GAME_A)).toBe(false);
    expect(readNarrationVolume()).toBe(1);
    expect(() => writeNarrationMuted(GAME_A, true)).not.toThrow();
    expect(() => writeNarrationVolume(0.5)).not.toThrow();
  });
});

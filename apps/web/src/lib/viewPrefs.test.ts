import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Note } from '@unkeep/core';
import { ViewPrefs, compareNotesBySort } from './viewPrefs.svelte';

function memoryStorage(initial: Record<string, string> = {}): Storage {
  const values = new Map(Object.entries(initial));
  return {
    get length() { return values.size; },
    clear: () => values.clear(),
    getItem: key => values.get(key) ?? null,
    key: index => [...values.keys()][index] ?? null,
    removeItem: key => { values.delete(key); },
    setItem: (key, value) => { values.set(key, String(value)); },
  };
}

function note(overrides: Partial<Note> = {}): Note {
  return {
    id: 'note',
    content: '',
    createdAt: 1,
    updatedAt: 1,
    pinned: false,
    archived: false,
    ...overrides,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('ViewPrefs', () => {
  it('defaults to a grid sorted by newest modified note', () => {
    vi.stubGlobal('window', {});
    vi.stubGlobal('localStorage', memoryStorage());

    const prefs = new ViewPrefs();

    expect(prefs.layout).toBe('grid');
    expect(prefs.sortBy).toBe('modified');
    expect(prefs.sortAsc).toBe(false);
  });

  it('loads smart values and ignores invalid stored values', () => {
    vi.stubGlobal('window', {});
    vi.stubGlobal('localStorage', memoryStorage({
      'unkeep-view-layout': 'list',
      'unkeep-view-sort': 'title',
      'unkeep-view-sort-asc': 'true',
    }));

    const prefs = new ViewPrefs();
    expect(prefs.layout).toBe('list');
    expect(prefs.sortBy).toBe('title');
    expect(prefs.sortAsc).toBe(true);

    vi.stubGlobal('localStorage', memoryStorage({
      'unkeep-view-layout': 'masonry',
      'unkeep-view-sort': 'size',
      'unkeep-view-sort-asc': 'yes',
    }));
    const fallback = new ViewPrefs();
    expect(fallback.layout).toBe('grid');
    expect(fallback.sortBy).toBe('modified');
    expect(fallback.sortAsc).toBe(false);
  });

  it('persists layout, sort field, and sort direction changes', () => {
    const storage = memoryStorage();
    vi.stubGlobal('window', {});
    vi.stubGlobal('localStorage', storage);

    const prefs = new ViewPrefs();
    prefs.setLayout('list');
    prefs.setSortBy('created');
    prefs.toggleSortDirection();

    expect(storage.getItem('unkeep-view-layout')).toBe('list');
    expect(storage.getItem('unkeep-view-sort')).toBe('created');
    expect(storage.getItem('unkeep-view-sort-asc')).toBe('true');

    prefs.toggleSortDirection();
    expect(storage.getItem('unkeep-view-sort-asc')).toBe('false');
  });
});

describe('compareNotesBySort', () => {
  const older = note({ id: 'older', content: 'Zebra', createdAt: 10, updatedAt: 40 });
  const newer = note({ id: 'newer', title: '  apple ', content: 'ignored', createdAt: 20, updatedAt: 30 });

  it('sorts by modified time in either direction', () => {
    expect(compareNotesBySort(older, newer, { sortBy: 'modified', sortAsc: false })).toBeLessThan(0);
    expect(compareNotesBySort(older, newer, { sortBy: 'modified', sortAsc: true })).toBeGreaterThan(0);
  });

  it('sorts by creation time in either direction', () => {
    expect(compareNotesBySort(older, newer, { sortBy: 'created', sortAsc: false })).toBeGreaterThan(0);
    expect(compareNotesBySort(older, newer, { sortBy: 'created', sortAsc: true })).toBeLessThan(0);
  });

  it('sorts alphabetically by title, falling back to content, case-insensitively', () => {
    expect(compareNotesBySort(older, newer, { sortBy: 'title', sortAsc: true })).toBeGreaterThan(0);
    expect(compareNotesBySort(older, newer, { sortBy: 'title', sortAsc: false })).toBeLessThan(0);
  });
});

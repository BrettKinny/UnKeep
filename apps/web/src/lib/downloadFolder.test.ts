import type { Note } from '@unkeep/core';
import { describe, expect, it, vi } from 'vitest';
import {
  ensureDirectoryWritePermission,
  numberedFilename,
  writeUniqueFileToDirectory,
  type DownloadDirectoryHandle,
  type DownloadFileHandle,
  type DownloadWritableStream,
} from './downloadFolderCore';
import { DownloadFolderStore } from './downloadFolder.svelte';

function errorWithName(name: string): Error {
  return Object.assign(new Error(name), { name });
}

function makeNote(overrides: Partial<Note> = {}): Note {
  return {
    id: 'note-1',
    title: 'Packing list',
    content: 'Before Friday',
    createdAt: 1,
    updatedAt: 2,
    pinned: false,
    archived: false,
    ...overrides,
  };
}

type FakeDirectoryConfig = {
  name?: string;
  files?: Record<string, string>;
  directories?: string[];
  queryPermission?: (descriptor?: { mode?: 'read' | 'readwrite' }) => Promise<PermissionState>;
  requestPermission?: (descriptor?: { mode?: 'read' | 'readwrite' }) => Promise<PermissionState>;
  probeError?: unknown;
  createError?: unknown;
  writeError?: unknown;
  abort?: () => Promise<void>;
};

function fakeDirectory(config: FakeDirectoryConfig = {}) {
  const files = new Map<string, string>(Object.entries(config.files ?? {}));
  const directories = new Set(config.directories ?? []);
  const writes: { name: string; content: string }[] = [];
  const abort = vi.fn(config.abort ?? (async () => {}));
  const close = vi.fn();

  function fileHandle(name: string): DownloadFileHandle {
    return {
      kind: 'file',
      name,
      async createWritable(): Promise<DownloadWritableStream> {
        return {
          async write(data) {
            if (config.writeError) throw config.writeError;
            writes.push({ name, content: String(data) });
          },
          async close() {
            close(name);
            if (config.writeError) throw config.writeError;
            const last = writes.filter(item => item.name === name).at(-1);
            files.set(name, last?.content ?? '');
          },
          abort,
        };
      },
    };
  }

  const dir: DownloadDirectoryHandle = {
    kind: 'directory',
    name: config.name ?? 'Downloads',
    ...(config.queryPermission ? { queryPermission: config.queryPermission } : {}),
    ...(config.requestPermission ? { requestPermission: config.requestPermission } : {}),
    async getFileHandle(name, options) {
      if (directories.has(name)) throw errorWithName('TypeMismatchError');
      if (options?.create === false && config.probeError) throw config.probeError;
      if (options?.create === true && config.createError) throw config.createError;
      if (files.has(name)) return fileHandle(name);
      if (options?.create === true) return fileHandle(name);
      throw errorWithName('NotFoundError');
    },
  };

  return { dir, files, writes, abort, close };
}

describe('numberedFilename', () => {
  it('returns the original name for the first copy', () => {
    expect(numberedFilename('Packing list.md', 1)).toBe('Packing list.md');
    expect(numberedFilename('Packing list.md', 0)).toBe('Packing list.md');
  });

  it('inserts the copy number before the final extension', () => {
    expect(numberedFilename('Packing list.md', 2)).toBe('Packing list (2).md');
    expect(numberedFilename('v1.2.md', 2)).toBe('v1.2 (2).md');
    expect(numberedFilename('Packing list.md', 10)).toBe('Packing list (10).md');
  });

  it('appends the copy number when there is no usable extension', () => {
    expect(numberedFilename('README', 2)).toBe('README (2)');
    expect(numberedFilename('.env', 2)).toBe('.env (2)');
  });

  it('accepts safe filenames containing consecutive dots such as ellipses', () => {
    expect(numberedFilename('Wait... what.md', 1)).toBe('Wait... what.md');
    expect(numberedFilename('Wait... what.md', 2)).toBe('Wait... what (2).md');
    expect(numberedFilename('-..-CON--draft--.md', 2)).toBe('-..-CON--draft-- (2).md');
  });

  it('rejects unsafe filename segments', () => {
    const invalid = [
      '',
      '.',
      '..',
      '../a.md',
      'a/b.md',
      'a\\b.md',
      'a\u0000b.md',
    ];
    for (const filename of invalid) {
      expect(() => numberedFilename(filename, 1)).toThrow();
      expect(() => numberedFilename(filename, 2)).toThrow();
    }
  });
});

describe('writeUniqueFileToDirectory', () => {
  it('writes a fresh file without renaming it', async () => {
    const { dir, files, close } = fakeDirectory();

    const saved = await writeUniqueFileToDirectory(dir, 'Packing list.md', '# Packing list');

    expect(saved).toBe('Packing list.md');
    expect(files.get('Packing list.md')).toBe('# Packing list');
    expect(close).toHaveBeenCalledWith('Packing list.md');
  });

  it('increments the copy number past existing files', async () => {
    const { dir, files } = fakeDirectory({
      files: {
        'Packing list.md': 'existing 1',
        'Packing list (2).md': 'existing 2',
      },
    });

    const saved = await writeUniqueFileToDirectory(dir, 'Packing list.md', 'fresh');

    expect(saved).toBe('Packing list (3).md');
    expect(files.get('Packing list.md')).toBe('existing 1');
    expect(files.get('Packing list (2).md')).toBe('existing 2');
    expect(files.get('Packing list (3).md')).toBe('fresh');
  });

  it('skips a TypeMismatchError caused by a same-named subdirectory', async () => {
    const { dir, files } = fakeDirectory({ directories: ['Packing list.md'] });

    const saved = await writeUniqueFileToDirectory(dir, 'Packing list.md', 'fresh');

    expect(saved).toBe('Packing list (2).md');
    expect(files.get('Packing list (2).md')).toBe('fresh');
  });

  it('rethrows non-NotFound probe errors without creating a file', async () => {
    const failure = errorWithName('SecurityError');
    const { dir, files } = fakeDirectory({ probeError: failure });

    await expect(writeUniqueFileToDirectory(dir, 'Packing list.md', 'fresh'))
      .rejects.toBe(failure);
    expect(files.size).toBe(0);
  });

  it('aborts the writable when writing fails', async () => {
    const failure = new Error('disk full');
    const abortImpl = vi.fn(async () => {});
    const { dir, files, abort } = fakeDirectory({
      writeError: failure,
      abort: abortImpl,
    });

    await expect(writeUniqueFileToDirectory(dir, 'Packing list.md', 'fresh'))
      .rejects.toBe(failure);
    expect(abort).toHaveBeenCalledOnce();
    expect(files.has('Packing list.md')).toBe(false);
  });

  it('throws cleanly when every candidate is taken', async () => {
    const { dir } = fakeDirectory({
      files: {
        'Packing list.md': '1',
        'Packing list (2).md': '2',
        'Packing list (3).md': '3',
      },
    });

    await expect(writeUniqueFileToDirectory(dir, 'Packing list.md', 'fresh', 3))
      .rejects.toThrow('Could not find an available filename in the download folder');
  });
});

describe('ensureDirectoryWritePermission', () => {
  it('skips prompting when write permission is already granted', async () => {
    const queryPermission = vi.fn(async () => 'granted' as const);
    const requestPermission = vi.fn(async () => 'granted' as const);
    const { dir } = fakeDirectory({ queryPermission, requestPermission });

    expect(await ensureDirectoryWritePermission(dir)).toBe(true);
    expect(queryPermission).toHaveBeenCalledWith({ mode: 'readwrite' });
    expect(requestPermission).not.toHaveBeenCalled();
  });

  it('requests permission when prompted and accepts a grant', async () => {
    const queryPermission = vi.fn(async () => 'prompt' as const);
    const requestPermission = vi.fn(async () => 'granted' as const);
    const { dir } = fakeDirectory({ queryPermission, requestPermission });

    expect(await ensureDirectoryWritePermission(dir)).toBe(true);
    expect(requestPermission).toHaveBeenCalledWith({ mode: 'readwrite' });
  });

  it('returns false when the permission request is denied', async () => {
    const queryPermission = vi.fn(async () => 'prompt' as const);
    const requestPermission = vi.fn(async () => 'denied' as const);
    const { dir } = fakeDirectory({ queryPermission, requestPermission });

    expect(await ensureDirectoryWritePermission(dir)).toBe(false);
  });

  it('returns true when the handle exposes no permission methods', async () => {
    const { dir } = fakeDirectory();

    expect(await ensureDirectoryWritePermission(dir)).toBe(true);
  });
});

describe('DownloadFolderStore', () => {
  it('falls back to the browser download when folder selection is unsupported', async () => {
    const picker = vi.fn(async () => fakeDirectory().dir);
    const load = vi.fn(async () => null);
    const save = vi.fn(async () => {});
    const clear = vi.fn(async () => {});
    const browserDownload = vi.fn(async () => {});
    const store = new DownloadFolderStore(picker, load, save, clear, browserDownload, false);
    const note = makeNote();

    expect(store.supported).toBe(false);
    const result = await store.saveNoteMarkdown(note);

    expect(result).toEqual({ destination: 'browser', filename: 'Packing list.md' });
    expect(browserDownload).toHaveBeenCalledWith(note);
    expect(picker).not.toHaveBeenCalled();
    expect(load).not.toHaveBeenCalled();
  });

  it('falls back to the browser download when no folder is configured', async () => {
    const picker = vi.fn(async () => fakeDirectory().dir);
    const load = vi.fn(async () => null);
    const save = vi.fn(async () => {});
    const clear = vi.fn(async () => {});
    const browserDownload = vi.fn(async () => {});
    const store = new DownloadFolderStore(picker, load, save, clear, browserDownload, true);
    const note = makeNote();

    const result = await store.saveNoteMarkdown(note);

    expect(result).toEqual({ destination: 'browser', filename: 'Packing list.md' });
    expect(store.folderName).toBeNull();
    expect(browserDownload).toHaveBeenCalledWith(note);
  });

  it('persists a picked folder and ignores picker cancellation', async () => {
    const abort = errorWithName('AbortError');
    const { dir } = fakeDirectory({ name: 'Notes' });
    const picker = vi.fn()
      .mockRejectedValueOnce(abort)
      .mockResolvedValueOnce(dir);
    const load = vi.fn(async () => null);
    const save = vi.fn(async () => {});
    const clear = vi.fn(async () => {});
    const browserDownload = vi.fn(async () => {});
    const store = new DownloadFolderStore(picker, load, save, clear, browserDownload, true);

    await expect(store.pickFolder()).resolves.toBeNull();
    expect(save).not.toHaveBeenCalled();
    expect(store.folderName).toBeNull();

    await expect(store.pickFolder()).resolves.toBe('Notes');
    expect(picker).toHaveBeenLastCalledWith({
      id: 'unkeep-downloads',
      mode: 'readwrite',
      startIn: 'downloads',
    });
    expect(save).toHaveBeenCalledWith(dir);
    expect(store.folderName).toBe('Notes');
  });

  it('hydrates a persisted folder handle and saves numbered copies into it', async () => {
    const { dir, files } = fakeDirectory({
      name: 'Downloads',
      files: { 'Packing list.md': 'older copy' },
      queryPermission: vi.fn(async () => 'granted' as const),
    });
    const picker = vi.fn(async () => dir);
    const load = vi.fn(async () => dir);
    const save = vi.fn(async () => {});
    const clear = vi.fn(async () => {});
    const browserDownload = vi.fn(async () => {});
    const store = new DownloadFolderStore(picker, load, save, clear, browserDownload, true);
    const note = makeNote();

    const result = await store.saveNoteMarkdown(note);

    expect(result).toEqual({
      destination: 'folder',
      filename: 'Packing list (2).md',
      folderName: 'Downloads',
    });
    expect(store.folderName).toBe('Downloads');
    expect(files.get('Packing list (2).md')).toContain('# Packing list');
    expect(files.get('Packing list (2).md')).toContain('Before Friday');
    expect(browserDownload).not.toHaveBeenCalled();
  });

  it('falls back without clearing the configured folder when permission is denied', async () => {
    const queryPermission = vi.fn(async () => 'prompt' as const);
    const requestPermission = vi.fn(async () => 'denied' as const);
    const { dir, files } = fakeDirectory({
      name: 'Locked',
      queryPermission,
      requestPermission,
    });
    const picker = vi.fn(async () => dir);
    const load = vi.fn(async () => null);
    const save = vi.fn(async () => {});
    const clear = vi.fn(async () => {});
    const browserDownload = vi.fn(async () => {});
    const store = new DownloadFolderStore(picker, load, save, clear, browserDownload, true);
    await store.pickFolder();

    const note = makeNote();
    const result = await store.saveNoteMarkdown(note);

    expect(result).toEqual({
      destination: 'browser',
      filename: 'Packing list.md',
      folderName: 'Locked',
      fallbackReason: 'permission-denied',
    });
    expect(browserDownload).toHaveBeenCalledWith(note);
    expect(store.folderName).toBe('Locked');
    expect(clear).not.toHaveBeenCalled();
    expect(files.size).toBe(0);
  });

  it('clears a stale folder and falls back when the directory is unavailable', async () => {
    const missing = errorWithName('NotFoundError');
    const { dir } = fakeDirectory({
      name: 'Removed drive',
      queryPermission: vi.fn(async () => 'granted' as const),
      createError: missing,
    });
    const picker = vi.fn(async () => dir);
    const load = vi.fn(async () => null);
    const save = vi.fn(async () => {});
    const clear = vi.fn(async () => {});
    const browserDownload = vi.fn(async () => {});
    const store = new DownloadFolderStore(picker, load, save, clear, browserDownload, true);
    await store.pickFolder();

    const note = makeNote();
    const result = await store.saveNoteMarkdown(note);

    expect(result).toEqual({
      destination: 'browser',
      filename: 'Packing list.md',
      fallbackReason: 'folder-unavailable',
    });
    expect(clear).toHaveBeenCalledOnce();
    expect(store.folderName).toBeNull();
    expect(browserDownload).toHaveBeenCalledWith(note);
  });

  it('resets folder state and persisted storage via clearFolder', async () => {
    const { dir } = fakeDirectory({ name: 'Notes' });
    const picker = vi.fn(async () => dir);
    const load = vi.fn(async () => null);
    const save = vi.fn(async () => {});
    const clear = vi.fn(async () => {});
    const browserDownload = vi.fn(async () => {});
    const store = new DownloadFolderStore(picker, load, save, clear, browserDownload, true);
    await store.pickFolder();
    expect(store.folderName).toBe('Notes');

    await store.clearFolder();

    expect(store.folderName).toBeNull();
    expect(clear).toHaveBeenCalledOnce();
    const result = await store.saveNoteMarkdown(makeNote());
    expect(result.destination).toBe('browser');
    expect(browserDownload).toHaveBeenCalledOnce();
  });

  it('does not let an in-flight hydration restore a folder after clearFolder', async () => {
    const { dir } = fakeDirectory({ name: 'Stale' });
    let resolveLoad!: (value: DownloadDirectoryHandle | null) => void;
    const load = vi.fn(() => new Promise<DownloadDirectoryHandle | null>(resolve => {
      resolveLoad = resolve;
    }));
    const picker = vi.fn(async () => dir);
    const save = vi.fn(async () => {});
    const clear = vi.fn(async () => {});
    const browserDownload = vi.fn(async () => {});

    const store = new DownloadFolderStore(picker, load, save, clear, browserDownload, true);
    await store.clearFolder();
    resolveLoad(dir);

    const result = await store.saveNoteMarkdown(makeNote());
    expect(store.folderName).toBeNull();
    expect(result.destination).toBe('browser');
    expect(browserDownload).toHaveBeenCalledOnce();
  });
});

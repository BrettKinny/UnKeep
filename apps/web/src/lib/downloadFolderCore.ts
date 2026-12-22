export interface DownloadWritableStream {
  write(data: string | Blob | BufferSource): Promise<void>;
  close(): Promise<void>;
  abort?(reason?: unknown): Promise<void>;
}

export interface DownloadFileHandle {
  readonly kind: 'file';
  readonly name: string;
  createWritable(): Promise<DownloadWritableStream>;
}

export interface DownloadDirectoryHandle {
  readonly kind: 'directory';
  readonly name: string;
  queryPermission?(descriptor?: { mode?: 'read' | 'readwrite' }): Promise<PermissionState>;
  requestPermission?(descriptor?: { mode?: 'read' | 'readwrite' }): Promise<PermissionState>;
  getFileHandle(name: string, options?: { create?: boolean }): Promise<DownloadFileHandle>;
}

const DB_NAME = 'unkeep-download-folder';
const DB_VERSION = 1;
const HANDLE_STORE = 'handles';
const HANDLE_KEY = 'default';

export function isDirectoryPickerSupported(win?: unknown): boolean {
  const candidate = (win === undefined
    ? (typeof window !== 'undefined' ? window : undefined)
    : win) as { showDirectoryPicker?: unknown } | undefined;
  return typeof candidate?.showDirectoryPicker === 'function';
}

function resolveIndexedDb(idb?: IDBFactory): IDBFactory | null {
  if (idb) return idb;
  if (typeof indexedDB === 'undefined') return null;
  return indexedDB;
}

function openDownloadFolderDb(idb: IDBFactory): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = idb.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(HANDLE_STORE)) {
        db.createObjectStore(HANDLE_STORE);
      }
    };
    request.onerror = () => reject(request.error ?? new Error('Could not open download folder storage'));
    request.onsuccess = () => resolve(request.result);
  });
}

function isStoredDirectoryHandle(value: unknown): value is DownloadDirectoryHandle {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<DownloadDirectoryHandle>;
  return candidate.kind === 'directory'
    && typeof candidate.name === 'string'
    && typeof candidate.getFileHandle === 'function';
}

export async function loadStoredDirectoryHandle(idb?: IDBFactory): Promise<DownloadDirectoryHandle | null> {
  const factory = resolveIndexedDb(idb);
  if (!factory) return null;
  let db: IDBDatabase | null = null;
  try {
    db = await openDownloadFolderDb(factory);
    const handle = await new Promise<unknown>((resolve, reject) => {
      const tx = db!.transaction(HANDLE_STORE, 'readonly');
      const request = tx.objectStore(HANDLE_STORE).get(HANDLE_KEY);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error('Download folder read aborted'));
    });
    return isStoredDirectoryHandle(handle) ? handle : null;
  } catch {
    return null;
  } finally {
    db?.close();
  }
}

export async function saveStoredDirectoryHandle(
  handle: DownloadDirectoryHandle,
  idb?: IDBFactory,
): Promise<void> {
  const factory = resolveIndexedDb(idb);
  if (!factory) return;
  let db: IDBDatabase | null = null;
  try {
    db = await openDownloadFolderDb(factory);
    await new Promise<void>((resolve, reject) => {
      const tx = db!.transaction(HANDLE_STORE, 'readwrite');
      tx.objectStore(HANDLE_STORE).put(handle, HANDLE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error('Download folder write aborted'));
    });
  } catch {
    // Persistence is optional: the selected folder still works for this session.
  } finally {
    db?.close();
  }
}

export async function clearStoredDirectoryHandle(idb?: IDBFactory): Promise<void> {
  const factory = resolveIndexedDb(idb);
  if (!factory) return;
  let db: IDBDatabase | null = null;
  try {
    db = await openDownloadFolderDb(factory);
    await new Promise<void>((resolve, reject) => {
      const tx = db!.transaction(HANDLE_STORE, 'readwrite');
      tx.objectStore(HANDLE_STORE).delete(HANDLE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error('Download folder clear aborted'));
    });
  } catch {
    // A missing or unavailable database has nothing left to clear.
  } finally {
    db?.close();
  }
}

function assertSafeFilenameSegment(filename: string): void {
  if (
    !filename
    || filename === '.'
    || filename === '..'
    || filename.includes('/')
    || filename.includes('\\')
    || filename.includes('\u0000')
  ) {
    throw new Error('Invalid download filename');
  }
}

export function numberedFilename(filename: string, copyNumber: number): string {
  assertSafeFilenameSegment(filename);
  if (copyNumber <= 1) return filename;
  const suffix = ` (${copyNumber})`;
  const dotIndex = filename.lastIndexOf('.');
  if (dotIndex > 0) {
    return `${filename.slice(0, dotIndex)}${suffix}${filename.slice(dotIndex)}`;
  }
  return `${filename}${suffix}`;
}

export async function ensureDirectoryWritePermission(dir: DownloadDirectoryHandle): Promise<boolean> {
  if (typeof dir.queryPermission === 'function') {
    const current = await dir.queryPermission({ mode: 'readwrite' });
    if (current === 'granted') return true;
    if (typeof dir.requestPermission !== 'function') return false;
  }
  if (typeof dir.requestPermission === 'function') {
    return (await dir.requestPermission({ mode: 'readwrite' })) === 'granted';
  }
  return true;
}

export async function writeUniqueFileToDirectory(
  dir: DownloadDirectoryHandle,
  filename: string,
  content: string,
  maxAttempts = 1000,
): Promise<string> {
  assertSafeFilenameSegment(filename);
  let chosenName: string | null = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const candidate = attempt === 1 ? filename : numberedFilename(filename, attempt);
    try {
      await dir.getFileHandle(candidate, { create: false });
      continue;
    } catch (error) {
      const name = (error as { name?: unknown } | null)?.name;
      if (name === 'TypeMismatchError') continue;
      if (name === 'NotFoundError') {
        chosenName = candidate;
        break;
      }
      throw error;
    }
  }
  if (chosenName === null) {
    throw new Error('Could not find an available filename in the download folder');
  }
  const fileHandle = await dir.getFileHandle(chosenName, { create: true });
  const writable = await fileHandle.createWritable();
  try {
    await writable.write(content);
    await writable.close();
  } catch (error) {
    await writable.abort?.().catch(() => {});
    throw error;
  }
  return chosenName;
}

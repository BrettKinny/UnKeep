import type { Note } from '@unkeep/core';
import {
  clearStoredDirectoryHandle,
  ensureDirectoryWritePermission,
  isDirectoryPickerSupported,
  loadStoredDirectoryHandle,
  saveStoredDirectoryHandle,
  writeUniqueFileToDirectory,
  type DownloadDirectoryHandle,
} from './downloadFolderCore';
import { downloadNoteMarkdown, noteShareFilename, noteToShareMarkdown } from './noteShare';

export interface SaveNoteMarkdownResult {
  destination: 'folder' | 'browser';
  filename: string;
  folderName?: string;
  fallbackReason?: 'permission-denied' | 'folder-unavailable';
}

export interface DownloadFolderPickerOptions {
  id: string;
  mode: 'readwrite';
  startIn: 'downloads';
}

export type DownloadFolderPicker = (
  options: DownloadFolderPickerOptions,
) => Promise<DownloadDirectoryHandle>;

type LoadHandle = () => Promise<DownloadDirectoryHandle | null>;
type SaveHandle = (handle: DownloadDirectoryHandle) => Promise<void>;
type ClearHandle = () => Promise<void>;
type BrowserDownload = (note: Note) => void | Promise<void>;

function showDirectoryPickerWithWindow(
  options: DownloadFolderPickerOptions,
): Promise<DownloadDirectoryHandle> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Directory picker is unavailable'));
  }
  const picker = (window as unknown as {
    showDirectoryPicker?: (options?: DownloadFolderPickerOptions) => Promise<DownloadDirectoryHandle>;
  }).showDirectoryPicker;
  if (typeof picker !== 'function') {
    return Promise.reject(new Error('Directory picker is unavailable'));
  }
  return picker.call(window, options);
}

export class DownloadFolderStore {
  supported = $state(false);
  folderName = $state<string | null>(null);

  private handle: DownloadDirectoryHandle | null = null;
  private loadPromise: Promise<void> | null = null;
  private generation = 0;

  constructor(
    private readonly picker: DownloadFolderPicker = showDirectoryPickerWithWindow,
    private readonly loadHandle: LoadHandle = loadStoredDirectoryHandle,
    private readonly saveHandle: SaveHandle = saveStoredDirectoryHandle,
    private readonly clearHandle: ClearHandle = clearStoredDirectoryHandle,
    private readonly browserDownload: BrowserDownload = downloadNoteMarkdown,
    supported: boolean = isDirectoryPickerSupported(),
  ) {
    this.supported = supported;
    if (this.supported) {
      this.loadPromise = this.hydrate();
    }
  }

  private async hydrate(): Promise<void> {
    const gen = this.generation;
    try {
      const handle = await this.loadHandle();
      if (handle && this.generation === gen && !this.handle) {
        this.handle = handle;
        this.folderName = handle.name;
      }
    } catch {
      // An unreadable stored handle should not block browser downloads.
    }
  }

  async pickFolder(): Promise<string | null> {
    if (!this.supported) return null;
    let handle: DownloadDirectoryHandle;
    try {
      handle = await this.picker({
        id: 'unkeep-downloads',
        mode: 'readwrite',
        startIn: 'downloads',
      });
    } catch (error) {
      if ((error as { name?: unknown } | null)?.name === 'AbortError') return null;
      throw error;
    }
    const gen = ++this.generation;
    this.handle = handle;
    this.folderName = handle.name;
    await this.saveHandle(handle);
    if (this.generation !== gen) return null;
    return handle.name;
  }

  async clearFolder(): Promise<void> {
    this.generation += 1;
    this.handle = null;
    this.folderName = null;
    await this.clearHandle();
  }

  async saveNoteMarkdown(note: Note): Promise<SaveNoteMarkdownResult> {
    const filename = noteShareFilename(note);
    const markdown = noteToShareMarkdown(note);
    if (!this.handle && this.loadPromise) {
      await this.loadPromise;
    }
    if (!this.supported || !this.handle) {
      await this.browserDownload(note);
      return { destination: 'browser', filename };
    }
    const granted = await ensureDirectoryWritePermission(this.handle);
    if (!granted) {
      await this.browserDownload(note);
      return {
        destination: 'browser',
        filename,
        folderName: this.handle.name,
        fallbackReason: 'permission-denied',
      };
    }
    try {
      const savedName = await writeUniqueFileToDirectory(this.handle, filename, markdown);
      return { destination: 'folder', filename: savedName, folderName: this.handle.name };
    } catch (error) {
      const name = (error as { name?: unknown } | null)?.name;
      if (name === 'NotFoundError') {
        await this.clearFolder();
        await this.browserDownload(note);
        return { destination: 'browser', filename, fallbackReason: 'folder-unavailable' };
      }
      if (name === 'NotAllowedError') {
        await this.browserDownload(note);
        return {
          destination: 'browser',
          filename,
          folderName: this.handle.name,
          fallbackReason: 'permission-denied',
        };
      }
      throw error;
    }
  }
}

export const downloadFolder = new DownloadFolderStore();

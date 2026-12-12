import {
  MAX_ATTACHMENT_MIME_TYPE_LENGTH,
  MAX_ATTACHMENT_NAME_LENGTH,
} from '@unkeep/core';
import { isImageAttachment } from './attachments';

/** Minimal subset of `DataTransferItem` read from a `ClipboardEvent`. */
export interface ClipboardItemLike {
  kind: string;
  type: string;
  getAsFile(): File | null;
}

/** Minimal subset of `DataTransfer` read from a `ClipboardEvent`. */
export interface ClipboardDataLike {
  items?: ArrayLike<ClipboardItemLike> | null;
  files?: ArrayLike<File> | null;
  getData?(format: string): string;
}

export interface ExtractPastedImagesOptions {
  /**
   * True when the paste target is a text field (`<input>`, `<textarea>`, or
   * contenteditable). When a clipboard carries both plain text and an image
   * preview (for example, spreadsheet cells), text inputs keep the text paste
   * unless the plain text is empty or only names the pasted file itself.
   */
  targetIsTextInput?: boolean;
  /** Clock hook for deterministic timestamped fallback filenames in tests. */
  now?: Date;
}

const IMAGE_EXTENSIONS: Readonly<Record<string, string>> = {
  'image/apng': 'apng',
  'image/avif': 'avif',
  'image/bmp': 'bmp',
  'image/gif': 'gif',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/x-icon': 'ico',
};

const GENERIC_CLIPBOARD_IMAGE_NAMES = new Set([
  'blob',
  'image',
  'image.apng',
  'image.avif',
  'image.bmp',
  'image.gif',
  'image.ico',
  'image.jpeg',
  'image.jpg',
  'image.png',
  'image.webp',
]);

// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u001f\u007f]+/g;

function normalizedMimeType(mimeType: string): string {
  return mimeType.split(';', 1)[0].trim().toLowerCase();
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function formatClipboardTimestamp(now: Date): string {
  return [
    now.getFullYear(),
    pad2(now.getMonth() + 1),
    pad2(now.getDate()),
    '-',
    pad2(now.getHours()),
    pad2(now.getMinutes()),
    pad2(now.getSeconds()),
  ].join('');
}

function clampAttachmentName(name: string): string {
  if (name.length <= MAX_ATTACHMENT_NAME_LENGTH) return name;
  const dot = name.lastIndexOf('.');
  if (dot > 0 && name.length - dot <= 16) {
    const ext = name.slice(dot);
    return `${name.slice(0, MAX_ATTACHMENT_NAME_LENGTH - ext.length)}${ext}`;
  }
  return name.slice(0, MAX_ATTACHMENT_NAME_LENGTH);
}

/**
 * Strip directory prefixes and control characters from an untrusted filename,
 * returning an empty string when nothing usable remains.
 */
export function sanitizeAttachmentName(rawName: string): string {
  const leaf = rawName.split(/[\\/]/).pop() ?? '';
  return leaf.replace(CONTROL_CHARS, '').trim();
}

/**
 * Normalize untrusted attachment metadata (from file inputs or the clipboard)
 * so every stored attachment satisfies the `@unkeep/core` schema boundary.
 */
export function normalizeAttachmentMetadata(
  file: Pick<File, 'name' | 'type'>,
  options: { now?: Date; fallbackBaseName?: string } = {},
): { name: string; mimeType: string } {
  const rawMime = normalizedMimeType(file.type || '');
  const mimeType = rawMime && rawMime.length <= MAX_ATTACHMENT_MIME_TYPE_LENGTH
    ? rawMime
    : 'application/octet-stream';
  const cleaned = sanitizeAttachmentName(file.name || '');
  if (cleaned) {
    return { name: clampAttachmentName(cleaned), mimeType };
  }
  const extension = IMAGE_EXTENSIONS[mimeType];
  const base = options.fallbackBaseName ?? (
    extension ? `pasted-image-${formatClipboardTimestamp(options.now ?? new Date())}` : 'attachment'
  );
  const name = extension ? `${base}.${extension}` : base;
  return { name: clampAttachmentName(name), mimeType };
}

function buildPastedImageFile(file: File, index: number, total: number, now: Date): File {
  const mimeType = normalizedMimeType(file.type);
  const extension = IMAGE_EXTENSIONS[mimeType] ?? 'png';
  const cleaned = sanitizeAttachmentName(file.name || '');
  const isGeneric = !cleaned || GENERIC_CLIPBOARD_IMAGE_NAMES.has(cleaned.toLowerCase());
  const baseName = isGeneric
    ? `pasted-image-${formatClipboardTimestamp(now)}${total > 1 ? `-${index + 1}` : ''}.${extension}`
    : cleaned;
  const finalName = clampAttachmentName(baseName);
  if (finalName === file.name && mimeType === file.type) return file;
  return new File([file], finalName, {
    type: mimeType,
    lastModified: file.lastModified || now.getTime(),
  });
}

function plainTextMatchesFileReference(plainText: string, files: readonly File[]): boolean {
  const lines = plainText.trim().split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  if (!lines.length || lines.length !== files.length) return false;
  return lines.every((line, index) => {
    const name = sanitizeAttachmentName(files[index]?.name ?? '');
    if (!name) return false;
    return line === name
      || line.endsWith(`/${name}`)
      || line.endsWith(`\\${name}`);
  });
}

/**
 * Extract safe raster image files from a clipboard paste payload.
 *
 * Reads `clipboardData.items` first and falls back to `clipboardData.files`
 * only when `items` contains no file entries, avoiding duplicate reads across
 * browsers that expose the same image through both collections.
 */
export function extractPastedImages(
  clipboardData: ClipboardDataLike | null | undefined,
  options: ExtractPastedImagesOptions = {},
): File[] {
  if (!clipboardData) return [];

  const rawFiles: File[] = [];
  const items = clipboardData.items;
  let sawFileItem = false;
  if (items) {
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i];
      if (!item || item.kind !== 'file') continue;
      sawFileItem = true;
      const file = item.getAsFile();
      if (!file) continue;
      const mimeType = normalizedMimeType(file.type || item.type || '');
      if (!isImageAttachment({ mimeType })) continue;
      rawFiles.push(
        file.type === mimeType
          ? file
          : new File([file], file.name, { type: mimeType, lastModified: file.lastModified }),
      );
    }
  }

  if (!sawFileItem && clipboardData.files) {
    for (let i = 0; i < clipboardData.files.length; i += 1) {
      const file = clipboardData.files[i];
      if (!file) continue;
      const mimeType = normalizedMimeType(file.type || '');
      if (!isImageAttachment({ mimeType })) continue;
      rawFiles.push(file);
    }
  }

  if (!rawFiles.length) return [];

  if (options.targetIsTextInput) {
    const plainText = clipboardData.getData?.('text/plain') ?? '';
    if (plainText.trim() && !plainTextMatchesFileReference(plainText, rawFiles)) {
      return [];
    }
  }

  const now = options.now ?? new Date();
  return rawFiles.map((file, index) => buildPastedImageFile(file, index, rawFiles.length, now));
}

import { describe, expect, it } from 'vitest';
import {
  MAX_ATTACHMENT_MIME_TYPE_LENGTH,
  MAX_ATTACHMENT_NAME_LENGTH,
} from '@unkeep/core';
import {
  extractPastedImages,
  normalizeAttachmentMetadata,
  sanitizeAttachmentName,
} from './clipboardPaste';

const FIXED_NOW = new Date(2026, 11, 12, 9, 15, 17);

function pngFile(name = 'image.png', type = 'image/png'): File {
  return new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], name, { type });
}

describe('clipboardPaste', () => {
  it('extracts a screenshot from clipboardData.items and assigns a timestamped name for generic names', () => {
    const screenshot = pngFile('image.png');
    const result = extractPastedImages(
      {
        items: [{ kind: 'file', type: 'image/png', getAsFile: () => screenshot }],
        files: [screenshot],
        getData: () => '',
      },
      { targetIsTextInput: true, now: FIXED_NOW },
    );

    expect(result).toHaveLength(1);
    expect(result[0].name).toBe('pasted-image-20261212-091517.png');
    expect(result[0].type).toBe('image/png');
  });

  it('does not double-count when both clipboardData.items and clipboardData.files contain the image', () => {
    const screenshot = pngFile('');
    const result = extractPastedImages(
      {
        items: [{ kind: 'file', type: 'image/png', getAsFile: () => screenshot }],
        files: [screenshot],
      },
      { now: FIXED_NOW },
    );

    expect(result).toHaveLength(1);
    expect(result[0].name).toBe('pasted-image-20261212-091517.png');
  });

  it('falls back to clipboardData.files when items has no file entries', () => {
    const file = pngFile('diagram.png');
    const result = extractPastedImages(
      {
        items: [{ kind: 'string', type: 'text/html', getAsFile: () => null }],
        files: [file],
      },
      { now: FIXED_NOW },
    );

    expect(result).toHaveLength(1);
    expect(result[0].name).toBe('diagram.png');
  });

  it('numbers multiple unnamed or generic images from a single paste', () => {
    const first = pngFile('');
    const second = new File([new Uint8Array([1, 2])], 'image.webp', { type: 'image/webp' });
    const result = extractPastedImages(
      {
        items: [
          { kind: 'file', type: 'image/png', getAsFile: () => first },
          { kind: 'file', type: 'image/webp', getAsFile: () => second },
        ],
      },
      { now: FIXED_NOW },
    );

    expect(result.map(file => file.name)).toEqual([
      'pasted-image-20261212-091517-1.png',
      'pasted-image-20261212-091517-2.webp',
    ]);
  });

  it('ignores non-image files and active content such as SVG or HTML', () => {
    const svg = new File(['<svg onload="alert(1)"/>'], 'icon.svg', { type: 'image/svg+xml' });
    const html = new File(['<script>alert(1)</script>'], 'page.html', { type: 'text/html' });
    const pdf = new File(['%PDF-1.4'], 'doc.pdf', { type: 'application/pdf' });

    const result = extractPastedImages({
      items: [
        { kind: 'file', type: 'image/svg+xml', getAsFile: () => svg },
        { kind: 'file', type: 'text/html', getAsFile: () => html },
        { kind: 'file', type: 'application/pdf', getAsFile: () => pdf },
      ],
    });

    expect(result).toEqual([]);
  });

  it('keeps plain text pastes in text inputs when spreadsheet/rich apps also put an image preview on the clipboard', () => {
    const preview = pngFile('image.png');
    const result = extractPastedImages(
      {
        items: [
          { kind: 'string', type: 'text/plain', getAsFile: () => null },
          { kind: 'file', type: 'image/png', getAsFile: () => preview },
        ],
        getData: format => (format === 'text/plain' ? 'col1\tcol2\n1\t2' : ''),
      },
      { targetIsTextInput: true, now: FIXED_NOW },
    );

    expect(result).toEqual([]);
  });

  it('still accepts pasted image files in text inputs when text/plain only carries the copied filename or path', () => {
    const copied = pngFile('diagram.png');
    const result = extractPastedImages(
      {
        items: [{ kind: 'file', type: 'image/png', getAsFile: () => copied }],
        getData: format => (format === 'text/plain' ? '/home/brett/Pictures/diagram.png' : ''),
      },
      { targetIsTextInput: true, now: FIXED_NOW },
    );

    expect(result).toHaveLength(1);
    expect(result[0].name).toBe('diagram.png');
  });

  it('still accepts images on non-text targets even when text/plain is present', () => {
    const preview = pngFile('image.png');
    const result = extractPastedImages(
      {
        items: [{ kind: 'file', type: 'image/png', getAsFile: () => preview }],
        getData: format => (format === 'text/plain' ? 'https://example.com/image.png' : ''),
      },
      { targetIsTextInput: false, now: FIXED_NOW },
    );

    expect(result).toHaveLength(1);
    expect(result[0].name).toBe('pasted-image-20261212-091517.png');
  });

  it('strips path traversal segments, control characters, and oversized names/MIME types', () => {
    expect(sanitizeAttachmentName('../../etc/\x00passwd\r\n')).toBe('passwd');

    const longName = `${'a'.repeat(MAX_ATTACHMENT_NAME_LENGTH + 50)}.png`;
    const file = new File([new Uint8Array([1])], `../../dir/${longName}`, {
      type: `image/png; ${'x'.repeat(MAX_ATTACHMENT_MIME_TYPE_LENGTH)}`,
    });
    const result = extractPastedImages({ files: [file] }, { now: FIXED_NOW });

    expect(result).toHaveLength(1);
    expect(result[0].name.length).toBe(MAX_ATTACHMENT_NAME_LENGTH);
    expect(result[0].name.endsWith('.png')).toBe(true);
    expect(result[0].name).not.toContain('/');
    expect(result[0].type).toBe('image/png');

    const normalized = normalizeAttachmentMetadata(
      { name: '\u0000/\u0007', type: `application/${'x'.repeat(MAX_ATTACHMENT_MIME_TYPE_LENGTH)}` },
      { now: FIXED_NOW },
    );
    expect(normalized).toEqual({
      name: 'attachment',
      mimeType: 'application/octet-stream',
    });
  });
});

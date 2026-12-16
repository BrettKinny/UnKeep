import type { Note } from '@unkeep/core';
import { linkify } from './linkify';
import { parseMarkdown, type MarkdownInline } from './markdown';

export interface NoteLink {
  href: string;
  label: string;
}

const ALLOWED_PROTOCOLS = new Set(['http:', 'https:', 'mailto:']);

/**
 * Canonicalizes a safe http(s)/mailto URL for deduplication and preview matching.
 * Returns null for unsafe or malformed URLs so untrusted note text can never
 * produce non-http(s)/mailto links.
 */
export function canonicalNoteLinkHref(value: string): string | null {
  if (!value || [...value].some(character => {
    const codePoint = character.codePointAt(0) ?? 0;
    return codePoint <= 0x20 || codePoint === 0x7f;
  })) return null;
  try {
    const url = new URL(value);
    const protocol = url.protocol.toLowerCase();
    if (!ALLOWED_PROTOCOLS.has(protocol)) return null;
    if (protocol !== 'mailto:' && !url.hostname) return null;
    return url.href;
  } catch {
    return null;
  }
}

function collectPlainTextLinks(
  text: string,
  seen: Set<string>,
  links: NoteLink[],
): void {
  for (const segment of linkify(text)) {
    if (segment.type !== 'link') continue;
    const href = canonicalNoteLinkHref(segment.href);
    if (!href || seen.has(href)) continue;
    seen.add(href);
    links.push({ href, label: segment.value });
  }
}

function collectInlineLinks(
  inlines: readonly MarkdownInline[],
  seen: Set<string>,
  links: NoteLink[],
): void {
  for (const inline of inlines) {
    if (inline.type === 'link') {
      const href = canonicalNoteLinkHref(inline.href);
      if (!href || seen.has(href)) continue;
      seen.add(href);
      links.push({ href, label: inline.text.trim() || href });
      continue;
    }
    if (inline.type === 'text' || inline.type === 'emphasis' || inline.type === 'strong') {
      collectPlainTextLinks(inline.text, seen, links);
    }
  }
}

/**
 * Extracts deduplicated, safe clickable links from a note's text or checklist.
 * Mirrors the Markdown/linkify rendering rules used in preview mode so edit mode
 * can expose every safe link without interpreting raw HTML or code blocks.
 */
export function extractNoteLinks(
  note: Pick<Note, 'content' | 'checkboxes'>,
): NoteLink[] {
  const seen = new Set<string>();
  const links: NoteLink[] = [];

  if (note.checkboxes) {
    for (const item of note.checkboxes) {
      collectPlainTextLinks(item.text, seen, links);
    }
    return links;
  }

  for (const block of parseMarkdown(note.content)) {
    if (block.type === 'heading' || block.type === 'paragraph') {
      collectInlineLinks(block.content, seen, links);
    } else if (block.type === 'list') {
      for (const item of block.items) {
        collectInlineLinks(item, seen, links);
      }
    }
  }

  return links;
}

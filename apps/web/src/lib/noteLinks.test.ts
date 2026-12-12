import { describe, expect, it } from 'vitest';
import { canonicalNoteLinkHref, extractNoteLinks } from './noteLinks';

describe('canonicalNoteLinkHref', () => {
  it('accepts http, https, and mailto URLs and rejects unsafe schemes or control characters', () => {
    expect(canonicalNoteLinkHref('https://example.com')).toBe('https://example.com/');
    expect(canonicalNoteLinkHref('http://example.com/path?a=1#h')).toBe('http://example.com/path?a=1#h');
    expect(canonicalNoteLinkHref('mailto:user@example.com')).toBe('mailto:user@example.com');
    expect(canonicalNoteLinkHref('javascript:alert(1)')).toBeNull();
    expect(canonicalNoteLinkHref('data:text/html,<script>alert(1)</script>')).toBeNull();
    expect(canonicalNoteLinkHref('vbscript:msgbox(1)')).toBeNull();
    expect(canonicalNoteLinkHref('file:///etc/passwd')).toBeNull();
    expect(canonicalNoteLinkHref('/relative/path')).toBeNull();
    expect(canonicalNoteLinkHref('https://example.com/\nfoo')).toBeNull();
  });
});

describe('extractNoteLinks', () => {
  it('extracts markdown links, bare URLs, www hosts, and emails in reading order without duplicates', () => {
    const content = [
      '# [Docs](https://example.com/docs)',
      '',
      'Visit https://example.com/docs and **www.example.org/guide**.',
      '- Contact user@example.com or [Alt](https://example.org/guide)',
    ].join('\n');

    expect(extractNoteLinks({ content })).toEqual([
      { href: 'https://example.com/docs', label: 'Docs' },
      { href: 'https://www.example.org/guide', label: 'www.example.org/guide' },
      { href: 'mailto:user@example.com', label: 'user@example.com' },
      { href: 'https://example.org/guide', label: 'Alt' },
    ]);
  });

  it('ignores links inside inline code, fenced code blocks, and unsafe markdown links', () => {
    const content = [
      'Inline `https://ignored.example/inline` and [bad](javascript:alert%281%29) [rel](/admin).',
      '```ts',
      'const url = "https://ignored.example/fenced";',
      '```',
      'Keep [   ](https://example.com/blank-label).',
    ].join('\n');

    expect(extractNoteLinks({ content })).toEqual([
      { href: 'https://example.com/blank-label', label: 'https://example.com/blank-label' },
    ]);
  });

  it('extracts deduplicated links from checklist items', () => {
    expect(extractNoteLinks({
      content: 'https://ignored-when-checklist.example',
      checkboxes: [
        { id: '1', text: 'Read https://example.test/a and mail user@example.test', checked: false },
        { id: '2', text: 'Duplicate https://example.test/a plus https://example.test/b.', checked: true },
      ],
    })).toEqual([
      { href: 'https://example.test/a', label: 'https://example.test/a' },
      { href: 'mailto:user@example.test', label: 'user@example.test' },
      { href: 'https://example.test/b', label: 'https://example.test/b' },
    ]);
  });
});

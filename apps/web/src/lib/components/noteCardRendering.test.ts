import type { Note } from '@unkeep/core';
import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import NoteCard from './NoteCard.svelte';
import NoteEditor from './NoteEditor.svelte';

function makeNote(overrides: Partial<Note> = {}): Note {
  return {
    id: 'note-1',
    content: '',
    createdAt: 1,
    updatedAt: 1,
    pinned: false,
    archived: false,
    ...overrides,
  };
}

function stripMarkers(html: string): string {
  // Repeat until stable so a removal can't splice together a new marker.
  let previous: string;
  do {
    previous = html;
    html = html.replace(/<!--[\s\S]*?-->/g, '');
  } while (html !== previous);
  return html;
}

function renderCard(overrides: Partial<Note> = {}): string {
  return stripMarkers(render(NoteCard, {
    props: { note: makeNote(overrides), onEdit: () => {} },
  }).body);
}

describe('NoteCard Markdown rendering', () => {
  it('renders the safe Markdown subset instead of literal syntax', () => {
    const body = renderCard({
      title: 'Markdown note',
      content: [
        '## Heading',
        '',
        'Some **bold** text and `code`.',
        '',
        '- first item',
        '- second item',
      ].join('\n'),
    });

    expect(body).not.toContain('## Heading');
    expect(body).not.toContain('**bold**');
    expect(body).not.toContain('- first item');
    expect(body).toContain('<h2');
    expect(body).toContain('>Heading</h2>');
    expect(body).toContain('<strong>bold</strong>');
    expect(body).toContain('<code');
    expect(body).toContain('<ul');
    expect(body).toContain('<li>first item</li>');
  });

  it('scales card headings down and clamps long content', () => {
    const body = renderCard({
      content: '# Huge heading\n\n' + Array.from({ length: 20 }, (_, i) => `Line ${i + 1}`).join('  \n'),
    });

    expect(body).toContain('<h1');
    expect(body).toContain('text-base');
    expect(body).not.toContain('text-2xl');
    expect(body).toMatch(/<div class="[^"]*line-clamp-6[^"]*"/);
  });

  it('keeps card Markdown links safe and clickable without opening the note', () => {
    const body = renderCard({
      content: '[Docs](https://example.com/docs) [Bad](javascript:alert(1))',
    });

    expect(body).toContain('href="https://example.com/docs"');
    expect(body).toContain('target="_blank"');
    expect(body).toContain('rel="noopener noreferrer"');
    expect(body).not.toContain('href="javascript:');
    expect(body).toContain('pointer-events-auto');
  });

  it('renders a direct Markdown download action on note cards', () => {
    const body = renderCard({ title: 'Packing list' });

    expect(body).toContain('title="Download .md"');
    expect(body).toContain('aria-label="Download note as Markdown"');
    expect(body).toContain('M12 3v12m0 0 4-4m-4 4-4-4M5 17v2a2 2 0 002 2h10a2 2 0 002-2v-2');
    expect(body).toMatch(/<button[^>]*aria-label="Download note as Markdown"[^>]*>/);
    expect(body).not.toMatch(/<button[^>]*aria-label="Download note as Markdown"[^>]*disabled/);
  });

  it('renders checklist items with the shared accessible checkbox instead of glyphs', () => {
    const body = renderCard({
      checkboxes: [
        { id: 'a', text: 'Done item', checked: true },
        { id: 'b', text: 'Open item', checked: false },
      ],
    });

    expect(body).not.toContain('☑');
    expect(body).not.toContain('☐');
    expect(body).toContain('aria-label="Checked"');
    expect(body).toContain('aria-label="Not checked"');
    expect(body).toContain('Done item');
    expect(body).toContain('Open item');
  });

  it('does not render raw HTML', () => {
    const body = renderCard({
      content: '<img src=x onerror=alert(1)> <script>alert(1)</script>',
    });

    expect(body).toContain('&lt;script>alert(1)&lt;/script>');
    expect(body).not.toContain('<script>alert(1)</script>');
    expect(body).not.toContain('<img src=x');
  });
});

describe('NoteEditor preview rendering', () => {
  it('renders the direct toolbar Markdown download button in editable notes', () => {
    const body = stripMarkers(render(NoteEditor, {
      props: { note: makeNote({ title: 'Packing list' }), onClose: () => {} },
    }).body);

    expect(body).toContain('title="Download .md"');
    expect(body).toContain('aria-label="Download note as Markdown"');
    expect(body).toContain('M12 3v12m0 0 4-4m-4 4-4-4M5 17v2a2 2 0 002 2h10a2 2 0 002-2v-2');
    expect(body.match(/aria-label="Download note as Markdown"/g)).toHaveLength(1);
    expect(body).toContain('aria-label="Share note"');

    const readOnly = stripMarkers(render(NoteEditor, {
      props: { note: makeNote({ title: 'Packing list' }), onClose: () => {}, readOnly: true },
    }).body);
    expect(readOnly).not.toContain('aria-label="Download note as Markdown"');
  });

  it('uses the shared Markdown renderer and accessible checklist checkboxes', () => {
    const markdown = stripMarkers(render(NoteEditor, {
      props: {
        note: makeNote({ content: '## Preview heading\n\n**Bold** text' }),
        onClose: () => {},
      },
    }).body);
    expect(markdown).not.toContain('## Preview heading');
    expect(markdown).toContain('<h2');
    expect(markdown).toContain('>Preview heading</h2>');
    expect(markdown).toContain('<strong>Bold</strong>');

    const checklist = stripMarkers(render(NoteEditor, {
      props: {
        note: makeNote({
          checkboxes: [
            { id: 'a', text: 'Checked task', checked: true },
            { id: 'b', text: 'Open task', checked: false },
          ],
        }),
        onClose: () => {},
      },
    }).body);
    expect(checklist).not.toContain('☑');
    expect(checklist).not.toContain('☐');
    expect(checklist).toContain('aria-label="Checked"');
    expect(checklist).toContain('aria-label="Not checked"');
  });
});

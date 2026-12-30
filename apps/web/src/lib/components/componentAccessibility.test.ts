import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

function componentSource(name: string): string {
  return readFileSync(new URL(`./${name}.svelte`, import.meta.url), 'utf8');
}

describe('component accessibility contracts', () => {
  it('keeps a polite toast status region mounted for announcements', () => {
    const source = componentSource('Toast');

    expect(source).toMatch(/<div[^>]*role="status"[^>]*aria-live="polite"/s);
    expect(source.indexOf('role="status"')).toBeLessThan(source.indexOf('{#if toastStore.toasts.length'));
  });

  it('uses a named native button to open a note with Enter or Space', () => {
    const source = componentSource('NoteCard');

    expect(source).toContain('<article');
    expect(source).not.toContain('role="button"');
    expect(source).not.toContain('onkeydown=');
    expect(source).toMatch(
      /<button\s+type="button"[^>]*aria-label=\{editLabel\}[^>]*onclick=\{\(\) => onEdit\(note\)\}/s,
    );
  });

  it('keeps note actions above the full-card edit target for pointer input', () => {
    const source = componentSource('NoteCard');

    expect(source).toMatch(
      /class="note-actions relative z-20[^"]*"/,
    );
    expect(source).toContain('class:pointer-events-none={!actionsVisible && !trashed}');
    expect(source).toContain('class:pointer-events-auto={actionsVisible || trashed}');
    expect(source).not.toMatch(/class="pointer-events-none relative z-0"/);
  });

  it('keeps note links above the edit overlay and directly clickable', () => {
    const card = componentSource('NoteCard');
    const linkedText = componentSource('LinkedText');

    expect(card).toContain('class="pointer-events-none relative z-20"');
    expect(linkedText).toMatch(/<a[^>]*class="pointer-events-auto /s);
    expect(linkedText).toContain('onclick={stopActivation}');
    expect(linkedText).toContain('rel="noopener noreferrer"');
  });

  it('marks note cards for grid navigation without reusing the Trash selection style', () => {
    const source = componentSource('NoteCard');

    expect(source).toContain('data-note-id={note.id}');
    expect(source).toContain('class:ring-2={selected}');
    expect(source).toContain('class:outline-2={active}');
    expect(source).toContain('class:outline-primary={active}');
  });

  it('shares one recoverable move-to-Trash path between the card and the keyboard', () => {
    expect(componentSource('NoteCard')).toContain('await trashNoteWithUndo(note.id);');
  });

  it('offers a direct Markdown download button on cards without triggering edit or duplicate clicks', () => {
    const source = componentSource('NoteCard');

    expect(source).toContain(
      "import { copyNoteWithFeedback, downloadNoteWithFeedback, trashNoteWithUndo } from '$lib/noteActions';",
    );
    expect(source).toContain('let downloading = $state(false);');
    expect(source).toMatch(
      /async function handleDownload\(\)\s*\{\s*if \(downloading\) return;\s*downloading = true;/s,
    );
    expect(source).toContain('await downloadNoteWithFeedback(note);');
    expect(source).toContain('downloading = false;');
    expect(source).toMatch(
      /<button\s+type="button"\s+onclick=\{\(e\) => \{ e\.stopPropagation\(\); void handleDownload\(\); \}\}\s+disabled=\{downloading\}/s,
    );
    expect(source).toContain('title="Download .md"');
    expect(source).toContain('aria-label="Download note as Markdown"');
    expect(source).toContain(
      'aria-hidden="true"><path d="M12 3v12m0 0 4-4m-4 4-4-4M5 17v2a2 2 0 002 2h10a2 2 0 002-2v-2"/>',
    );
    const copyIndex = source.indexOf('aria-label="Copy"');
    const downloadIndex = source.indexOf('aria-label="Download note as Markdown"');
    const trashIndex = source.indexOf('aria-label="Move to Trash"');
    expect(copyIndex).toBeGreaterThan(-1);
    expect(downloadIndex).toBeGreaterThan(copyIndex);
    expect(trashIndex).toBeGreaterThan(downloadIndex);
  });

  it('adds download folder controls to the app menu without changing existing entries', () => {
    const source = componentSource('AppMenu');

    expect(source).toContain("import { downloadFolder } from '$lib/downloadFolder.svelte';");
    expect(source).toContain("import { toastStore } from '$lib/toast.svelte';");
    expect(source).toContain('async function handlePickDownloadFolder()');
    expect(source).toMatch(/async function handlePickDownloadFolder\(\)\s*\{\s*open = false;/);
    expect(source).toContain('await downloadFolder.pickFolder()');
    expect(source).toContain('Download folder set to "${name}"');
    expect(source).toContain('Could not select download folder');
    expect(source).toContain('async function handleClearDownloadFolder()');
    expect(source).toContain('await downloadFolder.clearFolder()');
    expect(source).toContain('Download folder reset to browser default');
    expect(source).toContain('>Download folder</p>');
    expect(source).toContain("'Change folder…'");
    expect(source).toContain("'Choose folder…'");
    expect(source).toContain('>Reset</button>');
    expect(source).toContain('Browser default');
    expect(source).toContain('Uses browser default (folder selection is unavailable in this browser).');
    expect(source).toContain('run(onShowShortcuts)');
    expect(source).toContain('run(onManageAccess)');
    expect(source).toContain('theme.set(mode)');
  });

  it('focuses, traps Tab within, and restores focus from the shortcuts dialog', () => {
    const source = componentSource('ShortcutsDialog');

    expect(source).toContain('bind:this={dialogEl}');
    expect(source).toContain('aria-modal="true"');
    expect(source).toContain('aria-labelledby="shortcuts-dialog-title"');
    expect(source).toContain('onkeydown={handleDialogKeydown}');
    expect(source).toMatch(/if \(event\.key === 'Escape'\)[\s\S]*event\.preventDefault\(\)[\s\S]*onClose\(\)/);
    expect(source).toMatch(/onMount\([\s\S]*dialogEl\?\.focus\(\)/);
    expect(source).toContain('previouslyFocused.focus()');
    expect(source).toContain("event.key !== 'Tab'");
    expect(source).toMatch(/<button\s+type="button"[^>]*onclick=\{onClose\}[^>]*aria-label="Close keyboard shortcuts"/s);
  });

  it('lists keyboard shortcuts in the app menu and exposes its open state', () => {
    const source = componentSource('AppMenu');

    expect(source).toContain('open = $bindable(false)');
    expect(source).toMatch(/run\(onShowShortcuts\)[\s\S]*Keyboard shortcuts/);
  });

  it('prevents duplicate Trash mutations while persistence is pending', () => {
    const source = componentSource('NoteCard');

    expect(source).toContain('if (mutatingTrash) return;');
    expect(source).toContain('disabled={mutatingTrash}');
    expect(source).toContain('void handleRestore()');
  });
  it('gives note creation controls native button and label semantics', () => {
    const source = componentSource('NoteInput');

    expect(source).not.toContain('role="button"');
    expect(source).toMatch(/<button\s+type="button"[^>]*aria-label="Create a new note"/s);
    expect(source).toContain('<label for="new-note-title"');
    expect(source).toContain('id="new-note-title"');
    expect(source).toContain('<label for="new-note-content"');
    expect(source).toContain('id="new-note-content"');
    expect(source).not.toContain('aria-label="New list"');
    expect(source).toContain('aria-label="List item"');
    expect(source).toContain("listMode ? 'Hide checkboxes' : 'Show checkboxes'");
  });

  it('focuses the import dialog and lets Escape close it', () => {
    const source = componentSource('KeepImporter');

    expect(source).toContain("import { onMount } from 'svelte';");
    expect(source).toContain('bind:this={dialogEl}');
    expect(source).toContain('onkeydown={handleDialogKeydown}');
    expect(source).toMatch(/if \(event\.key === 'Escape'\)[\s\S]*onClose\(\)/);
    expect(source).toMatch(/onMount\([\s\S]*dialogEl\?\.focus\(\)/);
    expect(source).toContain('previouslyFocused.focus()');
    expect(source).toMatch(/<button\s+type="button"\s+onclick=\{onClose\}[^>]*aria-label="Close import dialog"/s);
  });

  it('wraps forward and reverse Tab focus within the import dialog', () => {
    const source = componentSource('KeepImporter');

    expect(source).toContain("event.key !== 'Tab'");
    expect(source).toContain('querySelectorAll<HTMLElement>');
    expect(source).toContain('active === dialogEl');
    expect(source).toMatch(
      /event\.shiftKey[\s\S]*active === first[\s\S]*event\.preventDefault\(\)[\s\S]*last\.focus\(\)/,
    );
    expect(source).toMatch(
      /!event\.shiftKey[\s\S]*active === last[\s\S]*event\.preventDefault\(\)[\s\S]*first\.focus\(\)/,
    );
  });

  it('keeps import controls scrollable within a short viewport', () => {
    const source = componentSource('KeepImporter');

    expect(source).toMatch(
      /class="[^"]*max-h-\[calc\(100dvh-2rem\)\][^"]*overflow-hidden[^"]*"/,
    );
    expect(source).toMatch(/class="[^"]*min-h-0[^"]*overflow-y-auto[^"]*p-4[^"]*"/);
  });

  it('provides a keyboard-focusable, visibly focused import file picker', () => {
    const source = componentSource('KeepImporter');

    expect(source).toMatch(
      /<input[^>]*id="keep-import-files"[^>]*type="file"[^>]*class="peer sr-only"/s,
    );
    expect(source).toMatch(
      /<label[^>]*for="keep-import-files"[^>]*peer-focus-visible:ring-2[^>]*>[\s\S]*Browse files[\s\S]*<\/label>/,
    );
  });

  it('focuses, traps Tab within, and restores focus from the note editor dialog', () => {
    const source = componentSource('NoteEditor');

    expect(source).toMatch(/import \{[^}]*onMount[^}]*\} from 'svelte';/);
    expect(source).toContain('bind:this={dialogEl}');
    expect(source).toMatch(/if \(event\.key === 'Tab'[^)]*\)/);
    expect(source).toContain('previouslyFocused.focus()');
    expect(source).toContain('<label for="edit-note-title"');
    expect(source).toContain('<label for="edit-note-content"');
    expect(source).toContain('<label for="edit-note-labels"');
  });

  it('opens notes edit-first with clickable links, Markdown preview toggle, and read-only Trash rendering', () => {
    const source = componentSource('NoteEditor');

    expect(source).toContain('let previewing = $state(true);');
    expect(source).toContain('let showRendered = $derived(readOnly || previewing);');
    expect(source).toContain('previewing = true;');
    expect(source).toContain('function handleRenderedBodyClick');
    expect(source).toContain("enterEditMode('title')");
    expect(source).toContain('previewing = false;');
    expect(source).toContain('extractNoteLinks');
    expect(source).toContain('aria-label="Note links"');
    expect(source).toContain(
      "aria-label={previewing ? 'Back to editing' : note.checkboxes ? 'Preview checklist' : 'Preview Markdown'}",
    );
    expect(source).toContain('<LinkedText text={item.text} />');
    expect(source).toContain('{#if showRendered}');
    expect(source).toMatch(/function handleRemoveCheckboxItem\([^)]*\)\s*\{\s*if \(readOnly\) return;/);
    expect(source).toMatch(/function handleCheckboxKeydown\([^)]*\)\s*\{\s*if \(readOnly\) return;/);
    expect(source).toMatch(/async function handleDelete\(\)\s*\{\s*if \(readOnly\) return;/);
  });

  it('offers recoverable Trash with Undo from the expanded editor', () => {
    const source = componentSource('NoteEditor');

    expect(source).toContain('async function handleDelete()');
    expect(source).toContain('if (deleting) return;');
    expect(source).toContain('const noteId = note.id;');
    expect(source).toContain('await noteStore.trashNote(noteId)');
    expect(source).toContain("toastStore.show('Moved to Trash'");
    expect(source).toContain('fn: () => void noteStore.restoreTrashedNote(noteId)');
    expect(source).toMatch(
      /<button\s+type="button"[^>]*onclick=\{handleDelete\}[^>]*aria-label="Move to Trash"/s,
    );
    expect(source).toContain('disabled={deleting}');
  });

  it('labels outbound sharing and warns that fallback destinations receive plaintext', () => {
    const source = componentSource('NoteEditor');

    expect(source).toContain('aria-label="Share note"');
    expect(source).toContain('aria-haspopup="menu"');
    expect(source).toContain('role="menu"');
    expect(source).toContain('The destination receives plaintext.');
    expect(source).toContain('Copy as Markdown');
    expect(source).toContain('Open in Obsidian');
    expect(source).toContain(
      'Unencrypted Quick Send snapshot copied; anyone with the link can read it',
    );
  });

  it('exposes direct and share-menu Markdown download actions with duplicate-click guards', () => {
    const source = componentSource('NoteEditor');

    expect(source).toContain("import { copyNoteWithFeedback, downloadNoteWithFeedback } from '$lib/noteActions';");
    expect(source).not.toContain('downloadNoteMarkdown');
    expect(source).toContain('let downloading = $state(false);');
    expect(source).toMatch(
      /async function handleDownloadMarkdown\(\)\s*\{\s*if \(downloading\) return;\s*const wasShareMenuOpen = showShareMenu;\s*downloading = true;/s,
    );
    expect(source).toContain('const ok = await downloadNoteWithFeedback(note);');
    expect(source).toContain('if (ok && wasShareMenuOpen && showShareMenu) closeShareMenu();');
    expect(source).toContain('downloading = false;');
    expect(source).toMatch(
      /<button\s+type="button"\s+onclick=\{\(\) => void handleDownloadMarkdown\(\)\}\s+disabled=\{downloading\}\s+class="p-2 rounded-full hover:bg-black\/10 dark:hover:bg-white\/10 text-on-surface-muted hover:text-on-surface transition-colors disabled:opacity-50"\s+title="Download \.md"\s+aria-label="Download note as Markdown"/s,
    );
    expect(source).toMatch(
      /role="menuitem"[^>]*onclick=\{\(\) => void handleDownloadMarkdown\(\)\}[^>]*disabled=\{downloading\}[^>]*>Download \.md<\/button>/s,
    );
    const colorIndex = source.indexOf('aria-label="Change color"');
    const copyIndex = source.indexOf('aria-label="Copy"');
    const directIndex = source.indexOf('aria-label="Download note as Markdown"');
    const shareIndex = source.indexOf('aria-label="Share note"');
    const spacerIndex = source.indexOf('<span class="flex-1"></span>');
    const trashIndex = source.indexOf('aria-label="Move to Trash"');
    expect(colorIndex).toBeGreaterThan(-1);
    expect(copyIndex).toBeGreaterThan(colorIndex);
    expect(directIndex).toBeGreaterThan(copyIndex);
    expect(shareIndex).toBeGreaterThan(directIndex);
    expect(spacerIndex).toBeGreaterThan(shareIndex);
    expect(trashIndex).toBeGreaterThan(spacerIndex);
  });

  it('renders attachment links only after the local object-URL guard passes', () => {
    const source = componentSource('AttachmentChip');

    expect(source).toContain("import { formatAttachmentSize, hasLocalAttachmentUrl } from '$lib/attachments';");
    expect(source).toContain('{#if hasLocalAttachmentUrl(attachment)}');
    expect(source).not.toContain('{#if attachment.url}');
  });

  it('supports clipboard image paste in NoteEditor with read-only and cleanup guards', () => {
    const source = componentSource('NoteEditor');

    expect(source).toContain("window.addEventListener('paste', handlePaste)");
    expect(source).toContain("window.removeEventListener('paste', handlePaste)");
    expect(source).toContain('if (readOnly || event.defaultPrevented) return;');
    expect(source).toContain('void noteStore.addAttachments(note.id, images);');
  });

  it('supports clipboard image paste in NoteInput with safe previews and atomic creation', () => {
    const source = componentSource('NoteInput');

    expect(source).toContain('onpaste={handlePaste}');
    expect(source).toContain('safeAttachmentBlobType');
    expect(source).toContain('URL.revokeObjectURL(item.previewUrl)');
    expect(source).toContain('onDestroy(clearPendingAttachments)');
    expect(source).toContain('noteStore.createNoteWithAttachments(');
  });

  it('offers an arbitrary-file attachment picker in NoteInput and renders non-image files as chips', () => {
    const source = componentSource('NoteInput');

    expect(source).toContain('title="Add attachment"');
    expect(source).toContain('aria-label="Add attachment"');
    expect(source).toMatch(/<input[^>]*type="file"[^>]*onchange=/s);
    expect(source).not.toContain('accept=');
    expect(source).toContain('addPendingFiles(files)');
    expect(source).toContain("import AttachmentChip from './AttachmentChip.svelte';");
    expect(source).toContain('isImageAttachment({ mimeType: item.file.type })');
    expect(source).toContain('<AttachmentChip');
  });

  it('announces quarantine separately as a polite amber warning without retry semantics', () => {
    const source = componentSource('SyncStatus');
    const warningStart = source.indexOf('{#if noteStore.syncQuarantineCount > 0}');
    const warningEnd = source.indexOf('{/if}', warningStart);
    const warning = source.slice(warningStart, warningEnd);

    expect(warningStart).toBeGreaterThan(-1);
    expect(warning).toContain('text-amber-700');
    expect(warning).toContain('role="status"');
    expect(warning).toContain('aria-live="polite"');
    expect(warning).toContain('aria-hidden="true"');
    expect(warning).toContain('<span class="sr-only">{quarantineLabel}</span>');
    expect(warning).not.toContain('noteStore.sync()');
    expect(source).toMatch(
      /\{#if noteStore\.syncStatus === 'error'\}[\s\S]*onclick=\{\(\) => noteStore\.sync\(\)\}/,
    );
  });
});

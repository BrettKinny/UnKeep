import type { Note } from '@unkeep/core';
import { downloadFolder } from './downloadFolder.svelte';
import { noteStore } from './noteStore.svelte.js';
import { toastStore } from './toast.svelte.js';

/**
 * Move a note to Trash and offer an undo toast.
 *
 * Shared by the card's Trash button and the delete keyboard shortcut so both
 * paths stay recoverable in the same way.
 */
export async function trashNoteWithUndo(id: string): Promise<boolean> {
  if (!await noteStore.trashNote(id)) return false;
  toastStore.show('Moved to Trash', {
    action: {
      label: 'Undo',
      fn: () => void noteStore.restoreTrashedNote(id),
    },
    timeout: 5000,
  });
  return true;
}

export async function copyNoteWithFeedback(note: Note): Promise<boolean> {
  const text = note.checkboxes
    ? note.checkboxes.map(item => `${item.checked ? '☑' : '☐'} ${item.text}`).join('\n')
    : note.content;
  try {
    await navigator.clipboard.writeText(text);
    toastStore.show('Copied to clipboard');
    return true;
  } catch {
    toastStore.show('Could not copy to clipboard');
    return false;
  }
}

export async function downloadNoteWithFeedback(note: Note): Promise<boolean> {
  try {
    const result = await downloadFolder.saveNoteMarkdown(note);
    if (result.destination === 'folder') {
      toastStore.show(`Saved "${result.filename}" to ${result.folderName}`);
    } else if (result.fallbackReason === 'permission-denied') {
      toastStore.show(`Folder access denied; downloaded "${result.filename}" via browser`);
    } else if (result.fallbackReason === 'folder-unavailable') {
      toastStore.show(`Configured folder unavailable; downloaded "${result.filename}" via browser`);
    } else {
      toastStore.show('Markdown note downloaded');
    }
    return true;
  } catch (error) {
    toastStore.show(error instanceof Error ? error.message : 'Could not download the note');
    return false;
  }
}

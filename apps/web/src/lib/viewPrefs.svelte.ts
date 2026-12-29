import type { Note } from '@unkeep/core';

export type NoteLayout = 'grid' | 'list';
export type NoteSortBy = 'created' | 'modified' | 'title';

export interface NoteSortPrefs {
  sortBy: NoteSortBy;
  sortAsc: boolean;
}

export function compareNotesBySort(a: Note, b: Note, prefs: NoteSortPrefs): number {
  const dir = prefs.sortAsc ? 1 : -1;
  switch (prefs.sortBy) {
    case 'title': {
      const titleA = (a.title?.trim() || a.content.trim()).toLowerCase();
      const titleB = (b.title?.trim() || b.content.trim()).toLowerCase();
      return titleA.localeCompare(titleB) * dir;
    }
    case 'created':
      return (a.createdAt - b.createdAt) * dir;
    case 'modified':
    default:
      return (a.updatedAt - b.updatedAt) * dir;
  }
}

const LAYOUT_KEY = 'unkeep-view-layout';
const SORT_KEY = 'unkeep-view-sort';
const SORT_ASC_KEY = 'unkeep-view-sort-asc';

export class ViewPrefs {
  layout = $state<NoteLayout>('grid');
  sortBy = $state<NoteSortBy>('modified');
  // false = reverse (default: newest first, Z→A); true = forward (oldest first, A→Z)
  sortAsc = $state(false);

  constructor() {
    if (typeof window === 'undefined') return;
    const layout = localStorage.getItem(LAYOUT_KEY);
    if (layout === 'grid' || layout === 'list') this.layout = layout;
    const sortBy = localStorage.getItem(SORT_KEY);
    if (sortBy === 'created' || sortBy === 'modified' || sortBy === 'title') this.sortBy = sortBy;
    this.sortAsc = localStorage.getItem(SORT_ASC_KEY) === 'true';
  }

  setLayout(layout: NoteLayout) {
    this.layout = layout;
    localStorage.setItem(LAYOUT_KEY, layout);
  }

  setSortBy(sortBy: NoteSortBy) {
    this.sortBy = sortBy;
    localStorage.setItem(SORT_KEY, sortBy);
  }

  toggleSortDirection() {
    this.sortAsc = !this.sortAsc;
    localStorage.setItem(SORT_ASC_KEY, String(this.sortAsc));
  }
}

export const viewPrefs = new ViewPrefs();
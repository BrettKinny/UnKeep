<script lang="ts">
  import type { Note } from '@unkeep/core';
  import { noteStore } from '$lib/noteStore.svelte';
  import { toastStore } from '$lib/toast.svelte';
  import { colorMap } from '$lib/colors';
  import { hasLocalAttachmentUrl, isImageAttachment } from '$lib/attachments';
  import { downloadNoteWithFeedback, trashNoteWithUndo } from '$lib/noteActions';
  import AttachmentChip from './AttachmentChip.svelte';
  import ColorPicker from './ColorPicker.svelte';
  import LinkedText from './LinkedText.svelte';
  import LinkPreviewCard from './LinkPreviewCard.svelte';
  import MarkdownView from './MarkdownView.svelte';
  import TaskCheckbox from './TaskCheckbox.svelte';
  import {
    hasPreviewContent,
    isBareLinkNote,
    linkPreviews,
    PREVIEW_REQUEST_DELAY_MS,
    previewUrls,
  } from '$lib/linkPreviews.svelte';
  import PinIcon from './PinIcon.svelte';

  let {
    note,
    onEdit,
    trashed = false,
    selected = false,
    active = false,
    onSelect,
    onPermanentDelete,
  }: {
    note: Note;
    onEdit: (note: Note) => void;
    trashed?: boolean;
    /** Checked for a bulk Trash action. */
    selected?: boolean;
    /** Current keyboard-navigation target. */
    active?: boolean;
    onSelect?: (note: Note, selected: boolean) => void;
    onPermanentDelete?: (note: Note) => void;
  } = $props();

  let card: HTMLElement | undefined = $state();
  let showActions = $state(false);
  let showColorPicker = $state(false);
  let mutatingTrash = $state(false);
  let downloading = $state(false);
  let actionsVisible = $derived(showActions || showColorPicker);
  let visibleImages = $derived(note.images?.filter(
    attachment => isImageAttachment(attachment) && hasLocalAttachmentUrl(attachment),
  ) ?? []);
  let urls = $derived(trashed ? [] : previewUrls(note));
  let previews = $derived(urls.flatMap(url => {
    const preview = linkPreviews.previews.get(url);
    return hasPreviewContent(preview) ? [{ url, preview }] : [];
  }));
  // Like Keep: a note that is only a link shows the preview instead of the raw URL.
  let hideBareLink = $derived(previews.length > 0 && isBareLinkNote(note));

  // Fetch previews only once a card nears the viewport, so opening a large
  // vault does not fire a request per link, and only after the URLs settle so
  // typing a link in the editor does not fetch every partial URL.
  $effect(() => {
    const pending = urls;
    if (!pending.length || !card) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const requestSoon = () => {
      timer = setTimeout(() => linkPreviews.request(pending), PREVIEW_REQUEST_DELAY_MS);
    };
    if (typeof IntersectionObserver === 'undefined') {
      requestSoon();
      return () => clearTimeout(timer);
    }
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      observer.disconnect();
      requestSoon();
    }, { rootMargin: '300px' });
    observer.observe(card);
    return () => {
      observer.disconnect();
      clearTimeout(timer);
    };
  });

  let editLabel = $derived.by(() => {
    const summary = note.title?.trim()
      || note.content.trim()
      || note.checkboxes?.find(item => item.text.trim())?.text.trim()
      || 'Untitled';
    return `${trashed ? 'View trashed note' : 'Edit note'}: ${summary.slice(0, 80)}`;
  });

  function bgColor() {
    return colorMap[note.color ?? 'default'] ?? colorMap['default'];
  }

  async function handleDelete() {
    if (mutatingTrash) return;
    mutatingTrash = true;
    try {
      await trashNoteWithUndo(note.id);
    } finally {
      mutatingTrash = false;
    }
  }

  async function handleRestore() {
    if (mutatingTrash) return;
    mutatingTrash = true;
    try {
      await noteStore.restoreTrashedNote(note.id);
    } finally {
      mutatingTrash = false;
    }
  }

  function handleCopy() {
    const text = note.checkboxes
      ? note.checkboxes.map(c => `${c.checked ? '☑' : '☐'} ${c.text}`).join('\n')
      : note.content;
    navigator.clipboard.writeText(text);
    toastStore.show('Copied to clipboard');
  }

  async function handleDownload() {
    if (downloading) return;
    downloading = true;
    try {
      await downloadNoteWithFeedback(note);
    } finally {
      downloading = false;
    }
  }
</script>

<article
  bind:this={card}
  data-note-id={note.id}
  class="rounded-lg border border-border p-3 cursor-pointer transition-[box-shadow,border-color] duration-100 hover:shadow-md relative group break-inside-avoid mb-3"
  class:ring-2={selected}
  class:ring-primary={selected}
  class:outline-2={active}
  class:outline-offset-2={active}
  class:outline-primary={active}
  class:shadow-md={active}
  class:z-30={showColorPicker}
  style="background-color: {bgColor()}"
  onmouseenter={() => showActions = true}
  onmouseleave={() => { showActions = false; showColorPicker = false; }}
>
  <button
    type="button"
    class="absolute inset-0 z-10 rounded-lg bg-transparent outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-inset"
    aria-label={editLabel}
    onclick={() => onEdit(note)}
  ></button>

  {#if trashed}
    <label
      class="pointer-events-auto absolute left-2 top-2 z-30 grid h-8 w-8 cursor-pointer place-items-center rounded-full bg-surface/90 shadow-sm"
      title={selected ? 'Deselect note' : 'Select note'}
    >
      <input
        type="checkbox"
        class="h-4 w-4 accent-primary"
        checked={selected}
        aria-label={selected ? 'Deselect note' : 'Select note'}
        onclick={(event) => event.stopPropagation()}
        onchange={(event) => onSelect?.(note, event.currentTarget.checked)}
      />
    </label>
  {/if}

  <div class="pointer-events-none relative z-20">
  {#if !trashed}
    <button
      type="button"
      onclick={(e) => { e.stopPropagation(); noteStore.togglePin(note.id); }}
      class="absolute top-1 right-1 z-20 p-2 rounded-full hover:bg-black/10 dark:hover:bg-white/10 text-on-surface-muted hover:text-on-surface transition-[opacity,background-color,color]"
      class:opacity-0={!actionsVisible && !note.pinned}
      class:opacity-100={actionsVisible || note.pinned}
      class:pointer-events-none={!actionsVisible && !note.pinned}
      class:pointer-events-auto={actionsVisible || note.pinned}
      title={note.pinned ? 'Unpin' : 'Pin'}
      aria-label={note.pinned ? 'Unpin' : 'Pin'}
      aria-pressed={note.pinned}
    >
      <PinIcon filled={note.pinned} />
    </button>
  {/if}

  {#if visibleImages.length}
    <div
      class="-mx-3 -mt-3 mb-3 grid overflow-hidden rounded-t-lg border-b border-border/50"
      class:grid-cols-2={visibleImages.length > 1}
    >
      {#each visibleImages.slice(0, 4) as attachment, index}
        <div class="relative min-h-28 bg-black/10" class:col-span-2={visibleImages.length === 3 && index === 0}>
          <img
            src={attachment.url}
            alt={attachment.name}
            class="h-full max-h-56 min-h-28 w-full object-cover"
          />
          {#if index === 3 && visibleImages.length > 4}
            <span class="absolute inset-0 grid place-items-center bg-black/55 text-lg font-semibold text-white">
              +{visibleImages.length - 4}
            </span>
          {/if}
        </div>
      {/each}
    </div>
  {/if}

  {#if note.title}
    <h3 class="font-semibold text-on-surface mb-2 pr-9">{note.title}</h3>
  {/if}

  {#if note.images?.some(attachment => !isImageAttachment(attachment))}
    <div class="pointer-events-auto relative z-20 grid gap-2 mb-2">
      {#each note.images.filter(attachment => !isImageAttachment(attachment)) as attachment}
        <AttachmentChip {attachment} />
      {/each}
    </div>
  {/if}

  {#if note.checkboxes && note.checkboxes.length > 0}
    <ul class="space-y-1 text-sm text-on-surface">
      {#each note.checkboxes.slice(0, 8) as item}
        <li class="flex items-start gap-2">
          <TaskCheckbox checked={item.checked} class="mt-0.5" />
          <span class={item.checked ? 'line-through text-on-surface-muted' : ''}><LinkedText text={item.text} /></span>
        </li>
      {/each}
      {#if note.checkboxes.length > 8}
        <li class="text-on-surface-muted text-xs">+{note.checkboxes.length - 8} more items</li>
      {/if}
    </ul>
  {:else if !hideBareLink}
    <div class="line-clamp-6 text-sm leading-snug text-on-surface">
      <MarkdownView content={note.content} compact />
    </div>
  {/if}

  {#if previews.length}
    <div class={hideBareLink && !note.title && !visibleImages.length && !note.pinned ? '-mt-3' : 'mt-3'}>
      {#each previews as { url, preview } (url)}
        <LinkPreviewCard {url} {preview} />
      {/each}
    </div>
  {/if}

  {#if note.labels?.length}
    <div class="flex flex-wrap gap-1 mt-2">
      {#each note.labels as label}
        <span class="rounded-full bg-black/10 px-2 py-0.5 text-xs text-on-surface-muted">{label}</span>
      {/each}
    </div>
  {/if}

  <!-- Action buttons - show on hover, focus-within, or touch devices -->
  <div
    class="note-actions relative z-20 flex items-center gap-1 mt-2 pt-2 border-t border-border/50 transition-opacity duration-150"
    class:opacity-0={!actionsVisible && !trashed}
    class:opacity-100={actionsVisible || trashed}
    class:pointer-events-none={!actionsVisible && !trashed}
    class:pointer-events-auto={actionsVisible || trashed}
  >
    {#if trashed}
      <button
        type="button"
        onclick={(e) => { e.stopPropagation(); void handleRestore(); }}
        disabled={mutatingTrash}
        class="flex items-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium text-on-surface-muted hover:bg-black/10 hover:text-on-surface dark:hover:bg-white/10"
        title="Restore note"
        aria-label="Restore note"
      >
        <svg class="h-4 w-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M3 12a9 9 0 101.9-5.5M3 4v6h6"/></svg>
        Restore
      </button>
      <button
        type="button"
        onclick={(e) => { e.stopPropagation(); onPermanentDelete?.(note); }}
        class="ml-auto flex items-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium text-danger hover:bg-danger/10"
        title="Delete forever"
        aria-label="Delete forever"
      >
        <svg class="h-4 w-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>
        Delete forever
      </button>
    {:else}
    <div class="relative">
      <button
        type="button"
        onclick={(e) => { e.stopPropagation(); showColorPicker = !showColorPicker; }}
        class="p-2 rounded-full hover:bg-black/10 dark:hover:bg-white/10 text-on-surface-muted hover:text-on-surface transition-colors"
        title="Change color"
        aria-label="Change color"
        aria-expanded={showColorPicker}
      >
        <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M7 21a4 4 0 01-4-4V5a2 2 0 012-2h4a2 2 0 012 2v12a4 4 0 01-4 4zm0 0h12a2 2 0 002-2v-4a2 2 0 00-2-2h-2.343M11 7.343l1.657-1.657a2 2 0 012.828 0l2.829 2.829a2 2 0 010 2.828l-8.486 8.485M7 17h.01"/></svg>
      </button>
      {#if showColorPicker}
        <div class="pointer-events-auto absolute bottom-full left-0 mb-1 z-30">
          <ColorPicker
            selected={note.color ?? 'default'}
            onSelect={(color) => { noteStore.setColor(note.id, color); showColorPicker = false; }}
          />
        </div>
      {/if}
    </div>
    <button
      type="button"
      onclick={(e) => { e.stopPropagation(); handleCopy(); }}
      class="p-2 rounded-full hover:bg-black/10 dark:hover:bg-white/10 text-on-surface-muted hover:text-on-surface transition-colors"
      title="Copy"
      aria-label="Copy"
    >
      <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z"/></svg>
    </button>
    <button
      type="button"
      onclick={(e) => { e.stopPropagation(); void handleDownload(); }}
      disabled={downloading}
      class="p-2 rounded-full hover:bg-black/10 dark:hover:bg-white/10 text-on-surface-muted hover:text-on-surface transition-colors disabled:opacity-50"
      title="Download .md"
      aria-label="Download note as Markdown"
    >
      <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12m0 0 4-4m-4 4-4-4M5 17v2a2 2 0 002 2h10a2 2 0 002-2v-2"/></svg>
    </button>
    <button
      type="button"
      onclick={(e) => { e.stopPropagation(); handleDelete(); }}
      disabled={mutatingTrash}
      class="p-2 rounded-full hover:bg-black/10 dark:hover:bg-white/10 text-danger transition-colors ml-auto"
      title="Move to Trash"
      aria-label="Move to Trash"
    >
      <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>
    </button>
    {/if}
  </div>
  </div>
</article>

<style>
  /* Show actions when card has focus-within (keyboard/touch) */
  .group:focus-within .note-actions {
    opacity: 1 !important;
  }

  /* On touch devices (no hover), always show actions — half-faded icons read as broken */
  @media (hover: none) {
    .note-actions {
      opacity: 1 !important;
      pointer-events: auto !important;
    }
  }
</style>

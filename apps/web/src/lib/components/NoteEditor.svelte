<script lang="ts">
  import { onMount, tick } from 'svelte';
  import type { Note } from '@unkeep/core';
  import { noteStore } from '$lib/noteStore.svelte';
  import { toastStore } from '$lib/toast.svelte';
  import { encodeQuickSendNote, getShareUrl } from '$lib/quickSend';
  import { colorMap } from '$lib/colors';
  import { hasLocalAttachmentUrl, isImageAttachment } from '$lib/attachments';
  import { extractPastedImages } from '$lib/clipboardPaste';
  import { isTextEntryTarget } from '$lib/shortcuts';
  import { parseMarkdown, type MarkdownInline } from '$lib/markdown';
  import { canonicalNoteLinkHref, extractNoteLinks } from '$lib/noteLinks';
  import {
    downloadNoteMarkdown,
    noteShareTitle,
    noteToShareMarkdown,
    noteToShareText,
    obsidianNewNoteUrl,
  } from '$lib/noteShare';
  import AttachmentChip from './AttachmentChip.svelte';
  import ColorPicker from './ColorPicker.svelte';
  import PinIcon from './PinIcon.svelte';
  import LinkedText from './LinkedText.svelte';
  import LinkPreviewCard from './LinkPreviewCard.svelte';
  import {
    hasPreviewContent,
    linkPreviews,
    PREVIEW_REQUEST_DELAY_MS,
    previewUrls,
  } from '$lib/linkPreviews.svelte';

  function normalizeLabels(value: string): string[] {
    return [...new Set(value.split(',').map(label => label.trim()).filter(Boolean))];
  }

  function labelsSignature(labels: readonly string[] | undefined): string {
    return JSON.stringify(labels ?? []);
  }

  let { note, onClose, readOnly = false }: { note: Note; onClose: () => void; readOnly?: boolean } = $props();

  let linkUrls = $derived(previewUrls(note));
  let linkPreviewItems = $derived(linkUrls.flatMap(url => {
    const preview = linkPreviews.previews.get(url);
    return hasPreviewContent(preview) ? [{ url, preview }] : [];
  }));
  // Trashed notes show cached previews but never trigger a fetch.
  $effect(() => {
    const pending = linkUrls;
    if (readOnly || !pending.length) return;
    const timer = setTimeout(() => linkPreviews.request(pending), PREVIEW_REQUEST_DELAY_MS);
    return () => clearTimeout(timer);
  });

  // svelte-ignore state_referenced_locally
  let content = $state(note.content);
  // svelte-ignore state_referenced_locally
  let title = $state(note.title ?? '');
  // svelte-ignore state_referenced_locally
  let labelsText = $state((note.labels ?? []).join(', '));
  // svelte-ignore state_referenced_locally
  let lastNoteId = $state(note.id);
  // svelte-ignore state_referenced_locally
  let lastNoteHadChecklist = $state(note.checkboxes !== undefined);
  // These are the last snapshots observed from the store. Pending echoes let
  // us distinguish our synchronous input update from a genuinely newer
  // same-ID snapshot without permanently marking a field dirty.
  // svelte-ignore state_referenced_locally
  let lastObservedContent = $state(note.content);
  // svelte-ignore state_referenced_locally
  let lastObservedTitle = $state(note.title ?? '');
  // svelte-ignore state_referenced_locally
  let lastObservedLabels = $state(labelsSignature(note.labels));
  let pendingOwnContent: string | null = null;
  let pendingOwnTitle: string | null = null;
  let pendingOwnLabels: string | null = null;

  $effect(() => {
    if (note.id !== lastNoteId) {
      content = note.content;
      title = note.title ?? '';
      labelsText = (note.labels ?? []).join(', ');
      lastObservedContent = note.content;
      lastObservedTitle = note.title ?? '';
      lastObservedLabels = labelsSignature(note.labels);
      pendingOwnContent = null;
      pendingOwnTitle = null;
      pendingOwnLabels = null;
      lastNoteHadChecklist = note.checkboxes !== undefined;
      showShareMenu = false;
      previewing = true;
      lastNoteId = note.id;
      return;
    }
    const hasChecklist = note.checkboxes !== undefined;
    if (!lastNoteHadChecklist && hasChecklist) {
      // Content is represented by checklist items. Any
      // prior text draft is no longer the editor's active input.
      pendingOwnContent = null;
    } else if (lastNoteHadChecklist && !hasChecklist) {
      // Checklist edits update the note in the store, but the text textarea is
      // still mounted in the same editor instance. Refresh its snapshot when
      // the representation changes back to text.
      content = note.content;
      pendingOwnContent = null;
    } else if (!hasChecklist && note.content !== lastObservedContent) {
      const ownEcho = pendingOwnContent === note.content;
      if (!ownEcho && content === lastObservedContent) content = note.content;
      pendingOwnContent = null;
    }
    if (note.title !== lastObservedTitle) {
      const nextTitle = note.title ?? '';
      const ownEcho = pendingOwnTitle === nextTitle;
      if (!ownEcho && title === lastObservedTitle) title = nextTitle;
      pendingOwnTitle = null;
    }
    const nextLabels = labelsSignature(note.labels);
    if (nextLabels !== lastObservedLabels) {
      const ownEcho = pendingOwnLabels === nextLabels;
      const draftLabels = labelsSignature(normalizeLabels(labelsText));
      if (!ownEcho && draftLabels === lastObservedLabels) {
        labelsText = (note.labels ?? []).join(', ');
      }
      pendingOwnLabels = null;
    }
    lastObservedContent = note.content;
    lastObservedTitle = note.title ?? '';
    lastObservedLabels = nextLabels;
    lastNoteHadChecklist = hasChecklist;
  });
  let showColorPicker = $state(false);
  let showShareMenu = $state(false);
  let previewing = $state(true);
  let showRendered = $derived(readOnly || previewing);
  let deleting = $state(false);
  let markdownBlocks = $derived(parseMarkdown(content));
  let noteLinks = $derived(extractNoteLinks({ content, checkboxes: note.checkboxes }));
  let previewedUrls = $derived(
    new Set(linkPreviewItems.map(item => canonicalNoteLinkHref(item.url) ?? item.url)),
  );
  let unpreviewedLinks = $derived(
    noteLinks.filter(link => !previewedUrls.has(link.href)),
  );
  let dialogEl: HTMLDivElement | undefined = $state();
  let shareButtonEl: HTMLButtonElement | undefined = $state();
  let shareMenuEl: HTMLDivElement | undefined = $state();

  onMount(() => {
    const previouslyFocused = document.activeElement;
    dialogEl?.focus();
    window.addEventListener('paste', handlePaste);
    return () => {
      window.removeEventListener('paste', handlePaste);
      if (previouslyFocused instanceof HTMLElement && document.contains(previouslyFocused)) {
        previouslyFocused.focus();
      }
    };
  });

  function bgColor() {
    return colorMap[note.color ?? 'default'] ?? colorMap['default'];
  }

  async function focusEditorField(target: 'title' | 'content') {
    await tick();
    if (target === 'title') {
      dialogEl?.querySelector<HTMLInputElement>('#edit-note-title')?.focus();
      return;
    }
    (
      dialogEl?.querySelector<HTMLTextAreaElement>('#edit-note-content')
      ?? dialogEl?.querySelector<HTMLInputElement>('.checklist-input')
      ?? dialogEl?.querySelector<HTMLInputElement>('#edit-note-title')
    )?.focus();
  }

  async function enterEditMode(target: 'title' | 'content' = 'content') {
    if (readOnly || !previewing) return;
    previewing = false;
    showColorPicker = false;
    showShareMenu = false;
    await focusEditorField(target);
  }

  async function togglePreview() {
    if (readOnly) return;
    previewing = !previewing;
    showColorPicker = false;
    showShareMenu = false;
    if (!previewing) await focusEditorField('content');
  }

  // Where the last pointer press on the rendered body started, so a drag
  // (for example selecting text to copy) is not mistaken for a click.
  let renderedPointerStart: { x: number; y: number } | null = null;
  const CLICK_DRAG_TOLERANCE_PX = 5;

  function handleRenderedBodyPointerDown(event: PointerEvent) {
    renderedPointerStart = { x: event.clientX, y: event.clientY };
  }

  function handleRenderedBodyClick(event: MouseEvent) {
    if (readOnly) return;
    if (event.target instanceof Element && event.target.closest('a, button')) return;
    const start = renderedPointerStart;
    renderedPointerStart = null;
    if (
      start
      && Math.hypot(event.clientX - start.x, event.clientY - start.y) > CLICK_DRAG_TOLERANCE_PX
    ) return;
    // Releasing a text selection still fires click; keep the reader in preview.
    const selection = window.getSelection();
    if (selection && !selection.isCollapsed && selection.toString().trim()) return;
    void enterEditMode('content');
  }

  function handleContentChange() {
    if (readOnly) return;
    pendingOwnContent = content;
    noteStore.updateNote(note.id, { content });
  }

  function handleTitleChange() {
    if (readOnly) return;
    pendingOwnTitle = title;
    noteStore.updateNote(note.id, { title });
  }

  function handleLabelsChange() {
    if (readOnly) return;
    const labels = normalizeLabels(labelsText);
    pendingOwnLabels = labelsSignature(labels);
    noteStore.updateNote(note.id, { labels });
  }

  function handleCheckboxToggle(itemId: string, checked: boolean) {
    if (readOnly) return;
    noteStore.updateChecklistItem(note.id, itemId, { checked });
  }

  function handleCheckboxText(itemId: string, text: string) {
    if (readOnly) return;
    noteStore.updateChecklistItem(note.id, itemId, { text });
  }

  function handleAddCheckboxItem() {
    if (readOnly) return;
    noteStore.addChecklistItem(note.id, '');
  }

  function handleRemoveCheckboxItem(itemId: string) {
    if (readOnly) return;
    noteStore.removeChecklistItem(note.id, itemId);
  }

  async function handleDelete() {
    if (readOnly) return;
    if (deleting) return;
    deleting = true;
    try {
      const noteId = note.id;
      if (!await noteStore.trashNote(noteId)) return;
      onClose();
      toastStore.show('Moved to Trash', {
        action: {
          label: 'Undo',
          fn: () => void noteStore.restoreTrashedNote(noteId),
        },
        timeout: 5000,
      });
    } finally {
      deleting = false;
    }
  }

  function handleDialogKeydown(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      event.preventDefault();
      if (showShareMenu) {
        showShareMenu = false;
        shareButtonEl?.focus();
        return;
      }
      onClose();
      return;
    }
    if (event.key === 'Tab' && dialogEl) {
      const focusable = [...dialogEl.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
      )].filter(element => !element.hasAttribute('hidden'));
      const first = focusable[0];
      const last = focusable.at(-1);
      if (!first || !last) return;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
  }

  function handleBackdropClick(event: MouseEvent) {
    if (event.target === event.currentTarget) onClose();
  }

  function handlePaste(event: ClipboardEvent) {
    if (readOnly || event.defaultPrevented) return;
    const images = extractPastedImages(event.clipboardData, {
      targetIsTextInput: isTextEntryTarget(event.target),
    });
    if (!images.length) return;
    event.preventDefault();
    void noteStore.addAttachments(note.id, images);
  }

  async function openShareMenu() {
    showShareMenu = true;
    await tick();
    shareMenuEl?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus();
  }

  function closeShareMenu() {
    showShareMenu = false;
    shareButtonEl?.focus();
  }

  async function handleShare() {
    if (typeof navigator.share !== 'function') {
      await openShareMenu();
      return;
    }
    try {
      await navigator.share({
        title: noteShareTitle(note),
        text: noteToShareMarkdown(note),
      });
    } catch (error) {
      if (error && typeof error === 'object' && 'name' in error && error.name === 'AbortError') return;
      await openShareMenu();
      toastStore.show('Native sharing is unavailable here; choose another send option');
    }
  }

  async function copyShareValue(value: string, message: string) {
    try {
      await navigator.clipboard.writeText(value);
      closeShareMenu();
      toastStore.show(message);
    } catch {
      toastStore.show('Clipboard access is unavailable; download the Markdown file instead');
    }
  }

  async function handleOpenInObsidian() {
    try {
      await navigator.clipboard.writeText(noteToShareMarkdown(note));
      closeShareMenu();
      toastStore.show('Markdown copied; opening Obsidian…');
      window.location.href = obsidianNewNoteUrl(note);
    } catch {
      toastStore.show('Clipboard access is required to send this note to Obsidian');
    }
  }

  function handleDownloadMarkdown() {
    try {
      downloadNoteMarkdown(note);
      closeShareMenu();
      toastStore.show('Markdown note downloaded');
    } catch (error) {
      toastStore.show(error instanceof Error ? error.message : 'Could not download the note');
    }
  }

  async function handleQuickSend() {
    try {
      const encoded = await encodeQuickSendNote(await noteStore.prepareQuickSend(note));
      const url = getShareUrl(encoded);
      await navigator.clipboard.writeText(url);
      closeShareMenu();
      toastStore.show('Unencrypted Quick Send snapshot copied; anyone with the link can read it');
    } catch (error) {
      toastStore.show(error instanceof Error ? error.message : 'Could not create share link');
    }
  }

  function handleCheckboxKeydown(e: KeyboardEvent, index: number) {
    if (readOnly) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      handleAddCheckboxItem();
      // Focus new input after render
      setTimeout(() => {
        const inputs = document.querySelectorAll<HTMLInputElement>('.checklist-input');
        inputs[inputs.length - 1]?.focus();
      }, 0);
    }
    if (e.key === 'Backspace' && note.checkboxes && note.checkboxes[index]?.text === '') {
      e.preventDefault();
      handleRemoveCheckboxItem(note.checkboxes[index].id);
    }
  }
</script>

{#snippet renderInline(content: MarkdownInline[])}
  {#each content as inline}
    {#if inline.type === 'text'}
      <LinkedText text={inline.text} />
    {:else if inline.type === 'lineBreak'}
      <br />
    {:else if inline.type === 'code'}
      <code class="rounded bg-black/10 px-1 py-0.5 font-mono text-[0.9em]">{inline.text}</code>
    {:else if inline.type === 'emphasis'}
      <em><LinkedText text={inline.text} /></em>
    {:else if inline.type === 'strong'}
      <strong><LinkedText text={inline.text} /></strong>
    {:else if inline.type === 'link'}
      <!-- The parser only emits absolute http(s) links. -->
      <!-- eslint-disable svelte/no-navigation-without-resolve -->
      <a
        href={inline.href}
        target="_blank"
        rel="noopener noreferrer"
        class="text-primary underline underline-offset-2 hover:no-underline"
      >{inline.text}</a>
      <!-- eslint-enable svelte/no-navigation-without-resolve -->
    {/if}
  {/each}
{/snippet}

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4"
  onclick={handleBackdropClick}
  onkeydown={handleDialogKeydown}
>
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div
    bind:this={dialogEl}
    class="relative w-full max-w-lg rounded-lg shadow-xl max-h-[85dvh] flex flex-col"
    style="background-color: {bgColor()}"
    role="dialog"
    aria-modal="true"
    aria-label={readOnly ? 'View trashed note' : 'Edit note'}
    tabindex="-1"
  >
    {#if !readOnly}
      <button
        type="button"
        onclick={() => void togglePreview()}
        class="absolute right-2 top-2 z-10 p-2 rounded-full hover:bg-black/10 text-on-surface-muted hover:text-on-surface transition-colors {previewing ? 'bg-black/10 text-on-surface' : ''}"
        title={previewing ? 'Back to editing' : note.checkboxes ? 'Preview checklist' : 'Preview Markdown'}
        aria-label={previewing ? 'Back to editing' : note.checkboxes ? 'Preview checklist' : 'Preview Markdown'}
        aria-pressed={previewing}
      >
        {#if previewing}
          <svg class="h-4 w-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>
        {:else}
          <svg class="h-4 w-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 013 3L7 19l-4 1 1-4Z"/></svg>
        {/if}
      </button>
    {/if}
    <!-- Content -->
    <div class="flex-1 overflow-y-auto p-4">
      {#if showRendered}
        <h2 class="mb-3 pr-12 text-lg font-semibold text-on-surface" class:text-on-surface-muted={!title}>
          {#if readOnly}
            {title || 'Untitled'}
          {:else}
            <button
              type="button"
              onclick={() => void enterEditMode('title')}
              class="block w-full cursor-text text-left font-semibold text-inherit"
            >{title || 'Untitled'}</button>
          {/if}
        </h2>
      {:else}
        <label for="edit-note-title" class="sr-only">Note title</label>
        <input
          id="edit-note-title"
          bind:value={title}
          oninput={handleTitleChange}
          class="w-full mb-3 pr-12 bg-transparent text-lg font-semibold text-on-surface outline-none"
          placeholder="Title"
        />
      {/if}
      {#if note.images?.some(attachment => isImageAttachment(attachment) && hasLocalAttachmentUrl(attachment))}
        <div class="grid grid-cols-2 gap-2 mb-3">
          {#each note.images as attachment}
            {#if isImageAttachment(attachment) && hasLocalAttachmentUrl(attachment)}
              <figure class="group/attachment relative overflow-hidden rounded">
                <img src={attachment.url} alt={attachment.name} class="w-full max-h-48 object-cover" />
                {#if !showRendered}<button
                  type="button"
                  class="absolute right-2 top-2 grid h-8 w-8 place-items-center rounded-full bg-black/65 text-white opacity-80 hover:opacity-100 focus:opacity-100"
                  aria-label={`Remove ${attachment.name}`}
                  title={`Remove ${attachment.name}`}
                  onclick={() => void noteStore.removeAttachment(note.id, attachment.id)}
                >
                  <svg class="h-4 w-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 18L18 6M6 6l12 12"/></svg>
                </button>{/if}
              </figure>
            {/if}
          {/each}
        </div>
      {/if}
      {#if note.images?.some(attachment => !isImageAttachment(attachment))}
        <div class="grid gap-2 mb-3">
          {#each note.images.filter(attachment => !isImageAttachment(attachment)) as attachment}
            <AttachmentChip
              {attachment}
              onRemove={!showRendered ? () => void noteStore.removeAttachment(note.id, attachment.id) : undefined}
            />
          {/each}
        </div>
      {/if}
      {#if showRendered}
        <!-- Mouse/touch shortcut only: keyboard and screen-reader users get the
             explicit edit button below, so the wrapper needs no key handler. -->
        <!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events -->
        <div
          class="min-h-[200px]"
          class:cursor-text={!readOnly}
          onpointerdown={handleRenderedBodyPointerDown}
          onclick={handleRenderedBodyClick}
        >
        {#if !readOnly}
          <button
            type="button"
            onclick={() => void enterEditMode('content')}
            class="sr-only focus:not-sr-only focus:mb-2 focus:inline-block focus:rounded-md focus:bg-black/10 focus:px-3 focus:py-1 focus:text-sm focus:text-on-surface"
          >{note.checkboxes ? 'Edit checklist' : 'Edit text'}</button>
        {/if}
        {#if note.checkboxes}
          <ul class="space-y-2 text-on-surface">
            {#each note.checkboxes as item}
              <li class="flex items-start gap-2">
                <span class="mt-0.5" aria-hidden="true">{item.checked ? '☑' : '☐'}</span>
                <span class:line-through={item.checked} class:text-on-surface-muted={item.checked}>
                  <LinkedText text={item.text} />
                </span>
              </li>
            {/each}
          </ul>
        {:else}
          <div class="text-on-surface">
            {#each markdownBlocks as block}
              {#if block.type === 'heading'}
                <svelte:element
                  this={`h${block.level}`}
                  class="mb-2 mt-4 font-semibold leading-tight first:mt-0"
                  class:text-2xl={block.level === 1}
                  class:text-xl={block.level === 2}
                  class:text-lg={block.level >= 3}
                >{@render renderInline(block.content)}</svelte:element>
              {:else if block.type === 'paragraph'}
                <p class="my-2 leading-relaxed first:mt-0">{@render renderInline(block.content)}</p>
              {:else if block.type === 'list' && block.ordered}
                <ol start={block.start} class="my-2 list-decimal space-y-1 pl-6">
                  {#each block.items as item}
                    <li>{@render renderInline(item)}</li>
                  {/each}
                </ol>
              {:else if block.type === 'list'}
                <ul class="my-2 list-disc space-y-1 pl-6">
                  {#each block.items as item}
                    <li>{@render renderInline(item)}</li>
                  {/each}
                </ul>
              {:else if block.type === 'codeBlock'}
                <div class="my-3 overflow-hidden rounded-lg border border-border/60 bg-black/10">
                  {#if block.language}
                    <div class="border-b border-border/50 px-3 py-1 font-mono text-xs text-on-surface-muted">
                      {block.language}
                    </div>
                  {/if}
                  <pre class="overflow-x-auto p-3 text-sm"><code>{block.text}</code></pre>
                </div>
              {/if}
            {/each}
          </div>
        {/if}
        </div>
      {:else if note.checkboxes}
        <ul class="space-y-2">
          {#each note.checkboxes as item, i}
            <li class="group flex items-center gap-2">
              <input
                type="checkbox"
                aria-label={`Mark ${item.text || 'checklist item'} ${item.checked ? 'incomplete' : 'complete'}`}
                checked={item.checked}
                onchange={() => handleCheckboxToggle(item.id, !item.checked)}
                class="w-4 h-4 rounded"
              />
              <input
                type="text"
                aria-label="Checklist item"
                value={item.text}
                oninput={(e) => handleCheckboxText(item.id, e.currentTarget.value)}
                onkeydown={(e) => handleCheckboxKeydown(e, i)}
                class="flex-1 bg-transparent text-on-surface outline-none checklist-input"
                placeholder="List item"
              />
              <button
                type="button"
                onclick={() => handleRemoveCheckboxItem(item.id)}
                class="p-1 text-on-surface-muted hover:text-danger opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:focus:opacity-100 transition-opacity"
                aria-label="Remove item"
              >
                <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M6 18L18 6M6 6l12 12"/></svg>
              </button>
            </li>
          {/each}
          <li>
            <button type="button" onclick={handleAddCheckboxItem} class="text-sm text-on-surface-muted hover:text-on-surface">
              + Add item
            </button>
          </li>
        </ul>
      {:else}
        <label for="edit-note-content" class="sr-only">Note content</label>
        <textarea
          id="edit-note-content"
          bind:value={content}
          oninput={handleContentChange}
          class="w-full min-h-[200px] bg-transparent text-on-surface resize-none outline-none"
          placeholder="Note content..."
        ></textarea>
      {/if}
      {#if showRendered}
        {#if note.labels?.length}
          <div class="mt-4 flex flex-wrap gap-1">
            {#each note.labels as label}
              <span class="rounded-full bg-black/10 px-2 py-0.5 text-xs text-on-surface-muted">{label}</span>
            {/each}
          </div>
        {/if}
      {:else}
        <label for="edit-note-labels" class="sr-only">Labels, separated by commas</label>
        <input
          id="edit-note-labels"
          bind:value={labelsText}
          onchange={handleLabelsChange}
          class="w-full mt-4 bg-transparent text-base sm:text-sm text-on-surface-muted outline-none"
          placeholder="Labels, separated by commas"
        />
      {/if}
      {#if !showRendered && unpreviewedLinks.length}
        <div class="mt-3 flex flex-wrap gap-1.5" aria-label="Note links">
          {#each unpreviewedLinks as link (link.href)}
            <!-- extractNoteLinks only emits absolute http(s) and mailto links. -->
            <!-- eslint-disable svelte/no-navigation-without-resolve -->
            <a
              href={link.href}
              target="_blank"
              rel="noopener noreferrer"
              class="inline-flex max-w-full items-center gap-1 rounded-full border border-border/50 bg-black/5 px-2.5 py-1 text-xs text-primary underline decoration-primary/50 hover:bg-black/10 hover:decoration-primary dark:bg-white/5 dark:hover:bg-white/10"
            >
              <svg class="h-3 w-3 shrink-0 text-on-surface-muted" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1h5"/></svg>
              <span class="truncate">{link.label}</span>
            </a>
            <!-- eslint-enable svelte/no-navigation-without-resolve -->
          {/each}
        </div>
      {/if}
      {#if linkPreviewItems.length}
        <div class="mt-4 grid gap-2">
          {#each linkPreviewItems as { url, preview } (url)}
            <LinkPreviewCard {url} {preview} variant="editor" />
          {/each}
        </div>
      {/if}
    </div>

    <!-- Toolbar -->
    <div class="flex items-center gap-1 p-3 border-t border-border/30">
      {#if !readOnly}
      <button
        onclick={() => noteStore.togglePin(note.id)}
        class="p-2 rounded-full hover:bg-black/10 text-on-surface-muted hover:text-on-surface transition-colors"
        title={note.pinned ? 'Unpin' : 'Pin'}
        aria-label={note.pinned ? 'Unpin' : 'Pin'}
      >
        <PinIcon filled={note.pinned} />
      </button>
      <div class="relative">
        <button
          onclick={() => showColorPicker = !showColorPicker}
          class="p-2 rounded-full hover:bg-black/10 text-on-surface-muted hover:text-on-surface transition-colors"
          title="Change color"
          aria-label="Change color"
        >
          <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M7 21a4 4 0 01-4-4V5a2 2 0 012-2h4a2 2 0 012 2v12a4 4 0 01-4 4zm0 0h12a2 2 0 002-2v-4a2 2 0 00-2-2h-2.343M11 7.343l1.657-1.657a2 2 0 012.828 0l2.829 2.829a2 2 0 010 2.828l-8.486 8.485M7 17h.01"/></svg>
        </button>
        {#if showColorPicker}
          <div class="absolute bottom-full left-0 mb-1 z-10">
            <ColorPicker
              selected={note.color ?? 'default'}
              onSelect={(color) => { noteStore.setColor(note.id, color); showColorPicker = false; }}
            />
          </div>
        {/if}
      </div>
      {#if !showRendered}<label
        class="p-2 rounded-full hover:bg-black/10 text-on-surface-muted hover:text-on-surface transition-colors cursor-pointer"
        title="Add attachment"
        aria-label="Add attachment"
      >
        <input
          type="file"
          class="sr-only"
          onchange={(event) => {
            const file = event.currentTarget.files?.[0];
            if (file) void noteStore.addAttachment(note.id, file);
            event.currentTarget.value = '';
          }}
        />
        <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M21.44 11.05l-9.19 9.19a6 6 0 01-8.49-8.49l9.19-9.19a4 4 0 015.66 5.66l-9.2 9.19a2 2 0 01-2.83-2.83l8.49-8.48"/></svg>
      </label>
      <button
        type="button"
        onclick={() => noteStore.toggleChecklist(note.id)}
        class="p-2 rounded-full hover:bg-black/10 text-on-surface-muted hover:text-on-surface transition-colors"
        title={note.checkboxes ? 'Convert to text' : 'Convert to checklist'}
        aria-label={note.checkboxes ? 'Convert to text' : 'Convert to checklist'}
      >
        <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4"/></svg>
      </button>{/if}
      <div class="relative">
        <button
          bind:this={shareButtonEl}
          onclick={() => void handleShare()}
          class="p-2 rounded-full hover:bg-black/10 text-on-surface-muted hover:text-on-surface transition-colors {showShareMenu ? 'bg-black/10' : ''}"
          title="Share note"
          aria-label="Share note"
          aria-haspopup="menu"
          aria-expanded={showShareMenu}
        >
          <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M8.684 13.342C8.886 12.938 9 12.482 9 12c0-.482-.114-.938-.316-1.342m0 2.684a3 3 0 110-2.684m0 2.684l6.632 3.316m-6.632-6l6.632-3.316m0 0a3 3 0 105.367-2.684 3 3 0 00-5.367 2.684zm0 9.316a3 3 0 105.368 2.684 3 3 0 00-5.368-2.684z"/></svg>
        </button>
        {#if showShareMenu}
          <div
            bind:this={shareMenuEl}
            class="absolute bottom-full right-0 z-30 mb-2 w-64 max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-border bg-surface text-on-surface shadow-xl"
            role="menu"
            aria-label="Share note options"
          >
            <div class="border-b border-border bg-surface-dim px-3 py-2.5">
              <p class="text-sm font-medium">Send a Markdown copy</p>
              <p class="mt-0.5 text-xs text-on-surface-muted">The destination receives plaintext.</p>
            </div>
            <div class="grid p-1.5 text-sm">
              <button
                type="button"
                role="menuitem"
                class="rounded-lg px-3 py-2 text-left hover:bg-surface-dim focus:bg-surface-dim"
                onclick={() => void handleOpenInObsidian()}
              >Open in Obsidian</button>
              <button
                type="button"
                role="menuitem"
                class="rounded-lg px-3 py-2 text-left hover:bg-surface-dim focus:bg-surface-dim"
                onclick={() => void copyShareValue(noteToShareMarkdown(note), 'Markdown copied')}
              >Copy as Markdown</button>
              <button
                type="button"
                role="menuitem"
                class="rounded-lg px-3 py-2 text-left hover:bg-surface-dim focus:bg-surface-dim"
                onclick={() => void copyShareValue(noteToShareText(note), 'Plain text copied')}
              >Copy as plain text</button>
              <button
                type="button"
                role="menuitem"
                class="rounded-lg px-3 py-2 text-left hover:bg-surface-dim focus:bg-surface-dim"
                onclick={handleDownloadMarkdown}
              >Download .md</button>
              <div class="my-1 border-t border-border"></div>
              <button
                type="button"
                role="menuitem"
                class="rounded-lg px-3 py-2 text-left text-on-surface-muted hover:bg-surface-dim focus:bg-surface-dim"
                onclick={() => void handleQuickSend()}
              >Copy unencrypted Quick Send link</button>
            </div>
          </div>
        {/if}
      </div>
      <button
        type="button"
        onclick={handleDelete}
        disabled={deleting}
        class="p-2 rounded-full hover:bg-black/10 text-danger transition-colors"
        title="Move to Trash"
        aria-label="Move to Trash"
      >
        <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"/></svg>
      </button>
      {/if}
      <span class="flex-1"></span>
      <button
        onclick={onClose}
        class="px-4 py-1.5 text-sm rounded-md hover:bg-black/10 text-on-surface transition-colors"
      >
        Close
      </button>
    </div>
  </div>
</div>

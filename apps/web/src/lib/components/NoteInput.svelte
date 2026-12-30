<script lang="ts">
  import { onDestroy, tick } from 'svelte';
  import { MAX_NOTE_ATTACHMENTS, type NoteColor } from '@unkeep/core';
  import { noteStore } from '$lib/noteStore.svelte';
  import { toastStore } from '$lib/toast.svelte';
  import { attachmentSizeError, isImageAttachment, safeAttachmentBlobType } from '$lib/attachments';
  import { extractPastedImages } from '$lib/clipboardPaste';
  import { colorMap } from '$lib/colors';
  import { isSaveChord, isTextEntryTarget } from '$lib/shortcuts';
  import AttachmentChip from './AttachmentChip.svelte';
  import ColorPicker from './ColorPicker.svelte';
  import PinIcon from './PinIcon.svelte';

  interface PendingAttachment {
    id: string;
    file: File;
    previewUrl: string;
  }

  interface DraftChecklistItem {
    id: string;
    text: string;
  }

  let expanded = $state(false);
  let content = $state('');
  let title = $state('');
  let pinned = $state(false);
  let color = $state<NoteColor>('default');
  let pendingAttachments = $state<PendingAttachment[]>([]);
  let pendingImages = $derived(
    pendingAttachments.filter(item => isImageAttachment({ mimeType: item.file.type })),
  );
  let pendingFiles = $derived(
    pendingAttachments
      .filter(item => !isImageAttachment({ mimeType: item.file.type }))
      .map(item => ({
        id: item.id,
        name: item.file.name,
        mimeType: item.file.type || 'application/octet-stream',
        size: item.file.size,
        url: item.previewUrl,
      })),
  );
  let saving = $state(false);
  let showColorPicker = $state(false);
  let listMode = $state(false);
  let checklistItems = $state<DraftChecklistItem[]>([]);
  let draftEl: HTMLDivElement | undefined = $state();
  let inputEl: HTMLTextAreaElement | undefined = $state();

  function clearPendingAttachments() {
    for (const item of pendingAttachments) URL.revokeObjectURL(item.previewUrl);
    pendingAttachments = [];
  }

  onDestroy(clearPendingAttachments);

  function createChecklistItem(text = ''): DraftChecklistItem {
    return { id: crypto.randomUUID(), text };
  }

  function setListMode(next: boolean) {
    if (next === listMode) return;
    if (next) {
      const lines = content.split('\n').filter(line => line.trim());
      checklistItems = (lines.length ? lines : ['']).map(line => createChecklistItem(line));
      content = '';
    } else {
      content = checklistItems.map(item => item.text).join('\n');
      checklistItems = [];
    }
    listMode = next;
  }

  function resetDraft() {
    content = '';
    title = '';
    pinned = false;
    color = 'default';
    showColorPicker = false;
    listMode = false;
    checklistItems = [];
  }

  async function focusListItem(index: number) {
    await tick();
    const inputs = draftEl?.querySelectorAll<HTMLInputElement>('[data-list-item-input]');
    if (!inputs?.length) return;
    const target = Math.max(0, Math.min(index, inputs.length - 1));
    inputs[target]?.focus();
  }

  async function focusContentInput() {
    await tick();
    inputEl?.focus();
  }

  function focusActiveInput() {
    if (listMode) void focusListItem(0);
    else void focusContentInput();
  }

  /** Expand the composer and put the cursor in it (also used by the `n` shortcut). */
  export async function focusInput() {
    if (listMode) setListMode(false);
    expanded = true;
    // Focus once the textarea mounts, before input events can reach the
    // title field; a timer could fire mid-typing and steal the text.
    await focusContentInput();
  }

  /** Expand the composer as a checklist (also used by the `l` shortcut). */
  export async function focusList() {
    expanded = true;
    setListMode(true);
    if (!checklistItems.length) checklistItems = [createChecklistItem()];
    await focusListItem(0);
  }

  function toggleListMode() {
    const next = !listMode;
    setListMode(next);
    if (next) void focusListItem(0);
    else void focusContentInput();
  }

  function addPendingFiles(files: readonly File[]) {
    const next: PendingAttachment[] = [];
    for (const file of files) {
      const sizeError = attachmentSizeError(file);
      if (sizeError) {
        toastStore.show(sizeError);
        continue;
      }
      if (pendingAttachments.length + next.length >= MAX_NOTE_ATTACHMENTS) {
        toastStore.show(`Notes can hold at most ${MAX_NOTE_ATTACHMENTS} attachments.`);
        break;
      }
      const previewUrl = URL.createObjectURL(
        new Blob([file], { type: safeAttachmentBlobType({ mimeType: file.type }) }),
      );
      next.push({ id: crypto.randomUUID(), file, previewUrl });
    }
    if (!next.length) return;
    pendingAttachments = [...pendingAttachments, ...next];
    if (!expanded) {
      expanded = true;
      void tick().then(() => inputEl?.focus());
    }
  }

  function removePendingAttachment(id: string) {
    const target = pendingAttachments.find(item => item.id === id);
    if (!target) return;
    // Keep focus inside the draft before removing a keyboard-activated button.
    focusActiveInput();
    URL.revokeObjectURL(target.previewUrl);
    pendingAttachments = pendingAttachments.filter(item => item.id !== id);
  }

  function handlePaste(event: ClipboardEvent) {
    if (saving || event.defaultPrevented) return;
    const images = extractPastedImages(event.clipboardData, {
      targetIsTextInput: isTextEntryTarget(event.target),
    });
    if (!images.length) return;
    event.preventDefault();
    addPendingFiles(images);
  }

  function hasDraftBody(): boolean {
    return listMode
      ? checklistItems.some(item => item.text.trim().length > 0)
      : content.trim().length > 0;
  }

  function draftChecklistItems(): { text: string }[] {
    return checklistItems
      .map(item => item.text.trim())
      .filter(text => text.length > 0)
      .map(text => ({ text }));
  }

  /** Create the note (when non-empty) and reset the draft; returns whether one was saved. */
  async function commitDraft(): Promise<boolean> {
    if (saving) return false;
    const trimmedContent = listMode ? '' : content.trim();
    const trimmedTitle = title.trim();
    const checkboxes = listMode ? draftChecklistItems() : [];
    const files = pendingAttachments.map(item => item.file);
    const hasDraft = Boolean(trimmedContent || trimmedTitle || checkboxes.length || files.length);
    if (!hasDraft) {
      resetDraft();
      return false;
    }
    const options = {
      pinned,
      color,
      // A list draft stays a checklist even with only a title, like Keep.
      ...(listMode ? { checkboxes } : {}),
    };
    if (!files.length) {
      // createNote writes the local working copy straight away (no debounce).
      noteStore.createNote(trimmedContent, trimmedTitle, options);
      resetDraft();
      return true;
    }
    saving = true;
    try {
      const created = await noteStore.createNoteWithAttachments(
        trimmedContent,
        trimmedTitle,
        files,
        options,
      );
      if (!created) return false;
      clearPendingAttachments();
      resetDraft();
      return true;
    } finally {
      saving = false;
    }
  }

  async function handleClose() {
    if (saving) return;
    const hadDraft = Boolean(hasDraftBody() || title.trim() || pendingAttachments.length);
    const saved = await commitDraft();
    if (!hadDraft || saved) expanded = false;
  }

  function insertChecklistItemAfter(index: number) {
    const nextItem = createChecklistItem();
    checklistItems = [
      ...checklistItems.slice(0, index + 1),
      nextItem,
      ...checklistItems.slice(index + 1),
    ];
    void focusListItem(index + 1);
  }

  function removeChecklistItemAt(index: number) {
    if (checklistItems.length <= 1) return;
    checklistItems = checklistItems.filter((_, itemIndex) => itemIndex !== index);
    void focusListItem(Math.max(0, index - 1));
  }

  function handleKeydown(e: KeyboardEvent, itemIndex?: number) {
    if (e.key === 'Escape' && showColorPicker) {
      showColorPicker = false;
      focusActiveInput();
      return;
    }
    if (isSaveChord(e)) {
      // Save and stay ready for the next paste: the composer stays open, empty and focused.
      e.preventDefault();
      const wasList = listMode;
      void commitDraft().then((saved) => {
        if (!saved) return;
        // Stay in the mode the user was typing in, ready for the next one.
        if (wasList) void focusList();
        else void focusContentInput();
      });
      return;
    }
    if (itemIndex !== undefined && !e.isComposing) {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        insertChecklistItemAfter(itemIndex);
        return;
      }
      if (
        e.key === 'Backspace'
        && checklistItems.length > 1
        && checklistItems[itemIndex]?.text === ''
      ) {
        e.preventDefault();
        removeChecklistItemAt(itemIndex);
        return;
      }
    }
    if (e.key === 'Escape') {
      void handleClose().then(() => {
        if (listMode) draftEl?.querySelector<HTMLInputElement>('[data-list-item-input]')?.blur();
        else inputEl?.blur();
      });
    }
  }
</script>

<div class="mx-auto mb-8 max-w-2xl sm:mb-12" onpaste={handlePaste}>
  <div
    class="relative rounded-lg border border-border bg-surface shadow-sm transition-all duration-150"
    class:shadow-md={expanded}
    style={expanded && color !== 'default' ? `background-color: ${colorMap[color]}` : undefined}
  >
    {#if expanded}
      <div
        bind:this={draftEl}
        onfocusout={(e) => {
          // Stay open while focus moves between the draft's own fields and controls.
          if (e.relatedTarget instanceof Node && draftEl?.contains(e.relatedTarget)) return;
          const left = e.target;
          void tick().then(() => {
            // Switching between text and list, or removing a list item, unmounts the
            // focused field; that is not the user leaving the draft.
            if (left instanceof Node && !left.isConnected) return;
            if (saving) return;
            // An empty draft stays put: collapsing it on mousedown would shift the
            // grid under the pointer and swallow the click that caused the blur.
            if (!hasDraftBody() && !title.trim() && !pinned && color === 'default' && !pendingAttachments.length) return;
            void handleClose();
          });
        }}
      >
        {#if pendingImages.length}
          <div class="grid grid-cols-2 gap-2 px-4 pt-3">
            {#each pendingImages as attachment (attachment.id)}
              <figure class="group/attachment relative overflow-hidden rounded">
                <img
                  src={attachment.previewUrl}
                  alt={attachment.file.name}
                  class="max-h-48 w-full object-cover"
                />
                <button
                  type="button"
                  onmousedown={(e) => e.preventDefault()}
                  onclick={() => removePendingAttachment(attachment.id)}
                  disabled={saving}
                  class="absolute right-2 top-2 grid h-8 w-8 place-items-center rounded-full bg-black/65 text-white opacity-80 hover:opacity-100 focus:opacity-100 disabled:opacity-40"
                  aria-label={`Remove ${attachment.file.name}`}
                  title={`Remove ${attachment.file.name}`}
                >
                  <svg class="h-4 w-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 18L18 6M6 6l12 12"/></svg>
                </button>
              </figure>
            {/each}
          </div>
        {/if}
        {#if pendingFiles.length}
          <div class="grid gap-2 px-4 pt-3">
            {#each pendingFiles as attachment (attachment.id)}
              <AttachmentChip
                {attachment}
                onRemove={() => removePendingAttachment(attachment.id)}
              />
            {/each}
          </div>
        {/if}
        <label for="new-note-title" class="sr-only">Note title</label>
        <input
          id="new-note-title"
          type="text"
          bind:value={title}
          placeholder="Title"
          onkeydown={handleKeydown}
          class="w-full px-4 pt-3 bg-transparent text-on-surface font-medium placeholder:text-on-surface-muted outline-none rounded-t-lg"
        />
        {#if listMode}
          <div class="space-y-1 px-4 pb-1 pt-1">
            {#each checklistItems as item, index (item.id)}
              <div class="flex items-center gap-3">
                <input
                  type="checkbox"
                  disabled
                  aria-hidden="true"
                  tabindex="-1"
                  class="h-4 w-4 shrink-0 rounded"
                />
                <input
                  type="text"
                  aria-label="List item"
                  placeholder="List item"
                  bind:value={item.text}
                  data-list-item-input
                  onkeydown={(e) => handleKeydown(e, index)}
                  class="flex-1 bg-transparent text-on-surface placeholder:text-on-surface-muted outline-none"
                />
              </div>
            {/each}
          </div>
        {:else}
          <label for="new-note-content" class="sr-only">Note content</label>
          <textarea
            id="new-note-content"
            bind:this={inputEl}
            bind:value={content}
            onkeydown={handleKeydown}
            placeholder="Take a note..."
            rows="3"
            class="w-full p-4 pb-1 bg-transparent text-on-surface placeholder:text-on-surface-muted resize-none outline-none rounded-t-lg"
          ></textarea>
        {/if}
        <div class="flex items-center gap-1 px-2 pb-2">
          <button
            type="button"
            onmousedown={(e) => e.preventDefault()}
            onclick={() => pinned = !pinned}
            class="p-2 rounded-full hover:bg-black/10 dark:hover:bg-white/10 text-on-surface-muted hover:text-on-surface transition-colors"
            title={pinned ? 'Unpin' : 'Pin'}
            aria-label={pinned ? 'Unpin' : 'Pin'}
            aria-pressed={pinned}
          >
            <PinIcon filled={pinned} />
          </button>
          <button
            type="button"
            onmousedown={(e) => e.preventDefault()}
            onclick={toggleListMode}
            class="p-2 rounded-full hover:bg-black/10 dark:hover:bg-white/10 text-on-surface-muted hover:text-on-surface transition-colors"
            title={listMode ? 'Hide checkboxes' : 'Show checkboxes'}
            aria-label={listMode ? 'Hide checkboxes' : 'Show checkboxes'}
            aria-pressed={listMode}
          >
            <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4"/></svg>
          </button>
          <label
            class="p-2 rounded-full hover:bg-black/10 dark:hover:bg-white/10 text-on-surface-muted hover:text-on-surface transition-colors cursor-pointer"
            title="Add attachment"
            aria-label="Add attachment"
          >
            <input
              type="file"
              class="sr-only"
              onchange={(event) => {
                const input = event.currentTarget;
                const files = input.files ? [...input.files] : [];
                if (files.length) addPendingFiles(files);
                input.value = '';
              }}
            />
            <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M21.44 11.05l-9.19 9.19a6 6 0 01-8.49-8.49l9.19-9.19a4 4 0 015.66 5.66l-9.2 9.19a2 2 0 01-2.83-2.83l8.49-8.48"/></svg>
          </label>
          <button
            type="button"
            onmousedown={(e) => e.preventDefault()}
            onclick={() => showColorPicker = !showColorPicker}
            class="p-2 rounded-full hover:bg-black/10 dark:hover:bg-white/10 text-on-surface-muted hover:text-on-surface transition-colors"
            title="Change color"
            aria-label="Change color"
            aria-expanded={showColorPicker}
          >
            <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M7 21a4 4 0 01-4-4V5a2 2 0 012-2h4a2 2 0 012 2v12a4 4 0 01-4 4zm0 0h12a2 2 0 002-2v-4a2 2 0 00-2-2h-2.343M11 7.343l1.657-1.657a2 2 0 012.828 0l2.829 2.829a2 2 0 010 2.828l-8.486 8.485M7 17h.01"/></svg>
          </button>
          <span class="flex-1"></span>
          <button
            type="button"
            onmousedown={(e) => e.preventDefault()}
            onclick={() => { void handleClose().then(() => inputEl?.blur()); }}
            disabled={saving}
            class="px-4 py-1.5 text-sm text-on-surface-muted hover:text-on-surface rounded hover:bg-surface-dim transition-colors disabled:opacity-50"
          >{saving ? 'Saving…' : 'Close'}</button>
        </div>
        {#if showColorPicker}
          <!-- Keep focus in the draft so picking a colour does not close it. -->
          <!-- svelte-ignore a11y_no_static_element_interactions -->
          <div
            class="absolute left-2 top-full mt-1 z-30"
            onmousedown={(e) => e.preventDefault()}
            onkeydown={handleKeydown}
          >
            <ColorPicker
              selected={color}
              onSelect={(next) => { color = next; showColorPicker = false; focusActiveInput(); }}
            />
          </div>
        {/if}
      </div>
    {:else}
      <div class="flex items-center">
        <button
          type="button"
          aria-label="Create a new note"
          onclick={focusInput}
          class="flex-1 cursor-text rounded-l-lg p-4 text-left text-on-surface-muted"
        >
          Take a note...
        </button>
      </div>
    {/if}
  </div>
</div>

<script lang="ts">
  import { onDestroy, tick } from 'svelte';
  import { MAX_NOTE_ATTACHMENTS, type NoteColor } from '@unkeep/core';
  import { noteStore } from '$lib/noteStore.svelte';
  import { toastStore } from '$lib/toast.svelte';
  import { attachmentSizeError, safeAttachmentBlobType } from '$lib/attachments';
  import { extractPastedImages } from '$lib/clipboardPaste';
  import { colorMap } from '$lib/colors';
  import { isSaveChord, isTextEntryTarget } from '$lib/shortcuts';
  import ColorPicker from './ColorPicker.svelte';
  import PinIcon from './PinIcon.svelte';

  interface PendingAttachment {
    id: string;
    file: File;
    previewUrl: string;
  }

  let expanded = $state(false);
  let content = $state('');
  let title = $state('');
  let pinned = $state(false);
  let color = $state<NoteColor>('default');
  let pendingAttachments = $state<PendingAttachment[]>([]);
  let saving = $state(false);
  let showColorPicker = $state(false);
  let draftEl: HTMLDivElement | undefined = $state();
  let inputEl: HTMLTextAreaElement | undefined = $state();

  function clearPendingAttachments() {
    for (const item of pendingAttachments) URL.revokeObjectURL(item.previewUrl);
    pendingAttachments = [];
  }

  onDestroy(clearPendingAttachments);

  /** Expand the composer and put the cursor in it (also used by the `n` shortcut). */
  export async function focusInput() {
    expanded = true;
    // Focus once the textarea mounts, before input events can reach the
    // title field; a timer could fire mid-typing and steal the text.
    await tick();
    inputEl?.focus();
  }

  function addPendingImages(files: readonly File[]) {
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
    inputEl?.focus();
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
    addPendingImages(images);
  }

  /** Create the note (when non-empty) and reset the draft; returns whether one was saved. */
  async function commitDraft(): Promise<boolean> {
    if (saving) return false;
    const trimmedContent = content.trim();
    const trimmedTitle = title.trim();
    const files = pendingAttachments.map(item => item.file);
    const hasDraft = Boolean(trimmedContent || trimmedTitle || files.length);
    if (!hasDraft) {
      pinned = false;
      color = 'default';
      showColorPicker = false;
      return false;
    }
    if (!files.length) {
      // createNote writes the local working copy straight away (no debounce).
      noteStore.createNote(trimmedContent, trimmedTitle, { pinned, color });
      content = '';
      title = '';
      pinned = false;
      color = 'default';
      showColorPicker = false;
      return true;
    }
    saving = true;
    try {
      const created = await noteStore.createNoteWithAttachments(
        trimmedContent,
        trimmedTitle,
        files,
        { pinned, color },
      );
      if (!created) return false;
      content = '';
      title = '';
      clearPendingAttachments();
      pinned = false;
      color = 'default';
      showColorPicker = false;
      return true;
    } finally {
      saving = false;
    }
  }

  async function handleClose() {
    if (saving) return;
    const hadDraft = Boolean(content.trim() || title.trim() || pendingAttachments.length);
    const saved = await commitDraft();
    if (!hadDraft || saved) expanded = false;
  }

  function handleKeydown(e: KeyboardEvent) {
    if (e.key === 'Escape' && showColorPicker) {
      showColorPicker = false;
      inputEl?.focus();
      return;
    }
    if (isSaveChord(e)) {
      // Save and stay ready for the next paste: the composer stays open, empty and focused.
      e.preventDefault();
      void commitDraft().then((saved) => {
        if (saved) inputEl?.focus();
      });
      return;
    }
    if (e.key === 'Escape') {
      void handleClose().then(() => inputEl?.blur());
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
          if (saving) return;
          // An empty draft stays put: collapsing it on mousedown would shift the
          // grid under the pointer and swallow the click that caused the blur.
          if (!content.trim() && !title.trim() && !pinned && color === 'default' && !pendingAttachments.length) return;
          void handleClose();
        }}
      >
        {#if pendingAttachments.length}
          <div class="grid grid-cols-2 gap-2 px-4 pt-3">
            {#each pendingAttachments as attachment (attachment.id)}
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
        <label for="new-note-title" class="sr-only">Note title</label>
        <input
          id="new-note-title"
          type="text"
          bind:value={title}
          placeholder="Title"
          onkeydown={handleKeydown}
          class="w-full px-4 pt-3 bg-transparent text-on-surface font-medium placeholder:text-on-surface-muted outline-none rounded-t-lg"
        />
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
              onSelect={(next) => { color = next; showColorPicker = false; inputEl?.focus(); }}
            />
          </div>
        {/if}
      </div>
    {:else}
      <button
        type="button"
        aria-label="Create a new note"
        onclick={focusInput}
        class="w-full cursor-text rounded-lg p-4 text-left text-on-surface-muted"
      >
        Take a note...
      </button>
    {/if}
  </div>
</div>

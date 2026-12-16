<script lang="ts">
  import { parseMarkdown, type MarkdownInline } from '$lib/markdown';
  import LinkedText from './LinkedText.svelte';

  let { content, compact = false }: { content: string; compact?: boolean } = $props();

  let blocks = $derived(parseMarkdown(content));

  // A note card opens the editor on click/Enter — following a Markdown link must not also open it.
  function stopActivation(event: MouseEvent | KeyboardEvent) {
    if (event instanceof KeyboardEvent && event.key !== 'Enter') return;
    event.stopPropagation();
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
        class="pointer-events-auto text-primary underline underline-offset-2 hover:no-underline"
        onclick={stopActivation}
        onkeydown={stopActivation}
      >{inline.text}</a>
      <!-- eslint-enable svelte/no-navigation-without-resolve -->
    {/if}
  {/each}
{/snippet}

<div>
  {#each blocks as block}
    {#if block.type === 'heading'}
      <svelte:element
        this={`h${block.level}`}
        class="font-semibold leading-tight first:mt-0"
        class:mb-1={compact}
        class:mt-2={compact}
        class:mb-2={!compact}
        class:mt-4={!compact}
        class:text-base={compact && block.level === 1}
        class:text-sm={compact && block.level > 1}
        class:text-2xl={!compact && block.level === 1}
        class:text-xl={!compact && block.level === 2}
        class:text-lg={!compact && block.level >= 3}
      >{@render renderInline(block.content)}</svelte:element>
    {:else if block.type === 'paragraph'}
      <p class="first:mt-0" class:my-1={compact} class:leading-snug={compact} class:my-2={!compact} class:leading-relaxed={!compact}>
        {@render renderInline(block.content)}
      </p>
    {:else if block.type === 'list' && block.ordered}
      <ol
        start={block.start}
        class="list-decimal first:mt-0"
        class:my-1={compact}
        class:space-y-0.5={compact}
        class:pl-5={compact}
        class:my-2={!compact}
        class:space-y-1={!compact}
        class:pl-6={!compact}
      >
        {#each block.items as item}
          <li>{@render renderInline(item)}</li>
        {/each}
      </ol>
    {:else if block.type === 'list'}
      <ul
        class="list-disc first:mt-0"
        class:my-1={compact}
        class:space-y-0.5={compact}
        class:pl-5={compact}
        class:my-2={!compact}
        class:space-y-1={!compact}
        class:pl-6={!compact}
      >
        {#each block.items as item}
          <li>{@render renderInline(item)}</li>
        {/each}
      </ul>
    {:else if block.type === 'codeBlock'}
      <div
        class="overflow-hidden rounded-lg border border-border/60 bg-black/10"
        class:my-1.5={compact}
        class:my-3={!compact}
      >
        {#if block.language}
          <div class="border-b border-border/50 px-3 py-1 font-mono text-xs text-on-surface-muted">
            {block.language}
          </div>
        {/if}
        <pre class="overflow-x-auto" class:p-2={compact} class:p-3={!compact} class:text-xs={compact} class:text-sm={!compact}><code>{block.text}</code></pre>
      </div>
    {/if}
  {/each}
</div>

<script lang="ts">
  let { checked, class: className = '' }: { checked: boolean; class?: string } = $props();
</script>

<span
  class="inline-flex shrink-0 items-center justify-center {className}"
  role="img"
  aria-label={checked ? 'Checked' : 'Not checked'}
>
  <svg class="h-4 w-4" viewBox="0 0 16 16" fill="none" aria-hidden="true">
    {#if checked}
      <rect
        x="1.25"
        y="1.25"
        width="13.5"
        height="13.5"
        rx="3"
        class="fill-primary stroke-primary"
        stroke-width="1.5"
      />
      <path
        d="M4.25 8.2 6.8 10.7 11.8 5.6"
        class="stroke-on-primary"
        stroke-width="1.8"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    {:else}
      <rect
        x="1.25"
        y="1.25"
        width="13.5"
        height="13.5"
        rx="3"
        class="stroke-current opacity-50"
        stroke-width="1.5"
      />
    {/if}
  </svg>
</span>

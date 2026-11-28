<script lang="ts">
  /** Monochrome 20px glyphs for subapp sources and shell actions (spec §3.1 channel 2). Decorative. */
  const { name, size = 20 }: { name: string; size?: number } = $props();
</script>

<svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
  {#if name === 'contacts'}
    <circle cx="12" cy="8" r="3.5" /><path d="M5 20c.8-3.6 3.6-5.5 7-5.5s6.2 1.9 7 5.5" />
  {:else if name === 'eatwell'}
    <path d="M7 3v8M5 3v5a2 2 0 0 0 4 0V3M7 11v10" /><path d="M17 21V3c-2.2 1.2-3 3.6-3 6.5V13h3" />
  {:else if name === 'weather'}
    <path d="M7 18h10a4 4 0 0 0 .5-8 5.5 5.5 0 0 0-10.6 1.5A3.3 3.3 0 0 0 7 18Z" />
  {:else if name === 'news'}
    <path d="M5 5h11v14H6a1 1 0 0 1-1-1V5Z" /><path d="M16 9h3v9a1 1 0 0 1-1 1h-2" /><path d="M8 9h5M8 12h5M8 15h3" />
  {:else if name === 'activity'}
    <path d="M3 12h4l2.5-6 4 12 2.5-6H21" />
  {:else if name === 'calendar'}
    <rect x="4" y="5" width="16" height="15" rx="2" /><path d="M4 10h16M9 3v4M15 3v4" />
  {:else if name === 'focus'}
    <circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="3" />
  {:else if name === 'chevron'}
    <path d="m9 6 6 6-6 6" />
  {:else if name === 'check'}
    <path d="m5 12.5 4.5 4.5L19 7.5" />
  {:else if name === 'settings'}
    <circle cx="12" cy="12" r="3" /><path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M5.6 18.4l1.8-1.8M16.6 7.4l1.8-1.8" />
  {:else if name === 'sync'}
    <path d="M20 11a8 8 0 0 0-14.6-4.5M4 13a8 8 0 0 0 14.6 4.5" /><path d="M5 3v4h4M19 21v-4h-4" />
  {:else}
    <rect x="4" y="4" width="7" height="7" rx="1.5" /><rect x="13" y="4" width="7" height="7" rx="1.5" /><rect x="4" y="13" width="7" height="7" rx="1.5" /><rect x="13" y="13" width="7" height="7" rx="1.5" />
  {/if}
</svg>

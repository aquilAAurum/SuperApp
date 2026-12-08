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
  {:else if name === 'news' || name === 'aerie'}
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
  {:else if name === 'message'}
    <path d="M5 5h14a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H10l-4 3v-3H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Z" />
  {:else if name === 'phone'}
    <path d="M6.5 3.5h3l1.5 4-2 1.3a10 10 0 0 0 6.2 6.2l1.3-2 4 1.5v3a2 2 0 0 1-2.2 2A16.5 16.5 0 0 1 4.5 5.7a2 2 0 0 1 2-2.2Z" />
  {:else if name === 'mail'}
    <rect x="3.5" y="5.5" width="17" height="13" rx="1.5" /><path d="m4 7 8 6 8-6" />
  {:else if name === 'inbox'}
    <path d="M4 13.5 6.5 5h11l2.5 8.5V19a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-5.5Z" /><path d="M4 13.5h4.5l1.5 2.5h4l1.5-2.5H20" />
  {:else if name === 'sun'}
    <circle cx="12" cy="12" r="4" /><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4" />
  {:else if name === 'cloud'}
    <path d="M7 18h10a4 4 0 0 0 .5-8 5.5 5.5 0 0 0-10.6 1.5A3.3 3.3 0 0 0 7 18Z" />
  {:else if name === 'rain'}
    <path d="M7 14h10a3.5 3.5 0 0 0 .5-7 5.5 5.5 0 0 0-10.6 1.2A3 3 0 0 0 7 14Z" /><path d="M8 17l-1 3M12 17l-1 3M16 17l-1 3" />
  {:else if name === 'snow'}
    <path d="M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9" /><path d="m9.5 4.5 2.5 2 2.5-2M9.5 19.5l2.5-2 2.5 2" />
  {:else if name === 'wind'}
    <path d="M3 9h11a3 3 0 1 0-3-3M3 15h15a3 3 0 1 1-3 3M3 12h7" />
  {:else if name === 'storm'}
    <path d="M7 14h10a3.5 3.5 0 0 0 .5-7 5.5 5.5 0 0 0-10.6 1.2A3 3 0 0 0 7 14Z" /><path d="m12.5 14-2.5 4h3.5l-2 3.5" />
  {:else if name === 'warning'}
    <path d="M12 4 21 19.5H3L12 4Z" /><path d="M12 10v4.5M12 17v.5" />
  {:else if name === 'storm-warning'}
    <path d="M12 4 21 19.5H3L12 4Z" fill="currentColor" /><path d="M12 10v4.5M12 17v.5" stroke="var(--color-surface-raised, #fff)" />
  {:else if name === 'star'}
    <path d="m12 3.5 2.4 5.3 5.8.6-4.3 3.9 1.2 5.7L12 16l-5.1 3 1.2-5.7-4.3-3.9 5.8-.6L12 3.5Z" />
  {:else if name === 'aurora'}
    <path d="M3 18c3-1 4-5 6-9s4-5 6-1 3 8 6 10" /><path d="M7 20c2.5-.6 3.5-3.5 5-6.5M15 20c1.5-.4 2.5-2 3.5-4" />
  {:else if name === 'user'}
    <circle cx="12" cy="8.5" r="3.5" /><path d="M5 20c.8-3.6 3.6-5.5 7-5.5s6.2 1.9 7 5.5" />
  {:else if name === 'external'}
    <path d="M14 4h6v6M20 4l-9 9" /><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />
  {:else if name === 'drive'}
    <circle cx="12" cy="13" r="7.5" /><path d="M12 8.5V13l3 2M9.5 3h5" />
  {:else if name === 'eye'}
    <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" /><circle cx="12" cy="12" r="3" />
  {:else if name === 'eye-off'}
    <path d="M9.9 5.8A9.5 9.5 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a16 16 0 0 1-2.7 3.5M6.3 7.4A16 16 0 0 0 2.5 12S6 18.5 12 18.5c1.5 0 2.8-.4 4-1" /><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2M3 3l18 18" />
  {:else if name === 'meal'}
    <path d="M7 3v8M5 3v5a2 2 0 0 0 4 0V3M7 11v10" /><path d="M17 21V3c-2.2 1.2-3 3.6-3 6.5V13h3" />
  {:else if name === 'compass'}
    <circle cx="12" cy="12" r="8.5" /><path d="m15.5 8.5-2 5-5 2 2-5 5-2Z" />
  {:else if name === 'sync'}
    <path d="M20 11a8 8 0 0 0-14.6-4.5M4 13a8 8 0 0 0 14.6 4.5" /><path d="M5 3v4h4M19 21v-4h-4" />
  {:else}
    <rect x="4" y="4" width="7" height="7" rx="1.5" /><rect x="13" y="4" width="7" height="7" rx="1.5" /><rect x="4" y="13" width="7" height="7" rx="1.5" /><rect x="13" y="13" width="7" height="7" rx="1.5" />
  {/if}
</svg>

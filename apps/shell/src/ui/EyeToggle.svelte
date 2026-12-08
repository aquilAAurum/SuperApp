<script lang="ts">
  /**
   * The one hide/show control (SA-2026-017 CA-5, D03 §B.1): a 48 px eye button. `hidden` is the state
   * of the thing, so aria-pressed is true when it is hidden and the label names the action.
   */
  import Glyph from './Glyph.svelte';

  const {
    name,
    hidden,
    onToggle,
    id,
    testid,
    disabled = false,
  }: { name: string; hidden: boolean; onToggle: () => void; id?: string; testid?: string; disabled?: boolean } = $props();
</script>

<button
  type="button"
  class="eye"
  {id}
  data-testid={testid}
  aria-pressed={hidden}
  aria-disabled={disabled ? 'true' : undefined}
  aria-label={hidden ? `Show ${name}` : `Hide ${name}`}
  onclick={() => {
    if (!disabled) onToggle();
  }}
>
  <Glyph name={hidden ? 'eye-off' : 'eye'} size={24} />
</button>

<style>
  .eye {
    flex: none;
    display: inline-grid;
    place-items: center;
    min-width: var(--tap-target);
    min-height: var(--tap-target);
    padding: 0;
    border: 0;
    border-radius: var(--radius-md);
    background: transparent;
    color: var(--color-text);
  }
  .eye[aria-pressed='true'] {
    color: var(--color-text-muted);
  }
  .eye[aria-disabled='true'] {
    cursor: not-allowed;
    opacity: 0.6;
  }
  .eye:focus-visible {
    outline: 2px solid var(--color-focus, var(--color-accent));
    outline-offset: 2px;
  }
</style>

<script lang="ts">
  import { dismissToast, toasts } from './store.ts';
</script>

<!-- CORE-24: non-blocking feedback in an aria-live region. -->
<div class="toasts" role="status" aria-live="polite" data-testid="toasts">
  {#each $toasts as t (t.id)}
    <div class="toast" class:error={t.kind === 'error'}>
      <span>{t.text}</span>
      {#if t.action}
        <button
          type="button"
          class="act"
          onclick={() => {
            t.action!.run();
            dismissToast(t.id);
          }}>{t.action.label}</button
        >
      {/if}
    </div>
  {/each}
</div>

<style>
  .toasts {
    position: fixed;
    left: var(--space-4);
    right: var(--space-4);
    bottom: calc(var(--space-4) + var(--inset-bottom));
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    pointer-events: none;
  }
  .toast {
    padding: var(--space-3) var(--space-4);
    border-radius: var(--radius-sm);
    background: var(--color-text);
    color: var(--color-bg);
    box-shadow: var(--shadow-raised);
  }
  .toast {
    display: flex;
    align-items: center;
    gap: var(--space-3);
  }
  .toast span {
    flex: 1;
  }
  .act {
    pointer-events: auto;
    min-height: 40px;
    border: 0;
    background: none;
    color: inherit;
    font-weight: var(--weight-semibold);
    text-decoration: underline;
  }
  .toast.error {
    background: var(--color-danger);
    color: var(--color-surface);
  }
</style>

// Home Director (SA-2026-018): UI lands in a later P3-1 slice. S1 ships the pure engines only.
export {};
const statusEl = document.getElementById('status');
if (statusEl) statusEl.textContent = 'Home Director is coming soon.';
document.getElementById('main')?.removeAttribute('aria-busy');

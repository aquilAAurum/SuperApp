import { describe, expect, it } from 'vitest';
import { filesHandlers, type FileRecord, type FilesPort } from './handlers.ts';
import { manifest, quietLogger } from '../test-helpers.ts';

function setup() {
  const store = new Map<string, FileRecord & { data: string }>();
  const shared: unknown[] = [];
  let picked: { name: string; mime: string; size: number; dataBase64: string }[] = [];
  const port: FilesPort = {
    pick: async () => picked,
    upload: async (appId, f) => {
      const id = `file${String(store.size + 1).padStart(11, '0')}`;
      store.set(id, { id, name: f.name, mime: f.mime, size: atob(f.dataBase64).length, sourceApp: appId, data: f.dataBase64 });
      return { id, name: f.name, mime: f.mime, size: atob(f.dataBase64).length };
    },
    record: async (id) => store.get(id) ?? null,
    download: async (r) => store.get(r.id)!.data,
    signedUrl: async (r) => ({ url: `https://pc.ts.net/api/files/core_files/${r.id}/x?token=t`, expiresAt: '2026-11-29T12:02:00.000Z' }),
    share: async (s) => {
      shared.push(s);
      return true;
    },
  };
  const { logger, lines } = quietLogger();
  const h = filesHandlers(port, logger);
  const ctx = (appId: string) => ({ appId, manifest: manifest({ id: appId }) });
  return { h, ctx, store, shared, lines, setPicked: (p: typeof picked) => (picked = p) };
}

describe('files.* and nav.share (SA-2026-004 S4)', () => {
  it('picks within limits and logs counts only', async () => {
    const { h, ctx, setPicked, lines } = setup();
    setPicked([
      { name: 'receipt.jpg', mime: 'image/jpeg', size: 1000, dataBase64: 'AA==' },
      { name: 'huge.mov', mime: 'video/quicktime', size: 30 * 1024 * 1024, dataBase64: 'AA==' },
    ]);
    const r = (await h['files.pick']!(ctx('eatwell'), { accept: ['image/*'], multiple: true })) as { files: unknown[]; skipped: number };
    expect(r.files).toHaveLength(1);
    expect(r.skipped).toBe(1);
    expect(JSON.stringify(lines)).not.toContain('receipt');
    await expect(h['files.pick']!(ctx('eatwell'), { accept: ['<script>'] })).rejects.toMatchObject({ code: 'INVALID_PARAMS' });
  });

  it('uploads, then gets and links only the uploading app’s own files', async () => {
    const { h, ctx } = setup();
    const up = (await h['files.upload']!(ctx('eatwell'), { name: 'plate.jpg', mime: 'image/jpeg', dataBase64: btoa('jpeg-bytes') })) as { id: string; size: number };
    expect(up.size).toBe(10);
    expect(await h['files.get']!(ctx('eatwell'), { id: up.id })).toMatchObject({ name: 'plate.jpg', dataBase64: btoa('jpeg-bytes') });
    expect(await h['files.getUrl']!(ctx('eatwell'), { id: up.id })).toMatchObject({ url: expect.stringContaining('token=') });
    await expect(h['files.get']!(ctx('contacts'), { id: up.id })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(h['files.getUrl']!(ctx('contacts'), { id: up.id })).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('refuses oversized or non-base64 uploads, and shares only https links', async () => {
    const { h, ctx, shared } = setup();
    await expect(h['files.upload']!(ctx('eatwell'), { name: 'x', mime: 'text/plain', dataBase64: 'A'.repeat(36 * 1024 * 1024) })).rejects.toMatchObject({ code: 'INVALID_PARAMS' });
    await expect(h['files.upload']!(ctx('eatwell'), { name: 'x', mime: 'text/plain', dataBase64: '<<<>>>' })).rejects.toMatchObject({ code: 'INVALID_PARAMS' });
    await expect(h['nav.share']!(ctx('eatwell'), { url: 'javascript:alert(1)' })).rejects.toMatchObject({ code: 'INVALID_PARAMS' });
    expect(await h['nav.share']!(ctx('eatwell'), { title: 'Dinner', text: 'Chicken stir-fry recipe' })).toEqual({ shared: true });
    expect(shared).toEqual([{ title: 'Dinner', text: 'Chicken stir-fry recipe', url: undefined }]);
  });
});

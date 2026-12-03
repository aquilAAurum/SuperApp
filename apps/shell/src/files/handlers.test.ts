import { describe, expect, it } from 'vitest';
import { filesHandlers, type FileRecord, type FilesPort } from './handlers.ts';
import { base64Size, MAX_FILE_BYTES } from './rules.ts';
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

  it('tells the owner when a picked file is over 25 MiB instead of silently picking nothing (P2-1)', async () => {
    const MB = 1024 * 1024;
    const told: [string, number][] = [];
    const port = { pick: async () => [
      { name: 'clip.mov', mime: 'video/quicktime', size: 26 * MB, dataBase64: '' },
      { name: 'note.txt', mime: 'text/plain', size: 4, dataBase64: 'AAAA' },
    ] } as unknown as FilesPort;
    const { logger, lines } = quietLogger();
    const h = filesHandlers(port, logger, { tooLarge: (appId, n) => told.push([appId, n]) });
    const ctx = { appId: 'hello', manifest: manifest({ id: 'hello' }) };
    const r = (await h['files.pick']!(ctx, { multiple: true })) as { files: { name: string }[]; skipped: number };
    expect(r.files.map((f) => f.name)).toEqual(['note.txt']);
    expect(r.skipped).toBe(1);
    expect(told).toEqual([['hello', 1]]);
    // Exactly 25 MiB fits; one byte more does not.
    const edge = filesHandlers({ pick: async () => [{ name: 'a', mime: 'x/y', size: MAX_FILE_BYTES, dataBase64: '' }, { name: 'b', mime: 'x/y', size: MAX_FILE_BYTES + 1, dataBase64: '' }] } as unknown as FilesPort, logger, { tooLarge: (appId, n) => told.push([appId, n]) });
    expect(((await edge['files.pick']!(ctx, { multiple: true })) as { files: { name: string }[] }).files.map((f) => f.name)).toEqual(['a']);
    expect(told.at(-1)).toEqual(['hello', 1]);
    expect(JSON.stringify(lines)).not.toContain('clip.mov');
  });

  it('accepts a 24 MB upload and refuses a 26 MB one with a clear error (P2-1 boundary)', async () => {
    const { h, ctx } = setup();
    const MB = 1024 * 1024;
    /** Valid base64 (with padding) of a file of `bytes` bytes. */
    const b64 = (bytes: number) => 'A'.repeat(4 * Math.floor(bytes / 3)) + ['', 'AA==', 'AAA='][bytes % 3];
    const sizes: number[] = [];
    // Only upload is reached; it records the size without decoding 33 MB of base64.
    const port = {
      upload: async (_appId: string, f: { dataBase64: string }) => {
        sizes.push(base64Size(f.dataBase64));
        return { id: 'file00000000001', name: 'v.mp4', mime: 'video/mp4', size: sizes.at(-1)! };
      },
    } as unknown as FilesPort;
    const hh = filesHandlers(port, quietLogger().logger);
    expect(await hh['files.upload']!(ctx('eatwell'), { name: 'v.mp4', mime: 'video/mp4', dataBase64: b64(24 * MB) })).toMatchObject({ size: 24 * MB });
    expect(await hh['files.upload']!(ctx('eatwell'), { name: 'v.mp4', mime: 'video/mp4', dataBase64: b64(MAX_FILE_BYTES) })).toMatchObject({ size: MAX_FILE_BYTES });
    await expect(h['files.upload']!(ctx('eatwell'), { name: 'v.mp4', mime: 'video/mp4', dataBase64: b64(26 * MB) })).rejects.toMatchObject({
      code: 'INVALID_PARAMS',
      message: 'Files are limited to 25 MB (26,214,400 bytes).',
    });
    expect(sizes).toEqual([24 * MB, MAX_FILE_BYTES]);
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

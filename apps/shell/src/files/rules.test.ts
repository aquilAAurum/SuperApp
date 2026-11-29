import { describe, expect, it } from 'vitest';
import { base64Size, cleanShare, mimeMatches, shareTargets, validAccept } from './rules.ts';
import { manifest } from '../test-helpers.ts';

describe('files and sharing rules (SA-2026-004 S4, T-49)', () => {
  it('accepts mime types and extensions, refuses anything else', () => {
    expect(validAccept(['image/*', 'application/pdf', '.CSV'])).toEqual(['image/*', 'application/pdf', '.csv']);
    expect(validAccept(undefined)).toEqual([]);
    expect(validAccept(['image/*', '"><script>'])).toBeNull();
  });

  it('matches mime types against wildcards', () => {
    expect(mimeMatches('image/jpeg', ['image/*'])).toBe(true);
    expect(mimeMatches('IMAGE/PNG', ['image/png'])).toBe(true);
    expect(mimeMatches('application/pdf', ['image/*', 'text/*'])).toBe(false);
    expect(mimeMatches('anything/x', ['*/*'])).toBe(true);
  });

  it('measures base64 without decoding', () => {
    expect(base64Size(btoa('hello'))).toBe(5);
    expect(base64Size(btoa('hi'))).toBe(2);
  });

  it('offers a share only to apps that declare share.receive for every type in it', () => {
    const notes = manifest({ id: 'notes', name: 'Notes', intents: [{ action: 'share.receive', types: ['text/*'] }] });
    const photos = manifest({ id: 'photos', name: 'Photos', intents: [{ action: 'share.receive', types: ['image/*'] }] });
    const none = manifest({ id: 'other', name: 'Other' });
    const all = [photos, notes, none];
    expect(shareTargets(all, { text: 'Look', files: [] }).map((m) => m.id)).toEqual(['notes']);
    expect(shareTargets(all, { files: [{ name: 'a.jpg', mime: 'image/jpeg', size: 1, dataBase64: 'AA==' }] }).map((m) => m.id)).toEqual(['photos']);
    expect(shareTargets(all, { files: [{ name: 'a.jpg', mime: 'image/jpeg', size: 1, dataBase64: 'AA==' }, { name: 'b.pdf', mime: 'application/pdf', size: 1, dataBase64: 'AA==' }] })).toEqual([]);
  });

  it('cleans what Android hands over: names, types, sizes, and empty shares', () => {
    expect(cleanShare(null)).toBeNull();
    expect(cleanShare({ text: '' , files: [] })).toBeNull();
    expect(cleanShare({ text: 'x'.repeat(20_000) })!.text).toHaveLength(10_000);
    const s = cleanShare({ files: [{ name: '../../etc/passwd\n', mime: 'text/html; evil', dataBase64: btoa('abc') }] })!;
    expect(s.files[0]).toEqual({ name: '....etcpasswd', mime: 'application/octet-stream', size: 3, dataBase64: btoa('abc') });
  });
});

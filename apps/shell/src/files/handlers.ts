/**
 * files.* and nav.share handlers (SA-2026-004 S4, D4, T-49). An app only ever reaches files it
 * uploaded itself; sizes are capped at 25 MB; logs carry counts and sizes, never names or content.
 */
import { FILE_TOO_LARGE, type MethodName } from '@superapp/contracts';
import type { Logger } from '../core/logger.ts';
import { ShellError, type Handler } from '../bridge/types.ts';
import { base64Size, MAX_FILE_BYTES, MAX_PICK_FILES, validAccept } from './rules.ts';

export interface PickedFile {
  name: string;
  mime: string;
  size: number;
  dataBase64: string;
}

export interface FileRecord {
  id: string;
  name: string;
  mime: string;
  size: number;
  sourceApp: string;
}

export interface FilesPort {
  /** Empty array = the owner cancelled. */
  pick(accept: string[], multiple: boolean, capture?: 'environment' | 'user'): Promise<PickedFile[]>;
  upload(appId: string, f: { name: string; mime: string; dataBase64: string; tags: string[] }): Promise<{ id: string; name: string; mime: string; size: number }>;
  /** null when it does not exist (or is not the owner's). */
  record(id: string): Promise<FileRecord | null>;
  download(rec: FileRecord): Promise<string>;
  signedUrl(rec: FileRecord): Promise<{ url: string; expiresAt: string }>;
  share(s: { title?: string; text?: string; url?: string }): Promise<boolean>;
}

export interface FilesOptions {
  /**
   * Picked files over the limit were held back from the app (P2-1). The shell tells the owner, so a
   * too-big file is never a silent "nothing picked"; the app still gets the files that fit.
   */
  tooLarge?: (appId: string, count: number) => void;
}

export function filesHandlers(port: FilesPort, logger: Logger, opts: FilesOptions = {}): Partial<Record<MethodName, Handler>> {
  const offline = (err: unknown): never => {
    if (err instanceof ShellError) throw err;
    throw new ShellError('UNAVAILABLE', `Your server could not be reached: ${(err as Error).message.slice(0, 120)}`);
  };
  /** Apps see only the files they uploaded (T-49). */
  const own = async (appId: string, id: string): Promise<FileRecord> => {
    const rec = await port.record(id).catch(offline);
    if (!rec || rec.sourceApp !== appId) throw new ShellError('NOT_FOUND', 'No such file for this app.');
    return rec;
  };

  return {
    'files.pick': async ({ appId }, p) => {
      const accept = validAccept(p.accept as string[] | undefined);
      if (!accept) throw new ShellError('INVALID_PARAMS', 'accept takes mime types (image/*, application/pdf) or extensions (.csv).');
      const multiple = p.multiple === true;
      const capture = p.capture as 'environment' | 'user' | undefined;
      if (capture && !accept.every((a) => a.startsWith('image/'))) throw new ShellError('INVALID_PARAMS', 'capture takes photos: accept must be image types.');
      const picked = await port.pick(accept, multiple, capture);
      const fit = picked.filter((f) => f.size <= MAX_FILE_BYTES);
      const ok = fit.slice(0, multiple ? MAX_PICK_FILES : 1);
      const tooLarge = picked.length - fit.length;
      logger.info('files.picked', { appId, count: ok.length, skipped: picked.length - ok.length, tooLarge });
      if (tooLarge > 0) opts.tooLarge?.(appId, tooLarge);
      return { files: ok, skipped: picked.length - ok.length };
    },

    'files.upload': async ({ appId }, p) => {
      const dataBase64 = String(p.dataBase64);
      const size = base64Size(dataBase64);
      if (size > MAX_FILE_BYTES) throw new ShellError('INVALID_PARAMS', FILE_TOO_LARGE);
      if (!/^[A-Za-z0-9+/=\s]*$/.test(dataBase64)) throw new ShellError('INVALID_PARAMS', 'dataBase64 must be base64.');
      const r = await port.upload(appId, { name: String(p.name), mime: String(p.mime), dataBase64, tags: (p.tags as string[] | undefined) ?? [] }).catch(offline);
      logger.info('files.uploaded', { appId, size: r.size });
      return r;
    },

    'files.get': async ({ appId }, p) => {
      const rec = await own(appId, String(p.id));
      const dataBase64 = await port.download(rec).catch(offline);
      return { id: rec.id, name: rec.name, mime: rec.mime, size: rec.size, dataBase64 };
    },

    'files.getUrl': async ({ appId }, p) => {
      const rec = await own(appId, String(p.id));
      return port.signedUrl(rec).catch(offline);
    },

    'nav.share': async ({ appId }, p) => {
      if (!p.title && !p.text && !p.url) throw new ShellError('INVALID_PARAMS', 'Share at least a title, text or url.');
      if (p.url && !/^https:\/\//.test(String(p.url))) throw new ShellError('INVALID_PARAMS', 'url must be https.');
      const shared = await port.share({ title: p.title as string | undefined, text: p.text as string | undefined, url: p.url as string | undefined });
      logger.info('nav.shared', { appId, shared });
      return { shared };
    },
  };
}

/**
 * File size limits for `files.upload` (SA-2026-004 S4, D4). One source for the contract schema,
 * the SDK and the shell handler, so the promise ("25 MB per file") and the schema cannot drift
 * apart again (SA-2026-004 fix, Sprint P2-1: the schema used to stop at 20,000,000 base64 chars,
 * about 15 MB of file). Matches the server: `core_files.file.maxSize` is 26,214,400 bytes.
 */

/** 25 MiB: the largest file an app may upload. */
export const FILE_MAX_BYTES = 25 * 1024 * 1024;

/** Base64 length of a FILE_MAX_BYTES file, padding included: 4 × ceil(26,214,400 / 3) = 34,952,536. */
export const FILE_MAX_BASE64 = 4 * Math.ceil(FILE_MAX_BYTES / 3);

/** The error every layer gives for a file over the limit. */
export const FILE_TOO_LARGE = 'Files are limited to 25 MB (26,214,400 bytes).';

/**
 * files.pick without a plugin: a file input in the shell's own document. On Android the WebView opens
 * the system picker (photo picker for images, the document picker otherwise); in the browser, the
 * normal file dialog. The subapp's tap counts as user activation for the shell (it propagates to
 * ancestor frames), so the picker can open from a bridge call.
 */
/** `capture` (API 1.5) asks for a new photo: Android opens the camera app; no CAMERA permission is declared, so none is requested (ADR-017). */
export function pickWithInput(accept: string[], multiple: boolean, capture?: 'environment' | 'user'): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    if (accept.length) input.accept = accept.join(',');
    input.multiple = multiple;
    if (capture) input.setAttribute('capture', capture);
    input.hidden = true;
    input.setAttribute('data-testid', 'shell-file-input');
    document.body.appendChild(input);
    let done = false;
    const finish = (files: File[]) => {
      if (done) return;
      done = true;
      input.remove();
      resolve(files);
    };
    input.addEventListener('change', () => finish([...(input.files ?? [])]));
    input.addEventListener('cancel', () => finish([]));
    input.click();
  });
}

export function fileToBase64(f: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).replace(/^data:[^,]*,/, ''));
    r.onerror = () => reject(r.error ?? new Error('Could not read the file.'));
    r.readAsDataURL(f);
  });
}

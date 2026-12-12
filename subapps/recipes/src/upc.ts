// Barcode from a photo, copied from EatWell's reader (subapps may not import each other): the browser's built-in
// BarcodeDetector (Android WebView / Chrome). Returns the digits, or null when none is readable or there is no detector.
import { cleanUpc } from './model.ts';

type Detector = new (o: { formats: string[] }) => { detect(i: ImageBitmap): Promise<{ rawValue: string }[]> };

export async function readBarcode(f: { mime: string; dataBase64: string }): Promise<string | null> {
  const D = (globalThis as unknown as { BarcodeDetector?: Detector }).BarcodeDetector;
  if (!D) return null;
  try {
    const bytes = Uint8Array.from(atob(f.dataBase64), (c) => c.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([bytes], { type: f.mime || 'image/jpeg' }));
    const found = await new D({ formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e'] }).detect(bitmap);
    for (const b of found) {
      const code = cleanUpc(b.rawValue.replace(/\D/g, ''));
      if (code) return code;
    }
    return null;
  } catch {
    return null;
  }
}

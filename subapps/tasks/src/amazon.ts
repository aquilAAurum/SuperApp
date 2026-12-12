// Amazon buy links for appliances (Home Director 0.3.0, HD-13). Each link is a fixed `https://www.amazon.com/s?k=`
// search template, the only thing encoded into it is generic product text (make, model number, part name or part
// number), and it is opened with `launcher.open`, which allows https URLs (apps/shell/src/launcher/external.ts).
// Android hands amazon.com links to the Amazon Shopping app when it is installed (its verified app links), else
// to the browser. Never a serial number, location, note or owner detail (T-111).
import { sanitizeText, type HomeAsset } from './model.ts';

const BASE = 'https://www.amazon.com/s?k=';

/** One search link for the given words, or null when nothing usable is left. */
export function amazonSearchUrl(...words: Array<string | undefined>): string | null {
  const q = words
    .map((w) => sanitizeText(w ?? '', { max: 80 }).replace(/\s+/g, ' '))
    .filter(Boolean)
    .join(' ')
    .slice(0, 160)
    .trim();
  return q ? `${BASE}${encodeURIComponent(q)}` : null;
}

export interface BuyLink {
  label: string;
  /** The words searched, shown so the owner knows what leaves the phone. */
  query: string;
  url: string;
}

/** Buy links for one appliance: the appliance itself, parts and filters for its model number. */
export function applianceBuyLinks(a: Pick<HomeAsset, 'name' | 'make' | 'model_number'>): BuyLink[] {
  const make = sanitizeText(a.make ?? '', { max: 80 });
  const model = sanitizeText(a.model_number ?? '', { max: 80 });
  const out: BuyLink[] = [];
  const add = (label: string, ...words: string[]): void => {
    const url = amazonSearchUrl(...words);
    if (url) out.push({ label, query: words.filter(Boolean).join(' '), url });
  };
  if (model) {
    add('Buy this model', make, model);
    add('Parts for this model', make, model, 'replacement parts');
    add('Filters for this model', make, model, 'filter');
  } else if (make) {
    add('Buy this appliance', make, sanitizeText(a.name, { max: 80 }));
  }
  return out;
}

/** A spare part from the manual's catalog: by part number (with the make), else by name and model. */
export function partBuyUrl(part: { number?: string; name?: string }, a: Pick<HomeAsset, 'make' | 'model_number'>): string | null {
  if (part.number) return amazonSearchUrl(a.make, part.number);
  return amazonSearchUrl(a.make, a.model_number, part.name);
}

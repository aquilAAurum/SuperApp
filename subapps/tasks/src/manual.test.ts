import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { applianceBuyLinks, amazonSearchUrl, partBuyUrl } from './amazon.ts';
import { cadenceIn, classifyHeading, looksLikeHeading, parseManual, readParsed, summarize } from './manual-parse.ts';
import { extractPdfText } from './pdf-text.ts';

// Builds small, valid PDFs (optionally Flate-compressed, with a ToUnicode Type 0 font, an object stream,
// bookmarks or an /Encrypt entry) so the extractor is tested on real file structure.

interface TestPdfOptions {
  compress?: boolean;
  /** Draw page text with a 2-byte Type 0 font whose ToUnicode CMap maps codes 0x0100+ to ASCII. */
  type0?: boolean;
  /** Put the page dictionaries into a compressed object stream (PDF 1.5). */
  objStm?: boolean;
  outline?: Array<{ title: string; page: number }>;
  encrypt?: boolean;
  /** Raw content streams per page instead of generated lines (the font then has 500-unit /Widths). */
  raw?: string[];
}

const enc = new TextEncoder();

/** Page content: each line becomes one `Td`-separated text line. */
function content(lines: readonly string[], type0: boolean): string {
  const show = (s: string): string =>
    type0
      ? `<${[...s].map((c) => (0x100 + c.charCodeAt(0)).toString(16).padStart(4, '0')).join('')}> Tj`
      : `(${s.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')}) Tj`;
  return `BT /F1 11 Tf 72 720 Td 14 TL\n${lines.map((l, i) => `${i === 0 ? '' : '0 -14 Td '}${show(l)}`).join('\n')}\nET`;
}

function buildPdf(pages: ReadonlyArray<readonly string[]>, opts: TestPdfOptions = {}): Uint8Array {
  const objs: string[] = [];
  const binary = new Map<number, Uint8Array>();
  const add = (body: string): number => {
    objs.push(body);
    return objs.length;
  };
  const streamObj = (data: string, extra = ''): number => {
    const raw = enc.encode(data);
    const body = opts.compress ? deflateSync(raw) : raw;
    const n = add('');
    binary.set(n, body);
    objs[n - 1] = `<< /Length ${body.length}${opts.compress ? ' /Filter /FlateDecode' : ''}${extra} >>`;
    return n;
  };
  const catalog = add('');
  const pagesN = add('');
  let fontN: number;
  if (opts.type0) {
    const cmap = `/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /T def 1 begincodespacerange <0000> <FFFF> endcodespacerange 1 beginbfrange <0100> <017F> <0000> endbfrange endcmap end end`;
    const tu = streamObj(cmap);
    fontN = add(`<< /Type /Font /Subtype /Type0 /BaseFont /T /Encoding /Identity-H /ToUnicode ${tu} 0 R >>`);
  } else fontN = add(`<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding${opts.raw ? ` /FirstChar 32 /LastChar 126 /Widths [${Array(95).fill(500).join(' ')}]` : ''} >>`);
  const pageNums: number[] = [];
  const pageBodies: string[] = [];
  for (const [pi, lines] of pages.entries()) {
    const c = streamObj(opts.raw?.[pi] ?? content(lines, !!opts.type0));
    const n = add('');
    pageNums.push(n);
    pageBodies.push(`<< /Type /Page /Parent ${pagesN} 0 R /MediaBox [0 0 612 792] /Contents ${c} 0 R /Resources << /Font << /F1 ${fontN} 0 R >> >> >>`);
  }
  objs[pagesN - 1] = `<< /Type /Pages /Kids [${pageNums.map((n) => `${n} 0 R`).join(' ')}] /Count ${pageNums.length} >>`;
  let outlineRef = '';
  if (opts.outline?.length) {
    const root = add('');
    const items = opts.outline.map(() => add(''));
    opts.outline.forEach((o, i) => {
      objs[items[i]! - 1] = `<< /Title (${o.title}) /Parent ${root} 0 R /Dest [${pageNums[o.page - 1]} 0 R /Fit]${i > 0 ? ` /Prev ${items[i - 1]} 0 R` : ''}${i < items.length - 1 ? ` /Next ${items[i + 1]} 0 R` : ''} >>`;
    });
    objs[root - 1] = `<< /Type /Outlines /First ${items[0]} 0 R /Last ${items[items.length - 1]} 0 R /Count ${items.length} >>`;
    outlineRef = ` /Outlines ${root} 0 R`;
  }
  objs[catalog - 1] = `<< /Type /Catalog /Pages ${pagesN} 0 R${outlineRef} >>`;
  if (opts.objStm) {
    // Move the page dictionaries into one compressed object stream; their slots stay empty in the file.
    const header = pageNums.map((n, i) => `${n} ${pageBodies.slice(0, i).reduce((len, b) => len + b.length + 1, 0)}`).join(' ');
    const data = `${header}\n${pageBodies.join('\n')}`;
    const raw = deflateSync(enc.encode(data));
    const n = add('');
    binary.set(n, raw);
    objs[n - 1] = `<< /Type /ObjStm /N ${pageNums.length} /First ${header.length + 1} /Length ${raw.length} /Filter /FlateDecode >>`;
  } else pageNums.forEach((n, i) => (objs[n - 1] = pageBodies[i]!));
  const parts: Uint8Array[] = [enc.encode('%PDF-1.5\n%\xe2\xe3\xcf\xd3\n')];
  for (let i = 0; i < objs.length; i++) {
    const n = i + 1;
    if (opts.objStm && pageNums.includes(n)) continue;
    parts.push(enc.encode(`${n} 0 obj\n${objs[i]}\n`));
    const bin = binary.get(n);
    if (bin) parts.push(enc.encode('stream\n'), bin, enc.encode('\nendstream\n'));
    parts.push(enc.encode('endobj\n'));
  }
  parts.push(enc.encode(`trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R${opts.encrypt ? ' /Encrypt << /Filter /Standard /V 1 /R 2 >>' : ''} >>\n%%EOF\n`));
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

const MANUAL: string[][] = [
  ['Use & Care Guide', 'Model FRS-2400 Refrigerator', 'Table of Contents', 'Safety Instructions .......... 2', 'Care and Cleaning .......... 3', 'Replacement Parts .......... 4', 'Troubleshooting .......... 5', 'Limited Warranty .......... 6'],
  ['SAFETY INSTRUCTIONS', 'Read all instructions before use.', 'Do not store gasoline near this appliance.'],
  [
    'CARE AND CLEANING',
    'Replace the water filter every 6 months or when the indicator light turns red.',
    'Clean the condenser coils twice a year with a vacuum brush.',
    'Wipe the door gaskets monthly with warm soapy water.',
    'Check the drain pan for standing water.',
  ],
  ['REPLACEMENT PARTS', 'Water filter .......... WF-2400A', 'Air filter .......... AF-77X1', 'Crisper drawer .......... 240312601', 'Call 1-800-555-0199 to order.'],
  ['TROUBLESHOOTING', 'Ice maker not making ice', 'Check that the ice maker is turned on.', 'Refrigerator is noisy', 'Level the cabinet.'],
  ['LIMITED WARRANTY', 'This refrigerator has a 1 year limited warranty from the date of purchase.', 'For service call 1-800-555-0123 or visit www.example-appliance.com.', 'Keep your proof of purchase.'],
];

describe('PDF text extraction (HD-14)', () => {
  it('reads plain pages in order, line by line', async () => {
    const r = await extractPdfText(buildPdf([['Hello (world)', 'Second line'], ['Page two']]));
    expect(r.encrypted).toBe(false);
    expect(r.pageCount).toBe(2);
    expect(r.pages).toEqual([['Hello (world)', 'Second line'], ['Page two']]);
  });

  it('inflates FlateDecode streams and reads compressed object streams', async () => {
    const r = await extractPdfText(buildPdf([['Compressed text'], ['More']], { compress: true, objStm: true }));
    expect(r.pages).toEqual([['Compressed text'], ['More']]);
  });

  it('decodes Type 0 fonts through their ToUnicode CMap', async () => {
    const r = await extractPdfText(buildPdf([['Clean the filter monthly.']], { type0: true, compress: true }));
    expect(r.pages[0]).toEqual(['Clean the filter monthly.']);
  });

  it('turns positioned runs into words: a kerning split joins, a real gap is a space (Chromium-style output)', async () => {
    const raw = 'BT /F1 10 Tf 1 0 0 1 72 700 Tm (Car) Tj 15 0 Td (e) Tj 10 0 Td (Guide) Tj 1 0 0 1 72 680 Tm [(Clean)-400(it)] TJ ET';
    const r = await extractPdfText(buildPdf([[]], { raw: [raw] }));
    expect(r.pages[0]).toEqual(['Care Guide', 'Clean it']);
  });

  it('reads the bookmarks with their page numbers', async () => {
    const r = await extractPdfText(buildPdf([['a'], ['b'], ['c']], { outline: [{ title: 'Safety', page: 1 }, { title: 'Care', page: 2 }, { title: 'Warranty', page: 3 }] }));
    expect(r.outline).toEqual([{ title: 'Safety', page: 1, level: 0 }, { title: 'Care', page: 2, level: 0 }, { title: 'Warranty', page: 3, level: 0 }]);
  });

  it('reports encrypted files instead of guessing', async () => {
    const r = await extractPdfText(buildPdf([['secret']], { encrypt: true }));
    expect(r).toMatchObject({ encrypted: true, pages: [] });
  });

  it('refuses bytes that are not a PDF', async () => {
    await expect(extractPdfText(new TextEncoder().encode('<html>nope</html>'))).rejects.toThrow('Not a PDF');
  });
});

describe('manual sections (HD-14)', () => {
  it('spots headings and sorts them by keyword', () => {
    expect(looksLikeHeading('CARE AND CLEANING')).toBe(true);
    expect(looksLikeHeading('Care and Cleaning')).toBe(true);
    expect(looksLikeHeading('Replace the water filter every 6 months.')).toBe(false);
    expect(classifyHeading('Limited Warranty')).toBe('warranty');
    expect(classifyHeading('Before You Call for Service')).toBe('troubleshooting');
    expect(classifyHeading('Replacement Parts')).toBe('parts');
    expect(classifyHeading('Care and Cleaning')).toBe('maintenance');
    expect(classifyHeading('Installation')).toBeNull();
    expect(classifyHeading('Use & Care Guide')).toBeNull();
  });

  it('reads cadences in plain sentences', () => {
    expect(cadenceIn('Replace the filter every 6 months')).toBe(182);
    expect(cadenceIn('Clean every three months')).toBe(91);
    expect(cadenceIn('Clean the coils twice a year')).toBe(182);
    expect(cadenceIn('Wipe monthly')).toBe(30);
    expect(cadenceIn('Descale annually')).toBe(365);
    expect(cadenceIn('Empty the lint screen after each use')).toBe(1);
    expect(cadenceIn('every 2 weeks')).toBe(14);
    expect(cadenceIn('Check the drain pan')).toBeNull();
  });

  it('parses a manual into contents, routines, parts, warranty and troubleshooting', async () => {
    const m = parseManual(await extractPdfText(buildPdf(MANUAL, { compress: true })));
    expect(m.problem).toBeUndefined();
    expect(m.toc.map((t) => [t.title, t.page])).toEqual([['Safety Instructions', 2], ['Care and Cleaning', 3], ['Replacement Parts', 4], ['Troubleshooting', 5], ['Limited Warranty', 6]]);
    const routines = m.maintenance.map((r) => [r.title, r.interval_days]);
    expect(routines).toContainEqual(['Replace the water filter every 6 months or when the indicator light turns red', 182]);
    expect(routines).toContainEqual(['Clean the condenser coils twice a year with a vacuum brush', 182]);
    expect(routines).toContainEqual(['Wipe the door gaskets monthly with warm soapy water', 30]);
    expect(routines).toContainEqual(['Check the drain pan for standing water', null]);
    expect(m.maintenance[m.maintenance.length - 1]!.interval_days).toBeNull(); // cadence-bearing ones first
    expect(m.parts.map((p) => [p.name, p.number])).toEqual([['Water filter', 'WF-2400A'], ['Air filter', 'AF-77X1'], ['Crisper drawer', '240312601']]);
    expect(m.warranty.join(' ')).toMatch(/1 year limited warranty/);
    expect(m.warranty.join(' ')).toMatch(/1-800-555-0123/);
    const trouble = m.sections.find((s) => s.kind === 'troubleshooting');
    expect(trouble?.lines).toEqual(['Ice maker not making ice', 'Check that the ice maker is turned on.', 'Refrigerator is noisy', 'Level the cabinet.']);
    expect(m.pages).toHaveLength(6);
    expect(summarize(m)).toMatchObject({ pages: 6, maintenance: 4, parts: 3, toc: 5 });
  });

  it('flags scanned and protected files', async () => {
    expect(parseManual(await extractPdfText(buildPdf([[], []]))).problem).toBe('scanned');
    expect(parseManual(await extractPdfText(buildPdf([['x']], { encrypt: true }))).problem).toBe('protected');
  });

  it('re-validates a stored parsed manual (never trusted blindly)', () => {
    const r = readParsed({ v: 1, pages: [['ok', 7, `x${String.fromCharCode(0x202e)}y`]], toc: [{ title: 'A', page: -1 }], sections: [{ kind: 'evil', title: 'x' }], maintenance: [{ title: 'Clean', interval_days: 99999 }], parts: [{ name: 'a', number: 'AB-12<script>' }], warranty: ['w'] });
    expect(r).toMatchObject({ pages: [['ok', 'xy']], toc: [{ title: 'A', page: 1 }], sections: [], maintenance: [{ title: 'Clean', interval_days: null }], parts: [{ number: 'AB-12script' }] });
    expect(readParsed({ v: 2, pages: [] })).toBeNull();
    expect(readParsed('nope')).toBeNull();
  });
});

describe('Amazon buy links (HD-13)', () => {
  const fridge = { name: 'Kitchen fridge', make: 'Acme', model_number: 'FRS-2400', serial_number: 'SN-PRIVATE-1', location: '12 Elm St' };
  it('searches the model, its parts and filters on amazon.com and never sends the serial or location', () => {
    const links = applianceBuyLinks(fridge);
    expect(links.map((l) => l.label)).toEqual(['Buy this model', 'Parts for this model', 'Filters for this model']);
    expect(links[0]!.url).toBe('https://www.amazon.com/s?k=Acme%20FRS-2400');
    expect(links[2]!.url).toBe('https://www.amazon.com/s?k=Acme%20FRS-2400%20filter');
    for (const l of links) {
      expect(l.url).toMatch(/^https:\/\/www\.amazon\.com\/s\?k=[^#&]*$/);
      expect(l.url).not.toMatch(/SN-PRIVATE|Elm/);
    }
  });
  it('falls back to make + name, and to nothing when there is nothing to search', () => {
    expect(applianceBuyLinks({ name: 'Mower', make: 'Toro' }).map((l) => l.url)).toEqual(['https://www.amazon.com/s?k=Toro%20Mower']);
    expect(applianceBuyLinks({ name: 'Mower' })).toEqual([]);
    expect(amazonSearchUrl('', '  ')).toBeNull();
  });
  it('buys a catalog part by its number', () => {
    expect(partBuyUrl({ number: 'WF-2400A', name: 'Water filter' }, fridge)).toBe('https://www.amazon.com/s?k=Acme%20WF-2400A');
    expect(partBuyUrl({ name: 'Shelf' }, fridge)).toBe('https://www.amazon.com/s?k=Acme%20FRS-2400%20Shelf');
    expect(amazonSearchUrl('a&b=c#x')).toBe('https://www.amazon.com/s?k=a%26b%3Dc%23x');
  });
});

// Minimal PDF text extraction for appliance manuals (Home Director 0.3.0, HD-14). Runs inside the sandboxed
// subapp: no network, no worker, no eval (the subapp CSP has `worker-src 'none'` and no `unsafe-eval`, which rules
// out pdf.js without changes), so this reads only what a manual needs: page text in reading order and the
// bookmarks. Pure apart from `DecompressionStream` (Android WebView and Node both have it).
//
// Handles: classic and compressed object streams, FlateDecode / ASCIIHex / ASCII85 content, Type 1 / TrueType
// fonts (WinAnsi, MacRoman, /Differences) and Type 0 fonts with a ToUnicode CMap, Form XObjects, TJ spacing.
// Does not handle: encrypted PDFs (reported as `encrypted`), scanned pages without a text layer (no OCR),
// fonts with neither a ToUnicode map nor a standard encoding (their text is skipped).

// ---- objects ------------------------------------------------------------------------------------------

export class Name {
  readonly v: string;
  constructor(v: string) {
    this.v = v;
  }
}
export class Ref {
  readonly num: number;
  readonly gen: number;
  constructor(num: number, gen: number) {
    this.num = num;
    this.gen = gen;
  }
}
export class Str {
  readonly bytes: Uint8Array;
  constructor(bytes: Uint8Array) {
    this.bytes = bytes;
  }
}
export class Op {
  readonly v: string;
  constructor(v: string) {
    this.v = v;
  }
}
export class Dict {
  readonly m: Map<string, PdfObj>;
  constructor(m: Map<string, PdfObj> = new Map()) {
    this.m = m;
  }
  get(k: string): PdfObj | undefined {
    return this.m.get(k);
  }
}
export class Stream {
  readonly dict: Dict;
  readonly raw: Uint8Array;
  constructor(dict: Dict, raw: Uint8Array) {
    this.dict = dict;
    this.raw = raw;
  }
}
export type PdfObj = number | boolean | null | Name | Ref | Str | Dict | Stream | Op | PdfObj[];

const isWs = (c: number): boolean => c === 0 || c === 9 || c === 10 || c === 12 || c === 13 || c === 32;
const isDelim = (c: number): boolean => c === 40 || c === 41 || c === 60 || c === 62 || c === 91 || c === 93 || c === 123 || c === 125 || c === 47 || c === 37;

/** A tokenizer/parser over bytes. Used for file objects and for content streams (where keywords become `Op`). */
export class Lexer {
  pos = 0;
  readonly b: Uint8Array;
  constructor(b: Uint8Array) {
    this.b = b;
  }

  skipWs(): void {
    const b = this.b;
    while (this.pos < b.length) {
      const c = b[this.pos]!;
      if (isWs(c)) this.pos++;
      else if (c === 37) {
        while (this.pos < b.length && b[this.pos] !== 10 && b[this.pos] !== 13) this.pos++;
      } else break;
    }
  }

  private word(): string {
    const b = this.b;
    const s = this.pos;
    while (this.pos < b.length && !isWs(b[this.pos]!) && !isDelim(b[this.pos]!)) this.pos++;
    let out = '';
    for (let i = s; i < this.pos; i++) out += String.fromCharCode(b[i]!);
    return out;
  }

  private literal(): Str {
    const b = this.b;
    this.pos++; // (
    const out: number[] = [];
    let depth = 1;
    while (this.pos < b.length) {
      const c = b[this.pos++]!;
      if (c === 92) {
        const n = b[this.pos++];
        if (n === undefined) break;
        if (n === 110) out.push(10);
        else if (n === 114) out.push(13);
        else if (n === 116) out.push(9);
        else if (n === 98) out.push(8);
        else if (n === 102) out.push(12);
        else if (n === 13) {
          if (b[this.pos] === 10) this.pos++;
        } else if (n === 10) {
          /* line continuation */
        } else if (n >= 48 && n <= 55) {
          let v = n - 48;
          for (let k = 0; k < 2 && b[this.pos]! >= 48 && b[this.pos]! <= 55; k++) v = v * 8 + (b[this.pos++]! - 48);
          out.push(v & 255);
        } else out.push(n);
      } else if (c === 40) {
        depth++;
        out.push(c);
      } else if (c === 41) {
        if (--depth === 0) break;
        out.push(c);
      } else out.push(c);
    }
    return new Str(Uint8Array.from(out));
  }

  private hex(): Str {
    const b = this.b;
    this.pos++; // <
    const out: number[] = [];
    let hi = -1;
    while (this.pos < b.length) {
      const c = b[this.pos++]!;
      if (c === 62) break;
      const v = c >= 48 && c <= 57 ? c - 48 : c >= 65 && c <= 70 ? c - 55 : c >= 97 && c <= 102 ? c - 87 : -1;
      if (v < 0) continue;
      if (hi < 0) hi = v;
      else {
        out.push(hi * 16 + v);
        hi = -1;
      }
    }
    if (hi >= 0) out.push(hi * 16);
    return new Str(Uint8Array.from(out));
  }

  private name(): Name {
    this.pos++; // /
    const raw = this.word();
    return new Name(raw.replace(/#([0-9a-fA-F]{2})/g, (_, x: string) => String.fromCharCode(parseInt(x, 16))));
  }

  /** The next object, or undefined at the end. `]` and `>>` come back as `Op` so containers can stop. */
  read(depth = 0): PdfObj | undefined {
    this.skipWs();
    const b = this.b;
    if (this.pos >= b.length || depth > 64) return undefined;
    const c = b[this.pos]!;
    if (c === 40) return this.literal();
    if (c === 47) return this.name();
    if (c === 91) {
      this.pos++;
      const arr: PdfObj[] = [];
      for (let i = 0; i < 100_000; i++) {
        const o = this.read(depth + 1);
        if (o === undefined || (o instanceof Op && o.v === ']')) break;
        arr.push(o);
      }
      return arr;
    }
    if (c === 93) {
      this.pos++;
      return new Op(']');
    }
    if (c === 60) {
      if (b[this.pos + 1] === 60) {
        this.pos += 2;
        const d = new Dict();
        for (let i = 0; i < 100_000; i++) {
          const k = this.read(depth + 1);
          if (k === undefined || (k instanceof Op && k.v === '>>')) break;
          const v = this.read(depth + 1);
          if (k instanceof Name && v !== undefined && !(v instanceof Op && v.v === '>>')) d.m.set(k.v, v);
          if (v instanceof Op && v.v === '>>') break;
        }
        return d;
      }
      return this.hex();
    }
    if (c === 62) {
      this.pos += b[this.pos + 1] === 62 ? 2 : 1;
      return new Op('>>');
    }
    if (c === 123 || c === 125 || c === 41) {
      this.pos++;
      return new Op(String.fromCharCode(c));
    }
    const w = this.word();
    if (w === '') {
      this.pos++;
      return new Op('');
    }
    if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(w)) {
      const n = Number(w);
      // `num gen R` is a reference.
      if (/^\d+$/.test(w)) {
        const save = this.pos;
        this.skipWs();
        const g = this.word();
        if (/^\d+$/.test(g)) {
          this.skipWs();
          if (b[this.pos] === 82 && (this.pos + 1 >= b.length || isWs(b[this.pos + 1]!) || isDelim(b[this.pos + 1]!))) {
            this.pos++;
            return new Ref(n, Number(g));
          }
        }
        this.pos = save;
      }
      return n;
    }
    if (w === 'true') return true;
    if (w === 'false') return false;
    if (w === 'null') return null;
    return new Op(w);
  }
}

// ---- filters --------------------------------------------------------------------------------------------

export type Inflate = (data: Uint8Array) => Promise<Uint8Array>;

/** zlib inflate through DecompressionStream, keeping whatever came out before a damaged tail. */
export const inflate: Inflate = async (data) => {
  const DS = (globalThis as { DecompressionStream?: new (f: string) => TransformStream<Uint8Array, Uint8Array> }).DecompressionStream;
  if (!DS) throw new Error('No DecompressionStream');
  const ds = new DS('deflate');
  const writer = ds.writable.getWriter();
  writer.write(data).catch(() => undefined);
  writer.close().catch(() => undefined);
  const reader = ds.readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const r = await reader.read();
      if (r.done) break;
      chunks.push(r.value);
      total += r.value.length;
      if (total > 64 * 1024 * 1024) break;
    }
  } catch {
    /* truncated or damaged stream: keep what we have */
  }
  const out = new Uint8Array(total);
  let o = 0;
  for (const c of chunks) {
    out.set(c, o);
    o += c.length;
  }
  return out;
};

function asciiHex(d: Uint8Array): Uint8Array {
  const end = d.indexOf(62);
  const r = new Lexer(Uint8Array.from([60, ...(end >= 0 ? d.subarray(0, end) : d), 62])).read();
  return r instanceof Str ? r.bytes : new Uint8Array();
}

function ascii85(d: Uint8Array): Uint8Array {
  const out: number[] = [];
  let group: number[] = [];
  const flush = (n: number): void => {
    let v = 0;
    for (let i = 0; i < 5; i++) v = v * 85 + (group[i] ?? 84);
    const bytes = [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
    out.push(...bytes.slice(0, n));
  };
  for (let i = 0; i < d.length; i++) {
    const c = d[i]!;
    if (c === 126) break; // ~>
    if (isWs(c)) continue;
    if (c === 122 && group.length === 0) {
      out.push(0, 0, 0, 0);
      continue;
    }
    if (c < 33 || c > 117) continue;
    group.push(c - 33);
    if (group.length === 5) {
      flush(4);
      group = [];
    }
  }
  if (group.length > 1) flush(group.length - 1);
  return Uint8Array.from(out);
}

function pngPredictor(data: Uint8Array, columns: number, colors = 1, bpc = 8): Uint8Array {
  const bpp = Math.max(1, Math.ceil((colors * bpc) / 8));
  const rowLen = Math.ceil((columns * colors * bpc) / 8);
  const rows = Math.floor(data.length / (rowLen + 1));
  const out = new Uint8Array(rows * rowLen);
  for (let r = 0; r < rows; r++) {
    const type = data[r * (rowLen + 1)]!;
    const src = r * (rowLen + 1) + 1;
    const dst = r * rowLen;
    for (let i = 0; i < rowLen; i++) {
      const x = data[src + i]!;
      const a = i >= bpp ? out[dst + i - bpp]! : 0;
      const up = r > 0 ? out[dst - rowLen + i]! : 0;
      const ul = r > 0 && i >= bpp ? out[dst - rowLen + i - bpp]! : 0;
      let v = x;
      if (type === 1) v = x + a;
      else if (type === 2) v = x + up;
      else if (type === 3) v = x + ((a + up) >> 1);
      else if (type === 4) {
        const p = a + up - ul;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - up);
        const pc = Math.abs(p - ul);
        v = x + (pa <= pb && pa <= pc ? a : pb <= pc ? up : ul);
      }
      out[dst + i] = v & 255;
    }
  }
  return out;
}

// ---- document -----------------------------------------------------------------------------------------

export interface PdfText {
  /** Text lines per page, in page order. */
  pages: string[][];
  /** Bookmarks (the PDF outline): title and 1-based page when it resolves. */
  outline: Array<{ title: string; page: number | null; level: number }>;
  encrypted: boolean;
  pageCount: number;
}

export interface ExtractOptions {
  maxPages?: number;
  maxChars?: number;
  inflate?: Inflate;
}

const latin1 = (b: Uint8Array): string => {
  let s = '';
  for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
  return s;
};

class Doc {
  readonly objs = new Map<number, PdfObj>();
  trailer = new Dict();
  private readonly decoded = new WeakMap<Stream, Promise<Uint8Array>>();
  readonly bytes: Uint8Array;
  readonly inflate: Inflate;
  constructor(bytes: Uint8Array, inflate: Inflate) {
    this.bytes = bytes;
    this.inflate = inflate;
  }

  resolve(o: PdfObj | undefined, depth = 0): PdfObj | undefined {
    let cur = o;
    for (let i = 0; cur instanceof Ref && i < 32 && depth < 32; i++) cur = this.objs.get(cur.num);
    return cur;
  }
  dict(o: PdfObj | undefined): Dict | null {
    const r = this.resolve(o);
    return r instanceof Dict ? r : r instanceof Stream ? r.dict : null;
  }
  num(o: PdfObj | undefined): number | null {
    const r = this.resolve(o);
    return typeof r === 'number' ? r : null;
  }
  name(o: PdfObj | undefined): string | null {
    const r = this.resolve(o);
    return r instanceof Name ? r.v : null;
  }

  async decode(s: Stream): Promise<Uint8Array> {
    let p = this.decoded.get(s);
    if (!p) {
      p = this.decodeNow(s);
      this.decoded.set(s, p);
    }
    return p;
  }

  private async decodeNow(s: Stream): Promise<Uint8Array> {
    const f = this.resolve(s.dict.get('Filter'));
    const filters = (Array.isArray(f) ? f : f ? [f] : []).map((x) => this.name(x) ?? '');
    const parms = this.resolve(s.dict.get('DecodeParms'));
    let data = s.raw;
    for (let i = 0; i < filters.length; i++) {
      const name = filters[i]!;
      if (name === 'FlateDecode' || name === 'Fl') {
        data = await this.inflate(data);
        const p = this.dict(Array.isArray(parms) ? parms[i] : parms);
        const pred = p ? this.num(p.get('Predictor')) ?? 1 : 1;
        if (pred >= 10) data = pngPredictor(data, this.num(p?.get('Columns')) ?? 1, this.num(p?.get('Colors')) ?? 1, this.num(p?.get('BitsPerComponent')) ?? 8);
      } else if (name === 'ASCIIHexDecode' || name === 'AHx') data = asciiHex(data);
      else if (name === 'ASCII85Decode' || name === 'A85') data = ascii85(data);
      else throw new Error(`Unsupported filter ${name}`);
    }
    return data;
  }

  /** Reads every `n g obj` in file order (later definitions win, as in incremental updates), then object streams. */
  async load(): Promise<void> {
    const text = latin1(this.bytes);
    const re = /(\d+)\s+(\d+)\s+obj\b/g;
    const lex = new Lexer(this.bytes);
    let m: RegExpExecArray | null;
    let count = 0;
    while ((m = re.exec(text)) !== null && count++ < 500_000) {
      const num = Number(m[1]);
      lex.pos = m.index + m[0].length;
      let o = lex.read();
      if (o === undefined) break;
      lex.skipWs();
      if (o instanceof Dict && text.startsWith('stream', lex.pos)) {
        let start = lex.pos + 6;
        if (this.bytes[start] === 13) start++;
        if (this.bytes[start] === 10) start++;
        const len = typeof o.get('Length') === 'number' ? (o.get('Length') as number) : -1;
        let end = -1;
        if (len >= 0 && start + len <= this.bytes.length && /^\s*endstream/.test(text.slice(start + len, start + len + 20))) end = start + len;
        if (end < 0) {
          end = text.indexOf('endstream', start);
          if (end < 0) end = this.bytes.length;
          while (end > start && (this.bytes[end - 1] === 10 || this.bytes[end - 1] === 13)) end--;
        }
        o = new Stream(o, this.bytes.subarray(start, end));
        lex.pos = end;
      }
      this.objs.set(num, o);
      re.lastIndex = Math.max(re.lastIndex, lex.pos);
      if (o instanceof Stream && this.name(o.dict.get('Type')) === 'XRef') this.trailer = o.dict;
    }
    // Classic trailers: the last one wins (incremental updates append).
    const tRe = /trailer\s*<</g;
    let t: RegExpExecArray | null;
    while ((t = tRe.exec(text)) !== null) {
      lex.pos = t.index + 7;
      const d = lex.read();
      if (d instanceof Dict && (d.get('Root') || !this.trailer.get('Root'))) this.trailer = d;
    }
    for (const o of [...this.objs.values()]) {
      if (!(o instanceof Stream) || this.name(o.dict.get('Type')) !== 'ObjStm') continue;
      let data: Uint8Array;
      try {
        data = await this.decode(o);
      } catch {
        continue;
      }
      const n = this.num(o.dict.get('N')) ?? 0;
      const first = this.num(o.dict.get('First')) ?? 0;
      const l = new Lexer(data);
      const pairs: Array<[number, number]> = [];
      for (let i = 0; i < n && i < 100_000; i++) {
        const a = l.read();
        const b = l.read();
        if (typeof a !== 'number' || typeof b !== 'number') break;
        pairs.push([a, b]);
      }
      for (const [objNum, off] of pairs) {
        if (this.objs.has(objNum)) continue;
        l.pos = first + off;
        const v = l.read();
        if (v !== undefined) this.objs.set(objNum, v);
      }
    }
    if (!this.trailer.get('Root')) {
      for (const o of this.objs.values()) if (o instanceof Dict && this.name(o.get('Type')) === 'Catalog') this.trailer.m.set('Root', o);
    }
  }
}

// ---- fonts ------------------------------------------------------------------------------------------------

const GLYPHS: Record<string, string> = {
  space: ' ', exclam: '!', quotedbl: '"', numbersign: '#', dollar: '$', percent: '%', ampersand: '&', quotesingle: "'", parenleft: '(', parenright: ')',
  asterisk: '*', plus: '+', comma: ',', hyphen: '-', period: '.', slash: '/', zero: '0', one: '1', two: '2', three: '3', four: '4', five: '5', six: '6',
  seven: '7', eight: '8', nine: '9', colon: ':', semicolon: ';', less: '<', equal: '=', greater: '>', question: '?', at: '@', bracketleft: '[',
  backslash: '\\', bracketright: ']', asciicircum: '^', underscore: '_', grave: '`', braceleft: '{', bar: '|', braceright: '}', asciitilde: '~',
  quoteright: '’', quoteleft: '‘', quotedblleft: '“', quotedblright: '”', bullet: '•', endash: '–', emdash: '—',
  fi: 'fi', fl: 'fl', ff: 'ff', ffi: 'ffi', ffl: 'ffl', degree: '°', registered: '®', copyright: '©', trademark: '™', ellipsis: '…',
  minus: '-', multiply: '×', section: '§', paragraph: '¶', nbspace: ' ', periodcentered: '·', dagger: '†', eacute: 'é',
};

function glyphChar(name: string): string {
  if (GLYPHS[name] !== undefined) return GLYPHS[name]!;
  if (/^[A-Za-z]$/.test(name)) return name;
  const uni = /^uni([0-9A-Fa-f]{4})$/.exec(name) ?? /^u([0-9A-Fa-f]{4,6})$/.exec(name);
  if (uni) return String.fromCodePoint(parseInt(uni[1]!, 16));
  return '';
}

const WIN = new TextDecoder('windows-1252');
const MAC_HIGH = 'ÄÅÇÉÑÖÜáàâäãåçéèêëíìîïñóòôöõúùûü†°¢£§•¶ß®©™´¨≠ÆØ∞±≤≥¥µ∂∑∏π∫ªºΩæø¿¡¬√ƒ≈∆«»… ÀÃÕŒœ–—“”‘’÷◊ÿŸ⁄€‹›ﬁﬂ‡·‚„‰ÂÊÁËÈÍÎÏÌÓÔÒÚÛÙıˆ˜¯˘˙˚¸˝˛ˇ';

interface Font {
  /** Bytes per code: 1 for simple fonts, from the CMap's codespace for Type 0. */
  width: number;
  /** Text for the codes and their total advance in text space (1/1000 em units summed, then / 1000). */
  show: (bytes: Uint8Array) => { text: string; advance: number };
}

function parseCMap(text: string): { map: Map<number, string>; width: number } {
  const map = new Map<number, string>();
  let width = 0;
  const utf16 = (hex: string): string => {
    const h = hex.replace(/\s+/g, '');
    let s = '';
    for (let i = 0; i + 4 <= h.length; i += 4) s += String.fromCharCode(parseInt(h.slice(i, i + 4), 16));
    if (h.length % 4 === 2) s += String.fromCharCode(parseInt(h.slice(-2), 16));
    return s;
  };
  for (const block of text.matchAll(/begincodespacerange([\s\S]*?)endcodespacerange/g)) {
    for (const m of block[1]!.matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g)) width = Math.max(width, Math.ceil(m[1]!.length / 2));
  }
  for (const block of text.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
    for (const m of block[1]!.matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F\s]*)>/g)) {
      map.set(parseInt(m[1]!, 16), utf16(m[2]!));
      if (!width) width = Math.ceil(m[1]!.length / 2);
    }
  }
  for (const block of text.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    for (const m of block[1]!.matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*(<[0-9a-fA-F\s]*>|\[[^\]]*\])/g)) {
      const lo = parseInt(m[1]!, 16);
      const hi = Math.min(parseInt(m[2]!, 16), lo + 65535);
      if (!width) width = Math.ceil(m[1]!.length / 2);
      const dst = m[3]!;
      if (dst.startsWith('[')) {
        const items = [...dst.matchAll(/<([0-9a-fA-F\s]*)>/g)].map((x) => utf16(x[1]!));
        for (let c = lo; c <= hi && c - lo < items.length; c++) map.set(c, items[c - lo]!);
      } else {
        const base = dst.slice(1, -1).replace(/\s+/g, '');
        const head = base.slice(0, -4);
        const last = parseInt(base.slice(-4) || '0', 16);
        for (let c = lo; c <= hi; c++) map.set(c, utf16(head) + String.fromCharCode(last + (c - lo)));
      }
    }
  }
  return { map, width: width || 1 };
}

/** Advance widths (1/1000 em) by code: `/Widths` for simple fonts, the descendant's `/W` for Type 0. */
function widthTable(doc: Doc, fd: Dict, type0: boolean): (code: number) => number {
  if (type0) {
    const kids = doc.resolve(fd.get('DescendantFonts'));
    const cid = doc.dict(Array.isArray(kids) ? kids[0] : undefined);
    const dw = doc.num(cid?.get('DW')) ?? 1000;
    const map = new Map<number, number>();
    const w = doc.resolve(cid?.get('W'));
    if (Array.isArray(w)) {
      for (let i = 0; i < w.length && map.size < 70_000; ) {
        const first = doc.num(w[i]);
        const next = doc.resolve(w[i + 1]);
        if (first === null) break;
        if (Array.isArray(next)) {
          next.forEach((x, k) => map.set(first + k, doc.num(x) ?? dw));
          i += 2;
        } else {
          const last = doc.num(next) ?? first;
          const v = doc.num(w[i + 2]) ?? dw;
          for (let c = first; c <= last && c - first < 70_000; c++) map.set(c, v);
          i += 3;
        }
      }
    }
    return (c) => map.get(c) ?? dw;
  }
  const firstChar = doc.num(fd.get('FirstChar')) ?? 0;
  const widths = doc.resolve(fd.get('Widths'));
  const missing = doc.num(doc.dict(fd.get('FontDescriptor'))?.get('MissingWidth')) ?? 500;
  return (c) => (Array.isArray(widths) ? doc.num(widths[c - firstChar]) ?? missing : 500);
}

const FALLBACK: Font = { width: 1, show: (b) => ({ text: WIN.decode(b), advance: b.length * 0.5 }) };

async function loadFont(doc: Doc, fontObj: PdfObj | undefined): Promise<Font> {
  const fd = doc.dict(fontObj);
  if (!fd) return FALLBACK;
  const subtype = doc.name(fd.get('Subtype'));
  const type0 = subtype === 'Type0';
  const widthOf = widthTable(doc, fd, type0);
  const codes = (b: Uint8Array, width: number): number[] => {
    const out: number[] = [];
    for (let i = 0; i + width <= b.length; i += width) {
      let code = 0;
      for (let k = 0; k < width; k++) code = code * 256 + b[i + k]!;
      out.push(code);
    }
    return out;
  };
  const advance = (cs: readonly number[]): number => cs.reduce((n, c) => n + widthOf(c), 0) / 1000;
  const tu = doc.resolve(fd.get('ToUnicode'));
  if (tu instanceof Stream) {
    try {
      const cmap = parseCMap(latin1(await doc.decode(tu)));
      const width = type0 ? Math.max(2, cmap.width) : cmap.width;
      return {
        width,
        show: (b) => {
          const cs = codes(b, width);
          let text = '';
          for (const c of cs) text += cmap.map.get(c) ?? (width === 1 ? WIN.decode(Uint8Array.of(c)) : '');
          return { text, advance: advance(cs) };
        },
      };
    } catch {
      /* fall through */
    }
  }
  if (type0) return { width: 2, show: (b) => ({ text: '', advance: advance(codes(b, 2)) }) };
  const enc = doc.resolve(fd.get('Encoding'));
  const base = doc.name(enc instanceof Dict ? enc.get('BaseEncoding') : enc);
  const diffs = new Map<number, string>();
  if (enc instanceof Dict) {
    const d = doc.resolve(enc.get('Differences'));
    if (Array.isArray(d)) {
      let code = 0;
      for (const x of d) {
        if (typeof x === 'number') code = x;
        else if (x instanceof Name) diffs.set(code++, glyphChar(x.v));
      }
    }
  }
  const mac = base === 'MacRomanEncoding';
  return {
    width: 1,
    show: (b) => {
      let text = '';
      for (const c of b) {
        const d = diffs.get(c);
        if (d !== undefined) text += d;
        else if (mac && c >= 128) text += MAC_HIGH[c - 128] ?? '';
        else text += WIN.decode(Uint8Array.of(c));
      }
      return { text, advance: advance([...b]) };
    },
  };
}

// ---- content streams --------------------------------------------------------------------------------------
// Positions are tracked in user space (text matrix scale times font size), so a word gap becomes a space whether a
// generator writes space glyphs, TJ offsets, or separate runs placed with Td / Tm (Chromium, Word, LaTeX all differ).

interface Ctx {
  doc: Doc;
  lines: string[];
  line: string;
  chars: number;
  max: number;
  /** Text matrix state for the current BT block. */
  x: number;
  lineX: number;
  y: number | null;
  sx: number;
  sy: number;
  size: number;
  /** Where the previous run on this line ended, or null at a line start. */
  end: number | null;
}

function newline(ctx: Ctx): void {
  const t = ctx.line.replace(/\s+/g, ' ').trim();
  if (t) {
    ctx.lines.push(t);
    ctx.chars += t.length;
  }
  ctx.line = '';
  ctx.end = null;
}

function moveTo(ctx: Ctx, y: number): void {
  if (ctx.y !== null && Math.abs(y - ctx.y) > Math.max(1, ctx.size * ctx.sy * 0.3)) newline(ctx);
  ctx.y = y;
}

function showText(ctx: Ctx, font: Font, s: Str): void {
  const r = font.show(s.bytes);
  const em = ctx.size * ctx.sx;
  if (ctx.end !== null && ctx.x - ctx.end > em * 0.15 && ctx.line && !/\s$/.test(ctx.line) && !/^\s/.test(r.text)) ctx.line += ' ';
  // eslint-disable-next-line no-control-regex
  ctx.line += r.text.replace(/[\u0000-\u0008\u000b-\u001f]/g, '');
  ctx.x += r.advance * em;
  ctx.end = ctx.x;
}

async function runContent(ctx: Ctx, data: Uint8Array, resources: Dict | null, depth: number): Promise<void> {
  const doc = ctx.doc;
  const fonts = new Map<string, Font>();
  const fontDict = doc.dict(resources?.get('Font'));
  const xobjs = doc.dict(resources?.get('XObject'));
  let font: Font = FALLBACK;
  const lex = new Lexer(data);
  const stack: PdfObj[] = [];
  const n = (o: PdfObj | undefined, d = 0): number => (typeof o === 'number' && Number.isFinite(o) ? o : d);
  for (let guard = 0; guard < 2_000_000; guard++) {
    if (ctx.chars > ctx.max) return;
    const o = lex.read();
    if (o === undefined) break;
    if (!(o instanceof Op)) {
      stack.push(o);
      if (stack.length > 64) stack.shift();
      continue;
    }
    const args = stack.splice(0);
    switch (o.v) {
      case 'BT':
        ctx.x = ctx.lineX = 0;
        ctx.sx = ctx.sy = 1;
        ctx.end = null;
        break;
      case 'Tf': {
        const name = args[0] instanceof Name ? args[0].v : '';
        if (!fonts.has(name)) fonts.set(name, await loadFont(doc, fontDict?.get(name)));
        font = fonts.get(name)!;
        ctx.size = Math.abs(n(args[1], 1)) || 1;
        break;
      }
      case 'Tm': {
        const [a, b, c, d, e, f] = [n(args[0], 1), n(args[1]), n(args[2]), n(args[3], 1), n(args[4]), n(args[5])];
        ctx.sx = Math.hypot(a, b) || 1;
        ctx.sy = Math.hypot(c, d) || 1;
        moveTo(ctx, f);
        ctx.x = ctx.lineX = e;
        break;
      }
      case 'Td':
      case 'TD': {
        const tx = n(args[0]);
        const ty = n(args[1]);
        ctx.lineX += tx * ctx.sx;
        ctx.x = ctx.lineX;
        if (Math.abs(ty) > 0.01) {
          if (ctx.y === null) ctx.y = 0;
          moveTo(ctx, ctx.y + ty * ctx.sy);
        }
        break;
      }
      case 'T*':
        newline(ctx);
        ctx.x = ctx.lineX;
        break;
      case 'Tj':
        if (args[0] instanceof Str) showText(ctx, font, args[0]);
        break;
      case "'":
      case '"': {
        newline(ctx);
        ctx.x = ctx.lineX;
        const s = args[o.v === "'" ? 0 : 2];
        if (s instanceof Str) showText(ctx, font, s);
        break;
      }
      case 'TJ': {
        for (const x of Array.isArray(args[0]) ? args[0] : []) {
          if (typeof x === 'number') ctx.x -= (x / 1000) * ctx.size * ctx.sx;
          else if (x instanceof Str) showText(ctx, font, x);
        }
        break;
      }
      case 'ID': {
        // Inline image data: skip to EI.
        const b = lex.b;
        let p = lex.pos + 1;
        while (p < b.length - 2 && !(isWs(b[p - 1]!) && b[p] === 69 && b[p + 1] === 73 && (p + 2 >= b.length || isWs(b[p + 2]!)))) p++;
        lex.pos = p + 2;
        break;
      }
      case 'Do': {
        if (depth >= 3 || !(args[0] instanceof Name)) break;
        const x = doc.resolve(xobjs?.get(args[0].v));
        if (x instanceof Stream && doc.name(x.dict.get('Subtype')) === 'Form') {
          try {
            await runContent(ctx, await doc.decode(x), doc.dict(x.dict.get('Resources')) ?? resources, depth + 1);
          } catch {
            /* skip an unreadable form */
          }
        }
        break;
      }
      default:
        break;
    }
  }
}

// ---- pages and outline ------------------------------------------------------------------------------------

interface PageRef {
  dict: Dict;
  resources: Dict | null;
  objNum: number | null;
}

function collectPages(doc: Doc, node: PdfObj | undefined, inherited: Dict | null, out: PageRef[], seen: Set<number>, max: number, depth = 0): void {
  if (out.length >= max || depth > 32) return;
  const num = node instanceof Ref ? node.num : null;
  if (num !== null) {
    if (seen.has(num)) return;
    seen.add(num);
  }
  const d = doc.dict(node);
  if (!d) return;
  const res = doc.dict(d.get('Resources')) ?? inherited;
  const kids = doc.resolve(d.get('Kids'));
  if (Array.isArray(kids)) for (const k of kids) collectPages(doc, k, res, out, seen, max, depth + 1);
  else out.push({ dict: d, resources: res, objNum: num });
}

/** PDF text strings: UTF-16BE with a BOM, else PDFDocEncoding (close enough to Latin-1 for titles). */
export function textString(s: Str): string {
  const b = s.bytes;
  if (b.length >= 2 && b[0] === 0xfe && b[1] === 0xff) {
    let out = '';
    for (let i = 2; i + 1 < b.length; i += 2) out += String.fromCharCode((b[i]! << 8) | b[i + 1]!);
    return out;
  }
  return WIN.decode(b);
}

function readOutline(doc: Doc, pageIndex: Map<number, number>): PdfText['outline'] {
  const out: PdfText['outline'] = [];
  const root = doc.dict(doc.trailer.get('Root'));
  const outlines = doc.dict(root?.get('Outlines'));
  const seen = new Set<number>();
  const pageOf = (dest: PdfObj | undefined): number | null => {
    const d = doc.resolve(dest);
    const arr = Array.isArray(d) ? d : d instanceof Dict ? doc.resolve(d.get('D')) : null;
    if (Array.isArray(arr) && arr[0] instanceof Ref) {
      const i = pageIndex.get(arr[0].num);
      return i === undefined ? null : i + 1;
    }
    return null;
  };
  const walk = (first: PdfObj | undefined, level: number): void => {
    let cur = first;
    for (let i = 0; cur && i < 1000 && out.length < 400; i++) {
      if (cur instanceof Ref) {
        if (seen.has(cur.num)) return;
        seen.add(cur.num);
      }
      const d = doc.dict(cur);
      if (!d) return;
      const t = doc.resolve(d.get('Title'));
      const title = t instanceof Str ? textString(t).replace(/\s+/g, ' ').trim() : '';
      const action = doc.dict(d.get('A'));
      const page = pageOf(d.get('Dest')) ?? (action ? pageOf(action.get('D')) : null);
      if (title) out.push({ title: title.slice(0, 160), page, level });
      if (level < 4) walk(d.get('First'), level + 1);
      cur = d.get('Next');
    }
  };
  if (outlines) walk(outlines.get('First'), 0);
  return out;
}

/** Text of a PDF, page by page. Throws only when the bytes are not a PDF at all. */
export async function extractPdfText(bytes: Uint8Array, opts: ExtractOptions = {}): Promise<PdfText> {
  if (latin1(bytes.subarray(0, 1024)).indexOf('%PDF-') < 0) throw new Error('Not a PDF');
  const doc = new Doc(bytes, opts.inflate ?? inflate);
  await doc.load();
  if (doc.trailer.get('Encrypt')) return { pages: [], outline: [], encrypted: true, pageCount: 0 };
  const root = doc.dict(doc.trailer.get('Root'));
  const refs: PageRef[] = [];
  const max = opts.maxPages ?? 1500;
  collectPages(doc, root?.get('Pages'), null, refs, new Set(), max);
  if (refs.length === 0) {
    const nums = [...doc.objs.keys()].sort((a, b) => a - b);
    for (const n of nums) {
      const d = doc.objs.get(n);
      if (d instanceof Dict && doc.name(d.get('Type')) === 'Page' && refs.length < max) refs.push({ dict: d, resources: doc.dict(d.get('Resources')), objNum: n });
    }
  }
  const pageIndex = new Map<number, number>();
  refs.forEach((p, i) => {
    if (p.objNum !== null) pageIndex.set(p.objNum, i);
  });
  const maxChars = opts.maxChars ?? 400_000;
  const ctx: Ctx = { doc, lines: [], line: '', chars: 0, max: maxChars, x: 0, lineX: 0, y: null, sx: 1, sy: 1, size: 1, end: null };
  const pages: string[][] = [];
  for (const p of refs) {
    ctx.lines = [];
    ctx.line = '';
    ctx.y = null;
    ctx.end = null;
    if (ctx.chars <= maxChars) {
      const c = doc.resolve(p.dict.get('Contents'));
      const parts = (Array.isArray(c) ? c : c ? [c] : []).map((x) => doc.resolve(x)).filter((x): x is Stream => x instanceof Stream);
      const chunks: Uint8Array[] = [];
      for (const s of parts) {
        try {
          chunks.push(await doc.decode(s), Uint8Array.of(10));
        } catch {
          /* unreadable content stream: skip it */
        }
      }
      const all = new Uint8Array(chunks.reduce((n, x) => n + x.length, 0));
      let o = 0;
      for (const x of chunks) {
        all.set(x, o);
        o += x.length;
      }
      try {
        await runContent(ctx, all, p.resources, 0);
      } catch {
        /* keep what was read */
      }
      newline(ctx);
    }
    pages.push(ctx.lines);
  }
  return { pages, outline: readOutline(doc, pageIndex), encrypted: false, pageCount: refs.length };
}

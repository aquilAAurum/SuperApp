// Readable names (0.11.0): "acme_corp" → "Acme Corp", "john smith" → "John Smith". Pure, no DOM, no SDK.
// Only names that are all lowercase or contain underscores are touched; a name with any capital letter
// in it (mixed case or all caps) is the owner's spelling and is left exactly as it is.

/** Spelled out as written here when they appear as a whole word. */
const SPECIAL: Record<string, string> = {
  // legal forms
  llc: 'LLC', llp: 'LLP', lp: 'LP', plc: 'PLC', inc: 'Inc.', ltd: 'Ltd.', gmbh: 'GmbH', pllc: 'PLLC', pc: 'PC',
  // generational suffixes and credentials
  jr: 'Jr.', sr: 'Sr.', ii: 'II', iii: 'III', iv: 'IV', phd: 'PhD', md: 'MD', mba: 'MBA', cpa: 'CPA', cfa: 'CFA', esq: 'Esq.', dds: 'DDS', pmp: 'PMP',
  // common acronyms
  ai: 'AI', ar: 'AR', vr: 'VR', ml: 'ML', hr: 'HR', pr: 'PR', qa: 'QA', ui: 'UI', ux: 'UX', api: 'API', crm: 'CRM', erp: 'ERP', saas: 'SaaS', iot: 'IoT', b2b: 'B2B', b2c: 'B2C', 'r&d': 'R&D',
  ceo: 'CEO', cfo: 'CFO', cto: 'CTO', coo: 'COO', cmo: 'CMO', vp: 'VP', svp: 'SVP', evp: 'EVP',
  ibm: 'IBM', hp: 'HP', ge: 'GE', aws: 'AWS', bmw: 'BMW', ups: 'UPS', nasa: 'NASA', fbi: 'FBI', nhs: 'NHS', mit: 'MIT', ucla: 'UCLA', nyu: 'NYU', usc: 'USC',
  usa: 'USA', uk: 'UK', eu: 'EU', uae: 'UAE', nyc: 'NYC', dc: 'DC', sf: 'SF',
};
/** Lowercase inside a name (never first or last): name particles and short joining words. */
const PARTICLES = new Set(['van', 'von', 'de', 'der', 'den', 'del', 'della', 'di', 'da', 'du', 'le', 'la', 'dos', 'das', 'ter', 'ten', 'bin', 'ibn', 'y', 'of', 'and', 'the', 'for', 'in', 'on', 'at', 'a', 'an', 'to', 'by', '&']);
/** "Mac" is only a prefix in these (Mack, Macy, Macon are names of their own). */
const MAC_NAMES = new Set(['macdonald', 'macleod', 'mackenzie', 'macarthur', 'macmillan', 'macgregor', 'macintyre', 'macintosh', 'maclean', 'macneil', 'macpherson', 'macrae', 'macaulay']);

const upperFirst = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

function word(w: string): string {
  if (!w) return w;
  const dot = w.endsWith('.') ? '.' : '';
  const core = dot ? w.slice(0, -1) : w;
  const special = SPECIAL[core];
  if (special) return special.endsWith('.') ? special : special + dot;
  if (core.includes('-')) return core.split('-').map(word).join('-') + dot;
  const apos = /^([^'’]+)(['’])([^'’]+)$/.exec(core);
  if (apos) {
    const [, pre, mark, post] = apos as unknown as [string, string, string, string];
    // O'Brien, D'Angelo; but Mike's
    return upperFirst(pre) + mark + (pre.length <= 2 && post.length > 1 ? upperFirst(post) : post) + dot;
  }
  if (/^mc\p{L}{2,}$/u.test(core)) return 'Mc' + upperFirst(core.slice(2)) + dot;
  if (MAC_NAMES.has(core)) return 'Mac' + upperFirst(core.slice(3)) + dot;
  return upperFirst(core) + dot;
}

/** True for a name that is all lowercase or has underscores (and is a name, not an email, link or number). */
export function needsReadableName(s: string): boolean {
  const t = typeof s === 'string' ? s.trim() : '';
  if (!t || !/\p{L}/u.test(t) || t.includes('@') || /^[a-z][a-z0-9+.-]*:\/\//i.test(t)) return false;
  if (t.includes('_')) return true;
  return !/\p{Lu}/u.test(t) && /\p{Ll}/u.test(t);
}

/**
 * A readable version of a name: underscores (and in a single-word slug, hyphens and dots) become spaces;
 * each word is capitalised, with particles (van, de, of), O'Brien, McDonald, suffixes (Jr., III) and known
 * acronyms (LLC, Inc., IBM, USA, AI) handled. Names that already have capitals are returned unchanged.
 */
export function readableName(s: string): string {
  if (!needsReadableName(s)) return s;
  const raw = s.trim();
  const slug = !/\s/.test(raw);
  const spaced = (slug ? raw.replace(/[_.-]+/g, ' ') : raw.replace(/_+/g, ' ')).replace(/\s+/g, ' ').trim();
  const words = spaced.toLowerCase().split(' ');
  return words
    .map((w, i) => (i > 0 && i < words.length - 1 && PARTICLES.has(w) ? w : word(w)))
    .join(' ');
}

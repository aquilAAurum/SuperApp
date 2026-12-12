import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, signIn, test, type MockServer } from './fixtures.ts';

// Contacts subapp (SA-2026-007 P2) inside the real shell, against the mocked server.
// Fictional records only (no real vault data in the repo).
const contacts = (page: Page) => page.frameLocator('iframe[data-app-id="contacts"]');
const id = (s: string) => s.padEnd(15, '0').slice(0, 15);
const iso = (d: Date) => d.toISOString().slice(0, 10);
const daysAgo = (n: number) => iso(new Date(Date.now() - n * 864e5));

function seed(server: MockServer): void {
  let clock = 0;
  const put = (collection: string, rec: Record<string, unknown>) =>
    server.ops.records.set(`${collection}/${rec.id}`, { owner: 'user00000000001', deleted: false, version: 1, updated: new Date(1_690_000_000_000 + ++clock * 1000).toISOString(), ...rec } as never);
  put('contacts_entities', { id: id('ava'), kind: 'person', title: 'Ava Torres', body: 'Met at the expo.' });
  put('contacts_entities', { id: id('ben'), kind: 'person', title: 'Ben Okafor' });
  put('contacts_entities', { id: id('northwind'), kind: 'organization', title: 'Northwind Foods' });
  put('contacts_people', { id: id('pava'), entity: id('ava'), display_name: 'Ava Torres', job_title: 'Director of Ops', current_org: id('northwind'), cadence_days: 30, last_touch: daysAgo(40) });
  put('contacts_people', { id: id('pben'), entity: id('ben'), display_name: 'Ben Okafor', cadence_days: 90, last_touch: daysAgo(10) });
  put('contacts_organizations', { id: id('onw'), entity: id('northwind'), name: 'Northwind Foods', industry: 'Food' });
  put('contacts_contact_points', { id: id('cpava'), entity: id('ava'), channel: 'email', value: 'ava@northwind.example', value_norm: 'ava@northwind.example', is_primary: true, is_valid: true, source: 'vault' });
  put('contacts_edges', { id: id('g1'), source: id('ava'), target: id('northwind'), relation: 'works_at', origin: 'frontmatter' });
  put('contacts_edges', { id: id('g2'), source: id('ben'), target: id('northwind'), relation: 'worked_at', origin: 'frontmatter' });
  // The server's reach-out projection for Ava (deep link by person id) and Ben (by entity id).
  put('core_agenda', { id: id('reachava'), kind: 'task', title: 'Reach out to Ava Torres', start: daysAgo(5), all_day: true, status: 'open', source_app: 'contacts', person: id('pava'), deep_link: `superapp://contacts/person/${id('pava')}` });
  put('core_agenda', { id: id('reachben'), kind: 'task', title: 'Reach out to Ben Okafor', start: daysAgo(2), all_day: true, status: 'open', source_app: 'contacts', person: id('pben'), deep_link: `superapp://contacts/person/${id('ben')}` });
}

async function openContacts(page: Page): Promise<void> {
  await page.getByTestId('tile-contacts').click();
  await expect(contacts(page).locator('#main[data-loaded="true"][data-entities="3"]')).toBeAttached({ timeout: 10_000 });
}

test.describe('Contacts subapp', () => {
  test.beforeEach(async ({ page, server }) => {
    seed(server);
    if (process.env.DEBUG_CONTACTS) page.on('console', (m) => console.log('CONSOLE', m.text()));
    await signIn(page);
  });

  test('the launcher shows the app under the new name', async ({ page }) => {
    await expect(page.getByRole('heading', { level: 1, name: '~Supra~' })).toBeVisible();
    await expect(page.getByTestId('tile-contacts')).toContainText('Contacts');
  });

  test('a person on Today opens their card in Contacts from the contact sheet, cold and while Contacts is running', async ({ page }) => {
    const viaSheet = async (name: RegExp) => {
      await page.getByTestId('reach-aging').getByRole('button', { name }).click();
      await page.getByTestId('contact-sheet').getByRole('button', { name: 'Open in Contacts' }).click();
      await expect(page.getByTestId('contact-sheet')).toBeHidden();
    };
    await viaSheet(/Reach out to Ava Torres/);
    await expect(contacts(page).getByRole('heading', { level: 2, name: 'Ava Torres' })).toBeVisible({ timeout: 10_000 });
    await page.getByRole('button', { name: 'Back to launcher' }).click();
    await viaSheet(/Reach out to Ben Okafor/);
    await expect(contacts(page).getByRole('heading', { level: 2, name: 'Ben Okafor' })).toBeVisible();
  });

  test('Today lists who is overdue from the synced records', async ({ page }) => {
    await openContacts(page);
    const f = contacts(page);
    await expect(f.getByTestId('today-summary')).toHaveText('1 due this week (1 overdue)');
    await expect(f.getByTestId('due-list').getByRole('button')).toHaveCount(1);
    await expect(f.getByTestId('due-list')).toContainText('Ava Torres');
    await expect(f.getByTestId('due-list')).toContainText('Overdue 10d');
    await expect(f.getByTestId('precutover')).toBeVisible();
  });

  test('search finds people by org and opens a card with reach and relationships', async ({ page }) => {
    await openContacts(page);
    const f = contacts(page);
    await f.getByRole('button', { name: 'People' }).click();
    await f.getByLabel('Search').fill('northwind');
    await expect(f.getByTestId('search-results').getByRole('button')).toHaveCount(1);
    await f.getByTestId('search-results').getByRole('button', { name: /Ava Torres/ }).click();
    await expect(f.getByRole('heading', { level: 2, name: 'Ava Torres' })).toBeFocused();
    await expect(f.getByTestId('card-points')).toContainText('ava@northwind.example');
    await f.getByRole('button', { name: /^Northwind Foods/ }).click();
    await expect(f.getByRole('heading', { level: 2, name: 'Northwind Foods' })).toBeVisible();
    await expect(f.getByRole('button', { name: /Ben Okafor/ })).toBeVisible(); // former people (backlink)
    await f.getByRole('button', { name: '← Back' }).click();
    await expect(f.getByRole('heading', { level: 2, name: 'Ava Torres' })).toBeVisible();
  });

  test('logging a touch writes through the ops route and takes the person off Today', async ({ page, server }) => {
    await openContacts(page);
    const f = contacts(page);
    await f.getByTestId('due-list').getByRole('button', { name: /Ava Torres/ }).click();
    await f.getByRole('button', { name: 'Log a touch' }).click();
    await f.getByRole('button', { name: 'Call', exact: true }).click();
    await f.getByLabel('Note (optional)').fill('Caught up about Q1');
    await f.getByRole('button', { name: 'Save' }).click();
    await expect(f.getByTestId('card-timeline')).toContainText('Caught up about Q1');
    await expect.poll(() => server.ops.liveRecords('contacts_interactions').length, { timeout: 15_000 }).toBe(1);
    const today = iso(new Date());
    expect(server.ops.liveRecords('contacts_interactions')[0]).toMatchObject({ entity: id('ava'), kind: 'Call', occurred_on: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), source: 'contacts-app' });
    await expect.poll(() => server.ops.liveRecords('contacts_people').find((p) => p.id === id('pava'))?.version).toBe(2);
    expect(String(server.ops.liveRecords('contacts_people').find((p) => p.id === id('pava'))?.last_touch).slice(0, 7)).toBe(today.slice(0, 7));
    await f.getByRole('button', { name: 'Today' }).click();
    await expect(f.getByTestId('today-summary')).toHaveText('0 due this week (0 overdue)');
  });

  test('editing rejects a bad date and saves a valid cadence', async ({ page, server }) => {
    await openContacts(page);
    const f = contacts(page);
    await f.getByRole('button', { name: 'People' }).click();
    await f.getByTestId('search-results').getByRole('button', { name: /Ben Okafor/ }).click();
    await f.getByRole('button', { name: 'Edit' }).click();
    await f.getByLabel('Next touch (YYYY-MM-DD)').fill('2026-02-30');
    await f.getByRole('button', { name: 'Save' }).click();
    await expect(f.getByText('Use YYYY-MM-DD.')).toBeVisible();
    await f.getByLabel('Next touch (YYYY-MM-DD)').fill('');
    await f.getByLabel('Reach out every (days)').fill('14');
    await f.getByRole('button', { name: 'Save' }).click();
    await expect(f.getByTestId('card-details')).toContainText('every 14 days');
    await expect.poll(() => server.ops.liveRecords('contacts_people').find((p) => p.id === id('pben'))?.cadence_days, { timeout: 15_000 }).toBe(14);
  });

  test('the graph view renders the network and opens a card from a node', async ({ page }) => {
    await openContacts(page);
    const f = contacts(page);
    await f.getByRole('button', { name: 'Graph' }).click();
    await expect(f.locator('canvas#c')).toBeVisible();
    await expect(f.locator('#stats')).toContainText('3');
    await f.getByLabel('Search the graph').fill('ava');
    await f.locator('#res li').first().click();
    await f.getByRole('button', { name: 'Open card' }).click();
    await expect(f.getByRole('heading', { level: 2, name: 'Ava Torres' })).toBeVisible();
  });

  test('Contacts screens meet WCAG 2.1 AA (axe-core)', async ({ page }) => {
    await openContacts(page);
    const f = contacts(page);
    const scan = async () => {
      const r = await new AxeBuilder({ page }).include('iframe[data-app-id="contacts"]').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
      expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
    };
    await scan();
    await f.getByRole('button', { name: 'People' }).click();
    await scan();
    await f.getByTestId('search-results').getByRole('button', { name: /Ava Torres/ }).click();
    await scan();
  });

  test('cards v0.2: one row per person per company with title and roles; department edit groups people; in-app back goes back one card', async ({ page, server }) => {
    // Ben is also Northwind's primary contact and mentioned in its note: still one row.
    let clock = 100;
    const put = (collection: string, rec: Record<string, unknown>) =>
      server.ops.records.set(`${collection}/${rec.id}`, { owner: 'user00000000001', deleted: false, version: 1, updated: new Date(1_690_000_000_000 + ++clock * 1000).toISOString(), ...rec } as never);
    put('contacts_edges', { id: id('g3'), source: id('northwind'), target: id('ben'), relation: 'primary_contact', origin: 'frontmatter' });
    put('contacts_edges', { id: id('g4'), source: id('northwind'), target: id('ben'), relation: 'mentions', origin: 'body' });
    await openContacts(page);
    const f = contacts(page);
    await f.getByRole('button', { name: 'People' }).click();
    await f.getByTestId('search-results').getByRole('button', { name: /Ava Torres/ }).click();
    await f.getByRole('button', { name: /^Northwind Foods/ }).click();
    await expect(f.getByRole('heading', { level: 2, name: 'Northwind Foods' })).toBeVisible();
    await expect(f.locator('button.c-row', { hasText: 'Ben Okafor' })).toHaveCount(1);
    await expect(f.locator('button.c-row', { hasText: 'Ben Okafor' })).toContainText('former · primary contact');
    await expect(f.locator('button.c-row', { hasText: 'Ava Torres' })).toContainText('Director of Ops · current');

    // Departments belong to the company: Edit departments → a new "Operations" department for Ava.
    await f.getByRole('button', { name: 'Edit departments' }).click();
    await f.getByLabel('Department of Ava Torres').selectOption('__new__');
    await f.getByLabel('New department for Ava Torres').fill('Operations');
    await f.getByTestId('departments-form').getByRole('button', { name: 'Save' }).click();
    await expect(f.locator('h4.c-group', { hasText: 'Operations' })).toBeVisible(); // instantly, before any reload
    await expect.poll(() => (server.ops.liveRecords('contacts_organizations').find((o) => o.id === id('onw')) as { departments?: unknown } | undefined)?.departments, { timeout: 15_000 }).toEqual([{ name: 'Operations', people: [id('ava')] }]);

    // Ava's card shows the department next to the company; Back goes one card at a time.
    await f.locator('button.c-row', { hasText: 'Ava Torres' }).click();
    await expect(f.locator(`button.c-row[data-entity="${id('northwind')}"]`)).toContainText('current · Operations');
    await f.getByRole('button', { name: '← Back' }).click();
    await expect(f.getByRole('heading', { level: 2, name: 'Northwind Foods' })).toBeVisible();
    await f.getByRole('button', { name: '← Back' }).click();
    await expect(f.getByRole('heading', { level: 2, name: 'Ava Torres' })).toBeVisible();
    await f.getByRole('button', { name: '← Back' }).click();
    await expect(f.getByRole('heading', { level: 2, name: 'People' })).toBeVisible();
  });

  test('a linked name without a contact record can still be logged, and the card updates at once', async ({ page, server }) => {
    server.ops.records.set(`contacts_entities/${id('ghost')}`, { id: id('ghost'), owner: 'user00000000001', deleted: false, version: 1, updated: new Date(1_690_000_201_000).toISOString(), kind: 'person', title: 'Gus Ghost', is_ghost: true } as never);
    await page.getByTestId('tile-contacts').click();
    const f = contacts(page);
    await expect(f.locator('#main[data-loaded="true"][data-entities="4"]')).toBeAttached({ timeout: 10_000 });
    await f.getByRole('button', { name: 'People' }).click();
    await f.getByTestId('search-results').getByRole('button', { name: /Gus Ghost/ }).click();
    await f.getByRole('button', { name: 'Log a touch' }).click();
    await f.getByLabel('Note (optional)').fill('Met at the plant');
    await f.getByRole('button', { name: 'Save' }).click();
    await expect(f.getByTestId('card-timeline')).toContainText('Met at the plant');
    await expect.poll(() => server.ops.liveRecords('contacts_interactions').map((r) => r.entity), { timeout: 15_000 }).toEqual([id('ghost')]);
  });

  test('cadence is one tap on the card, for contacts and for linked names without a record', async ({ page, server }) => {
    server.ops.records.set(`contacts_entities/${id('gwen')}`, { id: id('gwen'), owner: 'user00000000001', deleted: false, version: 1, updated: new Date(1_690_000_301_000).toISOString(), kind: 'person', title: 'Gwen Linked', is_ghost: true } as never);
    await page.getByTestId('tile-contacts').click();
    const f = contacts(page);
    await expect(f.locator('#main[data-loaded="true"][data-entities="4"]')).toBeAttached({ timeout: 10_000 });
    await f.getByRole('button', { name: 'People' }).click();
    await f.getByTestId('search-results').getByRole('button', { name: /Ben Okafor/ }).click();
    const cadence = f.getByTestId('cadence');
    await expect(cadence.getByRole('button', { name: 'Quarterly' })).toHaveAttribute('aria-pressed', 'true'); // seeded at 90 days
    await cadence.getByRole('button', { name: 'Monthly' }).click();
    await expect(f.getByTestId('card-details')).toContainText('Monthly (every 30 days)');
    await expect(cadence.getByRole('button', { name: 'Monthly' })).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => server.ops.liveRecords('contacts_people').find((p) => p.id === id('pben'))?.cadence_days, { timeout: 15_000 }).toBe(30);

    await f.getByRole('button', { name: '← Back' }).click();
    await f.getByTestId('search-results').getByRole('button', { name: /Gwen Linked/ }).click();
    await f.getByTestId('cadence').getByRole('button', { name: 'Quarterly' }).click();
    await expect(f.getByTestId('card-health')).toBeVisible(); // now on a schedule
    await expect.poll(() => server.ops.liveRecords('contacts_people').find((p) => p.entity === id('gwen'))?.cadence_days, { timeout: 15_000 }).toBe(90);
  });

  test('0.3.0: fix a record\'s type, browse everyone with the A–Z bar, and "Off" takes a person out of Today', async ({ page, server }) => {
    let t = 1_690_000_400_000;
    const put = (collection: string, rec: Record<string, unknown>) =>
      server.ops.records.set(`${collection}/${rec.id}`, { owner: 'user00000000001', deleted: false, version: 1, updated: new Date((t += 1000)).toISOString(), ...rec } as never);
    // A company the importer took for a person, and enough people to pass the old 100-row cap.
    put('contacts_entities', { id: id('acmecorp'), kind: 'person', title: 'Acme Corp' });
    put('contacts_people', { id: id('pacme'), entity: id('acmecorp'), display_name: 'Acme Corp' });
    for (let i = 0; i < 126; i++) {
      const name = `${String.fromCharCode(65 + (i % 26))}ndy Person ${String(i).padStart(3, '0')}`;
      put('contacts_entities', { id: `zz${String(i).padStart(13, '0')}`, kind: 'person', title: name });
    }
    await page.getByTestId('tile-contacts').click();
    const f = contacts(page);
    await expect(f.locator('#main[data-loaded="true"][data-entities="130"]')).toBeAttached({ timeout: 15_000 });

    // Everyone is listed and the letter bar jumps.
    await f.getByRole('button', { name: 'People', exact: true }).click();
    await expect(f.getByTestId('result-count').or(f.locator('#result-count'))).toHaveText('129 results'); // 129 people (Northwind is an organization), past the old 100 cap
    await f.getByTestId('letters').getByRole('button', { name: 'Jump to Z' }).click();
    await expect(f.locator('#letter-Z')).toBeFocused();

    // Acme Corp is a company: change its type on the card.
    await f.getByLabel('Search').fill('acme');
    await f.getByTestId('search-results').getByRole('button', { name: /Acme Corp/ }).click();
    await f.getByTestId('type').selectOption('organization');
    await expect(f.getByRole('button', { name: 'Log a touch' })).toHaveCount(0);
    await expect.poll(() => server.ops.liveRecords('contacts_entities').find((e) => e.id === id('acmecorp'))?.kind, { timeout: 15_000 }).toBe('organization');
    await expect.poll(() => server.ops.liveRecords('contacts_people').some((p) => p.id === id('pacme')), { timeout: 15_000 }).toBe(false);
    await expect.poll(() => server.ops.liveRecords('contacts_organizations').some((o) => o.entity === id('acmecorp')), { timeout: 15_000 }).toBe(true);

    // Ava is overdue on Today; "Off" removes her and clears any pending next touch.
    await f.getByRole('button', { name: 'Today' }).click();
    await f.getByTestId('due-list').getByRole('button', { name: /Ava Torres/ }).click();
    await f.getByTestId('cadence').getByRole('button', { name: 'Off' }).click();
    await f.getByRole('button', { name: 'Today' }).click();
    await expect(f.getByTestId('today-summary')).toHaveText('0 due this week (0 overdue)');
    await expect.poll(() => server.ops.liveRecords('contacts_people').find((p) => p.id === id('pava'))?.no_reach_out, { timeout: 15_000 }).toBe(true);
  });

  test('0.4.2: sending accounts in Settings; Email opens the mail app chooser with a From reminder, and the choice is remembered', async ({ page, server }) => {
    await openContacts(page);
    const f = contacts(page);
    await f.getByRole('button', { name: 'Settings' }).click();
    for (const [label, address, opener] of [['Baypath', 'nick@baypath.example', 'gmail_app'], ['Milford', 'nick@milford.example', 'outlook_app']] as const) {
      await f.getByLabel('Name').fill(label);
      await f.getByLabel('Email address').fill(address);
      await f.getByLabel('Opens with').selectOption(opener);
      await f.getByRole('button', { name: 'Add account' }).click();
      await expect(f.getByTestId('identities')).toContainText(label);
    }
    await expect.poll(() => server.ops.liveRecords('contacts_identities').length, { timeout: 15_000 }).toBe(2);

    await f.getByRole('button', { name: 'People', exact: true }).click();
    await f.getByTestId('search-results').getByRole('button', { name: /Ava Torres/ }).click();
    await expect(f.getByTestId('reach-bar').getByRole('button', { name: 'Email from Baypath' })).toBeVisible();
    await f.getByTestId('from-account').getByRole('button', { name: 'Milford' }).click();
    await expect(f.getByTestId('reach-bar').getByRole('button', { name: 'Email from Milford' })).toBeVisible();
    await expect(f.getByTestId('from-reminder')).toHaveText('Pick Outlook, then set From to nick@milford.example before you send.');
    await expect.poll(() => server.ops.liveRecords('contacts_people').find((p) => p.id === id('pava'))?.preferred_identity, { timeout: 15_000 }).toBeTruthy();

    // The browser build hands off with window.open; record the link instead of opening it.
    await page.evaluate(() => {
      (window as unknown as { opened: string[] }).opened = [];
      window.open = ((u: string) => void (window as unknown as { opened: string[] }).opened.push(u)) as unknown as typeof window.open;
    });
    await f.getByTestId('reach-bar').getByRole('button', { name: 'Email from Milford' }).click();
    // apps.launch is a consent scope and each test starts without grants: the sheet always asks first.
    await page.getByRole('button', { name: 'Allow', exact: true }).click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { opened: string[] }).opened)).toEqual(['mailto:ava@northwind.example']);
    await expect(f.getByTestId('log-form')).toBeVisible(); // quick-log for when you come back
    await expect(f.getByRole('button', { name: 'Email', exact: true })).toHaveAttribute('aria-pressed', 'true');
  });

  test('0.5.0: contexts set up and suggested, notice on the card, Work lens, vault retired', async ({ page, server }) => {
    await openContacts(page);
    const f = contacts(page);
    await f.getByRole('button', { name: 'Settings' }).click();
    await f.getByTestId('seed-contexts').click();
    await expect.poll(() => server.ops.liveRecords('contacts_contexts').length, { timeout: 15_000 }).toBe(7);

    // Link Northwind Foods to Work › USCD; its people are then suggested for USCD.
    const uscd = f.locator('details[data-context]', { hasText: 'Work › USCD' });
    await uscd.locator('summary').click();
    await uscd.getByLabel('Add an organization to Work › USCD').fill('northwind');
    await uscd.getByRole('button', { name: /Northwind Foods/ }).click();
    await expect(f.getByTestId('suggestions')).toContainText('Ava Torres');
    await expect(f.getByTestId('suggestions')).toContainText('→ Work › USCD');
    await f.getByTestId('accept-all').click();
    await expect.poll(() => server.ops.liveRecords('contacts_memberships').length, { timeout: 15_000 }).toBe(2); // Ava and Ben

    // The card names the context and what to use; nothing is chosen for you.
    await f.getByRole('button', { name: 'People', exact: true }).click();
    await f.getByTestId('lens').selectOption({ label: 'Personal' });
    await expect(f.locator('#result-count')).toHaveText('Nothing here yet.');
    await f.getByTestId('lens').selectOption({ label: 'Work' });
    await expect(f.locator('#result-count')).toHaveText('2 results');
    await f.getByTestId('search-results').getByRole('button', { name: /Ava Torres/ }).click();
    await expect(f.getByTestId('context-notice')).toContainText('Work › USCD');
    await expect(f.getByTestId('context-notice')).toContainText('Google Voice');

    // Phone contacts: the browser build has no address book and says so instead of failing silently.
    await f.getByRole('button', { name: 'Settings' }).click();
    await f.getByLabel('Search your phone contacts').fill('ava');
    await f.getByTestId('phone-panel').getByRole('button', { name: 'Search' }).click();
    const allow = page.getByRole('button', { name: 'Allow', exact: true });
    await allow.click(); // device.contacts.read consent, first use
    await expect(f.getByTestId('phone-panel')).toContainText(/Couldn't read your phone contacts/);

    // Obsidian is retired: record it; the banner goes and a cutover record exists.
    await f.getByTestId('retire-vault').click();
    await expect(f.getByTestId('vault-status')).toContainText('Retired');
    await expect.poll(() => server.ops.liveRecords('contacts_imports').map((r) => r.status), { timeout: 15_000 }).toEqual(['cutover']);
    await f.getByRole('button', { name: 'Today' }).click();
    await expect(f.getByTestId('precutover')).toHaveCount(0);
  });
  test('0.7.0: profile follows the migrated YAML with a quick edit; add linked builds out the graph; bulk Off then a group back', async ({ page, server }) => {
    // Ava's note as migrated: YAML front matter kept on the entity.
    const ava = server.ops.records.get(`contacts_entities/${id('ava')}`) as unknown as Record<string, unknown>;
    server.ops.records.set(`contacts_entities/${id('ava')}`, { ...ava, version: 2, updated: new Date(1_690_000_500_000).toISOString(), seniority: 'manager', frontmatter: { type: 'contact', title: 'Director of Ops', current_organization: '[[Northwind Foods]]', tier: 'Manager', Pet_type: 'Dog', campaigns: ['Spring Gala'] } } as never);
    await openContacts(page);
    const f = contacts(page);
    await f.getByRole('button', { name: 'People', exact: true }).click();
    await f.getByTestId('search-results').getByRole('button', { name: /Ava Torres/ }).click();
    const profile = f.getByTestId('card-profile');
    await expect(profile).toContainText('Pet type');
    await expect(profile).toContainText('Dog');
    await expect(profile).toContainText('Manager');
    await expect(profile.locator('dt').first()).toHaveText('Job title'); // YAML order

    // Quick edit: level, a YAML field and a phone in one save.
    await f.getByRole('button', { name: 'Edit' }).click();
    await f.getByLabel('Level').selectOption('c_suite');
    await f.getByLabel('Pet type', { exact: true }).fill('Cat');
    await f.getByLabel('Phone').fill('+1 555 010 0199');
    await f.getByRole('button', { name: 'Save' }).click();
    await expect(profile).toContainText('C-Suite');
    await expect(profile).toContainText('Cat');
    await expect.poll(() => server.ops.liveRecords('contacts_entities').find((e) => e.id === id('ava'))?.seniority, { timeout: 15_000 }).toBe('c_suite');
    await expect.poll(() => (server.ops.liveRecords('contacts_entities').find((e) => e.id === id('ava'))?.frontmatter as Record<string, unknown> | undefined)?.Pet_type, { timeout: 15_000 }).toBe('Cat');
    await expect.poll(() => server.ops.liveRecords('contacts_contact_points').find((c) => c.entity === id('ava') && c.channel === 'phone')?.value_norm, { timeout: 15_000 }).toBe('+15550100199');

    // Link from the graph (Discovery Graph v2 drawer): a new colleague at Northwind, graph stays on Northwind.
    await f.getByRole('button', { name: 'Graph', exact: true }).click();
    await f.getByLabel('Search the graph').fill('northwind');
    await f.locator('#res li').first().click();
    await f.getByRole('button', { name: '+ Link person / org / project here' }).click();
    await f.getByLabel('Search or create').fill('Gus Hale');
    await expect(f.getByLabel('Type of link')).toHaveValue('person');
    await expect(f.getByLabel('How they are connected')).toHaveValue('works_at');
    await f.getByRole('button', { name: 'Add link', exact: true }).click();
    await expect(f.getByRole('region', { name: 'Selected: Northwind Foods' })).toBeVisible();
    await expect(f.locator('#toast')).toContainText('Linked Northwind Foods');
    await expect.poll(() => server.ops.liveRecords('contacts_edges').some((e) => e.target === id('northwind') && e.relation === 'works_at' && server.ops.liveRecords('contacts_entities').find((x) => x.id === e.source)?.title === 'Gus Hale'), { timeout: 15_000 }).toBe(true);
    // The same name again links the existing record instead of duplicating it.
    await f.getByLabel('Search the graph').fill('ben');
    await f.locator('#res li').first().click();
    await f.getByRole('button', { name: '+ Link person / org / project here' }).click();
    await f.getByLabel('Type of link').selectOption('person');
    await f.getByLabel('Search or create').fill('gus hale');
    await f.getByRole('button', { name: 'Add link', exact: true }).click();
    await expect.poll(() => server.ops.liveRecords('contacts_edges').some((e) => e.source === id('ben') || e.target === id('ben') ? server.ops.liveRecords('contacts_entities').some((x) => x.title === 'Gus Hale' && (e.source === x.id || e.target === x.id)) : false), { timeout: 15_000 }).toBe(true);
    expect(server.ops.liveRecords('contacts_entities').filter((x) => String(x.title).toLowerCase() === 'gus hale')).toHaveLength(1);
    await expect(f.locator('canvas#c')).toBeVisible();
    await f.getByRole('button', { name: '← Contacts' }).click();

    // Bulk: everyone Off from Settings (two taps), then Ben back on Monthly from People › Select.
    await f.getByRole('button', { name: 'Settings' }).click();
    await f.getByTestId('all-off').click();
    await expect(f.getByTestId('all-off')).toContainText('Tap again:');
    await f.getByTestId('all-off').click();
    await expect.poll(() => server.ops.liveRecords('contacts_people').filter((p) => p.no_reach_out === true).length, { timeout: 15_000 }).toBe(3);
    await f.getByRole('button', { name: 'Today' }).click();
    await expect(f.getByTestId('today-summary')).toHaveText('0 due this week (0 overdue)');
    await f.getByRole('button', { name: 'People', exact: true }).click();
    await f.getByTestId('people-select').click();
    await f.getByTestId('search-results').getByLabel(/Ben Okafor/).check();
    await f.getByTestId('bulk-bar').getByRole('button', { name: 'Monthly' }).click();
    await expect.poll(() => server.ops.liveRecords('contacts_people').find((p) => p.id === id('pben'))?.cadence_days, { timeout: 15_000 }).toBe(30);
    expect(server.ops.liveRecords('contacts_people').find((p) => p.id === id('pben'))?.no_reach_out).toBe(false);
    expect(server.ops.liveRecords('contacts_people').find((p) => p.id === id('pava'))?.no_reach_out).toBe(true);
  });

  test('0.7.0: calendar add or update — a new address goes onto an existing card; a name match offers it on the card', async ({ page, server }) => {
    const link = (url: string) => page.evaluate((u) => window.dispatchEvent(new CustomEvent('superapp:link', { detail: u })), url);
    await openContacts(page);
    const f = contacts(page);
    await page.getByRole('button', { name: 'Back to launcher' }).click();
    await link('superapp://contacts/new?name=Okafor%2C%20Ben&email=ben%40new.example');
    await expect(f.getByRole('heading', { level: 2, name: 'Add or update contact' })).toBeVisible({ timeout: 10_000 });
    await f.getByTestId('update-existing').getByRole('button', { name: /Add to Ben Okafor/ }).click();
    await expect(f.getByRole('heading', { level: 2, name: 'Ben Okafor' })).toBeVisible();
    await expect(f.getByTestId('card-points')).toContainText('ben@new.example');
    await expect.poll(() => server.ops.liveRecords('contacts_contact_points').find((c) => c.entity === id('ben') && c.channel === 'email')?.source, { timeout: 15_000 }).toBe('calendar');

    await page.getByRole('button', { name: 'Back to launcher' }).click();
    await page.waitForTimeout(2100); // the loop guard drops a repeat within 2 s
    await link(`superapp://contacts/person/${id('ava')}?add_email=ava%40home.example`);
    await expect(f.getByTestId('add-email')).toContainText('ava@home.example');
    await f.getByTestId('add-email').getByRole('button', { name: 'Add email' }).click();
    await expect(f.getByTestId('add-email')).toHaveCount(0);
    await expect(f.getByTestId('card-points')).toContainText('ava@home.example');
  });

  // ------------------------------------------------------------------ Sprint P2-5 (S1, S2)
  const putMore = (server: MockServer, recs: [string, Record<string, unknown>][]) => {
    let t = 1_690_001_000_000;
    for (const [collection, rec] of recs) server.ops.records.set(`${collection}/${rec.id}`, { owner: 'user00000000001', deleted: false, version: 1, updated: new Date((t += 1000)).toISOString(), ...rec } as never);
  };
  const openWith = async (page: Page, entities: number) => {
    await page.getByTestId('tile-contacts').click();
    await expect(contacts(page).locator(`#main[data-loaded="true"][data-entities="${entities}"]`)).toBeAttached({ timeout: 10_000 });
  };
  const scanAxe = async (page: Page) => {
    const r = await new AxeBuilder({ page }).include('iframe[data-app-id="contacts"]').withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
  };
  const theme = (page: Page, t: 'light' | 'dark') => contacts(page).locator('html').evaluate((el, v) => (el.dataset.theme = v), t);

  test('P25-C1/C2: a row shows health, circle, seniority and recency in words, not colour alone', async ({ page, server }) => {
    putMore(server, [
      ['contacts_entities', { id: id('dana'), kind: 'person', title: 'Dana Whitfield', relationship: 'Acolyte', seniority: 'c_suite' }],
      ['contacts_people', { id: id('pdana'), entity: id('dana'), display_name: 'Dana Whitfield', cadence_days: 180, last_touch: daysAgo(200) }],
      ['contacts_entities', { id: id('ned'), kind: 'person', title: 'Ned Sleeper', relationship: 'Dormant' }],
      ['contacts_people', { id: id('pned'), entity: id('ned'), display_name: 'Ned Sleeper' }],
    ]);
    await openWith(page, 5);
    const f = contacts(page);
    await f.getByRole('button', { name: 'People', exact: true }).click();
    await f.getByLabel('Search').fill('dana');
    const row = f.locator(`button.c-row[data-entity="${id('dana')}"]`);
    // The row's accessible name is its visible text, so every cue is a word on screen.
    await expect(row).toContainText('Cooling');
    await expect(row).toContainText('Acolyte');
    await expect(row).toContainText('C-Suite');
    await expect(row.locator('.c-when')).toHaveText('6mo ago');
    await f.getByLabel('Search').fill('ned');
    const dormant = f.locator(`button.c-row[data-entity="${id('ned')}"]`);
    await expect(dormant).toContainText('Dormant');
    await expect(dormant.locator('.c-hflag')).toHaveCount(0); // dormant people carry no health flag
    await expect(dormant.locator('.c-when')).toHaveText('Never');
  });

  test('P25-C4: merge shows a preview, confirms in one step and offers Undo', async ({ page, server }) => {
    putMore(server, [
      ['contacts_entities', { id: id('dana'), kind: 'person', title: 'Dana Whitfield' }],
      ['contacts_people', { id: id('pdana'), entity: id('dana'), display_name: 'Dana Whitfield', last_touch: daysAgo(12) }],
      ['contacts_contact_points', { id: id('cpdana'), entity: id('dana'), channel: 'email', value: 'dana@nw.example', value_norm: 'dana@nw.example', is_primary: true, is_valid: true }],
      ['contacts_entities', { id: id('dana2'), kind: 'person', title: 'Dana M. Whitfield' }],
      ['contacts_people', { id: id('pdana2'), entity: id('dana2'), display_name: 'Dana M. Whitfield', last_touch: daysAgo(40) }],
      ['contacts_contact_points', { id: id('cpdana2'), entity: id('dana2'), channel: 'email', value: 'dana@nw.example', value_norm: 'dana@nw.example', is_valid: true }],
      ['contacts_contact_points', { id: id('cpdana3'), entity: id('dana2'), channel: 'email', value: 'dana@work.example', value_norm: 'dana@work.example', is_valid: true }],
    ]);
    await openWith(page, 5);
    const f = contacts(page);
    const live = () => server.ops.liveRecords('contacts_entities').filter((x) => [id('dana'), id('dana2')].includes(String(x.id))).length;
    await f.getByRole('button', { name: 'People', exact: true }).click();
    await f.getByLabel('Search').fill('whitfield');
    await f.getByTestId('search-results').getByRole('button', { name: /^Dana Whitfield/ }).click();
    await f.getByTestId('merge-with').click();
    await f.getByLabel('Search for the other record').fill('dana m');
    await f.getByRole('dialog').getByRole('button', { name: /Dana M\. Whitfield/ }).click();
    const sheet = f.getByRole('dialog');
    await expect(sheet.getByRole('heading', { name: 'Merge people' })).toBeVisible();
    await expect(sheet).toContainText('What will be combined');
    await expect(f.getByTestId('merge-moves')).toBeVisible();
    expect(live()).toBe(2); // a preview changes nothing
    await f.getByTestId('merge-confirm').click();
    await expect(f.locator('#toast')).toContainText('Merged.');
    await expect.poll(live, { timeout: 15_000 }).toBe(1);
    // Undo is offered for 8 s. (Restoring a soft-deleted record needs a bridge `restore` op; see the P2-5 notes.)
    await expect(f.locator('#toast').getByRole('button', { name: 'Undo' })).toBeVisible();
  });

  test('P25-C5: edit in place, link with [[ autocomplete, create a stub, undo; the note is plain text', async ({ page, server }) => {
    await openContacts(page);
    const f = contacts(page);
    await f.getByRole('button', { name: 'People', exact: true }).click();
    await f.getByTestId('search-results').getByRole('button', { name: /Ava Torres/ }).click();
    await expect(f.getByRole('heading', { level: 2, name: 'Ava Torres' })).toBeFocused();
    const save = f.getByTestId('doc-save');
    await expect(save).toHaveText('Saved');
    await expect(save).toBeDisabled();

    // The property strip saves by itself.
    await f.getByLabel('Role', { exact: true }).fill('CFO');
    await expect(save).toHaveText('Save');
    await expect.poll(() => server.ops.liveRecords('contacts_people').find((p) => p.id === id('pava'))?.job_title, { timeout: 15_000 }).toBe('CFO');
    await expect(f.getByTestId('doc-status')).toHaveText('Saved');
    await f.getByLabel('Circle', { exact: true }).selectOption('acolyte');
    await expect.poll(() => server.ops.liveRecords('contacts_entities').find((e) => e.id === id('ava'))?.relationship, { timeout: 15_000 }).toBe('Acolyte');

    // [[ opens the suggestions without leaving the note.
    const note = f.getByLabel('Note', { exact: true });
    await note.click();
    await note.press('Control+End');
    await note.pressSequentially('\nIntro by [[Ben', { delay: 15 });
    const list = f.locator('#wl-list');
    await expect(list).toBeVisible();
    await expect(note).toHaveAttribute('aria-expanded', 'true');
    await expect(list.getByRole('option').first()).toContainText('Ben Okafor');
    await expect(note).toBeFocused();
    await note.press('Enter');
    await expect(list).toBeHidden();
    await expect(note).toHaveValue(/Intro by \[\[Ben Okafor\]\]$/);
    await expect(f.getByTestId('wl-chips')).toContainText('[[Ben Okafor]]');

    // A name that matches nothing offers Create; the chip says it will be created.
    await note.pressSequentially(' and [[Priya New', { delay: 15 });
    await expect(list.getByRole('option')).toHaveText([/Create "Priya New"/]);
    await note.press('Enter');
    await expect(f.getByTestId('wl-chips')).toContainText('will be created on save');
    await f.getByTestId('doc-save').click();
    await expect(f.getByTestId('doc-status')).toHaveText('Saved');
    await expect.poll(() => server.ops.liveRecords('contacts_edges').some((e) => e.source === id('ava') && e.target === id('ben') && e.relation === 'mentions' && e.origin === 'body'), { timeout: 15_000 }).toBe(true);
    const priya = () => server.ops.liveRecords('contacts_entities').find((e) => e.title === 'Priya New');
    await expect.poll(() => priya()?.is_ghost, { timeout: 15_000 }).toBe(true);
    await expect.poll(() => server.ops.liveRecords('contacts_edges').some((e) => e.source === id('ava') && e.target === priya()?.id && e.origin === 'body'), { timeout: 15_000 }).toBe(true);
    await expect(f.getByTestId('wl-chips').getByRole('button', { name: 'Open Priya New' })).toBeVisible();

    // Saved. Undo takes back the created stub and its link.
    await f.locator('#toast').getByRole('button', { name: 'Undo' }).click();
    await expect.poll(() => priya(), { timeout: 15_000 }).toBeUndefined();

    // Removing a link from the note removes only the link made from the note (the works_at edge stays).
    await note.fill('No links now.');
    await f.getByTestId('doc-save').click();
    await expect.poll(() => server.ops.liveRecords('contacts_edges').some((e) => e.source === id('ava') && e.relation === 'mentions' && e.origin === 'body'), { timeout: 15_000 }).toBe(false);
    expect(server.ops.liveRecords('contacts_edges').some((e) => e.id === id('g1') && e.relation === 'works_at')).toBe(true);
  });

  test('P25-C5 (T-94): markup in a note stays plain text and control or bidi characters are stripped on save', async ({ page, server }) => {
    const evil = '<script>window.__pwned = 1</script><img src=x onerror="window.__pwned = 1"><b>bold</b>';
    putMore(server, [['contacts_entities', { id: id('eve'), kind: 'person', title: 'Eve Marks', body: evil }]]);
    await openWith(page, 4);
    const f = contacts(page);
    await f.getByRole('button', { name: 'People', exact: true }).click();
    await f.getByTestId('search-results').getByRole('button', { name: /Eve Marks/ }).click();
    await expect(f.getByLabel('Note', { exact: true })).toHaveValue(evil);
    await expect(f.locator('#main script, #main img, #main b')).toHaveCount(0);
    expect(await f.locator('html').evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined();
    await f.getByLabel('Note', { exact: true }).fill('ok‮evil\u0007 text\ttab');
    await f.getByTestId('doc-save').click();
    await expect.poll(() => server.ops.liveRecords('contacts_entities').find((e) => e.id === id('eve'))?.body, { timeout: 15_000 }).toBe('okevil text\ttab');
  });

  test('P25-C5: no horizontal scroll at 360 px and 130% font, and axe is clean in Light and Dark with reduced motion', async ({ page, server }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    putMore(server, [
      ['contacts_entities', { id: id('long'), kind: 'person', title: 'Bartholomew Montgomery-Featherstonehaugh the Third', body: `A very long unbroken line ${'x'.repeat(120)} and [[Ava Torres]] and [[A Brand New Person With A Long Name]]` }],
      ['contacts_people', { id: id('plong'), entity: id('long'), display_name: 'Bartholomew Montgomery-Featherstonehaugh the Third', job_title: 'Chief Executive and Head of Everything Operational', cadence_days: 30, last_touch: daysAgo(3) }],
    ]);
    await openWith(page, 4);
    const f = contacts(page);
    await f.locator('html').evaluate((el) => (el.style.fontSize = '130%'));
    const noHScroll = async () => expect(await f.locator('html').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await f.getByRole('button', { name: 'People', exact: true }).click();
    await f.getByLabel('Search').fill('bartholomew');
    await f.getByTestId('search-results').getByRole('button', { name: /Bartholomew/ }).click();
    await expect(f.getByLabel('Note', { exact: true })).toBeVisible();
    await f.getByText('CRM details').click();
    await noHScroll();
    const note = f.getByLabel('Note', { exact: true });
    await note.click();
    await note.press('Control+End');
    await note.pressSequentially(' [[Ava', { delay: 15 });
    await expect(f.locator('#wl-list')).toBeVisible();
    await noHScroll();
    for (const t of ['light', 'dark'] as const) {
      await theme(page, t);
      await scanAxe(page); // popover open
      await note.press('Escape');
      await expect(f.locator('#wl-list')).toBeHidden();
      await expect(note).toBeFocused(); // Escape closes the list only; the card stays open
      await scanAxe(page);
      await note.pressSequentially(' [[Ava', { delay: 5 });
      await expect(f.locator('#wl-list')).toBeVisible();
    }
    await note.press('Escape');
    await f.getByRole('button', { name: '← Back' }).click();
    await f.getByLabel('Search').fill('');
    for (const t of ['light', 'dark'] as const) {
      await theme(page, t);
      await scanAxe(page);
    }
    await noHScroll();
  });

  // ------------------------------------------------------------------ Sprint P2-5 (S3, S4)
  const isoAgo = (n: number) => new Date(Date.now() - n * 864e5).toISOString();
  /** Northwind with news on, two proposed facts and four headlines (one older than Ava's last touch, 40 days ago). */
  function seedS4(server: MockServer, opts: { newsEnabled?: boolean } = {}): void {
    const org = server.ops.records.get(`contacts_organizations/${id('onw')}`) as unknown as Record<string, unknown>;
    server.ops.records.set(`contacts_organizations/${id('onw')}`, { ...org, version: 2, updated: new Date(1_690_002_000_000).toISOString(), description: 'Old description', news_enabled: opts.newsEnabled ?? true } as never);
    const headline = (n: string, title: string, days: number, url: string, via: string) => ['contacts_org_news', { id: id(`news${n}`), org_entity: id('northwind'), title, url, via, published_at: isoAgo(days), source: 'Wire' }] as [string, Record<string, unknown>];
    putMore(server, [
      ['contacts_enrichment', { id: id('enr1'), entity: id('northwind'), field: 'description', value: 'Regional food distributor.', mode: 'set', source: 'website', status: 'proposed' }],
      ['contacts_enrichment', { id: id('enr2'), entity: id('northwind'), field: 'hq_location', value: 'Columbus, OH', mode: 'set', source: 'wikipedia', status: 'proposed' }],
      headline('a', 'Northwind names new CFO', 3, 'https://www.reuters.example/cfo', 'google_news'),
      headline('b', 'Northwind opens a second plant', 10, 'https://northwind.example/plant', 'rss'),
      headline('c', 'Northwind quarterly update', 20, 'https://news.example/q', 'google_news'),
      headline('d', 'Northwind old story', 60, 'https://news.example/old', 'google_news'),
    ]);
  }
  const orgRecord = (server: MockServer) => server.ops.liveRecords('contacts_organizations').find((o) => o.id === id('onw')) as Record<string, unknown> | undefined;
  const openOrgFromAva = async (page: Page) => {
    const f = contacts(page);
    await f.getByRole('button', { name: 'People', exact: true }).click();
    await f.getByTestId('search-results').getByRole('button', { name: /Ava Torres/ }).click();
    await f.getByRole('button', { name: /^Northwind Foods/ }).click();
    await expect(f.getByRole('heading', { level: 2, name: 'Northwind Foods' })).toBeVisible();
  };

  test('P25-C6: Discovery Graph v2 hides catch-all hubs, spotlights trusted bridges, lists nodes and opens a drawer', async ({ page, server }) => {
    putMore(server, [
      ['contacts_entities', { id: id('linkedin'), kind: 'organization', title: 'LinkedIn' }],
      ['contacts_organizations', { id: id('oli'), entity: id('linkedin'), name: 'LinkedIn' }],
      ['contacts_entities', { id: id('ines'), kind: 'person', title: 'Ines Inner', relationship: 'Inner' }],
      ['contacts_people', { id: id('pines'), entity: id('ines'), display_name: 'Ines Inner' }],
      ['contacts_entities', { id: id('aco'), kind: 'person', title: 'Aco Lyte', relationship: 'Acolyte' }],
      ['contacts_people', { id: id('paco'), entity: id('aco'), display_name: 'Aco Lyte' }],
      ['contacts_edges', { id: id('gl1'), source: id('ava'), target: id('linkedin'), relation: 'member_of', origin: 'frontmatter' }],
      ['contacts_edges', { id: id('gl2'), source: id('ben'), target: id('linkedin'), relation: 'member_of', origin: 'frontmatter' }],
      ['contacts_edges', { id: id('gl3'), source: id('ines'), target: id('northwind'), relation: 'works_at', origin: 'frontmatter' }],
      ['contacts_edges', { id: id('gl4'), source: id('aco'), target: id('northwind'), relation: 'works_at', origin: 'frontmatter' }],
      ['contacts_edges', { id: id('gl5'), source: id('ines'), target: id('ava'), relation: 'knows', origin: 'frontmatter' }],
    ]);
    await openWith(page, 6);
    const f = contacts(page);
    await f.getByRole('button', { name: 'Graph', exact: true }).click();
    await expect(f.locator('canvas#c')).toBeVisible();

    // The hub toggle is a switch, on by default, and says how many hubs it hides.
    const hubs = f.getByRole('switch', { name: /Hide catch-all hubs \(LinkedIn, Baypath\)/ });
    await expect(hubs).toHaveAttribute('aria-checked', 'true');
    await expect(hubs).toContainText('On');
    await expect(f.getByText('1 hub hidden')).toBeVisible();
    await hubs.click();
    await expect(f.getByRole('switch', { name: /Hide catch-all hubs/ })).toHaveAttribute('aria-checked', 'false');
    await expect(f.getByText('0 hubs hidden')).toBeVisible();
    await f.getByRole('switch', { name: /Hide catch-all hubs/ }).click();
    await expect(f.getByRole('switch', { name: /Hide catch-all hubs/ })).toHaveAttribute('aria-checked', 'true');

    // Trusted bridges only.
    const trusted = f.getByRole('switch', { name: 'Show only trusted bridges' });
    await expect(trusted).toHaveAttribute('aria-checked', 'false');
    await trusted.click();
    await expect(trusted).toHaveAttribute('aria-checked', 'true');
    await trusted.click();

    // The text alternative: a list of every node; picking a row opens the drawer.
    await f.getByRole('button', { name: 'Show as list' }).click();
    await expect(f.locator('canvas#c')).toBeHidden();
    await expect(f.getByRole('region', { name: 'Graph as a list' })).toContainText('Ines Inner');
    await f.getByRole('region', { name: 'Graph as a list' }).getByRole('button', { name: /^Ines Inner/ }).click();
    const drawer = f.getByRole('region', { name: 'Selected: Ines Inner' });
    await expect(drawer).toBeVisible();
    await expect(drawer.getByRole('button', { name: '+ Link person / org / project here' })).toBeVisible();
    await expect(drawer.getByRole('radio', { name: '1 hop' })).toHaveAttribute('aria-checked', 'true');
    await drawer.getByRole('radio', { name: '2 hops' }).click();
    await expect(drawer.getByRole('radio', { name: '2 hops' })).toHaveAttribute('aria-checked', 'true');
    await expect(f.getByRole('status').filter({ hasText: /within 2 hops of Ines Inner/ })).toHaveCount(1);

    // Open card, then Back returns to the same selection.
    await drawer.getByRole('button', { name: 'Open card' }).click();
    await expect(f.getByRole('heading', { level: 2, name: 'Ines Inner' })).toBeVisible();
    await f.getByRole('button', { name: '← Back' }).click();
    await expect(f.getByRole('region', { name: 'Selected: Ines Inner' })).toBeVisible();
  });

  test('P25-C8: org card reviews proposed facts (Accept, Reject, Undo), asks for a refresh and lists company news', async ({ page, server }) => {
    seedS4(server);
    await openContacts(page);
    const f = contacts(page);
    await openOrgFromAva(page);
    await expect(f.getByTestId('org-description')).toHaveText('Old description');

    // The enrichment request is a plain record write (no HTTP from the app); the Mini PC picks it up.
    await f.getByTestId('enrich-org').click();
    await expect(f.locator('#status')).toHaveText('Looking up public sources');
    await expect(f.getByTestId('enrich-status')).toHaveText('Queued for Mini PC refresh');
    await expect(f.getByTestId('enrich-org')).toBeDisabled();
    await expect.poll(() => orgRecord(server)?.enrich_requested_at, { timeout: 15_000 }).toBeTruthy();

    // Review banner, one row per proposal with Current vs Proposed.
    const banner = f.getByTestId('enrich-banner');
    await expect(banner).toContainText('New facts found for Northwind Foods (2)');
    await f.getByTestId('enrich-review-toggle').click();
    const rows = f.getByTestId('enrich-list');
    await expect(rows.locator('li[data-field="description"]')).toContainText('Current: Old description');
    await expect(rows.locator('li[data-field="description"]')).toContainText('Replaces your value');
    await expect(rows.locator('li[data-field="hq_location"]')).toContainText('Current: Empty');
    await expect(rows.locator('li[data-field="hq_location"]')).not.toContainText('Replaces your value');

    // Accept is one tap, shows Undo, and Undo puts the proposal back.
    await rows.getByRole('button', { name: 'Accept hq' }).click();
    await expect(f.locator('#toast')).toContainText('Accepted hq');
    await expect.poll(() => orgRecord(server)?.hq_location, { timeout: 15_000 }).toBe('Columbus, OH');
    await f.locator('#toast').getByRole('button', { name: 'Undo' }).click();
    await expect.poll(() => orgRecord(server)?.hq_location, { timeout: 15_000 }).toBe('');
    await expect(banner).toContainText('(2)');
    await f.getByTestId('enrich-list').getByRole('button', { name: 'Accept hq' }).click();
    await expect.poll(() => orgRecord(server)?.hq_location, { timeout: 15_000 }).toBe('Columbus, OH');
    await expect.poll(() => server.ops.liveRecords('contacts_enrichment').find((x) => x.id === id('enr2'))?.status, { timeout: 15_000 }).toBe('applied');

    // Reject dismisses the proposal without touching the owner's value.
    await f.getByTestId('enrich-list').getByRole('button', { name: 'Reject description' }).click();
    await expect(f.locator('#toast')).toContainText('Rejected description');
    await expect.poll(() => server.ops.liveRecords('contacts_enrichment').find((x) => x.id === id('enr1'))?.status, { timeout: 15_000 }).toBe('rejected');
    expect(orgRecord(server)?.description).toBe('Old description');
    await expect(banner).toHaveCount(0);

    // Company news: newest first, host + age + source label, one tap opens it through the shell.
    const news = f.getByTestId('org-news');
    await expect(news.getByRole('heading', { name: 'Company news' })).toBeVisible();
    await expect(news.getByTestId('news-row')).toHaveCount(4);
    await expect(news.getByTestId('news-row').first()).toContainText('Northwind names new CFO');
    await expect(news.getByTestId('news-row').first()).toContainText('reuters.example · 3d ago · via Google News');
    await expect(news.getByTestId('news-row').nth(1)).toContainText('northwind.example · 10d ago · company feed');
    await page.evaluate(() => {
      (window as unknown as { opened: string[] }).opened = [];
      window.open = ((u: string) => void (window as unknown as { opened: string[] }).opened.push(u)) as unknown as typeof window.open;
    });
    await news.getByTestId('news-row').first().click();
    await page.getByRole('button', { name: 'Allow', exact: true }).click(); // apps.launch consent, first use
    await expect.poll(() => page.evaluate(() => (window as unknown as { opened: string[] }).opened)).toEqual(['https://www.reuters.example/cfo']);

    // The switch and the RSS feed.
    const sw = f.getByRole('switch', { name: /Show company news/ });
    await expect(sw).toHaveAttribute('aria-checked', 'true');
    await f.getByLabel('RSS feed').fill('http://plain.example/feed');
    await f.getByLabel('RSS feed').blur();
    await expect(f.getByText('Use an https:// address.')).toBeVisible();
    await f.getByLabel('RSS feed').fill('https://feeds.example.com/nw.xml');
    await f.getByLabel('RSS feed').blur();
    await expect.poll(() => orgRecord(server)?.rss_url, { timeout: 15_000 }).toBe('https://feeds.example.com/nw.xml');
    await sw.click();
    await expect(f.getByRole('switch', { name: /Show company news/ })).toHaveAttribute('aria-checked', 'false');
    await expect(f.getByTestId('org-news')).toHaveCount(0);
    await expect.poll(() => orgRecord(server)?.news_enabled, { timeout: 15_000 }).toBe(false);
  });

  test('P25-C8: the contact card shows only headlines after the last touch, then switches to caught up after logging a touch', async ({ page, server }) => {
    seedS4(server);
    await openContacts(page);
    const f = contacts(page);
    await f.getByRole('button', { name: 'People', exact: true }).click();
    await f.getByTestId('search-results').getByRole('button', { name: /Ava Torres/ }).click();
    const section = f.getByTestId('news-since-touch');
    await expect(section).toHaveJSProperty('open', true);
    await expect(section.getByText('News since last touch · 3')).toBeVisible();
    await expect(section.getByTestId('news-row')).toHaveCount(3); // Ava's last touch was 40 days ago: the 60-day-old story is not new
    await expect(section).not.toContainText('Northwind old story');
    await expect(section).toContainText('Northwind names new CFO');
    await expect(section).toContainText('reuters.example · 3d ago · via Google News');
    await expect(section.getByText('Since your last touch, 40d ago')).toBeVisible();

    // It sits after the note and before the Timeline.
    const order = await f.locator('#main').evaluate((el) => {
      const pos = (sel: string) => [...el.querySelectorAll('*')].findIndex((n) => n.matches(sel));
      return { note: pos('textarea.c-note'), news: pos('[data-testid="news-since-touch"]'), crm: pos('[data-testid="crm-details"]') };
    });
    expect(order.note).toBeLessThan(order.news);
    expect(order.news).toBeLessThan(order.crm);

    await f.getByRole('button', { name: 'Log a touch' }).click();
    await f.getByRole('button', { name: 'Call', exact: true }).click();
    await f.getByRole('button', { name: 'Save' }).click();
    await expect(f.locator('#status')).toHaveText('Caught up on Northwind Foods news');
    const after = f.getByTestId('news-since-touch');
    await expect(after).toHaveJSProperty('open', false);
    await after.locator('summary').click();
    await expect(f.getByTestId('news-caught-up')).toContainText("You're all caught up. Nothing new at Northwind Foods since today.");
    await expect(after.getByTestId('news-row')).toHaveCount(0);
    await f.getByTestId('show-latest').click();
    await expect(after.getByTestId('news-row')).toHaveCount(4);
  });

  test('P25-C8: with company news off the contact card offers Turn on, with Undo', async ({ page, server }) => {
    seedS4(server, { newsEnabled: false });
    await openContacts(page);
    const f = contacts(page);
    await f.getByRole('button', { name: 'People', exact: true }).click();
    await f.getByTestId('search-results').getByRole('button', { name: /Ava Torres/ }).click();
    const section = f.getByTestId('news-since-touch');
    await section.locator('summary').click();
    await expect(section).toContainText('Turn on company news for Northwind Foods to see headlines here.');
    await section.getByRole('button', { name: 'Turn on' }).click();
    await expect.poll(() => orgRecord(server)?.news_enabled, { timeout: 15_000 }).toBe(true);
    await expect(f.getByTestId('news-since-touch').getByTestId('news-row')).toHaveCount(3);
    await f.locator('#toast').getByRole('button', { name: 'Undo' }).click();
    await expect.poll(() => orgRecord(server)?.news_enabled, { timeout: 15_000 }).toBe(false);
  });

  test('P25-C8: org review, company news and News since last touch meet WCAG 2.1 AA in Light and Dark with reduced motion', async ({ page, server }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    seedS4(server);
    await openContacts(page);
    const f = contacts(page);
    await openOrgFromAva(page);
    await f.getByTestId('enrich-review-toggle').click();
    await expect(f.getByTestId('enrich-list')).toBeVisible();
    for (const t of ['light', 'dark'] as const) {
      await theme(page, t);
      await scanAxe(page);
    }
    await f.getByRole('button', { name: '← Back' }).click();
    await expect(f.getByTestId('news-since-touch')).toBeVisible();
    for (const t of ['light', 'dark'] as const) {
      await theme(page, t);
      await scanAxe(page);
    }
  });

  // ------------------------------------------------------------------ Sprint P2-5c (Contacts 0.9.0, C21-1..C21-7)
  function seedV21(server: MockServer): void {
    putMore(server, [
      ['contacts_entities', { id: id('acme'), kind: 'organization', title: 'Acme Corp' }],
      ['contacts_organizations', { id: id('oacme'), entity: id('acme'), name: 'Acme Corp' }],
      ['contacts_entities', { id: id('proj'), kind: 'project', title: 'Harbor Redesign' }],
      ['contacts_entities', { id: id('evt'), kind: 'event', title: 'Food Expo 2026' }],
      ['contacts_entities', { id: id('role'), kind: 'role', title: 'Founder Years' }],
      ['contacts_contact_points', { id: id('cpli'), entity: id('ava'), channel: 'linkedin', value: 'https://www.linkedin.com/in/ava-torres?utm_source=share', value_norm: 'https://www.linkedin.com/in/ava-torres?utm_source=share', is_primary: false, is_valid: true, source: 'vault' }],
    ]);
  }
  const openAva = async (page: Page) => {
    const f = contacts(page);
    await f.getByRole('button', { name: 'People', exact: true }).click();
    await f.getByRole('button', { name: /^People\s*\d+$/ }).click();
    await f.getByTestId('search-results').getByRole('button', { name: /Ava Torres/ }).click();
    await expect(f.getByRole('heading', { level: 2, name: 'Ava Torres' })).toBeVisible();
  };

  test('C21-5/C21-3: vertical A–Z rail (tap, drag, keyboard) and Projects & Events / Interests / Other segments', async ({ page, server }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    seedV21(server);
    await openWith(page, 7);
    const f = contacts(page);
    await f.getByRole('button', { name: 'People', exact: true }).click();
    const rail = f.getByTestId('letters');
    await expect(rail).toBeVisible();
    expect(await rail.evaluate((el) => ({ pos: getComputedStyle(el).position, touch: getComputedStyle(el).touchAction }))).toEqual({ pos: 'fixed', touch: 'none' });
    await expect(f.locator('.c-letters')).toHaveCount(0);

    // Tap, then slide a finger: the preview pill follows and lifting does not move the list back.
    await rail.getByRole('button', { name: 'Jump to B' }).click();
    await expect(f.locator('#letter-B')).toBeFocused();
    const box = (await rail.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + 4);
    await page.mouse.down();
    await expect(f.getByTestId('rail-pill')).toHaveText('A');
    await page.mouse.move(box.x + box.width / 2, box.y + box.height - 4, { steps: 8 });
    await expect(f.getByTestId('rail-pill')).toHaveText('B');
    await page.mouse.up();
    await expect(f.getByTestId('rail-pill')).toBeHidden();
    const y = await f.locator('html').evaluate(() => window.scrollY);
    await page.waitForTimeout(300);
    expect(await f.locator('html').evaluate(() => window.scrollY)).toBe(y);

    // Keyboard: a letter is a real button.
    await rail.getByRole('button', { name: 'Jump to A' }).focus();
    await page.keyboard.press('Enter');
    await expect(f.locator('#letter-A')).toBeFocused();

    await f.getByRole('button', { name: /^Projects & Events/ }).click();
    await expect(f.getByTestId('group-project')).toContainText('Projects (1)');
    await expect(f.getByTestId('group-event')).toContainText('Events (1)');
    await expect(f.getByTestId('search-results')).toContainText('Harbor Redesign');
    await expect(f.getByTestId('search-results')).not.toContainText('Founder Years');
    await expect(rail).toBeHidden();
    await f.getByRole('button', { name: /^Other/ }).click();
    await expect(f.getByTestId('search-results')).toContainText('Founder Years');
    await expect(f.getByTestId('search-results')).not.toContainText('Harbor Redesign');
    await f.getByRole('button', { name: /^Interests/ }).click();
    await expect(f.getByTestId('interests-empty')).toBeVisible();
  });

  test('C21-2/C21-4/C21-6: prior organizations, interests, roster, potential connections, Log intro and the milestones switch', async ({ page, server }) => {
    seedV21(server);
    await openWith(page, 7);
    const f = contacts(page);
    await openAva(page);

    await f.getByTestId('prior-org-input').fill('Acme Corp');
    await f.getByTestId('prior-org-add').click();
    await expect(f.getByRole('button', { name: 'Remove Acme Corp from prior organizations' })).toBeVisible();
    await expect.poll(() => server.ops.liveRecords('contacts_people').find((p) => p.id === id('pava'))?.prior_orgs, { timeout: 15_000 }).toEqual([id('acme')]);
    await expect.poll(() => server.ops.liveRecords('contacts_edges').some((e) => e.source === id('ava') && e.target === id('acme') && e.relation === 'worked_at'), { timeout: 15_000 }).toBe(true);

    await f.getByTestId('interest-input').fill('Trail Running');
    await f.getByTestId('interest-add').click();
    await expect(f.getByTestId('interest-chips')).toContainText('trail running');
    await expect.poll(() => server.ops.liveRecords('contacts_people').find((p) => p.id === id('pava'))?.interests, { timeout: 15_000 }).toEqual(['trail running']);
    await expect(f.getByTestId('trail')).toContainText('Next on the trail');
    await expect(f.getByTestId('trail').getByRole('button', { name: 'Follow the trail' })).toBeVisible();

    await f.getByRole('button', { name: '← Back' }).click();
    await f.getByTestId('search-results').getByRole('button', { name: /Ben Okafor/ }).click();
    await f.getByTestId('interest-input').fill('#trail  running');
    await f.getByTestId('interest-input').press('Enter');
    await expect.poll(() => server.ops.liveRecords('contacts_people').find((p) => p.id === id('pben'))?.interests, { timeout: 15_000 }).toEqual(['trail running']);

    await f.getByRole('button', { name: '← Back' }).click();
    await f.getByRole('button', { name: /^Interests/ }).click();
    await f.getByTestId('interest-roster').locator('summary').click();
    await expect(f.getByTestId('interest-roster')).toContainText('Ava Torres');
    await expect(f.getByTestId('interest-roster')).toContainText('Ben Okafor');
    const pair = f.getByTestId('connection');
    await expect(pair).toHaveCount(1);
    await expect(pair).toContainText('Both into trail running');
    await pair.getByRole('button', { name: /^Log intro/ }).click();
    await expect.poll(() => server.ops.liveRecords('contacts_interactions').filter((i) => i.kind === 'Intro').length, { timeout: 15_000 }).toBe(2);
    await expect(f.getByTestId('connection')).toHaveCount(0);

    // Milestones: on by default (Today and Settings); off hides the card and the trail hint.
    await f.getByRole('button', { name: 'Today' }).click();
    await expect(f.getByTestId('milestones')).toBeVisible();
    await f.getByRole('button', { name: 'Settings' }).click();
    const sw = f.getByTestId('milestones-switch');
    await expect(sw).toHaveAttribute('role', 'switch');
    await expect(sw).toHaveAttribute('aria-checked', 'true');
    await sw.click();
    await expect(f.getByTestId('milestones-switch')).toHaveAttribute('aria-checked', 'false');
    await expect(f.getByTestId('milestones')).toHaveCount(0);
    await f.getByRole('button', { name: 'Today' }).click();
    await expect(f.getByTestId('milestones')).toHaveCount(0);
  });

  test('C21-1/C21-7: [[Person]] in an organization note sets their organization when unset (Undo); LinkedIn opens the canonical link', async ({ page, server }) => {
    seedV21(server);
    await openWith(page, 7);
    const f = contacts(page);
    await f.getByRole('button', { name: 'People', exact: true }).click();
    await f.getByRole('button', { name: /^Orgs/ }).click();
    await f.getByTestId('search-results').getByRole('button', { name: /Northwind Foods/ }).click();
    await f.getByLabel('Note', { exact: true }).fill('Key people: [[Ben Okafor]]');
    await f.getByTestId('doc-save').click();
    await expect.poll(() => server.ops.liveRecords('contacts_people').find((p) => p.id === id('pben'))?.current_org, { timeout: 15_000 }).toBe(id('northwind'));
    await f.locator('#toast').getByRole('button', { name: 'Undo' }).click();
    await expect.poll(() => server.ops.liveRecords('contacts_people').find((p) => p.id === id('pben'))?.current_org ?? null, { timeout: 15_000 }).toBeFalsy();

    // Outgoing LinkedIn: 48 px button, tracking parameters dropped, then the quick-log prompt.
    await openAva(page);
    await page.evaluate(() => {
      (window as unknown as { opened: string[] }).opened = [];
      window.open = ((u: string) => void (window as unknown as { opened: string[] }).opened.push(u)) as unknown as typeof window.open;
    });
    const li = f.getByTestId('reach-bar').getByRole('button', { name: 'LinkedIn' });
    await expect(li).toBeVisible();
    expect((await li.boundingBox())!.height).toBeGreaterThanOrEqual(48);
    await li.click();
    await page.getByRole('button', { name: 'Allow', exact: true }).click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { opened: string[] }).opened)).toEqual(['https://www.linkedin.com/in/ava-torres']);
    await expect(f.getByTestId('log-form')).toBeVisible();
  });

  test('C21-1..C21-7: rail, segments, Interests, milestones and card editors meet WCAG 2.1 AA in Light and Dark with reduced motion', async ({ page, server }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    seedV21(server);
    await openWith(page, 7);
    const f = contacts(page);
    await f.getByRole('button', { name: 'People', exact: true }).click();
    for (const t of ['light', 'dark'] as const) {
      await theme(page, t);
      await scanAxe(page); // rail with the active letter
    }
    await f.getByRole('button', { name: /^Interests/ }).click();
    for (const t of ['light', 'dark'] as const) {
      await theme(page, t);
      await scanAxe(page);
    }
    await openAva(page);
    await f.getByTestId('interest-input').fill('sailing');
    await f.getByTestId('interest-add').click();
    await expect(f.getByTestId('trail')).toBeVisible();
    for (const t of ['light', 'dark'] as const) {
      await theme(page, t);
      await scanAxe(page);
    }
    await f.getByRole('button', { name: 'Settings' }).click();
    for (const t of ['light', 'dark'] as const) {
      await theme(page, t);
      await scanAxe(page);
    }
  });

  test('0.9.1: the card uses an opaque combobox (no datalist), commits a company only on pick, keeps full-width rows, and gives the keyboard room', async ({ page, server }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    seedV21(server);
    await openWith(page, 7);
    const f = contacts(page);
    await openAva(page);

    await expect(f.locator('datalist')).toHaveCount(0);
    const org = f.getByLabel('Organization', { exact: true });
    await org.fill('');
    await org.pressSequentially('Acm', { delay: 30 });
    const opt = f.getByRole('option', { name: 'Acme Corp' });
    await expect(opt).toBeVisible();
    await expect(f.locator('#tabs')).toBeHidden(); // c-editing: the tab bar steps aside for the keyboard
    // Half-typed text is not auto-saved (no garbage org, no "Saved." toast).
    await page.waitForTimeout(1300);
    expect(server.ops.liveRecords('contacts_people').find((p) => p.id === id('pava'))?.current_org).toBe(id('northwind'));
    await expect(f.locator('#toast')).toBeHidden();
    await opt.click();
    await expect(org).toHaveValue('Acme Corp');
    await expect.poll(() => server.ops.liveRecords('contacts_people').find((p) => p.id === id('pava'))?.current_org, { timeout: 15_000 }).toBe(id('acme'));
    await expect(f.locator('#toast')).toBeVisible();
    expect((await f.locator('#toast').boundingBox())!.height).toBeLessThanOrEqual(56);

    const strip = await f.getByTestId('doc-strip').boundingBox();
    const prior = await f.getByTestId('prior-org').boundingBox();
    expect(prior!.width).toBeGreaterThan(strip!.width * 0.9);

    for (const t of ['light', 'dark'] as const) {
      await theme(page, t);
      await org.fill('Nor');
      await expect(f.getByRole('option', { name: 'Northwind Foods' })).toBeVisible();
      await scanAxe(page);
    }
  });

  // ------------------------------------------------------------------ Contacts 0.10.0 (SA-2026-007 §16)
  /** Sam (no rhythm, 200 days: stale) and Ivy (Inner, 40 days: at risk) for Today's line; Blue Harbor Labs is named in Sam's note. */
  function seedV10(server: MockServer): void {
    putMore(server, [
      ['contacts_entities', { id: id('blue'), kind: 'organization', title: 'Blue Harbor Labs' }],
      ['contacts_organizations', { id: id('oblue'), entity: id('blue'), name: 'Blue Harbor Labs' }],
      ['contacts_entities', { id: id('sam'), kind: 'person', title: 'Sam Stale', body: 'Runs ops at Blue Harbor Labs now. Formerly at Northwind Foods.' }],
      ['contacts_people', { id: id('psam'), entity: id('sam'), display_name: 'Sam Stale', last_touch: daysAgo(200) }],
      ['contacts_entities', { id: id('ivy'), kind: 'person', title: 'Ivy Inner', relationship: 'Inner' }],
      ['contacts_people', { id: id('pivy'), entity: id('ivy'), display_name: 'Ivy Inner', current_org: id('northwind'), last_touch: daysAgo(40) }],
    ]);
  }
  const live = (server: MockServer, collection: string) => server.ops.liveRecords(collection) as Record<string, unknown>[];

  test('0.10.0: Today shows a daily stale and at-risk line; a tap opens the card; Not today, Delete and a swipe hide one until tomorrow, with Undo', async ({ page, server }) => {
    seedV10(server);
    await openWith(page, 6);
    const f = contacts(page);
    const line = f.getByTestId('quiet-list');
    await expect(line.locator('li')).toHaveCount(2);
    await expect(line.locator('li', { hasText: 'Sam Stale' })).toContainText('Stale');
    await expect(line.locator('li', { hasText: 'Sam Stale' })).toContainText('last contact 6mo ago');
    await expect(line.locator('li', { hasText: 'Ivy Inner' })).toContainText('At risk');
    await expect(line.locator('li', { hasText: 'Ivy Inner' })).toContainText('overdue by 19 days');
    await expect(f.getByTestId('due-list')).not.toContainText('Sam Stale'); // the line never repeats the due list
    const order = await line.locator('.c-row-title').allTextContents();

    // Tap opens the card.
    await line.locator('li', { hasText: 'Ivy Inner' }).locator('.c-swipe-row').click();
    await expect(f.getByRole('heading', { level: 2, name: 'Ivy Inner' })).toBeVisible();
    await f.getByRole('button', { name: '← Back' }).click();
    await expect(line.locator('.c-row-title')).toHaveText(order); // same picks and order on every render

    // Keyboard / D-pad: the row, then its own "Not today" button.
    const samRow = line.locator('li', { hasText: 'Sam Stale' }).locator('.c-swipe-row');
    await samRow.focus();
    await samRow.press('Tab');
    await expect(f.getByRole('button', { name: 'Not today: Sam Stale' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(line.locator('li', { hasText: 'Sam Stale' })).toHaveCount(0);
    await expect(f.locator('#toast')).toContainText('Sam Stale is hidden until tomorrow.');
    await expect.poll(() => live(server, 'contacts_enrichment').filter((r) => r.field === 'today_dismissed').map((r) => [r.entity, r.status, r.source]), { timeout: 15_000 }).toEqual([[id('sam'), 'rejected', 'contacts-today']]);
    expect(String(live(server, 'contacts_enrichment')[0]!.value)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    await f.locator('#toast').getByRole('button', { name: 'Undo' }).click();
    await expect(line.locator('li', { hasText: 'Sam Stale' })).toHaveCount(1);
    await expect.poll(() => live(server, 'contacts_enrichment').filter((r) => r.field === 'today_dismissed').length, { timeout: 15_000 }).toBe(0);

    // Delete on a focused row does the same.
    await line.locator('li', { hasText: 'Sam Stale' }).locator('.c-swipe-row').press('Delete');
    await expect(line.locator('li', { hasText: 'Sam Stale' })).toHaveCount(0);

    // A short drag springs back: the row stays and the card does not open.
    const ivyRow = line.locator('li', { hasText: 'Ivy Inner' }).locator('.c-swipe-row');
    const box = (await ivyRow.boundingBox())!;
    await page.mouse.move(box.x + box.width * 0.8, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.8 - 40, box.y + box.height / 2, { steps: 5 });
    await page.mouse.up();
    await expect(line.locator('li', { hasText: 'Ivy Inner' })).toHaveCount(1);
    await expect(f.getByRole('heading', { level: 2, name: 'Today' })).toBeVisible();

    // Swipe: drag Ivy's row sideways past a third of its width.
    await page.mouse.move(box.x + box.width * 0.8, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.1, box.y + box.height / 2 + 4, { steps: 12 });
    await page.mouse.up();
    await expect(f.getByTestId('quiet-list')).toHaveCount(0); // both hidden: the section steps aside
    await expect(f.getByRole('heading', { level: 2, name: 'Today' })).toBeVisible(); // the swipe did not open the card
    await expect.poll(() => live(server, 'contacts_enrichment').filter((r) => r.field === 'today_dismissed').map((r) => r.entity).sort(), { timeout: 15_000 }).toEqual([id('ivy'), id('sam')].sort());

    // Dismissals are synced records, so they hold after Contacts is closed and opened again.
    await page.getByRole('button', { name: 'Back to launcher' }).click();
    await openWith(page, 6);
    await expect(contacts(page).getByTestId('today-summary')).toBeVisible();
    await expect(contacts(page).getByTestId('quiet-list')).toHaveCount(0);
  });

  test('0.10.0: quick updates on Today add an organization or a link in one tap, and Dismiss keeps a suggestion away', async ({ page, server }) => {
    seedV10(server);
    await openWith(page, 6);
    const f = contacts(page);
    const qu = f.getByTestId('quick-updates');
    const sam = qu.locator('section', { hasText: 'Sam Stale' });
    await expect(sam.locator('.c-qu-item')).toHaveCount(2);
    await expect(sam.locator('.c-qu-item').nth(0)).toContainText('Works at Blue Harbor Labs');
    await expect(sam.locator('.c-qu-item').nth(0)).toContainText('Mentioned in their note');
    await expect(sam.locator('.c-qu-item').nth(1)).toContainText('Worked at Northwind Foods');
    await expect(qu.locator('section', { hasText: 'Ivy Inner' })).toContainText('Knows Ava Torres');

    await f.getByRole('button', { name: 'Add: Works at Blue Harbor Labs, for Sam Stale' }).click();
    await expect(f.locator('#toast')).toContainText('Added Blue Harbor Labs.');
    await expect(f.getByRole('button', { name: 'Add: Worked at Northwind Foods, for Sam Stale' })).toBeFocused(); // focus moves to the next suggestion
    await expect.poll(() => live(server, 'contacts_people').find((p) => p.id === id('psam'))?.current_org, { timeout: 15_000 }).toBe(id('blue'));
    await expect.poll(() => live(server, 'contacts_edges').some((e) => e.source === id('sam') && e.target === id('blue') && e.relation === 'works_at')).toBe(true);

    await f.getByRole('button', { name: 'Dismiss: Worked at Northwind Foods, for Sam Stale' }).click();
    await expect(f.locator('#toast')).toContainText('Suggestion dismissed.');
    await expect(qu.locator('section', { hasText: 'Sam Stale' })).toHaveCount(0);
    await expect.poll(() => live(server, 'contacts_enrichment').filter((r) => r.field === 'suggestion_dismissed').map((r) => [r.entity, r.value, r.status]), { timeout: 15_000 }).toEqual([[id('sam'), `prior-org:${id('northwind')}`, 'rejected']]);
    expect(live(server, 'contacts_people').find((p) => p.id === id('psam'))?.prior_orgs ?? []).toEqual([]);

    await f.getByRole('button', { name: 'Add: Knows Ava Torres, for Ivy Inner' }).click();
    await expect.poll(() => live(server, 'contacts_edges').some((e) => e.source === id('ivy') && e.target === id('ava') && e.relation === 'knows'), { timeout: 15_000 }).toBe(true);
    await f.locator('#toast').getByRole('button', { name: 'Undo' }).click();
    await expect.poll(() => live(server, 'contacts_edges').some((e) => e.source === id('ivy') && e.target === id('ava') && e.relation === 'knows'), { timeout: 15_000 }).toBe(false);

    // The card shows the new organization.
    await f.getByTestId('quiet-list').locator('li', { hasText: 'Sam Stale' }).locator('.c-swipe-row').click();
    await expect(f.getByLabel('Organization', { exact: true })).toHaveValue('Blue Harbor Labs');
  });

  test('0.10.0: a contact can have more than one current organization: card, Today, search and graph', async ({ page, server }) => {
    seedV10(server);
    await openWith(page, 6);
    const f = contacts(page);
    await f.getByRole('button', { name: 'People', exact: true }).click();
    await f.getByTestId('search-results').getByRole('button', { name: /Ava Torres/ }).click();
    await f.getByTestId('other-org-input').fill('Blue Harbor Labs');
    await f.getByTestId('other-org-add').click();
    await expect(f.getByTestId('other-org-chips')).toContainText('Blue Harbor Labs');
    await expect(f.getByLabel('Organization', { exact: true })).toHaveValue('Northwind Foods'); // the main one stays
    await expect(f.locator(`button.c-row[data-entity="${id('blue')}"]`)).toContainText('current');
    await expect(f.locator(`button.c-row[data-entity="${id('northwind')}"]`)).toContainText('current');
    await expect.poll(() => live(server, 'contacts_edges').some((e) => e.source === id('ava') && e.target === id('blue') && e.relation === 'works_at'), { timeout: 15_000 }).toBe(true);
    expect(live(server, 'contacts_people').find((p) => p.id === id('pava'))?.current_org).toBe(id('northwind'));

    // Today and search read both.
    await f.getByRole('button', { name: 'Today' }).click();
    await expect(f.getByTestId('due-list').locator('li', { hasText: 'Ava Torres' })).toContainText('Northwind Foods, Blue Harbor Labs');
    await f.getByRole('button', { name: 'People', exact: true }).click();
    await f.getByLabel('Search').fill('blue harbor');
    await expect(f.getByTestId('search-results').getByRole('button', { name: /Ava Torres/ })).toContainText('Director of Ops · Northwind Foods, Blue Harbor Labs');
    await f.getByTestId('search-results').getByRole('button', { name: /Ava Torres/ }).click();
    await expect(f.getByRole('heading', { level: 2, name: 'Ava Torres' })).toBeVisible();

    // Graph: Ava is linked to both organizations (Northwind Foods and Blue Harbor Labs).
    await f.getByRole('button', { name: 'Graph', exact: true }).click();
    await f.getByLabel('Search the graph').fill('ava');
    await f.locator('#res li').first().click();
    await expect(f.locator('.gv2-meta')).toContainText('2 connections');
    await f.getByRole('button', { name: 'Open card' }).click();
    await expect(f.getByRole('heading', { level: 2, name: 'Ava Torres' })).toBeVisible();

    // Remove it again (one tap), with Undo.
    await f.getByRole('button', { name: 'Remove Blue Harbor Labs from current organizations' }).click();
    await expect(f.getByTestId('other-org-chips')).not.toContainText('Blue Harbor Labs');
    await expect.poll(() => live(server, 'contacts_edges').some((e) => e.source === id('ava') && e.target === id('blue') && e.relation === 'works_at'), { timeout: 15_000 }).toBe(false);
    await f.locator('#toast').getByRole('button', { name: 'Undo' }).click();
    await expect(f.getByTestId('other-org-chips')).toContainText('Blue Harbor Labs');
    await expect.poll(() => live(server, 'contacts_edges').some((e) => e.source === id('ava') && e.target === id('blue') && e.relation === 'works_at'), { timeout: 15_000 }).toBe(true);
  });

  test('0.10.0: the card logs a touch in one tap (Meeting, Call, Message, Email, Note) with Undo and an optional note', async ({ page, server }) => {
    await openContacts(page);
    const f = contacts(page);
    await f.getByTestId('due-list').getByRole('button', { name: /Ava Torres/ }).click();
    const log = f.getByTestId('quick-log');
    await expect(log.getByRole('heading', { name: 'Log' })).toBeVisible();
    await expect(log.getByRole('button')).toHaveText(['Log Meeting', 'Log Call', 'Log Message', 'Log Email', 'Log Note']);
    await log.getByRole('button', { name: 'Log Meeting' }).click();
    await expect(f.locator('#toast')).toContainText('Meeting logged for today.');
    await expect(log.getByRole('button', { name: 'Log Meeting' })).toBeFocused();
    await expect.poll(() => live(server, 'contacts_interactions').map((r) => [r.entity, r.kind, r.summary ?? '', r.source]), { timeout: 15_000 }).toEqual([[id('ava'), 'Meeting', '', 'contacts-app']]);
    await expect.poll(() => String(live(server, 'contacts_people').find((p) => p.id === id('pava'))?.last_touch)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(live(server, 'contacts_people').find((p) => p.id === id('pava'))?.last_touch).not.toBe(daysAgo(40));
    await expect(f.getByTestId('card-timeline')).toContainText('Meeting');

    // The note is optional and comes after the log.
    await f.getByLabel('Add a note to this meeting (optional)').fill('Coffee at the expo');
    await f.getByTestId('quick-note-save').click();
    await expect(f.getByTestId('card-timeline')).toContainText('Coffee at the expo');
    await expect.poll(() => live(server, 'contacts_interactions')[0]?.summary, { timeout: 15_000 }).toBe('Coffee at the expo');
    await expect(f.getByTestId('quick-note')).toHaveCount(0);

    // Another one, then Undo: the touch goes and last_touch comes back.
    const before = live(server, 'contacts_people').find((p) => p.id === id('pava'))?.last_touch;
    await log.getByRole('button', { name: 'Log Call' }).click();
    await expect.poll(() => live(server, 'contacts_interactions').length, { timeout: 15_000 }).toBe(2);
    await f.locator('#toast').getByRole('button', { name: 'Undo' }).click();
    await expect.poll(() => live(server, 'contacts_interactions').map((r) => r.kind), { timeout: 15_000 }).toEqual(['Meeting']);
    expect(live(server, 'contacts_people').find((p) => p.id === id('pava'))?.last_touch).toBe(before);
    await expect(f.getByTestId('quick-note')).toHaveCount(0);
  });

  test('0.10.0: Today\'s line and quick updates, the Log buttons and the organization chips meet WCAG 2.1 AA in Light and Dark, at 360 px', async ({ page, server }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    seedV10(server);
    await openWith(page, 6);
    const f = contacts(page);
    const noHScroll = async () => expect(await f.locator('html').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await expect(f.getByTestId('quiet-list')).toBeVisible();
    await expect(f.getByTestId('quick-updates')).toBeVisible();
    await noHScroll();
    for (const t of ['light', 'dark'] as const) {
      await theme(page, t);
      await scanAxe(page);
    }
    // Focus order on Today: each row, then its Not today button; each suggestion's Add, then Dismiss.
    const first = f.getByTestId('quiet-list').locator('li').first();
    await first.locator('.c-swipe-row').focus();
    await page.keyboard.press('Tab');
    await expect(first.getByTestId('quiet-hide')).toBeFocused();
    const item = f.getByTestId('quick-updates').locator('.c-qu-item').first();
    await item.getByTestId('qu-add').focus();
    await page.keyboard.press('Tab');
    await expect(item.getByTestId('qu-dismiss')).toBeFocused();

    await f.getByTestId('quiet-list').locator('li', { hasText: 'Ivy Inner' }).locator('.c-swipe-row').click();
    await f.getByTestId('quick-log').getByRole('button', { name: 'Log Message' }).click();
    await expect(f.getByTestId('quick-note')).toBeVisible();
    await f.getByTestId('other-org-input').fill('Blue Harbor Labs');
    await f.getByTestId('other-org-add').click();
    await expect(f.getByTestId('other-org-chips')).toContainText('Blue Harbor Labs');
    await noHScroll();
    for (const t of ['light', 'dark'] as const) {
      await theme(page, t);
      await scanAxe(page);
    }
  });

  // ------------------------------------------------------------------ 0.11.0: Cleanup false merges and readable names
  const seedCleanup = (server: MockServer) => {
    const person = (key: string, name: string, email?: string): [string, Record<string, unknown>][] => [
      ['contacts_entities', { id: id(key), kind: 'person', title: name }],
      ['contacts_people', { id: id(`p${key}`), entity: id(key), display_name: name }],
      ...(email ? [['contacts_contact_points', { id: id(`cp${key}`), entity: id(key), channel: 'email', value: email, value_norm: email, is_valid: true }] as [string, Record<string, unknown>]] : []),
    ];
    putMore(server, [
      // Not the same: a shared role inbox (four people) and a lone first name (three people).
      ...person('kai', 'Kai Webb', 'info@harbor.example'), ...person('lou', 'Lou Moss', 'info@harbor.example'),
      ...person('sue', 'Sue Toll', 'info@harbor.example'), ...person('ted', 'Ted Voss', 'info@harbor.example'),
      ...person('mk1', 'Mike'), ...person('mk2', 'Mike'), ...person('mk3', 'Mike'),
      // The same person twice.
      ...person('dana', 'Dana Whitfield', 'dana@nw.example'), ...person('dana2', 'Dana M. Whitfield', 'dana@nw.example'),
      // Names to tidy.
      ...person('jsm', 'john smith'),
      ['contacts_entities', { id: id('acme'), kind: 'organization', title: 'acme_corp' }],
      ['contacts_organizations', { id: id('oacme'), entity: id('acme'), name: 'acme_corp' }],
    ]);
  };

  test('0.11.0: Cleanup suggests only real duplicates with their evidence; Not the same is remembered; names are fixed with Undo; axe is clean', async ({ page, server }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    seedCleanup(server);
    await openWith(page, 14);
    const f = contacts(page);
    await f.getByRole('button', { name: 'People', exact: true }).click();
    await f.getByTestId('cleanup').locator('summary').click();
    await f.getByRole('radio', { name: /^Duplicates · 1$/ }).click();

    // One suggestion, with its evidence; the role inbox and the three Mikes are not offered.
    const pairs = f.getByTestId('dup-pair');
    await expect(pairs).toHaveCount(1);
    await expect(pairs.first()).toContainText('Dana M. Whitfield ⇄ Dana Whitfield');
    await expect(pairs.first().getByTestId('dup-evidence')).toContainText('Same email: dana@nw.example');
    await expect(f.getByTestId('cleanup-dups')).not.toContainText('Mike');
    await expect(f.getByTestId('cleanup-dups')).not.toContainText('Kai Webb');
    for (const t of ['light', 'dark'] as const) {
      await theme(page, t);
      await scanAxe(page);
    }

    // Not the same: remembered in contacts_enrichment, so it is not suggested again, even after a reload.
    await pairs.first().getByTestId('dup-not-same').click();
    await expect(f.locator('#toast')).toContainText('not the same');
    await expect(pairs).toHaveCount(0);
    await expect.poll(() => live(server, 'contacts_enrichment').filter((r) => r.field === 'not_duplicate').map((r) => [[r.entity, r.value].sort().join(), r.status, r.source]), { timeout: 15_000 })
      .toEqual([[[id('dana'), id('dana2')].sort().join(), 'rejected', 'contacts-cleanup']]);
    expect(live(server, 'contacts_entities').filter((x) => [id('dana'), id('dana2')].includes(String(x.id)))).toHaveLength(2); // nothing merged
    await page.reload();
    await signIn(page);
    await openWith(page, 14);
    await f.getByRole('button', { name: 'People', exact: true }).click();
    await f.getByTestId('cleanup').locator('summary').click();
    await expect(f.getByRole('radio', { name: /^Duplicates · 0$/ })).toBeVisible();

    // Names: before → after for the person and the organization; fix one, Undo, then Fix all.
    await f.getByRole('radio', { name: /^Names · 2$/ }).click();
    const rows = f.getByTestId('name-fix-row');
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0)).toContainText('acme_corp → Acme Corp');
    await expect(rows.nth(1)).toContainText('john smith → John Smith');
    for (const t of ['light', 'dark'] as const) {
      await theme(page, t);
      await scanAxe(page);
    }
    expect(await f.locator('html').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    const title = (key: string) => live(server, 'contacts_entities').find((x) => x.id === id(key))?.title;
    // Per-item edit before fixing.
    await rows.nth(1).getByTestId('name-fix-input').fill('John Q. Smith');
    await rows.nth(1).getByTestId('name-fix').click();
    await expect(f.locator('#toast')).toContainText('Name fixed.');
    await expect.poll(() => title('jsm'), { timeout: 15_000 }).toBe('John Q. Smith');
    await expect.poll(() => live(server, 'contacts_people').find((x) => x.id === id('pjsm'))?.display_name, { timeout: 15_000 }).toBe('John Q. Smith');
    await f.locator('#toast').getByRole('button', { name: 'Undo' }).click();
    await expect.poll(() => title('jsm'), { timeout: 15_000 }).toBe('john smith');
    await expect(rows).toHaveCount(2);
    await f.getByTestId('names-fix-all').click();
    await expect(f.locator('#toast')).toContainText('2 names fixed.');
    await expect.poll(() => [title('acme'), title('jsm')], { timeout: 15_000 }).toEqual(['Acme Corp', 'John Smith']);
    expect(live(server, 'contacts_organizations').find((x) => x.id === id('oacme'))?.name).toBe('Acme Corp');
    expect(live(server, 'contacts_entities').find((x) => x.id === id('acme'))?.aliases).toEqual(['acme_corp']);
    await expect(rows).toHaveCount(0);
    await f.locator('#toast').getByRole('button', { name: 'Undo' }).click();
    await expect.poll(() => [title('acme'), title('jsm')], { timeout: 15_000 }).toEqual(['acme_corp', 'john smith']);
  });

  // ------------------------------------------------------------------ 0.12.0: calendar context and Veridian readiness
  const palette = (page: Page, p: 'light' | 'dark' | 'veridian') =>
    contacts(page).locator('html').evaluate((el, v) => {
      el.dataset.theme = v === 'light' ? 'light' : 'dark';
      if (v === 'veridian') el.dataset.palette = 'veridian';
      else delete el.dataset.palette;
    }, p);

  test('0.12.0: calendar context is one tap on the card, suggested from the network context, saved as tags; axe is clean in Light, Dark and Veridian', async ({ page, server }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    putMore(server, [
      ['contacts_contexts', { id: id('cper'), name: 'Personal', network: 'personal', orgs: [], sort: 6 }],
      ['contacts_memberships', { id: id('mben'), person: id('ben'), context: id('cper'), primary: true }],
    ]);
    await openWith(page, 3);
    const f = contacts(page);
    const tags = () => live(server, 'contacts_entities').find((x) => x.id === id('ben'))?.tags;
    await f.getByRole('button', { name: 'People', exact: true }).click();
    await f.getByLabel('Search').fill('ben');
    await f.getByTestId('search-results').getByRole('button', { name: /Ben Okafor/ }).click();
    const group = f.getByRole('group', { name: 'Calendar context' });
    await expect(group).toHaveAttribute('data-source', 'suggested');
    await expect(group.getByRole('button', { name: 'Personal' })).toHaveAttribute('aria-pressed', 'true');
    await expect(group.getByRole('button', { name: 'Work' })).toHaveAttribute('aria-pressed', 'false');
    await expect(group).toContainText('Suggested from their network context');
    expect(tags()).toBeUndefined(); // the read-time suggestion writes nothing
    expect(await f.locator('html').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    for (const t of ['light', 'dark', 'veridian'] as const) {
      await palette(page, t);
      await scanAxe(page);
    }

    // One tap: Family joins the suggested Personal and both become the owner's choice.
    await group.getByRole('button', { name: 'Family' }).click();
    await expect(f.locator('#toast')).toContainText('Calendar context: Personal, Family.');
    await expect.poll(tags, { timeout: 15_000 }).toEqual(['context/personal', 'context/family']);
    await expect(group).toHaveAttribute('data-source', 'set');
    await expect(group.getByRole('button', { name: 'Family' })).toBeFocused();
    for (const t of ['light', 'dark', 'veridian'] as const) {
      await palette(page, t);
      await scanAxe(page);
    }
    await group.getByRole('button', { name: 'Personal' }).click();
    await expect.poll(tags, { timeout: 15_000 }).toEqual(['context/family']);
    // Clearing the last one is remembered as "none", so the suggestion does not come back.
    await group.getByRole('button', { name: 'Family' }).click();
    await expect.poll(tags, { timeout: 15_000 }).toEqual(['context/none']);
    await expect(group.locator('[aria-pressed="true"]')).toHaveCount(0);
    await expect(group).toHaveAttribute('data-source', 'set');
  });
});

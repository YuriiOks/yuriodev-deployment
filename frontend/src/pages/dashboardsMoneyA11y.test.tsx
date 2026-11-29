import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ThemeProvider } from '../context/ThemeContext';
import App from '../App';
import { resetBootstrap } from '../services/dashboards/bootstrapStore';
import { LANG_STORAGE_KEY } from '../services/dashboards/strings';
import { resetStorageFallback } from '../utils/safeStorage';
import { installFakeApi, type FakeApi, type FakeApiOptions, type FinanceData } from '../test/dashboardsApiMock';

// Everything here is invented: made-up payments, creditors and amounts.

function renderAt(path: string) {
  window.history.pushState({}, '', path);
  return render(
    <ThemeProvider>
      <App />
    </ThemeProvider>,
  );
}

const main = () => screen.getByRole('main');
const PATH = '/dashboards/personal/money';
/** Every section on one page (the Today view is the default). */
const ALL = `${PATH}?view=all`;

const acct = (id: string, name: string, balance: number, extra: Record<string, unknown> = {}) => ({
  id,
  connection_id: 'c-1',
  provider: 'acme-bank',
  type: 'current',
  name,
  currency: 'GBP',
  balance,
  credit_limit: 0,
  own_balance_minor: balance,
  mask_last4: null,
  balance_at: '2026-11-23T09:00:00Z',
  history_from: null,
  archived: false,
  ...extra,
});


/** How the server rates each kind (the page orders by the severity an item carries). */
const SEVERITY_OF: Record<string, string> = { due_not_covered: 'high', missed_payment: 'high', overdraft: 'high', reconsent: 'high', amount_changed: 'medium', credit_high: 'medium', stale_statement: 'medium', stale_connection: 'medium', overdrawn: 'info' };

const item = (kind: string, key: string, subject: [string, string], extra: Record<string, unknown> = {}) => ({
  key,
  kind,
  severity: SEVERITY_OF[kind] ?? 'medium',
  title: 'The server\'s own English title',
  subject_type: subject[0],
  subject_id: subject[1],
  due_date: null,
  amount: null,
  currency: null,
  display_amount: null,
  converted: false,
  facts: {},
  state: 'active',
  snoozed_until: null,
  ...extra,
});

function finance(overrides: Partial<FinanceData> = {}): FinanceData {
  return {
    accounts: [acct('a-current', 'Everyday', 45050, { mask_last4: '1234' }), acct('a-card', 'Plastic card', 217400, { type: 'credit', credit_limit: 300000, own_balance_minor: -82600 })],
    connections: [{ provider: 'acme-bank', status: 'ok', last_ok_at: '2026-11-23T09:00:00Z' }],
    // How the server says a bank that needs approving again is mended.
    providers: [{ id: 'monzo', name: 'Monzo', reconnect: 'oauth', reconnect_path: '/api/dashboards/v1/finance/monzo/connect' }],
    transactions: [],
    summary: { month: '2026-11', as_of: '2026-11-23T09:00:00Z', currencies: [{ currency: 'GBP', accounts: 2, balance: 45050, own_balance: 45050, spent: 0, received: 0 }] },
    ...overrides,
  };
}

function setup(options: FakeApiOptions & { lang?: 'ru' | 'en' } = {}): FakeApi {
  sessionStorage.setItem('appLoaded', 'true');
  localStorage.clear();
  localStorage.setItem(LANG_STORAGE_KEY, options.lang ?? 'en');
  resetStorageFallback();
  resetBootstrap();
  return installFakeApi({ ...options, finance: finance(options.finance) });
}

afterEach(() => {
  vi.unstubAllGlobals();
});


const attentionPanel = async () => within(await within(main()).findByRole('region', { name: 'Needs attention' }));

describe('the Money page: accessibility', () => {
  it('has the tabs as a navigation of links, the current one marked with aria-current', async () => {
    setup();
    renderAt(`${PATH}?view=wallet`);
    await within(main()).findByRole('region', { name: 'Wallet' });
    const nav = within(main()).getAllByRole('navigation').find((candidate) => within(candidate).queryByRole('link', { name: 'Spending' }));
    expect(nav).toBeDefined();
    const links = within(nav as HTMLElement).getAllByRole('link');
    expect(links.map((link) => link.textContent)).toEqual(expect.arrayContaining(['Today', 'Wallet', 'Payments', 'Spending', 'Transactions']));
    const current = links.filter((link) => link.getAttribute('aria-current') === 'page');
    expect(current).toHaveLength(1);
    expect(current[0]).toHaveTextContent('Wallet');
    for (const link of links) expect(link).toHaveAccessibleName();
  });

  it('gives every bank card of the stack one name that holds the bank and its balance', async () => {
    setup();
    renderAt(ALL);
    const stack = await within(main()).findByRole('group', { name: 'Banks' });
    const cards = within(stack).getAllByRole('button').filter((button) => button.hasAttribute('aria-pressed'));
    expect(cards.length).toBeGreaterThan(0);
    for (const card of cards) {
      const name = card.textContent ?? '';
      const amount = name.match(/£\s?[\d,]+\.\d\d/);
      expect(amount).not.toBeNull();
      // Something besides the figure: the bank's name.
      expect(name.replace(amount?.[0] ?? '', '').trim().length).toBeGreaterThan(0);
      expect(card).toHaveAccessibleName(/^\S.*£\s?[\d,]+\.\d\d$/);
    }
  });

  it('closes the attention row menu with Escape, gives the focus back to its button and ties the button to the menu', async () => {
    setup({ finance: { attention: [item('overdrawn', 'o1', ['account', 'a-current'], { amount: 2500, currency: 'GBP', facts: { balance: -2500, overdraft_limit: null } })] } });
    const user = userEvent.setup();
    renderAt(`${PATH}?view=attention`);
    const panel = await attentionPanel();
    const dots = panel.getByRole('button', { name: 'More: Everyday' });
    expect(dots).toHaveAttribute('aria-expanded', 'false');
    await user.click(dots);
    expect(dots).toHaveAttribute('aria-expanded', 'true');
    const menu = panel.getByRole('group', { name: 'More: Everyday' });
    expect(dots).toHaveAttribute('aria-controls', menu.id);
    expect(within(menu).getByRole('button', { name: /Dismiss/ })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(panel.queryByRole('group', { name: 'More: Everyday' })).toBeNull());
    expect(dots).toHaveAttribute('aria-expanded', 'false');
    expect(dots).toHaveFocus();
  });

  it('ties a refused overdraft limit to its input: aria-invalid and aria-describedby the error', async () => {
    setup({ finance: { attention: [item('overdrawn', 'o1', ['account', 'a-current'], { amount: 2500, currency: 'GBP', facts: { balance: -2500, overdraft_limit: null } })] } });
    const user = userEvent.setup();
    renderAt(`${PATH}?view=attention`);
    const row = within((await attentionPanel()).getByRole('listitem'));
    await user.click(row.getByRole('button', { name: 'Set limit' }));
    const form = within(row.getByRole('form', { name: 'Set limit: Everyday' }));
    const input = form.getByLabelText(/Overdraft limit/);
    expect(input).not.toHaveAttribute('aria-invalid');
    await user.type(input, 'many');
    await user.click(form.getByRole('button', { name: 'Save limit' }));
    const alert = await form.findByRole('alert');
    expect(input).toHaveAttribute('aria-invalid', 'true');
    expect(input).toHaveAttribute('aria-describedby', alert.id);
    expect(input).toHaveAccessibleDescription('Enter an amount like 500');
  });

  it('says in a polite live region that a Refresh finished', async () => {
    setup();
    const user = userEvent.setup();
    renderAt(PATH);
    await user.click(await screen.findByRole('button', { name: 'Refresh' }));
    await waitFor(() => expect(screen.getAllByText('Data refreshed').length).toBeGreaterThan(0));
    for (const line of screen.getAllByText('Data refreshed')) expect(line).toHaveAttribute('aria-live', 'polite');
  });

  it('never takes the keyboard focus ring away in the Money styles (the one ring is global.css\'s)', () => {
    const files = import.meta.glob('../components/dashboards/Money/*.css', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
    const own = import.meta.glob('./dashboards-money.module.css', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
    const all = { ...files, ...own };
    expect(Object.keys(all).length).toBeGreaterThan(3);
    for (const [file, css] of Object.entries(all)) {
      expect(css.replace(/\/\*[\s\S]*?\*\//g, ''), file).not.toMatch(/outline\s*:\s*(none|0)\s*[;}]/);
    }
  });
});

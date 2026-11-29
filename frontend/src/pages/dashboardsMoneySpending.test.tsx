import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ThemeProvider } from '../context/ThemeContext';
import App from '../App';
import { monthTitle, shiftMonth } from '../components/dashboards/Money/labels';
import { todayIso } from '../components/dashboards/Money/recurringLabels';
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



const THIS_MONTH = todayIso().slice(0, 7);
const spending = (month: string) => ({
  month,
  previous_month: shiftMonth(month, -1),
  currencies: [
    {
      currency: 'GBP',
      spent: 10000,
      previous_spent: 40000,
      previous_to_date_spent: null,
      converted: false,
      display_spent: null,
      display_previous_spent: null,
      display_previous_to_date_spent: null,
      categories: [{ category: 'groceries', spent: 10000, previous: 40000, previous_to_date: null, display_spent: null, display_previous: null, display_previous_to_date: null }],
    },
  ],
  display: { currency: 'GBP', rates: {}, missing: [], complete: true, spent: 10000, previous_spent: 40000, previous_to_date_spent: null, categories: [{ category: 'groceries', spent: 10000, previous: 40000, previous_to_date: null }] },
});
const askedFor = (api: FakeApi, part: string) => api.calls.filter((call) => call.method === 'GET' && call.url.includes(part));

describe('the Money page: the Spending month stepper and its category rows', () => {
  it('steps to the month before and back, never past the current month', async () => {
    const api = setup({ finance: { categories: spending(THIS_MONTH) } });
    const user = userEvent.setup();
    renderAt(`${PATH}?view=spending`);
    const group = within(await within(main()).findByRole('group', { name: 'Month' }));
    const next = group.getByRole('button', { name: 'Next month' });
    expect(next).toBeDisabled();
    expect(group.getByText(monthTitle(THIS_MONTH, 'en'))).toBeInTheDocument();
    await user.click(group.getByRole('button', { name: 'Previous month' }));
    const before = shiftMonth(THIS_MONTH, -1);
    await waitFor(() => expect(askedFor(api, `/finance/categories?month=${before}`)).toHaveLength(1));
    expect(group.getByText(monthTitle(before, 'en'))).toBeInTheDocument();
    expect(window.location.search).toContain(`month=${before}`);
    expect(next).toBeEnabled();
    await user.click(next);
    expect(group.getByText(monthTitle(THIS_MONTH, 'en'))).toBeInTheDocument();
    expect(window.location.search).not.toContain('month=');
    expect(next).toBeDisabled();
  });

  it('ignores a month in the address that is not past', async () => {
    setup({ finance: { categories: spending(THIS_MONTH) } });
    renderAt(`${PATH}?view=spending&month=${shiftMonth(THIS_MONTH, 2)}`);
    const group = within(await within(main()).findByRole('group', { name: 'Month' }));
    expect(group.getByText(monthTitle(THIS_MONTH, 'en'))).toBeInTheDocument();
    expect(group.getByRole('button', { name: 'Next month' })).toBeDisabled();
  });

  it('opens the Transactions tab filtered to the category and the month when a row is clicked', async () => {
    const api = setup({ finance: { categories: spending(THIS_MONTH) } });
    const user = userEvent.setup();
    renderAt(`${PATH}?view=spending`);
    const row = await within(main()).findByRole('link', { name: `Transactions: Groceries, ${monthTitle(THIS_MONTH, 'en')}` });
    expect(row).toHaveAttribute('href', expect.stringContaining(`view=transactions&category=groceries&month=${THIS_MONTH}`));
    await user.click(row);
    const chips = await within(main()).findByRole('group', { name: 'Category' });
    expect(within(chips).getByRole('button', { name: /Groceries/ })).toHaveAttribute('aria-pressed', 'true');
    const month = within(main()).getByRole('button', { name: `Show all months: ${monthTitle(THIS_MONTH, 'en')}` });
    await waitFor(() => expect(askedFor(api, 'category=groceries').some((call) => call.url.includes(`from=${THIS_MONTH}-01`) && call.url.includes(`to=${THIS_MONTH}-`))).toBe(true));
    await user.click(month);
    expect(window.location.search).not.toContain('month=');
    expect(within(main()).queryByRole('button', { name: /Show all months/ })).toBeNull();
  });
});

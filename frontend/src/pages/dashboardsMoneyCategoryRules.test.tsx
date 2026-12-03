import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ThemeProvider } from '../context/ThemeContext';
import App from '../App';
import { resetBootstrap } from '../services/dashboards/bootstrapStore';
import { LANG_STORAGE_KEY } from '../services/dashboards/strings';
import { resetStorageFallback } from '../utils/safeStorage';
import { installFakeApi, type FakeApi, type FakeApiOptions, type FinanceData } from '../test/dashboardsApiMock';

// Everything here is invented: a made-up shop and made-up amounts. The owner makes a category a rule for a payee and manages the rules.

function renderAt(path: string) {
  window.history.pushState({}, '', path);
  return render(
    <ThemeProvider>
      <App />
    </ThemeProvider>,
  );
}

const main = () => screen.getByRole('main');
const ALL = '/dashboards/personal/money?view=all';
const RECENT = () => new Date(Date.now() - 3 * 3600 * 1000).toISOString();

const account = {
  id: 'a-1',
  connection_id: 'c-1',
  provider: 'acme-bank',
  type: null,
  kind: 'current',
  name: 'Everyday',
  currency: 'GBP',
  balance: 10000,
  balance_basis: 'ledger',
  credit_limit: 0,
  own_balance_minor: 10000,
  available_minor: 10000,
  mask_last4: null,
  balance_at: '2026-11-29T09:00:00Z',
  history_from: null,
  archived: false,
};

const tx = (id: string, what: string, extra: Record<string, unknown> = {}) => ({
  id,
  account_id: 'a-1',
  booked_at: '2026-11-23T12:00:00Z',
  amount: -1200,
  currency: 'GBP',
  original_amount: null,
  original_currency: null,
  description: what,
  counterparty: null,
  category_code: null,
  balance_after: null,
  pending: false,
  declined: false,
  internal_transfer: false,
  settled_at: null,
  category: 'other',
  category_overridden: false,
  ...extra,
});

function finance(overrides: Partial<FinanceData> = {}): FinanceData {
  return {
    accounts: [account],
    connections: [{ id: 'c-1', provider: 'acme-bank', status: 'ok', source: 'lunchflow', last_ok_at: RECENT(), stale: false }],
    transactions: [tx('t-1', 'Corner Tutoring'), tx('t-2', 'Fees and Co', { category: 'fees' })],
    summary: { month: '2026-11', as_of: RECENT(), as_of_newest: RECENT(), currencies: [{ currency: 'GBP', accounts: 1, balance: 10000, own_balance: 10000, spent: 0, received: 0, balance_complete: true }] },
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
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const list = () => within(within(main()).getByRole('region', { name: 'Transactions' }));
const ready = () => within(main()).findByRole('region', { name: 'Transactions' });

describe('the Money page: category rules per payee', () => {
  it('names the two new categories', async () => {
    setup();
    renderAt(ALL);
    await ready();
    const row = (await list().findByText('Fees and Co')).closest('li') as HTMLElement;
    expect(within(row).getByText('Fees and interest')).toBeInTheDocument();
    await userEvent.setup().click(within(row).getByRole('button', { name: 'Actions for this line: Fees and Co' }));
    expect(within(row).getByRole('option', { name: 'Education' })).toBeInTheDocument();
  });

  it('sends apply_to_payee only when the box is ticked', async () => {
    const api = setup();
    const user = userEvent.setup();
    renderAt(ALL);
    await ready();
    const row = (await list().findByText('Corner Tutoring')).closest('li') as HTMLElement;
    await user.click(within(row).getByRole('button', { name: 'Actions for this line: Corner Tutoring' }));
    await user.selectOptions(within(row).getByRole('combobox', { name: 'Category' }), 'education');
    await waitFor(() => expect(api.callsTo('PATCH', '/finance/transactions/t-1')[0]?.body).toEqual({ category: 'education' }));
    await user.click(within(row).getByRole('button', { name: 'Actions for this line: Corner Tutoring' }));
    await user.click(within(row).getByRole('checkbox', { name: 'Apply to all payments to this payee' }));
    await user.selectOptions(within(row).getByRole('combobox', { name: 'Category' }), 'education');
    await waitFor(() => expect(api.callsTo('PATCH', '/finance/transactions/t-1')[1]?.body).toEqual({ category: 'education', apply_to_payee: true }));
  });

  it('lists the rules when asked, and deletes one', async () => {
    const api = setup({ finance: { categoryRules: [{ id: 'r-1', payee: 'corner tutoring', category: 'education', payments: 3 }] } as Partial<FinanceData> });
    const user = userEvent.setup();
    renderAt(ALL);
    await ready();
    expect(api.callsTo('GET', '/finance/category-rules')).toHaveLength(0);
    await user.click(list().getByRole('button', { name: 'Category rules' }));
    expect(await list().findByText(/corner tutoring · 3 payments/)).toBeInTheDocument();
    await user.click(list().getByRole('button', { name: 'Delete rule: corner tutoring' }));
    await waitFor(() => expect(api.callsTo('DELETE', '/finance/category-rules/r-1')).toHaveLength(1));
    expect(await list().findByText(/No rules yet/)).toBeInTheDocument();
  });

  it('marks a category chosen by the AI review, and a payee the review was unsure about', async () => {
    setup({
      finance: {
        transactions: [
          tx('t-1', 'Corner Tutoring', { category: 'education', category_by_ai: true }),
          tx('t-2', 'Mystery Co', { category_needs_review: true }),
        ],
      },
    });
    renderAt(ALL);
    await ready();
    const sure = (await list().findByText('Corner Tutoring')).closest('li') as HTMLElement;
    expect(within(sure).getByTitle('category chosen by AI')).toHaveTextContent('AI');
    expect(within(sure).getByText(/category chosen by AI/, { selector: '.sr-only' })).toBeInTheDocument();
    const unsure = (await list().findByText('Mystery Co')).closest('li') as HTMLElement;
    expect(within(unsure).getByTitle('AI was not sure: choose a category')).toHaveTextContent('?');
  });

  it('says so when the rules cannot be loaded', async () => {
    setup({ fail: ['categoryRules'] });
    const user = userEvent.setup();
    renderAt(ALL);
    await ready();
    await user.click(list().getByRole('button', { name: 'Category rules' }));
    expect(await list().findByText('Could not load the rules.')).toBeInTheDocument();
  });
});

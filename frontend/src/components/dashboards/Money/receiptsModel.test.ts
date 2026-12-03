import { describe, expect, it } from 'vitest';
import { parsePlans, parseReceipts, parseStatus } from './receiptsModel';

describe('the receipts answers', () => {
  it('reads the status and refuses a shape it does not know', () => {
    expect(parseStatus({ configured: true, connected: false, needs_reconsent: true })).toEqual({ configured: true, connected: false, needsReconsent: true });
    expect(parseStatus({ configured: 'yes', connected: false })).toBeNull();
    expect(parseStatus(null)).toBeNull();
  });

  it('keeps the readable receipts and drops the rest', () => {
    const rows = parseReceipts({
      receipts: [
        { id: 'r1', source: 'amazon', merchant: 'Amazon', paid_on: '2026-11-21', amount: 4567, currency: 'GBP', items: ['Sample Lamp', 7], transaction_id: null },
        { id: 'r2', source: 'uber', merchant: null, paid_on: '2026-11-20', amount: null, currency: null, items: null, transaction_id: 't1' },
        { id: 'r3' },
        'junk',
      ],
    });
    expect(rows).toEqual([
      { id: 'r1', merchant: 'Amazon', paidOn: '2026-11-21', amount: 4567, currency: 'GBP', items: ['Sample Lamp'], matched: false },
      { id: 'r2', merchant: 'uber', paidOn: '2026-11-20', amount: null, currency: null, items: [], matched: true },
    ]);
    expect(parseReceipts({ receipts: 'none' })).toEqual([]);
  });

  it('keeps the readable plans', () => {
    const plans = parsePlans({
      plans: [
        { id: 'p1', name: 'Klarna: Sample Shoes', amount: 2000, currency: 'GBP', next_payment_date: '2026-12-20', remaining_balance: 4000 },
        { id: 'p2', name: 'Klarna: Sample Sofa', amount: 3000, currency: 'GBP', next_payment_date: null, remaining_balance: null },
        { id: 'p3', name: 'No amount', currency: 'GBP' },
        5,
      ],
    });
    expect(plans).toEqual([
      { id: 'p1', name: 'Klarna: Sample Shoes', amount: 2000, currency: 'GBP', next: '2026-12-20', remaining: 4000 },
      { id: 'p2', name: 'Klarna: Sample Sofa', amount: 3000, currency: 'GBP', next: null, remaining: null },
    ]);
    expect(parsePlans([])).toEqual([]);
  });
});

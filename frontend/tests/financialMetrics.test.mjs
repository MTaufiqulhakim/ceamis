import test from 'node:test';
import assert from 'node:assert/strict';
import { computeTransactionMetrics } from '../src/lib/financialMetrics.ts';
import { reconcileDebtsOnHydrate } from '../src/lib/debtSync.ts';
import { LOGOUT_STORAGE_KEYS } from '../src/lib/logoutKeys.ts';

test('wantsRatio uses income denominator matching backend/supabase when income > 0', () => {
  const metrics = computeTransactionMetrics([
    { amount: 10_000_000, type: 'pemasukan', category: 'Gaji', tag: 'needs' },
    { amount: 1_000_000, type: 'pengeluaran', category: 'Makan', tag: 'needs' },
    { amount: 1_000_000, type: 'pengeluaran', category: 'Kopi', tag: 'wants' },
  ]);
  assert.ok(Math.abs(metrics.wantsRatio - 0.1) < 1e-4, `expected 0.1, got ${metrics.wantsRatio}`);
  assert.ok(Math.abs(metrics.wantsRatioPct - 10) < 1e-2, `expected 10, got ${metrics.wantsRatioPct}`);
});

test('debt hydration never marks DB persistable when getDebts fails, and prefers DB status over stale localStorage', () => {
  const failed = reconcileDebtsOnHydrate({
    dbAvailable: false,
    dbRows: [],
    localEntries: [],
    transactions: [],
  });
  assert.equal(failed.canPersistToDb, false);
  assert.equal(failed.shouldSyncBackToDb, false);

  const hydrated = reconcileDebtsOnHydrate({
    dbAvailable: true,
    dbRows: [{ id: 1, name: 'Budi', type: 'utang', amount: 500_000, status: 'lunas', dueDate: '2026-12-30' }],
    localEntries: [
      { id: 1, type: 'utang', person: 'Budi', amount: 500_000, description: 'Pinjam', dueDate: '2026-12-30', status: 'belum_lunas', createdAt: '2026-12-01' },
    ],
    transactions: [],
  });
  assert.equal(hydrated.canPersistToDb, true);
  assert.equal(hydrated.shouldSyncBackToDb, false);
  assert.equal(hydrated.entries[0].status, 'lunas');
});

test('logout cleanup keys include ceamis_risk_answers', () => {
  assert.ok(LOGOUT_STORAGE_KEYS.includes('ceamis_risk_answers'));
});

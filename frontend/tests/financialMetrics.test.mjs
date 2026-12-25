import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeTransactionMetrics,
  computeReportSummary,
  resolveDashboardInsightMetrics,
} from '../src/lib/financialMetrics.ts';
import { reconcileDebtsOnHydrate } from '../src/lib/debtSync.ts';
import { LOGOUT_STORAGE_KEYS } from '../src/lib/logoutKeys.ts';
import { formatGoalLabel, parseInlineBold } from '../src/lib/textFormat.ts';
import { shouldRedirectFromDashboard } from '../src/lib/authGuard.ts';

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

test('computeReportSummary excludes Pinjaman Masuk and Piutang Keluar from earned income and savings rate', () => {
  const summary = computeReportSummary([
    { amount: 3_000_000, type: 'pemasukan', category: 'Pinjaman Masuk' },
    { amount: 50_000, type: 'pengeluaran', category: 'Belanja Pribadi' },
    { amount: 200_000, type: 'pengeluaran', category: 'Piutang Keluar' },
  ]);
  assert.equal(summary.income, 0);
  assert.equal(summary.expense, 50_000);
  assert.equal(summary.savings, -50_000);
  assert.equal(summary.savingsRate, '0');
  assert.equal(summary.debtInflow, 3_000_000);

  const withSalary = computeReportSummary([
    { amount: 8_000_000, type: 'pemasukan', category: 'Gaji Utama' },
    { amount: 3_000_000, type: 'pemasukan', category: 'Pinjaman Masuk' },
    { amount: 4_000_000, type: 'pengeluaran', category: 'Makanan & Minuman' },
  ]);
  assert.equal(withSalary.income, 8_000_000);
  assert.equal(withSalary.savings, 4_000_000);
  assert.equal(withSalary.savingsRate, '50.0');
});

test('computeTransactionMetrics does not count Pinjaman Masuk as earned income for savingRate', () => {
  const metrics = computeTransactionMetrics([
    { amount: 3_000_000, type: 'pemasukan', category: 'Pinjaman Masuk' },
    { amount: 50_000, type: 'pengeluaran', category: 'Belanja Pribadi', tag: 'wants' },
  ]);
  assert.equal(metrics.totalIncome, 0);
  assert.equal(metrics.savingRate, 0);
});

test('resolveDashboardInsightMetrics prefers healthRes component_scores over 0% local transaction ratio', () => {
  const resolved = resolveDashboardInsightMetrics(
    {
      health_score: 79.41,
      health_label: 'Sehat',
      component_scores: {
        saving_rate: { raw: 0.44, score: 1.0, label: '44.0%' },
        wants_ratio: { raw: 0.3, score: 0.75, label: '30.0%' },
        dti_ratio: { raw: 0.05, score: 1.0, label: '5.0%' },
      },
    },
    { savingRate: 0, wantsRatio: 0.3, dtiRatio: 0 },
  );
  assert.equal(resolved.savingRate, 0.44);
  assert.equal(resolved.wantsRatio, 0.3);
  assert.equal(resolved.dtiRatio, 0.05);
});

test('parseInlineBold splits **markdown** without leaving literal asterisks', () => {
  const parts = parseInlineBold('Skor **79.41/100** masuk kategori **Sehat**!');
  assert.deepEqual(parts, [
    { text: 'Skor ', bold: false },
    { text: '79.41/100', bold: true },
    { text: ' masuk kategori ', bold: false },
    { text: 'Sehat', bold: true },
    { text: '!', bold: false },
  ]);
});

test('formatGoalLabel converts onboarding slugs to human-readable labels and keeps custom names', () => {
  assert.equal(formatGoalLabel('tabungan'), 'Tabungan');
  assert.equal(formatGoalLabel('dana_darurat'), 'Dana Darurat');
  assert.equal(formatGoalLabel('bayar_utang'), 'Lunasi Utang');
  assert.equal(formatGoalLabel('Dana Liburan Bali'), 'Dana Liburan Bali');
});

test('shouldRedirectFromDashboard redirects unauthenticated non-guest after hydration, preserves guest & loading', () => {
  assert.equal(
    shouldRedirectFromDashboard({ isGuest: false, isGuestReady: false, isLoadingUser: false, userId: '' }),
    false,
  );
  assert.equal(
    shouldRedirectFromDashboard({ isGuest: false, isGuestReady: true, isLoadingUser: true, userId: '' }),
    false,
  );
  assert.equal(
    shouldRedirectFromDashboard({ isGuest: true, isGuestReady: true, isLoadingUser: false, userId: '' }),
    false,
  );
  assert.equal(
    shouldRedirectFromDashboard({ isGuest: false, isGuestReady: true, isLoadingUser: false, userId: 'u-1' }),
    false,
  );
  assert.equal(
    shouldRedirectFromDashboard({ isGuest: false, isGuestReady: true, isLoadingUser: false, userId: '' }),
    true,
  );
});

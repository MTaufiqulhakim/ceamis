export interface MetricTransaction {
  amount: number;
  type: 'pemasukan' | 'pengeluaran' | string;
  category?: string;
  tag?: 'needs' | 'wants' | 'save' | string;
  created_at?: string;
}

export interface MetricDebt {
  type?: string | null;
  status?: string | null;
  amount?: number | string | null;
  dueDate?: string | Date | null;
  due_date?: string | Date | null;
}

export interface ComputedTransactionMetrics {
  totalIncome: number;
  totalExpense: number;
  sisaSaldo: number;
  savingRate: number;       // 0..1
  savingsRatioPct: number;  // 0..100
  wantsRatio: number;       // 0..1
  wantsRatioPct: number;    // 0..100
  impulsiveRatio: number;   // 0..1
  budgetAdherence: number;  // 0..1
  dtiRatio: number;         // 0..1
  mostSpentCategory: string;
  topCutCategories: string[];
}

const UNPAID_LIABILITY_TYPES = new Set(['utang', 'hutang', 'payable']);
const PAID_STATUSES = new Set(['lunas', 'paid']);
const DEBT_INFLOW_CATEGORIES = new Set(['pinjaman masuk', 'utang masuk', 'loan received']);
const LOAN_OUTFLOW_CATEGORIES = new Set(['piutang keluar', 'loan given', 'uang yang dipinjamkan']);

export function isDebtInflowCategory(category?: string | null): boolean {
  return DEBT_INFLOW_CATEGORIES.has(String(category || '').trim().toLowerCase());
}

export function isLoanOutflowCategory(category?: string | null): boolean {
  return LOAN_OUTFLOW_CATEGORIES.has(String(category || '').trim().toLowerCase());
}

export interface ReportSummary {
  income: number;
  expense: number;
  savings: number;
  savingsRate: string;
  debtInflow: number;
  loanOutflow: number;
}

/**
 * Summarizes monthly report cashflow while keeping debt proceeds ("Pinjaman Masuk")
 * and outgoing loans ("Piutang Keluar") separate from earned income and savings rate.
 */
export function computeReportSummary(transactions: MetricTransaction[]): ReportSummary {
  let income = 0;
  let expense = 0;
  let debtInflow = 0;
  let loanOutflow = 0;

  for (const tx of transactions) {
    const amt = Number(tx.amount || 0);
    if (!Number.isFinite(amt) || amt <= 0) continue;

    if (tx.type === 'pemasukan') {
      if (isDebtInflowCategory(tx.category)) {
        debtInflow += amt;
      } else {
        income += amt;
      }
    } else if (tx.type === 'pengeluaran') {
      if (isLoanOutflowCategory(tx.category)) {
        loanOutflow += amt;
      } else {
        expense += amt;
      }
    }
  }

  const savings = income - expense;
  const savingsRate = income > 0 ? ((savings / income) * 100).toFixed(1) : '0';

  return {
    income,
    expense,
    savings,
    savingsRate,
    debtInflow,
    loanOutflow,
  };
}

export interface HealthScoreComponentSnapshot {
  health_score?: number;
  health_label?: string;
  component_scores?: {
    saving_rate?: { raw?: number };
    wants_ratio?: { raw?: number };
    dti_ratio?: { raw?: number };
  };
}

export function resolveDashboardInsightMetrics(
  healthRes: HealthScoreComponentSnapshot | null | undefined,
  localMetrics: { savingRate: number; wantsRatio: number; dtiRatio: number },
): { savingRate: number; wantsRatio: number; dtiRatio: number } {
  const srRaw = healthRes?.component_scores?.saving_rate?.raw;
  const wrRaw = healthRes?.component_scores?.wants_ratio?.raw;
  const dtiRaw = healthRes?.component_scores?.dti_ratio?.raw;

  return {
    savingRate: typeof srRaw === 'number' && Number.isFinite(srRaw) ? srRaw : localMetrics.savingRate,
    wantsRatio: typeof wrRaw === 'number' && Number.isFinite(wrRaw) ? wrRaw : localMetrics.wantsRatio,
    dtiRatio: typeof dtiRaw === 'number' && Number.isFinite(dtiRaw) ? dtiRaw : localMetrics.dtiRatio,
  };
}

export function isUnpaidLiability(debt: MetricDebt): boolean {
  const debtType = String(debt?.type || '').trim().toLowerCase();
  const debtStatus = String(debt?.status || '').trim().toLowerCase();
  return UNPAID_LIABILITY_TYPES.has(debtType) && !PAID_STATUSES.has(debtStatus);
}

export function computeMonthlyDtiFromDebts(
  debts: MetricDebt[] | null | undefined,
  monthlyIncome: number,
  now: Date = new Date(),
): number {
  if (!monthlyIncome || monthlyIncome <= 0) {
    return 0;
  }

  let totalMonthlyObligation = 0;
  const nowUtcMs = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate(),
  );

  for (const debt of debts || []) {
    if (!isUnpaidLiability(debt)) continue;
    const amount = Number(debt.amount || 0);
    if (!Number.isFinite(amount) || amount <= 0) continue;

    const rawDue = debt.dueDate ?? debt.due_date;
    let monthly = amount / 3;

    if (rawDue) {
      const parsed = rawDue instanceof Date ? rawDue : new Date(rawDue);
      if (!Number.isNaN(parsed.getTime())) {
        const dueUtcMs = Date.UTC(
          parsed.getUTCFullYear(),
          parsed.getUTCMonth(),
          parsed.getUTCDate(),
        );
        const daysLeft = Math.round((dueUtcMs - nowUtcMs) / (1000 * 60 * 60 * 24));
        if (daysLeft > 0) {
          const monthsRemaining = Math.max(1, Math.ceil(daysLeft / 30));
          monthly = amount / monthsRemaining;
        }
      }
    }

    totalMonthlyObligation += monthly;
  }

  const ratio = totalMonthlyObligation / monthlyIncome;
  return Number(Math.min(1, Math.max(0, ratio)).toFixed(4));
}

export function computeTransactionMetrics(
  transactions: MetricTransaction[],
  debts?: MetricDebt[] | null,
  fallbackIncome = 0,
): ComputedTransactionMetrics {
  const rawIncome = transactions
    .filter((tx) => tx.type === 'pemasukan')
    .reduce((sum, tx) => sum + Number(tx.amount || 0), 0);

  const rawExpense = transactions
    .filter((tx) => tx.type === 'pengeluaran')
    .reduce((sum, tx) => sum + Number(tx.amount || 0), 0);

  const totalIncome = transactions
    .filter((tx) => tx.type === 'pemasukan' && !isDebtInflowCategory(tx.category))
    .reduce((sum, tx) => sum + Number(tx.amount || 0), 0);

  const totalExpense = transactions
    .filter((tx) => tx.type === 'pengeluaran' && !isLoanOutflowCategory(tx.category))
    .reduce((sum, tx) => sum + Number(tx.amount || 0), 0);

  let totalNeeds = 0;
  let totalWants = 0;
  let totalSave = 0;
  let taggedCount = 0;
  let expenseCount = 0;
  const breakdown: Record<string, number> = {};

  for (const tx of transactions) {
    if (tx.type !== 'pengeluaran' || isLoanOutflowCategory(tx.category)) continue;
    const amt = Number(tx.amount || 0);
    expenseCount += 1;
    if (tx.tag) taggedCount += 1;
    if (tx.tag === 'wants') totalWants += amt;
    else if (tx.tag === 'save') totalSave += amt;
    else totalNeeds += amt;

    const cat = tx.category || 'Lainnya';
    breakdown[cat] = (breakdown[cat] || 0) + amt;
  }

  const effectiveIncome = totalIncome > 0 ? totalIncome : fallbackIncome;
  const sisaSaldo = rawIncome - rawExpense;
  const savingsRatioPct =
    effectiveIncome > 0
      ? Math.max(0, Math.min(100, ((effectiveIncome - totalExpense) / effectiveIncome) * 100))
      : 0;
  const savingRate = Number((savingsRatioPct / 100).toFixed(4));

  const totalTagged = totalNeeds + totalWants + totalSave;
  // Align with ai-service (supabase_client.py / spending_cluster.py): wants share of income when income > 0
  const wantsRatio =
    effectiveIncome > 0
      ? Number(Math.min(1, Math.max(0, totalWants / effectiveIncome)).toFixed(4))
      : totalTagged > 0
        ? Number(Math.min(1, Math.max(0, totalWants / totalTagged)).toFixed(4))
        : 0.3;
  const wantsRatioPct = Number((wantsRatio * 100).toFixed(2));

  const impulsiveRatio =
    totalExpense > 0 ? Number((Math.min(totalWants / totalExpense, 1) * 0.5).toFixed(4)) : 0.08;

  const budgetAdherence =
    expenseCount > 0 ? Number((taggedCount / expenseCount).toFixed(4)) : 0.75;

  const topCutCategories = Object.keys(breakdown)
    .sort((a, b) => breakdown[b] - breakdown[a])
    .slice(0, 3);
  const mostSpentCategory = topCutCategories[0] || 'Lainnya';

  const dtiRatio = computeMonthlyDtiFromDebts(debts, effectiveIncome);

  return {
    totalIncome,
    totalExpense,
    sisaSaldo,
    savingRate,
    savingsRatioPct,
    wantsRatio,
    wantsRatioPct,
    impulsiveRatio,
    budgetAdherence,
    dtiRatio,
    mostSpentCategory,
    topCutCategories,
  };
}

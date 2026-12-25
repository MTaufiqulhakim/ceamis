export interface DebtRow {
  type?: string | null;
  status?: string | null;
  amount?: number | string | null;
  dueDate?: string | Date | null;
  due_date?: string | Date | null;
}

const UNPAID_LIABILITY_TYPES = new Set(['utang', 'hutang', 'payable']);
const PAID_STATUSES = new Set(['lunas', 'paid']);

export function mapIncomeSourceToSegmen(
  incomeSource?: string | null,
): 'A' | 'B' | 'C' {
  const src = String(incomeSource || '').trim().toLowerCase();
  if (src === 'uang_saku') return 'A';
  if (src === 'gaji' || src === 'freelance' || src === 'bisnis') return 'B';
  return 'C';
}

export function isUnpaidLiability(debt: DebtRow): boolean {
  const debtType = String(debt?.type || '').trim().toLowerCase();
  const debtStatus = String(debt?.status || '').trim().toLowerCase();
  return UNPAID_LIABILITY_TYPES.has(debtType) && !PAID_STATUSES.has(debtStatus);
}

export function computeMonthlyDti(
  debts: DebtRow[] | null | undefined,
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

export type DebtType = 'utang' | 'piutang';
export type DebtStatus = 'belum_lunas' | 'lunas' | 'jatuh_tempo';

export interface DebtEntryItem {
  id: number;
  type: DebtType;
  person: string;
  amount: number;
  description: string;
  dueDate: string;
  status: DebtStatus;
  createdAt: string;
}

export interface DbDebtRecord {
  id?: number | string;
  name?: string | null;
  type?: string | null;
  amount?: number | string | null;
  dueDate?: string | Date | null;
  status?: string | null;
  createdAt?: string | Date | null;
}

export interface SyncTransactionLike {
  category?: string;
  desc?: string;
  description?: string;
  amount: number;
  created_at?: string;
  date?: string;
}

export interface ReconcileDebtsResult {
  entries: DebtEntryItem[];
  canPersistToDb: boolean;
  shouldSyncBackToDb: boolean;
}

function normalizeDbType(raw?: string | null): DebtType {
  const s = String(raw || '').trim().toLowerCase();
  return s === 'piutang' || s === 'receivable' ? 'piutang' : 'utang';
}

function normalizeDbStatus(raw?: string | null): DebtStatus {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'lunas' || s === 'paid') return 'lunas';
  if (s === 'jatuh_tempo') return 'jatuh_tempo';
  return 'belum_lunas';
}

/**
 * Reconcile debts on page mount safely:
 * - If DB fetch failed (`dbAvailable === false`), NEVER allow destructive `saveDebts` overwrite.
 * - When DB fetch succeeded (`dbAvailable === true`), DB rows are authoritative over stale localStorage.
 * - Transaction-derived missing/settled entries flip `shouldSyncBackToDb = true` only when DB was reachable.
 */
export function reconcileDebtsOnHydrate(params: {
  dbAvailable: boolean;
  dbRows: DbDebtRecord[];
  localEntries: DebtEntryItem[];
  transactions: SyncTransactionLike[];
}): ReconcileDebtsResult {
  const { dbAvailable, dbRows, localEntries, transactions } = params;
  const currentEntries: DebtEntryItem[] = [];
  let txMutated = false;

  if (dbAvailable && dbRows.length > 0) {
    for (const d of dbRows) {
      const type = normalizeDbType(d.type);
      const status = normalizeDbStatus(d.status);
      const dueIso = d.dueDate ? new Date(d.dueDate).toISOString().split('T')[0] : '';
      const createdIso = d.createdAt
        ? new Date(d.createdAt).toLocaleDateString('id-ID', {
            day: '2-digit',
            month: 'short',
            year: 'numeric',
          })
        : '';
      currentEntries.push({
        id: Number(d.id) || Date.now() + Math.random(),
        type,
        person: d.name || 'Tanpa Nama',
        amount: Number(d.amount || 0),
        description: d.name || '',
        dueDate: dueIso,
        status,
        createdAt: createdIso,
      });
    }
  } else if (!dbAvailable) {
    currentEntries.push(...localEntries);
  }

  const sortedTx = [...transactions].sort(
    (a, b) => new Date(a.created_at || 0).getTime() - new Date(b.created_at || 0).getTime(),
  );

  for (const tx of sortedTx) {
    let type: DebtType | null = null;
    let person = '';
    let isPelunasan = false;
    const desc = tx.desc || tx.description || '';

    if (tx.category === 'Pinjaman Masuk') {
      type = 'utang';
      person = desc.replace('Terima pinjaman dari ', '');
    } else if (tx.category === 'Piutang Keluar') {
      type = 'piutang';
      person = desc.replace('Beri pinjaman ke ', '');
    } else if (tx.category === 'Utang' && desc.startsWith('Membayar utang ke ')) {
      type = 'utang';
      person = desc.replace('Membayar utang ke ', '');
      isPelunasan = true;
    } else if (tx.category === 'Pemasukan Lainnya' && desc.startsWith('Pelunasan piutang dari ')) {
      type = 'piutang';
      person = desc.replace('Pelunasan piutang dari ', '');
      isPelunasan = true;
    }

    if (!type || !person) continue;

    const existingIdx = currentEntries.findIndex(
      (e) => e.type === type && e.person === person,
    );
    const createdDate = new Date(tx.created_at || Date.now());
    const dateLabel = tx.date || createdDate.toISOString().split('T')[0];

    if (!isPelunasan) {
      if (existingIdx === -1) {
        const defaultDueDate = new Date(
          createdDate.getTime() + 30 * 24 * 60 * 60 * 1000,
        )
          .toISOString()
          .split('T')[0];
        currentEntries.unshift({
          id: createdDate.getTime() + Math.random(),
          type,
          person,
          amount: Math.abs(tx.amount),
          description: desc,
          dueDate: defaultDueDate,
          status: 'belum_lunas',
          createdAt: dateLabel,
        });
        txMutated = true;
      }
    } else if (existingIdx !== -1 && currentEntries[existingIdx].status !== 'lunas') {
      currentEntries[existingIdx] = { ...currentEntries[existingIdx], status: 'lunas' };
      txMutated = true;
    } else if (existingIdx === -1) {
      currentEntries.unshift({
        id: createdDate.getTime() + Math.random(),
        type,
        person,
        amount: Math.abs(tx.amount),
        description: desc,
        dueDate: dateLabel,
        status: 'lunas',
        createdAt: dateLabel,
      });
      txMutated = true;
    }
  }

  return {
    entries: currentEntries,
    canPersistToDb: dbAvailable,
    shouldSyncBackToDb: dbAvailable && txMutated,
  };
}

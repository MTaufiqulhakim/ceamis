export const LOGOUT_STORAGE_KEYS = [
  'ceamis_role',
  'ceamis_user',
  'ceamis_transactions',
  'ceamis_cluster_label',
  'ceamis_budget',
  'ceamis_targets',
  'ceamis_risk_profile',
  'ceamis_risk_answers',
  'ceamis_debts',
  'ceamis_chat_history_v2',
  'ceamis_read_notifs_user',
] as const;

export function clearUserStorage(): void {
  if (typeof window === 'undefined') return;
  for (const key of LOGOUT_STORAGE_KEYS) {
    localStorage.removeItem(key);
  }
  Object.keys(localStorage).forEach((key) => {
    if (key.startsWith('ceamis_module_') || key.startsWith('ceamis_quiz_')) {
      localStorage.removeItem(key);
    }
  });
}

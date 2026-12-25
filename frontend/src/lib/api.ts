/**
 * CEAMIS API Client
 * Terpusat satu pintu untuk semua request ke NestJS Backend (/api/v1)
 */

const BASE_URL =
  process.env.NEXT_PUBLIC_BACKEND_URL || 'http://localhost:3001/api/v1';

async function request<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const res = await fetch(`${BASE_URL}${path}`, {
    headers: {
      'Content-Type': 'application/json',
      ...options.headers,
    },
    ...options,
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({ message: res.statusText }));
    throw new Error(err.message || `API Error: ${res.status}`);
  }

  if (res.status === 204) return {} as T;

  const text = await res.text();
  if (!text) return null as unknown as T;

  try {
    return JSON.parse(text);
  } catch {
    return text as unknown as T;
  }
}

// ── Users ─────────────────────────────────────────────────────
export const usersApi = {
  getProfile: (userId: string) =>
    request<UserProfile>(`/users/${userId}`),

  updateProfile: (userId: string, data: Partial<UserProfile>) =>
    request<UserProfile>(`/users/${userId}/profile`, {
      method: 'PUT',
      body: JSON.stringify(data),
    }),

  addXp: (userId: string, amount: number) =>
    request<UserProfile & { leveled_up: boolean }>(`/users/${userId}/xp`, {
      method: 'PATCH',
      body: JSON.stringify({ amount }),
    }),

  updateStreak: (userId: string) =>
    request<UserProfile>(`/users/${userId}/streak`, { method: 'PATCH' }),
};

// ── Transactions ──────────────────────────────────────────────
export const transactionsApi = {
  getAll: (userId: string, limit = 50, offset = 0) =>
    request<TransactionListResponse>(
      `/transactions?user_id=${userId}&limit=${limit}&offset=${offset}`,
    ),

  getSummary: (userId: string) =>
    request<TransactionSummary>(`/transactions/summary?user_id=${userId}`),

  create: (data: CreateTransactionPayload) =>
    request<Transaction>('/transactions', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  remove: (userId: string, id: string) =>
    request<{ message: string; id: string }>(
      `/transactions/${id}?user_id=${userId}`,
      { method: 'DELETE' },
    ),
};

// ── Onboarding ────────────────────────────────────────────────
export const onboardingApi = {
  save: (data: OnboardingPayload) =>
    request<{ message: string; data: unknown; savings_ratio: number }>(
      '/onboarding',
      { method: 'POST', body: JSON.stringify(data) },
    ),

  get: (userId: string) =>
    request<OnboardingData | null>(`/onboarding?user_id=${userId}`),

  getStatus: (userId: string) =>
    request<{ user_id: string; onboarding_completed: boolean }>(
      `/onboarding/status?user_id=${userId}`,
    ),
};

// ── AI (Unified 1-Door NestJS Proxy) ──────────────────────────
export const aiApi = {
  getHealthScore: (payload: HealthScorePayload) =>
    request<HealthScoreResult>('/ai/health-score', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getSpendingCluster: (payload: SpendingClusterPayload) =>
    request<SpendingClusterResult>('/ai/spending-cluster', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  predictRiskProfile: (payload: RiskProfilePayload) =>
    request<RiskProfileResult>('/ai/risk-profile', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  chat: (payload: ChatPayload) =>
    request<ChatResult>('/ai/chat', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getDashboardInsight: (payload: DashboardInsightPayload) =>
    request<DashboardInsightResult>('/ai/dashboard-insight', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getEducationModules: () =>
    request<AiEducationModulesResponse>('/ai/education/modules'),

  getEducationContent: (moduleId: string, userId: string) =>
    request<AiEducationContentResponse>(
      `/ai/education/modules/${encodeURIComponent(moduleId)}/content`,
      {
        method: 'POST',
        body: JSON.stringify({ user_id: userId }),
      },
    ),

  getEducationQuiz: (moduleId: string, userId: string, forceRefresh = false) =>
    request<AiEducationQuizResponse>(
      `/ai/education/modules/${encodeURIComponent(moduleId)}/quiz`,
      {
        method: 'POST',
        body: JSON.stringify({ user_id: userId, force_refresh: forceRefresh }),
      },
    ),

  getWeeklyInsight: (payload: WeeklyInsightPayload) =>
    request<WeeklyInsightResponse>('/ai/education/insight/weekly', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getRecommendation: (payload: RecommendationPayload) =>
    request<RecommendationResult>('/ai/recommendation', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
};

// ── Warnings ──────────────────────────────────────────────────
export const warningsApi = {
  getAll: (userId: string) =>
    request<Warning[]>(`/warnings?user_id=${userId}`),

  generate: (payload: GenerateWarningsPayload) =>
    request<Warning[]>('/warnings/generate', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  resolve: (userId: string, warningId: string) =>
    request<Warning>(`/warnings/${warningId}/resolve?user_id=${userId}`, {
      method: 'PATCH',
    }),
};

// ─────────────────────────────────────────────────────────────
// Type Definitions
// ─────────────────────────────────────────────────────────────

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  phone?: string;
  avatar_url?: string;
  level: number;
  xp: number;
  streak: number;
  label: string;
  unlocked_badges: string[];
  health_score: number;
  warning_triggered: boolean;
  risk_profile?: string;
  onboarding_completed: boolean;
  created_at: string;
  updated_at: string;
}

export interface Transaction {
  id: string;
  user_id: string;
  description: string;
  amount: number;
  type: 'pemasukan' | 'pengeluaran';
  category: string;
  tag?: 'needs' | 'wants' | 'save';
  created_at: string;
}

export interface TransactionListResponse {
  data: Transaction[];
  total: number;
  limit: number;
  offset: number;
}

export interface TransactionSummary {
  total_pemasukan: number;
  total_pengeluaran: number;
  sisa_saldo: number;
  savings_ratio: number;
  category_breakdown: Record<string, number>;
  total_transactions: number;
}

export interface CreateTransactionPayload {
  user_id: string;
  description: string;
  amount: number;
  type: 'pemasukan' | 'pengeluaran';
  category: string;
  tag?: 'needs' | 'wants' | 'save';
}

export interface OnboardingPayload {
  user_id: string;
  name: string;
  age: number;
  income: number;
  income_source: string;
  top_expenses: string[];
  monthly_expense: number;
  goals: string[];
  risk_profile?: string;

  // Model 3 Features
  tanggungan_keluarga?: number;
  city_tier_enc?: number;
  toleransi_rugi_enc?: number;
  save_habit?: number;
  punya_tabungan?: boolean;
  jumlah_tabungan_bulan?: number;
}

export interface OnboardingData extends OnboardingPayload {
  id: string;
  savings_ratio: number;
  completed_at: string;
}

export interface HealthScorePayload {
  user_id: string;
  monthly_income: number;
  monthly_expense: number;
  savings_ratio: number;
  risk_profile?: string;
  wants_ratio?: number;      // 0-100 (persentase)
  dti_ratio?: number;        // 0-1
  impulsive_ratio?: number;  // 0-1
  budget_adherence?: number; // 0-1
}

export interface HealthScoreResult {
  health_score: number;
  health_label: string;
  risk_level: string;
  triggered: boolean;
  warning_triggered: boolean;
  explanation: string[];
  component_scores: Record<string, { raw: number; score: number; label: string }>;
  message: string;
  segmen: string;
  is_mock: boolean;
}

export interface SpendingClusterPayload {
  user_id: string;
}

export interface SpendingClusterResult {
  cluster_label: string;
  dominant_category: string;
  insight: string;
  needs_ratio: number;
  wants_ratio: number;
  savings_ratio: number;
  trend: 'improving' | 'stable' | 'declining';
  is_mock: boolean;
}

export interface RiskProfilePayload {
  user_id?: string;
  saving_rate: number;
  dti_ratio: number;
  disposable_ratio: number;
  expense_ratio: number;
  ceamis_score: number;
  punya_tabungan: number;
  jumlah_tabungan_bulan: number;
  SAVEHABIT: number;
  SELFCONTROL_1: number;
  SCFHORIZON: number;
  FINGOALS: number;
  toleransi_rugi_enc: number;
  tujuan_keuangan_enc: number;
  tanggungan_keluarga: number;
  Age: number;
  city_tier_enc: number;
  occ_Professional: number;
  occ_Retired: number;
  occ_Self_Employed: number;
  occ_Student: number;
}

export interface RiskProfileResult {
  risk_profile: 'Konservatif' | 'Moderat' | 'Agresif';
  confidence: number;
  probabilities: {
    Konservatif: number;
    Moderat: number;
    Agresif: number;
  };
  description: string;
  suggestion: string;
  budget_allocation?: {
    needs: string;
    wants: string;
    savings_investment: string;
    primary_instruments: string;
  };
  is_mock: boolean;
}

export interface ChatMessagePayload {
  role: 'user' | 'assistant';
  content: string;
}

export interface ChatPayload {
  user_id: string;
  messages?: ChatMessagePayload[];
  message?: string;
  financial_context?: Record<string, any> | null;
  context?: Record<string, any> | null;
}

export interface ChatResult {
  reply: string;
  triggered?: string;
  suggestions?: string[];
  is_mock?: boolean;
}

export interface Warning {
  id: string;
  user_id: string;
  type: string;
  message: string;
  tip: string;
  severity: 'high' | 'medium' | 'low';
  is_resolved: boolean;
  resolved_at?: string;
  created_at: string;
}

export interface GenerateWarningsPayload {
  user_id: string;
  health_score: number;
  transactions: Array<{
    tag?: string;
    created_at?: string;
    amount?: number;
    type?: string;
    category?: string;
  }>;
  wants_ratio?: number;
  dti_ratio?: number;
}

export interface DashboardInsightPayload {
  user_id: string;
  health_score: number;
  health_label: string;
  saving_rate: number;      // 0-1
  wants_ratio: number;      // 0-1
  dti_ratio: number;        // 0-1
  budget_adherence: number; // 0-1
  persona: string;
  most_spent_category: string;
  risk_profile: string;
}

export interface DashboardInsightResult {
  status: string;
  user_id: string;
  ai_insight: string;
  is_mock: boolean;
}

export interface AiCurriculumModule {
  module_id: string;
  level: number;
  order: number;
  title: string;
  description: string;
  duration: string;
  xp_reward: number;
  topics: string[];
  quiz_count: number;
  pass_score: number;
  unlocks: string | null;
}

export interface AiCurriculumLevel {
  level: number;
  label: string;
  description: string;
  modules: AiCurriculumModule[];
}

export interface AiEducationModulesResponse {
  total_modules: number;
  levels: AiCurriculumLevel[];
}

export interface AiEducationSection {
  section_title: string;
  content: string;
  key_point: string;
}

export interface AiEducationContentResponse {
  module_id: string;
  title: string;
  level: number;
  level_label: string;
  duration: string;
  xp_reward: number;
  sections: AiEducationSection[];
  summary: string;
  action_items: string[];
  fun_fact: string;
  quiz_count: number;
  pass_score: number;
  is_mock: boolean;
}

export interface AiEducationQuizQuestion {
  question_id: number;
  question: string;
  options: string[];
  correct_idx: number;
  explanation: string;
}

export interface AiEducationQuizResponse {
  module_id: string;
  title: string;
  pass_score: number;
  xp_reward: number;
  questions: AiEducationQuizQuestion[];
  is_mock: boolean;
}

export interface WeeklyInsightPayload {
  user_id: string;
  financial_context?: Record<string, any> | null;
}

export interface WeeklyInsightResponse {
  user_id: string;
  weekly_insight: string;
  highlight: string;
  challenge: string;
  motivation: string;
  is_mock: boolean;
}

export interface RecommendationPayload {
  user_id: string;
  health_score: number;
  most_spent_category: string;
  wants_ratio: number;
  saving_rate: number;
  dti_ratio?: number;
  monthly_income?: number;
  active_goals?: string[];
}

export interface RecommendationItemResult {
  priority: number;
  action: string;
  reason: string;
  potential_saving: number;
}

export interface RecommendationResult {
  user_id: string;
  recommendations: RecommendationItemResult[];
  recovery_plan?: string | null;
  warning_message?: string | null;
  is_mock: boolean;
}

import { of } from 'rxjs';
import { AiService } from './ai.service';
import {
  computeMonthlyDti,
  isUnpaidLiability,
  mapIncomeSourceToSegmen,
} from './debt-dti.util';

describe('debt-dti.util', () => {
  it('maps onboarding income_source to segmen A/B/C', () => {
    expect(mapIncomeSourceToSegmen('uang_saku')).toBe('A');
    expect(mapIncomeSourceToSegmen('gaji')).toBe('B');
    expect(mapIncomeSourceToSegmen('freelance')).toBe('B');
    expect(mapIncomeSourceToSegmen('bisnis')).toBe('B');
    expect(mapIncomeSourceToSegmen('hybrid')).toBe('C');
    expect(mapIncomeSourceToSegmen(undefined)).toBe('C');
  });

  it('computes monthly DTI defensively for Indonesian and English debt labels and zero income', () => {
    const now = new Date('2026-12-24T00:00:00Z');
    const debts = [
      { type: 'utang', status: 'belum_lunas', amount: 1_200_000, dueDate: '2027-02-22T00:00:00Z' }, // 60 days -> 2 mo -> 600k
      { type: 'hutang', status: 'jatuh_tempo', amount: 900_000, dueDate: '2026-12-10T00:00:00Z' }, // overdue -> 3 mo -> 300k
      { type: 'payable', status: 'unpaid', amount: 300_000, dueDate: null }, // undated -> 3 mo -> 100k
      { type: 'piutang', status: 'belum_lunas', amount: 5_000_000, dueDate: null }, // ignored
      { type: 'utang', status: 'lunas', amount: 2_000_000, dueDate: null }, // ignored
      { type: 'payable', status: 'paid', amount: 2_000_000, dueDate: null }, // ignored
    ];

    expect(isUnpaidLiability(debts[0])).toBe(true);
    expect(isUnpaidLiability(debts[3])).toBe(false);
    expect(isUnpaidLiability(debts[4])).toBe(false);
    expect(computeMonthlyDti(debts, 4_000_000, now)).toBeCloseTo(0.25, 4);
    expect(computeMonthlyDti(debts, 0, now)).toBe(0);
    expect(computeMonthlyDti(debts, -500, now)).toBe(0);
    expect(computeMonthlyDti(debts, 500_000, now)).toBe(1);
  });
});

describe('AiService', () => {
  let httpService: { get: jest.Mock; post: jest.Mock };
  let configService: { get: jest.Mock };
  let updates: Array<{ table: string; payload: any; id: string }>;
  let supabaseMock: any;
  let service: AiService;

  beforeEach(() => {
    jest.useFakeTimers();
    updates = [];
    httpService = {
      get: jest.fn().mockReturnValue(of({ data: { total_modules: 12, levels: [] } })),
      post: jest.fn(),
    };
    configService = {
      get: jest.fn().mockReturnValue('http://ai-test:8000'),
    };

    supabaseMock = {
      from: jest.fn((table: string) => {
        if (table === 'onboarding_data') {
          return {
            select: () => ({
              eq: () => ({
                single: async () => ({
                  data: {
                    income: 4_000_000,
                    monthly_expense: 2_500_000,
                    savings_ratio: 37.5,
                    income_source: 'gaji',
                  },
                }),
              }),
            }),
          };
        }
        if (table === 'FinancialDebt') {
          return {
            select: () => ({
              eq: async () => ({
                data: [
                  { amount: 900_000, type: 'utang', status: 'belum_lunas', dueDate: null },
                ],
              }),
            }),
          };
        }
        if (table === 'user_profiles') {
          return {
            update: (payload: any) => ({
              eq: async (_col: string, id: string) => {
                updates.push({ table, payload, id });
                return { data: null, error: null };
              },
            }),
          };
        }
        return {};
      }),
    };

    service = new AiService(httpService as any, configService as any, supabaseMock);
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
  });

  it('derives segmen from onboarding_data and computes real dti_ratio from FinancialDebt in getHealthScore', async () => {
    httpService.post.mockReturnValue(
      of({
        data: {
          health_score: 78.5,
          health_label: 'Sehat',
          explanation: ['OK'],
          message: 'Keuangan sehat!',
          component_scores: { dti_ratio: { raw: 0.075, score: 1, label: '7.5%' } },
          segmen: 'B',
          is_mock: false,
        },
      }),
    );

    const res = await service.getHealthScore({
      user_id: 'u1',
      monthly_income: 4_000_000,
      monthly_expense: 2_800_000,
      savings_ratio: 30,
      wants_ratio: 25,
      dti_ratio: 0,
    });

    expect(httpService.post).toHaveBeenCalledWith(
      'http://ai-test:8000/api/v1/predict/health-score',
      expect.objectContaining({
        segmen: 'B',
        dti_ratio: 0.075,
      }),
      expect.objectContaining({ timeout: 65_000 }),
    );
    expect(res.message).toBe('Keuangan sehat!');
    expect(res.is_mock).toBe(false);
    expect(updates.some((u) => u.table === 'user_profiles' && u.payload.health_score === 78.5)).toBe(true);
  });

  it('persists predicted cluster_label to user_profiles.label in getSpendingCluster', async () => {
    httpService.post.mockReturnValue(
      of({
        data: {
          status: 'success',
          data: {
            persona: 'Si Impulsif',
            description: 'Sering belanja impulsif.',
            user_needs_ratio: 0.5,
            user_wants_ratio: 0.4,
            user_saving_rate: 0.1,
          },
        },
      }),
    );

    const res = await service.getSpendingCluster({ user_id: 'u1' });
    expect(res.cluster_label).toBe('Si Impulsif');
    expect(res.is_mock).toBe(false);
    expect(updates.some((u) => u.table === 'user_profiles' && u.payload.label === 'Si Impulsif')).toBe(true);
  });

  it('proxies predictRiskProfile (excluding user_id) and persists user_profiles.risk_profile', async () => {
    httpService.post.mockReturnValue(
      of({
        data: {
          risk_profile: 'Agresif',
          confidence: 0.91,
          probabilities: { Konservatif: 0.03, Moderat: 0.06, Agresif: 0.91 },
          description: 'Goal oriented',
          suggestion: 'Optimalkan tabungan',
          budget_allocation: { needs: '40%', wants: '20%', savings_investment: '40%', primary_instruments: 'Saham' },
          is_mock: false,
        },
      }),
    );

    const res = await service.predictRiskProfile({
      user_id: 'u1',
      saving_rate: 0.3,
      dti_ratio: 0.0,
      disposable_ratio: 0.5,
      expense_ratio: 0.5,
      ceamis_score: 0.85,
      punya_tabungan: 1,
      jumlah_tabungan_bulan: 4,
      SAVEHABIT: 5,
      SELFCONTROL_1: 5,
      SCFHORIZON: 5,
      FINGOALS: 4,
      toleransi_rugi_enc: 2,
      tujuan_keuangan_enc: 1,
      tanggungan_keluarga: 0,
      Age: 23,
      city_tier_enc: 1,
      occ_Professional: 1,
      occ_Retired: 0,
      occ_Self_Employed: 0,
      occ_Student: 0,
    });

    const [url, sentBody] = httpService.post.mock.calls[0];
    expect(url).toBe('http://ai-test:8000/api/v1/predict/risk-profile');
    expect(sentBody).not.toHaveProperty('user_id');
    expect(res.risk_profile).toBe('Agresif');
    expect(updates.some((u) => u.table === 'user_profiles' && u.payload.risk_profile === 'Agresif')).toBe(true);
  });

  it('forwards full multi-turn chat messages and financial_context with 65s timeout plus legacy compatibility', async () => {
    httpService.post.mockReturnValue(
      of({ data: { reply: 'Halo Raka!', triggered: 'ok', is_mock: false } }),
    );

    const res = await service.chat({
      user_id: 'u1',
      messages: [
        { role: 'user', content: 'Halo' },
        { role: 'assistant', content: 'Hai!' },
        { role: 'user', content: 'Cek saving rate aku' },
      ],
      financial_context: { user_name: 'Raka', saving_rate: 0.2 },
    });

    expect(httpService.post).toHaveBeenCalledWith(
      'http://ai-test:8000/api/v1/chat',
      {
        user_id: 'u1',
        messages: [
          { role: 'user', content: 'Halo' },
          { role: 'assistant', content: 'Hai!' },
          { role: 'user', content: 'Cek saving rate aku' },
        ],
        financial_context: { user_name: 'Raka', saving_rate: 0.2 },
      },
      expect.objectContaining({ timeout: 65_000 }),
    );
    expect(res.reply).toBe('Halo Raka!');
    expect(res.triggered).toBe('ok');

    // Legacy single-message call
    await service.chat({ user_id: 'u1', message: 'Ringkas', context: { user_name: 'Raka' } });
    expect(httpService.post).toHaveBeenLastCalledWith(
      'http://ai-test:8000/api/v1/chat',
      {
        user_id: 'u1',
        messages: [{ role: 'user', content: 'Ringkas' }],
        financial_context: { user_name: 'Raka' },
      },
      expect.objectContaining({ timeout: 65_000 }),
    );
  });

  it('proxies education endpoints and recommendation endpoint to exact FastAPI paths', async () => {
    httpService.post.mockReturnValue(of({ data: { ok: true, is_mock: false } }));

    await service.getEducationModules();
    expect(httpService.get).toHaveBeenCalledWith(
      'http://ai-test:8000/api/v1/education/modules',
      expect.objectContaining({ timeout: 30_000 }),
    );

    await service.getEducationContent('M01', { user_id: 'u1' });
    expect(httpService.post).toHaveBeenCalledWith(
      'http://ai-test:8000/api/v1/education/modules/M01/content',
      { user_id: 'u1' },
      expect.objectContaining({ timeout: 65_000 }),
    );

    await service.getEducationQuiz('M01', { user_id: 'u1', force_refresh: true });
    expect(httpService.post).toHaveBeenCalledWith(
      'http://ai-test:8000/api/v1/education/modules/M01/quiz',
      { user_id: 'u1', force_refresh: true },
      expect.objectContaining({ timeout: 65_000 }),
    );

    await service.getWeeklyInsight({ user_id: 'u1', financial_context: { health_score: 70 } });
    expect(httpService.post).toHaveBeenCalledWith(
      'http://ai-test:8000/api/v1/education/insight/weekly',
      { user_id: 'u1', financial_context: { health_score: 70 } },
      expect.objectContaining({ timeout: 65_000 }),
    );

    await service.getRecommendation({
      user_id: 'u1',
      health_score: 35,
      most_spent_category: 'F&B',
      wants_ratio: 0.45,
      saving_rate: 0.05,
      dti_ratio: 0.35,
      monthly_income: 4_000_000,
      active_goals: ['Dana Darurat'],
    });
    expect(httpService.post).toHaveBeenCalledWith(
      'http://ai-test:8000/api/v1/predict/recommendation',
      expect.objectContaining({ user_id: 'u1', dti_ratio: 0.35, monthly_income: 4_000_000 }),
      expect.objectContaining({ timeout: 65_000 }),
    );
  });
});

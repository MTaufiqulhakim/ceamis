import { Inject, Injectable } from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { ConfigService } from '@nestjs/config';
import { SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE_CLIENT } from '../supabase/supabase.module';
import { firstValueFrom } from 'rxjs';
import {
  computeMonthlyDti,
  DebtRow,
  mapIncomeSourceToSegmen,
} from './debt-dti.util';

@Injectable()
export class AiService {
  private readonly aiServiceUrl: string;

  constructor(
    private readonly httpService: HttpService,
    private readonly configService: ConfigService,
    @Inject(SUPABASE_CLIENT) private readonly supabase: SupabaseClient,
  ) {
    this.aiServiceUrl =
      this.configService.get<string>('AI_SERVICE_URL') || 'http://localhost:8000';

    if (!process.env.JEST_WORKER_ID && process.env.NODE_ENV !== 'test') {
      // Warmup ping untuk membangunkan HuggingFace Space jika tidur
      setTimeout(() => {
        this.httpService.get(`${this.aiServiceUrl}/health`, { timeout: 90_000 })
          .subscribe({
            next: () => console.log('[AiService] ✅ AI Service is awake and ready!'),
            error: (e) =>
              console.warn(
                '[AiService] ⚠️  AI Service warmup ping failed (mungkin masih cold start):',
                e?.message,
              ),
          });
      }, 2000);
    }
  }

  /**
   * Proxy ke FastAPI — Financial Health Score (Model 1)
   */
  async getHealthScore(payload: {
    user_id: string;
    monthly_income: number;
    monthly_expense: number;
    savings_ratio: number;
    risk_profile?: string;
    wants_ratio?: number;      // 0-100 (persentase)
    dti_ratio?: number;        // 0-1
    impulsive_ratio?: number;  // 0-1
    budget_adherence?: number; // 0-1
  }) {
    let income = payload.monthly_income;
    let expense = payload.monthly_expense;
    let savings_ratio = payload.savings_ratio;
    let incomeSource: string | null = null;

    // Selalu muat onboarding_data untuk income_source (segmen) dan baseline income
    if (payload.user_id && payload.user_id !== 'guest') {
      try {
        const { data: obData } = await this.supabase
          .from('onboarding_data')
          .select('income, monthly_expense, savings_ratio, income_source')
          .eq('user_id', payload.user_id)
          .single();

        if (obData) {
          incomeSource = obData.income_source ?? null;
          if (income <= 0) {
            income = Number(obData.income) || 5000000;
            if (expense <= 0) {
              expense = Number(obData.monthly_expense) || 3500000;
              savings_ratio = Number(obData.savings_ratio) || 30;
            } else {
              savings_ratio = Math.max(0, ((income - expense) / income) * 100);
            }
          }
        }
      } catch (dbErr: any) {
        console.warn('[AiService] Failed to load onboarding_data baseline:', dbErr?.message);
      }
    }

    let computedDti = payload.dti_ratio ?? 0;
    if (computedDti <= 0 && payload.user_id && payload.user_id !== 'guest' && income > 0) {
      try {
        const { data: debts } = await this.supabase
          .from('FinancialDebt')
          .select('amount, type, status, dueDate')
          .eq('userId', payload.user_id);
        if (Array.isArray(debts) && debts.length > 0) {
          computedDti = computeMonthlyDti(debts as DebtRow[], income);
        }
      } catch (debtErr: any) {
        console.warn('[AiService] Failed to compute FinancialDebt DTI:', debtErr?.message);
      }
    }

    const saving_rate = Math.min(Math.max(savings_ratio / 100, 0), 1);
    const wants_ratio = Math.min(Math.max((payload.wants_ratio ?? 30) / 100, 0), 1);
    const dti_ratio = Math.min(Math.max(computedDti, 0), 1);
    const segmen = mapIncomeSourceToSegmen(incomeSource);

    const fastapiPayload = {
      segmen,
      saving_rate,
      wants_ratio,
      dti_ratio,
      impulsive_ratio: Math.min(Math.max(payload.impulsive_ratio ?? 0.08, 0), 1),
      budget_adherence: Math.min(Math.max(payload.budget_adherence ?? 0.75, 0), 1),
    };

    try {
      const { data } = await firstValueFrom(
        this.httpService.post(
          `${this.aiServiceUrl}/api/v1/predict/health-score`,
          fastapiPayload,
          { timeout: 65_000 },
        ),
      );

      const warning_triggered = data.health_score < 40;

      const result = {
        health_score: data.health_score,
        health_label: data.health_label,
        risk_level: this.scoreToRiskLevel(data.health_score),
        triggered: warning_triggered,
        warning_triggered,
        explanation: data.explanation ?? [],
        component_scores: data.component_scores ?? {},
        message: data.message ?? '',
        segmen: data.segmen ?? segmen,
        is_mock: false,
      };

      if (payload.user_id && payload.user_id !== 'guest') {
        await this.supabase
          .from('user_profiles')
          .update({
            health_score: data.health_score,
            warning_triggered,
            updated_at: new Date().toISOString(),
          })
          .eq('id', payload.user_id);
      }

      return result;
    } catch (err: any) {
      console.warn('[AiService] Health Score API unavailable, using fallback:', err?.message);
      const fallbackScore = this.computeFallbackHealthScore(saving_rate);
      const fallbackTriggered = fallbackScore < 40;

      if (payload.user_id && payload.user_id !== 'guest') {
        try {
          await this.supabase
            .from('user_profiles')
            .update({
              health_score: fallbackScore,
              warning_triggered: fallbackTriggered,
              updated_at: new Date().toISOString(),
            })
            .eq('id', payload.user_id);
        } catch (dbErr: any) {
          console.warn('[AiService] Failed to cache fallback health score:', dbErr?.message || dbErr);
        }
      }

      return {
        health_score: fallbackScore,
        health_label: this.scoreToLabel(fallbackScore),
        risk_level: this.scoreToRiskLevel(fallbackScore),
        triggered: fallbackTriggered,
        warning_triggered: fallbackTriggered,
        explanation: [],
        component_scores: {
          dti_ratio: { raw: dti_ratio, score: dti_ratio < 0.3 ? 0.75 : 0.25, label: `${(dti_ratio * 100).toFixed(1)}%` },
        },
        message: 'Skor dihitung dengan estimasi karena AI service tidak tersedia.',
        segmen,
        is_mock: true,
      };
    }
  }

  /**
   * Proxy ke FastAPI — Spending Pattern Cluster (Model 2)
   */
  async getSpendingCluster(payload: { user_id: string }) {
    try {
      const { data } = await firstValueFrom(
        this.httpService.post(
          `${this.aiServiceUrl}/api/v1/analyze`,
          { user_id: payload.user_id },
          { timeout: 65_000 },
        ),
      );

      const rData = data.data;
      const persona = rData?.persona || 'Si Hemat';

      const userNeeds =
        rData?.user_needs_ratio !== undefined
          ? Math.round(rData.user_needs_ratio * 100)
          : undefined;
      const userWants =
        rData?.user_wants_ratio !== undefined
          ? Math.round(rData.user_wants_ratio * 100)
          : undefined;
      const userSavings =
        rData?.user_saving_rate !== undefined
          ? Math.round(rData.user_saving_rate * 100)
          : undefined;

      // Persist persona ke user_profiles.label agar CAMI & Dashboard Insight sinkron
      if (payload.user_id && payload.user_id !== 'guest' && rData?.persona) {
        try {
          await this.supabase
            .from('user_profiles')
            .update({
              label: persona,
              updated_at: new Date().toISOString(),
            })
            .eq('id', payload.user_id);
        } catch (dbErr: any) {
          console.warn('[AiService] Failed to persist cluster persona:', dbErr?.message);
        }
      }

      return {
        cluster_label: persona,
        dominant_category: 'Lainnya',
        insight:
          rData?.description ||
          'Pengeluaran kamu terdistribusi cukup merata. Pola keuangan kamu terkontrol — pertahankan!',
        needs_ratio:
          userNeeds !== undefined
            ? userNeeds
            : rData?.metrics_summary?.wants_ratio !== undefined
              ? 100 -
                Math.round(rData.metrics_summary.wants_ratio * 100) -
                Math.round(rData.metrics_summary.saving_rate * 100)
              : 60,
        wants_ratio:
          userWants !== undefined
            ? userWants
            : rData?.metrics_summary?.wants_ratio !== undefined
              ? Math.round(rData.metrics_summary.wants_ratio * 100)
              : 30,
        savings_ratio:
          userSavings !== undefined
            ? userSavings
            : rData?.metrics_summary?.saving_rate !== undefined
              ? Math.round(rData.metrics_summary.saving_rate * 100)
              : 10,
        trend: 'stable',
        is_mock: false,
      };
    } catch (err: any) {
      console.warn('[AiService] Spending Cluster API unavailable, using fallback:', err?.message);
      return {
        cluster_label: 'Si Hemat',
        dominant_category: 'Makan & Minum',
        insight: 'Analisis AI tidak tersedia. Pertahankan pola keuangan yang baik!',
        needs_ratio: 60,
        wants_ratio: 30,
        savings_ratio: 10,
        trend: 'stable',
        is_mock: true,
      };
    }
  }

  /**
   * Proxy ke FastAPI — Risk Profile Classifier (Model 3, Pure-NumPy Runtime)
   */
  async predictRiskProfile(payload: {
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
  }) {
    const { user_id, ...features } = payload;

    try {
      const { data } = await firstValueFrom(
        this.httpService.post(
          `${this.aiServiceUrl}/api/v1/predict/risk-profile`,
          features,
          { timeout: 65_000 },
        ),
      );

      if (user_id && user_id !== 'guest' && data?.risk_profile) {
        try {
          await this.supabase
            .from('user_profiles')
            .update({
              risk_profile: data.risk_profile,
              updated_at: new Date().toISOString(),
            })
            .eq('id', user_id);
        } catch (dbErr: any) {
          console.warn('[AiService] Failed to persist risk_profile:', dbErr?.message);
        }
      }

      return {
        ...data,
        is_mock: data?.is_mock ?? false,
      };
    } catch (err: any) {
      console.warn('[AiService] Risk Profile API unavailable, using fallback:', err?.message);
      const psychScore =
        (features.SELFCONTROL_1 || 3) +
        (features.SCFHORIZON || 3) +
        (features.FINGOALS || 3);
      const profile =
        psychScore < 7 ? 'Konservatif' : psychScore < 12 ? 'Moderat' : 'Agresif';

      return {
        risk_profile: profile,
        confidence: 0.72,
        probabilities: {
          Konservatif: profile === 'Konservatif' ? 0.72 : 0.14,
          Moderat: profile === 'Moderat' ? 0.72 : 0.14,
          Agresif: profile === 'Agresif' ? 0.72 : 0.14,
        },
        description:
          'Estimasi profil risiko berdasarkan kebiasaan menabung dan preferensimu karena AI service sedang tidak tersedia.',
        suggestion:
          'Prioritaskan dana darurat dan evaluasi rasio kebutuhan terhadap keinginan secara rutin.',
        budget_allocation: {
          needs: '50%',
          wants: '30%',
          savings_investment: '20%',
          primary_instruments: 'Dana Darurat, Deposito, Reksadana Pasar Uang',
        },
        is_mock: true,
      };
    }
  }

  /**
   * Proxy ke FastAPI — LLM XAI Dashboard Insight
   */
  async getDashboardInsight(payload: {
    user_id: string;
    health_score: number;
    health_label: string;
    saving_rate: number;
    wants_ratio: number;
    dti_ratio: number;
    budget_adherence: number;
    persona: string;
    most_spent_category: string;
    risk_profile: string;
  }) {
    try {
      const { data } = await firstValueFrom(
        this.httpService.post(
          `${this.aiServiceUrl}/api/v1/dashboard/insight`,
          payload,
          { timeout: 65_000 },
        ),
      );
      return {
        status: data.status,
        user_id: data.user_id,
        ai_insight: data.ai_insight,
        is_mock: false,
      };
    } catch (err: any) {
      console.warn('[AiService] Dashboard Insight API unavailable:', err?.message);
      return {
        status: 'fallback',
        user_id: payload.user_id,
        ai_insight: `Health score kamu ${payload.health_label} (${payload.health_score.toFixed(0)}/100). Pola pengeluaran kamu sebagai ${payload.persona} — pantau terus dan tingkatkan saving rate-mu!`,
        is_mock: true,
      };
    }
  }

  /**
   * Proxy ke FastAPI — Chatbot CAMI (Multi-turn + Legacy single-turn compatible)
   */
  async chat(payload: {
    user_id: string;
    messages?: Array<{ role: string; content: string }>;
    message?: string;
    financial_context?: Record<string, any> | null;
    context?: Record<string, any> | null;
  }) {
    const messages =
      Array.isArray(payload.messages) && payload.messages.length > 0
        ? payload.messages
        : payload.message
          ? [{ role: 'user', content: payload.message }]
          : [];
    const financial_context = payload.financial_context ?? payload.context ?? null;

    try {
      const { data } = await firstValueFrom(
        this.httpService.post(
          `${this.aiServiceUrl}/api/v1/chat`,
          {
            user_id: payload.user_id,
            messages,
            financial_context,
          },
          { timeout: 65_000 },
        ),
      );
      return {
        reply: data.reply,
        triggered: data.triggered ?? 'ok',
        suggestions: [],
        is_mock: data.is_mock ?? false,
      };
    } catch (err: any) {
      console.warn('[AiService] Chatbot API unavailable:', err?.message);
      return {
        reply: 'Maaf, CAMI lagi istirahat sebentar. Coba lagi nanti ya! 🙏',
        triggered: 'error',
        suggestions: ['Cek riwayat transaksi', 'Lihat laporan bulanan', 'Update profil risiko'],
        is_mock: true,
      };
    }
  }

  /**
   * Proxy ke FastAPI — Adaptive Education Modules List
   */
  async getEducationModules() {
    const { data } = await firstValueFrom(
      this.httpService.get(`${this.aiServiceUrl}/api/v1/education/modules`, {
        timeout: 30_000,
      }),
    );
    return data;
  }

  /**
   * Proxy ke FastAPI — Adaptive Education Module Content
   */
  async getEducationContent(moduleId: string, payload: { user_id: string }) {
    const { data } = await firstValueFrom(
      this.httpService.post(
        `${this.aiServiceUrl}/api/v1/education/modules/${encodeURIComponent(moduleId)}/content`,
        { user_id: payload.user_id || 'guest' },
        { timeout: 65_000 },
      ),
    );
    return data;
  }

  /**
   * Proxy ke FastAPI — Adaptive Education Module Quiz
   */
  async getEducationQuiz(
    moduleId: string,
    payload: { user_id: string; force_refresh?: boolean },
  ) {
    const { data } = await firstValueFrom(
      this.httpService.post(
        `${this.aiServiceUrl}/api/v1/education/modules/${encodeURIComponent(moduleId)}/quiz`,
        {
          user_id: payload.user_id || 'guest',
          force_refresh: Boolean(payload.force_refresh),
        },
        { timeout: 65_000 },
      ),
    );
    return data;
  }

  /**
   * Proxy ke FastAPI — Adaptive Education Weekly Insight
   */
  async getWeeklyInsight(payload: {
    user_id: string;
    financial_context?: Record<string, any> | null;
  }) {
    const { data } = await firstValueFrom(
      this.httpService.post(
        `${this.aiServiceUrl}/api/v1/education/insight/weekly`,
        {
          user_id: payload.user_id || 'guest',
          financial_context: payload.financial_context ?? null,
        },
        { timeout: 65_000 },
      ),
    );
    return data;
  }

  /**
   * Proxy ke FastAPI — Personalized Recommendations & Recovery Plan
   */
  async getRecommendation(payload: {
    user_id: string;
    health_score: number;
    most_spent_category: string;
    wants_ratio: number;
    saving_rate: number;
    dti_ratio?: number;
    monthly_income?: number;
    active_goals?: string[];
  }) {
    try {
      const { data } = await firstValueFrom(
        this.httpService.post(
          `${this.aiServiceUrl}/api/v1/predict/recommendation`,
          {
            user_id: payload.user_id,
            health_score: payload.health_score,
            most_spent_category: payload.most_spent_category || 'Lainnya',
            wants_ratio: payload.wants_ratio,
            saving_rate: payload.saving_rate,
            dti_ratio: payload.dti_ratio ?? 0,
            monthly_income: payload.monthly_income ?? 0,
            active_goals: payload.active_goals ?? [],
          },
          { timeout: 65_000 },
        ),
      );
      return data;
    } catch (err: any) {
      console.warn('[AiService] Recommendation API unavailable:', err?.message);
      return {
        user_id: payload.user_id,
        recommendations: [
          {
            priority: 1,
            action: `Pantau pengeluaran di kategori ${payload.most_spent_category || 'terbesar'}`,
            reason: 'Layanan AI sedang tidak tersedia. Jaga rasio wants di bawah 30% dan sisihkan minimal 15% pemasukan.',
            potential_saving: 0,
          },
        ],
        recovery_plan:
          payload.health_score < 40
            ? '1. Hentikan pengeluaran wants sementara.\n2. Prioritaskan kebutuhan pokok dan kewajiban.\n3. Catat setiap transaksi harian di CEAMIS.'
            : null,
        warning_message:
          payload.health_score < 40
            ? `Health Score kamu ${payload.health_score.toFixed(0)}/100 (Kritis). Aktifkan mode hemat darurat!`
            : null,
        is_mock: true,
      };
    }
  }

  // ─── Helpers ──────────────────────────────────────────────────────────────

  private computeFallbackHealthScore(savingRate: number): number {
    return Math.min(90, Math.max(20, Math.round(savingRate * 200 + 40)));
  }

  private scoreToRiskLevel(score: number): string {
    if (score >= 65) return 'low';
    if (score >= 40) return 'medium';
    return 'high';
  }

  private scoreToLabel(score: number): string {
    if (score >= 85) return 'Excellent';
    if (score >= 70) return 'Sehat';
    if (score >= 55) return 'Cukup';
    if (score >= 40) return 'Waspada';
    return 'Kritis';
  }
}

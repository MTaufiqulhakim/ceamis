import { Controller, Get, Post, Body, Param } from '@nestjs/common';
import { AiService } from './ai.service';

@Controller('ai')
export class AiController {
  constructor(private readonly aiService: AiService) {}

  /** POST /api/v1/ai/health-score */
  @Post('health-score')
  getHealthScore(
    @Body()
    body: {
      user_id: string;
      monthly_income: number;
      monthly_expense: number;
      savings_ratio: number;
      risk_profile?: string;
      wants_ratio?: number;
      dti_ratio?: number;
      impulsive_ratio?: number;
      budget_adherence?: number;
    },
  ) {
    return this.aiService.getHealthScore(body);
  }

  /** POST /api/v1/ai/spending-cluster */
  @Post('spending-cluster')
  getSpendingCluster(
    @Body()
    body: {
      user_id: string;
    },
  ) {
    return this.aiService.getSpendingCluster(body);
  }

  /** POST /api/v1/ai/risk-profile */
  @Post('risk-profile')
  predictRiskProfile(
    @Body()
    body: {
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
    },
  ) {
    return this.aiService.predictRiskProfile(body);
  }

  /** POST /api/v1/ai/chat */
  @Post('chat')
  chat(
    @Body()
    body: {
      user_id: string;
      messages?: Array<{ role: string; content: string }>;
      message?: string;
      financial_context?: Record<string, any> | null;
      context?: Record<string, any> | null;
    },
  ) {
    return this.aiService.chat(body);
  }

  /** POST /api/v1/ai/dashboard-insight */
  @Post('dashboard-insight')
  getDashboardInsight(
    @Body()
    body: {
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
    },
  ) {
    return this.aiService.getDashboardInsight(body);
  }

  /** GET /api/v1/ai/education/modules */
  @Get('education/modules')
  getEducationModules() {
    return this.aiService.getEducationModules();
  }

  /** POST /api/v1/ai/education/modules/:moduleId/content */
  @Post('education/modules/:moduleId/content')
  getEducationContent(
    @Param('moduleId') moduleId: string,
    @Body() body: { user_id: string },
  ) {
    return this.aiService.getEducationContent(moduleId, body);
  }

  /** POST /api/v1/ai/education/modules/:moduleId/quiz */
  @Post('education/modules/:moduleId/quiz')
  getEducationQuiz(
    @Param('moduleId') moduleId: string,
    @Body() body: { user_id: string; force_refresh?: boolean },
  ) {
    return this.aiService.getEducationQuiz(moduleId, body);
  }

  /** POST /api/v1/ai/education/insight/weekly */
  @Post('education/insight/weekly')
  getWeeklyInsight(
    @Body() body: { user_id: string; financial_context?: Record<string, any> | null },
  ) {
    return this.aiService.getWeeklyInsight(body);
  }

  /** POST /api/v1/ai/recommendation */
  @Post('recommendation')
  getRecommendation(
    @Body()
    body: {
      user_id: string;
      health_score: number;
      most_spent_category: string;
      wants_ratio: number;
      saving_rate: number;
      dti_ratio?: number;
      monthly_income?: number;
      active_goals?: string[];
    },
  ) {
    return this.aiService.getRecommendation(body);
  }
}

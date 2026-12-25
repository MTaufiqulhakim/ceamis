import { Inject, Injectable } from '@nestjs/common';
import { SupabaseClient } from '@supabase/supabase-js';
import { SUPABASE_CLIENT } from '../supabase/supabase.module';

@Injectable()
export class WarningsService {
  private readonly inFlightGenerations = new Map<string, Promise<any[]>>();

  constructor(
    @Inject(SUPABASE_CLIENT) private readonly supabase: SupabaseClient,
  ) {}

  async getWarnings(userId: string) {
    const { data, error } = await this.supabase
      .from('warnings')
      .select('*')
      .eq('user_id', userId)
      .eq('is_resolved', false)
      .order('created_at', { ascending: false });

    if (error) throw new Error(`Failed to fetch warnings: ${error.message}`);
    return data || [];
  }

  async createWarning(payload: {
    user_id: string;
    type: string;
    message: string;
    tip: string;
    severity: 'high' | 'medium' | 'low';
  }) {
    const { data, error } = await this.supabase
      .from('warnings')
      .insert({
        ...payload,
        is_resolved: false,
        created_at: new Date().toISOString(),
      })
      .select()
      .single();

    if (error) throw new Error(`Failed to create warning: ${error.message}`);
    return data;
  }

  async resolveWarning(userId: string, warningId: string) {
    const { data, error } = await this.supabase
      .from('warnings')
      .update({ is_resolved: true, resolved_at: new Date().toISOString() })
      .eq('user_id', userId)
      .eq('id', warningId)
      .select()
      .single();

    if (error) throw new Error(`Failed to resolve warning: ${error.message}`);
    return data;
  }

  async generateWarnings(
    userId: string,
    healthScore: number,
    transactions: any[],
    wantsRatio?: number,
    dtiRatio?: number,
  ) {
    const run = async () =>
      this.generateWarningsInternal(userId, healthScore, transactions, wantsRatio, dtiRatio);

    const prev = this.inFlightGenerations.get(userId);
    const current = prev
      ? prev.catch(() => []).then(run)
      : run();

    const tracked = current.finally(() => {
      if (this.inFlightGenerations.get(userId) === tracked) {
        this.inFlightGenerations.delete(userId);
      }
    });
    this.inFlightGenerations.set(userId, tracked);
    return tracked;
  }

  private async generateWarningsInternal(
    userId: string,
    healthScore: number,
    transactions: any[],
    wantsRatio?: number,
    dtiRatio?: number,
  ) {
    const candidates: Array<{
      user_id: string;
      type: string;
      message: string;
      tip: string;
      severity: 'high' | 'medium' | 'low';
    }> = [];

    // Rule 1: Health Score kritis (< 40)
    if (healthScore < 40) {
      candidates.push({
        user_id: userId,
        type: 'health_score',
        message: `Health Score kamu hanya ${Math.round(healthScore)}/100 — kondisi keuangan kamu perlu perhatian serius!`,
        tip: 'Kurangi pengeluaran wants (hiburan, belanja online) setidaknya 30% bulan ini.',
        severity: 'high',
      });
    }

    // Rule 2: Spending impulsif (>= 3 transaksi wants dalam sehari)
    const today = new Date().toDateString();
    const todayWants = (transactions || []).filter(
      (t) =>
        t.tag === 'wants' &&
        new Date(t.created_at).toDateString() === today,
    );
    if (todayWants.length >= 3) {
      candidates.push({
        user_id: userId,
        type: 'impulsif',
        message: `Kamu sudah ${todayWants.length}x transaksi impulsif hari ini. Dompetmu butuh jeda!`,
        tip: 'Terapkan aturan tunggu 24 jam sebelum checkout lagi. Kalau masih perlu, baru beli.',
        severity: 'high',
      });
    }

    // Rule 3: Rasio wants bulanan tinggi (> 40%)
    if (typeof wantsRatio === 'number' && wantsRatio > 0.4) {
      candidates.push({
        user_id: userId,
        type: 'wants_high',
        message: `Pengeluaran wants kamu mencapai ${(wantsRatio * 100).toFixed(0)}% (batas sehat 30%).`,
        tip: 'Tentukan batas harian jajan/hiburan dan pindahkan sisanya ke pos tabungan.',
        severity: 'medium',
      });
    }

    // Rule 4: Rasio utang/cicilan tinggi (> 30%)
    if (typeof dtiRatio === 'number' && dtiRatio > 0.3) {
      candidates.push({
        user_id: userId,
        type: 'dti_high',
        message: `Rasio utang terhadap pemasukan (DTI) mencapai ${(dtiRatio * 100).toFixed(0)}% — di atas ambang aman 30%.`,
        tip: 'Hindari cicilan/paylater baru dan prioritaskan pelunasan utang terdekat.',
        severity: 'high',
      });
    }

    if (candidates.length === 0) {
      return [];
    }

    // Deduplikasi: cek warning aktif (belum resolved) dalam 24 jam terakhir
    const sinceIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const { data: recent, error: dedupError } = await this.supabase
      .from('warnings')
      .select('type')
      .eq('user_id', userId)
      .eq('is_resolved', false)
      .gte('created_at', sinceIso);

    if (dedupError) {
      throw new Error(`Failed to check existing warnings: ${dedupError.message}`);
    }

    const existingTypes = new Set<string>(
      Array.isArray(recent) ? recent.map((w: any) => String(w.type)) : [],
    );

    const created: any[] = [];
    for (const w of candidates) {
      if (existingTypes.has(w.type)) continue;
      const saved = await this.createWarning(w);
      created.push(saved);
      existingTypes.add(w.type);
    }

    return created;
  }
}

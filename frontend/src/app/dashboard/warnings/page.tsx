"use client";

import { useState, useEffect, useCallback } from "react";
import {
  AlertTriangle,
  Flame,
  ShieldAlert,
  Zap,
  HeartPulse,
  Shield,
  CheckCircle,
  Loader2,
  Sparkles,
  CheckCircle2,
  RefreshCw,
} from "lucide-react";
import Link from "next/link";
import { useUser } from "@/context/UserContext";
import { useTransactions } from "@/context/TransactionContext";
import { useGuest } from "@/context/GuestContext";
import { useLanguage } from "@/context/LanguageContext";
import { useToast } from "@/components/ui/Toast";
import GuestLockOverlay from "@/components/ui/GuestLockOverlay";
import { aiApi, onboardingApi, warningsApi, Warning, RecommendationResult } from "@/lib/api";
import { computeTransactionMetrics } from "@/lib/financialMetrics";
import { formatGoalLabel } from "@/lib/textFormat";
import { getDebts, getTargets } from "@/app/dashboard/planning/actions";

export default function WarningsPage() {
  const { userData } = useUser();
  const { transactions, isLoading: isLoadingTransactions } = useTransactions();
  const { isGuest } = useGuest();
  const { t } = useLanguage();
  const { showToast } = useToast();

  const [warnings, setWarnings] = useState<Warning[]>([]);
  const [recommendation, setRecommendation] = useState<RecommendationResult | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [resolvingId, setResolvingId] = useState<string | null>(null);

  const loadWarningsAndRecommendations = useCallback(async () => {
    if (!userData?.id || isGuest || isLoadingTransactions) return;
    setIsLoading(true);
    try {
      let debts: any[] = [];
      let activeGoals: string[] = [];
      try {
        const [fetchedDebts, fetchedTargets] = await Promise.all([
          getDebts(userData.id).catch(() => []),
          getTargets(userData.id).catch(() => []),
        ]);
        debts = Array.isArray(fetchedDebts) ? fetchedDebts : [];
        if (Array.isArray(fetchedTargets) && fetchedTargets.length > 0) {
          activeGoals = fetchedTargets.map((g: any) => formatGoalLabel(String(g.name))).filter(Boolean);
        } else {
          const ob = await onboardingApi.get(userData.id).catch(() => null);
          if (ob && Array.isArray(ob.goals)) {
            activeGoals = ob.goals.map((g: string) => formatGoalLabel(g)).filter(Boolean);
          }
        }
      } catch {
        debts = [];
      }

      const metrics = computeTransactionMetrics(transactions, debts);

      // 1. Trigger deduplicated rule engine on NestJS
      try {
        await warningsApi.generate({
          user_id: userData.id,
          health_score: userData.healthScore,
          transactions: transactions.map((tx) => ({
            tag: tx.tag,
            created_at: tx.created_at,
            amount: tx.amount,
            type: tx.type,
            category: tx.category,
          })),
          wants_ratio: metrics.wantsRatio,
          dti_ratio: metrics.dtiRatio,
        });
      } catch (genErr) {
        console.warn("[Warnings] generate failed:", genErr);
      }

      // 2. Fetch active unresolved warnings + live AI recommendations in parallel
      const [activeWarnings, recResult] = await Promise.all([
        warningsApi.getAll(userData.id).catch(() => [] as Warning[]),
        aiApi
          .getRecommendation({
            user_id: userData.id,
            health_score: userData.healthScore,
            most_spent_category: metrics.mostSpentCategory,
            wants_ratio: metrics.wantsRatio,
            saving_rate: metrics.savingRate,
            dti_ratio: metrics.dtiRatio,
            monthly_income: metrics.totalIncome,
            active_goals: activeGoals,
          })
          .catch(() => null),
      ]);

      setWarnings(Array.isArray(activeWarnings) ? activeWarnings : []);
      setRecommendation(recResult);
    } finally {
      setIsLoading(false);
    }
  }, [userData?.id, userData?.healthScore, isGuest, transactions, isLoadingTransactions]);

  useEffect(() => {
    loadWarningsAndRecommendations();
  }, [loadWarningsAndRecommendations]);

  const handleResolve = async (warningId: string) => {
    if (!userData?.id) return;
    setResolvingId(warningId);
    try {
      await warningsApi.resolve(userData.id, warningId);
      setWarnings((prev) => prev.filter((w) => w.id !== warningId));
      showToast("Peringatan ditandai selesai!", "success");
    } catch {
      showToast("Gagal menandai peringatan selesai. Coba lagi.", "error");
    } finally {
      setResolvingId(null);
    }
  };

  if (isGuest) {
    return (
      <GuestLockOverlay featureName="Warning System" variant="page">
        <div style={{ minHeight: "60vh" }} />
      </GuestLockOverlay>
    );
  }

  if (isLoading) {
    return (
      <div style={{ minHeight: "60vh", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "1rem" }}>
        <Loader2 size={40} className="animate-spin" color="var(--color-navy)" />
        <p style={{ fontWeight: 800, color: "var(--color-navy)", fontSize: "1.1rem" }}>
          Menganalisis peringatan & rekomendasi finansialmu...
        </p>
      </div>
    );
  }

  const formatRupiah = (num: number) => `Rp ${Math.round(num).toLocaleString("id-ID")}`;
  const formatRelativeTime = (iso?: string) => {
    if (!iso) return "Baru saja";
    const diffMin = Math.max(1, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
    if (diffMin < 60) return `${diffMin} menit lalu`;
    const diffHr = Math.round(diffMin / 60);
    if (diffHr < 24) return `${diffHr} jam lalu`;
    return `${Math.round(diffHr / 24)} hari lalu`;
  };

  const hasAlerts = userData.warningTriggered || warnings.length > 0;
  const clampedScore = Math.max(0, Math.min(100, userData.healthScore));
  const healthBarColor =
    clampedScore < 40 ? "var(--color-pink)" : clampedScore < 70 ? "var(--color-orange)" : "var(--color-lime)";
  const healthStatusLabel =
    clampedScore < 40 ? t("dashboard.warnings.critical") : clampedScore < 70 ? "WASPADA" : "SEHAT";

  // ── Safe View (when healthScore >= 40 and no active unresolved warnings) ───
  if (!hasAlerts) {
    return (
      <div style={{ maxWidth: "820px", margin: "0 auto", padding: "2rem 0 3rem" }}>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center", marginBottom: "2.5rem" }}>
          <div style={{
            width: "96px",
            height: "96px",
            background: "var(--color-lime)",
            borderRadius: "var(--radius-brutal)",
            border: "4px solid var(--color-navy)",
            boxShadow: "8px 8px 0px var(--color-navy)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            marginBottom: "1.75rem",
          }}>
            <CheckCircle size={48} color="var(--color-navy)" strokeWidth={2.5} />
          </div>

          <h1 style={{ fontFamily: "var(--font-heading)", fontSize: "2rem", fontWeight: 900, color: "var(--color-navy)", marginBottom: "0.75rem" }}>
            {t("dashboard.warnings.safeTitle")}
          </h1>

          <p style={{ fontSize: "1.08rem", color: "var(--color-text-muted)", maxWidth: "520px", lineHeight: 1.6, marginBottom: "1.5rem" }}>
            {t("dashboard.warnings.safeDesc1")} <strong>{t("dashboard.warnings.safeDesc2")}</strong>.{" "}
            {t("dashboard.warnings.safeDesc3")}{" "}
            <strong style={{ color: "var(--color-navy)" }}>{clampedScore.toFixed(0)}/100</strong>{" "}
            {t("dashboard.warnings.safeDesc4")}
          </p>

          <div style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap", justifyContent: "center" }}>
            <Link href="/dashboard" className="btn-brutal" style={{ background: "var(--color-navy)", color: "var(--color-white)", padding: "0.8rem 1.75rem", display: "inline-flex", alignItems: "center", gap: "0.5rem", textDecoration: "none" }}>
              {t("dashboard.warnings.backToDashboard")}
            </Link>
            <button onClick={loadWarningsAndRecommendations} className="btn-brutal" style={{ background: "var(--color-white)", color: "var(--color-navy)", padding: "0.8rem 1.25rem", display: "inline-flex", alignItems: "center", gap: "0.5rem" }}>
              <RefreshCw size={16} /> Cek Ulang AI
            </button>
          </div>
        </div>

        {/* Proactive AI Recommendations Card */}
        {recommendation && recommendation.recommendations.length > 0 && (
          <div className="card-brutal" style={{ background: "var(--color-white)", border: "3px solid var(--color-navy)", padding: "2rem", boxShadow: "6px 6px 0px var(--color-lime)" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "1.25rem", flexWrap: "wrap", gap: "0.5rem" }}>
              <h2 style={{ fontFamily: "var(--font-heading)", fontSize: "1.35rem", margin: 0, color: "var(--color-navy)", display: "flex", alignItems: "center", gap: "0.5rem" }}>
                <Sparkles size={20} color="var(--color-purple)" /> Rekomendasi Proaktif AI
              </h2>
              <span className="badge-brutal badge-brutal--lime" style={{ fontSize: "0.72rem" }}>
                {recommendation.is_mock ? "ESTIMASI" : "AI LIVE"}
              </span>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
              {recommendation.recommendations.map((rec) => (
                <div key={rec.priority} style={{ background: "var(--color-bg)", border: "2px solid var(--color-navy)", borderRadius: "var(--radius-brutal-sm)", padding: "1.1rem 1.25rem" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.75rem", marginBottom: "0.35rem", flexWrap: "wrap" }}>
                    <strong style={{ color: "var(--color-navy)", fontSize: "1rem" }}>#{rec.priority} {rec.action}</strong>
                    {rec.potential_saving > 0 && (
                      <span className="badge-brutal" style={{ background: "var(--color-lime)", color: "var(--color-navy)", border: "2px solid var(--color-navy)", fontSize: "0.75rem", boxShadow: "none" }}>
                        Potensi hemat {formatRupiah(rec.potential_saving)}/bln
                      </span>
                    )}
                  </div>
                  <p style={{ margin: 0, color: "var(--color-text-muted)", fontSize: "0.92rem", lineHeight: 1.5, fontWeight: 500 }}>{rec.reason}</p>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  }

  const highCount = warnings.filter((w) => w.severity === "high").length;
  const mediumCount = warnings.filter((w) => w.severity === "medium").length;
  const lowCount = warnings.filter((w) => w.severity === "low").length;

  const getSeverityStyle = (severity: string) => {
    switch (severity) {
      case "high":
        return { bg: "var(--color-pink)", icon: AlertTriangle };
      case "medium":
        return { bg: "var(--color-orange)", icon: Flame };
      case "low":
        return { bg: "var(--color-lime)", icon: ShieldAlert };
      default:
        return { bg: "var(--color-white)", icon: Zap };
    }
  };

  const getBadgeStyle = (severity: string) => {
    switch (severity) {
      case "high":
        return { text: t("dashboard.warnings.criticalBadge"), cls: "badge-brutal--pink" };
      case "medium":
        return { text: t("dashboard.warnings.mediumBadge"), cls: "badge-brutal--orange" };
      case "low":
        return { text: t("dashboard.warnings.lowBadge"), cls: "badge-brutal--lime" };
      default:
        return { text: "", cls: "" };
    }
  };

  return (
    <div style={{ paddingBottom: "3rem" }}>
      {/* Header Area */}
      <div style={{ marginBottom: "2.5rem", display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "1rem" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "1.25rem" }}>
          <div style={{
            width: "72px",
            height: "72px",
            background: "var(--color-pink)",
            borderRadius: "var(--radius-brutal-sm)",
            border: "3px solid var(--color-navy)",
            boxShadow: "4px 4px 0px var(--color-navy)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            flexShrink: 0,
          }}>
            <AlertTriangle size={40} color="var(--color-navy)" strokeWidth={2.5} />
          </div>
          <div>
            <h1 style={{ fontFamily: "var(--font-heading)", fontSize: "2.25rem", marginBottom: "0.25rem", color: "var(--color-navy)", fontWeight: 800 }}>
              {t("dashboard.warnings.title")}
            </h1>
            <p style={{ color: "var(--color-text-muted)", fontSize: "1.0625rem", margin: 0, fontWeight: 500 }}>
              {t("dashboard.warnings.desc")}
            </p>
          </div>
        </div>
        <button onClick={loadWarningsAndRecommendations} className="btn-brutal" style={{ background: "var(--color-white)", padding: "0.65rem 1.15rem", display: "inline-flex", alignItems: "center", gap: "0.45rem", fontWeight: 800 }}>
          <RefreshCw size={16} /> Segarkan Analisis
        </button>
      </div>

      {/* Top Row: 4 Live Stats Cards */}
      <div className="stagger-children" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "1.25rem", marginBottom: "2.5rem" }}>
        <div className="card-brutal" style={{ display: "flex", alignItems: "center", gap: "1rem", padding: "1.25rem", border: `3px solid ${healthBarColor}`, boxShadow: `4px 4px 0px ${healthBarColor}` }}>
          <div style={{ background: healthBarColor, width: "48px", height: "48px", display: "flex", alignItems: "center", justifyContent: "center", borderRadius: "var(--radius-brutal-sm)", border: "2px solid var(--color-navy)", boxShadow: "2px 2px 0px var(--color-navy)" }}>
            <HeartPulse size={24} color="var(--color-navy)" strokeWidth={2.5} className="animate-pulse" />
          </div>
          <div>
            <div style={{ fontFamily: "var(--font-heading)", fontWeight: 700, fontSize: "1.25rem", color: clampedScore < 40 ? "var(--color-danger)" : "var(--color-navy)" }}>
              {clampedScore.toFixed(0)}/100
            </div>
            <div style={{ fontSize: "0.8125rem", color: "var(--color-text-muted)" }}>{t("dashboard.warnings.healthScore")}</div>
          </div>
        </div>

        <div className="card-brutal" style={{ display: "flex", alignItems: "center", gap: "1rem", padding: "1.25rem" }}>
          <div style={{ background: "var(--color-orange)", width: "48px", height: "48px", display: "flex", alignItems: "center", justifyContent: "center", borderRadius: "var(--radius-brutal-sm)", border: "2px solid var(--color-navy)", boxShadow: "2px 2px 0px var(--color-navy)" }}>
            <AlertTriangle size={24} color="var(--color-navy)" strokeWidth={2.5} />
          </div>
          <div>
            <div style={{ fontFamily: "var(--font-heading)", fontWeight: 700, fontSize: "1.25rem" }}>{warnings.length} {t("dashboard.warnings.activeWarnings")}</div>
            <div style={{ fontSize: "0.8125rem", color: "var(--color-text-muted)" }}>{t("dashboard.warnings.totalWarnings")}</div>
          </div>
        </div>

        <div className="card-brutal" style={{ display: "flex", alignItems: "center", gap: "1rem", padding: "1.25rem" }}>
          <div style={{ background: "var(--color-lime)", width: "48px", height: "48px", display: "flex", alignItems: "center", justifyContent: "center", borderRadius: "var(--radius-brutal-sm)", border: "2px solid var(--color-navy)", boxShadow: "2px 2px 0px var(--color-navy)" }}>
            <Shield size={24} color="var(--color-navy)" strokeWidth={2.5} />
          </div>
          <div>
            <div style={{ fontFamily: "var(--font-heading)", fontWeight: 700, fontSize: "1.25rem" }}>
              {recommendation?.recommendations?.length || 0} {t("dashboard.warnings.solutions")}
            </div>
            <div style={{ fontSize: "0.8125rem", color: "var(--color-text-muted)" }}>{t("dashboard.warnings.tipsAvailable")}</div>
          </div>
        </div>

        <div className="card-brutal" style={{ display: "flex", alignItems: "center", gap: "1rem", padding: "1.25rem" }}>
          <div style={{ background: "var(--color-purple)", width: "48px", height: "48px", display: "flex", alignItems: "center", justifyContent: "center", borderRadius: "var(--radius-brutal-sm)", border: "2px solid var(--color-navy)", boxShadow: "2px 2px 0px var(--color-navy)" }}>
            <Zap size={24} color="var(--color-white)" strokeWidth={2.5} />
          </div>
          <div>
            <div style={{ fontFamily: "var(--font-heading)", fontWeight: 700, fontSize: "1.25rem" }}>LVL {userData.level}</div>
            <div style={{ fontSize: "0.8125rem", color: "var(--color-text-muted)" }}>{t("dashboard.warnings.accountStatus")}</div>
          </div>
        </div>
      </div>

      <div style={{ display: "flex", flexDirection: "row", flexWrap: "wrap", gap: "2rem" }}>
        {/* Main Content Area (Left) */}
        <div style={{ flex: "1 1 65%", minWidth: "300px", display: "flex", flexDirection: "column", gap: "2.25rem" }}>
          {/* Real Wallet Health Meter */}
          <div className="card-brutal" style={{ background: "var(--color-navy)", border: "4px solid var(--color-navy)", padding: "2.25rem", color: "var(--color-white)", boxShadow: `10px 10px 0px ${healthBarColor}`, position: "relative", overflow: "hidden" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "1.5rem", flexWrap: "wrap", gap: "1rem", position: "relative", zIndex: 2 }}>
              <div style={{ display: "flex", alignItems: "center", gap: "1rem" }}>
                <HeartPulse size={36} color={healthBarColor} className="animate-pulse" />
                <h3 style={{ fontFamily: "var(--font-heading)", fontSize: "1.85rem", margin: 0, fontWeight: 900, color: "var(--color-white)" }}>
                  {t("dashboard.warnings.walletHealth")}
                </h3>
              </div>
              <div style={{ background: healthBarColor, color: "var(--color-navy)", padding: "0.45rem 1.15rem", borderRadius: "100px", border: "3px solid var(--color-navy)", fontWeight: 900, fontSize: "1rem" }}>
                {healthStatusLabel} ({clampedScore.toFixed(0)}%)
              </div>
            </div>

            <div style={{ position: "relative", height: "42px", background: "rgba(255,255,255,0.12)", borderRadius: "100px", border: "3px solid var(--color-white)", overflow: "hidden", marginBottom: "1.25rem", zIndex: 2 }}>
              <div style={{ width: `${clampedScore}%`, height: "100%", background: healthBarColor, borderRight: clampedScore > 0 ? "3px solid var(--color-white)" : "none", transition: "width 0.5s ease" }} />
              <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", fontSize: "1rem", fontWeight: 900, letterSpacing: "1.5px", pointerEvents: "none", color: "var(--color-white)", textShadow: "0 1px 2px rgba(0,0,0,0.6)" }}>
                HEALTH SCORE: {clampedScore.toFixed(0)} / 100
              </div>
            </div>

            <p style={{ position: "relative", zIndex: 2, fontSize: "1.05rem", color: "rgba(255,255,255,0.92)", lineHeight: 1.6, margin: 0, fontWeight: 500 }}>
              {recommendation?.warning_message || t("dashboard.warnings.criticalMsg")}
            </p>
            <AlertTriangle size={200} style={{ position: "absolute", right: "-40px", bottom: "-40px", opacity: 0.08, color: "var(--color-white)", transform: "rotate(-15deg)", pointerEvents: "none" }} />
          </div>

          {/* AI Recovery Plan (if critical) */}
          {recommendation?.recovery_plan && (
            <div className="card-brutal" style={{ background: "#FFF7ED", border: "3.5px solid var(--color-navy)", padding: "1.75rem", boxShadow: "6px 6px 0px var(--color-orange)" }}>
              <h3 style={{ fontFamily: "var(--font-heading)", fontSize: "1.35rem", margin: "0 0 0.85rem 0", color: "var(--color-navy)", display: "flex", alignItems: "center", gap: "0.5rem" }}>
                <Sparkles size={20} color="var(--color-orange)" /> Rencana Pemulihan Darurat (AI Recovery Plan)
              </h3>
              <p style={{ margin: 0, whiteSpace: "pre-line", color: "var(--color-navy)", fontWeight: 600, lineHeight: 1.7, fontSize: "0.98rem" }}>
                {recommendation.recovery_plan}
              </p>
            </div>
          )}

          {/* Active Live Warnings from Supabase */}
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: "0.85rem", marginBottom: "1.25rem" }}>
              <Zap size={26} color="var(--color-orange)" fill="var(--color-orange)" />
              <h2 style={{ fontFamily: "var(--font-heading)", fontSize: "1.65rem", margin: 0, color: "var(--color-navy)", fontWeight: 900 }}>
                {t("dashboard.warnings.aiNotifications")}
              </h2>
            </div>

            {warnings.length === 0 ? (
              <div className="card-brutal" style={{ background: "var(--color-white)", border: "3px dashed var(--color-navy)", padding: "1.75rem", textAlign: "center" }}>
                <p style={{ margin: 0, fontWeight: 700, color: "var(--color-text-muted)" }}>
                  Semua peringatan aktif sudah ditandai selesai. Pantau terus rekomendasi di bawah agar skor kesehatanmu cepat naik!
                </p>
              </div>
            ) : (
              <div className="stagger-children" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: "1.5rem" }}>
                {warnings.map((w) => {
                  const style = getSeverityStyle(w.severity);
                  const badge = getBadgeStyle(w.severity);
                  return (
                    <div
                      key={w.id}
                      className="card-brutal"
                      style={{
                        background: "var(--color-white)",
                        border: "3.5px solid var(--color-navy)",
                        padding: 0,
                        display: "flex",
                        flexDirection: "column",
                        overflow: "hidden",
                        ["--card-shadow-color" as any]: style.bg,
                      }}
                    >
                      <div style={{ background: style.bg, padding: "0.9rem 1.25rem", borderBottom: "3px solid var(--color-navy)", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                        <span className={`badge-brutal ${badge.cls}`} style={{ display: "flex", alignItems: "center", gap: "0.4rem", fontSize: "0.75rem", padding: "0.25rem 0.6rem", border: "2px solid var(--color-navy)", background: "var(--color-white)", color: "var(--color-navy)" }}>
                          <style.icon size={14} strokeWidth={3} /> {badge.text}
                        </span>
                        <span style={{ fontSize: "0.75rem", color: "var(--color-navy)", fontWeight: 800 }}>
                          {formatRelativeTime(w.created_at)}
                        </span>
                      </div>

                      <div style={{ padding: "1.5rem", display: "flex", flexDirection: "column", flex: 1 }}>
                        <p style={{ fontFamily: "var(--font-heading)", fontWeight: 800, fontSize: "1.05rem", lineHeight: 1.45, marginBottom: "1.25rem", color: "var(--color-navy)", flex: 1 }}>
                          &quot;{w.message}&quot;
                        </p>

                        <div style={{ background: "var(--color-bg)", border: "2px solid var(--color-navy)", borderRadius: "var(--radius-brutal-sm)", padding: "1rem", fontSize: "0.875rem", lineHeight: 1.45, boxShadow: "2px 2px 0px var(--color-navy)", position: "relative", marginBottom: "1rem" }}>
                          <div style={{ position: "absolute", top: "-12px", left: "12px", background: "var(--color-lime)", border: "2px solid var(--color-navy)", borderRadius: "100px", padding: "0.15rem 0.5rem", fontSize: "0.65rem", fontWeight: 800, color: "var(--color-navy)", display: "flex", alignItems: "center", gap: "0.2rem" }}>
                            <Shield size={10} fill="var(--color-navy)" color="var(--color-lime)" /> {t("dashboard.warnings.aiSolution")}
                          </div>
                          <span style={{ color: "var(--color-navy)", fontWeight: 600 }}>{w.tip}</span>
                        </div>

                        <button
                          onClick={() => handleResolve(w.id)}
                          disabled={resolvingId === w.id}
                          className="btn-brutal"
                          style={{
                            width: "100%",
                            padding: "0.65rem 1rem",
                            background: "var(--color-lime)",
                            color: "var(--color-navy)",
                            fontSize: "0.85rem",
                            fontWeight: 800,
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            gap: "0.45rem",
                            opacity: resolvingId === w.id ? 0.6 : 1,
                          }}
                        >
                          <CheckCircle2 size={16} />
                          {resolvingId === w.id ? "Menyimpan..." : "Tandai Selesai"}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Prioritized AI Recommendations */}
          {recommendation && recommendation.recommendations.length > 0 && (
            <div>
              <h2 style={{ fontFamily: "var(--font-heading)", fontSize: "1.5rem", marginBottom: "1rem", color: "var(--color-navy)", fontWeight: 900, display: "flex", alignItems: "center", gap: "0.6rem" }}>
                <Sparkles size={22} color="var(--color-purple)" /> Rekomendasi Aksi Prioritas AI
              </h2>
              <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
                {recommendation.recommendations.map((rec) => (
                  <div key={rec.priority} className="card-brutal" style={{ background: "var(--color-white)", border: "3px solid var(--color-navy)", padding: "1.25rem 1.5rem" }}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.5rem", marginBottom: "0.4rem" }}>
                      <strong style={{ fontSize: "1.05rem", color: "var(--color-navy)" }}>
                        Prioritas #{rec.priority}: {rec.action}
                      </strong>
                      {rec.potential_saving > 0 && (
                        <span className="badge-brutal" style={{ background: "var(--color-lime)", color: "var(--color-navy)", border: "2px solid var(--color-navy)", fontSize: "0.75rem", boxShadow: "none" }}>
                          Hemat {formatRupiah(rec.potential_saving)}/bln
                        </span>
                      )}
                    </div>
                    <p style={{ margin: 0, color: "var(--color-text-muted)", fontSize: "0.95rem", lineHeight: 1.5, fontWeight: 500 }}>
                      {rec.reason}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Sidebar Summary (Right) */}
        <div style={{ flex: "1 1 25%", minWidth: "260px" }}>
          <div className="card-brutal" style={{ background: "var(--color-white)", border: "4px solid var(--color-navy)", padding: "2rem", boxShadow: "8px 8px 0px var(--color-navy)" }}>
            <h3 style={{ fontFamily: "var(--font-heading)", fontSize: "1.25rem", marginBottom: "1.75rem", fontWeight: 900, color: "var(--color-navy)" }}>
              {t("dashboard.warnings.statusSummary")}
            </h3>

            <div style={{ display: "flex", flexDirection: "column", gap: "1.75rem" }}>
              {[
                { label: t("dashboard.warnings.criticalWarning"), value: String(highCount), color: "var(--color-pink)" },
                { label: t("dashboard.warnings.mediumWarning"), value: String(mediumCount), color: "var(--color-orange)" },
                { label: t("dashboard.warnings.survivalTips"), value: String(lowCount), color: "var(--color-lime)" },
              ].map((stat, i) => (
                <div key={i} style={{ textAlign: "center" }}>
                  <div style={{ fontFamily: "var(--font-heading)", fontWeight: 900, fontSize: "3rem", color: stat.color, lineHeight: 1 }}>
                    {stat.value}
                  </div>
                  <div style={{ fontSize: "0.875rem", color: "var(--color-navy)", fontWeight: 800, marginTop: "0.25rem", textTransform: "uppercase" }}>
                    {stat.label}
                  </div>
                </div>
              ))}
            </div>

            <div style={{ marginTop: "2.5rem", padding: "1.5rem", background: "var(--color-pink)", border: "3px solid var(--color-navy)", borderRadius: "var(--radius-brutal)", boxShadow: "4px 4px 0px var(--color-navy)", color: "var(--color-navy)" }}>
              <div style={{ fontWeight: 900, fontSize: "0.875rem", marginBottom: "0.5rem" }}>{t("dashboard.warnings.roastMode")}</div>
              <p style={{ margin: 0, fontSize: "0.875rem", fontWeight: 700, lineHeight: 1.45 }}>
                {recommendation?.warning_message || t("dashboard.warnings.roastMsg")}
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

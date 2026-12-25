"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import {
  BookOpen,
  Award,
  PlayCircle,
  Clock,
  Loader2,
  Sparkles,
  Flame,
  Lightbulb,
  CheckCircle2,
  Star,
} from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useUser } from "@/context/UserContext";
import { useTransactions } from "@/context/TransactionContext";
import { useLanguage } from "@/context/LanguageContext";
import { aiApi, WeeklyInsightResponse } from "@/lib/api";
import { computeTransactionMetrics } from "@/lib/financialMetrics";
import { getModules, getQuizzes } from "@/app/admin/education/actions";

interface DisplayModule {
  id: string;
  title: string;
  desc: string;
  level: string;
  levelNum: number;
  duration: string;
  xpReward: number;
  passScore: number;
  quizCount: number;
  color: string;
  progress: number;
  quizCompleted: boolean;
  quizPassed: boolean;
  source: "ai" | "prisma";
}

const LEVEL_COLORS: Record<number, string> = {
  1: "lime",
  2: "orange",
  3: "purple",
};

export default function EducationPage() {
  const { userData, unlockBadge } = useUser();
  const { transactions } = useTransactions();
  const searchParams = useSearchParams();
  const searchQuery = searchParams.get("search") || "";
  const [modules, setModules] = useState<DisplayModule[]>([]);
  const [activeTab, setActiveTab] = useState<"modules" | "quizzes">("modules");
  const [levelFilter, setLevelFilter] = useState<"all" | "Beginner" | "Intermediate" | "Advanced">("all");
  const [isLoading, setIsLoading] = useState(true);
  const [dataSource, setDataSource] = useState<"ai" | "prisma">("ai");
  const [weeklyInsight, setWeeklyInsight] = useState<WeeklyInsightResponse | null>(null);
  const [loadingWeekly, setLoadingWeekly] = useState(false);
  const { t } = useLanguage();

  const [showTipsBubble, setShowTipsBubble] = useState(true);
  const [isClosingBubble, setIsClosingBubble] = useState(false);

  useEffect(() => {
    window.dispatchEvent(new CustomEvent("cami-close-chat"));
  }, []);

  useEffect(() => {
    if (!showTipsBubble || isClosingBubble) return;
    const timer = setTimeout(() => {
      const closeBubble = () => {
        setIsClosingBubble(true);
        setTimeout(() => setShowTipsBubble(false), 300);
      };
      window.addEventListener("click", closeBubble);
      return () => window.removeEventListener("click", closeBubble);
    }, 100);
    return () => clearTimeout(timer);
  }, [showTipsBubble, isClosingBubble]);

  useEffect(() => {
    window.dispatchEvent(new CustomEvent("cami-force-open", { detail: showTipsBubble && !isClosingBubble }));
    return () => {
      window.dispatchEvent(new CustomEvent("cami-force-open", { detail: false }));
    };
  }, [showTipsBubble, isClosingBubble]);

  // ── Load 12 AI Curriculum Modules (fallback to Prisma if API unreachable) ──
  useEffect(() => {
    const fetchData = async () => {
      try {
        const aiRes = await aiApi.getEducationModules();
        const flattened: DisplayModule[] = [];
        for (const lvl of aiRes.levels || []) {
          for (const mod of lvl.modules || []) {
            const id = mod.module_id;
            const savedProg = localStorage.getItem(`ceamis_module_${id}_progress`);
            const quizCompleted = localStorage.getItem(`ceamis_quiz_${id}_completed`) === "true";
            const quizPassed = localStorage.getItem(`ceamis_quiz_${id}_passed`) === "true";
            flattened.push({
              id,
              title: mod.title,
              desc: mod.description,
              level: lvl.label,
              levelNum: lvl.level,
              duration: mod.duration,
              xpReward: mod.xp_reward,
              passScore: mod.pass_score,
              quizCount: mod.quiz_count,
              color: LEVEL_COLORS[lvl.level] || "lime",
              progress: savedProg ? parseInt(savedProg, 10) : 0,
              quizCompleted,
              quizPassed,
              source: "ai",
            });
          }
        }
        if (flattened.length > 0) {
          setModules(flattened);
          setDataSource("ai");
          return;
        }
        throw new Error("Empty AI curriculum");
      } catch (aiErr) {
        console.warn("[Education] AI curriculum unavailable, falling back to Prisma DB:", aiErr);
        try {
          const [fetchedModules, fetchedQuizzes] = await Promise.all([getModules(), getQuizzes()]);
          const activeQuizModuleIds = new Set(
            (fetchedQuizzes || []).filter((q: any) => q.status === "active").map((q: any) => String(q.moduleId)),
          );
          const baseModules = (fetchedModules || []).filter((m: any) => m.status === "published");
          const mapped: DisplayModule[] = baseModules.map((mod: any) => {
            const id = String(mod.id);
            const saved = localStorage.getItem(`ceamis_module_${id}_progress`);
            const quizCompleted = localStorage.getItem(`ceamis_quiz_${id}_completed`) === "true";
            const quizPassed = localStorage.getItem(`ceamis_quiz_${id}_passed`) === "true" || quizCompleted;
            const levelLabel = mod.category || mod.level || "Beginner";
            return {
              id,
              title: mod.title,
              desc: mod.desc || "",
              level: levelLabel,
              levelNum: levelLabel === "Advanced" ? 3 : levelLabel === "Intermediate" ? 2 : 1,
              duration: mod.duration || "5 menit",
              xpReward: mod.points || 150,
              passScore: 70,
              quizCount: activeQuizModuleIds.has(id) ? 5 : 0,
              color: mod.color || ["lime", "purple", "orange"][Number(mod.id) % 3],
              progress: saved ? parseInt(saved, 10) : 0,
              quizCompleted,
              quizPassed,
              source: "prisma",
            };
          });
          setModules(mapped);
          setDataSource("prisma");
        } catch (prismaErr) {
          console.error("Failed to load fallback education data:", prismaErr);
        }
      } finally {
        setIsLoading(false);
      }
    };
    fetchData();
  }, []);

  // ── Load AI Weekly Insight Banner ──────────────────────────────────────────
  useEffect(() => {
    const fetchWeekly = async () => {
      setLoadingWeekly(true);
      try {
        const metrics = computeTransactionMetrics(transactions);
        const res = await aiApi.getWeeklyInsight({
          user_id: userData.id || "guest",
          financial_context: {
            health_score: userData.healthScore,
            cluster_label: userData.label,
            saving_rate: metrics.savingRate,
            wants_ratio: metrics.wantsRatio,
          },
        });
        if (res?.weekly_insight) {
          setWeeklyInsight(res);
        }
      } catch (err) {
        console.warn("[Education] Weekly insight unavailable:", err);
      } finally {
        setLoadingWeekly(false);
      }
    };
    fetchWeekly();
  }, [userData.id, userData.healthScore, userData.label, transactions.length]);

  const totalModulesCompleted = modules.filter((m) => m.progress === 100).length;
  const totalQuizzesPassed = modules.filter((m) => m.quizPassed).length;
  const totalCompleted = totalModulesCompleted + totalQuizzesPassed;
  const totalItems = modules.length * 2;
  const modulesProgressSum = modules.reduce((acc, m) => acc + m.progress, 0);
  const quizzesProgressSum = totalQuizzesPassed * 100;
  const overallProgress =
    totalItems > 0 ? Math.round(((modulesProgressSum + quizzesProgressSum) / (totalItems * 100)) * 100) : 0;

  // Soft progression indicator: first module whose quiz has not yet passed
  const recommendedNextId = modules.find((m) => !m.quizPassed)?.id ?? null;

  useEffect(() => {
    if (totalCompleted >= 3) {
      unlockBadge("bookworm");
    }
  }, [totalCompleted, unlockBadge]);

  const getLevelBadge = (level: string) => {
    switch (level) {
      case "Beginner":
      case "Dasar":
        return "badge-brutal--lime";
      case "Intermediate":
      case "Menengah":
        return "badge-brutal--orange";
      case "Advanced":
      case "Mahir":
        return "badge-brutal--purple";
      default:
        return "";
    }
  };

  const translateLevel = (level: string) => {
    switch (level) {
      case "Beginner":
      case "Dasar":
        return t("dashboard.education.levelBeginner") || level;
      case "Intermediate":
      case "Menengah":
        return t("dashboard.education.levelIntermediate") || level;
      case "Advanced":
      case "Mahir":
        return t("dashboard.education.levelAdvanced") || level;
      default:
        return level;
    }
  };

  const filteredModules = modules.filter((mod) => {
    if (levelFilter !== "all" && mod.level !== levelFilter) return false;
    if (!searchQuery) return true;
    const q = searchQuery.toLowerCase();
    return (
      mod.title.toLowerCase().includes(q) ||
      mod.desc.toLowerCase().includes(q) ||
      mod.id.toLowerCase().includes(q)
    );
  });

  const quizModules = filteredModules.filter((m) => m.source === "ai" || m.quizCount > 0);

  return (
    <div style={{ paddingBottom: "2rem" }}>
      {/* Header Area */}
      <div style={{ marginBottom: "2.25rem", display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "1rem" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "1.25rem" }}>
          <div style={{
            width: "72px",
            height: "72px",
            background: "var(--color-orange)",
            borderRadius: "var(--radius-brutal-sm)",
            border: "3px solid var(--color-navy)",
            boxShadow: "4px 4px 0px var(--color-navy)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            flexShrink: 0,
          }}>
            <BookOpen size={40} color="var(--color-navy)" strokeWidth={2.5} />
          </div>
          <div>
            <h1 style={{ fontFamily: "var(--font-heading)", fontSize: "2.25rem", marginBottom: "0.25rem", color: "var(--color-navy)", fontWeight: 800 }}>
              {t("dashboard.education.title")}
            </h1>
            <p style={{ color: "var(--color-text-muted)", fontSize: "1.0625rem", margin: 0, fontWeight: 500 }}>
              {t("dashboard.education.desc")}
            </p>
          </div>
        </div>
        {dataSource === "ai" && (
          <span className="badge-brutal" style={{ background: "var(--color-purple)", color: "var(--color-white)", border: "2.5px solid var(--color-navy)", fontSize: "0.8rem", padding: "0.4rem 0.9rem", display: "inline-flex", alignItems: "center", gap: "0.4rem" }}>
            <Sparkles size={14} /> Kurikulum Adaptif AI • {modules.length} Modul
          </span>
        )}
      </div>

      {/* AI Weekly Insight Banner */}
      {(loadingWeekly || weeklyInsight) && (
        <div
          className="card-brutal animate-bounce-in"
          style={{
            marginBottom: "2.25rem",
            background: "var(--color-navy)",
            color: "var(--color-white)",
            border: "3px solid var(--color-navy)",
            boxShadow: "6px 6px 0px var(--color-lime)",
            padding: "1.75rem 2rem",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "0.75rem", marginBottom: "1rem" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "0.6rem" }}>
              <div style={{ width: "36px", height: "36px", borderRadius: "8px", background: "var(--color-lime)", border: "2px solid var(--color-white)", display: "flex", alignItems: "center", justifyContent: "center" }}>
                <Sparkles size={18} color="var(--color-navy)" strokeWidth={2.5} />
              </div>
              <span style={{ fontFamily: "var(--font-heading)", fontWeight: 900, fontSize: "1.2rem", letterSpacing: "0.5px" }}>
                INSIGHT MINGGUAN CAMI
              </span>
            </div>
            {weeklyInsight && (
              <span className="badge-brutal" style={{ background: "var(--color-lime)", color: "var(--color-navy)", border: "2px solid var(--color-white)", fontSize: "0.7rem", boxShadow: "none" }}>
                {weeklyInsight.is_mock ? "OFFLINE FALLBACK" : "AI LIVE"}
              </span>
            )}
          </div>

          {loadingWeekly && !weeklyInsight ? (
            <div style={{ display: "flex", alignItems: "center", gap: "0.6rem", color: "rgba(255,255,255,0.8)", fontWeight: 600 }}>
              <Loader2 size={18} className="animate-spin" /> Merangkai insight literasi keuangan minggu ini...
            </div>
          ) : weeklyInsight && (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "1rem" }}>
              <div style={{ gridColumn: "1 / -1", fontSize: "1.05rem", lineHeight: 1.6, fontWeight: 600, color: "var(--color-white)" }}>
                {weeklyInsight.weekly_insight}
              </div>
              {weeklyInsight.highlight && (
                <div style={{ background: "rgba(255,255,255,0.08)", border: "2px solid rgba(255,255,255,0.2)", borderRadius: "var(--radius-brutal-sm)", padding: "0.9rem" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "0.4rem", fontSize: "0.72rem", fontWeight: 900, color: "var(--color-lime)", marginBottom: "0.35rem", textTransform: "uppercase" }}>
                    <Lightbulb size={13} /> Highlight
                  </div>
                  <p style={{ margin: 0, fontSize: "0.88rem", lineHeight: 1.45, color: "rgba(255,255,255,0.9)" }}>{weeklyInsight.highlight}</p>
                </div>
              )}
              {weeklyInsight.challenge && (
                <div style={{ background: "rgba(255,255,255,0.08)", border: "2px solid rgba(255,255,255,0.2)", borderRadius: "var(--radius-brutal-sm)", padding: "0.9rem" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "0.4rem", fontSize: "0.72rem", fontWeight: 900, color: "var(--color-orange)", marginBottom: "0.35rem", textTransform: "uppercase" }}>
                    <Flame size={13} /> Tantangan Minggu Ini
                  </div>
                  <p style={{ margin: 0, fontSize: "0.88rem", lineHeight: 1.45, color: "rgba(255,255,255,0.9)" }}>{weeklyInsight.challenge}</p>
                </div>
              )}
              {weeklyInsight.motivation && (
                <div style={{ background: "rgba(255,255,255,0.08)", border: "2px solid rgba(255,255,255,0.2)", borderRadius: "var(--radius-brutal-sm)", padding: "0.9rem" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "0.4rem", fontSize: "0.72rem", fontWeight: 900, color: "var(--color-pink)", marginBottom: "0.35rem", textTransform: "uppercase" }}>
                    <Star size={13} /> Motivasi
                  </div>
                  <p style={{ margin: 0, fontSize: "0.88rem", lineHeight: 1.45, color: "rgba(255,255,255,0.9)" }}>{weeklyInsight.motivation}</p>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Learning Progress */}
      <div className="card-brutal animate-bounce-in" style={{ marginBottom: "2.5rem", background: "var(--color-white)", border: "3px solid var(--color-navy)", padding: "2rem" }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: "1rem", flexWrap: "wrap", gap: "0.75rem" }}>
          <h3 style={{ fontFamily: "var(--font-heading)", fontSize: "1.5rem", display: "flex", alignItems: "center", gap: "0.75rem", margin: 0 }}>
            <div style={{
              width: "44px",
              height: "44px",
              background: "var(--color-orange)",
              border: "2.5px solid var(--color-navy)",
              borderRadius: "var(--radius-brutal-sm)",
              boxShadow: "3px 3px 0px var(--color-navy)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              flexShrink: 0,
            }}>
              <Award size={22} color="var(--color-navy)" strokeWidth={2.5} />
            </div>
            {t("dashboard.education.progressTitle")}
          </h3>
          <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
            <span className="badge-brutal badge-brutal--lime" style={{ fontSize: "0.9rem", padding: "0.4rem 0.8rem" }}>{totalModulesCompleted} {t("dashboard.education.modulesCompletedBadge")}</span>
            <span className="badge-brutal badge-brutal--orange" style={{ fontSize: "0.9rem", padding: "0.4rem 0.8rem" }}>{totalQuizzesPassed} {t("dashboard.education.quizzesCompletedBadge")}</span>
          </div>
        </div>
        <div className="progress-brutal" style={{ height: "24px", border: "3px solid var(--color-navy)" }}>
          <div className="progress-brutal__fill" style={{ width: `${overallProgress}%`, background: "var(--color-orange)", borderRight: overallProgress > 0 ? "3px solid var(--color-navy)" : "none" }} />
          <div className="progress-brutal__label" style={{ fontSize: "0.9375rem", fontWeight: 700 }}>{overallProgress}% {overallProgress === 100 ? t("dashboard.education.statusDone").toLowerCase() : ""}</div>
        </div>
        <p style={{ marginTop: "1rem", fontSize: "1rem", color: "var(--color-navy)", fontWeight: 600, margin: "1rem 0 0 0" }}>
          {totalCompleted >= 3 ? (
            <span style={{ color: "var(--color-success)", fontWeight: 800 }}>{t("dashboard.education.completedBadge")}</span>
          ) : (
            <>{t("dashboard.education.remainingBadge1")} {3 - totalCompleted} {t("dashboard.education.remainingBadge2")} <span style={{ color: "var(--color-purple)", fontWeight: 800 }}>&quot;{t("dashboard.gamification.badges.bookworm.name")}&quot;</span>!</>
          )}
        </p>
      </div>

      {/* Tabs + Level Filter */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "1rem", marginBottom: "2rem", flexWrap: "wrap" }}>
        <div style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap" }}>
          <button
            onClick={() => setActiveTab("modules")}
            className="btn-brutal"
            style={{
              padding: "0.75rem 1.5rem",
              background: activeTab === "modules" ? "var(--color-navy)" : "var(--color-white)",
              color: activeTab === "modules" ? "var(--color-white)" : "var(--color-navy)",
              fontWeight: 800,
              fontSize: "1rem",
            }}
          >
            {t("dashboard.education.modulesTab") || "Modul Materi"} ({modules.length})
          </button>
          <button
            onClick={() => setActiveTab("quizzes")}
            className="btn-brutal"
            style={{
              padding: "0.75rem 1.5rem",
              background: activeTab === "quizzes" ? "var(--color-navy)" : "var(--color-white)",
              color: activeTab === "quizzes" ? "var(--color-white)" : "var(--color-navy)",
              fontWeight: 800,
              fontSize: "1rem",
            }}
          >
            {t("dashboard.education.quizzesTab") || "Kuis Evaluasi"} ({quizModules.length})
          </button>
        </div>

        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
          {(["all", "Beginner", "Intermediate", "Advanced"] as const).map((lvl) => (
            <button
              key={lvl}
              onClick={() => setLevelFilter(lvl)}
              className="badge-brutal"
              style={{
                cursor: "pointer",
                padding: "0.4rem 0.85rem",
                background: levelFilter === lvl ? "var(--color-lime)" : "var(--color-white)",
                color: "var(--color-navy)",
                border: "2px solid var(--color-navy)",
                fontWeight: 800,
              }}
            >
              {lvl === "all" ? "Semua Level" : translateLevel(lvl)}
            </button>
          ))}
        </div>
      </div>

      {activeTab === "modules" ? (
        <>
          <h2 style={{ fontFamily: "var(--font-heading)", fontSize: "1.5rem", marginBottom: "1.5rem", color: "var(--color-navy)" }}>
            {t("dashboard.education.chooseModule")}
          </h2>
          <div
            className="stagger-children"
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(max(280px, calc((100% - 4.5rem) / 4)), 1fr))",
              gap: "1.5rem",
            }}
          >
            {isLoading ? (
              <div style={{ gridColumn: "1 / -1", padding: "3rem", textAlign: "center", border: "3px dashed var(--color-navy)", borderRadius: "var(--radius-brutal)", background: "var(--color-white)" }}>
                <p style={{ fontSize: "1.125rem", fontWeight: 700, color: "var(--color-navy)", display: "flex", alignItems: "center", justifyContent: "center", gap: "0.5rem" }}>
                  <Loader2 className="animate-spin" size={20} /> Memuat kurikulum adaptif AI...
                </p>
              </div>
            ) : filteredModules.length === 0 ? (
              <div style={{ gridColumn: "1 / -1", padding: "3rem", textAlign: "center", border: "3px dashed var(--color-navy)", borderRadius: "var(--radius-brutal)", background: "var(--color-white)" }}>
                <p style={{ fontSize: "1.125rem", fontWeight: 700, color: "var(--color-navy)" }}>
                  {searchQuery
                    ? <>{t("dashboard.education.searchNotFound1")}{searchQuery}{t("dashboard.education.searchNotFound2")}</>
                    : "Materi pembelajaran akan segera hadir."}
                </p>
              </div>
            ) : filteredModules.map((mod, index) => {
              const accentColor = `var(--color-${mod.color})`;
              const isRecommended = mod.id === recommendedNextId;
              return (
                <Link
                  key={mod.id}
                  href={`/dashboard/education/${mod.id}`}
                  className="card-brutal module-card"
                  style={{
                    cursor: "pointer",
                    display: "flex",
                    flexDirection: "column",
                    padding: 0,
                    height: "100%",
                    background: "var(--color-white)",
                    overflow: "hidden",
                    textDecoration: "none",
                    ["--card-shadow-color" as any]: accentColor,
                    animation: `fadeUp 0.5s ease-out ${index * 0.05}s both`,
                    transition: "transform 0.3s cubic-bezier(0.34, 1.56, 0.64, 1), box-shadow 0.3s ease",
                  }}
                >
                  <div style={{ background: accentColor, padding: "1rem 1.25rem", borderBottom: "3px solid var(--color-navy)", display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.5rem" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                      <div style={{
                        width: "34px",
                        height: "34px",
                        borderRadius: "var(--radius-brutal-sm)",
                        border: "2px solid var(--color-navy)",
                        background: "var(--color-white)",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                      }}>
                        <PlayCircle size={18} color="var(--color-navy)" strokeWidth={2.5} />
                      </div>
                      <span style={{ fontWeight: 900, fontSize: "0.8rem", color: mod.color === "purple" ? "var(--color-white)" : "var(--color-navy)" }}>
                        {mod.id}
                      </span>
                    </div>
                    <span className={`badge-brutal ${getLevelBadge(mod.level)}`} style={{ fontSize: "0.68rem", padding: "0.2rem 0.5rem", background: "var(--color-white)", color: "var(--color-navy)", border: "2px solid var(--color-navy)" }}>
                      {translateLevel(mod.level)}
                    </span>
                  </div>

                  <div style={{ padding: "1.5rem", flex: 1, display: "flex", flexDirection: "column" }}>
                    {isRecommended && (
                      <div style={{ marginBottom: "0.6rem" }}>
                        <span className="badge-brutal" style={{ background: "var(--color-navy)", color: "var(--color-lime)", border: "2px solid var(--color-navy)", fontSize: "0.68rem", padding: "0.2rem 0.6rem", boxShadow: "none" }}>
                          ★ Direkomendasikan Berikutnya
                        </span>
                      </div>
                    )}
                    <h3 style={{ fontFamily: "var(--font-heading)", fontSize: "1.2rem", color: "var(--color-navy)", marginBottom: "0.5rem", fontWeight: 800 }}>
                      {mod.title}
                    </h3>
                    <p style={{ fontSize: "0.9375rem", lineHeight: 1.5, color: "var(--color-text-muted)", marginBottom: "1.5rem", flex: 1, fontWeight: 500 }}>
                      {mod.desc}
                    </p>

                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", paddingTop: "1rem", borderTop: "2px solid rgba(10, 25, 47, 0.05)", gap: "0.5rem", flexWrap: "wrap" }}>
                      <span style={{ fontSize: "0.8125rem", color: "var(--color-navy)", fontWeight: 700, display: "flex", alignItems: "center", gap: "0.25rem" }}>
                        <Clock size={14} /> {mod.duration} • +{mod.xpReward} XP
                      </span>
                      {mod.quizPassed ? (
                        <span className="badge-brutal" style={{ background: "var(--color-lime)", color: "var(--color-navy)", border: "2px solid var(--color-navy)", fontSize: "0.72rem", boxShadow: "none", display: "inline-flex", alignItems: "center", gap: "0.25rem" }}>
                          <CheckCircle2 size={12} /> Lulus
                        </span>
                      ) : mod.progress === 100 ? (
                        <span className="badge-brutal" style={{ background: "var(--color-lime)", color: "var(--color-navy)", border: "2px solid var(--color-navy)", fontSize: "0.72rem", boxShadow: "none" }}>{t("dashboard.education.statusDone")}</span>
                      ) : mod.progress > 0 ? (
                        <span className="badge-brutal" style={{ background: "var(--color-orange)", color: "var(--color-navy)", border: "2px solid var(--color-navy)", fontSize: "0.72rem", boxShadow: "none" }}>{mod.progress}%</span>
                      ) : (
                        <span className="badge-brutal" style={{ background: "var(--color-white)", color: "var(--color-navy)", border: "2px solid var(--color-navy)", fontSize: "0.72rem", boxShadow: "none" }}>{t("dashboard.education.statusStart")}</span>
                      )}
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        </>
      ) : (
        <>
          <h2 style={{ fontFamily: "var(--font-heading)", fontSize: "1.5rem", marginBottom: "1.5rem", color: "var(--color-navy)" }}>
            {t("dashboard.education.chooseQuiz") || "Pilih Kuis Evaluasi"}
          </h2>
          <div
            className="stagger-children"
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(max(280px, calc((100% - 4.5rem) / 4)), 1fr))",
              gap: "1.5rem",
            }}
          >
            {isLoading ? (
              <div style={{ gridColumn: "1 / -1", padding: "3rem", textAlign: "center", border: "3px dashed var(--color-navy)", borderRadius: "var(--radius-brutal)", background: "var(--color-white)" }}>
                <p style={{ fontSize: "1.125rem", fontWeight: 700, color: "var(--color-navy)", display: "flex", alignItems: "center", justifyContent: "center", gap: "0.5rem" }}>
                  <Loader2 className="animate-spin" size={20} /> Memuat kuis...
                </p>
              </div>
            ) : quizModules.length === 0 ? (
              <div style={{ gridColumn: "1 / -1", padding: "3rem", textAlign: "center", border: "3px dashed var(--color-navy)", borderRadius: "var(--radius-brutal)", background: "var(--color-white)" }}>
                <p style={{ fontSize: "1.125rem", fontWeight: 700, color: "var(--color-navy)" }}>Belum ada kuis yang tersedia saat ini.</p>
              </div>
            ) : quizModules.map((mod, index) => {
              const isRecommended = mod.id === recommendedNextId;
              return (
                <Link
                  key={mod.id}
                  href={`/dashboard/education/quiz/${mod.id}`}
                  className="card-brutal module-card"
                  style={{
                    cursor: "pointer",
                    display: "flex",
                    flexDirection: "column",
                    padding: 0,
                    height: "100%",
                    background: "var(--color-white)",
                    overflow: "hidden",
                    textDecoration: "none",
                    ["--card-shadow-color" as any]: "var(--color-navy)",
                    animation: `fadeUp 0.5s ease-out ${index * 0.05}s both`,
                    transition: "transform 0.3s cubic-bezier(0.34, 1.56, 0.64, 1), box-shadow 0.3s ease",
                  }}
                >
                  <div style={{ background: "var(--color-pink)", padding: "1rem 1.25rem", borderBottom: "3px solid var(--color-navy)", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
                      <div style={{
                        width: "34px",
                        height: "34px",
                        borderRadius: "var(--radius-brutal-sm)",
                        border: "2px solid var(--color-navy)",
                        background: "var(--color-white)",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                      }}>
                        <Award size={18} color="var(--color-navy)" strokeWidth={2.5} />
                      </div>
                      <span style={{ fontWeight: 900, fontSize: "0.8rem", color: "var(--color-navy)" }}>{mod.id}</span>
                    </div>
                    <span className="badge-brutal" style={{ fontSize: "0.7rem", padding: "0.2rem 0.5rem", background: "var(--color-white)", color: "var(--color-navy)", border: "2px solid var(--color-navy)" }}>
                      +{mod.xpReward} XP • Lulus ≥{mod.passScore}%
                    </span>
                  </div>

                  <div style={{ padding: "1.5rem", flex: 1, display: "flex", flexDirection: "column" }}>
                    {isRecommended && (
                      <div style={{ marginBottom: "0.6rem" }}>
                        <span className="badge-brutal" style={{ background: "var(--color-navy)", color: "var(--color-lime)", border: "2px solid var(--color-navy)", fontSize: "0.68rem", padding: "0.2rem 0.6rem", boxShadow: "none" }}>
                          ★ Direkomendasikan Berikutnya
                        </span>
                      </div>
                    )}
                    <h3 style={{ fontFamily: "var(--font-heading)", fontSize: "1.2rem", color: "var(--color-navy)", marginBottom: "0.5rem", fontWeight: 800 }}>
                      {t("dashboard.education.quizPrefix") || "Kuis:"} {mod.title}
                    </h3>
                    <p style={{ fontSize: "0.9375rem", lineHeight: 1.5, color: "var(--color-text-muted)", marginBottom: "1.5rem", flex: 1, fontWeight: 500 }}>
                      {mod.quizCount || 5} soal skenario praktis untuk menguji pemahamanmu tentang {mod.title}.
                    </p>

                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", paddingTop: "1rem", borderTop: "2px solid rgba(10, 25, 47, 0.05)" }}>
                      <span style={{ fontSize: "0.8125rem", color: "var(--color-navy)", fontWeight: 700, display: "flex", alignItems: "center", gap: "0.25rem" }}>
                        <Clock size={14} /> {translateLevel(mod.level)}
                      </span>
                      {mod.quizPassed ? (
                        <span className="badge-brutal" style={{ background: "var(--color-lime)", color: "var(--color-navy)", border: "2px solid var(--color-navy)", fontSize: "0.72rem", boxShadow: "none" }}>LULUS</span>
                      ) : mod.quizCompleted ? (
                        <span className="badge-brutal" style={{ background: "var(--color-orange)", color: "var(--color-navy)", border: "2px solid var(--color-navy)", fontSize: "0.72rem", boxShadow: "none" }}>PERLU ULANG</span>
                      ) : (
                        <span className="badge-brutal" style={{ background: "var(--color-white)", color: "var(--color-navy)", border: "2px solid var(--color-navy)", fontSize: "0.72rem", boxShadow: "none" }}>{t("dashboard.education.startQuizBtn") || "MULAI KUIS"}</span>
                      )}
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        </>
      )}

      {/* CAMI Tips Bubble Overlay */}
      {showTipsBubble && (
        <>
          <style>{`
            @keyframes pop-bubble {
              0% { transform: scale(0.8) translateY(10px); opacity: 0; }
              100% { transform: scale(1) translateY(0); opacity: 1; }
            }
            @keyframes pop-bubble-out {
              0% { transform: scale(1) translateY(0); opacity: 1; }
              100% { transform: scale(0.8) translateY(10px); opacity: 0; }
            }
          `}</style>
          <div
            style={{
              position: "fixed",
              bottom: "160px",
              right: "260px",
              zIndex: 990,
              animation: isClosingBubble
                ? "pop-bubble-out 0.3s cubic-bezier(0.34, 1.56, 0.64, 1) forwards"
                : "pop-bubble 0.4s cubic-bezier(0.34, 1.56, 0.64, 1)",
              width: "300px",
              cursor: "pointer",
              transition: "transform 0.2s",
            }}
          >
            <div style={{
              position: "absolute", bottom: "32px", right: "-20px",
              width: "24px", height: "24px", background: "var(--color-navy)",
              transform: "rotate(45deg)", zIndex: 989,
            }} />
            <div style={{
              position: "absolute", bottom: "40px", right: "-12px",
              width: "24px", height: "24px", background: "#FFF7ED",
              borderRight: "3px solid var(--color-navy)", borderTop: "3px solid var(--color-navy)",
              transform: "rotate(45deg)", zIndex: 991,
            }} />
            <div style={{
              position: "relative", zIndex: 990,
              background: "#FFF7ED", border: "3px solid var(--color-navy)",
              borderRadius: "var(--radius-brutal-sm)", padding: "1.25rem",
              boxShadow: "6px 6px 0px var(--color-navy)",
            }}>
              <div style={{ fontSize: "0.85rem", fontWeight: 900, color: "var(--color-orange)", display: "flex", alignItems: "center", gap: "0.4rem", marginBottom: "0.5rem" }}>
                <Sparkles size={14} /> INSIGHT CAMI
              </div>
              <p style={{ fontSize: "0.95rem", color: "var(--color-navy)", margin: 0, lineHeight: 1.5, fontWeight: 700 }}>
                {weeklyInsight?.motivation || "\"Tingkatkan literasi keuanganmu dengan membaca modul-modul ini. Pengetahuan adalah investasi terbaik!\""}
              </p>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

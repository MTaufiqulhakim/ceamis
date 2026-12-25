"use client";

import { useState, useEffect, useCallback } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft,
  BookOpen,
  ChevronRight,
  CheckCircle,
  Sparkles,
  Lightbulb,
  Loader2,
  RefreshCw,
  Award,
} from "lucide-react";
import { useUser } from "@/context/UserContext";
import { useLanguage } from "@/context/LanguageContext";
import { aiApi, AiEducationContentResponse } from "@/lib/api";
import { getModules, getModulePages } from "@/app/admin/education/actions";

interface PageItem {
  subtitle: string;
  text: string;
  keyPoint?: string;
  isSummary?: boolean;
  actionItems?: string[];
  funFact?: string;
}

export default function ModuleDetailPage() {
  const { userData, addXp } = useUser();
  const params = useParams();
  const router = useRouter();
  const id = params.id as string;
  const isAiModule = /^M\d+$/i.test(id);
  const { t } = useLanguage();

  const [currentPage, setCurrentPage] = useState(0);
  const [content, setContent] = useState<PageItem[]>([]);
  const [moduleTitle, setModuleTitle] = useState("");
  const [xpReward, setXpReward] = useState(100);
  const [levelLabel, setLevelLabel] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadModule = useCallback(async () => {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      if (isAiModule) {
        const res: AiEducationContentResponse = await aiApi.getEducationContent(
          id.toUpperCase(),
          userData.id || "guest",
        );
        setModuleTitle(res.title);
        setXpReward(res.xp_reward || 75);
        setLevelLabel(res.level_label || "");

        const pages: PageItem[] = (res.sections || []).map((sec) => ({
          subtitle: sec.section_title,
          text: sec.content,
          keyPoint: sec.key_point,
        }));

        if (res.summary || (res.action_items && res.action_items.length > 0)) {
          pages.push({
            subtitle: "Ringkasan & Langkah Nyata",
            text: res.summary || "",
            isSummary: true,
            actionItems: res.action_items || [],
            funFact: res.fun_fact || "",
          });
        }
        setContent(pages);
      } else {
        const modules = await getModules();
        const mod = modules.find((m: any) => m.id.toString() === id);
        if (mod && mod.title) {
          setModuleTitle(mod.title);
          setXpReward(mod.points || 150);
        } else {
          setModuleTitle(t(`dashboard.education.modules.${parseInt(id, 10) - 1}.title`));
        }

        const pages = await getModulePages(Number(id));
        if (pages && pages.length > 0) {
          setContent(pages.map((p: any) => ({ subtitle: p.subtitle, text: p.text })));
        } else {
          const translatedContent = t(`dashboard.education.detail.moduleData.${id}`, { returnObjects: true });
          setContent(Array.isArray(translatedContent) ? translatedContent : []);
        }
      }
    } catch (error) {
      console.error("Failed to load module data:", error);
      setErrorMsg("Gagal memuat materi modul. Pastikan backend & AI service aktif lalu coba lagi.");
    } finally {
      setIsLoading(false);
    }
  }, [id, isAiModule, userData.id, t]);

  useEffect(() => {
    loadModule();
  }, [loadModule]);

  const handleNext = () => {
    if (currentPage < content.length - 1) {
      setCurrentPage((prev) => prev + 1);
      const newProgress = Math.round(((currentPage + 2) / content.length) * 100);
      localStorage.setItem(`ceamis_module_${id}_progress`, newProgress.toString());
    }
  };

  const handlePrev = () => {
    if (currentPage > 0) setCurrentPage((prev) => prev - 1);
  };

  const handleFinish = (goToQuiz = false) => {
    const isCompleted = localStorage.getItem(`ceamis_module_${id}_completed`);
    if (!isCompleted) {
      addXp(xpReward);
      localStorage.setItem(`ceamis_module_${id}_completed`, "true");
    }
    localStorage.setItem(`ceamis_module_${id}_progress`, "100");
    router.push(goToQuiz ? `/dashboard/education/quiz/${id}` : "/dashboard/education");
  };

  if (isLoading) {
    return (
      <div style={{ minHeight: "60vh", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "1rem" }}>
        <Loader2 size={40} className="animate-spin" color="var(--color-navy)" />
        <p style={{ fontWeight: 800, fontSize: "1.1rem", color: "var(--color-navy)" }}>
          Menyiapkan materi {id} bersama CAMI...
        </p>
      </div>
    );
  }

  if (errorMsg || content.length === 0) {
    return (
      <div style={{ minHeight: "60vh", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "1.25rem", textAlign: "center" }}>
        <p style={{ fontWeight: 800, fontSize: "1.1rem", color: "var(--color-navy)", maxWidth: "460px" }}>
          {errorMsg || "Konten modul belum tersedia."}
        </p>
        <div style={{ display: "flex", gap: "0.75rem" }}>
          <button onClick={loadModule} className="btn-brutal" style={{ background: "var(--color-lime)", padding: "0.75rem 1.25rem", display: "flex", alignItems: "center", gap: "0.5rem", fontWeight: 800 }}>
            <RefreshCw size={18} /> Coba Lagi
          </button>
          <Link href="/dashboard/education" className="btn-brutal" style={{ background: "var(--color-white)", padding: "0.75rem 1.25rem", fontWeight: 800, textDecoration: "none", color: "var(--color-navy)" }}>
            Kembali
          </Link>
        </div>
      </div>
    );
  }

  const currentProgress = Math.round(((currentPage + 1) / content.length) * 100);
  const activeItem = content[currentPage];

  return (
    <div style={{ display: "flex", flexDirection: "column", minHeight: "calc(100vh - var(--navbar-height) - 4rem)" }}>
      {/* Header */}
      <div style={{ marginBottom: "1.5rem", display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "0.75rem" }}>
        <Link href="/dashboard/education" style={{ textDecoration: "none" }}>
          <button className="btn-brutal" style={{ padding: "0.5rem 1rem", background: "var(--color-white)", border: "3px solid var(--color-navy)", display: "flex", alignItems: "center", gap: "0.5rem", fontWeight: 800 }}>
            <ArrowLeft size={18} /> {t("dashboard.education.detail.back")}
          </button>
        </Link>
        <div style={{ display: "flex", alignItems: "center", gap: "0.75rem" }}>
          {levelLabel && (
            <div className="badge-brutal" style={{ background: "var(--color-purple)", color: "var(--color-white)", border: "2px solid var(--color-navy)", fontSize: "0.8rem" }}>
              {id} • {levelLabel}
            </div>
          )}
          <div className="badge-brutal" style={{ background: "var(--color-white)", border: "2px solid var(--color-navy)", fontSize: "0.875rem" }}>
            {currentProgress}% {t("dashboard.education.detail.donePct")}
          </div>
        </div>
      </div>

      <div style={{ display: "flex", flexDirection: "row-reverse", gap: "2rem", flex: 1, flexWrap: "wrap" }}>
        {/* Sidebar Nav */}
        <div style={{ flex: "1 1 260px", maxWidth: "360px", minWidth: "240px", background: "var(--color-white)", padding: "1.5rem", display: "flex", flexDirection: "column", gap: "1rem", height: "fit-content", border: "2.5px solid var(--color-navy)", borderRadius: "12px" }}>
          <h4 style={{ margin: 0, fontFamily: "var(--font-heading)", fontSize: "1rem", textTransform: "uppercase", letterSpacing: "1px" }}>
            {t("dashboard.education.detail.tableOfContents")}
          </h4>
          <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
            {content.map((item, index) => (
              <button
                key={index}
                onClick={() => setCurrentPage(index)}
                style={{
                  padding: "0.75rem",
                  borderRadius: "var(--radius-brutal-sm)",
                  border: "2px solid var(--color-navy)",
                  background: currentPage === index ? "var(--color-orange)" : currentPage > index ? "var(--color-lime)" : "var(--color-bg)",
                  color: "var(--color-navy)",
                  fontSize: "0.875rem",
                  fontWeight: 700,
                  display: "flex",
                  alignItems: "center",
                  gap: "0.5rem",
                  textAlign: "left",
                  cursor: "pointer",
                  transition: "all 0.2s",
                }}
              >
                {currentPage > index ? <CheckCircle size={14} /> : <ChevronRight size={14} />}
                {item.subtitle}
              </button>
            ))}
          </div>
        </div>

        {/* Content Area */}
        <div
          style={{
            flex: "999 1 500px",
            minWidth: "300px",
            background: "var(--color-white)",
            padding: "2.5rem",
            display: "flex",
            flexDirection: "column",
            border: "2.5px solid var(--color-navy)",
            borderRadius: "12px",
          }}
        >
          <div style={{ marginBottom: "2rem" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "0.75rem", color: "var(--color-navy)", marginBottom: "0.75rem" }}>
              <BookOpen size={22} color="var(--color-navy)" />
              <span style={{ fontWeight: 800, textTransform: "uppercase", letterSpacing: "1px" }}>
                {t("dashboard.education.detail.moduleLabel")} MATERI
              </span>
              <span style={{ color: "var(--color-navy)", opacity: 0.2 }}>•</span>
              <span style={{ color: "var(--color-navy)", fontWeight: 700 }}>
                {t("dashboard.education.detail.pageLabel")} {currentPage + 1} {t("dashboard.education.detail.fromLabel")} {content.length}
              </span>
            </div>
            <h1 style={{ fontFamily: "var(--font-heading)", fontSize: "2.4rem", margin: 0, lineHeight: 1.15, fontWeight: 900 }}>
              {moduleTitle}
            </h1>
          </div>

          <div style={{ flex: 1, marginBottom: "2rem" }}>
            <h2 style={{ fontFamily: "var(--font-heading)", fontSize: "1.65rem", marginBottom: "1.25rem", color: "var(--color-navy)", borderLeft: "8px solid var(--color-orange)", paddingLeft: "1rem" }}>
              {activeItem.subtitle}
            </h2>

            <p style={{ fontSize: "1.1rem", lineHeight: 1.8, color: "var(--color-text-muted)", fontWeight: 500, whiteSpace: "pre-line", marginBottom: "1.5rem" }}>
              {activeItem.text}
            </p>

            {activeItem.keyPoint && (
              <div style={{ background: "#FEF9C3", border: "2.5px solid var(--color-navy)", borderRadius: "var(--radius-brutal-sm)", padding: "1.25rem", boxShadow: "4px 4px 0px var(--color-navy)", display: "flex", gap: "0.9rem", alignItems: "flex-start" }}>
                <Lightbulb size={22} color="var(--color-navy)" style={{ flexShrink: 0, marginTop: "2px" }} />
                <div>
                  <div style={{ fontWeight: 900, fontSize: "0.8rem", textTransform: "uppercase", color: "var(--color-navy)", marginBottom: "0.25rem" }}>
                    Poin Kunci
                  </div>
                  <p style={{ margin: 0, fontWeight: 700, color: "var(--color-navy)", lineHeight: 1.5 }}>{activeItem.keyPoint}</p>
                </div>
              </div>
            )}

            {activeItem.isSummary && (
              <div style={{ display: "flex", flexDirection: "column", gap: "1.25rem", marginTop: "1rem" }}>
                {activeItem.actionItems && activeItem.actionItems.length > 0 && (
                  <div style={{ background: "var(--color-bg)", border: "2.5px solid var(--color-navy)", borderRadius: "var(--radius-brutal-sm)", padding: "1.25rem" }}>
                    <div style={{ fontWeight: 900, fontSize: "0.9rem", textTransform: "uppercase", color: "var(--color-navy)", marginBottom: "0.75rem", display: "flex", alignItems: "center", gap: "0.4rem" }}>
                      <CheckCircle size={16} /> Aksi Nyata yang Bisa Kamu Lakukan
                    </div>
                    <ul style={{ margin: 0, paddingLeft: "1.25rem", display: "flex", flexDirection: "column", gap: "0.5rem" }}>
                      {activeItem.actionItems.map((act, idx) => (
                        <li key={idx} style={{ fontWeight: 600, color: "var(--color-navy)", lineHeight: 1.5 }}>{act}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {activeItem.funFact && (
                  <div style={{ background: "#F3E8FF", border: "2.5px solid var(--color-navy)", borderRadius: "var(--radius-brutal-sm)", padding: "1.25rem", display: "flex", gap: "0.85rem", alignItems: "flex-start" }}>
                    <Sparkles size={20} color="var(--color-purple)" style={{ flexShrink: 0, marginTop: "2px" }} />
                    <div>
                      <div style={{ fontWeight: 900, fontSize: "0.8rem", textTransform: "uppercase", color: "var(--color-purple)", marginBottom: "0.25rem" }}>
                        Fun Fact Keuangan
                      </div>
                      <p style={{ margin: 0, fontWeight: 700, color: "var(--color-navy)", lineHeight: 1.5 }}>{activeItem.funFact}</p>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Navigation Controls */}
          <div style={{ marginTop: "auto", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "0.75rem" }}>
            <button
              onClick={handlePrev}
              disabled={currentPage === 0}
              className="btn-brutal"
              style={{ padding: "0.75rem 1.5rem", fontSize: "1rem", display: "flex", alignItems: "center", gap: "0.5rem", background: currentPage === 0 ? "var(--color-bg)" : "var(--color-white)", opacity: currentPage === 0 ? 0.5 : 1, cursor: currentPage === 0 ? "not-allowed" : "pointer" }}
            >
              <ArrowLeft size={18} /> {t("dashboard.education.detail.prev")}
            </button>

            {currentPage === content.length - 1 ? (
              <div style={{ display: "flex", gap: "0.75rem", flexWrap: "wrap" }}>
                <button
                  onClick={() => handleFinish(false)}
                  className="btn-brutal"
                  style={{ padding: "0.85rem 1.5rem", fontSize: "1rem", background: "var(--color-white)", display: "flex", alignItems: "center", gap: "0.5rem", fontWeight: 800 }}
                >
                  Selesai (+{xpReward} XP) <CheckCircle size={18} />
                </button>
                <button
                  onClick={() => handleFinish(true)}
                  className="btn-brutal"
                  style={{ padding: "0.85rem 1.75rem", fontSize: "1rem", background: "var(--color-lime)", color: "var(--color-navy)", display: "flex", alignItems: "center", gap: "0.5rem", fontWeight: 900 }}
                >
                  <Award size={18} /> Lanjut Kuis Modul
                </button>
              </div>
            ) : (
              <button
                onClick={handleNext}
                className="btn-brutal"
                style={{ padding: "0.75rem 1.5rem", fontSize: "1rem", display: "flex", alignItems: "center", gap: "0.5rem", background: "var(--color-lime)" }}
              >
                {t("dashboard.education.detail.next")} <ChevronRight size={18} />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

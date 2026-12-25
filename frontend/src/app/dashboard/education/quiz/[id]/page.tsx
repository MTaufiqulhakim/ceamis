"use client";

import { useState, useEffect, useCallback } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft,
  Award,
  CheckCircle,
  Lightbulb,
  XCircle,
  Loader2,
  RefreshCw,
  Sparkles,
} from "lucide-react";
import { useUser } from "@/context/UserContext";
import { useLanguage } from "@/context/LanguageContext";
import { useToast } from "@/components/ui/Toast";
import { aiApi } from "@/lib/api";
import { getQuizByModule } from "@/app/admin/education/actions";

interface QuizItem {
  question: string;
  options: string[];
  correctAnswer: number;
  explanation: string;
}

export default function QuizDetailPage() {
  const { userData, addXp } = useUser();
  const params = useParams();
  const router = useRouter();
  const id = params.id as string;
  const isAiModule = /^M\d+$/i.test(id);
  const { t } = useLanguage();
  const { showToast } = useToast();

  const [quizTitle, setQuizTitle] = useState("");
  const [passScore, setPassScore] = useState(70);
  const [xpReward, setXpReward] = useState(100);
  const [questions, setQuestions] = useState<QuizItem[]>([]);
  const [currentQuestion, setCurrentQuestion] = useState(0);
  const [answers, setAnswers] = useState<(number | null)[]>([]);
  const [showResult, setShowResult] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadQuiz = useCallback(
    async (forceRefresh = false) => {
      setIsLoading(true);
      setErrorMsg(null);
      setShowResult(false);
      setCurrentQuestion(0);
      try {
        if (isAiModule) {
          const res = await aiApi.getEducationQuiz(
            id.toUpperCase(),
            userData.id || "guest",
            forceRefresh,
          );
          setQuizTitle(res.title || id);
          setPassScore(res.pass_score || 70);
          setXpReward(res.xp_reward || 100);
          const mapped: QuizItem[] = (res.questions || []).map((q) => ({
            question: q.question,
            options: q.options,
            correctAnswer: q.correct_idx,
            explanation: q.explanation,
          }));
          setQuestions(mapped);
          setAnswers(new Array(mapped.length).fill(null));
        } else {
          const quizzes = await getQuizByModule(Number(id));
          if (quizzes && quizzes.length > 0) {
            setQuizTitle(`Modul #${id}`);
            setPassScore(70);
            setXpReward(150);
            setQuestions(
              quizzes.map((q: any) => ({
                question: q.question,
                options: q.options,
                correctAnswer: q.correctAnswer,
                explanation: q.explanation || "",
              })),
            );
            setAnswers(new Array(quizzes.length).fill(null));
          } else {
            setQuestions([
              {
                question: "Belum ada pertanyaan untuk kuis ini.",
                options: ["Pilih ini"],
                correctAnswer: 0,
                explanation: "Admin belum mengatur kuis ini.",
              },
            ]);
            setAnswers([null]);
          }
        }
      } catch (error) {
        console.error("Failed to load quiz questions:", error);
        setErrorMsg("Gagal memuat soal kuis. Pastikan backend & AI service aktif lalu coba lagi.");
      } finally {
        setIsLoading(false);
      }
    },
    [id, isAiModule, userData.id],
  );

  useEffect(() => {
    loadQuiz(false);
  }, [loadQuiz]);

  if (isLoading) {
    return (
      <div style={{ minHeight: "60vh", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "1rem" }}>
        <Loader2 size={40} className="animate-spin" color="var(--color-navy)" />
        <p style={{ fontWeight: 800, fontSize: "1.1rem", color: "var(--color-navy)" }}>
          Menyiapkan kuis evaluasi {id} bersama CAMI...
        </p>
      </div>
    );
  }

  if (errorMsg || questions.length === 0) {
    return (
      <div style={{ minHeight: "60vh", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: "1.25rem", textAlign: "center" }}>
        <p style={{ fontWeight: 800, fontSize: "1.1rem", color: "var(--color-navy)", maxWidth: "460px" }}>
          {errorMsg || "Soal kuis belum tersedia."}
        </p>
        <div style={{ display: "flex", gap: "0.75rem" }}>
          <button onClick={() => loadQuiz(false)} className="btn-brutal" style={{ background: "var(--color-lime)", padding: "0.75rem 1.25rem", display: "flex", alignItems: "center", gap: "0.5rem", fontWeight: 800 }}>
            <RefreshCw size={18} /> Coba Lagi
          </button>
          <Link href="/dashboard/education" className="btn-brutal" style={{ background: "var(--color-white)", padding: "0.75rem 1.25rem", fontWeight: 800, textDecoration: "none", color: "var(--color-navy)" }}>
            Kembali
          </Link>
        </div>
      </div>
    );
  }

  const handleSelectAnswer = (optIndex: number) => {
    if (showResult) return;
    const newAnswers = [...answers];
    newAnswers[currentQuestion] = optIndex;
    setAnswers(newAnswers);
  };

  const handleNext = () => {
    if (currentQuestion < questions.length - 1) setCurrentQuestion((prev) => prev + 1);
  };

  const handlePrev = () => {
    if (currentQuestion > 0) setCurrentQuestion((prev) => prev - 1);
  };

  const correctCount = answers.filter((ans, idx) => ans === questions[idx].correctAnswer).length;
  const scorePct = Math.round((correctCount / questions.length) * 100);
  const passed = scorePct >= passScore;
  const xpEarned = passed ? xpReward : Math.round((correctCount / questions.length) * (xpReward * 0.5));

  const handleFinishQuiz = () => {
    if (answers.includes(null)) {
      showToast(t("dashboard.education.quiz.mustAnswerAll"), "warning");
      return;
    }
    setShowResult(true);
    localStorage.setItem(`ceamis_quiz_${id}_completed`, "true");
    if (passed) {
      localStorage.setItem(`ceamis_quiz_${id}_passed`, "true");
    }
  };

  const handleClaimReward = () => {
    const claimedKey = `ceamis_quiz_${id}_xp_claimed`;
    if (!localStorage.getItem(claimedKey) && xpEarned > 0) {
      addXp(xpEarned);
      localStorage.setItem(claimedKey, "true");
    }
    router.push("/dashboard/education");
  };

  const currentProgress = Math.round(((currentQuestion + 1) / questions.length) * 100);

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
          {isAiModule && (
            <button
              onClick={() => loadQuiz(true)}
              className="btn-brutal"
              style={{ padding: "0.45rem 0.9rem", background: "var(--color-purple)", color: "var(--color-white)", border: "2.5px solid var(--color-navy)", fontSize: "0.8rem", fontWeight: 800, display: "flex", alignItems: "center", gap: "0.4rem" }}
            >
              <Sparkles size={14} /> Buat Soal Baru (AI)
            </button>
          )}
          {!showResult && (
            <div className="badge-brutal" style={{ background: "var(--color-white)", border: "2px solid var(--color-navy)", fontSize: "0.875rem" }}>
              {currentProgress}% {t("dashboard.education.quiz.percentDone")}
            </div>
          )}
        </div>
      </div>

      <div style={{ display: "flex", flexDirection: "row-reverse", gap: "2rem", flex: 1, flexWrap: "wrap" }}>
        {!showResult && (
          <div style={{ flex: "1 1 260px", maxWidth: "340px", minWidth: "220px", background: "var(--color-white)", padding: "1.5rem", display: "flex", flexDirection: "column", gap: "1rem", height: "fit-content", border: "2.5px solid var(--color-navy)", borderRadius: "12px" }}>
            <h4 style={{ margin: 0, fontFamily: "var(--font-heading)", fontSize: "1rem", textTransform: "uppercase", letterSpacing: "1px" }}>
              {t("dashboard.education.quiz.questionList")}
            </h4>
            <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
              {questions.map((_, index) => (
                <button
                  key={index}
                  onClick={() => setCurrentQuestion(index)}
                  style={{
                    padding: "0.75rem",
                    borderRadius: "var(--radius-brutal-sm)",
                    border: "2px solid var(--color-navy)",
                    background: currentQuestion === index ? "var(--color-orange)" : answers[index] !== null ? "var(--color-lime)" : "var(--color-bg)",
                    color: "var(--color-navy)",
                    fontSize: "0.875rem",
                    fontWeight: 700,
                    display: "flex",
                    alignItems: "center",
                    gap: "0.5rem",
                    textAlign: "left",
                    cursor: "pointer",
                  }}
                >
                  {answers[index] !== null ? <CheckCircle size={14} /> : <div style={{ width: 14, height: 14, borderRadius: "50%", border: "2px solid currentColor" }} />}
                  {t("dashboard.education.quiz.question")} {index + 1}
                </button>
              ))}
            </div>
          </div>
        )}

        <div
          style={{
            flex: "999 1 500px",
            minWidth: "280px",
            background: "var(--color-white)",
            padding: "2.5rem",
            display: "flex",
            flexDirection: "column",
            border: "2.5px solid var(--color-navy)",
            borderRadius: "12px",
          }}
        >
          {!showResult ? (
            <>
              <div style={{ marginBottom: "2rem" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "0.75rem", color: "var(--color-navy)", marginBottom: "0.75rem", flexWrap: "wrap" }}>
                  <Award size={22} color="var(--color-navy)" />
                  <span style={{ fontWeight: 800, textTransform: "uppercase", letterSpacing: "1px" }}>
                    {quizTitle || `${t("dashboard.education.quiz.quizTitle")} ${id}`}
                  </span>
                  <span style={{ color: "var(--color-navy)", opacity: 0.2 }}>•</span>
                  <span style={{ color: "var(--color-navy)", fontWeight: 700 }}>
                    {t("dashboard.education.quiz.question")} {currentQuestion + 1} {t("dashboard.education.quiz.of")} {questions.length}
                  </span>
                </div>
                <h1 style={{ fontFamily: "var(--font-heading)", fontSize: "2rem", margin: 0, lineHeight: 1.25, fontWeight: 900 }}>
                  {questions[currentQuestion].question}
                </h1>
              </div>

              <div style={{ flex: 1, marginBottom: "2rem" }}>
                <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
                  {questions[currentQuestion].options.map((opt, i) => (
                    <button
                      key={i}
                      onClick={() => handleSelectAnswer(i)}
                      style={{
                        padding: "1.15rem 1.4rem",
                        textAlign: "left",
                        background: answers[currentQuestion] === i ? "var(--color-navy)" : "var(--color-white)",
                        color: answers[currentQuestion] === i ? "var(--color-white)" : "var(--color-navy)",
                        border: "3px solid var(--color-navy)",
                        borderRadius: "var(--radius-brutal-sm)",
                        fontWeight: 700,
                        fontSize: "1.05rem",
                        cursor: "pointer",
                        boxShadow: answers[currentQuestion] === i ? "none" : "4px 4px 0px var(--color-navy)",
                        transform: answers[currentQuestion] === i ? "translate(4px, 4px)" : "none",
                        transition: "all 0.1s",
                      }}
                    >
                      {opt}
                    </button>
                  ))}
                </div>
              </div>

              <div style={{ marginTop: "auto", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <button
                  onClick={handlePrev}
                  disabled={currentQuestion === 0}
                  className="btn-brutal"
                  style={{ padding: "0.75rem 1.5rem", fontSize: "1rem", display: "flex", alignItems: "center", gap: "0.5rem", background: currentQuestion === 0 ? "var(--color-bg)" : "var(--color-white)", opacity: currentQuestion === 0 ? 0.5 : 1, cursor: currentQuestion === 0 ? "not-allowed" : "pointer" }}
                >
                  <ArrowLeft size={18} /> {t("dashboard.education.quiz.prev")}
                </button>

                {currentQuestion === questions.length - 1 ? (
                  <button
                    onClick={handleFinishQuiz}
                    disabled={answers.includes(null)}
                    className="btn-brutal btn-brutal--primary"
                    style={{
                      padding: "0.9rem 1.75rem",
                      fontSize: "1rem",
                      display: "flex",
                      alignItems: "center",
                      gap: "0.6rem",
                      background: answers.includes(null) ? "var(--color-bg)" : "var(--color-lime)",
                      color: answers.includes(null) ? "var(--color-text-muted)" : "var(--color-navy)",
                      cursor: answers.includes(null) ? "not-allowed" : "pointer",
                    }}
                  >
                    {t("dashboard.education.quiz.finishQuiz")} <CheckCircle size={20} />
                  </button>
                ) : (
                  <button
                    onClick={handleNext}
                    className="btn-brutal"
                    style={{ padding: "0.75rem 1.5rem", fontSize: "1rem", display: "flex", alignItems: "center", gap: "0.5rem", background: "var(--color-lime)" }}
                  >
                    {t("dashboard.education.quiz.next")} <CheckCircle size={18} />
                  </button>
                )}
              </div>
            </>
          ) : (
            <div style={{ display: "flex", flexDirection: "column" }}>
              <div style={{ textAlign: "center", marginBottom: "2rem" }}>
                <div style={{ display: "flex", justifyContent: "center", marginBottom: "1rem" }}>
                  <div style={{ width: "80px", height: "80px", borderRadius: "var(--radius-brutal)", background: passed ? "var(--color-lime)" : "var(--color-orange)", border: "4px solid var(--color-navy)", display: "flex", alignItems: "center", justifyContent: "center", boxShadow: "6px 6px 0px var(--color-navy)" }}>
                    <Award size={40} color="var(--color-navy)" strokeWidth={2.5} />
                  </div>
                </div>
                <span className="badge-brutal" style={{ background: passed ? "var(--color-lime)" : "var(--color-pink)", color: "var(--color-navy)", border: "2.5px solid var(--color-navy)", fontSize: "0.9rem", padding: "0.35rem 1rem", marginBottom: "0.75rem", display: "inline-block" }}>
                  {passed ? `LULUS • SKOR ${scorePct}% (TARGET ≥${passScore}%)` : `BELUM LULUS • SKOR ${scorePct}% (TARGET ≥${passScore}%)`}
                </span>
                <h1 style={{ fontFamily: "var(--font-heading)", fontSize: "2.5rem", margin: "0.5rem 0", color: "var(--color-navy)", fontWeight: 900 }}>
                  {t("dashboard.education.quiz.quizResult")}
                </h1>
                <p style={{ fontSize: "1.15rem", color: "var(--color-navy)", fontWeight: 700, margin: "0 0 1.25rem 0" }}>
                  {t("dashboard.education.quiz.correctAnswers1")} <span style={{ color: "var(--color-success)", fontSize: "1.4rem" }}>{correctCount}</span> {t("dashboard.education.quiz.of")} {questions.length} {t("dashboard.education.quiz.correctAnswers2")}
                </p>

                <div style={{ display: "inline-block", background: "var(--color-bg)", border: "3px dashed var(--color-navy)", padding: "1.25rem 2.25rem", borderRadius: "var(--radius-brutal)", marginBottom: "2rem" }}>
                  <div style={{ fontSize: "0.9rem", fontWeight: 800, color: "var(--color-text-muted)", marginBottom: "0.35rem", textTransform: "uppercase" }}>
                    {t("dashboard.education.quiz.xpEarned")}
                  </div>
                  <div style={{ fontSize: "2.5rem", fontWeight: 900, color: "var(--color-pink)", lineHeight: 1 }}>+{xpEarned} XP</div>
                </div>

                {/* Breakdown */}
                <div style={{ textAlign: "left", marginBottom: "2.5rem" }}>
                  <h3 style={{ fontFamily: "var(--font-heading)", fontSize: "1.35rem", marginBottom: "1.25rem" }}>
                    {t("dashboard.education.quiz.reviewAnswers")}
                  </h3>
                  <div style={{ display: "flex", flexDirection: "column", gap: "1.5rem" }}>
                    {questions.map((q, i) => {
                      const isCorrect = answers[i] === q.correctAnswer;
                      return (
                        <div key={i} className="card-brutal" style={{ padding: 0, background: "var(--color-white)", border: "3px solid var(--color-navy)", overflow: "hidden" }}>
                          <div style={{ background: isCorrect ? "var(--color-lime)" : "var(--color-pink)", padding: "0.9rem 1.25rem", borderBottom: "3px solid var(--color-navy)", display: "flex", alignItems: "center", gap: "0.75rem" }}>
                            {isCorrect ? <CheckCircle size={20} color="var(--color-navy)" /> : <XCircle size={20} color="var(--color-navy)" />}
                            <strong style={{ color: "var(--color-navy)" }}>{t("dashboard.education.quiz.question")} {i + 1}</strong>
                          </div>
                          <div style={{ padding: "1.25rem", display: "flex", flexDirection: "column", gap: "0.9rem" }}>
                            <p style={{ margin: 0, fontWeight: 800, fontSize: "1.1rem", color: "var(--color-navy)" }}>{q.question}</p>
                            <div style={{ padding: "0.85rem", borderRadius: "8px", background: isCorrect ? "rgba(46, 204, 113, 0.15)" : "rgba(231, 76, 60, 0.15)", border: `2px solid ${isCorrect ? "var(--color-success)" : "var(--color-danger)"}` }}>
                              <strong>{t("dashboard.education.quiz.yourAnswer")}:</strong> {q.options[answers[i] as number]}
                            </div>
                            {!isCorrect && (
                              <div style={{ padding: "0.85rem", borderRadius: "8px", background: "rgba(46, 204, 113, 0.15)", border: "2px solid var(--color-success)" }}>
                                <strong>{t("dashboard.education.quiz.correctAnswerLabel")}:</strong> {q.options[q.correctAnswer]}
                              </div>
                            )}
                            {q.explanation && (
                              <div style={{ padding: "1rem", background: "var(--color-bg)", border: "2px dashed var(--color-purple)", borderRadius: "8px", display: "flex", gap: "0.75rem", alignItems: "flex-start" }}>
                                <Lightbulb size={18} color="var(--color-purple)" style={{ flexShrink: 0, marginTop: "2px" }} />
                                <p style={{ margin: 0, fontSize: "0.95rem", fontWeight: 600, color: "var(--color-navy)", lineHeight: 1.5 }}>{q.explanation}</p>
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div style={{ display: "flex", justifyContent: "center", gap: "1rem", flexWrap: "wrap" }}>
                  {isAiModule && (
                    <button
                      onClick={() => loadQuiz(true)}
                      className="btn-brutal"
                      style={{ padding: "1rem 1.75rem", fontSize: "1.05rem", background: "var(--color-white)", display: "inline-flex", alignItems: "center", gap: "0.5rem", fontWeight: 800 }}
                    >
                      <RefreshCw size={18} /> Buat Soal Baru (AI)
                    </button>
                  )}
                  <button
                    onClick={handleClaimReward}
                    className="btn-brutal btn-brutal--primary"
                    style={{ padding: "1rem 2.25rem", fontSize: "1.1rem", display: "inline-flex", alignItems: "center", gap: "0.6rem" }}
                  >
                    {t("dashboard.education.quiz.claimXp")} <CheckCircle size={20} />
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

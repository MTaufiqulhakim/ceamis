# CEAMIS Full AI Integration & Independent Deployment Design

**Date:** 2026-12-24  
**Repository:** `ceamis_capstone` (`frontend` + `backend` + `ai-service`)  
**Selected Approach:** Option 1 — 3-Service Unified Proxy + Lightweight AI Service Runtime  
**Status:** Ready for User Approval (Builder Check Completed)

---

## 1. Intent & Why

CEAMIS is a Dicoding Capstone personal-finance web application for Indonesian Gen-Z where the owner's role was **AI Developer** (FastAPI AI endpoints, Generative AI Chatbot CAMI, and Adaptive Education logic). The owner is polishing CEAMIS as a flagship portfolio project for Data Science, Data Analyst, Data Engineer, and AI Engineer internships.

Today, the project is functional only in fragments:
- **Split architecture:** Dashboard Health Score, Spending Cluster, and Dashboard Insight route through NestJS (`backend`), while Chatbot CAMI and Risk Profile call FastAPI (`ai-service`) directly from the browser.
- **Broken deployment dependency:** Model 3 (`risk_profile_v1.keras`) requires TensorFlow, which is omitted from `ai-service/requirements.txt` and causes heavy ~25s cold-starts on CPU/HuggingFace Spaces.
- **Broken data contracts:** `ai-service` queries non-existent Supabase tables (`planning`, `debt_records`) instead of the real Prisma tables (`"FinancialTarget"`, `"FinancialDebt"`), maps wrong keys (`username` vs `user_name`, `label` vs `health_label`), NestJS computes Model 1 `segmen` from `saving_rate` instead of `onboarding_data.income_source`, and Frontend hardcodes `dti_ratio: 0` and `risk_profile: null`.
- **Disconnected modules:** All 4 Adaptive Education endpoints in `ai-service/app/api/education.py` are completely unused by `frontend`, and `frontend/src/app/dashboard/warnings/page.tsx` renders static `mockWarnings` and a hardcoded `85%` health bar instead of connecting to NestJS `WarningsModule` and `ai-service/app/api/recommendation.py`.
- **External deployment lock-in:** Both `frontend` (deployed on a teammate's Vercel account) and `backend` (`danuzen-ceamis-backend.hf.space`) currently live under teammates' accounts, which the owner cannot redeploy, while live `.env*` files are accidentally tracked in git.

The goal is to make all 7 AI capabilities work cleanly end-to-end across the 3-tier architecture, eliminate mock/hardcoded placeholders, make `ai-service` fast and lightweight in Docker, clean up secret tracking, and prepare all 3 services so the owner can independently deploy everything under their own Vercel and HuggingFace accounts.

---

## 2. Goals, Non-Goals, and Anti-Goals

### Goals
1. **Single-door proxy architecture:** Every AI call from Next.js (`frontend`) goes exclusively through NestJS (`backend/src/ai/*` and `backend/src/warnings/*`) to FastAPI (`ai-service`). No browser-side calls to `NEXT_PUBLIC_AI_SERVICE_URL`.
2. **All 4 core AI features reliable & accurate end-to-end:**
   - Model 1 (`health-score`) using real `segmen` from onboarding + real `dti_ratio` from unpaid debts.
   - Model 2 (`spending-cluster`) with clean `{ user_id }` contract, real `"FinancialDebt"` queries, and persona persisted back to `user_profiles.label`.
   - Model 3 (`risk-profile`) running on a lightweight TF-free NumPy runtime with verified numerical parity (`< 1e-5` max abs diff) against `risk_profile_v1.keras`, proxied through NestJS, persisted to `user_profiles.risk_profile`, and fixing stale React closures in `planning/page.tsx`.
   - Dashboard XAI Insight & Chatbot CAMI (both full page and Floating Widget) supporting full multi-turn history, aligned context keys, real `risk_profile`, and non-blocking LLM calls.
3. **Adaptive Education fully connected:** Wire `dashboard/education/*` to FastAPI's 12-module curriculum (`M01`–`M12`), LLM-generated content, LLM-generated 5-question quizzes, and Weekly Insight via NestJS proxy with caching and Prisma fallback.
4. **Warnings & AI Recommendation fully connected:** Upgrade `recommendation.py` from mock to real calculation (`is_mock: false`), deduplicate NestJS `WarningsService`, and replace all `mockWarnings` and hardcoded `85%` in `warnings/page.tsx` with live API data.
5. **Independent self-hosted deployment readiness & secret hygiene:** Untrack all 4 committed `.env*` files (`git rm --cached`), add `.env*` rules (except `.env.example`) to root `.gitignore`, ship complete `.env.example` templates for all 3 services, verify all 3 services end-to-end locally, and deliver a clear deployment checklist so the owner can independently deploy `frontend` (own Vercel account), `backend` (own new HF Space, port `7860`), and `ai-service` (own HF Space). Implementation scope stops at local code/config/verification; the owner executes the live cloud deployments.

### Non-Goals
- Redesigning the existing Neobrutalism UI visual system, branding, or navigation structure.
- Retraining Model 2 (K-Means) or Model 3 (Neural Risk Profile) from scratch; existing trained model weights are preserved.
- Rewriting Supabase Auth, Prisma schemas, or migrating off NestJS/FastAPI/Next.js.
- Adding payment, real bank integrations, or real investment execution features.

### Anti-Goals
- Leaving silent mocks (`mockWarnings`, `is_mock: true` on live recommendations, hardcoded `85%`, `dti_ratio: 0`, `risk_profile: null`) disguised as real AI.
- Shipping a 500MB+ TensorFlow container that cold-starts in 25+ seconds on HuggingFace Spaces free tier.
- Burning free-tier Gemini/Groq quota on every page view due to uncached education module loads or weekly insights.
- Breaking Guest Mode (`GuestContext`) or crashing when Supabase/LLM temporarily times out.
- Committing any real API keys or Supabase secrets to git.

---

## 3. Constraints

- **Stack:** Next.js 16 App Router + TypeScript + Prisma (`frontend`), NestJS 11 + `@nestjs/axios` + `@supabase/supabase-js` (`backend`), FastAPI + Python 3.11 (Docker) / 3.12 (local) (`ai-service`).
- **Shared PostgreSQL Database (Supabase):** Contains two naming conventions that must be respected as-is (no destructive DB migrations):
  - Core tables (snake_case): `user_profiles`, `transactions`, `onboarding_data`, `warnings`
  - Prisma tables (PascalCase, quoted in PostgREST): `"FinancialBudget"`, `"FinancialTarget"`, `"FinancialDebt"`, `"RiskProfile"`, `"EducationModule"`, `"EducationPage"`, `"EducationQuiz"`, `"GamificationBadge"`
- **LLM Providers:** Gemini 2.5 Flash (primary) with Groq Llama 3 fallback via `ai-service/app/utils/llm_client.py`. Both SDKs are synchronous and must not block FastAPI's event loop.
- **Hosting Targets (executed by owner after local verification):**
  - Frontend: Owner's own Vercel account (importing `MTaufiqulhakim/ceamis_capstone`, Root Directory: `frontend`)
  - Backend: Owner's new HuggingFace Space (Docker SDK, port `7860`)
  - AI Service: Owner's existing HuggingFace Space (`mtaufiqulhakim-ceamis-ai-service.hf.space`, Docker SDK)
- **Scope Boundary:** Implementation covers code, weight export, Dockerfiles, `.gitignore`/`.env*` untracking, `.env.example` templates, automated tests, and full local 3-service E2E verification. Live HF Space / Vercel pushes and API key rotation are performed by the owner using the provided checklist.
- **Supabase Ownership Note:** Existing `.env` files have working Supabase credentials. If that Supabase project belongs to a teammate, the owner can optionally clone the schema using `frontend/supabase_all_schema.sql` plus core table SQL into a personal Supabase project later without code changes—all DB access stays strictly env-driven.

---

## 4. Approaches Considered

| Approach | Summary | Trade-offs | Decision |
|---|---|---|---|
| **Option 1: 3-Service Unified Proxy + Lightweight AI Service** | Keep Next.js → NestJS → FastAPI; route all 7 AI features through NestJS; export Model 3 Keras weights to pure NumPy (no TF in Docker); connect AI Education with caching + live Warnings/Recommendation; deploy `backend/` to owner's own HF Space. | Strongest portfolio architecture (clean 3-tier microservices, <1s AI cold start, all 7 AI endpoints live). Requires managing 2 HF Spaces + 1 Vercel. | **Selected** |
| **Option 2: 3-Service Minimal Touch** | Same NestJS deployment & proxy unification, but add `tensorflow-cpu` to `requirements.txt` and keep Education primarily on Prisma with AI only as an optional sidebar/weekly banner. | Fewer code changes and instant Prisma reads, but heavy Docker image (~25s cold start) and leaves 3/4 of `education.py` sidelined. | Rejected |
| **Option 3: 2-Service Lean (Next.js BFF + FastAPI)** | Collapse NestJS modules into Next.js API Routes on Vercel so only Vercel + 1 HF Space are deployed. | Simpler hosting and 1 fewer cold start, but heavy rewrite of 5 NestJS modules and discards the repo's existing NestJS backend architecture. | Rejected |

---

## 5. System Architecture & Component Design

### 5.1 Unified 1-Door API Routing

All browser requests flow strictly through `frontend/src/lib/api.ts` → NestJS (`/api/v1/...`) → FastAPI (`/api/v1/...`).

| Capability | Frontend (`api.ts`) | NestJS Route (`/api/v1/...`) | FastAPI Route (`/api/v1/...`) | Timeout | DB Side-Effect (NestJS) |
|---|---|---|---|---|---|
| Health Score (M1) | `aiApi.getHealthScore` | `POST /ai/health-score` | `POST /predict/health-score` | 65s | Updates `user_profiles.health_score`, `warning_triggered`; reads `onboarding_data` & `"FinancialDebt"` |
| Spending Cluster (M2) | `aiApi.getSpendingCluster` | `POST /ai/spending-cluster` | `POST /analyze` | 65s | Updates `user_profiles.label` with predicted persona |
| Risk Profile (M3) | `aiApi.predictRiskProfile` | `POST /ai/risk-profile` | `POST /predict/risk-profile` | 65s | Updates `user_profiles.risk_profile` when `user_id` provided |
| Dashboard Insight (XAI) | `aiApi.getDashboardInsight` | `POST /ai/dashboard-insight` | `POST /dashboard/insight` | 65s | None |
| Chatbot CAMI (M4) | `aiApi.chat` | `POST /ai/chat` | `POST /chat` | 65s | None (FastAPI enriches context from Supabase) |
| Education Modules | `aiApi.getEducationModules` | `GET /ai/education/modules` | `GET /education/modules` | 30s | None |
| Education Content | `aiApi.getEducationContent` | `POST /ai/education/modules/:id/content` | `POST /education/modules/{id}/content` | 65s | None (cached in AI service) |
| Education Quiz | `aiApi.getEducationQuiz` | `POST /ai/education/modules/:id/quiz` | `POST /education/modules/{id}/quiz` | 65s | None (cached w/ optional refresh) |
| Weekly Insight | `aiApi.getWeeklyInsight` | `POST /ai/education/insight/weekly` | `POST /education/insight/weekly` | 65s | None (cached per ISO week & bucket) |
| AI Recommendation | `aiApi.getRecommendation` | `POST /ai/recommendation` | `POST /predict/recommendation` | 65s | None |
| Warnings CRUD & Rules | `warningsApi.*` | `GET/POST/PATCH /warnings*` | *(NestJS + Supabase)* | 15s | Reads/inserts/resolves `warnings` table (deduplicated) |

`NEXT_PUBLIC_AI_SERVICE_URL` is removed from frontend runtime calls (kept unused or documented as deprecated in `.env.example`).

---

### 5.2 Model 1 — Financial Health Score Fixes

1. **Correct `segmen` mapping in `backend/src/ai/ai.service.ts`:**
   - Query `onboarding_data.income_source` for `payload.user_id`.
   - Map `uang_saku` → `"A"`, `gaji` | `freelance` | `bisnis` → `"B"`, otherwise `"C"`. (Replaces the erroneous `saving_rate` threshold mapping.)
2. **Real `dti_ratio` computation (Defensive Indonesian/English Debt Matching — *[Design Call]*):**
   - `frontend/src/app/dashboard/debt/page.tsx` persists `"FinancialDebt"` with Indonesian values (`type: "utang" | "piutang"`, `status: "belum_lunas" | "lunas" | "jatuh_tempo"`), whereas `planning/page.tsx` filters on `"hutang"`/`"unpaid"` and Prisma defaults to `"payable"`/`"unpaid"`. Additionally, `debt/page.tsx` does not hydrate via `getDebts` on mount before calling `saveDebts`, which risks wiping DB debt rows on fresh sessions.
   - **Resolution:**
     - Across `backend`, `ai-service`, and `planning/page.tsx`, treat a `"FinancialDebt"` row as an active unpaid liability whenever `type.toLowerCase()` is in `{'utang', 'hutang', 'payable'}` AND `status.toLowerCase()` is NOT in `{'lunas', 'paid'}`.
     - Fix `frontend/src/app/dashboard/debt/page.tsx` to hydrate existing debts from `getDebts(userData.id)` on mount before enabling persistence via `saveDebts`, preventing accidental DB wipes without changing its UI.
   - To compute monthly debt burden (`dti_ratio = monthly_debt_obligation / monthly_income`, capped in `[0, 1]`): if `dueDate` is in the future (`months_remaining = max(1, ceil(days_until_due / 30))`), monthly obligation is `amount / months_remaining`; otherwise spread overdue/undated debt over a conservative 3-month repayment window (`amount / 3`).
   - NestJS computes this centrally when `payload.dti_ratio` is omitted or `0`, and returns the computed `dti_ratio` inside `component_scores.dti_ratio.raw`, which `dashboard/page.tsx` then forwards directly to `getDashboardInsight`.
3. **Preserve Gen-Z message in FastAPI:**
   - Add `message: str = ""` to `HealthScoreResponse` in `ai-service/app/schemas/request_response.py` so `calculate_health_score`'s `message` field is returned intact.

---

### 5.3 Model 2 — Spending Cluster Fixes

1. **Contract cleanup (`backend/src/ai/ai.controller.ts`):**
   - Change `getSpendingCluster` body type to `{ user_id: string }` (drop dead `category_breakdown` and `total_transactions` fields).
2. **Persist predicted persona:**
   - In `backend/src/ai/ai.service.ts`, when FastAPI returns a non-mock `cluster_label` (`persona`), update `user_profiles.label` for `user_id` so Chatbot CAMI and Dashboard Insight stay consistent across pages and reloads.
3. **Fix Supabase debt table query in `ai-service/app/api/spending_cluster.py`:**
   - Query `"FinancialDebt"` (`userId=eq.{user_id}`) instead of non-existent `debt_records`, filtering defensively for unpaid liabilities (`type` in `utang`/`hutang`/`payable` and `status` not in `lunas`/`paid`) and applying the same monthly debt burden formula as Model 1 (`dti_ratio_raw`), with safe fallback to `0.0` if the table is empty or returns non-200.

---

### 5.4 Model 3 — Lightweight TF-Free Risk Profile Runtime & Proxy

1. **Exact Weight Export (Zero TensorFlow in Production):**
   - `risk_profile_v1.keras` is a 318 KB Sequential/Functional MLP:
     `Input(20)` → `RiskProfileAttentionLayer(64)` (`softmax(x) * x` → `Dense(64, relu)`) → `Dense(128) + BN + ReLU + Dropout(0.3)` → `Dense(64) + BN + ReLU + Dropout(0.2)` → `Dense(32) + BN + ReLU` → `Dense(3, softmax)`.
   - Add a deterministic export script `ai-service/scripts/export_risk_weights.py` (run once during dev where local TF is installed) that extracts all layer weights and BatchNorm moving statistics (`gamma`, `beta`, `moving_mean`, `moving_variance`, `epsilon`) from `risk_profile_v1.keras` into `ai-service/app/models/risk_profile_v1_weights.npz` (along with layer config JSON).
   - Keep `risk_profile_v1.keras` committed as the training artifact reference, while `ai-service/app/utils/preprocessor.py` & `ai-service/app/services/risk_predictor.py` execute inference purely in NumPy using `risk_profile_v1_weights.npz` (with `Dropout` disabled in inference mode, identical to Keras `training=False`).
   - Verify numerical parity via an automated test comparing `NumPyRiskModel.predict(X)` against `tf.keras.models.load_model(...).predict(X)` over 100+ randomized & boundary samples with `max_abs_diff < 1e-5`.
2. **NestJS Proxy & Persistence:**
   - Add `POST /api/v1/ai/risk-profile` in `backend/src/ai/ai.controller.ts` and `ai.service.ts`.
   - Accept optional `user_id?: string` alongside the 20 `RiskProfileRequest` feature fields. Forward the 20 features to FastAPI `POST /api/v1/predict/risk-profile`.
   - On success, if `user_id` is present, update `user_profiles.risk_profile = data.risk_profile` in Supabase.
   - Provide a deterministic heuristic fallback if FastAPI is unreachable (`is_mock: true`).
3. **Frontend Planning Fix (`frontend/src/app/dashboard/planning/page.tsx`):**
   - Replace direct `fetch(`${AI_URL}/api/v1/predict/risk-profile`)` with `aiApi.predictRiskProfile(...)`.
   - Fix `fetchRiskProfile`'s empty `useCallback(..., [])` dependency list so it always reads fresh `userData`, `transactions`, and `debts` (real `dti_ratio`).
   - Update `UserContext` (`updateUserData({ riskProfile: res.risk_profile })`) immediately after prediction and save to Prisma `saveRiskProfile`.

---

### 5.5 Chatbot CAMI, Dashboard Insight & Non-Blocking LLM Client

1. **Non-blocking LLM Client (`ai-service/app/utils/llm_client.py`):**
   - Execute synchronous Gemini (`google-generativeai`) and Groq (`groq`) SDK calls inside `asyncio.to_thread(...)` so concurrent FastAPI requests never stall the event loop.
   - Pass `system_prompt` to Gemini via native `GenerativeModel(..., system_instruction=system_prompt)` instead of faking initial `user`/`model` turns.
   - Fix `"CIAMIS"` typo → `"CEAMIS"` in `ai-service/app/services/insight_generator.py`.
2. **Fix Context Assembly (`ai-service/app/utils/supabase_client.py` & `prompt_builder.py`):**
   - In `supabase_client.py`:
     - Set `ctx["user_name"] = p.get("name") or "User"` (matching `prompt_builder.py`).
     - Set `ctx["cluster_label"] = p.get("label") or "belum diketahui"`.
     - Derive `ctx["health_label"]` from numeric `health_score` (`>=85 Excellent`, `>=70 Sehat`, `>=55 Cukup`, `>=40 Waspada`, `<40 Kritis`).
     - Fetch `onboarding_data` to populate `segmen` (from `income_source`) and fallback `income_avg` when no current-month income transactions exist.
     - Query Prisma `"FinancialTarget"` (replacing non-existent `planning`) for `active_goals`; **[Design Call]** when `"FinancialTarget"` has no rows for `user_id` (since `planning/page.tsx` currently does not render a DB-backed targets tab), fall back to `onboarding_data.goals` so CAMI still receives real user goals without adding unrequested UI screens. Query `"FinancialDebt"` (replacing non-existent `debt_records`, using the same defensive Indonesian/English unpaid liability filter) for `dti_ratio`.
   - Add a `normalize_financial_context(ctx: dict) -> dict` helper in `prompt_builder.py` that harmonizes both frontend fallback keys and Supabase keys (e.g., accepts `username` or `user_name`; accepts `monthly_income` or `income_avg`; converts `saving_rate_pct` / `wants_ratio_pct` `0–100` to `0–1` decimals when `saving_rate` / `wants_ratio` aren't already set).
3. **NestJS Multi-Turn Chat Proxy (`backend/src/ai/ai.controller.ts` & `ai.service.ts`):**
   - Upgrade `POST /api/v1/ai/chat` to accept:
     ```ts
     {
       user_id: string;
       messages?: Array<{ role: 'user' | 'assistant'; content: string }>;
       message?: string; // legacy single-turn compatibility
       financial_context?: Record<string, any>;
       context?: Record<string, any>; // legacy compatibility
     }
     ```
   - Forward full `messages` array and `financial_context` to FastAPI `POST /api/v1/chat` with `65_000ms` timeout, returning `{ reply, triggered, is_mock }`.
4. **Frontend Chat Unification (`chatbot/page.tsx` & `FloatingChatWidget.tsx`):**
   - Switch both components from direct `NEXT_PUBLIC_AI_SERVICE_URL` fetches to `aiApi.chat(...)`.
   - Send real `userData.riskProfile` (removing hardcoded `risk_profile: null`) and canonical context keys.
   - Fix missing `useCallback` dependencies (`userData.id`, `userData.riskProfile`, `t`) in `chatbot/page.tsx`.

---

### 5.6 Adaptive Education End-to-End Integration

1. **AI Service Hardening & Caching (`ai-service/app/api/education.py`):**
   - Apply `extract_json_robust(raw)` uniformly in `/education/modules/{id}/content`, `/education/modules/{id}/quiz`, and `/education/insight/weekly` (fixing fragile markdown-fence splitting).
   - Add in-memory TTL cache (`dict` with timestamps):
     - **Module content:** Cached per `module_id` for 24 hours (content is curriculum-scoped, same for all users; instant repeat loads, zero wasted LLM tokens).
     - **Quiz:** Cached per `module_id` for 6 hours, bypassed when optional `force_refresh: bool = False` is set to `true` (so users can retake fresh questions if desired).
     - **Weekly insight:** Cached per `(iso_year, iso_week, health_bucket)` where `health_bucket` is `critical` (`<40`), `watch` (`40–69`), `healthy` (`>=70`), or `general` (if no context), for 24 hours.
   - Add deterministic curriculum-grounded fallback JSON in case both Gemini and Groq fail, returning `is_mock: true` cleanly instead of HTTP 500.
2. **NestJS Proxy Endpoints (`backend/src/ai/`):**
   - `GET /api/v1/ai/education/modules`
   - `POST /api/v1/ai/education/modules/:moduleId/content`
   - `POST /api/v1/ai/education/modules/:moduleId/quiz`
   - `POST /api/v1/ai/education/insight/weekly`
3. **Frontend Education Pages (`frontend/src/app/dashboard/education/*`):**
   - **`education/page.tsx`:**
     - Primary source: `aiApi.getEducationModules()` (12 structured modules grouped across Beginner / Intermediate / Advanced with `M01`–`M12` IDs, duration, XP reward).
     - **Open Access + Soft Progression Indicators (User Decision — Option A):** All 12 modules (`M01`–`M12`) and their quizzes remain freely clickable with no hard route locks (avoiding portfolio demo friction). Display clear visual progression indicators: *"Direkomendasikan Berikutnya"* on the first module whose quiz has not yet passed, *"Lulus (≥70% / ≥75%)"* badge for passed modules (`ceamis_quiz_${id}_passed`), and *"Perlu Ulang"* for attempted-but-below-`pass_score` quizzes.
     - Render an AI **Weekly Insight** card at the top powered by `aiApi.getWeeklyInsight(...)` (passing user's current `health_score`, `persona`, `saving_rate`), displaying `weekly_insight`, `highlight`, `challenge`, and `motivation`.
     - Fallback: If `aiApi.getEducationModules()` fails, fall back cleanly to existing Prisma `getModules()` / `getQuizzes()` so existing admin-seeded content still works.
     - Preserve existing localStorage progress tracking (`ceamis_module_${id}_progress`, `ceamis_quiz_${id}_completed`) plus `ceamis_quiz_${id}_passed` and `bookworm` badge unlock.
   - **`education/[id]/page.tsx`:**
     - If `id` matches AI module pattern (`/^M\d+$/i`), call `aiApi.getEducationContent(id, userData.id || 'guest')` with a clean loading skeleton; render `sections` as interactive pages (with `key_point` callout), plus a final summary slide showing `summary`, `action_items`, `fun_fact`, and CTA to start the module quiz (`/dashboard/education/quiz/${id}`).
     - If `id` is numeric (legacy Prisma fallback), preserve existing `getModulePages(Number(id))` flow.
   - **`education/quiz/[id]/page.tsx`:**
     - If `id` matches `/^M\d+$/i`, call `aiApi.getEducationQuiz(id, userData.id || 'guest')` and map `correct_idx` → `correctAnswer`, showing each question's `explanation` on the result review screen, explicit pass/fail grading against `pass_score` (setting `ceamis_quiz_${id}_passed = "true"` only when `scorePct >= pass_score`), a "Buat Soal Baru (AI)" refresh option (`force_refresh: true`), and awarding `xp_reward` via `addXp(...)` on first pass/claim.
     - Preserve numeric fallback to Prisma `getQuizByModule(Number(id))`.

---

### 5.7 Warnings & AI Recommendation End-to-End Integration

1. **Upgrade `ai-service/app/api/recommendation.py` (Remove Mock):**
   - Extend `RecommendationRequest` with optional fields `dti_ratio: float = 0.0` and `monthly_income: float = 0.0` (backwards-compatible defaults).
   - Compute real rupiah `potential_saving` from actual `monthly_income` and ratio gaps (e.g., reducing `wants_ratio` excess above `0.30`, or closing saving gap toward `0.15`), instead of hardcoded `* 500000`.
   - Generate prioritized recommendations covering: (a) excess wants in `most_spent_category`, (b) low `saving_rate < 0.15`, (c) elevated `dti_ratio > 0.30`, and (d) active goals acceleration.
   - When `health_score < 40`, generate a concrete 3-step `recovery_plan` and `warning_message` (using LLM for personalized coaching with deterministic rule-based fallback if LLM times out). Set `is_mock: false` on live results.
2. **NestJS Recommendation Proxy & Warning Deduplication:**
   - Add `POST /api/v1/ai/recommendation` in `backend/src/ai/ai.controller.ts` & `ai.service.ts`.
   - Upgrade `backend/src/warnings/warnings.service.ts` `generateWarnings`:
     - Add rules for `wants_high` (`wants_ratio > 0.40`) and `dti_high` (`dti_ratio > 0.30`) alongside `health_score < 40` and `impulsif` (`>= 3` wants transactions today).
     - Deduplicate against existing unresolved warnings of the same `type` created within the last 24 hours so repeated visits/refreshes never spam duplicate rows in Supabase.
   - Expose `warningsApi.generate` in `frontend/src/lib/api.ts`.
3. **Frontend Warnings Navigation & Page (`Sidebar.tsx`, `dashboard/page.tsx`, `warnings/page.tsx`):**
   - **Always-Accessible Navigation (User Decision — Option A):** Remove the `!userData.warningTriggered` padlock lock on `/dashboard/warnings` in both `frontend/src/components/layout/Sidebar.tsx` and `frontend/src/app/dashboard/page.tsx` so any authenticated user can open `/dashboard/warnings` at any time (keep the red alert indicator badge on the Sidebar whenever `userData.warningTriggered` is true).
   - Delete all `mockWarnings` and hardcoded `85%` wallet health progress in `frontend/src/app/dashboard/warnings/page.tsx`.
   - On load (for authenticated users):
     1. Compute current ratios & top category from `useTransactions()` + debts (using the defensive unpaid liability filter).
     2. Call `warningsApi.generate(...)` (idempotent/deduplicated) if metrics cross alert thresholds, then load unresolved warnings via `warningsApi.getAll(userData.id)`.
     3. Call `aiApi.getRecommendation(...)` to fetch live prioritized action items & recovery plan.
   - Page display logic:
     - Keep Guest lock (`GuestLockOverlay`).
     - When `userData.warningTriggered || activeWarnings.length > 0`, show the full live Warnings & Recovery dashboard (real `userData.healthScore` on the Wallet Health meter, live Critical/Medium/Low counts, active warnings list with **"Tandai Selesai"** wired to `warningsApi.resolve`, and AI recovery plan + prioritized recommendations).
     - When safe (`!userData.warningTriggered && activeWarnings.length === 0`), show the green **"Aman"** status displaying the real `userData.healthScore` alongside a proactive **AI Recommendations** card from `aiApi.getRecommendation(...)` so healthy users still see live AI value.

---

### 5.8 Independent Deployment & Environment Configuration

1. **Git Secret Hygiene (Untrack `.env*`, Keep Local Files Intact):**
   - Add `.env`, `.env.*`, and `!.env.example` rules to root `.gitignore`.
   - Run `git rm --cached ai-service/.env backend/.env frontend/.env frontend/.env.local` so live secrets leave git tracking while remaining intact on the owner's local machine for local testing.
   - Maintain clean, complete `.env.example` templates in all 3 directories (`ai-service/.env.example` adding `SUPABASE_URL` & `SUPABASE_SERVICE_ROLE_KEY`; `backend/.env.example` verified; new `frontend/.env.example` with `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_BACKEND_URL`, `DATABASE_URL`—without `NEXT_PUBLIC_AI_SERVICE_URL`).
   - Document reminder for the owner to rotate exposed Gemini, Groq, and Supabase keys once pushed.
2. **`ai-service/requirements.txt`:**
   - Pin clean lightweight dependencies only: `fastapi`, `uvicorn[standard]`, `pydantic`, `python-dotenv`, `httpx`, `numpy`, `pandas`, `scikit-learn`, `joblib`, `google-generativeai`, `groq`. Zero `tensorflow`.
3. **`ai-service/Dockerfile`:**
   - Support dynamic port binding via `CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000}"]` so it runs identically on local (`8000`) and HuggingFace Spaces (`7860` or `app_port: 8000`).
4. **`backend/src/main.ts` CORS:**
   - Support comma-separated `FRONTEND_URL` values (e.g., `https://<owner-app>.vercel.app,http://localhost:3000`) so production and local dev work simultaneously.
5. **Owner-Executed Independent Deployment Guide (`docs/DEPLOY-INDEPENDENT.md`, zero dependency on teammates):**
   - **Step 1 (AI Service — Owner's HF Space):** Push updated `ai-service/` to `mtaufiqulhakim-ceamis-ai-service.hf.space`; set Space Secrets (`GEMINI_API_KEY`, `GROQ_API_KEY`, `PRIMARY_LLM=gemini`, `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`).
   - **Step 2 (Backend — New Owner HF Space):** Create a new Docker HF Space under owner's HF account (e.g. `mtaufiqulhakim-ceamis-backend.hf.space`), push `backend/` (`Dockerfile` already binds `PORT=7860`); set Space Secrets (`SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `AI_SERVICE_URL=https://mtaufiqulhakim-ceamis-ai-service.hf.space`, `FRONTEND_URL=https://<owner-vercel-domain>.vercel.app`).
   - **Step 3 (Frontend — Owner's Own Vercel Account):** Sign in to Vercel with owner's GitHub → *Add New Project* → select `MTaufiqulhakim/ceamis_capstone` → set **Root Directory** to `frontend` → add Environment Variables (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_BACKEND_URL=https://mtaufiqulhakim-ceamis-backend.hf.space/api/v1`, `DATABASE_URL`) → Deploy → update `FRONTEND_URL` in Backend HF Space if Vercel assigns a new domain.

---

## 6. What's Left to the Builder

- Choosing exact TypeScript helper module paths in `frontend/src/lib/` (e.g., shared transaction ratio calculator used by Dashboard, Chatbot, Planning, Education, and Warnings so ratio math is not duplicated across 5 pages).
- Exact Neobrutalism loading skeleton layouts, toast copy, and badge icons on Education and Warnings pages (must match existing CSS custom properties in `globals.css`).
- Unit/integration test file structure (`ai-service/tests/`, `backend/src/ai/*.spec.ts`) and mocking helpers.
- Exact in-memory cache implementation details (simple timestamp dict or `cachetools.TTLCache`).

---

## 7. Verification Strategy

1. **Model 3 Numerical Parity Test:** Run automated Python check comparing `NumPyRiskModel` against `tf.keras.models.load_model('risk_profile_v1.keras')` across 100 random + edge feature vectors; assert `max_abs_diff < 1e-5` and `100%` class agreement.
2. **AI Service Automated Tests (`pytest`):** Verify all endpoints (`/health`, `/predict/health-score`, `/analyze`, `/predict/risk-profile`, `/dashboard/insight`, `/chat`, `/education/modules`, `/education/modules/{id}/content`, `/education/modules/{id}/quiz`, `/education/insight/weekly`, `/predict/recommendation`), JSON parsing robustness, caching hit behavior, and fallback behavior.
3. **Backend Build & Integration Check:** `npm run build` and `npm test` in `backend/`, plus live proxy verification against local FastAPI for every `/api/v1/ai/*` and `/api/v1/warnings/*` route.
4. **Frontend Build & End-to-End Check:** `npm run build` in `frontend/`, verify zero references to `NEXT_PUBLIC_AI_SERVICE_URL` in `frontend/src/`, and run live 3-service local smoke test across Dashboard, Planning, Chatbot, Floating Widget, Education (module read + quiz + weekly insight), and Warnings (generate + resolve + recommendations).

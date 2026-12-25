# CEAMIS Full AI Integration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Unify all 7 CEAMIS AI capabilities through a single NestJS proxy to a lightweight, TF-free FastAPI AI service, wire Adaptive Education and live Warnings/Recommendations end-to-end in Next.js, eliminate secret tracking in git, and verify all 3 services locally for independent deployment.

**Architecture:** Next.js App Router (`frontend`) routes every AI and warning call exclusively through NestJS (`backend/src/ai` & `backend/src/warnings`) to FastAPI (`ai-service`). Model 3 (`risk_profile_v1.keras`) weights are exported to `.npz` for exact-parity pure-NumPy inference (zero TensorFlow in Docker), `llm_client.py` runs Gemini (`google-genai`) and Groq off the event loop via `asyncio.to_thread`, Education endpoints add TTL caching with Prisma fallback, and Supabase/Prisma table & key mismatches are reconciled across all 3 services.

**Tech Stack:** Python 3.11/3.12, FastAPI, NumPy, scikit-learn, `google-genai`, `groq`, `httpx`, `pytest`; NestJS 11, TypeScript, `@nestjs/axios`, `@supabase/supabase-js`, Jest; Next.js 16, React, Prisma, Tailwind/Neobrutalism CSS.

**Spec:** `docs/superpowers/specs/2026-12-24-ceamis-ai-integration-design.md`

---

## Global Constraints

- All browser-side AI requests flow strictly through `frontend/src/lib/api.ts` → NestJS (`/api/v1/ai/*`, `/api/v1/warnings/*`) → FastAPI (`/api/v1/*`); zero `NEXT_PUBLIC_AI_SERVICE_URL` fetches in `frontend/src/`.
- No TensorFlow in `ai-service/requirements.txt` or runtime Docker image; Model 3 NumPy inference must match `risk_profile_v1.keras` within `max_abs_diff < 1e-5` with 100% class parity, while keeping `risk_profile_v1.keras` in `ai-service/app/models/` as reference artifact.
- Respect existing dual Supabase PostgreSQL table naming with zero destructive schema migrations: snake_case core tables (`user_profiles`, `transactions`, `onboarding_data`, `warnings`) and PascalCase Prisma tables (`"FinancialBudget"`, `"FinancialTarget"`, `"FinancialDebt"`, `"RiskProfile"`, `"EducationModule"`, `"EducationPage"`, `"EducationQuiz"`).
- Treat `"FinancialDebt"` rows defensively across all 3 services: unpaid liability iff `type.toLowerCase()` in `{'utang', 'hutang', 'payable'}` and `status.toLowerCase()` not in `{'lunas', 'paid'}`.
- Preserve existing Neobrutalism visual theme, Guest Mode locks (`GuestLockOverlay`), and localStorage progress/XP/badge mechanics.
- Never print or commit real API keys or secrets; untrack `.env*` files from git while keeping local `.env` files intact on disk.
- Implementation stops at local code, Dockerfiles, `.env.example` templates, automated tests, deployment guide (`docs/DEPLOY-INDEPENDENT.md`), and local 3-service E2E verification; live cloud deployments are executed by the owner.

## Review Focus

1. **Indonesian debt statuses & zero income (`"FinancialDebt"`):** Rows stored by `debt/page.tsx` with `type="utang"` and `status="belum_lunas"` or `"jatuh_tempo"` must contribute to `dti_ratio`, `"piutang"`/`"lunas"` must be ignored, and `income=0` must return `dti_ratio=0.0` without `ZeroDivisionError`/`NaN` (pinned in Task 2 & Task 4).
2. **Mixed-scale & legacy keys in Chatbot CAMI `financial_context`:** Sending `username` instead of `user_name`, `monthly_income` instead of `income_avg`, or `saving_rate_pct: 25` / `saving_rate: 25` must normalize to decimal `0.25` and render the real user name rather than `"USER"` or `"2500.0%"` (pinned in Task 2).
3. **Malformed LLM JSON or dual-provider outage on Education endpoints:** Markdown-fenced or prose-wrapped JSON must parse cleanly via `extract_json_robust`, and total LLM failure must return deterministic curriculum fallback JSON (`is_mock=True`, HTTP 200) instead of HTTP 500 (pinned in Task 3).
4. **Repeated Warning generation calls within 24 hours:** Calling `POST /api/v1/warnings/generate` repeatedly on page reload for the same `user_id` and warning `type` must deduplicate against existing unresolved warnings from the last 24 hours instead of inserting duplicate rows (pinned in Task 4).
5. **Model 3 NumPy parity on extreme/boundary inputs:** All-zero features, negative `saving_rate`, `dti_ratio=1.0`, and extreme `Age`/`jumlah_tabungan_bulan` values must match TF Keras within `< 1e-5` and sum to `1.0` with finite outputs (pinned in Task 1).

---

## File Structure Map

| Service | Action | Path | Responsibility |
|---|---|---|---|
| `ai-service` | Create | `scripts/export_risk_weights.py` | One-time deterministic extractor from `risk_profile_v1.keras` → `.npz` + arch JSON |
| `ai-service` | Create | `app/models/risk_profile_v1_weights.npz` & `risk_profile_v1_arch.json` | Exported Model 3 weights & topology for TF-free NumPy inference |
| `ai-service` | Create | `app/utils/debt_utils.py` | Defensive unpaid-debt filter & monthly DTI burden calculation |
| `ai-service` | Modify | `app/utils/preprocessor.py`, `app/services/risk_predictor.py`, `app/main.py` | Pure-NumPy `RiskProfileNumPyModel`, clean startup without TF |
| `ai-service` | Modify | `app/utils/llm_client.py`, `app/services/insight_generator.py` | Non-blocking `asyncio.to_thread` Gemini (`system_instruction`) & Groq calls; fix `"CEAMIS"` typo |
| `ai-service` | Modify | `app/utils/supabase_client.py`, `app/utils/prompt_builder.py`, `app/api/chatbot.py` | Align Prisma tables (`"FinancialTarget"`, `"FinancialDebt"`), `onboarding_data.goals` fallback, canonical context normalization |
| `ai-service` | Modify | `app/api/spending_cluster.py`, `app/schemas/request_response.py` | Fix `"FinancialDebt"` DTI query; add `HealthScoreResponse.message`, `QuizRequest.force_refresh`, `RecommendationRequest` fields |
| `ai-service` | Modify | `app/api/education.py`, `app/api/recommendation.py` | TTL cache, `extract_json_robust` everywhere, fallback JSON; real non-mock recommendation & critical recovery plan |
| `ai-service` | Modify | `requirements.txt`, `Dockerfile`, `.env.example` | Remove unused bloat, bind `${PORT:-8000}`, document Supabase vars |
| `ai-service` | Create | `tests/test_risk_model_parity.py`, `tests/test_core_ai_endpoints.py`, `tests/test_education_and_recommendation.py` | Parity, endpoint contract, normalization, caching, and fallback tests |
| `backend` | Create | `src/ai/debt-dti.util.ts` | Shared defensive `"FinancialDebt"` DTI helper + `income_source` → `segmen` mapper |
| `backend` | Modify | `src/ai/ai.controller.ts`, `src/ai/ai.service.ts` | Unified 10-route AI proxy, real `segmen` & DTI, persist `label` & `risk_profile`, multi-turn `chat` (65s timeout) |
| `backend` | Modify | `src/warnings/warnings.controller.ts`, `src/warnings/warnings.service.ts`, `src/main.ts` | 24h warning deduplication + `wants_high`/`dti_high` rules; multi-origin `FRONTEND_URL` CORS |
| `backend` | Create | `src/ai/ai.service.spec.ts`, `src/warnings/warnings.service.spec.ts` | Jest unit tests for proxy routing, segmen/DTI logic, and warning deduplication |
| `frontend` | Create | `src/lib/financialMetrics.ts` | Shared client-side transaction ratio & defensive debt DTI calculator |
| `frontend` | Modify | `src/lib/api.ts` | Unified NestJS client adding `predictRiskProfile`, `education/*`, `getRecommendation`, multi-turn `chat`, `warningsApi.generate` |
| `frontend` | Modify | `src/app/dashboard/debt/page.tsx` | Hydrate from `getDebts` before saving (fixes empty-storage DB wipe) |
| `frontend` | Modify | `src/app/dashboard/page.tsx`, `src/app/dashboard/planning/page.tsx` | Real `dti_ratio` forwarding, remove warning card lock; proxy Risk Profile, fix `useCallback` deps, merge `ceamis_risk_answers`, sync `UserContext` |
| `frontend` | Modify | `src/app/dashboard/chatbot/page.tsx`, `src/components/layout/FloatingChatWidget.tsx` | Switch to `aiApi.chat` (remove direct FastAPI URL), pass real `risk_profile` & decimal ratios, fix `useCallback` deps |
| `frontend` | Modify | `src/components/layout/Sidebar.tsx`, `src/app/dashboard/education/{page.tsx,[id]/page.tsx,quiz/[id]/page.tsx}`, `src/app/dashboard/warnings/page.tsx` | Always-accessible Warnings nav; 12-module AI Education + Weekly Insight + soft progression + Prisma fallback; live Warnings + AI Recommendations (zero mocks) |
| Repo Root | Modify / Create | `.gitignore`, `frontend/.env.example`, `docs/DEPLOY-INDEPENDENT.md` | Untrack `.env*`, add templates, independent deploy walkthrough |

---

### Task 1: Model 3 Lightweight NumPy Export & TF-Free Runtime (`ai-service`)

**Files:**
- Create: `ai-service/scripts/export_risk_weights.py`
- Create: `ai-service/app/models/risk_profile_v1_weights.npz` (generated by script)
- Create: `ai-service/app/models/risk_profile_v1_arch.json` (generated by script)
- Modify: `ai-service/app/utils/preprocessor.py`
- Modify: `ai-service/app/services/risk_predictor.py`
- Modify: `ai-service/app/main.py`
- Modify: `ai-service/requirements.txt`
- Modify: `ai-service/Dockerfile`
- Test: `ai-service/tests/test_risk_model_parity.py`

**Interfaces:**
- Produces:
  - `RiskProfileNumPyModel.predict(self, X: np.ndarray, verbose: int = 0) -> np.ndarray` returning shape `(N, 3)` float32 probabilities summing to `1.0`.
  - `load_risk_artifacts() -> tuple[RiskProfileNumPyModel, Any, list[str]]` in `ai-service/app/utils/preprocessor.py` (works without TensorFlow installed).
  - `risk_predictor.predict_risk(input_dict: dict) -> np.ndarray` returning shape `(3,)` probabilities.

- [ ] **Step 1: Write the failing parity & TF-free runtime test**

Create `ai-service/tests/test_risk_model_parity.py` with tests:
```python
import os
import sys
import numpy as np
import pytest

def test_risk_model_parity_random_and_extreme():
    """Verify NumPyRiskModel matches risk_profile_v1.keras within <1e-5 on random + boundary inputs."""
    tf = pytest.importorskip("tensorflow")
    from app.utils.preprocessor import load_risk_artifacts, RiskProfileNumPyModel
    # Load original keras model with custom RiskProfileAttentionLayer (compile=False)
    # Generate 100 seeded random vectors + 6 boundary vectors (all zeros, negative saving_rate,
    # dti_ratio=1.0, extreme high/low scaled values, boolean flags all 0/1)
    # Scale with scaler_risk.pkl and compare keras_model.predict(X_scaled) vs numpy_model.predict(X_scaled)
    # Assert: max_abs_diff < 1e-5, 100% argmax match, all finite, row sums within 1e-5 of 1.0

def test_load_risk_artifacts_works_without_tensorflow(monkeypatch):
    """Ensure load_risk_artifacts does not import tensorflow and predicts valid probabilities."""
    monkeypatch.setitem(sys.modules, "tensorflow", None)
    # Reset singleton and call load_risk_artifacts(); predict sample dict via risk_predictor
    # Assert: proba.shape == (3,), np.all(np.isfinite(proba)), abs(proba.sum() - 1.0) < 1e-5
```

- [ ] **Step 2: Run test to verify it fails**

Run (from `ai-service/`): `python -m pytest tests/test_risk_model_parity.py -v`
Expected: FAIL (`ImportError: cannot import name 'RiskProfileNumPyModel'`).

- [ ] **Step 3: Implement `ai-service/scripts/export_risk_weights.py` and run export**

Implement `export_weights(keras_path: str, npz_path: str, arch_path: str) -> None`:
- Loads `app/models/risk_profile_v1.keras` using `RiskProfileAttentionLayer` (`compile=False`).
- Inspects every non-Input/non-Dropout layer in topological order and serializes:
  - `RiskProfileAttentionLayer`: `kernel`, `bias`, `activation` (`relu`)
  - `Dense`: `kernel`, `bias`, `activation` (`linear` / `relu` / `softmax`)
  - `BatchNormalization`: `gamma`, `beta`, `moving_mean`, `moving_variance`, `epsilon`
  - `Activation`: `activation` name
- Saves weight arrays into `app/models/risk_profile_v1_weights.npz` and ordered layer descriptors into `app/models/risk_profile_v1_arch.json`.
- Run: `python scripts/export_risk_weights.py` (from `ai-service/`). Verify both `.npz` and `.json` files are created.

- [ ] **Step 4: Implement `RiskProfileNumPyModel` in `ai-service/app/utils/preprocessor.py` and update `risk_predictor.py` & `main.py`**

- In `app/utils/preprocessor.py`:
  - Remove top-level TensorFlow import entirely (zero `import tensorflow`).
  - Resolve `BASE` relative to `Path(__file__).resolve().parent.parent / "models"` so loading works regardless of working directory.
  - Implement `RiskProfileNumPyModel(weights_path, arch_path)` executing exact inference forward pass:
    - Attention layer: `w = softmax(x, axis=-1); attended = x * w; out = activation(attended @ kernel + bias)`
    - Dense: `out = activation(x @ kernel + bias)` (supporting `relu`, `softmax`, `linear`)
    - BatchNorm: `gamma * (x - moving_mean) / np.sqrt(moving_variance + epsilon) + beta`
    - Activation: `relu` (`np.maximum(0.0, x)`) or numerically stable `softmax` (`exp(x - max(x)) / sum`).
  - Update `load_risk_artifacts()` to load `RiskProfileNumPyModel`, `scaler_risk.pkl`, and `feature_columns_risk.pkl`.
- In `app/main.py`: remove misleading TF fallback comment/dead `hs_fallback` branch around `health_score` (it is pure formula) and update `root()` metadata (`model_3_risk_profile`: `"real ✅ (97.16% acc, NumPy runtime)"`).
- In `ai-service/requirements.txt`: keep lightweight runtime pins (`fastapi`, `uvicorn[standard]`, `pydantic`, `pydantic-settings`, `python-dotenv`, `python-multipart`, `httpx`, `scikit-learn`, `joblib`, `numpy`, `pandas`, `google-genai`, `groq`); remove unused `openai`.
- In `ai-service/Dockerfile`: update `CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000}"]`.

- [ ] **Step 5: Run parity & TF-free tests to verify they pass**

Run (from `ai-service/`): `python -m pytest tests/test_risk_model_parity.py -v`
Expected: PASS (both tests green, `max_abs_diff < 1e-5`).

- [ ] **Step 6: Commit**

```bash
git add ai-service/scripts/export_risk_weights.py ai-service/app/models/risk_profile_v1_weights.npz ai-service/app/models/risk_profile_v1_arch.json ai-service/app/utils/preprocessor.py ai-service/app/services/risk_predictor.py ai-service/app/main.py ai-service/requirements.txt ai-service/Dockerfile ai-service/tests/test_risk_model_parity.py
git commit -m "feat(ai-service): export Model 3 to pure-NumPy runtime and harden Dockerfile"
```

---

### Task 2: AI Service Core Reliability — Non-Blocking LLM, Context Alignment & Model 1/2 Fixes (`ai-service`)

**Files:**
- Create: `ai-service/app/utils/debt_utils.py`
- Modify: `ai-service/app/utils/llm_client.py`
- Modify: `ai-service/app/services/insight_generator.py`
- Modify: `ai-service/app/utils/supabase_client.py`
- Modify: `ai-service/app/utils/prompt_builder.py`
- Modify: `ai-service/app/api/chatbot.py`
- Modify: `ai-service/app/api/spending_cluster.py`
- Modify: `ai-service/app/schemas/request_response.py`
- Test: `ai-service/tests/test_core_ai_endpoints.py`

**Interfaces:**
- Produces:
  - `is_unpaid_liability(debt: dict) -> bool` and `compute_monthly_dti(debts: list[dict], monthly_income: float, today: date | None = None) -> float` in `app/utils/debt_utils.py`.
  - `normalize_financial_context(ctx: dict) -> dict` in `app/utils/prompt_builder.py` (canonical keys: `user_name`, `segmen`, `health_score`, `health_label`, `cluster_label`, `risk_profile`, `income_avg`, `saving_rate`, `wants_ratio`, `impulsive_ratio`, `budget_adherence`, `dti_ratio`, `active_goals`, `top_cut_categories`, `streak_count`).
  - `HealthScoreResponse` includes `message: str = ""`.
  - `call_llm(system_prompt: str, messages: list) -> str` runs blocking Gemini/Groq SDKs via `asyncio.to_thread` with native Gemini `system_instruction`.

- [ ] **Step 1: Write failing tests covering Review Focus #1 & #2 and core endpoints**

Create `ai-service/tests/test_core_ai_endpoints.py` testing:
1. `test_debt_dti_indonesian_and_zero_income`: verifies `compute_monthly_dti` counts `type="utang"`/`"hutang"`/`"payable"` with `status="belum_lunas"`/`"jatuh_tempo"`/`"unpaid"`, ignores `"piutang"` and `"lunas"`/`"paid"`, computes `amount / max(1, ceil(days/30))` for future `dueDate` and `amount / 3` for overdue/null `dueDate`, caps at `1.0`, and returns `0.0` when `monthly_income <= 0`.
2. `test_prompt_builder_normalizes_mixed_keys_and_scales`: passes `{"username": "Raka", "monthly_income": 4000000, "saving_rate_pct": 25, "wants_ratio": 35, "risk_profile": None}` to `build_system_prompt`, asserting output contains `"RAKA"`, `"25.0%"` (NOT `"2500.0%"`), `"35.0%"`, `"Rp 4,000,000"`, and `"belum diketahui"`.
3. `test_health_score_response_includes_message`: POST `/api/v1/predict/health-score` asserts HTTP 200 and non-empty `message` field.
4. `test_supabase_client_maps_prisma_tables_and_goals_fallback`: monkeypatches `httpx.AsyncClient.get` returning `user_profiles`, `transactions`, `onboarding_data` (with `income_source="uang_saku"`, `goals=["dana_darurat"]`), empty `"FinancialTarget"`, and `"FinancialDebt"` (`utang`/`belum_lunas`); asserts `user_name`, `segmen == "A"`, `cluster_label`, derived `health_label`, `dti_ratio > 0`, and fallback `active_goals` populated from `onboarding_data.goals`.
5. `test_llm_client_uses_system_instruction_and_to_thread`: monkeypatches `gemini_client.models.generate_content` and verifies `config.system_instruction == system_prompt`, no fake `"Baik, saya mengerti"` turn in `contents`, and executes asynchronously without blocking.
6. `test_dashboard_insight_prompt_uses_ceamis_brand`: inspects `insight_generator.py` prompt string sent to mocked `call_llm` asserting `"CEAMIS"` present and `"CIAMIS"` absent.

- [ ] **Step 2: Run tests to verify they fail**

Run (from `ai-service/`): `python -m pytest tests/test_core_ai_endpoints.py -v`
Expected: FAIL across all 6 tests.

- [ ] **Step 3: Implement `debt_utils.py`, `llm_client.py`, `insight_generator.py`, `supabase_client.py`, `prompt_builder.py`, `spending_cluster.py`, `chatbot.py`, and `request_response.py`**

- Create `app/utils/debt_utils.py` implementing `is_unpaid_liability(debt)` and `compute_monthly_dti(debts, monthly_income, today=None)` per Global Constraints & Spec §5.2.
- Update `app/utils/llm_client.py`:
  - Lazy-init or guard clients when API key is missing so import never crashes in tests.
  - In `call_gemini`: pass `system_instruction=system_prompt` in `types.GenerateContentConfig`; pass real `messages` history only; invoke `await asyncio.to_thread(gemini_client.models.generate_content, ...)`.
  - In `call_groq`: invoke `await asyncio.to_thread(groq_client.chat.completions.create, ...)`.
  - Add optional `raise_on_failure: bool = False` param to `call_llm` so callers like `education.py` can catch failure and serve structured fallback JSON (`is_mock=True`) instead of trying to `json.loads()` an Indonesian apology string!
- Update `app/services/insight_generator.py`: change `"CIAMIS"` → `"CEAMIS"`.
- Update `app/schemas/request_response.py`: add `message: str = ""` to `HealthScoreResponse`.
- Update `app/utils/supabase_client.py`:
  - Query `user_profiles`, `transactions`, `onboarding_data`, `FinancialTarget` (`/rest/v1/FinancialTarget`, PascalCase unquoted), and `FinancialDebt` (`/rest/v1/FinancialDebt`, PascalCase unquoted).
  - Map `user_name` (from `name`), `cluster_label` (from `label`), `health_label` (derived via `score_to_health_label(health_score)`: `>=85 Excellent`, `>=70 Sehat`, `>=55 Cukup`, `>=40 Waspada`, `<40 Kritis`), `segmen` (`uang_saku`→`"A"`, `gaji`/`freelance`/`bisnis`→`"B"`, else `"C"`).
  - Fallback `income_avg` to `onboarding_data.income` when no income transactions exist this month.
  - Fallback `active_goals` to `onboarding_data.goals` (mapped to `{"goal_name": g, "target_amount": 0, "months_left": 0}`) when `"FinancialTarget"` has 0 rows.
  - Compute `dti_ratio` using `compute_monthly_dti(debts, income_avg)`.
- Update `app/utils/prompt_builder.py`: implement `normalize_financial_context(ctx)` called at top of `build_system_prompt(ctx)` harmonizing `username`→`user_name`, `monthly_income`→`income_avg`, `saving_rate_pct`/`wants_ratio_pct` (and any `> 1.0` percent ratios) → `0–1` decimals, and defaulting `None` strings to `"belum diketahui"`.
- Update `app/api/chatbot.py`: merge `normalize_financial_context(frontend_ctx)` with `db_ctx` (keeping non-empty DB values overriding frontend fallback).
- Update `app/api/spending_cluster.py`: replace `debt_records` query with `FinancialDebt` (`params={"userId": f"eq.{user_id}", "select": "amount,type,status,dueDate"}`) and compute `dti_ratio_raw` via `compute_monthly_dti`.

- [ ] **Step 4: Run tests to verify they pass**

Run (from `ai-service/`): `python -m pytest tests/test_core_ai_endpoints.py -v`
Expected: PASS (all 6 tests green).

- [ ] **Step 5: Commit**

```bash
git add ai-service/app/utils/debt_utils.py ai-service/app/utils/llm_client.py ai-service/app/services/insight_generator.py ai-service/app/utils/supabase_client.py ai-service/app/utils/prompt_builder.py ai-service/app/api/chatbot.py ai-service/app/api/spending_cluster.py ai-service/app/schemas/request_response.py ai-service/tests/test_core_ai_endpoints.py
git commit -m "fix(ai-service): make LLM async, align Prisma/Supabase context, fix DTI and health message"
```

---

### Task 3: AI Service Adaptive Education Caching & Non-Mock Recommendation Engine (`ai-service`)

**Files:**
- Modify: `ai-service/app/schemas/request_response.py`
- Modify: `ai-service/app/api/education.py`
- Modify: `ai-service/app/api/recommendation.py`
- Test: `ai-service/tests/test_education_and_recommendation.py`

**Interfaces:**
- Consumes: `call_llm(..., raise_on_failure=True)` from Task 2.
- Produces:
  - `QuizRequest` accepts `user_id: str` and `force_refresh: bool = False`.
  - `GET /api/v1/education/modules` → `ModuleListResponse` (12 modules across 3 levels).
  - `POST /api/v1/education/modules/{module_id}/content` → cached 24h per `module_id`, resilient JSON extraction + curriculum fallback (`is_mock=True` only on LLM failure).
  - `POST /api/v1/education/modules/{module_id}/quiz` → cached 6h per `module_id` (bypassed when `force_refresh=True`), resilient JSON extraction + fallback (`is_mock=True` only on LLM failure).
  - `POST /api/v1/education/insight/weekly` → cached 24h per `(iso_year, iso_week, health_bucket)` + fallback (`is_mock=True` only on LLM failure).
  - `RecommendationRequest` adds optional `dti_ratio: float = 0.0`, `monthly_income: float = 0.0`; `POST /api/v1/predict/recommendation` returns `is_mock=False` with income-grounded `potential_saving` and concrete 3-step `recovery_plan` when `health_score < 40`.

- [ ] **Step 1: Write failing tests covering Review Focus #3, caching, and non-mock recommendations**

Create `ai-service/tests/test_education_and_recommendation.py` testing:
1. `test_education_content_caches_within_ttl_and_parses_fenced_json`: mocks `call_llm` returning prose + ` ```json ... ``` `; calls `/api/v1/education/modules/M01/content` twice; asserts both return HTTP 200, `is_mock == False`, exact sections parsed, and `call_llm` invoked only **once**.
2. `test_education_quiz_force_refresh_bypasses_cache`: calls `/api/v1/education/modules/M01/quiz` twice with `force_refresh=False` (`call_llm` called once), then once with `force_refresh=True` (`call_llm` called twice).
3. `test_education_malformed_json_and_outage_fallback`: mocks `call_llm` raising `RuntimeError("quota")` and returning `"not json at all"` on `/content`, `/quiz`, and `/insight/weekly`; asserts HTTP 200 with valid schema, non-empty sections/questions/weekly_insight, and `is_mock == True`.
4. `test_weekly_insight_caches_by_health_bucket`: calls `/insight/weekly` twice with `health_score=30` and `health_score=35` (same `"critical"` bucket → `call_llm` called once), then `health_score=80` (`"healthy"` bucket → `call_llm` called twice).
5. `test_recommendation_real_savings_and_critical_recovery`: calls `POST /api/v1/predict/recommendation` with `health_score=32`, `wants_ratio=0.45`, `saving_rate=0.05`, `dti_ratio=0.35`, `monthly_income=4000000`, `most_spent_category="F&B"`, `active_goals=["Dana Darurat"]`; asserts `is_mock == False`, `potential_saving == 600000.0` (`(0.45 - 0.30) * 4000000`), DTI recommendation included, and non-empty `recovery_plan` & `warning_message`.

- [ ] **Step 2: Run tests to verify they fail**

Run (from `ai-service/`): `python -m pytest tests/test_education_and_recommendation.py -v`
Expected: FAIL.

- [ ] **Step 3: Implement TTL cache + fallbacks in `education.py` and real engine in `recommendation.py`**

- In `app/schemas/request_response.py`:
  - Add `force_refresh: bool = False` to `QuizRequest`.
  - Add `dti_ratio: float = 0.0` and `monthly_income: float = 0.0` to `RecommendationRequest`; set `RecommendationResponse.is_mock: bool = False`.
- In `app/api/education.py`:
  - Add lightweight TTL cache helper (`_cache_get(store, key, ttl_sec)` / `_cache_set(store, key, val)` + `clear_education_caches()` for tests) with `CONTENT_TTL = 86400`, `QUIZ_TTL = 21600`, `INSIGHT_TTL = 86400`.
  - Use `extract_json_robust` in `/content`, `/quiz`, and `/insight/weekly`.
  - Call `await call_llm(system_prompt, messages, raise_on_failure=True)` inside `try`; on `Exception` or invalid/empty parsed fields, return deterministic curriculum-grounded fallback response (`is_mock=True`) without caching the fallback.
  - Bucket `health_score` into `"critical"` (`<40`), `"watch"` (`40–69`), `"healthy"` (`>=70`), or `"general"`.
- In `app/api/recommendation.py`:
  - Compute real rupiah `potential_saving` using `base_income = request.monthly_income if request.monthly_income > 0 else 3000000.0`.
  - Generate prioritized items for: (1) `wants_ratio > 0.30` (cut excess wants in `most_spent_category`, saving `(wants_ratio - 0.30) * base_income`), (2) `saving_rate < 0.15` (target gap toward 15%), (3) `dti_ratio > 0.30` (debt avalanche/consolidation), (4) `active_goals` acceleration if saving rate healthy, or maintenance praise when all metrics healthy.
  - When `health_score < 40`, generate a concrete 3-step `recovery_plan` and `warning_message` (optional LLM polish via `call_llm(..., raise_on_failure=True)` with immediate deterministic 3-step fallback so it never hangs or fails). Always return `is_mock=False`.

- [ ] **Step 4: Run full `ai-service` test suite**

Run (from `ai-service/`): `python -m pytest tests/ -v`
Expected: PASS (all tests across Tasks 1–3 green).

- [ ] **Step 5: Commit**

```bash
git add ai-service/app/schemas/request_response.py ai-service/app/api/education.py ai-service/app/api/recommendation.py ai-service/tests/test_education_and_recommendation.py
git commit -m "feat(ai-service): add education TTL caching/fallbacks and non-mock recommendation engine"
```

---

### Task 4: NestJS Unified AI Proxy, Debt DTI, Segmen Fix & Deduplicated Warnings (`backend`)

**Files:**
- Create: `backend/src/ai/debt-dti.util.ts`
- Modify: `backend/src/ai/ai.controller.ts`
- Modify: `backend/src/ai/ai.service.ts`
- Modify: `backend/src/warnings/warnings.controller.ts`
- Modify: `backend/src/warnings/warnings.service.ts`
- Modify: `backend/src/main.ts`
- Test: `backend/src/ai/ai.service.spec.ts`
- Test: `backend/src/warnings/warnings.service.spec.ts`

**Interfaces:**
- Consumes: All 10 FastAPI endpoints from Tasks 1–3.
- Produces (NestJS HTTP endpoints under `/api/v1`):
  - `POST /ai/health-score` (computes real `segmen` from `onboarding_data.income_source` & real `dti_ratio` from `"FinancialDebt"`, persists `health_score` & `warning_triggered`).
  - `POST /ai/spending-cluster` (body: `{ user_id: string }`, persists `user_profiles.label`).
  - `POST /ai/risk-profile` (body: `{ user_id?: string, ...20 RiskProfile features }`, persists `user_profiles.risk_profile`).
  - `POST /ai/dashboard-insight`
  - `POST /ai/chat` (body: `{ user_id, messages?: ChatMessage[], message?: string, financial_context?: object, context?: object }`, 65s timeout, returns `{ reply, triggered, suggestions, is_mock }`).
  - `GET /ai/education/modules`
  - `POST /ai/education/modules/:moduleId/content` (body: `{ user_id: string }`)
  - `POST /ai/education/modules/:moduleId/quiz` (body: `{ user_id: string, force_refresh?: boolean }`)
  - `POST /ai/education/insight/weekly` (body: `{ user_id: string, financial_context?: object }`)
  - `POST /ai/recommendation` (body: `RecommendationPayload`)
  - `POST /warnings/generate` (accepts optional `wants_ratio?: number`, `dti_ratio?: number`; deduplicates unresolved warnings by `type` within 24h).

- [ ] **Step 1: Write failing Jest tests covering Review Focus #1 & #4 and proxy behavior**

Create `backend/src/ai/ai.service.spec.ts` testing:
1. `mapIncomeSourceToSegmen` maps `"uang_saku"` → `"A"`, `"gaji"`/`"freelance"`/`"bisnis"` → `"B"`, unknown → `"C"`.
2. `computeMonthlyDti` handles Indonesian (`utang`/`belum_lunas`/`jatuh_tempo`) + English (`payable`/`unpaid`), ignores `piutang`/`lunas`/`paid`, returns `0` when `monthlyIncome <= 0`.
3. `getHealthScore` reads `onboarding_data.income_source` and `"FinancialDebt"`, forwards derived `segmen` and computed `dti_ratio` to FastAPI `/api/v1/predict/health-score`.
4. `getSpendingCluster` updates `user_profiles.label` when FastAPI succeeds (`is_mock: false`).
5. `predictRiskProfile` forwards the 20 feature fields (excluding `user_id`) to FastAPI `/api/v1/predict/risk-profile` and persists `user_profiles.risk_profile` when `user_id` is given.
6. `chat` forwards full multi-turn `messages` array & `financial_context` with `65_000` timeout, and supports legacy `{ message, context }`.
7. Education & recommendation proxies forward to the exact FastAPI paths.

Create `backend/src/warnings/warnings.service.spec.ts` testing:
1. `generateWarnings` fires `health_score`, `impulsif`, `wants_high` (`> 0.40`), and `dti_high` (`> 0.30`).
2. `generateWarnings` skips inserting a warning if an unresolved warning of the same `type` already exists within the last 24 hours (Review Focus #4).

- [ ] **Step 2: Run Jest tests to verify they fail**

Run (from `backend/`): `npx jest src/ai/ai.service.spec.ts src/warnings/warnings.service.spec.ts`
Expected: FAIL.

- [ ] **Step 3: Implement `debt-dti.util.ts`, update `ai.controller.ts`, `ai.service.ts`, `warnings.controller.ts`, `warnings.service.ts`, and `main.ts`**

- Create `backend/src/ai/debt-dti.util.ts` exporting `mapIncomeSourceToSegmen(incomeSource?: string | null): 'A' | 'B' | 'C'`, `isUnpaidLiability(debt)`, and `computeMonthlyDti(debts, monthlyIncome, now?)`.
- Update `backend/src/ai/ai.controller.ts` & `ai.service.ts`:
  - Fix `getHealthScore` to fetch `onboarding_data` (`income, monthly_expense, savings_ratio, income_source`) and `.from('FinancialDebt')` (`userId = user_id`, PascalCase unquoted), use `mapIncomeSourceToSegmen` and `computeMonthlyDti` (when `payload.dti_ratio` is unset or `0`).
  - Clean up `getSpendingCluster` body to `{ user_id: string }` and persist `user_profiles.label` on non-mock success.
  - Add `predictRiskProfile`, `getEducationModules`, `getEducationContent`, `getEducationQuiz`, `getWeeklyInsight`, `getRecommendation`.
  - Upgrade `chat` to accept multi-turn `messages` + `financial_context` (with legacy single `message`/`context` fallback) and `timeout: 65_000`.
- Update `backend/src/warnings/warnings.controller.ts` & `warnings.service.ts`:
  - Accept optional `wants_ratio?: number` and `dti_ratio?: number` on `POST /warnings/generate`.
  - Query existing unresolved warnings for `user_id` created in last 24h; build `existingTypes = new Set(recent.map(w => w.type))` and skip inserting any candidate whose `type` is already in `existingTypes`.
  - Add rules: `wants_ratio > 0.40` (`type: 'wants_high'`, `severity: 'medium'`) and `dti_ratio > 0.30` (`type: 'dti_high'`, `severity: 'high'`).
- Update `backend/src/main.ts`: parse comma-separated `process.env.FRONTEND_URL` into an array of trimmed origins merged with `http://localhost:3000` and `http://127.0.0.1:3000`.

- [ ] **Step 4: Run Jest tests and TypeScript build**

Run (from `backend/`): `npx jest src/ai/ai.service.spec.ts src/warnings/warnings.service.spec.ts; npm run build`
Expected: PASS (all tests green, `nest build` exits 0).

- [ ] **Step 5: Commit**

```bash
git add backend/src/ai/debt-dti.util.ts backend/src/ai/ai.controller.ts backend/src/ai/ai.service.ts backend/src/ai/ai.service.spec.ts backend/src/warnings/warnings.controller.ts backend/src/warnings/warnings.service.ts backend/src/warnings/warnings.service.spec.ts backend/src/main.ts
git commit -m "feat(backend): unify 10 AI proxy routes, fix segmen/DTI, and deduplicate warnings"
```

---

### Task 5: Frontend Shared API Client, Metrics Helper, Dashboard, Debt & Planning Wiring (`frontend`)

**Files:**
- Create: `frontend/src/lib/financialMetrics.ts`
- Modify: `frontend/src/lib/api.ts`
- Modify: `frontend/src/app/dashboard/debt/page.tsx`
- Modify: `frontend/src/app/dashboard/page.tsx`
- Modify: `frontend/src/app/dashboard/planning/page.tsx`

**Interfaces:**
- Consumes: NestJS `/api/v1/ai/*` and `/api/v1/warnings/*` routes from Task 4.
- Produces:
  - `computeTransactionMetrics(transactions, debts?, fallbackIncome?)` in `frontend/src/lib/financialMetrics.ts` returning `{ totalIncome, totalExpense, sisaSaldo, savingRate, savingsRatioPct, wantsRatio, wantsRatioPct, impulsiveRatio, budgetAdherence, dtiRatio, mostSpentCategory }`.
  - `isUnpaidLiability(debt)` & `computeMonthlyDtiFromDebts(debts, monthlyIncome)` in `frontend/src/lib/financialMetrics.ts`.
  - Complete `aiApi` in `frontend/src/lib/api.ts`: `getHealthScore`, `getSpendingCluster`, `predictRiskProfile`, `getDashboardInsight`, `chat` (multi-turn), `getEducationModules`, `getEducationContent`, `getEducationQuiz`, `getWeeklyInsight`, `getRecommendation`; and `warningsApi.generate`.

- [ ] **Step 1: Create `frontend/src/lib/financialMetrics.ts` and expand `frontend/src/lib/api.ts`**

- Implement `financialMetrics.ts` with exact shared ratio math (`savingRate`, `wantsRatio`, `impulsiveRatio`, `budgetAdherence`, `mostSpentCategory`) plus defensive Indonesian/English `isUnpaidLiability` and `computeMonthlyDtiFromDebts` matching `backend/src/ai/debt-dti.util.ts`.
- Update `frontend/src/lib/api.ts`:
  - Upgrade `ChatPayload` to `{ user_id: string; messages: { role: 'user' | 'assistant'; content: string }[]; financial_context?: Record<string, any> }` and `ChatResult` to `{ reply: string; triggered?: string; suggestions?: string[]; is_mock?: boolean }`.
  - Add `predictRiskProfile`, `getEducationModules`, `getEducationContent`, `getEducationQuiz`, `getWeeklyInsight`, `getRecommendation` methods + TypeScript response interfaces matching Spec §5.1.
  - Add `warningsApi.generate(payload)` calling `POST /warnings/generate`.

- [ ] **Step 2: Fix `debt/page.tsx` DB hydration bug**

- In `frontend/src/app/dashboard/debt/page.tsx`:
  - Hydrate existing debts from `getDebts(userData.id)` on mount (merging with `localStorage` and transaction-restored entries) **before** setting `isLoaded = true`, so opening `/dashboard/debt` on a new browser never runs `saveDebts(userData.id, [])` and wipes existing DB debts.

- [ ] **Step 3: Update `dashboard/page.tsx` & `planning/page.tsx`**

- In `frontend/src/app/dashboard/page.tsx`:
  - Use `computeTransactionMetrics(transactions)` and extract `computedDti = healthRes.component_scores?.dti_ratio?.raw ?? 0` from `aiApi.getHealthScore(...)`, passing `computedDti` into `aiApi.getDashboardInsight(...)` instead of hardcoded `dti_ratio: 0`.
  - Remove the `warningOnly && !userData.warningTriggered` card lock so authenticated users can always click the Warnings feature card (Spec §5.7 Option A).
- In `frontend/src/app/dashboard/planning/page.tsx`:
  - Replace direct `fetch(${NEXT_PUBLIC_AI_SERVICE_URL}/api/v1/predict/risk-profile)` with `aiApi.predictRiskProfile({ user_id: userData.id, ...payload })`.
  - Fix `fetchRiskProfile`'s `useCallback` dependencies (`[userData.id, userData.healthScore, isGuest, transactions, updateUserData]`) so it never reads stale closures.
  - Replace `d.type === "hutang" && d.status === "unpaid"` with `computeMonthlyDtiFromDebts(savedDebts, inc)`.
  - Read onboarding psychology answers (`SELFCONTROL_1`, `SCFHORIZON`, `FINGOALS`) by merging Prisma `cachedRisk.answers` with `localStorage.getItem("ceamis_risk_answers")`.
  - Call `updateUserData({ riskProfile: data.risk_profile })` upon prediction so Dashboard & Chatbot immediately get the real `risk_profile`.

- [ ] **Step 4: Verify TypeScript compilation**

Run (from `frontend/`): `npx tsc --noEmit`
Expected: Exit code 0 (zero TypeScript errors).

- [ ] **Step 5: Commit**

```bash
git add frontend/src/lib/financialMetrics.ts frontend/src/lib/api.ts frontend/src/app/dashboard/debt/page.tsx frontend/src/app/dashboard/page.tsx frontend/src/app/dashboard/planning/page.tsx
git commit -m "feat(frontend): unify API client, fix debt hydration, dashboard DTI, and planning risk proxy"
```

---

### Task 6: Frontend Chatbot CAMI & Floating Widget Unification (`frontend`)

**Files:**
- Modify: `frontend/src/app/dashboard/chatbot/page.tsx`
- Modify: `frontend/src/components/layout/FloatingChatWidget.tsx`

**Interfaces:**
- Consumes: `aiApi.chat` from Task 5, `computeTransactionMetrics` from Task 5.
- Produces: Zero direct FastAPI fetches across both chat surfaces; canonical decimal `financial_context` including real `userData.riskProfile`.

- [ ] **Step 1: Inspect remaining lines of `chatbot/page.tsx` and `FloatingChatWidget.tsx`**

Read the `fetch(...)` and `financial_context` blocks in both files so no subtle state or localization hook is missed.

- [ ] **Step 2: Update `chatbot/page.tsx` and `FloatingChatWidget.tsx`**

- Replace direct `fetch(${AI_URL}/api/v1/chat, ...)` in both files with `aiApi.chat({ user_id: userData.id || "guest", messages: historyPayload, financial_context })`.
- Build `financial_context` using `computeTransactionMetrics(transactions)` with canonical keys: `user_name`, `health_score`, `cluster_label`, `risk_profile: userData.riskProfile || null`, `income_avg`, `saving_rate` (0–1), `wants_ratio` (0–1), `impulsive_ratio`, `budget_adherence`, `top_cut_categories`, `streak_count`.
- Fix `handleSend` `useCallback` dependencies in `chatbot/page.tsx` (`userData.id`, `userData.riskProfile`, `t`, etc.).
- Remove `AI_URL` / `NEXT_PUBLIC_AI_SERVICE_URL` constants from both files.

- [ ] **Step 3: Verify TypeScript compilation and zero direct FastAPI references**

Run (from `frontend/`): `npx tsc --noEmit` and grep `frontend/src` for `NEXT_PUBLIC_AI_SERVICE_URL`.
Expected: `tsc` exits 0; grep returns zero matches across `frontend/src`.

- [ ] **Step 4: Commit**

```bash
git add frontend/src/app/dashboard/chatbot/page.tsx frontend/src/components/layout/FloatingChatWidget.tsx
git commit -m "feat(frontend): route Chatbot CAMI and FloatingChatWidget through NestJS proxy with real context"
```

---

### Task 7: Frontend Adaptive Education (`M01`–`M12`) & Live Warnings/Recommendation Wiring (`frontend`)

**Files:**
- Modify: `frontend/src/components/layout/Sidebar.tsx`
- Modify: `frontend/src/app/dashboard/education/page.tsx`
- Modify: `frontend/src/app/dashboard/education/[id]/page.tsx`
- Modify: `frontend/src/app/dashboard/education/quiz/[id]/page.tsx`
- Modify: `frontend/src/app/dashboard/warnings/page.tsx`

**Interfaces:**
- Consumes: `aiApi.getEducationModules`, `aiApi.getEducationContent`, `aiApi.getEducationQuiz`, `aiApi.getWeeklyInsight`, `aiApi.getRecommendation`, `warningsApi.getAll`, `warningsApi.generate`, `warningsApi.resolve`, `computeTransactionMetrics`, `getDebts`.

- [ ] **Step 1: Remove Warnings sidebar padlock (`Sidebar.tsx`)**

- In `frontend/src/components/layout/Sidebar.tsx`: remove the `isLocked = isWarningItem && !warningTriggered` early-return branch so authenticated users can always navigate to `/dashboard/warnings`. Keep the guest lock (`isGuest && item.guestRestricted`) and render the pulsing pink indicator dot on the Warnings link only when `warningTriggered` is true.

- [ ] **Step 2: Wire Adaptive Education (`education/page.tsx`, `[id]/page.tsx`, `quiz/[id]/page.tsx`)**

- **`education/page.tsx`:**
  - Load 12 AI curriculum modules via `aiApi.getEducationModules()` (grouped cleanly by Beginner/Intermediate/Advanced levels with search filter preserved), falling back to Prisma `getModules()` / `getQuizzes()` if the API throws.
  - Fetch & render an AI **Weekly Insight** Neobrutalism card at the top via `aiApi.getWeeklyInsight(...)` (with loading skeleton and graceful hide on failure), showing `weekly_insight`, `highlight`, `challenge`, and `motivation`.
  - Keep all 12 modules & quizzes freely clickable (Option A), computing soft progression badges: *"Direkomendasikan Berikutnya"* on the first module where `ceamis_quiz_${id}_passed !== "true"`, *"Lulus"* when passed, and *"Perlu Ulang"* when `ceamis_quiz_${id}_completed === "true"` but not passed.
  - Preserve `bookworm` badge unlock (`totalCompleted >= 3`).
- **`education/[id]/page.tsx`:**
  - Detect AI module ID (`/^M\d+$/i`). Call `aiApi.getEducationContent(id, userData.id || "guest")` with loading state & error retry.
  - Map `sections` (`section_title`, `content`, `key_point`) into navigable pages + append a final summary page displaying `summary`, `action_items`, `fun_fact`, and a CTA button to `/dashboard/education/quiz/${id}`. Award `xp_reward` via `addXp` on completion.
  - Keep numeric ID fallback to Prisma `getModulePages(Number(id))`.
- **`education/quiz/[id]/page.tsx`:**
  - Detect AI module ID (`/^M\d+$/i`). Call `aiApi.getEducationQuiz(id, userData.id || "guest", forceRefresh)` and map `correct_idx` → `correctAnswer`.
  - Grade final score percentage against `pass_score` (70% or 75%): display clear Lulus / Belum Lulus banner, per-question `explanation`, a **"Buat Soal Baru (AI)"** button (`force_refresh: true`), set `ceamis_quiz_${id}_passed = "true"` only on pass, and award `xp_reward` via `addXp`.
  - Keep numeric ID fallback to Prisma `getQuizByModule(Number(id))`.

- [ ] **Step 3: Wire Live Warnings & AI Recommendations (`warnings/page.tsx`)**

- Delete static `mockWarnings` and hardcoded `85%` health bar.
- For authenticated users, load debts via `getDebts(userData.id)`, compute live metrics via `computeTransactionMetrics(transactions, debts)`, call `warningsApi.generate(...)` (passing `health_score`, `transactions`, `wants_ratio`, `dti_ratio`), fetch unresolved alerts via `warningsApi.getAll(userData.id)`, and fetch live AI advice via `aiApi.getRecommendation(...)`.
- When `userData.warningTriggered || activeWarnings.length > 0`:
  - Show real `userData.healthScore` (0–100%) on the Wallet Health meter and live severity counts (Critical / Medium / Low).
  - Render active warnings from Supabase with working **"Tandai Selesai"** button calling `warningsApi.resolve(userData.id, warning.id)` (optimistic removal + toast).
  - Render AI **Recovery Plan** (when present) and prioritized **AI Recommendations** list (action, reason, formatted Rp `potential_saving`).
- When safe (`!userData.warningTriggered && activeWarnings.length === 0`):
  - Render the green **"Aman"** status card with real `userData.healthScore` AND a compact **Rekomendasi Proaktif AI** card showing live items from `aiApi.getRecommendation(...)`.

- [ ] **Step 4: Run Frontend production build**

Run (from `frontend/`): `npm run build`
Expected: Next.js build succeeds with exit code 0 and zero TypeScript/lint errors.

- [ ] **Step 5: Commit**

```bash
git add frontend/src/components/layout/Sidebar.tsx frontend/src/app/dashboard/education/page.tsx frontend/src/app/dashboard/education/\[id\]/page.tsx frontend/src/app/dashboard/education/quiz/\[id\]/page.tsx frontend/src/app/dashboard/warnings/page.tsx
git commit -m "feat(frontend): wire AI adaptive education, live warnings/recommendations, and unlock warnings nav"
```

---

### Task 8: Secret Hygiene, Deployment Guide & Full 3-Service Local E2E Verification

**Files:**
- Modify: `.gitignore`
- Modify: `ai-service/.env.example`
- Modify: `backend/.env.example`
- Create: `frontend/.env.example`
- Create: `docs/DEPLOY-INDEPENDENT.md`

**Interfaces:**
- Consumes: All 3 built and tested services from Tasks 1–7.
- Produces: Clean git index free of `.env*` secrets, complete `.env.example` files, step-by-step independent deployment guide (own GitHub repo / HF Spaces / Vercel), and verified local 3-service E2E report.

- [ ] **Step 1: Add `.env` ignore rules, create/update `.env.example` files, and untrack live `.env*` files**

- Append to root `.gitignore`:
  ```gitignore
  # ── Environment Secrets ───────────────────────
  **/.env
  **/.env.*
  !**/.env.example
  ```
- Update `ai-service/.env.example` adding `SUPABASE_URL=` and `SUPABASE_SERVICE_ROLE_KEY=`.
- Verify `backend/.env.example` has all required keys.
- Create `frontend/.env.example` with `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_BACKEND_URL`, `DATABASE_URL` (no `NEXT_PUBLIC_AI_SERVICE_URL`).
- Run `git rm --cached ai-service/.env backend/.env frontend/.env frontend/.env.local` (leaves local files on disk untouched!).
- Verify `git ls-files | Select-String '\.env'` lists **only** `.env.example` files.

- [ ] **Step 2: Write `docs/DEPLOY-INDEPENDENT.md`**

Include crisp, step-by-step Indonesian instructions covering:
1. Optional clean GitHub repo setup (keeping fork vs pushing to a fresh repo under `MTaufiqulhakim`).
2. Rotating previously committed Gemini, Groq, and Supabase keys.
3. Deploying `ai-service/` to `mtaufiqulhakim-ceamis-ai-service.hf.space` (Docker SDK, Secrets list).
4. Creating and deploying `backend/` to a new user-owned HF Space (`mtaufiqulhakim-ceamis-backend.hf.space`, Docker SDK, port `7860`, Secrets list).
5. Deploying `frontend/` on the user's own Vercel account (Root Directory `frontend`, Environment Variables list, updating Backend `FRONTEND_URL` CORS).

- [ ] **Step 3: Run full automated test suites & builds**

1. `ai-service`: `python -m pytest tests/ -v` → all pass.
2. `backend`: `npm test; npm run build` → all pass, build 0 errors.
3. `frontend`: `npm run build` → build 0 errors, grep confirms 0 `NEXT_PUBLIC_AI_SERVICE_URL` in `frontend/src/`.

- [ ] **Step 4: Run live 3-service local E2E smoke test**

Start local `ai-service` (port `8000`, without importing TF), local `backend` (port `3001`, launched with process-level env override `AI_SERVICE_URL=http://localhost:8000` so the local `.env` stays untouched), and verify live HTTP round-trips through NestJS → FastAPI for:
- `GET http://localhost:8000/health`
- `POST http://localhost:3001/api/v1/ai/health-score` (verify real `segmen`, `dti_ratio`, `message`, `is_mock: false`)
- `POST http://localhost:3001/api/v1/ai/spending-cluster` (`{ user_id }`, `is_mock: false`)
- `POST http://localhost:3001/api/v1/ai/risk-profile` (20 features → pure-NumPy inference, `is_mock: false`)
- `POST http://localhost:3001/api/v1/ai/dashboard-insight` (`is_mock: false`)
- `POST http://localhost:3001/api/v1/ai/chat` (multi-turn history, `is_mock: false`)
- `GET http://localhost:3001/api/v1/ai/education/modules` (12 modules)
- `POST http://localhost:3001/api/v1/ai/education/modules/M01/content` (verify 2nd call hits cache fast)
- `POST http://localhost:3001/api/v1/ai/education/modules/M01/quiz` (5 questions)
- `POST http://localhost:3001/api/v1/ai/education/insight/weekly`
- `POST http://localhost:3001/api/v1/ai/recommendation` (`is_mock: false`)
- Stop all local test servers cleanly after smoke verification.

- [ ] **Step 5: Commit final hygiene & deployment guide**

```bash
git add .gitignore ai-service/.env.example backend/.env.example frontend/.env.example docs/DEPLOY-INDEPENDENT.md
git commit -m "chore: untrack .env secrets, add .env.example templates, and add independent deployment guide"
```

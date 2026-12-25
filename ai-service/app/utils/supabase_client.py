# app/utils/supabase_client.py
"""
Supabase client untuk AI Service.
Menggunakan Service Role Key agar bisa read data user tanpa JWT Auth.
Menyelaraskan tabel core Supabase (snake_case) dan tabel Prisma (PascalCase).
"""

from __future__ import annotations

import os
from datetime import date, datetime, timezone

import httpx
from dotenv import load_dotenv

from app.utils.debt_utils import compute_monthly_dti

load_dotenv()

SUPABASE_URL = os.getenv("SUPABASE_URL", "")
SERVICE_KEY = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "")


def build_supabase_headers(key: str | None = None) -> dict[str, str]:
    """Build PostgREST headers supporting both modern `sb_secret_`/`sb_publishable_` and legacy JWT keys."""
    token = key if key is not None else SERVICE_KEY
    headers = {
        "apikey": token,
        "Content-Type": "application/json",
    }
    # Modern opaque keys (sb_secret_ / sb_publishable_) are NOT JWTs and fail if placed in Authorization: Bearer
    if token and not token.startswith(("sb_secret_", "sb_publishable_")):
        headers["Authorization"] = f"Bearer {token}"
    return headers


_HEADERS = build_supabase_headers(SERVICE_KEY)


def score_to_health_label(score: float | None) -> str:
    if score is None:
        return "belum diketahui"
    if score >= 85:
        return "Excellent"
    if score >= 70:
        return "Sehat"
    if score >= 55:
        return "Cukup"
    if score >= 40:
        return "Waspada"
    return "Kritis"


def map_income_source_to_segmen(income_source: str | None) -> str:
    src = (income_source or "").strip().lower()
    if src == "uang_saku":
        return "A"
    if src in ("gaji", "freelance", "bisnis"):
        return "B"
    return "C"


async def fetch_user_context(user_id: str) -> dict:
    """
    Ambil data keuangan user dari Supabase berdasarkan user_id.
    Menggabungkan:
    - user_profiles     -> user_name, health_score, health_label, cluster_label, risk_profile, streak_count
    - onboarding_data   -> segmen, fallback income_avg, fallback active_goals
    - transactions      -> income_avg, saving_rate, wants_ratio, top_cut_categories
    - FinancialTarget   -> active_goals (fallback ke onboarding_data.goals jika kosong)
    - FinancialDebt     -> dti_ratio (defensive ID/EN unpaid liability matching)
    """
    if not user_id or user_id in ("guest", "") or not SUPABASE_URL or not SERVICE_KEY:
        return {}

    headers = build_supabase_headers(SERVICE_KEY)

    ctx: dict = {}
    onboarding: dict = {}

    async with httpx.AsyncClient(timeout=5.0) as client:
        # ── 1. User Profile ───────────────────────────────────────────────────
        try:
            r = await client.get(
                f"{SUPABASE_URL}/rest/v1/user_profiles",
                headers=headers,
                params={"id": f"eq.{user_id}", "select": "name,health_score,risk_profile,streak,level,label"},
            )
            if r.status_code == 200:
                rows = r.json()
                if rows:
                    p = rows[0]
                    if p.get("name"):
                        ctx["user_name"] = p["name"]
                    if p.get("health_score") is not None:
                        hs = float(p["health_score"])
                        ctx["health_score"] = hs
                        ctx["health_label"] = score_to_health_label(hs)
                    if p.get("label"):
                        ctx["cluster_label"] = p["label"]
                    if p.get("risk_profile"):
                        ctx["risk_profile"] = p["risk_profile"]
                    ctx["streak_count"] = int(p.get("streak") or 0)
        except Exception as e:
            print(f"[WARN] Supabase user_profiles fetch gagal: {e}")

        # ── 2. Onboarding Data (segmen + fallback income & goals) ────────────
        try:
            r = await client.get(
                f"{SUPABASE_URL}/rest/v1/onboarding_data",
                headers=headers,
                params={
                    "user_id": f"eq.{user_id}",
                    "select": "income,monthly_expense,income_source,goals",
                },
            )
            if r.status_code == 200:
                rows = r.json()
                if rows:
                    onboarding = rows[0]
                    ctx["segmen"] = map_income_source_to_segmen(onboarding.get("income_source"))
        except Exception as e:
            print(f"[WARN] Supabase onboarding_data fetch gagal: {e}")

        # ── 3. Transactions bulan ini → income_avg, saving_rate, wants_ratio ─
        try:
            now = datetime.now(timezone.utc)
            start = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0).isoformat()

            r = await client.get(
                f"{SUPABASE_URL}/rest/v1/transactions",
                headers=headers,
                params={
                    "user_id": f"eq.{user_id}",
                    "created_at": f"gte.{start}",
                    "select": "amount,type,category,tag",
                    "limit": "200",
                },
            )
            if r.status_code == 200:
                txs = r.json()
                income = sum(float(t.get("amount") or 0) for t in txs if t.get("type") == "pemasukan")
                expense = sum(float(t.get("amount") or 0) for t in txs if t.get("type") == "pengeluaran")
                wants = sum(float(t.get("amount") or 0) for t in txs if t.get("type") == "pengeluaran" and t.get("tag") == "wants")

                if income <= 0 and onboarding.get("income"):
                    income = float(onboarding["income"])
                    if expense <= 0 and onboarding.get("monthly_expense"):
                        expense = float(onboarding["monthly_expense"])

                ctx["income_avg"] = income
                ctx["saving_rate"] = round((income - expense) / income, 4) if income > 0 else 0.0
                ctx["wants_ratio"] = round(wants / income, 4) if income > 0 else 0.0

                breakdown: dict[str, float] = {}
                for t in txs:
                    if t.get("type") == "pengeluaran":
                        cat = t.get("category") or "Lainnya"
                        breakdown[cat] = breakdown.get(cat, 0.0) + float(t.get("amount") or 0)
                if breakdown:
                    ctx["top_cut_categories"] = sorted(breakdown, key=breakdown.get, reverse=True)[:3]  # type: ignore[arg-type]
        except Exception as e:
            print(f"[WARN] Supabase transactions fetch gagal: {e}")

        if "income_avg" not in ctx and onboarding.get("income"):
            ctx["income_avg"] = float(onboarding["income"])

        # ── 4. FinancialTarget (Prisma PascalCase) + onboarding.goals fallback
        goals_out: list[dict] = []
        try:
            r = await client.get(
                f"{SUPABASE_URL}/rest/v1/FinancialTarget",
                headers=headers,
                params={
                    "userId": f"eq.{user_id}",
                    "select": "name,targetAmount,currentAmount,deadline",
                    "limit": "5",
                },
            )
            if r.status_code == 200:
                goals_raw = r.json()
                today = date.today()
                for g in goals_raw:
                    months_left = 0
                    if g.get("deadline"):
                        try:
                            deadline = date.fromisoformat(str(g["deadline"])[:10])
                            months_left = max(0, (deadline.year - today.year) * 12 + (deadline.month - today.month))
                        except ValueError:
                            months_left = 0
                    goals_out.append({
                        "goal_name": g.get("name") or "Target Tabungan",
                        "target_amount": float(g.get("targetAmount") or 0),
                        "months_left": months_left,
                    })
        except Exception as e:
            print(f"[WARN] Supabase FinancialTarget fetch gagal: {e}")

        if not goals_out and isinstance(onboarding.get("goals"), list):
            for g in onboarding["goals"][:5]:
                if isinstance(g, str) and g.strip():
                    goals_out.append({
                        "goal_name": g.strip(),
                        "target_amount": 0,
                        "months_left": 0,
                    })

        if goals_out:
            ctx["active_goals"] = goals_out

        # ── 5. FinancialDebt (Prisma PascalCase) → DTI ────────────────────────
        try:
            r = await client.get(
                f"{SUPABASE_URL}/rest/v1/FinancialDebt",
                headers=headers,
                params={
                    "userId": f"eq.{user_id}",
                    "select": "amount,type,status,dueDate",
                },
            )
            if r.status_code == 200:
                debts = r.json()
                income_for_dti = float(ctx.get("income_avg") or onboarding.get("income") or 0.0)
                ctx["dti_ratio"] = compute_monthly_dti(debts, income_for_dti)
        except Exception as e:
            print(f"[WARN] Supabase FinancialDebt fetch gagal: {e}")

    return ctx

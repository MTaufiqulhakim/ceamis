# app/api/recommendation.py
"""Personalized financial recommendation & critical recovery plan engine."""

from __future__ import annotations

from fastapi import APIRouter

from app.schemas.request_response import (
    RecommendationItem,
    RecommendationRequest,
    RecommendationResponse,
)
from app.utils.llm_client import call_llm

router = APIRouter()


def _format_rp(amount: float) -> str:
    return f"Rp {round(amount):,.0f}".replace(",", ".")


def _deterministic_recovery_plan(req: RecommendationRequest, base_income: float) -> tuple[str, str]:
    cat = req.most_spent_category or "kategori keinginan terbesar"
    cut_est = max(0.0, (req.wants_ratio - 0.20) * base_income)
    steps = [
        f"1. Bekukan pengeluaran wants (terutama '{cat}') selama 14 hari ke depan untuk menghemat sekitar {_format_rp(cut_est) if cut_est > 0 else '15-25% budget'}.",
        "2. Terapkan aturan 24 jam sebelum checkout e-commerce dan alokasikan dana hanya untuk kebutuhan pokok (needs) serta cicilan wajib.",
    ]
    if req.dti_ratio > 0.30:
        steps.append(
            f"3. Rasio cicilan/utangmu mencapai {req.dti_ratio*100:.0f}% dari pemasukan—prioritaskan pelunasan utang berbunga tertinggi (metode avalanche) dan hentikan paylater baru."
        )
    else:
        steps.append(
            "3. Begitu pemasukan berikutnya masuk, langsung pisahkan minimal 10% ke rekening dana darurat terpisah (pay yourself first)."
        )
    recovery_plan = "\n".join(steps)
    warning_message = (
        f"Health Score kamu berada di {req.health_score:.0f}/100 (Kritis). "
        f"Saatnya aktifkan mode hemat darurat dan kendalikan pengeluaran '{cat}' minggu ini."
    )
    return recovery_plan, warning_message


@router.post("/predict/recommendation", response_model=RecommendationResponse)
async def get_recommendation(request: RecommendationRequest):
    """
    Menghasilkan rekomendasi finansial terpersonalisasi berbasis rasio riil,
    pendapatan bulanan, rasio utang (DTI), dan rencana pemulihan bila kritis.
    """
    base_income = request.monthly_income if request.monthly_income > 0 else 3_000_000.0
    recommendations: list[RecommendationItem] = []
    priority = 1

    # 1. Excess Wants Ratio (> 30%)
    if request.wants_ratio > 0.30:
        excess_wants = request.wants_ratio - 0.30
        potential = round(excess_wants * base_income, 2)
        recommendations.append(
            RecommendationItem(
                priority=priority,
                action=f"Pangkas pengeluaran wants di kategori {request.most_spent_category}",
                reason=(
                    f"Pengeluaran wants kamu {request.wants_ratio*100:.1f}% dari pemasukan "
                    f"(batas ideal 30%). Memangkas kelebihannya berpotensi menghemat {_format_rp(potential)}/bulan."
                ),
                potential_saving=potential,
            )
        )
        priority += 1

    # 2. Elevated DTI (> 30%)
    if request.dti_ratio > 0.30:
        excess_dti = request.dti_ratio - 0.30
        potential_debt = round(excess_dti * base_income, 2)
        recommendations.append(
            RecommendationItem(
                priority=priority,
                action="Turunkan rasio utang dan cicilan bulanan (metode avalanche)",
                reason=(
                    f"Rasio beban utang (DTI) kamu {request.dti_ratio*100:.1f}% melebihi batas aman 30%. "
                    "Hindari utang/paylater baru dan fokus melunasi utang prioritas."
                ),
                potential_saving=potential_debt,
            )
        )
        priority += 1

    # 3. Low Saving Rate (< 15%)
    if request.saving_rate < 0.15:
        gap = max(0.0, 0.15 - request.saving_rate)
        target_extra = round(gap * base_income, 2)
        recommendations.append(
            RecommendationItem(
                priority=priority,
                action="Naikkan saving rate menuju minimal 15% secara otomatis",
                reason=(
                    f"Saving rate kamu saat ini {request.saving_rate*100:.1f}%. "
                    f"Sisihkan tambahan sekitar {_format_rp(target_extra)}/bulan begitu pemasukan diterima."
                ),
                potential_saving=target_extra,
            )
        )
        priority += 1

    # 4. Active goals acceleration or healthy maintenance
    if request.active_goals:
        primary_goal = request.active_goals[0]
        goal_boost = round(0.05 * base_income, 2)
        recommendations.append(
            RecommendationItem(
                priority=priority,
                action=f"Percepat target tabungan '{primary_goal}'",
                reason=(
                    f"Alokasikan tambahan 5% ({_format_rp(goal_boost)}/bulan) dari penghematan kategori "
                    f"{request.most_spent_category} agar target '{primary_goal}' lebih cepat tercapai."
                ),
                potential_saving=goal_boost,
            )
        )
        priority += 1

    if not recommendations:
        recommendations.append(
            RecommendationItem(
                priority=1,
                action="Pertahankan disiplin anggaran dan perkuat dana darurat",
                reason=(
                    f"Saving rate ({request.saving_rate*100:.1f}%), wants ({request.wants_ratio*100:.1f}%), "
                    f"dan DTI ({request.dti_ratio*100:.1f}%) kamu sudah dalam batas sehat."
                ),
                potential_saving=0.0,
            )
        )

    # 5. Critical Recovery Plan (< 40)
    recovery_plan: str | None = None
    warning_message: str | None = None
    if request.health_score < 40:
        fallback_plan, warning_message = _deterministic_recovery_plan(request, base_income)
        recovery_plan = fallback_plan
        try:
            sys_prompt = (
                "Kamu adalah asisten keuangan CEAMIS. Susun tepat 3 langkah recovery plan singkat "
                "(bernomor 1., 2., 3.) dalam Bahasa Indonesia yang konkret dan suportif, maksimal 80 kata."
            )
            user_msg = (
                f"Health score: {request.health_score:.0f}/100, wants: {request.wants_ratio*100:.1f}%, "
                f"saving: {request.saving_rate*100:.1f}%, DTI: {request.dti_ratio*100:.1f}%, "
                f"kategori terbesar: {request.most_spent_category}, income: {_format_rp(base_income)}."
            )
            llm_plan = await call_llm(sys_prompt, [{"role": "user", "content": user_msg}], raise_on_failure=True)
            if llm_plan and len(llm_plan.strip()) > 20:
                recovery_plan = llm_plan.strip()
        except Exception:
            recovery_plan = fallback_plan

    return RecommendationResponse(
        user_id=request.user_id,
        recommendations=recommendations,
        recovery_plan=recovery_plan,
        warning_message=warning_message,
        is_mock=False,
    )

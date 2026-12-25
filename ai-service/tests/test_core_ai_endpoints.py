import asyncio
from datetime import date, timedelta
from types import SimpleNamespace

import httpx
import pytest
from fastapi.testclient import TestClient


def test_debt_dti_indonesian_and_zero_income():
    from app.utils.debt_utils import compute_monthly_dti, is_unpaid_liability

    today = date(2026, 12, 24)
    debts = [
        # Active Indonesian payable due in 60 days -> 2 months -> 600_000 / month
        {"type": "utang", "status": "belum_lunas", "amount": 1_200_000, "dueDate": (today + timedelta(days=60)).isoformat()},
        # Overdue Indonesian payable -> 3-month conservative window -> 300_000 / month
        {"type": "hutang", "status": "jatuh_tempo", "amount": 900_000, "dueDate": (today - timedelta(days=10)).isoformat()},
        # English unpaid payable with no dueDate -> 3-month window -> 100_000 / month
        {"type": "payable", "status": "unpaid", "amount": 300_000, "dueDate": None},
        # Ignored: receivable & already paid
        {"type": "piutang", "status": "belum_lunas", "amount": 5_000_000, "dueDate": None},
        {"type": "utang", "status": "lunas", "amount": 2_000_000, "dueDate": None},
        {"type": "payable", "status": "paid", "amount": 2_000_000, "dueDate": None},
    ]

    assert is_unpaid_liability(debts[0]) is True
    assert is_unpaid_liability(debts[1]) is True
    assert is_unpaid_liability(debts[2]) is True
    assert is_unpaid_liability(debts[3]) is False
    assert is_unpaid_liability(debts[4]) is False
    assert is_unpaid_liability(debts[5]) is False

    # Total monthly obligation = 600k + 300k + 100k = 1_000_000 on 4_000_000 income => 0.25
    dti = compute_monthly_dti(debts, monthly_income=4_000_000, today=today)
    assert abs(dti - 0.25) < 1e-6

    # Zero / negative income never divides by zero
    assert compute_monthly_dti(debts, monthly_income=0, today=today) == 0.0
    assert compute_monthly_dti(debts, monthly_income=-1000, today=today) == 0.0

    # Capped at 1.0
    assert compute_monthly_dti(debts, monthly_income=500_000, today=today) == 1.0


def test_prompt_builder_normalizes_mixed_keys_and_scales():
    from app.utils.prompt_builder import build_system_prompt, normalize_financial_context

    raw_ctx = {
        "username": "Raka",
        "monthly_income": 4_000_000,
        "saving_rate_pct": 25,
        "wants_ratio": 35,
        "risk_profile": None,
        "cluster_label": None,
    }
    norm = normalize_financial_context(raw_ctx)
    assert norm["user_name"] == "Raka"
    assert norm["income_avg"] == 4_000_000
    assert abs(norm["saving_rate"] - 0.25) < 1e-6
    assert abs(norm["wants_ratio"] - 0.35) < 1e-6
    assert norm["risk_profile"] == "belum diketahui"

    prompt = build_system_prompt(raw_ctx)
    assert "RAKA" in prompt
    assert "25.0%" in prompt
    assert "2500.0%" not in prompt
    assert "35.0%" in prompt
    assert "Rp 4,000,000" in prompt
    assert "belum diketahui" in prompt


def test_health_score_response_includes_message():
    from app.main import app

    client = TestClient(app)
    res = client.post(
        "/api/v1/predict/health-score",
        json={
            "segmen": "A",
            "saving_rate": 0.25,
            "wants_ratio": 0.18,
            "dti_ratio": 0.0,
            "impulsive_ratio": 0.04,
            "budget_adherence": 0.92,
        },
    )
    assert res.status_code == 200
    body = res.json()
    assert "message" in body
    assert isinstance(body["message"], str) and len(body["message"]) > 0


def test_supabase_client_maps_prisma_tables_and_goals_fallback(monkeypatch):
    import app.utils.supabase_client as sb

    monkeypatch.setattr(sb, "SUPABASE_URL", "https://example.supabase.co")
    monkeypatch.setattr(sb, "SERVICE_KEY", "test-service-key")

    requested_urls: list[str] = []

    async def fake_get(self, url, headers=None, params=None):
        requested_urls.append(url)
        if url.endswith("/user_profiles"):
            data = [{"name": "Dina", "health_score": 74.0, "risk_profile": "Moderat", "streak": 5, "level": 2, "label": "Si Hemat"}]
        elif url.endswith("/transactions"):
            data = [
                {"amount": 2_000_000, "type": "pemasukan", "category": "Uang Saku", "tag": "needs"},
                {"amount": 500_000, "type": "pengeluaran", "category": "Makan", "tag": "needs"},
                {"amount": 300_000, "type": "pengeluaran", "category": "Kopi", "tag": "wants"},
            ]
        elif url.endswith("/onboarding_data"):
            data = [{"income": 2_000_000, "monthly_expense": 1_200_000, "income_source": "uang_saku", "goals": ["dana_darurat", "tabungan"]}]
        elif url.endswith("/FinancialTarget"):
            data = []
        elif url.endswith("/FinancialDebt"):
            data = [{"amount": 600_000, "type": "utang", "status": "belum_lunas", "dueDate": None}]
        else:
            return httpx.Response(404, json=[])
        return httpx.Response(200, json=data)

    monkeypatch.setattr(httpx.AsyncClient, "get", fake_get)

    ctx = asyncio.run(sb.fetch_user_context("user-12345678"))
    assert ctx["user_name"] == "Dina"
    assert ctx["segmen"] == "A"
    assert ctx["cluster_label"] == "Si Hemat"
    assert ctx["health_label"] == "Sehat"
    assert ctx["risk_profile"] == "Moderat"
    assert ctx["dti_ratio"] > 0
    assert len(ctx["active_goals"]) == 2
    assert ctx["active_goals"][0]["goal_name"] == "dana_darurat"
    assert any(u.endswith("/FinancialDebt") for u in requested_urls)
    assert any(u.endswith("/FinancialTarget") for u in requested_urls)
    assert not any(u.endswith("/debt_records") or u.endswith("/planning") for u in requested_urls)


def test_llm_client_uses_system_instruction_and_to_thread(monkeypatch):
    import app.utils.llm_client as llm

    captured = {}

    def fake_generate_content(*, model, contents, config):
        captured["model"] = model
        captured["contents"] = contents
        captured["config"] = config
        return SimpleNamespace(text="Halo dari Gemini!")

    to_thread_called = {"count": 0}
    orig_to_thread = asyncio.to_thread

    async def spy_to_thread(func, *args, **kwargs):
        to_thread_called["count"] += 1
        return await orig_to_thread(func, *args, **kwargs)

    monkeypatch.setattr(llm, "gemini_client", SimpleNamespace(models=SimpleNamespace(generate_content=fake_generate_content)))
    monkeypatch.setattr(asyncio, "to_thread", spy_to_thread)

    out = asyncio.run(llm.call_gemini("SYSTEM_PROMPT_TEST", [{"role": "user", "content": "Halo CAMI"}]))
    assert out == "Halo dari Gemini!"
    assert to_thread_called["count"] == 1
    assert captured["config"].system_instruction == "SYSTEM_PROMPT_TEST"
    assert len(captured["contents"]) == 1
    assert "Baik, saya mengerti" not in str(captured["contents"])


def test_dashboard_insight_prompt_uses_ceamis_brand(monkeypatch):
    import app.services.insight_generator as ig
    from app.schemas.request_response import DashboardInsightRequest

    captured = {}

    async def fake_call_llm(system_prompt, messages, **kwargs):
        captured["system_prompt"] = system_prompt
        return "Insight ok"

    monkeypatch.setattr(ig, "call_llm", fake_call_llm)

    req = DashboardInsightRequest(
        user_id="u1",
        health_score=72.0,
        health_label="Sehat",
        saving_rate=0.2,
        wants_ratio=0.25,
        dti_ratio=0.1,
        budget_adherence=0.85,
        persona="Si Hemat",
        most_spent_category="Makan",
        risk_profile="Moderat",
    )
    out = asyncio.run(ig.insight_generator.generate_dashboard_insight(req))
    assert out == "Insight ok"
    assert "CEAMIS" in captured["system_prompt"]
    assert "CIAMIS" not in captured["system_prompt"]


def test_prompt_builder_pct_under_one_and_negative_saving_rate():
    from app.utils.prompt_builder import normalize_financial_context

    norm = normalize_financial_context({
        "saving_rate_pct": 0.5,
        "wants_ratio_pct": 1.0,
    })
    assert abs(norm["saving_rate"] - 0.005) < 1e-6
    assert abs(norm["wants_ratio"] - 0.01) < 1e-6

    overspend = normalize_financial_context({"saving_rate": -1.5})
    assert abs(overspend["saving_rate"] - (-1.5)) < 1e-6


def test_call_gemini_strips_leading_assistant_turns(monkeypatch):
    import app.utils.llm_client as llm

    captured = {}

    def fake_generate_content(*, model, contents, config):
        captured["contents"] = contents
        return SimpleNamespace(text="OK")

    monkeypatch.setattr(llm, "gemini_client", SimpleNamespace(models=SimpleNamespace(generate_content=fake_generate_content)))

    out = asyncio.run(
        llm.call_gemini(
            "SYS",
            [
                {"role": "assistant", "content": "Halo! Saya CAMI."},
                {"role": "user", "content": "Halo CAMI"},
                {"role": "assistant", "content": "Ada yang bisa dibantu?"},
                {"role": "user", "content": "Cek saving rate saya"},
            ],
        )
    )
    assert out == "OK"
    assert captured["contents"][0].role == "user"
    assert len(captured["contents"]) == 3


def test_chatbot_returns_is_mock_true_when_llms_fail(monkeypatch):
    import app.api.chatbot as cb
    from app.main import app

    async def empty_ctx(_uid):
        return {}

    async def failing_llm(system_prompt, messages, **kwargs):
        if kwargs.get("raise_on_failure"):
            raise RuntimeError("all providers failed")
        return "fallback"

    monkeypatch.setattr(cb, "fetch_user_context", empty_ctx)
    monkeypatch.setattr(cb, "call_llm", failing_llm)

    client = TestClient(app)
    res = client.post(
        "/api/v1/chat",
        json={
            "user_id": "guest",
            "messages": [{"role": "user", "content": "Gimana keuangan aku?"}],
        },
    )
    assert res.status_code == 200
    body = res.json()
    assert body["is_mock"] is True
    assert body["triggered"] == "llm_error"
    assert len(body["reply"]) > 0


def test_build_supabase_headers_supports_modern_and_legacy_keys():
    from app.utils.supabase_client import build_supabase_headers

    modern = build_supabase_headers("sb_secret_example_key")
    assert modern["apikey"] == "sb_secret_example_key"
    assert "Authorization" not in modern

    legacy = build_supabase_headers("eyJhbGciOiJIUzI1NiJ9.legacy.jwt")
    assert legacy["apikey"] == "eyJhbGciOiJIUzI1NiJ9.legacy.jwt"
    assert legacy["Authorization"] == "Bearer eyJhbGciOiJIUzI1NiJ9.legacy.jwt"



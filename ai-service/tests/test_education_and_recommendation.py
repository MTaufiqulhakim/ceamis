import json
from fastapi.testclient import TestClient


def _sample_content_json():
    return json.dumps({
        "sections": [
            {"section_title": "Cashflow Dasar", "content": "Pahami pemasukan dan pengeluaran.", "key_point": "Catat tiap transaksi."}
        ],
        "summary": "Ringkasan modul M01.",
        "action_items": ["Catat jajan hari ini", "Review minggu ini", "Targetkan saving 15%"],
        "fun_fact": "Mayoritas bocor halus berasal dari jajan kecil harian.",
    })


def _sample_quiz_json():
    return json.dumps({
        "questions": [
            {
                "question_id": i,
                "question": f"Pertanyaan praktikal {i}?",
                "options": ["A. Satu", "B. Dua", "C. Tiga", "D. Empat"],
                "correct_idx": 0,
                "explanation": "Karena opsi A paling tepat.",
            }
            for i in range(1, 6)
        ]
    })


def _sample_insight_json():
    return json.dumps({
        "weekly_insight": "Fokus rapikan pengeluaran kecil minggu ini.",
        "highlight": "Kopi harian bisa setara 15% budget bulanan.",
        "challenge": "No impulsive checkout 3 hari berturut-turut.",
        "motivation": "Kebiasaan kecil hari ini bikin dompet aman akhir bulan!",
    })


def test_education_content_caches_within_ttl_and_parses_fenced_json(monkeypatch):
    import app.api.education as edu
    from app.main import app

    edu.clear_education_caches()
    calls = {"n": 0}

    async def fake_llm(system_prompt, messages, **kwargs):
        calls["n"] += 1
        return f"Berikut JSON-nya ya:\n```json\n{_sample_content_json()}\n```\nSemoga membantu!"

    monkeypatch.setattr(edu, "call_llm", fake_llm)
    client = TestClient(app)

    r1 = client.post("/api/v1/education/modules/M01/content", json={"user_id": "u1"})
    r2 = client.post("/api/v1/education/modules/M01/content", json={"user_id": "u2"})
    assert r1.status_code == 200 and r2.status_code == 200
    assert r1.json()["is_mock"] is False
    assert r1.json()["sections"][0]["section_title"] == "Cashflow Dasar"
    assert calls["n"] == 1


def test_education_quiz_force_refresh_bypasses_cache(monkeypatch):
    import app.api.education as edu
    from app.main import app

    edu.clear_education_caches()
    calls = {"n": 0}

    async def fake_llm(system_prompt, messages, **kwargs):
        calls["n"] += 1
        return _sample_quiz_json()

    monkeypatch.setattr(edu, "call_llm", fake_llm)
    client = TestClient(app)

    r1 = client.post("/api/v1/education/modules/M01/quiz", json={"user_id": "u1", "force_refresh": False})
    r2 = client.post("/api/v1/education/modules/M01/quiz", json={"user_id": "u1", "force_refresh": False})
    r3 = client.post("/api/v1/education/modules/M01/quiz", json={"user_id": "u1", "force_refresh": True})

    assert r1.status_code == 200 and r2.status_code == 200 and r3.status_code == 200
    assert len(r1.json()["questions"]) == 5
    assert calls["n"] == 2


def test_education_malformed_json_and_outage_fallback(monkeypatch):
    import app.api.education as edu
    from app.main import app

    edu.clear_education_caches()

    async def failing_llm(system_prompt, messages, **kwargs):
        raise RuntimeError("quota exhausted")

    monkeypatch.setattr(edu, "call_llm", failing_llm)
    client = TestClient(app)

    rc = client.post("/api/v1/education/modules/M01/content", json={"user_id": "u1"})
    rq = client.post("/api/v1/education/modules/M01/quiz", json={"user_id": "u1"})
    ri = client.post("/api/v1/education/insight/weekly", json={"user_id": "u1"})

    assert rc.status_code == 200 and rc.json()["is_mock"] is True and len(rc.json()["sections"]) > 0
    assert rq.status_code == 200 and rq.json()["is_mock"] is True and len(rq.json()["questions"]) == 5
    assert ri.status_code == 200 and ri.json()["is_mock"] is True and len(ri.json()["weekly_insight"]) > 0

    async def bad_json_llm(system_prompt, messages, **kwargs):
        return "not json at all without braces"

    monkeypatch.setattr(edu, "call_llm", bad_json_llm)
    rc2 = client.post("/api/v1/education/modules/M02/content", json={"user_id": "u1"})
    assert rc2.status_code == 200 and rc2.json()["is_mock"] is True and len(rc2.json()["sections"]) > 0


def test_weekly_insight_caches_by_health_bucket(monkeypatch):
    import app.api.education as edu
    from app.main import app

    edu.clear_education_caches()
    calls = {"n": 0}

    async def fake_llm(system_prompt, messages, **kwargs):
        calls["n"] += 1
        return _sample_insight_json()

    monkeypatch.setattr(edu, "call_llm", fake_llm)
    client = TestClient(app)

    r1 = client.post("/api/v1/education/insight/weekly", json={"user_id": "u1", "financial_context": {"health_score": 30}})
    r2 = client.post("/api/v1/education/insight/weekly", json={"user_id": "u2", "financial_context": {"health_score": 35}})
    r3 = client.post("/api/v1/education/insight/weekly", json={"user_id": "u3", "financial_context": {"health_score": 80}})

    assert r1.status_code == 200 and r2.status_code == 200 and r3.status_code == 200
    assert calls["n"] == 2


def test_recommendation_real_savings_and_critical_recovery(monkeypatch):
    import app.api.recommendation as rec
    from app.main import app

    async def failing_llm(system_prompt, messages, **kwargs):
        raise RuntimeError("offline")

    if hasattr(rec, "call_llm"):
        monkeypatch.setattr(rec, "call_llm", failing_llm)

    client = TestClient(app)
    res = client.post(
        "/api/v1/predict/recommendation",
        json={
            "user_id": "u1",
            "health_score": 32,
            "most_spent_category": "F&B",
            "wants_ratio": 0.45,
            "saving_rate": 0.05,
            "dti_ratio": 0.35,
            "monthly_income": 4_000_000,
            "active_goals": ["Dana Darurat"],
        },
    )
    assert res.status_code == 200
    body = res.json()
    assert body["is_mock"] is False
    wants_items = [r for r in body["recommendations"] if "F&B" in r["action"]]
    assert len(wants_items) == 1
    assert abs(wants_items[0]["potential_saving"] - 600_000.0) < 1e-2
    assert any("utang" in r["action"].lower() or "hutang" in r["action"].lower() or "cicilan" in r["action"].lower() or "dti" in r["reason"].lower() for r in body["recommendations"])
    assert body["recovery_plan"] and len(body["recovery_plan"]) > 20
    assert body["warning_message"] and len(body["warning_message"]) > 10

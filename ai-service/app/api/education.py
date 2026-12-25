# app/api/education.py
import datetime
import json
import time
from typing import Any

from fastapi import APIRouter, HTTPException

from app.schemas.request_response import (
    InsightRequest,
    InsightResponse,
    ModuleContentRequest,
    ModuleContentResponse,
    ModuleListResponse,
    QuizQuestion,
    QuizRequest,
    QuizResponse,
)
from app.utils.curriculum import (
    CURRICULUM,
    get_all_modules,
    get_module_by_id,
)
from app.utils.llm_client import call_llm

router = APIRouter()

# ════════════════════════════════════════════════
# TTL IN-MEMORY CACHE
# ════════════════════════════════════════════════
CONTENT_TTL_SEC = 86_400  # 24 jam
QUIZ_TTL_SEC = 21_600     # 6 jam
INSIGHT_TTL_SEC = 86_400  # 24 jam

_content_cache: dict[str, tuple[float, ModuleContentResponse]] = {}
_quiz_cache: dict[str, tuple[float, QuizResponse]] = {}
_insight_cache: dict[tuple[int, int, str], tuple[float, dict[str, str]]] = {}


def clear_education_caches() -> None:
    """Clear all education TTL caches (useful for tests/admin)."""
    _content_cache.clear()
    _quiz_cache.clear()
    _insight_cache.clear()


def _cache_get(store: dict, key: Any, ttl_sec: int):
    entry = store.get(key)
    if not entry:
        return None
    ts, value = entry
    if (time.monotonic() - ts) > ttl_sec:
        store.pop(key, None)
        return None
    return value


def _cache_set(store: dict, key: Any, value: Any) -> None:
    store[key] = (time.monotonic(), value)


def _health_bucket(financial_context: dict | None) -> str:
    if not financial_context or financial_context.get("health_score") is None:
        return "general"
    try:
        score = float(financial_context["health_score"])
    except (TypeError, ValueError):
        return "general"
    if score < 40:
        return "critical"
    if score < 70:
        return "watch"
    return "healthy"


def extract_json_robust(raw_text: str) -> str:
    """Ekstrak blok JSON terluar secara aman dari output LLM."""
    text = (raw_text or "").strip()
    start_idx = text.find("{")
    end_idx = text.rfind("}")
    if start_idx != -1 and end_idx != -1 and end_idx > start_idx:
        return text[start_idx : end_idx + 1]
    return text


def _build_fallback_content(module: dict, level_text: str) -> ModuleContentResponse:
    sections = [
        {
            "section_title": topic.capitalize(),
            "content": (
                f"Pada topik '{topic}', langkah paling penting dalam modul {module['title']} adalah "
                f"memahami bagaimana kebiasaan harian memengaruhi cashflow bulananmu. "
                f"Mulailah dengan mencatat setiap pengeluaran secara konsisten di CEAMIS lalu evaluasi "
                f"mana yang benar-benar kebutuhan (needs) dan mana yang hanya keinginan sesaat (wants)."
            ),
            "key_point": f"Terapkan prinsip '{topic}' secara rutin agar dompet tetap terkontrol.",
        }
        for topic in module["topics"]
    ]
    return ModuleContentResponse(
        module_id=module["module_id"],
        title=module["title"],
        level=module["level"],
        level_label=level_text,
        duration=module["duration"],
        xp_reward=module["xp_reward"],
        sections=sections,
        summary=f"{module['title']}: {module['description']}. Terapkan langkah kecil secara konsisten setiap minggu.",
        action_items=[
            "Catat seluruh pemasukan dan pengeluaranmu hari ini di halaman Transaksi.",
            f"Evaluasi satu kebiasaan terkait '{module['topics'][0]}' minggu ini.",
            "Sisihkan minimal 10-15% pemasukan ke tabungan begitu dana masuk bulan ini.",
        ],
        fun_fact="Mencatat pengeluaran kecil secara rutin terbukti membantu Gen-Z memangkas bocor halus hingga 15-20% per bulan.",
        quiz_count=module["quiz_count"],
        pass_score=module["pass_score"],
        is_mock=True,
    )


def _build_fallback_quiz(module: dict) -> QuizResponse:
    topics = module["topics"]
    num_q = module["quiz_count"]
    questions: list[QuizQuestion] = []
    for idx in range(num_q):
        topic = topics[idx % len(topics)]
        questions.append(
            QuizQuestion(
                question_id=idx + 1,
                question=f"Dalam konteks '{module['title']}', langkah paling tepat untuk menerapkan {topic} adalah?",
                options=[
                    "A. Mencatat pengeluaran rutin dan menetapkan batas anggaran sebelum belanja",
                    "B. Menunggu akhir bulan baru melihat sisa saldo tanpa batas anggaran",
                    "C. Menggunakan paylater untuk semua pengeluaran keinginan (wants)",
                    "D. Mengabaikan pengeluaran kecil karena nominalnya terlihat sepele",
                ],
                correct_idx=0,
                explanation=(
                    f"Untuk menguasai '{topic}', mencatat pengeluaran serta menetapkan batas anggaran "
                    "di awal membuat keputusan finansial jauh lebih terukur."
                ),
            )
        )
    return QuizResponse(
        module_id=module["module_id"],
        title=module["title"],
        pass_score=module["pass_score"],
        xp_reward=module["xp_reward"],
        questions=questions,
        is_mock=True,
    )


def _build_fallback_insight(user_id: str, bucket: str) -> InsightResponse:
    presets = {
        "critical": (
            "Minggu ini saatnya masuk mode hemat darurat. Hentikan dulu belanja impulsif dan prioritaskan kebutuhan pokok sampai cashflow kembali positif.",
            "Menunda checkout selama 24 jam dapat membatalkan lebih dari separuh pembelian impulsif.",
            "Tantangan 5 hari tanpa jajan non-esensial atau checkout e-commerce.",
            "Kondisi kritis bukan akhir segalanya—satu minggu disiplin sudah cukup untuk mulai membalik keadaan!",
        ),
        "watch": (
            "Keuanganmu cukup stabil, tetapi rasio keinginan masih perlu dijaga agar target tabungan tidak mundur.",
            "Pengeluaran kecil berulang seperti kopi dan ongkir sering jadi penyebab utama budget jebol.",
            "Sisihkan Rp 15.000-25.000 per hari ke pos tabungan sebelum dipakai jajan.",
            "Konsistensi kecil setiap minggu selalu menang melawan niat besar yang cuma sesekali.",
        ),
        "healthy": (
            "Kondisi keuanganmu sudah di jalur sehat! Manfaatkan momentum ini untuk mempercepat dana darurat dan target tabungan utama.",
            "Automasi tabungan di awal bulan membuat saving rate jauh lebih konsisten dibanding menabung dari sisa.",
            "Tambah porsi tabungan 2-5% minggu ini khusus untuk goal prioritasmu.",
            "Dompet yang sehat memberi ruang tenang untuk mengejar rencana besar masa depan!",
        ),
    }
    weekly, highlight, challenge, motivation = presets.get(bucket, presets["watch"])
    return InsightResponse(
        user_id=user_id,
        weekly_insight=weekly,
        highlight=highlight,
        challenge=challenge,
        motivation=motivation,
        is_mock=True,
    )


# ════════════════════════════════════════════════
# ENDPOINT 1 — Daftar Semua Modul (Static)
# ════════════════════════════════════════════════
@router.get("/education/modules", response_model=ModuleListResponse)
async def get_module_list():
    levels = []
    for level_key, level_data in CURRICULUM.items():
        levels.append({
            "level": int(level_key.split("_")[1]),
            "label": level_data["label"],
            "description": level_data["description"],
            "modules": level_data["modules"],
        })

    return ModuleListResponse(
        total_modules=len(get_all_modules()),
        levels=levels,
    )


# ════════════════════════════════════════════════
# ENDPOINT 2 — Konten Modul (LLM + 24h Cache + Fallback)
# ════════════════════════════════════════════════
@router.post("/education/modules/{module_id}/content", response_model=ModuleContentResponse)
async def get_module_content(module_id: str, request: ModuleContentRequest):
    del request
    module = get_module_by_id(module_id)
    if not module:
        raise HTTPException(status_code=404, detail=f"Modul {module_id} tidak ditemukan")

    cached = _cache_get(_content_cache, module_id, CONTENT_TTL_SEC)
    if cached is not None:
        return cached

    level_label = {1: "Beginner", 2: "Intermediate", 3: "Advanced"}
    level_text = level_label.get(module["level"], "Beginner")
    topics_text = "\n".join([f"- {t}" for t in module["topics"]])

    system_prompt = """
Kamu adalah konten kreator edukasi keuangan untuk Gen-Z Indonesia.
Buat konten modul pembelajaran yang informatif, relatable, dan mudah dipahami.

Gaya penulisan:
- Bahasa santai Gen-Z Indonesia, pakai "kamu"
- Gunakan analogi kehidupan sehari-hari (kos, kuliah, kerja, dll)
- Setiap poin harus konkret dan actionable
- Hindari jargon keuangan tanpa penjelasan

PENTING: Balas HANYA dengan JSON valid, tanpa teks lain apapun.
""".strip()

    user_prompt = f"""
Buat konten modul edukasi keuangan:

Judul Modul : {module["title"]}
Level       : {level_text}
Deskripsi   : {module["description"]}
Durasi baca : {module["duration"]}

Topik yang harus dicakup:
{topics_text}

Balas dengan JSON persis seperti ini:
{{
  "sections": [
    {{
      "section_title": "judul bagian",
      "content"      : "penjelasan 2-3 paragraf untuk bagian ini",
      "key_point"    : "1 poin paling penting dari bagian ini"
    }}
  ],
  "summary"     : "ringkasan seluruh modul dalam 2 kalimat",
  "action_items": [
    "aksi konkret 1 yang bisa dilakukan sekarang",
    "aksi konkret 2 yang bisa dilakukan minggu ini",
    "aksi konkret 3 yang bisa dilakukan bulan ini"
  ],
  "fun_fact": "1 fakta menarik terkait topik ini"
}}

Pastikan ada {len(module["topics"])} sections,
masing-masing mencakup satu topik dari list di atas.
"""

    try:
        raw = await call_llm(system_prompt, [{"role": "user", "content": user_prompt}], raise_on_failure=True)
        data = json.loads(extract_json_robust(raw))
        sections = data.get("sections")
        if not isinstance(sections, list) or len(sections) == 0:
            raise ValueError("LLM returned empty sections")

        response = ModuleContentResponse(
            module_id=module_id,
            title=module["title"],
            level=module["level"],
            level_label=level_text,
            duration=module["duration"],
            xp_reward=module["xp_reward"],
            sections=sections,
            summary=data.get("summary", ""),
            action_items=data.get("action_items", []),
            fun_fact=data.get("fun_fact", ""),
            quiz_count=module["quiz_count"],
            pass_score=module["pass_score"],
            is_mock=False,
        )
        _cache_set(_content_cache, module_id, response)
        return response
    except Exception as e:
        print(f"[education] Fallback konten modul {module_id}: {e}")
        return _build_fallback_content(module, level_text)


# ════════════════════════════════════════════════
# ENDPOINT 3 — Quiz per Modul (LLM + 6h Cache + force_refresh + Fallback)
# ════════════════════════════════════════════════
@router.post("/education/modules/{module_id}/quiz", response_model=QuizResponse)
async def get_module_quiz(module_id: str, request: QuizRequest):
    module = get_module_by_id(module_id)
    if not module:
        raise HTTPException(status_code=404, detail=f"Modul {module_id} tidak ditemukan")

    if not request.force_refresh:
        cached = _cache_get(_quiz_cache, module_id, QUIZ_TTL_SEC)
        if cached is not None:
            return cached

    topics_text = ", ".join(module["topics"])
    num_q = module["quiz_count"]

    system_prompt = """
Kamu adalah pembuat soal kuis edukasi keuangan Gen-Z Indonesia.
Buat soal yang menguji pemahaman praktis, bukan hafalan teori.

PENTING: Balas HANYA dengan JSON valid, tanpa teks lain apapun.
""".strip()

    user_prompt = f"""
Buat {num_q} soal kuis untuk modul: "{module["title"]}"

Topik yang dicakup: {topics_text}
Level: {"Beginner" if module["level"] == 1 else "Intermediate" if module["level"] == 2 else "Advanced"}

Ketentuan soal:
- Soal harus berkaitan langsung dengan topik modul
- Gunakan skenario kehidupan nyata Gen-Z (kos, kerja pertama, dll)
- Semua pilihan jawaban harus masuk akal (tidak ada yang terlalu obvious)
- Explanation harus menjelaskan KENAPA jawaban itu benar dan mengapa yang lain salah

Balas dengan JSON persis seperti ini:
{{
  "questions": [
    {{
      "question_id": 1,
      "question"   : "teks pertanyaan dalam konteks kehidupan nyata",
      "options"    : [
        "A. pilihan pertama",
        "B. pilihan kedua",
        "C. pilihan ketiga",
        "D. pilihan keempat"
      ],
      "correct_idx": 0,
      "explanation": "penjelasan singkat kenapa ini benar, bahasa santai"
    }}
  ]
}}

Buat tepat {num_q} soal.
correct_idx adalah 0 untuk A, 1 untuk B, 2 untuk C, 3 untuk D.
"""

    try:
        raw = await call_llm(system_prompt, [{"role": "user", "content": user_prompt}], raise_on_failure=True)
        data = json.loads(extract_json_robust(raw))
        raw_questions = data.get("questions", [])
        if not isinstance(raw_questions, list) or len(raw_questions) == 0:
            raise ValueError("LLM returned empty questions")

        questions = [QuizQuestion(**q) for q in raw_questions]
        response = QuizResponse(
            module_id=module_id,
            title=module["title"],
            pass_score=module["pass_score"],
            xp_reward=module["xp_reward"],
            questions=questions,
            is_mock=False,
        )
        _cache_set(_quiz_cache, module_id, response)
        return response
    except Exception as e:
        print(f"[education] Fallback quiz modul {module_id}: {e}")
        return _build_fallback_quiz(module)


# ════════════════════════════════════════════════
# ENDPOINT 4 — Weekly Insight (LLM + 24h Bucket Cache + Fallback)
# ════════════════════════════════════════════════
@router.post("/education/insight/weekly", response_model=InsightResponse)
async def get_weekly_insight(request: InsightRequest):
    iso = datetime.date.today().isocalendar()
    week_num = iso[1]
    year = iso[0]
    bucket = _health_bucket(request.financial_context)
    cache_key = (year, week_num, bucket)

    cached = _cache_get(_insight_cache, cache_key, INSIGHT_TTL_SEC)
    if cached is not None:
        return InsightResponse(
            user_id=request.user_id,
            weekly_insight=cached["weekly_insight"],
            highlight=cached["highlight"],
            challenge=cached["challenge"],
            motivation=cached["motivation"],
            is_mock=False,
        )

    system_prompt = """
Kamu adalah financial educator Gen-Z Indonesia.
Buat weekly insight keuangan yang relevan, fresh, dan actionable.

PENTING ATURAN FORMAT JSON (PATUHI SECARA MUTLAK):
1. Balas HANYA dengan JSON valid, tanpa tambahan teks basa-basi lainnya di luar blok JSON.
2. DILARANG keras menggunakan tanda kutip ganda (") di dalam teks nilai string JSON. Gunakan tanda kutip tunggal (') saja.
3. Jangan gunakan enter asli di dalam nilai string JSON. Gunakan literal '\\n' jika diperlukan.
""".strip()

    context_text = ""
    if request.financial_context:
        context_text = f"\nKonteks kondisi keuangan terkini user: {json.dumps(request.financial_context)}"

    user_prompt = f"""
Buat weekly financial insight untuk minggu ke-{week_num} tahun {year} (kategori kondisi: {bucket}).
Tema harus sangat relevan dengan kondisi keuangan riil anak muda di Indonesia saat ini (mahasiswa, pekerja muda, anak kos).{context_text}

Balas dengan format JSON persis seperti berikut:
{{
  "weekly_insight": "tulis 2-3 kalimat santai berisi saran keuangan utama untuk minggu ini",
  "highlight"     : "satu fakta menarik atau poin paling krusial terkait kondisi keuangan anak muda",
  "challenge"     : "tantangan berhemat atau menabung seru yang bisa dicoba minggu ini",
  "motivation"    : "kalimat motivasi keuangan yang ngena dan relevan untuk Gen-Z"
}}
"""

    try:
        raw = await call_llm(system_prompt, [{"role": "user", "content": user_prompt}], raise_on_failure=True)
        data = json.loads(extract_json_robust(raw))
        weekly = data.get("weekly_insight", "").strip()
        if not weekly:
            raise ValueError("LLM returned empty weekly_insight")

        payload = {
            "weekly_insight": weekly,
            "highlight": data.get("highlight", ""),
            "challenge": data.get("challenge", ""),
            "motivation": data.get("motivation", ""),
        }
        _cache_set(_insight_cache, cache_key, payload)

        return InsightResponse(
            user_id=request.user_id,
            weekly_insight=payload["weekly_insight"],
            highlight=payload["highlight"],
            challenge=payload["challenge"],
            motivation=payload["motivation"],
            is_mock=False,
        )
    except Exception as e:
        print(f"[education] Fallback weekly insight ({bucket}): {e}")
        return _build_fallback_insight(request.user_id, bucket)

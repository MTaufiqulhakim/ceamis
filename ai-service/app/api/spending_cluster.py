from fastapi import APIRouter, HTTPException
from app.schemas.request_response import SpendingClusterRequest, SpendingClusterResponse
from app.services.persona_predictor import persona_predictor
import pandas as pd
from datetime import datetime, timezone
import httpx
from app.utils.debt_utils import compute_monthly_dti
from app.utils.supabase_client import SUPABASE_URL, build_supabase_headers

router = APIRouter()

def map_to_ml_category(category_name: str) -> str:
    cat_str = category_name.lower()
    if any(x in cat_str for x in ["makan", "food", "snack", "cemil", "minum", "f&b"]):
        return "cat_f&b"
    elif any(x in cat_str for x in ["transport", "kendaraan", "vehicle", "bensin"]):
        return "cat_transportasi"
    elif any(x in cat_str for x in ["sehat", "health", "medis", "obat"]):
        return "cat_kesehatan"
    elif any(x in cat_str for x in ["tagih", "bill", "listrik", "air", "home", "rumah", "utilitas"]):
        return "cat_tagihan"
    elif any(x in cat_str for x in ["hibur", "entertain", "holiday", "libur"]):
        return "cat_hiburan"
    elif any(x in cat_str for x in ["hobi", "hobby"]):
        return "cat_hobi"
    elif any(x in cat_str for x in ["belanja", "shop", "baju", "fashion"]):
        return "cat_fashion"
    elif any(x in cat_str for x in ["elektronik", "gadget", "hp"]):
        return "cat_elektronik"
    elif any(x in cat_str for x in ["didik", "school", "sekolah", "edu"]):
        return "cat_pendidikan"
    else:
        return "cat_kebutuhan_pokok"

async def hitung_feature_engineering_dari_db_async(user_id: str) -> dict:
    """
    Fungsi internal untuk menarik data transaksi mentah dari Supabase
    dan menghitung fitur-fitur statistik yang dibutuhkan oleh model ML.
    """
    # Initialize all features with default values (fallback)
    features = {
        "is_late_night": 0.0,
        "is_weekend": 0.0,
        "is_unbudgeted": 0.0,
        "is_risky_category": 0.0,
        "is_binge_spending": 0.0,
        "hourly_txn_count": 0.0,
        "transaction_count": 0.0,
        "saving_rate_raw": 0.0,
        "wants_ratio_raw": 0.0,
        "investment_rate_raw": 0.0,
        "dti_ratio_raw": 0.0,
        "category_features": {
            "cat_f&b": 0.0,
            "cat_elektronik": 0.0,
            "cat_fashion": 0.0,
            "cat_hiburan": 0.0,
            "cat_hobi": 0.0,
            "cat_kebutuhan_pokok": 0.0,
            "cat_kesehatan": 0.0,
            "cat_pendidikan": 0.0,
            "cat_tagihan": 0.0,
            "cat_transportasi": 0.0
        }
    }

    if not user_id or user_id in ("guest", "") or not SUPABASE_URL:
        return features

    headers = build_supabase_headers()

    async with httpx.AsyncClient(timeout=10.0) as client:
        # 1. Fetch transactions
        txs = []
        try:
            r = await client.get(
                f"{SUPABASE_URL}/rest/v1/transactions",
                headers=headers,
                params={
                    "user_id": f"eq.{user_id}",
                    "select": "amount,type,category,tag,created_at",
                    "limit": "200"
                }
            )
            if r.status_code == 200:
                txs = r.json()
        except Exception as e:
            print(f"[spending_cluster] Gagal mengambil transactions dari Supabase: {e}")

        # 2. Fetch onboarding data for income/expense fallback
        onboarding = {}
        try:
            r = await client.get(
                f"{SUPABASE_URL}/rest/v1/onboarding_data",
                headers=headers,
                params={
                    "user_id": f"eq.{user_id}",
                    "select": "income,monthly_expense,savings_ratio"
                }
            )
            if r.status_code == 200:
                rows = r.json()
                if rows:
                    onboarding = rows[0]
        except Exception as e:
            print(f"[spending_cluster] Gagal mengambil onboarding_data dari Supabase: {e}")

        # 3. Fetch active debt rows from Prisma FinancialDebt table
        debts = []
        try:
            r = await client.get(
                f"{SUPABASE_URL}/rest/v1/FinancialDebt",
                headers=headers,
                params={
                    "userId": f"eq.{user_id}",
                    "select": "amount,type,status,dueDate"
                }
            )
            if r.status_code == 200:
                debts = r.json()
        except Exception as e:
            print(f"[spending_cluster] Gagal mengambil FinancialDebt dari Supabase: {e}")

    # Process and compute features
    # Base income and expense
    income_monthly = sum(float(t["amount"]) for t in txs if t.get("type") == "pemasukan")
    total_expense = sum(float(t["amount"]) for t in txs if t.get("type") == "pengeluaran")

    # Fallback to onboarding baseline if no income transactions recorded yet
    if income_monthly <= 0.0:
        income_monthly = float(onboarding.get("income") or 5000000.0)
        # If expense transactions are also 0, use onboarding expense
        if total_expense <= 0.0:
            total_expense = float(onboarding.get("monthly_expense") or 3500000.0)

    # wants spending
    wants_spending = sum(float(t["amount"]) for t in txs if t.get("type") == "pengeluaran" and t.get("tag") == "wants")

    # investment/saving amount
    investment_amount = 0.0
    for t in txs:
        if t.get("type") == "pengeluaran":
            cat = (t.get("category") or "").lower()
            if any(x in cat for x in ["reksadana", "saham", "tabungan", "investasi", "dana darurat", "mimpi", "save"]):
                investment_amount += float(t["amount"])

    # Raw Ratios
    eps = 1e-5
    features["saving_rate_raw"] = (income_monthly - total_expense) / (income_monthly + eps)
    features["wants_ratio_raw"] = wants_spending / (income_monthly + eps)
    features["investment_rate_raw"] = investment_amount / (income_monthly + eps)
    features["dti_ratio_raw"] = compute_monthly_dti(debts, income_monthly)

    # Filter only expenses for behavioral features
    expenses = [t for t in txs if t.get("type") == "pengeluaran"]
    total_exp_count = len(expenses)
    features["transaction_count"] = float(total_exp_count) if total_exp_count > 0 else 5.0

    if total_exp_count > 0:
        late_night_count = 0
        weekend_count = 0
        unbudgeted_count = 0
        risky_cat_count = 0
        binge_count = 0

        # Category counts to compute category proportion
        cat_counts = {k: 0.0 for k in features["category_features"].keys()}

        for t in expenses:
            # Parse created_at to calculate late night & weekend
            try:
                dt_str = t["created_at"]
                if dt_str.endswith("Z"):
                    dt_str = dt_str.replace("Z", "+00:00")
                dt = datetime.fromisoformat(dt_str)
                if dt.hour >= 22 or dt.hour < 4:
                    late_night_count += 1
                if dt.weekday() in (5, 6):
                    weekend_count += 1
            except Exception:
                pass

            if t.get("tag") == "wants":
                unbudgeted_count += 1

            cat_ml = map_to_ml_category(t.get("category") or "")
            if cat_ml in ["cat_elektronik", "cat_hiburan", "cat_hobi"]:
                risky_cat_count += 1

            if float(t.get("amount") or 0.0) >= 500000.0:
                binge_count += 1

            if cat_ml in cat_counts:
                cat_counts[cat_ml] += float(t.get("amount") or 0.0)

        # Normalize counts
        features["is_late_night"] = late_night_count / total_exp_count
        features["is_weekend"] = weekend_count / total_exp_count
        features["is_unbudgeted"] = unbudgeted_count / total_exp_count
        features["is_risky_category"] = risky_cat_count / total_exp_count
        features["is_binge_spending"] = binge_count / total_exp_count

        # Category proportions
        total_exp_sum = sum(cat_counts.values())
        if total_exp_sum > 0:
            for k in features["category_features"].keys():
                features["category_features"][k] = cat_counts[k] / total_exp_sum
        else:
            features["category_features"]["cat_kebutuhan_pokok"] = 1.0

        features["hourly_txn_count"] = max(0.1, round(total_exp_count / 30.0, 2))
    else:
        features["category_features"]["cat_kebutuhan_pokok"] = 0.60
        features["category_features"]["cat_f&b"] = 0.30
        features["category_features"]["cat_hiburan"] = 0.10
        features["hourly_txn_count"] = 0.5

    return features


@router.post("/analyze", response_model=SpendingClusterResponse)
async def analyze_persona(payload: SpendingClusterRequest):
    try:
        # 1. Ambil user_id dari payload masuk (bawaan dari frontend/Node.js)
        user_id = payload.user_id
        
        # 2. JALANKAN FEATURE ENGINEERING DARI SUPABASE
        input_data = await hitung_feature_engineering_dari_db_async(user_id)
        
        # Ekstrak rasio aktual milik user (skala 0–1)
        user_saving_rate = input_data.get("saving_rate_raw", 0.0)
        user_wants_ratio = input_data.get("wants_ratio_raw", 0.0)
        user_needs_ratio = 1.0 - max(0.0, user_saving_rate) - max(0.0, user_wants_ratio)
        user_needs_ratio = max(0.0, min(1.0, user_needs_ratio))
        
        # 3. Ekstrak fitur kategori dinamis dan satukan ke level utama dictionary
        cat_features = input_data.pop("category_features") or {}
        input_data.update(cat_features)
        
        # 4. Jalankan prediksi lewat service layer menggunakan data yang SUDAH MATANG
        result = persona_predictor.predict(input_data)
        
        # Sisipkan rasio aktual user ke dalam objek respons
        result["user_saving_rate"] = float(user_saving_rate)
        result["user_wants_ratio"] = float(user_wants_ratio)
        result["user_needs_ratio"] = float(user_needs_ratio)
        
        # 5. Kembalikan response sesuai dengan format SpendingClusterResponse
        return {
            "status": "success",
            "message": "Persona successfully analyzed using real-time feature engineering",
            "data": result
        }
        
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Terjadi kesalahan pada AI service: {str(e)}")
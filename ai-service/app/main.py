"""
FastAPI Entry Point — CEAMIS AI Service v0.3.0
Lightweight TF-free runtime: Model 1 (Formula XAI), Model 2 (K-Means),
Model 3 (Pure-NumPy Neural Classifier), Model 4 (Gemini + Groq CAMI),
Adaptive Education, and Personalized Recommendations.
"""

from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api import (
    chatbot,
    dashboard_insight,
    education,
    health_score,
    recommendation,
    risk_profile,
    spending_cluster,
)


@asynccontextmanager
async def lifespan(app: FastAPI):
    print("🚀 Starting CEAMIS AI Service...")

    # Model 3 — Risk Profile (Pure-NumPy runtime cached in RAM)
    try:
        from app.services.risk_predictor import risk_predictor
        risk_predictor.load_model_to_memory()
        print("✅ Model 3 (Risk Profile) ready — NumPy runtime cached in memory")
    except Exception as e:
        print(f"⚠️  Model 3 tidak bisa di-load: {e}")

    # Model 1 — Health Score (Pure formula XAI)
    print("✅ Model 1 (Health Score) ready — formula based")

    # Model 2 — Spending Cluster (K-Means)
    try:
        from app.services.persona_predictor import persona_predictor
        print(f"✅ Model 2 (Spending Cluster) ready — Loaded {len(persona_predictor.features)} features")
    except Exception as e:
        print(f"⚠️  Model 2 tidak bisa di-load: {e}")

    yield
    print("👋 Shutting down CEAMIS AI Service...")


app = FastAPI(
    title="CEAMIS AI Service",
    description=(
        "AI backend untuk CEAMIS — menyediakan prediksi Health Score finansial, "
        "Chatbot Gen-Z (CAMI), Edukasi Adaptif, Risk Profile Classifier (NumPy runtime), "
        "Spending Pattern Clustering, dan Personalized Recommendations."
    ),
    version="0.3.0",
    lifespan=lifespan,
    docs_url="/docs",
    redoc_url="/redoc",
)

# CORS
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Register routers
app.include_router(health_score.router,      prefix="/api/v1", tags=["Model 1 - Health Score ✅ Formula Based"])
app.include_router(spending_cluster.router,  prefix="/api/v1", tags=["Model 2 - Spending Cluster ✅"])
app.include_router(risk_profile.router,      prefix="/api/v1", tags=["Model 3 - Risk Profile ✅ NumPy"])
app.include_router(dashboard_insight.router, prefix="/api/v1", tags=["LLM-Powered XAI Insights 🌟"])
app.include_router(recommendation.router,    prefix="/api/v1", tags=["Recommendation ✅"])
app.include_router(chatbot.router,           prefix="/api/v1", tags=["Chatbot CAMI ✅"])
app.include_router(education.router,         prefix="/api/v1", tags=["Education ✅"])


@app.get("/", tags=["Root"])
async def root():
    return {
        "service": "CEAMIS AI Service",
        "version": "0.3.0",
        "status": "running",
        "models": {
            "model_1_health_score":     "real ✅ (Formula XAI)",
            "model_2_spending_cluster": "real ✅ (K-Means Clustering)",
            "model_3_risk_profile":     "real ✅ (97.16% acc, NumPy runtime)",
            "model_4_chatbot":          "real ✅ (Gemini + Groq)",
            "education":                "real ✅ (GenAI + TTL Cache)",
            "recommendation":           "real ✅ (Income & DTI Engine)",
        },
        "docs": "/docs",
    }


@app.get("/health", tags=["Root"])
async def health_check():
    return {"status": "ok"}

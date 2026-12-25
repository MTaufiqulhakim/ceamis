# app/utils/preprocessor.py
"""
Preprocessor Utility — CEAMIS AI Service

Menangani: Load artifacts & pure-NumPy inference untuk Model 3 (Risk Profile)
tanpa ketergantungan runtime TensorFlow.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import joblib
import numpy as np

BASE = Path(__file__).resolve().parent.parent / "models"


def _softmax(x: np.ndarray) -> np.ndarray:
    shifted = x - np.max(x, axis=-1, keepdims=True)
    exp_x = np.exp(shifted)
    return exp_x / np.sum(exp_x, axis=-1, keepdims=True)


def _apply_activation(x: np.ndarray, name: str) -> np.ndarray:
    if name == "relu":
        return np.maximum(0.0, x)
    if name == "softmax":
        return _softmax(x)
    if name in ("linear", "none", ""):
        return x
    raise ValueError(f"Unsupported activation: {name}")


class RiskProfileNumPyModel:
    """Exact pure-NumPy inference runtime for Model 3 (exported from risk_profile_v1.keras)."""

    def __init__(self, weights_path: Path | str, arch_path: Path | str):
        self.weights_path = Path(weights_path)
        self.arch_path = Path(arch_path)
        if not self.weights_path.exists() or not self.arch_path.exists():
            raise FileNotFoundError(
                f"Risk Profile NumPy artifacts not found in {self.weights_path.parent}. "
                "Run `python scripts/export_risk_weights.py` first."
            )

        self.arch: list[dict[str, Any]] = json.loads(self.arch_path.read_text(encoding="utf-8"))
        with np.load(self.weights_path) as data:
            self.weights: dict[str, np.ndarray] = {
                k: data[k].astype(np.float32) for k in data.files
            }

    def predict(self, X: np.ndarray, verbose: int = 0) -> np.ndarray:
        """Run deterministic forward pass matching Keras inference (training=False)."""
        del verbose
        x = np.asarray(X, dtype=np.float32)
        if x.ndim == 1:
            x = x[np.newaxis, :]

        for layer in self.arch:
            ltype = layer["type"]
            if ltype == "RiskProfileAttentionLayer":
                prefix = layer["prefix"]
                attention_weights = _softmax(x)
                attended = x * attention_weights
                x = attended @ self.weights[f"{prefix}_kernel"] + self.weights[f"{prefix}_bias"]
                x = _apply_activation(x, layer.get("activation", "relu"))
            elif ltype == "Dense":
                prefix = layer["prefix"]
                x = x @ self.weights[f"{prefix}_kernel"]
                if layer.get("has_bias", True):
                    x = x + self.weights[f"{prefix}_bias"]
                x = _apply_activation(x, layer.get("activation", "linear"))
            elif ltype == "BatchNormalization":
                prefix = layer["prefix"]
                eps = np.float32(layer.get("epsilon", 1e-3))
                mean = self.weights[f"{prefix}_moving_mean"]
                var = self.weights[f"{prefix}_moving_variance"]
                gamma = self.weights[f"{prefix}_gamma"]
                beta = self.weights[f"{prefix}_beta"]
                x = gamma * (x - mean) / np.sqrt(var + eps) + beta
            elif ltype == "Activation":
                x = _apply_activation(x, layer["activation"])
            else:
                raise ValueError(f"Unsupported layer type: {ltype}")

        return x.astype(np.float32)


# Singleton variables
_risk_model: RiskProfileNumPyModel | None = None
_risk_scaler: Any = None
_risk_features: list[str] | None = None


def load_risk_artifacts():
    """Load semua artefak Model 3 (Risk Profile) ke memori tanpa TensorFlow."""
    global _risk_model, _risk_scaler, _risk_features

    if _risk_model is None:
        print("Loading risk profile NumPy model...")
        _risk_model = RiskProfileNumPyModel(
            weights_path=BASE / "risk_profile_v1_weights.npz",
            arch_path=BASE / "risk_profile_v1_arch.json",
        )
        print("✅ Risk profile NumPy model loaded")

    if _risk_scaler is None:
        _risk_scaler = joblib.load(BASE / "scaler_risk.pkl")
        print("✅ Risk scaler loaded")

    if _risk_features is None:
        _risk_features = joblib.load(BASE / "feature_columns_risk.pkl")
        print(f"✅ Risk features loaded: {len(_risk_features)} features")

    return _risk_model, _risk_scaler, _risk_features


def preprocess_risk_input(data: dict, features: list) -> np.ndarray:
    """Susun feature vector dari request data sesuai urutan training."""
    vector = []
    for f in features:
        val = data.get(f, 0.0)
        if isinstance(val, bool):
            val = float(val)
        vector.append(float(val))
    return np.array([vector], dtype=np.float32)

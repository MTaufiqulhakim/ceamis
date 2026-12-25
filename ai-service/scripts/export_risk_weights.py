"""Export Model 3 (risk_profile_v1.keras) weights to pure-NumPy artifacts.

Run once locally where TensorFlow is installed:
    python scripts/export_risk_weights.py
"""

from __future__ import annotations

import json
import os
from pathlib import Path

os.environ["TF_CPP_MIN_LOG_LEVEL"] = "3"

import numpy as np
import tensorflow as tf


class RiskProfileAttentionLayer(tf.keras.layers.Layer):
    """Custom attention layer matching the training notebook."""

    def __init__(self, units: int = 32, **kwargs):
        super().__init__(**kwargs)
        self.units = units
        self.dense = tf.keras.layers.Dense(units, activation="relu")

    def call(self, inputs):
        attention_weights = tf.nn.softmax(inputs, axis=-1)
        attended = inputs * attention_weights
        return self.dense(attended)

    def get_config(self):
        config = super().get_config()
        config.update({"units": self.units})
        return config


def _activation_name(layer) -> str:
    act = getattr(layer, "activation", None)
    if act is None:
        return "linear"
    return getattr(act, "__name__", str(act))


def export_weights(keras_path: Path, npz_path: Path, arch_path: Path) -> None:
    model = tf.keras.models.load_model(
        str(keras_path),
        custom_objects={"RiskProfileAttentionLayer": RiskProfileAttentionLayer},
        compile=False,
    )

    arch: list[dict] = []
    weights: dict[str, np.ndarray] = {}

    for idx, layer in enumerate(model.layers):
        cls_name = layer.__class__.__name__
        prefix = f"layer_{idx}"

        if cls_name in ("InputLayer", "Dropout"):
            continue

        if cls_name == "RiskProfileAttentionLayer":
            layer_weights = layer.get_weights()
            if len(layer_weights) != 2:
                raise ValueError(f"Expected 2 weights for {cls_name}, got {len(layer_weights)}")
            weights[f"{prefix}_kernel"] = layer_weights[0].astype(np.float32)
            weights[f"{prefix}_bias"] = layer_weights[1].astype(np.float32)
            arch.append({
                "type": "RiskProfileAttentionLayer",
                "prefix": prefix,
                "activation": _activation_name(layer.dense),
            })
        elif cls_name == "Dense":
            layer_weights = layer.get_weights()
            weights[f"{prefix}_kernel"] = layer_weights[0].astype(np.float32)
            if len(layer_weights) > 1:
                weights[f"{prefix}_bias"] = layer_weights[1].astype(np.float32)
            arch.append({
                "type": "Dense",
                "prefix": prefix,
                "activation": _activation_name(layer),
                "has_bias": len(layer_weights) > 1,
            })
        elif cls_name == "BatchNormalization":
            layer_weights = layer.get_weights()
            # Keras order when center=True, scale=True: [gamma, beta, moving_mean, moving_variance]
            weights[f"{prefix}_gamma"] = layer_weights[0].astype(np.float32)
            weights[f"{prefix}_beta"] = layer_weights[1].astype(np.float32)
            weights[f"{prefix}_moving_mean"] = layer_weights[2].astype(np.float32)
            weights[f"{prefix}_moving_variance"] = layer_weights[3].astype(np.float32)
            arch.append({
                "type": "BatchNormalization",
                "prefix": prefix,
                "epsilon": float(layer.epsilon),
            })
        elif cls_name == "Activation":
            arch.append({
                "type": "Activation",
                "activation": _activation_name(layer),
            })
        else:
            raise ValueError(f"Unsupported layer type during export: {cls_name}")

    np.savez_compressed(npz_path, **weights)
    arch_path.write_text(json.dumps(arch, indent=2), encoding="utf-8")
    print(f"Exported {len(arch)} layers ({len(weights)} arrays) -> {npz_path.name}, {arch_path.name}")


if __name__ == "__main__":
    models_dir = Path(__file__).resolve().parent.parent / "app" / "models"
    export_weights(
        keras_path=models_dir / "risk_profile_v1.keras",
        npz_path=models_dir / "risk_profile_v1_weights.npz",
        arch_path=models_dir / "risk_profile_v1_arch.json",
    )

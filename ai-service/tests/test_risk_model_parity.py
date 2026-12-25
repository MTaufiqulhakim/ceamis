import os
import sys
from pathlib import Path
import joblib
import numpy as np
import pytest

MODELS_DIR = Path(__file__).resolve().parent.parent / "app" / "models"


def _build_reference_keras_model():
    os.environ["TF_CPP_MIN_LOG_LEVEL"] = "3"
    tf = pytest.importorskip("tensorflow")

    class RiskProfileAttentionLayer(tf.keras.layers.Layer):
        def __init__(self, units=32, **kwargs):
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

    return tf.keras.models.load_model(
        str(MODELS_DIR / "risk_profile_v1.keras"),
        custom_objects={"RiskProfileAttentionLayer": RiskProfileAttentionLayer},
        compile=False,
    )


def test_risk_model_parity_random_and_extreme():
    """Verify RiskProfileNumPyModel matches risk_profile_v1.keras within <1e-5 on random + boundary inputs."""
    from app.utils.preprocessor import RiskProfileNumPyModel, load_risk_artifacts

    keras_model = _build_reference_keras_model()
    numpy_model, scaler, features = load_risk_artifacts()
    assert isinstance(numpy_model, RiskProfileNumPyModel)

    rng = np.random.default_rng(42)
    n_features = len(features)

    random_raw = np.column_stack([
        rng.uniform(-0.5, 0.8, 100),   # saving_rate
        rng.uniform(0.0, 1.0, 100),    # dti_ratio
        rng.uniform(0.0, 1.0, 100),    # disposable_ratio
        rng.uniform(0.0, 1.5, 100),    # expense_ratio
        rng.uniform(0.0, 1.0, 100),    # ceamis_score
        rng.integers(0, 2, 100),       # punya_tabungan
        rng.uniform(0.0, 24.0, 100),   # jumlah_tabungan_bulan
        rng.integers(1, 6, 100),       # SAVEHABIT
        rng.integers(1, 6, 100),       # SELFCONTROL_1
        rng.integers(1, 7, 100),       # SCFHORIZON
        rng.integers(1, 5, 100),       # FINGOALS
        rng.integers(0, 3, 100),       # toleransi_rugi_enc
        rng.integers(0, 2, 100),       # tujuan_keuangan_enc
        rng.integers(0, 5, 100),       # tanggungan_keluarga
        rng.integers(18, 65, 100),     # Age
        rng.integers(1, 4, 100),       # city_tier_enc
        rng.integers(0, 2, 100),       # occ_Professional
        rng.integers(0, 2, 100),       # occ_Retired
        rng.integers(0, 2, 100),       # occ_Self_Employed
        rng.integers(0, 2, 100),       # occ_Student
    ]).astype(np.float32)

    boundary_raw = np.array([
        [0.0] * n_features,
        [-0.8, 1.0, 0.0, 1.8, 0.05, 0, 0.0, 1, 1, 1, 1, 0, 0, 5, 18, 3, 0, 0, 0, 1],
        [0.6, 0.0, 0.7, 0.3, 0.98, 1, 36.0, 5, 5, 6, 4, 2, 1, 0, 35, 1, 1, 0, 0, 0],
        [0.0, 1.0, 0.0, 1.0, 0.5, 1, 0.0, 3, 3, 3, 3, 1, 1, 0, 65, 2, 0, 1, 0, 0],
        [-2.0, 1.0, -1.0, 3.0, 0.0, 0, 0.0, 1, 1, 1, 1, 0, 0, 10, 17, 3, 0, 0, 0, 1],
        [0.95, 0.0, 0.95, 0.05, 1.0, 1, 120.0, 5, 5, 6, 4, 2, 1, 0, 25, 1, 0, 0, 1, 0],
    ], dtype=np.float32)

    X_raw = np.vstack([random_raw, boundary_raw])
    X_scaled = scaler.transform(X_raw).astype(np.float32)

    keras_proba = keras_model.predict(X_scaled, verbose=0)
    numpy_proba = numpy_model.predict(X_scaled, verbose=0)

    assert numpy_proba.shape == keras_proba.shape == (len(X_raw), 3)
    assert np.all(np.isfinite(numpy_proba))
    assert np.allclose(numpy_proba.sum(axis=-1), 1.0, atol=1e-5)

    max_abs_diff = float(np.max(np.abs(keras_proba - numpy_proba)))
    assert max_abs_diff < 1e-5, f"Parity diff too large: {max_abs_diff}"
    assert np.array_equal(np.argmax(keras_proba, axis=-1), np.argmax(numpy_proba, axis=-1))


def test_load_risk_artifacts_works_without_tensorflow(monkeypatch):
    """Ensure load_risk_artifacts does not import tensorflow and predicts valid probabilities."""
    import app.utils.preprocessor as prep
    from app.services.risk_predictor import RiskPredictor

    monkeypatch.setitem(sys.modules, "tensorflow", None)
    prep._risk_model = None
    prep._risk_scaler = None
    prep._risk_features = None

    model, scaler, features = prep.load_risk_artifacts()
    assert len(features) == 20
    assert isinstance(model, prep.RiskProfileNumPyModel)

    predictor = RiskPredictor()
    sample = {
        "saving_rate": 0.138,
        "dti_ratio": 0.0,
        "disposable_ratio": 0.382,
        "expense_ratio": 0.618,
        "ceamis_score": 0.544,
        "punya_tabungan": 1,
        "jumlah_tabungan_bulan": 1.34,
        "SAVEHABIT": 4,
        "SELFCONTROL_1": 5,
        "SCFHORIZON": 5,
        "FINGOALS": 4,
        "toleransi_rugi_enc": 1,
        "tujuan_keuangan_enc": 1,
        "tanggungan_keluarga": 0,
        "Age": 22,
        "city_tier_enc": 1,
        "occ_Professional": 0,
        "occ_Retired": 0,
        "occ_Self_Employed": 0,
        "occ_Student": 1,
    }
    proba = predictor.predict_risk(sample)
    assert proba.shape == (3,)
    assert np.all(np.isfinite(proba))
    assert abs(float(proba.sum()) - 1.0) < 1e-5

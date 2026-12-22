"""Two models, both tested on the most recent weeks rather than on a random sample.

1. `offense_model`: given that a crime was reported, which type is it?
2. `count_model`: how likely is at least one report in an area during a shift?
"""

import numpy as np
import pandas as pd
from lightgbm import LGBMClassifier
from sklearn.compose import ColumnTransformer
from sklearn.dummy import DummyClassifier
from sklearn.ensemble import RandomForestClassifier
from sklearn.linear_model import PoissonRegressor
from sklearn.metrics import (
    accuracy_score, brier_score_loss, classification_report, f1_score, log_loss,
    mean_poisson_deviance, roc_auc_score,
)
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import OneHotEncoder

from .data import SHIFTS

SEED = 42
TEST_START = pd.Timestamp("2024-09-01", tz="America/New_York")

ORIGINAL_FEATURES = ["shift", "method", "block", "anc", "ward", "district"]
CATEGORICAL = ["method", "anc", "psa"]
NUMERIC = ["latitude", "longitude", "hour", "weekday", "duration_h"]


def time_split(df, column="reported_at"):
    late = df[column] >= TEST_START
    return df[~late], df[late]


# ---------------------------------------------------------------- offense type

def offense_features(df: pd.DataFrame) -> pd.DataFrame:
    """Features for the offense model.

    Nothing derived from the report time is used. Every homicide in the file is
    stamped as reported at exactly 12 am on the MIDNIGHT shift, whatever happened,
    so `shift` or a reporting delay would give the answer away.
    """
    out = df[["method", "anc", "psa", "latitude", "longitude"]].copy()
    out["hour"] = df["started_at"].dt.hour
    out["weekday"] = df["started_at"].dt.dayofweek
    out["duration_h"] = (
        (df["ended_at"] - df["started_at"]).dt.total_seconds() / 3600).clip(0, 24 * 30)
    return out


def _score(y_true, model, X):
    proba = model.predict_proba(X)
    pred = model.classes_[proba.argmax(axis=1)]
    return {
        "accuracy": accuracy_score(y_true, pred),
        "macro_f1": f1_score(y_true, pred, average="macro", zero_division=0),
        "log_loss": log_loss(y_true, proba, labels=model.classes_),
    }, pred


def offense_model(df: pd.DataFrame) -> dict:
    # Five arsons in ten months are too few to learn from or to score.
    df = df[df["offense"] != "ARSON"]
    train, test = time_split(df)
    y_train, y_test = train["offense"], test["offense"]
    results = {}

    baseline = DummyClassifier(strategy="prior").fit(train[["psa"]], y_train)
    results["Always guess the commonest"], _ = _score(y_test, baseline, test[["psa"]])

    # The run that was interrupted in the first version of this project.
    original = make_pipeline(
        OneHotEncoder(handle_unknown="ignore"),
        RandomForestClassifier(n_estimators=100, n_jobs=-1, random_state=SEED),
    ).fit(train[ORIGINAL_FEATURES], y_train)
    results["Original random forest"], _ = _score(y_test, original, test[ORIGINAL_FEATURES])

    encode = ColumnTransformer([
        ("cat", OneHotEncoder(handle_unknown="ignore", sparse_output=False), CATEGORICAL),
        ("num", "passthrough", NUMERIC),
    ]).set_output(transform="pandas")
    final = make_pipeline(encode, LGBMClassifier(
        n_estimators=200, learning_rate=0.04, num_leaves=15, min_child_samples=40,
        subsample=0.8, subsample_freq=1, colsample_bytree=0.6,
        random_state=SEED, n_jobs=4, verbose=-1,
    )).fit(offense_features(train), y_train)
    results["LightGBM"], pred = _score(y_test, final, offense_features(test))

    report = classification_report(y_test, pred, output_dict=True, zero_division=0)
    per_class = [
        {"offense": name, **{k: report[name][k] for k in ("precision", "recall", "f1-score")},
         "n": int(report[name]["support"])}
        for name in y_test.value_counts().index
    ]
    return {"scores": results, "per_class": per_class,
            "n_train": len(train), "n_test": len(test)}


# -------------------------------------------------- chance of a report by area

def shift_counts(df: pd.DataFrame) -> pd.DataFrame:
    """One row per police service area, date and shift, including the empty ones."""
    last_full_day = df["reported_at"].max().normalize().tz_localize(None)
    days = pd.date_range("2024-01-01", last_full_day, freq="D")
    grid = pd.MultiIndex.from_product(
        [sorted(df["psa"].unique()), days, SHIFTS], names=["psa", "date", "shift"])
    # The date is the calendar date of the report, so a midnight shift that runs
    # over 12 am is split between two dates. Homicides carry no usable shift.
    usable = df[df["offense"] != "HOMICIDE"]
    date = usable["reported_at"].dt.tz_localize(None).dt.normalize().rename("date")
    counts = usable.groupby(["psa", date, "shift"]).size()
    out = counts.reindex(grid, fill_value=0).rename("n").reset_index()
    out["weekday"] = out["date"].dt.dayofweek
    out["psa_shift"] = out["psa"].astype(str) + out["shift"]
    out["shift_weekday"] = out["shift"] + out["weekday"].astype(str)
    return out


COUNT_FEATURES = ["psa", "psa_shift", "shift_weekday"]


def _fit_counts(train):
    return make_pipeline(
        OneHotEncoder(handle_unknown="ignore"), PoissonRegressor(alpha=1e-4, max_iter=500),
    ).fit(train[COUNT_FEATURES], train["n"])


def count_model(df: pd.DataFrame) -> dict:
    counts = shift_counts(df)
    late = counts["date"] >= TEST_START.tz_localize(None)
    train, test = counts[~late], counts[late]
    seen = (test["n"] > 0).astype(int)

    def score(rate):
        p = 1 - np.exp(-rate)
        return {"poisson_deviance": mean_poisson_deviance(test["n"], rate),
                "brier": brier_score_loss(seen, p), "auc": roc_auc_score(seen, p)}

    rate = _fit_counts(train).predict(test[COUNT_FEATURES])
    area_mean = test["psa"].map(train.groupby("psa")["n"].mean()).to_numpy()
    scores = {"City-wide average": score(np.full(len(test), train["n"].mean())),
              "Average for the area": score(area_mean),
              "Poisson regression": score(rate)}

    p = 1 - np.exp(-rate)
    bins = pd.qcut(p, 10, labels=False)
    calibration = [{"predicted": float(p[bins == b].mean()), "observed": float(seen[bins == b].mean())}
                   for b in range(10)]

    # Refit on everything for the table the demo shows.
    final = _fit_counts(counts)
    table = counts.drop_duplicates(["psa", "shift", "weekday"])[["psa", "shift", "weekday"] + COUNT_FEATURES[1:]]
    table = table.assign(rate=final.predict(table[COUNT_FEATURES]))
    table["probability"] = 1 - np.exp(-table["rate"])
    return {"scores": scores, "calibration": calibration, "n_test": len(test),
            "table": table[["psa", "shift", "weekday", "rate", "probability"]]}

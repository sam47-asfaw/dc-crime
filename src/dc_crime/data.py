"""Load and clean the DC Open Data crime incidents extract."""

from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.neighbors import KNeighborsClassifier

ROOT = Path(__file__).resolve().parents[2]
RAW_CSV = ROOT / "data" / "dc_crime_nov_2024.csv"
LOCAL_TZ = "America/New_York"

VIOLENT = ("HOMICIDE", "SEX ABUSE", "ASSAULT W/DANGEROUS WEAPON", "ROBBERY")
SHIFTS = ("DAY", "EVENING", "MIDNIGHT")

KEEP = [
    "ccn", "reported_at", "started_at", "ended_at", "shift", "method", "offense", "violent",
    "block", "ward", "anc", "district", "psa", "latitude", "longitude",
]


def _fill_from_nearest(df: pd.DataFrame, column: str) -> pd.Series:
    """Fill a missing area code with that of the nearest incident that has one.

    Every incident has coordinates, so this is far closer to the truth than a
    city-wide median or mode, which would move the incident across town.
    """
    known = df[column].notna()
    if known.all():
        return df[column]
    # A degree of longitude is shorter than one of latitude at DC's latitude.
    xy = np.c_[df["latitude"], df["longitude"] * np.cos(np.radians(38.9))]
    knn = KNeighborsClassifier(n_neighbors=1).fit(xy[known], df.loc[known, column].astype(str))
    filled = df[column].astype("object").copy()
    filled[~known] = knn.predict(xy[~known])
    return filled


def clean(raw: pd.DataFrame) -> pd.DataFrame:
    df = raw.rename(columns=str.lower)

    # The file stores UTC. Hours and weekdays only mean something in local time.
    for source, target in [
        ("report_dat", "reported_at"), ("start_date", "started_at"), ("end_date", "ended_at"),
    ]:
        df[target] = pd.to_datetime(df[source], utc=True).dt.tz_convert(LOCAL_TZ)
    df["started_at"] = df["started_at"].fillna(df["reported_at"])
    df["ended_at"] = df["ended_at"].fillna(df["started_at"])

    for column in ("ward", "psa", "anc"):
        df[column] = _fill_from_nearest(df, column)
    for column in ("ward", "psa"):
        df[column] = df[column].astype(float).astype(int)
    # A police service area is numbered by its district: PSA 405 is in district 4.
    df["district"] = df["psa"] // 100

    df["violent"] = df["offense"].isin(VIOLENT)
    # Rows sharing a case number are kept: they are separate victims of one homicide case.
    return df[KEEP].sort_values("reported_at", kind="stable").reset_index(drop=True)


def load(path: Path = RAW_CSV) -> pd.DataFrame:
    return clean(pd.read_csv(path, encoding="utf-8-sig"))

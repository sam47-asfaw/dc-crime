import json
import re

import pandas as pd
import pytest

from dc_crime.data import RAW_CSV, ROOT, clean, load
from dc_crime.models import TEST_START, offense_features, shift_counts, time_split


@pytest.fixture(scope="module")
def df():
    return load()


def test_nothing_is_lost_or_missing(df):
    assert len(df) == len(pd.read_csv(RAW_CSV))
    assert df.notna().all().all()


def test_local_time_agrees_with_the_police_shift(df):
    """Right only if the file's UTC times were converted to DC time."""
    day = df[df["shift"] == "DAY"]["reported_at"].dt.hour
    evening = df[df["shift"] == "EVENING"]["reported_at"].dt.hour
    assert day.between(7, 15).all()
    assert evening.between(15, 23).all()


def test_missing_area_comes_from_the_nearest_incident():
    raw = pd.read_csv(RAW_CSV, nrows=200)
    row = raw.index[raw["PSA"].notna()][0]
    twin = raw.loc[[row]].assign(PSA=None, WARD=None, ANC=None, CCN=-1)
    cleaned = clean(pd.concat([raw, twin], ignore_index=True)).set_index("ccn")
    assert cleaned.loc[-1, "psa"] == raw.loc[row, "PSA"]
    assert cleaned.loc[-1, "ward"] == raw.loc[row, "WARD"]


def test_homicides_carry_no_real_report_time(df):
    """The reason the offense model may not see anything based on report time."""
    homicides = df[df["offense"] == "HOMICIDE"]
    assert (homicides["shift"] == "MIDNIGHT").all()
    assert (homicides["reported_at"].dt.hour == 0).all()
    assert not {"shift", "delay_h", "reported_at"} & set(offense_features(df).columns)


def test_split_keeps_the_future_out_of_training(df):
    train, test = time_split(df)
    assert train["reported_at"].max() < TEST_START <= test["reported_at"].min()
    assert len(train) + len(test) == len(df)


def test_shift_counts_cover_every_shift_once(df):
    counts = shift_counts(df)
    assert not counts.duplicated(["psa", "date", "shift"]).any()
    assert len(counts) == df["psa"].nunique() * 309 * 3
    assert counts["n"].sum() == (df["offense"] != "HOMICIDE").sum()


def test_demo_data_matches_the_source(df):
    text = (ROOT / "demo" / "data.js").read_text()
    demo = json.loads(re.fullmatch(r"window\.CRIME=(.*);\n", text, re.S).group(1))
    rows = [demo["incidents"][i:i + 6] for i in range(0, len(demo["incidents"]), 6)]
    assert len(rows) == len(df)
    names = pd.Series([demo["offenses"][r[1]] for r in rows]).value_counts()
    assert names.to_dict() == df["offense"].value_counts().to_dict()
    assert pd.Series([r[5] for r in rows]).value_counts().to_dict() == df["ward"].value_counts().to_dict()
    chances = [p for area in demo["chances"].values() for days in area.values() for p in days]
    assert len(chances) == df["psa"].nunique() * 21
    assert all(0 < p < 1 for p in chances)

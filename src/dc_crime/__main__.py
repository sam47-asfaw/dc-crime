"""Run everything: `python -m dc_crime` writes reports/results.json and demo/data.js."""

import json

from .data import ROOT, load
from .models import count_model, offense_model

OFFENSES = [
    "THEFT/OTHER", "THEFT F/AUTO", "MOTOR VEHICLE THEFT", "ROBBERY",
    "ASSAULT W/DANGEROUS WEAPON", "BURGLARY", "HOMICIDE", "SEX ABUSE", "ARSON",
]


def rounded(value, digits=4):
    if isinstance(value, float):
        return round(value, digits)
    if isinstance(value, dict):
        return {k: rounded(v, digits) for k, v in value.items()}
    if isinstance(value, list):
        return [rounded(v, digits) for v in value]
    return value


def demo_data(df, results, table) -> dict:
    """Pack the incidents tightly: one row per block, one short row per incident."""
    blocks = df.groupby("block", sort=True).agg(
        lon=("longitude", "median"), lat=("latitude", "median"),
        ward=("ward", "first"), psa=("psa", "first")).reset_index()
    block_id = {name: i for i, name in enumerate(blocks["block"])}
    offense_id = {name: i for i, name in enumerate(OFFENSES)}
    # block, offense, report month (1-11), weekday (0 = Monday) and hour it started, ward
    incidents = [
        value
        for row in zip(
            df["block"].map(block_id), df["offense"].map(offense_id),
            df["reported_at"].dt.month, df["started_at"].dt.dayofweek,
            df["started_at"].dt.hour, df["ward"])
        for value in map(int, row)
    ]
    chances = {}
    for row in table.sort_values(["psa", "shift", "weekday"]).itertuples():
        chances.setdefault(str(row.psa), {}).setdefault(row.shift, []).append(round(row.probability, 3))
    return {
        "offenses": OFFENSES,
        "blocks": [[b.block, round(b.lon, 5), round(b.lat, 5), int(b.ward), int(b.psa)]
                   for b in blocks.itertuples()],
        "incidents": incidents,
        "chances": chances,
        "results": results,
    }


def main():
    df = load()
    offense, count = offense_model(df), count_model(df)
    table = count.pop("table")
    results = rounded({"incidents": len(df), "offense_model": offense, "count_model": count})

    (ROOT / "reports").mkdir(exist_ok=True)
    (ROOT / "reports" / "results.json").write_text(json.dumps(results, indent=2) + "\n")
    payload = json.dumps(demo_data(df, results, table), separators=(",", ":"))
    # A script rather than JSON, so the page also opens straight from disk.
    (ROOT / "demo" / "data.js").write_text(f"window.CRIME={payload};\n")
    print(json.dumps(results, indent=2))


if __name__ == "__main__":
    main()

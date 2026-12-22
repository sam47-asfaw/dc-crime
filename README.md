# DC crime 2024

What was reported to police in Washington DC between January 1 and November 4, 2024, where and when, and how much of it can be predicted.

**Demo:** open `demo/index.html` in a browser. It is a static page with no server or build step.

## What it shows

- 84% of the 24,535 reports are thefts: from shops and people, from vehicles, or of vehicles.
- Reports rose from 66 a day in March to 96 a day in October.
- Guns were used in 58% of robberies, 65% of assaults with a dangerous weapon and 84% of homicides.
- Wards 7 and 8 have 24% of all reports but 60% of homicides.

These are counts of reports. They are not adjusted for population, and they say nothing about the risk to any one person.

## The models

Both learn from January to August and are tested on reports from September 1 on.

**How likely is a report?** A Poisson regression estimates the chance of at least one report in each of the 57 police service areas, by weekday and shift.

| | Brier score (lower is better) | AUC |
|---|---|---|
| City-wide average | 0.231 | 0.50 |
| Average for the area | 0.216 | 0.65 |
| **Poisson regression** | **0.204** | **0.70** |

**Which offense was it?** A LightGBM classifier uses the place, start hour, weekday, duration and weapon of a report.

| | Accuracy | Macro F1 | Log loss |
|---|---|---|---|
| Always guess theft | 45% | 0.08 | 1.48 |
| Original random forest | 53% | 0.31 | 2.59 |
| **LightGBM** | **57%** | **0.35** | **1.09** |

It is weak on rare offenses: it finds 8% of burglaries, 12% of homicides and none of the 17 sex abuse cases.

## Things to know about the data

- Times are stored in UTC. They are converted to DC time here; without that, every hour and many weekdays are wrong.
- Every homicide is stamped as reported at exactly 12 am on the midnight shift. A model that sees the shift or the reporting delay is given the answer, so neither is used. The original random forest does see the shift, which flatters its score.
- A missing ward or police area is filled from the nearest incident that has one.
- Homicide rows that share a case number are separate victims, so they are kept.

## Run it

```sh
pip install -r requirements.txt
PYTHONPATH=src python -m dc_crime   # retrains, writes reports/results.json and demo/data.js
pytest
```

| Path | |
|---|---|
| `data/` | the file as downloaded |
| `src/dc_crime/` | cleaning, models and export |
| `notebooks/analysis.ipynb` | the exploration, with charts |
| `demo/` | the interactive page |

Source: [Crime Incidents in 2024, Open Data DC](https://opendata.dc.gov/datasets/c5a9f33ffca546babbd91de1969e742d_6/explore), downloaded in November 2024.

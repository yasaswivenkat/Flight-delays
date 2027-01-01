# AeroPulse - Flight Delay Prediction Platform

## Project Overview

AeroPulse is an end-to-end machine learning web application that predicts flight arrival delays, expected delay minutes, and cancellation or diversion risk using historical 2016 Delta Air Lines data across five major US hubs. It supports both pre-departure predictions (when booking or planning) and post-departure predictions (after pushback, using exact minute-level departure delay), wrapped inside a Flask REST API and an interactive web dashboard.

This version replaces an earlier prototype whose live serving accuracy had dropped to 19.19% due to missing feature scaling in `flight.pkl`, time format mismatch (`CRS_ARR_TIME` floored to hours in training vs raw `HHMM` in serving), and reversed `HHMM` subtraction in `app.py`.

Live Demo: https://flight-delays-gxqr.onrender.com/

## Key Features

- Dual-mode delay prediction: Pre-Departure (schedule-only, zero leakage) and Post-Departure (minute-exact, midnight-safe departure delay using `>= 15` threshold).
- Expected arrival delay regression with MAE confidence band and estimated actual arrival clock.
- Dedicated cancellation and diversion risk classifier trained separately from completed flights.
- Per-prediction explanation showing baseline-ablation feature impacts, plain-English summary, and recommended connection buffer.
- What-if sensitivity simulator across departure hour, month, day of week, and departure delay minutes, plus a 4-flight comparison matrix.
- Multi-leg trip connection analyzer running 5,000-draw Monte Carlo missed-connection simulations from real validation residuals.
- Interactive US hub network map and 20-route performance leaderboard with CSV export.
- Cross-filtered analytics dashboard covering monthly trends, delay distribution, airport comparisons, propagation curve, day-by-hour heatmap, and Pearson correlation matrix.
- Searchable SQLite historical flight explorer covering all 11,231 flights with one-click replay in the predictor.
- Batch CSV risk scorer (up to 2,000 rows) with template download and scored CSV export.
- Model lab comparing baselines and six trained classifiers using 5-fold stratified CV, holdout test, chronological Nov-Dec split, ROC/PR/calibration curves, confusion matrix, slice metrics, and selection rationale.
- Persistent prediction history with actual-outcome feedback tracking, watched routes, REST API console, OpenAPI 3.0 specification, dark/light theme, and keyboard command palette (`Ctrl+K`).

## Tech Stack

- Language: Python 3.13 / 3.14
- Web Framework: Flask 3.0.3, Gunicorn 27.0.1
- Machine Learning: scikit-learn 1.10.0, NumPy 2.3.4, Pandas 3.0.0, SciPy 1.18.1, Joblib 1.5.2
- Database: SQLite (standard library `sqlite3`)
- Frontend: HTML5, CSS3, vanilla JavaScript, inline SVG charts and hub map (no external CDN dependencies)
- Testing and CI: pytest 9.2.0, GitHub Actions
- Deployment: Render (`render.yaml`, `Procfile`), Docker (`Dockerfile`)

## Datasets

Source file: `flightdata.csv` (11,231 rows, 26 columns).

- Scope: Year 2016 only, carrier `DL` (Delta Air Lines), 5 hubs (`ATL`, `DTW`, `JFK`, `MSP`, `SEA`), 20 directed routes, 690 unique flight numbers, 789 tail numbers.
- Completed flights: 11,043 rows (9,668 on-time at 87.55%, 1,375 delayed at 12.45%).
- Disruptions: 114 cancelled flights (107 never departed, 7 departed and returned) and 74 diverted flights.
- Data cleaning: dropped constant/empty columns (`YEAR`, `UNIQUE_CARRIER`, `Unnamed: 25`), normalized `2400` timestamps to `0`, and separated cancelled/diverted flights from arrival-delay classification so they are not mislabeled.
- Engineered features: cyclical sin/cos encodings for time, month, and day of week; quarter, weekend, summer peak, and holiday window flags; route pair, distance, and scheduled elapsed time. Post-departure adds exact `dep_delay`, clipped `dep_delay`, `dep_del15`, `delay_ratio`, and severe-delay indicator (`>= 45` min).

## Algorithms

- HistGradientBoosting (classification for pre-departure, post-departure, and disruption; regression for expected arrival delay minutes)
- Random Forest Classifier (`n_estimators=200`, `max_depth=12`, `min_samples_leaf=8`)
- Extra Trees Classifier (`n_estimators=200`, `max_depth=14`, `min_samples_leaf=6`)
- Logistic Regression (`StandardScaler` + `OneHotEncoder`, `alpha=2.0`, `max_iter=1000`)
- Regularized Decision Tree Classifier (`max_depth=6`, `min_samples_leaf=20`)
- MLP Neural Network (`MLPClassifier`, hidden layers `(64, 32)`, `alpha=0.01`, early stopping)
- Baselines: Majority Class (`DummyClassifier`) and Rule Baseline (`ARR_DEL15 = DEP_DEL15`)
- Validation: 80/20 stratified holdout split, 5-fold stratified cross-validation, chronological split (Jan-Oct train vs Nov-Dec test), baseline-ablation explainability, and empirical-residual Monte Carlo simulation.

## Models Used and Evaluation Metrics

Completed flights (`n=11,043`) are used for delay classification and regression. All 11,231 rows are used for the disruption classifier. Rare-event class weighting was removed to keep predicted probabilities calibrated. Models are compared across six distinct ML algorithms and selected by 5-fold CV PR-AUC because delayed flights are the minority class (12.45%).

### Classification Benchmarks

ROC-AUC and PR-AUC are 5-fold stratified CV scores; Accuracy and F1 are holdout test scores.

| Mode | Model | ROC-AUC | PR-AUC | Accuracy | F1 |
|---|---|---:|---:|---:|---:|
| Pre-Dep | HistGradientBoosting (selected) | 0.6976 | 0.2864 | 0.8004 | 0.3142 |
| Pre-Dep | Random Forest | 0.6850 | 0.2531 | 0.7646 | 0.3194 |
| Pre-Dep | Extra Trees | 0.6787 | 0.2455 | 0.7605 | 0.2918 |
| Pre-Dep | Decision Tree (regularized) | 0.6655 | 0.2481 | 0.7012 | 0.2763 |
| Pre-Dep | Logistic Regression | 0.6606 | 0.2288 | 0.7230 | 0.2537 |
| Pre-Dep | MLP Neural Network | 0.6244 | 0.2082 | 0.7239 | 0.2057 |
| Post-Dep | Logistic Regression (selected) | 0.9175 | 0.8035 | 0.9439 | 0.7316 |
| Post-Dep | Extra Trees | 0.9177 | 0.8011 | 0.9384 | 0.7344 |
| Post-Dep | Random Forest | 0.9151 | 0.8009 | 0.9434 | 0.7423 |
| Post-Dep | HistGradientBoosting | 0.9142 | 0.7978 | 0.9452 | 0.7442 |
| Post-Dep | MLP Neural Network | 0.9106 | 0.7943 | 0.9411 | 0.7280 |
| Post-Dep | Decision Tree (regularized) | 0.8950 | 0.7626 | 0.9457 | 0.7425 |

### Best Model Selection by Dataset Type

- Pre-Departure: **HistGradientBoosting** performs best (highest PR-AUC 0.2864 and ROC-AUC 0.6976) by capturing non-linear interactions across month, hub, and departure hour.
- Post-Departure: **Logistic Regression** is selected (highest PR-AUC 0.8035, 94.39% accuracy) because arrival delay tracks departure delay almost linearly (`r=0.94`).

### Regression and Disruption Models

| Model | Task | Score |
|---|---|---|
| HistGradientBoosting Regressor (Pre-Dep) | Arrival delay (min) | MAE 18.76, R2 0.1086 |
| HistGradientBoosting Regressor (Post-Dep) | Arrival delay (min) | MAE 9.59, R2 0.8833 |
| HistGradientBoosting Classifier | Cancel or divert | ROC-AUC 0.8434, PR-AUC 0.4355 |

Note on limitations: the dataset covers 2016 Delta flights at five hubs without live weather, ATC, or inbound tail-number feeds. Pre-departure chronological F1 drops on Nov-Dec because December has a 22.3% delay rate compared with 5.5% in November.

## Architectural Diagram

```text
+------------------+      +---------------------+      +------------------------+
|  flightdata.csv  | ---> |   train_models.py   | ---> |  models/bundle.joblib  |
|  11,231 flights  |      |  ml_core pipelines  |      |  models/metrics.json   |
+------------------+      +---------------------+      |  flight.pkl            |
         |                                             +------------------------+
         v                                                         |
+------------------+                                               v
| SQLite Database  | <--------------------------------> +------------------------+
| data/aeropulse.db|                                    |    Flask Backend       |
| - flights        |                                    |    app.py (REST API)   |
| - history        |                                    |    /api/openapi.json   |
| - favorites      |                                    +------------------------+
+------------------+                                               |
                                                                   v
                                                        +------------------------+
                                                        |  Web UI (12 Views)     |
                                                        |  templates/index.html  |
                                                        |  static/css/app.css    |
                                                        |  static/js/charts.js   |
                                                        |  static/js/app.js      |
                                                        +------------------------+
```

## Project Structure

```text
Flight-delays/
|-- app.py                        # Flask server, 20 /api routes, OpenAPI 3.0 spec
|-- ml_core.py                    # Time math, feature engineering, inference, simulations
|-- train_models.py               # Trains 6 ML models, regressors, and disruption model
|-- db.py                         # SQLite schema, flight seeding, analytics, history
|-- flightdata.csv                # Source dataset (11,231 flights, 2016, DL)
|-- flight.pkl                    # Saved post-departure pipeline (backward compatibility)
|-- flight delay analysis.ipynb   # Executed notebook (audit, EDA, 6-model benchmarks)
|
|-- models/                       # Trained model artifacts and metrics
|   |-- bundle.joblib             # All pre, post, regression, and disruption pipelines
|   `-- metrics.json              # Evaluation scores, curves, and slice metrics
|
|-- templates/
|   `-- index.html                # 12-view responsive web interface
|
|-- static/
|   |-- flight-bg.jpg             # Clean twilight aviation background image
|   |-- css/
|   |   `-- app.css               # Dark/light theme styles, layout, print styles
|   `-- js/
|       |-- charts.js             # Inline SVG charts and US hub network map
|       `-- app.js                # State, API client, Ctrl+K palette, CSV exports
|
|-- tests/
|   `-- test_app.py               # Automated pytest suite (8 tests)
|
|-- .github/
|   `-- workflows/
|       `-- ci.yml                # GitHub Actions CI (train + pytest)
|
|-- requirements.txt              # Pinned Python dependencies
|-- Procfile                      # Gunicorn start command for Render
|-- render.yaml                   # Render deployment blueprint
|-- Dockerfile                    # Container build configuration
|-- .dockerignore                 # Files excluded from Docker builds
|-- .gitignore                    # Local exclusions (.venv, .idea, DB, screenshots)
|-- Project_Documentation.pdf     # Technical project documentation (8-page PDF)
|-- LICENSE                       # MIT License
`-- README.md                     # Project documentation
```

## Quickstart and Installation

### 1. First-Time Setup (New Download)

Run these steps once after downloading or cloning the repository.

**Windows (PowerShell):**

```powershell
git clone https://github.com/yasaswivenkat/Flight-delays.git
cd Flight-delays
python -m venv .venv
.venv\Scripts\pip install -r requirements.txt
.venv\Scripts\python app.py
```

**macOS / Linux:**

```bash
git clone https://github.com/yasaswivenkat/Flight-delays.git
cd Flight-delays
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/python app.py
```

Open `http://127.0.0.1:5000` in your browser. Pre-trained models (`models/bundle.joblib`) are already included, and SQLite (`data/aeropulse.db`) seeds automatically on first launch.

### 2. Running Again (Already Set Up)

If you already completed setup once, you only need one command from the project folder:

**Windows (PowerShell):**

```powershell
.venv\Scripts\python app.py
```

**macOS / Linux:**

```bash
.venv/bin/python app.py
```

### 3. Optional Maintenance Commands

Run these only when you pull dependency changes, modify `train_models.py`, or want to run automated checks.

**Windows (PowerShell):**

```powershell
.venv\Scripts\pip install -r requirements.txt   # Only if requirements.txt changed
.venv\Scripts\python train_models.py            # Only to retrain all models
.venv\Scripts\pytest -v                         # Run automated test suite
```

**macOS / Linux:**

```bash
.venv/bin/pip install -r requirements.txt       # Only if requirements.txt changed
.venv/bin/python train_models.py                # Only to retrain all models
.venv/bin/pytest -v                             # Run automated test suite
```

### 4. Docker

```bash
docker build -t aeropulse .
docker run -p 5000:5000 aeropulse
```

### 5. Render Deployment

Live URL: https://flight-delays-gxqr.onrender.com/

Configured through `render.yaml` and `Procfile`. Start command:

```bash
gunicorn app:app --bind 0.0.0.0:$PORT --workers 1 --threads 4 --timeout 120
```

### Main API Endpoints

- `GET /api/health` - Service and database status
- `GET /api/overview` - Executive KPIs and best benchmark summary
- `GET /api/meta` - Airports, models, route defaults, and legacy audit details
- `GET /api/openapi.json` - OpenAPI 3.0.3 specification
- `POST /api/predict` - Pre- or post-departure delay, duration, and disruption prediction
- `POST /api/whatif` - Sensitivity curves by hour, month, day of week, and departure delay
- `POST /api/connection` - 2-3 leg Monte Carlo missed-connection analysis
- `POST /api/batch` and `GET /api/batch/template` - Batch CSV scoring and template download
- `GET /api/routes` and `GET /api/analytics` - Route summaries and cross-filtered EDA metrics
- `GET /api/flights`, `GET /api/flights/lookup`, `GET /api/flights/export` - Flight search, auto-fill, and CSV export
- `GET /api/models` - Full evaluation metrics and curve coordinates
- `GET/POST/DELETE /api/history`, `PATCH/DELETE /api/history/<id>`, `GET /api/history/export` - Prediction history and feedback
- `GET/POST /api/favorites`, `DELETE /api/favorites/<id>` - Watched routes
- `POST /prediction` - Backward-compatible legacy HTML form endpoint

## Team and Roles

| Team Member | Role | Primary Responsibilities |
|---|---|---|
| Yasaswi Venkat Vutla | Project Lead and Machine Learning Engineer | Dual-mode ML pipelines, feature engineering, 6-model benchmarking, probability calibration, ablation explainability, disruption modeling, and Monte Carlo connection simulation |
| Hemasri Vucha | Backend and API Developer | Flask architecture, 19 REST endpoints, OpenAPI 3.0 spec, SQLite data/history/feedback layer, thread-safe seeding, input validation, and CSV export security |
| Sandeep Thiragabathina | Testing and DevOps Engineer | Project coordination, pytest suite, GitHub Actions CI, Docker containerization, Render deployment |
| Venkata Ramanji Varala | Frontend and Data Visualization Developer | 12-view web UI, dark/light themes, responsive layout, boarding-pass summary card, offline SVG charts, US hub network map, and batch CSV interface |

## License

This project is licensed under the MIT License. See `LICENSE` for details.

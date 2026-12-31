import csv
import io
import os
import threading
from pathlib import Path

from flask import Flask, Response, jsonify, render_template, request

import db
from ml_core import AIRPORTS, AeroEngine, sanitize_csv_cell

BASE_DIR = Path(__file__).resolve().parent
CSV_PATH = BASE_DIR / "flightdata.csv"

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = 5 * 1024 * 1024

_engine: AeroEngine | None = None
_db_ready = False
_init_lock = threading.Lock()


def get_engine() -> AeroEngine:
    global _engine
    if _engine is None:
        with _init_lock:
            if _engine is None:
                _engine = AeroEngine()
    return _engine


def ensure_db() -> None:
    global _db_ready
    if not _db_ready:
        with _init_lock:
            if not _db_ready:
                db.seed_flights_if_empty(CSV_PATH)
                _db_ready = True


def _csv_response(rows: list[dict], fieldnames: list[str], filename: str) -> Response:
    buf = io.StringIO()
    writer = csv.DictWriter(buf, fieldnames=fieldnames, extrasaction="ignore")
    writer.writeheader()
    for r in rows:
        writer.writerow({k: sanitize_csv_cell(r.get(k, "")) for k in fieldnames})
    return Response(
        buf.getvalue(),
        mimetype="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


def _save_prediction(res: dict, notes: str = "") -> dict:
    norm = res["normalized"]
    return db.add_history({
        "mode": res["mode"],
        "model_name": res["model_used"],
        "threshold": res["threshold"],
        "fl_num": norm["fl_num"],
        "month": norm["month"],
        "day_of_month": norm["day_of_month"],
        "day_of_week": norm["day_of_week"],
        "origin": norm["origin"],
        "dest": norm["dest"],
        "route": norm["route"],
        "crs_dep_time": norm["crs_dep_time"],
        "crs_arr_time": norm["crs_arr_time"],
        "dep_time": norm.get("dep_time"),
        "dep_delay": norm.get("dep_delay"),
        "distance": norm["distance"],
        "crs_elapsed_time": norm["crs_elapsed_time"],
        "delay_prob": res["delay_prob"],
        "disruption_prob": res["disruption_prob"],
        "expected_arr_delay": res["expected_arr_delay"],
        "verdict": res["verdict"],
        "risk_tier": res["risk_tier"],
        "notes": notes[:200] if notes else None,
    })


@app.after_request
def security_headers(resp):
    resp.headers["X-Content-Type-Options"] = "nosniff"
    resp.headers["X-Frame-Options"] = "DENY"
    resp.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    return resp


@app.errorhandler(400)
def err_400(exc):
    return jsonify({"error": str(getattr(exc, "description", "Bad request"))}), 400


@app.errorhandler(404)
def err_404(_exc):
    if request.path.startswith("/api/"):
        return jsonify({"error": "Not found"}), 404
    return render_template("index.html"), 404


@app.errorhandler(413)
def err_413(_exc):
    return jsonify({"error": "Upload exceeds 5 MB limit"}), 413


@app.errorhandler(500)
def err_500(_exc):
    return jsonify({"error": "Internal server error"}), 500


@app.route("/")
def home():
    ensure_db()
    return render_template("index.html")


@app.route("/prediction", methods=["POST"])
def legacy_predict():
    ensure_db()
    try:
        form = request.form.to_dict()
        form["dest"] = form.get("dest") or form.get("destination", "")
        form["mode"] = "post" if form.get("actdept") else "pre"
        res = get_engine().predict(form)
        ans = f"The Flight will be {'delayed' if res['verdict'] == 'Delayed' else 'on time'} ({res['delay_prob']:.1f}% delay risk)"
        return render_template("index.html", showcase=ans)
    except ValueError as exc:
        return render_template("index.html", showcase=f"Invalid input: {exc}"), 400


@app.route("/favicon.ico")
def favicon():
    return ("", 204)


@app.route("/api/health")
def api_health():
    ensure_db()
    eng = get_engine()
    with db.get_conn() as conn:
        cnt = conn.execute("SELECT COUNT(*) FROM flights").fetchone()[0]
    return jsonify({"status": "ok", "flight_rows": cnt, "best_models": eng.best_keys})


@app.route("/api/meta")
def api_meta():
    ensure_db()
    eng = get_engine()
    return jsonify({
        "airports": AIRPORTS,
        "airport_meta": db.AIRPORT_META,
        "models": eng.available_models(),
        "best_models": eng.best_keys,
        "route_stats": eng.route_stats,
        "default_thresholds": {
            mode: {k: v["optimal_threshold"] for k, v in eng.metrics["modes"][mode]["models"].items()}
            for mode in ("pre", "post")
        },
        "dataset": eng.metrics["dataset"],
        "legacy_audit": eng.metrics["legacy_audit"],
    })


@app.route("/api/predict", methods=["POST"])
def api_predict():
    ensure_db()
    payload = request.get_json(silent=True) or {}
    try:
        res = get_engine().predict(payload)
        saved = _save_prediction(res, str(payload.get("notes", ""))) if payload.get("save") else None
        if saved:
            res["history_id"] = saved["id"]
        return jsonify(res)
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400


@app.route("/api/whatif", methods=["POST"])
def api_whatif():
    ensure_db()
    payload = request.get_json(silent=True) or {}
    try:
        return jsonify(get_engine().what_if(payload))
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400


@app.route("/api/connection", methods=["POST"])
def api_connection():
    ensure_db()
    payload = request.get_json(silent=True) or {}
    try:
        return jsonify(get_engine().analyze_connection(payload))
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400


@app.route("/api/batch", methods=["POST"])
def api_batch():
    ensure_db()
    mode = "pre"
    model_key = "best"
    threshold = None
    rows: list[dict] = []
    if request.files.get("file"):
        f = request.files["file"]
        mode = request.form.get("mode", "pre")
        model_key = request.form.get("model", "best")
        raw_t = request.form.get("threshold")
        threshold = float(raw_t) if raw_t not in (None, "") else None
        try:
            text = f.read().decode("utf-8-sig")
            rows = list(csv.DictReader(io.StringIO(text)))
        except Exception:
            return jsonify({"error": "Invalid UTF-8 CSV file"}), 400
    else:
        payload = request.get_json(silent=True) or {}
        mode = payload.get("mode", "pre")
        model_key = payload.get("model", "best")
        raw_t = payload.get("threshold")
        threshold = float(raw_t) if raw_t not in (None, "") else None
        rows = payload.get("rows") or []
    try:
        return jsonify(get_engine().predict_batch(rows, mode=mode, model_key=model_key, threshold=threshold))
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400


@app.route("/api/batch/template")
def api_batch_template():
    fields = ["fl_num", "month", "day_of_month", "day_of_week", "origin", "dest", "crs_dep_time", "crs_arr_time", "dep_delay"]
    sample = [
        {"fl_num": 1399, "month": 1, "day_of_month": 1, "day_of_week": 5, "origin": "ATL", "dest": "SEA", "crs_dep_time": "18:40", "crs_arr_time": "21:43", "dep_delay": 0},
        {"fl_num": 345, "month": 7, "day_of_month": 20, "day_of_week": 3, "origin": "JFK", "dest": "ATL", "crs_dep_time": "14:00", "crs_arr_time": "16:35", "dep_delay": -10},
        {"fl_num": 485, "month": 12, "day_of_month": 22, "day_of_week": 4, "origin": "JFK", "dest": "SEA", "crs_dep_time": "16:30", "crs_arr_time": "19:45", "dep_delay": 42},
        {"fl_num": 1476, "month": 11, "day_of_month": 15, "day_of_week": 2, "origin": "DTW", "dest": "MSP", "crs_dep_time": "12:10", "crs_arr_time": "13:15", "dep_delay": 5},
    ]
    return _csv_response(sample, fields, "aeropulse_batch_template.csv")


@app.route("/api/analytics")
def api_analytics():
    ensure_db()
    try:
        return jsonify(db.get_analytics(request.args.to_dict()))
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400


@app.route("/api/routes")
def api_routes():
    ensure_db()
    return jsonify({"routes": db.get_routes_summary(), "airports": db.get_airports_summary()})


@app.route("/api/flights")
def api_flights():
    ensure_db()
    try:
        return jsonify(db.query_flights(request.args.to_dict()))
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400


@app.route("/api/flights/lookup")
def api_flight_lookup():
    ensure_db()
    raw = request.args.get("fl_num", "").strip()
    try:
        fl_num = int(raw)
    except ValueError:
        return jsonify({"error": "fl_num must be an integer"}), 400
    data = db.lookup_flight(fl_num)
    if not data:
        return jsonify({"error": f"No historical records for flight DL {fl_num}"}), 404
    return jsonify(data)


@app.route("/api/flights/export")
def api_flights_export():
    ensure_db()
    try:
        limit = max(1, min(int(request.args.get("limit", 12000)), 12000))
        rows = db.export_flights_rows(request.args.to_dict(), limit=limit)
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400
    fields = ["year", "month", "day_of_month", "day_of_week", "carrier", "tail_num", "fl_num", "origin", "dest", "crs_dep_time", "dep_time", "dep_delay", "crs_arr_time", "arr_time", "arr_delay", "crs_elapsed_time", "distance", "status"]
    return _csv_response(rows, fields, "aeropulse_flights_filtered.csv")


@app.route("/api/overview")
def api_overview():
    ensure_db()
    eng = get_engine()
    routes = db.get_routes_summary()
    hist = db.list_history({"limit": 1})
    pre_best_k = eng.best_keys["pre"]
    post_best_k = eng.best_keys["post"]
    return jsonify({
        "dataset": eng.metrics["dataset"],
        "legacy_audit": eng.metrics["legacy_audit"],
        "best_pre": eng.metrics["modes"]["pre"]["models"][pre_best_k],
        "best_post": eng.metrics["modes"]["post"]["models"][post_best_k],
        "regressors": eng.metrics["regressors"],
        "disruption": eng.metrics["disruption"],
        "top_risk_routes": routes[:3],
        "most_reliable_routes": routes[-3:][::-1],
        "feedback": hist["feedback"],
    })


@app.route("/api/openapi.json")
def api_openapi():
    return jsonify({
        "openapi": "3.0.3",
        "info": {"title": "AeroPulse Flight Delay Intelligence API", "version": "2.0.0"},
        "paths": {
            "/api/health": {"get": {"summary": "Service and database health"}},
            "/api/overview": {"get": {"summary": "Executive KPIs, best benchmarks, and route highlights"}},
            "/api/meta": {"get": {"summary": "Airports, models, route defaults, and audit metadata"}},
            "/api/predict": {"post": {"summary": "Single-flight pre- or post-departure delay, duration, and disruption prediction"}},
            "/api/whatif": {"post": {"summary": "Hour, month, weekday, and departure-delay sensitivity curves"}},
            "/api/connection": {"post": {"summary": "2-3 leg Monte Carlo missed-connection analysis"}},
            "/api/batch": {"post": {"summary": "Batch CSV/JSON flight scoring (up to 2,000 rows)"}},
            "/api/batch/template": {"get": {"summary": "Download batch CSV template"}},
            "/api/routes": {"get": {"summary": "20-route and 5-hub performance summaries"}},
            "/api/analytics": {"get": {"summary": "Cross-filtered EDA KPIs, heatmap, and correlation matrix"}},
            "/api/flights": {"get": {"summary": "Search, filter, sort, and paginate 11,231 flights"}},
            "/api/flights/lookup": {"get": {"summary": "Auto-fill schedule and delay history by flight number"}},
            "/api/flights/export": {"get": {"summary": "Download filtered flights CSV"}},
            "/api/models": {"get": {"summary": "Full CV, holdout, chronological, curve, and slice metrics"}},
            "/api/history": {"get": {"summary": "List saved predictions"}, "post": {"summary": "Predict and persist"}, "delete": {"summary": "Clear history"}},
            "/api/history/{id}": {"patch": {"summary": "Label actual outcome"}, "delete": {"summary": "Delete history item"}},
            "/api/history/export": {"get": {"summary": "Download prediction history CSV"}},
            "/api/favorites": {"get": {"summary": "List watched routes"}, "post": {"summary": "Add watched route"}},
            "/api/favorites/{id}": {"delete": {"summary": "Remove watched route"}},
        },
    })


@app.route("/api/models")
def api_models():
    ensure_db()
    return jsonify(get_engine().metrics)


@app.route("/api/history", methods=["GET", "POST", "DELETE"])
def api_history():
    ensure_db()
    if request.method == "GET":
        return jsonify(db.list_history(request.args.to_dict()))
    if request.method == "DELETE":
        return jsonify({"deleted": db.clear_history()})
    payload = request.get_json(silent=True) or {}
    try:
        res = get_engine().predict(payload)
        saved = _save_prediction(res, str(payload.get("notes", "")))
        return jsonify(saved), 201
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400


@app.route("/api/history/<int:entry_id>", methods=["PATCH", "DELETE"])
def api_history_item(entry_id: int):
    ensure_db()
    if request.method == "DELETE":
        if not db.delete_history(entry_id):
            return jsonify({"error": "Not found"}), 404
        return jsonify({"deleted": entry_id})
    payload = request.get_json(silent=True) or {}
    outcome = payload.get("actual_outcome")
    if outcome not in (None, "", "on_time", "delayed", "cancelled", "diverted"):
        return jsonify({"error": "actual_outcome must be on_time, delayed, cancelled, or diverted"}), 400
    row = db.update_history_outcome(entry_id, outcome or None, str(payload.get("notes", ""))[:200] or None)
    if not row:
        return jsonify({"error": "Not found"}), 404
    return jsonify(row)


@app.route("/api/history/export")
def api_history_export():
    ensure_db()
    items = db.list_history({"limit": 500})["items"]
    fields = ["id", "created_at", "mode", "model_name", "threshold", "fl_num", "month", "day_of_month", "day_of_week", "route", "crs_dep_time", "crs_arr_time", "dep_delay", "delay_prob", "disruption_prob", "expected_arr_delay", "verdict", "risk_tier", "actual_outcome", "notes"]
    return _csv_response(items, fields, "aeropulse_prediction_history.csv")


@app.route("/api/favorites", methods=["GET", "POST"])
def api_favorites():
    ensure_db()
    if request.method == "GET":
        return jsonify({"items": db.list_favorites()})
    payload = request.get_json(silent=True) or {}
    try:
        origin = str(payload.get("origin", "")).upper()
        dest = str(payload.get("dest", "")).upper()
        if origin not in AIRPORTS or dest not in AIRPORTS or origin == dest:
            raise ValueError("Invalid origin/destination pair")
        item = db.add_favorite({
            "label": str(payload.get("label") or f"DL {payload.get('fl_num', '')} {origin}-{dest}").strip(),
            "origin": origin,
            "dest": dest,
            "fl_num": int(payload.get("fl_num", 100)),
            "crs_dep_time": int(str(payload.get("crs_dep_time", 1200)).replace(":", "")),
            "crs_arr_time": int(str(payload.get("crs_arr_time", 1500)).replace(":", "")),
            "month": int(payload.get("month", 6)),
            "day_of_week": int(payload.get("day_of_week", 3)),
        })
        return jsonify(item), 201
    except (TypeError, ValueError) as exc:
        return jsonify({"error": str(exc)}), 400


@app.route("/api/favorites/<int:entry_id>", methods=["DELETE"])
def api_favorite_item(entry_id: int):
    ensure_db()
    if not db.delete_favorite(entry_id):
        return jsonify({"error": "Not found"}), 404
    return jsonify({"deleted": entry_id})


if __name__ == "__main__":
    ensure_db()
    port = int(os.environ.get("PORT", 5000))
    app.run(host="0.0.0.0", port=port)

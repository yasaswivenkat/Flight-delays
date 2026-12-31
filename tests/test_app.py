import io
import os
import sys
import tempfile
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

_TMP_DB = Path(tempfile.gettempdir()) / "aeropulse_test.db"
os.environ["AEROPULSE_DB_PATH"] = str(_TMP_DB)

import app as web_app
import db
from ml_core import compute_dep_delay_minutes, parse_hhmm, sanitize_csv_cell


@pytest.fixture(autouse=True)
def reset_db():
    if _TMP_DB.exists():
        _TMP_DB.unlink()
    web_app._db_ready = False
    db.seed_flights_if_empty(web_app.CSV_PATH)
    web_app._db_ready = True
    yield
    if _TMP_DB.exists():
        try:
            _TMP_DB.unlink()
        except PermissionError:
            pass


@pytest.fixture
def client():
    web_app.app.config["TESTING"] = True
    return web_app.app.test_client()


def test_time_math_and_early_departure_regression():
    assert parse_hhmm("18:40") == 1840
    assert parse_hhmm("1840") == 1840
    assert parse_hhmm("2400") == 0
    assert compute_dep_delay_minutes(1400, 1350) == -10
    assert compute_dep_delay_minutes(955, 1005) == 10
    assert compute_dep_delay_minutes(2355, 10) == 15
    assert compute_dep_delay_minutes(5, 2355) == -10
    with pytest.raises(ValueError):
        parse_hhmm("25:99")


def test_csv_formula_sanitization():
    assert sanitize_csv_cell("=CMD()") == "'=CMD()"
    assert sanitize_csv_cell("+1+1") == "'+1+1"
    assert sanitize_csv_cell("ATL-SEA") == "ATL-SEA"
    assert sanitize_csv_cell(-10.5) == -10.5


def test_health_meta_and_security_headers(client):
    r = client.get("/api/health")
    assert r.status_code == 200
    assert r.get_json()["flight_rows"] == 11231
    assert r.headers["X-Content-Type-Options"] == "nosniff"
    assert r.headers["X-Frame-Options"] == "DENY"
    m = client.get("/api/meta").get_json()
    assert len(m["airports"]) == 5
    assert len(m["route_stats"]) == 20
    ov = client.get("/api/overview")
    assert ov.status_code == 200
    assert ov.get_json()["best_post"]["test"]["accuracy"] > 0.93
    oa = client.get("/api/openapi.json")
    assert oa.status_code == 200
    assert oa.get_json()["openapi"] == "3.0.3"
    assert "/api/predict" in oa.get_json()["paths"]
    assert client.get("/favicon.ico").status_code == 204
    md = client.get("/api/models").get_json()
    assert len(md["modes"]["pre"]["models"]) >= 5
    assert len(md["modes"]["post"]["models"]) >= 5
    for mk in ("et", "mlp"):
        rp = client.post("/api/predict", json={"mode": "post", "model": mk, "fl_num": 345, "month": 6, "day_of_month": 20, "day_of_week": 4, "origin": "ATL", "dest": "JFK", "crs_dep_time": "14:00", "crs_arr_time": "16:15", "dep_time": "13:50"})
        assert rp.status_code == 200


def test_predict_pre_and_post_monotonicity(client):
    early = client.post("/api/predict", json={
        "mode": "post", "fl_num": 345, "month": 6, "day_of_month": 20, "day_of_week": 4,
        "origin": "ATL", "dest": "JFK", "crs_dep_time": "14:00", "crs_arr_time": "16:15", "dep_time": "13:50",
    })
    assert early.status_code == 200
    ed = early.get_json()
    assert ed["normalized"]["dep_delay"] == -10.0
    assert ed["normalized"]["dep_del15"] == 0
    assert isinstance(ed["summary_text"], str) and "early" in ed["summary_text"].lower()
    assert ed["recommended_buffer_min"] >= 45

    late = client.post("/api/predict", json={
        "mode": "post", "fl_num": 345, "month": 6, "day_of_month": 20, "day_of_week": 4,
        "origin": "ATL", "dest": "JFK", "crs_dep_time": "14:00", "crs_arr_time": "16:15", "dep_time": "16:00",
    })
    ld = late.get_json()
    assert ld["normalized"]["dep_delay"] == 120.0
    assert ld["normalized"]["dep_del15"] == 1
    assert ld["delay_prob"] > ed["delay_prob"] + 30
    assert ld["expected_arr_delay"] > ed["expected_arr_delay"] + 50


def test_predict_validation_errors(client):
    same = client.post("/api/predict", json={"origin": "ATL", "dest": "ATL", "fl_num": 10, "month": 1, "day_of_month": 1, "day_of_week": 5, "crs_dep_time": "10:00", "crs_arr_time": "12:00"})
    assert same.status_code == 400
    unk = client.post("/api/predict", json={"origin": "XYZ", "dest": "ATL", "fl_num": 10, "month": 1, "day_of_month": 1, "day_of_week": 5, "crs_dep_time": "10:00", "crs_arr_time": "12:00"})
    assert unk.status_code == 400
    bad_date = client.post("/api/predict", json={"origin": "ATL", "dest": "SEA", "fl_num": 10, "date": "2026-02-31", "crs_dep_time": "10:00", "crs_arr_time": "12:00"})
    assert bad_date.status_code == 400


def test_whatif_and_connection(client):
    wi = client.post("/api/whatif", json={"mode": "pre", "fl_num": 1399, "month": 7, "day_of_month": 15, "day_of_week": 3, "origin": "ATL", "dest": "SEA", "crs_dep_time": "18:40", "crs_arr_time": "21:43"})
    assert wi.status_code == 200
    wd = wi.get_json()
    assert len(wd["by_hour"]) == 24
    assert len(wd["by_month"]) == 12
    assert wd["by_dep_delay"][-1]["prob"] > wd["by_dep_delay"][0]["prob"]

    cn = client.post("/api/connection", json={
        "legs": [
            {"mode": "pre", "fl_num": 1768, "month": 7, "day_of_month": 15, "day_of_week": 3, "origin": "SEA", "dest": "MSP", "crs_dep_time": "07:30", "crs_arr_time": "12:55"},
            {"mode": "pre", "fl_num": 86, "month": 7, "day_of_month": 15, "day_of_week": 3, "origin": "MSP", "dest": "JFK", "crs_dep_time": "13:35", "crs_arr_time": "17:20"},
        ]
    })
    assert cn.status_code == 200
    assert cn.get_json()["connections"][0]["layover_min"] == 40


def test_batch_csv_and_analytics_and_explorer(client):
    csv_bytes = b"fl_num,month,day_of_month,day_of_week,origin,dest,crs_dep_time,crs_arr_time,dep_delay\n1399,1,1,5,ATL,SEA,18:40,21:43,0\n999,1,1,5,ATL,ATL,10:00,12:00,0\n"
    br = client.post("/api/batch", data={"file": (io.BytesIO(csv_bytes), "test.csv"), "mode": "post"}, content_type="multipart/form-data")
    assert br.status_code == 200
    bd = br.get_json()
    assert bd["summary"]["scored"] == 1
    assert bd["summary"]["errors"] == 1

    an = client.get("/api/analytics?origin=JFK").get_json()
    assert an["kpi"]["total"] > 1000
    assert len(an["monthly"]) == 12
    assert len(an["correlation"]["labels"]) == 12

    ex = client.get("/api/flights?status=delayed&limit=5").get_json()
    assert len(ex["items"]) == 5
    lk = client.get("/api/flights/lookup?fl_num=1399").get_json()
    assert lk["schedules"][0]["cnt"] > 0
    assert client.get("/api/flights/export?limit=5").mimetype == "text/csv"


def test_history_feedback_favorites_and_legacy_route(client):
    p = client.post("/api/predict", json={
        "mode": "pre", "fl_num": 1399, "month": 7, "day_of_month": 15, "day_of_week": 3,
        "origin": "ATL", "dest": "SEA", "crs_dep_time": "18:40", "crs_arr_time": "21:43", "save": True,
    }).get_json()
    hid = p["history_id"]
    pat = client.patch(f"/api/history/{hid}", json={"actual_outcome": "delayed" if p["verdict"] == "Delayed" else "on_time"})
    assert pat.status_code == 200
    assert client.get("/api/history").get_json()["feedback"]["accuracy"] == 100.0
    assert client.delete(f"/api/history/{hid}").status_code == 200

    fav = client.post("/api/favorites", json={"origin": "ATL", "dest": "JFK", "fl_num": 345, "crs_dep_time": "14:00", "crs_arr_time": "16:15", "month": 6, "day_of_week": 4})
    assert fav.status_code == 201
    fid = fav.get_json()["id"]
    assert len(client.get("/api/favorites").get_json()["items"]) == 1
    assert client.delete(f"/api/favorites/{fid}").status_code == 200

    leg = client.post("/prediction", data={"name": "345", "month": "6", "dayofmonth": "20", "dayofweek": "4", "origin": "ATL", "destination": "JFK", "dept": "1400", "arrtime": "1615", "actdept": "1350"})
    assert leg.status_code == 200
    bad_leg = client.post("/prediction", data={"name": "abc", "month": "6", "dayofmonth": "20", "dayofweek": "4", "origin": "ATL", "destination": "JFK", "dept": "1400", "arrtime": "1615", "actdept": "1350"})
    assert bad_leg.status_code == 400

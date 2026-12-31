from contextlib import contextmanager
import csv
import math
import os
import sqlite3
from datetime import datetime, timezone
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
DEFAULT_DB = BASE_DIR / "data" / "aeropulse.db"
DEFAULT_CSV = BASE_DIR / "flightdata.csv"

AIRPORT_META = {
    "ATL": {"name": "Hartsfield-Jackson Atlanta Intl", "city": "Atlanta, GA", "lat": 33.6407, "lon": -84.4277, "tz": -5},
    "DTW": {"name": "Detroit Metropolitan Wayne County", "city": "Detroit, MI", "lat": 42.2124, "lon": -83.3534, "tz": -5},
    "JFK": {"name": "John F. Kennedy Intl", "city": "New York, NY", "lat": 40.6413, "lon": -73.7781, "tz": -5},
    "MSP": {"name": "Minneapolis-St. Paul Intl", "city": "Minneapolis, MN", "lat": 44.8848, "lon": -93.2223, "tz": -6},
    "SEA": {"name": "Seattle-Tacoma Intl", "city": "Seattle, WA", "lat": 47.4502, "lon": -122.3088, "tz": -8},
}

SORT_COLS = {
    "id": "id",
    "fl_num": "fl_num",
    "month": "month",
    "day_of_month": "day_of_month",
    "day_of_week": "day_of_week",
    "origin": "origin",
    "dest": "dest",
    "crs_dep_time": "crs_dep_time",
    "crs_arr_time": "crs_arr_time",
    "dep_delay": "dep_delay",
    "arr_delay": "arr_delay",
    "distance": "distance",
    "status": "status",
}

CORR_COLS = [
    ("month", "MONTH"),
    ("day_of_month", "DAY_OF_MONTH"),
    ("day_of_week", "DAY_OF_WEEK"),
    ("fl_num", "FL_NUM"),
    ("crs_dep_time", "CRS_DEP_TIME"),
    ("crs_arr_time", "CRS_ARR_TIME"),
    ("dep_delay", "DEP_DELAY"),
    ("dep_del15", "DEP_DEL15"),
    ("arr_delay", "ARR_DELAY"),
    ("arr_del15", "ARR_DEL15"),
    ("crs_elapsed_time", "CRS_ELAPSED"),
    ("distance", "DISTANCE"),
]


def db_path() -> Path:
    return Path(os.environ.get("AEROPULSE_DB_PATH", str(DEFAULT_DB)))


@contextmanager
def get_conn():
    path = db_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(path), timeout=30.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA busy_timeout=30000")
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def init_db() -> None:
    with get_conn() as conn:
        conn.executescript("""
            CREATE TABLE IF NOT EXISTS flights (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                year INTEGER NOT NULL,
                quarter INTEGER NOT NULL,
                month INTEGER NOT NULL,
                day_of_month INTEGER NOT NULL,
                day_of_week INTEGER NOT NULL,
                carrier TEXT NOT NULL,
                tail_num TEXT NOT NULL,
                fl_num INTEGER NOT NULL,
                origin TEXT NOT NULL,
                dest TEXT NOT NULL,
                route TEXT NOT NULL,
                crs_dep_time INTEGER NOT NULL,
                dep_time INTEGER,
                dep_delay REAL,
                dep_del15 INTEGER,
                crs_arr_time INTEGER NOT NULL,
                arr_time INTEGER,
                arr_delay REAL,
                arr_del15 INTEGER,
                cancelled INTEGER NOT NULL,
                diverted INTEGER NOT NULL,
                crs_elapsed_time REAL NOT NULL,
                actual_elapsed_time REAL,
                distance REAL NOT NULL,
                dep_hour INTEGER NOT NULL,
                arr_hour INTEGER NOT NULL,
                status TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_flights_route ON flights(origin, dest);
            CREATE INDEX IF NOT EXISTS idx_flights_month ON flights(month);
            CREATE INDEX IF NOT EXISTS idx_flights_fl_num ON flights(fl_num);
            CREATE INDEX IF NOT EXISTS idx_flights_status ON flights(status);
            CREATE INDEX IF NOT EXISTS idx_flights_dow_hour ON flights(day_of_week, dep_hour);
            CREATE TABLE IF NOT EXISTS history (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                created_at TEXT NOT NULL,
                mode TEXT NOT NULL,
                model_name TEXT NOT NULL,
                threshold REAL NOT NULL,
                fl_num INTEGER NOT NULL,
                month INTEGER NOT NULL,
                day_of_month INTEGER NOT NULL,
                day_of_week INTEGER NOT NULL,
                origin TEXT NOT NULL,
                dest TEXT NOT NULL,
                route TEXT NOT NULL,
                crs_dep_time INTEGER NOT NULL,
                crs_arr_time INTEGER NOT NULL,
                dep_time INTEGER,
                dep_delay REAL,
                distance REAL NOT NULL,
                crs_elapsed_time REAL NOT NULL,
                delay_prob REAL NOT NULL,
                disruption_prob REAL NOT NULL,
                expected_arr_delay REAL NOT NULL,
                verdict TEXT NOT NULL,
                risk_tier TEXT NOT NULL,
                actual_outcome TEXT,
                notes TEXT
            );
            CREATE TABLE IF NOT EXISTS favorites (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                created_at TEXT NOT NULL,
                label TEXT NOT NULL,
                origin TEXT NOT NULL,
                dest TEXT NOT NULL,
                fl_num INTEGER NOT NULL,
                crs_dep_time INTEGER NOT NULL,
                crs_arr_time INTEGER NOT NULL,
                month INTEGER NOT NULL,
                day_of_week INTEGER NOT NULL
            );
        """)


def _to_int(val):
    return None if val in (None, "") else int(round(float(val)))


def _to_float(val):
    return None if val in (None, "") else float(val)


def _norm_hhmm(val):
    if val is None:
        return None
    return 0 if val == 2400 else int(val)


def seed_flights_if_empty(csv_path: Path = DEFAULT_CSV) -> int:
    init_db()
    with get_conn() as conn:
        count = conn.execute("SELECT COUNT(*) FROM flights").fetchone()[0]
        if count > 0:
            return count
        if not csv_path.exists():
            return 0
        rows = []
        with open(csv_path, "r", encoding="utf-8", newline="") as f:
            for r in csv.DictReader(f):
                cancelled = _to_int(r["CANCELLED"]) or 0
                diverted = _to_int(r["DIVERTED"]) or 0
                arr_del15 = _to_int(r["ARR_DEL15"])
                if cancelled == 1:
                    status = "cancelled"
                elif diverted == 1:
                    status = "diverted"
                elif arr_del15 == 1:
                    status = "delayed"
                else:
                    status = "on_time"
                crs_dep = _norm_hhmm(_to_int(r["CRS_DEP_TIME"]))
                crs_arr = _norm_hhmm(_to_int(r["CRS_ARR_TIME"]))
                rows.append((
                    _to_int(r["YEAR"]),
                    _to_int(r["QUARTER"]),
                    _to_int(r["MONTH"]),
                    _to_int(r["DAY_OF_MONTH"]),
                    _to_int(r["DAY_OF_WEEK"]),
                    r["UNIQUE_CARRIER"],
                    r["TAIL_NUM"],
                    _to_int(r["FL_NUM"]),
                    r["ORIGIN"],
                    r["DEST"],
                    f"{r['ORIGIN']}-{r['DEST']}",
                    crs_dep,
                    _norm_hhmm(_to_int(r["DEP_TIME"])),
                    _to_float(r["DEP_DELAY"]),
                    _to_int(r["DEP_DEL15"]),
                    crs_arr,
                    _norm_hhmm(_to_int(r["ARR_TIME"])),
                    _to_float(r["ARR_DELAY"]),
                    arr_del15,
                    cancelled,
                    diverted,
                    _to_float(r["CRS_ELAPSED_TIME"]),
                    _to_float(r["ACTUAL_ELAPSED_TIME"]),
                    _to_float(r["DISTANCE"]),
                    crs_dep // 100,
                    crs_arr // 100,
                    status,
                ))
        conn.executemany("""
            INSERT INTO flights (
                year, quarter, month, day_of_month, day_of_week, carrier, tail_num,
                fl_num, origin, dest, route, crs_dep_time, dep_time, dep_delay, dep_del15,
                crs_arr_time, arr_time, arr_delay, arr_del15, cancelled, diverted,
                crs_elapsed_time, actual_elapsed_time, distance, dep_hour, arr_hour, status
            ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
        """, rows)
        return len(rows)


def _build_where(filters: dict):
    clauses, params = [], []
    if filters.get("origin"):
        clauses.append("origin = ?")
        params.append(str(filters["origin"]).upper())
    if filters.get("dest"):
        clauses.append("dest = ?")
        params.append(str(filters["dest"]).upper())
    for key in ("month", "quarter", "day_of_week", "dep_hour", "fl_num"):
        if filters.get(key) not in (None, "", "all"):
            clauses.append(f"{key} = ?")
            params.append(int(filters[key]))
    if filters.get("status") not in (None, "", "all"):
        clauses.append("status = ?")
        params.append(str(filters["status"]))
    if filters.get("min_delay") not in (None, ""):
        clauses.append("arr_delay >= ?")
        params.append(float(filters["min_delay"]))
    if filters.get("max_delay") not in (None, ""):
        clauses.append("arr_delay <= ?")
        params.append(float(filters["max_delay"]))
    q = (filters.get("q") or "").strip()
    if q:
        like = f"%{q.upper()}%"
        clauses.append("(CAST(fl_num AS TEXT) LIKE ? OR UPPER(tail_num) LIKE ? OR UPPER(route) LIKE ?)")
        params.extend([like, like, like])
    where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    return where, params


def query_flights(filters: dict) -> dict:
    where, params = _build_where(filters)
    sort_col = SORT_COLS.get(filters.get("sort", "id"), "id")
    order = "DESC" if str(filters.get("order", "asc")).lower() == "desc" else "ASC"
    limit = max(1, min(int(filters.get("limit", 25)), 200))
    page = max(1, int(filters.get("page", 1)))
    offset = (page - 1) * limit
    with get_conn() as conn:
        total = conn.execute(f"SELECT COUNT(*) FROM flights {where}", params).fetchone()[0]
        rows = conn.execute(
            f"SELECT * FROM flights {where} ORDER BY {sort_col} {order}, id ASC LIMIT ? OFFSET ?",
            [*params, limit, offset],
        ).fetchall()
    return {
        "total": total,
        "page": page,
        "limit": limit,
        "pages": max(1, math.ceil(total / limit)),
        "items": [dict(r) for r in rows],
    }


def export_flights_rows(filters: dict, limit: int = 12000) -> list[dict]:
    where, params = _build_where(filters)
    with get_conn() as conn:
        rows = conn.execute(
            f"SELECT year, month, day_of_month, day_of_week, carrier, tail_num, fl_num, origin, dest, crs_dep_time, dep_time, dep_delay, crs_arr_time, arr_time, arr_delay, crs_elapsed_time, distance, status FROM flights {where} ORDER BY id ASC LIMIT ?",
            [*params, limit],
        ).fetchall()
    return [dict(r) for r in rows]


def lookup_flight(fl_num: int) -> dict | None:
    with get_conn() as conn:
        rows = conn.execute("""
            SELECT origin, dest, route, COUNT(*) AS cnt,
                   ROUND(AVG(crs_dep_time)) AS avg_dep,
                   ROUND(AVG(crs_arr_time)) AS avg_arr,
                   ROUND(AVG(crs_elapsed_time), 1) AS avg_elapsed,
                   ROUND(AVG(distance), 0) AS distance,
                   ROUND(AVG(CASE WHEN status='delayed' THEN 1.0 WHEN status='on_time' THEN 0.0 END) * 100, 1) AS delay_rate,
                   ROUND(AVG(CASE WHEN status IN ('cancelled','diverted') THEN 1.0 ELSE 0.0 END) * 100, 2) AS disruption_rate,
                   ROUND(AVG(arr_delay), 1) AS avg_arr_delay,
                   MIN(crs_dep_time) AS min_dep,
                   MAX(crs_dep_time) AS max_dep
            FROM flights WHERE fl_num = ?
            GROUP BY origin, dest
            ORDER BY cnt DESC
        """, (int(fl_num),)).fetchall()
        if not rows:
            return None
        schedules = []
        for r in rows:
            mode_row = conn.execute("""
                SELECT crs_dep_time, crs_arr_time, crs_elapsed_time, distance, COUNT(*) AS c
                FROM flights WHERE fl_num = ? AND origin = ? AND dest = ?
                GROUP BY crs_dep_time, crs_arr_time
                ORDER BY c DESC LIMIT 1
            """, (int(fl_num), r["origin"], r["dest"])).fetchone()
            item = dict(r)
            item["typical_dep"] = int(mode_row["crs_dep_time"])
            item["typical_arr"] = int(mode_row["crs_arr_time"])
            item["typical_elapsed"] = float(mode_row["crs_elapsed_time"])
            item["distance"] = float(mode_row["distance"])
            schedules.append(item)
        return {"fl_num": int(fl_num), "schedules": schedules}


def get_route_defaults(origin: str, dest: str) -> dict | None:
    with get_conn() as conn:
        row = conn.execute("""
            SELECT origin, dest, COUNT(*) AS flights,
                   ROUND(AVG(crs_elapsed_time), 1) AS avg_elapsed,
                   ROUND(AVG(distance), 0) AS distance,
                   ROUND(AVG(CASE WHEN status='delayed' THEN 1.0 WHEN status='on_time' THEN 0.0 END) * 100, 1) AS delay_rate,
                   ROUND(AVG(CASE WHEN status='cancelled' THEN 1.0 ELSE 0.0 END) * 100, 2) AS cancel_rate,
                   ROUND(AVG(CASE WHEN status='diverted' THEN 1.0 ELSE 0.0 END) * 100, 2) AS divert_rate,
                   ROUND(AVG(arr_delay), 1) AS avg_arr_delay,
                   ROUND(AVG(dep_delay), 1) AS avg_dep_delay
            FROM flights WHERE origin = ? AND dest = ?
            GROUP BY origin, dest
        """, (origin, dest)).fetchone()
        return dict(row) if row else None


def get_route_context(origin: str, dest: str, month: int, dow: int, dep_hour: int) -> dict:
    with get_conn() as conn:
        route = get_route_defaults(origin, dest) or {}
        m_row = conn.execute(
            "SELECT COUNT(*) AS n, ROUND(AVG(CASE WHEN status='delayed' THEN 1.0 WHEN status='on_time' THEN 0.0 END)*100,1) AS rate FROM flights WHERE origin=? AND dest=? AND month=?",
            (origin, dest, month),
        ).fetchone()
        d_row = conn.execute(
            "SELECT COUNT(*) AS n, ROUND(AVG(CASE WHEN status='delayed' THEN 1.0 WHEN status='on_time' THEN 0.0 END)*100,1) AS rate FROM flights WHERE origin=? AND dest=? AND day_of_week=?",
            (origin, dest, dow),
        ).fetchone()
        h_row = conn.execute(
            "SELECT COUNT(*) AS n, ROUND(AVG(CASE WHEN status='delayed' THEN 1.0 WHEN status='on_time' THEN 0.0 END)*100,1) AS rate FROM flights WHERE origin=? AND dest=? AND dep_hour BETWEEN ? AND ?",
            (origin, dest, max(0, dep_hour - 1), min(23, dep_hour + 1)),
        ).fetchone()
        return {
            "route": route,
            "month": dict(m_row) if m_row else {},
            "day_of_week": dict(d_row) if d_row else {},
            "hour_window": dict(h_row) if h_row else {},
        }


def get_similar_flights(origin: str, dest: str, month: int, dow: int, dep_hour: int, limit: int = 8) -> list[dict]:
    with get_conn() as conn:
        rows = conn.execute("""
            SELECT id, month, day_of_month, day_of_week, fl_num, tail_num, origin, dest,
                   crs_dep_time, dep_time, dep_delay, crs_arr_time, arr_time, arr_delay,
                   distance, crs_elapsed_time, status,
                   (ABS(month - ?) * 2 + ABS(day_of_week - ?) + ABS(dep_hour - ?) * 1.5) AS dist_score
            FROM flights
            WHERE origin = ? AND dest = ?
            ORDER BY dist_score ASC, ABS(dep_delay) ASC
            LIMIT ?
        """, (month, dow, dep_hour, origin, dest, limit)).fetchall()
    return [dict(r) for r in rows]


def get_routes_summary() -> list[dict]:
    with get_conn() as conn:
        rows = conn.execute("""
            SELECT origin, dest, route, COUNT(*) AS flights,
                   SUM(CASE WHEN status='on_time' THEN 1 ELSE 0 END) AS on_time,
                   SUM(CASE WHEN status='delayed' THEN 1 ELSE 0 END) AS delayed,
                   SUM(CASE WHEN status='cancelled' THEN 1 ELSE 0 END) AS cancelled,
                   SUM(CASE WHEN status='diverted' THEN 1 ELSE 0 END) AS diverted,
                   ROUND(AVG(CASE WHEN status='delayed' THEN 1.0 WHEN status='on_time' THEN 0.0 END)*100, 2) AS delay_rate,
                   ROUND(AVG(CASE WHEN status='cancelled' THEN 1.0 ELSE 0.0 END)*100, 2) AS cancel_rate,
                   ROUND(AVG(CASE WHEN status='diverted' THEN 1.0 ELSE 0.0 END)*100, 2) AS divert_rate,
                   ROUND(AVG(arr_delay), 2) AS avg_arr_delay,
                   ROUND(AVG(dep_delay), 2) AS avg_dep_delay,
                   ROUND(AVG(distance), 0) AS distance,
                   ROUND(AVG(crs_elapsed_time), 1) AS avg_elapsed
            FROM flights GROUP BY origin, dest ORDER BY delay_rate DESC
        """).fetchall()
        result = []
        for r in rows:
            item = dict(r)
            best_h = conn.execute("""
                SELECT dep_hour, COUNT(*) AS n,
                       ROUND(AVG(CASE WHEN status='delayed' THEN 1.0 WHEN status='on_time' THEN 0.0 END)*100, 1) AS rate
                FROM flights WHERE origin=? AND dest=? AND status IN ('on_time','delayed')
                GROUP BY dep_hour HAVING n >= 10 ORDER BY rate ASC LIMIT 1
            """, (r["origin"], r["dest"])).fetchone()
            worst_h = conn.execute("""
                SELECT dep_hour, COUNT(*) AS n,
                       ROUND(AVG(CASE WHEN status='delayed' THEN 1.0 WHEN status='on_time' THEN 0.0 END)*100, 1) AS rate
                FROM flights WHERE origin=? AND dest=? AND status IN ('on_time','delayed')
                GROUP BY dep_hour HAVING n >= 10 ORDER BY rate DESC LIMIT 1
            """, (r["origin"], r["dest"])).fetchone()
            item["best_hour"] = dict(best_h) if best_h else None
            item["worst_hour"] = dict(worst_h) if worst_h else None
            item["origin_meta"] = AIRPORT_META[r["origin"]]
            item["dest_meta"] = AIRPORT_META[r["dest"]]
            result.append(item)
        return result


def get_airports_summary() -> list[dict]:
    with get_conn() as conn:
        result = []
        for code, meta in AIRPORT_META.items():
            dep = conn.execute("""
                SELECT COUNT(*) AS n,
                       ROUND(AVG(CASE WHEN status='delayed' THEN 1.0 WHEN status='on_time' THEN 0.0 END)*100, 2) AS delay_rate,
                       ROUND(AVG(CASE WHEN status='cancelled' THEN 1.0 ELSE 0.0 END)*100, 2) AS cancel_rate,
                       ROUND(AVG(CASE WHEN status='diverted' THEN 1.0 ELSE 0.0 END)*100, 2) AS divert_rate,
                       ROUND(AVG(dep_delay), 2) AS avg_dep_delay
                FROM flights WHERE origin = ?
            """, (code,)).fetchone()
            arr = conn.execute("""
                SELECT COUNT(*) AS n,
                       ROUND(AVG(CASE WHEN status='delayed' THEN 1.0 WHEN status='on_time' THEN 0.0 END)*100, 2) AS delay_rate,
                       ROUND(AVG(arr_delay), 2) AS avg_arr_delay
                FROM flights WHERE dest = ?
            """, (code,)).fetchone()
            busy = conn.execute(
                "SELECT dep_hour, COUNT(*) AS n FROM flights WHERE origin=? GROUP BY dep_hour ORDER BY n DESC LIMIT 1",
                (code,),
            ).fetchone()
            result.append({
                "code": code,
                **meta,
                "departures": dep["n"],
                "arrivals": arr["n"],
                "dep_delay_rate": dep["delay_rate"],
                "arr_delay_rate": arr["delay_rate"],
                "cancel_rate": dep["cancel_rate"],
                "divert_rate": dep["divert_rate"],
                "avg_dep_delay": dep["avg_dep_delay"],
                "avg_arr_delay": arr["avg_arr_delay"],
                "busiest_hour": busy["dep_hour"] if busy else None,
            })
        return result


def _pearson(xs: list[float], ys: list[float]) -> float:
    n = len(xs)
    if n < 2:
        return 0.0
    mx = sum(xs) / n
    my = sum(ys) / n
    num = sum((x - mx) * (y - my) for x, y in zip(xs, ys))
    dx = sum((x - mx) ** 2 for x in xs)
    dy = sum((y - my) ** 2 for y in ys)
    denom = math.sqrt(dx * dy)
    return round(num / denom, 3) if denom > 0 else 0.0


def get_analytics(filters: dict) -> dict:
    where, params = _build_where(filters)
    with get_conn() as conn:
        kpi = conn.execute(f"""
            SELECT COUNT(*) AS total,
                   SUM(CASE WHEN status='on_time' THEN 1 ELSE 0 END) AS on_time,
                   SUM(CASE WHEN status='delayed' THEN 1 ELSE 0 END) AS delayed,
                   SUM(CASE WHEN status='cancelled' THEN 1 ELSE 0 END) AS cancelled,
                   SUM(CASE WHEN status='diverted' THEN 1 ELSE 0 END) AS diverted,
                   ROUND(AVG(CASE WHEN status='delayed' THEN 1.0 WHEN status='on_time' THEN 0.0 END)*100, 2) AS delay_rate,
                   ROUND(AVG(CASE WHEN status='on_time' THEN 1.0 WHEN status='delayed' THEN 0.0 END)*100, 2) AS on_time_rate,
                   ROUND(AVG(CASE WHEN status='cancelled' THEN 1.0 ELSE 0.0 END)*100, 2) AS cancel_rate,
                   ROUND(AVG(CASE WHEN status='diverted' THEN 1.0 ELSE 0.0 END)*100, 2) AS divert_rate,
                   ROUND(AVG(arr_delay), 2) AS avg_arr_delay,
                   ROUND(AVG(dep_delay), 2) AS avg_dep_delay,
                   MAX(arr_delay) AS max_arr_delay,
                   ROUND(AVG(distance), 1) AS avg_distance
            FROM flights {where}
        """, params).fetchone()

        monthly = [dict(r) for r in conn.execute(f"""
            SELECT month, COUNT(*) AS total,
                   SUM(CASE WHEN status='delayed' THEN 1 ELSE 0 END) AS delayed,
                   SUM(CASE WHEN status='cancelled' THEN 1 ELSE 0 END) AS cancelled,
                   SUM(CASE WHEN status='diverted' THEN 1 ELSE 0 END) AS diverted,
                   ROUND(AVG(CASE WHEN status='delayed' THEN 1.0 WHEN status='on_time' THEN 0.0 END)*100, 2) AS delay_rate,
                   ROUND(AVG(arr_delay), 2) AS avg_arr_delay
            FROM flights {where} GROUP BY month ORDER BY month
        """, params).fetchall()]

        by_origin = [dict(r) for r in conn.execute(f"""
            SELECT origin AS code, COUNT(*) AS total,
                   ROUND(AVG(CASE WHEN status='delayed' THEN 1.0 WHEN status='on_time' THEN 0.0 END)*100, 2) AS delay_rate,
                   ROUND(AVG(CASE WHEN status='cancelled' THEN 1.0 ELSE 0.0 END)*100, 2) AS cancel_rate,
                   ROUND(AVG(dep_delay), 2) AS avg_delay
            FROM flights {where} GROUP BY origin ORDER BY delay_rate DESC
        """, params).fetchall()]

        by_dest = [dict(r) for r in conn.execute(f"""
            SELECT dest AS code, COUNT(*) AS total,
                   ROUND(AVG(CASE WHEN status='delayed' THEN 1.0 WHEN status='on_time' THEN 0.0 END)*100, 2) AS delay_rate,
                   ROUND(AVG(CASE WHEN status='cancelled' THEN 1.0 ELSE 0.0 END)*100, 2) AS cancel_rate,
                   ROUND(AVG(arr_delay), 2) AS avg_delay
            FROM flights {where} GROUP BY dest ORDER BY delay_rate DESC
        """, params).fetchall()]

        by_dow = [dict(r) for r in conn.execute(f"""
            SELECT day_of_week, COUNT(*) AS total,
                   ROUND(AVG(CASE WHEN status='delayed' THEN 1.0 WHEN status='on_time' THEN 0.0 END)*100, 2) AS delay_rate,
                   ROUND(AVG(arr_delay), 2) AS avg_arr_delay
            FROM flights {where} GROUP BY day_of_week ORDER BY day_of_week
        """, params).fetchall()]

        heatmap = [dict(r) for r in conn.execute(f"""
            SELECT day_of_week, dep_hour, COUNT(*) AS total,
                   ROUND(AVG(CASE WHEN status='delayed' THEN 1.0 WHEN status='on_time' THEN 0.0 END)*100, 1) AS delay_rate
            FROM flights {where} GROUP BY day_of_week, dep_hour ORDER BY day_of_week, dep_hour
        """, params).fetchall()]

        hist_raw = conn.execute(
            f"SELECT arr_delay FROM flights {where} {'AND' if where else 'WHERE'} arr_delay IS NOT NULL",
            params,
        ).fetchall()
        bins = [(-70, -30), (-30, -15), (-15, 0), (0, 15), (15, 30), (30, 60), (60, 120), (120, 700)]
        bin_labels = ["<-30", "-30..-15", "-15..0", "0..15", "15..30", "30..60", "60..120", "120+"]
        counts = [0] * len(bins)
        for r in hist_raw:
            v = r["arr_delay"]
            for idx, (lo, hi) in enumerate(bins):
                if (idx == len(bins) - 1 and v >= lo) or (lo <= v < hi):
                    counts[idx] += 1
                    break
        histogram = [{"label": lbl, "count": cnt, "delayed": idx >= 4} for idx, (lbl, cnt) in enumerate(zip(bin_labels, counts))]

        dep_raw = conn.execute(
            f"SELECT dep_delay, arr_delay, arr_del15 FROM flights {where} {'AND' if where else 'WHERE'} dep_delay IS NOT NULL AND arr_delay IS NOT NULL AND dep_delay BETWEEN -20 AND 150",
            params,
        ).fetchall()
        buckets: dict[int, list] = {}
        for r in dep_raw:
            b = int(math.floor(float(r["dep_delay"]) / 10.0) * 10)
            buckets.setdefault(b, []).append((float(r["arr_delay"]), int(r["arr_del15"] or 0)))
        dep_curve = [
            {
                "bucket": b,
                "n": len(vals),
                "avg_arr_delay": round(sum(v[0] for v in vals) / len(vals), 1),
                "arr_delay_rate": round(sum(v[1] for v in vals) / len(vals) * 100, 1),
            }
            for b, vals in sorted(buckets.items()) if len(vals) >= 5
        ]

        col_sql = ", ".join(c for c, _ in CORR_COLS)
        raw_corr = conn.execute(f"SELECT {col_sql} FROM flights {where}", params).fetchall()
        labels = [lbl for _, lbl in CORR_COLS]
        k = len(CORR_COLS)
        matrix = [[1.0 if i == j else 0.0 for j in range(k)] for i in range(k)]
        if len(raw_corr) > 5:
            for i in range(k):
                for j in range(i + 1, k):
                    xs, ys = [], []
                    for r in raw_corr:
                        a, b = r[i], r[j]
                        if a is not None and b is not None:
                            xs.append(float(a))
                            ys.append(float(b))
                    val = _pearson(xs, ys)
                    matrix[i][j] = val
                    matrix[j][i] = val

    return {
        "kpi": dict(kpi) if kpi else {},
        "monthly": monthly,
        "by_origin": by_origin,
        "by_dest": by_dest,
        "by_dow": by_dow,
        "heatmap": heatmap,
        "histogram": histogram,
        "dep_vs_arr": dep_curve,
        "correlation": {"labels": labels, "matrix": matrix},
    }


def add_history(entry: dict) -> dict:
    ts = datetime.now(timezone.utc).isoformat(timespec="seconds")
    with get_conn() as conn:
        cur = conn.execute("""
            INSERT INTO history (
                created_at, mode, model_name, threshold, fl_num, month, day_of_month,
                day_of_week, origin, dest, route, crs_dep_time, crs_arr_time, dep_time,
                dep_delay, distance, crs_elapsed_time, delay_prob, disruption_prob,
                expected_arr_delay, verdict, risk_tier, actual_outcome, notes
            ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
        """, (
            ts, entry["mode"], entry["model_name"], entry["threshold"],
            entry["fl_num"], entry["month"], entry["day_of_month"], entry["day_of_week"],
            entry["origin"], entry["dest"], entry["route"],
            entry["crs_dep_time"], entry["crs_arr_time"], entry.get("dep_time"),
            entry.get("dep_delay"), entry["distance"], entry["crs_elapsed_time"],
            entry["delay_prob"], entry["disruption_prob"], entry["expected_arr_delay"],
            entry["verdict"], entry["risk_tier"], entry.get("actual_outcome"), entry.get("notes"),
        ))
        row = conn.execute("SELECT * FROM history WHERE id = ?", (cur.lastrowid,)).fetchone()
    return dict(row)


def list_history(filters: dict | None = None) -> dict:
    filters = filters or {}
    clauses, params = [], []
    if filters.get("mode") in ("pre", "post"):
        clauses.append("mode = ?")
        params.append(filters["mode"])
    if filters.get("route"):
        clauses.append("route = ?")
        params.append(str(filters["route"]).upper())
    if filters.get("risk_tier"):
        clauses.append("risk_tier = ?")
        params.append(str(filters["risk_tier"]).upper())
    q = (filters.get("q") or "").strip()
    if q:
        clauses.append("(CAST(fl_num AS TEXT) LIKE ? OR UPPER(route) LIKE ? OR UPPER(COALESCE(notes,'')) LIKE ?)")
        like = f"%{q.upper()}%"
        params.extend([like, like, like])
    where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    limit = max(1, min(int(filters.get("limit", 100)), 500))
    with get_conn() as conn:
        rows = conn.execute(f"SELECT * FROM history {where} ORDER BY id DESC LIMIT ?", [*params, limit]).fetchall()
        fb = conn.execute("""
            SELECT COUNT(*) AS labeled,
                   SUM(CASE WHEN (verdict='Delayed' AND actual_outcome='delayed') OR (verdict='On Time' AND actual_outcome='on_time') THEN 1 ELSE 0 END) AS correct
            FROM history WHERE actual_outcome IN ('on_time', 'delayed')
        """).fetchone()
    labeled = fb["labeled"] or 0
    correct = fb["correct"] or 0
    return {
        "items": [dict(r) for r in rows],
        "feedback": {"labeled": labeled, "correct": correct, "accuracy": round(correct / labeled * 100, 1) if labeled else None},
    }


def update_history_outcome(entry_id: int, actual_outcome: str | None, notes: str | None) -> dict | None:
    with get_conn() as conn:
        conn.execute("UPDATE history SET actual_outcome = ?, notes = ? WHERE id = ?", (actual_outcome, notes, int(entry_id)))
        row = conn.execute("SELECT * FROM history WHERE id = ?", (int(entry_id),)).fetchone()
    return dict(row) if row else None


def delete_history(entry_id: int) -> bool:
    with get_conn() as conn:
        return conn.execute("DELETE FROM history WHERE id = ?", (int(entry_id),)).rowcount > 0


def clear_history() -> int:
    with get_conn() as conn:
        return conn.execute("DELETE FROM history").rowcount


def add_favorite(entry: dict) -> dict:
    ts = datetime.now(timezone.utc).isoformat(timespec="seconds")
    with get_conn() as conn:
        cur = conn.execute("""
            INSERT INTO favorites (created_at, label, origin, dest, fl_num, crs_dep_time, crs_arr_time, month, day_of_week)
            VALUES (?,?,?,?,?,?,?,?,?)
        """, (
            ts, entry["label"][:80], entry["origin"], entry["dest"], int(entry["fl_num"]),
            int(entry["crs_dep_time"]), int(entry["crs_arr_time"]), int(entry["month"]), int(entry["day_of_week"]),
        ))
        row = conn.execute("SELECT * FROM favorites WHERE id = ?", (cur.lastrowid,)).fetchone()
    return dict(row)


def list_favorites() -> list[dict]:
    with get_conn() as conn:
        return [dict(r) for r in conn.execute("SELECT * FROM favorites ORDER BY id DESC").fetchall()]


def delete_favorite(entry_id: int) -> bool:
    with get_conn() as conn:
        return conn.execute("DELETE FROM favorites WHERE id = ?", (int(entry_id),)).rowcount > 0

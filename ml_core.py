import calendar
import json
import math
import re
from pathlib import Path

import joblib
import numpy as np
import pandas as pd

import db

BASE_DIR = Path(__file__).resolve().parent
BUNDLE_PATH = BASE_DIR / "models" / "bundle.joblib"
METRICS_PATH = BASE_DIR / "models" / "metrics.json"

AIRPORTS = ("ATL", "DTW", "JFK", "MSP", "SEA")
DOW_NAMES = {1: "Mon", 2: "Tue", 3: "Wed", 4: "Thu", 5: "Fri", 6: "Sat", 7: "Sun"}
MONTH_NAMES = {1: "Jan", 2: "Feb", 3: "Mar", 4: "Apr", 5: "May", 6: "Jun", 7: "Jul", 8: "Aug", 9: "Sep", 10: "Oct", 11: "Nov", 12: "Dec"}

PRE_NUM_COLS = [
    "fl_num", "month", "day_of_month", "day_of_week", "quarter",
    "is_weekend", "is_summer_peak", "is_holiday_window",
    "dep_min", "arr_min", "dep_hour", "arr_hour",
    "dep_sin", "dep_cos", "arr_sin", "arr_cos",
    "month_sin", "month_cos", "dow_sin", "dow_cos",
    "crs_elapsed_time", "distance",
]
PRE_CAT_COLS = ["origin", "dest", "route"]
PRE_COLS = PRE_NUM_COLS + PRE_CAT_COLS

POST_EXTRA_NUM = ["dep_delay", "dep_delay_clipped", "dep_del15", "delay_ratio", "is_late_severe"]
POST_NUM_COLS = PRE_NUM_COLS + POST_EXTRA_NUM
POST_COLS = POST_NUM_COLS + PRE_CAT_COLS

FEATURE_LABELS = {
    "fl_num": "Flight Number",
    "month": "Month",
    "day_of_month": "Day of Month",
    "day_of_week": "Day of Week",
    "quarter": "Quarter",
    "is_weekend": "Weekend Flag",
    "is_summer_peak": "Summer Peak",
    "is_holiday_window": "Holiday Window",
    "dep_min": "Scheduled Dep Time",
    "arr_min": "Scheduled Arr Time",
    "dep_hour": "Departure Hour",
    "arr_hour": "Arrival Hour",
    "crs_elapsed_time": "Scheduled Duration",
    "distance": "Route Distance",
    "origin": "Origin Airport",
    "dest": "Destination Airport",
    "route": "Route Pair",
    "dep_delay": "Departure Delay (min)",
    "dep_del15": "Departed 15m+ Late",
    "is_late_severe": "Severe Dep Delay (45m+)",
}


def parse_hhmm(raw, field_name: str = "time") -> int:
    s = str(raw).strip()
    if not s:
        raise ValueError(f"{field_name} is required")
    if ":" in s:
        m = re.fullmatch(r"(\d{1,2}):(\d{2})", s)
        if not m:
            raise ValueError(f"{field_name} must be HH:MM or HHMM")
        hh, mm = int(m.group(1)), int(m.group(2))
    else:
        if not re.fullmatch(r"\d{1,4}", s):
            raise ValueError(f"{field_name} must be HH:MM or HHMM")
        n = int(s)
        hh, mm = n // 100, n % 100
    if hh == 24 and mm == 0:
        return 0
    if not (0 <= hh <= 23 and 0 <= mm <= 59):
        raise ValueError(f"{field_name} out of range (00:00–23:59)")
    return hh * 100 + mm


def hhmm_to_minutes(hhmm: int) -> int:
    hhmm = 0 if hhmm == 2400 else int(hhmm)
    return (hhmm // 100) * 60 + (hhmm % 100)


def minutes_to_hhmm_str(total_mins: float) -> str:
    m = int(round(total_mins)) % 1440
    return f"{m // 60:02d}:{m % 60:02d}"


def format_hhmm(hhmm: int) -> str:
    hhmm = 0 if hhmm == 2400 else int(hhmm)
    return f"{hhmm // 100:02d}:{hhmm % 100:02d}"


def compute_dep_delay_minutes(sched_hhmm: int, actual_hhmm: int) -> int:
    diff = hhmm_to_minutes(actual_hhmm) - hhmm_to_minutes(sched_hhmm)
    if diff < -720:
        diff += 1440
    elif diff > 720:
        diff -= 1440
    return diff


def is_holiday_window(month: int, day: int) -> int:
    if (month == 12 and day >= 18) or (month == 1 and day <= 4):
        return 1
    if month == 11 and 20 <= day <= 30:
        return 1
    if month == 7 and 1 <= day <= 7:
        return 1
    if month == 5 and day >= 24:
        return 1
    if month == 9 and day <= 7:
        return 1
    return 0


def estimate_elapsed_tz(origin: str, dest: str, dep_hhmm: int, arr_hhmm: int) -> float:
    tz_diff = (db.AIRPORT_META[dest]["tz"] - db.AIRPORT_META[origin]["tz"]) * 60
    dep_utc = hhmm_to_minutes(dep_hhmm) - db.AIRPORT_META[origin]["tz"] * 60
    arr_utc = hhmm_to_minutes(arr_hhmm) - db.AIRPORT_META[dest]["tz"] * 60
    dur = (arr_utc - dep_utc) % 1440
    if dur < 45 or dur > 600:
        raw = (hhmm_to_minutes(arr_hhmm) - hhmm_to_minutes(dep_hhmm) - tz_diff) % 1440
        return float(max(60, min(raw, 480)))
    return float(dur)


def haversine_miles(origin: str, dest: str) -> float:
    a, b = db.AIRPORT_META[origin], db.AIRPORT_META[dest]
    lat1, lon1, lat2, lon2 = map(math.radians, (a["lat"], a["lon"], b["lat"], b["lon"]))
    dlat, dlon = lat2 - lat1, lon2 - lon1
    h = math.sin(dlat / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin(dlon / 2) ** 2
    return round(2 * 3958.8 * math.asin(math.sqrt(h)), 0)


def engineer_dataframe(df: pd.DataFrame) -> pd.DataFrame:
    out = pd.DataFrame(index=df.index)
    out["fl_num"] = pd.to_numeric(df["fl_num"], errors="coerce").fillna(1267).astype(float)
    out["month"] = pd.to_numeric(df["month"], errors="coerce").astype(int)
    out["day_of_month"] = pd.to_numeric(df["day_of_month"], errors="coerce").astype(int)
    out["day_of_week"] = pd.to_numeric(df["day_of_week"], errors="coerce").astype(int)
    out["quarter"] = ((out["month"] - 1) // 3 + 1).astype(int)
    out["is_weekend"] = out["day_of_week"].isin([6, 7]).astype(int)
    out["is_summer_peak"] = out["month"].isin([6, 7, 8]).astype(int)
    out["is_holiday_window"] = [is_holiday_window(int(m), int(d)) for m, d in zip(out["month"], out["day_of_month"])]

    dep_hhmm = pd.to_numeric(df["crs_dep_time"], errors="coerce").fillna(1320).astype(int) % 2400
    arr_hhmm = pd.to_numeric(df["crs_arr_time"], errors="coerce").fillna(1540).astype(int) % 2400
    dep_min = (dep_hhmm // 100) * 60 + (dep_hhmm % 100)
    arr_min = (arr_hhmm // 100) * 60 + (arr_hhmm % 100)
    out["dep_min"] = dep_min.astype(float)
    out["arr_min"] = arr_min.astype(float)
    out["dep_hour"] = (dep_hhmm // 100).astype(int)
    out["arr_hour"] = (arr_hhmm // 100).astype(int)

    out["dep_sin"] = np.sin(2 * np.pi * out["dep_min"] / 1440.0)
    out["dep_cos"] = np.cos(2 * np.pi * out["dep_min"] / 1440.0)
    out["arr_sin"] = np.sin(2 * np.pi * out["arr_min"] / 1440.0)
    out["arr_cos"] = np.cos(2 * np.pi * out["arr_min"] / 1440.0)
    out["month_sin"] = np.sin(2 * np.pi * out["month"] / 12.0)
    out["month_cos"] = np.cos(2 * np.pi * out["month"] / 12.0)
    out["dow_sin"] = np.sin(2 * np.pi * out["day_of_week"] / 7.0)
    out["dow_cos"] = np.cos(2 * np.pi * out["day_of_week"] / 7.0)

    out["crs_elapsed_time"] = pd.to_numeric(df["crs_elapsed_time"], errors="coerce").fillna(190.0).astype(float)
    out["distance"] = pd.to_numeric(df["distance"], errors="coerce").fillna(1161.0).astype(float)
    out["origin"] = df["origin"].astype(str).str.upper()
    out["dest"] = df["dest"].astype(str).str.upper()
    out["route"] = out["origin"] + "-" + out["dest"]

    if "dep_delay" in df.columns:
        dd = pd.to_numeric(df["dep_delay"], errors="coerce").fillna(0.0).astype(float)
        out["dep_delay"] = dd
        out["dep_delay_clipped"] = np.clip(dd, -20.0, 300.0)
        out["dep_del15"] = (dd >= 15.0).astype(int)
        out["delay_ratio"] = dd / np.maximum(out["crs_elapsed_time"], 1.0)
        out["is_late_severe"] = (dd >= 45.0).astype(int)
    return out


def risk_tier(prob: float) -> str:
    if prob < 0.20:
        return "LOW"
    if prob < 0.45:
        return "MODERATE"
    if prob < 0.70:
        return "ELEVATED"
    return "HIGH"


def sanitize_csv_cell(value):
    if isinstance(value, str) and value and value[0] in ("=", "+", "-", "@", "\t", "\r"):
        return "'" + value
    return value


class AeroEngine:
    def __init__(self, bundle_path: Path = BUNDLE_PATH, metrics_path: Path = METRICS_PATH):
        self.bundle = joblib.load(bundle_path)
        with open(metrics_path, "r", encoding="utf-8") as f:
            self.metrics = json.load(f)
        self.route_stats = self.bundle["route_stats"]
        self.baselines = self.bundle["baselines"]
        self.best_keys = self.bundle["best_models"]
        self.residuals = {
            "pre": np.asarray(self.bundle["residuals"]["pre"], dtype=float),
            "post": np.asarray(self.bundle["residuals"]["post"], dtype=float),
        }

    def available_models(self) -> list[dict]:
        return [
            {"key": "best", "label": f"Auto Best (Pre: {self.best_keys['pre'].upper()} / Post: {self.best_keys['post'].upper()})"},
            {"key": "hgb", "label": "HistGradientBoosting"},
            {"key": "rf", "label": "Random Forest"},
            {"key": "et", "label": "Extra Trees"},
            {"key": "mlp", "label": "MLP Neural Network"},
            {"key": "lr", "label": "Logistic Regression"},
            {"key": "dt", "label": "Decision Tree (Regularized)"},
        ]

    def _resolve_model(self, mode: str, model_key: str):
        key = self.best_keys[mode] if model_key in ("best", "", None) else str(model_key).lower()
        models = self.bundle["classifiers"][mode]
        if key not in models:
            raise ValueError(f"Unknown model '{model_key}'")
        return key, models[key]

    def _validate_record(self, payload: dict) -> dict:
        mode = str(payload.get("mode", "pre")).lower()
        if mode not in ("pre", "post"):
            raise ValueError("mode must be 'pre' or 'post'")
        origin = str(payload.get("origin", "")).strip().upper()
        dest = str(payload.get("dest", "")).strip().upper()
        if origin not in AIRPORTS:
            raise ValueError(f"origin must be one of {', '.join(AIRPORTS)}")
        if dest not in AIRPORTS:
            raise ValueError(f"dest must be one of {', '.join(AIRPORTS)}")
        if origin == dest:
            raise ValueError("origin and destination must be different airports")

        try:
            fl_num = int(payload.get("fl_num", payload.get("name", 0)))
        except (TypeError, ValueError):
            raise ValueError("fl_num must be an integer")
        if not (1 <= fl_num <= 9999):
            raise ValueError("fl_num must be between 1 and 9999")

        date_str = str(payload.get("date") or "").strip()
        if date_str:
            m_date = re.fullmatch(r"(\d{4})-(\d{2})-(\d{2})", date_str)
            if not m_date:
                raise ValueError("date must be YYYY-MM-DD")
            yr, month, dom = map(int, m_date.groups())
            try:
                dow = calendar.weekday(yr, month, dom) + 1
            except ValueError as exc:
                raise ValueError(f"invalid calendar date: {exc}")
        else:
            try:
                month = int(payload["month"])
                dom = int(payload.get("day_of_month", payload.get("dayofmonth")))
                dow = int(payload.get("day_of_week", payload.get("dayofweek")))
            except (KeyError, TypeError, ValueError):
                raise ValueError("month, day_of_month, and day_of_week must be integers")
            if not (1 <= month <= 12):
                raise ValueError("month must be 1–12")
            max_day = calendar.monthrange(2016, month)[1]
            if not (1 <= dom <= max_day):
                raise ValueError(f"day_of_month must be 1–{max_day} for month {month}")
            if not (1 <= dow <= 7):
                raise ValueError("day_of_week must be 1 (Mon) – 7 (Sun)")

        crs_dep = parse_hhmm(payload.get("crs_dep_time", payload.get("dept")), "scheduled departure time")
        crs_arr = parse_hhmm(payload.get("crs_arr_time", payload.get("arrtime")), "scheduled arrival time")

        route_key = f"{origin}-{dest}"
        rs = self.route_stats.get(route_key)
        raw_dist = payload.get("distance")
        raw_elapsed = payload.get("crs_elapsed_time")
        distance = float(raw_dist) if raw_dist not in (None, "") else (rs["distance"] if rs else haversine_miles(origin, dest))
        elapsed = float(raw_elapsed) if raw_elapsed not in (None, "") else (rs["crs_elapsed_time"] if rs else estimate_elapsed_tz(origin, dest, crs_dep, crs_arr))
        if not (50 <= distance <= 5000):
            raise ValueError("distance must be 50–5000 miles")
        if not (30 <= elapsed <= 720):
            raise ValueError("crs_elapsed_time must be 30–720 minutes")

        dep_time = None
        dep_delay = None
        dep_del15 = None
        if mode == "post":
            if payload.get("dep_delay") not in (None, ""):
                try:
                    dep_delay = float(payload["dep_delay"])
                except (TypeError, ValueError):
                    raise ValueError("dep_delay must be a number")
                if not (-60 <= dep_delay <= 900):
                    raise ValueError("dep_delay must be between -60 and 900 minutes")
                dep_time = int(hhmm_to_minutes(crs_dep) + dep_delay) % 1440
                dep_time = (dep_time // 60) * 100 + (dep_time % 60)
            else:
                raw_act = payload.get("dep_time", payload.get("actdept"))
                dep_time = parse_hhmm(raw_act, "actual departure time")
                dep_delay = float(compute_dep_delay_minutes(crs_dep, dep_time))
            dep_del15 = 1 if dep_delay >= 15 else 0

        raw_thresh = payload.get("threshold")
        model_key = str(payload.get("model", "best")).lower()
        resolved_key, _ = self._resolve_model(mode, model_key)
        if raw_thresh in (None, ""):
            threshold = float(self.metrics["modes"][mode]["models"][resolved_key]["optimal_threshold"])
        else:
            try:
                threshold = float(raw_thresh)
            except (TypeError, ValueError):
                raise ValueError("threshold must be a number")
            if not (0.05 <= threshold <= 0.95):
                raise ValueError("threshold must be between 0.05 and 0.95")

        return {
            "mode": mode,
            "model_key": resolved_key,
            "threshold": round(threshold, 3),
            "fl_num": fl_num,
            "month": month,
            "day_of_month": dom,
            "day_of_week": dow,
            "origin": origin,
            "dest": dest,
            "route": route_key,
            "crs_dep_time": crs_dep,
            "crs_arr_time": crs_arr,
            "dep_time": dep_time,
            "dep_delay": round(dep_delay, 1) if dep_delay is not None else None,
            "dep_del15": dep_del15,
            "distance": round(distance, 0),
            "crs_elapsed_time": round(elapsed, 1),
        }

    def _explain_prediction(self, mode: str, clf, feat_df: pd.DataFrame, cols: list[str], base_prob: float) -> list[dict]:
        groups = [
            ("dep_delay", ["dep_delay", "dep_delay_clipped", "dep_del15", "delay_ratio", "is_late_severe"]),
            ("month", ["month", "quarter", "month_sin", "month_cos", "is_summer_peak", "is_holiday_window"]),
            ("day_of_week", ["day_of_week", "dow_sin", "dow_cos", "is_weekend"]),
            ("day_of_month", ["day_of_month"]),
            ("dep_min", ["dep_min", "dep_hour", "dep_sin", "dep_cos"]),
            ("arr_min", ["arr_min", "arr_hour", "arr_sin", "arr_cos"]),
            ("route", ["origin", "dest", "route", "distance", "crs_elapsed_time"]),
            ("fl_num", ["fl_num"]),
        ]
        baseline = self.baselines[mode]
        rows = []
        active_groups = []
        for gname, gcols in groups:
            if not all(c in cols for c in gcols):
                continue
            alt = feat_df.iloc[0].to_dict()
            for c in gcols:
                alt[c] = baseline[c]
            rows.append(alt)
            active_groups.append(gname)
        alt_df = pd.DataFrame(rows)[cols]
        alt_probs = clf.predict_proba(alt_df)[:, 1]
        impacts = []
        for gname, alt_p in zip(active_groups, alt_probs):
            delta = float(base_prob - alt_p)
            impacts.append({
                "feature": gname,
                "label": FEATURE_LABELS.get(gname, gname),
                "delta": round(delta * 100, 2),
                "baseline_prob": round(float(alt_p) * 100, 2),
            })
        impacts.sort(key=lambda x: abs(x["delta"]), reverse=True)
        return impacts

    def _build_recommendations(self, norm: dict, delay_prob: float, disruption_prob: float, impacts: list[dict], best_hour: dict | None) -> list[str]:
        recs = []
        if norm["mode"] == "post" and (norm["dep_delay"] or 0) >= 30:
            recs.append(f"Departure is {int(norm['dep_delay'])} min late — monitor gate/arrival updates and prepare backup connections.")
        elif norm["mode"] == "post" and (norm["dep_delay"] or 0) < 0:
            recs.append(f"Departed {abs(int(norm['dep_delay']))} min early — strong buffer against en-route arrival delay.")
        if norm["month"] in (7, 8, 12):
            recs.append(f"{MONTH_NAMES[norm['month']]} is a peak delay month (>20% historical delays) — add extra buffer time.")
        if norm["origin"] == "JFK" or norm["dest"] == "JFK":
            recs.append("JFK shows the highest delay rate (~16.5%) among the 5 Delta hubs — allow extra tarmac/airspace buffer.")
        if best_hour and abs(best_hour["dep_hour"] - norm["crs_dep_time"] // 100) >= 2 and delay_prob >= 0.30:
            recs.append(f"Consider flying around {best_hour['dep_hour']:02d}:00 — historically lowest risk on {norm['route']} ({best_hour['prob']:.1f}% model delay prob).")
        if disruption_prob >= 0.04:
            recs.append(f"Elevated cancellation/diversion risk ({disruption_prob*100:.1f}%) — avoid tight non-refundable connections.")
        if delay_prob >= 0.50:
            recs.append("Allow at least 90–120 min if connecting onward from this flight.")
        elif not recs:
            recs.append("Conditions look favorable — standard airport arrival timing should suffice.")
        return recs[:4]

    def _best_alt_hour(self, norm: dict) -> dict | None:
        _, clf = self._resolve_model(norm["mode"], norm["model_key"])
        cols = PRE_COLS if norm["mode"] == "pre" else POST_COLS
        rows = []
        for h in range(5, 23):
            item = dict(norm)
            item["crs_dep_time"] = h * 100
            shift = (h * 60) - hhmm_to_minutes(norm["crs_dep_time"])
            arr_m = (hhmm_to_minutes(norm["crs_arr_time"]) + shift) % 1440
            item["crs_arr_time"] = (arr_m // 60) * 100 + (arr_m % 60)
            rows.append(item)
        feat = engineer_dataframe(pd.DataFrame(rows))[cols]
        probs = clf.predict_proba(feat)[:, 1] * 100
        idx = int(np.argmin(probs))
        return {"dep_hour": 5 + idx, "prob": round(float(probs[idx]), 1)}

    def _summary_and_buffer(self, norm: dict, delay_prob: float, exp_delay: float, disruption_prob: float, context: dict) -> tuple[str, int]:
        route_rate = context.get("route", {}).get("delay_rate")
        tier = risk_tier(delay_prob)
        parts = [f"{tier.title()} arrival delay risk ({delay_prob*100:.1f}%)"]
        if norm["mode"] == "post" and norm["dep_delay"] is not None:
            d = int(round(norm["dep_delay"]))
            if d > 0:
                parts.append(f"after departing {d}m late")
            elif d < 0:
                parts.append(f"after departing {abs(d)}m early")
            else:
                parts.append("after an on-time pushback")
        elif route_rate is not None:
            parts.append(f"on {norm['route']} (historical {route_rate:.1f}% delay rate)")
        arr_phrase = f"about {abs(exp_delay):.0f}m {'late' if exp_delay >= 0 else 'ahead of schedule'}"
        summary = f"{' '.join(parts)}; expected to land {arr_phrase}."
        if disruption_prob >= 0.05:
            summary += f" Watch disruption risk ({disruption_prob*100:.1f}%)."
        buffer_min = 45 if delay_prob < 0.20 else 65 if delay_prob < 0.45 else 90 if delay_prob < 0.70 else 120
        return summary, buffer_min

    def predict(self, payload: dict) -> dict:
        norm = self._validate_record(payload)
        mode = norm["mode"]
        model_key, clf = self._resolve_model(mode, norm["model_key"])
        cols = PRE_COLS if mode == "pre" else POST_COLS
        feat_df = engineer_dataframe(pd.DataFrame([norm]))[cols]
        delay_prob = float(clf.predict_proba(feat_df)[0, 1])

        dis_feat = feat_df[PRE_COLS]
        disruption_prob = float(self.bundle["disruption"].predict_proba(dis_feat)[0, 1])

        reg = self.bundle["regressors"][mode]
        exp_delay = float(reg.predict(feat_df)[0])
        mae = float(self.metrics["regressors"][mode]["mae"])

        verdict = "Delayed" if delay_prob >= norm["threshold"] else "On Time"
        est_arr = minutes_to_hhmm_str(hhmm_to_minutes(norm["crs_arr_time"]) + exp_delay)
        impacts = self._explain_prediction(mode, clf, feat_df, cols, delay_prob)
        best_hour = self._best_alt_hour(norm)
        recs = self._build_recommendations(norm, delay_prob, disruption_prob, impacts, best_hour)
        context = db.get_route_context(norm["origin"], norm["dest"], norm["month"], norm["day_of_week"], norm["crs_dep_time"] // 100)
        similar = db.get_similar_flights(norm["origin"], norm["dest"], norm["month"], norm["day_of_week"], norm["crs_dep_time"] // 100)
        summary_text, buffer_min = self._summary_and_buffer(norm, delay_prob, exp_delay, disruption_prob, context)

        return {
            "mode": mode,
            "model_used": model_key,
            "model_label": self.metrics["modes"][mode]["models"][model_key]["name"],
            "threshold": norm["threshold"],
            "delay_prob": round(delay_prob * 100, 2),
            "on_time_prob": round((1 - delay_prob) * 100, 2),
            "disruption_prob": round(disruption_prob * 100, 2),
            "expected_arr_delay": round(exp_delay, 1),
            "delay_range": [round(exp_delay - mae, 1), round(exp_delay + mae, 1)],
            "est_arr_time": est_arr,
            "verdict": verdict,
            "risk_tier": risk_tier(delay_prob),
            "summary_text": summary_text,
            "recommended_buffer_min": buffer_min,
            "feature_impacts": impacts,
            "recommendations": recs,
            "best_alt_hour": best_hour,
            "context": context,
            "similar_flights": similar,
            "normalized": norm,
        }

    def what_if(self, payload: dict) -> dict:
        norm = self._validate_record(payload)
        mode = norm["mode"]
        model_key, clf = self._resolve_model(mode, norm["model_key"])
        reg = self.bundle["regressors"][mode]
        cols = PRE_COLS if mode == "pre" else POST_COLS
        base_dep_m = hhmm_to_minutes(norm["crs_dep_time"])
        base_arr_m = hhmm_to_minutes(norm["crs_arr_time"])

        hour_rows = []
        for h in range(24):
            r = dict(norm)
            r["crs_dep_time"] = h * 100
            shift = h * 60 - base_dep_m
            am = (base_arr_m + shift) % 1440
            r["crs_arr_time"] = (am // 60) * 100 + (am % 60)
            hour_rows.append(r)
        hdf = engineer_dataframe(pd.DataFrame(hour_rows))[cols]
        h_probs = clf.predict_proba(hdf)[:, 1] * 100
        by_hour = [{"hour": h, "label": f"{h:02d}:00", "prob": round(float(p), 2)} for h, p in enumerate(h_probs)]

        month_rows = [{**norm, "month": m, "day_of_month": min(norm["day_of_month"], calendar.monthrange(2016, m)[1])} for m in range(1, 13)]
        mdf = engineer_dataframe(pd.DataFrame(month_rows))[cols]
        m_probs = clf.predict_proba(mdf)[:, 1] * 100
        by_month = [{"month": m, "label": MONTH_NAMES[m], "prob": round(float(p), 2)} for m, p in enumerate(m_probs, start=1)]

        dow_rows = [{**norm, "day_of_week": d} for d in range(1, 8)]
        ddf = engineer_dataframe(pd.DataFrame(dow_rows))[cols]
        d_probs = clf.predict_proba(ddf)[:, 1] * 100
        by_dow = [{"day_of_week": d, "label": DOW_NAMES[d], "prob": round(float(p), 2)} for d, p in enumerate(d_probs, start=1)]

        delay_vals = list(range(-15, 125, 5))
        del_rows = [{**norm, "dep_delay": float(dv)} for dv in delay_vals]
        post_key, post_clf = self._resolve_model("post", model_key)
        post_reg = self.bundle["regressors"]["post"]
        dddf = engineer_dataframe(pd.DataFrame(del_rows))[POST_COLS]
        dv_probs = post_clf.predict_proba(dddf)[:, 1] * 100
        dv_exp = post_reg.predict(dddf)
        by_dep_delay = [
            {"dep_delay": dv, "prob": round(float(p), 2), "expected_arr_delay": round(float(e), 1)}
            for dv, p, e in zip(delay_vals, dv_probs, dv_exp)
        ]

        daytime = [x for x in by_hour if 5 <= x["hour"] <= 22]
        return {
            "route": norm["route"],
            "model_used": model_key,
            "mode": mode,
            "by_hour": by_hour,
            "by_month": by_month,
            "by_dow": by_dow,
            "by_dep_delay": by_dep_delay,
            "best": {
                "hour": min(daytime, key=lambda x: x["prob"]),
                "month": min(by_month, key=lambda x: x["prob"]),
                "dow": min(by_dow, key=lambda x: x["prob"]),
            },
            "worst": {
                "hour": max(daytime, key=lambda x: x["prob"]),
                "month": max(by_month, key=lambda x: x["prob"]),
                "dow": max(by_dow, key=lambda x: x["prob"]),
            },
            "current_expected_delay": round(float(reg.predict(engineer_dataframe(pd.DataFrame([norm]))[cols])[0]), 1),
        }

    def analyze_connection(self, payload: dict) -> dict:
        legs = payload.get("legs") or []
        if not (2 <= len(legs) <= 3):
            raise ValueError("Provide 2 or 3 connecting flight legs")
        model_key = str(payload.get("model", "best")).lower()
        rng = np.random.default_rng(42)
        n_sim = 5000
        analyzed_legs = []
        connections = []
        overall_miss_prob = 0.0
        survive_prob = 1.0

        for idx, leg in enumerate(legs):
            pred = self.predict({**leg, "model": model_key})
            analyzed_legs.append(pred)
            if idx > 0:
                prev = analyzed_legs[idx - 1]
                p_norm = prev["normalized"]
                c_norm = pred["normalized"]
                if p_norm["dest"] != c_norm["origin"]:
                    raise ValueError(f"Leg {idx+1} origin ({c_norm['origin']}) must match Leg {idx} destination ({p_norm['dest']})")
                arr_m = hhmm_to_minutes(p_norm["crs_arr_time"])
                dep_m = hhmm_to_minutes(c_norm["crs_dep_time"])
                layover = dep_m - arr_m
                if layover < -360:
                    layover += 1440
                if layover < 15:
                    raise ValueError(f"Scheduled layover between Leg {idx} and Leg {idx+1} must be at least 15 minutes")
                res_pool = self.residuals[p_norm["mode"]]
                sampled_arr_delay = prev["expected_arr_delay"] + rng.choice(res_pool, size=n_sim, replace=True)
                min_conn = 30.0
                next_dep_delay = c_norm["dep_delay"] if (c_norm["mode"] == "post" and c_norm["dep_delay"] is not None) else 0.0
                effective_buffer = layover + next_dep_delay - sampled_arr_delay
                miss_rate = float(np.mean(effective_buffer < min_conn))
                survive_prob *= (1.0 - miss_rate)
                safe_layover = int(math.ceil(float(np.percentile(sampled_arr_delay, 90)) + min_conn))
                connections.append({
                    "hub": p_norm["dest"],
                    "layover_min": int(layover),
                    "miss_prob": round(miss_rate * 100, 2),
                    "risk_tier": risk_tier(miss_rate),
                    "safe_layover_min": max(45, safe_layover),
                    "buffer_p10": round(float(np.percentile(effective_buffer, 10)), 1),
                    "buffer_p50": round(float(np.percentile(effective_buffer, 50)), 1),
                })
        overall_miss_prob = (1.0 - survive_prob) * 100
        return {
            "legs": analyzed_legs,
            "connections": connections,
            "overall_miss_prob": round(overall_miss_prob, 2),
            "overall_risk_tier": risk_tier(overall_miss_prob / 100.0),
        }

    def predict_batch(self, rows: list[dict], mode: str = "pre", model_key: str = "best", threshold: float | None = None) -> dict:
        if not rows:
            raise ValueError("CSV contains no data rows")
        if len(rows) > 2000:
            raise ValueError("Batch limit is 2,000 rows per upload")
        mode = mode.lower()
        resolved_key, clf = self._resolve_model(mode, model_key)
        reg = self.bundle["regressors"][mode]
        cols = PRE_COLS if mode == "pre" else POST_COLS
        eff_thresh = float(self.metrics["modes"][mode]["models"][resolved_key]["optimal_threshold"]) if threshold is None else float(threshold)
        valid_norms, valid_idx, errors = [], [], []
        for i, r in enumerate(rows):
            try:
                norm = self._validate_record({**r, "mode": mode, "model": resolved_key, "threshold": eff_thresh})
                valid_norms.append(norm)
                valid_idx.append(i)
            except ValueError as exc:
                errors.append({"row": i + 1, "error": str(exc)})
        results = []
        if valid_norms:
            feat_df = engineer_dataframe(pd.DataFrame(valid_norms))[cols]
            probs = clf.predict_proba(feat_df)[:, 1]
            dis_probs = self.bundle["disruption"].predict_proba(feat_df[PRE_COLS])[:, 1]
            exp_delays = reg.predict(feat_df)
            for idx, norm, p, dp, ed in zip(valid_idx, valid_norms, probs, dis_probs, exp_delays):
                verdict = "Delayed" if p >= eff_thresh else "On Time"
                results.append({
                    "row": idx + 1,
                    "fl_num": norm["fl_num"],
                    "route": norm["route"],
                    "origin": norm["origin"],
                    "dest": norm["dest"],
                    "month": norm["month"],
                    "day_of_month": norm["day_of_month"],
                    "day_of_week": norm["day_of_week"],
                    "crs_dep_time": format_hhmm(norm["crs_dep_time"]),
                    "crs_arr_time": format_hhmm(norm["crs_arr_time"]),
                    "dep_delay": norm["dep_delay"],
                    "delay_prob": round(float(p) * 100, 2),
                    "disruption_prob": round(float(dp) * 100, 2),
                    "expected_arr_delay": round(float(ed), 1),
                    "verdict": verdict,
                    "risk_tier": risk_tier(float(p)),
                })
        tier_counts = {"LOW": 0, "MODERATE": 0, "ELEVATED": 0, "HIGH": 0}
        delayed_count = 0
        for item in results:
            tier_counts[item["risk_tier"]] += 1
            if item["verdict"] == "Delayed":
                delayed_count += 1
        avg_prob = round(sum(x["delay_prob"] for x in results) / len(results), 2) if results else 0.0
        return {
            "mode": mode,
            "model_used": resolved_key,
            "threshold": round(eff_thresh, 3),
            "summary": {
                "submitted": len(rows),
                "scored": len(results),
                "errors": len(errors),
                "predicted_delayed": delayed_count,
                "predicted_on_time": len(results) - delayed_count,
                "avg_delay_prob": avg_prob,
                "tier_counts": tier_counts,
            },
            "results": results,
            "errors": errors[:50],
        }

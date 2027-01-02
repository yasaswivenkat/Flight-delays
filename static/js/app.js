(() => {
  const $ = (id) => document.getElementById(id);
  const MONTH_NAMES = ["", "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const DOW_NAMES = ["", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const VIEW_META = {
    overview: ["Operations Overview", "Delta Air Lines · 2016 schedule & delay reliability across five US hubs"],
    predict: ["Delay Predictor", "Pre- and post-departure arrival delay risk, range & impact drivers"],
    whatif: ["What-If & Compare", "Departure hour, weekday, month, and delay propagation sensitivity"],
    connect: ["Trip Connections", "Multi-leg Monte Carlo missed-connection analysis"],
    routes: ["Hub Network", "Interactive 5-hub map and 20-route performance table"],
    analytics: ["Trends & Patterns", "Cross-filtered analytics across 11,231 flights"],
    explorer: ["Flight Explorer", "Search, filter, sort, export & replay 2016 flights"],
    batch: ["Batch CSV", "Score up to 2,000 flights at once with CSV export"],
    models: ["Model Lab", "6-model CV, holdout, chronological evaluation & calibration"],
    history: ["History", "Saved predictions and actual-outcome accuracy log"],
    api: ["API Console", "20 REST routes, OpenAPI 3.0 spec & live request runner"],
    casestudy: ["Technical Notes", "Architecture decisions, benchmarks, limitations & roadmap"],
  };

  const PRESETS = {
    early: { mode: "post", fl_num: 345, date: "2026-06-20", origin: "ATL", dest: "JFK", crs_dep_time: "14:00", crs_arr_time: "16:15", dep_time: "13:50", dep_delay: -10, notes: "Regression test: 10m early departure" },
    holiday: { mode: "pre", fl_num: 485, date: "2026-12-22", origin: "JFK", dest: "SEA", crs_dep_time: "16:30", crs_arr_time: "19:45", notes: "Holiday peak JFK departure" },
    summer: { mode: "pre", fl_num: 1399, date: "2026-07-18", origin: "ATL", dest: "MSP", crs_dep_time: "17:45", crs_arr_time: "19:20", notes: "Summer thunderstorm window" },
    offpeak: { mode: "pre", fl_num: 1476, date: "2026-11-10", origin: "SEA", dest: "DTW", crs_dep_time: "07:00", crs_arr_time: "14:20", notes: "Off-peak morning flight" },
    late2h: { mode: "post", fl_num: 87, date: "2026-08-12", origin: "DTW", dest: "MSP", crs_dep_time: "15:00", crs_arr_time: "16:00", dep_time: "17:00", dep_delay: 120, notes: "Severe 2-hour delay" },
  };

  const ENDPOINTS = [
    { method: "GET", path: "/api/overview", body: "" },
    { method: "GET", path: "/api/openapi.json", body: "" },
    { method: "GET", path: "/api/health", body: "" },
    { method: "GET", path: "/api/meta", body: "" },
    { method: "POST", path: "/api/predict", body: JSON.stringify({ mode: "post", fl_num: 345, month: 6, day_of_month: 20, day_of_week: 4, origin: "ATL", dest: "JFK", crs_dep_time: "14:00", crs_arr_time: "16:15", dep_time: "13:50" }, null, 2) },
    { method: "POST", path: "/api/whatif", body: JSON.stringify({ mode: "pre", fl_num: 1399, month: 7, day_of_month: 15, day_of_week: 3, origin: "ATL", dest: "SEA", crs_dep_time: "18:40", crs_arr_time: "21:43" }, null, 2) },
    { method: "POST", path: "/api/connection", body: JSON.stringify({ legs: [{ mode: "pre", fl_num: 1768, month: 7, day_of_month: 15, day_of_week: 3, origin: "SEA", dest: "MSP", crs_dep_time: "07:30", crs_arr_time: "12:55" }, { mode: "pre", fl_num: 86, month: 7, day_of_month: 15, day_of_week: 3, origin: "MSP", dest: "DTW", crs_dep_time: "14:00", crs_arr_time: "16:45" }] }, null, 2) },
    { method: "GET", path: "/api/routes", body: "" },
    { method: "GET", path: "/api/analytics?origin=JFK", body: "" },
    { method: "GET", path: "/api/flights?status=delayed&limit=10", body: "" },
    { method: "GET", path: "/api/flights/lookup?fl_num=1399", body: "" },
    { method: "GET", path: "/api/flights/export?limit=10", body: "" },
    { method: "GET", path: "/api/batch/template", body: "" },
    { method: "GET", path: "/api/models", body: "" },
    { method: "GET", path: "/api/history", body: "" },
    { method: "GET", path: "/api/history/export", body: "" },
    { method: "GET", path: "/api/favorites", body: "" },
  ];

  const MOON_SVG = `<svg viewBox="0 0 24 24" width="15" height="15" stroke="currentColor" fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>`;
  const SUN_SVG = `<svg viewBox="0 0 24 24" width="15" height="15" stroke="currentColor" fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>`;

  const state = {
    meta: null,
    mode: "pre",
    lastPred: null,
    compare: JSON.parse(localStorage.getItem("ap_compare") || "[]"),
    batchResults: [],
    routesData: null,
    modelsData: null,
    analyticsData: null,
    whatIfData: null,
    activeView: "overview",
    mlMode: "pre",
    exPage: 1,
    exSort: "id",
    exOrder: "asc",
    activeApiMethod: "GET",
    loadedViews: new Set(),
    legsCount: 2,
    wiTimer: null,
    wiSeq: 0,
    histTimer: null,
  };

  function toast(msg, isErr = false) {
    const el = document.createElement("div");
    el.className = `toast${isErr ? " err" : ""}`;
    el.textContent = msg;
    $("toastStack").appendChild(el);
    setTimeout(() => el.remove(), 3400);
  }

  let inflight = 0;
  function setLoader(active) {
    const el = $("topLoader");
    if (!el) return;
    if (active) {
      el.classList.remove("done");
      el.classList.add("active");
    } else {
      el.classList.remove("active");
      el.classList.add("done");
      setTimeout(() => { if (!inflight) el.classList.remove("done"); }, 260);
    }
  }

  async function api(url, opts = {}) {
    inflight += 1;
    setLoader(true);
    try {
      const res = await fetch(url, opts);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      return data;
    } finally {
      inflight = Math.max(0, inflight - 1);
      if (!inflight) setLoader(false);
    }
  }

  const HUB_ZONES = [
    ["ATL", "ET", "America/New_York"],
    ["DTW", "ET", "America/Detroit"],
    ["JFK", "ET", "America/New_York"],
    ["MSP", "CT", "America/Chicago"],
    ["SEA", "PT", "America/Los_Angeles"],
  ];

  function renderBpArc(target) {
    if (!target) return;
    const reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const motion = reduced
      ? `<g transform="translate(110 10)"><path d="M-5 -4 L6 0 L-5 4 L-2.5 0 Z" fill="var(--primary)"/></g>`
      : `<g><path d="M-6 -4.5 L6.5 0 L-6 4.5 L-3 0 Z" fill="var(--primary)"/><animateMotion dur="5.2s" repeatCount="indefinite" rotate="auto" path="M8,22 Q110,2 212,22"/></g>`;
    target.innerHTML = `<svg viewBox="0 0 220 28" aria-hidden="true">
      <path d="M8,22 Q110,2 212,22" fill="none" stroke="var(--border-strong)" stroke-width="1.35" stroke-dasharray="3.5 4"/>
      <circle cx="8" cy="22" r="3" fill="var(--primary)"/>
      <circle cx="212" cy="22" r="3" fill="var(--surface-2)" stroke="var(--primary)" stroke-width="1.6"/>
      ${motion}
    </svg>`;
  }

  function flashCopyBtn(btn, label = "Copied") {
    if (!btn) return;
    const orig = btn.dataset.origLabel || btn.textContent;
    btn.dataset.origLabel = orig;
    btn.textContent = label;
    btn.classList.add("text-low");
    setTimeout(() => { btn.textContent = orig; btn.classList.remove("text-low"); }, 1500);
  }

  function renderHubClocks() {
    const wrap = $("hubClockStrip");
    if (!wrap) return;
    const now = new Date();
    wrap.innerHTML = HUB_ZONES.map(([code, tzLbl, tz]) => {
      const parts = new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(now);
      const hh = parts.find((p) => p.type === "hour")?.value || "00";
      const mm = parts.find((p) => p.type === "minute")?.value || "00";
      return `<div class="hub-clock"><strong>${code}</strong><span class="clk">${hh}<span class="clk-sep">:</span>${mm}</span><span class="tz">${tzLbl}</span></div>`;
    }).join("");
  }

  function animateValue(node, target, fmt) {
    const reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) { node.textContent = fmt(target); return; }
    const t0 = performance.now(), dur = 580;
    const tick = (now) => {
      const k = Math.min(1, (now - t0) / dur);
      node.textContent = fmt(target * (1 - Math.pow(1 - k, 3)));
      if (k < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  const fmtTime = (val) => {
    if (val === null || val === undefined || val === "") return "—";
    const n = Number(val);
    return `${String(Math.floor(n / 100)).padStart(2, "0")}:${String(n % 100).padStart(2, "0")}`;
  };

  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  const statusBadge = (s) => {
    const map = { on_time: ["LOW", "On Time"], delayed: ["HIGH", "Delayed"], cancelled: ["ELEVATED", "Cancelled"], diverted: ["MODERATE", "Diverted"] };
    const [cls, lbl] = map[s] || ["LOW", s];
    return `<span class="tier-badge tier-${cls}">${lbl}</span>`;
  };

  function switchView(name) {
    state.activeView = name;
    document.querySelectorAll(".view").forEach((v) => v.classList.toggle("active", v.id === `view-${name}`));
    document.querySelectorAll(".nav-item").forEach((b) => b.classList.toggle("active", b.dataset.view === name));
    const [t, s] = VIEW_META[name] || ["AeroPulse", ""];
    $("viewTitle").textContent = t;
    $("viewSub").textContent = s;
    $("sidebar").classList.remove("open");
    if (window.scrollY > 40) window.scrollTo({ top: 0, behavior: "smooth" });
    if (name === "whatif") runWhatIf();
    if (name === "routes" && !state.loadedViews.has("routes")) loadRoutes();
    if (name === "analytics" && !state.loadedViews.has("analytics")) loadAnalytics();
    if (name === "explorer" && !state.loadedViews.has("explorer")) loadExplorer();
    if (name === "models" && !state.loadedViews.has("models")) loadModels();
    if (name === "history") loadHistory();
    state.loadedViews.add(name);
  }

  function updateThemeIcon() {
    const isDark = document.documentElement.getAttribute("data-theme") === "dark";
    $("themeToggle").innerHTML = isDark ? SUN_SVG : MOON_SVG;
    $("themeToggle").setAttribute("title", isDark ? "Switch to light theme" : "Switch to dark theme");
  }

  function rerenderActiveCharts() {
    if (state.lastPred) {
      AeroCharts.renderGauge($("riskGauge"), state.lastPred.delay_prob, "Delay Prob");
      AeroCharts.renderImpactChart($("impactChart"), state.lastPred.feature_impacts);
    }
    if (state.routesData) renderMap();
    if (state.analyticsData) drawAnalyticsCharts(state.analyticsData);
    if (state.whatIfData) drawWhatIfCharts(state.whatIfData, Number($("wiHour").value));
    if (state.modelsData) renderMlMode();
  }

  function setMode(mode) {
    state.mode = mode;
    document.querySelectorAll("#modeToggle .seg").forEach((b) => b.classList.toggle("active", b.dataset.mode === mode));
    $("postFields").classList.toggle("hidden", mode !== "post");
    $("modeHint").innerHTML = mode === "pre"
      ? `Use <strong>Pre-Departure</strong> when booking or planning ahead (no actual pushback time required).`
      : `Use <strong>Post-Departure</strong> after pushback/taxi-out—uses exact minute-level delay with midnight wrap-around.`;
    updateThreshDisplay();
  }

  function updateThreshDisplay() {
    const custom = $("fCustomThresh").checked;
    const key = $("fModel").value;
    $("fThresh").disabled = !custom;
    if (custom) {
      $("threshVal").textContent = Number($("fThresh").value).toFixed(2);
    } else if (state.meta) {
      const resolved = key === "best" ? state.meta.best_models[state.mode] : key;
      const opt = state.meta.default_thresholds[state.mode][resolved];
      $("fThresh").value = opt;
      $("threshVal").textContent = `Auto (${opt.toFixed(2)})`;
    }
  }

  function fillAirportSelect(sel, defaultVal = "") {
    if (!state.meta) return;
    const hasAll = sel.querySelector("option[value='']");
    sel.innerHTML = hasAll ? `<option value="">${hasAll.textContent}</option>` : "";
    state.meta.airports.forEach((a) => {
      const m = state.meta.airport_meta[a];
      const o = document.createElement("option");
      o.value = a;
      o.textContent = `${a} — ${m.city}`;
      sel.appendChild(o);
    });
    if (defaultVal) sel.value = defaultVal;
  }

  function fillMonthDow(monthSel, dowSel) {
    for (let m = 1; m <= 12; m++) {
      const o = document.createElement("option");
      o.value = m; o.textContent = MONTH_NAMES[m];
      monthSel.appendChild(o);
    }
    if (dowSel) {
      for (let d = 1; d <= 7; d++) {
        const o = document.createElement("option");
        o.value = d; o.textContent = DOW_NAMES[d];
        dowSel.appendChild(o);
      }
    }
  }

  function updateRoutePlaceholders() {
    const key = `${$("fOrigin").value}-${$("fDest").value}`;
    const rs = state.meta?.route_stats?.[key];
    if (rs) {
      $("fDistance").placeholder = `${rs.distance} mi`;
      $("fElapsed").placeholder = `${rs.crs_elapsed_time} min`;
    }
  }

  function getPayloadFromForm() {
    const p = {
      mode: state.mode,
      fl_num: Number($("fFlNum").value),
      date: $("fDate").value,
      origin: $("fOrigin").value,
      dest: $("fDest").value,
      crs_dep_time: $("fDepTime").value,
      crs_arr_time: $("fArrTime").value,
      model: $("fModel").value,
      save: $("fAutoSave").checked,
      notes: $("fNotes").value.trim(),
    };
    if ($("fCustomThresh").checked) p.threshold = Number($("fThresh").value);
    if ($("fDistance").value) p.distance = Number($("fDistance").value);
    if ($("fElapsed").value) p.crs_elapsed_time = Number($("fElapsed").value);
    if (state.mode === "post") {
      if ($("fDepDelay").value !== "") p.dep_delay = Number($("fDepDelay").value);
      else p.dep_time = $("fActDep").value;
    }
    return p;
  }

  function renderPrediction(res) {
    state.lastPred = res;
    const n = res.normalized;
    $("resMetaLine").textContent = `${res.mode.toUpperCase()}-DEPARTURE · ${res.model_label} · t=${res.threshold.toFixed(2)}`;
    $("resVerdict").textContent = res.verdict === "Delayed" ? "Likely Delayed" : "Expected On Time";
    $("resSummary").textContent = res.summary_text || "";
    $("bpOrig").textContent = n.origin;
    $("bpDest").textContent = n.dest;
    $("bpOrigCity").textContent = state.meta?.airport_meta?.[n.origin]?.city || "";
    $("bpDestCity").textContent = state.meta?.airport_meta?.[n.dest]?.city || "";
    $("bpDist").textContent = `${n.distance} mi · ${Math.round(n.crs_elapsed_time)}m`;
    $("bpFlight").textContent = `DL ${n.fl_num}`;
    renderBpArc($("bpArcWrap"));
    $("bpStd").textContent = fmtTime(n.crs_dep_time);
    $("bpAtd").textContent = n.dep_delay !== null ? `${fmtTime(n.dep_time)} (${n.dep_delay >= 0 ? "+" : ""}${n.dep_delay}m)` : "Pre-Dep";
    $("bpSta").textContent = fmtTime(n.crs_arr_time);
    $("bpEta").textContent = res.est_arr_time;
    $("bpBuf").textContent = `≥ ${res.recommended_buffer_min}m`;
    $("resTier").className = `tier-badge tier-${res.risk_tier}`;
    $("resTier").textContent = res.risk_tier;
    $("topModelChip").textContent = `${res.model_label}`;
    AeroCharts.renderGauge($("riskGauge"), res.delay_prob, "Delay Prob");

    $("resExpDelay").textContent = `${res.expected_arr_delay >= 0 ? "+" : ""}${res.expected_arr_delay} min`;
    $("resDelayRange").textContent = `Band ${res.delay_range[0]} to ${res.delay_range[1]}m`;
    $("resEstArr").textContent = res.est_arr_time;
    $("resBestHour").textContent = res.best_alt_hour ? `Lowest risk: ${String(res.best_alt_hour.dep_hour).padStart(2, "0")}:00 (${res.best_alt_hour.prob}%)` : "";
    $("resDisrupt").textContent = `${res.disruption_prob.toFixed(2)}%`;
    const rCtx = res.context?.route || {};
    $("resRouteRate").textContent = rCtx.delay_rate !== undefined ? `${rCtx.delay_rate}%` : "—";
    $("resRouteN").textContent = `${rCtx.flights || 0} flights in 2016`;

    AeroCharts.renderImpactChart($("impactChart"), res.feature_impacts);
    $("recList").innerHTML = res.recommendations.map((r) => `<li>${r}</li>`).join("");
    const ctx = res.context || {};
    $("contextPills").innerHTML = [
      ctx.month?.rate !== undefined ? `<span class="chip">${MONTH_NAMES[n.month]} on route: ${ctx.month.rate}% (n=${ctx.month.n})</span>` : "",
      ctx.day_of_week?.rate !== undefined ? `<span class="chip">${DOW_NAMES[n.day_of_week]}: ${ctx.day_of_week.rate}%</span>` : "",
      ctx.hour_window?.rate !== undefined ? `<span class="chip">±1h window: ${ctx.hour_window.rate}%</span>` : "",
    ].join("");

    const sims = res.similar_flights || [];
    $("similarTbody").innerHTML = sims.map((f, idx) => `
      <tr>
        <td>${MONTH_NAMES[f.month]} ${f.day_of_month}</td>
        <td>DL ${f.fl_num}</td>
        <td>${f.origin}→${f.dest}</td>
        <td>${fmtTime(f.crs_dep_time)}</td>
        <td>${f.dep_delay ?? "—"}m</td>
        <td>${f.arr_delay ?? "—"}m</td>
        <td>${statusBadge(f.status)}</td>
        <td><button class="btn btn-ghost btn-sm" data-simidx="${idx}">Replay</button></td>
      </tr>
    `).join("") || `<tr><td colspan="8" class="muted center">No matches</td></tr>`;

    $("similarTbody").querySelectorAll("[data-simidx]").forEach((btn) =>
      btn.addEventListener("click", () => replayFlight(sims[Number(btn.dataset.simidx)]))
    );
    const rc = $("resultCard");
    if (rc) { rc.classList.remove("updated"); void rc.offsetWidth; rc.classList.add("updated"); }
    if (res.history_id) refreshHistCount();
  }

  async function runPredict(e, skipSave = false) {
    if (e) e.preventDefault();
    const btn = $("predictSubmit");
    const origTxt = btn.textContent;
    btn.disabled = true;
    btn.textContent = "Analyzing…";
    try {
      const payload = getPayloadFromForm();
      if (skipSave) payload.save = false;
      const res = await api("/api/predict", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      renderPrediction(res);
      toast(`${res.normalized.route}: ${res.verdict} (${res.delay_prob}%)`);
    } catch (err) {
      toast(err.message, true);
    } finally {
      btn.disabled = false;
      btn.textContent = origTxt;
    }
  }

  function applyPreset(key) {
    const p = PRESETS[key];
    if (!p) return;
    setMode(p.mode);
    $("fFlNum").value = p.fl_num;
    $("fDate").value = p.date;
    $("fOrigin").value = p.origin;
    $("fDest").value = p.dest;
    $("fDepTime").value = p.crs_dep_time;
    $("fArrTime").value = p.crs_arr_time;
    $("fDistance").value = "";
    $("fElapsed").value = "";
    $("fNotes").value = p.notes || "";
    if (p.mode === "post") {
      $("fActDep").value = p.dep_time;
      $("fDepDelay").value = p.dep_delay;
    }
    updateRoutePlaceholders();
    runPredict();
  }

  function replayFlight(f) {
    switchView("predict");
    const hasAct = f.dep_time !== null && f.dep_time !== undefined;
    setMode(hasAct ? "post" : "pre");
    $("fFlNum").value = f.fl_num;
    $("fDate").value = `2016-${String(f.month).padStart(2, "0")}-${String(f.day_of_month).padStart(2, "0")}`;
    $("fOrigin").value = f.origin;
    $("fDest").value = f.dest;
    $("fDepTime").value = fmtTime(f.crs_dep_time);
    $("fArrTime").value = fmtTime(f.crs_arr_time);
    $("fDistance").value = f.distance || "";
    $("fElapsed").value = f.crs_elapsed_time || "";
    if (hasAct) {
      $("fActDep").value = fmtTime(f.dep_time);
      $("fDepDelay").value = f.dep_delay ?? "";
    }
    $("fNotes").value = `Replay DL ${f.fl_num} (actual: ${f.status}, arr Δ ${f.arr_delay ?? "N/A"}m)`;
    runPredict();
  }

  async function lookupFlight() {
    const fl = $("fFlNum").value.trim();
    if (!fl) return;
    try {
      const data = await api(`/api/flights/lookup?fl_num=${encodeURIComponent(fl)}`);
      const s = data.schedules[0];
      $("fOrigin").value = s.origin;
      $("fDest").value = s.dest;
      $("fDepTime").value = fmtTime(s.typical_dep);
      $("fArrTime").value = fmtTime(s.typical_arr);
      $("fDistance").value = s.distance;
      $("fElapsed").value = s.typical_elapsed;
      const box = $("lookupInfo");
      box.classList.remove("hidden");
      box.textContent = `DL ${fl}: found ${s.cnt} flights (${s.origin}→${s.dest}), historical delay ${s.delay_rate}%, disruption ${s.disruption_rate}%.`;
      toast(`Auto-filled DL ${fl} (${s.origin}→${s.dest})`);
    } catch (err) {
      toast(err.message, true);
    }
  }

  function renderCompare() {
    $("cmpBadge").textContent = state.compare.length;
    const grid = $("compareGrid");
    if (!state.compare.length) {
      grid.innerHTML = `<p class="muted">Use “+ Compare” on the Predictor screen to pin flights here.</p>`;
      return;
    }
    grid.innerHTML = state.compare.map((c, idx) => `
      <div class="cmp-card">
        <div class="result-top">
          <strong>DL ${c.fl_num} · ${c.route}</strong>
          <button class="btn btn-ghost btn-sm" data-rmcmp="${idx}">×</button>
        </div>
        <div class="muted small">${c.mode.toUpperCase()} · ${MONTH_NAMES[c.month]} ${c.day_of_month} · ${c.dep_time_fmt}</div>
        <div style="font-size:1.45rem;font-weight:800;color:${AeroCharts.colorForRisk(c.delay_prob)}">${c.delay_prob}%</div>
        <div class="cmp-bar"><span style="width:${c.delay_prob}%;background:${AeroCharts.colorForRisk(c.delay_prob)}"></span></div>
        <div class="small">Exp Arr Δ: <strong>${c.expected_arr_delay >= 0 ? "+" : ""}${c.expected_arr_delay}m</strong> · Disrupt: <strong>${c.disruption_prob}%</strong></div>
        <span class="tier-badge tier-${c.risk_tier}" style="align-self:flex-start">${c.verdict}</span>
      </div>
    `).join("");
    grid.querySelectorAll("[data-rmcmp]").forEach((b) =>
      b.addEventListener("click", () => {
        state.compare.splice(Number(b.dataset.rmcmp), 1);
        localStorage.setItem("ap_compare", JSON.stringify(state.compare));
        renderCompare();
      })
    );
  }

  function drawWhatIfCharts(data, hour) {
    AeroCharts.renderLineChart($("wiHourChart"), data.by_hour, "label", "prob", { suffix: "%", activeIndex: hour, height: 260, yMin: 0 });
    AeroCharts.renderLineChart($("wiDelayChart"), data.by_dep_delay, "dep_delay", "prob", { suffix: "%", color: "#c2410c", height: 260, yMin: 0, yMax: 100, tip: (d) => `<strong>Dep Δ ${d.dep_delay}m</strong><br/>Delay Prob: ${d.prob}%<br/>Exp Arr Δ: ${d.expected_arr_delay}m` });
    AeroCharts.renderBarChart($("wiMonthChart"), data.by_month, "label", "prob", { suffix: "%", colorFn: (d) => AeroCharts.colorForRisk(d.prob) });
    AeroCharts.renderBarChart($("wiDowChart"), data.by_dow, "label", "prob", { suffix: "%", colorFn: (d) => AeroCharts.colorForRisk(d.prob) });
  }

  function scheduleWhatIf() {
    $("wiHourLbl").textContent = `${String(Number($("wiHour").value)).padStart(2, "0")}:00`;
    $("wiMonthLbl").textContent = MONTH_NAMES[Number($("wiMonth").value)];
    $("wiDowLbl").textContent = DOW_NAMES[Number($("wiDow").value)];
    const delay = Number($("wiDelay").value);
    $("wiDelayLbl").textContent = `${delay >= 0 ? "+" : ""}${delay}m`;
    clearTimeout(state.wiTimer);
    state.wiTimer = setTimeout(runWhatIf, 140);
  }

  async function runWhatIf() {
    const seq = ++state.wiSeq;
    const base = getPayloadFromForm();
    const hour = Number($("wiHour").value);
    const month = Number($("wiMonth").value);
    const dow = Number($("wiDow").value);
    const delay = Number($("wiDelay").value);
    $("wiHourLbl").textContent = `${String(hour).padStart(2, "0")}:00`;
    $("wiMonthLbl").textContent = MONTH_NAMES[month];
    $("wiDowLbl").textContent = DOW_NAMES[dow];
    $("wiDelayLbl").textContent = `${delay >= 0 ? "+" : ""}${delay}m`;

    const payload = {
      mode: delay !== 0 ? "post" : base.mode,
      fl_num: base.fl_num,
      origin: base.origin,
      dest: base.dest,
      month,
      day_of_month: 15,
      day_of_week: dow,
      crs_dep_time: `${String(hour).padStart(2, "0")}:00`,
      crs_arr_time: base.crs_arr_time,
      dep_delay: delay,
      model: base.model,
    };
    $("wiRouteChip").textContent = `${base.origin}-${base.dest}`;
    try {
      const data = await api("/api/whatif", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (seq !== state.wiSeq) return;
      state.whatIfData = data;
      $("wiBestCards").innerHTML = [
        ["Best Hour", data.best.hour.label, `${data.best.hour.prob}% delay prob`],
        ["Worst Hour", data.worst.hour.label, `${data.worst.hour.prob}% delay prob`],
        ["Best Month", data.best.month.label, `${data.best.month.prob}% delay prob`],
        ["Worst Month", data.worst.month.label, `${data.worst.month.prob}% delay prob`],
        ["Best Day", data.best.dow.label, `${data.best.dow.prob}% delay prob`],
        ["Expected Arr Δ", `${data.current_expected_delay >= 0 ? "+" : ""}${data.current_expected_delay}m`, "Active slider state"],
      ].map(([l, v, s]) => `<div class="kpi-card"><span class="kpi-lbl">${l}</span><strong>${v}</strong><small>${s}</small></div>`).join("");
      drawWhatIfCharts(data, hour);
    } catch (err) {
      if (seq === state.wiSeq) toast(err.message, true);
    }
  }

  function renderLegInputs() {
    const defaults = [
      { origin: "SEA", dest: "MSP", fl_num: 1768, dep: "07:30", arr: "12:55" },
      { origin: "MSP", dest: "JFK", fl_num: 86, dep: "14:00", arr: "17:45" },
      { origin: "JFK", dest: "ATL", fl_num: 423, dep: "19:15", arr: "21:55" },
    ];
    const c = $("legsContainer");
    c.innerHTML = "";
    for (let i = 0; i < state.legsCount; i++) {
      const d = defaults[i];
      const div = document.createElement("div");
      div.className = "leg-box";
      div.innerHTML = `
        <div class="leg-title">Leg ${i + 1}</div>
        <div class="form-row">
          <div class="field"><label>Origin</label><select class="leg-orig">${state.meta.airports.map((a) => `<option value="${a}" ${a === d.origin ? "selected" : ""}>${a}</option>`).join("")}</select></div>
          <div class="field"><label>Destination</label><select class="leg-dest">${state.meta.airports.map((a) => `<option value="${a}" ${a === d.dest ? "selected" : ""}>${a}</option>`).join("")}</select></div>
        </div>
        <div class="form-row">
          <div class="field"><label>Flight #</label><input type="number" class="leg-fl" value="${d.fl_num}" min="1" max="9999" /></div>
          <div class="field"><label>Date</label><input type="date" class="leg-date" value="2026-07-18" /></div>
        </div>
        <div class="form-row">
          <div class="field"><label>Sched Dep</label><input type="time" class="leg-dep" value="${d.dep}" /></div>
          <div class="field"><label>Sched Arr</label><input type="time" class="leg-arr" value="${d.arr}" /></div>
        </div>
      `;
      c.appendChild(div);
    }
    $("addLegBtn").classList.toggle("hidden", state.legsCount >= 3);
    $("removeLegBtn").classList.toggle("hidden", state.legsCount <= 2);
  }

  async function analyzeConnection() {
    const btn = $("analyzeConnBtn");
    const origTxt = btn.textContent;
    btn.disabled = true;
    btn.textContent = "Simulating 5,000 draws…";
    const legs = [...document.querySelectorAll(".leg-box")].map((b) => ({
      mode: "pre",
      origin: b.querySelector(".leg-orig").value,
      dest: b.querySelector(".leg-dest").value,
      fl_num: Number(b.querySelector(".leg-fl").value),
      date: b.querySelector(".leg-date").value,
      crs_dep_time: b.querySelector(".leg-dep").value,
      crs_arr_time: b.querySelector(".leg-arr").value,
    }));
    try {
      const res = await api("/api/connection", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ legs }),
      });
      $("connVerdict").textContent = `${res.overall_miss_prob}% Missed-Connection Risk`;
      $("connTier").className = `tier-badge tier-${res.overall_risk_tier}`;
      $("connTier").textContent = res.overall_risk_tier;
      let html = "";
      res.legs.forEach((leg, i) => {
        const n = leg.normalized;
        html += `<div class="conn-step"><div><strong>Leg ${i + 1}: DL ${n.fl_num} ${n.origin} → ${n.dest}</strong><div class="small muted">${fmtTime(n.crs_dep_time)} – ${fmtTime(n.crs_arr_time)} · Exp Δ ${leg.expected_arr_delay >= 0 ? "+" : ""}${leg.expected_arr_delay}m</div></div><span class="tier-badge tier-${leg.risk_tier}">${leg.delay_prob}% delay</span></div>`;
        if (res.connections[i]) {
          const g = res.connections[i];
          html += `<div class="conn-gap">Transfer at <strong>${g.hub}</strong> · Layover <strong>${g.layover_min}m</strong> · Miss risk <strong style="color:${AeroCharts.colorForRisk(g.miss_prob)}">${g.miss_prob}%</strong> · Safe layover <strong>${g.safe_layover_min}m</strong> · Buffer P10: ${g.buffer_p10}m / P50: ${g.buffer_p50}m</div>`;
        }
      });
      $("connTimeline").innerHTML = html;
      $("connMetrics").innerHTML = res.connections.map((g, i) =>
        `<div class="kpi-card"><span class="kpi-lbl">Conn ${i + 1} (${g.hub})</span><strong>${g.miss_prob}%</strong><small>Rec. ≥ ${g.safe_layover_min} min</small></div>`
      ).join("");
    } catch (err) {
      toast(err.message, true);
    } finally {
      btn.disabled = false;
      btn.textContent = origTxt;
    }
  }

  async function loadRoutes() {
    const data = await api("/api/routes");
    state.routesData = data;
    renderMap();
    $("routesTbody").innerHTML = data.routes.map((r) => `
      <tr>
        <td><strong>${r.origin} → ${r.dest}</strong></td>
        <td>${r.flights}</td>
        <td style="color:${AeroCharts.colorForRisk(r.delay_rate * 2.5)};font-weight:700">${r.delay_rate}%</td>
        <td>${r.cancel_rate}%</td>
        <td>${r.divert_rate}%</td>
        <td>${r.avg_arr_delay}m</td>
        <td>${r.avg_dep_delay}m</td>
        <td>${r.distance} mi</td>
        <td>${r.best_hour ? `${String(r.best_hour.dep_hour).padStart(2, "0")}:00` : "—"}</td>
        <td>${r.worst_hour ? `${String(r.worst_hour.dep_hour).padStart(2, "0")}:00` : "—"}</td>
        <td><button class="btn btn-ghost btn-sm" data-goroute="${r.origin}-${r.dest}">Predict</button></td>
      </tr>
    `).join("");
    $("routesTbody").querySelectorAll("[data-goroute]").forEach((b) =>
      b.addEventListener("click", () => {
        const [o, d] = b.dataset.goroute.split("-");
        $("fOrigin").value = o; $("fDest").value = d;
        updateRoutePlaceholders(); switchView("predict"); runPredict();
      })
    );
  }

  function popDetailPane() {
    const dp = $("mapDetail");
    dp.classList.remove("pop");
    void dp.offsetWidth;
    dp.classList.add("pop");
  }

  function renderMap() {
    if (!state.routesData) return;
    const metric = $("mapMetric").value;
    AeroCharts.renderHubMap($("hubMap"), state.routesData.airports, state.routesData.routes, metric,
      (ap) => {
        $("mapDetail").innerHTML = `
          <h3 style="margin:0">${ap.code} · ${ap.name}</h3>
          <div class="muted small">${ap.city}</div>
          <div class="kpi-mini"><span class="kpi-lbl">Departures / Arrivals</span><strong>${ap.departures} / ${ap.arrivals}</strong></div>
          <div class="kpi-mini"><span class="kpi-lbl">Dep Delay Rate</span><strong>${ap.dep_delay_rate}%</strong><small>Arr delay: ${ap.arr_delay_rate}%</small></div>
          <div class="kpi-mini"><span class="kpi-lbl">Cancel / Divert</span><strong>${ap.cancel_rate}% / ${ap.divert_rate}%</strong><small>Peak hour: ${ap.busiest_hour}:00</small></div>
          <button class="btn btn-primary btn-sm" id="mapUseHub">Predict from ${ap.code}</button>
        `;
        popDetailPane();
        $("mapUseHub").onclick = () => {
          $("fOrigin").value = ap.code;
          if ($("fDest").value === ap.code) $("fDest").value = ap.code === "ATL" ? "SEA" : "ATL";
          updateRoutePlaceholders(); switchView("predict"); runPredict();
        };
      },
      (r) => {
        $("mapDetail").innerHTML = `
          <h3 style="margin:0">${r.origin} → ${r.dest}</h3>
          <div class="muted small">${r.distance} mi · Avg elapsed ${r.avg_elapsed} min</div>
          <div class="kpi-mini"><span class="kpi-lbl">Delay Rate</span><strong>${r.delay_rate}%</strong><small>${r.delayed} delayed / ${r.flights} total</small></div>
          <div class="kpi-mini"><span class="kpi-lbl">Avg Arr / Dep Delay</span><strong>${r.avg_arr_delay}m / ${r.avg_dep_delay}m</strong></div>
          <div class="kpi-mini"><span class="kpi-lbl">Cancel / Divert</span><strong>${r.cancel_rate}% / ${r.divert_rate}%</strong></div>
          <button class="btn btn-primary btn-sm" id="mapUseRoute">Predict ${r.origin} → ${r.dest}</button>
        `;
        popDetailPane();
        $("mapUseRoute").onclick = () => {
          $("fOrigin").value = r.origin; $("fDest").value = r.dest;
          updateRoutePlaceholders(); switchView("predict"); runPredict();
        };
      }
    );
  }

  function drawAnalyticsCharts(d) {
    AeroCharts.renderComboChart($("anMonthlyChart"), d.monthly);
    AeroCharts.renderBarChart($("anHistChart"), d.histogram, "label", "count", { colorFn: (x) => x.delayed ? "#b91c1c" : "#0f766e", height: 250 });
    AeroCharts.renderGroupedAirports($("anAirportChart"), d.by_origin, d.by_dest);
    AeroCharts.renderLineChart($("anPropChart"), d.dep_vs_arr, "bucket", "arr_delay_rate", { suffix: "%", color: "#c2410c", yMin: 0, yMax: 100, tip: (x) => `<strong>Dep Δ ${x.bucket}..${x.bucket + 9}m</strong><br/>Arr ≥15m: ${x.arr_delay_rate}%<br/>Avg Arr Δ: ${x.avg_arr_delay}m<br/>n=${x.n}` });
    AeroCharts.renderHeatmap($("anHeatmap"), d.heatmap);
    AeroCharts.renderCorrMatrix($("anCorr"), d.correlation);
  }

  async function loadAnalytics() {
    try {
      const qs = new URLSearchParams({
        origin: $("anOrigin").value, dest: $("anDest").value,
        month: $("anMonth").value, quarter: $("anQuarter").value,
        day_of_week: $("anDow").value, status: $("anStatus").value,
      });
      const d = await api(`/api/analytics?${qs}`);
      state.analyticsData = d;
      const k = d.kpi;
      $("anKpis").innerHTML = [
        ["Total Flights", (k.total || 0).toLocaleString(), `Avg dist ${k.avg_distance || 0} mi`],
        ["On-Time Rate", `${k.on_time_rate ?? 0}%`, `${(k.on_time || 0).toLocaleString()} flights`],
        ["Delayed Rate", `${k.delay_rate ?? 0}%`, `${(k.delayed || 0).toLocaleString()} flights`],
        ["Cancel / Divert", `${k.cancel_rate ?? 0}% / ${k.divert_rate ?? 0}%`, `${k.cancelled || 0} / ${k.diverted || 0} flights`],
        ["Avg Arr Delay", `${k.avg_arr_delay ?? 0}m`, `Max ${k.max_arr_delay ?? 0}m`],
        ["Avg Dep Delay", `${k.avg_dep_delay ?? 0}m`, "Completed flights"],
      ].map(([l, v, s]) => `<div class="kpi-card"><span class="kpi-lbl">${l}</span><strong>${v}</strong><small>${s}</small></div>`).join("");
      drawAnalyticsCharts(d);
    } catch (err) {
      toast(err.message, true);
    }
  }

  async function loadExplorer() {
    const qs = new URLSearchParams({
      q: $("exQ").value.trim(), origin: $("exOrigin").value, dest: $("exDest").value,
      month: $("exMonth").value, status: $("exStatus").value, min_delay: $("exMinDelay").value,
      sort: state.exSort, order: state.exOrder, page: state.exPage, limit: 20,
    });
    const d = await api(`/api/flights?${qs}`);
    $("exCount").textContent = `${d.total.toLocaleString()} matching flights`;
    $("exPageLbl").textContent = `Page ${d.page} / ${d.pages}`;
    $("exPrev").disabled = d.page <= 1;
    $("exNext").disabled = d.page >= d.pages;
    $("exTbody").innerHTML = d.items.map((f, idx) => `
      <tr>
        <td>${MONTH_NAMES[f.month]}</td><td>${f.day_of_month}</td><td>${DOW_NAMES[f.day_of_week]}</td>
        <td><strong>DL ${f.fl_num}</strong></td><td class="muted">${esc(f.tail_num)}</td><td>${f.origin}→${f.dest}</td>
        <td>${fmtTime(f.crs_dep_time)}</td><td>${f.dep_delay ?? "—"}</td>
        <td>${fmtTime(f.crs_arr_time)}</td><td>${f.arr_delay ?? "—"}</td>
        <td>${f.distance}</td><td>${statusBadge(f.status)}</td>
        <td><button class="btn btn-ghost btn-sm" data-exidx="${idx}">Replay</button></td>
      </tr>
    `).join("") || `<tr><td colspan="13" class="muted center">No matching flights</td></tr>`;
    document.querySelectorAll("#view-explorer th[data-sort]").forEach((th) => {
      th.classList.toggle("sorted-asc", th.dataset.sort === state.exSort && state.exOrder === "asc");
      th.classList.toggle("sorted-desc", th.dataset.sort === state.exSort && state.exOrder === "desc");
    });
    $("exTbody").querySelectorAll("[data-exidx]").forEach((b) =>
      b.addEventListener("click", () => replayFlight(d.items[Number(b.dataset.exidx)]))
    );
  }

  async function runBatchUpload(file = null, rows = null) {
    try {
      let data;
      if (file) {
        const fd = new FormData();
        fd.append("file", file);
        fd.append("mode", $("batchMode").value);
        fd.append("model", $("batchModel").value);
        if ($("batchThresh").value) fd.append("threshold", $("batchThresh").value);
        data = await api("/api/batch", { method: "POST", body: fd });
      } else {
        data = await api("/api/batch", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ mode: $("batchMode").value, model: $("batchModel").value, threshold: $("batchThresh").value || null, rows }),
        });
      }
      state.batchResults = data.results;
      $("batchOutput").classList.remove("hidden");
      const s = data.summary;
      $("batchKpis").innerHTML = [
        ["Scored Rows", s.scored, `${s.errors} invalid`],
        ["Predicted Delayed", s.predicted_delayed, `${s.predicted_on_time} on time`],
        ["Avg Delay Prob", `${s.avg_delay_prob}%`, `t=${data.threshold}`],
        ["High Risk", s.tier_counts.HIGH, `${s.tier_counts.ELEVATED} elevated`],
      ].map(([l, v, sub]) => `<div class="kpi-card"><span class="kpi-lbl">${l}</span><strong>${v}</strong><small>${sub}</small></div>`).join("");
      const tot = Math.max(1, s.scored);
      $("batchTierBar").innerHTML = [["LOW", "var(--low)"], ["MODERATE", "var(--mod)"], ["ELEVATED", "var(--elev)"], ["HIGH", "var(--high)"]]
        .map(([k, col]) => `<div title="${k}: ${s.tier_counts[k]}" style="width:${(s.tier_counts[k] / tot) * 100}%;background:${col}"></div>`).join("");
      $("batchTbody").innerHTML = data.results.map((r) => `
        <tr>
          <td>${r.row}</td><td>DL ${r.fl_num}</td><td>${r.route}</td><td>${MONTH_NAMES[r.month]} ${r.day_of_month}</td>
          <td>${r.crs_dep_time}</td><td>${r.dep_delay ?? "—"}</td><td><strong>${r.delay_prob}%</strong></td>
          <td>${r.disruption_prob}%</td><td>${r.expected_arr_delay}m</td>
          <td><span class="tier-badge tier-${r.risk_tier}">${r.risk_tier}</span></td><td>${r.verdict}</td>
        </tr>
      `).join("");
      $("batchErrors").textContent = data.errors.length ? `Errors: ${data.errors.map((e) => `row ${e.row}: ${e.error}`).join(" · ")}` : "";
      toast(`Scored ${s.scored} flights`);
    } catch (err) {
      toast(err.message, true);
    }
  }

  async function loadModels() {
    if (!state.modelsData) state.modelsData = await api("/api/models");
    const m = state.modelsData;
    const bestPost = m.modes.post.models[m.modes.post.best_model];
    const bestPre = m.modes.pre.models[m.modes.pre.best_model];
    $("modelSummaryBanner").innerHTML = `
      <div class="result-top">
        <div>
          <div class="result-eyebrow">Active Production Benchmark Summary</div>
          <h3 style="margin:4px 0 8px">Pre-Dep: <span class="text-low">${bestPre.name}</span> (PR-AUC ${bestPre.cv.pr_auc}) · Post-Dep: <span class="text-low">${bestPost.name}</span> (${(bestPost.test.accuracy * 100).toFixed(2)}% acc, PR-AUC ${bestPost.cv.pr_auc})</h3>
          <div class="muted small">6 ML algorithms evaluated with 5-fold stratified CV, 80/20 holdout test, chronological Nov–Dec split, and Brier calibration.</div>
        </div>
        <span class="tier-badge tier-LOW">6 MODELS</span>
      </div>
    `;
    renderMlMode();
  }

  function renderMlMode() {
    const modeObj = state.modelsData.modes[state.mlMode];
    const models = Object.values(modeObj.models);
    const sel = $("mlModelSelect");
    const prev = sel.value;
    sel.innerHTML = models.map((x) => `<option value="${x.key}">${x.name}${x.key === modeObj.best_model ? " ★" : ""}</option>`).join("");
    sel.value = models.some((x) => x.key === prev) ? prev : modeObj.best_model;

    const rows = [
      ...modeObj.baselines.map((b) => `<tr><td><em>${b.name}</em></td><td>—</td><td>—</td><td>—</td><td>${(b.accuracy * 100).toFixed(2)}%</td><td>${(b.precision * 100).toFixed(1)}%</td><td>${(b.recall * 100).toFixed(1)}%</td><td>${b.f1.toFixed(3)}</td><td>—</td><td>${b.brier.toFixed(3)}</td><td>0.50</td></tr>`),
      ...models.map((x) => `<tr><td><strong>${x.name}${x.key === modeObj.best_model ? " ★" : ""}</strong></td><td>${x.cv.roc_auc.toFixed(3)}</td><td>${x.cv.pr_auc.toFixed(3)}</td><td>${x.cv.f1.toFixed(3)}</td><td>${(x.test.accuracy * 100).toFixed(2)}%</td><td>${(x.test.precision * 100).toFixed(1)}%</td><td>${(x.test.recall * 100).toFixed(1)}%</td><td><strong>${x.test.f1.toFixed(3)}</strong></td><td>${x.chronological.f1.toFixed(3)}</td><td>${x.test.brier.toFixed(3)}</td><td>${x.optimal_threshold.toFixed(2)}</td></tr>`),
    ];
    $("mlTableBody").innerHTML = rows.join("");
    const palette = ["#0f4c81", "#0f766e", "#b45309", "#5b4b8a", "#9b2c2c", "#2c7a7b"];
    AeroCharts.renderMultiCurve($("rocChart"), models.map((x, i) => ({ label: x.key.toUpperCase(), color: palette[i % palette.length], points: x.roc_curve })), { diagonal: true, xLabel: "False Positive Rate" });
    AeroCharts.renderMultiCurve($("prChart"), models.map((x, i) => ({ label: x.key.toUpperCase(), color: palette[i % palette.length], points: x.pr_curve })), { xLabel: "Recall" });
    const selNote = $("mlSelectionNote");
    if (selNote) selNote.textContent = modeObj.selection_rationale || "";

    renderSelectedModel();
    const regPre = state.modelsData.regressors.pre, regPost = state.modelsData.regressors.post, dis = state.modelsData.disruption;
    $("mlExtraKpis").innerHTML = [
      ["Pre-Dep Regressor MAE", `${regPre.mae}m`, `RMSE ${regPre.rmse}m · R² ${regPre.r2}`],
      ["Post-Dep Regressor MAE", `${regPost.mae}m`, `RMSE ${regPost.rmse}m · R² ${regPost.r2}`],
      ["Disruption ROC-AUC", dis.roc_auc, `PR-AUC ${dis.pr_auc} · Recall ${dis.recall}`],
      ["Completed Flights", state.modelsData.dataset.completed_rows.toLocaleString(), `${state.modelsData.dataset.cancelled_rows} canc / ${state.modelsData.dataset.diverted_rows} div`],
    ].map(([l, v, s]) => `<div class="kpi-card"><span class="kpi-lbl">${l}</span><strong>${v}</strong><small>${s}</small></div>`).join("");
  }

  function renderSelectedModel() {
    const x = state.modelsData.modes[state.mlMode].models[$("mlModelSelect").value];
    if (!x) return;
    $("cmLabel").textContent = `${x.name} (t=${x.optimal_threshold})`;
    const [[tn, fp], [fn, tp]] = x.test.confusion_matrix;
    $("cmBox").innerHTML = `
      <div class="cm-grid">
        <div></div><div class="cm-hdr">Pred On-Time</div><div class="cm-hdr">Pred Delayed</div>
        <div class="cm-hdr">Actual On-Time</div><div class="cm-cell" style="background:var(--low-bg);color:var(--low-tx)">TN ${tn}</div><div class="cm-cell" style="background:var(--mod-bg);color:var(--mod-tx)">FP ${fp}</div>
        <div class="cm-hdr">Actual Delayed</div><div class="cm-cell" style="background:var(--high-bg);color:var(--high-tx)">FN ${fn}</div><div class="cm-cell" style="background:var(--primary-soft);color:var(--primary)">TP ${tp}</div>
      </div>
    `;
    AeroCharts.renderMultiCurve($("calChart"), [{ label: x.key.toUpperCase(), color: "#0f4c81", points: x.calibration.map((c) => ({ x: c.pred, y: c.actual })) }], { diagonal: true, xLabel: "Mean Predicted Prob" });
    AeroCharts.renderBarChart($("impChart"), x.importances.slice(0, 8).map((d) => ({ name: d.feature.replace("cat__", "").slice(0, 10), val: +(d.importance * 100).toFixed(1), full: d.feature })), "name", "val", { suffix: "%", tip: (d) => `<strong>${d.full}</strong><br/>${d.val}%` });
    const sliceRows = [...x.slices.by_origin, ...x.slices.by_season];
    $("sliceBox").innerHTML = `<div class="table-wrap"><table><thead><tr><th>Slice</th><th>N</th><th>Delay %</th><th>Acc</th><th>Rec</th><th>F1</th></tr></thead><tbody>${sliceRows.map((s) => `<tr><td>${s.slice}</td><td>${s.n}</td><td>${s.delay_rate}%</td><td>${(s.accuracy * 100).toFixed(1)}%</td><td>${(s.recall * 100).toFixed(1)}%</td><td>${s.f1.toFixed(3)}</td></tr>`).join("")}</tbody></table></div>`;
  }

  async function refreshHistCount() {
    try {
      const all = await api("/api/history?limit=500");
      $("histBadge").textContent = all.items.length;
      return all;
    } catch { return null; }
  }

  async function loadHistory() {
    const q = $("histQ").value.trim();
    const [h, fav] = await Promise.all([api(`/api/history?q=${encodeURIComponent(q)}`), api("/api/favorites")]);
    $("histBadge").textContent = h.items.length;
    $("fbBadge").textContent = h.feedback.accuracy !== null ? `Live Accuracy: ${h.feedback.accuracy}% (${h.feedback.correct}/${h.feedback.labeled})` : "Live Accuracy: label outcomes";
    $("favGrid").innerHTML = fav.items.map((f, idx) => `
      <div class="fav-chip">
        <button data-favidx="${idx}">${esc(f.label)}</button>
        <button data-delfav="${f.id}" title="Remove">×</button>
      </div>
    `).join("") || `<span class="muted small">Save routes with “☆ Watch” on the Predictor screen.</span>`;
    $("favGrid").querySelectorAll("[data-favidx]").forEach((b) =>
      b.addEventListener("click", () => {
        const f = fav.items[Number(b.dataset.favidx)];
        switchView("predict"); $("fFlNum").value = f.fl_num; $("fOrigin").value = f.origin; $("fDest").value = f.dest;
        $("fDepTime").value = fmtTime(f.crs_dep_time); $("fArrTime").value = fmtTime(f.crs_arr_time);
        updateRoutePlaceholders(); runPredict();
      })
    );
    $("favGrid").querySelectorAll("[data-delfav]").forEach((b) =>
      b.addEventListener("click", async () => {
        try { await api(`/api/favorites/${b.dataset.delfav}`, { method: "DELETE" }); loadHistory(); }
        catch (err) { toast(err.message, true); }
      })
    );
    $("histTbody").innerHTML = h.items.map((r) => `
      <tr>
        <td class="muted small">${r.created_at.replace("T", " ").slice(0, 16)}</td>
        <td>${r.mode.toUpperCase()}</td><td>${r.model_name.toUpperCase()}</td>
        <td>DL ${r.fl_num}</td><td>${r.route}</td><td><strong>${r.delay_prob}%</strong></td>
        <td>${r.expected_arr_delay}m</td><td><span class="tier-badge tier-${r.risk_tier}">${r.verdict}</span></td>
        <td>
          <select data-outcome="${r.id}" style="min-width:110px;padding:4px 6px">
            <option value="">Unlabeled</option>
            <option value="on_time" ${r.actual_outcome === "on_time" ? "selected" : ""}>On Time</option>
            <option value="delayed" ${r.actual_outcome === "delayed" ? "selected" : ""}>Delayed</option>
            <option value="cancelled" ${r.actual_outcome === "cancelled" ? "selected" : ""}>Cancelled</option>
            <option value="diverted" ${r.actual_outcome === "diverted" ? "selected" : ""}>Diverted</option>
          </select>
        </td>
        <td><button class="btn btn-ghost btn-sm" data-delhist="${r.id}">×</button></td>
      </tr>
    `).join("") || `<tr><td colspan="10" class="muted center">No saved predictions yet</td></tr>`;
    $("histTbody").querySelectorAll("[data-outcome]").forEach((sel) =>
      sel.addEventListener("change", async () => {
        try {
          await api(`/api/history/${sel.dataset.outcome}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actual_outcome: sel.value }) });
          toast("Actual outcome updated"); loadHistory();
        } catch (err) { toast(err.message, true); }
      })
    );
    $("histTbody").querySelectorAll("[data-delhist]").forEach((b) =>
      b.addEventListener("click", async () => {
        try { await api(`/api/history/${b.dataset.delhist}`, { method: "DELETE" }); loadHistory(); }
        catch (err) { toast(err.message, true); }
      })
    );
  }

  function initApiConsole() {
    $("endpointList").innerHTML = ENDPOINTS.map((ep, i) => `
      <button class="ep-item${i === 0 ? " active" : ""}" data-ep="${i}">
        <span class="method m-${ep.method}">${ep.method}</span><span>${ep.path}</span>
      </button>
    `).join("");
    $("endpointList").querySelectorAll("[data-ep]").forEach((b) =>
      b.addEventListener("click", () => {
        const ep = ENDPOINTS[Number(b.dataset.ep)];
        $("endpointList").querySelectorAll(".ep-item").forEach((x) => x.classList.remove("active"));
        b.classList.add("active");
        state.activeApiMethod = ep.method;
        $("apiTitle").textContent = `${ep.method} ${ep.path}`;
        $("apiPath").value = ep.path;
        $("apiBody").value = ep.body;
      })
    );
    $("sendApiBtn").onclick = async () => {
      const t0 = performance.now();
      inflight += 1;
      setLoader(true);
      try {
        const opts = { method: state.activeApiMethod };
        if (["POST", "PATCH"].includes(state.activeApiMethod) && $("apiBody").value.trim()) {
          opts.headers = { "Content-Type": "application/json" };
          opts.body = $("apiBody").value;
        }
        const res = await fetch($("apiPath").value, opts);
        const txt = await res.text();
        let pretty = txt;
        try { pretty = JSON.stringify(JSON.parse(txt), null, 2); } catch {}
        $("apiStatus").textContent = `${res.status} · ${Math.round(performance.now() - t0)} ms`;
        $("apiResp").textContent = pretty.slice(0, 12000);
      } catch (err) {
        $("apiStatus").textContent = "ERR";
        $("apiResp").textContent = err.message;
      } finally {
        inflight = Math.max(0, inflight - 1);
        if (!inflight) setLoader(false);
      }
    };
    $("copyCurlBtn").onclick = () => {
      const body = ["POST", "PATCH"].includes(state.activeApiMethod) && $("apiBody").value.trim() ? ` -H "Content-Type: application/json" -d '${$("apiBody").value.replace(/\n/g, " ")}'` : "";
      navigator.clipboard.writeText(`curl -X ${state.activeApiMethod}${body} "${location.origin}${$("apiPath").value}"`);
      flashCopyBtn($("copyCurlBtn"));
      toast("cURL copied");
    };
  }

  function initCommandPalette() {
    const items = [
      ...Object.entries(VIEW_META).map(([k, [t]]) => ({ label: `Go to: ${t}`, tag: "VIEW", run: () => switchView(k) })),
      ...Object.keys(PRESETS).map((k) => ({ label: `Run Preset: ${k}`, tag: "PRESET", run: () => { switchView("predict"); applyPreset(k); } })),
      { label: "Toggle Dark / Light Theme", tag: "UI", run: () => $("themeToggle").click() },
      { label: "Export Prediction History CSV", tag: "CSV", run: () => (location.href = "/api/history/export") },
    ];
    const render = (q = "") => {
      const list = items.filter((i) => i.label.toLowerCase().includes(q.toLowerCase()));
      $("cmdList").innerHTML = list.map((it, idx) => `<button class="cmd-row" data-ci="${idx}"><span>${it.label}</span><span class="chip">${it.tag}</span></button>`).join("");
      $("cmdList").querySelectorAll("[data-ci]").forEach((b) =>
        b.addEventListener("click", () => { $("cmdBackdrop").classList.add("hidden"); list[Number(b.dataset.ci)].run(); })
      );
    };
    const open = () => { $("cmdBackdrop").classList.remove("hidden"); $("cmdInput").value = ""; render(); $("cmdInput").focus(); };
    $("cmdTrigger").onclick = open;
    $("cmdBackdrop").onclick = (e) => { if (e.target === $("cmdBackdrop")) $("cmdBackdrop").classList.add("hidden"); };
    $("cmdInput").oninput = () => render($("cmdInput").value);
    document.addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); open(); }
      if (e.key === "Escape") $("cmdBackdrop").classList.add("hidden");
    });
  }

  function loadQueryShare() {
    const p = new URLSearchParams(location.search);
    if (!p.get("origin") || !p.get("dest")) return false;
    setMode(p.get("mode") === "post" ? "post" : "pre");
    $("fOrigin").value = p.get("origin").toUpperCase();
    $("fDest").value = p.get("dest").toUpperCase();
    if (p.get("fl_num")) $("fFlNum").value = p.get("fl_num");
    if (p.get("date")) $("fDate").value = p.get("date");
    if (p.get("dep")) $("fDepTime").value = p.get("dep");
    if (p.get("arr")) $("fArrTime").value = p.get("arr");
    if (p.get("dep_delay")) $("fDepDelay").value = p.get("dep_delay");
    return true;
  }

  function safeCsvCell(v) {
    let s = String(v ?? "");
    if (/^[=+\-@\t\r]/.test(s) && !/^-\d+(\.\d+)?$/.test(s)) s = "'" + s;
    return `"${s.replace(/"/g, '""')}"`;
  }

  function exportCsvFromArray(rows, filename) {
    if (!rows.length) return;
    const keys = Object.keys(rows[0]);
    const csv = [keys.join(","), ...rows.map((r) => keys.map((k) => safeCsvCell(r[k])).join(","))].join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    a.download = filename; a.click();
  }

  async function loadOverview() {
    const ov = await api("/api/overview");
    const proof = [
      ["Post-Dep Accuracy", ov.best_post.test.accuracy * 100, (v) => `${v.toFixed(1)}%`, `CV ROC-AUC ${ov.best_post.cv.roc_auc.toFixed(3)}`],
      ["Post-Dep ROC-AUC", ov.best_post.cv.roc_auc, (v) => v.toFixed(3), `PR-AUC ${ov.best_post.cv.pr_auc.toFixed(3)}`],
      ["Disruption ROC-AUC", ov.disruption.roc_auc, (v) => v.toFixed(3), `PR-AUC ${ov.disruption.pr_auc.toFixed(3)}`],
      ["Flights Analyzed", ov.dataset.total_rows, (v) => Math.round(v).toLocaleString(), `5 US hubs · 20 routes`],
    ];
    $("ovProofKpis").innerHTML = proof.map(([l, , , s], i) => `<div class="metric-cell"><span class="kpi-lbl">${l}</span><strong data-kpi="${i}">0</strong><small>${s}</small></div>`).join("");
    proof.forEach(([, val, fmt], i) => animateValue($("ovProofKpis").querySelector(`[data-kpi="${i}"]`), val, fmt));

    const snap = [
      ...ov.most_reliable_routes.map((r) => `<div class="snap-row"><span><strong class="mono">${r.origin} → ${r.dest}</strong> <span class="muted small mono">${r.distance} mi</span></span><span class="tier-badge tier-LOW">${r.delay_rate}% delay</span></div>`),
      ...ov.top_risk_routes.map((r) => `<div class="snap-row"><span><strong class="mono">${r.origin} → ${r.dest}</strong> <span class="muted small mono">${r.distance} mi</span></span><span class="tier-badge tier-HIGH">${r.delay_rate}% delay</span></div>`),
    ];
    $("ovRouteSnap").innerHTML = snap.join("");
    await runQuickOverviewCheck();
  }

  async function runQuickOverviewCheck() {
    const origin = $("ovOrigin").value, dest = $("ovDest").value, mode = $("ovMode").value;
    if (origin === dest) return toast("Origin and destination must differ", true);
    const btn = $("ovCheckBtn");
    btn.disabled = true;
    try {
      const payload = { mode, fl_num: 1399, date: "2026-07-15", origin, dest, crs_dep_time: "14:00", crs_arr_time: "17:00" };
      if (mode === "post") payload.dep_delay = 45;
      const r = await api("/api/predict", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      const n = r.normalized;
      $("ovBoard").innerHTML = `
        <div class="bp-route">
          <div class="bp-code"><strong class="mono">${n.origin}</strong><small>${state.meta.airport_meta[n.origin].city}</small></div>
          <div class="bp-line"><span class="mono">${r.delay_prob}% · ${r.verdict}</span><div class="bp-arc-wrap" id="ovArcWrap"></div><small class="mono">${r.risk_tier}</small></div>
          <div class="bp-code right"><strong class="mono">${n.dest}</strong><small>${state.meta.airport_meta[n.dest].city}</small></div>
        </div>
        <div style="margin-top:10px;display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
          <span class="small muted">${esc(r.summary_text)}</span>
          <button class="btn btn-ghost btn-sm arrow-btn" id="ovOpenFull">Open Full <span class="arr">→</span></button>
        </div>
      `;
      renderBpArc($("ovArcWrap"));
      $("ovOpenFull").onclick = () => {
        setMode(mode); $("fOrigin").value = origin; $("fDest").value = dest;
        if (mode === "post") $("fDepDelay").value = 45;
        updateRoutePlaceholders(); switchView("predict"); runPredict(null, true);
      };
    } catch (err) {
      toast(err.message, true);
    } finally {
      btn.disabled = false;
    }
  }

  async function init() {
    const savedTheme = localStorage.getItem("ap_theme_ui") || "light";
    document.documentElement.setAttribute("data-theme", savedTheme);
    updateThemeIcon();
    $("themeToggle").onclick = () => {
      const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
      document.documentElement.setAttribute("data-theme", next);
      localStorage.setItem("ap_theme_ui", next);
      updateThemeIcon();
      rerenderActiveCharts();
    };
    window.addEventListener("scroll", () => {
      const bar = document.querySelector(".topbar");
      if (bar) bar.classList.toggle("scrolled", window.scrollY > 8);
    }, { passive: true });
    $("mobileMenu").onclick = () => $("sidebar").classList.toggle("open");
    document.querySelectorAll(".nav-item").forEach((b) => b.addEventListener("click", () => switchView(b.dataset.view)));

    state.meta = await api("/api/meta");
    $("sidebarStatus").textContent = `Ready · ${state.meta.dataset.total_rows.toLocaleString()} flights`;
    $("rowsBadge").textContent = `${(state.meta.dataset.total_rows / 1000).toFixed(1)}k`;

    fillAirportSelect($("fOrigin"), "ATL");
    fillAirportSelect($("fDest"), "SEA");
    fillAirportSelect($("ovOrigin"), "ATL");
    fillAirportSelect($("ovDest"), "JFK");
    [$("anOrigin"), $("exOrigin"), $("anDest"), $("exDest")].forEach((s) => fillAirportSelect(s));
    fillMonthDow($("anMonth"), $("anDow"));
    fillMonthDow($("exMonth"), null);

    const modelOpts = state.meta.models.map((m) => `<option value="${m.key}">${m.label}</option>`).join("");
    $("fModel").innerHTML = modelOpts;
    $("batchModel").innerHTML = modelOpts;

    renderLegInputs();
    renderCompare();
    initApiConsole();
    initCommandPalette();
    refreshHistCount();

    document.querySelectorAll("#modeToggle .seg").forEach((b) => b.addEventListener("click", () => setMode(b.dataset.mode)));
    document.querySelectorAll("#presetBar .pill").forEach((b) => b.addEventListener("click", () => applyPreset(b.dataset.preset)));
    const bindPairGuard = (aSel, bSel, cb = null) => {
      let prevA = aSel.value, prevB = bSel.value;
      aSel.addEventListener("focus", () => { prevA = aSel.value; });
      bSel.addEventListener("focus", () => { prevB = bSel.value; });
      aSel.addEventListener("change", () => {
        if (aSel.value === bSel.value) bSel.value = prevA !== aSel.value ? prevA : (state.meta.airports.find((x) => x !== aSel.value) || bSel.value);
        prevA = aSel.value; prevB = bSel.value;
        if (cb) cb();
      });
      bSel.addEventListener("change", () => {
        if (bSel.value === aSel.value) aSel.value = prevB !== bSel.value ? prevB : (state.meta.airports.find((x) => x !== bSel.value) || aSel.value);
        prevA = aSel.value; prevB = bSel.value;
        if (cb) cb();
      });
    };
    $("swapBtn").onclick = () => { const o = $("fOrigin").value; $("fOrigin").value = $("fDest").value; $("fDest").value = o; updateRoutePlaceholders(); };
    bindPairGuard($("fOrigin"), $("fDest"), updateRoutePlaceholders);
    bindPairGuard($("ovOrigin"), $("ovDest"));
    $("fModel").onchange = $("fCustomThresh").onchange = $("fThresh").oninput = updateThreshDisplay;
    $("lookupBtn").onclick = lookupFlight;
    $("predictForm").onsubmit = runPredict;
    $("printBtn").onclick = () => window.print();
    $("quickSampleBtn").onclick = () => { switchView("predict"); applyPreset("early"); };

    $("addCompareBtn").onclick = () => {
      if (!state.lastPred) return toast("Run a prediction first", true);
      if (state.compare.length >= 4) return toast("Comparison matrix holds up to 4 flights", true);
      const r = state.lastPred, n = r.normalized;
      state.compare.push({
        fl_num: n.fl_num, route: n.route, mode: r.mode, month: n.month, day_of_month: n.day_of_month,
        dep_time_fmt: fmtTime(n.crs_dep_time), delay_prob: r.delay_prob, disruption_prob: r.disruption_prob,
        expected_arr_delay: r.expected_arr_delay, risk_tier: r.risk_tier, verdict: r.verdict,
      });
      localStorage.setItem("ap_compare", JSON.stringify(state.compare));
      renderCompare(); toast(`Added ${n.route} to comparison`);
    };
    $("clearCmpBtn").onclick = () => { state.compare = []; localStorage.setItem("ap_compare", "[]"); renderCompare(); };
    $("sendWhatIfBtn").onclick = () => switchView("whatif");
    $("shareLinkBtn").onclick = () => {
      const p = getPayloadFromForm();
      const qs = new URLSearchParams({ mode: p.mode, fl_num: p.fl_num, date: p.date, origin: p.origin, dest: p.dest, dep: p.crs_dep_time, arr: p.crs_arr_time });
      if (p.dep_delay !== undefined) qs.set("dep_delay", p.dep_delay);
      navigator.clipboard.writeText(`${location.origin}/?${qs}`);
      flashCopyBtn($("shareLinkBtn"), "Link Copied");
      toast("Shareable link copied");
    };
    $("exportPredBtn").onclick = () => {
      if (!state.lastPred) return;
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([JSON.stringify(state.lastPred, null, 2)], { type: "application/json" }));
      a.download = `aeropulse_${state.lastPred.normalized.route}.json`; a.click();
    };
    $("favAddBtn").onclick = async () => {
      try {
        const p = getPayloadFromForm();
        const [, mo] = p.date.split("-").map(Number);
        await api("/api/favorites", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ origin: p.origin, dest: p.dest, fl_num: p.fl_num, crs_dep_time: p.crs_dep_time, crs_arr_time: p.crs_arr_time, month: mo || 7, day_of_week: 3 }) });
        toast(`Saved DL ${p.fl_num} ${p.origin}→${p.dest} to watchlist`);
      } catch (err) { toast(err.message, true); }
    };

    ["wiHour", "wiMonth", "wiDow", "wiDelay"].forEach((id) => ($(id).oninput = scheduleWhatIf));
    $("wiRefreshBtn").onclick = runWhatIf;
    $("addLegBtn").onclick = () => { state.legsCount = 3; renderLegInputs(); };
    $("removeLegBtn").onclick = () => { state.legsCount = 2; renderLegInputs(); };
    $("analyzeConnBtn").onclick = analyzeConnection;
    $("mapMetric").onchange = renderMap;
    $("mapResetBtn").onclick = () => { $("mapDetail").innerHTML = `<div class="muted">Click any airport node or route arc to inspect live KPIs and launch a prediction.</div>`; };
    $("exportRoutesBtn").onclick = () => { if (state.routesData) exportCsvFromArray(state.routesData.routes.map(({ origin_meta, dest_meta, best_hour, worst_hour, ...rest }) => rest), "aeropulse_routes.csv"); };

    ["anOrigin", "anDest", "anMonth", "anQuarter", "anDow", "anStatus"].forEach((id) => ($(id).onchange = loadAnalytics));
    $("anResetBtn").onclick = () => { ["anOrigin", "anDest", "anMonth", "anQuarter", "anDow", "anStatus"].forEach((id) => ($(id).value = "")); loadAnalytics(); };

    $("exSearchBtn").onclick = () => { state.exPage = 1; loadExplorer(); };
    [$("exQ"), $("exMinDelay")].forEach((inp) => inp.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); state.exPage = 1; loadExplorer(); } }));
    $("exPrev").onclick = () => { state.exPage--; loadExplorer(); };
    $("exNext").onclick = () => { state.exPage++; loadExplorer(); };
    $("exExportBtn").onclick = () => {
      const qs = new URLSearchParams({ q: $("exQ").value.trim(), origin: $("exOrigin").value, dest: $("exDest").value, month: $("exMonth").value, status: $("exStatus").value, min_delay: $("exMinDelay").value });
      location.href = `/api/flights/export?${qs}`;
    };
    document.querySelectorAll("#view-explorer th[data-sort]").forEach((th) =>
      th.addEventListener("click", () => {
        const col = th.dataset.sort;
        state.exOrder = state.exSort === col && state.exOrder === "asc" ? "desc" : "asc";
        state.exSort = col; loadExplorer();
      })
    );

    const dz = $("dropzone");
    dz.onclick = () => $("batchFile").click();
    dz.ondragover = (e) => { e.preventDefault(); dz.classList.add("drag"); };
    dz.ondragleave = () => dz.classList.remove("drag");
    dz.ondrop = (e) => { e.preventDefault(); dz.classList.remove("drag"); if (e.dataTransfer.files[0]) runBatchUpload(e.dataTransfer.files[0]); };
    $("batchFile").onchange = (e) => { if (e.target.files[0]) { runBatchUpload(e.target.files[0]); e.target.value = ""; } };
    $("batchSampleBtn").onclick = () => runBatchUpload(null, [
      { fl_num: 1399, month: 1, day_of_month: 1, day_of_week: 5, origin: "ATL", dest: "SEA", crs_dep_time: "18:40", crs_arr_time: "21:43", dep_delay: 0 },
      { fl_num: 345, month: 7, day_of_month: 20, day_of_week: 3, origin: "JFK", dest: "ATL", crs_dep_time: "14:00", crs_arr_time: "16:35", dep_delay: -10 },
      { fl_num: 485, month: 12, day_of_month: 22, day_of_week: 4, origin: "JFK", dest: "SEA", crs_dep_time: "16:30", crs_arr_time: "19:45", dep_delay: 48 },
      { fl_num: 1476, month: 11, day_of_month: 12, day_of_week: 2, origin: "DTW", dest: "MSP", crs_dep_time: "09:15", crs_arr_time: "10:25", dep_delay: -3 },
    ]);
    $("batchExportBtn").onclick = () => exportCsvFromArray(state.batchResults, "aeropulse_batch_scored.csv");

    document.querySelectorAll("#mlModeToggle .seg").forEach((b) => b.addEventListener("click", () => {
      state.mlMode = b.dataset.mlmode;
      document.querySelectorAll("#mlModeToggle .seg").forEach((x) => x.classList.toggle("active", x.dataset.mlmode === state.mlMode));
      renderMlMode();
    }));
    $("mlModelSelect").onchange = renderSelectedModel;

    $("histQ").oninput = () => { clearTimeout(state.histTimer); state.histTimer = setTimeout(loadHistory, 180); };
    $("histExportCsv").onclick = () => (location.href = "/api/history/export");
    $("histClearBtn").onclick = async () => {
      if (!confirm("Clear all saved prediction history?")) return;
      try { await api("/api/history", { method: "DELETE" }); toast("History cleared"); loadHistory(); }
      catch (err) { toast(err.message, true); }
    };

    document.querySelectorAll("[data-jump]").forEach((b) => b.addEventListener("click", () => {
      switchView(b.dataset.jump);
      if (b.dataset.jump === "predict" && !state.lastPred) runPredict(null, true);
    }));
    $("ovCheckBtn").onclick = runQuickOverviewCheck;
    $("copyResumeBtn").onclick = () => {
      const text = [
        "AeroPulse — Flight Delay Intelligence Platform (Python, Flask, scikit-learn, SQLite, SVG/JS, Docker, Render)",
        "• Built zero-leakage dual-mode sklearn Pipelines (Pre- & Post-Departure), reaching 94.4% Post-Departure accuracy (0.918 ROC-AUC, 0.804 PR-AUC) and 9.6-min delay MAE across 6 compared ML models.",
        "• Engineered a calibrated cancellation/diversion classifier (0.843 ROC-AUC), baseline-ablation explainability, and 5,000-draw Monte Carlo missed-connection simulator.",
        "• Shipped a 12-view web platform, 20-route Flask REST API with OpenAPI 3.0 spec, SQLite feedback loop, batch CSV scorer, pytest suite, Dockerfile, and GitHub Actions CI.",
      ].join("\n");
      navigator.clipboard.writeText(text);
      flashCopyBtn($("copyResumeBtn"));
      toast("Summary copied to clipboard");
    };

    updateRoutePlaceholders();
    updateThreshDisplay();
    renderBpArc($("bpArcWrap"));
    renderHubClocks();
    setInterval(renderHubClocks, 30000);
    await loadOverview();
    if (loadQueryShare()) {
      switchView("predict");
      runPredict(null, true);
    }
  }

  document.addEventListener("DOMContentLoaded", init);
})();

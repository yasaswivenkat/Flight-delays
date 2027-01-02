window.AeroCharts = (() => {
  const NS = "http://www.w3.org/2000/svg";
  const tipEl = () => document.getElementById("chartTooltip");

  const el = (tag, attrs = {}, parent = null) => {
    const n = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    if (parent) parent.appendChild(n);
    return n;
  };

  const showTip = (e, html) => {
    const t = tipEl();
    if (!t) return;
    t.innerHTML = html;
    t.classList.remove("hidden");
    const x = Math.min(window.innerWidth - 260, e.clientX + 14);
    const y = Math.max(10, e.clientY - 12);
    t.style.left = `${x}px`;
    t.style.top = `${y}px`;
  };
  const hideTip = () => {
    const t = tipEl();
    if (t) t.classList.add("hidden");
  };

  const bindTip = (node, html) => {
    node.style.cursor = "pointer";
    node.addEventListener("mousemove", (e) => showTip(e, html));
    node.addEventListener("mouseleave", hideTip);
  };

  const colorForRisk = (pct) => {
    if (pct < 20) return "#0f766e";
    if (pct < 45) return "#b45309";
    if (pct < 70) return "#c2410c";
    return "#b91c1c";
  };

  const cssVar = (name, fallback) =>
    getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

  function renderGauge(container, pct, label = "Delay Risk") {
    if (container._raf) cancelAnimationFrame(container._raf);
    container.innerHTML = "";
    const p = Math.max(0, Math.min(100, Number(pct) || 0));
    const r = 68, cx = 92, cy = 92, circ = 2 * Math.PI * r;
    const arc = circ * 0.75;
    const offset = arc * (1 - p / 100);
    const stroke = colorForRisk(p);
    const reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const svg = el("svg", { viewBox: "0 0 184 166" }, container);
    el("circle", {
      cx, cy, r, fill: "none", stroke: cssVar("--border", "#e1e5eb"), "stroke-width": 12,
      "stroke-linecap": "round", "stroke-dasharray": `${arc} ${circ}`,
      transform: `rotate(135 ${cx} ${cy})`,
    }, svg);
    const prog = el("circle", {
      cx, cy, r, fill: "none", stroke, "stroke-width": 12,
      "stroke-linecap": "round", "stroke-dasharray": `${arc} ${circ}`,
      "stroke-dashoffset": reduced ? offset : arc,
      transform: `rotate(135 ${cx} ${cy})`,
      style: "transition: stroke-dashoffset 680ms cubic-bezier(0.22, 1, 0.36, 1), stroke 250ms ease;",
    }, svg);
    const txt = el("text", { x: cx, y: cy - 2, "text-anchor": "middle", fill: cssVar("--text-strong", "#0f172a"), "font-size": "28", "font-weight": "700" }, svg);
    txt.textContent = reduced ? `${p.toFixed(1)}%` : "0.0%";
    const sub = el("text", { x: cx, y: cy + 19, "text-anchor": "middle", fill: cssVar("--muted", "#5b6676"), "font-size": "10", "font-weight": "600" }, svg);
    sub.textContent = label.toUpperCase();
    if (!reduced) {
      requestAnimationFrame(() => prog.setAttribute("stroke-dashoffset", offset));
      const t0 = performance.now(), dur = 640;
      const tick = (now) => {
        const k = Math.min(1, (now - t0) / dur);
        const eased = 1 - Math.pow(1 - k, 3);
        txt.textContent = `${(p * eased).toFixed(1)}%`;
        if (k < 1) container._raf = requestAnimationFrame(tick);
      };
      container._raf = requestAnimationFrame(tick);
    }
  }

  function renderImpactChart(container, impacts) {
    container.innerHTML = "";
    if (!impacts || !impacts.length) {
      container.innerHTML = `<div class="muted small center" style="padding:40px 0">No impact data</div>`;
      return;
    }
    const items = impacts.slice(0, 7);
    const maxAbs = Math.max(2, ...items.map((d) => Math.abs(d.delta)));
    const w = 480, h = items.length * 32 + 18, mid = 278, barMax = 155;
    const svg = el("svg", { viewBox: `0 0 ${w} ${h}` }, container);
    el("line", { x1: mid, y1: 6, x2: mid, y2: h - 10, stroke: cssVar("--border-strong", "#c5cdd8"), "stroke-dasharray": "3 3" }, svg);
    items.forEach((d, i) => {
      const y = i * 32 + 12;
      const bw = Math.max(2, (Math.abs(d.delta) / maxAbs) * barMax);
      const pos = d.delta >= 0;
      const lbl = el("text", { x: 118, y: y + 14, "text-anchor": "end", fill: cssVar("--text", "#1f2937"), "font-size": "11" }, svg);
      lbl.textContent = d.label;
      const rect = el("rect", {
        x: pos ? mid : mid - bw, y: y + 2, width: bw, height: 18, rx: 3,
        fill: pos ? "#c2410c" : "#0f766e", opacity: 0.9,
        class: `impact-bar ${pos ? "pos" : "neg"}`, style: `animation-delay:${i * 38}ms`,
      }, svg);
      const val = el("text", {
        x: pos ? mid + bw + 6 : mid - bw - 6, y: y + 14,
        "text-anchor": pos ? "start" : "end",
        fill: pos ? cssVar("--elev-tx", "#9a3412") : cssVar("--low-tx", "#065f46"), "font-size": "10.5", "font-weight": "600",
      }, svg);
      val.textContent = `${pos ? "+" : ""}${d.delta.toFixed(1)}pp`;
      bindTip(rect, `<strong>${d.label}</strong><br/>Impact: ${pos ? "+" : ""}${d.delta.toFixed(2)} pp<br/>Baseline prob: ${d.baseline_prob.toFixed(1)}%`);
    });
  }

  function renderLineChart(container, data, xKey, yKey, opts = {}) {
    container.innerHTML = "";
    if (!data || !data.length) return;
    const w = 520, h = opts.height || 230, pad = { t: 18, r: 18, b: 32, l: 42 };
    const iw = w - pad.l - pad.r, ih = h - pad.t - pad.b;
    const ys = data.map((d) => Number(d[yKey]));
    const yMin = opts.yMin !== undefined ? opts.yMin : Math.min(0, ...ys);
    const yMax = opts.yMax !== undefined ? opts.yMax : Math.max(10, ...ys) * 1.12;
    const xAt = (i) => pad.l + (data.length === 1 ? iw / 2 : (i / (data.length - 1)) * iw);
    const yAt = (v) => pad.t + ih - ((v - yMin) / Math.max(1e-6, yMax - yMin)) * ih;
    const svg = el("svg", { viewBox: `0 0 ${w} ${h}` }, container);

    for (let g = 0; g <= 4; g++) {
      const v = yMin + (g / 4) * (yMax - yMin);
      const yy = yAt(v);
      el("line", { x1: pad.l, y1: yy, x2: w - pad.r, y2: yy, stroke: cssVar("--border", "#e1e5eb") }, svg);
      const t = el("text", { x: pad.l - 6, y: yy + 3, "text-anchor": "end", fill: cssVar("--muted", "#5b6676"), "font-size": "10" }, svg);
      t.textContent = `${v.toFixed(0)}${opts.suffix || ""}`;
    }

    const pts = data.map((d, i) => `${xAt(i)},${yAt(Number(d[yKey]))}`).join(" ");
    const area = `M${xAt(0)},${yAt(yMin)} L${pts.split(" ").join(" L")} L${xAt(data.length - 1)},${yAt(yMin)} Z`;
    const color = opts.color || cssVar("--primary", "#0f4c81");
    el("path", { d: area, fill: color, opacity: 0.11, class: "chart-area" }, svg);
    el("polyline", { points: pts, fill: "none", stroke: color, "stroke-width": 2.3, "stroke-linejoin": "round", pathLength: "1", class: "chart-draw" }, svg);

    const step = Math.max(1, Math.ceil(data.length / 8));
    data.forEach((d, i) => {
      const cx = xAt(i), cy = yAt(Number(d[yKey]));
      const hi = opts.activeIndex === i;
      const dot = el("circle", { cx, cy, r: hi ? 5.5 : 3.2, fill: hi ? "#d97706" : color, stroke: cssVar("--surface", "#fff"), "stroke-width": 1.4, class: "chart-dot" }, svg);
      bindTip(dot, opts.tip ? opts.tip(d) : `<strong>${d[xKey]}</strong><br/>${Number(d[yKey]).toFixed(1)}${opts.suffix || ""}`);
      if (i % step === 0 || i === data.length - 1) {
        const lbl = el("text", { x: cx, y: h - 10, "text-anchor": "middle", fill: cssVar("--muted", "#5b6676"), "font-size": "10" }, svg);
        lbl.textContent = d[xKey];
      }
    });
  }

  function renderComboChart(container, data) {
    container.innerHTML = "";
    if (!data || !data.length) return;
    const months = ["", "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    const w = 520, h = 250, pad = { t: 18, r: 40, b: 30, l: 38 };
    const iw = w - pad.l - pad.r, ih = h - pad.t - pad.b;
    const maxVol = Math.max(10, ...data.map((d) => d.total)) * 1.15;
    const maxRate = Math.max(10, ...data.map((d) => d.delay_rate || 0)) * 1.2;
    const bw = (iw / data.length) * 0.62;
    const svg = el("svg", { viewBox: `0 0 ${w} ${h}` }, container);

    for (let g = 0; g <= 4; g++) {
      const yy = pad.t + ih - (g / 4) * ih;
      el("line", { x1: pad.l, y1: yy, x2: w - pad.r, y2: yy, stroke: cssVar("--border", "#e1e5eb") }, svg);
      const t = el("text", { x: w - pad.r + 5, y: yy + 3, fill: cssVar("--mod-tx", "#b45309"), "font-size": "9.5" }, svg);
      t.textContent = `${((g / 4) * maxRate).toFixed(0)}%`;
      const tl = el("text", { x: pad.l - 5, y: yy + 3, "text-anchor": "end", fill: cssVar("--muted", "#5b6676"), "font-size": "9.5" }, svg);
      tl.textContent = `${Math.round((g / 4) * maxVol)}`;
    }

    const pts = [];
    data.forEach((d, i) => {
      const cx = pad.l + (i + 0.5) * (iw / data.length);
      const bh = (d.total / maxVol) * ih;
      const rect = el("rect", { x: cx - bw / 2, y: pad.t + ih - bh, width: bw, height: bh, rx: 3, fill: cssVar("--primary", "#0f4c81"), opacity: 0.28, class: "chart-bar", style: `animation-delay:${i * 22}ms` }, svg);
      bindTip(rect, `<strong>${months[d.month]}</strong><br/>Flights: ${d.total}<br/>Delay Rate: ${d.delay_rate || 0}%<br/>Cancelled: ${d.cancelled || 0}`);
      const ry = pad.t + ih - ((d.delay_rate || 0) / maxRate) * ih;
      pts.push([cx, ry, d]);
      const lbl = el("text", { x: cx, y: h - 10, "text-anchor": "middle", fill: cssVar("--muted", "#5b6676"), "font-size": "10" }, svg);
      lbl.textContent = months[d.month];
    });
    el("polyline", { points: pts.map((p) => `${p[0]},${p[1]}`).join(" "), fill: "none", stroke: "#d97706", "stroke-width": 2.3, pathLength: "1", class: "chart-draw" }, svg);
    pts.forEach(([x, y, d]) => {
      const c = el("circle", { cx: x, cy: y, r: 3.6, fill: "#d97706", stroke: cssVar("--surface", "#fff"), "stroke-width": 1.2, class: "chart-dot" }, svg);
      bindTip(c, `<strong>${months[d.month]}</strong><br/>Delay Rate: ${d.delay_rate || 0}%<br/>Avg Arr Δ: ${d.avg_arr_delay ?? "—"}m`);
    });
  }

  function renderBarChart(container, data, xKey, yKey, opts = {}) {
    container.innerHTML = "";
    if (!data || !data.length) return;
    const w = 520, h = opts.height || 235, pad = { t: 16, r: 16, b: 36, l: 42 };
    const iw = w - pad.l - pad.r, ih = h - pad.t - pad.b;
    const maxV = Math.max(1, ...data.map((d) => Number(d[yKey]) || 0)) * 1.15;
    const bw = (iw / data.length) * 0.68;
    const svg = el("svg", { viewBox: `0 0 ${w} ${h}` }, container);

    for (let g = 0; g <= 4; g++) {
      const yy = pad.t + ih - (g / 4) * ih;
      el("line", { x1: pad.l, y1: yy, x2: w - pad.r, y2: yy, stroke: cssVar("--border", "#e1e5eb") }, svg);
      const t = el("text", { x: pad.l - 6, y: yy + 3, "text-anchor": "end", fill: cssVar("--muted", "#5b6676"), "font-size": "9.5" }, svg);
      t.textContent = `${Math.round((g / 4) * maxV)}${opts.suffix || ""}`;
    }

    data.forEach((d, i) => {
      const cx = pad.l + (i + 0.5) * (iw / data.length);
      const v = Number(d[yKey]) || 0;
      const bh = Math.max(2, (v / maxV) * ih);
      const fill = opts.colorFn ? opts.colorFn(d, i) : (opts.color || cssVar("--primary", "#0f4c81"));
      const rect = el("rect", { x: cx - bw / 2, y: pad.t + ih - bh, width: bw, height: bh, rx: 4, fill, class: "chart-bar", style: `animation-delay:${i * 22}ms` }, svg);
      bindTip(rect, opts.tip ? opts.tip(d) : `<strong>${d[xKey]}</strong><br/>${v}${opts.suffix || ""}`);
      const lbl = el("text", { x: cx, y: h - 12, "text-anchor": "middle", fill: cssVar("--muted", "#5b6676"), "font-size": "9.5" }, svg);
      lbl.textContent = d[xKey];
    });
  }

  function renderGroupedAirports(container, origins, dests) {
    container.innerHTML = "";
    const codes = ["ATL", "DTW", "JFK", "MSP", "SEA"];
    const om = Object.fromEntries((origins || []).map((d) => [d.code, d]));
    const dm = Object.fromEntries((dests || []).map((d) => [d.code, d]));
    const maxV = Math.max(10, ...codes.flatMap((c) => [om[c]?.delay_rate || 0, dm[c]?.delay_rate || 0])) * 1.2;
    const w = 520, h = 230, pad = { t: 24, r: 16, b: 30, l: 38 };
    const iw = w - pad.l - pad.r, ih = h - pad.t - pad.b;
    const svg = el("svg", { viewBox: `0 0 ${w} ${h}` }, container);
    const prim = cssVar("--primary", "#0f4c81");
    const l1 = el("text", { x: pad.l, y: 12, fill: prim, "font-size": "10", "font-weight": "600" }, svg); l1.textContent = "Origin";
    const l2 = el("text", { x: pad.l + 46, y: 12, fill: cssVar("--muted", "#64748b"), "font-size": "10", "font-weight": "600" }, svg); l2.textContent = "Destination";

    codes.forEach((c, i) => {
      const gx = pad.l + (i + 0.5) * (iw / codes.length);
      const ov = om[c]?.delay_rate || 0, dv = dm[c]?.delay_rate || 0;
      const oh = (ov / maxV) * ih, dh = (dv / maxV) * ih;
      const r1 = el("rect", { x: gx - 20, y: pad.t + ih - oh, width: 18, height: oh, rx: 3, fill: prim, class: "chart-bar", style: `animation-delay:${i * 35}ms` }, svg);
      const r2 = el("rect", { x: gx + 2, y: pad.t + ih - dh, width: 18, height: dh, rx: 3, fill: "#64748b", class: "chart-bar", style: `animation-delay:${i * 35 + 25}ms` }, svg);
      bindTip(r1, `<strong>${c} Origin</strong><br/>Delay: ${ov}%<br/>Flights: ${om[c]?.total || 0}`);
      bindTip(r2, `<strong>${c} Dest</strong><br/>Delay: ${dv}%<br/>Flights: ${dm[c]?.total || 0}`);
      const t = el("text", { x: gx, y: h - 10, "text-anchor": "middle", fill: cssVar("--text", "#1f2937"), "font-size": "11", "font-weight": "600" }, svg);
      t.textContent = c;
    });
  }

  function renderHeatmap(container, cells) {
    container.innerHTML = "";
    const dows = ["", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
    const map = new Map(cells.map((c) => [`${c.day_of_week}-${c.dep_hour}`, c]));
    const hours = Array.from({ length: 24 }, (_, i) => i);
    const maxR = Math.max(15, ...cells.map((c) => c.delay_rate || 0));
    const cw = 32, ch = 26, ox = 42, oy = 24;
    const svg = el("svg", { viewBox: `0 0 ${ox + hours.length * cw + 10} ${oy + 7 * ch + 10}` }, container);

    hours.forEach((hr) => {
      const t = el("text", { x: ox + hr * cw + cw / 2, y: 15, "text-anchor": "middle", fill: cssVar("--muted", "#5b6676"), "font-size": "9" }, svg);
      t.textContent = `${String(hr).padStart(2, "0")}`;
    });
    for (let d = 1; d <= 7; d++) {
      const lbl = el("text", { x: ox - 6, y: oy + (d - 1) * ch + 17, "text-anchor": "end", fill: cssVar("--text", "#1f2937"), "font-size": "10", "font-weight": "600" }, svg);
      lbl.textContent = dows[d];
      hours.forEach((hr) => {
        const c = map.get(`${d}-${hr}`);
        const rate = c?.delay_rate;
        const alpha = rate !== undefined && rate !== null ? 0.14 + (rate / maxR) * 0.82 : 0.05;
        const fill = rate !== undefined && rate !== null ? (rate > 25 ? `rgba(185,28,28,${alpha})` : rate > 14 ? `rgba(180,83,9,${alpha})` : `rgba(15,118,110,${alpha})`) : "rgba(148,163,184,0.10)";
        const rect = el("rect", { x: ox + hr * cw + 1, y: oy + (d - 1) * ch + 1, width: cw - 2, height: ch - 2, rx: 4, fill, class: "heat-cell", style: `animation-delay:${(d * 20 + hr * 8)}ms` }, svg);
        if (c) bindTip(rect, `<strong>${dows[d]} ${String(hr).padStart(2, "0")}:00</strong><br/>Delay Rate: ${rate ?? 0}%<br/>Flights: ${c.total}`);
      });
    }
  }

  function renderCorrMatrix(container, corr) {
    container.innerHTML = "";
    if (!corr || !corr.labels) return;
    const { labels, matrix } = corr;
    const n = labels.length, sz = 44, ox = 98, oy = 76;
    const svg = el("svg", { viewBox: `0 0 ${ox + n * sz + 12} ${oy + n * sz + 10}` }, container);
    labels.forEach((lbl, i) => {
      const yt = el("text", { x: ox - 6, y: oy + i * sz + 26, "text-anchor": "end", fill: cssVar("--muted", "#5b6676"), "font-size": "9.5" }, svg);
      yt.textContent = lbl;
      const xt = el("text", { x: ox + i * sz + 22, y: oy - 8, "text-anchor": "start", transform: `rotate(-38 ${ox + i * sz + 22} ${oy - 8})`, fill: cssVar("--muted", "#5b6676"), "font-size": "9.5" }, svg);
      xt.textContent = lbl;
      matrix[i].forEach((v, j) => {
        const fill = v >= 0 ? `rgba(15,76,129,${0.08 + Math.abs(v) * 0.80})` : `rgba(155,44,44,${0.08 + Math.abs(v) * 0.80})`;
        const r = el("rect", { x: ox + j * sz + 1, y: oy + i * sz + 1, width: sz - 2, height: sz - 2, rx: 3, fill, class: "heat-cell" }, svg);
        const t = el("text", { x: ox + j * sz + sz / 2, y: oy + i * sz + 25, "text-anchor": "middle", fill: Math.abs(v) > 0.45 ? "#ffffff" : cssVar("--text", "#1f2937"), "font-size": "9", "font-weight": "600", style: "pointer-events:none" }, svg);
        t.textContent = v.toFixed(2);
        bindTip(r, `<strong>${lbl} × ${labels[j]}</strong><br/>Pearson r = ${v.toFixed(3)}`);
      });
    });
  }

  function renderMultiCurve(container, series, opts = {}) {
    container.innerHTML = "";
    const w = 520, h = 260, pad = { t: 22, r: 16, b: 34, l: 42 };
    const iw = w - pad.l - pad.r, ih = h - pad.t - pad.b;
    const svg = el("svg", { viewBox: `0 0 ${w} ${h}` }, container);
    const xAt = (x) => pad.l + x * iw;
    const yAt = (y) => pad.t + ih - y * ih;

    for (let g = 0; g <= 4; g++) {
      const f = g / 4;
      el("line", { x1: pad.l, y1: yAt(f), x2: w - pad.r, y2: yAt(f), stroke: cssVar("--border", "#e1e5eb") }, svg);
      const t = el("text", { x: pad.l - 6, y: yAt(f) + 3, "text-anchor": "end", fill: cssVar("--muted", "#5b6676"), "font-size": "9.5" }, svg);
      t.textContent = f.toFixed(2);
      const xt = el("text", { x: xAt(f), y: h - 10, "text-anchor": "middle", fill: cssVar("--muted", "#5b6676"), "font-size": "9.5" }, svg);
      xt.textContent = f.toFixed(2);
    }
    if (opts.diagonal) {
      el("line", { x1: xAt(0), y1: yAt(0), x2: xAt(1), y2: yAt(1), stroke: cssVar("--border-strong", "#c5cdd8"), "stroke-dasharray": "4 4" }, svg);
    }
    series.forEach((s, idx) => {
      const pts = s.points.map((p) => `${xAt(p.x)},${yAt(p.y)}`).join(" ");
      el("polyline", { points: pts, fill: "none", stroke: s.color, "stroke-width": 2.3, pathLength: "1", class: "chart-draw", style: `animation-delay:${idx * 70}ms` }, svg);
      const step = Math.max(1, Math.floor(s.points.length / 8));
      s.points.forEach((p, pi) => {
        if (pi % step === 0 || pi === s.points.length - 1) {
          const hit = el("circle", { cx: xAt(p.x), cy: yAt(p.y), r: 4, fill: s.color, opacity: 0.01 }, svg);
          bindTip(hit, `<strong>${s.label}</strong><br/>x: ${p.x.toFixed(3)} · y: ${p.y.toFixed(3)}`);
        }
      });
      const lx = pad.l + idx * 78;
      el("rect", { x: lx, y: 6, width: 10, height: 10, rx: 2, fill: s.color }, svg);
      const lt = el("text", { x: lx + 13, y: 15, fill: cssVar("--text", "#1f2937"), "font-size": "9.5", "font-weight": "600" }, svg);
      lt.textContent = s.label;
    });
    const ax = el("text", { x: pad.l + iw / 2, y: h - 1, "text-anchor": "middle", fill: cssVar("--muted", "#5b6676"), "font-size": "9.5" }, svg);
    ax.textContent = opts.xLabel || "";
  }

  function renderHubMap(container, airports, routes, metric, onSelectAirport, onSelectRoute) {
    container.innerHTML = "";
    const w = 760, h = 390;
    const proj = (lat, lon) => ({
      x: ((lon + 126) / 57) * (w - 90) + 45,
      y: ((50 - lat) / 21) * (h - 70) + 35,
    });
    const svg = el("svg", { viewBox: `0 0 ${w} ${h}` }, container);

    for (let x = 60; x < w; x += 70) el("line", { x1: x, y1: 18, x2: x, y2: h - 18, stroke: cssVar("--border", "#cbd5e1"), opacity: 0.45 }, svg);
    for (let y = 40; y < h; y += 60) el("line", { x1: 20, y1: y, x2: w - 20, y2: y, stroke: cssVar("--border", "#cbd5e1"), opacity: 0.45 }, svg);

    const usaOutline = "M 92,58 L 280,55 L 470,62 L 605,74 L 668,125 L 705,155 L 672,190 L 635,245 L 598,322 L 560,305 L 515,310 L 460,348 L 350,315 L 250,312 L 145,275 L 86,185 Z";
    el("path", { d: usaOutline, fill: cssVar("--map-land", "#ffffff"), stroke: cssVar("--map-stroke", "#cbd5e1"), "stroke-width": 1.4 }, svg);

    const maxMetric = Math.max(1, ...routes.map((r) => Number(r[metric]) || 0));
    const apMap = Object.fromEntries(airports.map((a) => [a.code, a]));
    const reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const topFlights = new Set([...routes].sort((x, y) => y.flights - x.flights).slice(0, 4).map((r) => `${r.origin}-${r.dest}`));

    routes.forEach((r, ri) => {
      const a = proj(apMap[r.origin].lat, apMap[r.origin].lon);
      const b = proj(apMap[r.dest].lat, apMap[r.dest].lon);
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1;
      const curve = 28;
      const cx = mx - (dy / len) * curve;
      const cy = my + (dx / len) * curve;
      const dStr = `M${a.x},${a.y} Q${cx},${cy} ${b.x},${b.y}`;
      const ratio = (Number(r[metric]) || 0) / maxMetric;
      const color = metric === "flights" ? `rgba(15,76,129,${0.25 + ratio * 0.65})` : colorForRisk(ratio * 80);
      const path = el("path", {
        d: dStr,
        fill: "none", stroke: color, "stroke-width": 1.4 + ratio * 3.4, opacity: 0.74, class: "route-arc",
      }, svg);
      el("path", {
        d: dStr,
        fill: "none", stroke: "#ffffff", "stroke-width": 1.1, opacity: 0.42,
        "stroke-dasharray": "4 16", class: "route-arc-flow", style: "pointer-events:none",
      }, svg);
      if (!reduced && topFlights.has(`${r.origin}-${r.dest}`)) {
        const plane = el("circle", { r: 2.8, fill: "#d97706", stroke: "#ffffff", "stroke-width": 0.9, style: "pointer-events:none" }, svg);
        const am = el("animateMotion", { dur: `${(7 + (ri % 4) * 1.4).toFixed(1)}s`, repeatCount: "indefinite", path: dStr, begin: `${(ri * 0.6).toFixed(1)}s` }, plane);
        am.textContent = "";
      }
      path.addEventListener("click", () => onSelectRoute(r));
      bindTip(path, `<strong>${r.origin} → ${r.dest}</strong><br/>Flights: ${r.flights}<br/>Delay Rate: ${r.delay_rate}%<br/>Cancel Rate: ${r.cancel_rate}%<br/>Avg Arr Δ: ${r.avg_arr_delay}m`);
    });

    airports.forEach((ap, idx) => {
      const p = proj(ap.lat, ap.lon);
      const g = el("g", {}, svg);
      el("circle", {
        cx: p.x, cy: p.y, r: 18, fill: "none", stroke: cssVar("--primary", "#0f4c81"),
        "stroke-width": 1.8, class: "hub-pulse", style: `animation-delay:${(idx * 0.55).toFixed(2)}s`,
      }, g);
      el("circle", { cx: p.x, cy: p.y, r: 20, fill: cssVar("--primary", "#0f4c81"), opacity: 0.12 }, g);
      const c = el("circle", { cx: p.x, cy: p.y, r: 12, fill: cssVar("--primary", "#0f4c81"), stroke: cssVar("--surface", "#fff"), "stroke-width": 2 }, g);
      const lbl = el("text", { x: p.x, y: p.y + 3.5, "text-anchor": "middle", fill: "#ffffff", "font-size": "8.5", "font-weight": "700" }, g);
      lbl.textContent = ap.code;
      const city = el("text", { x: p.x, y: p.y + 28, "text-anchor": "middle", fill: cssVar("--text", "#1f2937"), "font-size": "10", "font-weight": "600" }, g);
      city.textContent = `${ap.dep_delay_rate}%`;
      g.addEventListener("click", () => onSelectAirport(ap));
      bindTip(c, `<strong>${ap.code} · ${ap.city}</strong><br/>Departures: ${ap.departures}<br/>Dep Delay: ${ap.dep_delay_rate}%<br/>Cancel: ${ap.cancel_rate}%`);
    });
  }

  return { renderGauge, renderImpactChart, renderLineChart, renderComboChart, renderBarChart, renderGroupedAirports, renderHeatmap, renderCorrMatrix, renderMultiCurve, renderHubMap, colorForRisk };
})();

/* EpiPDF — atlas + ledger + reconstruction rendering.
   No frameworks: hand-projected GeoJSON map, hand-built SVG charts. */

(function () {
  "use strict";

  var fmt = new Intl.NumberFormat("en-US");

  function el(id) { return document.getElementById(id); }
  function setText(id, v) { var n = el(id); if (n) n.textContent = v; }

  function svgEl(tag, attrs) {
    var n = document.createElementNS("http://www.w3.org/2000/svg", tag);
    if (attrs) Object.keys(attrs).forEach(function (k) { n.setAttribute(k, attrs[k]); });
    return n;
  }

  /* ---------- data ---------- */

  function loadJSON(url) {
    return fetch(url).then(function (r) {
      if (!r.ok) throw new Error(url + " " + r.status);
      return r.json();
    });
  }

  Promise.all([
    loadJSON("data/outbreaks.json"),
    loadJSON("data/africa.geojson"),
    loadJSON("research-content.json").catch(function () { return null; })
  ]).then(function (res) {
    var data = res[0], geo = res[1], research = res[2];
    renderMasthead(data);
    renderLedeStats(data);
    renderLedger(data);
    renderGhana(data);
    renderAtlas(data, geo);
    renderWire(data);
    renderMethod(research);
    renderSources(research);
  }).catch(function (err) {
    console.error(err); el("atlas").insertAdjacentHTML("afterbegin", '<p role="alert">Could not load the dashboard. <a href="">Retry</a></p>');
  });

  /* ---------- masthead + lede ---------- */

  function latestWeek(data) {
    var w = "";
    data.countries.forEach(function (c) {
      c.diseases.forEach(function (d) {
        d.weeks.forEach(function (wk) { if (wk.week > w) w = wk.week; });
      });
    });
    return w;
  }

  function renderMasthead(data) {
    var lw = latestWeek(data); // "2026-W41"
    var parts = lw.split("-W");
    setText("dateline", "Reconstructed through week " + (parts[1] || "") + ", " + (parts[0] || ""));
  }

  function renderLedeStats(data) {
    var series = 0;
    data.countries.forEach(function (c) { series += c.diseases.length; });
    setText("stat-bulletins", fmt.format(data.meta.bulletins_processed));
    setText("stat-countries", fmt.format(data.countries.length));
    setText("stat-series", fmt.format(series));
    setText("stat-cells", fmt.format(data.meta.audit.cells_total));
  }

  /* ---------- 02 ledger ---------- */

  function renderLedger(data) {
    var a = data.meta.audit || {};
    var L = data.meta.ledger || {};
    var passRate = a.pass_rate != null ? a.pass_rate : null;

    setText("passrate", passRate != null ? passRate.toFixed(1) + "%" : "—");
    setText("passrate-cells", fmt.format(L.arith_pass + L.arith_fail));

    var arithPass = L.arith_pass, arithFail = L.arith_fail;
    setText("ledger-arith",
      arithPass != null
        ? fmt.format(arithPass) + " rows pass · " + fmt.format(arithFail) + " fail"
        : (passRate != null ? passRate.toFixed(1) + "% of rows" : "—"));

    setText("ledger-longitudinal",
      L.longitudinal_consistent != null
        ? fmt.format(L.longitudinal_consistent) + " consistent transitions"
        : "—");

    setText("ledger-revisions",
      L.revisions != null
        ? fmt.format(L.revisions) + " revisions · " + fmt.format(L.suspect || 0) + " suspect"
        : "—");

    setText("ledger-agreement",
      a.agreement_pct != null ? a.agreement_pct.toFixed(1) + "%" : "—");

    var gt = a.groundtruth_check;
    setText("ledger-groundtruth",
      gt ? gt.passed + " of " + gt.checks + " pass" : "—");

    setText("ledger-live",
      L.live_note || "No live result in this dataset");

    setText("ledger-excluded",
      L.rows_excluded != null ? fmt.format(L.rows_excluded) + " rows" : "—");

    var sc = el("silence-count");
    if (sc && L.silences != null) {
      sc.innerHTML = fmt.format(L.silences) + "<small>country-event pairs that stopped appearing while active</small>";
    }
  }

  /* ---------- 03 ghana chart (annotated, hand-built svg) ---------- */

  function ghanaSeries(data) {
    var gha = null;
    data.countries.forEach(function (c) { if (c.iso3 === "GHA") gha = c; });
    if (!gha) return null;
    var chol = null;
    gha.diseases.forEach(function (d) { if (d.disease === "cholera") chol = d; });
    return chol ? chol.weeks : null;
  }

  function niceCeil(v) {
    // round up to a clean axis maximum (1/2/2.5/5 x 10^n)
    if (v <= 0) return 1;
    var exp = Math.floor(Math.log10(v));
    var base = Math.pow(10, exp);
    var f = v / base;
    var nf = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10;
    return nf * base;
  }

  function renderGhana(data) {
    var weeks = ghanaSeries(data);
    if (!weeks) return;

    var peak = 0, peakDeaths = 0;
    weeks.forEach(function (w) {
      peak = Math.max(peak, w.cases_cum || 0);
      peakDeaths = Math.max(peakDeaths, w.deaths_cum || 0);
    });
    setText("ghana-peak-cases", fmt.format(peak));
    setText("ghana-peak-deaths", fmt.format(peakDeaths));
    setText("ghana-weeks-n", weeks.length);

    var W = 720, H = 430;
    var m = { t: 34, r: 20, b: 46, l: 56 };
    var iw = W - m.l - m.r, ih = H - m.t - m.b;

    var svg = svgEl("svg", { viewBox: "0 0 " + W + " " + H, width: "100%", role: "presentation" });

    var maxY = niceCeil(peak * 1.04);
    function x(i) { return m.l + (i / (weeks.length - 1)) * iw; }
    function y(v) { return m.t + ih - (v / maxY) * ih; }

    // gridlines + y axis — 4 even divisions of the rounded max
    var axis = svgEl("g", { class: "chart-axis" });
    var ticks = 4;
    for (var t = 0; t <= ticks; t++) {
      var v = (maxY / ticks) * t;
      var yy = y(v);
      axis.appendChild(svgEl("line", {
        x1: m.l, x2: W - m.r, y1: yy, y2: yy,
        stroke: t === 0 ? "#1a1610" : "#d8d1c0", "stroke-width": t === 0 ? 1.2 : 0.7
      }));
      var lab = svgEl("text", { x: m.l - 8, y: yy + 3.5, "text-anchor": "end" });
      lab.textContent = t === 0 ? "0" : fmt.format(v);
      axis.appendChild(lab);
    }
    svg.appendChild(axis);

    // x axis labels: first, middle, last
    function weekLabel(wk) { return wk.replace("-W", " w"); }
    [0, Math.floor(weeks.length / 2), weeks.length - 1].forEach(function (i) {
      var anchor = i === 0 ? "start" : i === weeks.length - 1 ? "end" : "middle";
      var tl = svgEl("text", { x: x(i), y: H - m.b + 24, "text-anchor": anchor });
      tl.setAttribute("font-family", "IBM Plex Mono");
      tl.setAttribute("font-size", "10.5");
      tl.setAttribute("fill", "#8a8172");
      tl.textContent = weekLabel(weeks[i].week);
      svg.appendChild(tl);
    });

    // find key moments first (needed for silence shading layering)
    var firstIdx = 0;
    var jumpIdx = -1, maxJump = 0;
    for (var j = 1; j < weeks.length; j++) {
      var jump = (weeks[j].cases_cum || 0) - (weeks[j - 1].cases_cum || 0);
      if (jump > maxJump) { maxJump = jump; jumpIdx = j; }
    }
    var peakIdx = weeks.length - 1;
    for (var k = 0; k < weeks.length; k++) {
      if ((weeks[k].cases_cum || 0) >= peak) { peakIdx = k; break; }
    }

    // silence shading: longest flat stretch before the explosion
    var flatStart = -1, flatEnd = -1, bestLen = 0;
    var runStart = 0;
    var scanEnd = jumpIdx > 0 ? jumpIdx : weeks.length;
    for (var f = 1; f < scanEnd; f++) {
      if ((weeks[f].cases_cum || 0) === (weeks[f - 1].cases_cum || 0)) {
        if (f - runStart > bestLen) { bestLen = f - runStart; flatStart = runStart; flatEnd = f; }
      } else {
        runStart = f;
      }
    }
    if (flatStart >= 0 && bestLen >= 3) {
      var sx = x(flatStart), ex = x(flatEnd);
      svg.appendChild(svgEl("rect", {
        x: sx, y: m.t, width: Math.max(2, ex - sx), height: ih,
        fill: "#4a6772", "fill-opacity": 0.07
      }));
      var slab = svgEl("text", {
        x: (sx + ex) / 2, y: m.t + 18, "text-anchor": "middle",
        "font-family": "IBM Plex Sans", "font-size": "10.5", fill: "#4a6772"
      });
      slab.textContent = "unchanged total across " + (bestLen + 1) + " reports";
      svg.appendChild(slab);
      svg.appendChild(svgEl("line", {
        x1: sx, x2: ex, y1: m.t + 26, y2: m.t + 26,
        stroke: "#4a6772", "stroke-width": 0.8, "stroke-dasharray": "3 3", "stroke-opacity": 0.6
      }));
    }

    // area + line for cumulative cases
    var linePts = weeks.map(function (w, i) { return [x(i), y(w.cases_cum || 0)]; });
    var pathD = linePts.map(function (p, i) { return (i === 0 ? "M" : "L") + p[0].toFixed(1) + "," + p[1].toFixed(1); }).join(" ");
    var areaD = pathD + " L" + x(weeks.length - 1).toFixed(1) + "," + y(0) + " L" + x(0).toFixed(1) + "," + y(0) + " Z";

    svg.appendChild(svgEl("path", { d: areaD, fill: "#b23a1d", "fill-opacity": 0.07, stroke: "none" }));
    svg.appendChild(svgEl("path", {
      d: pathD, fill: "none", stroke: "#b23a1d", "stroke-width": 2.2,
      "stroke-linejoin": "round", "stroke-linecap": "round"
    }));

    // annotations
    function annotate(idx, title, detail, anchor, dy, dx) {
      var px = x(idx), py = y(weeks[idx].cases_cum || 0);
      var g = svgEl("g", { class: "chart-annotation" });
      g.appendChild(svgEl("circle", { cx: px, cy: py, r: 3.4, fill: "#1a1610" }));
      g.appendChild(svgEl("circle", { cx: px, cy: py, r: 7, fill: "none", stroke: "#1a1610", "stroke-width": 0.8, "stroke-opacity": 0.35 }));
      var anch = anchor || "start";
      var tx = anch === "end" ? px - 10 : px + 10;
      if (anch === "middle") tx = px;
      tx += dx || 0;
      var ty = py + (dy == null ? -14 : dy);
      var t1 = svgEl("text", { x: tx, y: ty, "text-anchor": anch, "font-weight": "600" });
      t1.textContent = title;
      g.appendChild(t1);
      if (detail) {
        var t2 = svgEl("text", { x: tx, y: ty + 14, "text-anchor": anch, class: "anno-detail" });
        t2.textContent = detail;
        g.appendChild(t2);
      }
      svg.appendChild(g);
    }

    annotate(firstIdx, "24 cases in Ada", "august 2024 — a local story", "start", -28, 8);
    if (jumpIdx > 0) {
      annotate(jumpIdx, "the explosion",
        fmt.format(weeks[jumpIdx - 1].cases_cum || 0) + " → " + fmt.format(weeks[jumpIdx].cases_cum || 0) + " between reports",
        "end", 46, -12);
    }
    annotate(peakIdx, fmt.format(peak) + " cases, " + fmt.format(peakDeaths) + " deaths",
      "highest reported totals", "end", -36, 0);

    var host = el("ghana-chart");
    host.innerHTML = "";
    host.appendChild(svg);
  }

  /* ---------- 04 atlas ---------- */

  function makeProjection(width, height, bounds) {
    function rad(d) { return d * Math.PI / 180; }
    function mercY(lat) { return Math.log(Math.tan(Math.PI / 4 + rad(Math.max(-85, Math.min(85, lat))) / 2)); }
    var x0 = rad(bounds[0]), x1 = rad(bounds[2]);
    var y0 = mercY(bounds[1]), y1 = mercY(bounds[3]);
    var sx = width / (x1 - x0), sy = height / (y1 - y0);
    var s = Math.min(sx, sy);
    var ox = (width - s * (x1 - x0)) / 2, oy = (height - s * (y1 - y0)) / 2;
    return function (lon, lat) {
      return [ox + s * (rad(lon) - x0), oy + s * (y1 - mercY(lat))];
    };
  }

  function geoPath(geom, proj) {
    function ringToPath(ring) {
      return ring.map(function (pt, i) {
        var p = proj(pt[0], pt[1]);
        return (i === 0 ? "M" : "L") + p[0].toFixed(1) + "," + p[1].toFixed(1);
      }).join(" ") + " Z";
    }
    var d = "";
    if (geom.type === "Polygon") {
      geom.coordinates.forEach(function (ring) { d += ringToPath(ring); });
    } else if (geom.type === "MultiPolygon") {
      geom.coordinates.forEach(function (poly) {
        poly.forEach(function (ring) { d += ringToPath(ring); });
      });
    }
    return d;
  }

  // ISO week Monday in UTC, including years with a week 53.
  function monday(week) {
    const [year, number] = week.split("-W").map(Number);
    const jan4 = new Date(Date.UTC(year, 0, 4));
    return +jan4 + ((number - 1) * 7 - (jan4.getUTCDay() + 6) % 7) * 86400000;
  }

    function rampColor(v, maxV) {
    if (v == null) return null;
    var t = Math.log(1 + v) / Math.log(1 + maxV);
    var ramp = ["#edd8cf", "#e0b3a2", "#cf8a70", "#b95f3e", "#8c2c14"];
    var idx = Math.min(ramp.length - 1, Math.floor(t * ramp.length));
    return ramp[idx];
  }

  function renderAtlas(data, geo) {
    var host = el("atlas-map");
    if (!host) return;

    var byIso = {};
    data.countries.forEach(function (c) { byIso[c.iso3] = c; });

    const end = latestWeek(data);
    const start = monday(end) - 35 * 86400000;
    setText("period", "6 weeks through " + end);
    function intensityFor(country) {
      const values = country.diseases.flatMap(d => d.weeks)
        .filter(w => monday(w.week) >= start && w.cases_new != null);
      return values.length ? values.reduce((sum,w) => sum + Math.max(0,w.cases_new),0) : null;
    }
    const picker = el("country");
    const shapes = {};
    data.countries.slice().sort((a,b) => a.name.localeCompare(b.name))
      .forEach(c => picker.add(new Option(c.name, c.iso3)));
    function choose(iso) {
      if (!iso) return el("panel-clear").click();
      if (selected) selected.classList.remove("selected");
      selected = shapes[iso];
      if (selected) {
        selected.classList.add("selected");
        svg.appendChild(selected);
      }
      picker.value = iso;
      renderDrilldown(byIso[iso], byIso[iso].name);
    }
    picker.onchange = () => choose(picker.value);
    var maxV = 1;
    data.countries.forEach(function (c) { maxV = Math.max(maxV, intensityFor(c)); });

    var W = 760, H = 660;
    var proj = makeProjection(W - 24, H - 24, [-19, -35.5, 52, 38]);
    function padProj(lon, lat) { var p = proj(lon, lat); return [p[0] + 12, p[1] + 12]; }

    var svg = svgEl("svg", { viewBox: "0 0 " + W + " " + H });

    var tip = document.createElement("div");
    tip.className = "map-tip";
    document.body.appendChild(tip);

    var selected = null;

    geo.features.forEach(function (f) {
      var iso = f.properties.iso3;
      var country = byIso[iso];
      var intensity = country ? intensityFor(country) : 0;
      var path = svgEl("path", {
        d: geoPath(f.geometry, padProj),
        class: "country-shape " + (country ? "has-data" : "no-data")
      });
      var fill = country ? rampColor(intensity, maxV) : null;
      if (fill) path.style.fill = fill;
      if (!fill) path.style.fill = "#d4dcda";

      path.addEventListener("mousemove", function (ev) {
        if (!country) { tip.classList.remove("on"); return; }
        tip.textContent = f.properties.name + " — " + (intensity == null ? "No values in this window" : fmt.format(intensity) + " new cases in 6 weeks");
        tip.style.left = (ev.clientX + 14) + "px";
        tip.style.top = (ev.clientY + 10) + "px";
        tip.classList.add("on");
      });
      path.addEventListener("mouseleave", function () { tip.classList.remove("on"); });

      if (country) {
        shapes[iso] = path;
        path.onclick = () => {
          choose(iso);
          tip.classList.remove("on");
          if (innerWidth < 900) el("atlas-panel").scrollIntoView();
        };
      }
      svg.appendChild(path);
    });

    host.innerHTML = "";
    host.appendChild(svg);

    el("panel-clear").addEventListener("click", function () {
      if (selected) selected.classList.remove("selected");
      selected = null;
      picker.value = "";
      el("panel-content").classList.add("hidden");
      el("panel-empty").classList.remove("hidden");
    });
    choose(byIso.GHA ? "GHA" : data.countries[0].iso3);
  }

  /* ---------- drilldown ---------- */

  function renderDrilldown(country, name) {
    el("panel-empty").classList.add("hidden");
    el("panel-content").classList.remove("hidden");
    el("panel-country").textContent = name;

    var tabs = el("disease-tabs");
    tabs.innerHTML = "";
    var diseases = country.diseases.slice().sort(function (a, b) {
      if (country.iso3 === "GHA") {
        if (a.disease === "cholera") return -1;
        if (b.disease === "cholera") return 1;
      }
      var la = a.weeks[a.weeks.length - 1] || {};
      var lb = b.weeks[b.weeks.length - 1] || {};
      return (lb.cases_cum || 0) - (la.cases_cum || 0);
    });
    diseases.forEach(function (d, i) {
      var b = document.createElement("button");
      b.className = "disease-tab" + (i === 0 ? " active" : "");
      b.textContent = d.disease;
      b.setAttribute("aria-pressed", i === 0);
      b.addEventListener("click", function () {
        tabs.querySelectorAll(".disease-tab").forEach(function (t) { t.classList.remove("active"); t.setAttribute("aria-pressed", false); });
        b.classList.add("active"); b.setAttribute("aria-pressed", true);
        renderDiseaseDetail(d);
      });
      tabs.appendChild(b);
    });
    renderDiseaseDetail(diseases[0]);
  }

  function renderDiseaseDetail(d) {
    const weeks = d.weeks;
    const slider = el("scrub"), metric = el("metric"), host = el("detail-chart");
    slider.max = weeks.length - 1;
    slider.value = slider.max;
    slider.disabled = weeks.length === 1;
    const format = v => v == null ? "—" : fmt.format(v);
    function draw() {
      const key = metric.value;
      const values = weeks.map(w => w[key]);
      const numeric = values.filter(v => v != null);
      const high = Math.max(1, ...numeric), low = Math.min(0, ...numeric);
      const dates = weeks.map(w => monday(w.week));
      const x = i => 52 + 318 * (dates[i] - dates[0]) / (dates.at(-1) - dates[0] || 1);
      const y = v => 128 - 112 * (v - low) / (high - low);
      const svg = svgEl("svg", {viewBox:"0 0 384 160"});
      function add(tag, attrs, label) {
        const node = svgEl(tag, attrs);
        if (label) node.textContent = label;
        svg.appendChild(node);
        return node;
      }
      for (const v of [high, Math.round((high+low)/2), low].filter((v,i,a)=>a.indexOf(v)===i)) {
        add("line",{x1:52,x2:370,y1:y(v),y2:y(v),stroke:"#deded6"});
        add("text",{x:45,y:y(v)+4,"text-anchor":"end"},format(v));
      }
      add("text",{x:52,y:151},weeks[0].week);
      if (weeks.length > 1) add("text",{x:370,y:151,"text-anchor":"end"},weeks.at(-1).week);
      values.forEach((v,i) => {
        if (v == null) return;
        if (i && values[i-1]!=null && dates[i]-dates[i-1]===604800000)
          add("line",{x1:x(i-1),x2:x(i),y1:y(values[i-1]),y2:y(v),stroke:"#17685f","stroke-width":2});
        add("circle",{cx:x(i),cy:y(v),r:2,fill:"#17685f"});
      });
      const marker = add("line",{y1:8,y2:132,stroke:"#bd4224","stroke-dasharray":"3 3"});
      const dot = add("circle",{r:5,fill:"#bd4224",stroke:"white"});
      function inspect() {
        const i = +slider.value, w = weeks[i];
        marker.setAttribute("x1", x(i));
        marker.setAttribute("x2", x(i));
        dot.setAttribute("cx",x(i));
        dot.setAttribute("cy",y(values[i]));
        dot.style.display = values[i] == null ? "none" : "";
        setText("week", w.week + " · " + format(values[i]));
        slider.setAttribute("aria-valuetext", el("week").textContent);
        host.setAttribute("aria-label", d.disease + " " + metric.selectedOptions[0].text + " " + el("week").textContent);
        setText("p-new",format(w.cases_new));
        setText("p-cum",format(w.cases_cum));
        setText("p-deaths",format(w.deaths_cum));
        setText("p-sources", (w.sources || []).map(s => typeof s === "string" ? s :
          s.bulletin + (s.page ? " p. " + s.page : "")).join(" · ") || "Source unavailable");
      }
      svg.onpointerdown = e => {
        const box = svg.getBoundingClientRect();
        const pos = (e.clientX-box.left)*384/box.width;
        slider.value = dates.reduce((best,_,i)=>Math.abs(x(i)-pos)<Math.abs(x(best)-pos)?i:best,0);
        inspect();
      };
      slider.oninput = inspect;
      host.replaceChildren(svg);
      inspect();
    }
    metric.onchange = draw;
    draw();
  }

  /* ---------- 05 wire ---------- */

  function renderWire(data) {
    var list = el("wire-list");
    if (!list) return;
    list.innerHTML = "";
    var items = (data.feed || []).slice(0, 14);
    if (!items.length) {
      list.innerHTML = "<li class='wire-item'><span class='wire-text'>No change events detected in the latest bulletins.</span></li>";
      return;
    }
    items.forEach(function (it) {
      var li = document.createElement("li");
      li.className = "wire-item";

      var wk = document.createElement("span");
      wk.className = "wire-week";
      wk.textContent = it.week || "";

      var ty = document.createElement("span");
      ty.className = "wire-type " + (it.type || "");
      ty.textContent = (it.type || "").replace(/_/g, " ");

      var tx = document.createElement("span");
      tx.className = "wire-text";
      tx.textContent = it.text || "";

      li.appendChild(wk); li.appendChild(ty); li.appendChild(tx);
      list.appendChild(li);
    });
  }

  /* ---------- 06 method ---------- */

  var FALLBACK_METHOD = [
    { title: "Acquisition", body: "The WHO AFRO Weekly Bulletin on Outbreaks and Other Emergencies is published as PDF only. The complete series — 111 editions from January 2024 onward — was enumerated through the WHO IRIS archive's API and downloaded in full, including duplicate and revised editions, which are retained for revision detection." },
    { title: "Extraction", body: "Each bulletin's master event table is parsed positionally: column boundaries are inferred per page, wrapped rows reassembled, and country names validated against the WHO AFRO membership list. Every row carries a confidence grade and the bulletin, page, and table position it came from." },
    { title: "Verification", body: "Every numeric cell passes through arithmetic checksums (deaths cannot exceed cases), longitudinal comparison against the same event in adjacent bulletins, and dual-parse comparison against an independent second extraction engine. Manual ground-truth figures read by hand from source PDFs anchor the system, and cholera totals are cross-checked live against WHO's own dashboard." },
    { title: "Publication, with exclusions", body: "Rows that fail hard verification checks are excluded from the public dataset — not silently, but listed in the published audit. Revisions are preserved as revisions. The dataset is regenerated as a whole, never edited by hand." }
  ];

  function renderMethod(research) {
    var list = el("method-list");
    if (!list) return;
    var steps = (research && research.methodology && research.methodology.length)
      ? research.methodology : FALLBACK_METHOD;
    list.innerHTML = "";
    steps.forEach(function (s, i) {
      var li = document.createElement("li");
      li.className = "method-step";
      var num = document.createElement("span");
      num.className = "method-step-num";
      num.textContent = "step " + (i + 1);
      var h = document.createElement("h3");
      h.textContent = s.title;
      var p = document.createElement("p");
      p.textContent = s.body;
      li.appendChild(num); li.appendChild(h); li.appendChild(p);
      list.appendChild(li);
    });
  }

  /* ---------- 07 sources ---------- */

  var FALLBACK_CITATIONS = [
    { text: "Africa CDC — cholera outbreak situation reporting, 2024: continental burden exceeding 200,000 cases and 4,000 deaths.", url: null },
    { text: "WHO AFRO — Weekly Bulletin on Outbreaks and Other Emergencies, complete series 2024–2026, WHO IRIS archive.", url: "https://iris.who.int" },
    { text: "WHO AFRO Weekly Bulletin, week 43 (2024) — first Ghana cholera row: 24 suspected cases, Ada, Greater Accra.", url: null },
    { text: "WHO AFRO Weekly Bulletin, weeks 4–22 (2025) — Ghana cholera explosion and plateau; peak figure hand-verified against source tables.", url: null },
    { text: "WHO — mpox Public Health Emergency of International Concern declaration, August 2024.", url: null }
  ];

  var FALLBACK_PRIOR_ART = [
    { name: "globaldothealth/who-report-extractor", url: "https://github.com/globaldothealth/who-report-extractor", status: "An earlier partial extraction experiment. Not maintained, not verified, not longitudinal — it demonstrates the need, not the solution." },
    { name: "CERI-KRISP WHO-AFRO text extraction", url: "https://github.com/CERI-KRISP/WHO-AFRO-weekly-reports-on-public-health-emergencies-txt", status: "Raw text conversion of the same bulletin series, without table structure, verification, or time-series reconstruction." }
  ];

  var FALLBACK_LIMITATIONS = [
    "Independent dual-parse agreement is 56.8% verbatim — published honestly as a measure of how hard this extraction is, not hidden. Disagreeing cells are investigated, not averaged.",
    "Mpox figures follow WHO bulletin semantics: confirmed cases only, not suspected.",
    "The scanned Africa CDC PDF archive is not yet ingested; coverage is WHO AFRO text bulletins only.",
    "WHO's own archive has gaps — several 2025–2026 weeks were never published or are missing from IRIS. Documented in the audit, not imputed.",
    "Subnational detail (region/district) exists in some bulletins but is not yet structured.",
    "Humanitarian-crisis rows without epidemiological case counts are excluded by design."
  ];

  function renderSources(research) {
    var citations = (research && research.citations && research.citations.length)
      ? research.citations : FALLBACK_CITATIONS;
    var fn = el("footnote-list");
    fn.innerHTML = "";
    citations.forEach(function (c, i) {
      var li = document.createElement("li");
      li.id = "fn" + (i + 1);
      var span = document.createElement("span");
      span.textContent = c.text + " ";
      if (c.url) {
        var a = document.createElement("a");
        a.href = c.url;
        a.textContent = c.url.replace(/^https?:\/\//, "").replace(/\/$/, "");
        a.target = "_blank";
        a.rel = "noopener";
        span.appendChild(a);
      }
      li.appendChild(span);
      fn.appendChild(li);
    });

    var pa = (research && research.prior_art && research.prior_art.length)
      ? research.prior_art : FALLBACK_PRIOR_ART;
    var paHost = el("prior-art-list");
    paHost.innerHTML = "";
    pa.forEach(function (p) {
      var div = document.createElement("div");
      div.className = "prior-art-item";
      var nm = document.createElement("span");
      nm.className = "pa-name";
      if (p.url) {
        var a = document.createElement("a");
        a.href = p.url; a.target = "_blank"; a.rel = "noopener";
        a.textContent = p.name;
        nm.appendChild(a);
      } else {
        nm.textContent = p.name;
      }
      var st = document.createElement("span");
      st.className = "pa-status";
      st.textContent = p.status;
      div.appendChild(nm); div.appendChild(st);
      paHost.appendChild(div);
    });

    var lims = (research && research.limitations && research.limitations.length)
      ? research.limitations : FALLBACK_LIMITATIONS;
    var ll = el("limitations-list");
    ll.innerHTML = "";
    lims.forEach(function (t) {
      var li = document.createElement("li");
      li.textContent = t;
      ll.appendChild(li);
    });
  }

})();

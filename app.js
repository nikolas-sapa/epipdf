/* EpiPDF — atlas + ledger + reconstruction rendering.
   No frameworks: hand-projected GeoJSON map, hand-built SVG charts. */

(function () {
  "use strict";

  var fmt = new Intl.NumberFormat("en-US");

  function el(id) {
    return document.getElementById(id);
  }
  function setText(id, v) {
    var n = el(id);
    if (n) n.textContent = v;
  }

  function svgEl(tag, attrs) {
    var n = document.createElementNS("http://www.w3.org/2000/svg", tag);
    if (attrs)
      Object.keys(attrs).forEach(function (k) {
        n.setAttribute(k, attrs[k]);
      });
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
    loadJSON("research-content.json").catch(function () {
      return null;
    }),
  ])
    .then(function (res) {
      var data = res[0],
        geo = res[1],
        research = res[2];
      navigation();
      renderLedeStats(data);
      renderLedger(data);
      const open = renderAtlas(data, geo);
      renderGhana(data, open);
      renderWire(data, open);
      renderMethod(research);
      renderSources(research);
    })
    .catch(function (err) {
      console.error(err);
      el("atlas").insertAdjacentHTML(
        "afterbegin",
        '<p role="alert">Could not load the dashboard. <a href="">Retry</a></p>',
      );
    });

  /* ---------- masthead + lede ---------- */

  function latestWeek(data) {
    var w = "";
    data.countries.forEach(function (c) {
      c.diseases.forEach(function (d) {
        d.weeks.forEach(function (wk) {
          if (wk.week > w) w = wk.week;
        });
      });
    });
    return w;
  }

  function renderLedeStats(data) {
    var series = 0;
    data.countries.forEach(function (c) {
      series += c.diseases.length;
    });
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

    var arithPass = L.arith_pass,
      arithFail = L.arith_fail;
    setText(
      "ledger-arith",
      arithPass != null
        ? fmt.format(arithPass) + " rows pass · " + fmt.format(arithFail) + " fail"
        : passRate != null
          ? passRate.toFixed(1) + "% of rows"
          : "—",
    );

    setText(
      "ledger-longitudinal",
      L.longitudinal_consistent != null
        ? fmt.format(L.longitudinal_consistent) + " consistent transitions"
        : "—",
    );

    setText(
      "ledger-revisions",
      L.revisions != null
        ? fmt.format(L.revisions) + " revisions · " + fmt.format(L.suspect || 0) + " suspect"
        : "—",
    );

    setText("ledger-agreement", a.agreement_pct != null ? a.agreement_pct.toFixed(2) + "%" : "—");

    var gt = a.groundtruth_check;
    setText("ledger-groundtruth", gt ? gt.passed + " of " + gt.checks + " pass" : "—");

    setText("ledger-live", L.live_note || "Skipped");

    setText("ledger-excluded", L.rows_excluded != null ? fmt.format(L.rows_excluded) + " rows" : "—");

    var sc = el("silence-count");
    if (sc && L.silences != null) {
      sc.innerHTML =
        fmt.format(L.silences) + "<small>country-event pairs that stopped appearing while active</small>";
    }
  }

  /* ---------- Chart and map helpers ---------- */

  function ghanaSeries(data) {
    var gha = null;
    data.countries.forEach(function (c) {
      if (c.iso3 === "GHA") gha = c;
    });
    if (!gha) return null;
    var chol = null;
    gha.diseases.forEach(function (d) {
      if (d.disease === "cholera") chol = d;
    });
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

  function makeProjection(width, height, bounds) {
    function rad(d) {
      return (d * Math.PI) / 180;
    }
    function mercY(lat) {
      return Math.log(Math.tan(Math.PI / 4 + rad(Math.max(-85, Math.min(85, lat))) / 2));
    }
    var x0 = rad(bounds[0]),
      x1 = rad(bounds[2]);
    var y0 = mercY(bounds[1]),
      y1 = mercY(bounds[3]);
    var sx = width / (x1 - x0),
      sy = height / (y1 - y0);
    var s = Math.min(sx, sy);
    var ox = (width - s * (x1 - x0)) / 2,
      oy = (height - s * (y1 - y0)) / 2;
    return function (lon, lat) {
      return [ox + s * (rad(lon) - x0), oy + s * (y1 - mercY(lat))];
    };
  }

  function geoPath(geom, proj) {
    function ringToPath(ring) {
      return (
        ring
          .map(function (pt, i) {
            var p = proj(pt[0], pt[1]);
            return (i === 0 ? "M" : "L") + p[0].toFixed(1) + "," + p[1].toFixed(1);
          })
          .join(" ") + " Z"
      );
    }
    var d = "";
    if (geom.type === "Polygon") {
      geom.coordinates.forEach(function (ring) {
        d += ringToPath(ring);
      });
    } else if (geom.type === "MultiPolygon") {
      geom.coordinates.forEach(function (poly) {
        poly.forEach(function (ring) {
          d += ringToPath(ring);
        });
      });
    }
    return d;
  }

  // ISO week Monday in UTC, including years with a week 53.
  function monday(week) {
    const [year, number] = week.split("-W").map(Number);
    const jan4 = new Date(Date.UTC(year, 0, 4));
    return +jan4 + ((number - 1) * 7 - ((jan4.getUTCDay() + 6) % 7)) * 86400000;
  }

  const DAY = 86400000;
  const format = (v) => (v == null ? "—" : fmt.format(v));
  const month = new Intl.DateTimeFormat("en", { month: "short", year: "numeric", timeZone: "UTC" });
  function add(parent, tag, attrs, label) {
    const node = svgEl(tag, attrs);
    if (label != null) node.textContent = label;
    parent.append(node);
    return node;
  }

  function navigation() {
    const menu = el("menu"),
      nav = el("nav");
    function expand(open) {
      menu.setAttribute("aria-expanded", open);
      nav.classList.toggle("open", open);
    }
    menu.onclick = () => expand(!nav.classList.contains("open"));
    document.addEventListener("click", (e) => {
      if (!menu.contains(e.target)) expand(false);
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && nav.classList.contains("open")) {
        expand(false);
        menu.focus();
      }
    });
    function highlight() {
      let active = nav.firstElementChild;
      for (const link of nav.children) {
        if (document.querySelector(link.hash).getBoundingClientRect().top < 145) active = link;
        link.removeAttribute("aria-current");
      }
      active.setAttribute("aria-current", "location");
    }
    window.addEventListener("scroll", highlight, { passive: true });
    highlight();
  }

  function renderAtlas(data, geo) {
    const host = el("atlas-map"),
      picker = el("country"),
      disease = el("disease");
    const countries = [...data.countries].sort((a, b) => a.name.localeCompare(b.name));
    const byIso = Object.fromEntries(countries.map((c) => [c.iso3, c]));
    const end = latestWeek(data);
    const start = monday(end) - 35 * DAY;
    setText("period", "6 weeks through W" + end.slice(-2) + ", " + end.slice(0, 4));
    const totals = {},
      shapes = {},
      buttons = {},
      centers = {};
    for (const c of countries) {
      const counts = c.diseases
        .flatMap((d) => d.weeks)
        .filter((w) => monday(w.week) >= start && w.cases_new != null);
      totals[c.iso3] = counts.length ? counts.reduce((sum, w) => sum + Math.max(0, w.cases_new), 0) : null;
      picker.add(new Option(c.name, c.iso3));
    }
    const region = svgEl("svg", { width: "100%", height: "100%" });
    const world = add(region, "g"),
      land = add(world, "g"),
      labels = add(world, "g", { class: "labels" });
    const tag = add(region, "g", { class: "tag" });
    host.append(region);
    const proj = makeProjection(760, 660, [-19, -35.5, 52, 38]);
    const tip = document.createElement("div");
    tip.className = "map-tip";
    document.body.append(tip);
    let selected,
      zoom = 1,
      offset = [0, 0],
      drag;
    function shape(iso, path) {
      const c = byIso[iso],
        n = totals[iso];
      const band = n == null ? 5 : n === 0 ? 0 : n < 100 ? 1 : n < 500 ? 2 : n < 1000 ? 3 : 4;
      path.setAttribute("class", "country-shape band" + band);
      if (!c) return;
      shapes[iso] = path;
      path.classList.add("has-data");
      path.onpointermove = (e) => {
        if (drag || e.pointerType === "touch") return;
        tip.textContent = c.name + " · " + (n == null ? "No values" : format(n) + " new cases");
        tip.style.left = Math.min(innerWidth - tip.offsetWidth - 8, e.clientX + 14) + "px";
        tip.style.top = e.clientY + 12 + "px";
        tip.classList.add("on");
      };
      path.onpointerleave = () => tip.classList.remove("on");
    }
    for (const f of geo.features) {
      const path = add(land, "path", { d: geoPath(f.geometry, proj) });
      const iso = f.properties.iso3;
      shape(iso, path);
      const b = path.getBBox();
      centers[iso] = [b.x + b.width / 2, b.y + b.height / 2];
    }
    // Small islands are absent from the simplified outlines. Show them as points.
    for (const [iso, coord] of Object.entries({
      STP: [6.7, 0.3],
      CPV: [-23.6, 15],
      MUS: [57.5, -20.2],
      SYC: [55.45, -4.6],
      COM: [43.3, -11.7],
    })) {
      const [cx, cy] = (centers[iso] = proj(...coord));
      shape(iso, add(land, "circle", { cx, cy, r: 5 }));
    }
    centers.GHA = proj(-1.2, 7.7);
    const names = {
      NGA: [8.4, 9],
      NER: [10, 17.6],
      COD: [23, -3],
      ETH: [39.6, 8.4],
      NAM: [16.6, -21.5],
      ZMB: [26.9, -14.7],
      ZAF: [23.6, -29.5],
      DZA: [2, 28],
      TCD: [19, 15],
      AGO: [17, -12],
      TZA: [34.8, -6.2],
    };
    for (const [iso, coord] of Object.entries(names)) {
      const [x, y] = proj(...coord);
      add(
        labels,
        "text",
        { x, y, fill: totals[iso] >= 500 ? "white" : "#364e74", "data-code": iso },
        byIso[iso].name,
      );
    }
    const oceans = [
      [-15, -11, "ATLANTIC"],
      [53, -24, "INDIAN"],
    ];
    for (const [lon, lat, name] of oceans) {
      const [x, y] = proj(lon, lat);
      add(labels, "text", { x, y, class: "ocean" }, name);
      add(labels, "text", { x, y: y + 19, class: "ocean" }, "OCEAN");
    }

    function position() {
      const w = host.clientWidth,
        h = host.clientHeight;
      if (!w || !h || !selected) return;
      const scale = Math.min(w / 756, h / 690) * zoom;
      const dx = (w - 760 * scale) / 2 + offset[0],
        dy = (h - 660 * scale) / 2 + offset[1];
      world.setAttribute("transform", "translate(" + dx + " " + dy + ") scale(" + scale + ")");
      labels.style.fontSize = Math.min(16, 11 / scale) + "px";
      for (const label of labels.querySelectorAll(".ocean")) {
        label.style.display = w / h < 1.21 ? "none" : "";
      }
      labels.style.display = scale < 0.51 ? "none" : "";
      for (const label of labels.querySelectorAll("[data-code]")) {
        const iso = label.dataset.code;
        label.style.display = iso === selected ? "none" : "";
        label.style.fontSize = ["NAM", "ZMB", "ZAF"].includes(iso) && scale < 0.88 ? "13px" : "";
      }
      tag.replaceChildren();
      const x = dx + centers[selected][0] * scale,
        y = dy + centers[selected][1] * scale;
      if (x < 0 || y < 0 || x > w || y > h) {
        for (const node of labels.children) node.style.visibility = "";
        return;
      }
      const label = add(tag, "text", { fill: "white" }, byIso[selected].name);
      const length = label.getComputedTextLength() + 24;
      const tx = Math.max(
        6,
        Math.min(
          w - length - 6,
          x + (x > length + 18 && (x < w / 2 || x + length + 35 > w) ? -length - 30 : 30),
        ),
      );
      const ty = Math.min(h - 23, Math.max(22, y + (y > h * 0.75 ? -32 : 32)));
      for (const node of labels.children) {
        const lx = dx + Number(node.getAttribute("x")) * scale;
        const ly = dy + Number(node.getAttribute("y")) * scale;
        node.style.visibility =
          lx > tx - 30 && lx < tx + length + 30 && Math.abs(ly - ty) < 24 ? "hidden" : "";
      }
      const connector = svgEl("path", {
        d: "M" + x + " " + y + " L" + (tx + length / 2) + " " + ty,
        stroke: "#132749",
        "stroke-width": 1.5,
      });
      const rect = svgEl("rect", { x: tx, y: ty - 15, width: length, height: 30, rx: 8, fill: "#122445" });
      label.setAttribute("x", tx + 12);
      label.setAttribute("y", ty + 4.5);
      tag.prepend(connector, rect);
      add(tag, "circle", { cx: x, cy: y, r: 11, fill: "#1758ff", "fill-opacity": 0.24 });
      add(tag, "circle", { cx: x, cy: y, r: 6, fill: "#164ff3", stroke: "white", "stroke-width": 2.5 });
      el("zoom-out").disabled = zoom === 1;
      el("zoom-in").disabled = zoom === 4;
      host.classList.toggle("zoomed", zoom > 1);
    }
    function setZoom(level) {
      zoom = Math.max(1, Math.min(4, level));
      offset =
        zoom === 1
          ? [0, 0]
          : centers[selected].map(
              (v, i) =>
                ((i ? 330 : 380) - v) * Math.min(host.clientWidth / 756, host.clientHeight / 690) * zoom,
            );
      position();
    }
    el("zoom-in").onclick = () => setZoom(zoom + 1);
    el("zoom-out").onclick = () => setZoom(zoom - 1);
    el("reset").onclick = () => setZoom(1);
    host.onpointerdown = (e) => {
      if (!e.isPrimary || e.button !== 0) return;
      drag = { x: e.clientX, y: e.clientY, origin: offset, shape: e.target };
      host.setPointerCapture(e.pointerId);
      tip.classList.remove("on");
    };
    host.onpointermove = (e) => {
      if (!drag || !e.isPrimary || zoom === 1) return;
      const limit = host.clientHeight * zoom * 0.49;
      offset = [e.clientX - drag.x, e.clientY - drag.y].map((v, i) =>
        Math.max(-limit, Math.min(limit, v + drag.origin[i])),
      );
      position();
    };
    host.onpointercancel = () => {
      drag = null;
    };
    window.addEventListener("scroll", () => tip.classList.remove("on"), { passive: true });
    host.onpointerup = (e) => {
      if (!drag || !e.isPrimary) return;
      const iso = Object.keys(shapes).find((k) => shapes[k] === drag.shape);
      if (iso && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 5) choose(iso, true);
      drag = null;
    };
    new ResizeObserver(position).observe(host);
    const ranking = el("ranking");
    for (const c of [...countries].sort((a, b) => (totals[b.iso3] ?? -1) - (totals[a.iso3] ?? -1))) {
      const row = document.createElement("button");
      row.innerHTML = '<img alt="" width="21" height="16"><span></span><b></b>';
      row.firstChild.src = "flags/" + c.iso3 + ".svg";
      row.children[1].textContent = c.name;
      row.lastChild.textContent = totals[c.iso3] == null ? "No data" : format(totals[c.iso3]);
      row.onclick = () => choose(c.iso3, true);
      buttons[c.iso3] = row;
      ranking.append(row);
    }
    function mode(list) {
      ranking.hidden = !list;
      el("map-view").hidden = list;
      el("list-mode").setAttribute("aria-pressed", list);
      el("map-mode").setAttribute("aria-pressed", !list);
      if (!list) setZoom(1);
    }
    el("list-mode").onclick = () => mode(true);
    el("map-mode").onclick = () => mode(false);
    function choose(iso, scroll = false, eventName, week) {
      if (selected) {
        shapes[selected]?.classList.remove("selected");
        buttons[selected].setAttribute("aria-pressed", false);
      }
      selected = picker.value = iso;
      const c = byIso[iso];
      if (shapes[iso]) {
        shapes[iso].classList.add("selected");
        land.append(shapes[iso]);
      }
      buttons[iso].setAttribute("aria-pressed", true);
      setZoom(zoom);
      el("flag").src = "flags/" + iso + ".svg";
      setText("panel-country", c.name);
      const series = [...c.diseases].sort(
        (a, b) => (b.weeks.at(-1).cases_cum || 0) - (a.weeks.at(-1).cases_cum || 0),
      );
      disease.replaceChildren();
      for (const d of series)
        disease.add(
          new Option(
            d.disease === "covid-19" ? "COVID-19" : d.disease[0].toUpperCase() + d.disease.slice(1),
            d.disease,
          ),
        );
      if (eventName) disease.value = eventName;
      if (!disease.value) disease.selectedIndex = 0;
      function update(index) {
        setText("disease-label", disease.selectedOptions[0].text);
        renderDiseaseDetail(c, series[disease.selectedIndex], index);
      }
      disease.onchange = () => update();
      update(week);
      if (scroll && innerWidth < 900) {
        el("atlas-panel").scrollIntoView();
        picker.focus({ preventScroll: true });
      }
    }
    picker.onchange = () => choose(picker.value);
    choose(byIso.GHA ? "GHA" : countries[0].iso3, false, "cholera");
    return (iso, name, index) => {
      mode(false);
      el("metric").value = "cases_cum";
      choose(iso, false, name, index);
      (innerWidth < 900 ? el("atlas-panel") : el("atlas")).scrollIntoView();
      picker.focus({ preventScroll: true });
    };
  }

  function source(w) {
    return (
      (w.sources || [])
        .map((s) => (typeof s === "string" ? s : s.bulletin + (s.page ? " p. " + s.page : "")))
        .join(" · ") || "Unavailable"
    );
  }

  function exportSeries(c, d) {
    const fields = ["week", "cases_cum", "cases_new", "deaths_cum", "deaths_new"];
    const rows = [
      ["country", "iso3", "disease", ...fields, "sources"],
      ...d.weeks.map((w) => [c.name, c.iso3, d.disease, ...fields.map((k) => w[k]), source(w)]),
    ];
    const csv = rows
      .map((row) => row.map((v) => '"' + String(v ?? "").replaceAll('"', '""') + '"').join(","))
      .join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = c.iso3 + "-" + d.disease.replaceAll(" ", "-") + ".csv";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function plot(host, weeks, key, story = false) {
    const values = weeks.map((w) => w[key]);
    const dates = weeks.map((w) => monday(w.week));
    const numbers = values.filter((v) => v != null);
    const high = Math.max(1, ...numbers),
      low = Math.min(0, ...numbers);
    const unit = niceCeil((high - low) / 4);
    const top = Math.ceil(high / unit) * unit,
      bottom = Math.floor(low / unit) * unit;
    const width = Math.max(230, host.clientWidth),
      height = host.clientHeight;
    const left = Math.max(30, format(top).length * 7 + 10),
      right = width - 12;
    const x = (i) =>
      dates.at(-1) === dates[0]
        ? (left + right) / 2
        : left + ((right - left) * (dates[i] - dates[0])) / (dates.at(-1) - dates[0]);
    const y = (v) => height - 28 - ((height - 42) * (v - bottom)) / (top - bottom);
    const svg = svgEl("svg", { width: "100%", height: "100%", viewBox: [0, 0, width, height].join(" ") });
    const id = host.id + "-wash",
      color = story ? "#74ceff" : "#245fff";
    const gradient = add(add(svg, "defs"), "linearGradient", { id, x1: 0, x2: 0, y1: 0, y2: 1 });
    add(gradient, "stop", { offset: "0%", "stop-color": color, "stop-opacity": 0.26 });
    add(gradient, "stop", { offset: "100%", "stop-color": color, "stop-opacity": 0.015 });
    for (let v = bottom; v <= top; v += unit) {
      if (!Number.isInteger(v)) continue;
      add(svg, "line", {
        x1: left,
        x2: right,
        y1: y(v),
        y2: y(v),
        class: "gridline",
        "stroke-dasharray": v ? "3 4" : "none",
      });
      add(svg, "text", { x: left - 9, y: y(v) + 4, "text-anchor": "end" }, format(v));
    }
    const ticks =
      dates.length === 1 ? 1 : Math.min(dates.length, Math.max(2, Math.floor((right - left) / 88)));
    const short = dates.length > 1 && dates.at(-1) - dates[0] < 180 * DAY;
    for (let i = 0; i < ticks; i++) {
      const t = i / (ticks - 1 || 1);
      const day = dates[0] + t * (dates.at(-1) - dates[0]);
      const date = short
        ? new Date(day).toLocaleDateString("en", { day: "numeric", month: "short", timeZone: "UTC" })
        : month.format(day);
      add(
        svg,
        "text",
        {
          x: ticks === 1 ? x(0) : left + t * (right - left),
          y: height - 5,
          "text-anchor": ticks === 1 ? "middle" : !i ? "start" : i === ticks - 1 ? "end" : "middle",
        },
        date,
      );
    }
    // Split areas at gaps as well as missing numeric fields.
    let segment = [];
    values.forEach((v, i) => {
      if (v == null) return;
      segment.push([x(i), y(v)]);
      if (values[i + 1] != null && dates[i + 1] - dates[i] === 7 * DAY) return;
      const path = "M" + segment.join(" L");
      add(svg, "path", { d: path + " V" + y(0) + " H" + segment[0][0] + " Z", fill: "url(#" + id + ")" });
      add(svg, "path", {
        d: path,
        fill: "none",
        stroke: color,
        "stroke-width": 2.6,
        "stroke-linejoin": "round",
      });
      for (const [cx, cy] of segment)
        add(svg, "circle", { cx, cy, r: segment.length === 1 ? 3 : 1.9, fill: color });
      segment = [];
    });
    if (!numbers.length)
      add(
        svg,
        "text",
        { x: (left + right) / 2, y: height / 2, "text-anchor": "middle" },
        "No reported values",
      );
    const line = add(svg, "line", { stroke: color, "stroke-dasharray": "3 3", y1: 8, y2: y(bottom) });
    const dot = add(svg, "circle", { r: 5.5, fill: color, stroke: "white", "stroke-width": 2.5 });
    host.replaceChildren(svg);
    return {
      select(i) {
        line.setAttribute("x1", x(i));
        line.setAttribute("x2", x(i));
        dot.setAttribute("cx", x(i));
        dot.setAttribute("cy", y(values[i]));
        dot.style.display = values[i] == null ? "none" : "";
      },
      closest(e) {
        const pos = e.clientX - svg.getBoundingClientRect().left;
        return dates.reduce((best, _, i) => (Math.abs(x(i) - pos) < Math.abs(x(best) - pos) ? i : best), 0);
      },
    };
  }

  function showReport(c, d, i) {
    const w = d.weeks[i],
      prev = d.weeks[i - 1],
      table = el("comparison");
    setText("report-title", c.name + " · " + el("disease-label").textContent);
    setText("report-source", source(w));
    table.replaceChildren();
    for (const row of [prev, w].filter(Boolean)) {
      const tr = table.insertRow();
      for (const v of [row.week, format(row.cases_cum), format(row.deaths_cum)])
        tr.insertCell().textContent = v;
    }
    let change = "This is the first available report in this series. There is no earlier total to compare.";
    if (prev) {
      const diff = w.cases_cum - prev.cases_cum;
      const gap = (monday(w.week) - monday(prev.week)) / (7 * DAY) - 1;
      change =
        diff === 0
          ? "The reported case total stayed the same."
          : "The reported total " +
            (diff < 0 ? "fell by " : "rose by ") +
            format(Math.abs(diff)) +
            (Math.abs(diff) === 1 ? " case." : " cases.");
      if (gap)
        change +=
          " The series has " + gap + " missing " + (gap === 1 ? "week" : "weeks") + " between these reports.";
    }
    setText("change", change);
    const id = w.sources?.[0]?.bulletin;
    el("extraction").hidden = !id;
    el("extraction").href =
      "https://github.com/nikolas-sapa/epipdf/blob/main/data/extracted/" + encodeURIComponent(id) + ".json";
    el("report-dialog").showModal();
  }

  let chartObserver;
  function renderDiseaseDetail(c, d, index) {
    const weeks = d.weeks,
      slider = el("scrub"),
      metric = el("metric"),
      host = el("detail-chart");
    slider.max = weeks.length - 1;
    slider.disabled = weeks.length === 1;
    slider.value = index ?? slider.max;
    el("export").onclick = () => exportSeries(c, d);
    function draw() {
      const key = metric.value,
        chart = plot(host, weeks, key);
      setText("metric-label", metric.selectedOptions[0].text);
      function inspect(i) {
        slider.value = i;
        const w = weeks[i];
        const weekLabel = "Week " + Number(w.week.slice(-2)) + ", " + w.week.slice(0, 4);
        setText("position", i + 1 + " / " + weeks.length);
        el("prev").disabled = i === 0;
        el("next").disabled = i === weeks.length - 1;
        document.querySelector(".chart-help").textContent =
          weeks.length === 1
            ? "Only one report is available for this series."
            : "Drag to inspect reports. Breaks mark missing weeks.";
        slider.style.setProperty("--progress", (100 * i) / (weeks.length - 1 || 1) + "%");
        const summary =
          d.disease + ", " + el("metric-label").textContent + ", " + w.week + ", " + format(w[key]);
        slider.setAttribute("aria-valuetext", summary);
        host.setAttribute("aria-label", summary);
        setText("p-new", format(w.cases_new));
        setText("p-cum", format(w.cases_cum));
        setText("p-deaths", format(w.deaths_cum));
        setText("p-sources", source(w));
        el("inspect-report").onclick = () => showReport(c, d, i);
        const wide =
          [w.cases_cum, w.cases_new, w.deaths_cum].some((v) => v >= 1000000) || w.deaths_cum >= 100000;
        document.querySelector(".panel-stats").classList.toggle("wide", wide);
        chart.select(i);
        const readout = key === "deaths_new" ? " · " + format(w.deaths_new) + " new deaths" : "";
        setText("week", weekLabel + readout);
      }
      el("prev").onclick = () => inspect(Math.max(0, +slider.value - 1));
      el("next").onclick = () => inspect(Math.min(weeks.length - 1, +slider.value + 1));
      slider.oninput = () => inspect(+slider.value);
      host.onpointerdown = (e) => {
        host.setPointerCapture(e.pointerId);
        inspect(chart.closest(e));
      };
      host.onpointermove = (e) => {
        if (host.hasPointerCapture(e.pointerId)) inspect(chart.closest(e));
      };
      inspect(+slider.value);
    }
    metric.onchange = draw;
    chartObserver?.disconnect();
    chartObserver = new ResizeObserver(draw);
    chartObserver.observe(host);
    draw();
  }

  function renderGhana(data, open) {
    const weeks = ghanaSeries(data);
    if (!weeks?.length) {
      el("ghana").hidden = true;
      return;
    }
    const peak = weeks.reduce((best, w, i) => (w.cases_cum > weeks[best].cases_cum ? i : best), 0);
    setText("ghana-peak-cases", format(weeks[peak].cases_cum));
    setText("ghana-peak-deaths", format(Math.max(...weeks.map((w) => w.deaths_cum))));
    setText("ghana-weeks-n", weeks.length + " reports");
    const host = el("ghana-chart");
    new ResizeObserver(() => plot(host, weeks, "cases_cum", true).select(peak)).observe(host);
    el("open-ghana").onclick = () => open("GHA", "cholera");
    for (const [name, i] of [
      ["First", 0],
      ["Peak", peak],
      ["Latest", weeks.length - 1],
    ]) {
      const b = document.createElement("button");
      b.innerHTML =
        "<span>" + name + "</span><strong>" + format(weeks[i].cases_cum) + "</strong>" + weeks[i].week;
      b.onclick = () => open("GHA", "cholera", i);
      el("milestones").append(b);
    }
  }

  /* ---------- Updates ---------- */

  function renderWire(data, open) {
    var list = el("wire-list");
    if (!list) return;
    list.innerHTML = "";
    var items = (data.feed || []).slice(0, 14);
    if (!items.length) {
      list.innerHTML =
        "<li class='wire-item'><span class='wire-text'>No change events detected in the latest bulletins.</span></li>";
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

      li.appendChild(wk);
      li.appendChild(ty);
      li.appendChild(tx);
      const series = data.countries
        .find((c) => c.iso3 === it.country)
        ?.diseases.find((d) => d.disease === it.disease);
      if (series) {
        const link = document.createElement("button");
        link.textContent = "View series →";
        const i = series.weeks.findIndex((w) => w.week === it.week);
        link.onclick = () => open(it.country, it.disease, i < 0 ? undefined : i);
        li.append(link);
      }
      list.appendChild(li);
    });
  }

  /* ---------- Method ---------- */

  const FALLBACK_METHOD = [
    {
      title: "Method summary unavailable",
      body: "Open the project repository for the pipeline and audit documentation.",
    },
  ];

  function renderMethod(research) {
    var list = el("method-list");
    if (!list) return;
    var steps =
      research && research.methodology && research.methodology.length
        ? research.methodology
        : FALLBACK_METHOD;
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
      li.appendChild(num);
      li.appendChild(h);
      li.appendChild(p);
      list.appendChild(li);
    });
  }

  /* ---------- Sources ---------- */

  const FALLBACK_CITATIONS = [
    {
      text: "References could not be loaded. See the evidence file.",
      url: "https://github.com/nikolas-sapa/epipdf/blob/main/docs/evidence.md",
    },
  ];
  const FALLBACK_PRIOR_ART = [
    {
      name: "See project research",
      url: "https://github.com/nikolas-sapa/epipdf/blob/main/web/research-content.json",
      status: "",
    },
  ];
  const FALLBACK_LIMITATIONS = [
    "The source collection has gaps. Check the audit and original reports before relying on any figure.",
  ];

  function renderSources(research) {
    var citations =
      research && research.citations && research.citations.length ? research.citations : FALLBACK_CITATIONS;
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

    var pa =
      research && research.prior_art && research.prior_art.length ? research.prior_art : FALLBACK_PRIOR_ART;
    var paHost = el("prior-art-list");
    paHost.innerHTML = "";
    pa.forEach(function (p) {
      var div = document.createElement("div");
      div.className = "prior-art-item";
      var nm = document.createElement("span");
      nm.className = "pa-name";
      if (p.url) {
        var a = document.createElement("a");
        a.href = p.url;
        a.target = "_blank";
        a.rel = "noopener";
        a.textContent = p.name;
        nm.appendChild(a);
      } else {
        nm.textContent = p.name;
      }
      var st = document.createElement("span");
      st.className = "pa-status";
      st.textContent = p.status;
      div.appendChild(nm);
      div.appendChild(st);
      paHost.appendChild(div);
    });

    var lims =
      research && research.limitations && research.limitations.length
        ? research.limitations
        : FALLBACK_LIMITATIONS;
    var ll = el("limitations-list");
    ll.innerHTML = "";
    lims.forEach(function (t) {
      var li = document.createElement("li");
      li.textContent = t;
      ll.appendChild(li);
    });
  }
})();

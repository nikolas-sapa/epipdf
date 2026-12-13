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

  // Always open at the top (or at a #section link), never at a restored scroll position.
  if ("scrollRestoration" in history) history.scrollRestoration = "manual";

  /* New cases per report, robust to parser glitches.
     The printed running total sometimes dips for one or two reports (a misread row or a
     second event) and then returns. Counting every rise would count the same cases twice.
     Rule: count only rises above the highest total so far. A drop below half that total
     starts a new count only if the next reports stay low too (a real reset, e.g. a new year
     or a new outbreak); otherwise it is ignored as a glitch. */
  function robustAdded(weeks, key) {
    const vals = weeks.map((w) => w[key]);
    const out = vals.map(() => null);
    let top = null;
    vals.forEach((v, i) => {
      if (v == null) return;
      if (top == null) return void (top = v);
      if (v >= top) {
        out[i] = v - top;
        top = v;
        return;
      }
      const next = vals.slice(i + 1, i + 4).filter((x) => x != null);
      if (v < top * 0.5 && next.length && next.every((x) => x < top * 0.5)) {
        out[i] = v;
        top = v;
      } else out[i] = 0;
    });
    return out;
  }

  function recomputeAdded(data) {
    for (const c of data.countries)
      for (const d of c.diseases) {
        const cases = robustAdded(d.weeks, "cases_cum");
        const deaths = robustAdded(d.weeks, "deaths_cum");
        d.weeks.forEach((w, i) => {
          w.pipeline_cases_new = w.cases_new;
          w.pipeline_deaths_new = w.deaths_new;
          w.cases_new = cases[i];
          w.deaths_new = deaths[i];
        });
      }
  }

  function loadJSON(url) {
    return fetch(url).then(function (r) {
      if (!r.ok) throw new Error(url + " " + r.status);
      return r.json();
    });
  }

  Promise.all([
    loadJSON("data/outbreaks.json?v=grove-2"),
    loadJSON("data/africa.geojson"),
    loadJSON("research-content.json").catch(function () {
      return null;
    }),
    loadJSON("data/audit.json").catch(function () {
      return null;
    }),
  ])
    .then(function (res) {
      var data = res[0],
        geo = res[1],
        research = res[2];
      recomputeAdded(data);
      navigation();
      renderLedeStats(data);
      renderAscii(data, geo);
      renderLedger(data, res[3]);
      const open = renderAtlas(data, geo);
      renderGhana(data, open);
      renderWire(data, open);
      renderMethod(research, data);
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

  /* ---------- ASCII renderings (drawn from the data, not decoration) ---------- */
  function renderAscii(data, geo) {
    const pre = el("ascii-africa");
    if (pre) {
      const cols = 78, rows = 34, W = 760, H = 660;
      const proj = makeProjection(W, H, [-19, -35.5, 52, 38]);
      const ctx = document.createElement("canvas").getContext("2d");
      const shapes = geo.features.map((f) => [f.properties.iso3, new Path2D(geoPath(f.geometry, proj))]);
      const byIso = Object.fromEntries(data.countries.map((c) => [c.iso3, c]));
      const total = (iso) => {
        const d = byIso[iso]?.diseases.find((x) => x.disease === "cholera");
        return d ? d.weeks.reduce((t, w) => t + Math.max(0, w.cases_new || 0), 0) : 0;
      };
      const band = (n) => (n <= 0 ? 0 : n < 1000 ? 1 : n < 5000 ? 2 : n < 20000 ? 3 : 4);
      const glyph = [".", ":", "+", "#", "@"];
      const cache = {};
      let html = "";
      for (let y = 0; y < rows; y++) {
        let line = "";
        for (let x = 0; x < cols; x++) {
          const cx = ((x + 0.5) * W) / cols, cy = ((y + 0.5) * H) / rows;
          const hit = shapes.find(([, p]) => ctx.isPointInPath(p, cx, cy));
          const iso = hit ? hit[0] : null;
          if (!iso) { line += " "; continue; }
          const b = (cache[iso] ??= band(total(iso)));
          line += '<b class="a' + b + '">' + glyph[b] + "</b>";
        }
        html += line + "\n";
      }
      pre.innerHTML = html;
    }
    const pipe = el("ascii-pipeline");
    if (pipe) {
      const a = data.meta.audit || {}, L = data.meta.ledger || {};
      const series = data.countries.reduce((t, c) => t + c.diseases.length, 0);
      const rowsN = (L.arith_pass || 0) + (L.arith_fail || 0);
      const f = (v) => fmt.format(v);
      const box = (t, n) => ["┌" + "─".repeat(16) + "┐", "│ " + t.padEnd(15) + "│", "│ " + n.padEnd(15) + "│", "└" + "─".repeat(16) + "┘"];
      const cols = [
        box("WHO bulletins", f(data.meta.bulletins_processed) + " PDFs"),
        box("table rows", f(rowsN) + " rows"),
        box("audit", a.pass_rate + "% pass"),
        box("atlas", f(series) + " series"),
      ];
      const out = [0, 1, 2, 3].map((r) => cols.map((c) => c[r]).join(r === 1 || r === 2 ? (r === 1 ? " ──▶ " : "     ") : "     "));
      out.push(
        "",
        "  " + f(a.cells_total) + " numeric cells checked · " + f(L.rows_excluded) + " rows excluded · " +
          a.agreement_pct + "% parser agreement",
      );
      pipe.textContent = out.join("\n");
    }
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
    var reports = 0, sourced = 0;
    data.countries.forEach(function (c) {
      c.diseases.forEach(function (d) {
        reports += d.weeks.length;
        d.weeks.forEach(function (w) { if (w.sources && w.sources.length) sourced++; });
      });
    });
    setText("hero-reports", fmt.format(reports));
    setText("hero-bulletins", fmt.format(data.meta.bulletins_processed));
    setText("hero-countries", fmt.format(data.countries.length));
    setText("hero-series", fmt.format(series));
    window.__sourcedShare = reports ? sourced / reports : 0;
  }

  /* ---------- 02 ledger ---------- */

  function ratioMeter(value, total, width) {
    if (value == null || !total) return "";
    var filled = Math.max(0, Math.min(width, Math.round((value / total) * width)));
    return Math.round((value / total) * 100);
  }

  function setLedgerValue(id, text, meter) {
    var cell = el(id);
    if (!cell) return;
    cell.textContent = "";
    var value = document.createElement("span");
    value.className = "ledger-value-text";
    value.textContent = text;
    cell.appendChild(value);
    if (meter) {
      var mark = document.createElement("span");
      mark.className = "ledger-meter";
      mark.setAttribute("aria-hidden", "true");
      mark.style.setProperty("--fill", meter + "%");
      cell.appendChild(mark);
    }
  }

  function renderLedger(data, audit) {
    var a = data.meta.audit || {};
    var L = data.meta.ledger || {};
    var passRate = a.pass_rate != null ? a.pass_rate : null;

    setText("passrate", passRate != null ? passRate.toFixed(1) + "%" : "—");
    setText("passrate-cells", fmt.format(L.arith_pass + L.arith_fail));

    var arithPass = L.arith_pass,
      arithFail = L.arith_fail;
    setLedgerValue(
      "ledger-arith",
      arithPass != null
        ? fmt.format(arithPass) + " rows pass · " + fmt.format(arithFail) + " fail"
        : passRate != null
          ? passRate.toFixed(1) + "% of rows"
          : "—",
      ratioMeter(arithPass, arithPass + arithFail, 10),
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

    setLedgerValue(
      "ledger-agreement",
      a.agreement_pct != null ? a.agreement_pct.toFixed(2) + "%" : "—",
      ratioMeter(a.agreement_pct, 100, 10),
    );

    var gtFull = audit && audit.checks && audit.checks.groundtruth;
    var details = (gtFull && gtFull.details) || [];
    var manual = details.filter(function (d) { return d.source_type !== "who_live_csv"; });
    var live = details.filter(function (d) { return d.source_type === "who_live_csv"; });
    var count = function (list) { return list.filter(function (d) { return d.match; }).length; };
    var gt = a.groundtruth_check;
    if (manual.length) {
      setLedgerValue("ledger-groundtruth", count(manual) + " of " + manual.length + " pass",
        ratioMeter(count(manual), manual.length, 5));
    } else {
      setLedgerValue("ledger-groundtruth", gt ? gt.passed + " of " + gt.checks + " pass" : "—",
        gt ? ratioMeter(gt.passed, gt.checks, 5) : "");
    }

    if (live.length) {
      var name = function (d) {
        return d.country.toLowerCase().replace(/\b\w/g, function (m) { return m.toUpperCase(); });
      };
      setLedgerValue("ledger-live", count(live) + " of " + live.length + " match",
        ratioMeter(count(live), live.length, 3));
      var note = el("ledger-live-note");
      if (note) {
        note.textContent = "Cholera totals compared with WHO's global cholera dashboard. Matched: " +
          (live.filter(function (d) { return d.match; }).map(name).join(", ") || "none") +
          ". Did not match within 2%: " +
          (live.filter(function (d) { return !d.match; }).map(name).join(", ") || "none") + ". ";
        if (gtFull.who_source_url) {
          var link = document.createElement("a");
          link.href = gtFull.who_source_url;
          link.target = "_blank";
          link.rel = "noopener";
          link.textContent = "WHO data source ↗";
          note.append(link);
        }
      }
    } else {
      setText("ledger-live", "Not run");
    }

    setText("ledger-excluded", L.rows_excluded != null ? fmt.format(L.rows_excluded) + " rows" : "—");

    var sc = el("silence-count");
    if (sc && L.silences != null) {
      sc.innerHTML = fmt.format(L.silences) + "<small>gaps or possible closures flagged for review</small>";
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

  function blockSparkline(weeks) {
    const blocks = "▁▂▃▄▅▆▇█";
    const max = Math.max(1, ...weeks.map((w) => w.cases_cum || 0));
    return weeks
      .map((w) => {
        if (w.cases_cum == null) return " ";
        const level = Math.max(0, Math.min(7, Math.round((w.cases_cum / max) * 7)));
        return blocks[level];
      })
      .join("");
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
  const diseaseDisplay = (name) =>
    name === "covid-19" ? "COVID-19" : name ? name[0].toUpperCase() + name.slice(1) : "";
  const month = new Intl.DateTimeFormat("en", { month: "short", year: "numeric", timeZone: "UTC" });
  function add(parent, tag, attrs, label) {
    const node = svgEl(tag, attrs);
    if (label != null) node.textContent = label;
    parent.append(node);
    return node;
  }

  // Keep data changes synchronous. Only motion is interruptible.
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const ease = "cubic-bezier(.2,.75,.2,1)";
  function enter(node, distance = 4, duration = 190) {
    if (reducedMotion.matches || !node.animate) return;
    node
      .getAnimations()
      .filter((a) => a.id === "enter")
      .forEach((a) => a.cancel());
    node.animate(
      [
        { opacity: 0.32, transform: "translateY(" + distance + "px)" },
        { opacity: 1, transform: "translateY(0)" },
      ],
      { id: "enter", duration, easing: ease },
    );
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
    let current;
    function highlight(resize = false) {
      let active = nav.firstElementChild;
      for (const link of nav.children) {
        if (document.querySelector(link.hash).getBoundingClientRect().top < 145) active = link;
      }
      if (active === current && !resize) return;
      current?.removeAttribute("aria-current");
      current = active;
      active.setAttribute("aria-current", "location");
      nav.style.setProperty("--left", active.offsetLeft + "px");
      nav.style.setProperty("--width", active.offsetWidth + "px");
    }
    window.addEventListener("scroll", () => highlight(), { passive: true });
    new ResizeObserver(() => highlight(true)).observe(nav);
    document.fonts.ready.then(() => highlight(true));
    highlight();
  }

  function renderAtlas(data, geo) {
    const host = el("atlas-map"),
      picker = el("country"),
      disease = el("disease");
    const countries = [...data.countries].sort((a, b) => a.name.localeCompare(b.name));
    const byIso = Object.fromEntries(countries.map((c) => [c.iso3, c]));
    const end = latestWeek(data);
    let windowEnd = monday(end);
    let start = windowEnd - 35 * DAY;
    let sinceStart = false;
    function setPeriod(week) {
      const wk = "week " + Number(week.slice(-2)) + ", " + week.slice(0, 4);
      setText("period", sinceStart ? "All cases reported from Jan 2024 to " + wk : "6 weeks through " + wk);
    }
    setPeriod(end);
    const shapes = {},
      outlines = {},
      buttons = {},
      centers = {};
    let activeDisease = null;
    for (const c of countries) picker.add(new Option(c.name, c.iso3));
    function addedInWindow(iso, diseaseName) {
      const c = byIso[iso];
      if (!c) return null;
      const series = diseaseName ? c.diseases.filter((d) => d.disease === diseaseName) : c.diseases;
      const counts = series
        .flatMap((d) => d.weeks)
        .filter((w) => { const m = monday(w.week); return m >= start && m <= windowEnd && w.cases_new != null; });
      return counts.length ? counts.reduce((sum, w) => sum + Math.max(0, w.cases_new), 0) : null;
    }
    function bandFor(n) {
      const t = sinceStart ? [1000, 5000, 20000] : [100, 500, 1000];
      return n == null ? 5 : n === 0 ? 0 : n < t[0] ? 1 : n < t[1] ? 2 : n < t[2] ? 3 : 4;
    }
    const region = svgEl("svg", { width: "100%", height: "100%" });
    const world = add(region, "g"),
      land = add(world, "g"),
      labels = add(world, "g", { class: "labels" });
    // Keep one pin and label in the SVG while panning and zooming.
    const tag = add(region, "g", { class: "tag" });
    const leader = add(tag, "path", { stroke: "#201f1d", "stroke-width": 1.5 });
    const badge = add(tag, "rect", { height: 32, rx: 4, fill: "#201f1d" });
    const title = add(tag, "text", { fill: "white" });
    add(tag, "circle", { r: 11, fill: "#8b3a21", "fill-opacity": 0.24 });
    add(tag, "circle", { r: 6, fill: "#201f1d", stroke: "white", "stroke-width": 2.5 });
    let badgeWidth = 0;
    host.append(region);
    const proj = makeProjection(760, 660, [-19, -35.5, 52, 38]);
    const tip = document.createElement("div");
    tip.className = "map-tip";
    document.body.append(tip);
    let selected,
      zoom = 1,
      scaleFactor = 1,
      frame = 0,
      offset = [0, 0],
      drag;
    function shape(iso, path) {
      const c = byIso[iso];
      outlines[iso] = path;
      path.setAttribute("class", "country-shape band" + bandFor(addedInWindow(iso, activeDisease)));
      if (!c) return;
      shapes[iso] = path;
      path.classList.add("has-data");
      path.onpointermove = (e) => {
        if (drag || e.pointerType === "touch") return;
        const n = addedInWindow(iso, activeDisease);
        const scope = activeDisease ? diseaseDisplay(activeDisease) + " · " : "";
        tip.textContent =
          c.name + " · " + scope + (n == null ? "No reported increase" : format(n) + " cases added");
        tip.style.left = Math.min(innerWidth - tip.offsetWidth - 8, e.clientX + 14) + "px";
        tip.style.top = Math.min(innerHeight - tip.offsetHeight - 8, e.clientY + 12) + "px";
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
      // Concave countries can have bounding-box centers outside their borders.
      if (byIso[iso] && !path.isPointInFill(new DOMPoint(...centers[iso]))) {
        let best = Infinity;
        for (let x = 1; x < 16; x++)
          for (let y = 1; y < 16; y++) {
            const dist = (x - 8) ** 2 + (y - 8) ** 2;
            const point = new DOMPoint(b.x + (b.width * x) / 16, b.y + (b.height * y) / 16);
            if (dist < best && path.isPointInFill(point)) {
              best = dist;
              centers[iso] = [point.x, point.y];
            }
          }
      }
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
        { x, y, fill: (addedInWindow(iso, activeDisease) || 0) >= 500 ? "white" : "#201f1d", "data-code": iso },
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

    const countryNames = labels.querySelectorAll("[data-code]");
    const oceanLabels = labels.querySelectorAll(".ocean");
    function position() {
      const w = host.clientWidth,
        h = host.clientHeight;
      if (!w || !h || !selected) return;
      const scale = Math.min(w / 756, h / 690) * scaleFactor;
      const dx = (w - 760 * scale) / 2 + offset[0],
        dy = (h - 660 * scale) / 2 + offset[1];
      world.setAttribute("transform", "translate(" + dx + " " + dy + ") scale(" + scale + ")");
      labels.style.fontSize = Math.min(16, 11 / scale) + "px";
      for (const label of oceanLabels) {
        label.style.display = w / h < 1.21 ? "none" : "";
      }
      labels.style.display = scale < 0.51 ? "none" : "";
      for (const label of countryNames) {
        const iso = label.dataset.code;
        label.style.display = iso === selected ? "none" : "";
        label.style.fontSize = ["NAM", "ZMB", "ZAF"].includes(iso) && scale < 0.88 ? "13px" : "";
      }

      const x = dx + centers[selected][0] * scale,
        y = dy + centers[selected][1] * scale;
      tag.setAttribute("transform", "translate(" + x + " " + y + ")");
      tag.style.display = x < 0 || y < 0 || x > w || y > h ? "none" : "";
      if (tag.style.display === "none") {
        for (const node of labels.children) node.style.visibility = "";
        return;
      }
      const length = badgeWidth;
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
      const bx = tx - x,
        by = ty - y;
      leader.setAttribute("d", "M0 0L" + (bx + length / 2) + " " + by);
      badge.setAttribute("x", bx);
      badge.setAttribute("y", by - 16);
      title.setAttribute("x", bx + 12);
      title.setAttribute("y", by + 4.5);
    }
    function setZoom(level, animate = true) {
      cancelAnimationFrame(frame);
      zoom = Math.max(1, Math.min(4, level));
      el("zoom-out").disabled = zoom === 1;
      el("zoom-in").disabled = zoom === 4;
      host.classList.toggle("zoomed", zoom > 1);
      const base = Math.min(host.clientWidth / 756, host.clientHeight / 690);
      const target =
        zoom === 1 ? [0, 0] : centers[selected].map((v, i) => ((i ? 330 : 380) - v) * base * zoom);
      const origin = offset,
        initial = scaleFactor;
      if (
        !animate ||
        reducedMotion.matches ||
        (initial === zoom && target.every((v, i) => v === origin[i]))
      ) {
        offset = target;
        scaleFactor = zoom;
        position();
        return;
      }
      const start = performance.now();
      function tick(now) {
        const t = Math.max(0, Math.min(1, (now - start) / 330));
        const progress = 1 - (1 - t) ** 3;
        offset = target.map((v, i) => origin[i] + (v - origin[i]) * progress);
        scaleFactor = initial + (zoom - initial) * progress;
        position();
        if (t < 1) frame = requestAnimationFrame(tick);
      }
      frame = requestAnimationFrame(tick);
    }
    el("zoom-in").onclick = () => setZoom(zoom + 1);
    el("zoom-out").onclick = () => setZoom(zoom - 1);
    el("reset").onclick = () => setZoom(1);
    host.onpointerdown = (e) => {
      if (!e.isPrimary || e.button !== 0) return;
      if (scaleFactor !== zoom) setZoom(zoom, false);
      cancelAnimationFrame(frame);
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
    new ResizeObserver(() => {
      if (selected) setZoom(zoom, false);
    }).observe(host);
    const ranking = el("ranking");
    function renderRanking() {
      ranking.replaceChildren();
      const totals = Object.fromEntries(countries.map((c) => [c.iso3, addedInWindow(c.iso3, activeDisease)]));
      const largestTotal = Math.max(1, ...Object.values(totals).filter((n) => n != null));
      for (const c of [...countries].sort((a, b) => (totals[b.iso3] ?? -1) - (totals[a.iso3] ?? -1))) {
        const row = document.createElement("button");
        row.innerHTML = '<img alt="" width="21" height="16"><span></span><i aria-hidden="true"></i><b></b>';
        row.children[2].style.setProperty("--share", (totals[c.iso3] ?? 0) / largestTotal);
        if (totals[c.iso3] == null) row.children[2].style.visibility = "hidden";
        row.firstChild.src = "flags/" + c.iso3 + ".svg";
        row.children[1].textContent = c.name;
        row.lastChild.textContent = totals[c.iso3] == null ? "No data" : format(totals[c.iso3]);
        row.setAttribute("aria-pressed", c.iso3 === selected ? "true" : "false");
        row.onclick = () => choose(c.iso3, true);
        buttons[c.iso3] = row;
        ranking.append(row);
      }
    }
    function paintMap(diseaseName) {
      activeDisease = diseaseName || null;
      for (const [iso, path] of Object.entries(outlines)) {
        path.classList.remove("band0", "band1", "band2", "band3", "band4", "band5");
        path.classList.add("band" + bandFor(addedInWindow(iso, activeDisease)));
        path.classList.toggle("selected", iso === selected);
      }
      for (const label of countryNames) {
        const n = addedInWindow(label.dataset.code, activeDisease);
        label.setAttribute("fill", n != null && n >= 500 ? "white" : "#201f1d");
      }
      for (const node of labels.querySelectorAll(".count")) node.remove();
      for (const iso of Object.keys(shapes)) {
        const n = addedInWindow(iso, activeDisease);
        if (!n || !centers[iso]) continue;
        const named = names[iso] ? proj(...names[iso]) : null;
        const [cx, cy] = named || centers[iso];
        const dark = bandFor(n) >= 3;
        add(
          labels,
          "text",
          { x: cx, y: cy, dy: named ? "1.2em" : "0.35em", class: "count", fill: dark ? "#fff" : "#1a1917" },
          n >= 10000 ? Math.round(n / 1000) + "k" : n >= 1000 ? (n / 1000).toFixed(1).replace(".0", "") + "k" : String(n),
        );
      }
      const label = activeDisease ? diseaseDisplay(activeDisease) : "All diseases";
      setText("map-disease", "· " + label);
      host.setAttribute(
        "aria-label",
        label + " cases added in the six weeks through " + end + ". The list and country selector provide keyboard access.",
      );
      renderRanking();
    }
    paintMap(null);

    /* ---- Time-lapse: replay the map week by week ---- */
    const allWeeks = [...new Set(data.countries.flatMap((c) => c.diseases.flatMap((d) => d.weeks.map((w) => w.week))))].sort();
    const lapse = el("lapse"), lapseBtn = el("lapse-play"), lapseLabel = el("lapse-week");
    let lapseTimer = null;
    function showWeek(i) {
      const wk = allWeeks[i];
      if (!sinceStart) {
        const lg = document.querySelectorAll(".lg");
        ["1–999", "1k–5k", "5k–20k", "20k+"].forEach((t, k) => lg[k] && (lg[k].textContent = t));
      }
      sinceStart = true;
      windowEnd = monday(wk);
      start = monday(allWeeks[0]);
      setPeriod(wk);
      lapse.value = i;
      lapse.style.setProperty("--p", (i / (allWeeks.length - 1)) * 100 + "%");
      lapseLabel.textContent = "Week " + Number(wk.slice(-2)) + ", " + wk.slice(0, 4);
      paintMap(activeDisease);
    }
    function stopLapse() {
      clearInterval(lapseTimer);
      lapseTimer = null;
      lapseBtn.setAttribute("aria-pressed", "false");
      lapseBtn.querySelector("span").textContent = "Play 2024–26";
    }
    if (lapse && allWeeks.length > 1) {
      lapse.max = allWeeks.length - 1;
      lapse.value = allWeeks.length - 1;
      lapse.style.setProperty("--p", "100%");
      lapseLabel.textContent = "Latest";
      lapse.oninput = () => { stopLapse(); showWeek(+lapse.value); };
      lapseBtn.onclick = () => {
        if (lapseTimer) return stopLapse();
        mode(false);
        let i = +lapse.value >= allWeeks.length - 1 ? 0 : +lapse.value;
        lapseBtn.setAttribute("aria-pressed", "true");
        lapseBtn.querySelector("span").textContent = "Pause";
        showWeek(i);
        lapseTimer = setInterval(() => {
          i++;
          if (i >= allWeeks.length) return stopLapse();
          showWeek(i);
        }, reducedMotion.matches ? 600 : 180);
      };
    }

    function mode(list) {
      ranking.inert = !list;
      el("map-view").inert = list;
      ranking.parentElement.classList.toggle("listing", list);
      el("list-mode").parentElement.classList.toggle("listing", list);
      el("list-mode").setAttribute("aria-pressed", list);
      el("map-mode").setAttribute("aria-pressed", !list);
      if (!list) position();
    }
    el("list-mode").onclick = () => mode(true);
    el("map-mode").onclick = () => mode(false);
    function choose(iso, scroll = false, eventName, week) {
      const previous = selected;
      const oldDisease = disease.value;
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
      title.textContent = c.name;
      tag.style.display = "";
      badgeWidth = title.getComputedTextLength() + 24;
      badge.setAttribute("width", badgeWidth);
      setZoom(zoom);
      if (previous !== iso) {
        if (!reducedMotion.matches)
          tag.animate([{ opacity: 0.05 }, { opacity: 1 }], { duration: 240, easing: ease });
        enter(el("panel-country"));
        enter(el("flag"));
      }
      el("flag").src = "flags/" + iso + ".svg";
      setText("panel-country", c.name);
      const series = [...c.diseases].sort(
        (a, b) => (b.weeks.at(-1).cases_cum || 0) - (a.weeks.at(-1).cases_cum || 0),
      );
      disease.replaceChildren();
      for (const d of series) disease.add(new Option(diseaseDisplay(d.disease), d.disease));
      // Preserve a comparable disease across countries when the series exists.
      if (eventName || oldDisease) disease.value = eventName || oldDisease;
      if (!disease.value) disease.selectedIndex = 0;
      function update(index) {
        if (el("disease-label").textContent !== disease.selectedOptions[0].text) enter(el("disease-label"));
        setText("disease-label", disease.selectedOptions[0].text);
        renderDiseaseDetail(c, series[disease.selectedIndex], index, end);
      }
      disease.onchange = () => {
        update();
        paintMap(disease.value);
      };
      update(week);
      paintMap(disease.value);
      const q = new URLSearchParams(location.search);
      q.set("country", iso);
      q.set("disease", disease.value);
      history.replaceState(null, "", "?" + q + location.hash);
    }
    picker.onchange = () => choose(picker.value);
    document.fonts.ready.then(() => {
      if (tag.style.display === "none") return;
      badgeWidth = title.getComputedTextLength() + 24;
      badge.setAttribute("width", badgeWidth);
      position();
    });
    const params = new URLSearchParams(location.search);
    const linked = params.get("country");
    if (linked && byIso[linked]) choose(linked, false, params.get("disease") || undefined);
    else choose(byIso.GHA ? "GHA" : countries[0].iso3, false, "cholera");

    el("share").onclick = async () => {
      const btn = el("share");
      try {
        await navigator.clipboard.writeText(location.href.split("#")[0] + "#atlas");
        btn.querySelector("span").textContent = "Link copied";
      } catch (e) {
        btn.querySelector("span").textContent = "Copy failed";
      }
      setTimeout(() => (btn.querySelector("span").textContent = "Share"), 1800);
    };

    /* ---- Quick search (⌘K / Ctrl+K or /) ---- */
    const searchIndex = countries.flatMap((c) =>
      c.diseases.map((d) => ({
        iso: c.iso3,
        disease: d.disease,
        label: c.name + " · " + diseaseDisplay(d.disease),
        added: d.weeks.reduce((t, w) => t + Math.max(0, w.cases_new || 0), 0),
        last: d.weeks.at(-1).week,
      })),
    );
    const dlg = el("search-dialog"), input = el("search-input"), results = el("search-results");
    let hits = [], cursor = 0;
    function renderHits() {
      const q = input.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
      hits = searchIndex
        .filter((h) => q.every((t) => h.label.toLowerCase().includes(t)))
        .sort((a, b) => b.added - a.added)
        .slice(0, 8);
      cursor = Math.min(cursor, Math.max(0, hits.length - 1));
      results.replaceChildren(
        ...hits.map((h, i) => {
          const li = document.createElement("li");
          li.setAttribute("role", "option");
          li.setAttribute("aria-selected", i === cursor);
          li.innerHTML = '<img alt="" width="20" height="15"><span></span><small></small>';
          li.firstChild.src = "flags/" + h.iso + ".svg";
          li.children[1].textContent = h.label;
          li.children[2].textContent = format(h.added) + " new cases · last report wk " + Number(h.last.slice(-2)) + ", " + h.last.slice(0, 4);
          li.onmousemove = () => { if (cursor !== i) { cursor = i; renderHits(); } };
          li.onclick = () => go(h);
          return li;
        }),
      );
      if (!hits.length) results.innerHTML = '<li class="empty">No country or disease matches</li>';
    }
    function go(h) {
      dlg.close();
      openSeries(h.iso, h.disease);
    }
    function openSearch() {
      input.value = "";
      cursor = 0;
      renderHits();
      dlg.showModal();
      input.focus();
    }
    input.oninput = () => { cursor = 0; renderHits(); };
    input.onkeydown = (e) => {
      if (e.key === "ArrowDown") { cursor = Math.min(hits.length - 1, cursor + 1); renderHits(); e.preventDefault(); }
      else if (e.key === "ArrowUp") { cursor = Math.max(0, cursor - 1); renderHits(); e.preventDefault(); }
      else if (e.key === "Enter" && hits[cursor]) go(hits[cursor]);
    };
    dlg.onclick = (e) => { if (e.target === dlg) dlg.close(); };
    el("search-open").onclick = openSearch;
    el("hero-search").onclick = openSearch;
    el("hero-play").onclick = () => {
      el("atlas").scrollIntoView({ behavior: "instant", block: "start" });
      if (lapseTimer) stopLapse();
      lapse.value = 0;
      lapseBtn.click();
    };
    document.addEventListener("keydown", (e) => {
      const typing = /input|select|textarea/i.test(document.activeElement?.tagName || "");
      if ((e.key === "k" && (e.metaKey || e.ctrlKey)) || (e.key === "/" && !typing && !dlg.open)) {
        e.preventDefault();
        openSearch();
      }
    });

    const openSeries = (iso, name, index) => {
      mode(false);
      el("metric").value = "cases_new";
      choose(iso, false, name, index);
      (innerWidth < 900 ? el("atlas-panel") : el("atlas")).scrollIntoView({ behavior: "instant", block: "start" });
      picker.focus({ preventScroll: true });
    };
    return openSeries;
  }

  function bulletinLabel(id) {
    const m = /^oew-(\d{4})-w(\d+)$/.exec(id || "");
    return m ? "WHO Africa weekly bulletin, week " + Number(m[2]) + " of " + m[1] : id || "";
  }

  function bulletinURL(id) {
    const m = /^oew-(\d{4})-w(\d+)$/.exec(id || "");
    const q = m
      ? '"Weekly bulletin on outbreaks and other emergencies" week ' + Number(m[2]) + " " + m[1]
      : "Weekly bulletin on outbreaks and other emergencies";
    return "https://iris.who.int/discover?query=" + encodeURIComponent(q);
  }

  function readableSource(w) {
    const s = (w.sources || [])[0];
    if (!s) return "Source unavailable";
    if (typeof s === "string") return bulletinLabel(s);
    return bulletinLabel(s.bulletin) + (s.page ? ", page " + s.page : "");
  }

  function source(w) {
    return (
      (w.sources || [])
        .map((s) => (typeof s === "string" ? s : s.bulletin + (s.page ? " p. " + s.page : "")))
        .join(" · ") || "Unavailable"
    );
  }

  function exportSeries(c, d) {
    const fields = ["week", "cases_cum", "cases_new", "deaths_cum", "deaths_new", "pipeline_cases_new", "pipeline_deaths_new"];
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

  function plot(host, weeks, key, story = false, animate = false, extendToWeek = null) {
    const values = weeks.map((w) => w[key]);
    const dates = weeks.map((w) => monday(w.week));
    const cumulative = key.endsWith("_cum");
    const observedEnd = dates.at(-1);
    const domainEnd = extendToWeek ? Math.max(monday(extendToWeek), observedEnd) : observedEnd;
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
    const xAt = (day) =>
      domainEnd === dates[0] ? (left + right) / 2 : left + ((right - left) * (day - dates[0])) / (domainEnd - dates[0]);
    const x = (i) => xAt(dates[i]);
    const y = (v) => height - 28 - ((height - 42) * (v - bottom)) / (top - bottom);
    const svg = svgEl("svg", { width: "100%", height: "100%", viewBox: [0, 0, width, height].join(" ") });
    const color = "#9c3d1f";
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
    const ticks = domainEnd === dates[0] ? 1 : Math.max(2, Math.floor((right - left) / 88));
    const short = domainEnd - dates[0] < 180 * DAY;
    for (let i = 0; i < ticks; i++) {
      const t = i / (ticks - 1 || 1);
      const day = dates[0] + t * (domainEnd - dates[0]);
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
    let hasCarryForward = false;
    // A running total that falls by more than half is a new reporting period
    // (a new event or a reset count), not a real fall in cases.
    const resets = new Set();
    if (cumulative) {
      let prev = null;
      values.forEach((v, i) => {
        if (v == null) return;
        if (prev != null && prev > 0 && v < prev * 0.5) resets.add(i);
        prev = v;
      });
    }
    if (cumulative) {
      let lastKnown = null;
      const carry = (d) => {
        hasCarryForward = true;
        add(svg, "path", {
          d,
          class: "carry-forward",
          fill: "none",
          stroke: color,
          "stroke-width": 2.2,
          "stroke-dasharray": "5 5",
          "stroke-linecap": "round",
          "stroke-opacity": 0.55,
        });
      };
      values.forEach((v, i) => {
        if (v == null) return;
        if (lastKnown && !resets.has(i) && dates[i] - dates[lastKnown.i] > 7 * DAY) {
          const x0 = x(lastKnown.i),
            x1 = x(i),
            y0 = y(lastKnown.value);
          carry("M" + [x0, y0] + " L" + [x1, y0] + " L" + [x1, y(v)]);
        }
        lastKnown = { i, value: v };
      });
      if (lastKnown && domainEnd > dates[lastKnown.i]) {
        const x0 = x(lastKnown.i),
          y0 = y(lastKnown.value);
        carry("M" + [x0, y0] + " L" + [xAt(domainEnd), y0]);
      }
    }
    if (!cumulative && !story) {
      const spanWeeks = Math.max(1, (domainEnd - dates[0]) / (7 * DAY));
      const bw = Math.max(5, Math.min(18, ((right - left) / spanWeeks) * 0.8));
      values.forEach((v, i) => {
        if (v == null || v <= 0) return;
        add(svg, "rect", {
          x: x(i) - bw / 2,
          y: y(v),
          width: bw,
          height: Math.max(1, y(0) - y(v)),
          fill: color,
          rx: 1,
        });
      });
    }
    // Split areas at gaps as well as missing numeric fields.
    let segment = [];
    values.forEach((v, i) => {
      if (!cumulative && !story) return;
      if (v == null) return;
      segment.push([x(i), y(v)]);
      if (values[i + 1] != null && !resets.has(i + 1) && dates[i + 1] - dates[i] === 7 * DAY) return;
      const path = "M" + segment.join(" L");
      add(svg, "path", {
        d: path + " V" + y(0) + " H" + segment[0][0] + " Z",
        fill: color,
        "fill-opacity": story ? 0.09 : 0.065,
      });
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
    let lastLabelX = -Infinity;
    resets.forEach((i) => {
      const labelled = x(i) - lastLabelX > 110;
      if (labelled) lastLabelX = x(i);
      add(svg, "line", {
        x1: x(i),
        x2: x(i),
        y1: 22,
        y2: y(bottom),
        stroke: "#9f9991",
        "stroke-dasharray": "2 3",
      });
      add(
        svg,
        "text",
        {
          x: x(i) + (x(i) > (left + right) / 2 ? -5 : 5),
          y: 32,
          "text-anchor": x(i) > (left + right) / 2 ? "end" : "start",
          class: "chart-key",
          fill: "#69645c",
        },
        labelled ? "New count starts" : "",
      );
    });
    if (!numbers.length)
      add(
        svg,
        "text",
        { x: (left + right) / 2, y: height / 2, "text-anchor": "middle" },
        "No reported values",
      );
    if (hasCarryForward) {
      const keyX = Math.max(left + 4, right - 102);
      add(svg, "line", {
        x1: keyX,
        x2: keyX + 22,
        y1: 12,
        y2: 12,
        stroke: color,
        "stroke-width": 2.2,
        "stroke-dasharray": "5 4",
        "stroke-linecap": "round",
        "stroke-opacity": 0.7,
      });
      add(
        svg,
        "text",
        { x: keyX + 28, y: 16, class: "chart-key", fill: "#69645c" },
        "No new report",
      );
    }
    const line = add(svg, "line", { stroke: color, "stroke-dasharray": "3 3", y1: 8, y2: y(bottom) });
    const dot = add(svg, "circle", { r: 5.5, fill: color, stroke: "white", "stroke-width": 2.5 });
    const preview = add(svg, "g", { class: "chart-preview", opacity: 0 });
    const guide = add(preview, "line", { stroke: color, "stroke-dasharray": "2 3", y1: 8, y2: y(bottom) });
    const point = add(preview, "circle", { r: 4.5, fill: color, stroke: "white", "stroke-width": 2 });
    const bubble = add(preview, "g");
    add(bubble, "rect", { width: 128, height: 48, rx: 4, fill: "#201f1d" });
    const stamp = add(bubble, "text", { x: 11, y: 17 });
    const value = add(bubble, "text", { x: 11, y: 36 });
    const previous = host.lastElementChild;
    host.replaceChildren(svg);
    if (animate && !reducedMotion.matches && svg.animate) {
      if (previous) {
        previous.setAttribute("aria-hidden", "true");
        previous.style.position = "absolute";
        previous.style.inset = "0";
        host.prepend(previous);
        previous.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 140, fill: "forwards" }).onfinish =
          () => previous.remove();
        svg.animate([{ opacity: 0.05 }, { opacity: 1 }], { duration: 240, easing: ease });
      } else {
        svg.animate([{ clipPath: "inset(0 100% 0 0)" }, { clipPath: "inset(0 0% 0 0)" }], {
          duration: 480,
          easing: ease,
        });
      }
    }
    let lastIndex;
    return {
      preview(i) {
        if (i == null || i === lastIndex) {
          preview.setAttribute("opacity", 0);
          return;
        }
        const px = x(i),
          py = values[i] == null ? y(bottom) : y(values[i]);
        guide.setAttribute("x1", px);
        guide.setAttribute("x2", px);
        point.setAttribute("cx", px);
        point.setAttribute("cy", py);
        point.style.display = values[i] == null ? "none" : "";
        const bx = px + 144 < width ? px + 11 : Math.max(0, px - 139);
        bubble.setAttribute(
          "transform",
          "translate(" + bx + " " + Math.max(2, Math.min(height - 79, py - 24)) + ")",
        );
        stamp.textContent = weeks[i].week;
        value.textContent = values[i] == null ? "No value" : format(values[i]);
        preview.setAttribute("opacity", 1);
      },
      select(i, glide) {
        preview.setAttribute("opacity", 0);
        for (const node of [line, dot]) node.getAnimations().forEach((a) => a.cancel());
        // Never glide through a gap as if it were an observed point.
        if (
          glide &&
          !reducedMotion.matches &&
          lastIndex != null &&
          values[i] != null &&
          values[lastIndex] != null &&
          Math.abs(dates[i] - dates[lastIndex]) === 7 * DAY
        ) {
          const dx = x(lastIndex) - x(i);
          const dy = y(values[lastIndex]) - y(values[i]);
          for (const node of [dot, line]) {
            node.animate(
              [
                { transform: "translate(" + dx + "px," + (node === dot ? dy : 0) + "px)" },
                { transform: "translate(0,0)" },
              ],
              { duration: 170, easing: ease },
            );
          }
        }
        lastIndex = i;
        line.setAttribute("x1", x(i));
        line.setAttribute("x2", x(i));
        dot.setAttribute("cx", x(i));
        dot.setAttribute("cy", values[i] == null ? y(bottom) : y(values[i]));
        dot.style.display = values[i] == null ? "none" : "";
      },
      closest(e) {
        const pos = e.clientX - svg.getBoundingClientRect().left;
        return dates.reduce((best, _, i) => (Math.abs(x(i) - pos) < Math.abs(x(best) - pos) ? i : best), 0);
      },
    };
  }

  function extractionURL(id) {
    return "https://github.com/nikolas-sapa/epipdf/blob/main/data/extracted/" + encodeURIComponent(id) + ".json";
  }

  function showReport(c, d, i) {
    const w = d.weeks[i],
      prev = d.weeks[i - 1],
      table = el("comparison");
    setText("report-title", c.name + " · " + el("disease-label").textContent);
    setText("report-source", "Source: " + readableSource(w) + " (" + source(w) + ")");
    table.replaceChildren();
    for (const row of [prev, w].filter(Boolean)) {
      const tr = table.insertRow();
      const cell = tr.insertCell();
      const bulletin = row.sources?.[0]?.bulletin;
      if (bulletin) {
        const link = document.createElement("a");
        link.href = extractionURL(bulletin);
        link.target = "_blank";
        link.rel = "noopener";
        link.textContent = row.week + " ↗";
        link.setAttribute("aria-label", "Open extracted rows for " + bulletin);
        cell.append(link);
      } else cell.textContent = row.week;
      tr.insertCell().textContent = format(row.cases_cum);
      tr.insertCell().textContent = format(row.deaths_cum);
    }
    let change = "This is the first available report in this series. There is no earlier total to compare.";
    if (prev) {
      const diff = w.cases_cum - prev.cases_cum;
      const gap = (monday(w.week) - monday(prev.week)) / (7 * DAY) - 1;
      change =
        prev.cases_cum > 0 && w.cases_cum < prev.cases_cum * 0.5
          ? "The bulletin started a new running total here, usually because a new outbreak or reporting period began. It is not a drop in cases."
          : diff === 0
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
    el("extraction").href = extractionURL(id);
    el("report-dialog").showModal();
  }

  let chartObserver;
  function renderDiseaseDetail(c, d, index, seriesEnd) {
    const weeks = d.weeks,
      slider = el("scrub"),
      metric = el("metric"),
      host = el("detail-chart");
    slider.max = weeks.length - 1;
    slider.disabled = weeks.length === 1;
    slider.value = index ?? slider.max;
    el("export").onclick = () => exportSeries(c, d);
    let width, height;
    const rail = slider.parentElement;
    function draw(animate = true) {
      width = host.clientWidth;
      height = host.clientHeight;
      const key = metric.value,
        chart = plot(host, weeks, key, false, animate, seriesEnd);
      setText("metric-label", metric.selectedOptions[0].text);
      function inspect(i, glide = true) {
        const from = +slider.value;
        const direction = i < from ? -1 : 1;
        rail.classList.toggle("glide", glide);
        function update(id, text) {
          if (el(id).textContent === text) return;
          setText(id, text);
          if (glide) enter(el(id), direction * 3);
        }
        slider.value = i;
        const w = weeks[i];
        const weekLabel = "Week " + Number(w.week.slice(-2)) + ", " + w.week.slice(0, 4);
        setText("position", i + 1 + " / " + weeks.length);
        el("prev").disabled = i === 0;
        el("next").disabled = i === weeks.length - 1;
        document.querySelector(".chart-help").textContent =
          weeks.length === 1
            ? key.endsWith("_cum")
              ? "Only one report is available. A dashed flat extension means no newer report is available."
              : "Only one report is available for this series."
            : key.endsWith("_cum")
              ? "Drag to inspect reports. Dashed lines mean no new report that week. \"New count starts\" marks where the bulletin began a new running total, usually a new outbreak."
              : "Drag the slider to see each bulletin. Weeks with no bar had no new cases or no report.";
        rail.style.setProperty(
          "--progress",
          weeks.length === 1 ? "50%" : (100 * i) / (weeks.length - 1) + "%",
        );
        const summary =
          d.disease + ", " + el("metric-label").textContent + ", " + w.week + ", " + format(w[key]);
        slider.setAttribute("aria-valuetext", summary);
        host.setAttribute("aria-label", summary);
        update("p-new", format(w.cases_new));
        update("p-cum", format(w.cases_cum));
        update("p-deaths", format(w.deaths_cum));
        update("p-sources", readableSource(w));
        el("p-sources").href = bulletinURL(w.sources?.[0]?.bulletin);
        el("inspect-report").onclick = () => showReport(c, d, i);
        const wide =
          [w.cases_cum, w.cases_new, w.deaths_cum].some((v) => v >= 1000000) || w.deaths_cum >= 100000;
        document.querySelector(".panel-stats").classList.toggle("wide", wide);
        chart.select(i, glide);
        const readout = key === "deaths_new" ? " · " + format(w.deaths_new) + " deaths added" : "";
        update("week", weekLabel + readout);
      }
      el("prev").onclick = () => inspect(Math.max(0, +slider.value - 1));
      el("next").onclick = () => inspect(Math.min(weeks.length - 1, +slider.value + 1));
      slider.oninput = () => inspect(+slider.value, false);
      host.onpointerdown = (e) => {
        host.setPointerCapture(e.pointerId);
        inspect(chart.closest(e));
      };
      host.onpointerleave = () => chart.preview(null);
      host.onpointermove = (e) => {
        if (host.hasPointerCapture(e.pointerId)) inspect(chart.closest(e), false);
        else if (e.pointerType === "mouse") chart.preview(chart.closest(e));
      };
      inspect(+slider.value, animate);
    }
    metric.onchange = () => draw();
    const sum = el("chart-summary");
    if (sum) {
      const reported = weeks.filter((w) => (w.cases_new || 0) > 0);
      const added = reported.reduce((t, w) => t + w.cases_new, 0);
      const biggest = reported.reduce((b, w) => (!b || w.cases_new > b.cases_new ? w : b), null);
      const wk = (w) => "week " + Number(w.week.slice(-2)) + " of " + w.week.slice(0, 4);
      sum.textContent = !reported.length
        ? "No new cases were reported in this series. Each bar would show new cases in one bulletin."
        : "Each bar is the number of new cases a bulletin reported. " +
          format(reported.length) + " of " + format(weeks.length) + " bulletins reported new cases, " +
          format(added) + " in total. The largest update was " + format(biggest.cases_new) +
          " cases in " + wk(biggest) + ".";
    }
    chartObserver?.disconnect();
    chartObserver = new ResizeObserver(() => {
      if (width !== host.clientWidth || height !== host.clientHeight) draw(false);
    });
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
    setText("ghana-first", format(weeks[0].cases_cum));
    const jump = weeks.reduce(
      (best, w, i) => {
        if (!i || monday(w.week) - monday(weeks[i - 1].week) !== 7 * DAY) return best;
        const rise = w.cases_cum - weeks[i - 1].cases_cum;
        return rise > best.rise ? { i, rise } : best;
      },
      { rise: 0 },
    );
    if (jump.i)
      setText(
        "ghana-change",
        "The largest increase between consecutive weeks came in " +
          weeks[jump.i].week +
          ", when the total rose from " +
          format(weeks[jump.i - 1].cases_cum) +
          " to " +
          format(weeks[jump.i].cases_cum) +
          ".",
      );
    setText(
      "ghana-latest",
      "The last available bulletin in this series lists " + format(weeks.at(-1).cases_cum) + " cases.",
    );
    setText("ghana-peak-cases", format(weeks[peak].cases_cum));
    setText("ghana-peak-deaths", format(Math.max(...weeks.map((w) => w.deaths_cum))));
    setText("ghana-weeks-n", weeks.length + " reports");
    setText("ghana-sparkline", blockSparkline(weeks));
    const host = el("ghana-chart");
    const end = latestWeek(data);
    new ResizeObserver(() => plot(host, weeks, "cases_cum", true, false, end).select(peak)).observe(host);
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
      ty.textContent = it.type === "new_event" ? "Notification" : (it.type || "").replace(/_/g, " ");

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

  function renderBulletinBars(data) {
    var host = el("bulletin-bars");
    if (!host || !data) return;
    var seen = new Set();
    data.countries.forEach(function (country) {
      country.diseases.forEach(function (disease) {
        disease.weeks.forEach(function (week) {
          (week.sources || []).forEach(function (source) {
            seen.add(source.bulletin);
          });
        });
      });
    });
    var counts = {};
    seen.forEach(function (bulletin) {
      var match = /^oew-(\d{4})-w/.exec(bulletin || "");
      if (match) counts[match[1]] = (counts[match[1]] || 0) + 1;
    });
    var years = Object.keys(counts).sort();
    if (!years.length) return;
    var max = Math.max.apply(
      null,
      years.map(function (year) {
        return counts[year];
      }),
    );
    var width = 28;
    host.textContent = years
      .map(function (year) {
        var count = counts[year];
        var filled = Math.max(1, Math.round((count / max) * width));
        return (
          year +
          "  " +
          "▓".repeat(filled) +
          " ".repeat(width - filled) +
          "  " +
          String(count).padStart(2, " ")
        );
      })
      .join("\n");
    var total = years.reduce(function (sum, year) {
      return sum + counts[year];
    }, 0);
    setText(
      "corpus-caption",
      total +
        " bulletins represented in the extracted dataset: " +
        years
          .map(function (year) {
            return counts[year] + " in " + year;
          })
          .join(", ") +
        ".",
    );
  }

  function renderMethod(research, data) {
    renderBulletinBars(data);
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

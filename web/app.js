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
    loadJSON("data/outbreaks.json?v=grove-2"),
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

  function ratioMeter(value, total, width) {
    if (value == null || !total) return "";
    var filled = Math.max(0, Math.min(width, Math.round((value / total) * width)));
    return "█".repeat(filled) + "░".repeat(width - filled);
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
      mark.textContent = meter;
      cell.appendChild(mark);
    }
  }

  function renderLedger(data) {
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

    var gt = a.groundtruth_check;
    setLedgerValue(
      "ledger-groundtruth",
      gt ? gt.passed + " of " + gt.checks + " pass" : "—",
      gt ? ratioMeter(gt.passed, gt.checks, 5) : "",
    );

    setText("ledger-live", L.live_note || "Skipped");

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
    const start = monday(end) - 35 * DAY;
    setText("period", "6 weeks through W" + end.slice(-2) + ", " + end.slice(0, 4));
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
        .filter((w) => monday(w.week) >= start && w.cases_new != null);
      return counts.length ? counts.reduce((sum, w) => sum + Math.max(0, w.cases_new), 0) : null;
    }
    function bandFor(n) {
      return n == null ? 5 : n === 0 ? 0 : n < 100 ? 1 : n < 500 ? 2 : n < 1000 ? 3 : 4;
    }
    const region = svgEl("svg", { width: "100%", height: "100%" });
    const world = add(region, "g"),
      land = add(world, "g"),
      labels = add(world, "g", { class: "labels" });
    // Keep one pin and label in the SVG while panning and zooming.
    const tag = add(region, "g", { class: "tag" });
    const leader = add(tag, "path", { stroke: "#103e30", "stroke-width": 1.5 });
    const badge = add(tag, "rect", { height: 32, rx: 4, fill: "#0a392c" });
    const title = add(tag, "text", { fill: "white" });
    add(tag, "circle", { r: 11, fill: "#00ac6c", "fill-opacity": 0.24 });
    add(tag, "circle", { r: 6, fill: "#008958", stroke: "white", "stroke-width": 2.5 });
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
        { x, y, fill: (addedInWindow(iso, activeDisease) || 0) >= 500 ? "white" : "#193f33", "data-code": iso },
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
        label.setAttribute("fill", n != null && n >= 500 ? "white" : "#193f33");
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
      if (scroll && innerWidth < 900) {
        el("atlas-panel").scrollIntoView();
        picker.focus({ preventScroll: true });
      }
    }
    picker.onchange = () => choose(picker.value);
    document.fonts.ready.then(() => {
      if (tag.style.display === "none") return;
      badgeWidth = title.getComputedTextLength() + 24;
      badge.setAttribute("width", badgeWidth);
      position();
    });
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
    const color = story ? "#77f0b6" : "#00915c";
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
        if (lastKnown && dates[i] - dates[lastKnown.i] > 7 * DAY) {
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
    // Split areas at gaps as well as missing numeric fields.
    let segment = [];
    values.forEach((v, i) => {
      if (v == null) return;
      segment.push([x(i), y(v)]);
      if (values[i + 1] != null && dates[i + 1] - dates[i] === 7 * DAY) return;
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
        { x: keyX + 28, y: 16, class: "chart-key", fill: story ? "#c1e8d7" : "#566f66" },
        "No new report",
      );
    }
    const line = add(svg, "line", { stroke: color, "stroke-dasharray": "3 3", y1: 8, y2: y(bottom) });
    const dot = add(svg, "circle", { r: 5.5, fill: color, stroke: "white", "stroke-width": 2.5 });
    const preview = add(svg, "g", { class: "chart-preview", opacity: 0 });
    const guide = add(preview, "line", { stroke: color, "stroke-dasharray": "2 3", y1: 8, y2: y(bottom) });
    const point = add(preview, "circle", { r: 4.5, fill: color, stroke: "white", "stroke-width": 2 });
    const bubble = add(preview, "g");
    add(bubble, "rect", { width: 128, height: 48, rx: 4, fill: "#0a392c" });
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
    setText("report-source", source(w));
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
              ? "Drag to inspect reports. Dashed flat sections carry forward the last total when no new report is available."
              : "Drag to inspect reports. Missing weeks stay blank; increases are never interpolated.";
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
        update("p-sources", source(w));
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

  const WIRE_TRACE_WEEKS = 24;
  const WIRE_BLOCKS = "▁▂▃▄▅▆▇█";

  function wireTraceSlots(weeks, eventIndex, width) {
    const end = monday(weeks[eventIndex].week);
    const start = end - (width - 1) * 7 * DAY;
    const slots = Array.from({ length: width }, () => null);
    weeks.forEach(function (w) {
      const offset = Math.round((monday(w.week) - start) / (7 * DAY));
      if (offset >= 0 && offset < width) slots[offset] = w;
    });
    return slots;
  }

  function wireScaledTrace(slots, key) {
    const values = slots
      .map((w) => (w ? w[key] : null))
      .filter((v) => v != null);
    const max = values.length ? Math.max.apply(null, values) : null;
    const line = slots
      .map((w) => {
        if (!w) return " ";
        const value = w[key];
        if (value == null) return "·";
        if (value <= 0 || !max) return WIRE_BLOCKS[0];
        const level = Math.max(1, Math.min(7, Math.ceil((value / max) * 7)));
        return WIRE_BLOCKS[level];
      })
      .join("");
    return {
      line: line,
      max: max,
      blankCount: slots.filter((w) => !w).length,
      reports: slots
        .filter(Boolean)
        .map((w) => w.week + " " + (w[key] == null ? "not reported" : format(w[key]))),
    };
  }

  function wireTraceNarrative(label, stats) {
    if (!stats.reports.length) return label + ": no bulletin rows in the window.";
    return (
      label +
      " peak " +
      (stats.max == null ? "not available" : format(stats.max)) +
      ". Reported values by week: " +
      stats.reports.join("; ") +
      ". " +
      stats.blankCount +
      " of " +
      WIRE_TRACE_WEEKS +
      " weekly positions have no bulletin row."
    );
  }

  function wireWindowDelta(slots) {
    const rows = slots.filter((w) => w && w.cases_cum != null);
    if (rows.length < 2) return null;
    const first = rows[0];
    const last = rows[rows.length - 1];
    if (first === last) return null;
    return {
      delta: last.cases_cum - first.cases_cum,
      elapsed: Math.max(1, Math.round((monday(last.week) - monday(first.week)) / (7 * DAY))),
    };
  }

  function renderWire(data, open) {
    var list = el("wire-list");
    if (!list) return;
    list.innerHTML = "";
    var items = (data.feed || []).slice(0, 14);
    if (!items.length) {
      list.innerHTML =
        "<li class='wire-item wire-empty'><span class='wire-text'>No change events detected in the latest bulletins.</span></li>";
      return;
    }
    items.forEach(function (it) {
      const country = data.countries.find((c) => c.iso3 === it.country);
      const series = country?.diseases.find((d) => d.disease === it.disease);
      const eventIndex = series ? series.weeks.findIndex((w) => w.week === it.week) : -1;
      const eventRow = series && eventIndex >= 0 ? series.weeks[eventIndex] : null;

      var li = document.createElement("li");
      li.className = "wire-item";

      var wk = document.createElement("span");
      wk.className = "wire-week";
      wk.textContent = it.week || "";

      var ty = document.createElement("span");
      ty.className = "wire-type " + (it.type || "");
      ty.textContent = it.type === "new_event" ? "Notification" : (it.type || "").replace(/_/g, " ");

      var trace = document.createElement("span");
      trace.className = "wire-trace";
      var reading = document.createElement("span");
      reading.className = "wire-reading";

      if (eventRow) {
        const slots = wireTraceSlots(series.weeks, eventIndex, WIRE_TRACE_WEEKS);
        const newStats = wireScaledTrace(slots, "cases_new");
        const cumStats = wireScaledTrace(slots, "cases_cum");
        const lines = document.createElement("span");
        lines.className = "wire-trace-lines";
        lines.setAttribute("aria-hidden", "true");
        [
          ["N", newStats.line],
          ["C", cumStats.line],
        ].forEach(function (part) {
          const code = document.createElement("code");
          const prefix = document.createElement("span");
          prefix.className = "wire-trace-prefix";
          prefix.textContent = part[0];
          code.appendChild(prefix);
          code.appendChild(document.createTextNode("[" + part[1] + "]"));
          lines.appendChild(code);
        });
        trace.appendChild(lines);

        const meta = document.createElement("span");
        meta.className = "wire-trace-meta";
        meta.setAttribute("aria-hidden", "true");
        meta.textContent =
          WIRE_TRACE_WEEKS +
          "w | N peak " +
          (newStats.max == null ? "—" : format(newStats.max)) +
          " | C peak " +
          (cumStats.max == null ? "—" : format(cumStats.max));
        trace.appendChild(meta);

        const traceSr = document.createElement("span");
        traceSr.className = "sr-only";
        traceSr.textContent =
          WIRE_TRACE_WEEKS +
          "-week series trace ending " +
          it.week +
          ". " +
          wireTraceNarrative("Weekly new cases", newStats) +
          " " +
          wireTraceNarrative("Cumulative cases", cumStats);
        trace.appendChild(traceSr);

        const counts = document.createElement("span");
        counts.className = "wire-counts";
        const countVisible = document.createElement("span");
        countVisible.setAttribute("aria-hidden", "true");
        countVisible.textContent = "C " + format(eventRow.cases_cum) + " | D " + format(eventRow.deaths_cum);
        const countSr = document.createElement("span");
        countSr.className = "sr-only";
        countSr.textContent =
          "At this bulletin row: cumulative cases " +
          (eventRow.cases_cum == null ? "not reported" : format(eventRow.cases_cum)) +
          "; cumulative deaths " +
          (eventRow.deaths_cum == null ? "not reported" : format(eventRow.deaths_cum)) +
          ".";
        counts.appendChild(countVisible);
        counts.appendChild(countSr);
        reading.appendChild(counts);

        const trend = document.createElement("span");
        const delta = wireWindowDelta(slots);
        const visible = document.createElement("span");
        visible.setAttribute("aria-hidden", "true");
        const trendSr = document.createElement("span");
        trendSr.className = "sr-only";
        if (delta) {
          const direction = delta.delta > 0 ? "up" : delta.delta < 0 ? "down" : "flat";
          const arrow = delta.delta > 0 ? "↗" : delta.delta < 0 ? "↘" : "→";
          const signed = (delta.delta > 0 ? "+" : "") + format(delta.delta);
          trend.className = "wire-trend wire-trend-" + direction;
          visible.textContent = arrow + " Δ" + signed + " | " + delta.elapsed + "w";
          trendSr.textContent =
            delta.delta === 0
              ? "Reported cumulative cases were unchanged across the reported window, spanning " +
                delta.elapsed +
                (delta.elapsed === 1 ? " week." : " weeks.")
              : "Reported cumulative cases " +
                (delta.delta > 0 ? "increased" : "decreased") +
                " by " +
                format(Math.abs(delta.delta)) +
                " across the reported window, spanning " +
                delta.elapsed +
                (delta.elapsed === 1 ? " week." : " weeks.");
        } else {
          trend.className = "wire-trend wire-trend-flat";
          visible.textContent = "Δ —";
          trendSr.textContent = "Fewer than two non-null cumulative totals are available in the window.";
        }
        trend.appendChild(visible);
        trend.appendChild(trendSr);
        reading.appendChild(trend);
      } else {
        trace.classList.add("wire-trace-missing");
        trace.textContent = "Exact series row unavailable";
        reading.textContent = "—";
      }

      var tx = document.createElement("span");
      tx.className = "wire-text";
      tx.textContent = it.text || "";

      li.appendChild(wk);
      li.appendChild(ty);
      li.appendChild(trace);
      li.appendChild(reading);
      li.appendChild(tx);
      if (series) {
        const link = document.createElement("button");
        link.type = "button";
        link.className = "wire-action";
        link.textContent = "View series →";
        link.setAttribute(
          "aria-label",
          "View " +
            (country ? country.name : it.country) +
            " " +
            diseaseDisplay(it.disease) +
            " series at " +
            it.week,
        );
        link.onclick = () => open(it.country, it.disease, eventIndex < 0 ? undefined : eventIndex);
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

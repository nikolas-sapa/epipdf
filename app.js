"use strict";

const DATA_URL = "data/outbreaks.json";
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const TRAILING_WEEKS = 6;
const FEED_VISIBLE_LIMIT = 8;
const GEOJSON_SOURCES = [
  "https://cdn.jsdelivr.net/gh/codeforgermany/click_that_hood@main/public/data/africa.geojson",
  "https://cdn.jsdelivr.net/gh/nvkelso/natural-earth-vector@master/geojson/ne_110m_admin_0_countries.geojson",
  "https://cdn.jsdelivr.net/gh/johan/world.geo.json@master/countries.geo.json",
  "data/africa.geojson"
];

const AFRICA_ISO3 = new Set([
  "DZA", "AGO", "BEN", "BWA", "BFA", "BDI", "CPV", "CMR", "CAF", "TCD",
  "COM", "COG", "COD", "CIV", "DJI", "EGY", "GNQ", "ERI", "SWZ", "ETH",
  "GAB", "GMB", "GHA", "GIN", "GNB", "KEN", "LSO", "LBR", "LBY", "MDG",
  "MWI", "MLI", "MRT", "MUS", "MAR", "MOZ", "NAM", "NER", "NGA", "RWA",
  "STP", "SEN", "SYC", "SLE", "SOM", "ZAF", "SSD", "SDN", "TZA", "TGO",
  "TUN", "UGA", "ZMB", "ZWE", "ESH", "REU", "MYT"
]);

const AFRICA_NAME_TO_ISO3 = {
  "Algeria": "DZA",
  "Angola": "AGO",
  "Benin": "BEN",
  "Botswana": "BWA",
  "Burkina Faso": "BFA",
  "Burundi": "BDI",
  "Cape Verde": "CPV",
  "Cabo Verde": "CPV",
  "Cameroon": "CMR",
  "Central African Republic": "CAF",
  "Chad": "TCD",
  "Comoros": "COM",
  "Congo": "COG",
  "Republic of Congo": "COG",
  "DR Congo": "COD",
  "Democratic Republic of the Congo": "COD",
  "Democratic Republic of Congo": "COD",
  "Ivory Coast": "CIV",
  "Cote d'Ivoire": "CIV",
  "Côte d'Ivoire": "CIV",
  "Djibouti": "DJI",
  "Egypt": "EGY",
  "Equatorial Guinea": "GNQ",
  "Eritrea": "ERI",
  "Eswatini": "SWZ",
  "Swaziland": "SWZ",
  "Ethiopia": "ETH",
  "Gabon": "GAB",
  "Gambia": "GMB",
  "Ghana": "GHA",
  "Guinea": "GIN",
  "Guinea-Bissau": "GNB",
  "Kenya": "KEN",
  "Lesotho": "LSO",
  "Liberia": "LBR",
  "Libya": "LBY",
  "Madagascar": "MDG",
  "Malawi": "MWI",
  "Mali": "MLI",
  "Mauritania": "MRT",
  "Mauritius": "MUS",
  "Morocco": "MAR",
  "Mozambique": "MOZ",
  "Namibia": "NAM",
  "Niger": "NER",
  "Nigeria": "NGA",
  "Rwanda": "RWA",
  "Sao Tome and Principe": "STP",
  "Senegal": "SEN",
  "Seychelles": "SYC",
  "Sierra Leone": "SLE",
  "Somalia": "SOM",
  "South Africa": "ZAF",
  "South Sudan": "SSD",
  "Sudan": "SDN",
  "Tanzania": "TZA",
  "United Republic of Tanzania": "TZA",
  "Togo": "TGO",
  "Tunisia": "TUN",
  "Uganda": "UGA",
  "Western Sahara": "ESH",
  "Zambia": "ZMB",
  "Zimbabwe": "ZWE",
  "La Reunion": "REU",
  "Réunion": "REU",
  "Mayotte": "MYT"
};

const NAME_ISO_LOOKUP = Object.fromEntries(
  Object.entries(AFRICA_NAME_TO_ISO3).map(([name, iso]) => [normalizeName(name), iso])
);

const state = {
  data: null,
  countriesByIso: new Map(),
  metricsByIso: new Map(),
  maxIntensity: 0,
  latestWeek: null,
  map: null,
  geoLayer: null,
  markerLayer: null,
  countryLayers: new Map(),
  selectedIso: null,
  selectedCountryName: null,
  selectedDisease: null,
  showDeaths: true,
  charts: {
    detail: null,
    ghana: null
  }
};

const els = {};

document.addEventListener("DOMContentLoaded", () => {
  cacheElements();
  wireEvents();
  loadOutbreakData();
  initMap();
  window.addEventListener("resize", debounce(handleResize, 140));
});

function cacheElements() {
  Object.assign(els, {
    datasetStatus: document.getElementById("dataset-status"),
    dataError: document.getElementById("data-error"),
    summaryCountries: document.getElementById("summary-countries"),
    summaryDiseases: document.getElementById("summary-diseases"),
    summaryWeek: document.getElementById("summary-week"),
    agreementRing: document.getElementById("agreement-ring"),
    auditAgreement: document.getElementById("audit-agreement"),
    auditCells: document.getElementById("audit-cells"),
    auditFlagged: document.getElementById("audit-flagged"),
    auditGroundtruth: document.getElementById("audit-groundtruth"),
    auditGroundtruthLabel: document.getElementById("audit-groundtruth-label"),
    auditBulletins: document.getElementById("audit-bulletins"),
    auditGenerated: document.getElementById("audit-generated"),
    mapNote: document.getElementById("map-note"),
    mapError: document.getElementById("map-error"),
    countryEmpty: document.getElementById("country-empty"),
    countryContent: document.getElementById("country-content"),
    countryName: document.getElementById("country-name"),
    countryNewCases: document.getElementById("country-new-cases"),
    countryCumCases: document.getElementById("country-cum-cases"),
    countryCumDeaths: document.getElementById("country-cum-deaths"),
    diseaseTabs: document.getElementById("disease-tabs"),
    deathsToggle: document.getElementById("deaths-toggle"),
    detailChart: document.getElementById("detail-chart"),
    countrySources: document.getElementById("country-sources"),
    clearSelection: document.getElementById("clear-selection"),
    ghanaNarrative: document.getElementById("ghana-narrative"),
    ghanaWeeks: document.getElementById("ghana-weeks"),
    ghanaTotal: document.getElementById("ghana-total"),
    ghanaDeaths: document.getElementById("ghana-deaths"),
    ghanaChart: document.getElementById("ghana-chart"),
    feedList: document.getElementById("feed-list")
  });
}

function wireEvents() {
  els.clearSelection.addEventListener("click", () => {
    state.selectedIso = null;
    state.selectedCountryName = null;
    state.selectedDisease = null;
    renderCountryPanel();
    applySelectedCountryStyle();
    els.mapNote.textContent = "Click a country for the disease-level curve.";
  });

  els.deathsToggle.addEventListener("change", event => {
    state.showDeaths = event.target.checked;
    if (state.selectedIso) {
      renderCountryPanel();
    }
  });

  els.diseaseTabs.addEventListener("click", event => {
    const button = event.target.closest("[data-disease]");
    if (!button) return;
    state.selectedDisease = button.dataset.disease;
    renderCountryPanel();
  });
}

async function loadOutbreakData() {
  try {
    const response = await fetch(DATA_URL, { cache: "no-store" });
    if (!response.ok) {
      throw new Error(`Dataset request failed with HTTP ${response.status}`);
    }

    const raw = await response.json();
    state.data = normalizeDataset(raw);
    buildDataIndexes();
    renderSummary();
    renderAuditPanel();
    renderFeed();
    renderGhanaSpotlight();
    refreshMapData();

    if (state.countriesByIso.has("GHA")) {
      selectCountry("GHA", "Ghana");
    }

    setDatasetStatus("ready");
  } catch (error) {
    console.error(error);
    showDataError();
    renderSummary();
    renderAuditPanel();
    renderFeed();
    renderGhanaSpotlight();
    refreshMapData();
    setDatasetStatus("error");
  }
}

function normalizeDataset(raw) {
  const source = raw && typeof raw === "object" ? raw : {};
  const countries = asArray(source.countries)
    .map(country => normalizeCountry(country))
    .filter(country => country.iso3);

  return {
    meta: source.meta && typeof source.meta === "object" ? source.meta : {},
    countries,
    feed: asArray(source.feed).map(item => normalizeFeedItem(item)).filter(Boolean)
  };
}

function normalizeCountry(country) {
  if (!country || typeof country !== "object") {
    return { iso3: "", name: "Unknown country", diseases: [] };
  }

  const iso3 = normalizeIso(country.iso3);
  return {
    iso3,
    name: stringValue(country.name) || iso3 || "Unknown country",
    diseases: asArray(country.diseases).map(disease => normalizeDisease(disease)).filter(Boolean)
  };
}

function normalizeDisease(disease) {
  if (!disease || typeof disease !== "object") return null;
  return {
    disease: (stringValue(disease.disease) || "unknown disease").toLowerCase(),
    weeks: asArray(disease.weeks).map(week => normalizeWeek(week)).filter(Boolean).sort(compareWeeks)
  };
}

function normalizeWeek(week) {
  if (!week || typeof week !== "object") return null;
  return {
    week: stringValue(week.week),
    cases_new: numberOrNull(week.cases_new),
    cases_cum: numberOrNull(week.cases_cum),
    deaths_new: numberOrNull(week.deaths_new),
    deaths_cum: numberOrNull(week.deaths_cum),
    sources: asArray(week.sources)
      .filter(source => source && typeof source === "object")
      .map(source => ({
        bulletin: stringValue(source.bulletin),
        page: numberOrNull(source.page)
      }))
  };
}

function normalizeFeedItem(item) {
  if (!item || typeof item !== "object") return null;
  return {
    type: (stringValue(item.type) || "event").toLowerCase(),
    country: normalizeIso(item.country) || stringValue(item.country),
    disease: (stringValue(item.disease) || "disease").toLowerCase(),
    week: stringValue(item.week),
    text: stringValue(item.text)
  };
}

function buildDataIndexes() {
  state.countriesByIso = new Map();
  state.metricsByIso = new Map();
  state.maxIntensity = 0;
  state.latestWeek = null;

  for (const country of state.data?.countries || []) {
    state.countriesByIso.set(country.iso3, country);
    const metrics = computeCountryMetrics(country);
    state.metricsByIso.set(country.iso3, metrics);
    if (metrics.totalNew !== null) {
      state.maxIntensity = Math.max(state.maxIntensity, metrics.totalNew);
    }
    if (metrics.latestWeekKey > (state.latestWeek?.key || 0)) {
      state.latestWeek = { key: metrics.latestWeekKey, week: metrics.latestWeek };
    }
  }
}

function computeCountryMetrics(country) {
  let totalNew = 0;
  let hasCaseValue = false;
  let latestWeekKey = 0;
  let latestWeek = null;
  let activeSeries = 0;
  let reportingSeries = 0;

  for (const disease of country.diseases) {
    for (const week of disease.weeks) {
      const key = weekSortValue(week.week);
      if (hasAnyNumericValue(week) && key >= latestWeekKey) {
        latestWeekKey = key;
        latestWeek = week.week;
      }
    }
  }

  if (!latestWeekKey) {
    return {
      totalNew: null,
      latestWeek,
      latestWeekKey,
      activeSeries,
      reportingSeries,
      diseaseCount: country.diseases.length
    };
  }

  for (const disease of country.diseases) {
    const trailingWeeks = trailingSeriesWeeks(disease.weeks);
    const caseValues = trailingWeeks
      .map(week => week.cases_new)
      .filter(value => value !== null && value !== undefined);
    if (!caseValues.length) continue;

    hasCaseValue = true;
    reportingSeries += 1;
    const seriesNew = caseValues.reduce((sum, value) => sum + Math.max(0, value), 0);
    totalNew += seriesNew;
    if (seriesNew > 0) activeSeries += 1;
  }

  return {
    totalNew: hasCaseValue ? totalNew : null,
    latestWeek,
    latestWeekKey,
    activeSeries,
    reportingSeries,
    diseaseCount: country.diseases.length
  };
}

function trailingSeriesWeeks(weeks) {
  const sortedWeeks = [...(weeks || [])].sort(compareWeeks);
  const validWeeks = sortedWeeks.filter(week => parseIsoWeek(week.week));
  if (!validWeeks.length) return sortedWeeks.slice(-TRAILING_WEEKS);

  const firstWeek = validWeeks[0]?.week;
  const latestValue = weekSortValue(validWeeks[validWeeks.length - 1].week);
  const windowStart = latestValue - ((TRAILING_WEEKS - 1) * WEEK_MS);
  return validWeeks.filter(week => {
    const value = weekSortValue(week.week);
    const withinWindow = value >= windowStart && value <= latestValue;
    const seedLikeBaseline = week.week === firstWeek && week.cases_new !== null && week.cases_new === week.cases_cum;
    return withinWindow && !seedLikeBaseline;
  });
}

function renderSummary() {
  const countries = state.data?.countries || [];
  const diseaseNames = new Set();

  for (const country of countries) {
    for (const disease of country.diseases) {
      diseaseNames.add(disease.disease);
    }
  }

  els.summaryCountries.textContent = countries.length ? formatNumber(countries.length) : "—";
  els.summaryDiseases.textContent = diseaseNames.size ? formatNumber(diseaseNames.size) : "—";
  els.summaryWeek.textContent = state.latestWeek?.week ? formatWeekShort(state.latestWeek.week) : "—";
}

function renderAuditPanel() {
  const meta = state.data?.meta || {};
  const audit = meta.audit && typeof meta.audit === "object" ? meta.audit : {};
  const groundtruth = audit.groundtruth_check && typeof audit.groundtruth_check === "object" ? audit.groundtruth_check : {};
  const agreement = normalizePercent(numberOrNull(audit.agreement_pct));
  const groundtruthMatch = normalizePercent(numberOrNull(groundtruth.match_pct));
  const cellsTotal = numberOrNull(audit.cells_total);
  const flagged = numberOrNull(audit.flagged);
  const auditPending = (cellsTotal || 0) === 0 && (agreement || 0) === 0 && (flagged || 0) === 0 && (groundtruthMatch || 0) === 0;

  els.auditCells.textContent = auditPending ? "Pending" : formatNullableNumber(cellsTotal);
  els.auditFlagged.textContent = auditPending ? "Pending" : formatNullableNumber(flagged);

  if (agreement === null || agreement === 0) {
    els.auditAgreement.textContent = "Pending";
    els.agreementRing.style.setProperty("--agreement", "0%");
  } else {
    els.auditAgreement.textContent = formatPercent(agreement);
    els.agreementRing.style.setProperty("--agreement", `${clamp(agreement, 0, 100)}%`);
  }

  if (groundtruthMatch === null || groundtruthMatch === 0) {
    els.auditGroundtruth.textContent = "Pending";
    els.auditGroundtruthLabel.textContent = "ground-truth check";
  } else {
    els.auditGroundtruth.textContent = `${formatPercent(groundtruthMatch)} match`;
    els.auditGroundtruthLabel.textContent = `${stringValue(groundtruth.disease) || "disease"} ground-truth check`;
  }

  els.auditBulletins.textContent = `Bulletins processed: ${formatNullableNumber(meta.bulletins_processed)}`;
  els.auditGenerated.textContent = `Generated: ${formatTimestamp(meta.generated)}`;
}

async function initMap() {
  if (!window.L) {
    showMapError("Leaflet failed to load from the CDN.");
    return;
  }

  state.map = L.map("africa-map", {
    preferCanvas: true,
    zoomControl: true,
    scrollWheelZoom: false,
    doubleClickZoom: true,
    minZoom: 2.75,
    maxZoom: 7,
    zoomSnap: 0.25,
    zoomDelta: 0.5,
    worldCopyJump: false
  }).setView([2, 18], 3);

  L.tileLayer("https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png", {
    attribution: "&copy; OpenStreetMap contributors &copy; CARTO",
    subdomains: "abcd",
    maxZoom: 7,
    opacity: 0.34,
    detectRetina: true
  }).addTo(state.map);

  try {
    const africaGeoJson = await loadAfricaGeoJson();
    state.geoLayer = L.geoJSON(africaGeoJson, {
      style: feature => styleForFeature(feature),
      onEachFeature: onEachCountryFeature
    }).addTo(state.map);

    const bounds = state.geoLayer.getBounds();
    if (bounds.isValid()) {
      state.map.fitBounds(bounds, { padding: [12, 12] });
      state.map.setMaxBounds(bounds.pad(0.38));
    }

    refreshMapData();
    window.setTimeout(() => state.map && state.map.invalidateSize(), 120);
  } catch (error) {
    console.error(error);
    showMapError("African country geometry failed to load.");
  }
}

async function loadAfricaGeoJson() {
  let lastError = null;

  for (const url of GEOJSON_SOURCES) {
    try {
      const response = await fetch(url, { mode: "cors" });
      if (!response.ok) {
        throw new Error(`GeoJSON request failed with HTTP ${response.status}`);
      }
      const geojson = await response.json();
      const features = asArray(geojson.features).filter(feature => {
        const iso = getFeatureIso(feature);
        if (iso) return AFRICA_ISO3.has(iso);
        return feature?.properties?.CONTINENT === "Africa";
      });

      if (features.length >= 40) {
        return { type: "FeatureCollection", features };
      }
      throw new Error(`GeoJSON source yielded only ${features.length} African features`);
    } catch (error) {
      lastError = error;
    }
  }

  throw lastError || new Error("No GeoJSON source available");
}

function onEachCountryFeature(feature, layer) {
  const iso = getFeatureIso(feature);
  const name = getFeatureName(feature, iso);

  if (iso) {
    state.countryLayers.set(iso, layer);
  }

  layer.bindTooltip(buildCountryTooltip(iso, name), {
    className: "country-tooltip",
    sticky: true,
    direction: "auto",
    opacity: 1
  });

  layer.on({
    mouseover: () => {
      layer.setStyle({
        weight: 2.1,
        color: "#aee7ff",
        fillOpacity: iso === state.selectedIso ? 0.95 : 0.88
      });
      if (!L.Browser.ie && typeof layer.bringToFront === "function") {
        layer.bringToFront();
      }
    },
    mouseout: () => {
      layer.setStyle(styleForFeature(feature));
    },
    click: () => {
      if (iso) selectCountry(iso, name);
    }
  });
}

function refreshMapData() {
  if (!state.geoLayer) return;

  state.geoLayer.eachLayer(layer => {
    const feature = layer.feature;
    const iso = getFeatureIso(feature);
    const name = getFeatureName(feature, iso);
    layer.setStyle(styleForFeature(feature));
    if (layer.getTooltip()) {
      layer.setTooltipContent(buildCountryTooltip(iso, name));
    }
  });

  renderCountryMarkers();
  applySelectedCountryStyle();
}

function renderCountryMarkers() {
  if (!state.map || !state.geoLayer || !window.L) return;

  if (state.markerLayer) {
    state.map.removeLayer(state.markerLayer);
    state.markerLayer = null;
  }

  const markers = [];
  state.geoLayer.eachLayer(layer => {
    const iso = getFeatureIso(layer.feature);
    const metric = iso ? state.metricsByIso.get(iso) : null;
    if (!iso || !metric || metric.totalNew === null || metric.totalNew <= 0) return;

    const center = layer.getBounds().getCenter();
    const marker = L.circleMarker(center, {
      radius: radiusForIntensity(metric.totalNew),
      color: "rgba(255, 255, 255, 0.78)",
      weight: 1,
      fillColor: "#8fe8ff",
      fillOpacity: 0.68,
      interactive: true,
      bubblingMouseEvents: false
    });

    marker.bindTooltip(buildCountryTooltip(iso, getFeatureName(layer.feature, iso)), {
      className: "country-tooltip",
      sticky: true,
      direction: "auto",
      opacity: 1
    });
    marker.on("click", () => selectCountry(iso, getFeatureName(layer.feature, iso)));
    markers.push(marker);
  });

  if (markers.length) {
    state.markerLayer = L.layerGroup(markers).addTo(state.map);
  }
}

function selectCountry(iso, fallbackName) {
  const normalizedIso = normalizeIso(iso);
  if (!normalizedIso) return;

  const country = state.countriesByIso.get(normalizedIso);
  state.selectedIso = normalizedIso;
  state.selectedCountryName = country?.name || fallbackName || normalizedIso;

  const availableDiseases = country?.diseases?.filter(disease => disease.weeks.length) || [];
  if (!availableDiseases.some(disease => disease.disease === state.selectedDisease)) {
    state.selectedDisease = pickDefaultDisease(availableDiseases)?.disease || null;
  }

  els.mapNote.textContent = `${state.selectedCountryName} selected. Click another country to compare.`;
  renderCountryPanel();
  applySelectedCountryStyle();
}

function renderCountryPanel() {
  if (!state.selectedIso) {
    els.countryEmpty.classList.remove("hidden");
    els.countryContent.classList.add("hidden");
    return;
  }

  els.countryEmpty.classList.add("hidden");
  els.countryContent.classList.remove("hidden");
  els.countryName.textContent = state.selectedCountryName || state.selectedIso;

  const country = state.countriesByIso.get(state.selectedIso);
  const diseases = country?.diseases?.filter(disease => disease.weeks.length) || [];

  if (!diseases.length) {
    els.countryNewCases.textContent = "—";
    els.countryCumCases.textContent = "—";
    els.countryCumDeaths.textContent = "—";
    els.diseaseTabs.innerHTML = "";
    els.countrySources.textContent = "No extracted disease series is available for this country yet.";
    renderChartMessage("detail", "No extracted disease series for this country.");
    return;
  }

  const selectedDisease = diseases.find(disease => disease.disease === state.selectedDisease) || pickDefaultDisease(diseases);
  state.selectedDisease = selectedDisease.disease;

  renderDiseaseTabs(diseases);
  renderCountryStats(selectedDisease);
  renderTimeSeriesChart("detail", selectedDisease, { showDeaths: state.showDeaths });
  renderSourceLine(selectedDisease);
}

function renderDiseaseTabs(diseases) {
  els.diseaseTabs.innerHTML = diseases.map(disease => {
    const active = disease.disease === state.selectedDisease;
    return `<button class="disease-tab${active ? " is-active" : ""}" type="button" role="tab" aria-selected="${active}" data-disease="${escapeHtml(disease.disease)}">${escapeHtml(formatDiseaseName(disease.disease))}</button>`;
  }).join("");
}

function renderCountryStats(disease) {
  const latestAny = findLast(disease.weeks, week => hasAnyNumericValue(week)) || disease.weeks[disease.weeks.length - 1];
  const latestCase = findLast(disease.weeks, week => week.cases_new !== null || week.cases_cum !== null) || latestAny;
  const latestDeaths = findLast(disease.weeks, week => week.deaths_cum !== null || week.deaths_new !== null) || latestAny;

  els.countryNewCases.textContent = formatNullableNumber(latestCase?.cases_new);
  els.countryCumCases.textContent = formatNullableNumber(latestCase?.cases_cum ?? sumKnown(disease.weeks.map(week => week.cases_new)));
  els.countryCumDeaths.textContent = formatNullableNumber(latestDeaths?.deaths_cum ?? sumKnown(disease.weeks.map(week => week.deaths_new)));
}

function renderSourceLine(disease) {
  const sourcedWeek = findLast(disease.weeks, week => week.sources.length) || null;
  if (!sourcedWeek) {
    els.countrySources.textContent = "Source references unavailable for this series.";
    return;
  }

  const sourceText = sourcedWeek.sources
    .map(source => {
      const bulletin = source.bulletin || "unknown bulletin";
      return source.page === null ? bulletin : `${bulletin}, p. ${formatNumber(source.page)}`;
    })
    .join(" · ");

  els.countrySources.textContent = `Sources: ${sourceText} · ${formatWeekLong(sourcedWeek.week)}`;
}

function applySelectedCountryStyle() {
  if (!state.geoLayer) return;
  state.geoLayer.eachLayer(layer => {
    layer.setStyle(styleForFeature(layer.feature));
  });
}

function styleForFeature(feature) {
  const iso = getFeatureIso(feature);
  const metric = iso ? state.metricsByIso.get(iso) : null;
  const value = metric?.totalNew ?? null;
  const selected = iso && iso === state.selectedIso;

  return {
    fillColor: colorForIntensity(value),
    fillOpacity: selected ? 0.96 : value === null ? 0.5 : value === 0 ? 0.68 : 0.82,
    color: selected ? "#e6fbff" : value === null ? "rgba(104, 124, 153, 0.38)" : value === 0 ? "rgba(127, 144, 168, 0.46)" : "rgba(141, 199, 255, 0.48)",
    weight: selected ? 2.2 : 0.85,
    opacity: selected ? 1 : 0.86
  };
}

function colorForIntensity(value) {
  if (value === null || value === undefined) return "#101827";
  if (value <= 0) return "#1b2638";

  const scaleMax = Math.max(10, state.maxIntensity || 0);
  const t = clamp(Math.log1p(value) / Math.log1p(scaleMax), 0, 1);
  if (t < 0.56) {
    return interpolateHex("#17263f", "#006bff", t / 0.56);
  }
  return interpolateHex("#006bff", "#67e8f9", (t - 0.56) / 0.44);
}

function radiusForIntensity(value) {
  const scaleMax = Math.max(10, state.maxIntensity || 0);
  const t = clamp(Math.log1p(value) / Math.log1p(scaleMax), 0, 1);
  return 4.5 + t * 8;
}

function buildCountryTooltip(iso, fallbackName) {
  const country = iso ? state.countriesByIso.get(iso) : null;
  const metric = iso ? state.metricsByIso.get(iso) : null;
  const name = country?.name || fallbackName || iso || "Unknown country";

  if (!metric || metric.totalNew === null) {
    return `<span class="tooltip-title">${escapeHtml(name)}</span><span class="tooltip-row">No extracted series yet</span>`;
  }

  const diseaseLabel = metric.activeSeries === 1 ? "disease series" : "disease series";
  const weekText = metric.latestWeek ? ` · latest ${escapeHtml(formatWeekShort(metric.latestWeek))}` : "";
  return `<span class="tooltip-title">${escapeHtml(name)}</span><span class="tooltip-row"><strong>${escapeHtml(formatNumber(metric.totalNew))}</strong> new cases · trailing 6 weeks</span><span class="tooltip-row">${escapeHtml(String(metric.activeSeries))} active ${diseaseLabel}${weekText}</span>`;
}

function renderGhanaSpotlight() {
  const ghana = state.countriesByIso.get("GHA");
  const cholera = ghana?.diseases?.find(disease => disease.disease === "cholera" && disease.weeks.length);

  if (!cholera) {
    els.ghanaNarrative.textContent = "Ghana cholera series is not present in the current dataset. The section will populate automatically when extraction output lands.";
    els.ghanaWeeks.textContent = "—";
    els.ghanaTotal.textContent = "—";
    els.ghanaDeaths.textContent = "—";
    renderChartMessage("ghana", "Ghana cholera series unavailable.");
    return;
  }

  const weeks = cholera.weeks;
  const first = weeks.find(week => hasAnyNumericValue(week)) || weeks[0];
  const last = findLast(weeks, week => hasAnyNumericValue(week)) || weeks[weeks.length - 1];
  const totalCases = last?.cases_cum ?? sumKnown(weeks.map(week => week.cases_new));
  const totalDeaths = last?.deaths_cum ?? sumKnown(weeks.map(week => week.deaths_new));

  const firstCases = first?.cases_new;
  const sentenceOne = firstCases === null || firstCases === undefined
    ? `Ghana's cholera outbreak re-entered the official record in ${formatWeekLong(first?.week)}, although the first weekly increment is missing.`
    : `Ghana's cholera outbreak re-entered the official record in ${formatWeekLong(first?.week)}, when ${formatNumber(firstCases)} new ${pluralize(firstCases, "case", "cases")} ${Math.abs(firstCases) === 1 ? "was" : "were"} reported.`;

  const sentenceTwo = totalCases === null
    ? `By ${formatWeekLong(last?.week)}, the cumulative total was still missing from the extracted table.`
    : `By ${formatWeekLong(last?.week)}, the reconstructed series reached ${formatNumber(totalCases)} cumulative ${pluralize(totalCases, "case", "cases")}${totalDeaths === null ? "" : ` and ${formatNumber(totalDeaths)} recorded ${pluralize(totalDeaths, "death", "deaths")}`}.`;

  const sentenceThree = "The reconstruction turns scattered PDF tables into a curve that can be checked, compared, and acted on.";
  els.ghanaNarrative.textContent = `${sentenceOne} ${sentenceTwo} ${sentenceThree}`;

  els.ghanaWeeks.textContent = formatNumber(weeks.length);
  els.ghanaTotal.textContent = formatNullableNumber(totalCases);
  els.ghanaDeaths.textContent = formatNullableNumber(totalDeaths);

  renderTimeSeriesChart("ghana", cholera, { showDeaths: false });
}

function renderFeed() {
  const feed = [...(state.data?.feed || [])].sort((a, b) => weekSortValue(b.week) - weekSortValue(a.week));
  els.feedList.classList.remove("is-truncated");

  if (!feed.length) {
    els.feedList.innerHTML = `<div class="feed-empty">No feed events in the current dataset.</div>`;
    return;
  }

  const visibleFeed = feed.slice(0, FEED_VISIBLE_LIMIT);
  els.feedList.classList.toggle("is-truncated", feed.length > visibleFeed.length);
  els.feedList.innerHTML = visibleFeed.map(item => {
    const type = sanitizeType(item.type);
    const typeLabel = type.replace(/_/g, " ");
    const country = state.countriesByIso.get(item.country)?.name || item.country || "Unknown country";
    const disease = formatDiseaseName(item.disease);
    const week = item.week ? formatWeekLong(item.week) : "week unavailable";

    return `
      <article class="feed-item">
        <span class="feed-marker feed-marker-${escapeHtml(type)}" aria-hidden="true"></span>
        <div class="feed-main">
          <div class="feed-meta">
            <span>${escapeHtml(country)}</span>
            <span aria-hidden="true">·</span>
            <span>${escapeHtml(disease)}</span>
          </div>
          <p class="feed-text">${escapeHtml(item.text || "No description provided.")}</p>
        </div>
        <div class="feed-side">
          <span class="feed-type feed-type-${escapeHtml(type)}">${escapeHtml(typeLabel)}</span>
          <span class="feed-week">${escapeHtml(week)}</span>
        </div>
      </article>`;
  }).join("");
}

function buildChartWeeks(weeks) {
  const sortedWeeks = [...(weeks || [])].sort(compareWeeks);
  const validWeeks = [];
  const invalidWeeks = [];

  for (const week of sortedWeeks) {
    if (parseIsoWeek(week.week)) validWeeks.push(week);
    else invalidWeeks.push(week);
  }

  if (validWeeks.length < 2) return sortedWeeks;

  const weeksByKey = new Map();
  for (const week of validWeeks) {
    const key = parseIsoWeek(week.week)?.key;
    if (key && !weeksByKey.has(key)) weeksByKey.set(key, week);
  }

  const firstValue = weekSortValue(validWeeks[0].week);
  const lastValue = weekSortValue(validWeeks[validWeeks.length - 1].week);
  const weekCount = Math.max(1, Math.round((lastValue - firstValue) / WEEK_MS) + 1);
  const filledWeeks = [];
  const cursor = new Date(firstValue);

  for (let index = 0; index < weekCount; index += 1) {
    const key = weekKeyFromDate(cursor);
    filledWeeks.push(weeksByKey.get(key) || createMissingChartWeek(key));
    cursor.setUTCDate(cursor.getUTCDate() + 7);
  }

  return filledWeeks.concat(invalidWeeks);
}

function createMissingChartWeek(week) {
  return {
    week,
    cases_new: null,
    cases_cum: null,
    deaths_new: null,
    deaths_cum: null,
    sources: []
  };
}

function hasLongFlatSegment(weeks, minimumLength = 4) {
  let runLength = 0;
  let previousValue = null;

  for (const week of [...(weeks || [])].sort(compareWeeks)) {
    const value = week.cases_cum;
    if (value === null || value === undefined) {
      runLength = 0;
      previousValue = null;
      continue;
    }

    runLength = previousValue !== null && value === previousValue ? runLength + 1 : 1;
    if (runLength >= minimumLength) return true;
    previousValue = value;
  }

  return false;
}

function firstPeakIndex(values) {
  let peakIndex = -1;
  let peakValue = null;

  values.forEach((value, index) => {
    if (value === null || value === undefined) return;
    if (peakValue === null || value > peakValue) {
      peakValue = value;
      peakIndex = index;
    }
  });

  return { peakIndex, peakValue };
}

function renderTimeSeriesChart(chartKey, disease, options = {}) {
  const container = chartKey === "detail" ? els.detailChart : els.ghanaChart;
  if (!window.echarts) {
    renderChartFallback(container, "Chart library unavailable. Check CDN access.");
    return;
  }

  const chart = getChart(chartKey, container);
  if (!chart) return;

  const sourceWeeks = disease?.weeks || [];
  if (!sourceWeeks.length || !sourceWeeks.some(hasAnyNumericValue)) {
    showChartMessage(chart, "No numeric weekly values available.");
    return;
  }

  const weeks = buildChartWeeks(sourceWeeks);
  const showDeaths = Boolean(options.showDeaths) && weeks.some(week => week.deaths_new !== null || week.deaths_cum !== null);
  const showGapNote = hasLongFlatSegment(sourceWeeks);
  const labels = weeks.map(week => formatWeekShort(week.week));
  const cumulativeCases = weeks.map(week => week.cases_cum);
  const series = [
    {
      name: "New cases",
      type: "bar",
      yAxisIndex: 0,
      data: weeks.map(week => week.cases_new),
      barMaxWidth: 26,
      itemStyle: {
        color: {
          type: "linear",
          x: 0,
          y: 0,
          x2: 0,
          y2: 1,
          colorStops: [
            { offset: 0, color: "#42a5ff" },
            { offset: 1, color: "#006bff" }
          ]
        },
        borderRadius: [6, 6, 2, 2]
      },
      emphasis: {
        itemStyle: { color: "#8fc2ff" }
      }
    },
    {
      name: "Cumulative cases",
      type: "line",
      yAxisIndex: 0,
      data: cumulativeCases,
      smooth: 0.32,
      symbol: "circle",
      symbolSize: 6,
      connectNulls: false,
      lineStyle: {
        width: 3,
        color: "#67e8f9"
      },
      itemStyle: {
        color: "#67e8f9",
        borderColor: "#07101d",
        borderWidth: 2
      },
      areaStyle: {
        color: {
          type: "linear",
          x: 0,
          y: 0,
          x2: 0,
          y2: 1,
          colorStops: [
            { offset: 0, color: "rgba(103, 232, 249, 0.13)" },
            { offset: 1, color: "rgba(103, 232, 249, 0)" }
          ]
        }
      }
    }
  ];

  const cumulativePeak = firstPeakIndex(cumulativeCases);
  if (chartKey === "ghana" && cumulativePeak.peakIndex >= 0) {
    series[1].markPoint = {
      symbol: "circle",
      symbolSize: 9,
      itemStyle: {
        color: "#eafcff",
        borderColor: "#67e8f9",
        borderWidth: 2,
        shadowColor: "rgba(103, 232, 249, 0.55)",
        shadowBlur: 10
      },
      label: {
        show: true,
        position: "top",
        distance: 9,
        formatter: params => `Peak ${formatNumber(params.value)}`,
        color: "#dff9ff",
        backgroundColor: "rgba(5, 10, 19, 0.88)",
        borderColor: "rgba(103, 232, 249, 0.26)",
        borderWidth: 1,
        borderRadius: 7,
        padding: [4, 7],
        fontSize: 11,
        fontWeight: 650
      },
      data: [
        {
          coord: [cumulativePeak.peakIndex, cumulativePeak.peakValue],
          value: cumulativePeak.peakValue
        }
      ]
    };
  }

  if (showDeaths) {
    series.push(
      {
        name: "New deaths",
        type: "line",
        yAxisIndex: 1,
        data: weeks.map(week => week.deaths_new),
        smooth: 0.25,
        symbol: "circle",
        symbolSize: 5,
        connectNulls: false,
        lineStyle: {
          width: 2,
          color: "#f45d6d"
        },
        itemStyle: {
          color: "#f45d6d",
          borderColor: "#07101d",
          borderWidth: 2
        }
      },
      {
        name: "Cumulative deaths",
        type: "line",
        yAxisIndex: 1,
        data: weeks.map(week => week.deaths_cum),
        smooth: 0.25,
        symbol: "none",
        connectNulls: false,
        lineStyle: {
          width: 2,
          type: "dashed",
          color: "rgba(244, 93, 109, 0.72)"
        },
        itemStyle: { color: "#f45d6d" }
      }
    );
  }

  chart.setOption({
    backgroundColor: "transparent",
    animationDuration: 520,
    animationEasing: "cubicOut",
    textStyle: {
      fontFamily: "Geist Sans, Inter, ui-sans-serif, system-ui, sans-serif"
    },
    graphic: showGapNote ? [{
      type: "text",
      left: 12,
      bottom: 6,
      silent: true,
      style: {
        text: "flat = no new reports received (reporting gap)",
        fill: "#627389",
        fontSize: 10,
        fontWeight: 500,
        fontFamily: "Geist Sans, Inter, ui-sans-serif, system-ui, sans-serif"
      }
    }] : [],
    grid: {
      left: chartKey === "detail" ? 44 : 58,
      right: showDeaths ? 46 : 20,
      top: 46,
      bottom: showGapNote ? 50 : 34
    },
    legend: {
      top: 8,
      right: 8,
      icon: "roundRect",
      itemWidth: 11,
      itemHeight: 7,
      itemGap: 13,
      textStyle: {
        color: "#9fb1c9",
        fontSize: 11
      }
    },
    tooltip: {
      trigger: "axis",
      axisPointer: {
        type: "shadow",
        shadowStyle: { color: "rgba(0, 107, 255, 0.08)" }
      },
      backgroundColor: "rgba(5, 10, 19, 0.96)",
      borderColor: "rgba(103, 232, 249, 0.24)",
      borderWidth: 1,
      padding: [10, 12],
      textStyle: {
        color: "#eaf3ff",
        fontSize: 12
      },
      formatter: params => formatChartTooltip(params, weeks)
    },
    xAxis: {
      type: "category",
      data: labels,
      boundaryGap: true,
      axisTick: { show: false },
      axisLine: { lineStyle: { color: "rgba(148, 163, 184, 0.18)" } },
      axisLabel: {
        color: "#7f90a8",
        fontSize: 11,
        interval: labels.length > 14 ? Math.ceil(labels.length / 8) : 0
      }
    },
    yAxis: buildYAxes(showDeaths),
    series
  }, true);

  window.requestAnimationFrame(() => chart.resize());
}

function buildYAxes(showDeaths) {
  const caseAxis = {
    type: "value",
    name: "Cases",
    nameTextStyle: {
      color: "#7f90a8",
      fontSize: 11,
      padding: [0, 0, 0, -24]
    },
    axisLabel: {
      color: "#7f90a8",
      fontSize: 11,
      formatter: value => compactNumber(value)
    },
    axisLine: { show: false },
    axisTick: { show: false },
    splitLine: {
      lineStyle: { color: "rgba(148, 163, 184, 0.09)" }
    }
  };

  if (!showDeaths) return [caseAxis];

  return [
    caseAxis,
    {
      type: "value",
      name: "Deaths",
      nameTextStyle: {
        color: "rgba(244, 93, 109, 0.76)",
        fontSize: 11
      },
      axisLabel: {
        color: "rgba(244, 93, 109, 0.76)",
        fontSize: 11,
        formatter: value => compactNumber(value)
      },
      axisLine: { show: false },
      axisTick: { show: false },
      splitLine: { show: false }
    }
  ];
}

function formatChartTooltip(params, weeks) {
  const first = Array.isArray(params) ? params[0] : params;
  const index = first?.dataIndex ?? 0;
  const week = weeks[index];
  const rows = (Array.isArray(params) ? params : [params])
    .filter(param => param && param.value !== null && param.value !== undefined && !Number.isNaN(param.value))
    .map(param => `<div style="display:flex;justify-content:space-between;gap:18px;margin-top:4px;"><span>${param.marker} ${escapeHtml(param.seriesName)}</span><strong>${escapeHtml(formatNumber(param.value))}</strong></div>`)
    .join("");

  return `<div style="min-width:170px;"><strong>${escapeHtml(formatWeekLong(week?.week))}</strong>${rows || `<div style="margin-top:4px;color:#7f90a8;">No reported value</div>`}</div>`;
}

function renderChartMessage(chartKey, message) {
  const container = chartKey === "detail" ? els.detailChart : els.ghanaChart;
  if (!window.echarts) {
    renderChartFallback(container, message);
    return;
  }
  const chart = getChart(chartKey, container);
  if (chart) showChartMessage(chart, message);
}

function renderChartFallback(container, message) {
  container.innerHTML = `<div class="chart-fallback">${escapeHtml(message)}</div>`;
}

function getChart(chartKey, container) {
  if (state.charts[chartKey]) return state.charts[chartKey];
  state.charts[chartKey] = window.echarts.init(container, null, { renderer: "canvas" });
  return state.charts[chartKey];
}

function showChartMessage(chart, message) {
  chart.clear();
  chart.setOption({
    backgroundColor: "transparent",
    graphic: {
      type: "text",
      left: "center",
      top: "middle",
      style: {
        text: message,
        fill: "#7f90a8",
        fontSize: 13,
        fontFamily: "Geist Sans, Inter, ui-sans-serif, system-ui, sans-serif",
        width: 280,
        overflow: "break",
        align: "center"
      }
    }
  }, true);
}

function setDatasetStatus(status) {
  const dot = els.datasetStatus.querySelector(".status-dot");
  const label = els.datasetStatus.querySelector("span:last-child");
  dot.classList.remove("is-loading", "is-error");

  if (status === "ready") {
    const generated = state.data?.meta?.generated;
    label.textContent = generated ? `Dataset live · ${formatShortDate(generated)}` : "Dataset live";
    return;
  }

  dot.classList.add("is-error");
  label.textContent = "Dataset unavailable";
}

function showDataError() {
  els.dataError.classList.remove("hidden");
}

function showMapError(message) {
  els.mapError.querySelector("span").textContent = message;
  els.mapError.classList.remove("hidden");
}

function handleResize() {
  if (state.map) state.map.invalidateSize();
  for (const chart of Object.values(state.charts)) {
    if (chart) chart.resize();
  }
}

function pickDefaultDisease(diseases) {
  if (!diseases.length) return null;
  const establishedSeries = diseases.filter(disease => disease.weeks.length > 1);
  const candidates = establishedSeries.length ? establishedSeries : diseases;

  return [...candidates].sort((a, b) => {
    const positiveA = findLast(a.weeks, week => week.cases_new !== null && week.cases_new > 0);
    const positiveB = findLast(b.weeks, week => week.cases_new !== null && week.cases_new > 0);
    const positiveDiff = (positiveB?.cases_new || 0) - (positiveA?.cases_new || 0);
    if (positiveDiff) return positiveDiff;
    return latestDiseaseWeekKey(b) - latestDiseaseWeekKey(a);
  })[0];
}

function latestDiseaseWeekKey(disease) {
  const latest = findLast(disease.weeks, week => hasAnyNumericValue(week)) || disease.weeks[disease.weeks.length - 1];
  return latest ? weekSortValue(latest.week) : 0;
}

function getFeatureIso(feature) {
  const properties = feature?.properties || {};
  const candidates = [
    feature?.id,
    properties.ISO_A3,
    properties.ISO_A3_EH,
    properties.ADM0_A3,
    properties.SOV_A3,
    properties.GU_A3,
    properties.SU_A3
  ];

  for (const candidate of candidates) {
    const iso = normalizeIso(candidate);
    if (iso) return iso;
  }

  const byName = NAME_ISO_LOOKUP[normalizeName(properties.name || properties.NAME || properties.ADMIN || properties.SOVEREIGNT)];
  return byName || null;
}

function getFeatureName(feature, iso) {
  const properties = feature?.properties || {};
  const name = stringValue(properties.name) || stringValue(properties.ADMIN) || stringValue(properties.NAME) || stringValue(properties.SOVEREIGNT);
  return name || state.countriesByIso.get(iso)?.name || iso || "Unknown country";
}

function normalizeIso(value) {
  if (typeof value !== "string") return "";
  const iso = value.trim().toUpperCase();
  return /^[A-Z]{3}$/.test(iso) && iso !== "-99" ? iso : "";
}

function normalizeName(value) {
  return String(value || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function stringValue(value) {
  return typeof value === "string" && value.trim() ? value.trim() : "";
}

function numberOrNull(value) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function normalizePercent(value) {
  if (value === null) return null;
  if (value >= 0 && value <= 1) return value * 100;
  return value;
}

function formatNullableNumber(value) {
  const number = numberOrNull(value);
  return number === null ? "—" : formatNumber(number);
}

function formatNumber(value) {
  const number = numberOrNull(value);
  if (number === null) return "—";
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: number < 10 && number % 1 !== 0 ? 1 : 0 }).format(number);
}

function compactNumber(value) {
  const number = numberOrNull(value);
  if (number === null) return "";
  return new Intl.NumberFormat("en-US", {
    notation: Math.abs(number) >= 1000 ? "compact" : "standard",
    maximumFractionDigits: 1
  }).format(number);
}

function formatPercent(value) {
  const number = numberOrNull(value);
  if (number === null) return "—";
  const fixed = number >= 99.95 ? number.toFixed(0) : number.toFixed(1);
  return `${fixed.replace(/\.0$/, "")}%`;
}

function formatTimestamp(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZoneName: "short"
  }).format(date);
}

function formatShortDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "undated";
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short"
  }).format(date);
}

function weekSortValue(week) {
  const parts = parseIsoWeek(week);
  return parts ? isoWeekToDate(parts.year, parts.week).getTime() : 0;
}

function parseIsoWeek(week) {
  const match = String(week || "").match(/^(\d{4})-?W(\d{1,2})$/i);
  if (!match) return null;

  const year = Number(match[1]);
  const weekNumber = Number(match[2]);
  if (weekNumber < 1 || weekNumber > 53) return null;

  const date = isoWeekToDate(year, weekNumber);
  const roundTrip = isoWeekPartsFromDate(date);
  if (roundTrip.year !== year || roundTrip.week !== weekNumber) return null;

  return {
    year,
    week: weekNumber,
    key: formatWeekLong(`${year}-W${String(weekNumber).padStart(2, "0")}`)
  };
}

function isoWeekToDate(year, week) {
  const januaryFourth = new Date(Date.UTC(year, 0, 4));
  const dayNumber = (januaryFourth.getUTCDay() + 6) % 7;
  const monday = new Date(januaryFourth.getTime());
  monday.setUTCDate(januaryFourth.getUTCDate() - dayNumber + ((week - 1) * 7));
  return monday;
}

function isoWeekPartsFromDate(date) {
  const target = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNumber = (target.getUTCDay() + 6) % 7;
  target.setUTCDate(target.getUTCDate() - dayNumber + 3);

  const firstThursday = new Date(Date.UTC(target.getUTCFullYear(), 0, 4));
  const firstDayNumber = (firstThursday.getUTCDay() + 6) % 7;
  firstThursday.setUTCDate(firstThursday.getUTCDate() - firstDayNumber + 3);

  return {
    year: target.getUTCFullYear(),
    week: 1 + Math.round((target.getTime() - firstThursday.getTime()) / WEEK_MS)
  };
}

function weekKeyFromDate(date) {
  const parts = isoWeekPartsFromDate(date);
  return `${parts.year}-W${String(parts.week).padStart(2, "0")}`;
}

function compareWeeks(a, b) {
  return weekSortValue(a.week) - weekSortValue(b.week) || String(a.week).localeCompare(String(b.week));
}

function formatWeekShort(week) {
  const match = String(week || "").match(/^(\d{4})-?W(\d{1,2})$/i);
  if (!match) return week || "Unknown";
  return `W${match[2].padStart(2, "0")}`;
}

function formatWeekLong(week) {
  const match = String(week || "").match(/^(\d{4})-?W(\d{1,2})$/i);
  if (!match) return week || "unknown week";
  return `${match[1]}-W${match[2].padStart(2, "0")}`;
}

function formatDiseaseName(value) {
  return String(value || "unknown disease")
    .split(/\s+/)
    .filter(Boolean)
    .map(part => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function sanitizeType(type) {
  return String(type || "event").toLowerCase().replace(/[^a-z0-9_]/g, "") || "event";
}

function hasAnyNumericValue(week) {
  return Boolean(week) && [week.cases_new, week.cases_cum, week.deaths_new, week.deaths_cum].some(value => value !== null);
}

function findLast(array, predicate) {
  for (let index = array.length - 1; index >= 0; index -= 1) {
    if (predicate(array[index], index)) return array[index];
  }
  return null;
}

function sumKnown(values) {
  let total = 0;
  let found = false;
  for (const value of values) {
    if (value !== null && value !== undefined) {
      total += value;
      found = true;
    }
  }
  return found ? total : null;
}

function pluralize(value, singular, plural) {
  return Math.abs(numberOrNull(value) || 0) === 1 ? singular : plural;
}

function interpolateHex(start, end, amount) {
  const t = clamp(amount, 0, 1);
  const startRgb = hexToRgb(start);
  const endRgb = hexToRgb(end);
  const rgb = startRgb.map((channel, index) => Math.round(channel + (endRgb[index] - channel) * t));
  return `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`;
}

function hexToRgb(hex) {
  const normalized = hex.replace("#", "");
  return [
    parseInt(normalized.slice(0, 2), 16),
    parseInt(normalized.slice(2, 4), 16),
    parseInt(normalized.slice(4, 6), 16)
  ];
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, character => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "\"": "&quot;",
    "'": "&#39;"
  }[character]));
}

function debounce(callback, wait) {
  let timeout;
  return (...args) => {
    window.clearTimeout(timeout);
    timeout = window.setTimeout(() => callback(...args), wait);
  };
}

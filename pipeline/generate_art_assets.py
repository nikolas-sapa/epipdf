"""Generate the Bayer-dithered bulletin artifacts and quiet print textures."""
import hashlib
import io
import json
import math
import os
import random
import re
import subprocess

import numpy as np
from PIL import Image, ImageDraw

BASE = os.path.join(os.path.dirname(__file__), "..")
PDF = os.path.join(BASE, "data", "raw", "bulletins", "oew-2026-w41.pdf")
GEOJSON = os.path.join(BASE, "web", "data", "africa.geojson")
OUTBREAKS = os.path.join(BASE, "web", "data", "outbreaks.json")
OUT = os.path.join(BASE, "web", "assets")
DISEASE_OUT = os.path.join(OUT, "disease-textures")
TEXTURE_WIDTH = 48
TEXTURE_HEIGHT = 32
TEXTURE_SUPERSAMPLE = 4

INK = np.array((16, 45, 37), dtype=np.uint8)
PAPER = np.array((245, 248, 246), dtype=np.uint8)
BAYER4 = np.array(
    [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]], dtype=np.float32
)
BAYER8 = np.array(
    [
        [0, 32, 8, 40, 2, 34, 10, 42],
        [48, 16, 56, 24, 50, 18, 58, 26],
        [12, 44, 4, 36, 14, 46, 6, 38],
        [60, 28, 52, 20, 62, 30, 54, 22],
        [3, 35, 11, 43, 1, 33, 9, 41],
        [51, 19, 59, 27, 49, 17, 57, 25],
        [15, 47, 7, 39, 13, 45, 5, 37],
        [63, 31, 55, 23, 61, 29, 53, 21],
    ],
    dtype=np.float32,
)


def capture(command):
    result = subprocess.run(command, capture_output=True, check=True)
    return result.stdout


def pdf_page_text(page):
    return capture(
        ["pdftotext", "-f", str(page), "-l", str(page), "-layout", PDF, "-"]
    ).decode("utf-8", "replace")


def verify_source_rows():
    kenya = pdf_page_text(10)
    congo = pdf_page_text(12)
    checks = [
        ("Kenya", kenya),
        ("Bundibugyo virus", kenya),
        ("6-Oct-26", kenya),
        ("100.00", kenya),
        ("Democratic Republic", congo),
        ("Bundibugyo virus", congo),
        ("8 978", congo),
        ("4 336", congo),
        ("48.30", congo),
    ]
    missing = [term for term, text in checks if term not in text]
    if missing:
        raise ValueError("Source verification failed; missing " + ", ".join(missing))


def render_page(page, dpi=288):
    data = capture(
        [
            "pdftoppm",
            "-f",
            str(page),
            "-l",
            str(page),
            "-r",
            str(dpi),
            "-png",
            "-singlefile",
            PDF,
        ]
    )
    return Image.open(io.BytesIO(data)).convert("L")


def ordered_dither(gray, matrix=BAYER4):
    arr = np.asarray(gray, dtype=np.float32)
    arr = (arr - 8) * 255 / (248 - 8)
    arr = np.clip(arr, 0, 255)
    height, width = arr.shape
    unit = matrix.shape[0]
    threshold = np.tile((matrix + 0.5) / (unit * unit), (height // unit + 1, width // unit + 1))[
        :height, :width
    ] * 255
    ink = arr < threshold
    out = np.empty((height, width, 3), dtype=np.uint8)
    out[:] = PAPER
    out[ink] = INK
    return Image.fromarray(out, "RGB")


def bulletin_row_asset(page, crop_points, output_name, width=1140, dpi=288):
    scale = dpi / 72
    page_image = render_page(page, dpi)
    crop = tuple(round(value * scale) for value in crop_points)
    row = page_image.crop(crop)
    ratio = width / row.width
    row = row.resize((width, round(row.height * ratio)), Image.Resampling.LANCZOS)
    result = ordered_dither(row)
    result.save(os.path.join(OUT, output_name), optimize=True)
    return output_name, result.size


def alpha_dither(width, height, density, matrix=BAYER4, dot_scale=1):
    yy, xx = np.mgrid[0:height, 0:width]
    x = xx / max(1, width - 1)
    y = yy / max(1, height - 1)
    field = np.clip(density(x, y), 0, 1)
    unit = matrix.shape[0]
    threshold = np.tile((matrix + 0.5) / (unit * unit), (height // unit + 1, width // unit + 1))[
        :height, :width
    ]
    ink = field > threshold
    if dot_scale > 1:
        ink = np.kron(ink, np.ones((dot_scale, dot_scale), dtype=bool))
    h, w = ink.shape
    out = np.zeros((h, w, 4), dtype=np.uint8)
    out[ink, :3] = INK
    out[ink, 3] = 255
    return Image.fromarray(out, "RGBA")


def save_alpha_texture(image, output_name):
    image.save(os.path.join(OUT, output_name), optimize=True)
    return output_name, image.size


def merc_y(lat):
    lat = max(-85, min(85, lat))
    return math.log(math.tan(math.pi / 4 + math.radians(lat) / 2))


def make_projection(width, height, bounds):
    x0 = math.radians(bounds[0])
    x1 = math.radians(bounds[2])
    y0 = merc_y(bounds[1])
    y1 = merc_y(bounds[3])
    sx = width / (x1 - x0)
    sy = height / (y1 - y0)
    scale = min(sx, sy)
    ox = (width - scale * (x1 - x0)) / 2
    oy = (height - scale * (y1 - y0)) / 2

    def project(lon, lat):
        return (
            ox + scale * (math.radians(lon) - x0),
            oy + scale * (y1 - merc_y(lat)),
        )

    return project


def draw_geometry(mask, geometry, project):
    draw = ImageDraw.Draw(mask)

    def draw_polygon(rings):
        for index, ring in enumerate(rings):
            points = [project(lon, lat) for lon, lat in ring]
            draw.polygon(points, fill=0 if index else 255)

    if geometry["type"] == "Polygon":
        draw_polygon(geometry["coordinates"])
    elif geometry["type"] == "MultiPolygon":
        for polygon in geometry["coordinates"]:
            draw_polygon(polygon)


def africa_texture(width=720, height=640):
    supersample = 3
    mask = Image.new("L", (width * supersample, height * supersample), 0)
    project = make_projection(width * supersample, height * supersample, [-19, -35.5, 52, 38])
    with open(GEOJSON) as source:
        geo = json.load(source)
    for feature in geo["features"]:
        draw_geometry(mask, feature["geometry"], project)
    mask = mask.resize((width, height), Image.Resampling.LANCZOS)
    coverage = np.asarray(mask, dtype=np.float32) / 255
    yy, xx = np.mgrid[0:height, 0:width]
    y = yy / (height - 1)
    x = xx / (width - 1)
    density = coverage * (0.18 + 0.19 * y + 0.035 * np.sin((x * 2.4 + y * 0.7) * math.pi))
    unit = BAYER8.shape[0]
    threshold = np.tile((BAYER8 + 0.5) / (unit * unit), (height // unit + 1, width // unit + 1))[
        :height, :width
    ]
    ink = density > threshold
    out = np.zeros((height, width, 4), dtype=np.uint8)
    out[ink, :3] = INK
    out[ink, 3] = 255
    return Image.fromarray(out, "RGBA")


DISEASE_FORMS = {
    "cholera": "vibrio-motes",
    "dysentery": "vibrio-motes",
    "leptospirosis": "vibrio-motes",
    "measles": "lesion-rings",
    "mpox": "lesion-rings",
    "buruli ulcer": "lesion-rings",
    "ebola": "filament-plates",
    "marburg": "filament-plates",
    "lassa fever": "filament-plates",
    "cchf": "filament-plates",
    "malaria": "vector-drift",
    "dengue": "vector-drift",
    "chikungunya": "vector-drift",
    "yellow fever": "vector-drift",
    "west nile fever": "vector-drift",
    "rift valley fever": "vector-drift",
    "anthrax": "colony-field",
    "plague": "colony-field",
    "diphtheria": "colony-field",
    "meningitis": "colony-field",
    "hepatitis": "colony-field",
    "polio": "colony-field",
    "covid-19": "colony-field",
    "zika": "colony-field",
    "leishmaniasis": "colony-field",
    "heavy metal poisoning": "sparse-traces",
    "undiagnosed illness": "sparse-traces",
    "unknown illness": "sparse-traces",
}
FALLBACK_FORMS = ("colony-field", "lesion-rings", "vector-drift", "sparse-traces")


def disease_slug(name):
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")


def log_signal(value, maximum):
    if not maximum:
        return 0
    return math.log1p(max(0, value)) / math.log1p(maximum)


def collect_disease_statistics():
    with open(OUTBREAKS) as source:
        data = json.load(source)
    stats = {}
    for country in data["countries"]:
        for series in country["diseases"]:
            name = series["disease"]
            row = stats.setdefault(
                name,
                {
                    "disease": name,
                    "rows": 0,
                    "countries": set(),
                    "weeks": set(),
                    "bulletins": set(),
                    "case_additions": 0,
                    "peak_cases_cum": 0,
                    "peak_deaths_cum": 0,
                },
            )
            row["countries"].add(country["iso3"])
            for week in series["weeks"]:
                row["rows"] += 1
                row["weeks"].add(week["week"])
                for source_row in week.get("sources", []):
                    if source_row.get("bulletin"):
                        row["bulletins"].add(source_row["bulletin"])
                if week.get("cases_new") is not None:
                    row["case_additions"] += week["cases_new"]
                if week.get("cases_cum") is not None:
                    row["peak_cases_cum"] = max(row["peak_cases_cum"], week["cases_cum"])
                if week.get("deaths_cum") is not None:
                    row["peak_deaths_cum"] = max(row["peak_deaths_cum"], week["deaths_cum"])

    rows = sorted(stats.values(), key=lambda row: row["disease"])
    max_rows = max(row["rows"] for row in rows)
    max_countries = max(len(row["countries"]) for row in rows)
    max_additions = max(row["case_additions"] for row in rows)
    max_cases = max(row["peak_cases_cum"] for row in rows)

    for index, row in enumerate(rows):
        countries = len(row["countries"])
        weeks = len(row["weeks"])
        bulletins = len(row["bulletins"])
        case_signal = max(
            log_signal(row["case_additions"], max_additions),
            log_signal(row["peak_cases_cum"], max_cases),
        )
        evidence = row["rows"] / max_rows
        spread = countries / max_countries
        severity = min(1, row["peak_deaths_cum"] / max(1, row["peak_cases_cum"]))
        seed_material = "|".join(
            str(value)
            for value in (
                row["disease"],
                row["rows"],
                countries,
                weeks,
                bulletins,
                row["case_additions"],
                row["peak_cases_cum"],
                row["peak_deaths_cum"],
            )
        )
        seed = hashlib.sha256(seed_material.encode("utf-8")).hexdigest()
        form = DISEASE_FORMS.get(row["disease"])
        if form is None:
            form = FALLBACK_FORMS[int(seed[:8], 16) % len(FALLBACK_FORMS)]
        row["input_statistics"] = {
            "rows": row["rows"],
            "countries": countries,
            "weeks": weeks,
            "bulletins": bulletins,
            "case_additions": row["case_additions"],
            "peak_cases_cum": row["peak_cases_cum"],
            "peak_deaths_cum": row["peak_deaths_cum"],
        }
        row["derived_parameters"] = {
            "seed_sha256": seed,
            "form_family": form,
            "base_density": round(0.002 + 0.004 * evidence, 6),
            "case_signal": round(case_signal, 6),
            "evidence_density": round(evidence, 6),
            "geographic_spread": round(spread, 6),
            "severity_ratio": round(severity, 6),
            "ink_strength": round(0.48 + 0.28 * case_signal + 0.18 * severity, 6),
            "motif_count": round(3 + 12 * (0.62 * case_signal + 0.38 * spread)),
            "spatial_spread": round(0.28 + 0.72 * spread, 6),
            "scale": round(0.78 + 0.44 * case_signal, 6),
        }
        row["slug"] = disease_slug(row["disease"])
        row["order"] = index
    return rows, {
        "rows": max_rows,
        "countries": max_countries,
        "case_additions": max_additions,
        "peak_cases_cum": max_cases,
    }


def add_segment(field, xx, yy, start, end, width, strength):
    x0, y0 = start
    x1, y1 = end
    vx = x1 - x0
    vy = y1 - y0
    length_sq = vx * vx + vy * vy
    if length_sq == 0:
        return
    t = np.clip(((xx - x0) * vx + (yy - y0) * vy) / length_sq, 0, 1)
    dx = xx - (x0 + t * vx)
    dy = yy - (y0 + t * vy)
    field += strength * np.exp(-(dx * dx + dy * dy) / (width * width))


def add_polyline(field, xx, yy, points, width, strength, taper=0):
    segments = len(points) - 1
    for index in range(segments):
        progress = index / max(1, segments - 1)
        add_segment(
            field,
            xx,
            yy,
            points[index],
            points[index + 1],
            width,
            strength * (1 - taper * progress),
        )


def add_dot(field, xx, yy, center, radius, strength):
    cx, cy = center
    field += strength * np.exp(-((xx - cx) ** 2 + (yy - cy) ** 2) / (radius * radius))


def add_ring(field, xx, yy, center, radius, width, strength, gap_center, gap_width):
    cx, cy = center
    distance = np.sqrt((xx - cx) ** 2 + (yy - cy) ** 2)
    angle = np.arctan2(yy - cy, xx - cx)
    gap_distance = np.abs((angle - gap_center + math.pi) % (2 * math.pi) - math.pi)
    arc = (gap_distance > gap_width / 2).astype(np.float32)
    field += strength * arc * np.exp(-((distance - radius) ** 2) / (width * width))


def base_plate(params, rng, xx, yy):
    field = np.full(xx.shape, params["base_density"], dtype=np.float32)
    x_norm = xx / TEXTURE_WIDTH
    y_norm = yy / TEXTURE_HEIGHT
    phase_a = rng.random()
    phase_b = rng.random()
    frequency_a = 0.7 + 0.8 * params["geographic_spread"]
    frequency_b = 1.2 + 0.7 * params["evidence_density"]
    wave = 0.005 * params["evidence_density"] * np.sin(
        (x_norm * frequency_a + y_norm * frequency_b + phase_a) * 2 * math.pi
    )
    wave += 0.004 * params["case_signal"] * np.sin(
        (x_norm * frequency_b - y_norm * frequency_a + phase_b) * 2 * math.pi
    )
    field += wave
    field += 0.005 * params["evidence_density"] * np.power(y_norm, 1.7)
    return np.clip(field, 0, 0.24)


def stratified_positions(rng, count, margin_x, margin_y):
    width = TEXTURE_WIDTH - margin_x * 2
    height = TEXTURE_HEIGHT - margin_y * 2
    aspect = width / height
    columns = max(1, math.ceil(math.sqrt(count * aspect)))
    rows = max(1, math.ceil(count / columns))
    cells = [(column, row) for row in range(rows) for column in range(columns)]
    rng.shuffle(cells)
    positions = []
    for column, row in cells[:count]:
        cell_w = width / columns
        cell_h = height / rows
        positions.append(
            (
                margin_x + (column + 0.5) * cell_w + rng.uniform(-0.24, 0.24) * cell_w,
                margin_y + (row + 0.5) * cell_h + rng.uniform(-0.24, 0.24) * cell_h,
            )
        )
    return positions


def render_vibrio_motes(field, xx, yy, rng, params):
    count = params["motif_count"]
    positions = stratified_positions(rng, count, 3.2, 2.8)
    for cx, cy in positions:
        angle = rng.uniform(-0.95, 0.95)
        length = rng.uniform(3.0, 5.4) * params["scale"]
        bend = rng.uniform(-1.15, 1.15) * (0.6 + 0.7 * params["severity_ratio"])
        points = []
        for step in range(6):
            t = step / 5
            along = (t - 0.5) * length
            lateral = math.sin(t * math.pi) * bend
            points.append(
                (
                    cx + math.cos(angle) * along - math.sin(angle) * lateral,
                    cy + math.sin(angle) * along + math.cos(angle) * lateral,
                )
            )
        width = rng.uniform(0.46, 0.68) * (0.9 + 0.25 * params["case_signal"])
        add_polyline(field, xx, yy, points, width, params["ink_strength"] * rng.uniform(0.72, 0.95))
        if rng.random() < 0.42:
            end = points[-1 if rng.random() < 0.5 else 0]
            add_dot(field, xx, yy, end, 0.32, params["ink_strength"] * 0.24)


def render_lesion_rings(field, xx, yy, rng, params):
    count = max(3, round(params["motif_count"] * 0.42))
    positions = stratified_positions(rng, count, 4.0, 3.2)
    for cx, cy in positions:
        radius = rng.uniform(1.5, 3.6) * params["scale"]
        width = rng.uniform(0.48, 0.72)
        gap_width = rng.uniform(0.15, 1.15) * (0.6 + 0.75 * params["case_signal"])
        add_ring(
            field,
            xx,
            yy,
            (cx, cy),
            radius,
            width,
            params["ink_strength"] * rng.uniform(0.68, 0.92),
            rng.uniform(0, 2 * math.pi),
            gap_width,
        )
        add_dot(
            field,
            xx,
            yy,
            (cx, cy),
            rng.uniform(0.28, 0.55) * params["scale"],
            params["ink_strength"] * rng.uniform(0.2, 0.42),
        )


def render_filament_plates(field, xx, yy, rng, params):
    count = max(2, round(params["motif_count"] * 0.34))
    for _ in range(count):
        start_x = rng.uniform(-4, TEXTURE_WIDTH - 10)
        cy = rng.uniform(3.0, TEXTURE_HEIGHT - 3.0)
        angle = rng.uniform(-0.65, 0.65)
        length = rng.uniform(10.0, 22.0) * params["scale"]
        amplitude = rng.uniform(1.0, 2.9) * (0.75 + 0.55 * params["severity_ratio"])
        turns = rng.uniform(1.1, 2.5)
        phase = rng.uniform(0, 2 * math.pi)
        points = []
        for step in range(14):
            t = step / 13
            along = t * length
            lateral = math.sin(t * turns * 2 * math.pi + phase) * amplitude
            points.append(
                (
                    start_x + math.cos(angle) * along - math.sin(angle) * lateral,
                    cy + math.sin(angle) * along + math.cos(angle) * lateral,
                )
            )
        width = rng.uniform(0.4, 0.58) * (0.9 + 0.4 * params["severity_ratio"])
        add_polyline(
            field,
            xx,
            yy,
            points,
            width,
            params["ink_strength"] * rng.uniform(0.68, 0.94),
            taper=rng.uniform(0.08, 0.32),
        )


def render_vector_drift(field, xx, yy, rng, params):
    streams = 3 + round(3 * params["geographic_spread"] + 2 * params["evidence_density"])
    angle = rng.uniform(-0.52, -0.28) if rng.random() < 0.62 else rng.uniform(0.28, 0.52)
    for stream in range(streams):
        y0 = 3.0 + (TEXTURE_HEIGHT - 6.0) * (stream + 0.5) / streams + rng.uniform(-1.1, 1.1)
        dash_count = 3 + round(7 * params["case_signal"] * rng.uniform(0.65, 1.15))
        for dash in range(dash_count):
            spacing = (TEXTURE_WIDTH - 7.0) / max(1, dash_count)
            cx = 3.5 + spacing * (dash + rng.uniform(0.12, 0.75))
            length = rng.uniform(1.1, 2.8) * params["scale"]
            jitter = rng.uniform(-0.7, 0.7)
            start = (cx - math.cos(angle) * length / 2, y0 + jitter - math.sin(angle) * length / 2)
            end = (cx + math.cos(angle) * length / 2, y0 + jitter + math.sin(angle) * length / 2)
            add_segment(
                field,
                xx,
                yy,
                start,
                end,
                rng.uniform(0.4, 0.58),
                params["ink_strength"] * rng.uniform(0.68, 0.92),
            )
            if rng.random() < 0.3 + 0.25 * params["severity_ratio"]:
                add_dot(field, xx, yy, end, 0.27, params["ink_strength"] * 0.26)


def render_colony_field(field, xx, yy, rng, params):
    clusters = 2 + round(3 * params["geographic_spread"])
    per_cluster = max(3, round((params["motif_count"] * 1.6) / clusters))
    for _ in range(clusters):
        cx = rng.uniform(5.0, TEXTURE_WIDTH - 5.0)
        cy = rng.uniform(4.0, TEXTURE_HEIGHT - 4.0)
        radius_x = rng.uniform(2.3, 5.4) * params["spatial_spread"]
        radius_y = rng.uniform(1.8, 4.4) * params["spatial_spread"]
        for _ in range(per_cluster):
            angle = rng.uniform(0, 2 * math.pi)
            distance = math.sqrt(rng.random())
            px = cx + math.cos(angle) * distance * radius_x
            py = cy + math.sin(angle) * distance * radius_y
            strength = params["ink_strength"] * rng.uniform(0.6, 0.9)
            if rng.random() < 0.45:
                length = rng.uniform(1.3, 2.7) * params["scale"]
                tilt = rng.uniform(0, math.pi)
                start = (px - math.cos(tilt) * length / 2, py - math.sin(tilt) * length / 2)
                end = (px + math.cos(tilt) * length / 2, py + math.sin(tilt) * length / 2)
                add_segment(field, xx, yy, start, end, rng.uniform(0.44, 0.66), strength)
            else:
                add_dot(field, xx, yy, (px, py), rng.uniform(0.44, 0.88) * params["scale"], strength)


def render_sparse_traces(field, xx, yy, rng, params):
    lines = 2 + round(2 * params["evidence_density"] + params["geographic_spread"])
    for index in range(lines):
        y0 = 4.0 + (TEXTURE_HEIGHT - 8.0) * (index + 0.5) / lines + rng.uniform(-0.8, 0.8)
        pieces = 2 + round(4 * params["case_signal"])
        for piece in range(pieces):
            width_available = TEXTURE_WIDTH - 8.0
            x0 = 4.0 + width_available * (piece + rng.uniform(0.08, 0.62)) / pieces
            length = rng.uniform(2.0, 6.0) * params["scale"]
            add_segment(
                field,
                xx,
                yy,
                (x0, y0 + rng.uniform(-0.25, 0.25)),
                (x0 + length, y0 + rng.uniform(-0.25, 0.25)),
                rng.uniform(0.3, 0.44),
                params["ink_strength"] * rng.uniform(0.58, 0.82),
            )
    pinpricks = round(params["motif_count"] * 0.45)
    for _ in range(pinpricks):
        add_dot(
            field,
            xx,
            yy,
            (rng.uniform(3.0, TEXTURE_WIDTH - 3.0), rng.uniform(2.5, TEXTURE_HEIGHT - 2.5)),
            rng.uniform(0.28, 0.48),
            params["ink_strength"] * rng.uniform(0.38, 0.62),
        )


def ordered_field_dither(field, matrix=BAYER8):
    height, width = field.shape
    unit = matrix.shape[0]
    threshold = np.tile((matrix + 0.5) / (unit * unit), (height // unit + 1, width // unit + 1))[
        :height, :width
    ]
    ink = field > threshold
    out = np.empty((height, width, 3), dtype=np.uint8)
    out[:] = PAPER
    out[ink] = INK
    return Image.fromarray(out, "RGB")


def render_disease_texture(row):
    params = row["derived_parameters"]
    rng = random.Random(params["seed_sha256"])
    high_width = TEXTURE_WIDTH * TEXTURE_SUPERSAMPLE
    high_height = TEXTURE_HEIGHT * TEXTURE_SUPERSAMPLE
    yy, xx = np.mgrid[0:high_height, 0:high_width]
    xx = xx.astype(np.float32) / TEXTURE_SUPERSAMPLE
    yy = yy.astype(np.float32) / TEXTURE_SUPERSAMPLE
    field = base_plate(params, rng, xx, yy)
    renderers = {
        "vibrio-motes": render_vibrio_motes,
        "lesion-rings": render_lesion_rings,
        "filament-plates": render_filament_plates,
        "vector-drift": render_vector_drift,
        "colony-field": render_colony_field,
        "sparse-traces": render_sparse_traces,
    }
    renderers[params["form_family"]](field, xx, yy, rng, params)
    field = np.clip(field, 0, 0.92)
    small = field.reshape(
        TEXTURE_HEIGHT,
        TEXTURE_SUPERSAMPLE,
        TEXTURE_WIDTH,
        TEXTURE_SUPERSAMPLE,
    ).mean(axis=(1, 3))
    noise_rng = random.Random(params["seed_sha256"] + ":paper")
    noise = np.fromiter(
        (noise_rng.random() for _ in range(small.size)), dtype=np.float32, count=small.size
    ).reshape(small.shape)
    small += (noise - 0.5) * (0.004 + 0.007 * params["evidence_density"])
    return ordered_field_dither(np.clip(small, 0, 0.92))


def generate_disease_textures():
    os.makedirs(DISEASE_OUT, exist_ok=True)
    rows, maxima = collect_disease_statistics()
    outputs = []
    manifest_diseases = []
    for row in rows:
        image = render_disease_texture(row)
        name = row["slug"] + ".png"
        image.save(os.path.join(DISEASE_OUT, name), optimize=True)
        outputs.append(("disease-textures/" + name, image.size))
        manifest_diseases.append(
            {
                "disease": row["disease"],
                "slug": row["slug"],
                "asset": "assets/disease-textures/" + name,
                "input_statistics": row["input_statistics"],
                "derived_parameters": row["derived_parameters"],
            }
        )
    manifest = {
        "source": "web/data/outbreaks.json",
        "generator": "pipeline/generate_art_assets.py",
        "canvas": {
            "width": TEXTURE_WIDTH,
            "height": TEXTURE_HEIGHT,
            "supersample": TEXTURE_SUPERSAMPLE,
            "dither": "8x8 ordered Bayer, 1-bit ink/paper",
        },
        "normalization_maxima": maxima,
        "parameter_note": (
            "case_additions sums published cases_new values; peaks are maximum cumulative values. "
            "Seeds hash the exact disease label and input statistics. Counts, densities, spread, "
            "scale and ink strength derive from those inputs; form families key off published "
            "disease labels, with any future fallback indexed by the data-derived seed."
        ),
        "diseases": manifest_diseases,
    }
    with open(os.path.join(DISEASE_OUT, "manifest.json"), "w") as target:
        json.dump(manifest, target, indent=2)
        target.write("\n")
    outputs.append(("disease-textures/manifest.json", (len(manifest_diseases), "records")))
    return outputs


def main():
    os.makedirs(OUT, exist_ok=True)
    verify_source_rows()
    outputs = [
        bulletin_row_asset(
            12,
            (18, 327.4, 577, 350),
            "bulletin-drc-ebola-w41-dither.png",
        ),
        bulletin_row_asset(
            10,
            (18, 151, 577, 173),
            "bulletin-kenya-ebola-w41-dither.png",
        ),
    ]
    divider = alpha_dither(
        1600,
        28,
        lambda x, y: 0.012 + 0.19 * np.power(y, 1.7),
        BAYER4,
    )
    fine = alpha_dither(192, 192, lambda x, y: 0.038 + 0.012 * y, BAYER4)
    coarse = alpha_dither(
        144,
        144,
        lambda x, y: 0.018 + 0.09 * (1 - np.abs(x - 0.5) * 2) * (0.55 + 0.45 * y),
        BAYER8,
        dot_scale=2,
    )
    outputs.extend(
        [
            save_alpha_texture(divider, "bayer-divider.png"),
            save_alpha_texture(fine, "bayer-field-fine.png"),
            save_alpha_texture(coarse, "bayer-field-coarse.png"),
            save_alpha_texture(africa_texture(), "africa-dither.png"),
        ]
    )
    outputs.extend(generate_disease_textures())
    for name, size in outputs:
        print(f"{name} {size[0]}x{size[1]}")


if __name__ == "__main__":
    main()

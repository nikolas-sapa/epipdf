"""Generate the Bayer-dithered bulletin artifacts and quiet print textures."""
import io
import json
import math
import os
import subprocess
from collections import defaultdict
from datetime import date, timedelta

import numpy as np
from PIL import Image, ImageDraw

try:
    from pipeline import verify as verify_module
except ImportError:
    import verify as verify_module

BASE = os.path.join(os.path.dirname(__file__), "..")
PDF = os.path.join(BASE, "data", "raw", "bulletins", "oew-2026-w41.pdf")
GEOJSON = os.path.join(BASE, "web", "data", "africa.geojson")
EXTRACTED = os.path.join(BASE, "data", "extracted")
AUDIT = os.path.join(BASE, "data", "audit.json")
OUT = os.path.join(BASE, "web", "assets")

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


def verification_witness_data():
    bulletins, errors = verify_module.load_extracted(EXTRACTED)
    if errors:
        raise ValueError("Extracted data could not be read: " + "; ".join(e["error"] for e in errors))

    flag_map = defaultdict(list)
    arithmetic, cells_total = verify_module.arithmetic_checks(bulletins, flag_map)
    states = {}
    for violation in arithmetic["violations"]:
        key = (violation["bulletin"], violation["row_index"])
        level = 2 if violation["severity"] == "error" else 1
        states[key] = max(states.get(key, 0), level)

    with open(AUDIT) as source:
        audit = json.load(source)
    canonical_states = {}
    for violation in audit["checks"]["arithmetic"]["violations"]:
        key = (violation["bulletin"], violation["row_index"])
        level = 2 if violation["severity"] == "error" else 1
        canonical_states[key] = max(canonical_states.get(key, 0), level)

    canonical_arithmetic = audit["checks"]["arithmetic"]
    checks = [
        states == canonical_states,
        arithmetic["pass"] == canonical_arithmetic["pass"],
        arithmetic["fail"] == canonical_arithmetic["fail"],
        arithmetic["rows_total"] == audit["rows_total"],
        cells_total == audit["cells_total"],
    ]
    if not all(checks):
        raise ValueError("Witness plate data diverges from data/audit.json")

    counts = {"pass": 0, "warning": 0, "error": 0}
    for bulletin in bulletins:
        for row_index in range(len(bulletin["rows"])):
            level = states.get((bulletin["bulletin"], row_index), 0)
            counts["pass" if level == 0 else "warning" if level == 1 else "error"] += 1
    counts["rows_total"] = arithmetic["rows_total"]
    return bulletins, states, counts


def audit_witness_plate(output_name, col_pitch=10, row_pitch=4):
    bulletins, states, counts = verification_witness_data()
    week_starts = {}
    for bulletin in bulletins:
        year, week = verify_module.bulletin_year_week(bulletin["bulletin"])
        if year is None or not week:
            raise ValueError("Cannot place bulletin on ISO week axis: " + bulletin["bulletin"])
        week_starts[bulletin["bulletin"]] = date.fromisocalendar(year, week, 1)

    first_week = min(week_starts.values())
    last_week = max(week_starts.values())
    week_columns = (last_week - first_week).days // 7 + 1
    positions = {
        bulletin: (monday - first_week).days // 7
        for bulletin, monday in week_starts.items()
    }
    present_positions = set(positions.values())
    max_rows = max(len(bulletin["rows"]) for bulletin in bulletins)

    paper = tuple(int(v) for v in PAPER)
    frame = tuple(int(v) for v in INK)
    hairline = (197, 212, 204)
    absent = (229, 238, 233)
    active = (248, 252, 249)
    passing = (82, 107, 99)
    warning = (0, 120, 78)
    error = (8, 47, 38)

    field_width = week_columns * col_pitch
    field_height = max_rows * row_pitch
    field_x = 64
    strip_y = 40
    strip_height = 18
    field_y = strip_y + strip_height + 14
    width = field_x * 2 + field_width
    height = field_y + field_height + 38

    image = Image.new("RGB", (width, height), paper)
    draw = ImageDraw.Draw(image)

    for bulletin in bulletins:
        row_height = len(bulletin["rows"]) * row_pitch
        if row_height:
            x = field_x + positions[bulletin["bulletin"]] * col_pitch
            draw.rectangle((x + 1, field_y, x + col_pitch - 2, field_y + row_height - 1), fill=active)

    for position in range(week_columns):
        if position in present_positions:
            continue
        x = field_x + position * col_pitch
        draw.rectangle((x, field_y, x + col_pitch - 1, field_y + field_height - 1), fill=absent)

    for position in range(1, week_columns):
        current_year = (first_week + timedelta(weeks=position)).isocalendar().year
        previous_year = (first_week + timedelta(weeks=position - 1)).isocalendar().year
        if current_year != previous_year:
            x = field_x + position * col_pitch
            draw.line((x, field_y - 8, x, field_y + field_height + 8), fill=hairline, width=1)

    strip_mid = strip_y + strip_height // 2
    draw.line((field_x, strip_mid, field_x + field_width - 1, strip_mid), fill=hairline, width=1)
    for position in sorted(present_positions):
        x = field_x + position * col_pitch
        draw.rectangle((x + 2, strip_y + 5, x + col_pitch - 3, strip_y + 12), fill=frame)

    for row_start in range(0, max_rows, 50):
        y = field_y + row_start * row_pitch
        draw.line((field_x - 14, y, field_x - 5, y), fill=frame, width=1)

    for bulletin in bulletins:
        bid = bulletin["bulletin"]
        column_x = field_x + positions[bid] * col_pitch
        for row_index in range(len(bulletin["rows"])):
            level = states.get((bid, row_index), 0)
            y = field_y + row_index * row_pitch
            if level == 2:
                draw.rectangle((column_x + 1, y, column_x + 8, y + 2), fill=error)
            elif level == 1:
                draw.rectangle((column_x + 2, y + 1, column_x + 7, y + 2), fill=warning)
            else:
                draw.rectangle((column_x + 3, y + 1, column_x + 6, y + 1), fill=passing)

    draw.rectangle(
        (field_x - 1, field_y - 1, field_x + field_width, field_y + field_height),
        outline=frame,
        width=1,
    )
    draw.rectangle((20, 20, width - 21, height - 21), outline=frame, width=2)

    palette_colors = (paper, hairline, absent, active, passing, warning, error, frame)
    palette_image = Image.new("P", (1, 1))
    palette_bytes = []
    for color in palette_colors:
        palette_bytes.extend(color)
    palette_bytes.extend([0] * (768 - len(palette_bytes)))
    palette_image.putpalette(palette_bytes)
    result = image.quantize(palette=palette_image, dither=Image.Dither.NONE)
    result.save(os.path.join(OUT, output_name), optimize=True)
    print(
        "witness encoding rows={rows_total} pass={pass} warning={warning} error={error} weeks={weeks}".format(
            weeks=week_columns,
            **counts,
        )
    )
    return output_name, result.size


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
        audit_witness_plate("audit-witness-plate.png"),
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
    for name, size in outputs:
        print(f"{name} {size[0]}x{size[1]}")


if __name__ == "__main__":
    main()

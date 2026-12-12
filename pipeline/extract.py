"""Extract outbreak event rows from WHO AFRO weekly bulletin PDFs.

Input: data/raw/bulletins/*.pdf (text-based, parsed with pdftotext -layout)
Output: data/extracted/{bulletin_id}.json — raw rows + provenance
Table format (aligned columns): Country Event Grade date1 date2 date3 total confirmed deaths CFR
Rows may wrap across lines; each row is followed by a narrative paragraph.
"""
import difflib
import json
import os
import re
import subprocess
import sys
import unicodedata

RAW_DIR = os.path.join(os.path.dirname(__file__), "..", "data", "raw", "bulletins")
OUT_DIR = os.path.join(os.path.dirname(__file__), "..", "data", "extracted")
PDFTOTEXT = "/opt/homebrew/bin/pdftotext" if os.path.exists("/opt/homebrew/bin/pdftotext") else "pdftotext"

GRADES = ["Grade 3", "Grade 2", "Grade 1", "Protracted 3", "Protracted 2", "Protracted 1", "Ungraded"]
DATE_RE = re.compile(r"(?<![\d/])(?:\d{1,2}-[A-Za-z]{3}-\d{2,4}|\d{1,2}/\d{1,2}/\d{2,4})(?![\d/])")
GRADE_RE = re.compile(r"\b(?:Grade\s*[123]|Protracted\s*[123]|Ungraded)\b", re.IGNORECASE)

COUNTRIES = [
    "Algeria", "Angola", "Benin", "Botswana", "Burkina Faso", "Burundi", "Cabo Verde", "Cape Verde",
    "Cameroon", "Central African Republic", "Chad", "Comoros", "Congo", "Côte d'Ivoire", "Ivory Coast",
    "Democratic Republic of the Congo", "DR Congo", "Equatorial Guinea", "Eritrea", "Eswatini", "Ethiopia",
    "Gabon", "Gambia", "Ghana", "Guinea", "Guinea-Bissau", "Kenya", "Lesotho", "Liberia", "Madagascar",
    "Malawi", "Mali", "Mauritania", "Mauritius", "Mozambique", "Namibia", "Niger", "Nigeria", "Rwanda",
    "Sao Tome and Principe", "Senegal", "Seychelles", "Sierra Leone", "South Africa", "South Sudan", "Tanzania",
    "United Republic of Tanzania", "Togo", "Uganda", "Zambia", "Zimbabwe",
]


def strip_accents(s):
    return "".join(c for c in unicodedata.normalize("NFKD", s) if not unicodedata.combining(c))


def country_key(s):
    s = strip_accents(s).lower()
    s = re.sub(r"[^a-z0-9]+", " ", s)
    return re.sub(r"\s+", " ", s).strip()


def compact_country_key(s):
    return country_key(s).replace(" ", "")


COUNTRY_BY_KEY = {}
COUNTRY_BY_COMPACT = {}
for country in COUNTRIES:
    COUNTRY_BY_KEY.setdefault(country_key(country), country)
    COUNTRY_BY_COMPACT.setdefault(compact_country_key(country), country)
for alias, canonical in {
    "democratic republic of congo": "Democratic Republic of the Congo",
    "republic of the congo": "Congo",
    "republic of congo": "Congo",
    "cabo verde": "Cabo Verde",
    "cape verde": "Cape Verde",
    "sao tome principe": "Sao Tome and Principe",
    "tanzania": "Tanzania",
    "tanzania united republic of": "United Republic of Tanzania",
}.items():
    COUNTRY_BY_KEY.setdefault(country_key(alias), canonical)
    COUNTRY_BY_COMPACT.setdefault(compact_country_key(alias), canonical)


def norm(s):
    return unicodedata.normalize("NFKC", s).replace("\u00a0", " ").replace("\x0c", " ")


def pdf_to_text(path):
    try:
        r = subprocess.run([PDFTOTEXT, "-layout", path, "-"], capture_output=True, timeout=90)
        return r.stdout.decode("utf-8", "ignore")
    except Exception:
        return ""


def find_table_lines(text):
    lines = [norm(l) for l in text.splitlines()]
    start = None
    for i, line in enumerate(lines):
        if "all events currently being monitored" in line.lower():
            start = i + 1
            break
    if start is None:
        return [], -1
    lines = repair_page_header_overlaps(lines)
    end = len(lines)
    for i in range(start + 20, len(lines)):
        stripped = lines[i].strip().lower()
        if re.fullmatch(r"closed(?:\s+events)?(?:\s*\(\d+\))?", stripped):
            end = i
            break
    return lines[start:end], start


def cluster_positions(values, gap=8.0):
    clusters = []
    for value in sorted(values):
        if not clusters or value - clusters[-1][-1] > gap:
            clusters.append([value])
        else:
            clusters[-1].append(value)
    return [(len(c), sum(c) / len(c), min(c), max(c)) for c in clusters]


def numeric_bounds(lines, header_idx, modern):
    if header_idx is None:
        if modern:
            return (119, 137, 154, 166)
        return (108, 128, 147, 164)

    header = lines[header_idx]
    total = re.search(r"\bTotal\s+cases\b", header, re.IGNORECASE)
    deaths = re.search(r"\bDeaths\b", header, re.IGNORECASE)
    cfr = re.search(r"\bCFR\b", header, re.IGNORECASE)
    confirmed = None
    for j in range(max(0, header_idx - 3), min(len(lines), header_idx + 4)):
        m = re.search(r"\bConfirmed\b", lines[j], re.IGNORECASE)
        if m:
            confirmed = m
            break
    if not (total and deaths and cfr and confirmed):
        if modern:
            return (119, 137, 154, 166)
        return (108, 128, 147, 164)

    start = max(0, total.start() - 4)
    b1 = round((total.end() + confirmed.start()) / 2)
    b2 = round((confirmed.end() + deaths.start()) / 2)
    b3 = round((deaths.end() + cfr.start()) / 2)
    bounds = [start, b1, b2, b3]
    for i in range(3):
        if bounds[i + 1] <= bounds[i]:
            bounds[i + 1] = bounds[i] + 1
    return tuple(bounds)


def tail_chunks(line, start):
    chunks = []
    pos = start
    for piece in re.split(r"(\s{2,})", line[start:]):
        if not piece:
            continue
        if piece.isspace():
            pos += len(piece)
            continue
        leading = len(piece) - len(piece.lstrip(" "))
        right = len(piece.rstrip(" "))
        text = piece.strip(" ")
        if text:
            chunks.append((pos + leading, pos + right, text))
        pos += len(piece)
    return chunks


def infer_numeric_offsets(lines, centers, slash_style):
    offsets = []
    for line in lines:
        dates = list(DATE_RE.finditer(line))
        if len(dates) < 2 or not GRADE_RE.search(line):
            continue
        end_date = dates[-1]
        date_center = (end_date.start() + end_date.end()) / 2
        for start, end, text in tail_chunks(line, end_date.end()):
            offsets.append((start + end) / 2 - date_center)

    clusters = cluster_positions(offsets, gap=3.0) if offsets else []
    clusters = sorted(clusters, key=lambda c: c[0], reverse=True)[:4]
    if len(clusters) == 4:
        return sorted(c[1] for c in clusters)
    if centers[0] > 66.0:
        return [17.8, 35.2, 49.5, 61.0]
    if slash_style or centers[2] > 98.0:
        return [18.0, 35.5, 54.5, 72.2]
    return [20.8, 41.0, 58.3, 75.4]


def infer_numeric_bounds(anchor_lines, third_date_center, fallback):
    counts = {
        x: sum(x < len(line) and line[x] != " " for line in anchor_lines)
        for x in range(90, 185)
    }
    runs = []
    current = []
    for x in range(int(round(third_date_center + 4)), 183):
        if counts.get(x, 0) == 0:
            current.append(x)
        elif current:
            runs.append(current)
            current = []
    if current:
        runs.append(current)
    runs = [r for r in runs if len(r) >= 2]
    if len(runs) < 4 or len(anchor_lines) < 10:
        return fallback
    return tuple(round((r[0] + r[-1]) / 2) for r in runs[:4])


def detect_geometry(lines):
    date_values = []
    slash_count = 0
    hyphen_count = 0
    seed_anchor_lines = []
    for line in lines:
        dates = list(DATE_RE.finditer(line))
        if len(dates) >= 2 and GRADE_RE.search(line):
            seed_anchor_lines.append(line)
            for m in dates:
                date_values.append((m.start() + m.end()) / 2)
                if "/" in m.group(0):
                    slash_count += 1
                else:
                    hyphen_count += 1

    if len(date_values) < 15:
        date_values = []
        slash_count = hyphen_count = 0
        for line in lines:
            dates = list(DATE_RE.finditer(line))
            if len(dates) < 2:
                continue
            centers = [(m.start() + m.end()) / 2 for m in dates]
            gaps = [b - a for a, b in zip(centers, centers[1:])]
            if any(12 <= g <= 30 for g in gaps):
                for m, center in zip(dates, centers):
                    date_values.append(center)
                    if "/" in m.group(0):
                        slash_count += 1
                    else:
                        hyphen_count += 1

    clusters = cluster_positions(date_values, gap=5.0) if date_values else []
    clusters = sorted(clusters, key=lambda c: c[0], reverse=True)[:3]
    centers = sorted(c[1] for c in clusters)

    header_idx = None
    for i, line in enumerate(lines[:40]):
        if "Country" in line and "Event" in line and "Grade" in line:
            header_idx = i
            break

    if len(centers) != 3:
        total_x = None
        if header_idx is not None:
            m = re.search(r"\bTotal\s+cases\b", lines[header_idx], re.IGNORECASE)
            if m:
                total_x = m.start()
        modern = bool(total_x and total_x >= 119)
        centers = [73.0, 94.0, 113.5] if modern else [60.5, 78.0, 95.0]
    else:
        modern = centers[0] > 66.0

    slash_style = slash_count > hyphen_count
    if modern:
        country_end, event_end = 24, 47
    else:
        country_end, event_end = 17, 35

    fallback_bounds = numeric_bounds(lines, header_idx, modern)
    return {
        "date_centers": centers,
        "modern": modern,
        "slash_style": slash_style,
        "country_end": country_end,
        "event_end": event_end,
        "numeric_bounds": infer_numeric_bounds(seed_anchor_lines, centers[2], fallback_bounds),
        "numeric_offsets": infer_numeric_offsets(lines, centers, slash_style),
        "header_idx": header_idx,
    }


def repair_page_header_overlaps(lines):
    months = "JANUARY|FEBRUARY|MARCH|APRIL|MAY|JUNE|JULY|AUGUST|SEPTEMBER|OCTOBER|NOVEMBER|DECEMBER"
    overlay_re = re.compile(r"^\s*([A-Z][A-Za-zÀ-ÿ' .&-]+?)\s+\d+:\s*\d+\s+TO\s+\d+\s+(.+?)\s*$")
    month_re = re.compile(r"^\s*(?:" + months + r")\s+\d{4}\s+")
    for i in range(len(lines) - 2):
        if lines[i].strip().upper() != "WEEK":
            continue
        overlay = overlay_re.match(lines[i + 1])
        if not overlay:
            continue
        month = month_re.match(lines[i + 2])
        if not month:
            continue
        grade = GRADE_RE.search(lines[i + 2], month.end())
        if not grade:
            continue
        source = lines[i + 2]
        rebuilt = [" "] * len(source)
        for text, pos in ((overlay.group(1), overlay.start(1)), (overlay.group(2), overlay.start(2))):
            if pos < grade.start():
                for k, ch in enumerate(text.strip()):
                    if pos + k < grade.start():
                        rebuilt[pos + k] = ch
        tail = source[grade.start():]
        rebuilt[grade.start():grade.start() + len(tail)] = tail
        lines[i] = ""
        lines[i + 1] = ""
        lines[i + 2] = "".join(rebuilt)
    return lines


def is_furniture(line):
    stripped = line.strip()
    if not stripped:
        return True
    lower = stripped.lower()
    if re.fullmatch(r"\d+", stripped):
        return True
    patterns = [
        "go to overview", "go to map", "health emergency information", "weekly bulletin",
        "all events currently being monitored", "by who afro", "country", "date notified",
        "start of reporting", "end of", "wco",
    ]
    if any(p in lower for p in patterns):
        return True
    if lower == "week" or re.fullmatch(r"week\s+\d+.*", lower):
        return True
    if re.fullmatch(r"(new|ongoing)\s+events(?:\s*\(\d+\))?", lower):
        return True
    if lower in ("new", "ongoing", "events", "ongoing events"):
        return True
    return False


def fragment_line(line, geometry):
    stripped = line.strip()
    if not stripped or is_furniture(line):
        return False
    if stripped.lower().startswith("see article"):
        return False
    if DATE_RE.search(line) or GRADE_RE.search(line):
        return False
    if len(stripped) > 48:
        return False
    if len(line.rstrip()) > geometry["event_end"] + 2:
        return False
    if stripped.endswith((".", ",", ";", ":")) or ":" in stripped:
        return False
    if "=" in stripped:
        return False
    first_alpha = re.search(r"[A-Za-zÀ-ÿ]", line)
    if first_alpha and first_alpha.start() < geometry["country_end"] and first_alpha.group(0).islower():
        return False
    words = re.findall(r"[A-Za-z]+", stripped)
    if len(words) >= 5:
        lowercase = sum(1 for w in words if w[0].islower())
        if lowercase / len(words) > 0.7:
            return False
    return True


def assign_dates(line, centers):
    assigned = {}
    for m in DATE_RE.finditer(line):
        center = (m.start() + m.end()) / 2
        distances = [abs(center - c) for c in centers]
        col = min(range(3), key=lambda k: distances[k])
        if distances[col] <= 8.5 and (col not in assigned or distances[col] < assigned[col][1]):
            assigned[col] = (m, distances[col])
    return {k: v[0] for k, v in assigned.items()}


def canonical_grade(text):
    matches = list(GRADE_RE.finditer(text))
    if not matches:
        return ""
    value = re.sub(r"\s+", " ", matches[-1].group(0)).strip()
    value = value[0].upper() + value[1:]
    m = re.fullmatch(r"(Grade|Protracted)\s*([123])", value, re.IGNORECASE)
    if m:
        return f"{m.group(1).capitalize()} {m.group(2)}"
    return "Ungraded" if value.lower() == "ungraded" else value


def find_anchors(lines, geometry):
    anchors = []
    centers = geometry["date_centers"]
    for i, line in enumerate(lines):
        if is_furniture(line):
            continue
        dates = assign_dates(line, centers)
        if 2 not in dates:
            continue
        first_date_start = min(m.start() for m in dates.values())
        prefix = line[:first_date_start]
        grade = canonical_grade(prefix)
        tail = line[dates[2].end():]
        if grade or re.search(r"\d", tail):
            anchors.append(i)
    return anchors


def clean_cell_text(s):
    return re.sub(r"\s+", " ", s).strip()


def country_score(candidate):
    key = country_key(candidate)
    compact = key.replace(" ", "")
    if not key:
        return (0.0, "none", "")
    if key in COUNTRY_BY_KEY:
        return (100.0, "exact", COUNTRY_BY_KEY[key])
    if compact in COUNTRY_BY_COMPACT:
        return (98.0, "compact", COUNTRY_BY_COMPACT[compact])
    best_country = ""
    best_ratio = 0.0
    for country in COUNTRIES:
        ratio = difflib.SequenceMatcher(None, compact, compact_country_key(country)).ratio()
        if ratio > best_ratio:
            best_ratio = ratio
            best_country = country
    return (best_ratio * 100.0, "fuzzy", best_country)


def parse_int_cell(cell):
    text = clean_cell_text(cell)
    if not text:
        return None, "empty"
    if re.fullmatch(r"[-–—]+", text):
        return None, "dash"
    squashed = re.sub(r"[\s,\u202f']", "", text)
    if re.fullmatch(r"\d+", squashed):
        return int(squashed), "number"
    if re.fullmatch(r"\d{1,3}(?:\.\d{3})+", squashed):
        return int(squashed.replace(".", "")), "number"
    if re.fullmatch(r"[\d.\s,\u202f']+", text):
        digits = re.sub(r"\D", "", text)
        if digits:
            return int(digits), "uncertain"
    return None, "uncertain"


def numeric_cells(line, end_date_match, offsets):
    if end_date_match is None:
        return "", "", ""
    date_center = (end_date_match.start() + end_date_match.end()) / 2
    assigned = {}
    for start, end, text in tail_chunks(line, end_date_match.end()):
        offset = (start + end) / 2 - date_center
        distances = [abs(offset - expected) for expected in offsets]
        col = min(range(4), key=lambda k: distances[k])
        if distances[col] <= 7.5 and (col not in assigned or distances[col] < assigned[col][1]):
            assigned[col] = (text, distances[col])
    return (
        assigned.get(0, ("", 0))[0],
        assigned.get(1, ("", 0))[0],
        assigned.get(2, ("", 0))[0],
    )


def adjusted_country_end(line, base_end):
    if 0 < base_end < len(line) and line[base_end - 1].isalpha() and line[base_end].isalpha():
        start = base_end - 1
        while start > 0 and line[start - 1].isalpha():
            start -= 1
        prefix = clean_cell_text(line[:start])
        score, match_type, _ = country_score(prefix)
        if base_end - start <= 5 and (match_type in ("exact", "compact") or score >= 90.0):
            return start
    return base_end


def collect_row_lines(lines, anchor_idx, geometry):
    pre = []
    j = anchor_idx - 1
    while j >= 0 and len(pre) < 4:
        line = lines[j]
        if not line.strip() or is_furniture(line):
            break
        if fragment_line(line, geometry):
            pre.insert(0, j)
            j -= 1
        else:
            break

    post = []
    j = anchor_idx + 1
    while j < len(lines) and len(post) < 3:
        line = lines[j]
        if not line.strip() or is_furniture(line):
            break
        if fragment_line(line, geometry):
            post.append(j)
            j += 1
        else:
            break
    return pre + [anchor_idx] + post


def assemble_row(lines, anchor_idx, geometry):
    anchor = lines[anchor_idx]
    dates = assign_dates(anchor, geometry["date_centers"])
    first_date_start = min(m.start() for m in dates.values()) if dates else len(anchor)
    grade = canonical_grade(anchor[:first_date_start])

    local_geometry = dict(geometry)
    grade_matches = list(GRADE_RE.finditer(anchor[:first_date_start]))
    if grade_matches:
        local_geometry["event_end"] = grade_matches[-1].start()

    row_line_idxs = collect_row_lines(lines, anchor_idx, local_geometry)
    country_end = geometry["country_end"]
    event_end = local_geometry["event_end"]
    entries = []
    for idx in row_line_idxs:
        line = lines[idx]
        line_country_end = adjusted_country_end(line, country_end)
        entries.append({
            "idx": idx,
            "country": clean_cell_text(line[:line_country_end]),
            "event": clean_cell_text(line[line_country_end:event_end]),
        })

    country_parts = [(pos, e["country"]) for pos, e in enumerate(entries) if e["country"]]
    best = None
    if country_parts:
        for a in range(len(country_parts)):
            for b in range(a, len(country_parts)):
                selected = country_parts[a:b + 1]
                candidate = " ".join(p[1] for p in selected)
                score, match_type, canonical = country_score(candidate)
                compact_len = len(candidate.replace(" ", ""))
                coverage = (country_parts[b][0] - country_parts[a][0] + 1) / max(1, entries[-1]["idx"] - entries[0]["idx"] + 1)
                rank = score + min(compact_len, 40) * 0.1 + coverage
                if best is None or rank > best[0]:
                    best = (rank, score, match_type, canonical, candidate, a, b)
    if best and (best[1] >= 78.0 or best[2] in ("exact", "compact")):
        _, score, match_type, canonical, candidate, a, b = best
        country = canonical
        first_pos = country_parts[a][0]
        last_pos = country_parts[b][0]
    else:
        score, match_type = 0.0, "none"
        candidate = " ".join(p[1] for p in country_parts)
        country = candidate
        first_pos = country_parts[0][0] if country_parts else 0
        last_pos = country_parts[-1][0] if country_parts else len(entries) - 1

    selected_entries = []
    for pos, entry in enumerate(entries):
        if entry["country"] and (pos < first_pos or pos > last_pos):
            continue
        selected_entries.append(entry)

    event = clean_cell_text(" ".join(e["event"] for e in selected_entries if e["event"]))
    country_words = country.split()
    if len(country_words) > 1 and event:
        last_word = country_words[-1]
        for cut in range(1, len(last_word)):
            suffix = last_word[cut:]
            if event.startswith(suffix + " "):
                event = clean_cell_text(event[len(suffix):])
                break

    total_cell, confirmed_cell, deaths_cell = numeric_cells(anchor, dates.get(2), geometry["numeric_offsets"])
    total, total_state = parse_int_cell(total_cell)
    confirmed, confirmed_state = parse_int_cell(confirmed_cell)
    deaths, deaths_state = parse_int_cell(deaths_cell)

    low = False
    if match_type in ("fuzzy", "compact", "none"):
        low = True
    if not grade:
        low = True
    if len(dates) < 3:
        low = True
    if "empty" in (total_state, confirmed_state, deaths_state) or "uncertain" in (total_state, confirmed_state, deaths_state):
        low = True

    raw = "\n".join(lines[idx] for idx in row_line_idxs).rstrip()
    return {
        "country_raw": country,
        "event_raw": event,
        "grade": grade,
        "date_notified": dates.get(0).group(0) if 0 in dates else None,
        "reporting_start": dates.get(1).group(0) if 1 in dates else None,
        "reporting_end": dates.get(2).group(0) if 2 in dates else None,
        "total_cases": total,
        "confirmed_cases": confirmed,
        "deaths": deaths,
        "raw": raw,
        "x_parse_confidence": "low" if low else "high",
    }


def extract_bulletin(pdf_path, bulletin_id):
    text = pdf_to_text(pdf_path)
    if not text:
        return {"bulletin": bulletin_id, "n_rows": 0, "rows": [], "error": "no text"}
    lines, start = find_table_lines(text)
    if not lines:
        return {"bulletin": bulletin_id, "n_rows": 0, "rows": [], "error": "table not found"}
    geometry = detect_geometry(lines)
    anchors = find_anchors(lines, geometry)
    rows = [assemble_row(lines, idx, geometry) for idx in anchors]
    rows = [r for r in rows if r["country_raw"] or r["total_cases"] is not None]
    return {"bulletin": bulletin_id, "n_rows": len(rows), "rows": rows}


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    files = sorted(f for f in os.listdir(RAW_DIR) if f.endswith(".pdf"))
    if len(sys.argv) > 1:
        files = files[: int(sys.argv[1])]
    summary = []
    for f in files:
        bid = f.replace(".pdf", "")
        res = extract_bulletin(os.path.join(RAW_DIR, f), bid)
        with open(os.path.join(OUT_DIR, f"{bid}.json"), "w") as fh:
            json.dump(res, fh, indent=1)
        summary.append((bid, res.get("n_rows", 0)))
        print(f"{bid}: {res.get('n_rows', 0)} rows")
    print(f"TOTAL: {sum(s[1] for s in summary)} rows across {len(summary)} bulletins")


if __name__ == "__main__":
    main()

"""Extract outbreak event rows from WHO AFRO weekly bulletin PDFs.

Input: data/raw/bulletins/*.pdf (text-based, parsed with pdftotext -layout)
Output: data/extracted/{bulletin_id}.json — raw rows + provenance
Table format (aligned columns): Country Event Grade date1 date2 date3 total confirmed deaths CFR
Rows may wrap across lines; each row is followed by a narrative paragraph.
"""
import json, os, re, subprocess, sys, unicodedata

RAW_DIR = os.path.join(os.path.dirname(__file__), "..", "data", "raw", "bulletins")
OUT_DIR = os.path.join(os.path.dirname(__file__), "..", "data", "extracted")

GRADES = ["Grade 3", "Grade 2", "Grade 1", "Protracted 3", "Protracted 2", "Protracted 1", "Ungraded"]
DATE_RE = re.compile(r"\b\d{1,2}-[A-Z][a-z]{2}-\d{2}\b")
NUM_RE = re.compile(r"^[\d,]+$")

def norm(s):
    return unicodedata.normalize("NFKC", s).replace("\u00a0", " ")

def pdf_to_text(path):
    try:
        r = subprocess.run(["pdftotext", "-layout", path, "-"], capture_output=True, timeout=60)
        return r.stdout.decode("utf-8", "ignore")
    except Exception:
        return ""

def find_table_lines(text):
    """Isolate the events-table region: after 'Ongoing Events' marker, before 'Closed events'."""
    lines = [norm(l) for l in text.splitlines()]
    start = None
    for i, l in enumerate(lines):
        if re.match(r"^\s*Ongoing Events\s*$", l):
            start = i + 1
            break
    if start is None:
        # fallback: after the 'All events currently being monitored' header block
        for i, l in enumerate(lines):
            if "All events currently being monitored" in l:
                start = i + 1
    if start is None:
        return [], -1
    end = len(lines)
    for i in range(start, len(lines)):
        if re.search(r"closed events", lines[i], re.I) and i > start + 20:
            end = i
            break
    return lines[start:end], start

def looks_like_row_end(line):
    return bool(DATE_RE.search(line)) and any(g in line for g in GRADES)

def merge_wrapped(lines):
    """Merge continuation lines into their row. A complete row ends with grade+dates+numbers."""
    rows, buf = [], ""
    for l in lines:
        stripped = l.strip()
        # skip page furniture
        if not stripped or "Go to overview" in l or "WEEKLY BULLETIN" in l or re.match(r"^\s*WEEK\s+\d+", l) \
           or "Health Emergency Information" in l or re.match(r"^\s*\d+\s*$", stripped):
            continue
        candidate = (buf + " " + stripped).strip() if buf else stripped
        if looks_like_row_end(candidate):
            rows.append(candidate)
            buf = ""
        else:
            # narrative paragraph detection: long lowercase-heavy text with no dates
            if len(stripped) > 90 and not DATE_RE.search(stripped) and buf == "":
                continue  # narrative, skip
            buf = candidate
    return rows

def parse_row(line):
    """Split aligned row into fields. Returns dict or None."""
    if not any(g in line for g in GRADES):
        return None
    dates = DATE_RE.findall(line)
    # tokens split on 2+ spaces preserve column structure
    parts = re.split(r"\s{2,}", line.strip())
    parts = [p.strip() for p in parts if p.strip()]
    if len(parts) < 4:
        # fallback: single-space split reconstruction
        return parse_row_loose(line, dates)
    country, event, grade = "", "", ""
    grade_idx = None
    for i, p in enumerate(parts):
        for g in GRADES:
            if g in p:
                grade = g
                grade_idx = i
                break
        if grade:
            break
    if grade_idx is None:
        return None
    country = parts[0] if grade_idx >= 1 else ""
    event = " ".join(parts[1:grade_idx]) if grade_idx > 1 else (parts[grade_idx].replace(grade, "").strip())
    # numbers: trailing numeric-ish columns after the dates
    tail = parts[grade_idx + 1:]
    nums = []
    for p in tail:
        cleaned = p.replace(",", "")
        if re.match(r"^\d+$", cleaned):
            nums.append(int(cleaned))
        elif p in ("-", "–"):
            nums.append(None)
    # heuristic mapping: total_cases, confirmed, deaths are the first 3 numbers after dates
    total = nums[0] if len(nums) > 0 else None
    confirmed = nums[1] if len(nums) > 1 else None
    deaths = nums[2] if len(nums) > 2 else None
    return {
        "country_raw": country, "event_raw": event, "grade": grade,
        "date_notified": dates[0] if len(dates) > 0 else None,
        "reporting_start": dates[1] if len(dates) > 1 else None,
        "reporting_end": dates[2] if len(dates) > 2 else (dates[-1] if dates else None),
        "total_cases": total, "confirmed_cases": confirmed, "deaths": deaths,
        "raw": line[:300],
    }

def parse_row_loose(line, dates):
    m = re.match(r"^\s*(.+?)\s{2,}(.+?)\s+(Grade \d|Protracted \d|Ungraded)\s+(.*)$", line)
    if not m:
        return None
    country, event, grade, rest = m.groups()
    nums = [int(n.replace(",", "")) for n in re.findall(r"(?<![\d.])(\d{1,3}(?:,\d{3})+|\d+)(?![\d.])", rest)]
    return {
        "country_raw": country.strip(), "event_raw": event.strip(), "grade": grade,
        "date_notified": dates[0] if len(dates) > 0 else None,
        "reporting_start": dates[1] if len(dates) > 1 else None,
        "reporting_end": dates[2] if len(dates) > 2 else (dates[-1] if dates else None),
        "total_cases": nums[0] if len(nums) > 0 else None,
        "confirmed_cases": nums[1] if len(nums) > 1 else None,
        "deaths": nums[2] if len(nums) > 2 else None,
        "raw": line[:300],
    }

def extract_bulletin(pdf_path, bulletin_id):
    text = pdf_to_text(pdf_path)
    if not text:
        return {"bulletin": bulletin_id, "rows": [], "error": "no text"}
    lines, start = find_table_lines(text)
    merged = merge_wrapped(lines)
    rows = []
    for mline in merged:
        r = parse_row(mline)
        if r and (r["total_cases"] is not None or r["country_raw"]):
            rows.append(r)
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

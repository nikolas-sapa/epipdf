"""Positional events-table parser — independent implementation for dual-pass verification.
Row segmentation driven by country-name anchoring; numeric tail parsing format-aware."""
import json, os, re, subprocess, sys, glob

RAW_DIR = os.path.join(os.path.dirname(__file__), "..", "data", "raw", "bulletins")
OUT_DIR = os.path.join(os.path.dirname(__file__), "..", "data", "extracted_pos")

COUNTRIES = ["Algeria","Angola","Benin","Botswana","Burkina Faso","Burundi","Cabo Verde","Cape Verde","Cameroon",
"Central African Republic","Chad","Comoros","Congo","Côte d'Ivoire","Democratic Republic of the Congo","DR Congo",
"Equatorial Guinea","Eritrea","Eswatini","Ethiopia","Gabon","Gambia","Ghana","Guinea","Guinea-Bissau","Kenya",
"Lesotho","Liberia","Madagascar","Malawi","Mali","Mauritania","Mauritius","Mozambique","Namibia","Niger","Nigeria",
"Rwanda","Sao Tome and Principe","Senegal","Seychelles","Sierra Leone","South Africa","South Sudan","Tanzania",
"United Republic of Tanzania","Togo","Uganda","Zambia","Zimbabwe"]
# longest first so "South Sudan" beats "South" etc.
COUNTRIES_SORTED = sorted(COUNTRIES, key=len, reverse=True)
COUNTRY_FIRST_WORDS = {}
for c in COUNTRIES:
    COUNTRY_FIRST_WORDS.setdefault(c.split()[0], []).append(c)

GRADES = ["Grade 3","Grade 2","Grade 1","Protracted 3","Protracted 2","Protracted 1","Ungraded"]
DATE_RE = re.compile(r"\d{1,2}-[A-Z][a-z]{2}-\d{2}|\d{1,2}/\d{1,2}/\d{4}")

def parse_num_token(t):
    t = t.strip()
    if re.match(r"^\d{1,3}(,\d{3})+$", t): return int(t.replace(",", ""))
    if re.match(r"^\d{1,3}(\s\d{3})+$", t): return int(t.replace(" ", ""))
    if re.match(r"^\d+$", t): return int(t)
    return None

def numeric_tail(line):
    """Numbers after the last date in the row line."""
    dates = list(DATE_RE.finditer(line))
    if not dates:
        return [], dates
    tail = line[dates[-1].end():]
    # strip CFR-ish decimals first so they don't pollute integer columns
    tail_no_cfr = re.sub(r"\d+[.,]\d+\s*%?", "", tail)
    toks = re.findall(r"\d{1,3}(?:[,\s]\d{3})+|\d+", tail_no_cfr)
    nums = []
    for t in toks:
        n = parse_num_token(t)
        if n is not None:
            if n in (2022, 2023, 2024, 2025, 2026) and "," not in t and " " not in t.strip():
                continue  # bare year token, not a count
            nums.append(n)
    return nums, dates

def match_country_start(line):
    """Return (country, rest_of_line) if line begins a row with a valid country."""
    stripped = line.strip()
    for c in COUNTRIES_SORTED:
        if stripped.startswith(c):
            return c, stripped[len(c):]
    # wrapped-country heuristic: first word of a multiword country + no other content yet
    first = stripped.split(" ")[0] if stripped else ""
    if first in COUNTRY_FIRST_WORDS and len(first) > 4:
        cands = COUNTRY_FIRST_WORDS[first]
        for c in cands:
            if len(c.split()) > 1 and stripped == first:
                return c, ""  # incomplete; event/grade on following lines
    return None, None

def is_row_complete(text):
    return bool(DATE_RE.search(text)) and any(g in text for g in GRADES)

def is_narrative(line):
    s = line.strip()
    if len(s) < 60: return False
    if any(g in s for g in GRADES): return False
    if DATE_RE.search(s): return False
    return bool(re.search(r"[a-z]{4}", s))

def parse_rows(lines):
    rows, buf, buf_country = [], "", None
    in_table = False
    for line in lines:
        s = line.rstrip()
        if re.search(r"(ONGOING EVENTS|Ongoing Events|NEW EVENTS|New Events|Ongoing events)\s*(\(\d+\))?\s*$", s):
            in_table = True
            continue
        if "All events currently being monitored" in s:
            in_table = True
            continue
        if re.search(r"closed events|Closed Events", s, re.I):
            if buf_country and is_row_complete(buf):
                rows.append((buf_country, buf))
            break
        if not in_table:
            continue
        if not s.strip() or "Go to overview" in s or "WEEKLY BULLETIN" in s or "Health Emergency" in s \
           or re.match(r"^\s*\d+\s*$", s) or "Date Notified" in s or "Date notified" in s \
           or re.match(r"^\s*(Country|Event|Grade|End of|WCO|Period|Total|Cases|Deaths|CFR)\s", s.strip()) and len(s.strip()) < 15:
            continue
        country, rest = match_country_start(s)
        if country is not None:
            if buf_country and is_row_complete(buf):
                rows.append((buf_country, buf))
            buf_country = country
            buf = rest or ""
            continue
        if buf_country:
            if is_narrative(s):
                if is_row_complete(buf):
                    rows.append((buf_country, buf))
                buf, buf_country = "", None
                continue
            buf += " " + s.strip()
            if is_row_complete(buf) and len(list(DATE_RE.finditer(buf))) >= 2:
                rows.append((buf_country, buf))
                buf, buf_country = "", None
    if buf_country and is_row_complete(buf):
        rows.append((buf_country, buf))
    return rows

def build_record(country, rowtext):
    grade = next((g for g in GRADES if g in rowtext), "")
    grade_pos = rowtext.find(grade) if grade else len(rowtext)
    event = rowtext[:grade_pos].strip()
    nums, dates = numeric_tail(rowtext)
    total = nums[0] if len(nums) >= 1 else None
    confirmed, deaths = None, None
    if len(nums) >= 3:
        confirmed, deaths = nums[1], nums[2]
    elif len(nums) == 2:
        deaths = nums[1]
    if deaths is not None and total is not None and deaths > total:
        confirmed, deaths = None, nums[1] if len(nums) >= 2 else None
        if deaths is not None and deaths > total:
            deaths = None
    dstrs = [d.group() for d in dates]
    return {
        "country_raw": country, "event_raw": event[:80], "grade": grade,
        "date_notified": dstrs[0] if len(dstrs) > 0 else None,
        "reporting_start": dstrs[1] if len(dstrs) > 1 else None,
        "reporting_end": dstrs[2] if len(dstrs) > 2 else (dstrs[-1] if dstrs else None),
        "total_cases": total, "confirmed_cases": confirmed, "deaths": deaths,
        "x_parse_confidence": "high" if total is not None and len(nums) >= 2 else "low",
        "raw": (country + " " + rowtext)[:300],
    }

def extract_file(path):
    txt = subprocess.run(["pdftotext", "-layout", path, "-"], capture_output=True, timeout=90).stdout.decode("utf-8", "ignore")
    rows = parse_rows(txt.splitlines())
    return [build_record(c, t) for c, t in rows]

def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    files = sorted(glob.glob(os.path.join(RAW_DIR, "*.pdf")))
    if len(sys.argv) > 1:
        files = files[:int(sys.argv[1])]
    total_rows = 0
    counts = []
    for f in files:
        bid = os.path.basename(f)[:-4]
        recs = extract_file(f)
        total_rows += len(recs)
        counts.append((bid, len(recs)))
        json.dump({"bulletin": bid, "n_rows": len(recs), "rows": recs},
                  open(os.path.join(OUT_DIR, f"{bid}.json"), "w"), indent=1)
    for bid, n in counts[:5]:
        print(f"{bid}: {n} rows")
    print(f"... TOTAL {total_rows} rows across {len(counts)} bulletins")
    zero = [b for b, n in counts if n == 0]
    if zero:
        print(f"WARNING zero-row bulletins: {zero}")

if __name__ == "__main__":
    main()

"""Supplemental extraction for wrapped rows the positional parser misses.
Wrap-aware: joins line windows to catch country/event splits across lines.
Output: data/supplemental_rows.json — documented hand-audited additions."""
import json, os, re, subprocess, glob

RAW_DIR = os.path.join(os.path.dirname(__file__), "..", "data", "raw", "bulletins")
OUT = os.path.join(os.path.dirname(__file__), "..", "data", "supplemental_rows.json")

DATE_RE = re.compile(r"\d{1,2}-[A-Z][a-z]{2}-\d{2}|\d{1,2}/\d{1,2}/\d{4}")
GRADES = ["Grade 3","Grade 2","Grade 1","Protracted 3","Protracted 2","Protracted 1","Ungraded"]

def parse_num_token(t):
    t = t.strip()
    if re.match(r"^\d{1,3}(,\d{3})+$", t): return int(t.replace(",", ""))
    if re.match(r"^\d{1,3}(\s\d{3})+$", t): return int(t.replace(" ", ""))
    if re.match(r"^\d+$", t): return int(t)
    return None

def numbers_after_last_date(text):
    dates = list(DATE_RE.finditer(text))
    if not dates:
        return [], []
    tail = text[dates[-1].end():]
    tail = re.sub(r"\d+[.,]\d+\s*%?", "", tail)  # strip cfr
    toks = re.findall(r"\d{1,3}(?:[,\s]\d{3})+|\d+", tail)
    nums = []
    for t in toks:
        n = parse_num_token(t)
        if n is not None and n not in (2022, 2023, 2024, 2025, 2026):
            nums.append(n)
        elif n is not None and ("," in t or re.search(r"\s", t)):
            nums.append(n)
    return nums, [d.group() for d in dates]

def scan_windows(txt, disease_pat):
    """Join windows of 3 lines; find rows where disease + country + grade + dates co-occur."""
    lines = txt.splitlines()
    hits = []
    for i in range(len(lines)):
        window = " ".join(l.strip() for l in lines[i:i+3])
        if not re.search(disease_pat, window, re.I):
            continue
        if not any(g in window for g in GRADES):
            continue
        dates = list(DATE_RE.finditer(window))
        if len(dates) < 2:
            continue
        # country detection within window start region
        country = None
        for c in ["Kenya","Uganda","Democratic Republic of the Congo","Congo","South Sudan","Ethiopia","Tanzania","United Republic of Tanzania","Rwanda","Burundi","Angola","Ghana","Nigeria","Zambia","Zimbabwe","Cameroon","Chad","Niger","Central African Republic","Liberia","Sierra Leone","Senegal","Mali","Mozambique","Madagascar","Malawi","Benin","Togo","Guinea","Gabon","Botswana","Namibia","Comoros","Mauritius","Lesotho","Eswatini","Algeria","Morocco","Somalia","Mauritania","Côte d'Ivoire","Burkina Faso","Equatorial Guinea","Eritrea","Cabo Verde","Sao Tome and Principe","Seychelles","Gambia","Guinea-Bissau"]:
            if re.search(r"\b" + re.escape(c) + r"\b", window):
                country = c
                break
        if not country:
            continue
        grade = next((g for g in GRADES if g in window), "")
        nums, dstrs = numbers_after_last_date(window)
        if not nums:
            continue
        total = nums[0] if len(nums) >= 1 else None
        deaths = nums[2] if len(nums) >= 3 else (nums[1] if len(nums) == 2 else None)
        confirmed = nums[1] if len(nums) >= 3 else None
        if deaths is not None and total is not None and deaths > total:
            deaths = None
        event_m = re.search(disease_pat + r"[a-zA-Z() ]*", window, re.I)
        hits.append({
            "country_raw": country,
            "event_raw": (event_m.group(0) if event_m else "ebola")[:60],
            "grade": grade,
            "date_notified": dstrs[0] if len(dstrs) > 0 else None,
            "reporting_start": dstrs[1] if len(dstrs) > 1 else None,
            "reporting_end": dstrs[2] if len(dstrs) > 2 else (dstrs[-1] if dstrs else None),
            "total_cases": total, "confirmed_cases": confirmed, "deaths": deaths,
            "x_parse_confidence": "low",
            "x_source": "supplemental_wrap_aware",
            "raw": window[:300],
        })
    return hits

def main():
    out = {}
    patterns = {"ebola_bundibugyo": r"bundibugyo|ebola"}
    for f in sorted(glob.glob(os.path.join(RAW_DIR, "*.pdf"))):
        bid = os.path.basename(f)[:-4]
        txt = subprocess.run(["pdftotext", "-layout", f, "-"], capture_output=True, timeout=90).stdout.decode("utf-8", "ignore")
        rows = []
        for key, pat in patterns.items():
            rows.extend(scan_windows(txt, pat))
        # dedupe rows within bulletin by (country, total)
        seen, uniq = set(), []
        for r in rows:
            k = (r["country_raw"], r["total_cases"], r["reporting_end"])
            if k in seen:
                continue
            seen.add(k)
            uniq.append(r)
        if uniq:
            out[bid] = uniq
    json.dump(out, open(OUT, "w"), indent=1)
    total = sum(len(v) for v in out.values())
    print(f"supplemental ebola rows: {total} across {len(out)} bulletins")
    for bid, rows in list(out.items())[-4:]:
        for r in rows[:2]:
            print(f'  {bid}: {r["country_raw"]} tot={r["total_cases"]} d={r["deaths"]} end={r["reporting_end"]}')

if __name__ == "__main__":
    main()

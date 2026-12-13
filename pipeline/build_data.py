"""Compile extracted rows into schema-conformant data/outbreaks.json + web/data/outbreaks.json."""
import json, os, re, glob
from collections import defaultdict

BASE = os.path.join(os.path.dirname(__file__), "..")
EXTRACTED = os.path.join(BASE, "data", "extracted")
AUDIT = os.path.join(BASE, "data", "audit.json")
OUT_DATA = os.path.join(BASE, "data", "outbreaks.json")
OUT_WEB = os.path.join(BASE, "web", "data", "outbreaks.json")

ISO3 = {
 "algeria":"DZA","angola":"AGO","benin":"BEN","botswana":"BWA","burkina faso":"BFA","burundi":"BDI",
 "cabo verde":"CPV","cape verde":"CPV","cameroon":"CMR","central african republic":"CAF","chad":"TCD",
 "comoros":"COM","congo":"COG","côte d'ivoire":"CIV","cote d'ivoire":"CIV","ivory coast":"CIV",
 "democratic republic of the congo":"COD","dr congo":"COD","drc":"COD","equatorial guinea":"GNQ",
 "eritrea":"ERI","eswatini":"SWZ","ethiopia":"ETH","gabon":"GAB","gambia":"GMB","ghana":"GHA",
 "guinea":"GIN","guinea-bissau":"GNB","kenya":"KEN","lesotho":"LSO","liberia":"LBR","madagascar":"MDG",
 "malawi":"MWI","mali":"MLI","mauritania":"MRT","mauritius":"MUS","mozambique":"MOZ","namibia":"NAM",
 "niger":"NER","nigeria":"NGA","rwanda":"RWA","sao tome and principe":"STP","senegal":"SEN",
 "seychelles":"SYC","sierra leone":"SLE","south africa":"ZAF","south sudan":"SSD",
 "tanzania":"TZA","united republic of tanzania":"TZA","togo":"TGO","uganda":"UGA","zambia":"ZMB","zimbabwe":"ZWE",
}
NAMES = {v: k.title() for k, v in ISO3.items()}
for iso, nice in [("COD","DR Congo"),("TZA","Tanzania"),("CAF","Central African Rep."),("CPV","Cabo Verde"),("CIV","Côte d'Ivoire")]:
    NAMES[iso] = nice

DISEASE_MAP = [
 (r"cholera", "cholera"), (r"mpox|monkeypox", "mpox"), (r"measles", "measles"),
 (r"dengue", "dengue"), (r"lassa", "lassa fever"), (r"meningitis|meningococ", "meningitis"),
 (r"marburg", "marburg"), (r"polio|cVDPV", "polio"), (r"yellow fever", "yellow fever"),
 (r"covid|sars-cov", "covid-19"), (r"ebola|bundibugyo|zaire ebolavirus|sudan ebolavirus", "ebola"), (r"malaria", "malaria"),
 (r"anthrax", "anthrax"), (r"typhoid", "typhoid"), (r"rabies", "rabies"),
 (r"plague", "plague"), (r"rift valley", "rift valley fever"), (r"zika", "zika"),
 (r"chikungunya", "chikungunya"), (r"influenza|flu\b", "influenza"), (r"diphtheria", "diphtheria"),
 (r"hepatitis", "hepatitis"), (r"shigell", "shigellosis"), (r"rotavirus", "rotavirus"),
 (r"leishmaniasis", "leishmaniasis"), (r"pertussis|whooping", "pertussis"), (r"tetanus", "tetanus"),
 (r"leptospirosis", "leptospirosis"), (r"dysentery", "dysentery"), (r"cutaneous ulcer|buruli", "buruli ulcer"),
 (r"MVD\b", "marburg"), (r"heavy metal", "heavy metal poisoning"), (r"undetermined", "undiagnosed illness"),
 (r"varicella|chickenpox", "varicella"), (r"mumps", "mumps"), (r"rubella", "rubella"), (r"norovirus", "norovirus"),
 (r"salmonell", "salmonellosis"), (r"e\. ?coli|escherichia", "e. coli"), (r"scabies", "scabies"),
 (r"crimen|crimean|cchf", "cchf"), (r"west nile", "west nile fever"), (r"ors\b|unknown", "unknown illness"),
]
HUMARITARIAN = re.compile(r"umanitaria|crisis|flood|drought|food insecurity|displacement|cyclone|earthquake|conflict|sudan|sahel|impact of", re.I)

def norm_disease(event):
    e = event.lower()
    for pat, name in DISEASE_MAP:
        if re.search(pat, e):
            return name
    return None

def norm_country(raw):
    c = re.sub(r"[^a-zA-ZÀ-ÿ\s\-']", "", raw).strip().lower()
    c = re.sub(r"\s+", " ", c)
    if c in ISO3:
        return ISO3[c]
    for name, iso in ISO3.items():
        if c.startswith(name) or name.startswith(c) and len(c) > 4:
            return iso
    return None

def week_key(bulletin_id):
    m = re.match(r"oew-(\d{4})-w(\d+)", bulletin_id)
    return (int(m.group(1)), int(m.group(2))) if m else (0, 0)

def load_rows(flagged):
    rows = []
    excluded = set()
    for f in sorted(glob.glob(os.path.join(EXTRACTED, "*.json"))):
        with open(f) as src:
            data = json.load(src)
        bid = data.get("bulletin", os.path.basename(f)[:-5])
        # Audit indices restart in each bulletin, before any filtering or deduplication.
        for index, r in enumerate(data.get("rows", [])):
            if (bid, index) in flagged:
                excluded.add((bid, index))
                continue
            rows.append((bid, r))
    if flagged != excluded:
        raise ValueError("Audit row references do not match the extraction. Run verification again.")
    return rows

def load_flagged():
    with open(AUDIT) as f:
        violations = json.load(f)["checks"]["arithmetic"]["violations"]
    return {(v["bulletin"], v["row_index"]) for v in violations if v["severity"] == "error"}

def main():
    flagged = load_flagged()
    rows = load_rows(flagged)
    print(f"{len(rows)} rows retained after excluding {len(flagged)} arithmetic error rows")
    # merge hand-verified supplemental rows (documented human extraction with provenance)
    supp_path = os.path.join(BASE, "data", "supplemental_rows.json")
    if os.path.exists(supp_path):
        with open(supp_path) as src:
            supp = json.load(src)
        for r in supp.get("rows", []):
            rows.append((r.get("bulletin", "supplemental"), r))
    series = defaultdict(dict)  # (iso, disease) -> {weekkey: row}
    skipped = {"country": 0, "disease": 0, "humanitarian": 0, "no_cases": 0}
    bulletins = set()
    for bid, r in rows:
        bulletins.add(bid)
        iso = norm_country(r.get("country_raw", ""))
        if not iso:
            skipped["country"] += 1
            continue
        event = r.get("event_raw", "")
        if HUMARITARIAN.search(event):
            skipped["humanitarian"] += 1
            continue
        disease = norm_disease(event)
        if not disease:
            skipped["disease"] += 1
            continue
        if r.get("total_cases") is None:
            skipped["no_cases"] += 1
            continue
        wk = week_key(bid)
        key = (iso, disease)
        wkstr = f"{wk[0]}-W{wk[1]:02d}"
        # keep latest extraction if duplicated
        series[key][wkstr] = {
            "week": wkstr,
            "cases_cum": r.get("total_cases"),
            "deaths_cum": r.get("deaths"),
            "grade": r.get("grade"),
            "sources": [{"bulletin": bid, "page": None}],
        }

    countries = defaultdict(lambda: defaultdict(list))
    for (iso, disease), weeks in series.items():
        ordered = [weeks[k] for k in sorted(weeks)]
        prev_cases, prev_deaths = None, None
        out_weeks = []
        for w in ordered:
            cum = w["cases_cum"]
            # The first retained cumulative value is a baseline snapshot, not a weekly increment.
            new = None if cum is None or prev_cases is None else max(0, cum - prev_cases)
            dcum = w["deaths_cum"]
            dnew = None if dcum is None or prev_deaths is None else max(0, dcum - prev_deaths)
            out_weeks.append({
                "week": w["week"], "cases_new": new, "cases_cum": cum,
                "deaths_new": dnew, "deaths_cum": dcum, "sources": w["sources"],
            })
            if cum is not None:
                prev_cases = cum
            if dcum is not None:
                prev_deaths = dcum
        countries[iso][disease] = out_weeks

    # A notification can precede its bulletin by up to 70 days.
    # Compare increases only with three consecutive weekly observations.
    import datetime as _dt

    def parse_notified(dstr):
        for fmt in ("%d-%b-%y", "%d/%m/%Y"):
            try:
                return _dt.datetime.strptime(dstr, fmt)
            except Exception:
                pass
        return None

    def week_to_date(wkstr):
        y, w = wkstr.split("-W")
        try:
            return _dt.datetime.strptime(f"{y} {w} 1", "%G %V %u")
        except Exception:
            return None

    feed = []
    # rebuild raw rows lookup for notification dates
    notified_map = {}
    for bid, r in rows:
        iso = norm_country(r.get("country_raw", ""))
        if not iso:
            continue
        disease = norm_disease(r.get("event_raw", ""))
        if not disease or HUMARITARIAN.search(r.get("event_raw", "")):
            continue
        wk = week_key(bid)
        wkstr = f"{wk[0]}-W{wk[1]:02d}"
        key = (iso, disease, wkstr)
        nd = parse_notified(r.get("date_notified") or "")
        if nd:
            notified_map[key] = nd

    for iso, diseases in countries.items():
        for disease, weeks in diseases.items():
            if not weeks:
                continue
            for w in reversed(weeks[-8:]):
                key = (iso, disease, w["week"])
                nd = notified_map.get(key)
                wd = week_to_date(w["week"])
                if nd and wd and 0 <= (wd - nd).days <= 70:
                    feed.append({"type": "new_event", "country": iso, "disease": disease, "week": w["week"],
                                 "text": f"{NAMES.get(iso, iso)}: {disease} notification dated {nd.day} {nd:%b %Y}"})
                    break
            if len(weeks) >= 3:
                w0, w1, w2 = weeks[-3:]
                dates = [week_to_date(w["week"]) for w in (w0, w1, w2)]
                if not all(dates) or any((b - a).days != 7 for a, b in zip(dates, dates[1:])):
                    continue
                if w2.get("cases_new") and w1.get("cases_new") and w1["cases_new"] >= 15 and w2["cases_new"] >= 1.5 * w1["cases_new"]:
                    feed.append({"type": "surge", "country": iso, "disease": disease, "week": w2["week"],
                                 "text": f"{NAMES.get(iso, iso)} {disease}: cases added rose from {w1['cases_new']:,} to {w2['cases_new']:,}"})
    # dedupe identical type+country+disease, keep latest week
    seen = {}
    for f in feed:
        k = (f["type"], f["country"], f["disease"])
        if k not in seen or f["week"] > seen[k]["week"]:
            seen[k] = f
    feed = list(seen.values())

    audit = {"cells_total": 0, "agreement_pct": 0, "flagged": 0, "groundtruth_check": {"disease": "cholera", "match_pct": 0}}
    ledger = {}
    if os.path.exists(AUDIT):
        with open(AUDIT) as src:
            a = json.load(src)
        chk = a.get("checks", {})
        gt = chk.get("groundtruth", {})
        arith = chk.get("arithmetic", {})
        longi = chk.get("longitudinal", {})
        silences = chk.get("silences", [])
        nchecks = gt.get("checks", 0)
        nmatch = gt.get("match", 0)
        audit = {
            "cells_total": a.get("cells_total", 0),
            "agreement_pct": a.get("agreement_pct", 0),
            "flagged": len(a.get("flagged_rows", [])),
            "pass_rate": float(str(a.get("summary_text", "")).split("%")[0].split()[-1]) if "%" in a.get("summary_text", "") else 0,
            "groundtruth_check": {"disease": "cholera", "match_pct": round(100.0 * nmatch / nchecks, 1) if nchecks else 0, "checks": nchecks, "passed": nmatch},
        }
        ledger = {
            "arith_pass": arith.get("pass", 0),
            "arith_fail": arith.get("fail", 0),
            "longitudinal_consistent": longi.get("consistent", 0),
            "revisions": longi.get("revisions", 0),
            "suspect": longi.get("suspect", 0),
            "rows_excluded": len(flagged),
            "silences": len(silences) if isinstance(silences, list) else 0,
        }
        # publish the full audit alongside the dataset
        import shutil
        os.makedirs(os.path.join(BASE, "web", "data"), exist_ok=True)
        shutil.copy(AUDIT, os.path.join(BASE, "web", "data", "audit.json"))

    out = {
        "meta": {"generated": _dt.datetime.now(_dt.timezone.utc).isoformat().replace("+00:00", "Z"),
                 "bulletins_processed": len(bulletins), "audit": audit, "ledger": ledger},
        "countries": [
            {"iso3": iso, "name": NAMES.get(iso, iso),
             "diseases": [{"disease": d, "weeks": w} for d, w in sorted(diseases.items())]}
            for iso, diseases in sorted(countries.items())
        ],
        "feed": sorted(feed, key=lambda x: x.get("week", ""), reverse=True)[:50],
    }
    for path in (OUT_DATA, OUT_WEB):
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "w") as f:
            json.dump(out, f, indent=1)
    nseries = sum(len(d) for d in countries.values())
    print(f"countries: {len(countries)}, disease-series: {nseries}, feed items: {len(feed)}")
    print(f"skipped: {skipped}")

if __name__ == "__main__":
    main()

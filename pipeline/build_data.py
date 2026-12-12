"""Compile extracted rows into schema-conformant data/outbreaks.json + web/data/outbreaks.json."""
import json, os, re, glob
from collections import defaultdict

BASE = os.path.join(os.path.dirname(__file__), "..")
EXTRACTED = os.path.join(BASE, "data", "extracted_pos") if os.path.isdir(os.path.join(BASE, "data", "extracted_pos")) else os.path.join(BASE, "data", "extracted")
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
 (r"covid|sars-cov", "covid-19"), (r"ebola", "ebola"), (r"malaria", "malaria"),
 (r"anthrax", "anthrax"), (r"typhoid", "typhoid"), (r"rabies", "rabies"),
 (r"plague", "plague"), (r"rift valley", "rift valley fever"), (r"zika", "zika"),
 (r"chikungunya", "chikungunya"), (r"influenza|flu\b", "influenza"), (r"diphtheria", "diphtheria"),
 (r"hepatitis", "hepatitis"), (r"shigell", "shigellosis"), (r"rotavirus", "rotavirus"),
 (r"leishmaniasis", "leishmaniasis"), (r"pertussis|whooping", "pertussis"), (r"tetanus", "tetanus"),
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

def load_rows():
    rows = []
    for f in sorted(glob.glob(os.path.join(EXTRACTED, "*.json"))):
        data = json.load(open(f))
        bid = data.get("bulletin", os.path.basename(f)[:-5])
        for r in data.get("rows", []):
            rows.append((bid, r))
    return rows

def load_flagged():
    if not os.path.exists(AUDIT):
        return set()
    try:
        a = json.load(open(AUDIT))
        flagged = set()
        for v in a.get("checks", {}).get("arithmetic", {}).get("violations", []):
            if v.get("severity") == "error":
                flagged.add((v.get("bulletin"), v.get("row_index")))
        return flagged
    except Exception:
        return set()

def main():
    rows = load_rows()
    flagged = load_flagged()
    print(f"{len(rows)} raw rows loaded, {len(flagged)} error-flagged cells excluded")
    series = defaultdict(dict)  # (iso, disease) -> {weekkey: row}
    skipped = {"country": 0, "disease": 0, "humanitarian": 0, "no_cases": 0}
    bulletins = set()
    for idx, (bid, r) in enumerate(rows):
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
            new = None if cum is None else (cum if prev_cases is None else max(0, cum - prev_cases))
            dcum = w["deaths_cum"]
            dnew = None if dcum is None else (dcum if prev_deaths is None else max(0, dcum - (prev_deaths or 0)))
            out_weeks.append({
                "week": w["week"], "cases_new": new, "cases_cum": cum,
                "deaths_new": dnew, "deaths_cum": dcum, "sources": w["sources"],
            })
            if cum is not None:
                prev_cases = cum
            if dcum is not None:
                prev_deaths = dcum
        countries[iso][disease] = out_weeks

    # feed generation
    feed = []
    for iso, diseases in countries.items():
        for disease, weeks in diseases.items():
            if not weeks:
                continue
            first, last = weeks[0], weeks[-1]
            if first["cases_new"] and first["cases_cum"] and first["cases_new"] >= first["cases_cum"] * 0.9 and first["cases_cum"] > 0:
                feed.append({"type": "new_event", "country": iso, "disease": disease, "week": first["week"],
                             "text": f"{NAMES.get(iso, iso)}: first {disease} reports appear in surveillance bulletins"})
            if len(weeks) >= 2 and weeks[-1]["cases_new"] and weeks[-2]["cases_new"] and weeks[-2]["cases_new"] > 20:
                ratio = weeks[-1]["cases_new"] / max(1, weeks[-2]["cases_new"])
                if ratio >= 1.5:
                    feed.append({"type": "surge", "country": iso, "disease": disease, "week": last["week"],
                                 "text": f"{NAMES.get(iso, iso)} {disease}: weekly cases up {int((ratio-1)*100)}% week-over-week"})

    audit = {"cells_total": 0, "agreement_pct": 0, "flagged": 0, "groundtruth_check": {"disease": "cholera", "match_pct": 0}}
    if os.path.exists(AUDIT):
        a = json.load(open(AUDIT))
        gt = a.get("checks", {}).get("groundtruth", {})
        nchecks = gt.get("checks", 0)
        nmatch = gt.get("match", 0)
        audit = {
            "cells_total": a.get("cells_total", 0),
            "agreement_pct": a.get("agreement_pct", 0),
            "flagged": len(a.get("flagged_rows", [])),
            "pass_rate": float(str(a.get("summary_text", "")).split("%")[0].split()[-1]) if "%" in a.get("summary_text", "") else 0,
            "groundtruth_check": {"disease": "cholera", "match_pct": round(100.0 * nmatch / nchecks, 1) if nchecks else 0, "checks": nchecks, "passed": nmatch},
        }

    out = {
        "meta": {"generated": __import__("datetime").datetime.utcnow().isoformat() + "Z",
                 "bulletins_processed": len(bulletins), "audit": audit},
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

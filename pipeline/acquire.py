"""Acquire WHO AFRO Weekly Bulletin PDFs from WHO IRIS (DSpace 7 REST API)."""
import json, os, re, sys, time, urllib.request

OUT_DIR = os.path.join(os.path.dirname(__file__), "..", "data", "raw", "bulletins")
INDEX_FILE = os.path.join(OUT_DIR, "index.json")
API = "https://iris.who.int/server/api"
QUERY = '%22Weekly%20Bulletin%20on%20Outbreak%20and%20other%20Emergencies%22'
UA = {"User-Agent": "Mozilla/5.0 (epipdf research)", "Accept": "application/json"}

def get_json(url, retries=3):
    for attempt in range(retries):
        try:
            req = urllib.request.Request(url, headers=UA)
            return json.loads(urllib.request.urlopen(req, timeout=40).read())
        except Exception as e:
            if attempt == retries - 1:
                print(f"  FAIL {url[:80]}: {e}")
                return None
            time.sleep(2 * (attempt + 1))

def parse_week_year(name):
    m = re.search(r"[Ww]eek\s*:?\s*(\d{1,2})\s*[:)]?\s*.*?(\d{4})", name)
    if not m:
        m2 = re.search(r":\s*(\d{1,2})\s*:", name)
        y = re.search(r"(\d{4})", name)
        if m2 and y:
            return int(m2.group(1)), int(y.group(1))
        return None, None
    return int(m.group(1)), int(m.group(2))

def enumerate_bulletins():
    items, page = [], 0
    while True:
        url = f"{API}/discover/search/objects?query={QUERY}&size=100&page={page}"
        data = get_json(url)
        if not data:
            break
        sr = data.get("_embedded", {}).get("searchResult", {})
        objs = sr.get("_embedded", {}).get("objects", [])
        if not objs:
            break
        for o in objs:
            ie = o.get("_embedded", {}).get("indexableObject", {})
            name = ie.get("name", "")
            if not name.lower().startswith("weekly bulletin on outbreak"):
                continue
            week, year = parse_week_year(name)
            items.append({"name": name, "uuid": ie.get("uuid"), "handle": ie.get("handle"),
                          "week": week, "year": year})
        total_pages = sr.get("page", {}).get("totalPages", 1)
        print(f"page {page+1}/{total_pages}: {len(items)} series items so far")
        page += 1
        if page >= total_pages:
            break
        time.sleep(0.5)
    return items

def find_pdf_bitstream(uuid):
    bundles = get_json(f"{API}/core/items/{uuid}/bundles")
    if not bundles:
        return None
    for b in bundles.get("_embedded", {}).get("bundles", []):
        if b.get("name") != "ORIGINAL":
            continue
        bs = get_json(f"{API}/core/bundles/{b['uuid']}/bitstreams")
        if not bs:
            continue
        for s in bs.get("_embedded", {}).get("bitstreams", []):
            if s.get("name", "").lower().endswith(".pdf"):
                return s.get("uuid"), s.get("name")
    return None

def download(bs_uuid, dest):
    if os.path.exists(dest) and os.path.getsize(dest) > 100000:
        return True
    try:
        req = urllib.request.Request(f"{API}/core/bitstreams/{bs_uuid}/content",
                                     headers={"User-Agent": UA["User-Agent"]})
        with urllib.request.urlopen(req, timeout=90) as r, open(dest, "wb") as f:
            f.write(r.read())
        return True
    except Exception as e:
        print(f"  DL FAIL {dest}: {e}")
        return False

def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    max_items = int(sys.argv[1]) if len(sys.argv) > 1 else 0
    items = enumerate_bulletins()
    # prefer 2024-2026, dedupe by (year, week) keeping first
    seen, selected = set(), []
    for it in sorted(items, key=lambda x: (-(x["year"] or 0), -(x["week"] or 0))):
        if not it["year"] or it["year"] < 2024:
            continue
        key = (it["year"], it["week"])
        if key in seen:
            continue
        seen.add(key)
        selected.append(it)
    print(f"{len(selected)} unique bulletins 2024+")
    if max_items:
        selected = selected[:max_items]
    index, done = [], 0
    for it in selected:
        bs = find_pdf_bitstream(it["uuid"])
        if not bs:
            print(f"  no pdf: {it['name'][:60]}")
            continue
        bs_uuid, fname = bs
        safe = f"oew-{it['year']}-w{it['week']:02d}.pdf"
        dest = os.path.join(OUT_DIR, safe)
        if download(bs_uuid, dest):
            done += 1
            index.append({**it, "file": safe, "bitstream": bs_uuid})
            print(f"  [{done}/{len(selected)}] {safe}")
        time.sleep(0.4)
    with open(INDEX_FILE, "w") as f:
        json.dump(index, f, indent=1)
    print(f"DONE: {done} bulletins -> {OUT_DIR}")

if __name__ == "__main__":
    main()

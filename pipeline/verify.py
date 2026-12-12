"""Verification engine for EpiPDF extracted outbreak rows.

Reads data/extracted/*.json and writes data/audit.json by default.
Stdlib only.
"""
import argparse
import csv
import json
import os
import re
import sys
import unicodedata
import urllib.request
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
from io import StringIO

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
DEFAULT_EXTRACTED_DIR = os.path.join(ROOT, "data", "extracted")
DEFAULT_AUDIT_PATH = os.path.join(ROOT, "data", "audit.json")
DEFAULT_GROUNDTRUTH_PATH = os.path.join(ROOT, "data", "groundtruth.json")

NUMERIC_FIELDS = ("total_cases", "confirmed_cases", "deaths")
COMPARE_FIELDS = (
    "country_raw",
    "event_raw",
    "grade",
    "date_notified",
    "reporting_start",
    "reporting_end",
    "total_cases",
    "confirmed_cases",
    "deaths",
    "x_parse_confidence",
    "raw",
)
COMPARE_NUMERIC_FIELDS = set(NUMERIC_FIELDS + ("x_parse_confidence",))
CORE_COMPARE_FIELDS = set(COMPARE_FIELDS) - {"raw", "x_parse_confidence"}
MONTHS = {
    "jan": 1, "feb": 2, "mar": 3, "apr": 4, "may": 5, "jun": 6,
    "jul": 7, "aug": 8, "sep": 9, "oct": 10, "nov": 11, "dec": 12,
}

COUNTRY_ALIASES = {
    "drc": "democratic republic of the congo",
    "dr congo": "democratic republic of the congo",
    "democratic republic of congo": "democratic republic of the congo",
    "congo kinshasa": "democratic republic of the congo",
    "ivory coast": "cote d ivoire",
    "cape verde": "cabo verde",
    "swaziland": "eswatini",
    "tanzania": "united republic of tanzania",
}

ISO3_COUNTRIES = {
    "dza": "algeria", "ago": "angola", "ben": "benin", "bwa": "botswana",
    "bfa": "burkina faso", "bdi": "burundi", "cpv": "cabo verde", "cmr": "cameroon",
    "caf": "central african republic", "tcd": "chad", "com": "comoros", "cog": "congo",
    "civ": "cote d ivoire", "cod": "democratic republic of the congo", "gnq": "equatorial guinea",
    "eri": "eritrea", "swz": "eswatini", "eth": "ethiopia", "gab": "gabon",
    "gmb": "gambia", "gha": "ghana", "gin": "guinea", "gnb": "guinea bissau",
    "ken": "kenya", "lso": "lesotho", "lbr": "liberia", "mdg": "madagascar",
    "mwi": "malawi", "mli": "mali", "mrt": "mauritania", "mus": "mauritius",
    "moz": "mozambique", "nam": "namibia", "ner": "niger", "nga": "nigeria",
    "rwa": "rwanda", "stp": "sao tome and principe", "sen": "senegal", "syc": "seychelles",
    "sle": "sierra leone", "zaf": "south africa", "ssd": "south sudan", "tgo": "togo",
    "uga": "uganda", "tza": "united republic of tanzania", "zmb": "zambia", "zwe": "zimbabwe",
}

WHO_CHOLERA_CSV = {
    2023: "https://who.maps.arcgis.com/sharing/rest/content/items/dbd155b6cd2b4ccba80940715cbca248/data",
    2024: "https://who.maps.arcgis.com/sharing/rest/content/items/6e1aec6376fb4bfd841ccfd05087d717/data",
    2025: "https://who.maps.arcgis.com/sharing/rest/content/items/dca60af790ee46638ba851aa72a8654a/data",
    2026: "https://who.maps.arcgis.com/sharing/rest/content/items/3aa7bfec5da047a7ba7d4f9bcebd0061/data",
}
WHO_SOURCE = "WHO Global Cholera and AWD dashboard public CSV, ArcGIS item download"
WHO_DOWNLOAD_PAGE = "https://who-global-cholera-and-awd-dashboard-1-who.hub.arcgis.com/pages/data-download"
LIVE_GT_TOLERANCE_PCT = 2.0


def clean_space(value):
    return re.sub(r"\s+", " ", str(value)).strip()


def strip_accents(value):
    return "".join(
        ch for ch in unicodedata.normalize("NFKD", str(value))
        if not unicodedata.combining(ch)
    )


def norm_text(value):
    if value is None:
        return ""
    text = strip_accents(value).casefold()
    text = re.sub(r"[^a-z0-9]+", " ", text)
    return re.sub(r"\s+", " ", text).strip()


def canonical_country(value):
    key = norm_text(value)
    key = ISO3_COUNTRIES.get(key, key)
    return COUNTRY_ALIASES.get(key, key)


def canonical_event(value):
    return norm_text(value)


def parse_number(value):
    if value is None:
        return None, None
    if isinstance(value, bool):
        return None, "boolean is not a valid count"
    if isinstance(value, int):
        return value, None
    if isinstance(value, float):
        return int(value) if value.is_integer() else value, None
    text = clean_space(value)
    if text.casefold() in {"", "-", "–", "—", "na", "n/a", "none", "null"}:
        return None, None
    compact = re.sub(r"[\s,\u202f]", "", text)
    if re.fullmatch(r"[-+]?\d+", compact):
        return int(compact), None
    if re.fullmatch(r"[-+]?\d+\.\d+", compact):
        return float(compact), None
    return None, "invalid numeric value %r" % value


def has_numeric_value(row, field):
    value = row.get(field)
    if value is None:
        return False
    if isinstance(value, str) and value.strip().casefold() in {"", "-", "–", "—", "na", "n/a", "none", "null"}:
        return False
    return True


def parse_date_value(value):
    if value is None:
        return None
    text = clean_space(value)
    m = re.fullmatch(r"(\d{1,2})-([A-Za-z]{3})-(\d{2,4})", text)
    if m:
        day, mon, year = m.groups()
        month = MONTHS.get(mon.casefold())
        if not month:
            return None
        year = int(year)
        if year < 100:
            year += 2000 if year < 70 else 1900
        return (year, month, int(day))
    m = re.fullmatch(r"(20\d{2})-(\d{1,2})-(\d{1,2})", text)
    if m:
        return tuple(int(x) for x in m.groups())
    return None


def bulletin_year_week(bulletin_id):
    text = str(bulletin_id or "")
    m = re.search(r"(20\d{2})\D{0,10}[wW](\d{1,2})\b", text)
    if m:
        return int(m.group(1)), int(m.group(2))
    m = re.search(r"[wW](\d{1,2})\D{0,10}(20\d{2})", text)
    if m:
        return int(m.group(2)), int(m.group(1))
    m = re.search(r"(20\d{2})", text)
    if m:
        return int(m.group(1)), 0
    return None, None


def bulletin_sort_key(item):
    year, week = bulletin_year_week(item.get("bulletin"))
    if year is None:
        return (1, 0, 0, str(item.get("bulletin") or ""))
    return (0, year, week or 0, str(item.get("bulletin") or ""))


def bulletin_weeks_ahead(year, week, count):
    try:
        start = date.fromisocalendar(year, week, 1)
    except ValueError:
        return None
    target = start + timedelta(weeks=count)
    iso = target.isocalendar()
    return (iso.year, iso.week)


def row_ref(bulletin, index):
    return "%s#row-%d" % (bulletin, index + 1)


def row_public(row):
    return {
        "country": row.get("country_raw"),
        "event": row.get("event_raw"),
    }


def add_flag(flag_map, bulletin, row_index, reason, severity):
    key = (bulletin, row_index)
    item = {"reason": reason, "severity": severity}
    if item not in flag_map[key]:
        flag_map[key].append(item)


def dual_filename_parts(filename):
    if not filename.endswith(".json"):
        return None, None
    stem = filename[:-5]
    lower = stem.casefold()
    for tag in ("strict", "loose"):
        for sep in (".", "_", "-"):
            suffix = sep + tag
            if lower.endswith(suffix):
                return stem[:-len(suffix)], tag
    return None, None


def load_json_file(path):
    with open(path, "r", encoding="utf-8") as fh:
        return json.load(fh)


def load_extracted(extracted_dir):
    bulletins = []
    errors = []
    if not os.path.isdir(extracted_dir):
        return bulletins, [{"path": extracted_dir, "error": "extracted directory does not exist"}]
    for name in sorted(os.listdir(extracted_dir)):
        if not name.endswith(".json"):
            continue
        base, tag = dual_filename_parts(name)
        if tag:
            continue
        path = os.path.join(extracted_dir, name)
        try:
            payload = load_json_file(path)
        except Exception as exc:
            errors.append({"path": path, "error": "invalid JSON: %s" % exc})
            continue
        rows = payload.get("rows", [])
        if not isinstance(rows, list):
            errors.append({"path": path, "error": "rows is not a list"})
            rows = []
        bulletins.append({
            "bulletin": str(payload.get("bulletin") or os.path.splitext(name)[0]),
            "rows": [r for r in rows if isinstance(r, dict)],
            "path": path,
        })
    bulletins.sort(key=bulletin_sort_key)
    return bulletins, errors


def arithmetic_checks(bulletins, flag_map):
    violations = []
    pass_count = 0
    fail_count = 0
    rows_total = 0
    cells_total = 0
    rows_without_numeric = 0

    for bulletin in bulletins:
        bid = bulletin["bulletin"]
        for row_index, row in enumerate(bulletin["rows"]):
            rows_total += 1
            row_violations = []
            nums = {}
            row_cells = 0
            for field in NUMERIC_FIELDS:
                if not has_numeric_value(row, field):
                    nums[field] = None
                    continue
                row_cells += 1
                value, error = parse_number(row.get(field))
                nums[field] = value
                if error:
                    row_violations.append({
                        "type": "invalid_numeric",
                        "severity": "error",
                        "field": field,
                        "message": "%s: %s" % (field, error),
                    })
            cells_total += row_cells
            if row_cells == 0:
                rows_without_numeric += 1

            for field in NUMERIC_FIELDS:
                if nums.get(field) is not None and nums[field] < 0:
                    row_violations.append({
                        "type": "negative_count",
                        "severity": "error",
                        "field": field,
                        "message": "%s is negative (%s)" % (field, nums[field]),
                    })

            total = nums.get("total_cases")
            confirmed = nums.get("confirmed_cases")
            deaths = nums.get("deaths")

            if deaths is not None and total is not None and deaths > total:
                row_violations.append({
                    "type": "deaths_exceed_total_cases",
                    "severity": "error",
                    "total_cases": total,
                    "deaths": deaths,
                    "message": "deaths (%s) exceed total_cases (%s)" % (deaths, total),
                })
            if confirmed is not None and total is not None and confirmed > total:
                row_violations.append({
                    "type": "confirmed_exceed_total_cases",
                    "severity": "error",
                    "total_cases": total,
                    "confirmed_cases": confirmed,
                    "message": "confirmed_cases (%s) exceed total_cases (%s)" % (confirmed, total),
                })

            event_text = norm_text(row.get("event_raw"))
            humanitarian_exempt = "umanitaria" in event_text or (total is not None and total > 1000000)
            if (
                not humanitarian_exempt
                and deaths is not None
                and total is not None
                and total > 0
                and 0 <= deaths <= total
            ):
                cfr = deaths / total
                if cfr > 0.30:
                    row_violations.append({
                        "type": "cfr_above_30pct",
                        "severity": "warning",
                        "total_cases": total,
                        "deaths": deaths,
                        "cfr_pct": round(cfr * 100, 2),
                        "message": "implied CFR %.2f%% is outside the expected 0-30%% outbreak range" % (cfr * 100),
                    })

            if row_violations:
                fail_count += 1
                for violation in row_violations:
                    enriched = {
                        "bulletin": bid,
                        "row_index": row_index,
                        "row_ref": row_ref(bid, row_index),
                        **row_public(row),
                        **violation,
                    }
                    violations.append(enriched)
                    add_flag(flag_map, bid, row_index, violation["type"], violation["severity"])
            else:
                pass_count += 1

    return {
        "pass": pass_count,
        "fail": fail_count,
        "violations": violations,
        "rows_total": rows_total,
        "rows_without_numeric_cells": rows_without_numeric,
    }, cells_total


def row_choice_score(item):
    row_index, row = item
    date = parse_date_value(row.get("reporting_end")) or (0, 0, 0)
    total, _ = parse_number(row.get("total_cases"))
    return (date, total if total is not None else -1, -row_index)


def build_presence(bulletins):
    presence = defaultdict(dict)
    display = {}
    for bulletin_index, bulletin in enumerate(bulletins):
        grouped = defaultdict(list)
        for row_index, row in enumerate(bulletin["rows"]):
            country = canonical_country(row.get("country_raw"))
            event = canonical_event(row.get("event_raw"))
            if not country or not event:
                continue
            grouped[(country, event)].append((row_index, row))
        for key, candidates in grouped.items():
            chosen_index, chosen_row = max(candidates, key=row_choice_score)
            presence[key][bulletin_index] = (chosen_index, chosen_row)
            display[key] = {
                "country": chosen_row.get("country_raw"),
                "event": chosen_row.get("event_raw"),
            }
    return presence, display


def classify_decrease(previous, current, previous_row, current_row):
    drop = previous - current
    drop_fraction = drop / previous if previous else 1.0
    combined_text = " ".join(str(x or "") for x in (
        previous_row.get("raw"), current_row.get("raw"), current_row.get("event_raw")
    )).casefold()
    explicit_revision = bool(re.search(r"revis|correct|reclassif|adjust", combined_text))
    small_correction = drop_fraction <= 0.02 or (drop <= 10 and drop_fraction <= 0.05)
    if explicit_revision:
        return "revision", "explicit correction/revision language in row text"
    if small_correction:
        return "revision", "small decrease consistent with an administrative revision"
    return "suspect", "large unexplained decrease in cumulative total_cases"


def longitudinal_checks(bulletins, flag_map):
    presence, display = build_presence(bulletins)
    consistent = 0
    revisions = 0
    suspect = 0
    skipped = 0
    transitions = []
    consistent_samples = []

    for key in sorted(presence):
        occurrences = presence[key]
        for index in range(len(bulletins) - 1):
            if index not in occurrences or index + 1 not in occurrences:
                continue
            prev_index, prev_row = occurrences[index]
            curr_index, curr_row = occurrences[index + 1]
            prev_bid = bulletins[index]["bulletin"]
            curr_bid = bulletins[index + 1]["bulletin"]
            prev_total, prev_err = parse_number(prev_row.get("total_cases"))
            curr_total, curr_err = parse_number(curr_row.get("total_cases"))
            base = {
                "country": display[key]["country"],
                "event": display[key]["event"],
                "from_bulletin": prev_bid,
                "to_bulletin": curr_bid,
                "from_row_ref": row_ref(prev_bid, prev_index),
                "to_row_ref": row_ref(curr_bid, curr_index),
                "previous_total_cases": prev_total,
                "current_total_cases": curr_total,
            }
            if prev_err or curr_err or prev_total is None or curr_total is None:
                skipped += 1
                continue
            if curr_total >= prev_total:
                consistent += 1
                if len(consistent_samples) < 20:
                    consistent_samples.append({
                        **base,
                        "classification": "consistent",
                        "delta": curr_total - prev_total,
                    })
                continue
            classification, reason = classify_decrease(prev_total, curr_total, prev_row, curr_row)
            drop = prev_total - curr_total
            drop_pct = round((drop / prev_total) * 100, 2) if prev_total else None
            if classification == "revision":
                revisions += 1
                severity = "info"
            else:
                suspect += 1
                severity = "warning"
            transitions.append({
                **base,
                "classification": classification,
                "delta": curr_total - prev_total,
                "drop": drop,
                "drop_pct": drop_pct,
                "reason": reason,
            })
            add_flag(
                flag_map,
                curr_bid,
                curr_index,
                "longitudinal_%s_decrease" % classification,
                severity,
            )

    return {
        "consistent": consistent,
        "revisions": revisions,
        "suspect": suspect,
        "skipped_missing_total": skipped,
        "transitions": transitions,
        "consistent_samples": consistent_samples,
        "transition_detail_note": "transitions lists only decreases (revisions/suspect); up to 20 consistent examples are retained in consistent_samples",
        "decrease_classification_note": "decreases are revisions only when explicit correction language exists or the drop is small (<=2%, or <=10 cases and <=5%); larger unexplained decreases are suspect",
    }, presence, display


def input_coverage_gaps(bulletins):
    gaps = []
    for previous, current in zip(bulletins, bulletins[1:]):
        prev_year, prev_week = bulletin_year_week(previous["bulletin"])
        curr_year, curr_week = bulletin_year_week(current["bulletin"])
        if not (prev_year and prev_week and curr_year and curr_week):
            continue
        expected = bulletin_weeks_ahead(prev_year, prev_week, 1)
        if expected == (curr_year, curr_week):
            continue
        try:
            prev_date = date.fromisocalendar(prev_year, prev_week, 1)
            curr_date = date.fromisocalendar(curr_year, curr_week, 1)
            weeks_apart = int((curr_date - prev_date).days / 7)
        except ValueError:
            weeks_apart = None
        gaps.append({
            "from": previous["bulletin"],
            "to": current["bulletin"],
            "weeks_apart": weeks_apart,
            "missing_bulletin_files_estimate": (weeks_apart - 1) if weeks_apart and weeks_apart > 1 else None,
        })
    return gaps


def detect_silences(bulletins, presence, display, flag_map):
    silences = []
    count = len(bulletins)
    position_by_week = {}
    for index, bulletin in enumerate(bulletins):
        year, week = bulletin_year_week(bulletin["bulletin"])
        if year and week:
            position_by_week[(year, week)] = index

    for key in sorted(presence):
        occurrences = presence[key]
        positions = sorted(occurrences)
        for position in positions:
            year, week = bulletin_year_week(bulletins[position]["bulletin"])
            next_positions = []
            if year and week:
                complete_coverage = True
                for step in (1, 2):
                    next_key = bulletin_weeks_ahead(year, week, step)
                    next_position = position_by_week.get(next_key)
                    if next_position is None:
                        complete_coverage = False
                        break
                    next_positions.append(next_position)
                if not complete_coverage:
                    continue
            else:
                if position + 2 >= count:
                    continue
                next_positions = [position + 1, position + 2]
            if any(next_position in occurrences for next_position in next_positions):
                continue
            row_index, row = occurrences[position]
            last_bid = bulletins[position]["bulletin"]
            after_gap = max(next_positions)
            reappears = any(p > after_gap for p in positions)
            entry = {
                "country": display[key]["country"],
                "event": display[key]["event"],
                "last_seen": last_bid,
                "last_seen_row_ref": row_ref(last_bid, row_index),
                "missing_bulletins": [bulletins[next_position]["bulletin"] for next_position in next_positions],
                "reappeared": reappears,
                "type": "temporary_reporting_gap" if reappears else "reporting_stopped_or_closed",
            }
            if reappears:
                next_position = min(p for p in positions if p > after_gap)
                entry["next_seen"] = bulletins[next_position]["bulletin"]
            silences.append(entry)
            add_flag(flag_map, last_bid, row_index, "reporting_silence", "info")
    return silences


def occurrence_keys(rows):
    counts = defaultdict(int)
    keys = []
    for row in rows:
        base = (
            canonical_country(row.get("country_raw")),
            canonical_event(row.get("event_raw")),
            clean_space(row.get("date_notified") or ""),
            clean_space(row.get("reporting_end") or ""),
        )
        occurrence = counts[base]
        counts[base] += 1
        keys.append(base + (occurrence,))
    return keys


def pair_rows(rows_a, rows_b):
    keys_a = occurrence_keys(rows_a)
    keys_b = occurrence_keys(rows_b)
    by_key = defaultdict(list)
    for index_b, key in enumerate(keys_b):
        by_key[key].append(index_b)

    pairs = []
    used_a = set()
    used_b = set()
    for index_a, key in enumerate(keys_a):
        if by_key.get(key):
            index_b = by_key[key].pop(0)
            pairs.append((index_a, index_b, "key"))
            used_a.add(index_a)
            used_b.add(index_b)

    remaining_a = [i for i in range(len(rows_a)) if i not in used_a]
    remaining_b = [j for j in range(len(rows_b)) if j not in used_b]
    for index_a in list(remaining_a):
        if not remaining_b:
            break
        index_b = min(remaining_b, key=lambda j: (abs(j - index_a), j))
        if len(rows_a) == len(rows_b) or abs(index_b - index_a) <= 2:
            pairs.append((index_a, index_b, "positional_fallback"))
            used_a.add(index_a)
            used_b.add(index_b)
            remaining_a.remove(index_a)
            remaining_b.remove(index_b)
    pairs.sort(key=lambda item: item[0])
    return pairs, remaining_a, remaining_b


def compare_value(field, value):
    if value is None:
        return None
    if field in COMPARE_NUMERIC_FIELDS:
        number, error = parse_number(value)
        if error:
            return ("invalid", clean_space(value))
        return ("number", number)
    if field == "raw":
        return clean_space(value)
    return clean_space(value).casefold()


def short_value(value, limit=160):
    if value is None:
        return None
    text = str(value)
    return text if len(text) <= limit else text[:limit - 3] + "..."


def compare_rows(rows_a, rows_b):
    """Compare two parses of the same row list and return per-field agreement statistics."""
    pairs, only_a, only_b = pair_rows(rows_a, rows_b)
    fields = {
        field: {"compared": 0, "equal": 0, "agreement_pct": 100.0, "mismatches": []}
        for field in COMPARE_FIELDS
    }
    total_compared = 0
    total_equal = 0
    match_methods = defaultdict(int)

    for index_a, index_b, method in pairs:
        match_methods[method] += 1
        row_a = rows_a[index_a]
        row_b = rows_b[index_b]
        for field in COMPARE_FIELDS:
            value_a = row_a.get(field)
            value_b = row_b.get(field)
            compared = compare_value(field, value_a) == compare_value(field, value_b)
            stats = fields[field]
            stats["compared"] += 1
            if field in CORE_COMPARE_FIELDS:
                total_compared += 1
            if compared:
                stats["equal"] += 1
                if field in CORE_COMPARE_FIELDS:
                    total_equal += 1
            elif len(stats["mismatches"]) < 20:
                stats["mismatches"].append({
                    "a_index": index_a,
                    "b_index": index_b,
                    "a_value": short_value(value_a),
                    "b_value": short_value(value_b),
                })

    for index_a in only_a:
        for field in COMPARE_FIELDS:
            stats = fields[field]
            stats["compared"] += 1
            if field in CORE_COMPARE_FIELDS:
                total_compared += 1
            if len(stats["mismatches"]) < 20:
                stats["mismatches"].append({
                    "a_index": index_a,
                    "b_index": None,
                    "a_value": short_value(rows_a[index_a].get(field)),
                    "b_value": None,
                })
    for index_b in only_b:
        for field in COMPARE_FIELDS:
            stats = fields[field]
            stats["compared"] += 1
            if field in CORE_COMPARE_FIELDS:
                total_compared += 1
            if len(stats["mismatches"]) < 20:
                stats["mismatches"].append({
                    "a_index": None,
                    "b_index": index_b,
                    "a_value": None,
                    "b_value": short_value(rows_b[index_b].get(field)),
                })

    for field, stats in fields.items():
        stats["agreement_pct"] = round(100.0 * stats["equal"] / stats["compared"], 2) if stats["compared"] else 100.0
    if total_compared:
        overall_pct = round(100.0 * total_equal / total_compared, 2)
    else:
        overall_pct = 100.0 if not rows_a and not rows_b else 0.0
    return {
        "rows_a": len(rows_a),
        "rows_b": len(rows_b),
        "matched_rows": len(pairs),
        "match_methods": dict(match_methods),
        "only_a": only_a,
        "only_b": only_b,
        "fields": fields,
        "overall": {
            "compared": total_compared,
            "equal": total_equal,
            "agreement_pct": overall_pct,
            "fields_included": sorted(CORE_COMPARE_FIELDS),
            "fields_excluded": ["raw", "x_parse_confidence"],
        },
    }


def index_json_files(directory):
    if not directory or not os.path.isdir(directory):
        return {}
    return {
        os.path.splitext(name)[0]: os.path.join(directory, name)
        for name in sorted(os.listdir(directory))
        if name.endswith(".json")
    }


def discover_dual_pairs(extracted_dir, strict_dir=None, loose_dir=None):
    pairs = []
    strict_dir = strict_dir or os.path.join(extracted_dir, "strict")
    loose_dir = loose_dir or os.path.join(extracted_dir, "loose")
    strict_files = index_json_files(strict_dir)
    loose_files = index_json_files(loose_dir)
    for stem in sorted(set(strict_files) & set(loose_files)):
        pairs.append((stem, strict_files[stem], loose_files[stem]))

    seen = {(os.path.abspath(a), os.path.abspath(b)) for _, a, b in pairs}
    flat = defaultdict(dict)
    if os.path.isdir(extracted_dir):
        for name in sorted(os.listdir(extracted_dir)):
            base, tag = dual_filename_parts(name)
            if base and tag:
                flat[base][tag] = os.path.join(extracted_dir, name)
    for stem in sorted(flat):
        if "strict" in flat[stem] and "loose" in flat[stem]:
            key = (os.path.abspath(flat[stem]["strict"]), os.path.abspath(flat[stem]["loose"]))
            if key not in seen:
                pairs.append((stem, flat[stem]["strict"], flat[stem]["loose"]))
                seen.add(key)
    pairs.sort(key=lambda item: bulletin_sort_key({"bulletin": item[0]}))
    return pairs


def dual_parse_agreement(extracted_dir, strict_dir=None, loose_dir=None):
    pairs = discover_dual_pairs(extracted_dir, strict_dir, loose_dir)
    if not pairs:
        return 0.0, {
            "status": "not_run_no_dual_parse_inputs",
            "pairs": 0,
            "note": "create matching strict/loose JSON files, or use --strict-dir and --loose-dir; unknown agreement is scored 0 rather than assumed",
        }
    details = []
    weighted_equal = 0
    weighted_compared = 0
    percentages = []
    errors = []
    for stem, strict_path, loose_path in pairs:
        try:
            rows_a = load_json_file(strict_path).get("rows", [])
            rows_b = load_json_file(loose_path).get("rows", [])
            stats = compare_rows(rows_a, rows_b)
            overall = stats["overall"]
            weighted_equal += overall["equal"]
            weighted_compared += overall["compared"]
            percentages.append(overall["agreement_pct"])
            details.append({
                "bulletin": stem,
                "strict_file": strict_path,
                "loose_file": loose_path,
                "overall_agreement_pct": overall["agreement_pct"],
                "matched_rows": stats["matched_rows"],
                "rows_strict": stats["rows_a"],
                "rows_loose": stats["rows_b"],
                "field_agreement": {
                    field: field_stats["agreement_pct"]
                    for field, field_stats in stats["fields"].items()
                },
                "mismatched_fields": [
                    field for field, field_stats in stats["fields"].items()
                    if field_stats["compared"] and field_stats["equal"] < field_stats["compared"]
                ],
            })
        except Exception as exc:
            errors.append({"bulletin": stem, "error": str(exc)})
    if weighted_compared:
        agreement_pct = round(100.0 * weighted_equal / weighted_compared, 2)
    elif percentages:
        agreement_pct = round(sum(percentages) / len(percentages), 2)
    else:
        agreement_pct = 0.0
    return agreement_pct, {
        "status": "completed_with_errors" if errors else "completed",
        "pairs": len(pairs),
        "details": details,
        "errors": errors,
    }


def infer_row_year(row, bulletin_id):
    for field in ("reporting_end", "date_notified", "reporting_start"):
        parsed = parse_date_value(row.get(field))
        if parsed:
            return parsed[0]
    year, _ = bulletin_year_week(bulletin_id)
    return year


def disease_matches(row, disease):
    wanted = norm_text(disease)
    return bool(wanted and wanted in norm_text(row.get("event_raw")))


def aggregate_disease_counts(bulletins, disease, same_year_start_only=False):
    event_groups = defaultdict(list)
    for bulletin_index, bulletin in enumerate(bulletins):
        bid = bulletin["bulletin"]
        for row_index, row in enumerate(bulletin["rows"]):
            if not disease_matches(row, disease):
                continue
            country = canonical_country(row.get("country_raw"))
            event = canonical_event(row.get("event_raw")) or "unknown_event"
            year = infer_row_year(row, bid)
            if not country or not year:
                continue
            start_date = parse_date_value(row.get("reporting_start"))
            start_year = start_date[0] if start_date else None
            if same_year_start_only and start_year != year:
                continue
            total, total_err = parse_number(row.get("total_cases"))
            deaths, deaths_err = parse_number(row.get("deaths"))
            confirmed, confirmed_err = parse_number(row.get("confirmed_cases"))
            event_groups[(country, year, event)].append({
                "bulletin_index": bulletin_index,
                "bulletin": bid,
                "row_index": row_index,
                "row_ref": row_ref(bid, row_index),
                "date": parse_date_value(row.get("reporting_end")) or (0, 0, 0),
                "total_cases": total,
                "deaths": deaths,
                "confirmed_cases": confirmed,
                "numeric_errors": [e for e in (total_err, deaths_err, confirmed_err) if e],
            })

    event_summaries = {}
    for key, entries in event_groups.items():
        entries.sort(key=lambda item: (item["bulletin_index"], item["date"], item["row_index"]))
        cases_entries = [e for e in entries if e["total_cases"] is not None]
        death_entries = [e for e in entries if e["deaths"] is not None]
        confirmed_entries = [e for e in entries if e["confirmed_cases"] is not None]
        latest = entries[-1]
        event_summaries[key] = {
            "cases": cases_entries[-1]["total_cases"] if cases_entries else None,
            "deaths": death_entries[-1]["deaths"] if death_entries else None,
            "confirmed_cases": confirmed_entries[-1]["confirmed_cases"] if confirmed_entries else None,
            "latest_bulletin": latest["bulletin"],
            "latest_row_ref": latest["row_ref"],
            "row_refs": [e["row_ref"] for e in entries],
            "numeric_errors": sorted({err for e in entries for err in e["numeric_errors"]}),
        }

    country_years = {}
    for (country, year, event), summary in event_summaries.items():
        key = (country, year)
        if key not in country_years:
            country_years[key] = {
                "country": country,
                "year": year,
                "cases": 0,
                "deaths": 0,
                "confirmed_cases": 0,
                "events": 0,
                "cases_missing_events": 0,
                "deaths_missing_events": 0,
                "row_refs": [],
                "evidence_row_refs": [],
                "event_keys": [],
                "numeric_errors": [],
            }
        target = country_years[key]
        target["events"] += 1
        if summary["cases"] is None:
            target["cases_missing_events"] += 1
        else:
            target["cases"] += summary["cases"]
        if summary["deaths"] is None:
            target["deaths_missing_events"] += 1
        else:
            target["deaths"] += summary["deaths"]
        if summary["confirmed_cases"] is not None:
            target["confirmed_cases"] += summary["confirmed_cases"]
        target["row_refs"].extend(summary["row_refs"])
        target["evidence_row_refs"].append(summary["latest_row_ref"])
        target["event_keys"].append(event)
        target["numeric_errors"].extend(summary["numeric_errors"])
    for target in country_years.values():
        target["numeric_errors"] = sorted(set(target["numeric_errors"]))
        target["deaths_incomplete"] = target["deaths_missing_events"] > 0
        target["cases_incomplete"] = target["cases_missing_events"] > 0
    return country_years


def first_present(mapping, names):
    for name in names:
        if name in mapping and mapping[name] is not None:
            return mapping[name]
    return None


def compare_ground_value(observed, expected, tolerance_pct):
    if expected is None:
        return None
    expected_num, expected_err = parse_number(expected)
    if expected_err:
        return {"match": False, "error": "invalid expected value %r" % expected}
    observed_num, observed_err = parse_number(observed)
    if observed_err:
        return {"match": False, "expected": expected_num, "observed": observed, "error": observed_err}
    if observed_num is None:
        return {"match": False, "expected": expected_num, "observed": None, "difference": None, "difference_pct": None}
    difference = observed_num - expected_num
    difference_pct = 0.0 if expected_num == 0 else round(100.0 * difference / expected_num, 2)
    if expected_num == 0:
        match = observed_num == 0
    else:
        match = abs(difference) <= abs(expected_num) * (float(tolerance_pct) / 100.0)
    return {
        "match": match,
        "expected": expected_num,
        "observed": observed_num,
        "difference": difference,
        "difference_pct": difference_pct,
    }


def load_manual_entries(path):
    if not path or not os.path.exists(path):
        return [], None
    try:
        payload = load_json_file(path)
    except Exception as exc:
        return [], "invalid groundtruth JSON: %s" % exc
    if isinstance(payload, list):
        return [x for x in payload if isinstance(x, dict)], None
    if isinstance(payload, dict):
        checks = payload.get("checks", [])
        if isinstance(checks, list):
            return [x for x in checks if isinstance(x, dict)], None
        return [], "groundtruth checks is not a list"
    return [], "groundtruth root must be an object or list"


def observed_for_scope(aggregates, disease, year, scope, country=None):
    if scope == "country":
        return aggregates.get((canonical_country(country), int(year)))
    totals = {
        "country": scope,
        "year": int(year),
        "cases": 0,
        "deaths": 0,
        "confirmed_cases": 0,
        "events": 0,
        "cases_missing_events": 0,
        "deaths_missing_events": 0,
        "row_refs": [],
        "evidence_row_refs": [],
        "event_keys": [],
        "numeric_errors": [],
        "cases_incomplete": False,
        "deaths_incomplete": False,
    }
    found = False
    for (item_country, item_year), values in aggregates.items():
        if item_year != int(year):
            continue
        found = True
        for field in ("cases", "deaths", "confirmed_cases", "events", "cases_missing_events", "deaths_missing_events"):
            totals[field] += values[field]
        totals["row_refs"].extend(values["row_refs"])
        totals["evidence_row_refs"].extend(values["evidence_row_refs"])
        totals["event_keys"].extend(values["event_keys"])
        totals["numeric_errors"].extend(values["numeric_errors"])
    if not found:
        return None
    totals["numeric_errors"] = sorted(set(totals["numeric_errors"]))
    totals["cases_incomplete"] = totals["cases_missing_events"] > 0
    totals["deaths_incomplete"] = totals["deaths_missing_events"] > 0
    return totals


def parse_week_token(value):
    year, week = bulletin_year_week(value)
    if year is None or not week:
        return None
    return (year, week)


def week_label(bulletin_id):
    year, week = bulletin_year_week(bulletin_id)
    if year is None or not week:
        return str(bulletin_id)
    return "%d-W%02d" % (year, week)


def week_in_range(bulletin_id, range_spec):
    if not range_spec or not isinstance(range_spec, (list, tuple)) or len(range_spec) != 2:
        return True
    year, week = bulletin_year_week(bulletin_id)
    if year is None or not week:
        return True
    start = parse_week_token(range_spec[0])
    end = parse_week_token(range_spec[1])
    if not start or not end:
        return True
    return start <= (year, week) <= end


def median(values):
    ordered = sorted(values)
    if not ordered:
        return None
    middle = len(ordered) // 2
    if len(ordered) % 2:
        return ordered[middle]
    return (ordered[middle - 1] + ordered[middle]) / 2.0


def rows_matching_entry(bulletins, disease, country, range_spec):
    matches = []
    wanted_country = canonical_country(country) if country else None
    for bulletin_index, bulletin in enumerate(bulletins):
        bid = bulletin["bulletin"]
        if not week_in_range(bid, range_spec):
            continue
        for row_index, row in enumerate(bulletin["rows"]):
            if disease and not disease_matches(row, disease):
                continue
            if wanted_country and canonical_country(row.get("country_raw")) != wanted_country:
                continue
            total, _ = parse_number(row.get("total_cases"))
            deaths, _ = parse_number(row.get("deaths"))
            matches.append({
                "bulletin": bid,
                "week": week_label(bid),
                "bulletin_index": bulletin_index,
                "row_index": row_index,
                "row_ref": row_ref(bid, row_index),
                "total_cases": total,
                "deaths": deaths,
                "country": row.get("country_raw"),
                "event": row.get("event_raw"),
            })
    return matches


def evaluate_metric_entry(entry, entry_index, bulletins):
    metric = entry.get("metric")
    disease = entry.get("disease")
    country = entry.get("country")
    range_spec = entry.get("range")
    result = {
        "id": entry.get("id") or "manual-%d" % (entry_index + 1),
        "source_type": "manual_file",
        "counted": True,
        "metric": metric,
        "country": country,
        "disease": disease,
        "range": range_spec,
        "citation": entry.get("citation") or entry.get("source"),
        "note": entry.get("note"),
    }
    numeric_options = {}
    for field in ("expected_min", "expected_max", "threshold"):
        if entry.get(field) is not None:
            number, error = parse_number(entry.get(field))
            if error:
                return None, "manual groundtruth entry %d has invalid %s" % (entry_index, field)
            numeric_options[field] = number

    if metric == "rows_per_bulletin_median":
        counts = [
            len(bulletin["rows"]) for bulletin in bulletins
            if week_in_range(bulletin["bulletin"], range_spec)
        ]
        observed = median(counts)
        minimum = numeric_options.get("expected_min")
        maximum = numeric_options.get("expected_max")
        match = observed is not None and (minimum is None or observed >= minimum) and (maximum is None or observed <= maximum)
        result.update({
            "match": match,
            "observed": observed,
            "expected_min": minimum,
            "expected_max": maximum,
            "bulletin_row_counts": counts,
        })
        return result, None

    if metric == "first_appearance_week":
        rows = rows_matching_entry(bulletins, disease, country, None)
        expected_range = entry.get("expected_range")
        first = rows[0] if rows else None
        first_week = parse_week_token(first["week"]) if first else None
        start = parse_week_token(expected_range[0]) if expected_range and len(expected_range) == 2 else None
        end = parse_week_token(expected_range[1]) if expected_range and len(expected_range) == 2 else None
        match = bool(first_week and start and end and start <= first_week <= end)
        result.update({
            "match": match,
            "observed": first["week"] if first else None,
            "expected_range": expected_range,
            "row_refs": [r["row_ref"] for r in rows[:30]],
        })
        return result, None

    rows = rows_matching_entry(bulletins, disease, country, range_spec)
    case_values = [r["total_cases"] for r in rows if r["total_cases"] is not None]
    row_refs = [r["row_ref"] for r in rows[:30]]
    if metric == "max_cumulative_cases_in_range":
        observed = max(case_values) if case_values else None
        minimum = numeric_options.get("expected_min")
        maximum = numeric_options.get("expected_max")
        match = observed is not None and (minimum is None or observed >= minimum) and (maximum is None or observed <= maximum)
        result.update({
            "match": match,
            "observed": observed,
            "expected_min": minimum,
            "expected_max": maximum,
            "rows_seen": len(rows),
            "row_refs": row_refs,
        })
        return result, None
    if metric == "exists_with_cumulative_above":
        threshold = numeric_options.get("threshold", 0)
        passing = [r for r in rows if r["total_cases"] is not None and r["total_cases"] >= threshold]
        result.update({
            "match": bool(passing),
            "observed": max(case_values) if case_values else None,
            "threshold": threshold,
            "rows_seen": len(rows),
            "row_refs": [r["row_ref"] for r in passing[:30]] or row_refs,
        })
        return result, None
    if metric == "exists_in_range":
        result.update({
            "match": bool(rows),
            "observed": len(rows),
            "rows_seen": len(rows),
            "row_refs": row_refs,
        })
        return result, None
    return None, "manual groundtruth entry %d has unknown metric %r" % (entry_index, metric)


def evaluate_manual_groundtruth(bulletins, path):
    entries, load_error = load_manual_entries(path)
    results = []
    errors = []
    if load_error:
        errors.append(load_error)
    aggregates_cache = {}
    for entry_index, entry in enumerate(entries):
        disease = entry.get("disease") or "cholera"
        if entry.get("metric"):
            metric_result, metric_error = evaluate_metric_entry(entry, entry_index, bulletins)
            if metric_error:
                errors.append(metric_error)
            if metric_result:
                results.append(metric_result)
            continue
        year = entry.get("year")
        if year is None:
            errors.append("manual groundtruth entry %d has no year" % entry_index)
            continue
        try:
            year = int(year)
        except Exception:
            errors.append("manual groundtruth entry %d has invalid year" % entry_index)
            continue
        if disease not in aggregates_cache:
            aggregates_cache[disease] = aggregate_disease_counts(bulletins, disease)
        scope = str(entry.get("scope") or ("country" if entry.get("country") else "all")).casefold()
        if scope in {"africa", "who_african_region", "continent", "all", "global"}:
            scope = "all"
        elif scope != "country":
            scope = "all"
        observed = observed_for_scope(
            aggregates_cache[disease], disease, year, scope, entry.get("country")
        )
        expected_cases = first_present(entry, ("total_cases", "cases", "case_total"))
        expected_deaths = first_present(entry, ("deaths", "death_total"))
        tolerance = entry.get("tolerance_pct", 0.0)
        case_result = compare_ground_value(observed.get("cases") if observed else None, expected_cases, tolerance)
        death_result = compare_ground_value(observed.get("deaths") if observed else None, expected_deaths, tolerance)
        comparisons = [x for x in (case_result, death_result) if x is not None]
        if not comparisons:
            errors.append("manual groundtruth entry %d has no expected cases/deaths" % entry_index)
            continue
        results.append({
            "id": entry.get("id") or "manual-%d" % (entry_index + 1),
            "source_type": "manual_file",
            "counted": True,
            "match": all(x["match"] for x in comparisons),
            "scope": scope,
            "country": entry.get("country"),
            "disease": disease,
            "year": year,
            "cases": case_result,
            "deaths": death_result,
            "tolerance_pct": tolerance,
            "citation": entry.get("citation") or entry.get("source"),
            "observed_meta": {
                "events": observed.get("events") if observed else 0,
                "cases_incomplete": observed.get("cases_incomplete") if observed else True,
                "deaths_incomplete": observed.get("deaths_incomplete") if observed else True,
                "row_refs": (observed.get("row_refs") or [])[:30] if observed else [],
                "evidence_row_refs": (observed.get("evidence_row_refs") or []) if observed else [],
            },
        })
    return results, errors


def fetch_who_cholera_year(year, timeout=8):
    url = WHO_CHOLERA_CSV[year]
    request = urllib.request.Request(url, headers={"User-Agent": "EpiPDF-verifier/0.1"})
    with urllib.request.urlopen(request, timeout=timeout) as response:
        text = response.read().decode("utf-8-sig", "replace")
    rows = {}
    for record in csv.DictReader(StringIO(text)):
        country = canonical_country(record.get("adm0_name"))
        if not country:
            continue
        cases, _ = parse_number(record.get("case_total"))
        deaths, _ = parse_number(record.get("death_total"))
        rows[country] = {
            "adm0_name": record.get("adm0_name"),
            "iso3": record.get("iso_3_code"),
            "who_region": record.get("who_region"),
            "first_epiwk": record.get("first_epiwk"),
            "last_epiwk": record.get("last_epiwk"),
            "cases": cases,
            "deaths": deaths,
        }
    return rows


def evaluate_live_who_groundtruth(bulletins, max_countries=3):
    aggregates = aggregate_disease_counts(bulletins, "cholera", same_year_start_only=True)
    candidates = [
        (key, values) for key, values in aggregates.items()
        if key[1] in WHO_CHOLERA_CSV and values.get("cases")
    ]
    if not candidates:
        return [], [], "no_extracted_same_year_cholera_rows"
    candidates.sort(key=lambda item: (item[0][1], item[1].get("cases") or 0), reverse=True)
    selected = candidates[:max_countries]
    cache = {}
    results = []
    errors = []
    for (country, year), observed in selected:
        if year not in cache:
            try:
                cache[year] = fetch_who_cholera_year(year)
            except Exception as exc:
                cache[year] = None
                errors.append("WHO cholera CSV fetch failed for %d: %s" % (year, exc))
        reference_rows = cache.get(year)
        if reference_rows is None:
            continue
        reference = reference_rows.get(country)
        if not reference:
            results.append({
                "id": "who-live-%s-%d" % (country.replace(" ", "-"), year),
                "source_type": "who_live_csv",
                "counted": False,
                "match": False,
                "status": "no_who_country_match",
                "country": country,
                "year": year,
            })
            continue
        case_result = compare_ground_value(observed.get("cases"), reference.get("cases"), LIVE_GT_TOLERANCE_PCT)
        death_result = compare_ground_value(observed.get("deaths"), reference.get("deaths"), LIVE_GT_TOLERANCE_PCT)
        comparisons = [x for x in (case_result, death_result) if x is not None]
        results.append({
            "id": "who-live-%s-%d" % (country.replace(" ", "-"), year),
            "source_type": "who_live_csv",
            "counted": True,
            "match": all(x["match"] for x in comparisons),
            "scope": "country",
            "country": reference.get("adm0_name") or country,
            "iso3": reference.get("iso3"),
            "who_region": reference.get("who_region"),
            "disease": "cholera",
            "year": year,
            "cases": case_result,
            "deaths": death_result,
            "tolerance_pct": LIVE_GT_TOLERANCE_PCT,
            "citation": "%s (%d)" % (WHO_SOURCE, year),
            "reference_period": {"first_epiwk": reference.get("first_epiwk"), "last_epiwk": reference.get("last_epiwk")},
            "observed_meta": {
                "events": observed.get("events"),
                "cases_incomplete": observed.get("cases_incomplete"),
                "deaths_incomplete": observed.get("deaths_incomplete"),
                "row_refs": (observed.get("row_refs") or [])[:30],
                "evidence_row_refs": observed.get("evidence_row_refs") or [],
            },
            "scope_caveat": "comparison is restricted to events whose reporting_start year matches the WHO calendar-year total; residual mismatches can still reflect reporting corrections or overlapping events",
        })
    status = "completed" if results and not errors else ("unavailable" if errors and not results else "completed_with_errors" if errors else "no_reference_matches")
    return results, errors, status


def groundtruth_checks(bulletins, groundtruth_path, offline=False):
    manual_results, manual_errors = evaluate_manual_groundtruth(bulletins, groundtruth_path)
    live_results = []
    live_errors = []
    live_status = "not_run"
    if not offline:
        live_results, live_errors, live_status = evaluate_live_who_groundtruth(bulletins)
    elif offline:
        live_status = "skipped_offline"

    results = manual_results + live_results
    errors = manual_errors + live_errors
    checks = sum(1 for result in results if result.get("counted"))
    matches = sum(1 for result in results if result.get("counted") and result.get("match"))
    if manual_results and live_results:
        status = "manual_and_live"
    elif manual_results:
        status = "manual"
    elif live_results:
        status = live_status
    elif offline:
        status = "offline_no_groundtruth_file"
    else:
        status = live_status if live_status != "not_run" else "no_groundtruth_checks"
    return {
        "checks": checks,
        "match": matches,
        "match_pct": round(100.0 * matches / checks, 2) if checks else 0.0,
        "status": status,
        "live_status": live_status,
        "details": results,
        "errors": errors,
        "method_note": "extracted cholera totals are the sum, across distinct events in a country/year, of the latest cumulative value for each event; live WHO comparisons use only events whose reporting_start year matches the reference year",
        "who_source_url": WHO_DOWNLOAD_PAGE,
    }


def row_ref_parts(ref):
    bulletin, sep, number = str(ref or "").rpartition("#row-")
    if not sep:
        return None
    try:
        return bulletin, int(number) - 1
    except ValueError:
        return None


def flag_groundtruth_mismatches(groundtruth, flag_map):
    for result in groundtruth.get("details", []):
        if not result.get("counted") or result.get("match"):
            continue
        observed_meta = result.get("observed_meta") or {}
        refs = observed_meta.get("evidence_row_refs") or observed_meta.get("row_refs") or result.get("row_refs") or []
        for ref in refs[:5]:
            parts = row_ref_parts(ref)
            if not parts:
                continue
            bulletin, row_index = parts
            add_flag(flag_map, bulletin, row_index, "groundtruth_mismatch:%s" % result.get("id"), "warning")


def build_flagged_rows(flag_map, bulletins):
    bulletin_order = {b["bulletin"]: i for i, b in enumerate(bulletins)}
    rows_by_key = {}
    for bulletin in bulletins:
        for index, row in enumerate(bulletin["rows"]):
            rows_by_key[(bulletin["bulletin"], index)] = row
    output = []
    for (bid, row_index), reasons in flag_map.items():
        row = rows_by_key.get((bid, row_index), {})
        output.append({
            "ref": row_ref(bid, row_index),
            "bulletin": bid,
            "row_index": row_index,
            "country": row.get("country_raw"),
            "event": row.get("event_raw"),
            "reasons": reasons,
        })
    output.sort(key=lambda item: (bulletin_order.get(item["bulletin"], 999999), item["row_index"]))
    return output


def console_report(audit, out_path):
    arithmetic = audit["checks"]["arithmetic"]
    longitudinal = audit["checks"]["longitudinal"]
    groundtruth = audit["checks"]["groundtruth"]
    lines = [
        "EpiPDF verification audit",
        "files: %d | rows: %d | numeric cells: %d" % (audit["files_processed"], audit["rows_total"], audit["cells_total"]),
        "arithmetic: %d pass, %d fail" % (arithmetic["pass"], arithmetic["fail"]),
        "longitudinal: %d consistent, %d revisions, %d suspect" % (
            longitudinal["consistent"], longitudinal["revisions"], longitudinal["suspect"]
        ),
        "reporting silences: %d" % len(audit["checks"]["silences"]),
        "dual-parse agreement: %.2f%% (%s)" % (audit["agreement_pct"], audit["agreement"].get("status", "unknown")),
        "groundtruth: %d/%d checks match (%s)" % (groundtruth["match"], groundtruth["checks"], groundtruth["status"]),
        "flagged rows: %d" % len(audit["flagged_rows"]),
    ]
    if audit.get("input_errors"):
        lines.append("input errors: %d" % len(audit["input_errors"]))
    interesting = [v for v in arithmetic["violations"] if v["severity"] == "error"][:5]
    for violation in interesting:
        lines.append("  ERROR %s: %s" % (violation["row_ref"], violation["message"]))
    warnings = [v for v in arithmetic["violations"] if v["severity"] != "error"][:3]
    for violation in warnings:
        lines.append("  WARN %s: %s" % (violation["row_ref"], violation["message"]))
    for transition in [t for t in longitudinal["transitions"] if t.get("classification") in {"revision", "suspect"}][:5]:
        lines.append("  %s %s -> %s: %s -> %s (%s)" % (
            transition["classification"].upper(),
            transition["from_bulletin"],
            transition["to_bulletin"],
            transition["previous_total_cases"],
            transition["current_total_cases"],
            transition["event"],
        ))
    if len(lines) > 20:
        lines = lines[:20] + ["  ... additional detail in audit.json"]
    lines.append("audit written: %s" % out_path)
    print("\n".join(lines))


def verify(extracted_dir, out_path, groundtruth_path, offline=False, strict_dir=None, loose_dir=None):
    bulletins, input_errors = load_extracted(extracted_dir)
    flag_map = defaultdict(list)
    coverage_gaps = input_coverage_gaps(bulletins)

    arithmetic, cells_total = arithmetic_checks(bulletins, flag_map)
    longitudinal, presence, display = longitudinal_checks(bulletins, flag_map)
    silences = detect_silences(bulletins, presence, display, flag_map)
    agreement_pct, agreement = dual_parse_agreement(extracted_dir, strict_dir, loose_dir)
    groundtruth = groundtruth_checks(bulletins, groundtruth_path, offline)
    flag_groundtruth_mismatches(groundtruth, flag_map)
    flagged_details = build_flagged_rows(flag_map, bulletins)
    flagged = [item["ref"] for item in flagged_details]

    rows_total = arithmetic["rows_total"]
    arithmetic_denominator = arithmetic["pass"] + arithmetic["fail"]
    pass_rate = round(100.0 * arithmetic["pass"] / arithmetic_denominator, 1) if arithmetic_denominator else 0.0
    summary = "%d cells extracted, %.1f%% pass rate, %d rows flagged for review" % (
        cells_total, pass_rate, len(flagged)
    )

    audit = {
        "generated_at": datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z"),
        "files_processed": len(bulletins),
        "rows_total": rows_total,
        "cells_total": cells_total,
        "checks": {
            "arithmetic": arithmetic,
            "longitudinal": longitudinal,
            "silences": silences,
            "groundtruth": groundtruth,
        },
        "agreement_pct": agreement_pct,
        "agreement": agreement,
        "flagged_rows": flagged,
        "flagged_row_details": flagged_details,
        "input_errors": input_errors,
        "input_coverage": {
            "gaps": coverage_gaps,
            "silence_note": "reporting silence is evaluated only when the next two consecutive week-numbered bulletin files are present; gaps are listed here",
        },
        "summary_text": summary,
    }

    out_dir = os.path.dirname(os.path.abspath(out_path))
    if out_dir:
        os.makedirs(out_dir, exist_ok=True)
    with open(out_path, "w", encoding="utf-8") as fh:
        json.dump(audit, fh, indent=2, sort_keys=False)
        fh.write("\n")
    return audit


def build_parser():
    parser = argparse.ArgumentParser(description="Verify EpiPDF extracted outbreak JSON")
    parser.add_argument("--extracted-dir", default=DEFAULT_EXTRACTED_DIR)
    parser.add_argument("--out", default=DEFAULT_AUDIT_PATH)
    parser.add_argument("--groundtruth-file", default=DEFAULT_GROUNDTRUTH_PATH)
    parser.add_argument("--offline", action="store_true", help="do not fetch live WHO groundtruth data")
    parser.add_argument("--strict-dir", default=None, help="directory of strict-parse JSON files for dual-parse comparison")
    parser.add_argument("--loose-dir", default=None, help="directory of loose-parse JSON files for dual-parse comparison")
    return parser


def main(argv=None):
    args = build_parser().parse_args(argv)
    audit = verify(
        extracted_dir=args.extracted_dir,
        out_path=args.out,
        groundtruth_path=args.groundtruth_file,
        offline=args.offline,
        strict_dir=args.strict_dir,
        loose_dir=args.loose_dir,
    )
    console_report(audit, args.out)
    return 0


if __name__ == "__main__":
    sys.exit(main())

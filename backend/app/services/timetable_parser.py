import argparse
import difflib
import json
import os
import re
from pathlib import Path
from typing import Any, Dict, List, Optional, Set, Tuple

import pymupdf

# Project roots and data directories
BACKEND_DIR = Path(__file__).resolve().parent.parent.parent
DATA_DIR = BACKEND_DIR / "data"
ALIAS_MAP_FILE = DATA_DIR / "faculty_alias_map.json"

# Fixed timetable geometry
ROW_BOUNDARIES = [113.16, 206.76, 300.48, 394.08, 487.68, 581.40]
PERIOD_BOUNDARIES = [78.0, 165.72, 253.44, 341.16, 428.88, 516.60, 604.32, 692.04, 779.76]
PERIOD_TIMES = {
    1: ("09:00", "10:00"),
    2: ("10:00", "11:00"),
    3: ("11:00", "12:00"),
    4: ("12:00", "13:00"),
    5: ("13:00", "14:00"),
    6: ("14:00", "15:00"),
    7: ("15:00", "16:00"),
    8: ("16:00", "17:00"),
}


def normalize_faculty_name(raw_name: str) -> str:
    """Normalize raw faculty name string by removing non-alphanumerics and extra spaces."""
    cleaned = re.sub(r"[^A-Z0-9 ]", "", raw_name.upper())
    return " ".join(cleaned.split())


def load_alias_map() -> Dict[str, str]:
    """Load the persistent mapping of normalized real name -> alias."""
    if ALIAS_MAP_FILE.exists():
        try:
            with open(ALIAS_MAP_FILE, "r", encoding="utf-8") as f:
                return json.load(f)
        except Exception:
            return {}
    return {}


def save_alias_map(alias_map: Dict[str, str]) -> None:
    """Save the persistent mapping to backend/data/faculty_alias_map.json."""
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    with open(ALIAS_MAP_FILE, "w", encoding="utf-8") as f:
        json.dump(alias_map, f, indent=2, ensure_ascii=False)


def derive_academic_year(course_label: str, class_code: str) -> Optional[int]:
    """Derive academic year (1-4) from course label leading digit or class code prefix."""
    if course_label and course_label[0].isdigit():
        try:
            return int(course_label[0])
        except ValueError:
            pass
    code_up = (class_code or "").upper()
    if code_up.startswith("23"):
        return 4
    if code_up.startswith("24"):
        return 3
    if code_up.startswith("25"):
        return 2
    if code_up.startswith("PG1"):
        return 1
    if code_up.startswith("PG2"):
        return 2
    return None


def extract_header_name(page: pymupdf.Page) -> str:
    """Extract real faculty name from page header line under the institution title."""
    blocks = page.get_text("blocks")
    for b in blocks:
        # Check text blocks in the upper header (y < 60)
        if b[1] < 60:
            lines = [l.strip() for l in b[4].strip().split("\n") if l.strip()]
            for l in lines:
                if "KARE" not in l and "School of Computing" not in l and l:
                    return l
    return ""


def detect_near_duplicates(names_by_page: List[Tuple[int, str]]) -> Dict[int, List[str]]:
    """Flag near-duplicate faculty names across pages (similarity >= 0.75 and < 1.0)."""
    flags_by_page: Dict[int, List[str]] = {p: [] for p, _ in names_by_page}
    n = len(names_by_page)
    for i in range(n):
        for j in range(i + 1, n):
            p1, n1 = names_by_page[i]
            p2, n2 = names_by_page[j]
            norm1 = normalize_faculty_name(n1)
            norm2 = normalize_faculty_name(n2)
            if not norm1 or not norm2:
                continue
            ratio = difflib.SequenceMatcher(None, norm1, norm2).ratio()
            if 0.75 <= ratio < 1.0 or (norm1 != norm2 and (norm1 in norm2 or norm2 in norm1)):
                flags_by_page[p1].append(f"near_duplicate_name: similar to faculty{p2} (Page {p2})")
                flags_by_page[p2].append(f"near_duplicate_name: similar to faculty{p1} (Page {p1})")
    return flags_by_page


def parse_timetable_pdf(
    pdf_source: Any,
    demo_class: Optional[str] = None,
    hod_page: Optional[int] = None,
    limit: Optional[int] = None,
) -> Dict[str, Any]:
    """Parse timetable PDF, extract cells, expand merged slots, apply aliases, and return structured JSON."""
    if isinstance(pdf_source, (str, Path)):
        doc = pymupdf.open(str(pdf_source))
    elif isinstance(pdf_source, bytes):
        doc = pymupdf.open(stream=pdf_source, filetype="pdf")
    else:
        doc = pymupdf.open(stream=pdf_source.read(), filetype="pdf")

    page_count = len(doc)
    alias_map = load_alias_map()
    map_updated = False

    # 1. First pass: extract names and build page aliases
    names_by_page: List[Tuple[int, str]] = []
    alias_by_page: Dict[int, str] = {}

    for idx in range(page_count):
        page_num = idx + 1
        page = doc[idx]
        raw_name = extract_header_name(page)
        norm_name = normalize_faculty_name(raw_name)
        names_by_page.append((page_num, raw_name))

        # Full PDF page N is always facultyN
        alias = f"faculty{page_num}"
        alias_by_page[page_num] = alias

        if norm_name and norm_name not in alias_map:
            alias_map[norm_name] = alias
            map_updated = True

    if map_updated:
        save_alias_map(alias_map)

    # Detect near duplicates
    near_dup_flags = detect_near_duplicates(names_by_page)

    # 2. Parse all entries per page
    all_page_entries: Dict[int, List[Dict[str, Any]]] = {}
    pages_with_class: Set[int] = set()

    for idx in range(page_count):
        page_num = idx + 1
        page = doc[idx]
        alias = alias_by_page[page_num]
        drawings = page.get_drawings()
        page_entries: List[Dict[str, Any]] = []

        seen_slots: Set[Tuple[int, int]] = set()

        for row_idx in range(5):
            y0, y1 = ROW_BOUNDARIES[row_idx], ROW_BOUNDARIES[row_idx + 1]
            day_of_week = row_idx + 1  # 1 (Monday) to 5 (Friday)

            # Detect vertical line boundaries in this row
            present_boundaries = set([0, 8])
            for d in drawings:
                r = d["rect"]
                if r.width < 2.0 and r.height > 20:
                    if r.y0 <= y0 + 10 and r.y1 >= y1 - 10:
                        for b_idx in range(1, 8):
                            if abs(r.x0 - PERIOD_BOUNDARIES[b_idx]) < 3.0:
                                present_boundaries.add(b_idx)

            # Build cell intervals
            cells: List[Tuple[int, int]] = []
            start_p = 1
            for p in range(1, 9):
                if p in present_boundaries:
                    cells.append((start_p, p))
                    start_p = p + 1

            for start_p, end_p in cells:
                span_periods = end_p - start_p + 1
                x0 = PERIOD_BOUNDARIES[start_p - 1]
                x1 = PERIOD_BOUNDARIES[end_p]
                cell_rect = pymupdf.Rect(x0 + 2, y0 + 2, x1 - 2, y1 - 2)

                text_dict = page.get_text("dict", clip=cell_rect)
                spans = []
                for b in text_dict.get("blocks", []):
                    if "lines" in b:
                        for line in b["lines"]:
                            for s in line.get("spans", []):
                                t = s.get("text", "").strip()
                                # Ignore small time header digits
                                if t and not (
                                    t.startswith(":0")
                                    or t == "-"
                                    or (len(t) <= 2 and t.isdigit() and s["bbox"][1] < y0 + 5)
                                ):
                                    spans.append(s)

                if not spans:
                    continue  # empty cell (free period)

                # Classify spans
                class_spans = [s for s in spans if s.get("size", 0) > 14]
                other_spans = [s for s in spans if s.get("size", 0) <= 14]

                class_code = " ".join(s["text"].strip() for s in class_spans).strip()
                if not class_code and spans:
                    spans_sorted = sorted(spans, key=lambda s: s.get("size", 0), reverse=True)
                    class_code = spans_sorted[0]["text"].strip()
                    other_spans = spans_sorted[1:]

                y_mid = (y0 + y1) / 2
                room_spans = [s for s in other_spans if s["bbox"][1] < y_mid]
                label_spans = [s for s in other_spans if s["bbox"][1] >= y_mid]

                room = " ".join(s["text"].strip() for s in room_spans).strip() if room_spans else None
                course_label = " ".join(s["text"].strip() for s in label_spans).strip() if label_spans else ""

                flags: List[str] = []
                if not room:
                    flags.append("missing_room")
                if not class_code:
                    flags.append("unreadable_cell")

                # Check near duplicate flags for this page
                if near_dup_flags.get(page_num):
                    flags.extend(near_dup_flags[page_num])

                is_lab = bool(room and room.lower().startswith("lab"))
                academic_year = derive_academic_year(course_label, class_code)

                if demo_class and class_code == demo_class:
                    pages_with_class.add(page_num)

                # Expand into one entry per period covered
                for p in range(start_p, end_p + 1):
                    st, et = PERIOD_TIMES[p]
                    slot_key = (day_of_week, p)
                    entry_flags = list(flags)
                    if slot_key in seen_slots:
                        entry_flags.append("duplicate_faculty_day_period")
                    seen_slots.add(slot_key)

                    page_entries.append({
                        "faculty_alias": alias,
                        "page_number": page_num,
                        "day_of_week": day_of_week,
                        "period_number": p,
                        "start_time": st,
                        "end_time": et,
                        "class_code": class_code,
                        "course_label": course_label,
                        "room": room,
                        "span_periods": span_periods,
                        "is_lab": is_lab,
                        "academic_year": academic_year,
                        "flags": entry_flags,
                    })

        all_page_entries[page_num] = page_entries

    # 3. Handle selection if demo options are specified
    selected_pages_meta: List[Dict[str, Any]] = []
    if demo_class and hod_page and limit:
        chosen: List[Tuple[int, str]] = []
        # (a) HOD's page
        if 1 <= hod_page <= page_count:
            chosen.append((hod_page, f"HOD page (Head of Department)"))

        # (b) Every page with at least one entry for demo_class
        for p in sorted(list(pages_with_class)):
            if p != hod_page:
                chosen.append((p, f"Teaches class {demo_class}"))

        # (c) Earliest remaining pages until limit is reached
        for p in range(1, page_count + 1):
            if len(chosen) >= limit:
                break
            if not any(item[0] == p for item in chosen):
                chosen.append((p, "Sequential fill up to limit"))

        selected_page_numbers = set([p for p, _ in chosen])
        selected_pages_meta = [
            {"page_number": p, "faculty_alias": alias_by_page[p], "reason": reason}
            for p, reason in chosen
        ]
    else:
        selected_page_numbers = set(range(1, page_count + 1))
        selected_pages_meta = [
            {"page_number": p, "faculty_alias": alias_by_page[p], "reason": "Full import"}
            for p in range(1, page_count + 1)
        ]

    # Collect entries from selected pages
    final_entries: List[Dict[str, Any]] = []
    total_flags: Dict[str, int] = {}

    for p in sorted(list(selected_page_numbers)):
        entries = all_page_entries.get(p, [])
        for e in entries:
            final_entries.append(e)
            for f in e.get("flags", []):
                # Group near duplicate prefix
                f_key = f.split(":")[0] if ":" in f else f
                total_flags[f_key] = total_flags.get(f_key, 0) + 1

    return {
        "page_count": page_count,
        "selected_page_count": len(selected_pages_meta),
        "selected_pages": selected_pages_meta,
        "total_entries": len(final_entries),
        "flags_summary": total_flags,
        "entries": final_entries,
    }


def main():
    parser = argparse.ArgumentParser(description="Campus Connect Real Timetable Extractor")
    parser.add_argument("--pdf", default="private/Faculty-TT-03-07-26.pdf", help="Path to timetable PDF")
    parser.add_argument("--demo-class", default=None, help="Demo class to select (e.g. 24S01)")
    parser.add_argument("--hod-page", type=int, default=None, help="HOD page number (e.g. 2)")
    parser.add_argument("--limit", type=int, default=None, help="Maximum pages to select (e.g. 30)")
    parser.add_argument("--output", default=None, help="Optional output JSON file")

    args = parser.parse_args()

    pdf_path = Path(args.pdf)
    if not pdf_path.exists():
        print(f"Error: Timetable PDF not found at {pdf_path}")
        return

    result = parse_timetable_pdf(
        pdf_path,
        demo_class=args.demo_class,
        hod_page=args.hod_page,
        limit=args.limit,
    )

    print("\n=======================================================")
    print(" CAMPUS CONNECT TIMETABLE PARSER")
    print("=======================================================")
    print(f"Total Pages in PDF:      {result['page_count']}")
    print(f"Selected Pages:          {result['selected_page_count']}")
    print(f"Total Extracted Entries: {result['total_entries']}")
    print(f"Flag Summary:            {result['flags_summary']}")
    print("\nSelected Pages Breakdown:")
    for item in result["selected_pages"]:
        print(f"  Page {item['page_number']:2d} ({item['faculty_alias']}): {item['reason']}")

    if args.output:
        out_path = Path(args.output)
        out_path.parent.mkdir(parents=True, exist_ok=True)
        with open(out_path, "w", encoding="utf-8") as f:
            json.dump(result, f, indent=2)
        print(f"\nSaved JSON results to {args.output}")


if __name__ == "__main__":
    main()

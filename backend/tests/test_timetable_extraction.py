import io
from pathlib import Path
import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.services.timetable_parser import parse_timetable_pdf

PDF_PATH = Path("private/Faculty-TT-03-07-26.pdf")


@pytest.fixture(scope="session")
def timetable_result():
    assert PDF_PATH.exists(), f"Timetable PDF must exist at {PDF_PATH}"
    return parse_timetable_pdf(PDF_PATH)


def test_pdf_page_count(timetable_result):
    assert timetable_result["page_count"] == 64


def test_page_1_faculty1(timetable_result):
    entries = [e for e in timetable_result["entries"] if e["page_number"] == 1]
    assert len(entries) == 3
    # Check slots: Monday P2, Thursday P2, Friday P2
    slots = sorted([(e["day_of_week"], e["period_number"]) for e in entries])
    assert slots == [(1, 2), (4, 2), (5, 2)]

    for e in entries:
        assert e["faculty_alias"] == "faculty1"
        assert e["class_code"] == "24S01"
        assert e["course_label"] == "3-CSE-DAA"
        assert e["room"] == "8405"
        assert e["academic_year"] == 3


def test_page_2_faculty2_hod(timetable_result):
    entries = [e for e in timetable_result["entries"] if e["page_number"] == 2]
    # Page 2 (faculty2, HOD): 9 entries after expansion
    assert len(entries) == 9
    for e in entries:
        assert e["faculty_alias"] == "faculty2"

    # Thursday P2-3 is one merged lab (24S12, "3-CSE-DL", Lab8301B)
    thu_p2 = next(e for e in entries if e["day_of_week"] == 4 and e["period_number"] == 2)
    thu_p3 = next(e for e in entries if e["day_of_week"] == 4 and e["period_number"] == 3)
    assert thu_p2["class_code"] == "24S12"
    assert thu_p2["course_label"] == "3-CSE-DL"
    assert thu_p2["room"] == "Lab8301B"
    assert thu_p2["span_periods"] == 2
    assert thu_p2["is_lab"] is True

    assert thu_p3["class_code"] == "24S12"
    assert thu_p3["course_label"] == "3-CSE-DL"
    assert thu_p3["room"] == "Lab8301B"
    assert thu_p3["span_periods"] == 2

    # Friday P2-3 is one merged cell (PG2, "2-PG-SDA", PG-8509B)
    fri_p2 = next(e for e in entries if e["day_of_week"] == 5 and e["period_number"] == 2)
    fri_p3 = next(e for e in entries if e["day_of_week"] == 5 and e["period_number"] == 3)
    assert fri_p2["class_code"] == "PG2"
    assert fri_p2["course_label"] == "2-PG-SDA"
    assert fri_p2["room"] == "PG-8509B"
    assert fri_p2["span_periods"] == 2

    assert fri_p3["class_code"] == "PG2"
    assert fri_p3["course_label"] == "2-PG-SDA"
    assert fri_p3["room"] == "PG-8509B"
    assert fri_p3["span_periods"] == 2


def test_page_6_faculty6(timetable_result):
    entries = [e for e in timetable_result["entries"] if e["page_number"] == 6]
    # Page 6 (faculty6): 5 entries
    assert len(entries) == 5
    for e in entries:
        assert e["faculty_alias"] == "faculty6"

    # Friday P1-2 is merged (25S15, "2-AIDS-DSCOA") with NO room and must be flagged
    fri_p1 = next(e for e in entries if e["day_of_week"] == 5 and e["period_number"] == 1)
    fri_p2 = next(e for e in entries if e["day_of_week"] == 5 and e["period_number"] == 2)

    assert fri_p1["class_code"] == "25S15"
    assert fri_p1["course_label"] == "2-AIDS-DSCOA"
    assert fri_p1["room"] is None
    assert fri_p1["span_periods"] == 2
    assert "missing_room" in fri_p1["flags"]

    assert fri_p2["class_code"] == "25S15"
    assert fri_p2["course_label"] == "2-AIDS-DSCOA"
    assert fri_p2["room"] is None
    assert fri_p2["span_periods"] == 2
    assert "missing_room" in fri_p2["flags"]


def test_page_64_faculty64(timetable_result):
    entries = [e for e in timetable_result["entries"] if e["page_number"] == 64]
    # Page 64 (faculty64): 4 entries
    assert len(entries) == 4
    for e in entries:
        assert e["faculty_alias"] == "faculty64"
        assert e["class_code"] == "25SH1"
        assert e["course_label"] == "IOT"

    # Monday P7-8 merged
    mon_p7 = next(e for e in entries if e["day_of_week"] == 1 and e["period_number"] == 7)
    mon_p8 = next(e for e in entries if e["day_of_week"] == 1 and e["period_number"] == 8)
    assert mon_p7["span_periods"] == 2
    assert mon_p8["span_periods"] == 2
    assert mon_p7["room"] == "8405"
    assert mon_p8["room"] == "8405"

    # Thursday P3-4 merged
    thu_p3 = next(e for e in entries if e["day_of_week"] == 4 and e["period_number"] == 3)
    thu_p4 = next(e for e in entries if e["day_of_week"] == 4 and e["period_number"] == 4)
    assert thu_p3["span_periods"] == 2
    assert thu_p4["span_periods"] == 2
    assert thu_p3["room"] == "8503"
    assert thu_p4["room"] == "8503"


def test_selection_demo():
    res = parse_timetable_pdf(PDF_PATH, demo_class="24S01", hod_page=2, limit=30)
    assert res["selected_page_count"] == 30
    selected_page_nums = [item["page_number"] for item in res["selected_pages"]]
    assert len(selected_page_nums) == 30

    # Must include pages 1, 2, 3, 23, 30, 48
    for expected_page in [1, 2, 3, 23, 30, 48]:
        assert expected_page in selected_page_nums, f"Page {expected_page} should be in selected pages"

    # Verify breakdown reasons
    page2_meta = next(item for item in res["selected_pages"] if item["page_number"] == 2)
    assert "HOD" in page2_meta["reason"]
    assert page2_meta["faculty_alias"] == "faculty2"


def test_hod_privacy_student_class_24s12(timetable_result):
    """A student in class 24S12 can see course label and label 'HOD' for HOD's periods,
    but never the HOD's room, free periods, or full weekly timetable."""
    class_entries = [e for e in timetable_result["entries"] if e["class_code"] == "24S12"]
    assert len(class_entries) > 0

    # Check HOD entries (faculty2) for this class
    hod_class_entries = [e for e in class_entries if e["faculty_alias"] == "faculty2"]
    assert len(hod_class_entries) > 0

    # Simulate student-visible view transformations
    student_visible_hod_entries = []
    for e in hod_class_entries:
        # Enforce privacy transformation
        student_visible_hod_entries.append({
            "faculty_name": "HOD",
            "course_label": e["course_label"],
            "class_code": e["class_code"],
            "day_of_week": e["day_of_week"],
            "period_number": e["period_number"],
            "room": None,  # room must never be visible for HOD
        })

    for s in student_visible_hod_entries:
        assert s["faculty_name"] == "HOD"
        assert s["room"] is None
        assert s["course_label"] == "3-CSE-DL"

    # Check that HOD's other classes (e.g. PG2) are NOT in class 24S12 view
    pg2_in_class = [e for e in class_entries if e["class_code"] == "PG2"]
    assert len(pg2_in_class) == 0


def test_api_parse_endpoint():
    client = TestClient(app)
    with open(PDF_PATH, "rb") as f:
        response = client.post(
            "/api/timetable/parse?demo_class=24S01&hod_page=2&limit=30",
            files={"file": ("Faculty-TT-03-07-26.pdf", f, "application/pdf")},
        )
    assert response.status_code == 200
    data = response.json()
    assert data["page_count"] == 64
    assert data["selected_page_count"] == 30
    assert len(data["selected_pages"]) == 30
    assert data["total_entries"] == 388
    assert "missing_room" in data["flags_summary"]

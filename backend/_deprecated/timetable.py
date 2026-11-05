import re
from datetime import time

from app.db.models import FacultyProfile

DAY_NAMES = {
    "monday": 0,
    "tuesday": 1,
    "wednesday": 2,
    "thursday": 3,
    "friday": 4,
    "saturday": 5,
    "sunday": 6,
}
ROW_PATTERN = re.compile(
    r"^\s*([A-Za-z0-9_-]+)\s+(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)"
    r"\s+(\d{1,2}:\d{2})\s*[-–]\s*(\d{1,2}:\d{2})(?:\s+(.+?))?\s*$",
    re.IGNORECASE,
)


def extract_suggestions(text: str, faculty: list[FacultyProfile]) -> tuple[list[dict], list[str]]:
    lookup = {record.faculty_id.casefold(): record for record in faculty}
    suggestions: list[dict] = []
    unmatched: list[str] = []
    for line in text.splitlines():
        match = ROW_PATTERN.match(line)
        if not match:
            continue
        identifier, day, start, end, label = match.groups()
        record = lookup.get(identifier.casefold())
        if record is None:
            unmatched.append(identifier)
            continue
        try:
            start_time = time.fromisoformat(start)
            end_time = time.fromisoformat(end)
        except ValueError:
            continue
        if end_time <= start_time:
            continue
        suggestions.append(
            {
                "faculty_id": record.faculty_id,
                "faculty_name": record.full_name,
                "day_of_week": DAY_NAMES[day.lower()],
                "start_time": start_time.isoformat(timespec="minutes"),
                "end_time": end_time.isoformat(timespec="minutes"),
                "course_label": label,
            }
        )
    return suggestions, sorted(set(unmatched))

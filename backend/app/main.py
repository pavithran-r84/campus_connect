from fastapi import FastAPI, File, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware

from app.core.config import settings
from app.services.timetable_parser import parse_timetable_pdf

app = FastAPI(
    title="Campus Connect API",
    description="Verified CSE departmental information and student services.",
    version="0.1.0",
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type"],
)


@app.post("/api/timetable/parse", tags=["timetable"])
async def parse_timetable_endpoint(
    file: UploadFile = File(...),
    demo_class: str | None = Query(default=None),
    hod_page: int | None = Query(default=None),
    limit: int | None = Query(default=None),
):
    """Stateless parser endpoint that extracts an aSc timetable PDF into JSON entries."""
    if not file.filename or not file.filename.lower().endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Only PDF files are supported.")
    content = await file.read()
    try:
        result = parse_timetable_pdf(
            content,
            demo_class=demo_class,
            hod_page=hod_page,
            limit=limit,
        )
        return result
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Error parsing timetable PDF: {str(e)}")


@app.get("/health/live", tags=["health"])
def liveness():
    return {"status": "ok"}

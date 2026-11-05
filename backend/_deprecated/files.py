import re
import uuid
from pathlib import Path

from fastapi import HTTPException, UploadFile

from app.core.config import settings

try:
    import fitz
except ImportError:
    fitz = None


def safe_upload_name(name: str) -> str:
    clean = Path(name.replace("\\", "/")).name
    clean = re.sub(r"[^A-Za-z0-9._ -]", "_", clean).strip(" .")
    return clean[:255] or "upload.pdf"


async def store_pdf(file: UploadFile) -> tuple[str, str, str, list[str]]:
    filename = safe_upload_name(file.filename or "")
    if Path(filename).suffix.lower() != ".pdf":
        raise HTTPException(status_code=415, detail="Only PDF uploads are supported")
    data = await file.read(settings.max_upload_bytes + 1)
    if len(data) > settings.max_upload_bytes:
        raise HTTPException(status_code=413, detail="PDF exceeds the 15 MB upload limit")
    if not data.startswith(b"%PDF-"):
        raise HTTPException(status_code=415, detail="The uploaded file is not a valid PDF")
    if fitz is None:
        raise HTTPException(status_code=503, detail="PDF processing is unavailable; install the backend requirements")
    try:
        with fitz.open(stream=data, filetype="pdf") as document:
            if document.is_encrypted:
                raise HTTPException(status_code=422, detail="Encrypted PDFs are not supported")
            pages = [page.get_text() for page in document]
            text = "\n".join(pages)
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=422, detail="The PDF could not be read") from exc
    storage_key = uuid.uuid4().hex
    upload_dir = Path(settings.upload_dir).resolve()
    upload_dir.mkdir(parents=True, exist_ok=True)
    target = upload_dir / f"{storage_key}.pdf"
    target.write_bytes(data)
    return storage_key, filename, text[:2_000_000], [page[:500_000] for page in pages]


def read_stored_file(storage_key: str) -> bytes:
    if not re.fullmatch(r"[a-f0-9]{32}", storage_key):
        raise HTTPException(status_code=404, detail="File not found")
    target = (Path(settings.upload_dir).resolve() / f"{storage_key}.pdf").resolve()
    if target.parent != Path(settings.upload_dir).resolve() or not target.is_file():
        raise HTTPException(status_code=404, detail="File not found")
    return target.read_bytes()

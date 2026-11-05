import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.security import hash_password
from app.db.base import Base
from app.db.models import User
from app.db.session import get_db
from app.main import app


@pytest.fixture
def client(tmp_path, monkeypatch):
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    TestingSession = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)
    Base.metadata.create_all(engine)
    monkeypatch.setattr("app.services.files.settings.upload_dir", str(tmp_path / "files"))

    def override_get_db():
        db = TestingSession()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db
    with TestingSession.begin() as db:
        db.add_all(
            [
                User(
                    email="admin@example.com",
                    display_name="Test Admin",
                    role="admin",
                    password_hash=hash_password("test-admin-password-123"),
                ),
                User(
                    email="student@example.com",
                    display_name="Test Student",
                    role="student",
                    password_hash=hash_password("test-student-password-123"),
                ),
            ]
        )
    with TestClient(app) as test_client:
        yield test_client
    app.dependency_overrides.clear()
    Base.metadata.drop_all(engine)
    engine.dispose()

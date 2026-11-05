
def login(client, email, password):
    response = client.post(
        "/api/v1/auth/login",
        json={"email": email, "password": password},
    )
    assert response.status_code == 200
    return response


def use_fake_pdf(monkeypatch, extracted_text):
    class Page:
        def get_text(self):
            return extracted_text

    class Pdf:
        is_encrypted = False

        def __enter__(self):
            return self

        def __exit__(self, *args):
            return None

        def __iter__(self):
            return iter([Page()])

    class FakeFitz:
        @staticmethod
        def open(stream, filetype):
            assert stream.startswith(b"%PDF-")
            assert filetype == "pdf"
            return Pdf()

    monkeypatch.setattr("app.services.files.fitz", FakeFitz)


def test_login_sets_http_only_cookie_and_logout_clears_it(client):
    response = login(client, "student@example.com", "test-student-password-123")
    assert response.json()["role"] == "student"
    assert "httponly" in response.headers["set-cookie"].lower()
    assert client.get("/api/v1/auth/me").status_code == 200
    assert client.post("/api/v1/auth/logout").status_code == 204


def test_demo_logins_are_disabled_by_default(client):
    assert client.get("/api/v1/auth/demo-logins").status_code == 404
    assert client.post("/api/v1/auth/demo-login/admin").status_code == 404


def test_enabled_demo_login_issues_regular_role_scoped_session(client, monkeypatch):
    from app.api.routes import settings
    from app.core.security import hash_password
    from app.db.models import User
    from app.db.session import get_db
    from app.main import app

    monkeypatch.setattr(settings, "demo_logins_enabled", True)
    test_db_generator = app.dependency_overrides[get_db]()
    test_db = next(test_db_generator)
    try:
        test_db.add_all(
            [
                User(
                    email=f"demo-{role}@campus-connect.dev",
                    display_name=f"Demo {role.title()}",
                    role=role,
                    password_hash=hash_password("random-unused-test-password"),
                )
                for role in ("student", "faculty", "hod", "admin")
            ]
        )
        test_db.commit()
    finally:
        test_db_generator.close()

    available = client.get("/api/v1/auth/demo-logins")
    assert available.status_code == 200
    assert [item["role"] for item in available.json()] == ["student", "faculty", "hod", "admin"]

    for role in ("student", "faculty", "hod", "admin"):
        logged_in = client.post(f"/api/v1/auth/demo-login/{role}")
        assert logged_in.status_code == 200
        assert logged_in.json()["role"] == role
        assert "httponly" in logged_in.headers["set-cookie"].lower()
        assert client.get("/api/v1/auth/me").json()["role"] == role


def test_student_cannot_create_faculty_and_initial_directory_is_empty(client):
    login(client, "student@example.com", "test-student-password-123")
    assert client.get("/api/v1/faculty").json() == []
    response = client.post(
        "/api/v1/faculty",
        json={"faculty_id": "CSE-001", "full_name": "Not Authorized"},
    )
    assert response.status_code == 403


def test_admin_can_upload_review_and_publish_a_timetable(client, monkeypatch):
    login(client, "admin@example.com", "test-admin-password-123")
    faculty_response = client.post(
        "/api/v1/faculty",
        json={
            "faculty_id": "CSE-001",
            "full_name": "Verified Test Faculty",
            "designation": "Assistant Professor",
        },
    )
    assert faculty_response.status_code == 201

    use_fake_pdf(monkeypatch, "CSE-001 Monday 09:00-10:00 Algorithms")
    raw_pdf = b"%PDF-1.4\nstub content for parser test"

    uploaded = client.post(
        "/api/v1/timetables/upload",
        files={"file": ("official.pdf", raw_pdf, "application/pdf")},
    )
    assert uploaded.status_code == 201
    data = uploaded.json()
    assert data["status"] == "review"
    assert len(data["suggestions"]) == 1
    assert data["suggestions"][0]["faculty_id"] == "CSE-001"

    published = client.post(
        f"/api/v1/timetables/{data['id']}/publish",
        json={
            "term": "Test term",
            "entries": [
                {
                    "faculty_id": "CSE-001",
                    "day_of_week": 0,
                    "start_time": "09:00",
                    "end_time": "10:00",
                    "course_label": "Algorithms",
                }
            ],
        },
    )
    assert published.status_code == 200
    assert published.json()["status"] == "published"
    listed = client.get("/api/v1/faculty").json()
    assert listed[0]["timetable_entries"][0]["timetable_status"] == "Scheduled class"


def test_document_upload_stores_page_text_and_chat_cites_source(client, monkeypatch):
    login(client, "admin@example.com", "test-admin-password-123")
    use_fake_pdf(monkeypatch, "The registration form must be submitted to the department office.")
    uploaded = client.post(
        "/api/v1/documents/upload",
        data={"title": "Student registration procedure", "description": "Official procedure", "category": "Procedure"},
        files={"file": ("registration.pdf", b"%PDF-1.4\nstub", "application/pdf")},
    )
    assert uploaded.status_code == 201
    document_id = uploaded.json()["id"]
    listed = client.get("/api/v1/documents").json()
    assert listed[0]["id"] == document_id
    assert client.get(f"/api/v1/documents/{document_id}/download").content.startswith(b"%PDF-")

    answer = client.post("/api/v1/chat", json={"question": "Where is the registration form?"})
    assert answer.status_code == 200
    assert any("page 1" in source["title"] for source in answer.json()["sources"])


def test_chat_returns_clear_no_evidence_message(client):
    login(client, "student@example.com", "test-student-password-123")
    result = client.post("/api/v1/chat", json={"question": "Which verified procedure is active?"})
    assert result.status_code == 200
    assert result.json()["sources"] == []
    assert "couldn't find verified" in result.json()["answer"]

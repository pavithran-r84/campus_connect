import argparse
import getpass
import secrets

from sqlalchemy import select

from app.core.config import settings
from app.core.security import hash_password
from app.db.models import User
from app.db.session import SessionLocal


def create_admin() -> None:
    email = input("Admin email: ").strip().lower()
    display_name = input("Admin display name: ").strip()
    password = getpass.getpass("Admin password (at least 12 characters): ")
    confirmation = getpass.getpass("Confirm password: ")
    if len(password) < 12:
        raise SystemExit("Password must contain at least 12 characters.")
    if password != confirmation:
        raise SystemExit("Passwords do not match.")
    with SessionLocal.begin() as db:
        if db.scalar(select(User).where(User.email == email)):
            raise SystemExit("An account with that email already exists.")
        db.add(
            User(
                email=email,
                display_name=display_name,
                role="admin",
                password_hash=hash_password(password),
            )
        )
    print(f"Administrator provisioned for {email}.")


def create_demo_users() -> None:
    if not settings.demo_logins_enabled:
        raise SystemExit("Set DEMO_LOGINS_ENABLED=true in .env before creating demo accounts.")
    if settings.environment.casefold() == "production":
        raise SystemExit("Demo accounts cannot be provisioned in production.")

    demo_accounts = (
        ("student", "Demo Student", "demo-student@campus-connect.dev"),
        ("faculty", "Demo Faculty", "demo-faculty@campus-connect.dev"),
        ("hod", "Demo Coordinator / HOD", "demo-hod@campus-connect.dev"),
        ("admin", "Demo Administrator", "demo-admin@campus-connect.dev"),
    )
    with SessionLocal.begin() as db:
        for role, display_name, email in demo_accounts:
            user = db.scalar(select(User).where(User.email == email))
            if user is None:
                db.add(
                    User(
                        email=email,
                        display_name=display_name,
                        role=role,
                        password_hash=hash_password(secrets.token_urlsafe(32)),
                    )
                )
            elif not user.is_active or user.role != role:
                raise SystemExit(f"Existing account {email} is inactive or has a different role.")
    print("Development demo login accounts are ready. No passwords are used by the quick-login panel.")


def main() -> None:
    parser = argparse.ArgumentParser(description="Campus Connect administrative tools")
    parser.add_argument("command", choices=["create-admin", "create-demo-users"])
    args = parser.parse_args()
    if args.command == "create-admin":
        create_admin()
    elif args.command == "create-demo-users":
        create_demo_users()


if __name__ == "__main__":
    main()

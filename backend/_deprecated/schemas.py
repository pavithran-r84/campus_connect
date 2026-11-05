from datetime import date, datetime, time
from typing import Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field


class UserOut(BaseModel):
    id: int
    email: EmailStr
    role: str
    display_name: str

    model_config = ConfigDict(from_attributes=True)


class LoginIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=256)


class UserCreate(BaseModel):
    email: EmailStr
    password: str = Field(min_length=12, max_length=256)
    role: Literal["student", "faculty", "hod", "admin"]
    display_name: str = Field(min_length=1, max_length=160)
    faculty_id: str | None = None
    student_id: str | None = None
    section: str | None = Field(default=None, max_length=40)
    year: int | None = Field(default=None, ge=1, le=8)


class FacultyIn(BaseModel):
    faculty_id: str = Field(min_length=1, max_length=40)
    full_name: str = Field(min_length=1, max_length=160)
    designation: str | None = Field(default=None, max_length=120)
    email: EmailStr | None = None
    phone: str | None = Field(default=None, max_length=40)
    cabin: str | None = Field(default=None, max_length=120)
    bio: str | None = None


class FacultyPatch(BaseModel):
    full_name: str | None = Field(default=None, min_length=1, max_length=160)
    designation: str | None = Field(default=None, max_length=120)
    email: EmailStr | None = None
    phone: str | None = Field(default=None, max_length=40)
    cabin: str | None = Field(default=None, max_length=120)
    bio: str | None = None
    is_active: bool | None = None


class ResponsibilityIn(BaseModel):
    name: str = Field(min_length=1, max_length=160)
    description: str | None = None
    faculty_id: int | None = None
    effective_from: date | None = None
    effective_to: date | None = None


class ResponsibilityPatch(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=160)
    description: str | None = None
    is_active: bool | None = None


class ServiceIn(BaseModel):
    name: str = Field(min_length=1, max_length=180)
    description: str = Field(min_length=1)
    instructions: str | None = None
    responsible_office: str | None = Field(default=None, max_length=180)
    responsible_faculty_id: int | None = None


class ServicePatch(BaseModel):
    description: str | None = None
    instructions: str | None = None
    responsible_office: str | None = Field(default=None, max_length=180)
    responsible_faculty_id: int | None = None
    is_active: bool | None = None


class DocumentOut(BaseModel):
    id: int
    title: str
    description: str | None
    category: str
    original_filename: str
    file_type: str
    version: int
    is_active: bool
    uploaded_at: datetime

    model_config = ConfigDict(from_attributes=True)


class TimetableEntryIn(BaseModel):
    faculty_id: str = Field(min_length=1, max_length=40)
    day_of_week: int = Field(ge=0, le=6)
    start_time: time
    end_time: time
    course_label: str | None = Field(default=None, max_length=160)


class TimetablePublishIn(BaseModel):
    entries: list[TimetableEntryIn] = Field(max_length=3000)
    term: str | None = Field(default=None, max_length=80)
    effective_from: date | None = None


class AvailabilityIn(BaseModel):
    status: Literal["available", "busy", "away"]
    message: str | None = Field(default=None, max_length=300)
    starts_at: datetime
    expires_at: datetime


class ChatIn(BaseModel):
    question: str = Field(min_length=2, max_length=2000)

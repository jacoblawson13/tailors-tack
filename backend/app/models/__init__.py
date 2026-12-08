"""Import every model here so Base.metadata (and Alembic) sees all tables."""

from app.models.checklist_step import ChecklistStep
from app.models.clip import Clip
from app.models.note import Note
from app.models.pattern import Pattern
from app.models.pattern_group import PatternGroup
from app.models.project import Project, ProjectMaterial, ProjectPattern, ProjectPhoto
from app.models.stroke import Stroke
from app.models.user import User
from app.models.user_session import UserSession
from app.models.whiteboard import Whiteboard, WhiteboardItem

__all__ = [
    "ChecklistStep",
    "Clip",
    "Note",
    "Pattern",
    "PatternGroup",
    "Project",
    "ProjectPattern",
    "ProjectPhoto",
    "ProjectMaterial",
    "Stroke",
    "User",
    "UserSession",
    "Whiteboard",
    "WhiteboardItem",
]

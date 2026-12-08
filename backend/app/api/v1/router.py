from fastapi import APIRouter

from app.api.v1 import (
    checklist,
    clips,
    health,
    notes,
    pattern_groups,
    patterns,
    projects,
    sessions,
    split,
    strokes,
    users,
    whiteboards,
)

api_router = APIRouter(prefix="/api/v1")
api_router.include_router(health.router)
api_router.include_router(users.router)
api_router.include_router(sessions.router)
api_router.include_router(patterns.router)
api_router.include_router(split.router)
api_router.include_router(clips.router)
api_router.include_router(clips.library_router)
api_router.include_router(notes.router)
api_router.include_router(projects.router)
api_router.include_router(projects.pattern_router)
api_router.include_router(pattern_groups.router)
api_router.include_router(pattern_groups.project_router)
api_router.include_router(checklist.router)
api_router.include_router(strokes.router)
api_router.include_router(whiteboards.router)

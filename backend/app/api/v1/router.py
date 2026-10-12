from fastapi import APIRouter

from app.api.v1 import clips, health, patterns, sessions, users, whiteboards

api_router = APIRouter(prefix="/api/v1")
api_router.include_router(health.router)
api_router.include_router(users.router)
api_router.include_router(sessions.router)
api_router.include_router(patterns.router)
api_router.include_router(clips.router)
api_router.include_router(whiteboards.router)

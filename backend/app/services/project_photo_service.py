"""Photos of a finished make (Sprint 5 feature 2).

A photo belongs to one project. It is converted to JPEG on the way in (see
finished_photo) and its bytes live in the same file store as PDFs.
"""

from datetime import datetime
from pathlib import Path
from typing import BinaryIO

from sqlalchemy.orm import Session

from app.core.errors import (
    FileTooLargeError,
    ProjectNotFoundError,
    ProjectPhotoNotFoundError,
    TooManyProjectPhotosError,
)
from app.models.pattern import RECENTLY_DELETED_FOR
from app.models.project import MAX_PHOTOS_PER_PROJECT, Project, ProjectPhoto
from app.models.types import utc_now
from app.models.user import User
from app.repositories.file_store import FileStore, StoreLimitExceededError
from app.repositories.project_repository import ProjectRepository
from app.services.finished_photo import to_finished_photo

# The stored JPEG is scaled down, so this only guards against a broken encoder.
MAX_STORED_PHOTO_BYTES = 20 * 1024 * 1024


class ProjectPhotoService:
    def __init__(self, db: Session, store: FileStore) -> None:
        self._db = db
        self._store = store
        self._projects = ProjectRepository(db)

    def _project(self, owner: User, project_id: int) -> Project:
        project = self._projects.get_for_owner(owner.id, project_id)
        if project is None:
            raise ProjectNotFoundError(f"Project {project_id} does not exist.")
        return project

    def list(self, owner: User, project_id: int) -> list[ProjectPhoto]:
        """Her photos of this make, in the order she added them."""
        return self._projects.photos_in(self._project(owner, project_id).id)

    def add(self, owner: User, project_id: int, *, name: str, stream: BinaryIO) -> ProjectPhoto:
        """Add one photo. Photos can be added whether or not the project is complete."""
        project = self._project(owner, project_id)
        if self._projects.photo_count(project.id) >= MAX_PHOTOS_PER_PROJECT:
            raise TooManyProjectPhotosError(
                f"A project holds up to {MAX_PHOTOS_PER_PROJECT} photos. Remove one to add another."
            )
        photo = to_finished_photo(name, stream)
        try:
            stored = self._store.save(photo.jpeg, max_bytes=MAX_STORED_PHOTO_BYTES)
        except StoreLimitExceededError:
            raise FileTooLargeError(f"{name} is too large to keep.") from None
        try:
            saved = self._projects.add_photo(
                ProjectPhoto(
                    project_id=project.id,
                    storage_key=stored.key,
                    width=photo.width,
                    height=photo.height,
                    size_bytes=stored.size_bytes,
                )
            )
            self._db.commit()
        except BaseException:
            self._db.rollback()
            self._store.delete(stored.key)
            raise
        return saved

    def _photo(self, owner: User, project_id: int, photo_id: int) -> ProjectPhoto:
        project = self._project(owner, project_id)
        photo = self._projects.get_photo(project.id, photo_id)
        if photo is None:
            raise ProjectPhotoNotFoundError(f"Photo {photo_id} is not in this project.")
        return photo

    def image_path(self, owner: User, project_id: int, photo_id: int) -> Path:
        """Where the JPEG can be read from."""
        return self._store.path(self._photo(owner, project_id, photo_id).storage_key)

    def delete(self, owner: User, project_id: int, photo_id: int) -> None:
        """Remove a photo for good. The page asks her to confirm first."""
        photo = self._photo(owner, project_id, photo_id)
        key = photo.storage_key
        self._projects.delete_photo(photo)
        self._db.commit()
        self._store.delete(key)

    def remove_files_of_expired_projects(self, *, now: datetime | None = None) -> int:
        """The daily clean-up, run just before expired projects are removed: delete the
        stored JPEGs of their photos (the rows go with the project). Returns how many."""
        keys = self._projects.expired_photo_keys(cutoff=(now or utc_now()) - RECENTLY_DELETED_FOR)
        for key in keys:
            self._store.delete(key)
        return len(keys)

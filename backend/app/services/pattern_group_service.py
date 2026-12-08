"""Pattern folder rules (Sprint 5 feature 1): one named pattern, such as "Fall Dress",
holds the files it came as (pattern pieces, instructions, projector file).

- A file sits in at most one folder. Files on their own still work everywhere.
- Folder names are exact-match unique per user, like file titles.
- A folder exists only through its files: it is made with its first file (on upload,
  or by grouping files she already has) and is hidden once all its files are in
  Recently Deleted.
- A folder is "in" a project when any of its files is. Adding a folder to a project
  files every one of its files there; a file that joins the folder later is filed
  under the folder's projects too. Taking a file out of a folder leaves its projects
  as they are: nothing is ever unfiled behind her back.

No HTTP here.
"""

import builtins
from collections.abc import Sequence

from sqlalchemy.orm import Session

from app.core.errors import (
    DuplicateGroupNameError,
    GroupAlreadyInProjectError,
    GroupChoiceConflictError,
    GroupNotInProjectError,
    PatternGroupNotFoundError,
    PatternNotFoundError,
    PatternNotInGroupError,
)
from app.models.pattern import Pattern
from app.models.pattern_group import PatternGroup
from app.models.project import ProjectPattern
from app.models.types import utc_now
from app.models.user import User
from app.repositories.pattern_group_repository import (
    GroupPage,
    GroupSummary,
    PatternGroupRepository,
    PatternGroupSort,
)
from app.repositories.pattern_repository import PatternRepository
from app.repositories.project_repository import ProjectRepository
from app.services.project_service import ProjectService


class PatternGroupService:
    def __init__(self, db: Session) -> None:
        self._db = db
        self._groups = PatternGroupRepository(db)
        self._patterns = PatternRepository(db)
        self._project_filings = ProjectRepository(db)
        self._projects = ProjectService(db)

    # --- Reading --------------------------------------------------------------------

    def list(
        self, owner: User, *, q: str | None, sort: PatternGroupSort, page: int, page_size: int
    ) -> GroupPage:
        return self._groups.list_for_owner(owner.id, q=q, sort=sort, page=page, page_size=page_size)

    def get(self, owner: User, group_id: int) -> GroupSummary:
        return self._summary(self._require(owner, group_id))

    # --- Making, naming and filling folders -----------------------------------------

    def create(self, owner: User, *, name: str, pattern_ids: Sequence[int]) -> GroupSummary:
        """Group files she already has into a new folder ("Group into pattern folder")."""
        files = self._require_files(owner, pattern_ids)
        group = self._claim_name(owner, name)
        self._join(owner, group, files)
        self._db.commit()
        return self._summary(group)

    def rename(self, owner: User, group_id: int, *, name: str) -> GroupSummary:
        group = self._require(owner, group_id)
        if name != group.name:
            hidden = self._groups.get_by_name(owner.id, name)
            if hidden is not None:
                self._refuse_if_visible(hidden)
                # Files in Recently Deleted under that old folder come back into this one.
                for file in self._groups.all_files(hidden.id):
                    file.group = group
                self._groups.delete(hidden)
            group.name = name
        self._db.commit()
        return self._summary(group)

    def add_files(self, owner: User, group_id: int, pattern_ids: Sequence[int]) -> GroupSummary:
        """Move files into this folder, from another folder or from on their own."""
        group = self._require(owner, group_id)
        self._join(owner, group, self._require_files(owner, pattern_ids))
        self._db.commit()
        return self._summary(group)

    def remove_file(self, owner: User, group_id: int, pattern_id: int) -> None:
        """Take one file out of the folder. It stays in her library and its projects."""
        group = self._require(owner, group_id)
        file = self._patterns.get_for_owner(owner.id, pattern_id)
        if file is None or file.group_id != group.id:
            raise PatternNotInGroupError(
                f"Pattern {pattern_id} is not in pattern folder {group_id}."
            )
        file.group = None
        self._db.flush()
        self._forget_if_empty(group)
        self._db.commit()

    def ungroup(self, owner: User, group_id: int) -> None:
        """Remove the folder. Every file in it stays, on its own."""
        group = self._require(owner, group_id)
        for file in self._groups.all_files(group.id):
            file.group = None
        self._groups.delete(group)
        self._db.commit()

    def delete(self, owner: User, group_id: int) -> builtins.list[str]:
        """Move every file in the folder to Recently Deleted. Restoring a file brings
        it back into the folder. Returns the titles, for the message she sees."""
        group = self._require(owner, group_id)
        files = self._groups.library_files(group.id)
        now = utc_now()
        for file in files:
            file.deleted_at = now
        self._db.commit()
        return [file.title for file in files]

    # --- Uploading into a folder ----------------------------------------------------

    def target_for_upload(
        self, owner: User, *, group_id: int | None, new_group_name: str | None
    ) -> PatternGroup | None:
        """The folder a new upload goes into, made now if she named a new one.

        Not committed: the upload commits it with the file, or rolls both back.
        """
        if group_id is not None and new_group_name is not None:
            raise GroupChoiceConflictError(
                "Choose an existing pattern folder or name a new one, not both."
            )
        if group_id is not None:
            return self._require(owner, group_id)
        if new_group_name is not None:
            return self._claim_name(owner, new_group_name)
        return None

    def after_upload(self, owner: User, file: Pattern) -> None:
        """A new file in a folder joins the folder's projects."""
        if file.group is not None:
            # Its projects as they were before this file existed.
            others = self._groups.project_ids(owner.id, file.group.id)
            self._file_under(owner, others, [file])
            self._db.commit()

    # --- Projects -------------------------------------------------------------------

    def file_into_project(
        self, owner: User, project_id: int, group_id: int, *, size: str | None
    ) -> builtins.list[ProjectPattern]:
        """Add the folder to a project: each of its files not already there is filed."""
        project = self._projects.get(owner, project_id)
        group = self._require(owner, group_id)
        missing = [
            file
            for file in self._groups.library_files(group.id)
            if not self._project_filings.is_filed(project.id, file.id)
        ]
        if not missing:
            raise GroupAlreadyInProjectError(
                f"Everything in '{group.name}' is already in this project."
            )
        filed = [self._projects.attach(project, file.id, size=size) for file in missing]
        self._db.commit()
        return filed

    def unfile_from_project(self, owner: User, project_id: int, group_id: int) -> None:
        """Take the folder out of a project. Its files stay in her library; their size
        and materials there are kept, as when one file is taken out."""
        project = self._projects.get(owner, project_id)
        group = self._require(owner, group_id)
        filings = [
            filing
            for file in self._groups.library_files(group.id)
            if (filing := self._project_filings.get_filed(owner.id, project.id, file.id))
        ]
        if not filings:
            raise GroupNotInProjectError(f"'{group.name}' is not in this project.")
        for filing in filings:
            self._project_filings.unfile(filing)
        self._db.commit()

    # --- Helpers --------------------------------------------------------------------

    def _summary(self, group: PatternGroup) -> GroupSummary:
        return self._groups.summarize([group])[0]

    def _require(self, owner: User, group_id: int) -> PatternGroup:
        group = self._groups.get_for_owner(owner.id, group_id)
        if group is None:
            raise PatternGroupNotFoundError(f"Pattern folder {group_id} does not exist.")
        return group

    def _require_files(self, owner: User, pattern_ids: Sequence[int]) -> builtins.list[Pattern]:
        files: builtins.list[Pattern] = []
        for pattern_id in dict.fromkeys(pattern_ids):
            file = self._patterns.get_for_owner(owner.id, pattern_id)
            if file is None:
                raise PatternNotFoundError(f"Pattern {pattern_id} does not exist.")
            files.append(file)
        return files

    def _refuse_if_visible(self, group: PatternGroup) -> None:
        if self._groups.has_library_files(group.id):
            raise DuplicateGroupNameError(
                f"You already have a pattern folder called '{group.name}'. Choose a different name."
            )

    def _claim_name(self, owner: User, name: str) -> PatternGroup:
        """A new folder with this name, or the hidden one that already has it (all its
        files are in Recently Deleted), which then shows again."""
        existing = self._groups.get_by_name(owner.id, name)
        if existing is not None:
            self._refuse_if_visible(existing)
            return existing
        return self._groups.add(PatternGroup(owner_id=owner.id, name=name))

    def _join(self, owner: User, group: PatternGroup, files: builtins.list[Pattern]) -> None:
        # The folder's projects before these files join: a file that was already in
        # some other project must not pull its new siblings into that project.
        project_ids = self._groups.project_ids(owner.id, group.id)
        left = {file.group for file in files if file.group is not None and file.group is not group}
        for file in files:
            file.group = group
        self._db.flush()
        self._file_under(owner, project_ids, files)
        for old in left:
            self._forget_if_empty(old)

    def _file_under(
        self, owner: User, project_ids: builtins.list[int], files: builtins.list[Pattern]
    ) -> None:
        for project_id in project_ids:
            project = self._projects.get(owner, project_id)
            for file in files:
                if not self._project_filings.is_filed(project_id, file.id):
                    self._projects.attach(project, file.id, size=None)
        self._db.flush()

    def _forget_if_empty(self, group: PatternGroup) -> None:
        """A folder with no files left at all, trashed ones included, is removed."""
        if not self._groups.all_files(group.id):
            self._groups.delete(group)

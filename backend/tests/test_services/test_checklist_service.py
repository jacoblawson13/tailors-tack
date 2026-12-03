"""The checklist's rules: starter steps, ticking, unticking, reordering, removing,
and that only she can see or change her steps."""

import pytest
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import (
    ChecklistStepNotFoundError,
    ProjectNotFoundError,
    StepAlreadyDoneError,
    StepNotDoneError,
)
from app.models.checklist_step import ChecklistStep, ChecklistStepSort
from app.models.pattern import Pattern
from app.models.project import Project
from app.models.user import User
from app.repositories.pattern_repository import PatternRepository
from app.repositories.user_repository import UserRepository
from app.services.checklist_service import STARTER_STEPS, ChecklistService
from app.services.project_service import ProjectService


def _user(db: Session, name: str) -> User:
    return UserRepository(db).add(
        User(username=name, email=f"{name}@example.com", password_hash="x")
    )


@pytest.fixture
def owner(db_session: Session) -> User:
    return _user(db_session, "sarah")


@pytest.fixture
def projects(db_session: Session) -> ProjectService:
    return ProjectService(db_session)


@pytest.fixture
def checklist(db_session: Session) -> ChecklistService:
    return ChecklistService(db_session)


@pytest.fixture
def project(projects: ProjectService, owner: User) -> Project:
    return projects.create(owner, name="Linen dress")


def _texts(checklist: ChecklistService, owner: User, project: Project) -> list[str]:
    page = checklist.list(
        owner, project.id, q=None, sort=ChecklistStepSort.POSITION, page=1, page_size=100
    )
    return [s.text for s in page.items]


def _step(checklist: ChecklistService, owner: User, project: Project, text: str) -> ChecklistStep:
    page = checklist.list(
        owner, project.id, q=text, sort=ChecklistStepSort.POSITION, page=1, page_size=100
    )
    return next(s for s in page.items if s.text == text)


# --- Starter steps ---------------------------------------------------------------


def test_a_new_project_starts_with_the_starter_steps_none_done(
    checklist: ChecklistService, owner: User, project: Project, projects: ProjectService
) -> None:
    assert _texts(checklist, owner, project) == list(STARTER_STEPS)
    assert projects.counts(owner, [project])[project.id].steps_done == 0
    assert projects.counts(owner, [project])[project.id].steps_total == len(STARTER_STEPS)


def test_each_project_counts_only_its_own_steps(
    checklist: ChecklistService, owner: User, project: Project, projects: ProjectService
) -> None:
    """Folders were removed (Sprint 4 item 4): a former folder is a project of its own."""
    bodice = projects.create(owner, name="Bodice")
    checklist.complete(owner, bodice.id, _step(checklist, owner, bodice, "Sew").id)

    counts = projects.counts(owner, [project, bodice])

    assert counts[bodice.id].steps_done == 1
    assert counts[project.id].steps_done == 0


def test_a_project_started_from_a_pattern_also_gets_the_starter_steps(
    checklist: ChecklistService, owner: User, projects: ProjectService, db_session: Session
) -> None:
    pattern = PatternRepository(db_session).add(
        Pattern(
            owner_id=owner.id,
            title="Chloe",
            file_key="k",
            file_size_bytes=1,
            original_filename="p.pdf",
        )
    )
    filed = projects.create_for_pattern(owner, pattern.id, name="Chloe in linen", size="12")

    assert _texts(checklist, owner, filed.project) == list(STARTER_STEPS)


def test_changing_one_project_leaves_new_projects_with_the_starter_steps(
    checklist: ChecklistService, owner: User, project: Project, projects: ProjectService
) -> None:
    checklist.add(owner, project.id, text="Add buttons")
    checklist.remove(owner, project.id, _step(checklist, owner, project, "Press").id)

    second = projects.create(owner, name="Wool coat")

    assert _texts(checklist, owner, second) == list(STARTER_STEPS)


# --- Adding and renaming ------------------------------------------------------------


def test_a_new_step_goes_at_the_end_not_done(
    checklist: ChecklistService, owner: User, project: Project
) -> None:
    step = checklist.add(owner, project.id, text="Add buttons")

    assert step.position == len(STARTER_STEPS) + 1
    assert step.done is False
    assert _texts(checklist, owner, project)[-1] == "Add buttons"


def test_rename_changes_only_the_text(
    checklist: ChecklistService, owner: User, project: Project
) -> None:
    sew = _step(checklist, owner, project, "Sew")
    checklist.complete(owner, project.id, sew.id)

    renamed = checklist.rename(owner, project.id, sew.id, text="Sew bodice")

    assert renamed.text == "Sew bodice"
    assert renamed.done is True
    assert renamed.position == STARTER_STEPS.index("Sew") + 1


# --- Ticking and unticking (state transitions) ----------------------------------


def test_complete_ticks_a_step_that_is_not_done(
    checklist: ChecklistService, owner: User, project: Project
) -> None:
    step = checklist.complete(owner, project.id, _step(checklist, owner, project, "Sew").id)

    assert step.done is True
    assert step.done_at is not None


def test_complete_refuses_a_step_already_done_and_keeps_when_it_was_done(
    checklist: ChecklistService, owner: User, project: Project
) -> None:
    step = checklist.complete(owner, project.id, _step(checklist, owner, project, "Sew").id)
    first_done_at = step.done_at

    with pytest.raises(StepAlreadyDoneError) as refused:
        checklist.complete(owner, project.id, step.id)

    assert refused.value.code == "step_already_done"
    assert checklist.get(owner, project.id, step.id).done_at == first_done_at


def test_reopen_unticks_a_done_step(
    checklist: ChecklistService, owner: User, project: Project
) -> None:
    sew = _step(checklist, owner, project, "Sew")
    checklist.complete(owner, project.id, sew.id)

    step = checklist.reopen(owner, project.id, sew.id)

    assert step.done is False
    assert step.done_at is None


def test_reopen_refuses_a_step_that_is_not_done(
    checklist: ChecklistService, owner: User, project: Project
) -> None:
    with pytest.raises(StepNotDoneError) as refused:
        checklist.reopen(owner, project.id, _step(checklist, owner, project, "Sew").id)

    assert refused.value.code == "step_not_done"


# --- Reordering and removing ---------------------------------------------------------


def test_move_puts_a_step_at_the_position_and_closes_up_the_others(
    checklist: ChecklistService, owner: User, project: Project
) -> None:
    wash = _step(checklist, owner, project, "Wash and dry the fabric")

    checklist.move(owner, project.id, wash.id, position=3)

    texts = _texts(checklist, owner, project)
    assert texts[:4] == [
        "Print and tape the pattern",
        "Trace or cut my size",
        "Wash and dry the fabric",
        "Make a test version",
    ]
    page = checklist.list(
        owner, project.id, q=None, sort=ChecklistStepSort.POSITION, page=1, page_size=100
    )
    assert [s.position for s in page.items] == list(range(1, len(STARTER_STEPS) + 1))


def test_move_past_the_end_puts_the_step_last(
    checklist: ChecklistService, owner: User, project: Project
) -> None:
    wash = _step(checklist, owner, project, "Wash and dry the fabric")

    moved = checklist.move(owner, project.id, wash.id, position=500)

    assert _texts(checklist, owner, project)[-1] == "Wash and dry the fabric"
    assert moved.position == len(STARTER_STEPS)


def test_remove_takes_a_step_off_and_keeps_the_row(
    checklist: ChecklistService,
    owner: User,
    project: Project,
    projects: ProjectService,
    db_session: Session,
) -> None:
    test_version = _step(checklist, owner, project, "Make a test version")

    checklist.remove(owner, project.id, test_version.id)

    assert "Make a test version" not in _texts(checklist, owner, project)
    assert projects.counts(owner, [project])[project.id].steps_total == len(STARTER_STEPS) - 1
    with pytest.raises(ChecklistStepNotFoundError):
        checklist.get(owner, project.id, test_version.id)
    row = db_session.scalars(select(ChecklistStep).where(ChecklistStep.id == test_version.id)).one()
    assert row.removed_at is not None
    page = checklist.list(
        owner, project.id, q=None, sort=ChecklistStepSort.POSITION, page=1, page_size=100
    )
    assert [s.position for s in page.items] == list(range(1, len(STARTER_STEPS)))


# --- Progress is counted, never stored --------------------------------------------------


def test_progress_is_counted_from_the_steps_on_every_read(
    checklist: ChecklistService, owner: User, project: Project, projects: ProjectService
) -> None:
    checklist.complete(owner, project.id, _step(checklist, owner, project, "Sew").id)
    checklist.complete(owner, project.id, _step(checklist, owner, project, "Press").id)

    counts = projects.counts(owner, [project])[project.id]

    assert (counts.steps_done, counts.steps_total) == (2, len(STARTER_STEPS))
    assert "steps_done" not in Project.__table__.columns  # counted, not a column


# --- Deleted projects and privacy --------------------------------------------------------


def test_a_deleted_projects_steps_are_hidden_and_come_back_on_restore(
    checklist: ChecklistService, owner: User, project: Project, projects: ProjectService
) -> None:
    checklist.complete(owner, project.id, _step(checklist, owner, project, "Sew").id)
    projects.delete(owner, project.id)

    with pytest.raises(ProjectNotFoundError):
        checklist.list(
            owner, project.id, q=None, sort=ChecklistStepSort.POSITION, page=1, page_size=25
        )

    projects.restore(owner, project.id)
    assert _step(checklist, owner, project, "Sew").done is True


def test_someone_elses_project_and_steps_are_not_found(
    checklist: ChecklistService, owner: User, project: Project, db_session: Session
) -> None:
    stranger = _user(db_session, "bea")
    sew = _step(checklist, owner, project, "Sew")

    with pytest.raises(ProjectNotFoundError):
        checklist.complete(stranger, project.id, sew.id)
    with pytest.raises(ProjectNotFoundError):
        checklist.add(stranger, project.id, text="Sneaky")
    assert _step(checklist, owner, project, "Sew").done is False


def test_a_step_of_another_of_her_projects_is_not_found_here(
    checklist: ChecklistService, owner: User, project: Project, projects: ProjectService
) -> None:
    second = projects.create(owner, name="Wool coat")
    sew = _step(checklist, owner, second, "Sew")

    with pytest.raises(ChecklistStepNotFoundError) as missing:
        checklist.complete(owner, project.id, sew.id)

    assert missing.value.code == "step_not_found"

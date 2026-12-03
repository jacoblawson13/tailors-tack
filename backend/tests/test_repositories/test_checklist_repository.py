"""Filtering, sorting, paging and counting a project's checklist steps."""

from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy.orm import Session

from app.models.checklist_step import ChecklistStep, ChecklistStepSort
from app.models.project import Project
from app.models.user import User
from app.repositories.checklist_repository import ChecklistRepository, StepCounts
from app.repositories.project_repository import ProjectRepository
from app.repositories.user_repository import UserRepository

T0 = datetime(2026, 1, 1, tzinfo=UTC)


@pytest.fixture
def project(db_session: Session) -> Project:
    owner = UserRepository(db_session).add(
        User(username="sarah", email="sarah@example.com", password_hash="x")
    )
    return ProjectRepository(db_session).add(Project(owner_id=owner.id, name="Linen dress"))


@pytest.fixture
def repo(db_session: Session) -> ChecklistRepository:
    return ChecklistRepository(db_session)


def _steps(repo: ChecklistRepository, project: Project, count: int) -> list[ChecklistStep]:
    """`count` steps named "Step 1"...; later positions were created earlier, so the two
    sort keys disagree and each is really being tested."""
    return [
        repo.add(
            ChecklistStep(
                project_id=project.id,
                text=f"Step {n}",
                position=n,
                created_at=T0 - timedelta(minutes=n),
            )
        )
        for n in range(1, count + 1)
    ]


def _texts(steps: list[ChecklistStep]) -> list[str]:
    return [s.text for s in steps]


def test_lists_in_position_order_by_default_and_by_created_at_when_asked(
    repo: ChecklistRepository, project: Project
) -> None:
    _steps(repo, project, 3)

    by_position = repo.list(
        project.id, q=None, sort=ChecklistStepSort.POSITION, page=1, page_size=25
    )
    by_created = repo.list(
        project.id, q=None, sort=ChecklistStepSort.CREATED_AT, page=1, page_size=25
    )
    by_position_desc = repo.list(
        project.id, q=None, sort=ChecklistStepSort.POSITION_DESC, page=1, page_size=25
    )
    by_created_desc = repo.list(
        project.id, q=None, sort=ChecklistStepSort.CREATED_AT_DESC, page=1, page_size=25
    )

    assert _texts(by_position.items) == ["Step 1", "Step 2", "Step 3"]
    assert _texts(by_created.items) == ["Step 3", "Step 2", "Step 1"]
    assert _texts(by_position_desc.items) == ["Step 3", "Step 2", "Step 1"]
    assert _texts(by_created_desc.items) == ["Step 1", "Step 2", "Step 3"]


def test_search_is_case_insensitive_and_takes_percent_literally(
    repo: ChecklistRepository, project: Project
) -> None:
    for position, text in enumerate(["Cut the FABRIC", "Sew", "Press 100% dry"], start=1):
        repo.add(ChecklistStep(project_id=project.id, text=text, position=position))

    fabric = repo.list(
        project.id, q="fabric", sort=ChecklistStepSort.POSITION, page=1, page_size=25
    )
    percent = repo.list(project.id, q="%", sort=ChecklistStepSort.POSITION, page=1, page_size=25)

    assert _texts(fabric.items) == ["Cut the FABRIC"]
    assert _texts(percent.items) == ["Press 100% dry"]


def test_removed_steps_are_not_listed_found_or_counted(
    repo: ChecklistRepository, project: Project, db_session: Session
) -> None:
    _, second = _steps(repo, project, 2)
    second.removed_at = T0
    db_session.flush()

    page = repo.list(project.id, q=None, sort=ChecklistStepSort.POSITION, page=1, page_size=25)

    assert _texts(page.items) == ["Step 1"]
    assert page.total == 1
    assert repo.get(project.id, second.id) is None
    assert repo.last_position(project.id) == 1
    assert repo.counts([project.id]) == {project.id: StepCounts(done=0, total=1)}


@pytest.mark.parametrize(
    ("page", "page_size", "expected"),
    [
        (1, 2, ["Step 1", "Step 2"]),  # page 1
        (3, 2, ["Step 5"]),  # last page, partly full
        (4, 2, []),  # past the end
        (2, 1, ["Step 2"]),  # page_size at its minimum
        (1, 100, ["Step 1", "Step 2", "Step 3", "Step 4", "Step 5"]),  # at its maximum
    ],
)
def test_paging_boundaries(
    repo: ChecklistRepository, project: Project, page: int, page_size: int, expected: list[str]
) -> None:
    _steps(repo, project, 5)

    result = repo.list(
        project.id, q=None, sort=ChecklistStepSort.POSITION, page=page, page_size=page_size
    )

    assert _texts(result.items) == expected
    assert result.total == 5


def test_counts_done_and_total_and_gives_zeros_to_a_project_with_no_steps(
    repo: ChecklistRepository, project: Project, db_session: Session
) -> None:
    empty = ProjectRepository(db_session).add(Project(owner_id=project.owner_id, name="Empty"))
    steps = _steps(repo, project, 3)
    steps[0].done_at = T0
    db_session.flush()

    assert repo.counts([project.id, empty.id]) == {
        project.id: StepCounts(done=1, total=3),
        empty.id: StepCounts(done=0, total=0),
    }
    assert repo.counts([]) == {}


def test_steps_are_only_found_through_their_own_project(
    repo: ChecklistRepository, project: Project, db_session: Session
) -> None:
    other = ProjectRepository(db_session).add(Project(owner_id=project.owner_id, name="Other"))
    (step,) = _steps(repo, project, 1)

    assert repo.get(project.id, step.id) is step
    assert repo.get(other.id, step.id) is None

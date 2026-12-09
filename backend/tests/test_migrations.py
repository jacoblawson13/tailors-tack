"""Migrations must produce exactly the schema the models describe.

If someone changes a model and forgets the migration, this fails in CI
instead of in production.
"""

import os
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from alembic import command
from alembic.autogenerate import compare_metadata
from alembic.config import Config
from alembic.runtime.migration import MigrationContext
from sqlalchemy import inspect, text
from sqlalchemy.exc import IntegrityError

import app.models  # noqa: F401 -- registers every model on Base.metadata
from app.core.database import Base, build_engine

BACKEND_DIR = Path(__file__).resolve().parent.parent


def _alembic_config(url: str) -> Config:
    config = Config(str(BACKEND_DIR / "alembic.ini"))
    config.set_main_option("script_location", str(BACKEND_DIR / "alembic"))
    config.set_main_option("sqlalchemy.url", url)
    config.attributes["configure_logger"] = False
    return config


def test_migrations_match_models_and_downgrade_cleanly(tmp_path: Path) -> None:
    url = f"sqlite:///{tmp_path / 'migrate.db'}"
    config = _alembic_config(url)
    engine = build_engine(url)

    command.upgrade(config, "head")
    # Alembic and SQLAlchemy both warn that they cannot reflect the lower(username)
    # index on SQLite. Expected; it is checked by behavior below.
    with engine.connect() as connection, pytest.warns(match="expression-based index"):
        differences = compare_metadata(MigrationContext.configure(connection), Base.metadata)

    assert differences == []

    # Neither autogenerate nor the inspector can see the lower(username) index on
    # SQLite, so prove it exists by behavior: a case-only duplicate must be refused.
    insert = text(
        "INSERT INTO users (username, email, password_hash, created_at) "
        "VALUES (:username, :email, 'x', '2026-01-01 00:00:00')"
    )
    with engine.begin() as connection:
        connection.execute(insert, {"username": "Sarah", "email": "one@example.com"})
    with pytest.raises(IntegrityError), engine.begin() as connection:
        connection.execute(insert, {"username": "sarah", "email": "two@example.com"})

    command.downgrade(config, "base")
    with engine.connect() as connection:
        assert set(inspect(connection).get_table_names()) == {"alembic_version"}
    engine.dispose()


def test_migration_gives_existing_patterns_a_clips_whiteboard(tmp_path: Path) -> None:
    url = f"sqlite:///{tmp_path / 'backfill.db'}"
    config = _alembic_config(url)
    engine = build_engine(url)
    command.upgrade(config, "0003")
    with engine.begin() as connection:
        connection.execute(
            text(
                "INSERT INTO users (id, username, email, password_hash, created_at) "
                "VALUES (1, 'sarah', 'sarah@example.com', 'x', '2026-01-01 00:00:00')"
            )
        )
        connection.execute(
            text(
                "INSERT INTO patterns (id, owner_id, title, file_key, file_size_bytes, "
                "original_filename, created_at) "
                "VALUES (7, 1, 'Chloe', 'k', 1, 'p.pdf', '2026-01-01 00:00:00')"
            )
        )

    command.upgrade(config, "head")

    with engine.connect() as connection:
        boards = connection.execute(text("SELECT pattern_id, name FROM whiteboards")).all()
        designer_tags = connection.execute(
            text("SELECT designer_tags FROM patterns WHERE id = 7")
        ).scalar_one()
    assert [tuple(b) for b in boards] == [(7, "Clips")]
    assert designer_tags == "[]"
    engine.dispose()


def test_deleted_at_migration_keeps_clips_and_whiteboards(tmp_path: Path) -> None:
    """0006 rebuilds the patterns table. That must not cascade into its children."""
    url = f"sqlite:///{tmp_path / 'rebuild.db'}"
    config = _alembic_config(url)
    engine = build_engine(url)
    command.upgrade(config, "0005")
    with engine.begin() as connection:
        connection.execute(
            text(
                "INSERT INTO users (id, username, email, password_hash, created_at) "
                "VALUES (1, 'sarah', 'sarah@example.com', 'x', '2026-01-01 00:00:00')"
            )
        )
        connection.execute(
            text(
                "INSERT INTO patterns (id, owner_id, title, file_key, file_size_bytes, "
                "original_filename, created_at) "
                "VALUES (7, 1, 'Chloe', 'k', 1, 'p.pdf', '2026-01-01 00:00:00')"
            )
        )
        connection.execute(
            text(
                "INSERT INTO clips (id, pattern_id, page_number, x, y, width, height, "
                "is_deleted, created_at) "
                "VALUES (3, 7, 1, 0.1, 0.1, 0.5, 0.5, 0, '2026-01-01 00:00:00')"
            )
        )
        connection.execute(
            text(
                "INSERT INTO whiteboards (id, pattern_id, name, created_at) "
                "VALUES (5, 7, 'Clips', '2026-01-01 00:00:00')"
            )
        )

    command.upgrade(config, "head")

    with engine.connect() as connection:
        clips = connection.execute(text("SELECT id, pattern_id FROM clips")).all()
        boards = connection.execute(text("SELECT pattern_id FROM whiteboards")).all()
        deleted_at = connection.execute(text("SELECT deleted_at FROM patterns")).scalar_one()
    assert [tuple(c) for c in clips] == [(3, 7)]
    assert [tuple(b) for b in boards] == [(7,)]
    assert deleted_at is None
    engine.dispose()


def test_deleted_pattern_title_can_be_reused_after_migration(tmp_path: Path) -> None:
    url = f"sqlite:///{tmp_path / 'titles.db'}"
    config = _alembic_config(url)
    engine = build_engine(url)
    command.upgrade(config, "head")
    insert = text(
        "INSERT INTO patterns (owner_id, title, file_key, file_size_bytes, "
        "original_filename, created_at, deleted_at) "
        "VALUES (1, 'Chloe', :key, 1, 'p.pdf', '2026-01-01 00:00:00', :deleted_at)"
    )
    with engine.begin() as connection:
        connection.execute(
            text(
                "INSERT INTO users (id, username, email, password_hash, created_at) "
                "VALUES (1, 'sarah', 'sarah@example.com', 'x', '2026-01-01 00:00:00')"
            )
        )
        connection.execute(insert, {"key": "a", "deleted_at": "2026-02-01 00:00:00"})
        connection.execute(insert, {"key": "b", "deleted_at": None})
    # A second one in her library with the same title is still refused.
    with pytest.raises(IntegrityError), engine.begin() as connection:
        connection.execute(insert, {"key": "c", "deleted_at": None})
    engine.dispose()


def test_legacy_designer_tags_0007_keeps_tags_and_gains_reading_position(tmp_path: Path) -> None:
    url = f"sqlite:///{tmp_path / 'legacy-tags.db'}"
    config = _alembic_config(url)
    engine = build_engine(url)
    command.upgrade(config, "0006")
    with engine.begin() as connection:
        connection.execute(
            text("ALTER TABLE patterns ADD COLUMN designer_tags JSON NOT NULL DEFAULT '[]'")
        )
        connection.execute(
            text(
                "INSERT INTO users (id, username, email, password_hash, created_at) "
                "VALUES (1, 'legacy', 'legacy@example.com', 'x', '2026-01-01 00:00:00')"
            )
        )
        connection.execute(
            text(
                "INSERT INTO patterns (id, owner_id, title, file_key, file_size_bytes, "
                "original_filename, created_at, designer_tags) "
                "VALUES (7, 1, 'Legacy', 'k', 1, 'p.pdf', '2026-01-01 00:00:00', :tags)"
            ),
            {"tags": '["Handmade"]'},
        )
    command.stamp(config, "0007")
    command.upgrade(config, "head")
    with engine.connect() as connection:
        tags, position = connection.execute(
            text("SELECT designer_tags, last_viewed_page FROM patterns WHERE id = 7")
        ).one()
        assert tags == '["Handmade"]'
        assert position is None
    engine.dispose()


def test_clip_tags_upgrade_preserves_existing_pattern_tags_and_clip_geometry(
    tmp_path: Path,
) -> None:
    url = f"sqlite:///{tmp_path / 'clip-tags.db'}"
    config = _alembic_config(url)
    engine = build_engine(url)
    command.upgrade(config, "0010")
    with engine.begin() as connection:
        connection.execute(
            text(
                "INSERT INTO users (id, username, email, password_hash, created_at) "
                "VALUES (1, 'sarah', 'sarah@example.com', 'x', '2026-01-01 00:00:00')"
            )
        )
        connection.execute(
            text(
                "INSERT INTO patterns (id, owner_id, title, file_key, file_size_bytes, "
                "original_filename, designer_tags, created_at) "
                "VALUES (7, 1, 'Chloe', 'k', 1, 'p.pdf', '[\"Casual\"]', '2026-01-01 00:00:00')"
            )
        )
        connection.execute(
            text(
                "INSERT INTO clips (id, pattern_id, page_number, x, y, width, height, "
                "title, is_deleted, created_at) VALUES "
                "(9, 7, 1, 0.1, 0.2, 0.5, 0.25, 'Yardage', 0, '2026-01-01 00:00:00')"
            )
        )
    command.upgrade(config, "head")
    with engine.connect() as connection:
        saved = connection.execute(
            text("SELECT title, x, y, width, height, tags FROM clips WHERE id=9")
        ).one()
        assert tuple(saved) == ("Yardage", 0.1, 0.2, 0.5, 0.25, "[]")
        assert (
            connection.execute(text("SELECT designer_tags FROM patterns WHERE id=7")).scalar_one()
            == '["Casual"]'
        )
    engine.dispose()


def test_projects_migration_keeps_existing_notes_as_pattern_notes(tmp_path: Path) -> None:
    """0012 rebuilds the notes table; every note written before it stays a pattern note."""
    url = f"sqlite:///{tmp_path / 'projects.db'}"
    config = _alembic_config(url)
    engine = build_engine(url)
    command.upgrade(config, "0011")
    with engine.begin() as connection:
        connection.execute(
            text(
                "INSERT INTO users (id, username, email, password_hash, created_at) "
                "VALUES (1, 'sarah', 'sarah@example.com', 'x', '2026-01-01 00:00:00')"
            )
        )
        connection.execute(
            text(
                "INSERT INTO patterns (id, owner_id, title, file_key, file_size_bytes, "
                "original_filename, created_at) "
                "VALUES (7, 1, 'Chloe', 'k', 1, 'p.pdf', '2026-01-01 00:00:00')"
            )
        )
        connection.execute(
            text(
                "INSERT INTO notes (id, pattern_id, page_number, body, is_deleted, created_at) "
                "VALUES (4, 7, 3, 'Ease the sleeve cap', 0, '2026-01-01 00:00:00')"
            )
        )

    command.upgrade(config, "head")

    with engine.connect() as connection:
        saved = connection.execute(
            text("SELECT pattern_id, page_number, body, project_id FROM notes WHERE id = 4")
        ).one()
    assert tuple(saved) == (7, 3, "Ease the sleeve cap", None)
    engine.dispose()


def test_filing_migration_turns_each_project_into_one_holding_its_pattern(
    tmp_path: Path,
) -> None:
    """0014 keeps every project, its size and its notes; downgrading puts them back."""
    url = f"sqlite:///{tmp_path / 'filing.db'}"
    config = _alembic_config(url)
    engine = build_engine(url)
    command.upgrade(config, "0013")
    with engine.begin() as connection:
        for statement in [
            "INSERT INTO users (id, username, email, password_hash, created_at) "
            "VALUES (1, 'sarah', 'sarah@example.com', 'x', '2026-01-01 00:00:00')",
            "INSERT INTO patterns (id, owner_id, title, file_key, file_size_bytes, "
            "original_filename, created_at) "
            "VALUES (7, 1, 'Chloe', 'k', 1, 'p.pdf', '2026-01-01 00:00:00')",
            "INSERT INTO projects (id, pattern_id, name, size, fabric, created_at) "
            "VALUES (3, 7, 'Linen dress', '12', 'Linen', '2026-01-02 00:00:00')",
            "INSERT INTO notes (id, pattern_id, project_id, page_number, body, is_deleted, "
            "created_at) VALUES (4, 7, 3, 2, 'Lengthen 2cm', 0, '2026-01-03 00:00:00')",
        ]:
            connection.execute(text(statement))

    command.upgrade(config, "head")

    with engine.connect() as connection:
        project = connection.execute(
            text("SELECT owner_id, name, legacy_fabric_pending FROM projects WHERE id = 3")
        ).one()
        filed = connection.execute(
            text("SELECT project_id, pattern_id, size, material_notes FROM project_patterns")
        ).all()
        note = connection.execute(text("SELECT project_id FROM notes WHERE id = 4")).one()
    assert tuple(project) == (1, "Linen dress", None)
    assert [tuple(row) for row in filed] == [(3, 7, "12", "Linen")]
    assert tuple(note) == (3,)

    # A second pattern in the project cannot survive a downgrade; its project note
    # becomes a note about its own pattern instead of being lost.
    with engine.begin() as connection:
        for statement in [
            "INSERT INTO patterns (id, owner_id, title, file_key, file_size_bytes, "
            "original_filename, created_at) "
            "VALUES (8, 1, 'Skirt', 'k2', 1, 's.pdf', '2026-01-01 00:00:00')",
            "INSERT INTO project_patterns (project_id, pattern_id, size, created_at) "
            "VALUES (3, 8, '14', '2026-01-05 00:00:00')",
            "INSERT INTO notes (id, pattern_id, project_id, page_number, body, is_deleted, "
            "created_at) VALUES (5, 8, 3, 1, 'Skirt note', 0, '2026-01-06 00:00:00')",
        ]:
            connection.execute(text(statement))

    command.downgrade(config, "0013")

    with engine.connect() as connection:
        project = connection.execute(
            text("SELECT pattern_id, name, size, fabric FROM projects WHERE id = 3")
        ).one()
        notes = connection.execute(text("SELECT id, project_id FROM notes ORDER BY id")).all()
    assert tuple(project) == (7, "Linen dress", "12", "Linen")
    assert [tuple(row) for row in notes] == [(4, 3), (5, None)]
    engine.dispose()


def test_clip_description_and_note_origin_migration_preserves_legacy_data(tmp_path: Path) -> None:
    url = f"sqlite:///{tmp_path / 'pdf-note-origin.db'}"
    config = _alembic_config(url)
    engine = build_engine(url)
    command.upgrade(config, "0018")
    with engine.begin() as connection:
        connection.execute(
            text(
                "INSERT INTO users (id, username, email, password_hash, created_at) "
                "VALUES (1, 'sarah', 'sarah@example.com', 'x', '2026-01-01 00:00:00')"
            )
        )
        connection.execute(
            text(
                "INSERT INTO patterns (id, owner_id, title, file_key, file_size_bytes, "
                "original_filename, created_at) "
                "VALUES (7, 1, 'Chloe', 'k', 1, 'p.pdf', '2026-01-01 00:00:00')"
            )
        )
        connection.execute(
            text(
                "INSERT INTO projects (id, owner_id, name, created_at) "
                "VALUES (8, 1, 'Original project', '2026-01-01 00:00:00')"
            )
        )
        connection.execute(
            text(
                "INSERT INTO project_patterns (project_id, pattern_id, created_at) "
                "VALUES (8, 7, '2026-01-01 00:00:00')"
            )
        )
        connection.execute(
            text(
                "INSERT INTO clips (id, pattern_id, page_number, x, y, width, height, "
                "is_deleted, created_at) "
                "VALUES (9, 7, 2, 0.1, 0.2, 0.3, 0.4, 0, '2026-01-01 00:00:00')"
            )
        )
        connection.execute(
            text(
                "INSERT INTO notes (id, pattern_id, project_id, page_number, body, "
                "is_deleted, created_at) "
                "VALUES (10, 7, 8, 2, 'Existing seam note', 0, '2026-01-01 00:00:00'), "
                "(11, 7, NULL, 2, 'Legacy pattern note', 0, '2026-01-01 00:00:00')"
            )
        )
    command.upgrade(config, "head")
    with engine.begin() as connection:
        clip = connection.execute(
            text("SELECT description, x, width FROM clips WHERE id = 9")
        ).one()
        notes = connection.execute(
            text("SELECT body, project_id, origin_project_name FROM notes ORDER BY id")
        ).all()
        assert tuple(clip) == ("", 0.1, 0.3)
        assert [tuple(note) for note in notes] == [
            ("Existing seam note", 8, "Original project"),
            ("Legacy pattern note", None, None),
        ]
        connection.execute(text("DELETE FROM projects WHERE id = 8"))
        notes = connection.execute(
            text("SELECT body, project_id, origin_project_name FROM notes ORDER BY id")
        ).all()
        assert [tuple(note) for note in notes] == [
            ("Existing seam note", None, "Original project"),
            ("Legacy pattern note", None, None),
        ]
    engine.dispose()


def test_materials_migration_keeps_fabric_text_for_each_filing_and_empty_projects(
    tmp_path: Path,
) -> None:
    """A real 0019 database migrates without losing notes, sizes or legacy Fabric."""
    url = f"sqlite:///{tmp_path / 'materials.db'}"
    config = _alembic_config(url)
    engine = build_engine(url)
    command.upgrade(config, "0019")
    with engine.begin() as conn:
        conn.execute(
            text(
                "INSERT INTO users (id, username, email, password_hash, created_at) "
                "VALUES (1, 'sarah', 'sarah@example.com', 'x', '2026-01-01')"
            )
        )
        for id_, name in [(7, "Bodice"), (8, "Skirt")]:
            conn.execute(
                text(
                    "INSERT INTO patterns (id, owner_id, title, file_key, file_size_bytes, "
                    "original_filename, created_at) "
                    "VALUES (:id, 1, :name, :key, 1, 'a.pdf', '2026-01-01')"
                ),
                {"id": id_, "name": name, "key": f"key-{id_}"},
            )
        conn.execute(
            text(
                "INSERT INTO projects (id, owner_id, name, fabric, created_at) VALUES "
                "(3, 1, 'Dress', 'Blue linen', '2026-01-01'), "
                "(4, 1, 'Empty', 'Heavy wool', '2026-01-01')"
            )
        )
        for pattern_id, size in [(7, "12"), (8, "14")]:
            conn.execute(
                text(
                    "INSERT INTO project_patterns (project_id, pattern_id, size, created_at) "
                    "VALUES (3, :pid, :size, '2026-01-01')"
                ),
                {"pid": pattern_id, "size": size},
            )
    command.upgrade(config, "0020")
    with engine.connect() as conn:
        assert conn.execute(text("SELECT version_num FROM alembic_version")).scalar_one() == "0020"
        saved = conn.execute(
            text(
                "SELECT pattern_id, size, material_notes, active "
                "FROM project_patterns ORDER BY pattern_id"
            )
        ).all()
        assert [tuple(item) for item in saved] == [
            (7, "12", "Blue linen", 1),
            (8, "14", "Blue linen", 1),
        ]
        pending = conn.execute(
            text("SELECT legacy_fabric_pending FROM projects WHERE id=4")
        ).scalar_one()
        assert pending == "Heavy wool"
        names = [row[1] for row in conn.execute(text("PRAGMA table_info(projects)")).all()]
        assert "fabric" not in names
    engine.dispose()


def test_restore_migration_brings_back_only_pdfs_deleted_with_their_project(
    tmp_path: Path,
) -> None:
    """0021 (backlog item 11): PDFs an older project delete trashed come back."""
    url = f"sqlite:///{tmp_path / 'restore.db'}"
    config = _alembic_config(url)
    engine = build_engine(url)
    command.upgrade(config, "0020")

    def stored(at: datetime) -> str:
        """How SQLAlchemy keeps a timestamp in SQLite."""
        return at.replace(tzinfo=None).isoformat(sep=" ", timespec="microseconds")

    now = datetime.now(UTC)
    with_project = stored(now - timedelta(days=2))
    by_hand = stored(now - timedelta(days=2, hours=1))
    long_ago = stored(now - timedelta(days=40))
    with engine.begin() as conn:
        conn.execute(
            text(
                "INSERT INTO users (id, username, email, password_hash, created_at) "
                "VALUES (1, 'sarah', 'sarah@example.com', 'x', '2026-01-01')"
            )
        )
        # id, title, deleted_at
        rows = [
            (1, "Went with project", with_project),
            (2, "Deleted by hand", by_hand),
            (3, "Taken title", with_project),
            (4, "Taken title", None),
            (5, "Expired", long_ago),
            (6, "Unfiled before delete", with_project),
        ]
        for id_, title, deleted_at in rows:
            conn.execute(
                text(
                    "INSERT INTO patterns (id, owner_id, title, file_key, file_size_bytes, "
                    "original_filename, created_at, deleted_at) "
                    "VALUES (:id, 1, :title, :key, 1, 'a.pdf', '2026-01-01', :deleted_at)"
                ),
                {"id": id_, "title": title, "key": f"key-{id_}", "deleted_at": deleted_at},
            )
        conn.execute(
            text(
                "INSERT INTO projects (id, owner_id, name, created_at, deleted_at) VALUES "
                "(1, 1, 'Sewing', '2026-01-01', :recent), (2, 1, 'Old', '2026-01-01', :old)"
            ),
            {"recent": with_project, "old": long_ago},
        )
        for project_id, pattern_id, active in [
            (1, 1, True),
            (1, 2, True),
            (1, 3, True),
            (2, 5, True),
            (1, 6, False),
        ]:
            conn.execute(
                text(
                    "INSERT INTO project_patterns (project_id, pattern_id, created_at, active) "
                    "VALUES (:project_id, :pattern_id, '2026-01-01', :active)"
                ),
                {"project_id": project_id, "pattern_id": pattern_id, "active": active},
            )

    command.upgrade(config, "head")

    with engine.connect() as conn:
        back = conn.execute(
            text("SELECT id FROM patterns WHERE deleted_at IS NULL ORDER BY id")
        ).scalars()
        assert list(back) == [1, 4]
    engine.dispose()


def test_checklist_migration_gives_every_existing_project_the_starter_steps(
    tmp_path: Path,
) -> None:
    """0023: projects made before the checklist, deleted or not, get the starter steps,
    none done."""
    url = f"sqlite:///{tmp_path / 'checklist.db'}"
    config = _alembic_config(url)
    engine = build_engine(url)
    command.upgrade(config, "0022")
    with engine.begin() as connection:
        connection.execute(
            text(
                "INSERT INTO users (id, username, email, password_hash, created_at) "
                "VALUES (1, 'sarah', 'sarah@example.com', 'x', '2026-01-01 00:00:00')"
            )
        )
        connection.execute(
            text(
                "INSERT INTO projects (id, owner_id, name, created_at, deleted_at) VALUES "
                "(4, 1, 'Linen dress', '2026-01-01 00:00:00', NULL), "
                "(5, 1, 'Old coat', '2026-01-01 00:00:00', '2026-11-30 00:00:00')"
            )
        )

    command.upgrade(config, "head")

    with engine.connect() as connection:
        rows = connection.execute(
            text(
                "SELECT project_id, position, text, done_at, removed_at "
                "FROM project_checklist_steps ORDER BY project_id, position"
            )
        ).all()
    for project_id in (4, 5):
        mine = [r for r in rows if r.project_id == project_id]
        assert [r.position for r in mine] == list(range(1, 10))
        assert mine[0].text == "Wash and dry the fabric"
        assert mine[-1].text == "Press"
        assert all(r.done_at is None and r.removed_at is None for r in mine)

    command.downgrade(config, "0022")
    with engine.connect() as connection:
        assert "project_checklist_steps" not in inspect(connection).get_table_names()
    engine.dispose()


def test_remove_folders_migration_makes_every_folder_a_top_level_project(
    tmp_path: Path,
) -> None:
    """0024 (Sprint 4 item 4): each folder becomes its own project, keeping its name,
    its files with their sizes and materials, its checklist, and its place in Recently
    Deleted. A folder inside a project she made available offline stays available
    offline."""
    url = f"sqlite:///{tmp_path / 'flatten.db'}"
    config = _alembic_config(url)
    engine = build_engine(url)
    command.upgrade(config, "0023")

    deleted = "2026-11-30 10:00:00.000000"
    with engine.begin() as conn:
        conn.execute(
            text(
                "INSERT INTO users (id, username, email, password_hash, created_at) "
                "VALUES (1, 'sarah', 'sarah@example.com', 'x', '2026-01-01')"
            )
        )
        conn.execute(
            text(
                "INSERT INTO patterns (id, owner_id, title, file_key, file_size_bytes, "
                "original_filename, created_at) "
                "VALUES (1, 1, 'Chloe Dress', 'k1', 1, 'a.pdf', '2026-01-01')"
            )
        )
        # id, name, parent_id, available_offline, deleted_at
        rows = [
            (1, "Sewing", None, True, None),
            (2, "Dresses", 1, False, None),
            (3, "Linen dress", 2, False, None),
            (4, "Coats", None, False, None),
            (5, "Lining", 4, False, None),
            (6, "Old", None, False, deleted),
            (7, "Old folder", 6, False, deleted),
        ]
        for id_, name, parent_id, offline, deleted_at in rows:
            conn.execute(
                text(
                    "INSERT INTO projects (id, owner_id, name, parent_id, available_offline, "
                    "created_at, deleted_at) "
                    "VALUES (:id, 1, :name, :parent_id, :offline, '2026-01-01', :deleted_at)"
                ),
                {
                    "id": id_,
                    "name": name,
                    "parent_id": parent_id,
                    "offline": offline,
                    "deleted_at": deleted_at,
                },
            )
        conn.execute(
            text(
                "INSERT INTO project_patterns (project_id, pattern_id, size, material_notes, "
                "created_at, active) VALUES (3, 1, '12', 'Prewash', '2026-01-01', 1)"
            )
        )
        conn.execute(
            text(
                "INSERT INTO project_materials (id, project_id, pattern_id, name, quantity, "
                "unit, position) VALUES (1, 3, 1, 'Linen', '2.5', 'yd', 0)"
            )
        )
        conn.execute(
            text(
                "INSERT INTO project_checklist_steps (id, project_id, text, position, "
                "created_at) VALUES (1, 3, 'Cut lining', 1, '2026-01-01')"
            )
        )

    command.upgrade(config, "head")

    with engine.connect() as conn:
        assert "parent_id" not in {c["name"] for c in inspect(conn).get_columns("projects")}
        projects = conn.execute(
            text("SELECT id, name, available_offline, deleted_at FROM projects ORDER BY id")
        ).all()
        assert [(p.id, p.name, bool(p.available_offline)) for p in projects] == [
            (1, "Sewing", True),
            # Inside Sewing, at any depth: stays on her devices.
            (2, "Dresses", True),
            (3, "Linen dress", True),
            (4, "Coats", False),
            (5, "Lining", False),
            (6, "Old", False),
            (7, "Old folder", False),
        ]
        # The deleted folder keeps its own deleted_at, so it shows in Recently Deleted.
        assert [p.deleted_at is not None for p in projects] == [False] * 5 + [True, True]
        filed = conn.execute(
            text("SELECT project_id, size, material_notes FROM project_patterns")
        ).one()
        assert tuple(filed) == (3, "12", "Prewash")
        material = conn.execute(
            text("SELECT project_id, name, quantity, unit FROM project_materials")
        ).one()
        assert tuple(material) == (3, "Linen", "2.5", "yd")
        # Rebuilding the projects table must not cascade away the rows that point at it.
        step = conn.execute(text("SELECT project_id, text FROM project_checklist_steps")).one()
        assert tuple(step) == (3, "Cut lining")

    command.downgrade(config, "0023")
    with engine.connect() as conn:
        parents = conn.execute(text("SELECT parent_id FROM projects")).scalars()
        assert set(parents) == {None}
    engine.dispose()


def test_pattern_groups_migration_leaves_every_file_on_its_own_and_keeps_its_work(
    tmp_path: Path,
) -> None:
    """0026 (Sprint 5 feature 1): no file is grouped automatically, and rebuilding the
    patterns table on SQLite keeps everything that points at a file, and still lets a
    deleted file's title be used again."""
    url = f"sqlite:///{tmp_path / 'groups.db'}"
    config = _alembic_config(url)
    engine = build_engine(url)
    command.upgrade(config, "0025")

    with engine.begin() as conn:
        conn.execute(
            text(
                "INSERT INTO users (id, username, email, password_hash, created_at) "
                "VALUES (1, 'sarah', 'sarah@example.com', 'x', '2026-01-01')"
            )
        )
        conn.execute(
            text(
                "INSERT INTO patterns (id, owner_id, title, file_key, file_size_bytes, "
                "original_filename, created_at, deleted_at) VALUES "
                "(1, 1, 'Chloe Dress', 'k1', 1, 'a.pdf', '2026-01-01', NULL), "
                "(2, 1, 'Old', 'k2', 1, 'b.pdf', '2026-01-01', '2026-12-01')"
            )
        )
        conn.execute(
            text(
                "INSERT INTO projects (id, owner_id, name, created_at) "
                "VALUES (1, 1, 'Summer', '2026-01-01')"
            )
        )
        conn.execute(
            text(
                "INSERT INTO project_patterns (project_id, pattern_id, size, material_notes, "
                "created_at, active) VALUES (1, 1, '12', '', '2026-01-01', 1)"
            )
        )
        conn.execute(
            text(
                "INSERT INTO clips (id, pattern_id, page_number, x, y, width, height, "
                "is_deleted, created_at) VALUES (1, 1, 1, 0, 0, 0.5, 0.5, 0, '2026-01-01')"
            )
        )

    command.upgrade(config, "0026")

    with engine.begin() as conn:
        assert conn.execute(text("SELECT id, group_id FROM patterns ORDER BY id")).all() == [
            (1, None),
            (2, None),
        ]
        assert conn.execute(text("SELECT size FROM project_patterns")).scalar() == "12"
        assert conn.execute(text("SELECT count(*) FROM clips")).scalar() == 1
        # The deleted file's title can still be used again (partial unique index kept).
        conn.execute(
            text(
                "INSERT INTO patterns (id, owner_id, title, file_key, file_size_bytes, "
                "original_filename, created_at) "
                "VALUES (3, 1, 'Old', 'k3', 1, 'c.pdf', '2026-12-07')"
            )
        )
    with pytest.raises(IntegrityError), engine.begin() as conn:
        conn.execute(
            text(
                "INSERT INTO patterns (id, owner_id, title, file_key, file_size_bytes, "
                "original_filename, created_at) "
                "VALUES (4, 1, 'Chloe Dress', 'k4', 1, 'd.pdf', '2026-12-07')"
            )
        )
    engine.dispose()


POSTGRES_URL = os.environ.get("TEST_DATABASE_URL", "")


@pytest.mark.skipif(
    not POSTGRES_URL.startswith("postgresql"),
    reason="Row-Level Security exists only on PostgreSQL; CI runs this with TEST_DATABASE_URL.",
)
def test_migrations_lock_every_table_against_supabase_data_api() -> None:
    """Supabase's Data API can read and write any public table without RLS.

    After migrating, every table must have RLS on, and a role that is not the owner
    (standing in for Supabase's anon role) must see no rows, while the owner, which
    is how the backend connects, still sees them.
    """
    config = _alembic_config(POSTGRES_URL)
    engine = build_engine(POSTGRES_URL)
    command.upgrade(config, "head")
    try:
        with engine.begin() as connection:
            unlocked = connection.execute(
                text(
                    "SELECT c.relname FROM pg_class AS c "
                    "JOIN pg_namespace AS n ON n.oid = c.relnamespace "
                    "WHERE n.nspname = current_schema() AND c.relkind IN ('r', 'p') "
                    "AND NOT c.relrowsecurity"
                )
            ).all()
            assert unlocked == []

            connection.execute(
                text(
                    "INSERT INTO users (username, email, password_hash, created_at) "
                    "VALUES ('sarah', 'sarah@example.com', 'x', now())"
                )
            )
            connection.execute(text("CREATE ROLE rls_outsider NOLOGIN"))
            connection.execute(text("GRANT SELECT ON users TO rls_outsider"))
            connection.execute(text("SET LOCAL ROLE rls_outsider"))
            outsider_sees = connection.execute(text("SELECT count(*) FROM users")).scalar_one()
            connection.execute(text("RESET ROLE"))
            owner_sees = connection.execute(text("SELECT count(*) FROM users")).scalar_one()
            connection.execute(text("DELETE FROM users"))
            connection.execute(text("REVOKE ALL ON users FROM rls_outsider"))
            connection.execute(text("DROP ROLE rls_outsider"))

        assert outsider_sees == 0
        assert owner_sees == 1
    finally:
        command.downgrade(config, "base")
        with engine.begin() as connection:
            connection.execute(text("DROP TABLE IF EXISTS alembic_version"))
        engine.dispose()

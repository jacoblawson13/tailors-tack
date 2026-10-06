import pytest
from pwdlib import PasswordHash
from pwdlib.hashers.argon2 import Argon2Hasher
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.errors import (
    AuthenticationError,
    EmailTakenError,
    InvalidCredentialsError,
    UsernameTakenError,
)
from app.core.security import PasswordHasher, hash_session_token
from app.models.user import User
from app.models.user_session import UserSession
from app.services.auth_service import AuthService, SignedIn
from tests.conftest import VALID_PASSWORD


def _sign_up(
    service: AuthService, username: str = "Sarah_Sews", email: str = "Sarah@Example.com"
) -> SignedIn:
    return service.sign_up(username=username, email=email, password=VALID_PASSWORD)


# --- Sign-up -------------------------------------------------------------------


def test_sign_up_creates_user_and_signs_them_in(auth_service: AuthService) -> None:
    signed_in = _sign_up(auth_service)

    assert signed_in.user.username == "Sarah_Sews"  # display case kept
    assert signed_in.user.email == "sarah@example.com"  # email normalized
    assert auth_service.current_session(signed_in.token).user.id == signed_in.user.id


def test_sign_up_stores_only_a_password_hash(
    auth_service: AuthService, db_session: Session
) -> None:
    _sign_up(auth_service)

    stored = db_session.scalars(select(User)).one()

    assert VALID_PASSWORD not in stored.password_hash
    assert stored.password_hash.startswith("$argon2id$")


def test_sign_up_refuses_username_taken_in_any_case(auth_service: AuthService) -> None:
    _sign_up(auth_service, username="Sarah_Sews", email="one@example.com")

    with pytest.raises(UsernameTakenError) as refused:
        _sign_up(auth_service, username="sarah_sews", email="two@example.com")

    assert refused.value.code == "username_taken"


def test_sign_up_refuses_email_taken_in_any_case(auth_service: AuthService) -> None:
    _sign_up(auth_service, username="first", email="sarah@example.com")

    with pytest.raises(EmailTakenError) as refused:
        _sign_up(auth_service, username="second", email="SARAH@example.com")

    assert refused.value.code == "email_taken"


# --- Sign-in -------------------------------------------------------------------


@pytest.mark.parametrize(
    "identifier", ["Sarah_Sews", "sarah_sews", "sarah@example.com", "SARAH@EXAMPLE.COM"]
)
def test_sign_in_accepts_username_or_email_in_any_case(
    auth_service: AuthService, identifier: str
) -> None:
    user = _sign_up(auth_service).user

    signed_in = auth_service.sign_in(identifier=identifier, password=VALID_PASSWORD)

    assert signed_in.user.id == user.id
    assert auth_service.current_session(signed_in.token).user.id == user.id


def test_sign_in_refuses_wrong_password(auth_service: AuthService) -> None:
    _sign_up(auth_service)

    with pytest.raises(InvalidCredentialsError) as refused:
        auth_service.sign_in(identifier="Sarah_Sews", password="wrong2!pass")

    assert refused.value.code == "invalid_credentials"


def test_sign_in_refuses_unknown_account_with_the_same_error(auth_service: AuthService) -> None:
    with pytest.raises(InvalidCredentialsError) as refused:
        auth_service.sign_in(identifier="nobody", password=VALID_PASSWORD)

    assert refused.value.code == "invalid_credentials"


def test_sign_in_upgrades_hash_made_with_old_settings(
    db_session: Session, hasher: PasswordHasher
) -> None:
    old_hasher = PasswordHash((Argon2Hasher(time_cost=1, memory_cost=512, parallelism=1),))
    original = _sign_up(AuthService(db_session, old_hasher)).user.password_hash

    AuthService(db_session, hasher).sign_in(identifier="Sarah_Sews", password=VALID_PASSWORD)

    upgraded = db_session.scalars(select(User)).one().password_hash
    assert upgraded != original
    assert hasher.verify_and_update(VALID_PASSWORD, upgraded)[0] is True


def test_each_sign_in_is_a_separate_session(auth_service: AuthService) -> None:
    """She can be signed in on the iPad and a laptop at once."""
    _sign_up(auth_service)

    ipad = auth_service.sign_in(identifier="Sarah_Sews", password=VALID_PASSWORD)
    laptop = auth_service.sign_in(identifier="Sarah_Sews", password=VALID_PASSWORD)

    assert ipad.token != laptop.token


# --- Sessions ------------------------------------------------------------------


def test_session_token_is_stored_only_as_a_hash(
    auth_service: AuthService, db_session: Session
) -> None:
    token = _sign_up(auth_service).token

    stored = db_session.scalars(select(UserSession)).one()

    assert stored.token_hash == hash_session_token(token)
    assert stored.token_hash != token


@pytest.mark.parametrize("token", [None, "", "not-a-real-token"])
def test_current_session_refuses_missing_or_unknown_token(
    auth_service: AuthService, token: str | None
) -> None:
    with pytest.raises(AuthenticationError) as refused:
        auth_service.current_session(token)

    assert refused.value.code == "not_authenticated"


# --- Sign-out ------------------------------------------------------------------


def test_sign_out_ends_session_and_keeps_the_row(
    auth_service: AuthService, db_session: Session
) -> None:
    token = _sign_up(auth_service).token

    auth_service.sign_out(token)

    with pytest.raises(AuthenticationError):
        auth_service.current_session(token)
    stored = db_session.scalars(select(UserSession)).one()
    assert stored.revoked_at is not None


def test_sign_out_leaves_other_devices_signed_in(auth_service: AuthService) -> None:
    ipad = _sign_up(auth_service).token
    laptop = auth_service.sign_in(identifier="Sarah_Sews", password=VALID_PASSWORD).token

    auth_service.sign_out(ipad)

    assert auth_service.current_session(laptop).user.username == "Sarah_Sews"


@pytest.mark.parametrize("token", [None, "not-a-real-token"])
def test_sign_out_without_a_live_session_is_not_an_error(
    auth_service: AuthService, token: str | None
) -> None:
    auth_service.sign_out(token)  # must not raise

    with pytest.raises(AuthenticationError):
        auth_service.current_session(token)


def test_signing_out_twice_is_not_an_error(auth_service: AuthService, db_session: Session) -> None:
    token = _sign_up(auth_service).token
    auth_service.sign_out(token)
    first_revoked_at = db_session.scalars(select(UserSession)).one().revoked_at

    auth_service.sign_out(token)

    assert db_session.scalars(select(UserSession)).one().revoked_at == first_revoked_at

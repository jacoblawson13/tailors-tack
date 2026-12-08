"""Domain error types.

Services raise these. They know nothing about HTTP. The API layer maps
each subclass to a status code and the standard error envelope.
"""


class DomainError(Exception):
    """Base class. `code` is the machine-readable snake_case value clients see."""

    code: str = "domain_error"

    def __init__(self, detail: str) -> None:
        super().__init__(detail)
        self.detail = detail


class NotFoundError(DomainError):
    """The resource does not exist, or the current user may not see it. Maps to 404."""

    code = "not_found"


class BusinessRuleError(DomainError):
    """A business rule refused the request. Maps to 409."""

    code = "business_rule_violation"


class AuthenticationError(DomainError):
    """The caller is not signed in, or their session is no longer valid. Maps to 401."""

    code = "not_authenticated"


class InvalidContentError(DomainError):
    """The request was well-formed but its content is unusable (e.g. not a PDF). Maps to 422."""

    code = "invalid_content"


class TooLargeError(DomainError):
    """The request body exceeds a size limit. Maps to 413."""

    code = "too_large"


# --- Accounts ---------------------------------------------------------------


class UsernameTakenError(BusinessRuleError):
    code = "username_taken"


class EmailTakenError(BusinessRuleError):
    code = "email_taken"


class InvalidCredentialsError(AuthenticationError):
    code = "invalid_credentials"


# --- Patterns ---------------------------------------------------------------


class DuplicatePatternTitleError(BusinessRuleError):
    code = "duplicate_title"


class NotAPdfError(InvalidContentError):
    code = "not_a_pdf"


class FileTooLargeError(TooLargeError):
    code = "file_too_large"


class PdfNotAloneError(InvalidContentError):
    """Only photos combine into one PDF; a PDF is added on its own."""

    code = "pdf_not_alone"


class UnreadableImageError(InvalidContentError):
    """The file says it is a photo, but the picture is damaged or cut off."""

    code = "unreadable_image"


class ImageTooLargeError(TooLargeError):
    """A photo has more pixels than the server can safely decode."""

    code = "image_too_large"


class PatternNotFoundError(NotFoundError):
    code = "pattern_not_found"


class DrawingsNotPrintableError(InvalidContentError):
    """Her drawings could not be added to the file's print copy: it is locked or damaged.

    Same status as the splitter's unreadable-PDF error, for consistency.
    """

    code = "drawings_not_printable"


class PatternNotDeletedError(BusinessRuleError):
    """Restore or delete forever was asked for a pattern that is still in her library."""

    code = "pattern_not_deleted"


# --- Pattern folders (Sprint 5 feature 1) -----------------------------------


class PatternGroupNotFoundError(NotFoundError):
    code = "pattern_group_not_found"


class DuplicateGroupNameError(BusinessRuleError):
    """She already has a pattern folder with this name (exact match, like titles)."""

    code = "duplicate_group_name"


class PatternNotInGroupError(NotFoundError):
    code = "pattern_not_in_group"


class GroupAlreadyInProjectError(BusinessRuleError):
    """Every file in the pattern folder is already in the project."""

    code = "group_already_in_project"


class GroupNotInProjectError(NotFoundError):
    code = "group_not_in_project"


class GroupChoiceConflictError(InvalidContentError):
    """An upload named both an existing pattern folder and a new one."""

    code = "group_choice_conflict"


# --- Offline downloads (Sprint 4 items 7 and 8) ------------------------------


class AlreadyAvailableOfflineError(BusinessRuleError):
    """ "Make available offline" was asked for a PDF or project that already is."""

    code = "already_available_offline"


class NotAvailableOfflineError(BusinessRuleError):
    """ "Remove download" was asked for a PDF or project that is not available offline."""

    code = "not_available_offline"


# --- Clips ------------------------------------------------------------------


class ClipNotFoundError(NotFoundError):
    code = "clip_not_found"


# --- Notes ------------------------------------------------------------------


class NoteNotFoundError(NotFoundError):
    code = "note_not_found"


class NoteProjectRequiredError(BusinessRuleError):
    code = "note_project_required"


# --- Projects ---------------------------------------------------------------


class ProjectNotFoundError(NotFoundError):
    code = "project_not_found"


class PatternNotInProjectError(NotFoundError):
    code = "pattern_not_in_project"


class PatternAlreadyInProjectError(BusinessRuleError):
    """A pattern is filed under a project once. Its size there can differ by project."""

    code = "pattern_already_in_project"


class ProjectNotDeletedError(BusinessRuleError):
    """Restore was asked for a project that is not in Recently Deleted."""

    code = "project_not_deleted"


# --- Project checklist ------------------------------------------------------


class ChecklistStepNotFoundError(NotFoundError):
    code = "step_not_found"


class StepAlreadyDoneError(BusinessRuleError):
    """Tick was asked for a step that is already ticked."""

    code = "step_already_done"


class StepNotDoneError(BusinessRuleError):
    """Untick was asked for a step that is not ticked."""

    code = "step_not_done"


# --- Strokes (drawing on the PDF) -------------------------------------------


class StrokeNotFoundError(NotFoundError):
    code = "stroke_not_found"


class StrokeNotErasedError(BusinessRuleError):
    """Restore was asked for a line that was never erased."""

    code = "stroke_not_erased"


# --- Whiteboards --------------------------------------------------------------


class WhiteboardNotFoundError(NotFoundError):
    code = "whiteboard_not_found"


# --- Finished projects (Sprint 5 feature 2) -----------------------------------


class ProjectAlreadyCompleteError(BusinessRuleError):
    """Mark complete was asked for a project that is already complete."""

    code = "project_already_complete"


class ProjectNotCompleteError(BusinessRuleError):
    """Mark in progress, or a new completion date, was asked for a project that is
    still in progress."""

    code = "project_not_complete"


class ProjectPhotoNotFoundError(NotFoundError):
    code = "project_photo_not_found"


class TooManyProjectPhotosError(BusinessRuleError):
    """A project holds at most MAX_PHOTOS_PER_PROJECT photos of the finished make."""

    code = "too_many_project_photos"


class NotAPhotoError(InvalidContentError):
    """A finished-make photo must be a JPG, PNG or HEIC."""

    code = "not_a_photo"

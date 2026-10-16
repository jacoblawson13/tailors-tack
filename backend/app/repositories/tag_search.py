"""Search JSON array elements, not their serialized JSON punctuation.

Both supported databases expose JSON array values as a table. Keeping this in
repositories preserves literal %, underscore, quotes and Unicode in user tags.
"""

from sqlalchemy import ColumnElement, String, cast, func, select
from sqlalchemy.orm import InstrumentedAttribute, Session


def tag_matches(
    db: Session, column: InstrumentedAttribute[list[str]], value: str, *, exact: bool = False
) -> ColumnElement[bool]:
    values = (
        func.json_array_elements_text(column).table_valued("value").render_derived()
        if db.get_bind().dialect.name == "postgresql"
        else func.json_each(column).table_valued("value")
    )
    text_value = func.lower(cast(values.c.value, String))
    match = (
        text_value == value.lower()
        if exact
        else text_value.contains(value.lower(), autoescape=True)
    )
    return select(1).select_from(values).where(match).exists()

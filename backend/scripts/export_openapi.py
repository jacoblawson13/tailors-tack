"""Write the API's OpenAPI schema to a file without starting a server.

The frontend generates its TypeScript types from this file:
    uv run python -m scripts.export_openapi ../frontend/src/api/openapi.json
CI reruns it and fails if the committed file is out of date.
"""

import json
import sys
from pathlib import Path

from app.main import create_app


def main() -> None:
    if len(sys.argv) != 2:
        sys.exit("usage: export_openapi.py OUTPUT_PATH")
    output = Path(sys.argv[1])
    schema = create_app().openapi()
    output.write_text(json.dumps(schema, indent=2, sort_keys=True) + "\n")


if __name__ == "__main__":
    main()

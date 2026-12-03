"""Write a Postman collection for every API route, grouped by tag.

    python -m scripts.export_postman      (run from the backend folder)
"""
import json
from pathlib import Path

from app.main import app

OUT = Path(__file__).resolve().parents[2] / "docs" / "sparkwatch.postman_collection.json"  # <project>/docs


def main() -> None:
    """Read the API description FastAPI builds from the routes and save it as a Postman collection file."""
    spec = app.openapi()  # the same OpenAPI data that powers the /docs page
    folders: dict[str, list] = {}
    for path, methods in spec["paths"].items():
        for method, op in methods.items():
            tag = (op.get("tags") or ["other"])[0]  # the router's tag becomes the Postman folder
            item = {
                "name": op.get("summary") or f"{method.upper()} {path}",
                "request": {
                    "method": method.upper(),
                    "header": [{"key": "Authorization", "value": "Bearer {{token}}"}],
                    # Postman writes variables as {{name}}, so {meter_id} in a path becomes {{meter_id}}
                    "url": {"raw": "{{base}}" + path.replace("{", "{{").replace("}", "}}"),
                            "host": ["{{base}}"], "path": [p for p in path.split("/") if p]},
                    "description": op.get("description", ""),
                },
            }
            # Login needs no token; it sends the demo admin login and saves the returned token for the rest
            if path == "/api/auth/login":
                item["request"]["header"] = []
                item["request"]["body"] = {"mode": "raw", "options": {"raw": {"language": "json"}},
                                           "raw": json.dumps({"email": "admin@sparkwatch.dev", "password": "admin123"})}
                item["event"] = [{"listen": "test", "script": {"exec": [
                    "pm.collectionVariables.set('token', pm.response.json().token);"]}}]
            folders.setdefault(tag, []).append(item)

    collection = {
        "info": {"name": "Spark Watch API",
                 "description": "Run 'Login' first; it stores the token for every other request.",
                 "schema": "https://schema.getpostman.com/json/collection/v2.1.0/collection.json"},
        "variable": [{"key": "base", "value": "http://localhost:8000"}, {"key": "token", "value": ""}],
        "item": [{"name": tag.title(), "item": items} for tag, items in folders.items()],
    }
    OUT.parent.mkdir(exist_ok=True)
    OUT.write_text(json.dumps(collection, indent=2))
    print(f"Wrote {sum(len(v) for v in folders.values())} requests to {OUT}")


if __name__ == "__main__":
    main()

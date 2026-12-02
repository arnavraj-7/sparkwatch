import os
import sys
import tempfile
from pathlib import Path

import pytest

# Use a throwaway SQLite database for the whole test run.
_tmp = tempfile.mkdtemp(prefix="sparkwatch-test-")
os.environ["DATABASE_URL"] = f"sqlite:///{Path(_tmp) / 'test.db'}"
os.environ["FRONTEND_DIST"] = str(Path(_tmp) / "no-frontend")
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402
from app.seed import run as seed  # noqa: E402


@pytest.fixture(scope="session")
def client():
    seed(reset=True, quiet=True)
    with TestClient(app) as c:
        yield c


def login(client, email, password):
    r = client.post("/api/auth/login", json={"email": email, "password": password})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['token']}"}


@pytest.fixture(scope="session")
def admin(client):
    return login(client, "admin@sparkwatch.dev", "admin123")


@pytest.fixture(scope="session")
def manager(client):
    return login(client, "manager@sparkwatch.dev", "manager123")


@pytest.fixture(scope="session")
def resident(client):
    return login(client, "resident@sparkwatch.dev", "resident123")

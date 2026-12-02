"""Runtime settings, read from environment variables with sensible local defaults."""
import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent  # the backend folder

# SQLite for local development; docker-compose sets a PostgreSQL URL.
DATABASE_URL = os.getenv("DATABASE_URL", f"sqlite:///{BASE_DIR / 'sparkwatch.db'}")

# Secret key that signs login tokens. Anyone who knows it can forge a token, so set a long random one in production.
JWT_SECRET = os.getenv("JWT_SECRET", "dev-only-secret-change-me-in-production-0123456789")
JWT_ALGORITHM = "HS256"  # HMAC with SHA-256: the same secret signs and checks the token
JWT_EXPIRE_HOURS = int(os.getenv("JWT_EXPIRE_HOURS", "12"))  # a token stops working this many hours after login

# Built React app, served by FastAPI in production (see Dockerfile).
FRONTEND_DIST = Path(os.getenv("FRONTEND_DIST", BASE_DIR.parent / "frontend" / "dist"))

# Web addresses allowed to call the API from a browser (comma separated). 5173 is the Vite dev server.
CORS_ORIGINS = [o for o in os.getenv("CORS_ORIGINS", "http://localhost:5173").split(",") if o]

# Analysis tuning. Readings are hourly consumption (kWh or litres).
NIGHT_HOURS = range(0, 5)          # 00:00 to 04:59 local time
SPIKE_LOOKBACK_DAYS = 7            # same-hour readings used as the spike baseline
SPIKE_Z = 4.0                      # z-score above which a reading is a spike
SPIKE_MIN_RATIO = 2.5              # ...and at least this many times the usual value for the hour
NIGHT_RATIO = 2.5                  # night reading vs the meter's normal night level
NIGHT_LOOKBACK_DAYS = 7
LEAK_HOURS = 4                     # consecutive night hours of flow that indicate a leak
LEAK_MIN_FLOW = 12.0               # litres/hour that never stops = probable leak
ALERT_COOLDOWN_HOURS = 6           # do not repeat the same alert for a meter within this window

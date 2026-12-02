# Spark Watch

**Campus energy and water monitoring.** DEV OR DIE · Web Development Track · Problem Statement 05

> You can't save what you can't see.

Hostels and departments pay electricity and water bills every month, but nobody can see where the
consumption comes from. A wing that leaves lights on all night, or a pipe that leaks for weeks, only
shows up when the bill arrives. Spark Watch turns meter readings into live charts and alerts that
point to the exact wing and meter.

## Status at mid-evaluation

### Working now

| Feature | Where |
|---|---|
| **Role-based login**: residents see their unit, facility managers their building, admins the whole campus (JWT) | Login, every page |
| **Community setup**: buildings → floors → units → electricity and water meters, with search | Buildings & meters |
| **Reading entry & import**: manual form, CSV upload with a dry-run check and row-level errors | Readings |
| **Live meter simulator**: realistic hostel load profiles streamed over the same API a real meter would use | `backend/simulator` |
| **Usage views**: hourly, daily, weekly and monthly charts for any building, floor or unit, plus an hour × day heatmap and a 30-day forecast | Usage, Dashboard |
| **Alerts**: hourly and daily limits per meter, plus **spike**, **night-time use** and **leak** detection; acknowledge and resolve | Alerts |
| **Alert evidence and cost**: each alert shows the meter's readings against its usual level and the money it wastes | Alerts |
| **Live dashboard**: WebSocket stream of readings and alerts, with demo controls to start a leak or leave lights on | Live |
| **Bill and carbon logic**: slab-wise bill calculation and CO₂ footprint rating (backend, tested) | `services/billing.py`, `services/carbon.py` |

### Coming for the final evaluation

- Saving targets with on-track / at-risk status and a monthly report (CSV)
- Bill estimator with a what-if slider, carbon score card and eco-challenge leaderboard
- Energy Coach: savings tips with an estimated ₹/month for each
- Resident issue reports confirmed against meter data
- Campus status map, meter health and user management screens
- Docker Compose setup with PostgreSQL, and a Postman collection

## Architecture

```mermaid
flowchart LR
    subgraph Sources
      F[Manual form]
      C[CSV upload]
      S[Meter simulator]
    end
    F & C & S -->|REST| API
    subgraph API[FastAPI backend]
      V[Validate] --> ST[Store] --> AN[Analyse<br/>4 detectors] --> AL[Alerts + cost]
    end
    ST <--> DB[(SQLite / PostgreSQL)]
    AL --> WS((WebSocket))
    WS --> UI[React dashboard]
    API -->|REST| UI
```

Every reading follows **one pipeline** whether it was typed in, imported or simulated: validate → store →
analyse → alert → push to live dashboards.

| Layer | Tech |
|---|---|
| Frontend | React 19, Vite, Tailwind CSS 4, Recharts, React Router |
| Backend | Python, FastAPI, SQLAlchemy 2, Pydantic, JWT (PyJWT), WebSockets, NumPy |
| Database | SQLite (development), PostgreSQL (planned for deployment) |

## Run it

Needs Python 3.11+ and Node 20+.

```bash
# backend
python -m venv .venv
.venv\Scripts\activate            # macOS/Linux: source .venv/bin/activate
pip install -r backend/requirements.txt
cd backend
python -m app.seed                # 3 hostels, 36 meters, 60 days of hourly readings
uvicorn app.main:app --reload     # http://localhost:8000

# frontend (new terminal)
cd frontend
npm install
npm run dev                       # http://localhost:5173

# live meter simulator (new terminal, from backend/)
python -m simulator.run --interval 3
```

### Demo accounts

| Role | Email | Password |
|---|---|---|
| Admin | admin@sparkwatch.dev | admin123 |
| Facility manager (Aravali Hostel) | manager@sparkwatch.dev | manager123 |
| Resident (Aravali, Floor 1, East wing) | resident@sparkwatch.dev | resident123 |

The login page also has one-click demo buttons.

## Tests

```bash
cd backend
python -m pytest
```

Covers each anomaly detector on hand-made histories, role and scope checks, CSV import errors, the alert
workflow, bill slabs, carbon ratings and the WebSocket stream. API docs: http://localhost:8000/docs.

## Notes and assumptions

- Readings are **consumption per hour** (kWh or litres), not cumulative meter registers.
- The tariff is an **example**; the CO₂ factor (0.71 kg/kWh) approximates the CEA grid average.
- Demo data is generated, not real campus data.

## Team

Built for DEV OR DIE, Culrav–Avishkar, MNNIT Allahabad, by Arnav, Gurman, Madhav and Nikhil.

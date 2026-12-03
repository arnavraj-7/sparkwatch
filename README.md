# Spark Watch

**Campus energy and water monitoring.** DEV OR DIE · Web Development Track · Problem Statement 05

> You can't save what you can't see.

Hostels and departments pay electricity and water bills every month, but nobody can see where the
consumption comes from. A wing that leaves lights on all night, or a pipe that leaks for weeks, only
shows up when the bill arrives. Spark Watch turns meter readings into live charts, alerts with a
rupee cost attached, and saving targets that everyone can follow.

![Dashboard](docs/screenshots/dashboard.png)

## What it does

### Core (every item in the problem statement)

| Feature | Where |
|---|---|
| **Role-based login**: residents see their unit, facility managers their building, admins the whole campus (JWT) | Login, every page |
| **Community setup**: buildings → floors → units → electricity and water meters, with search | Buildings & meters |
| **Reading entry & import**: manual form, CSV upload with a dry-run check and row-level errors, and a live meter simulator | Readings |
| **Usage views**: hourly, daily, weekly and monthly charts for any building, floor or unit | Usage, Dashboard |
| **Threshold alerts**: hourly and daily limits per meter; alerts can be acknowledged and resolved | Alerts |
| **Targets & reports**: saving goals with on-track / at-risk status and projected saving, monthly report with CSV download | Targets & reports |

### Advanced (all five optional extras from the problem statement)

| Feature | How it works |
|---|---|
| **Smart anomaly detection** | Four detectors run on every reading: limit breach, **spike** (compared with the same hour on previous days, so normal morning and evening peaks don't count), **night-time use** (vs the meter's normal night level) and **leak** (water that never stops flowing for 4+ night hours) |
| **Tariff & bill estimator** | Slab-wise billing per connection on the official UPPCL FY 2026-27 domestic tariff (shown locked), and a what-if slider that shows the saving for a month and a year |
| **Eco-challenges** | Wings, floors and hostels ranked by the cut in usage **per person**, so big wings aren't penalised |
| **Carbon footprint score** | kWh → CO₂ with the CEA grid factor and an A–E rating per person per day |
| **Live dashboard & forecast** | WebSocket stream from the simulator, and a 30-day forecast (linear trend + day-of-week pattern) |

### Beyond the brief

| Feature | Why it matters |
|---|---|
| **Every alert has a price** | "This leak wastes ~1,080 L a day, about ₹700 a month." Money gets problems fixed faster than kWh does |
| **Energy Coach** | Tips generated from the data, each with an estimated monthly saving: standby (always-on) load, night share, comparison with similar wings, weekly trend, weekend use, water that never stops |
| **Alert evidence** | Opening an alert shows the meter's readings next to what is usual for each hour, with the trigger point marked. Managers can see *why* it fired |
| **Issue reports confirmed by meters** | A resident reports "tap running in the washroom"; Spark Watch checks the water meter and marks the report *confirmed by meter data* when it agrees. Resolving the issue closes the matching alert |
| **Campus status map** | Every wing as a red / amber / green tile, updating live |
| **Usage heatmap** | Hour × day grid; night-time waste shows up as bright bands at the top |
| **Meter health** | Flags meters that stopped reporting or have gaps, so a broken meter isn't mistaken for zero usage |
| **Live notifications** | In-app toasts, a sound and browser notifications for high and critical alerts |
| **SMS and email alerts** | A new high or critical alert texts the hostel's warden and the admins. Each person picks their channels and how serious an alert must be. Every message is kept in an outbox |
| **Service contacts** | A directory of plumbers, electricians and caretakers per hostel. From any alert, send the right person an SMS with what, where and the cost in one click; the alert is marked acknowledged |
| **Six languages** | English, हिन्दी, বাংলা, मराठी, தமிழ், తెలుగు, picked from the sidebar or the sign-in page. Alert messages and Energy Coach tips written by the server are translated too, with their numbers kept. Each language loads only when chosen |
| **SMS in your language** | The language you pick is saved on your account, so SMS and email alerts reach you in it. Wardens can also message plumbers and electricians in the language they read |
| **Light and dark mode** | Light, dark, or follow the device. Every colour is a theme token, so charts, maps and badges switch with the page |
| **Accessible interface** | High-contrast / large-text mode in both themes, keyboard-friendly dialogs, labelled controls |
| **Demo controls** | Admins can tell the running simulator to leave lights on, start a leak or cause a spike, then watch the alert arrive |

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
    ST <--> DB[(PostgreSQL / SQLite)]
    AL --> WS((WebSocket))
    WS --> UI[React dashboard]
    API -->|REST| UI
```

Every reading follows **one pipeline** whether it was typed in, imported or simulated: validate → store →
analyse → alert → push to live dashboards. The simulator is a separate process that posts to the same API,
so the demo exercises exactly the code a real smart meter would.

| Layer | Tech |
|---|---|
| Frontend | React 19, Vite, Tailwind CSS 4, Recharts, React Router |
| Backend | Python, FastAPI, SQLAlchemy 2, Pydantic, JWT (PyJWT), WebSockets, NumPy |
| Database | PostgreSQL (Docker) or SQLite (local development) |
| Tooling | Docker Compose, pytest, Postman collection in `docs/` |

## Run it

### Option A: Docker (one command)

```bash
docker compose --profile live up --build
```

Open http://localhost:8000. This starts PostgreSQL, the app (seeded with 60 days of demo data) and the live simulator.

### Option B: Local development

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

# live meter simulator: press Start simulator on the Live page (admin),
# or run it from a terminal (from backend/)
python -m simulator.run --interval 3
```

### Demo accounts

| Role | Email | Password |
|---|---|---|
| Admin | admin@sparkwatch.dev | admin123 |
| Facility manager (Aravali Hostel) | manager@sparkwatch.dev | manager123 |
| Resident (Aravali, Floor 1, East wing) | resident@sparkwatch.dev | resident123 |

The login page also has one-click demo buttons.

## Demo script (5 minutes)

1. **Admin → Dashboard.** Today vs yesterday, open alerts, the Energy Coach's savings and the carbon rating.
2. **Campus map.** Red tiles are wings with a serious alert. Click one.
3. **Live.** With the simulator running, use *Demo controls* → *Water leak* on any water meter. After four simulated night hours a **critical leak alert** pops up with its monthly cost.
4. **Alerts → open it.** The evidence chart shows the flow never dropping to its normal night level.
5. **Log in as the resident → Report an issue** → "Water leak / running tap". It comes back *confirmed by meter data*.
6. **Manager → Issues → Resolved.** The linked alert closes too.
7. **Bill estimator.** Drag the slider: what a 15% cut saves in a year.
8. **Eco-challenge.** Which wing is winning this week.

## Tests

```bash
cd backend
python -m pytest
```

There are 37 backend tests: each anomaly detector on hand-made histories (including "a normal week raises no
alerts"), role and scope checks, CSV import errors, the alert workflow, issue verification, targets,
bill slabs, carbon ratings, SMS in the user's language and the WebSocket stream.

`cd frontend && npm run i18n:check` lists any text a language is missing.

## API

Interactive docs at http://localhost:8000/docs. A Postman collection is in
[`docs/sparkwatch.postman_collection.json`](docs/sparkwatch.postman_collection.json); run *Login* first.

## Project layout

```
backend/
  app/
    main.py            FastAPI app, WebSocket, serves the built frontend
    models.py          Building → Floor → Unit → Meter → Reading, Alert, Target, Issue
    services/          analysis (detectors), ingest pipeline, usage, forecast, coach, billing, carbon
    routers/           one file per API area
    seed.py            demo campus
  simulator/           realistic hostel load profiles + live simulator
  tests/
frontend/src/
  pages/               one file per screen
  components/          shared UI, charts, layout
  lib/                 API client, auth, live WebSocket, i18n (t, tr), theme
  locales/             hi, bn, mr, ta, te: one file per language, keyed by the English text
```

## Notes and assumptions

- Readings are **consumption per hour** (kWh or litres), not cumulative meter registers.
- The tariff is the official UPPCL rate for FY 2026-27 (UPERC order of 2 July 2026, LMV-1 domestic urban). It is locked in the app; when UPERC issues a new order, update `services/billing.py`.
- SMS and email run in **demo mode** unless a provider is configured: messages are recorded in the outbox but not sent. Set `SMS_PROVIDER=twilio` or `fast2sms` (with its API key) and `SMTP_HOST` to send for real; see `.env.example`. The seeded phone numbers (90000 xxxxx) are samples.
- The CO₂ factor (0.71 kg/kWh) approximates the CEA grid average. The A–E bands are our own hostel benchmark.
- Demo data is generated, not real campus data.
- Translations were written for this project and checked for consistency, not by professional translators. Adding a language is one file in `frontend/src/locales/` plus one line in `lib/i18n.jsx` and `services/messages.py`.
- After pulling this version, reseed once (`python -m app.seed --reset`): users gained a `language` column.

## Team

Built for DEV OR DIE, Culrav–Avishkar, MNNIT Allahabad, by Arnav, Gurman, Madhav and Nikhil.

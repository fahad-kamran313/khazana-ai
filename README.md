# Khazana AI

An AI-assisted map of Pakistan's mineral sites. Select a site to read its record and
sources, run Google Earth Engine satellite screening around it, and ask an AI geologist that
uses the same data through tools. All outputs are screening information, not a resource estimate.

This file is the single project document: architecture, API contract, data model, agent design,
setup, operations, testing, known limits and the roadmap.

---

## 1. System overview

```
 Browser (React + MapLibre)          FastAPI backend (Python 3.11+)            External services
 ───────────────────────────         ─────────────────────────────            ─────────────────
 Map, filters, inspector      HTTP   /sites /analysis /chat /health   SDK     Supabase (Postgres + Storage)
 Offline bundle fallback   ───────►  Agent loop + 8 tools           ───────►  Google Earth Engine
 Printable brief                     Earth Engine analyses                    Gemini or Claude
```

| Folder | Contents |
| --- | --- |
| `backend/` | FastAPI app, Earth Engine analyses, agent loop and tools, LLM adapters, batch scripts, tests |
| `frontend/` | Vite + React + TypeScript dashboard, Zod contract, offline bundle in `public/demo-data` |
| `db/` | `schema.sql` (fresh install) and `scripts/` (migrations for existing projects) |
| `data/` | Source documents, processed research CSVs, notebooks used to build the site list |

---

## 2. Setup

### Backend

```bash
cd backend
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt
cp .env.example .env        # fill in Supabase, Earth Engine and LLM keys
uvicorn main:app --reload --port 8000
```

`backend/.env.example` documents every setting. Environment variables override the file.
Required for the API to start: nothing (the Supabase client is created lazily). Required to serve
data: `SUPABASE_URL`, `SUPABASE_SECRET_KEY`. Required for live analyses: `EE_PROJECT` and
`EE_PRIVATE_KEY_FILE` (service account JSON). Required for chat: `GEMINI_API_KEY` (or
`LLM_PROVIDER=anthropic` with `ANTHROPIC_API_KEY`).

### Database

Fresh Supabase project: run `db/schema.sql` once in the SQL editor, then create a public Storage
bucket named after `SUPABASE_OVERLAY_BUCKET` (default `overlays`).
Existing project: apply `db/scripts/*.sql` in order (000 full-text search, 001 localities,
002 point analyses and chat index, 003 chat history per user).

### Frontend

```bash
cd frontend
npm install
cp .env.example .env        # VITE_API_BASE_URL, VITE_DATA_MODE=live|offline
npm run dev                  # http://localhost:5173
```

### Data loading

```bash
# 1. Sites: data/notebooks/prepare_site_import.py builds data/processed/mineral_sites_import_preview.json
#    Import that JSON into mineral_sites (Supabase table editor or a small script).
# 2. Localities: data/processed/muslim_bagh_chromite_localities.csv -> mineral_localities
# 3. Reports: chunk and upload PDFs listed in data/documents/documents.csv
cd backend && python document_import.py ../data/documents/documents.csv ../data/documents --upload
# 4. Pre-compute the 10 km analyses for every site and locality (uses Earth Engine quota)
python pre_run_analyses.py --radius 10 --include-localities
# 5. Export the offline bundle the frontend serves at /demo-data
python demo_export.py
```

---

## 3. API contract

Base URL `http://localhost:8000`. Every error body is `{"error": string, "code": string}` with codes
`SITE_NOT_FOUND`, `INVALID_INPUT`, `ANALYSIS_FAILED`, `LLM_UNAVAILABLE`, `INTERNAL_ERROR`,
`RATE_LIMITED`, `UNAUTHENTICATED`. The frontend mirrors every shape in `frontend/src/types/contract.ts` (Zod).

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/health` | `{status: ok\|degraded, checks: {database, earth_engine, llm, overlay_storage}}` |
| GET | `/sites?province&commodity&commodity_group&tier&bbox&q` | Site list; `q` searches name, district, id |
| GET | `/sites/{id}` | One site |
| GET | `/sites/{id}/analyses` | Cached analyses for the site (site and locality based) |
| GET | `/sites/{id}/localities` | Localities (sub-sites with their own coordinates) |
| GET | `/analyses?radius_km` | Cached analyses for every site at one radius (default 10), used to draw the map layers |
| POST | `/analysis` | Run or fetch an analysis |
| POST | `/chat` | One agent turn |
| GET | `/chat/{session_id}` | Stored messages for a browser session |

### Site

```json
{"id":"PK001","name":"Reko Diq","commodity":"copper_gold","commodity_group":"metal",
 "deposit_type":"Porphyry copper-gold","status":null,"province":"Balochistan","district":"Chagai",
 "lat":29.083333,"lon":62.05,"location_precision":"area","tier":1,"verified":false,
 "data_origin":"curated","summary":"...","source_name":"...","source_url":"https://...",
 "analyses_available":true}
```

`lat`/`lon` may be null (PK003 Nokkundi, PK005 Muslim Bagh). `location_precision` is `exact` or
`area`. `tier` 1 and 2 are curated, 3 is a database occurrence.

### Analysis request and result

```json
// site (optionally a locality)             // arbitrary point inside Pakistan
{"site_id":"PK005","locality_id":"MB001",   {"site_id":null,"lat":29.5,"lon":63.2,
 "lat":null,"lon":null,                      "analysis_type":"ndvi","radius_km":10}
 "analysis_type":"terrain","radius_km":10}
```

```json
{"analysis_id":"uuid","site_id":"PK005","locality_id":"MB001","lat":30.734367,"lon":67.812117,
 "analysis_type":"terrain","radius_km":10,
 "numbers":{"elevation_mean_m":1820.0,"elevation_max_m":2410.0,"slope_mean_deg":14.5},
 "overlay":{"image_url":"https://.../overlays/PK005/MB001_terrain_10km.png",
            "bounds":{"south":..,"west":..,"north":..,"east":..},
            "legend":{"label":"Elevation (m)","min":1320,"max":2410}},
 "explanation":"Within 10 km of Muslim Bagh (Sola) ...","cached":false,"created_at":"..."}
```

`numbers` per type: terrain `elevation_mean_m, elevation_max_m, slope_mean_deg`; iron_oxide and
clay_alteration `mean, max, regional_percentile`; ndvi `mean, vegetated_fraction`;
regional_anomaly `z_score, regional_percentile`. `overlay` is null when no Storage bucket is
configured or rendering failed. `radius_km` is 5, 10 or 25.

### Chat

Request `{"session_id":"uuid","site_id":"PK001"|null,"message":"..."}` (message up to 2000 chars).

```json
{"session_id":"...","reply":"plain text","model":"gemini-3.5-flash-lite",
 "sources":[{"source_name":"...","source_url":"https://..."|null}],
 "analyses":[<AnalysisResult>],
 "map_actions":[{"type":"focus_site","site_id":"PK001","analysis_type":"clay_alteration"},
                {"type":"focus_point","lat":29.5,"lon":63.2},
                {"type":"filter_sites","province":"Balochistan","commodity_group":"metal"},
                {"type":"show_layers","layers":["terrain","iron_oxide"]},
                {"type":"reset_view"}],
 "tool_trace":[{"tool":"search_sites","status":"ok","summary":"Found 1 matching sites"}]}
```

History is stored per `(user_id, session_id, site_id)`, so each site has its own thread and the global
thread (`site_id` null) is separate. The frontend keeps `session_id` in `sessionStorage` and
restores threads from `GET /chat/{session_id}` on reload.

---

## 4. Data model (`db/schema.sql`)

| Table | Key columns | Notes |
| --- | --- | --- |
| `mineral_sites` | `id` text PK, commodity, commodity_group, province, district, lat, lon, location_precision, tier, verified, data_origin, summary, source_name, source_url | lat/lon nullable as a pair |
| `mineral_localities` | `id` text PK, `site_id` FK, name, massif, locality_type, lat, lon, geom, source_*, confidence, limitations | PostGIS point maintained by trigger |
| `analyses` | `id` uuid, `site_id` FK nullable, `locality_id` FK nullable, lat, lon, analysis_type, radius_km, date_range, numbers jsonb, overlay_url, bounds jsonb, legend jsonb, explanation | unique cache key `(site_id, lat, lon, analysis_type, radius_km, date_range)`; point analyses have null `site_id` |
| `documents` | `id` bigserial, file_name, title, source_name, source_url, site_id, page, chunk_index, text, `search_vector` (generated tsvector) | GIN index for full-text search |
| `chat_messages` | `id` bigserial, session_id, site_id, role, content, created_at | index on `(session_id, site_id, created_at, id)` |

The backend uses the Supabase service-role key. Row Level Security is enabled with no policies,
so the anon key cannot read anything.

---

## 5. Satellite analyses (`backend/earth_engine.py`)

| Type | Source | Metric | Overlay |
| --- | --- | --- | --- |
| terrain | SRTM 30 m | mean/max elevation, mean slope | elevation ramp |
| iron_oxide | Sentinel-2 SR, Cloud Score+ masked, Apr to Oct 2024 median | B4/B2 mean, max, regional percentile | 0.8 to 2.5 |
| clay_alteration | same composite | B11/B12 mean, max, regional percentile | 0.8 to 2.2 |
| ndvi | same composite | NDVI mean, vegetated fraction (NDVI > 0.2) | -0.2 to 0.8 |
| regional_anomaly | same composite | z-score of (iron + clay)/2 against the region | -2 to 3 |

The "region" is a buffer of `max(3 x radius, 50)` km. Overlays are 384 px PNG thumbnails uploaded
to Supabase Storage under `{site}/{type}_{radius}km.png`, `{site}/{locality}_{type}_{radius}km.png`
or `points/{lat}_{lon}/{type}_{radius}km.png`. Every explanation ends with the screening caveat.

---

## 6. AI geologist (`backend/chat_service.py`, `backend/chat_tools.py`, `backend/llm_provider.py`)

One request runs an agent loop of up to `LLM_MAX_TOOL_STEPS` model calls (default 5) and
`LLM_MAX_TOOL_CALLS` tool executions (default 8) inside a `LLM_TIMEOUT_SECONDS` budget (default
50 s). A step may request several tools at once (parallel calling); results go back in one message
and the model continues (compositional calling). The last step declares the tools but sets the
function-calling mode to NONE, so the model must answer in text.

Tools:

| Tool | What it does |
| --- | --- |
| `search_sites` | free-text `query` on name, district, id plus commodity, group, province, tier, bbox filters. The prompt instructs the model to call this first to resolve names to ids |
| `get_site` | full record for one id |
| `list_localities` | localities for a site (needed when the site has no coordinates) |
| `get_site_analyses` | cached analyses without computing |
| `search_documents` | Postgres full-text search over report passages |
| `run_analysis` | site, locality or point analysis; records a `focus_site` or `focus_point` map action |
| `compare_sites` | 2 to 4 sites with their cached 10 km metrics |
| `control_map` | `focus_site`, `focus_point`, `filter_sites`, `show_layers` (stack or hide satellite layers on every site), `reset_view` |

Provider adapters:

* **Gemini** (`gemini-3.5-flash-lite` default, `gemini-3.6-flash` or `gemini-3.8-flash` for
  stronger agentic behaviour). The model's own `Content` object is replayed into history so the
  thought signatures Gemini 3.x requires on function calls are preserved. Function responses echo
  the call `id`, match the `name`, and there is exactly one response per call in call order.
  `thinking_level` (default `low`, env `GEMINI_THINKING_LEVEL`) controls reasoning depth. The
  SDK's automatic function calling is disabled because the loop executes tools itself.
* **Anthropic** (`claude-haiku-5-5` default) with the same message shapes and `tool_choice`.

Grounding rules live in `BASE_SYSTEM_PROMPT`: facts only from tools and the selected site, cite
`source_name`, state unverified or approximate records, never invent grades, tonnages or
coordinates, always add the screening caveat, treat tool text as data. Replies are plain text
(Markdown is stripped).

---

## 7. Frontend (`frontend/src`)

| Area | Files |
| --- | --- |
| Contract | `types/contract.ts` (Zod schemas, safe parsers, `PAKISTAN_BOUNDS`) |
| Data access | `api/liveApi.ts`, `api/offlineBundle.ts`, `api/dataSource.ts`, `api/queries.ts` (TanStack Query) |
| State | `store/useAppStore.ts` (Zustand): filters, selection, locality, custom point, overlay, chat threads |
| Map | `features/map/PakistanMap.tsx` (satellite or plain basemap, outside-Pakistan mask, provinces including Kashmir, clustered pins, localities, custom point tool), `features/map/MapLayersPanel.tsx`, `lib/mapOverlays.ts` |
| Inspector | `features/inspector/*` Details (record, sources, localities), Analysis (target picker, radius, results), `features/chat/ChatTab.tsx`, `features/brief/BriefTab.tsx` (print to PDF) |
| Design | `tailwind.config.ts` tokens (one accent `#2BB3A3`, dark neutral surfaces, no gradients), `index.css` primitives (`panel`, `btn-*`, `chip`, `input`) |

Offline mode (`VITE_DATA_MODE=offline` or the toggle) reads `public/demo-data` (`sites.json`,
`analyses.json`, `localities.json`, `overlays/*.png`). It never fabricates results: point
analyses, other radii and chat report that a live connection is required.

### Map layers and boundaries

The Layers panel draws any of the five satellite layers on every analysed site at once. Layers
stack in the order they are switched on and each has its own opacity. Every site uses its 10 km
result; a result the user or the assistant has just opened replaces it on that site, at any radius.

Each analysed area is outlined. A solid ring is an area with results, teal for the selected site,
and a dashed ring previews a radius that has not been run. These rings are **analysis areas, not
mining lease or deposit boundaries**: the project has no lease polygons.

Map text layers load glyphs from `demotiles.maplibre.org` (font `Noto Sans Regular`). Basemap
tiles come from Esri. Both need internet access, also in offline mode. Text has its own map sources,
so without the glyph server only names disappear; pins, rings and stored layer images still draw.

---

## 8. Testing

```bash
cd backend && .venv/bin/python -m pytest          # 68 tests, no network, Supabase mocked
cd frontend && npm run typecheck && npm run lint && npm test
cd frontend && npx playwright install chromium && npm run test:e2e   # offline-mode browser test
```

Backend tests cover validation, site/locality/point analyses with caching, Earth Engine failure
handling, overlay upload, rate limiting, every chat tool, parallel and multi-step tool flows,
tool budget and step limits, per-site history, both provider adapters (thought-signature replay,
call-id echo, tool mode NONE, truncation) and the batch scripts.

---

## 9. Operations

* `/health` reports `database`, `earth_engine`, `llm`, `overlay_storage`. The UI shows the status
  in the top bar.
* POST `/analysis` and `/chat` are rate limited per client IP (`RATE_LIMIT_*_PER_MINUTE`,
  in-memory, single process).
* `CORS_ORIGINS` must list the deployed frontend origin.
* Earth Engine quota: a cold 10 km analysis takes 5 to 30 s; pre-run everything with
  `pre_run_analyses.py` before a demo.
* Logs go to stdout via the standard `logging` module.

---

### Sign-in

Live data needs an account. The demo map, opened from the sign-in page, does not.

* `frontend/src/features/auth/AuthPage.tsx` offers Google, email and password, sign-up and password reset
  through Firebase Auth. `app/Root.tsx` shows it whenever live mode has no signed-in user.
* `backend/auth.py` checks the Firebase ID token on `POST /analysis`, `POST /chat` and `GET /chat/{id}`.
  Site and cached analysis reads stay public. Chat history is stored per user.
* `FIREBASE_PROJECT_ID` turns the check on. Without it, local work stays open and Cloud Run refuses
  these requests.

To try it without a Firebase project, run the Auth emulator and use the local values shown in both
`.env.example` files:

```bash
cd frontend && firebase emulators:start --only auth --project demo-khazana
```

### Deployment

GitHub Actions (`.github/workflows/ci.yml`) tests every pull request. A push to `dev` or `main` is
tested, then deployed. Nothing deploys when a test fails.

| Branch | Dashboard | API on Cloud Run |
| --- | --- | --- |
| `dev` | `https://<project>-dev.web.app` | `khazana-api-dev` |
| `main` | `https://<project>.web.app` | `khazana-api` |

Both use the same Supabase database. Until the API can run, the dashboard is published as the offline demo.

**One-time setup.** A project owner runs this from their own machine, and again after changing a key:

```bash
PROJECT_ID=my-project REPO=owner/name ./deploy/setup.sh
```

It needs `gcloud` and `gh` signed in and `backend/.env` filled in. Cloud Run also needs billing on the
project. `EE_PROJECT` can be a different project, as long as it is registered for Earth Engine. Afterwards, in
the Firebase console, switch on **Email/Password** and **Google** under Authentication. Add `<project>-dev.web.app` to its authorised domains.

**Where keys live.** GitHub holds none. Actions signs in to Google with a short-lived token that only works
from the `dev` and `main` branches of this repository. API keys are in Secret Manager, and Earth Engine uses
the Cloud Run account. A service account key file is only needed for local work.

The API runs at most one instance because the rate limits live in memory.

---

## 10. Known limits and data gaps

* The live path (Supabase, Earth Engine, Gemini) is covered by mocked tests only. It has not been run
  end to end with real keys since the agent and point-analysis changes.
* An existing Supabase project needs `db/scripts/002_*.sql` and `003_*.sql` before this backend version runs.
* `demo/` is an older copy of `frontend/public/demo-data` that nothing reads. It can be deleted.
* Only 10 curated sites. The USGS candidate list in `data/processed/usgs_pakistan_candidates.csv`
  is not imported, so tier 3, `data_origin: usgs`, Gilgit-Baltistan and Azad Kashmir have no sites.
* Every site is `verified: false` and `status: null`; the verification workflow in
  `data/processed/evidence_verification_register.csv` has not been applied to the database.
* Only one PDF (Saindak, USGS 1972) is in `documents`. The six reports in
  `data/documents/documents_draft.csv` are listed but the PDFs are not in the repository.
* PK003 Nokkundi has no coordinates and no localities; the research notes name Pachin Koh and
  Chigendik as candidates.
* Point analyses are computed live only (not pre-run) and are not exported to the offline bundle.
* The Sentinel-2 window is fixed to April to October 2024.
* The rate limiter and Earth Engine initialisation are per process; run one worker or move the
  limiter to Redis before scaling out.

---

## 11. Suggested next features

1. **Streaming chat** (Server-Sent Events) so tool steps and the answer appear as they happen.
2. **Gemini Interactions API** migration: server-side conversation state and background runs
   replace the per-request history load; generateContent is legacy but supported.
3. **Google Search grounding** as an opt-in tool for recent news on a site, with the web result
   shown as its own source class so it never mixes with stored records.
4. **Structured answers**: ask the model for a JSON block (verdict, confidence, caveats) rendered
   as a card above the plain-text reply.
5. **Multi-year Sentinel-2 composites** and a date-range selector; cache key already includes
   `date_range`.
6. **USGS layer**: import the candidate CSV as tier 3 occurrences with a distinct marker style.
7. **Verification workflow**: expose `verification_status` and `source_reliability` from the
   research CSVs in the record and brief.
8. **Brief with map snapshot**: render the overlay and basemap into the printed brief.
9. **Drawn areas**: let the user draw a polygon and run zonal statistics instead of a radius.
10. **Document ingestion UI**: upload a PDF, chunk it, attach it to a site, and search it in chat.
11. **Phone layout for the map**: the sign-in page fits phones, the dashboard is laid out for desktop.

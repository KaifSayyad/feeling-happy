# feeling-happy

A simple, single-purpose website that helps you find a nearby liquor store
and walk to it.

Open the site, share your current location (or search an area), and it finds
up to five liquor stores near you, shows whether each one is open or closed
when that information is available, and gives you walking directions to the
one you pick. The whole interface is built around a single compass as its
central navigation element.

![feeling-happy demo](docs/demo.svg)

*Short animated demo of the flow (sample data, Bandra West, Mumbai):
search an area, see up to five stores on the compass, pick one, and get
walking directions. A screen recording of the real app was captured during
development — manual area search for Bandra West, real OpenStreetMap store
names captured earlier with sample open/closed statuses because the public
Overpass instances were overloaded during recording; geocoding and walking
routes in that recording are live.*

## How it works

1. **Location** — the site explains why it wants your location before the
   browser permission prompt appears. If you decline, you can search an
   area by name instead. Your location is used for the lookup only: it is
   not stored, and the backend never logs coordinates.
2. **Nearby stores** — up to five liquor stores within 2 km (widened once
   to 5 km if none are found, and the site says so), open stores first,
   then nearest. Open/closed status comes from OpenStreetMap
   `opening_hours`; when the data doesn't say, the site labels it
   **"Hours unknown"** rather than guessing.
3. **Compass** — numbered markers sit on the compass at each store's
   bearing; the needle points at the selected store. Tap a marker or use
   the list below (full keyboard/screen-reader equivalent). On phones, the
   optional live compass uses device orientation so the needle follows the
   way you're facing; without it, north is up.
4. **Walking directions** — distance, estimated walking time, and
   turn-by-turn steps for the selected store, plus a link to open the
   route in OpenStreetMap.

## Run it locally

Requirements: Node.js 20+ (22 recommended). No API keys — the
OpenStreetMap provider is keyless.

```sh
# Terminal 1: backend on http://localhost:3000
node backend/src/server.js

# Terminal 2: frontend on http://localhost:5173 (proxies /api to :3000)
npm --prefix frontend install
npm --prefix frontend run dev
```

Or both together from the repository root: `npm run dev` (after the
frontend install above).

Tests (provider and geolocation are mocked; no network calls) and the
production frontend build:

```sh
npm test
npm run build
```

### Docker

```sh
docker compose up --build
# -> http://localhost:8080  (set HTTP_PORT in .env to change)
```

Compose runs two containers on a private network — `nginx` (built
frontend, the only published port) and `app` (backend, internal only) —
following the Ohmegle deployment pattern documented in
[`.github/knowledge/ci_cd.md`](.github/knowledge/ci_cd.md). TLS is not
wired yet: the domain/hosting decision is still open, and production must
be HTTPS because browsers only allow geolocation in secure contexts.

## Architecture

```text
frontend/   Vite + TypeScript (vanilla, no framework), mobile-first,
            dark late-night friendly, accessible list equivalent
backend/    Plain Node HTTP server, zero runtime dependencies
            GET /api/stores   nearby stores (radius widening, ranking)
            GET /api/route    walking directions
            GET /api/geocode  manual area search
shared/     Geo math + conservative OSM opening-hours parser
test/       Node's built-in test runner, mocked provider
nginx/      SPA fallback, /api proxy, Permissions-Policy: geolocation=(self)
```

Maps data comes from **OpenStreetMap** behind a small provider interface
(`backend/src/providers/osm.js`): Overpass for nearby stores
(`shop=alcohol|wine|beverages`, plus name matches like "wine shop"), OSRM
for walking routes, Nominatim for area search. Swapping to Google Places
later means writing one sibling provider module.

Known limitations, honestly:

- OSM liquor-store coverage and especially `opening_hours` data are
  patchy — many stores will show "Hours unknown".
- The public Overpass instances are shared and can be slow or overloaded;
  the backend falls back to a mirror, caches results briefly in memory
  (rounded coordinates, 10 minutes), and returns a clear error with a
  retry path rather than hanging. Self-hosting the endpoints (env vars
  `OVERPASS_URL`, `OSRM_URL`, `NOMINATIM_URL`) or moving to Google Places
  are the long-term options.
- Walking times are estimates (never faster than a brisk 5 km/h).

Store, hours, and routing data ©
[OpenStreetMap contributors](https://www.openstreetmap.org/copyright),
available under the ODbL.

## Status

MVP built December 2026 with reversible working defaults (OpenStreetMap
provider, compass as live needle + selector, manual area search fallback,
2 km radius, open-first sorting). Still open: hosting target (same EC2 as
Ohmegle or separate), domain/TLS, and whether to stay on OpenStreetMap
long-term or move to Google Places. A CI workflow (tests + build) is
prepared but not yet in the repository — pushing workflow files needs the
GitHub App's workflows permission. There is no deploy workflow yet.
Decisions are tracked in
[`AGENTS.md`](AGENTS.md).

## For coding agents

Start with [`AGENTS.md`](AGENTS.md): product rules, current state, and
engineering conventions for this repository.

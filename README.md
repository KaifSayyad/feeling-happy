# feeling-happy

A simple, single-purpose website that helps you find a nearby liquor store
and walk to it.

Open the site, share your current location (or search an area), and it lists
up to five liquor stores near you with open/closed status where available.
Tap a store and a live compass appears: hold your phone and walk, and the
needle keeps pointing at the store as your GPS position and heading update,
like a pocket GPS arrow.

![feeling-happy demo](docs/demo.svg)

*Short animated demo of the flow (sample data, Bandra West, Mumbai): a list
of five stores, tap one, then follow the live compass as you walk. A screen
recording of the real app with simulated GPS movement and heading was also
captured during development and shared with the owner; the store names and
statuses in it are sample data.*

## How it works

1. **Location** — the site explains why it wants your location before the
   browser permission prompt appears. If you decline, you can search an
   area by name instead. Your location is used for the lookup only: it is
   not stored, and the backend never logs coordinates.
2. **Store list** — up to five liquor stores within 2 km (widened once
   to 5 km if none are found, and the site says so), open stores first,
   then nearest, each with distance, address, and open/closed status from
   OpenStreetMap `opening_hours`. When the data doesn't say, the site
   labels it **"Hours unknown"** rather than guessing.
3. **Live compass** — tap a store and a dedicated compass screen opens.
   Live GPS (`watchPosition`) and the phone's compass heading update the
   needle, remaining distance, and a plain cue ("Straight ahead",
   "Turn left", "Behind you") as you walk, with an arrival state when you
   get within about 25 m. The big distance is straight-line remaining;
   the walking route distance below follows streets. Without heading
   data the dial is north-up and labelled as such; without GPS
   permission it shows the direction from the searched area and offers
   to enable live GPS. The screen stays awake while navigating where
   the browser supports it. Live GPS and compass heading need HTTPS on
   phones.
4. **Walking directions** — on the compass screen, below the compass:
   route distance, estimated walking time, turn-by-turn steps, and a
   link to open the route in OpenStreetMap. The route refreshes if you
   walk well away from where it started.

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
[`.github/knowledge/ci_cd.md`](.github/knowledge/ci_cd.md).

## Deployment

Production runs at **https://happy.ohmegle.in** on the same EC2 instance
as Ohmegle: Ohmegle's nginx owns ports 80/443, terminates TLS for the
subdomain, and proxies to the feeling-happy nginx container over the
shared Docker network; feeling-happy itself publishes no host ports
(`docker-compose.prod.yml`). Merging to `main` deploys via GitHub
Actions (test gate → build/push images to DockerHub → SCP + SSH →
health check), using the repository secrets `DOCKERHUB_USERNAME`,
`DOCKERHUB_TOKEN`, `EC2_HOST`, and `EC2_SSH_KEY`. The full sequence —
DNS, certificate issuance, merge order, verification, rollback — is in
[`DEPLOY.md`](DEPLOY.md).

## Architecture

```text
frontend/   Vite + TypeScript (vanilla, no framework), mobile-first,
            dark late-night friendly, list first then live GPS compass
backend/    Plain Node HTTP server, zero runtime dependencies
            GET /api/stores   nearby stores (radius widening, ranking)
            GET /api/route    walking directions
            GET /api/geocode  manual area search
shared/     Geo + navigation math (relative bearing, cues, arrival),
            conservative OSM opening-hours parser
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

MVP built December 2026. The list-first flow with a live GPS compass for
the chosen store is the owner's confirmed design, as is hosting on the
same EC2 instance as Ohmegle at happy.ohmegle.in; other choices are
reversible working defaults (OpenStreetMap provider, manual area search
fallback, 2 km radius, open-first sorting). Still open: whether to stay
on OpenStreetMap long-term or move to Google Places. CI, deploy, and
certificate workflows are prepared in `.github/workflows/` — pushing
workflow files needs the GitHub App's workflows permission (see
[`DEPLOY.md`](DEPLOY.md)). Decisions are tracked in
[`AGENTS.md`](AGENTS.md).

## For coding agents

Start with [`AGENTS.md`](AGENTS.md): product rules, current state, and
engineering conventions for this repository.

# AGENTS.md — feeling-happy

Context for coding agents working in this repository. Read this first,
then `.github/knowledge/ci_cd.md` before touching deployment.

## What this project is

`feeling-happy` is a deliberately simple, single-purpose website:

1. A user opens the site and is asked for their current location.
2. The site uses a maps/places API to find **up to five nearby liquor
   stores**.
3. For each store it shows whether it is **open or closed when that
   information is available** (and says so honestly when it is not).
4. The user is given a **list of up to five stores** (name, distance,
   open/closed/unknown, address) and taps one.
5. Tapping a store opens a **live compass** navigation screen for that
   store: the needle points toward it relative to the way the phone is
   facing and moves as the user walks (live GPS + device heading),
   acting like a GPS arrow, with remaining distance, a plain direction
   cue, an arrival state, and walking directions below.

That is the whole product. Resist scope creep: no accounts, no social
features, no catalogue/pricing, no ordering, unless the owner explicitly
asks. Small, fast, and obvious beats feature-rich here.

## Current state

- MVP built 2026-12-21. Vite + TypeScript frontend (vanilla, no
  framework), plain-Node backend with zero runtime dependencies,
  OpenStreetMap provider (Overpass/OSRM/Nominatim, keyless), Docker
  Compose + nginx following the Ohmegle pattern. CI, deploy, and
  certificate workflows are prepared in `.github/workflows/` but could
  not be pushed yet: the GitHub App lacks the workflows permission
  (tree creation returned 403 with workflow files included, and
  succeeded without them). Production deployment (same EC2 as Ohmegle,
  happy.ohmegle.in) is prepared — see `DEPLOY.md` for the sequence and
  blockers; do not merge the Ohmegle nginx change before the
  happy.ohmegle.in certificate exists.
- The generic Python `.gitignore` from the initial commit has been
  replaced with a Node/Vite one.
- Deployment knowledge was carried over from the owner's Ohmegle project
  (Angular frontend served by nginx + Node backend + Valkey on one EC2
  instance via Docker Compose, images on DockerHub, GitHub Actions
  deploys). See `.github/knowledge/ci_cd.md` for the full picture,
  including inconsistencies in Ohmegle that must not be copied.

## Owner-confirmed design

- **List first, then live compass** (owner, 2026-12-21): the results
  screen is a list of up to five stores with no compass; tapping a
  store opens a dedicated live-compass screen whose needle moves as
  the user walks holding their phone (live GPS `watchPosition` +
  device heading), with remaining distance, direction cue, arrival
  state, back-to-list, and walking directions on that screen. Do not
  revert to compass-markers-as-selector.
- **Hosting** (owner, 2026-12-21): same EC2 instance as Ohmegle at
  **happy.ohmegle.in**. Ohmegle's nginx owns 80/443, terminates TLS for
  the subdomain, and proxies to the `feeling-happy-nginx` container
  over Ohmegle's Docker network; feeling-happy publishes no host ports
  (`docker-compose.prod.yml`). Sequence and blockers in `DEPLOY.md`.

## Working defaults taken for the MVP (owner has not confirmed these)

The owner said "let's start development" without choosing among the
options below, so the MVP uses the previously proposed reversible
defaults. Treat them as easy to change, not as owner decisions:

1. **Provider:** OpenStreetMap behind `backend/src/providers/osm.js`
   (Overpass `shop=alcohol|wine|beverages` + name matches such as
   "wine shop"; OSRM foot routing; Nominatim area search). No API keys.
   Public Overpass instances can be slow/overloaded — the backend tries
   a mirror, caches briefly in memory (rounded coordinates), and errors
   honestly. Google Places remains the long-term alternative.
2. **Stack:** Vite + vanilla TypeScript frontend, small Node backend
   proxy (`/api/stores`, `/api/route`, `/api/geocode`), nginx + Compose.
3. **Location fallback:** manual area search when permission is denied
   or location is unavailable.
4. **Search:** up to five stores, 2 km radius widened once to 5 km
   (and the UI says so), open first then unknown then closed, nearest
   within each group. Opening hours parsed conservatively — unknown
   when unparseable, never guessed.

## Decisions still open (ask the owner; do not silently assume)

1. **Provider long-term.** Stay on OpenStreetMap (possibly self-hosted
   endpoints) or move to Google Places (key, billing, restrictions).
2. **Workflow.** Branch + pull request is what has been used so far;
   confirm whether that stays the rule.

Record each decision here (and in `README.md` where user-facing) once the
owner makes it, and delete it from this list.

## Product rules

- Ask for location in context, with a plain-language reason, before
  triggering the browser permission prompt. Never block the whole page on
  a spinner with no explanation or way out.
- Show **at most five** stores. Each result should carry, where the
  provider supplies it: name, distance and/or walking time, open/closed
  status, and closing/opening time. If open status is unknown, label it
  unknown — never guess.
- Walking directions are for the **chosen** store, on its compass
  screen below the compass. Label straight-line remaining distance vs
  street-route distance honestly; never present one as the other.
- The store list is the only way to choose a store and must be fully
  keyboard/screen-reader usable. The compass screen must degrade
  honestly: north-up labelled dial without heading data, direction
  from the searched area plus an enable-GPS path without location
  permission, GPS-accuracy warnings, and no exact-arrival claim on a
  poor fix. Stop `watchPosition`/orientation listeners and release
  the wake lock when leaving the compass screen.
- Handle the empty cases as first-class states: no stores nearby, all
  nearby stores closed, location denied, provider error/rate limit,
  offline. Each gets a clear message and a next action.
- Location data is sensitive. Use it for the lookup, do not store it,
  log it, or send it anywhere except the chosen maps provider (via the
  backend if there is one). No analytics on precise coordinates.
- This site helps adults find liquor stores. Keep copy neutral and
  factual, include any age/legal notice the owner asks for, and never
  encourage drinking and driving — directions are walking directions.

## Engineering conventions

- Keep the dependency surface small. Prefer platform features
  (Geolocation API, DeviceOrientation) and a thin provider client over
  heavy frameworks unless the chosen stack already provides them.
- Put provider access behind one small module/interface so Google vs
  OpenStreetMap (or a future swap) does not leak through the UI. Normalise
  provider results into one internal store shape at that boundary.
- Secrets never go in the repository, in frontend code, or in a Docker
  image. Server keys live in GitHub secrets → EC2 `.env` → backend
  container. Anything shipped to the browser is public and must be
  restricted provider-side. See `ci_cd.md`.
- Frontend runtime config, if needed, follows Ohmegle's pattern: an
  entrypoint-rendered `env.js` from an allow-list of public variables.
- Deployment follows `.github/knowledge/ci_cd.md` and `DEPLOY.md`:
  multi-stage frontend build into an nginx image, separate backend
  image, Docker Compose on the shared EC2 instance, **no host ports
  published** (Ohmegle's nginx owns 80/443 and proxies
  happy.ohmegle.in to `feeling-happy-nginx`), TLS via Let's Encrypt at
  Ohmegle's nginx, GitHub Actions build → push to DockerHub → SCP prod
  Compose file → SSH deploy. Do not add Valkey or any database without
  a concrete need.
- Remember the geolocation header: both nginx layers must send
  `Permissions-Policy: geolocation=(self)` for happy.ohmegle.in, never
  Ohmegle's `geolocation=()`. CSP is set only by the feeling-happy
  nginx (avoid duplicates at the Ohmegle layer).
- CI has a build/test gate, deploys health-check before succeeding,
  and images are tagged with the commit SHA as well as `latest`.
- Test the states that matter, not just the happy path: permission
  denied, zero results, unknown opening hours, provider failure, and
  compass without orientation data. Mock the provider and geolocation in
  tests; never call the real provider from CI.

## Repository map

```text
.
├── AGENTS.md                  # this file
├── README.md                  # what the site is, how to run it
├── DEPLOY.md                  # happy.ohmegle.in deploy sequence + blockers
├── package.json               # root scripts: dev, test, build, start
├── .github/
│   ├── knowledge/ci_cd.md     # deployment knowledge from Ohmegle
│   └── workflows/             # ci.yml, deploy.yml, cert.yml (push pending workflows permission)
├── Dockerfile                 # backend image (context: repo root)
├── docker-compose.yml         # local dev: app + nginx, nginx on :8080
├── docker-compose.prod.yml    # EC2: no host ports, behind Ohmegle's nginx
├── nginx/nginx.conf           # SPA fallback, /api proxy, geolocation header
├── frontend/                  # Vite + TypeScript site (+ its Dockerfile)
├── backend/src/               # Node server, store normalisation, providers/
├── shared/                    # geo/nav math + opening-hours parser (pure, tested)
├── test/                      # node --test, mocked provider, no network
└── docs/                      # demo.svg (animated demo embedded in README)
```

Update this map as the structure changes; do not document files that do
not exist as if they do.

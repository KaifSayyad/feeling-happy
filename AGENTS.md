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
4. The user picks a store and gets **walking directions** to it.
5. The UI is built around a **single compass** as the central navigation
   element.

That is the whole product. Resist scope creep: no accounts, no social
features, no catalogue/pricing, no ordering, unless the owner explicitly
asks. Small, fast, and obvious beats feature-rich here.

## Current state

- This repository started as an empty initial commit (`README.md` +
  a generic Python `.gitignore`, which does not match the eventual stack
  and should be replaced once the stack is chosen).
- As of 2026-12-21 the repository contains documentation only:
  `README.md`, this file, and `.github/knowledge/ci_cd.md`.
  **No application code, Dockerfile, Compose file, or workflow exists yet.**
- Deployment knowledge was carried over from the owner's Ohmegle project
  (Angular frontend served by nginx + Node backend + Valkey on one EC2
  instance via Docker Compose, images on DockerHub, GitHub Actions
  deploys). See `.github/knowledge/ci_cd.md` for the full picture,
  including inconsistencies in Ohmegle that must not be copied.

## Decisions still open (ask the owner; do not silently assume)

1. **Maps/places provider.** Google Places gives the best liquor-store
   coverage, open-now data, and walking directions, but needs an API key,
   billing, and key restrictions. OpenStreetMap (Overpass + a routing
   engine such as OSRM) is free and keyless, but liquor-store coverage
   and opening-hours data are patchier. This choice decides whether a
   backend is needed to hold a server-side key.
2. **Stack.** Reuse Ohmegle's shape (Angular + Node + nginx) for
   familiarity, or use something lighter for a one-screen site. Either
   way the container/deployment pattern in `ci_cd.md` applies.
3. **Compass behaviour.** Is the compass a live needle that points toward
   the selected store using device orientation + geolocation, a selector
   for choosing among the five stores, or both? Device-orientation
   permission (especially iOS Safari) and a non-compass fallback need
   designing either way.
4. **Location fallback.** What happens when geolocation is denied,
   unavailable, or inaccurate — manual area/place search, a default city,
   or a clear dead-end message?
5. **Search parameters.** Radius, sorting (nearest by walking distance vs
   straight-line), whether open stores are prioritised over nearer closed
   ones, and which search terms count as a liquor store locally
   (e.g. "liquor store" vs "wine shop" varies by region).
6. **Hosting target.** Same EC2 instance as Ohmegle or a separate one;
   which domain; which DockerHub image names.
7. **Workflow.** Direct commits to `main` or branch + pull request for
   changes in this repository.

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
- Walking directions are for the **selected** store. Make the selected
  state obvious on the compass and in the list.
- The compass is the centre of the UI, not decoration. It must remain
  usable with a keyboard, with touch, and when device-orientation data is
  unavailable. Provide a list equivalent for accessibility; do not make
  the compass the only way to choose a store.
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
- Deployment follows `.github/knowledge/ci_cd.md`: multi-stage frontend
  build into an nginx image, separate backend image if there is a
  backend, Docker Compose on EC2, only nginx published (80/443), private
  container network, TLS via Let's Encrypt, GitHub Actions build → push
  to DockerHub → SCP Compose file → SSH deploy. Do not add Valkey or any
  database without a concrete need.
- Remember the geolocation header: nginx must send
  `Permissions-Policy: geolocation=(self)`, not Ohmegle's
  `geolocation=()`, and the CSP must allow the maps provider.
- Add a build/test gate in CI and a post-deploy health check; Ohmegle's
  pipeline has neither and that gap should not be inherited. Tag images
  with the commit SHA as well as `latest`.
- Test the states that matter, not just the happy path: permission
  denied, zero results, unknown opening hours, provider failure, and
  compass without orientation data. Mock the provider and geolocation in
  tests; never call the real provider from CI.

## Repository map (target shape, once code exists)

```text
.
├── AGENTS.md                  # this file
├── README.md                  # what the site is, how to run/deploy it
├── .github/
│   ├── knowledge/ci_cd.md     # deployment knowledge from Ohmegle
│   └── workflows/             # deploy + manual branch deploy (planned)
├── Dockerfile                 # backend image, if a backend exists
├── docker-compose.yml         # app + nginx on EC2 (planned)
├── nginx/nginx.conf           # TLS, SPA fallback, /api proxy (planned)
└── frontend/                  # the website (planned)
```

Update this map as the real structure lands; do not document files that do
not exist as if they do.

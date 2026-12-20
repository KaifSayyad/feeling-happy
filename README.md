# feeling-happy

A simple, single-purpose website that helps you find a nearby liquor store
and walk to it.

Open the site, share your current location, and it finds up to five liquor
stores near you, shows whether each one is open or closed when that
information is available, and gives you walking directions to the one you
pick. The whole interface is built around a single compass as its central
navigation element.

## How it works

1. **Location** — the site asks for your current location and explains why
   before the browser permission prompt appears.
2. **Nearby stores** — a maps/places API is queried for liquor stores near
   you, and at most five results are shown, with distance and open/closed
   status where the provider knows it. If opening hours are unknown, the
   site says so instead of guessing.
3. **Compass** — the compass sits at the centre of the UI and is how you
   orient yourself toward, and choose between, the nearby stores. A list
   equivalent is available for accessibility and for devices without
   orientation data.
4. **Walking directions** — select a store to get walking directions to
   it.

Your location is used for the lookup only. It is not stored.

## Status

Early days. As of December 2026 this repository contains the project
documentation and the deployment knowledge carried over from the owner's
previous project (Ohmegle); the application itself is being built next.

Open decisions include the maps/places provider (for example Google Places
vs OpenStreetMap), the exact compass behaviour, the fallback when location
permission is denied, and the hosting/domain setup. These are tracked in
[`AGENTS.md`](AGENTS.md).

## Deployment (planned)

The intended production shape reuses the pattern proven on Ohmegle:

- The frontend is built in a multi-stage Docker build and served by an
  **nginx** container, which also terminates TLS and proxies API calls.
- A small **backend** container sits behind nginx if a server-side maps
  API key needs protecting.
- **Docker Compose** runs the containers on a single **EC2** instance on a
  private network; only nginx is exposed on ports 80/443.
- **GitHub Actions** builds the images, pushes them to DockerHub, copies
  the Compose file to EC2, and redeploys over SSH on every push to `main`,
  with a manual workflow for deploying a specific branch/tag.
- TLS certificates come from Let's Encrypt via certbot.

The full notes — how Ohmegle actually does this today, what to adapt, and
what not to copy — live in
[`.github/knowledge/ci_cd.md`](.github/knowledge/ci_cd.md). Local
development and deployment instructions will be added here once the stack
is chosen and the first version runs.

## For coding agents

Start with [`AGENTS.md`](AGENTS.md): product rules, open decisions, and
engineering conventions for this repository.

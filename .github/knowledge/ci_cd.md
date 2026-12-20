# CI/CD and EC2 deployment knowledge

This note records the deployment pattern used by
[KaifSayyad/Ohmegle](https://github.com/KaifSayyad/Ohmegle), inspected on
2026-12-21 at commit `8809aeceff528f1a15383995e275756c672022e9`, so that
`feeling-happy` can reuse the same approach deliberately rather than by
copying files blindly.

It distinguishes three things:

- **Observed in Ohmegle** — what that repository actually does.
- **Adaptation for feeling-happy** — the equivalent shape for this project.
- **Open decisions / known inconsistencies** — things to resolve before
  wiring production deployment here.

No secret values belong in this file. Only secret and variable *names* are
recorded.

## The short version

Ohmegle is **not** one container containing everything. On one EC2 instance,
Docker Compose runs separate containers on a private bridge network:

```text
Internet
   |
   | 80 / 443 (the only published ports)
   v
nginx container
   image: <dockerhub-user>/ohmegle-frontend:<tag>
   - nginx:alpine runtime
   - serves the compiled Angular frontend from /usr/share/nginx/html
   - terminates TLS
   - redirects HTTP to HTTPS (except the ACME challenge path)
   - proxies /chat to the backend with WebSocket upgrade headers
   |
   | private Docker network: ohmegle-net
   v
app container
   image: <dockerhub-user>/ohmegle-backend:<tag>
   - node:20-alpine, `node src/server.js`, port 3000
   - not published to the host / internet
   |
   v
valkey container
   image: valkey/valkey:7-alpine (configurable)
   - matchmaking queues, port 6379 inside the network only
   - named volume `valkey-data` mounted at /data
```

All three services use `restart: always`. Only nginx publishes host ports
(`${HTTP_PORT:-80}:80` and `${HTTPS_PORT:-443}:443`).

For feeling-happy, the direct adaptation is the same two-image shape —
a frontend/nginx image and a backend image — but **without Valkey unless a
real need appears**. This project has no matchmaking queues or shared
real-time state. A small backend is still useful if a maps provider key must
stay server-side, or if place/directions requests should be proxied, cached,
rate-limited, or normalised before reaching the browser.

## How the images are built

### Backend image — Ohmegle `Dockerfile` (repository root)

- Base image `node:20-alpine`, working directory `/app`.
- Copies `package*.json` first, then `npm ci --only=production`, so the
  dependency layer is cached unless the manifests change.
- Copies `src/` and starts with `node src/server.js`.
- `EXPOSE 3000` documents the port; Compose does not publish it.

### Frontend + nginx image — Ohmegle `frontend/Dockerfile`

This is a multi-stage build, and importantly its **build context is the
repository root**, not `frontend/`:

1. Build stage (`node:20-alpine`):
   - `COPY frontend/package*.json ./`, `npm ci`
   - `COPY frontend/ .`
   - `npm run build -- --configuration production` (Angular 19)
2. Runtime stage (`nginx:alpine`):
   - `COPY nginx/nginx.conf /etc/nginx/conf.d/default.conf` — the nginx
     config is baked into the image, even though the deploy workflow also
     copies it to the EC2 host.
   - `COPY frontend/docker-entrypoint.d/ /docker-entrypoint.d/` and makes
     the scripts executable.
   - `COPY --from=build /app/dist/frontend/browser /usr/share/nginx/html`
   - `EXPOSE 80` (Compose also maps 443; the config listens on both).

Consequence: rebuilding/redeploying the frontend image is how both frontend
code *and* nginx config changes reach production. Editing `nginx.conf` on
the EC2 host alone does not change the running container, because Compose
does not mount that file into the nginx service.

### Runtime configuration for the frontend

The nginx image's entrypoint script `frontend/docker-entrypoint.d/40-env.sh`
runs at container start. If `/usr/share/nginx/html/env.template.js` exists,
it renders it to `env.js` with `envsubst`, substituting only an allow-list
of variables (`GA_MEASUREMENT_ID`, `NG_APP_POSTHOG_PROJECT_TOKEN`,
`NG_APP_POSTHOG_HOST`, `GOOGLE_ADSENSE_CLIENT_ID`), then deletes the
template. This is how one built frontend image can be configured per
environment without rebuilding.

Anything rendered into `env.js` is public — it is served to every browser.
Never put a server secret through this mechanism. For feeling-happy, a
browser maps key would need provider-side restrictions (HTTP referrer /
API restrictions); a server maps key belongs only in the backend container.

## Docker Compose on EC2 — Ohmegle `docker-compose.yml`

Services: `app`, `valkey`, `nginx`. A `certbot` service exists only as
commented-out YAML.

- Images are pulled from DockerHub, not built on EC2:
  `${DOCKERHUB_USERNAME}/ohmegle-backend:${IMAGE_TAG:-latest}` and
  `${DOCKERHUB_USERNAME}/ohmegle-frontend:${IMAGE_TAG:-latest}`.
- `app` depends on `valkey`; `nginx` depends on `app`. `depends_on` here is
  start ordering only, not a readiness/health check.
- Environment is substituted by Compose from a `.env` file sitting next to
  `docker-compose.yml` on the EC2 host. Variables include `PORT`,
  `VALKEY_HOST` / `VALKEY_PORT` / `VALKEY_VERSION`, `DOCKERHUB_USERNAME`,
  `IMAGE_TAG`, `HTTP_PORT`, `HTTPS_PORT`, plus analytics variables for both
  containers.
- nginx mounts `./certbot/conf` read-only at `/etc/letsencrypt` and
  `./certbot/www` read-only at `/var/www/certbot`, relative to the Compose
  file's directory on the host.
- Named volume `valkey-data` persists Valkey data across container
  recreation. Nothing else is stateful on the host besides certificates
  and `.env`.

## nginx behaviour — Ohmegle `nginx/nginx.conf`

- Port 80 server for `ohmegle.in` / `www.ohmegle.in`:
  - `/.well-known/acme-challenge/` is served from `/var/www/certbot` so
    Let's Encrypt HTTP-01 validation works.
  - Everything else 301-redirects to HTTPS.
- Port 443 server:
  - TLS 1.2/1.3, HTTP/2, certificates from
    `/etc/letsencrypt/live/ohmegle.in/` (`fullchain.pem`, `privkey.pem`,
    `chain.pem`), HSTS and a set of security headers, including a CSP.
  - `location /chat` proxies to `http://app:3000` — `app` resolves via
    Docker's network DNS to the backend container. It sets WebSocket
    upgrade headers, `Host`, `X-Real-IP`, `X-Forwarded-For`, and a very
    long `proxy_read_timeout` (86400s) so idle sockets are not cut.
  - `location /` serves the SPA with
    `try_files $uri $uri/ /index.html;` so client-side routes fall back to
    `index.html`.

Note the CSP/permissions headers are app-specific. In particular Ohmegle
sends `Permissions-Policy: geolocation=(), microphone=(), camera=()`.
**feeling-happy needs geolocation**, so that header must not be copied
as-is; it needs `geolocation=(self)` (and a CSP that allows whichever maps
provider is chosen).

## CI/CD — GitHub Actions

### Automatic deploy: `.github/workflows/deploy.yml`

Trigger: push to `main`. Three jobs:

1. **build-and-push** (`ubuntu-latest`, `contents: read`)
   - `actions/checkout@v4`
   - `docker/login-action@v3` with `DOCKERHUB_USERNAME` / `DOCKERHUB_TOKEN`
   - `docker/build-push-action@v5`, context `.`, file `Dockerfile`,
     pushes `<user>/ohmegle-backend:latest`
   - same action, context `.`, file `frontend/Dockerfile`,
     pushes `<user>/ohmegle-frontend:latest`
2. **deploy** (needs build-and-push)
   - checks out the repo again
   - `appleboy/scp-action` copies only `docker-compose.yml` and
     `nginx/nginx.conf` to `/home/ec2-user/ohmegle-backend` on the EC2 host
     (`EC2_HOST`, user `ec2-user`, key `EC2_SSH_KEY`)
   - `appleboy/ssh-action` then, on EC2:
     - creates `certbot/conf` and `certbot/www` directories
     - writes a production `.env` from GitHub secrets (ports, DockerHub
       username, `IMAGE_TAG=latest`, analytics variables)
     - `docker-compose pull app nginx valkey`
     - `docker-compose up -d --remove-orphans`
     - `docker image prune -f`
3. **notify** (needs both, `if: always()`)
   - derives overall status from job results and sends a Telegram message
     (`TELEGRAM_TOKEN`, `TELEGRAM_TO`) with workflow, branch, actor, short
     SHA, commit subject and run URL.

There is no test, lint, or health-check step in the pipeline, and no
rollback step. Images are tagged only `latest` on the automatic path, so
rolling back means rebuilding/redeploying an older commit (or using the
manual branch workflow below). `docker-compose up -d` recreates containers
whose image/config changed; it is not a zero-downtime handover.

### Manual branch deploy: `.github/workflows/deploy-branch.yml`

Trigger: `workflow_dispatch` with `branch` (default `main`) and optional
`image_tag`. The tag defaults to a sanitised branch name (lowercased,
characters outside `[a-z0-9._-]` replaced with `-`, leading/trailing `-`
trimmed, `manual-deploy` if empty). It builds and pushes both images with
that tag, then deploys to the **same** EC2 target with `IMAGE_TAG` set to
it, and sends the same Telegram notification. This is the mechanism for
testing a branch in production and for pinning a known tag.

### EC2 power workflows

`ec2-start.yml`, `ec2-stop.yml`, `ec2-status.yml` are manual
`workflow_dispatch` workflows. They resolve an instance ID from the input
or the `EC2_INSTANCE_ID` secret, configure AWS credentials
(`AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, optional
`AWS_SESSION_TOKEN`, `AWS_REGION`) with
`aws-actions/configure-aws-credentials@v4`, and run
`aws ec2 start-instances` / `stop-instances` / `describe-instances`,
optionally waiting for the target state. The start workflow additionally
SSHs in to start the application. All three send Telegram notifications.
None of them terminate the instance. Stopping the instance is presumably a
cost-saving measure; containers come back via `restart: always` plus the
start workflow's application step.

### Secrets and variables used (names only)

DockerHub / deploy: `DOCKERHUB_USERNAME`, `DOCKERHUB_TOKEN`, `EC2_HOST`,
`EC2_SSH_KEY`, `APP_PORT`, `VALKEY_PORT`.
Analytics (optional): `GA_MEASUREMENT_ID`, `GA_API_SECRET`,
`NG_APP_POSTHOG_PROJECT_TOKEN`, `NG_APP_POSTHOG_HOST`,
`GOOGLE_ADSENSE_CLIENT_ID`.
Notifications: `TELEGRAM_TOKEN`, `TELEGRAM_TO`.
AWS power workflows: `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`,
`AWS_SESSION_TOKEN` (optional), `AWS_REGION`, `EC2_INSTANCE_ID`.

Secrets are injected at deploy time into the EC2 `.env`; they are not baked
into images. Note the automatic deploy's generated `.env` does not include
every variable Compose references (for example the GA variables), so those
fall back to Compose defaults/empty unless set another way — check this
before assuming an analytics variable is live in production.

## EC2 bootstrap and TLS (one-time, from Ohmegle's README)

- Fresh Ubuntu instance; install Docker via `get.docker.com`, add the user
  to the `docker` group, install the Compose plugin.
- Create `~/ohmegle-backend/{nginx,certbot/conf,certbot/www}`.
- Security group: 22 from your IP only, 80 and 443 from anywhere. Backend
  and Valkey ports are never opened.
- Point the domain's DNS A record at the EC2 public IP first.
- Start nginx (HTTP) so the ACME webroot challenge can be served, request
  the Let's Encrypt certificate with certbot using
  `--webroot --webroot-path=/var/www/certbot`, then bring the full stack up.
- Renewal is a host cron job (daily 03:00) running
  `certbot renew --quiet` in a container and reloading nginx; certbot only
  renews within 30 days of expiry.

## Known inconsistencies in Ohmegle to not inherit

These were visible in the inspected commit. They are recorded so
feeling-happy does not copy them by accident:

1. **Host user / path mismatch.** Deploy workflows use `ec2-user` and
   `/home/ec2-user/ohmegle-backend`; the README bootstrap and renewal cron
   use `ubuntu` and `/home/ubuntu/ohmegle-backend`. Pick one per instance
   (it depends on the AMI) and use it everywhere.
2. **Compose command mismatch.** Workflows and parts of the README call
   `docker-compose` (v1 style); other parts call `docker compose` (v2
   plugin). Standardise on `docker compose` and make sure the EC2 host has
   the plugin.
3. **Certbot service is commented out** in `docker-compose.yml`, while the
   README's first-time and renewal commands run
   `docker compose run --rm certbot ...`. As committed, those commands
   would fail until the service is uncommented (or certbot is run another
   way). Decide this explicitly for feeling-happy.
4. **WebSocket path drift.** `nginx.conf` proxies `/chat`; the README and
   `.github/copilot-instructions.md` describe `/ws`. The config file is
   the source of truth for what is live.
5. **No CI verification.** Nothing builds/tests the app before images are
   pushed and deployed, and nothing checks the site is healthy after
   `up -d`. feeling-happy should at least add a build/test step and a
   post-deploy HTTP check before calling a deploy successful.
6. **`latest`-only tagging** on the automatic path makes rollbacks and
   "what is running?" harder. Tagging images with the commit SHA as well
   as `latest` would fix both cheaply.
7. `pm2.config.js` exists for running the backend outside Docker. It is
   not part of the container deployment; do not treat it as production
   process management.

## Adaptation checklist for feeling-happy

Owner decided 2026-12-21: **same EC2 instance as Ohmegle, at
happy.ohmegle.in**. Ohmegle's nginx keeps 80/443, terminates TLS for the
subdomain, and proxies to the `feeling-happy-nginx` container over
Ohmegle's Docker network; feeling-happy publishes no host ports. Full
sequence in `DEPLOY.md`. Status:

- [x] Stack decided: Vite/TypeScript frontend, plain-Node backend proxy
      (keyless OpenStreetMap provider for now).
- [x] Root `Dockerfile` for the backend, `frontend/Dockerfile`
      multi-stage build into `nginx:alpine`, build context = repo root.
- [x] Image names `<dockerhub-user>/feeling-happy-backend` and
      `<dockerhub-user>/feeling-happy-frontend`, tagged commit SHA +
      `latest` (deploy workflow).
- [x] `docker-compose.prod.yml`: `app` + `nginx` only (no Valkey),
      private network, `restart: always`, **no published ports**,
      nginx also joins Ohmegle's external network as
      `feeling-happy-nginx`. No certbot volumes here — TLS terminates
      at Ohmegle's nginx. (`docker-compose.yml` remains for local dev.)
- [x] feeling-happy `nginx/nginx.conf`: SPA fallback, `/api/` proxy,
      `Permissions-Policy: geolocation=(self)`, CSP. Domain/TLS/ACME/
      redirect live in Ohmegle's nginx happy.ohmegle.in server blocks
      (separate Ohmegle PR; merge only after the cert exists).
- [x] Same EC2 instance as Ohmegle (ports/domain routing planned as
      above; external network name configurable via `OHMEGLE_NETWORK`,
      default `ohmegle-backend_ohmegle-net` — verify with
      `docker network ls`).
- [ ] GitHub secrets in this repo: `DOCKERHUB_USERNAME`,
      `DOCKERHUB_TOKEN`, `EC2_HOST`, `EC2_SSH_KEY` (owner copies from
      Ohmegle repo; values never committed). Deploy workflow generates
      the host `.env` (username + image tag only).
- [x] Deploy workflow on push to `main` + `workflow_dispatch`, with
      test/build gate and post-deploy health check
      (`.github/workflows/deploy.yml`; pushing it needs the GitHub
      App's workflows permission).
- [ ] Certbot: issuance workflow prepared
      (`.github/workflows/cert.yml`, webroot via Ohmegle's nginx and
      certbot directories, `ec2-user` paths, `docker-compose` v1
      syntax as on that host). Renewal relies on Ohmegle's existing
      host cron over the same conf directory — **verify it exists**
      (see DEPLOY.md).
- [ ] DNS A record `happy.ohmegle.in` → EC2 IP (owner, at Hostinger).

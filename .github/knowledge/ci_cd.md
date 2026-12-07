# CI/CD and EC2 deployment reference

These notes summarize the deployment setup in [KaifSayyad/Ohmegle](https://github.com/KaifSayyad/Ohmegle), reviewed on 2026-12-07. They are a reference for this repository, not a description of a pipeline already implemented here. Re-check the source workflows before reusing them.

## Container layout

Ohmegle runs its backend, frontend/Nginx, and Valkey services with Docker Compose on an EC2 instance, connected to a private Compose bridge network.

- The backend image uses Node 20 Alpine, installs production dependencies with `npm ci --only=production`, copies `src/`, and runs `node src/server.js` on port 3000.
- The frontend image is multi-stage: Node 20 Alpine installs dependencies and builds the Angular frontend for production; an Nginx Alpine runtime serves the generated `dist` files. The Nginx config is included in this image.
- Compose starts backend (`app`), Valkey, and Nginx services. Only Nginx publishes host ports 80 and 443; the app and Valkey ports are not published to the host. Nginx serves the frontend, proxies WebSocket traffic on `/chat` to the backend, redirects HTTP to HTTPS, and uses mounted Certbot certificate files.
- Valkey data is stored in a named Docker volume. The certificate configuration and ACME webroot are mounted from the EC2 host.

This arrangement means the static frontend is deployed as part of the Nginx image; the CI pipeline publishes two images (backend and frontend/Nginx), while Compose also pulls the Valkey image.

## Automatic deployment from `main`

`.github/workflows/deploy.yml` runs on every push to `main`. It has three jobs:

1. **Build and publish:** check out the repository, log in to Docker Hub, and build/push the backend and frontend images tagged `latest`.
2. **Deploy:** only after image publishing succeeds, copy `docker-compose.yml` and `nginx/nginx.conf` to EC2 over SCP; SSH to the instance; create the certificate directories and a server-side `.env`; then run `docker-compose pull app nginx valkey`, `docker-compose up -d --remove-orphans`, and `docker image prune -f`.
3. **Notify:** run even when earlier jobs fail or are cancelled, determine the overall result, and send a Telegram message with workflow and commit details.

The deploy job writes its runtime configuration on EC2 from GitHub Actions secrets. The workflow does not place those values in the image or commit them to the repository.

## Manual branch deployment

`.github/workflows/deploy-branch.yml` is started manually with `workflow_dispatch`. It accepts a branch and optional image-tag override. If no tag is supplied, the branch name is normalized to lowercase and characters outside the Docker tag character set are replaced; the resulting tag is passed from the build job to deployment.

It builds and pushes both images with that tag, then updates the same EC2 Compose stack. This workflow is not an isolated staging environment: deploying a branch can replace the services running on that shared instance.

## EC2 lifecycle workflows

The manually dispatched `ec2-start.yml`, `ec2-stop.yml`, and `ec2-status.yml` workflows use AWS CLI credentials to start, stop, or describe an instance. An optional instance ID input overrides the `EC2_INSTANCE_ID` secret. Start and stop can wait for the requested state. Start also starts the Compose application over SSH only when its `wait_for_running` option is enabled. These workflows send Telegram status notifications and do not terminate or delete instances.

## Secrets and configuration

The workflows expect credentials/configuration to be added under **Repository Settings → Secrets and variables → Actions**. Names referenced by the workflows include:

- Docker Hub: `DOCKERHUB_USERNAME`, `DOCKERHUB_TOKEN`
- EC2 SSH deployment: `EC2_HOST`, `EC2_SSH_KEY`
- Application/Compose settings: `APP_PORT`, `VALKEY_PORT`, `NG_APP_POSTHOG_PROJECT_TOKEN`, `NG_APP_POSTHOG_HOST`; Compose also supports GA and AdSense settings
- EC2 lifecycle actions: `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `AWS_REGION`, `EC2_INSTANCE_ID`; `AWS_SESSION_TOKEN` is optional for temporary credentials
- Telegram notifications: `TELEGRAM_TOKEN`, `TELEGRAM_TO`

Only configure the secrets needed by the workflows you enable. Never copy secret values into documentation, source files, image build arguments, or commits. The deployed `.env` belongs on the EC2 host and should have appropriate file permissions.

## Operational details to verify before reuse

- The workflow uses `ec2-user` and `/home/ec2-user/ohmegle-backend`, while the Ohmegle README's EC2 bootstrap examples use `ubuntu` and `~/ohmegle-backend`. Confirm the actual instance OS, SSH account, and paths agree.
- The workflows invoke the legacy `docker-compose` command, while the README also describes installing the Compose plugin and uses `docker compose` in examples. Ensure the command installed on the target instance matches the workflow.
- Nginx expects TLS certificate files at the configured paths. The Compose Certbot service is commented out, so certificate issuance/renewal is a separate host setup task; follow the source README and verify DNS, domain names, and mounted paths.
- The main workflow publishes mutable `latest` tags and does not define an explicit test/lint job or rollback procedure. Check workflow run results and deployed service health; plan image versioning and rollback before using this pattern for a critical service.
- The manual branch workflow targets the same Compose stack and host as the main deployment. Use a separate target and configuration if branch deployments must not affect production.

## Source files reviewed

- `.github/workflows/deploy.yml`
- `.github/workflows/deploy-branch.yml`
- `.github/workflows/ec2-start.yml`
- `.github/workflows/ec2-stop.yml`
- `.github/workflows/ec2-status.yml`
- `Dockerfile`, `frontend/Dockerfile`
- `docker-compose.yml`, `nginx/nginx.conf`
- Repository `README.md` (EC2 bootstrap, GitHub secrets, TLS, and CI/CD sections)

Adapt names, image paths, network rules, certificates, domains, secrets, and host assumptions to the target project; do not copy Ohmegle-specific values blindly.

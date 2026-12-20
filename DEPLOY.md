# Deploying feeling-happy (happy.ohmegle.in, same EC2 as Ohmegle)

Production shape: feeling-happy runs on the **same EC2 instance as
Ohmegle**, at **https://happy.ohmegle.in**. Ohmegle's nginx already owns
host ports 80/443, so it terminates TLS for the subdomain too and proxies
to the feeling-happy nginx container over the shared Docker network.
feeling-happy publishes no host ports of its own.

```text
Internet ──80/443──> Ohmegle nginx (TLS: ohmegle.in + happy.ohmegle.in)
                         │  proxy_pass (Docker network ohmegle-net)
                         ▼
                      feeling-happy-nginx ──> feeling-happy app (:3000)
                      (no host ports)         (private network only)
```

## Blockers — owner actions first

1. **DNS**: at Hostinger, add an A record `happy` → `13.63.240.29`
   (the EC2 public IP, same as `ohmegle.in`). Wait for it to resolve:
   `dig +short happy.ohmegle.in` should print the IP.
2. **GitHub App workflows permission**: enable it for the Muse GitHub
   App (repository selection / updated permissions) so the workflow
   files in `.github/workflows/` can be pushed. Without it, pushes that
   include workflow files fail with 403 "Resource not accessible by
   integration" (everything else in this change can merge without them).
3. **Repository secrets**: copy these four secrets from the Ohmegle repo
   into the feeling-happy repo (Settings → Secrets and variables →
   Actions). Names only — never commit values or send them in chat:
   `DOCKERHUB_USERNAME`, `DOCKERHUB_TOKEN`, `EC2_HOST`, `EC2_SSH_KEY`.

## Sequence (order matters)

1. **Merge the feeling-happy deploy PR** (prod Compose, workflows, docs).
   Merging to `main` triggers the Deploy workflow, which builds/pushes
   both images (tags `latest` + commit SHA), copies
   `docker-compose.prod.yml` to `/home/ec2-user/feeling-happy` on EC2,
   starts the stack, and health-checks it. The site is not public yet —
   that's expected at this point.
   - If the deploy fails with "Docker network … not found", SSH in, run
     `docker network ls`, set `OHMEGLE_NETWORK=<actual name>` in
     `/home/ec2-user/feeling-happy/.env`, and re-run the workflow (the
     value is preserved across deploys). Default assumed:
     `ohmegle-backend_ohmegle-net`.
2. **Issue the certificate**: run the **"Issue/renew TLS certificate"**
   workflow (Actions → workflow_dispatch; email optional). It runs
   certbot on EC2 against Ohmegle's certbot directories; the ACME
   challenge is served by Ohmegle's existing nginx on port 80.
   **Do not merge the Ohmegle nginx change before this succeeds** —
   its 443 block references
   `/etc/letsencrypt/live/happy.ohmegle.in/…`, and nginx refuses to
   start if those files are missing, which would take Ohmegle down.
3. **Merge the Ohmegle routing PR** (adds the `happy.ohmegle.in` server
   blocks to Ohmegle's `nginx/nginx.conf`). Merging redeploys Ohmegle
   via its own pipeline; its nginx then terminates TLS for the
   subdomain and proxies to `feeling-happy-nginx`.
4. **Verify** (below).

## Verification

- `curl -I https://happy.ohmegle.in` → 200, valid certificate.
- `curl https://happy.ohmegle.in/api/health` → `{"ok":true}`.
- `curl -I http://happy.ohmegle.in` → 301 to HTTPS.
- `curl -I https://ohmegle.in` → still 200 (Ohmegle unaffected).
- On a phone: open the site, allow location, pick a store, walk —
  compass needle and distance update live (needs the HTTPS above).
- On EC2: `docker ps` shows `feeling-happy-nginx` and
  `feeling-happy-app` up, with no published ports.

## Day-to-day deploys

Push/merge to `main` → Deploy workflow: test gate → build + push images
(`latest` + SHA) → SCP prod Compose → SSH pull/up → health check
(fails the job if the site/API don't respond). Rollback: re-run the
workflow from an older commit, or on EC2 set `IMAGE_TAG=<older SHA>` in
`/home/ec2-user/feeling-happy/.env` and
`docker-compose -f docker-compose.prod.yml up -d`.

## Rollback / taking it offline

- Stop feeling-happy only: on EC2,
  `cd /home/ec2-user/feeling-happy && docker-compose -f docker-compose.prod.yml down`.
  Ohmegle keeps running; `happy.ohmegle.in` returns 502 until the stack
  is back (the Ohmegle nginx upstream resolves at request time, so a
  stopped feeling-happy can never crash Ohmegle's nginx).
- Remove the subdomain entirely: revert the Ohmegle routing PR (its
  pipeline redeploys Ohmegle's nginx without the happy blocks).

## Certificate renewal — verify once

The happy certificate lives in Ohmegle's certbot conf directory
(`/home/ec2-user/ohmegle-backend/certbot/conf`). Ohmegle's existing host
cron (`certbot renew` + nginx reload, per its README) should renew
**all** certificates in that directory, including this one — but verify
the cron actually exists on the host and uses the `ec2-user` paths
(Ohmegle's README and workflows disagree on `ubuntu` vs `ec2-user`):

```sh
crontab -l
docker run --rm -v /home/ec2-user/ohmegle-backend/certbot/conf:/etc/letsencrypt \
  certbot/certbot certificates
```

Both `ohmegle.in` and `happy.ohmegle.in` should be listed with expiry
dates ~90 days out. If the cron is missing, add one (daily) that runs
`certbot renew` against that conf/www and reloads Ohmegle's nginx
container. The cert workflow in this repo can also be re-run manually
to renew.

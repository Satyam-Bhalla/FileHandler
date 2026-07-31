# DigitalOcean Ubuntu Deployment Guide

This guide deploys the File Storage Service on a DigitalOcean Ubuntu 24.04 Droplet using Node.js, PostgreSQL, local filesystem storage, PM2, Nginx, and GitHub Actions.

Docker and HTTPS are not used. Nginx serves the API over plain HTTP on port `80`.

## Before You Start

You need:

- A DigitalOcean account
- An Ubuntu 24.04 Droplet
- A sudo-enabled Linux user
- The project source code or a repository URL
- A GitHub repository for automated deployment
- TCP ports `22` and `80` allowed by DigitalOcean Cloud Firewall

The commands below use these values:

| Setting               | Value                   |
| --------------------- | ----------------------- |
| Application user      | `file-service`          |
| Application directory | `/var/www/file-service` |
| Storage directory     | `/var/lib/file-service` |
| Application port      | `3000`                  |
| PostgreSQL database   | `file_service`          |
| PostgreSQL role       | `file_service`          |
| Public address        | Droplet Reserved IP     |

Replace `<sudo-user>`, `<droplet-ip>`, `OWNER/REPOSITORY`, and all example passwords before using them.

## Deployment Path

Follow this guide in two phases.

### Phase 1: First Deployment by Hand

1. Complete sections 1 through 12 to provision the Droplet, clone the private repository, configure PostgreSQL and `.env`, build, migrate, and start PM2.
2. Skip section 13 during this first pass.
3. Continue with sections 14 through 17 to configure Nginx and firewalls, verify public HTTP access, and run the end-to-end upload/download test.
4. Do not configure CI/CD until the end-to-end test passes.

### Phase 2: Future Deployments with GitHub Actions

1. Return to section 13 after the manual deployment works.
2. Configure the GitHub Actions SSH key and four repository secrets.
3. Run the workflow manually once and verify it.
4. After that, every push to `main` deploys automatically.

The private repository is cloned manually only for the first deployment. GitHub Actions checks out the private repository itself and uploads a compiled release for later deployments.

## 1. Create the DigitalOcean Droplet

In the DigitalOcean control panel:

1. Select **Create > Droplets**.
2. Choose the Ubuntu `24.04 (LTS) x64` image.
3. Choose a region near the expected clients.
4. Choose a plan with enough disk for temporary chunks and completed files. Local upload storage shares the Droplet disk.
5. Select **SSH Key** authentication and add your local public key.
6. Give the Droplet a recognizable hostname, such as `file-service-production`.
7. Enable DigitalOcean backups if they fit your recovery requirements.
8. Create the Droplet.

After creation, note its public IPv4 address. A DigitalOcean Reserved IP is recommended so deployments and clients keep the same address if the Droplet is replaced. In the control panel, open **Networking > Reserved IPs**, assign one to this Droplet, and use that IP throughout this guide.

Connect from your local computer:

```bash
ssh <sudo-user>@<droplet-ip>
```

Confirm the Ubuntu version:

```bash
lsb_release -a
```

## 2. Update Ubuntu

```bash
sudo apt update
sudo apt upgrade -y
sudo reboot
```

Reconnect after the server restarts:

```bash
ssh <sudo-user>@<droplet-ip>
```

## 3. Install System Packages

```bash
sudo apt update
sudo apt install -y \
  ca-certificates \
  curl \
  git \
  build-essential \
  jq \
  nginx \
  postgresql \
  postgresql-contrib \
  ufw
```

Enable PostgreSQL and Nginx:

```bash
sudo systemctl enable --now postgresql nginx
sudo systemctl status postgresql --no-pager
sudo systemctl status nginx --no-pager
```

Both services should show `active (running)`.

## 4. Install Node.js and PM2

The project supports Node.js 22 or newer. This deployment uses Node.js 24:

```bash
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
sudo apt install -y nodejs
sudo npm install --global pm2
```

Verify the tools:

```bash
node --version
npm --version
pm2 --version
psql --version
nginx -v
```

## 5. Create PostgreSQL Credentials

Generate a database password and a signing secret. Save both values somewhere secure:

```bash
openssl rand -hex 24
openssl rand -hex 32
```

The first value can be used as the PostgreSQL password. The second value can be used as `SIGNING_SECRET`.

Open PostgreSQL as its local administrator:

```bash
sudo -u postgres psql
```

At the `postgres=#` prompt, create the application role and database. Replace `replace-with-database-password` with the generated database password:

```sql
CREATE ROLE file_service WITH LOGIN PASSWORD 'replace-with-database-password';
CREATE DATABASE file_service OWNER file_service;
```

Confirm the result:

```text
\du
\l
```

Exit PostgreSQL:

```text
\q
```

Test the application login. Enter the `file_service` password when prompted:

```bash
psql -h 127.0.0.1 -p 5432 -U file_service -d file_service \
  -c "SELECT current_database(), current_user;"
```

PostgreSQL should remain private. Do not open port `5432` in UFW or the hosting provider's firewall.

## 6. Create the Linux Application User

Create a system account that cannot log in interactively:

```bash
sudo adduser \
  --system \
  --group \
  --home /var/www/file-service \
  --shell /usr/sbin/nologin \
  file-service
```

Create the application and storage directories:

```bash
sudo install -d -o file-service -g file-service -m 750 \
  /var/www/file-service \
  /var/lib/file-service \
  /var/lib/file-service/temp \
  /var/lib/file-service/completed
```

## 7. Put the Source Code on the Server

For a private GitHub repository, create a read-only repository deploy key on the Droplet. Run these commands as your existing Ubuntu administrator:

```bash
ssh-keygen -t ed25519 \
  -C "file-service-droplet-readonly" \
  -f "$HOME/.ssh/file-service-github-readonly"
cat "$HOME/.ssh/file-service-github-readonly.pub"
```

Press Enter twice when asked for a passphrase. Copy the displayed public key. In GitHub, open the private repository and go to **Settings > Deploy keys > Add deploy key**:

- Title: `DigitalOcean read-only`
- Key: paste the complete public key
- Leave **Allow write access** unchecked

Test GitHub authentication from the Droplet:

```bash
ssh -T \
  -i "$HOME/.ssh/file-service-github-readonly" \
  -o IdentitiesOnly=yes \
  git@github.com
```

GitHub should identify the repository and state that shell access is not provided.

Clone into a temporary directory. Replace `OWNER/REPOSITORY` with the private repository path:

```bash
rm -rf /tmp/file-service-source
GIT_SSH_COMMAND="ssh -i $HOME/.ssh/file-service-github-readonly -o IdentitiesOnly=yes" \
  git clone git@github.com:OWNER/REPOSITORY.git /tmp/file-service-source
sudo cp -a /tmp/file-service-source/. /var/www/file-service/
sudo chown -R file-service:file-service /var/www/file-service
rm -rf /tmp/file-service-source
```

This repository deploy key is only needed for the one-time manual bootstrap and manual `git pull` fallback. GitHub Actions checks out the private repository itself and deploys a compiled archive, so the workflow does not use this key.

Confirm that the project is present:

```bash
ls -la /var/www/file-service
```

You should see `package.json`, `package-lock.json`, `src`, and the TypeScript configuration files.

## 8. Install Application Dependencies

```bash
cd /var/www/file-service
sudo -u file-service -H npm ci
```

Use `npm install` instead if the project does not have a `package-lock.json` yet:

```bash
sudo -u file-service -H npm install
```

## 9. Configure the Production Environment

Create `.env` from the example:

```bash
cd /var/www/file-service
sudo -u file-service -H cp .env.example .env
sudo chmod 600 .env
sudo chown file-service:file-service .env
```

Edit it:

```bash
sudoedit /var/www/file-service/.env
```

Use the following structure. Replace both secret values:

```dotenv
PORT=3000
LOG_LEVEL=INFO
DATABASE_URL=postgres://file_service:replace-with-database-password@127.0.0.1:5432/file_service
CHUNK_SIZE=5242880
MAX_FILE_SIZE=5368709120
UPLOAD_EXPIRATION_SECONDS=86400
SIGNED_URL_EXPIRATION_SECONDS=900
SIGNING_SECRET=replace-with-generated-signing-secret
UPLOAD_ROOT=/var/lib/file-service
CLEANUP_INTERVAL_SECONDS=3600
```

If a database password contains characters such as `@`, `:`, `/`, `?`, or `#`, URL-encode it in `DATABASE_URL`. A hexadecimal password generated by the earlier command does not require encoding.

Check the permissions without printing the secret values:

```bash
sudo stat -c '%U %G %a %n' /var/www/file-service/.env
sudo stat -c '%U %G %a %n' /var/lib/file-service
```

The `.env` output should show `file-service file-service 600`.

## 10. Validate, Build, and Migrate

Run validation before starting production:

```bash
cd /var/www/file-service
sudo -u file-service -H npm run typecheck
sudo -u file-service -H npm test -- --runInBand
sudo -u file-service -H npm run build
```

The PostgreSQL integration test is skipped unless `TEST_DATABASE_URL` is set. The normal application and API tests still run.

Apply the production database migrations after the build:

```bash
sudo -u file-service -H npm run db:migrate
```

Confirm the compiled entry points exist:

```bash
ls -l dist/server.js dist/database/run-migrations.js
```

## 11. Test the Application Directly

Start it temporarily in the foreground:

```bash
sudo -u file-service -H npm start
```

Leave that terminal open. In a second SSH session, request an upload that does not exist:

```bash
curl -i \
  http://127.0.0.1:3000/api/uploads/00000000-0000-0000-0000-000000000000
```

A `404` response with `UPLOAD_NOT_FOUND` confirms that Node.js can reach PostgreSQL and serve requests.

Return to the first terminal and press `Ctrl+C`.

## 12. Run the Application with PM2

Start the compiled server as the `file-service` user:

```bash
cd /var/www/file-service
sudo -u file-service -H pm2 start dist/server.js \
  --name file-service \
  --cwd /var/www/file-service \
  --node-args="--enable-source-maps"
```

Check it and save the process list:

```bash
sudo -u file-service -H pm2 status
sudo -u file-service -H pm2 save
sudo -u file-service -H pm2 logs file-service --lines 50
```

Press `Ctrl+C` to leave the log view. The application continues running.

Create the systemd startup service so PM2 returns after a reboot:

```bash
sudo env PATH="$PATH:/usr/bin" pm2 startup systemd \
  -u file-service \
  --hp /var/www/file-service
sudo systemctl enable pm2-file-service
sudo systemctl restart pm2-file-service
sudo systemctl status pm2-file-service --no-pager
```

Verify the application after restarting PM2:

```bash
curl -i \
  http://127.0.0.1:3000/api/uploads/00000000-0000-0000-0000-000000000000
```

## 13. Configure GitHub Actions After the Manual Deployment

Skip this section during the first pass. Complete sections 1 through 12 and 14 through 17 first, including the public end-to-end test. Return here only after the manual deployment works.

Before configuring GitHub Actions, the Droplet must already contain:

- `/var/www/file-service/.env`
- `/var/lib/file-service`
- PostgreSQL and its application database
- Node.js, npm, and PM2
- The `file-service` PM2 process

The workflow performs these actions on every deployment:

1. GitHub runs type checking, tests, and the production build.
2. GitHub uploads `dist`, `package.json`, and `package-lock.json` to `/tmp` on the Droplet.
3. The Droplet extracts those files as the `file-service` user.
4. The Droplet installs production dependencies and applies migrations.
5. PM2 reloads the application.
6. The workflow confirms that the local API responds correctly.

The workflow does not upload or replace `.env`, PostgreSQL data, or `/var/lib/file-service`.

### Step 1: Confirm Your Existing Ubuntu User

Run everything in this section from an SSH session on the Droplet using your existing passwordless-sudo account. You do not need to create another login user.

```bash
whoami
sudo -n true
echo "Passwordless sudo is working"
```

Save the username printed by `whoami`. You will use that exact value for the `DROPLET_USER` GitHub secret.

The separate `file-service` system account from section 6 remains the owner of the application process and files. It is not an SSH login account.

### Step 2: Create a Dedicated GitHub Actions SSH Key

Run on the Droplet as your existing Ubuntu user:

```bash
umask 077
mkdir -p "$HOME/.ssh"
ssh-keygen -t ed25519 \
  -N "" \
  -C "github-actions-file-service" \
  -f "$HOME/.ssh/github-actions-file-service"
cat "$HOME/.ssh/github-actions-file-service.pub" >> "$HOME/.ssh/authorized_keys"
sort -u "$HOME/.ssh/authorized_keys" -o "$HOME/.ssh/authorized_keys"
chmod 700 "$HOME/.ssh"
chmod 600 "$HOME/.ssh/authorized_keys"
```

This creates a key dedicated to CI/CD and authorizes it for the same Ubuntu user. It does not create another Linux user.

Test the key locally on the Droplet:

```bash
ssh -o StrictHostKeyChecking=accept-new \
  -i "$HOME/.ssh/github-actions-file-service" \
  "$USER@127.0.0.1" \
  'whoami && sudo -n true && echo "CI key works"'
```

The command should print your existing Ubuntu username and `CI key works` without asking for a password.

### Step 3: Verify the Commands Used by the Workflow

Run on the Droplet:

```bash
command -v test tar rm npm pm2
sudo -n -u file-service /usr/bin/test -f /var/www/file-service/.env
sudo -n -u file-service /usr/bin/test -d /var/lib/file-service
sudo -n -u file-service -H /usr/bin/npm --version
sudo -n -u file-service -H /usr/bin/pm2 status
```

The executable paths should be `/usr/bin/test`, `/usr/bin/tar`, `/usr/bin/rm`, `/usr/bin/npm`, and `/usr/bin/pm2`. Every command must finish without asking for a password. If a path differs, update `.github/workflows/deploy.yml` to use the path printed by `command -v`.

### Step 4: Print the Values for GitHub Secrets

GitHub must verify that it is connecting to your Droplet rather than another SSH server.

Run on the Droplet. Replace `<droplet-ip>` with the Reserved IP:

```bash
DROPLET_IP="<droplet-ip>"
ssh-keyscan -H "$DROPLET_IP" > /tmp/droplet-known-hosts
ssh-keygen -lf /tmp/droplet-known-hosts
```

Compare those fingerprints with the actual SSH host keys on the same Droplet:

```bash
for key in /etc/ssh/ssh_host_*_key.pub; do
  sudo ssh-keygen -lf "$key"
done
```

At least the ED25519 fingerprint should match. Do not continue if the fingerprints do not match.

Print the four values that GitHub needs:

```bash
echo "DROPLET_HOST"
echo "$DROPLET_IP"
echo
echo "DROPLET_USER"
whoami
echo
echo "DROPLET_SSH_PRIVATE_KEY"
cat "$HOME/.ssh/github-actions-file-service"
echo
echo "DROPLET_KNOWN_HOSTS"
cat /tmp/droplet-known-hosts
```

Keep this SSH session open while you create the GitHub secrets in the next step.

### Step 5: Add the Four GitHub Secrets

In the GitHub repository:

1. Open **Settings**.
2. Open **Secrets and variables > Actions**.
3. Select **New repository secret**.
4. Create each secret in the following table.

| Secret                    | Exact value                                                                                       |
| ------------------------- | ------------------------------------------------------------------------------------------------- |
| `DROPLET_HOST`            | Value printed below the `DROPLET_HOST` heading; IP only, without `http://`                        |
| `DROPLET_USER`            | Existing passwordless-sudo username printed by `whoami`                                           |
| `DROPLET_SSH_PRIVATE_KEY` | Everything from `-----BEGIN OPENSSH PRIVATE KEY-----` through `-----END OPENSSH PRIVATE KEY-----` |
| `DROPLET_KNOWN_HOSTS`     | Complete hashed line or lines from `/tmp/droplet-known-hosts`                                     |

Never add `.env`, the database password, or `SIGNING_SECRET` to GitHub Actions secrets because the workflow does not need them. GitHub automatically checks out the private repository using the workflow's built-in repository token.

### Step 6: Run the First Workflow Deployment

Confirm that `.github/workflows/deploy.yml` is committed to the repository's `main` branch.

For a manual first deployment:

1. Open the repository's **Actions** tab.
2. Select **Deploy to DigitalOcean**.
3. Select **Run workflow**.
4. Choose the `main` branch.
5. Select the green **Run workflow** button.
6. Open the workflow run and wait for every step to become green.

Future pushes to `main` deploy automatically.

### Step 7: Verify the Deployment

Run on the Droplet:

```bash
sudo -u file-service -H pm2 status
sudo -u file-service -H pm2 logs file-service --lines 50
curl -i \
  http://127.0.0.1:3000/api/uploads/00000000-0000-0000-0000-000000000000
```

The expected HTTP `404 UPLOAD_NOT_FOUND` response confirms Node.js and PostgreSQL are reachable. After Nginx is configured in section 14, repeat the check through `http://<droplet-ip>`.

### Step 8: Remove Temporary Private-Key Files from the Droplet

GitHub now stores the CI private key. The Droplet only needs its public key in `authorized_keys`, so remove the private and temporary files:

```bash
rm -f "$HOME/.ssh/github-actions-file-service"
rm -f /tmp/droplet-known-hosts
```

Keep `$HOME/.ssh/github-actions-file-service.pub` if you want a local record of which public key was authorized. Do not remove its matching line from `authorized_keys`, or GitHub Actions will lose access.

### Common Workflow Failures

| Failed step or message          | What to check                                                                                                                                         |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Configure SSH`                 | All four GitHub secrets exist and contain non-empty values. The private key includes its BEGIN and END lines.                                         |
| `Host key verification failed`  | Recreate `DROPLET_KNOWN_HOSTS` using the current Reserved IP and verify its fingerprint.                                                              |
| `Permission denied (publickey)` | `DROPLET_USER` exactly matches `whoami`, the generated public key remains in `$HOME/.ssh/authorized_keys`, and its permissions are `600`.             |
| `sudo: a password is required`  | The selected Ubuntu account does not have passwordless sudo. Use the correct account or configure passwordless sudo before using this workflow.       |
| `.env` or storage test fails    | Complete sections 6 and 9; verify `/var/www/file-service/.env` and `/var/lib/file-service` are owned by `file-service`.                               |
| `npm run db:migrate` fails      | Check `DATABASE_URL`, PostgreSQL status, database credentials, and PM2 logs on the Droplet.                                                           |
| Final health check fails        | Run `sudo -u file-service -H pm2 logs file-service --lines 100` and `curl -i http://127.0.0.1:3000/api/uploads/00000000-0000-0000-0000-000000000000`. |

The workflow deliberately stops when any build, migration, reload, or health-check command fails.

## 14. Configure Nginx

Create the Nginx site for HTTP access through the Droplet IP:

```bash
sudo tee /etc/nginx/sites-available/file-service > /dev/null <<'NGINX'
server {
    listen 80;
    listen [::]:80;
    server_name _;

    client_max_body_size 6m;
    client_body_timeout 300s;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_request_buffering off;
        proxy_buffering off;

        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;

        proxy_connect_timeout 60s;
        proxy_read_timeout 300s;
        proxy_send_timeout 300s;
    }
}
NGINX
```

`client_max_body_size` must be slightly larger than `CHUNK_SIZE`. The values above use a 5 MiB application chunk and a 6 MiB Nginx limit.

Enable the site and disable the default site:

```bash
sudo ln -sfn \
  /etc/nginx/sites-available/file-service \
  /etc/nginx/sites-enabled/file-service
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t
sudo systemctl reload nginx
```

Test through Nginx locally and through the Droplet IP:

```bash
curl -i \
  http://127.0.0.1/api/uploads/00000000-0000-0000-0000-000000000000
curl -i \
  http://<droplet-ip>/api/uploads/00000000-0000-0000-0000-000000000000
```

## 15. Configure the Firewalls

Keep the current SSH connection open while changing firewall rules:

```bash
sudo ufw allow OpenSSH
sudo ufw allow 'Nginx HTTP'
sudo ufw --force enable
sudo ufw status verbose
```

Do not allow ports `3000` or `5432`. Nginx is the public entry point, and PostgreSQL is local to the server.

In the DigitalOcean control panel, open **Networking > Firewalls** and create a Cloud Firewall attached to this Droplet:

| Direction | Protocol | Port | Sources/Destinations                                                          |
| --------- | -------- | ---- | ----------------------------------------------------------------------------- |
| Inbound   | TCP      | `22` | Your IP for manual deployment; all IPv4/IPv6 when using GitHub-hosted runners |
| Inbound   | TCP      | `80` | All IPv4 and all IPv6                                                         |
| Outbound  | TCP      | All  | All IPv4 and all IPv6                                                         |
| Outbound  | UDP      | All  | All IPv4 and all IPv6                                                         |
| Outbound  | ICMP     | All  | All IPv4 and all IPv6                                                         |

GitHub-hosted runner IP addresses change. The workflow therefore needs SSH port `22` reachable from GitHub's runners. Use SSH keys, disable password authentication, and never expose ports `3000` or `5432`.

## 16. Verify Public HTTP Access

From your local computer, request the Reserved IP endpoint:

```bash
curl -i \
  http://<droplet-ip>/api/uploads/00000000-0000-0000-0000-000000000000
```

The expected result is `404 UPLOAD_NOT_FOUND`.

Plain HTTP does not encrypt file contents, signed query parameters, or metadata in transit. HMAC signatures prevent modification but do not prevent network observers from reading or replaying requests before they expire. Use this HTTP-only deployment only when that risk is acceptable.

## 17. End-to-End Upload and Download Test

This test creates a 6.4 MB file, uploads it in chunks, completes it, downloads it, verifies SHA-256, and checks a byte range.

Set the public URL to the Droplet Reserved IP, or use `http://127.0.0.1:3000` when testing directly on the server:

```bash
export BASE_URL="http://<droplet-ip>"
```

Create and run the test script:

```bash
cat > /tmp/file-service-e2e.sh <<'BASH'
#!/usr/bin/env bash
set -euo pipefail

BASE_URL="${BASE_URL:-http://127.0.0.1:3000}"
WORK_DIR="$(mktemp -d)"
SOURCE_FILE="$WORK_DIR/source.txt"
DOWNLOAD_FILE="$WORK_DIR/download.txt"
RANGE_FILE="$WORK_DIR/range.txt"

cleanup() {
  rm -rf "$WORK_DIR"
}
trap cleanup EXIT

resolve_url() {
  local url="$1"
  if [[ "$url" == http://* ]]; then
    printf '%s' "$url"
  else
    printf '%s%s' "$BASE_URL" "$url"
  fi
}

head -c 6400000 < /dev/zero | tr '\0' 'x' > "$SOURCE_FILE"
printf '0123456789abcdef' | dd of="$SOURCE_FILE" conv=notrunc status=none

FILE_SIZE="$(stat -c '%s' "$SOURCE_FILE")"
CREATE_RESPONSE="$(curl --fail-with-body --silent --show-error \
  --request POST \
  --header 'Content-Type: application/json' \
  --data "{\"fileName\":\"linux-e2e.txt\",\"fileSize\":$FILE_SIZE,\"mimeType\":\"text/plain\"}" \
  "$BASE_URL/api/uploads")"

UPLOAD_ID="$(jq -r '.uploadId' <<< "$CREATE_RESPONSE")"
CHUNK_SIZE="$(jq -r '.chunkSize' <<< "$CREATE_RESPONSE")"
TOTAL_CHUNKS="$(jq -r '.totalChunks' <<< "$CREATE_RESPONSE")"
printf 'Created upload %s with %s chunks\n' "$UPLOAD_ID" "$TOTAL_CHUNKS"

CHUNK_NUMBERS="$(seq 0 $((TOTAL_CHUNKS - 1)) | jq -s '{chunkNumbers: .}')"
SIGNED_RESPONSE="$(curl --fail-with-body --silent --show-error \
  --request POST \
  --header 'Content-Type: application/json' \
  --data "$CHUNK_NUMBERS" \
  "$BASE_URL/api/uploads/$UPLOAD_ID/signed-urls")"

split -b "$CHUNK_SIZE" -d -a 6 "$SOURCE_FILE" "$WORK_DIR/chunk_"

while IFS= read -r entry; do
  CHUNK_NUMBER="$(jq -r '.chunkNumber' <<< "$entry")"
  SIGNED_PATH="$(jq -r '.url' <<< "$entry")"
  CHUNK_FILE="$(printf '%s/chunk_%06d' "$WORK_DIR" "$CHUNK_NUMBER")"
  CHUNK_HASH="$(sha256sum "$CHUNK_FILE" | awk '{print $1}')"

  curl --fail-with-body --silent --show-error \
    --request PUT \
    --header 'Content-Type: application/octet-stream' \
    --header "x-chunk-hash: $CHUNK_HASH" \
    --data-binary "@$CHUNK_FILE" \
    "$(resolve_url "$SIGNED_PATH")" > /dev/null

  printf 'Uploaded chunk %s\n' "$CHUNK_NUMBER"
done < <(jq -c '.urls[]' <<< "$SIGNED_RESPONSE")

STATUS_RESPONSE="$(curl --fail-with-body --silent --show-error \
  "$BASE_URL/api/uploads/$UPLOAD_ID")"
jq . <<< "$STATUS_RESPONSE"

SOURCE_HASH="$(sha256sum "$SOURCE_FILE" | awk '{print $1}')"
COMPLETE_RESPONSE="$(curl --fail-with-body --silent --show-error \
  --request POST \
  --header 'Content-Type: application/json' \
  --data "{\"fileHash\":\"$SOURCE_HASH\"}" \
  "$BASE_URL/api/uploads/$UPLOAD_ID/complete")"
jq . <<< "$COMPLETE_RESPONSE"

DOWNLOAD_RESPONSE="$(curl --fail-with-body --silent --show-error \
  "$BASE_URL/api/uploads/$UPLOAD_ID/download-url")"
DOWNLOAD_PATH="$(jq -r '.url' <<< "$DOWNLOAD_RESPONSE")"
DOWNLOAD_URL="$(resolve_url "$DOWNLOAD_PATH")"

curl --fail-with-body --silent --show-error \
  --output "$DOWNLOAD_FILE" \
  "$DOWNLOAD_URL"

DOWNLOAD_HASH="$(sha256sum "$DOWNLOAD_FILE" | awk '{print $1}')"
if [[ "$SOURCE_HASH" != "$DOWNLOAD_HASH" ]]; then
  printf 'Hash mismatch: source=%s download=%s\n' \
    "$SOURCE_HASH" "$DOWNLOAD_HASH" >&2
  exit 1
fi

RANGE_STATUS="$(curl --silent --show-error \
  --output "$RANGE_FILE" \
  --write-out '%{http_code}' \
  --header 'Range: bytes=2-5' \
  "$DOWNLOAD_URL")"
RANGE_CONTENT="$(cat "$RANGE_FILE")"

if [[ "$RANGE_STATUS" != "206" || "$RANGE_CONTENT" != "2345" ]]; then
  printf 'Range test failed: status=%s content=%s\n' \
    "$RANGE_STATUS" "$RANGE_CONTENT" >&2
  exit 1
fi

printf 'End-to-end test passed\n'
printf 'Upload ID: %s\n' "$UPLOAD_ID"
printf 'SHA-256: %s\n' "$DOWNLOAD_HASH"
BASH

chmod +x /tmp/file-service-e2e.sh
BASE_URL="$BASE_URL" /tmp/file-service-e2e.sh
rm -f /tmp/file-service-e2e.sh
```

The final output should contain `End-to-end test passed`.

## 18. Operations

### View Application Status and Logs

```bash
sudo -u file-service -H pm2 status
sudo -u file-service -H pm2 logs file-service --lines 100
sudo journalctl -u pm2-file-service -n 100 --no-pager
```

### Restart or Reload the Application

```bash
sudo -u file-service -H pm2 restart file-service
sudo -u file-service -H pm2 reload file-service
```

### Check Nginx

```bash
sudo nginx -t
sudo systemctl status nginx --no-pager
sudo tail -n 100 /var/log/nginx/error.log
sudo tail -n 100 /var/log/nginx/access.log
```

### Check PostgreSQL

```bash
sudo systemctl status postgresql --no-pager
sudo -u postgres psql -d file_service -c '\dt'
```

### Check Storage and Disk Space

```bash
sudo du -sh /var/lib/file-service
df -h /var/lib/file-service
sudo find /var/lib/file-service -maxdepth 2 -type f | head
```

## 19. Update the Application

The normal update path is a push to `main` or a manual run of **Deploy to DigitalOcean** in GitHub Actions. The workflow runs tests, builds the release, applies migrations, reloads PM2, and performs a health check.

Use the commands below only as a manual fallback.

If the project was cloned from a repository:

```bash
cd /var/www/file-service
GIT_SSH_COMMAND="ssh -i $HOME/.ssh/file-service-github-readonly -o IdentitiesOnly=yes" \
  git -c safe.directory=/var/www/file-service pull --ff-only
sudo chown -R file-service:file-service /var/www/file-service
sudo -u file-service -H npm ci
sudo -u file-service -H npm run typecheck
sudo -u file-service -H npm run build
sudo -u file-service -H npm run db:migrate
sudo -u file-service -H pm2 reload file-service
sudo -u file-service -H pm2 save
```

If files are copied manually, replace the source files first but preserve `.env` and `/var/lib/file-service`. Then run the same commands starting with `npm ci`.

Verify the update:

```bash
sudo -u file-service -H pm2 status
sudo -u file-service -H pm2 logs file-service --lines 50
curl -i \
  http://127.0.0.1:3000/api/uploads/00000000-0000-0000-0000-000000000000
```

## 20. Back Up and Restore

PostgreSQL metadata and `/var/lib/file-service` files must represent the same recovery point. For a simple consistent backup, briefly stop the application:

```bash
sudo -u file-service -H pm2 stop file-service
sudo install -d -m 700 /var/backups/file-service
sudo -u postgres pg_dump -Fc file_service | \
  sudo tee /var/backups/file-service/file_service.dump > /dev/null
sudo chmod 600 /var/backups/file-service/file_service.dump
sudo tar -C /var/lib -czf \
  /var/backups/file-service/storage.tar.gz \
  file-service
sudo -u file-service -H pm2 start file-service
```

Store the backup outside this server as well.

To restore onto an empty database and storage directory:

```bash
sudo -u file-service -H pm2 stop file-service
sudo -u postgres dropdb --if-exists file_service
sudo -u postgres createdb --owner=file_service file_service
sudo cat /var/backups/file-service/file_service.dump | \
  sudo -u postgres pg_restore --dbname=file_service
sudo rm -rf /var/lib/file-service
sudo tar -C /var/lib -xzf \
  /var/backups/file-service/storage.tar.gz
sudo chown -R file-service:file-service /var/lib/file-service
sudo chmod 750 /var/lib/file-service
sudo -u file-service -H pm2 start file-service
```

Test restore procedures on a separate server before relying on them in production.

## 21. Troubleshooting

### Application Does Not Start

```bash
cd /var/www/file-service
sudo -u file-service -H npm start
sudo -u file-service -H pm2 logs file-service --lines 100
```

Common causes are an invalid `.env`, an incorrect `DATABASE_URL`, unapplied migrations, or storage permissions.

### Database Connection Is Refused

```bash
sudo systemctl status postgresql --no-pager
ss -ltn | grep 5432
psql -h 127.0.0.1 -U file_service -d file_service \
  -c 'SELECT 1;'
```

### Storage Permission Is Denied

```bash
sudo chown -R file-service:file-service /var/lib/file-service
sudo chmod 750 /var/lib/file-service
sudo -u file-service test -w /var/lib/file-service && echo writable
```

### Nginx Returns `413 Request Entity Too Large`

Increase `client_max_body_size` so it remains larger than `CHUNK_SIZE`:

```bash
sudoedit /etc/nginx/sites-available/file-service
sudo nginx -t
sudo systemctl reload nginx
```

### Nginx Returns `502 Bad Gateway`

```bash
sudo -u file-service -H pm2 status
curl -i http://127.0.0.1:3000/
sudo tail -n 100 /var/log/nginx/error.log
```

### Signed URLs Expire During Testing

Request new signed URLs, or temporarily increase `SIGNED_URL_EXPIRATION_SECONDS` in `.env`, then reload the application:

```bash
sudoedit /var/www/file-service/.env
sudo -u file-service -H pm2 restart file-service
```

## Deployment Checklist

- A DigitalOcean Reserved IP is assigned to the Droplet.
- PostgreSQL and Nginx are active.
- Node.js, npm, and PM2 are installed.
- The application runs as `file-service`, not as root.
- The existing Ubuntu sudo user can connect with the dedicated GitHub Actions SSH key.
- SSH password authentication is disabled.
- All four GitHub Actions secrets are configured.
- The **Deploy to DigitalOcean** workflow succeeds.
- `.env` is owned by `file-service` with mode `600`.
- `/var/lib/file-service` is owned by `file-service` with mode `750`.
- Migrations completed successfully.
- PM2 returns after reboot.
- Nginx proxies to `127.0.0.1:3000` with request buffering disabled.
- UFW and DigitalOcean Cloud Firewall expose only SSH and HTTP.
- Ports `3000` and `5432` are not publicly exposed.
- The client uses `http://<droplet-ip>` as the API base URL.
- The lack of transport encryption over HTTP is accepted for this deployment.
- The end-to-end upload/download test passes.
- PostgreSQL and local storage backups are configured.

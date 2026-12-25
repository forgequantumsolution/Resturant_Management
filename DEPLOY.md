# Deploying to a GoDaddy VPS

The app runs directly on the server with Node 22. PM2 keeps the API and the web app running, Nginx serves the domain over HTTPS, and the data lives in MongoDB Atlas. GitHub Actions builds every push and deploys `main` over SSH.

```
Browser ──HTTPS──> Nginx ──┬── /api, /uploads, /socket.io ──> rms-api  (Express, 127.0.0.1:5100) ──> MongoDB Atlas
                           └── everything else ─────────────> rms-web  (Next.js, 127.0.0.1:3100)
```

## The pipeline

`.github/workflows/ci-cd.yml` runs on every push and pull request to `main`.

| Job | What it does |
|---|---|
| API | `npm ci`, typecheck, unit tests, build, then packages `dist/` |
| Web | `npm ci`, typecheck, production build, then packages the standalone server |
| Deploy | Uploads both packages to the VPS, installs production dependencies, reloads PM2 and checks that both apps respond |

The deploy job runs only for `main`, only after both build jobs pass, and only when the repository variable `DEPLOY_ENABLED` is `true`. Until you set that, the pipeline is build-and-test only.

## One-time setup

You need a GoDaddy VPS with root SSH access (Ubuntu, Debian, AlmaLinux or Rocky) and a domain.

### 1. Point the domain at the server

In GoDaddy, open the domain's DNS settings and set the `A` record for `@` (and `www`) to the VPS public IP. Wait until `ping yourdomain.com` shows that IP.

### 2. Prepare the server

Copy the `deploy` folder to the server and run the setup script as root:

```bash
scp -r deploy root@YOUR_SERVER_IP:/root/
ssh root@YOUR_SERVER_IP
bash /root/deploy/setup-server.sh yourdomain.com you@yourdomain.com
```

It installs Node 22, PM2, Nginx and Certbot, creates a `deploy` user and `/var/www/rms`, configures Nginx for the domain and requests the HTTPS certificate.

### 3. Create a deploy key

On your own machine:

```bash
ssh-keygen -t ed25519 -f rms_deploy_key -N "" -C "github-actions-deploy"
```

Add the public half to the server:

```bash
ssh root@YOUR_SERVER_IP "cat >> /home/deploy/.ssh/authorized_keys" < rms_deploy_key.pub
```

### 4. Create the API environment file on the server

```bash
ssh root@YOUR_SERVER_IP
cp /root/deploy/server.env.example /var/www/rms/server/.env
nano /var/www/rms/server/.env       # fill in MONGO_URI, both JWT secrets and CLIENT_URL
chown deploy:deploy /var/www/rms/server/.env && chmod 600 /var/www/rms/server/.env
```

Generate each JWT secret with `openssl rand -hex 32`. `CLIENT_URL` is `https://yourdomain.com` with no trailing slash.

### 5. Allow the server in MongoDB Atlas

In Atlas, go to **Network Access → Add IP Address** and add the VPS public IP. Without this the API cannot start.

### 6. Configure GitHub

In the repository, open **Settings → Secrets and variables → Actions**.

Secrets:

| Name | Value |
|---|---|
| `VPS_HOST` | The VPS public IP |
| `VPS_USER` | `deploy` |
| `VPS_SSH_KEY` | The full contents of `rms_deploy_key` (the private key) |
| `VPS_PORT` | Only if SSH is not on port 22 |

Variables:

| Name | Value |
|---|---|
| `APP_URL` | `https://yourdomain.com` (no trailing slash; built into the web app as the Socket.IO address) |
| `DEPLOY_ENABLED` | `true` |

Then delete `rms_deploy_key` from your machine.

### 7. Deploy

Push to `main`, or open **Actions → CI/CD → Run workflow**. When the run is green, open `https://yourdomain.com`.

A new Atlas database is empty. To load the demo data, run `npm run seed` from `server/` on a machine that can reach Atlas, with `MONGO_URI` set to the Atlas connection string. The seed **drops the database first**, so never run it against real data.

## Day-to-day

Run these on the server as the `deploy` user (`sudo -iu deploy`):

| Task | Command |
|---|---|
| Status | `pm2 status` |
| Logs | `pm2 logs rms-api` or `pm2 logs rms-web` |
| Restart | `pm2 restart rms-api` |
| Roll back | Re-run an earlier green run from the Actions tab |

Uploaded files are kept in `/var/www/rms/server/uploads` and survive deploys. Include that folder in your server backups.

## Notes

- Redis is optional. Leave `REDIS_URL` empty to run without the cache.
- Changing `APP_URL` needs a new build, because the value is compiled into the web app.
- The API runs as a single PM2 process. Socket.IO rooms and scheduled jobs live in that process, so do not switch it to cluster mode.

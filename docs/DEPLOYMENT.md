# Deployment guide — Ajay Jewellers ERP

Runs on one small Linux server with Docker: **MongoDB (replica set) + API + (web app) + Caddy (automatic HTTPS) + daily backups**.

> The Docker files in this repo were written without being built on a machine with Docker/internet. Do the first deployment on a test server (or a staging domain) and fix any small build issue before going live.

## 1. What you need
- A VPS: 2 vCPU, 4 GB RAM, 40 GB disk, Ubuntu 22.04/24.04 (any Indian region, e.g. Mumbai).
- A domain/subdomain (e.g. `erp.yourshop.in`) with an **A record** pointing to the server's IP.
- Ports **80 and 443** open. Nothing else needs to be public.

## 2. One-time setup
Use `git clone` on the server. Do not copy the folder of a Windows computer: its files have Windows line endings, and its `.env` belongs to that computer.
```bash
# does the server fit? MongoDB 7 needs a processor with AVX: on x86_64 the second line must not be 0
uname -m; grep -c avx /proc/cpuinfo; free -h; df -h /

curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER                      # then log out and in again
sudo ufw allow OpenSSH && sudo ufw allow 80,443/tcp && sudo ufw enable     # open 80 and 443 in the firewall of the cloud provider too

git clone -b Claude-code https://github.com/AKSoniWorld/ajay-erp.git && cd ajay-erp
cp .env.prod.example .env
sed -i "s|^JWT_ACCESS_SECRET=.*|JWT_ACCESS_SECRET=$(openssl rand -base64 48 | tr -d '\n')|" .env      # an own login key
nano .env                                          # DOMAIN, ACME_EMAIL, CORS_ORIGINS=https://<DOMAIN>, ADMIN_MOBILE, ADMIN_PASSWORD (letters and digits: Docker reads a $ as something else)

docker compose -f docker-compose.prod.yml --profile web up -d --build
docker compose -f docker-compose.prod.yml --profile web ps       # mongo, api, web, caddy, backup should be "running/healthy"
curl https://erp.yourshop.in/health                              # {"status":"ok","db":"up",…}
```
The address must lead to the server **before** the start, otherwise there is no certificate. The first admin is created from `ADMIN_MOBILE` / `ADMIN_PASSWORD` when there are no users yet.

**Bringing the records of another computer along.** Send everything that waits on phones and tills, then on the old computer:
```sh
docker compose -f docker-compose.prod.yml run --rm backup --once              # writes backups/ajay-….gz and backups/uploads-….tgz
scp backups/ajay-….gz backups/uploads-….tgz user@server:~/
```
and on the server, in `ajay-erp`:
```sh
sh scripts/restore.sh ~/ajay-….gz ~/uploads-….tgz                            # asks you to type RESTORE; replaces what is in the new database
```
Sign in with the numbers and passwords of the old computer. From then on enter nothing on the old one: they are two separate databases.

**After every change in `.env`** run `docker compose -f docker-compose.prod.yml up -d api` (`docker restart` does not read the file again). Optional lines may stay empty. Write notes on their own line: behind an empty value (`NAME=   # note`) Docker takes the note as the value. If the app says "The ERP server is not answering", look at `docker compose -f docker-compose.prod.yml logs --tail 30 api`: a wrong line in `.env` is named there in plain words.

## 3. First-day checklist (in the app / API)
1. Log in as the admin and **change the admin password** (`PATCH /users/:id`).
2. **Branches**: set name, address, **state** and **GSTIN**; mark an unregistered branch `gstRegistered: false` (it then issues bills of supply, no GST). Set printer tag size / language and the branch WhatsApp number.
3. **Rates** (admin): SALE rates for GOLD 24K/22K/18K and SILVER; EXCHANGE rate for GOLD 22K and SILVER (old metal); **MARKET** rate for GOLD 24K and SILVER (supplier settlements). Update them daily.
4. **Users**: owners (assigned to branches) and sales staff.
5. **Catalog**: categories (already seeded), products, opening stock per branch. Print tags and test-print on each branch's printer (`POST /print/tags/test`).
6. Customer WhatsApp number for the public catalog: `PUBLIC_WHATSAPP_DEFAULT` in `.env`.
Demo data (never in production): `SEED_DEMO=true docker compose -f docker-compose.prod.yml exec api node dist/seed.js`.

## 4. Backups and restore

The `backup` container (script: `docker/backup.sh`) makes one backup a day: a database dump and an archive of the product photos, written to `./backups/`.

**What it checks.** After every run it unpacks the dump completely to make sure that it is a whole, real database archive, and that the photo archive can be read back. A failed or damaged run is never kept and **never deletes anything**. After a good run it removes sets older than `BACKUP_KEEP_DAYS` (14), but always keeps the newest `BACKUP_MIN_KEEP` (3) whatever their age. After a failure it tries again in 15 minutes.

**How you know it works.**
- In the app, an admin sees **Backups & system** (menu) with the last good backup, and a red strip across the top of every page if backups fail or no good backup has been made for 36 hours.
- `docker compose -f docker-compose.prod.yml ps` shows the `backup` container as *unhealthy* when the last run failed.
- `cat backups/status.json` has the details.

**Keep a copy somewhere else.** A backup on the same disk is lost with the disk. Two options:
1. *Automatic*: use any S3-compatible storage (Backblaze B2, Wasabi, AWS). Put the `OFFSITE_*` values in `.env` and run `docker compose -f docker-compose.prod.yml --profile offsite up -d`. It copies the backups every 6 hours; a failed copy shows in the app.
2. *Manual*: copy `./backups/` to a pen drive or another computer every week.

**Encrypt (recommended if the copy leaves the shop).** Set `BACKUP_PASSPHRASE` in `.env` and restart the `backup` container. Every file is then AES-256 encrypted (`*.gz.enc`, `*.tgz.enc`). **Write the passphrase down and keep it safe: without it a backup cannot be opened.**

**Restore** (this replaces the current data):
```sh
# 1. look at what you have
ls -lh backups/
# 2. restore the database (and photos) from one backup set; it asks you to type RESTORE
BACKUP_PASSPHRASE=...   scripts/restore.sh backups/ajay-2026-12-01-030000.gz[.enc] backups/uploads-2026-12-01-030000.tgz[.enc]
```
The script first opens and checks the files and stops with "Nothing was changed" if the passphrase is wrong or a file is damaged. Then it restores and restarts the app.

**Test it once a month.** Restore the latest backup on a spare computer (or a second copy of the stack) and open a few recent bills. A backup you have never restored is only a hope.

## 5. Upgrading and rolling back
```bash
git pull
docker compose -f docker-compose.prod.yml run --rm backup --once      # a backup first
docker compose -f docker-compose.prod.yml --profile web up -d --build
docker compose -f docker-compose.prod.yml logs -f api      # watch for errors
```
Rollback: `git checkout <previous tag>` and run the `up -d --build` again; if data was damaged, restore that backup. Schema changes so far are additive, so no migration step is needed.

## 6. Security checklist
- Only 22/80/443 open; MongoDB is **not** published. SSH with keys only; disable password login.
- **MongoDB authentication** is not enabled in this compose file (the database is reachable only inside the Docker network). To add it: create a keyfile (`openssl rand -base64 756 > mongo-keyfile; chmod 400`), mount it, add `--keyFile` and `MONGO_INITDB_ROOT_USERNAME/PASSWORD`, and put the credentials in `MONGO_URI`. Recommended before storing real customer data.
- Rotate `JWT_ACCESS_SECRET` if it ever leaks (everyone is logged out). Use strong, unique passwords; owners and admins are the keys to the shop.
- Keep the server updated (`unattended-upgrades`) and rebuild images monthly (`docker compose pull && up -d --build`).
- Customer mobile numbers and purchase history are personal data: restrict who gets an account, and keep backups private/encrypted.

## 7. Monitoring
- Add `https://erp.yourshop.in/health` to an uptime monitor (UptimeRobot etc.).
- `docker compose -f docker-compose.prod.yml logs -f api` ; `docker stats` ; `df -h` (watch the disk — photos and backups grow).

## 8. Troubleshooting
| Symptom | Likely cause / fix |
|---|---|
| API restarts, "not master / transactions" errors | MongoDB replica set not initiated — `docker compose … logs mongo`; wait for the healthcheck or run `rs.initiate` in `mongosh`. |
| PDFs show "Rs." instead of ₹ | The font files are missing. PDFs use Noto Sans when it is installed (the Docker image installs it, or set `PDF_FONT_DIR`), otherwise Fira Sans from `apps/api/assets/fonts`. Copy that folder to the server together with `apps/api/dist`. |
| HTTPS certificate not issued | DNS A record wrong, or ports 80/443 blocked; check `docker compose … logs caddy`. |
| Dates/numbers off around midnight | The server runs in IST (`TZ=Asia/Kolkata`); financial-year numbering also uses IST. |
| Camera QR scan does not start | The page must be opened over HTTPS (Caddy does this) or localhost, and the browser's camera permission must be allowed. A handheld QR scanner works without the camera — it types the code like a keyboard. |
| Tag printing misaligned | Run `POST /print/tags/test`, switch the branch printer language (ESC/POS ↔ TSPL) and tag size. |

## 9. The app, the catalog and HTTPS
- The installable/offline app (service worker), the camera QR scanner and direct USB tag printing **only work over HTTPS** (or on `localhost`). The Caddy setup in `docker-compose.prod.yml` provides this; do not serve the app over plain HTTP.
- The public catalog is at `https://<your-domain>/catalog` (and `/catalog/<SKU>` for one piece). It needs no sign-in, shows no prices or quantities, and is rate-limited. Put the link on the shop's WhatsApp profile and social pages.
- After each upgrade, staff devices pick up the new app automatically the next time they open it online (the service worker updates quietly). If a device seems stuck on an old screen, close and reopen the app once while online.
- Every till device must open the app **once online** before it can be used offline (that is when it downloads the catalog and rates).

## 10. Hardware
- **QR scanning**: a USB/Bluetooth handheld scanner that types the code and presses Enter works as is (the New bill search box accepts `AJ:<SKU>`); phones and tablets can use the camera scanner in the app.
- **Tag printers**: 40×25 or 50×25 mm gap-sensor label printers. Set the size, language (ESC/POS or TSPL) and connection on the Branches screen. Try **Browser print** first; use **Direct USB** only on Chrome/Edge. Calibrate the label gap on the printer, then print a test tag.
- **Receipts and bills**: PDFs print from the browser on **A4 or A5** (A5 = half of A4; defaults set per branch, switchable per print). In the print dialog choose the matching paper and set scale to 100% ("actual size"), not "fit to page". For a thermal printer choose **80 mm**: install its driver, choose the 80 mm roll as paper and no margins.
- **Clock**: keep server and tills on the correct time (IST); bills, rate history and the day book use it.

## 11. First week
Run `docs/TEST_CHECKLIST.md` on the real server before the first customer bill. Keep the old billing method alongside for the first days. Check **Sync → Needs review** and the Admin overview every evening. Test a backup restore once (§4) before relying on backups.


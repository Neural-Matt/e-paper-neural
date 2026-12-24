# Deployment

## Linode: one server for the app and its database

What you need: a Linode with Ubuntu 24.04 (1 GB of memory is the smallest that is planned for), and a domain or subdomain. Sign-in needs HTTPS, and HTTPS needs a domain.

Setup, updates, backup and recovery are rehearsed by `deploy/rehearse.sh` on a throwaway Ubuntu. See the results and what is still untried in [backlog.md](backlog.md).

### 1. Before you start
1. In Linode, add your SSH public key when creating the server. Turn on Linode's own Backups service as a second safety net.
2. In your domain's DNS settings, add an **A record** that points to the server's IP address. HTTPS cannot start until this works.
3. If you use Linode's Cloud Firewall, allow ports 22, 80 and 443 only.

### 2. Publish a version
On GitHub: **Actions**, **Release**, **Run workflow**, and give a version such as `v1.0.0`. GitHub runs the tests, builds the app, rehearses a whole server, and publishes the file only if all of that works. The app is not built on the server, because 1 GB of memory is too little for that.

**Without GitHub Actions**, for example while the account is locked: on any 64-bit Linux computer (WSL counts) with Node 24, run `npm ci && bash deploy/package.sh v1.0.0`. Copy both files from `dist` to the server with `scp`, then in step 3 run `sudo titan-install-release titan-v1.0.0.tar.gz` in place of `sudo titan-update`.

### 3. Set up the server
```bash
ssh root@YOUR-SERVER-IP
git clone --depth 1 https://github.com/OWNER/REPOSITORY.git titan-setup
sudo titan-setup/deploy/setup-server.sh titan.example.com
sudo titan-update
```
The setup installs PostgreSQL and Caddy (which handles HTTPS), turns on the firewall and automatic security updates, adds swap space, creates its own secrets, and schedules the background work. It can be run again without losing anything.

**No domain yet?** Use the name Linode gives the server, such as `172-0-2-1.ip.linodeusercontent.com`. It already points there and can have HTTPS. To move to your own domain later, add the A record and run `setup-server.sh` again with the new name. Data and secrets are kept, but people have to sign in again.

### 4. Create your organisation
```bash
sudo grep TITAN_SETUP_CODE /etc/titan/titan.env
```
Open `https://titan.example.com/setup` and use that code. Then empty the code in the file and run `sudo systemctl restart titan`, so nobody else can create an organisation.

To bring over what is in your browser today: open the old site in that browser, download the JSON backup in Settings, then restore it in Settings on the new site.

### 5. Email
Linode often blocks the usual email ports on new accounts. Resend uses the web port, so it is not affected. Put `RESEND_API_KEY` and `NOTIFY_FROM` in `/etc/titan/titan.env` and restart. Until then, notifications appear only inside Titan, invitations have to be copied and sent by hand, and nobody can reset a password by email.

### 6. Copies of the backups away from the server
Titan backs up every 6 hours to `/var/backups/titan` and keeps 7 days. **If the server is lost, those are lost too**, so set up an outside copy:
1. On your own computer, install `age` and run `age-keygen -pq=false -o titan-backup-key.txt` (older versions do not need `-pq=false`; the server cannot use the newer kind of key). Keep that file somewhere safe, such as a password manager. Without it the copies cannot be opened.
2. Create a Linode Object Storage bucket and an access key.
3. On the server: `sudo rclone config --config /etc/titan/rclone.conf` (choose S3, then Linode), then `sudo chown root:postgres /etc/titan/rclone.conf && sudo chmod 640 /etc/titan/rclone.conf`.
4. In `/etc/titan/backup.env`, set `BACKUP_REMOTE=linode:BUCKET-NAME` and `BACKUP_PUBLIC_KEY=age1...` (the public half).
5. Run `sudo systemctl start titan-backup` and check: `journalctl -u titan-backup -n 5`.
6. In the bucket's settings, add a rule that deletes files after the time you want to keep them. Titan never deletes the outside copies.

Also keep a copy of `/etc/titan/titan.env` in your password manager. It holds the key that opens stored access keys for data connections.

## Looking after it

| To | Run |
|---|---|
| Install the newest version | `sudo titan-update` |
| Install one version | `sudo titan-update v1.0.1` |
| See whether it is healthy | `curl https://titan.example.com/api/health` |
| Read the app's log | `journalctl -u titan -n 100` |
| Back up now | `sudo systemctl start titan-backup` |
| Test the latest backup now | `sudo systemctl start titan-recovery-test; journalctl -u titan-recovery-test -n 5` |
| See what is scheduled | `systemctl list-timers 'titan-*'` |

An update backs up first. If the new version does not start, the previous one is put back.

**Monitoring:** point a free uptime monitor at `/api/health`. It answers with an error when the database fails, or when the background work has not run for 45 minutes.

## Recovery

**The data is damaged, but the server works:**
```bash
ls /var/backups/titan
sudo titan-restore /var/backups/titan/titan-YYYYMMDDTHHMMSSZ.dump --yes
```
The database being replaced is kept under another name, and the command prints it.

**The server is gone:** create a new one, repeat steps 1 and 3, and copy your saved `titan.env` to `/etc/titan/titan.env`. Then, on your own computer, open an outside copy and send the result to the server:
```bash
age -d -i titan-backup-key.txt titan-....tar.age | tar -x
scp titan-*.dump root@NEW-SERVER-IP:/root/
```
On the new server, run `sudo titan-restore /root/titan-....dump --yes`.

At most 6 hours of work can be lost, because that is the time between backups.

## Any other host
1. Create a PostgreSQL database. Its user must be allowed to create roles.
2. Run `DATABASE_URL=... npm run db:migrate`, and again before each later deployment.
3. Set the "Shared mode" variables from `.env.example`. Leave `TITAN_LOCAL_DB` off.
4. Deploy, then create your organisation at `/setup`.
5. Call `/api/cron/tick` every 5 to 15 minutes with the header `Authorization: Bearer <CRON_SECRET>`. Vercel's free plan calls it once a day, which is too seldom for escalation.
6. Turn on your database provider's backups and test a restore.

Never edit a migration that has been applied. Add a new file.

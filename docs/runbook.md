# Runbook & SLO Sheet (Doc ID D19, draft)

Owner: Theo (Release & SRE). Status: draft for Sprint 1; SLOs become binding at `9_OPERATE`.

## 1. Mini PC setup (spec §Server setup)

**Automated:** from a checkout of `main`, in PowerShell **run as administrator**:

```powershell
git clone https://github.com/aquilAAurum/SuperApp.git C:\superapp\repo
cd C:\superapp\repo
powershell -ExecutionPolicy Bypass -File tools\install-windows.ps1
```

`tools/install-windows.ps1` (safe to re-run; CI job "Windows install script" exercises it on every PR):

1. Installs Git, Node.js LTS (+ pnpm via corepack), Tailscale and NSSM with `winget`; `-WithAndroid` adds JDK 21 and Android Studio.
2. Downloads PocketBase (pinned version), verifies its SHA-256 against the release checksum, installs to `C:\superapp\pocketbase\`.
3. Copies `server/pb_migrations` and `server/pb_hooks`, runs `migrate up`.
4. Prompts for and creates the PocketBase superuser.
5. Registers the NSSM service `superapp-pocketbase`: automatic start, restart on failure, `127.0.0.1:8090` only, logs in `C:\superapp\pocketbase\logs`.
6. If Tailscale is signed in, runs `tailscale serve --bg --https=443 http://127.0.0.1:8090` and prints the phone's server URL. If not: run `tailscale up`, enable MagicDNS and HTTPS certificates in the Tailscale admin console, and re-run the script.

**Manual steps that stay manual:**

- **Owner account:** in the admin UI (`http://127.0.0.1:8090/_/`), create the owner in `users`.
- **Integrations (M6):** add Home Assistant, Jellyfin and Anthropic entries in `core_integrations` via the admin UI only. Never put these values in the repo or on the phone.
- **Windows:** disable sleep; BIOS "restore on AC power loss".
- **Tailscale at boot:** `tailscale up --unattended` (connects before anyone signs in; set 2026-11-28). `tailscale serve status` must still show `https://<pc>.<tailnet>.ts.net/ → 127.0.0.1:8090` after a restart.
- **Windows Update (no surprise restarts):** the mini PC runs **Windows 11 Home** (`Get-ComputerInfo` reports "Windows 10 Home" on 11). Home largely ignores the update policies under `HKLM:\SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate\AU` (set anyway on 2026-11-28: `AUOptions = 2` notify-only, `NoAutoRebootWithLoggedOnUsers = 1`). What works on Home:
  1. Settings → Network & Internet → the active connection → **Metered connection: On** (holds back most automatic update downloads).
  2. Settings → Windows Update → **Pause updates** (up to 5 weeks; renew).
  3. Windows Update → Advanced options → **Active hours** as wide as allowed.
  Install updates by hand at a quiet time (monthly at least), then check the services (below). If Windows restarts anyway, both services are Automatic and Tailscale is unattended, so Supra comes back on its own (verified after the overnight restart on 2026-11-28).
- **After any restart:** `Get-Service superapp-pocketbase, Tailscale`, `Invoke-RestMethod http://127.0.0.1:8090/api/health`, `tailscale serve status`.
- **Later deploys:** `powershell -ExecutionPolicy Bypass -File tools\deploy-server.ps1` (copies migrations and hooks, restarts the service).

### 1.1 Subapp updates (ADR-009)

One-time, on the mini PC, in Windows PowerShell **as Administrator** (deploy restarts the PocketBase service), from the SuperApp checkout on `main` after the PR is merged (`git switch main; git pull --ff-only`). PowerShell 7 (`pwsh`) is not needed:

```powershell
powershell -ExecutionPolicy Bypass -File tools\deploy-server.ps1          # installs the subapps hook and protected-bundle migration
powershell -ExecutionPolicy Bypass -File tools\sync-subapps.ps1           # first pull + copy now
powershell -ExecutionPolicy Bypass -File tools\sync-subapps.ps1 -Register # then every 15 minutes (scheduled task "Supra subapp sync")
```

The task runs as the signed-in user (uses the checkout's existing git credentials). Check it: Task Scheduler → *Supra subapp sync* → Last Run Result; PocketBase logs show `subapps.imported` / `subapps.import_rejected`. On the phone, Settings → Subapps shows each app's version and source; *Check for updates* pulls now.

### 1.2 Today projections (ADR-011)

Today's agenda items and glance cards are projected from Contacts and EatWell on every write, and also rebuilt in full within a minute of each PocketBase start, nightly at 00:07 local time, and on demand. The log line is `agenda.rebuilt` with counts. To rebuild now (e.g. after restoring a backup), sign in to the admin UI and run, with a superuser token:

```powershell
Invoke-RestMethod -Method Post -Uri http://127.0.0.1:8090/api/sa/agenda/rebuild -Headers @{ Authorization = "<superuser token>" }
```

Restarting the service (`Restart-Service superapp-pocketbase`) does the same.

### 1.3 Push notifications through ntfy (ADR-015)

`tools/install-windows.ps1` installs ntfy 2.38.3 (checksum-verified) and sets it up as follows:
- **Service:** `superapp-ntfy`, listening on `127.0.0.1:8091` only.
- **Phone access:** Tailscale Serve publishes it on the tailnet at `https://<this-pc>.<tailnet>.ts.net:8443`.
- **PocketBase:** told where ntfy is through `SUPRA_NTFY_URL` and `SUPRA_NTFY_PUBLIC_URL`.

Re-running the installer as Administrator is enough to add it to an existing mini PC.

**On the phone:**
1. Install **ntfy** from the Play Store.
2. In Supra, open **Settings → Notifications → Set up push**, then tap **Copy address**.
3. In ntfy, tap **+ → Subscribe to topic** and paste the address.
4. Back in Supra, tap **Send a test push**.

Each device has its own secret topic. Keep the address private: anyone on your tailnet who has it can read these pushes.

**Checks:**
- `Get-Service superapp-ntfy` shows Running.
- `tailscale serve status` lists port 8443.
- Logs are in `C:\superapp\ntfy\logs\ntfy.log`.
- PocketBase logs `notify.pushed` with device and sent counts, never the message text.

### 1.4 News digest (ADR-014)

Nothing to install: `deploy-server.ps1` adds the `digest_sources` migration and the digest hook. On the phone, **Settings → Digest → Add the Milford starter list**, then **Refresh now**. Each source shows *Working*, *No feed found* or *Failing* with the last error. The mini PC refreshes every 30 minutes from 07:00 to 22:00; PocketBase logs `digest.refreshed` with counts only. If a source keeps failing (Gannett often blocks feed readers), remove it or add another outlet's feed or YouTube channel.

## 2. Phone

1. Download the APK from the GitHub Release (or the CI `superapp-debug-apk` artifact) and install it (`adb install` or the Android installer).
2. First run: server URL `https://<minipc>.<tailnet>.ts.net`, sign in, the phone registers itself in `core_devices`.
3. **Keep Tailscale connected:** Android can drop the Tailscale VPN (seen after airplane mode on 2026-11-28). Turn on Settings → Network → VPN → Tailscale → **Always-on VPN**. If the header shows `Offline` while Wi-Fi works, open the Tailscale app first; queued changes are kept and sync when it reconnects.
4. **Installing builds:** `adb install -r app-debug.apk` updates in place (debug builds share one signing key since 7f1fc2b).
5. **Safe mode:** Settings → Safe mode, if a subapp misbehaves at start.

## 3. Health checks and SLOs (proposed)

| Signal | Check | SLO |
| :-- | :-- | :-- |
| Server reachable | `GET /api/health` (shell header, Diagnostics) | 99.5 % monthly while the phone is on the tailnet |
| Handshake time | Diagnostics → Apps | p95 < 500 ms |
| Rejected calls | Diagnostics → Error log | Investigated weekly |

## 4. Backups (HB-OPS-03)

- PocketBase scheduled backup nightly (admin UI → Settings → Backups).
- Task Scheduler job: encrypt the newest zip (e.g. `age` or 7-Zip AES-256) and copy it to the external drive and the off-site target **(target: open question, see roadmap)**. Keep 14 daily and 8 weekly.
- **Monthly restore test:** restore the newest backup into a scratch data dir, start PocketBase on another port, check `schema_info` and a known record. Record the date in D12.

## 5. Rollback

| Component | Procedure |
| :-- | :-- |
| Shell APK | Install the previous release APK (same signing key; Android keeps app data). |
| Server hooks/migrations | Stop service → restore the pre-deploy backup → deploy the previous release's `superapp-server-*.tar.gz` → start. |
| Subapp | Built-in subapps roll back with the APK. Server-installed bundles roll back in the App manager (M5). |

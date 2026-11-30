# D10 device check, 2026-11-29

- **Phone:** Pixel (owner), APK from `main` 9203a7f (CI run 46284462967)
- **Server:** mini PC updated with `git pull` + `tools\install-windows.ps1`
- **Run by:** Nick. Recorded by Claude acting as Russ.
- **Scope:** everything built since the Sprint 1 device run (sprint-1 D10, R-5 to R-13: M2 and M3 already PASS)

| # | Area | Check | Result | Follow-up |
| :-- | :-- | :-- | :-- | :-- |
| 1 | M3 | Tailscale off → Sync centre | **PASS**: header shows Offline; Sync centre hint confirmed | |
| 2 | M3 | Needs attention → Edit | Skipped | Next run |
| 3 | M4 S1 | Apps → On this phone → Netflix | **PASS** | M4 acceptance criterion met |
| 4 | M4 S1 | Revoke ends the session | **PASS** | |
| 5 | M4 S2 | Location consent + Android prompt | Not run: no real app asks yet | Use Settings → Diagnostics → Bridge test apps → Hello → *Where am I?* |
| 6 | M4 S2 | Phone contacts consent | Not run: no real app asks yet, and Hello has no contacts button | Runs with the first app that declares `device.contacts.read` |
| 7 | M4 S3 | Test notification: app name, lock screen, tap | Tap opens Supra: **PASS**. Arrived silent: **FAIL** (the test used the silent `status` channel). Full text on the lock screen: **FAIL** (T-48) | Silent: fixed; the test is now a nudge. **Re-test PASS.** Lock screen: accepted as is (F-2) |
| 8 | M4 S3 | Quiet hours hold a nudge | **FAIL as tested**: the Settings test notification ignored quiet hours (status channel, no policy) | Fixed: the Settings test now follows quiet hours and says when it will arrive. **Re-test PASS** |
| 9 | M4 S3 | ntfy push | Skipped | Next run (runbook §1.3) |
| 10 | M4 S4 | Photo pick + upload | Not run: no real app uses it yet | Hello → *Pick and upload* |
| 11 | M4 S4 | Share out | Not run | Hello → *Share* |
| 12 | M4 S4 | Share in → "Share to…" | **PASS** | |
| 13 | R1 | Time to exit < 15 s | **PASS** | R1 exit criterion met |
| 14 | R1 | Cold start | **~3 s** | Baseline for R3 (cached Today snapshot, I-9) |
| 15 | R1 | No sideways scroll, week paging, person tap | **PASS** | |
| 16–18 | R2 S1 | Contact sheet, hand-offs, log touch | **PASS** | R2 S1 accepted |
| 19 | R2 S1 | Swipe resolves a task | Resolves: **PASS**. No vibration: **FAIL** | Tick raised to medium. Re-test: no vibration because the phone's haptics are off (phone setting); accepted |
| 20 | R2 S1 | Vertical scroll and edge Back unaffected | **PASS** | |
| 21–22 | EatWell | Health Connect consent and data; Health on Today | **PASS** | EW-5 met |
| 23 | Contacts | Card channels open in < 1 s | **PASS** | K2 met |
| 24 | Contacts | Email from the chosen account | **FAIL**: Gmail links open the web version and send from the default account; Outlook web asks to sign in | Re-test (0.4.1): Gmail opened through the app chooser; Outlook did not open (`ms-outlook://`). Nick: the chooser is adequate for both, so 0.4.2 uses it for every account (F-3) |
| 25 | Contacts | Reach-out Off | **PASS** | |
| 26 | Contacts | Back one card | **PASS** | |
| 27 | Contacts | Teams | Not built: no Teams option | Spike S3 still open |
| 28 | Updates | Publish → update on the phone | Skipped | Next run |

## Findings

- **F-1 (fixed, re-test):** the Settings test notification used the silent `status` channel and bypassed quiet hours (#7, #8). It now posts as a nudge through `deliveryTime`; e2e covers the held case.
- **F-2 (accepted, T-48):** Nick decided 2026-11-29 to leave it as is; the phone's lock-screen setting governs. the lock screen shows the full text. The local-notifications plugin posts with `VISIBILITY_PRIVATE` and no public version, so Android redacts it only when the phone's *Sensitive notifications* setting is off. App-set channel lock-screen visibility is ignored by Android. Options: (a) turn off sensitive content on the lock screen in Android (affects every app); (b) an in-repo Kotlin notification poster that sets a redacted `setPublicVersion` ("Supra: New update. Unlock to see it."), so Supra is always redacted. ADR-015 #5 promises (b).
- **F-3 (closed with Contacts 0.4.2, Nick's decision):** every account opens through `mailto:` and Android's app chooser; the card says which app to pick and which From to set. `ms-outlook://` (0.4.1) did not open the Outlook app and was removed from the allowlist. sending from a chosen account fails (#24), the central risk named in ADR-007 and PRD SA-2026-007 §4.4. The fallback ladder applies: open the mail **app** (Gmail for Google identities via `mailto:`, the Outlook app via `ms-outlook://compose`) with the right account shown on the button and a reminder to check *From*. Neither app lets another app force the sending account.
- **F-4 (closed):** the tick is now medium; on this phone haptics are turned off in Android settings, which silences it by design.

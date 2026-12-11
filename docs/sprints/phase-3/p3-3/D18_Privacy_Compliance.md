# Sprint P3-3 Privacy, Safety & Compliance Review: EatWell v2 (D18)

- **Doc ID:** D18 (Privacy & Compliance) · **Producer:** Priya (`gemini-antigravity`) · **Date:** 2026-12-08 (EST)
- **Scope:** [`SA-2026-019`](../../../features/SA-2026-019_EatWell_v2.md) (`subapps/eatwell` `1.0.0`, Open-Meteo Air Quality `core_air_quality`, `core_training_day`, timestamped gut health & GI export, electrolyte/nutrient targets).

---

## 1. Data Inventory Delta (Promote to `THREAT_MODEL.md §D` at P3-3 Kickoff)

| Collection / Store | Data Held | Owner / Access | Retention | Leaves Mini PC? |
| :--- | :--- | :--- | :--- | :--- |
| `core_training_day` | Numerical Stride daily summary (`active_kcal`, `session_kind`, `recovery_state`, `protein_g_per_kg`, `sleep_q`, `sleep_min`, `tomorrow_long_run_min`) | Server-derived read-only (`OWNER` read, `null` client write) | Rolling / synced | **No** |
| `core_air_quality` | Local Milford/rounded `0.01°` US AQI, PM2.5, tree/grass/weed pollen, mold, barometric pressure & 24h delta | Server-derived read-only (`OWNER` read, `null` client write) | 90 days | Outbound GET sends **only rounded `0.01°` lat/lon** to fixed `air-quality-api.open-meteo.com` (zero PII, zero API key) |
| `eatwell_symptoms` *(extended)* | Multiple timestamped daily gut events, Bristol 1–7, expanded symptoms, meds/stress chips, environmental snapshot | Owner-only (`/api/sa/ops`, SQLCipher mirror) | Until owner deletes (14-day soft-delete restore) | **No** (unless owner explicitly triggers GI Clinician Export) |

---

## 2. Clinical & Nutritional Safety Disclaimers (`T-116`)

1. **Gut Correlation & Red-Flag Disclaimer:** Multi-window food/pollen/pressure/run correlation insights MUST explicitly state they are observational patterns from personal logs, **not medical diagnosis**. Display calm clinician guidance: *"Not medical advice — consult a healthcare professional for persistent changes, severe pain, fever, or blood in stool."*
2. **Nutrient & Electrolyte Guidance:** Sodium sweat headroom, sugar/fiber caps, and electrolyte drink summaries are general sports-nutrition defaults configurable by the owner, not individualized medical prescriptions (especially for owners with hypertension or kidney conditions).
3. **Open-Meteo Attribution & Licence:** Open-Meteo Air Quality non-commercial / CC-BY 4.0 data is suitable for personal self-hosted use; display `"Air quality & pollen: Open-Meteo"` attribution in Weather/EatWell sources.

**Verdict:** **APPROVED** for Sprint P3-3 Pre-Sprint gate (`Priya`, `gemini-antigravity`, 2026-12-08).

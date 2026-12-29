# Architecture

## Overview

Mobile-only nutrition app with static frontend and a local Node.js API server for food image analysis.

## User Flow — Food Scan

```
Auto mode:
  mode → photo → analyze → results (facts table + BMI)

Manual mode:
  mode → photo → AI estimates ALL plate items
  → user edits names/grams → Confirm
  → calculate nutrition → results (item sugar + facts table + BMI)
```

## Page Structure

```
index.html          → landing, links to scan.html
scan.html           → camera → preview → analyze → results
```

## Server

```
server/index.js
  ├── GET  /api/health
  ├── POST /api/analyze-food
  └── static files from project root
```

### Analyze modes

| Mode | Trigger | Behavior |
|------|---------|----------|
| `mock` | Default when no `GEMINI_API_KEY` | Returns random sample nutrition data |
| `gemini` | `GEMINI_API_KEY` set or `ANALYZE_MODE=gemini` | Gemini Vision analyzes image |

## Decisions Log

| Date | Decision | Rationale |
|------|----------|-----------|
| 2026-08-12 | Mobile-only, no desktop layout | Owner requirement |
| 2026-08-12 | Node.js local server for API | Owner choice; keeps API keys off frontend |
| 2026-08-12 | Gemini Vision for food analysis | User asked agent to choose; free tier available |
| 2026-08-12 | Mock mode default | Works immediately without API key |
| 2026-08-12 | Bilingual UI (FA + EN) on scan page | Owner preference |
| 2026-08-23 | Nutrition Facts table + per-item sugar + BMI on results | Owner request; BMI is client-only, not medical diagnosis |
| 2026-10-26 | Trilingual UI (FA / EN / AR) with one language at a time | Owner request; preference stored in localStorage |
| 2026-12-29 | Git coach connection uses shared Supabase tables | Athlete phone and coach laptop must see the same request, accept, and roster |
| 2026-12-29 | Git specialized diet cycle uses the same shared store | Coach desk must see a diet request sent from another device |
| 2026-12-29 | Specialized diet orders store a unique id and profile snapshot | Athlete and coach must see the same order status and the info needed to write the plan |
| 2026-12-29 | Coach desk shows diet order dates, deadline, delay, accept, and reject reason | Coach must manage new and in-progress orders without changing the current desk layout |

## Data stores

- Local Node keeps accounts, sessions, coach links, and purchases in `server/data/app.json`
- GitHub Pages has no Node process. Coach catalog already uses Supabase table `coaches`
- Git accounts, profile names, coach-athlete connection, and specialized diet requests now use Supabase tables `app_users`, `app_sessions`, `coach_capacity`
- Browser calls security-definer RPCs in `js/db.js`. Password hashes stay off public table reads
- Schema for that shared store: `server/supabase-app.sql`
- Later main server should keep the same Supabase tables and put Node in front of them

## Security Notes

- API keys live in `server/.env` only — never in frontend
- Camera requires HTTPS or localhost
- Max upload 8MB
- Frontend uses the Supabase publishable key only. Never put the service role key in `js/config.js`

## Future (not built yet)

- User accounts / meal history
- Framework migration (React Native / PWA)
- Persian-only mode toggle

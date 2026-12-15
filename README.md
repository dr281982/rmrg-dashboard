# RMRG Sub-Hand Receipt & Shortage Dashboard (web edition)

Robinson Mission Readiness Group L.L.C. — *Readiness isn't luck. It's a system.*

A browser version of an RMRG tracker and executive dashboard, built to the RMRG Tracker and Dashboard Standard and hosted on GitHub Pages.

## What's in the folder
| Path | Purpose |
|---|---|
| `index.html` | Dashboard, Hand Receipt Tracker, Executive Summary, Dashboard Guide, Instructions, Data Dictionary, Cleaning Log, Pre-Flight Check, Change Log |
| `js/calc.js` | Calc engine (the web version of the Dash Calc sheet / DAX measures) and the in-browser cleaning step (the web version of Power Query) |
| `data/tracker.csv` | Notional sample data (240 lines, Pinewater Sustainment Battalion — fictional) |
| `data/tracker_template.csv` | Blank template, headers only |
| `data/raw_export_sample.csv` | A deliberately messy export, to show the cleaning step |
| `data/cleaning_log.json` | Stage A cleaning log for the sample |
| `assets/` | RMRG logos (horizontal and square) |

## Publish on GitHub Pages
Settings → Pages → Deploy from a branch → `main` / `(root)` → Save. The site appears at `https://<username>.github.io/<repository>/` in a few minutes.

## Client data
Never commit client data. On a free GitHub plan a Pages site is public. Clients open the site and use **Load tracker CSV**; the file is cleaned and shown in their browser only and is never uploaded.

## Verification (v1.0, 14 Dec 2026)
- Stage A: 17 cleaning checks, 244 raw rows → 240 clean, zero residuals.
- Stage B: every KPI calculated independently in Python and by `calc.js`; 0 differences (all data, Charlie Co filter, FSC + Requisition filter, empty set).
- Aging boundaries 30/60/90 tested; reconciliation checks all OK.

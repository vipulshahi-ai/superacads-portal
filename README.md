# SuperAcads portal

The SuperAcads portal helps our students find programs and contests, see the days left to act, and track their progress.

**Phase 1 (this code):** a public calendar of 40 events with the days left, a page for each event with a playbook, and a Google Sheet as the database.

## How the parts fit

```
Google Sheet "SuperAcads DB"  (private: faculty mentors only)
 ├─ Events, Stages ─────► Apps Script web app ──JSON──► Calendar website (GitHub Pages, docs/)
 └─ Students, Registrations, CheckIns and other tabs     (never leave the sheet)

content/*.csv ──► docs/data/events.json   (saved copy: the website uses it when the sheet is not reachable)
```

The Google Sheet is the source of truth. The CSV files in `content/` only seed a new sheet.

## Start here

Follow [SETUP.md](SETUP.md). It takes about 30 minutes.

## Folders

| Folder | What is inside |
| --- | --- |
| `docs/` | The website. GitHub Pages serves this folder. |
| `docs/events/` | Playbooks: one Markdown file per event, named after its `event_id`, for example `gsoc.md`. |
| `content/` | Seed data: `events.csv` and `stages.csv`. |
| `apps-script/` | The Google Apps Script code for the sheet. |
| `sheet/` | The Excel file for the first copy of the sheet, and the script that builds it. |
| `scripts/` | Build and check scripts for the data. |
| `tests/` | Automatic tests. |

## Everyday jobs

| Job | How |
| --- | --- |
| Change a date | Edit the Stages tab. The website shows it on the next page load. |
| Add an event | Add a row in Events, then its rows in Stages. Click **SuperAcads > Check the data**. |
| Hide an event | Set `status` to `hidden` in Events. |
| Add a playbook | Add `docs/events/(event_id).md`. Write short steps in simple English. |

## Days-left colours

| Days left | Colour |
| --- | --- |
| 0 to 3 | Red: "Apply now" |
| 4 to 7 | Orange |
| 8 to 30 | Yellow |
| More than 30 | Green |
| Not open yet | Grey |
| Closed | Grey, under "Show closed" |

A dashed border means an expected date: our guess from last year's pattern.

## For developers

You need Node 20 or later. There are no packages to install.

| Command | What it does |
| --- | --- |
| `npm test` | Runs all tests, including Code.gs with stand-ins for the Google services. |
| `npm run check` | Checks the CSV files and that `docs/data/events.json` is up to date. |
| `npm run build` | Rebuilds `docs/data/events.json` from the CSV files. |
| `npm run template` | Rebuilds `sheet/superacads-db.xlsx` (needs Python 3 and openpyxl). |
| `npm run serve` | Serves the website at http://localhost:8000. |

The tabs, columns and dropdown lists are defined once, in `apps-script/Code.gs`. The tests and the Excel template read them from there.

## Rules

- No student data in this repo. Student data lives only in the Google Sheet.
- No passwords, API keys or tokens in this repo or in the sheet. Keys go in Apps Script Script Properties.
- The website writes text only with `textContent` and opens only `https` links.

## Roadmap

| When | What |
| --- | --- |
| Phase 1, weeks 1 and 2 | Repo, sheet, events feed, calendar with days left, event pages. **Done.** |
| Phase 1, week 3 | Sign-up form, registration tracker, daily digest email. |
| Phase 1, week 4 | Test with 20 students. |
| Later phases | Weekly check-ins, mentors, feedback, help tickets, points and the contest tracker. |

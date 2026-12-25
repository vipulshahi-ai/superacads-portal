# SuperAcads portal

The SuperAcads portal helps our students find programs and contests, see the days left to act, and track their progress.

**Phase 1 (this code):** a public calendar of 40 events with the days left, a page for each event with a playbook, and a Google Sheet as the database. Students join, then track each event on **My events**: Interested, Registered, Applied, then Selected or Not selected.

Students sign in with their university email. The first time, the portal emails them a first password, and then they choose their own (see [SETUP.md](SETUP.md), step 5).

## How the parts fit

```
Google Sheet "SuperAcads DB"  (private: faculty mentors only)
 ├─ Events, Stages ──────────► Apps Script web app ──JSON──► Calendar and event pages (anyone)
 ├─ Students, Registrations ◄─► Apps Script web app ◄─────► Join and My events (each student sees only their own rows)
 ├─ Logins                     (hidden: scrambled password codes, used only by the script)
 ├─ Funnel                     (fills itself: students per event at each step, for mentors)
 └─ CheckIns and other tabs    (never leave the sheet)

content/events.csv, stages.csv ──► docs/data/events.json     (saved copy: the website uses it when the sheet is not reachable)
content/resources.csv ─────────► docs/data/resources.json  (Resources page: lives only on GitHub, not in the sheet)
```

The Google Sheet is the source of truth. `events.csv` and `stages.csv` only seed a new sheet. The resource library is different: it lives only on GitHub.

## Start here

Follow [SETUP.md](SETUP.md). It takes about 30 minutes.

## Folders

| Folder | What is inside |
| --- | --- |
| `docs/` | The website. GitHub Pages serves this folder. |
| `docs/events/` | Playbooks: one Markdown file per event, named after its `event_id`, for example `gsoc.md`. |
| `docs/templates/` | Templates that students copy: one Markdown file per template, named after its `resource_id`. |
| `content/` | Seed data: `events.csv` and `stages.csv`. Also `resources.csv`, the resource library. |
| `apps-script/` | The Google Apps Script code: `Code.gs` (tabs, events feed, menu), `Portal.gs` (sign-up, tracker, sessions) and `Login.gs` (passwords). |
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
| Add a resource | Add a row in `content/resources.csv`. Open the link first to check it. Run `npm run build` and commit. |
| Add a template | Add a row with kind `template` and no link. Add `docs/templates/(resource_id).md`. Run `npm run build` and commit. |
| Give a student a mentor or a level | Edit `mentor_email` or `level` in Students. Students cannot change these. |
| See who is at which step | Open the Funnel tab. |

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
| `npm test` | Runs all tests, including the Apps Script code with stand-ins for the Google services. |
| `npm run dev` | Runs the whole portal at http://localhost:8787 with a pretend sheet in memory. Open `/dev/sign-in?email=student@example.com` to sign in as a test student, or use the real sign-in and read the emails at `/dev/outbox`. |
| `npm run check` | Checks the CSV files and that the JSON files in `docs/data/` are up to date. |
| `npm run build` | Rebuilds the JSON files in `docs/data/` from the CSV files. |
| `npm run template` | Rebuilds `sheet/superacads-db.xlsx` (needs Python 3 and openpyxl). |
| `npm run serve` | Serves the website at http://localhost:8000. |

The tabs, columns and dropdown lists are defined once, in `apps-script/Code.gs`. The tests and the Excel template read them from there.

## Rules

- No student data in this repo. Student data lives only in the Google Sheet.
- No passwords, API keys or tokens in this repo or in the sheet. Keys go in Apps Script Script Properties.
- The website writes text only with `textContent` and opens only `https` links.
- The sheet never holds a password, only salted hashes made with `PASSWORD_SECRET`, a key in Script Properties.
- A session token proves who a student is. Apps Script signs it with `SESSION_SECRET`, a key that never leaves Script Properties.

## Roadmap

| When | What |
| --- | --- |
| Phase 1, weeks 1 and 2 | Repo, sheet, events feed, calendar with days left, event pages. **Done.** |
| Phase 1, week 3 | Join form and registration tracker and sign-in (**built**). Daily digest email. |
| Resource library | Courses, practice, guides, tools and templates on the Resources page. **Done.** |
| Phase 1, week 4 | Test with 20 students. |
| Later phases | Weekly check-ins, mentors, feedback, help tickets, points and the contest tracker. |

# Set up the SuperAcads portal

This takes about 30 minutes. You need a Google account and this GitHub repo.

```
Step 1  Make the Google Sheet         (5 min)
Step 2  Add the script                (10 min)
Step 3  Publish the web app           (5 min)
Step 4  Turn on the website           (5 min)
Step 5  Test Join and My events       (5 min)
Step 6  Keep the dates fresh          (15 min every week)
```

## Step 1. Make the Google Sheet

1. Download [sheet/superacads-db.xlsx](sheet/superacads-db.xlsx). On GitHub, open the file and click the download button.
2. Open [sheets.new](https://sheets.new). A blank sheet opens.
3. Click **File > Import > Upload** and pick the file.
4. Choose **Replace spreadsheet**. Click **Import data**.
5. Name the sheet **SuperAcads DB**.
6. Share it only with faculty mentors. Students never get access to this sheet.

You now have 15 tabs. Events and Stages hold 40 events and 68 dates. The ReadMe tab explains every tab.

## Step 2. Add the script

1. In the sheet, click **Extensions > Apps Script**.
2. Delete the code in `Code.gs`. Paste all of [apps-script/Code.gs](apps-script/Code.gs). Click **Save**.
3. Click **+** next to **Files**. Pick **Script**. Name it `Portal`. Delete its code and paste all of [apps-script/Portal.gs](apps-script/Portal.gs). Click **Save**.
4. Click **Project Settings** (the gear on the left). Tick **Show "appsscript.json" manifest file in editor**.
5. Go back to the **Editor**. Open `appsscript.json`. Replace its text with [apps-script/appsscript.json](apps-script/appsscript.json). Click **Save**.
6. Go back to the sheet and reload the page. A **SuperAcads** menu appears.
7. Click **SuperAcads > Set up tabs**. The first time, Google asks for permission:
   - Click **Continue** and pick your account.
   - You may see "Google hasn't verified this app". This is normal for your own script. Click **Advanced**, then **Go to (your project name)**, then **Allow**.
8. Click **SuperAcads > Check the data**. It says **No problems found**.

"Set up tabs" adds dropdowns, header notes, one days_left formula and the Funnel tab. It sets the sheet to India time. It never deletes your rows, so you can run it again at any time.

The Funnel tab counts students per event at each step: Interested, Registered, Applied, Selected, Not selected and Stopped. It fills itself. Do not type in it.

## Step 3. Publish the web app

The web app sends the events to the website. It also saves each student's profile and tracker, and shows each student only their own rows.

1. In Apps Script, click **Deploy > New deployment**.
2. Click the gear next to **Select type**. Pick **Web app**.
3. Set **Execute as: Me** and **Who has access: Anyone**.
4. Click **Deploy**. Copy the **Web app URL**. It ends with `/exec`.
5. Open that URL with `?route=events` at the end. You see JSON with events and stages. Check that no student data shows.
6. Put the URL in [docs/portal-config.json](docs/portal-config.json) as `events_api_url`, and commit.

When you change the code later, click **Deploy > Manage deployments**, click the pencil, pick **Version: New version**, and click **Deploy**. The URL stays the same. Until you do this, the website keeps using the old code.

If you only see "Anyone within (your university)", your university blocks public web apps. Then keep this sheet in a personal Gmail account, or let the website use its saved copy of the dates.

## Step 4. Turn on the website

1. Open the repo on GitHub. Click **Settings > Pages**.
2. Under **Build and deployment**, pick **Deploy from a branch**. Pick **main** and **/docs**. Click **Save**.
3. Wait 1 to 2 minutes. The site appears at `https://(your-username).github.io/superacads-portal/`.

GitHub Pages works for a private repo only on a paid plan (GitHub Pro, Team or Enterprise). On the free plan, make the repo public first: **Settings > General > Danger Zone > Change visibility**. The repo holds no student data and no secrets, so it is safe to make public.

## Step 5. Test Join and My events

Student sign-in opens once we pick the login method. Until then, faculty can test the student pages with a test sign-in link.

1. Click **SuperAcads > Make a test sign-in link**. Type a test email. Your own email works.
2. Click **Open My events**. The link signs in as that email for 1 day. Do not share it.
3. Fill the Join form. Then track an event and change its status.
4. Look at the sheet. The Students and Registrations tabs have the new rows, and the Funnel tab counts them.
5. Delete the test rows from Students and Registrations when you finish.

Before students join, set `STUDENT_EMAIL_DOMAINS` in Script Properties (see the table below), so only university emails can join.

## Step 6. Keep the dates fresh (every week)

1. Open the Stages tab. Click **Data > Create filter view** and sort by `closes_on`.
2. For each date in the next 60 days, open its `source_link` and check the date.
3. Fix the date if it changed. Set `date_status` to **official** once the event's own site shows the date. Set `checked_on` to today.
4. The website shows your change on the next page load.

## Optional: add new events from GitHub

1. Add rows to `content/events.csv` and `content/stages.csv`. Run `npm run build` and `npm test`. Commit.
2. In the sheet, click **SuperAcads > Add new events from GitHub**. It adds only the events and stages that the sheet does not have. It never changes rows that are already in the sheet.

A private repo needs a token for this:

1. On GitHub, make a **fine-grained personal access token**. Give it this repo only, with **Contents: Read-only**.
2. In Apps Script, click **Project Settings > Script Properties > Add script property**. Name: `GITHUB_TOKEN`. Value: the token.

## Script Properties

| Name | What it holds | When you need it |
| --- | --- | --- |
| `STUDENT_EMAIL_DOMAINS` | The email domains that can join, with commas between them. Example: `college.example` | Before students join. Empty means any email can join. |
| `SESSION_SECRET` | The key that signs sign-in sessions | Never type it. The script makes it the first time. Delete it to sign every student out. |
| `SITE_URL` | The website address, for test sign-in links | Only if the website moves |
| `GITHUB_TOKEN` | A read-only GitHub token | Only for "Add new events from GitHub" with a private repo |
| `SEED_BASE_URL` | Where the CSV files live | Only if the repo moves or changes its name |

## For developers: clasp

You can push the script from your computer with [clasp](https://github.com/google/clasp) instead of copy and paste.

1. Copy `.clasp.json.example` to `.clasp.json`. Paste the Script ID from **Project Settings**.
2. Run `clasp push`.

Git ignores `.clasp.json`, so it never reaches the repo.

## Safety rules

- Never type passwords, API keys or tokens in the sheet or in the repo. Keys go in Script Properties.
- Never put student data in the repo.
- Anyone can read the Events and Stages tabs through the web app. A student sees only their own profile and Registrations rows, after sign-in. The other tabs never leave the sheet.
- Students can change their own profile and tracker. Only faculty can change a student's level or mentor.

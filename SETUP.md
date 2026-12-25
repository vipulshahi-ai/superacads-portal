# Set up the SuperAcads portal

This takes about 30 minutes. You need a Google account and this GitHub repo.

```
Step 1  Make the Google Sheet      (5 min)
Step 2  Add the script             (10 min)
Step 3  Publish the events feed    (5 min)
Step 4  Turn on the website        (5 min)
Step 5  Keep the dates fresh       (15 min every week)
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
3. Click **Project Settings** (the gear on the left). Tick **Show "appsscript.json" manifest file in editor**.
4. Go back to the **Editor**. Open `appsscript.json`. Replace its text with [apps-script/appsscript.json](apps-script/appsscript.json). Click **Save**.
5. Go back to the sheet and reload the page. A **SuperAcads** menu appears.
6. Click **SuperAcads > Set up tabs**. The first time, Google asks for permission:
   - Click **Continue** and pick your account.
   - You may see "Google hasn't verified this app". This is normal for your own script. Click **Advanced**, then **Go to (your project name)**, then **Allow**.
7. Click **SuperAcads > Check the data**. It says **No problems found**.

"Set up tabs" adds dropdowns, header notes and one days_left formula. It sets the sheet to India time. It never deletes your rows, so you can run it again at any time.

## Step 3. Publish the events feed

1. In Apps Script, click **Deploy > New deployment**.
2. Click the gear next to **Select type**. Pick **Web app**.
3. Set **Execute as: Me** and **Who has access: Anyone**.
4. Click **Deploy**. Copy the **Web app URL**. It ends with `/exec`.
5. Open that URL with `?route=events` at the end. You see JSON with events and stages. Check that no student data shows.
6. Put the URL in [docs/portal-config.json](docs/portal-config.json) as `events_api_url`, and commit.

When you change the code later, click **Deploy > Manage deployments**, click the pencil, pick **Version: New version**, and click **Deploy**. The URL stays the same.

If you only see "Anyone within (your university)", your university blocks public web apps. Then keep this sheet in a personal Gmail account, or let the website use its saved copy of the dates.

## Step 4. Turn on the website

1. Open the repo on GitHub. Click **Settings > Pages**.
2. Under **Build and deployment**, pick **Deploy from a branch**. Pick **main** and **/docs**. Click **Save**.
3. Wait 1 to 2 minutes. The site appears at `https://(your-username).github.io/superacads-portal/`.

GitHub Pages works for a private repo only on a paid plan (GitHub Pro, Team or Enterprise). On the free plan, make the repo public first: **Settings > General > Danger Zone > Change visibility**. The repo holds no student data and no secrets, so it is safe to make public.

## Step 5. Keep the dates fresh (every week)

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
- The website reads only the Events and Stages tabs. Students, Registrations and the other tabs never leave the sheet.

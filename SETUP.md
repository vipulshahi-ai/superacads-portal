# Set up the SuperAcads portal

This takes about 30 minutes. You need a Google account and this GitHub repo.

**Use your university Google account for every step.** Students get their password emails from the account that publishes the web app.

```
Step 1  Make the Google Sheet         (5 min)
Step 2  Add the script                (10 min)
Step 3  Publish the web app           (5 min)
Step 4  Turn on the website           (5 min)
Step 5  Test Join and My events       (5 min)
Step 6  Keep the dates fresh          (15 min every week)
Step 7  Check students' work          (10 min every week)
```

## Step 1. Make the Google Sheet

1. Download [sheet/superacads-db.xlsx](sheet/superacads-db.xlsx). On GitHub, open the file and click the download button.
2. Open [sheets.new](https://sheets.new). A blank sheet opens.
3. Click **File > Import > Upload** and pick the file.
4. Choose **Replace spreadsheet**. Click **Import data**.
5. Name the sheet **SuperAcads DB**.
6. Share it only with faculty mentors. Students never get access to this sheet.

You now have 16 tabs. Events and Stages hold 40 events and 68 dates. The ReadMe tab explains every tab.

## Step 2. Add the script

1. In the sheet, click **Extensions > Apps Script**.
2. Delete the code in `Code.gs`. Paste all of [apps-script/Code.gs](apps-script/Code.gs). Click **Save**.
3. Click **+** next to **Files**. Pick **Script**. Name it `Portal`. Delete its code and paste all of [apps-script/Portal.gs](apps-script/Portal.gs). Click **Save**.
4. Add two more script files the same way: `Login` with all of [apps-script/Login.gs](apps-script/Login.gs), and `Work` with all of [apps-script/Work.gs](apps-script/Work.gs). Click **Save**.
5. Click **Project Settings** (the gear on the left). Tick **Show "appsscript.json" manifest file in editor**.
6. On the same page, go to **Script Properties** and click **Add script property**. Name: `STUDENT_EMAIL_DOMAINS`. Value: the part after @ in your students' emails. For two endings, put a comma between them: `college.example, old.college.example`. Click **Save script properties**. Students cannot sign in without this.
7. Go back to the **Editor**. Open `appsscript.json`. Replace its text with [apps-script/appsscript.json](apps-script/appsscript.json). Click **Save**.
8. Go back to the sheet and reload the page. A **SuperAcads** menu appears.
9. Click **SuperAcads > Set up tabs**. The first time, Google asks for permission:
   - Click **Continue** and pick your account.
   - You may see "Google hasn't verified this app". This is normal for your own script. Click **Advanced**, then **Go to (your project name)**, then **Allow**. The script asks to send email as you, for the password emails. It also asks to run when you are not there, for the daily GitHub check.
10. Click **SuperAcads > Check the data**. It says **No problems found**.
11. Click **SuperAcads > Turn on the daily GitHub check**. Do this once.

"Set up tabs" adds dropdowns, header notes, one days_left formula, and the Funnel, Progress and Programs tabs. It sets the sheet to India time. It never deletes your rows, so you can run it again at any time.

The Funnel tab counts students per event at each step: Interested, Registered, Applied, Selected, Not selected and Stopped. It fills itself. Do not type in it. The Progress tab has one row per student (see step 7). The Programs tab has one row per student and program: name, roll number, program, status, proof link, email and mobile number.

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

Do this after the website has the web app URL (step 3).

1. Open the website and click **Join**. Click **Email me a first password** and type your university or college email.
2. Open the email. Sign in with the first password. Then choose your own password.
3. Fill the Join form and pick a status for one program. Then change that status in My events.
4. Look at the sheet. The Students and Registrations tabs have the new rows, and the Funnel tab counts them.
5. Ask one student to do the same. This checks that the emails reach student mailboxes.
6. In My events, open **Add work or a recognition** and add one link. It shows **Waiting for a mentor**.
7. Delete the test rows from Students, Registrations, Work and Logins when you finish. The Logins tab is hidden: click **View > Hidden sheets**.

How sign-in works:

- The first password works for 24 hours. It only opens the "choose your own password" step.
- **Forgot my password** is the same path. The old password works until the student saves a new one.
- After 5 wrong tries, that email waits 15 minutes.
- If an email does not arrive, click **SuperAcads > Make a test sign-in link** to let that student in for 1 day.
- A Google Workspace account can send to about 1,500 people a day from a script. A personal Gmail account can send to about 100.

## Step 6. Keep the dates fresh (every week)

1. Open the Stages tab. Click **Data > Create filter view** and sort by `closes_on`.
2. For each date in the next 60 days, open its `source_link` and check the date.
3. Fix the date if it changed. Set `date_status` to **official** once the event's own site shows the date. Set `checked_on` to today.
4. The website shows your change on the next page load.

## Step 7. Check students' work (every week)

1. Open the Work tab. Click **Data > Create filter view** and show only the rows with an empty `checked_by`.
2. Open each link. Pick **mentor** if it is real. Pick **not accepted** if it is not.
3. Open the Progress tab. It has one row per student:

| Step | What it means |
| --- | --- |
| 0 Not started | The student joined but tracks no event. |
| 1 Interested | The student tracks an event but did not register yet. |
| 2 Registered | The student says they registered. The proof link is in the Registrations tab. |
| 3 Working | We have checked work: a merged pull request, a contest result, a notebook or a proposal. |
| 4 Recognised | We have a checked certificate or award, or the student says an event selected them. |

How the daily GitHub check works:

- It runs every morning between 5 and 6. To run it at any time, click **SuperAcads > Check GitHub now**.
- It finds merged public pull requests from the last 90 days for each GitHub username in the Students tab. These rows say **auto**.
- It skips pull requests in the student's own repositories.
- It cannot know which program a pull request belongs to. Pick the `event_id` in the Work tab if you want it.
- It trusts the username that the student typed. If the work looks wrong, ask the student to show you their GitHub account.
- With more than about 200 students, add a `GITHUB_TOKEN` (see Script Properties). The check then runs about 3 times faster.

## Optional: add new events from GitHub

1. Add rows to `content/events.csv` and `content/stages.csv`. Run `npm run build` and `npm test`. Commit.
2. In the sheet, click **SuperAcads > Add new events from GitHub**. It adds only the events and stages that the sheet does not have. It never changes rows that are already in the sheet.

A private repo needs a token for this:

1. On GitHub, make a **fine-grained personal access token**. Give it this repo only, with **Contents: Read-only**.
2. In Apps Script, click **Project Settings > Script Properties > Add script property**. Name: `GITHUB_TOKEN`. Value: the token.

## Script Properties

| Name | What it holds | When you need it |
| --- | --- | --- |
| `STUDENT_EMAIL_DOMAINS` | The email domains that can join, with commas between them. Example: `college.example` | Always. Password emails do not go out without it. |
| `SESSION_SECRET` | The key that signs sign-in sessions | Never type it. The script makes it the first time. Delete it to sign every student out. |
| `PASSWORD_SECRET` | The key inside every password code in the Logins tab | Never type or delete it. Without it, every student needs a new first password. |
| `SITE_URL` | The website address, for emails and test sign-in links | Only if the website moves |
| `GITHUB_TOKEN` | A read-only GitHub token | Only for more than about 200 students, or for "Add new events from GitHub" with a private repo |
| `SEED_BASE_URL` | Where the CSV files live | Only if the repo moves or changes its name |

## For developers: clasp

You can push the script from your computer with [clasp](https://github.com/google/clasp) instead of copy and paste.

1. Copy `.clasp.json.example` to `.clasp.json`. Paste the Script ID from **Project Settings**.
2. Run `clasp push`.

Git ignores `.clasp.json`, so it never reaches the repo.

## Safety rules

- Never type passwords, API keys or tokens in the sheet or in the repo. Keys go in Script Properties.
- Never put student data in the repo.
- The Logins tab holds scrambled codes, never passwords. Nobody can read a student's password, not even faculty.
- Anyone can read the Events and Stages tabs through the web app. A student sees only their own profile, Registrations and Work rows, after sign-in. The other tabs never leave the sheet.
- Students can change their own profile and tracker. Only faculty can change a student's level or mentor, or mark work as checked.
- The daily check sends only GitHub usernames to GitHub. It never sends names or emails.

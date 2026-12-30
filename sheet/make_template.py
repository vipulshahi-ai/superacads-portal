#!/usr/bin/env python3
"""Builds sheet/superacads-db.xlsx, the first copy of the SuperAcads Google Sheet.

Import the file into Google Sheets (File > Import > Upload > Replace spreadsheet).
It has every tab with its headers, the events and stages from content/*.csv as real
date cells, dropdowns, header notes, a days_left formula and its colours.

The tabs and columns come from apps-script/Code.gs (through scripts/schema.mjs),
so the sheet and the script always agree.

    python3 sheet/make_template.py
"""

import csv
import datetime as dt
import json
import subprocess
from pathlib import Path

from openpyxl import Workbook
from openpyxl.comments import Comment
from openpyxl.formatting.rule import FormulaRule
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.datavalidation import DataValidation

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "sheet" / "superacads-db.xlsx"
LAST_ROW = 1000  # dropdowns and formats reach this row

FONT = "Arial"
HEADER_FILL = PatternFill("solid", fgColor="EEF0F3")
TONES = {  # fill, text colour: the same tones as the website
    "red": ("FDE2E1", "B42318"),
    "orange": ("FFE8D5", "B54708"),
    "yellow": ("FEF7C3", "854D0E"),
    "green": ("DCFAE6", "067647"),
    "grey": ("F1F2F4", "6B7280"),
}

# What each tab holds, for the ReadMe tab. Plan section 8.
TAB_GUIDE = {
    "Events": ("One program or contest", "Faculty lead", "Yes"),
    "Stages": ("One dated step of an event", "Faculty lead", "Yes"),
    "Students": ("One student", "Join form, faculty", "No"),
    "Mentors": ("One mentor", "Faculty lead", "No"),
    "Registrations": ("One student in one event", "Portal, mentors", "No"),
    "Teams": ("One team", "Portal, coaches", "No"),
    "CheckIns": ("One weekly check-in", "Check-in form", "No"),
    "Work": ("One piece of work or one recognition", "Portal, daily check, mentors", "No"),
    "Feedback": ("One feedback note", "Mentors", "No"),
    "Tickets": ("One help request", "Help form, support team", "No"),
    "Points": ("One points entry", "Scripts, mentors", "No"),
    "Log": ("One action in the portal", "Scripts only", "No"),
    "Logins": ("One student's sign-in codes", "Scripts only", "No"),
    "Contests": ("One contest", "Scripts, faculty", "No"),
    "ContestEntries": ("One student in one contest", "Scripts, students", "No"),
}

# One made-up row per private tab, to show the format. Not real people.
EXAMPLES = {
    "Students": ["student@college.example", "Asha Rao", "22CS041", "CSE", 2, "open-source, coding", "asharao", "asha_rao", "asharao", "asharao", "mentor@college.example", "Explorer", "2027-01-08", "yes", "9000000000"],
    "Mentors": ["mentor@college.example", "R. Mehta", "faculty", "open-source, research", 8],
    "Registrations": ["gsoc-22cs041", "student@college.example", "gsoc", "interested", "https://summerofcode.withgoogle.com/", "", "2027-01-08"],
    "Teams": ["icpc-t01", "icpc", "Byte Club", "a@college.example, b@college.example, c@college.example", "a@college.example", "coach@college.example", "forming"],
    "CheckIns": ["2027-01-11", "student@college.example", "Fixed a docs issue", 6, "Open my first PR", "Build fails on Windows", "https://github.com/org/repo/issues/12", 4],
    "Work": ["w-1a2b3c4d", "student@college.example", "swoc", "PR", "repo: Fix a broken link", "https://github.com/org/repo/pull/34", "auto", 10, "2027-01-15"],
    "Feedback": ["mentor@college.example", "student@college.example", "check-in", 4, "Good progress. Ask in the project chat when you are stuck.", "2027-01-12"],
    "Tickets": ["T-0001", "student@college.example", "GSoC proposal", "Please review my draft", "open", "mentor@college.example", "2027-03-01", ""],
    "Points": ["student@college.example", "First merged PR", 10, "2027-01-15"],
    "Log": ["2027-01-08 10:30", "student@college.example", "register", "gsoc"],
    "Logins": ["student@college.example", "(code)", "(code)", "2027-01-08", "", "", ""],
    "Contests": ["cf-2001", "coding", "Codeforces", "Codeforces Round (Div. 3)", "2027-01-10 20:05", "2027-01-10 22:20", 135, "Div. 3", "https://codeforces.com/contests", "auto"],
    "ContestEntries": ["student@college.example", "cf-2001", "", "yes", 2150, 4, 1210, 1265, "", 1],
}


def load_schema():
    out = subprocess.run(["node", str(ROOT / "scripts" / "schema.mjs")], check=True, capture_output=True, text=True)
    return json.loads(out.stdout)


def read_csv(name):
    with open(ROOT / "content" / name, newline="", encoding="utf-8") as f:
        return list(csv.DictReader(f))


def font(**kw):
    return Font(name=FONT, size=kw.pop("size", 10), **kw)


def write_headers(ws, headers, notes):
    for i, h in enumerate(headers, start=1):
        cell = ws.cell(row=1, column=i, value=h)
        cell.font = font(bold=True)
        cell.fill = HEADER_FILL
        if h in notes:
            comment = Comment(notes[h], "SuperAcads")
            comment.width, comment.height = 260, 70
            cell.comment = comment
    ws.freeze_panes = "A2"


def set_widths(ws, headers, rows):
    for i, h in enumerate(headers, start=1):
        longest = max([len(h)] + [len(str(r[i - 1])) for r in rows if i - 1 < len(r)])
        ws.column_dimensions[get_column_letter(i)].width = min(max(longest + 2, 10), 48)


def add_rules(ws, tab, headers, schema):
    col = {h: get_column_letter(i) for i, h in enumerate(headers, start=1)}

    def span(h):
        return f"{col[h]}2:{col[h]}{LAST_ROW}"

    def validation(**kw):
        dv = DataValidation(allow_blank=True, showErrorMessage=True, **kw)
        ws.add_data_validation(dv)
        return dv

    for h, values in schema["CHOICES"].get(tab, {}).items():
        validation(type="list", formula1='"' + ",".join(values) + '"',
                   errorTitle="Not in the list", error="Pick a value from the list.").add(span(h))
    for h, (low, high) in schema["NUMBER_RANGES"].get(tab, {}).items():
        validation(type="whole", operator="between", formula1=str(low), formula2=str(high),
                   errorTitle="Not a valid number", error=f"Type a whole number from {low} to {high}.").add(span(h))
    if tab in schema["EVENT_ID_TABS"]:
        events_col = get_column_letter(schema["TABS"]["Events"].index("event_id") + 1)
        validation(type="list", formula1=f"Events!${events_col}$2:${events_col}${LAST_ROW}",
                   errorTitle="Unknown event", error="Pick an event_id from the Events tab.").add(span("event_id"))
    for h in schema["DATE_COLUMNS"].get(tab, []):
        for r in range(2, LAST_ROW + 1):
            ws[f"{col[h]}{r}"].number_format = "yyyy-mm-dd"
    for h in schema["DATETIME_COLUMNS"].get(tab, []):
        for r in range(2, LAST_ROW + 1):
            ws[f"{col[h]}{r}"].number_format = "yyyy-mm-dd hh:mm"


def to_cell(header, value, schema, tab):
    if value == "":
        return None
    if header in schema["DATE_COLUMNS"].get(tab, []):
        return dt.date.fromisoformat(value)
    if header in schema["NUMBER_RANGES"].get(tab, {}) and value.isdigit():
        return int(value)
    return value


def build_data_tab(wb, tab, schema, records):
    headers = schema["TABS"][tab]
    ws = wb.create_sheet(tab)
    write_headers(ws, headers, schema["COLUMN_NOTES"].get(tab, {}))
    rows = [[to_cell(h, rec.get(h, ""), schema, tab) for h in headers] for rec in records]
    for r, row in enumerate(rows, start=2):
        for c, value in enumerate(row, start=1):
            if value is not None:
                ws.cell(row=r, column=c, value=value).font = font()
    add_rules(ws, tab, headers, schema)
    if tab == "Stages":
        add_days_left(ws, headers, len(rows))
    set_widths(ws, headers, [[("" if v is None else v) for v in row] for row in rows])
    return ws


def add_days_left(ws, headers, count):
    """days_left = closes_on minus today, or "Closed" (plan section 9). Set up tabs later
    swaps these per-row formulas for one ARRAYFORMULA that also covers new rows."""
    closes = get_column_letter(headers.index("closes_on") + 1)
    target = get_column_letter(headers.index("days_left") + 1)
    status = get_column_letter(headers.index("date_status") + 1)
    opens = get_column_letter(headers.index("opens_on") + 1)
    for r in range(2, count + 2):
        cell = ws[f"{target}{r}"]
        cell.value = f'=IF({closes}{r}="","",IF(TODAY()>{closes}{r},"Closed",{closes}{r}-TODAY()))'
        cell.number_format = "0"
        cell.font = font()
        cell.alignment = Alignment(horizontal="right")
    days = f"{target}2:{target}{LAST_ROW}"
    first = f"{target}2"
    bands = [
        ("grey", f'{first}="Closed"'),
        ("red", f"AND(ISNUMBER({first}),{first}<=3)"),
        ("orange", f"AND(ISNUMBER({first}),{first}<=7)"),
        ("yellow", f"AND(ISNUMBER({first}),{first}<=30)"),
        ("green", f"ISNUMBER({first})"),
    ]
    for tone, formula in bands:
        fill, text = TONES[tone]
        ws.conditional_formatting.add(days, FormulaRule(
            formula=[formula], stopIfTrue=True,
            fill=PatternFill("solid", fgColor=fill, bgColor=fill), font=Font(color=text, bold=tone == "red")))
    # Expected dates look different, like the dashed chips on the website.
    ws.conditional_formatting.add(f"{opens}2:{closes}{LAST_ROW}", FormulaRule(
        formula=[f'${status}2="expected"'], font=Font(italic=True, color="6B7280")))


def build_readme(wb, schema):
    ws = wb.active
    ws.title = "ReadMe"
    ws.column_dimensions["A"].width = 18
    ws.column_dimensions["B"].width = 34
    ws.column_dimensions["C"].width = 26
    ws.column_dimensions["D"].width = 22
    r = 1

    def line(text, **kw):
        nonlocal r
        cell = ws.cell(row=r, column=1, value=text)
        cell.font = font(**kw)
        r += 1

    def heading(text):
        nonlocal r
        r += 1
        line(text, bold=True, size=12)

    line("SuperAcads database", bold=True, size=16)
    line("This Google Sheet is the database of the SuperAcads portal.")
    line("The public calendar reads only two tabs: Events and Stages. Every other tab stays private.")
    line("A signed-in student sees only their own profile and their own Registrations and Work rows.")

    heading("Before you start")
    line("1. Click Extensions > Apps Script. Paste the code from apps-script/Code.gs, Portal.gs, Login.gs and Work.gs. SETUP.md in the repo shows each step.")
    line("2. Reload this sheet. Click SuperAcads > Set up tabs. Run it once. It also adds the Funnel, Progress and Programs tabs.")
    line("3. Share this sheet only with faculty mentors. Students never get access to this sheet.")

    heading("How to edit")
    for text in [
        "Type in the white cells. Do not rename the grey header cells.",
        "Point at a header cell to read its note.",
        "Type dates as YYYY-MM-DD. Example: 2027-03-15.",
        "Use short ids with lowercase letters, numbers and dashes. Example: gsoc-apply.",
        "Pick values from the dropdowns.",
        "Do not type in days_left or in the Funnel, Progress and Programs tabs. They fill themselves.",
        "To sort, use Data > Create filter view. A filter view keeps the formulas in place.",
        "Never type passwords, API keys or tokens in this sheet.",
    ]:
        line("• " + text)

    heading("The tabs")
    for c, h in enumerate(["Tab", "One row is", "Who fills it", "Public on the website?"], start=1):
        cell = ws.cell(row=r, column=c, value=h)
        cell.font = font(bold=True)
        cell.fill = HEADER_FILL
    r += 1
    for tab in schema["TABS"]:
        for c, v in enumerate((tab,) + TAB_GUIDE[tab], start=1):
            ws.cell(row=r, column=c, value=v).font = font(bold=c == 1)
        r += 1
    for tab in [("Funnel", "Students per event at each step", "Fills itself", "No"),
                ("Progress", "Each student's step, work and recognitions", "Fills itself", "No"),
                ("Programs", "Who registered and who got selected, per program", "Fills itself", "No")]:
        for c, v in enumerate(tab, start=1):
            ws.cell(row=r, column=c, value=v).font = font(bold=c == 1)
        r += 1

    heading("days_left colours")
    for tone, text in [("red", "0 to 3 days left. Apply now."), ("orange", "4 to 7 days left"),
                       ("yellow", "8 to 30 days left"), ("green", "More than 30 days left"), ("grey", "Closed")]:
        fill, colour = TONES[tone]
        cell = ws.cell(row=r, column=1, value=tone)
        cell.fill = PatternFill("solid", fgColor=fill)
        cell.font = font(color=colour, bold=True)
        ws.cell(row=r, column=2, value=text).font = font()
        r += 1
    line("Grey italic dates are expected dates: our guess from last year. Check the official site.", italic=True)

    heading("Example rows (copy the format, not the values)")
    for tab, values in EXAMPLES.items():
        headers = schema["TABS"][tab]
        assert len(values) == len(headers), f"example for {tab} has {len(values)} values, needs {len(headers)}"
        ws.cell(row=r, column=1, value=tab).font = font(bold=True)
        r += 1
        for c, h in enumerate(headers, start=1):
            cell = ws.cell(row=r, column=c, value=h)
            cell.font = font(bold=True, size=9)
            cell.fill = HEADER_FILL
            ws.cell(row=r + 1, column=c, value=values[c - 1]).font = font(size=9, color="374151")
        r += 3
    for c in range(5, 15):
        ws.column_dimensions[get_column_letter(c)].width = 16
    for row in ws.iter_rows(min_row=1, max_row=r):
        for cell in row:
            cell.alignment = Alignment(vertical="top")


def main():
    schema = load_schema()
    wb = Workbook()
    build_readme(wb, schema)
    records = {"Events": read_csv("events.csv"), "Stages": read_csv("stages.csv")}
    for tab in schema["TABS"]:
        build_data_tab(wb, tab, schema, records.get(tab, []))
    fixed = dt.datetime(2026, 12, 25)
    wb.properties.creator = "SuperAcads"
    wb.properties.created = fixed
    wb.properties.modified = fixed
    wb.save(OUT)
    print(f"Wrote {OUT.relative_to(ROOT)}: {len(records['Events'])} events, {len(records['Stages'])} stages, {len(schema['TABS'])} data tabs.")


if __name__ == "__main__":
    main()

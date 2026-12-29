"""Build data.json for John's "Oculus review" page. See "John's review page" in docs/REVIEW-FULL.md.

python3 docs/review/page.py out.json   (needs main's full history, and origin/autopilot/* fetched)
"""

import collections
import csv
import datetime
import io
import json
import os
import re
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
MAIN = "origin/main"
LIST = "docs/review/files.tsv"
SECTIONS = [
    ("Claude connector and sign-in", 1, 4),
    ("Web server", 5, 6),
    ("Public pages and search", 7, 10),
    ("Database changes", 11, 14),
    ("Records: rules, saving and editing", 15, 20),
    ("Files, pictures and scanning", 21, 24),
    ("Public forms and messages", 25, 26),
    ("NAGPRA, cultural rules and holds", 27, 28),
    ("Accessions, deeds and loans", 29, 31),
    ("Imports, exports and sync", 32, 35),
    ("Backups, updates and desktop", 36, 37),
    ("Preservation", 38, 39),
    ("Page builder", 40, 42),
    ("Site design, menus and exhibits", 43, 45),
    ("People, researchers and members", 46, 47),
    ("Care, conservation and movements", 48, 49),
    ("Reports, email and notices", 50, 51),
    ("Admin home, settings and guided steps", 52, 53),
    ("WordPress plugin, scripts and set-up", 54, 54),
]
FIRST = {
    "R1": "Exhibits, visitor statistics and Browse filters",
    "R2": "Claude connector and sign-in",
    "R3": "Public pages, forms and server limits",
    "R4": "Search, saving records and permissions",
    "R5": "Uploads, files, backups and updates",
    "R6": "Page builder and admin screens",
    "R7": "Riskiest of what is left, then all fixes tested together",
}
OUTSIDE = [("light", "Light check: mockups, translations, icons"), ("test", "Test files checked for gaps")]


def git(*a):
    return subprocess.run(["git", "-C", ROOT, *a], capture_output=True, text=True, check=True).stdout


def show(at, path):
    try:
        return git("show", f"{at}:{path}")
    except subprocess.CalledProcessError:
        return ""


def tsv(text):
    return list(csv.DictReader(io.StringIO(text), delimiter="\t"))


def rows(text, letter):
    found = []
    for line in text.split("\n"):
        cells = [c.strip() for c in line.strip().strip("|").split("|")]
        if re.fullmatch(letter + r"\d+", cells[0]):
            found.append(cells)
    return found


def section(run, kind):
    if kind != "code":
        return kind
    n = int(run[1:])
    # A new file given to F55 or F56, which have no section, is shown with the light check (S-2038).
    return next((str(i) for i, (_, a, b) in enumerate(SECTIONS) if a <= n <= b), "light")


def reviewed(at):
    """Finished tasks that were read, and those merged and still not read; split tasks count by their parts."""
    text = "\n".join(show(at, f"docs/{f}") for f in ("ROADMAP.md", "ROADMAP-DONE.md", "ROADMAP-LATER.md"))
    tasks = dict(re.findall(r"^\s*- \[x\] \**([A-Z]-\d+[a-z0-9]*)\**\s*(.*)$", text, re.M))
    split = {i for i in tasks for j in tasks if j != i and j.startswith(i) and not (i[-1] + j[len(i)]).isdigit()}
    left = [x[:300].upper() for i, x in tasks.items() if i not in split]
    return [sum("MERGED, REVIEWED (REVIEW RUN" in x for x in left), sum("NOT REVIEWED" in x for x in left)]


def snapshot(at, when):
    files = []
    versions = {}
    for entry in git("ls-tree", "-r", "-z", at).split("\0")[:-1]:
        head, path = entry.split("\t", 1)
        versions[path] = head.split()[2][:10]
    for r in tsv(show(at, LIST)):
        if r["path"] in versions:
            s = "todo" if not r["read_on"] else "done" if r["read_version"] == versions[r["path"]] else "stuck"
            files.append([r["path"], r["run"], int(r["lines"]), s, section(r["run"], r["kind"])])
    c = collections.defaultdict(lambda: [0, 0, 0])
    for _, _, lines, s, sec in files:
        c[sec][("done", "stuck", "todo").index(s)] += lines
    first = sum("done" in x[-1].lower() for x in rows(show(at, "docs/REVIEW-PLAN.md"), "R"))
    fixed = len(tsv(show(at, "docs/review/problems.tsv")))
    return files, {"t": when, "c": c, "first": first, "fixed": fixed, "tasks": reviewed(at)}


def main(out):
    log = [x.split() for x in git("log", "--format=%H %ct", MAIN, "--", "docs/review", "docs/REVIEW-PLAN.md").split("\n") if x]
    head, now = git("log", "-1", "--format=%H %ct", MAIN).split()
    picked, seen = [(head, int(now))], {int(now) // 900}
    for h, t in log:
        if show(h, LIST) and int(t) // 900 not in seen:
            seen.add(int(t) // 900)
            picked.append((h, int(t)))
    snaps = []
    for h, t in sorted(picked, key=lambda x: x[1]):
        files, snap = snapshot(h, t)
        snaps.append(snap)
    branches = git("for-each-ref", "--format=%(refname:short)", "refs/remotes")
    runs = []
    for x in rows(show(MAIN, "docs/REVIEW-PLAN.md"), "R"):
        started = re.search(rf"autopilot/review-{x[0][1:]}$", branches, re.M)
        s = "done" if "done" in x[-1].lower() else "building" if started else "todo"
        runs.append({"id": x[0], "n": FIRST.get(x[0], x[1]), "s": s, "when": x[-1]})
    for x in rows(show(MAIN, "docs/REVIEW-FULL.md"), "F"):
        low = x[-1].lower()
        s = "done" if low.startswith("done") else "building" if low.startswith("running") else "todo"
        runs.append({"id": x[0], "n": x[1], "s": s, "when": x[-1] if s == "done" else x[-2]})
    plan = show(MAIN, "docs/REVIEW-FULL.md")
    data = {
        "generated": int(now),
        "scheduled": "**Not scheduled.**" not in plan,
        "sections": [{"id": str(i), "name": n, "a": a, "b": b} for i, (n, a, b) in enumerate(SECTIONS)],
        "outside": [{"id": i, "name": n} for i, n in OUTSIDE],
        "runs": runs,
        "problems": tsv(show(MAIN, "docs/review/problems.tsv")),
        "files": files,
        "snaps": snaps,
    }
    with open(out, "w") as f:
        json.dump(data, f, separators=(",", ":"))
    c = snaps[-1]["c"]
    print(len(snaps), "updates;", datetime.datetime.fromtimestamp(int(now)), {k: v for k, v in c.items()}, snaps[-1]["tasks"])


main(sys.argv[1])

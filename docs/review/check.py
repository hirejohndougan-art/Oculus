"""The full review's list: what is read, left, changed since, or in no run. See docs/REVIEW-FULL.md."""

import collections
import csv
import datetime
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
LIST = os.path.join(HERE, "files.tsv")
KINDS = set("ts tsx js mjs cjs jsx sql php css sh html yml yaml ps1 htaccess py cmd c".split())
FIELDS = ["run", "kind", "path", "lines", "read_on", "read_version"]


def tracked():
    """Every code file git tracks, with the version in the working copy's index."""
    out = subprocess.check_output(["git", "ls-files", "-s", "-z"], cwd=ROOT).decode()
    found = {}
    for entry in out.split("\0")[:-1]:
        head, path = entry.split("\t", 1)
        mode, version, _ = head.split()
        name = os.path.basename(path)
        if mode in ("100644", "100755") and "." in name and name.rsplit(".", 1)[1] in KINDS:
            found[path] = version[:10]
    return found


def load():
    with open(LIST, newline="") as f:
        return list(csv.DictReader(f, delimiter="\t"))


def save(rows):
    with open(LIST, "w", newline="") as f:
        w = csv.DictWriter(f, FIELDS, delimiter="\t", lineterminator="\n")
        w.writeheader()
        w.writerows(rows)


def main(args):
    rows, now = load(), tracked()
    known = {r["path"]: r for r in rows}
    if args[:1] in (["read"], ["add"]) and len(args) > 2:
        run, paths = args[1], args[2:]
        for p in paths:
            if p not in now:
                sys.exit(f"Not a tracked code file: {p}")
            if args[0] == "add":
                if p in known:
                    sys.exit(f"Already in {known[p]['run']}: {p}")
                with open(os.path.join(ROOT, p), "rb") as f:
                    lines = f.read().count(b"\n")
                test = ".test." in p or "/e2e/" in p or "fixtures" in p
                rows.append(dict(zip(FIELDS, [run, "test" if test else "code", p, lines, "", ""])))
            elif p not in known or known[p]["run"] != run:
                sys.exit(f"Not in {run}: {p}")
            else:
                known[p].update(read_on=datetime.date.today().isoformat(), read_version=now[p])
        save(rows)
        print(f"{len(paths)} files: {args[0]} {run}")
        return
    live = [r for r in rows if r["path"] in now]
    if args[:1] == ["list"] and len(args) == 2:
        for r in live:
            if r["run"] == args[1] and r["read_version"] != now[r["path"]]:
                print(r["kind"], r["lines"], r["path"], "(changed since read)" if r["read_on"] else "")
        return
    if args:
        sys.exit("Use: check.py | list <run> | read <run> <path> ... | add <run> <path> ...")
    total, done = collections.Counter(), collections.Counter()
    for r in live:
        for key in (r["run"], r["kind"]):
            total[key] += int(r["lines"])
            done[key] += int(r["lines"]) if r["read_on"] else 0
    for key in sorted(total):
        print(f"{key:6} {done[key]:>9,} of {total[key]:>9,} lines read")
    for title, paths in (
        ("Changed since read", [r["path"] for r in live if r["read_on"] and r["read_version"] != now[r["path"]]]),
        ("In no run", [p for p in now if p not in known]),
        ("Gone since the list was made", [r["path"] for r in rows if r["path"] not in now]),
    ):
        print(f"{title}: {len(paths)}")
        for p in paths:
            print("  ", p)


main(sys.argv[1:])

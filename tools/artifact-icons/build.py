"""Builds the Oculus artifact icon library (T-124, D-237).

Run from the repository root:  python3 tools/artifact-icons/build.py
(after drawing a new batch, once with --add-aliases to write its aliases)

It reads the drawings in drawings1.py (the first 100), drawings2.py (the
next 221) and batch1.py, batch2.py, ... (the nightly batches, T-124a to
T-124h), adds the colour variations that bring the set to 1,100 icons, and
writes the same generated module to two places, because the admin (a Vite
app) does not depend on @oculus/core:

  packages/core/src/artifact-icons-data.ts   (public sites, server side)
  packages/admin/src/icons/artifact-icons-data.ts

Each drawing is the inside of an <svg viewBox="0 0 64 64">. A variation is a
drawing with its three main colours swapped (see PALETTES); variations are
placeholders that the nightly builds replace with drawings of their own, a
batch at a time (T-124a to T-124h, D-294).

How a batch replaces variations (D-294): the variations are always worked
out from the first 321 drawings only, in the same order as before (every
teal, then every brick, then every plum), so their ids never change. The
batch drawings take the place of the first variations in that order, one
each, and the replaced variation's id stays valid as an alias of the new
drawing. The aliases are written out in aliases.py and checked here
against that order, so a reordered or removed drawing stops the build
instead of quietly moving an id to a different picture.
Nothing here is fetched from anywhere.
"""
import glob, json, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))

g1 = {"__file__": os.path.join(HERE, "drawings1.py")}
exec(open(g1["__file__"]).read(), g1)
g2 = {"__file__": os.path.join(HERE, "drawings2.py")}
exec(open(g2["__file__"]).read(), g2)

INK, MID, ACCENT = "#1d3461", "#3b5a8f", "#f28c28"
PALETTES = [
    ("teal", {"#1d3461": "#1f4e4a", "#3b5a8f": "#3f7f78", "#f28c28": "#e2b23a"}),
    ("brick", {"#1d3461": "#5a2a22", "#3b5a8f": "#8c4a3c", "#f28c28": "#e9a23b"}),
    ("plum", {"#1d3461": "#3d2a52", "#3b5a8f": "#6a4f86", "#f28c28": "#f08a5d"}),
]
TOTAL = 1100


def slug(name):
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")


drawings = {}
entries = []
for cats, table in ((g1["CATS"], g1["I"]), (g2["CATS2"], g2["J"])):
    for category, names in cats:
        category = re.sub(r"^More ", "", category)
        category = category[0].upper() + category[1:]
        for name in names:
            s = slug(name)
            if s in drawings:
                raise SystemExit(f"duplicate icon {s}")
            markup = table[name]
            if "<script" in markup or "href" in markup or "on" + "load" in markup:
                raise SystemExit(f"unsafe markup in {s}")
            drawings[s] = markup
            entries.append({"id": s, "name": name, "category": category, "drawing": s, "palette": ""})

# The variations, from the first 321 drawings only, in their first order.
drawn = list(entries)
variations = []
k = 0
while len(drawn) + len(variations) < TOTAL:
    palette, _ = PALETTES[k // len(drawn)]
    base = drawn[k % len(drawn)]
    variations.append({
        "id": f"{base['id']}-{palette}",
        "name": f"{base['name']} ({palette})",
        "category": base["category"],
        "drawing": base["id"],
        "palette": palette,
    })
    k += 1

# Words artifactIconFor already sends elsewhere: a new drawing may not take one.
SYNONYM_KEYS = set(re.findall(r'^  "?([a-z0-9-]+)"?: "', open(os.path.join(HERE, "artifact-icons.ts.tmpl")).read(), re.M))

# The nightly batches (T-124a to T-124h): new drawings replacing variations.
new = []
for path in sorted(glob.glob(os.path.join(HERE, "batch[0-9]*.py")), key=lambda f: int(re.findall(r"\d+", os.path.basename(f))[0])):
    g = {"__file__": path}
    exec(open(path).read(), g)
    for category, names in g["CATS"]:
        for name in names:
            s = slug(name)
            if s in drawings:
                raise SystemExit(f"duplicate icon {s} in {os.path.basename(path)}")
            if s in SYNONYM_KEYS:
                raise SystemExit(f"{s} is already an everyday word for another icon; name the drawing otherwise")
            markup = g["K"][name]
            if "<script" in markup or "href" in markup or "on" + "load" in markup:
                raise SystemExit(f"unsafe markup in {s}")
            drawings[s] = markup
            e = {"id": s, "name": name, "category": category, "drawing": s, "palette": ""}
            entries.append(e)
            new.append(e)
    unused = set(g["K"]) - {n for _, names in g["CATS"] for n in names}
    if unused:
        raise SystemExit(f"drawings not listed in CATS in {os.path.basename(path)}: {sorted(unused)}")

if len(new) > len(variations):
    raise SystemExit("more new drawings than variations to replace")
ga = {"__file__": os.path.join(HERE, "aliases.py")}
exec(open(ga["__file__"]).read(), ga)
ALIASES = ga["ALIASES"]
expected = [(v["id"], e["id"]) for v, e in zip(variations, new)]
if "--add-aliases" in sys.argv[1:]:
    # After drawing a new batch: append its lines to aliases.py. Only appends,
    # and only when the lines already there still match.
    if list(ALIASES) != expected[: len(ALIASES)]:
        raise SystemExit("aliases.py no longer matches the drawings; fix that first")
    text = open(ga["__file__"]).read().rstrip()
    assert text.endswith("]")
    added = "".join(f"    ({json.dumps(old)}, {json.dumps(now)}),\n" for old, now in expected[len(ALIASES):])
    open(ga["__file__"], "w").write(text[:-1] + added + "]\n")
    ALIASES = expected
if list(ALIASES) != expected:
    for i, (got, want) in enumerate(zip(list(ALIASES) + [None] * len(expected), expected)):
        if got != want:
            raise SystemExit(f"aliases.py line {i + 1}: expected {want}, found {got}")
    raise SystemExit(f"aliases.py has {len(ALIASES)} entries; expected {len(expected)}")
entries += variations[len(new):]

assert len(entries) == TOTAL
ids = {e["id"] for e in entries}
assert len(ids) == TOTAL
assert not ids & {old for old, _ in ALIASES}

palette_ts = ",\n".join(
    f'  {name}: {{ ink: "{m[INK]}", mid: "{m[MID]}", accent: "{m[ACCENT]}" }}' for name, m in PALETTES
)
lines = [
    "// Generated by tools/artifact-icons/build.py (T-124). Do not edit by hand.",
    "/* eslint-disable */",
    "",
    "/** The drawings: the inside of an `<svg viewBox=\"0 0 64 64\">`, keyed by id. */",
    "export const ARTIFACT_ICON_DRAWINGS: Readonly<Record<string, string>> = Object.freeze({",
]
for s, markup in drawings.items():
    lines.append(f"  {json.dumps(s)}: {json.dumps(markup)},")
lines += [
    "});",
    "",
    "/** The colour swaps a variation applies to its drawing's ink, mid and accent. */",
    "export const ARTIFACT_ICON_PALETTES = Object.freeze({",
    palette_ts + ",",
    "});",
    "",
    "/** Every icon: id, name, category, the drawing it uses and its palette (\"\" for the drawing's own). */",
    "export const ARTIFACT_ICON_LIST: ReadonlyArray<readonly [string, string, string, string, string]> = [",
]
for e in entries:
    lines.append("  " + json.dumps([e["id"], e["name"], e["category"], e["drawing"], e["palette"]]) + ",")
lines += [
    "];",
    "",
    "/** Ids of colour variations a drawing has replaced (T-124a to T-124h), and that drawing's id. */",
    "export const ARTIFACT_ICON_ALIASES: Readonly<Record<string, string>> = Object.freeze({",
]
for old, now in ALIASES:
    lines.append(f"  {json.dumps(old)}: {json.dumps(now)},")
lines += ["});", ""]
out = "\n".join(lines)
for target in ("packages/core/src/artifact-icons-data.ts", "packages/admin/src/icons/artifact-icons-data.ts"):
    path = os.path.join(ROOT, target)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    open(path, "w").write(out)
helper = open(os.path.join(HERE, "artifact-icons.ts.tmpl")).read()
for target in ("packages/core/src/artifact-icons.ts", "packages/admin/src/icons/artifact-icons.ts"):
    open(os.path.join(ROOT, target), "w").write(helper)
import subprocess
subprocess.run(["npx", "prettier", "--write", "packages/core/src/artifact-icons.ts", "packages/core/src/artifact-icons-data.ts",
                "packages/admin/src/icons/artifact-icons.ts", "packages/admin/src/icons/artifact-icons-data.ts"], cwd=ROOT, check=True,
               stdout=subprocess.DEVNULL)
print(f"{len(drawings)} drawings ({len(new)} from the nightly batches), {TOTAL} icons, {len(ALIASES)} aliases")

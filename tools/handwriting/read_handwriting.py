#!/usr/bin/env python3
"""Reads a set of handwriting pages from Oculus with Kraken (T-217).

Run this on your own computer, never on the web server: Kraken needs far more
memory than shared hosting gives. Oculus holds no part of Kraken or its models.

    python3 read_handwriting.py --model MODEL handwriting-pages-1.zip

It needs Python 3.10 or newer and the `kraken` command (docs/guide/admin/
handwriting.md says how to install both), and nothing else. For each picture in
the set it runs Kraken, then writes one results file to give back to Oculus.
The pictures stay on this computer; nothing is sent anywhere.
"""

import argparse
import json
import re
import shutil
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path
from xml.etree import ElementTree

SET_FORMAT = "oculus-handwriting-pages"
RESULTS_FORMAT = "oculus-handwriting-results"
PICTURE = re.compile(r"^pictures/[0-9a-f-]{36}\.jpg$")


def kraken_version(kraken):
    """'kraken 7.3', from `kraken --version`."""
    said = subprocess.run([kraken, "--version"], capture_output=True, text=True, check=False)
    found = re.search(r"\d+(?:\.\d+)+", said.stdout + said.stderr)
    return "kraken" if found is None else f"kraken {found.group()}"


def engine_name(version, model):
    """What Oculus calls this reading: the program and its model, in plain letters."""
    name = re.sub(r"[^A-Za-z0-9 ._()+-]", "-", f"{version} ({Path(model).stem})")
    return name[:100]


def number(element, name):
    return float(element.get(name, "0"))


def box(element):
    return [number(element, n) for n in ("HPOS", "VPOS", "WIDTH", "HEIGHT")]


def local(element):
    """An element's name without its namespace."""
    return element.tag.rsplit("}", 1)[-1]


def read_alto(xml):
    """One page as Kraken wrote it (ALTO): its size and its lines."""
    root = ElementTree.fromstring(xml)
    page = next((e for e in root.iter() if local(e) == "Page"), None)
    if page is None:
        raise ValueError("Kraken wrote no page.")
    lines = []
    for line in (e for e in page.iter() if local(e) == "TextLine"):
        text, words, sure, letters = "", [], 0.0, 0
        for part in line:
            if local(part) == "SP":
                text += " "
            elif local(part) == "String":
                content = part.get("CONTENT", "")
                text += content
                if content.strip():
                    words.append(box(part))
                    sure += number(part, "WC") * len(content)
                    letters += len(content)
        if text.strip():
            entry = {"text": text.strip(), "box": box(line), "words": words}
            if letters:
                entry["sure"] = round(100 * sure / letters)
            lines.append(entry)
    return {
        "width": int(number(page, "WIDTH")),
        "height": int(number(page, "HEIGHT")),
        "lines": lines,
    }


def read_picture(kraken, model, picture, out, device):
    command = [kraken, "-a", "-i", str(picture), str(out)]
    if device:
        command[1:1] = ["-d", device]
    command += ["segment", "-bl", "ocr", "-m", model]
    done = subprocess.run(command, capture_output=True, text=True, check=False)
    if done.returncode != 0 or not out.exists():
        last = (done.stderr or done.stdout).strip().splitlines()[-1:] or ["no reason given"]
        raise ValueError(f"Kraken couldn't read it: {last[0]}")
    return read_alto(out.read_bytes())


def pages_of(archive):
    """The set's list of pages, checked."""
    try:
        listed = json.loads(archive.read("pages.json"))
    except (KeyError, ValueError) as error:
        raise ValueError("This isn't a set of pages from Oculus.") from error
    if listed.get("format") != SET_FORMAT or listed.get("version") != 1:
        raise ValueError("This set is from another version of Oculus.")
    pages = listed["pages"]
    if any(not PICTURE.match(page["file"]) for page in pages):
        raise ValueError("This set names a picture it can't have.")
    return pages


def main(argv=None):
    parser = argparse.ArgumentParser(description="Reads handwriting pages from Oculus with Kraken.")
    parser.add_argument("sets", nargs="+", help="the ZIP files downloaded from Oculus")
    parser.add_argument("--model", required=True, help="Kraken's model for this handwriting")
    parser.add_argument("--out", default="handwriting-results.json", help="the results file")
    parser.add_argument("--kraken", default="kraken", help="where the kraken command is")
    parser.add_argument("--device", default="", help="such as cuda:0 for a graphics card")
    given = parser.parse_args(argv)
    kraken = shutil.which(given.kraken)
    if kraken is None:
        print("The kraken command isn't here. Install it first (see the guide).", file=sys.stderr)
        return 2
    engine = engine_name(kraken_version(kraken), given.model)
    results, failed = [], 0
    with tempfile.TemporaryDirectory(prefix="oculus-handwriting-") as folder:
        for name in given.sets:
            try:
                archive = zipfile.ZipFile(name)
                pages = pages_of(archive)
            except (OSError, zipfile.BadZipFile, ValueError) as error:
                print(f"{name}: {error}", file=sys.stderr)
                failed += 1
                continue
            for n, page in enumerate(pages, 1):
                label = f"{n} of {len(pages)}: {page['title']}"
                try:
                    picture = Path(folder) / "page.jpg"
                    picture.write_bytes(archive.read(page["file"]))
                    out = Path(folder) / "page.xml"
                    out.unlink(missing_ok=True)
                    read = read_picture(kraken, given.model, picture, out, given.device)
                except (KeyError, OSError, ValueError, ElementTree.ParseError) as error:
                    print(f"{label}: {error}", file=sys.stderr)
                    failed += 1
                    continue
                if not read["lines"]:
                    print(f"{label}: no writing found", file=sys.stderr)
                    failed += 1
                    continue
                results.append({"id": page["id"], "engine": engine, **read})
                print(f"{label}: {len(read['lines'])} lines")
    if not results:
        print("No page was read.", file=sys.stderr)
        return 1
    with open(given.out, "w", encoding="utf-8") as file:
        json.dump({"format": RESULTS_FORMAT, "version": 1, "pages": results}, file, ensure_ascii=False)
    print(f"{len(results)} pages read, {failed} not. Give {given.out} to Oculus.")
    return 0


if __name__ == "__main__":
    sys.exit(main())

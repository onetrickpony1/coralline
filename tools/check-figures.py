#!/usr/bin/env python3
"""Checks the output of `coralline --figures` (CI's figures job): every analysis was rerun without an error, every
plot came back with a picture, none has an error, and in every file most figures are trusted (redrawn, their tables
matching JASP's). Prints a line per file and exits 1 when a check fails.

    tools/check-figures.py OUT.json [...] [--min-trusted 0.75]
"""
import json
import sys


def main(argv):
    least = 0.75
    if "--min-trusted" in argv:
        i = argv.index("--min-trusted")
        least = float(argv[i + 1])
        del argv[i:i + 2]
    problems, figures, trusted = [], 0, 0
    for path in argv:
        try:
            with open(path, encoding="utf-8") as f:
                out = json.load(f)
        except (OSError, ValueError) as e:
            problems.append(f"{path}: no figures JSON ({e})")
            continue
        for a in out.get("analyses", []):
            if a.get("status") not in ("complete", "skipped") or a.get("error"):
                problems.append(f"{path}: analysis {a.get('analysis')} ({a.get('name')}): {a.get('status')}, {a.get('error')}")
        listed = out.get("figures", [])
        if not listed:
            problems.append(f"{path}: no figures")
        n_trusted = 0
        for fig in listed:
            name = fig.get("name")
            if not (fig.get("src") or fig.get("original")):
                problems.append(f"{path}: {name}: no picture")
            if fig.get("error"):
                problems.append(f"{path}: {name}: {fig['error']}")
            if fig.get("trusted"):
                n_trusted += 1
            elif fig.get("why"):
                print(f"  {name}: not trusted: {fig['why']}")
        figures += len(listed)
        trusted += n_trusted
        print(f"{path}: {len(listed)} figures, {n_trusted} trusted")
        if listed and n_trusted / len(listed) < least:
            problems.append(f"{path}: only {n_trusted} of {len(listed)} figures trusted (at least {least:.0%} expected)")
    print(f"all: {figures} figures, {trusted} trusted")
    for p in problems:
        print("FAILED:", p)
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))

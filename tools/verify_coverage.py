"""Compare the offline archive against live Wikipedia (needs internet while it runs).

Pulls random article titles AND random redirect titles from en.wikipedia.org, then checks
that each one opens offline. Reports the percentage found and lists anything missing,
with each missing page's creation date (pages newer than the archive can't be in it).

Usage: venv/bin/python tools/verify_coverage.py <file.zim> [--n 2000]
"""
import argparse
import sys
import time

import requests
from libzim.reader import Archive

API = "https://en.wikipedia.org/w/api.php"
http = requests.Session()
http.headers["User-Agent"] = "OfflineArchiveCoverageCheck/1.0 (personal offline reader)"


def random_titles(kind, n):
    out = []
    while len(out) < n:
        try:
            r = http.get(API, params={"action": "query", "list": "random", "rnnamespace": 0,
                                      "rnfilterredir": kind, "rnlimit": 500, "format": "json"}, timeout=30)
            out += [p["title"] for p in r.json()["query"]["random"]]
        except (ValueError, KeyError, requests.RequestException):
            time.sleep(5)  # rate-limited: wait and try again
        time.sleep(1)
    return out[:n]


def created(titles):
    """First-revision date of each page (to explain anything newer than the archive)."""
    out = {}
    for t in titles:
        for attempt in range(4):
            try:
                r = http.get(API, params={"action": "query", "prop": "revisions", "titles": t, "rvlimit": 1,
                                          "rvdir": "newer", "rvprop": "timestamp", "format": "json"}, timeout=30)
                for p in r.json()["query"]["pages"].values():
                    out[t] = p.get("revisions", [{}])[0].get("timestamp", "?")[:10]
                break
            except (ValueError, KeyError, requests.RequestException):
                time.sleep(2 * (attempt + 1))
        time.sleep(0.4)
    return out


def found(zim, title):
    """Look a title up the way Kiwix does: by path, then by title (catches odd characters)."""
    return zim.has_entry_by_path(title.replace(" ", "_")) or zim.has_entry_by_title(title)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("zim")
    ap.add_argument("--n", type=int, default=2000)
    ap.add_argument("--only", choices=["articles", "redirects"])
    a = ap.parse_args()
    zim = Archive(a.zim)
    snapshot = zim.get_metadata("Date").decode() if "Date" in zim.metadata_keys else "?"
    print(f"Archive snapshot date: {snapshot}")
    for kind, label in (("nonredirects", "articles"), ("redirects", "redirects")):
        if a.only and a.only != label:
            continue
        titles = random_titles(kind, a.n)
        missing = [t for t in titles if not found(zim, t)]
        n_found = len(titles) - len(missing)
        print(f"\n{label}: {n_found}/{len(titles)} found offline ({n_found / len(titles):.2%})")
        if missing:
            dates = created(missing[:60])
            newer = sum(1 for d in dates.values() if d > snapshot)
            print(f"  of {len(dates)} missing pages checked, {newer} were created after the snapshot ({snapshot})")
            print(f"  found + created-after-snapshot: {(n_found + newer) / len(titles):.2%}")
            for t in missing[:60]:
                print(f"   - {t}  (created {dates.get(t, '?')})")


if __name__ == "__main__":
    sys.exit(main())

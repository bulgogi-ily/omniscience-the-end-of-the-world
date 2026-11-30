"""Sort every article of a Wikipedia ZIM into one of four pillars.

  1. extract  - read the opening paragraph of every article (fast, on-disk order)
  2. label    - the local AI labels a random sample of articles
  3. train    - fit a fast text classifier on those labels
  4. classify - apply it to every article -> <zim>.pillars.sqlite

Usage: venv/bin/python tools/build_pillars.py <file.zim> [--sample 4000]
Each step is resumable; rerun the same command after an interruption.
"""
import argparse
import html
import json
import os
import random
import re
import socket
import sqlite3
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor

import numpy as np
import requests
from libzim.reader import Archive

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PILLARS = ["Science", "History", "Culture", "Geography"]
GUIDE = """Classify the Wikipedia article into exactly one of four pillars:
Science: natural sciences, mathematics, medicine, health, anatomy, biology, animals, plants, species, chemistry, physics, astronomy, earth science, weather, computing, software, technology, engineering, inventions, and scientists, engineers or inventors.
History: historical events, eras, empires, wars, battles, politics, elections, government, law, religion, mythology, philosophy, economics, business, companies, society, organizations, and people known for politics, the military, religion, royalty or business.
Culture: arts, music, songs, albums, bands, film, television, literature, books, visual art, entertainment, video games, sports, teams, competitions, food, fashion, media, language, and people known for these (actors, musicians, writers, artists, athletes).
Geography: places: continents, countries, states, cities, towns, villages, neighborhoods, regions, rivers, lakes, mountains, islands, parks, buildings, landmarks, roads, railways, stations, airports, and schools.
Anything about sport (positions, rules, equipment, leagues, players, tournaments) is Culture. Video games, websites, social media and entertainment media are Culture. Companies and brands are History unless they are mainly entertainment or media.
Examples: Goalkeeper -> Culture. Offside (football) -> Culture. Video game -> Culture. YouTube -> Culture. Amazon (company) -> History. Lion -> Science. Myocardial infarction -> Science. Nelson Mandela -> History. Bob Dylan -> Culture. Old Trafford -> Geography. Lake Baikal -> Geography. Spanish language -> Culture. Isaac Newton -> Science.
Reply with one word: Science, History, Culture or Geography."""

# Kiwix archives also hold category pages and internal index pages: those aren't articles
NON_ARTICLE_SQL = ("path NOT LIKE '\\_%' ESCAPE '\\' AND path NOT LIKE 'Category:%' AND path NOT LIKE 'Template:%' "
                   "AND path NOT LIKE 'Portal:%' AND path NOT LIKE 'Wikipedia:%' AND path NOT LIKE 'Help:%'")


def is_article(path):
    return not path.startswith(("_", "Category:", "Template:", "Portal:", "Wikipedia:", "Help:"))


P_RE = re.compile(rb"<p[ >].*?</p>", re.S)
TAG = re.compile(r"<[^>]+>")
REF = re.compile(r"\[\d+\]|\[[a-z]\]|\[note \d+\]")


def lead(raw):
    i = raw.find(b"mw-parser-output")
    start = i if i > 0 else 0
    for m in P_RE.finditer(raw, start, start + 300000):
        t = REF.sub("", html.unescape(TAG.sub("", m.group().decode("utf-8", "replace"))))
        t = re.sub(r"\s+", " ", t).strip()
        if len(t) > 50:
            return t[:600]
    return ""


def step_extract(zim, work):
    if work.execute("SELECT v FROM meta WHERE k='extracted'").fetchone():
        return
    print("1/4 Reading every article's opening paragraph...", flush=True)
    work.execute("DELETE FROM leads")
    t0, n, batch = time.time(), 0, []
    for e in zim.iter_efficient():
        if e.is_redirect:
            continue
        it = e.get_item()
        if not it.mimetype.startswith("text/html"):
            continue
        if not is_article(e.path):
            continue
        raw = bytes(it.content)
        if len(raw) < 3000 and b'http-equiv="refresh"' in raw[:600]:
            continue  # redirect stub pointing into another article
        batch.append((e.path, e.title, lead(raw)))
        n += 1
        if len(batch) >= 20000:
            work.executemany("INSERT OR IGNORE INTO leads(path,title,lead) VALUES(?,?,?)", batch)
            work.commit()
            batch = []
            rate = n / (time.time() - t0)
            print(f"   {n:,} articles ({rate:,.0f}/s)", flush=True)
    work.executemany("INSERT OR IGNORE INTO leads(path,title,lead) VALUES(?,?,?)", batch)
    work.execute("INSERT OR REPLACE INTO meta VALUES('extracted', ?)", (str(n),))
    work.commit()
    print(f"   done: {n:,} articles in {time.time() - t0:.0f}s", flush=True)


def free_port():
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    p = s.getsockname()[1]
    s.close()
    return p


def step_label(work, n_sample, model):
    have = work.execute("SELECT COUNT(*) FROM labels").fetchone()[0]
    total = work.execute(f"SELECT COUNT(*) FROM leads WHERE lead != '' AND {NON_ARTICLE_SQL}").fetchone()[0]
    want = min(n_sample, total)
    if have >= want:
        return
    print(f"2/4 Local AI is labelling {want:,} sample articles ({have:,} done)...", flush=True)
    random.seed(7)
    ids = [r[0] for r in work.execute(f"SELECT rowid FROM leads WHERE lead != '' AND {NON_ARTICLE_SQL}")]
    done = {r[0] for r in work.execute("SELECT rowid FROM labels")}
    todo = [i for i in random.sample(ids, want) if i not in done]

    port = free_port()
    llama = "/opt/homebrew/bin/llama-server"
    proc = subprocess.Popen([llama, "-m", model, "-c", "8192", "--parallel", "8", "--port", str(port),
                             "-ngl", "99", "--host", "127.0.0.1"],
                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    url = f"http://127.0.0.1:{port}"
    http = requests.Session()
    http.trust_env = False
    for _ in range(600):
        try:
            if http.get(url + "/health", timeout=1).status_code == 200:
                break
        except requests.RequestException:
            pass
        time.sleep(0.5)
    grammar = "root ::= " + " | ".join(f'"{p}"' for p in PILLARS)

    def ask(rowid):
        title, text = texts[rowid]
        r = http.post(url + "/v1/chat/completions", timeout=120, json={
            "messages": [{"role": "system", "content": GUIDE},
                         {"role": "user", "content": f"Title: {title}\n{text[:450]}"}],
            "temperature": 0, "max_tokens": 4, "grammar": grammar})
        return rowid, r.json()["choices"][0]["message"]["content"].strip()

    texts = {}
    for rowid in todo:
        texts[rowid] = work.execute("SELECT title, lead FROM leads WHERE rowid=?", (rowid,)).fetchone()
    t0 = time.time()
    try:
        with ThreadPoolExecutor(8) as pool:
            for k, (rowid, lab) in enumerate(pool.map(ask, todo), 1):
                if lab in PILLARS:
                    work.execute("INSERT OR REPLACE INTO labels VALUES(?,?)", (rowid, PILLARS.index(lab)))
                if k % 200 == 0:
                    work.commit()
                    print(f"   {have + k:,}/{want:,} ({k / (time.time() - t0):.1f}/s)", flush=True)
    finally:
        work.commit()
        proc.terminate()


def text_of(title, lead_):
    return f"{title} {title} {lead_}"


def step_train(work):
    from sklearn.feature_extraction.text import HashingVectorizer
    from sklearn.linear_model import LogisticRegression
    from sklearn.model_selection import cross_val_score
    rows = [r for r in work.execute("SELECT l.title, l.lead, b.pillar, l.path FROM labels b JOIN leads l ON l.rowid=b.rowid")
            if is_article(r[3])]
    rows = [r[:3] for r in rows]
    X_txt = [text_of(t, d) for t, d, _ in rows]
    y = np.array([p for _, _, p in rows])
    vec = HashingVectorizer(n_features=2 ** 20, ngram_range=(1, 2), alternate_sign=False, norm="l2")
    X = vec.transform(X_txt)
    clf = LogisticRegression(C=8, max_iter=2000, class_weight="balanced")
    counts = np.bincount(y, minlength=4)
    print("3/4 Training classifier on", len(y), "labels:",
          ", ".join(f"{PILLARS[i]} {counts[i]}" for i in range(4)), flush=True)
    if len(y) >= 200 and counts.min() >= 5:
        acc = cross_val_score(clf, X, y, cv=5).mean()
        print(f"   agreement with the AI's labels on unseen articles: {acc:.1%}", flush=True)
    clf.fit(X, y)
    return vec, clf


def step_classify(work, vec, clf, out_path, zim):
    print("4/4 Sorting every article into its pillar...", flush=True)
    tmp = out_path + ".tmp"
    if os.path.exists(tmp):
        os.remove(tmp)
    out = sqlite3.connect(tmp)
    out.execute("CREATE TABLE pillars(path TEXT PRIMARY KEY, pillar INTEGER, rn INTEGER) WITHOUT ROWID")
    out.execute("CREATE TABLE meta(k TEXT PRIMARY KEY, v TEXT)")
    labeled = dict(work.execute("SELECT l.path, b.pillar FROM labels b JOIN leads l ON l.rowid=b.rowid"))
    rn = [0, 0, 0, 0]
    cur = work.execute(f"SELECT path, title, lead FROM leads WHERE {NON_ARTICLE_SQL} ORDER BY rowid")
    n = 0
    while True:
        rows = cur.fetchmany(50000)
        if not rows:
            break
        pred = clf.predict(vec.transform([text_of(t, d) for _, t, d in rows]))
        batch = []
        for (path, _, _), p in zip(rows, pred):
            p = labeled.get(path, int(p))  # the AI's own label wins where we have one
            batch.append((path, p, rn[p]))
            rn[p] += 1
        out.executemany("INSERT OR IGNORE INTO pillars VALUES(?,?,?)", batch)
        n += len(rows)
        print(f"   {n:,} sorted", flush=True)
    out.execute("CREATE INDEX by_pillar ON pillars(pillar, rn)")
    out.executemany("INSERT INTO meta VALUES(?,?)", [
        ("uuid", str(zim.uuid)), ("counts", json.dumps(rn)), ("built", time.strftime("%Y-%m-%d"))])
    out.commit()
    out.close()
    os.replace(tmp, out_path)
    print("Done:", ", ".join(f"{PILLARS[i]} {rn[i]:,}" for i in range(4)), flush=True)
    print("Saved", out_path, flush=True)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("zim")
    ap.add_argument("--sample", type=int, default=4000)
    ap.add_argument("--model", default=None)
    a = ap.parse_args()
    model = a.model or sorted(
        __import__("glob").glob(os.path.join(ROOT, "models", "*.gguf")))[0]
    zim = Archive(a.zim)
    work_path = a.zim + ".pillars-work.sqlite"
    work = sqlite3.connect(work_path)
    work.execute("CREATE TABLE IF NOT EXISTS leads(path TEXT UNIQUE, title TEXT, lead TEXT)")
    work.execute("CREATE TABLE IF NOT EXISTS labels(rowid INTEGER PRIMARY KEY, pillar INTEGER)")
    work.execute("CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY, v TEXT)")
    step_extract(zim, work)
    step_label(work, a.sample, model)
    vec, clf = step_train(work)
    step_classify(work, vec, clf, a.zim + ".pillars.sqlite", zim)

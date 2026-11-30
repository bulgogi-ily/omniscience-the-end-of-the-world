"""Offline Wikipedia with an AI overview. Runs 100% locally."""
import atexit
import glob
import json
import os
import random
import re
import sqlite3
import subprocess
import sys
import threading
import time
from collections import OrderedDict
from urllib.parse import quote

import requests
from flask import Flask, Response, abort, redirect, render_template, request
from libzim.reader import Archive
from libzim.search import Query, Searcher
from libzim.suggestion import SuggestionSearcher
from lxml import html as lhtml

HERE = os.path.dirname(os.path.abspath(__file__))
# Inside the .app bundle, py2app sets RESOURCEPATH (Contents/Resources).
RES = os.environ.get("RESOURCEPATH") or HERE
BUNDLED = "RESOURCEPATH" in os.environ
ROOT = os.path.expanduser("~/OfflineWiki") if BUNDLED else os.path.dirname(HERE)


def _free_port():
    import socket
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    port = s.getsockname()[1]
    s.close()
    return port


LLAMA_PORT = _free_port()
LLAMA_URL = f"http://127.0.0.1:{LLAMA_PORT}"


CONFIG = os.path.expanduser("~/Library/Application Support/Omniscience/config.json")


def _complete(p):
    """A finished, genuine ZIM archive (not a partial download or a stray file)."""
    if not (p and os.path.isfile(p)) or os.path.exists(p + ".aria2"):
        return False
    try:
        with open(p, "rb") as f:
            return f.read(4) == b"ZIM\x04"  # ZIM magic number
    except OSError:
        return False


def find_zim():
    """Locate the Wikipedia archive. Returns None if it can't be found."""
    cands = [os.environ.get("WIKI_ZIM")]
    try:
        cands.append(json.load(open(CONFIG)).get("zim"))
    except Exception:
        pass
    dirs = [os.path.join(ROOT, "data")]
    exe = os.path.abspath(sys.executable)
    if ".app/" in exe:  # next to the .app, e.g. both on an external drive
        dirs.append(os.path.dirname(exe.split(".app/")[0]))
    for d in dirs:
        cands += sorted(glob.glob(os.path.join(d, "*.zim")), key=os.path.getsize, reverse=True)
    for p in cands:
        if _complete(p):
            return p
    test = os.path.join(ROOT, "test", "test.zim")
    return test if os.path.exists(test) else None  # sample archive while the full one downloads


def remember_zim(path):
    os.makedirs(os.path.dirname(CONFIG), exist_ok=True)
    json.dump({"zim": path}, open(CONFIG, "w"))


def find_model():
    for d in (os.path.join(RES, "models"), os.path.join(ROOT, "models")):
        m = sorted(glob.glob(os.path.join(d, "*.gguf")))
        if m:
            return m[0]
    return None


def find_llama():
    bundled = os.path.join(RES, "llama", "llama-server")
    return bundled if os.path.exists(bundled) else "/opt/homebrew/bin/llama-server"


ZIM_PATH = None
zim = None
zim_lock = threading.Lock()
app = Flask(__name__, template_folder=os.path.join(RES, "templates"),
            static_folder=os.path.join(RES, "static"))


PILLARS = [
    {"slug": "science", "name": "Science", "color": "#6f8a6a",
     "blurb": "Nature, life, mathematics, medicine, technology and the cosmos.", "short": "Nature · Life · Cosmos"},
    {"slug": "history", "name": "History", "color": "#8a5a3b",
     "blurb": "The past, politics, war, religion, philosophy, law and society.", "short": "Past · Power · Belief"},
    {"slug": "culture", "name": "Culture", "color": "#9a6b8a",
     "blurb": "Art, music, film, literature, sport, games and food.", "short": "Art · Music · Sport"},
    {"slug": "geography", "name": "Geography", "color": "#5b7895",
     "blurb": "Countries, cities, landscapes, landmarks and the ways between them.", "short": "Lands · Cities · Seas"},
]
SLUG = {p["slug"]: i for i, p in enumerate(PILLARS)}
pdb = None
pdb_lock = threading.Lock()
PCOUNTS = None


def load(path):
    global zim, ZIM_PATH, pdb, PCOUNTS
    with zim_lock:
        zim, ZIM_PATH = Archive(path), path
    pdb, PCOUNTS = None, None
    db = path + ".pillars.sqlite"
    if os.path.exists(db):
        con = sqlite3.connect(f"file:{db}?mode=ro", uri=True, check_same_thread=False)
        meta = dict(con.execute("SELECT k, v FROM meta"))
        if meta.get("uuid") == str(zim.uuid):  # only use a sort made for this exact archive
            pdb, PCOUNTS = con, json.loads(meta["counts"])


def pillar_of(path):
    if pdb is None:
        return None
    with pdb_lock:
        r = pdb.execute("SELECT pillar FROM pillars WHERE path=?", (path,)).fetchone()
    return r[0] if r else None


def random_in_pillar(i, n):
    if pdb is None or not PCOUNTS[i]:
        return []
    out = set()
    with pdb_lock:
        for _ in range(n * 3):
            r = pdb.execute("SELECT path FROM pillars WHERE pillar=? AND rn=?",
                            (i, random.randrange(PCOUNTS[i]))).fetchone()
            if r:
                out.add(r[0])
            if len(out) >= n:
                break
    return list(out)


def exact_match(q):
    """Like Wikipedia's 'Go': the article whose title (or redirect) is exactly q."""
    t = q.strip().replace(" ", "_")
    cands = [t, t[:1].upper() + t[1:], t.title(), t.upper()]
    for sgg in suggest(q, 5):  # any title equal ignoring case
        if sgg["title"].lower() == q.strip().lower():
            cands.append(sgg["path"])
    for cand in dict.fromkeys(cands):
        with zim_lock:
            if zim.has_entry_by_path(cand):
                e = resolve(zim.get_entry_by_path(cand))
                if e.get_item().mimetype.startswith("text/html"):
                    stub = stub_target(e.path)
                    if stub:
                        t = resolve(zim.get_entry_by_path(stub[0]))
                        sec = stub[1].replace("_", " ")
                        return {"path": t.path, "anchor": stub[1], "snippet": "",
                                "title": t.title + (f" § {sec}" if sec else "")}
                    return {"path": e.path, "title": e.title, "snippet": ""}
    return None


TEST_ZIM = os.path.join(ROOT, "test", "test.zim")
_last_check = [0.0]


def using_sample():
    return ZIM_PATH == TEST_ZIM


def download_status():
    """Progress of the full Wikipedia download, parsed from aria2's log."""
    try:
        with open(os.path.join(ROOT, "data", "download.log"), "rb") as f:
            f.seek(0, 2)
            f.seek(max(0, f.tell() - 4000))
            tail = f.read().decode("utf-8", "replace")
        m = re.findall(r"([\d.]+)GiB/([\d.]+)GiB\((\d+)%\).*?ETA:([0-9hms]+)\]", tail)
        if m:
            done, total, pct, eta = m[-1]
            h = re.search(r"(\d+)h", eta)
            mi = re.search(r"(\d+)m", eta)
            parts = ([f"{h.group(1)} h"] if h else []) + ([f"{mi.group(1)} min"] if mi else [])
            eta = " ".join(parts) or "under a minute"
            return {"pct": int(pct), "done": done, "total": total, "eta": eta.strip()}
    except OSError:
        pass
    return None


@app.before_request
def switch_to_full_when_ready():
    """While on the sample, check every 30 s whether the full download has finished."""
    if using_sample() and time.time() - _last_check[0] > 30:
        _last_check[0] = time.time()
        z = find_zim()
        if z and z != TEST_ZIM:
            load(z)
            _cache.clear()


@app.context_processor
def inject_status():
    return {"sample": using_sample(), "dl": download_status() if using_sample() else None}


# ---------------------------------------------------------------- local LLM
llama_proc = None


def start_llama():
    global llama_proc
    llama_bin = find_llama()
    MODEL_PATH = find_model()
    llama_proc = subprocess.Popen(
        [llama_bin, "-m", MODEL_PATH, "-c", "8192", "--port", str(LLAMA_PORT),
         "--host", "127.0.0.1", "-ngl", "99", "-t", "4", "--parallel", "2"],
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    atexit.register(lambda: llama_proc and llama_proc.terminate())

    def warm():  # first launch compiles GPU kernels; do it before the user searches
        if llama_ready():
            try:
                http.post(LLAMA_URL + "/v1/chat/completions", timeout=300, json={
                    "messages": [{"role": "user", "content": "hi"}], "max_tokens": 1})
                print("AI model ready.", flush=True)
            except requests.RequestException:
                pass
    threading.Thread(target=warm, daemon=True).start()


http = requests.Session()
http.trust_env = False  # never route localhost traffic through a system proxy


def llama_ready(timeout=300):
    end = time.time() + timeout
    while time.time() < end:
        try:
            if http.get(LLAMA_URL + "/health", timeout=1).status_code == 200:
                return True
        except requests.RequestException:
            pass
        time.sleep(0.3)
    return False


# ---------------------------------------------------------------- search
def resolve(entry):
    while entry.is_redirect:
        entry = entry.get_redirect_entry()
    return entry


def suggest(q, n=8):
    with zim_lock:
        res = SuggestionSearcher(zim).suggest(q).get_results(0, n * 3)
        out, seen = [], set()
        for path in res:
            try:
                e = resolve(zim.get_entry_by_path(path))
            except KeyError:
                continue
            if e.path not in seen:
                seen.add(e.path)
                out.append({"path": e.path, "title": e.title})
    ql = q.lower()
    out.sort(key=lambda x: (not x["title"].lower().startswith(ql), len(x["title"])))
    return out[:n]


def fulltext(q, start=0, n=10):
    with zim_lock:
        s = Searcher(zim).search(Query().set_query(q))
        total = s.get_estimated_matches()
        out, seen = [], set()
        for r in s.get_results(start, n):
            if r.path.startswith(("_", "Category:", "Template:", "Portal:", "Wikipedia:", "Help:")):  # Kiwix internals
                continue
            snip = re.sub(r"<[^>]+>", "", r.snippet or "")
            hit = {"path": r.path, "title": r.title, "snippet": snip}
            stub = stub_target(r.path)
            if stub:  # a redirect into a section of another article: show that article
                path, anchor = stub
                try:
                    target = resolve(zim.get_entry_by_path(path))
                except KeyError:
                    continue
                section = anchor.replace("_", " ")
                hit = {"path": target.path, "anchor": anchor, "snippet": "",
                       "title": target.title + (f" § {section}" if section else "")}
            key = hit["path"] + "#" + hit.get("anchor", "")
            if key not in seen:
                seen.add(key)
                out.append(hit)
        return total, out


STUB_RE = re.compile(rb"URL='\./([^'#]+)(?:#([^']*))?'")


def stub_target(path):
    """Kiwix stores redirects-to-a-section as tiny meta-refresh pages. Return (path, anchor)."""
    try:
        item = zim.get_entry_by_path(path).get_item()
    except KeyError:
        return None
    if item.size > 3000:
        return None
    raw = bytes(item.content)
    m = STUB_RE.search(raw) if b"http-equiv" in raw else None
    if not m:
        return None
    from urllib.parse import unquote
    return unquote(m.group(1).decode()), unquote((m.group(2) or b"").decode())


def article_text(path, max_chars=1600):
    """Plain text of an article's opening paragraphs."""
    with zim_lock:
        e = resolve(zim.get_entry_by_path(path))
        raw = bytes(e.get_item().content)
        title = e.title
    doc = lhtml.fromstring(raw)
    for bad in doc.xpath('//table|//style|//sup[contains(@class,"reference")]|//*[contains(@class,"hatnote")]'):
        bad.drop_tree()
    paras, size = [], 0
    for p in doc.xpath("//p"):
        t = re.sub(r"\s+", " ", p.text_content()).strip()
        t = re.sub(r"\[\d+\]", "", t)
        if len(t) < 40:
            continue
        paras.append(t)
        size += len(t)
        if size >= max_chars:
            break
    return title, " ".join(paras)[:max_chars]


STOP = set("""a an the of in on at to for from by with and or is are was were be been
what whats who whos whom which when where why how does do did can could would should will
i me my you your tell about explain define meaning mean is it its this that these those
there their they he she his her as into than then vs versus
big large small tall short old far long many much high deep wide heavy fast work works happen happened
mean means made make makes use used called get got""".split())


def keywords(q):
    return [w for w in re.findall(r"[a-z0-9]+", q.lower()) if w not in STOP] or \
        re.findall(r"[a-z0-9]+", q.lower())


def stem(w):
    """Crude English stemmer: enough to match vaccines/vaccine, caused/causes/cause."""
    for suf in ("ies", "ing", "ed", "es", "s", "e"):
        if w.endswith(suf) and len(w) - len(suf) >= 3:
            return w[: -len(suf)] + ("y" if suf == "ies" else "")
    return w


def stems(text):
    return {stem(w) for w in re.findall(r"[a-z0-9]+", text.lower())}


ROMAN = {"1": "i", "2": "ii", "3": "iii", "4": "iv", "5": "v"}
SYNONYMS = {"tallest": "highest", "biggest": "largest", "smallest": "smallest", "fastest": "fastest",
            "deepest": "deepest", "longest": "longest", "richest": "wealthiest", "oldest": "oldest",
            "invented": "invention", "inventor": "invented", "discovered": "discovery", "founder": "founded",
            "ww1": "world war i", "ww2": "world war ii", "wwi": "world war i", "wwii": "world war ii",
            "usa": "united states", "us": "united states", "uk": "united kingdom"}
TITLE_STOP = STOP | {"of", "the", "and"}


def sources_for(q, k=3):
    """Pick the articles that best answer q: title matches, full-text rank and body coverage."""
    terms = keywords(q)
    core = " ".join(terms)
    want = [stem(t) for t in terms]
    alt = {stem(ROMAN[t]) for t in terms if t in ROMAN}   # "world war 1" also matches "World War I"
    cands = {}

    def add(path, src_bonus):
        cands[path] = max(cands.get(path, 0), src_bonus)

    ex = exact_match(q) or (exact_match(core) if core != q.lower().strip() else None)
    if ex and not ex.get("anchor"):
        add(ex["path"], 6.0)                             # like Wikipedia's "Go": the exact title wins
    expanded = " ".join(SYNONYMS.get(t, t) for t in terms)
    queries = [core] + ([expanded] if expanded != core else [])
    for qq in queries:
        _, hits = fulltext(qq, 0, 14)
        for rank, h in enumerate(hits):
            add(h["path"], 1.6 * (1 - rank / 14))       # trust the search engine's ranking
    want_all = set(want) | {stem(w) for w in expanded.split()}
    for s_ in suggest(core, 4):
        add(s_["path"], 0.8)
    if len(terms) <= 3:
        for t in terms:
            for form in dict.fromkeys([t, t.rstrip("s"), stem(t)]):   # "vaccines" -> Vaccines -> Vaccine
                e = exact_match(form) if len(form) > 2 else None
                if e and not e.get("anchor"):
                    add(e["path"], 1.2)
                    break
            for s_ in suggest(t, 2):
                add(s_["path"], 0.2)

    scored = []
    for path, bonus in sorted(cands.items(), key=lambda kv: -kv[1])[:40]:
        try:
            title, text = article_text(path)
        except Exception:
            continue
        if not text:
            continue
        ts, bs = stems(title), stems(text)
        syn = lambda w: stem(SYNONYMS.get(w, w))
        tcov = sum(1 for w, raw in zip(want, terms) if w in ts or syn(raw) in ts or (raw in ROMAN and ROMAN[raw] in ts)) / len(want)
        bcov = sum(1 for w, raw in zip(want, terms) if w in bs or w in ts or syn(raw) in bs) / len(want)
        if bcov < 0.6 and tcov < 0.5:
            continue                                     # off-topic
        score = bonus + 2.0 * tcov + 1.5 * bcov
        tl = re.sub(r"\s*\(.*?\)", "", title.lower()).strip()
        has_paren = "(" in title
        if not has_paren and (tl == core or tl in (q.lower().strip(), q.lower().strip().rstrip("s"))):
            score += 2.0                                 # the article *about* the query
        paren = re.search(r"\((.*?)\)", title)
        if paren and not (stems(paren.group(1)) & set(want)):
            score -= 1.0                                 # "Mountain (band)" for a geography question
        if alt and alt & ts:
            score += 0.5
        title_words = {stem(w) for w in re.findall(r"[a-z0-9]+", tl)} - {stem(w) for w in TITLE_STOP}
        if title_words and title_words <= (want_all | alt):
            score += 2.0 * tcov                          # the article that IS the topic ("Vaccine", "Mona Lisa")
        if len(want) >= 2 and bcov == 1:
            score += 1.5                                 # its opening covers every part of the question
        if tl.startswith("list of") and "list" not in terms:
            score -= 1.2
        scored.append((score, title, path, text))
    scored.sort(key=lambda x: -x[0])
    if not scored:
        return []
    best = scored[0][0]
    out = []
    for score, title, path, text in scored:
        if score < best * 0.8 or len(out) >= k:
            break
        out.append({"path": path, "title": title, "text": text if not out else text[:700]})
    return out


# ---------------------------------------------------------------- routes
def pillar_counts():
    return PCOUNTS


@app.route("/")
def home():
    counts = pillar_counts()
    # Kiwix's article_count includes redirects; the real number comes from the pillar sort
    count = f"{sum(counts):,}" if counts else None
    return render_template("home.html", count=count, pillars=PILLARS, counts=counts)


@app.route("/pillar/<slug>")
def pillar(slug):
    if slug not in SLUG:
        abort(404)
    i = SLUG[slug]
    picks = []
    for path in random_in_pillar(i, 12):
        try:
            title, text = article_text(path, 260)
        except Exception:
            continue
        picks.append({"path": path, "title": title, "text": text})
    return render_template("pillar.html", p=PILLARS[i], i=i, pillars=PILLARS,
                           count=PCOUNTS[i] if PCOUNTS else None, picks=picks, quote=quote)


@app.route("/search")
def search():
    q = request.args.get("q", "").strip()
    if not q:
        return redirect("/")
    page = max(1, int(request.args.get("p", 1)))
    only = SLUG.get(request.args.get("pillar", ""))
    t0 = time.time()
    terms = " ".join(keywords(q))
    if only is None or pdb is None:
        total, results = fulltext(terms, (page - 1) * 10, 10)
    else:  # filter full-text hits down to one pillar
        total, hits = fulltext(terms, 0, 400)
        hits = [h for h in hits if pillar_of(h["path"]) == only]
        total = len(hits)
        results = hits[(page - 1) * 10: page * 10]
    if page == 1:
        tops = []
        ex = exact_match(q)
        if ex:
            tops.append(ex)
        elif 1 <= len(keywords(q)) <= 3:   # "how do vaccines work" -> Vaccine first
            for t in keywords(q):
                for form in dict.fromkeys([t, t.rstrip("s"), stem(t)]):
                    e = exact_match(form) if len(form) > 2 else None
                    if e and not e.get("anchor"):
                        tops.append(e)
                        break
        tops = [x for x in tops if only is None or pillar_of(x["path"]) == only][:2]
        seen_top = {x["path"] for x in tops}
        results = tops + [r for r in results if r["path"] not in seen_top][: 10 - len(tops)]
    took = time.time() - t0
    if not results and page == 1:  # fall back to title search
        results = [{"path": s["path"], "title": s["title"], "snippet": ""} for s in suggest(q, 10)]
        total = len(results)
    for r in results:
        pi = pillar_of(r["path"])
        r["pillar"] = PILLARS[pi] if pi is not None else None
    return render_template("search.html", q=q, results=results, total=total, page=page,
                           took=took, quote=quote, only=PILLARS[only] if only is not None else None)


@app.route("/api/suggest")
def api_suggest():
    q = request.args.get("q", "").strip()
    return {"results": suggest(q) if q else []}


_cache = OrderedDict()


def extractive_summary(srcs):
    """Instant fallback: the opening sentences of the best article, cited."""
    text = srcs[0]["text"]
    sents = re.split(r"(?<=[.!?])\s+(?=[A-Z])", text)
    out = ""
    for snt in sents:
        if len(out) + len(snt) > 420 and out:
            break
        out += (" " if out else "") + snt
    return out.strip() + " [1]"


def ensure_llama(force=False):
    """Restart the AI engine if it has died (or, with force, if it is frozen); never block."""
    global llama_proc
    if force and llama_proc is not None and llama_proc.poll() is None:
        llama_proc.kill()
        llama_proc.wait(timeout=3)
    if llama_proc is None or llama_proc.poll() is not None:
        try:
            start_llama()
        except Exception:
            pass


OVERVIEW_DEADLINE = 30   # seconds: the overview always finishes within this
WARMUP_WAIT = 12         # seconds (wall clock) to wait for a model that is still loading
TOKEN_STALL = 10         # seconds without a new token counts as stuck


@app.route("/api/overview")
def api_overview():
    q = request.args.get("q", "").strip()[:300]
    t0 = time.time()

    def gen():
        def ev(obj):
            return f"data: {json.dumps(obj)}\n\n"

        if not q:
            yield ev({"error": "Type something to search."})
            return
        if q in _cache:
            srcs, text, fb = _cache[q]
            yield ev({"sources": srcs})
            yield ev({"token": text, "fallback": fb})
            yield ev({"done": True, "fallback": fb})
            return

        # 1. gather sources (bounded)
        box = {}
        th = threading.Thread(target=lambda: box.update(srcs=sources_for(q)), daemon=True)
        th.start()
        th.join(10)
        srcs = box.get("srcs")
        if srcs is None:
            yield ev({"error": "Searching the archive took too long. Try a more specific search."})
            return
        meta = [{"path": x["path"], "title": x["title"]} for x in srcs]
        yield ev({"sources": meta})
        if not srcs:
            yield ev({"error": "No article matched this search closely enough for an overview."})
            return

        def finish_fallback(note):
            text = extractive_summary(srcs)
            _cache[q] = (meta, text, True)
            yield ev({"token": text, "fallback": True})
            yield ev({"done": True, "fallback": True, "note": note})

        # 2. make sure the model is up, telling the page what is happening
        ensure_llama()
        ready, told, timeouts = False, False, 0
        wait_until = time.time() + WARMUP_WAIT
        while time.time() < wait_until:
            try:
                if http.get(LLAMA_URL + "/health", timeout=0.8).status_code == 200:
                    ready = True
                    break
                timeouts = 0          # it answered "busy loading": genuinely warming up
            except requests.Timeout:
                timeouts += 1
                if timeouts == 3:     # alive but not answering at all: frozen, so restart it
                    ensure_llama(force=True)
            except requests.RequestException:
                pass                  # not listening yet
            if not told:
                told = True
                yield ev({"status": "Warming up the AI…"})
            else:
                yield ": ping\n\n"
            time.sleep(0.4)
        if not ready:
            yield from finish_fallback("The AI is still starting, so here is the article's own summary.")
            return

        # 3. stream the answer, with a stall timeout and an overall deadline
        ctx = "\n\n".join(f"[{i+1}] {x['title']}: {x['text']}" for i, x in enumerate(srcs))
        msgs = [
            {"role": "system", "content":
                "You write short, accurate overviews for a search engine, like Google's AI Overview. "
                "Use ONLY the numbered Wikipedia excerpts provided. Answer the query directly in "
                "3 to 5 sentences of plain prose. Cite sources inline like [1] or [2]. "
                "Never add facts, numbers or dates that are not stated in the excerpts. "
                "Do not mention the excerpts or Wikipedia; just answer. "
                "If the excerpts don't answer the query, say so briefly. No preamble, no lists."},
            {"role": "user", "content": "Wikipedia excerpts:\n[1] Honey bee: The honey bee is a eusocial flying "
                "insect within the genus Apis. Honey bees are known for their construction of perennial colonial nests "
                "from wax and for producing surplus honey.\n\nSearch query: what do honey bees make"},
            {"role": "assistant", "content": "Honey bees make honey, producing more than their colony needs, and they "
                "build long-lasting colonial nests out of wax [1]. They are social flying insects in the genus Apis [1]."},
            {"role": "user", "content": f"Wikipedia excerpts:\n{ctx}\n\nSearch query: {q}"},
        ]
        full, stopped = "", None
        try:
            with http.post(LLAMA_URL + "/v1/chat/completions", stream=True, timeout=(2, TOKEN_STALL), json={
                    "messages": msgs, "stream": True, "temperature": 0.2, "repeat_penalty": 1.18,
                    "max_tokens": 260, "cache_prompt": True,
                    "stop": ["Wikipedia contributors", "http", "<http", "References", "Sources:", "\n\n["]}) as r:
                for line in r.iter_lines():
                    if time.time() - t0 > OVERVIEW_DEADLINE:
                        stopped = "deadline"
                        break
                    if not line.startswith(b"data: ") or line == b"data: [DONE]":
                        continue
                    delta = json.loads(line[6:])["choices"][0]["delta"].get("content")
                    if delta:
                        full += delta
                        if re.search(r"https?:|www\.|Wikipedia contributors|Retrieved \d", full):
                            stopped = stopped or "junk"   # model started inventing references: cut it
                            break
                        yield ev({"token": delta})
        except GeneratorExit:   # the page closed the stream: stop the model right away
            raise
        except Exception:
            stopped = "error"
            ensure_llama(force=isinstance(sys.exc_info()[1], requests.Timeout))
        if stopped == "junk":
            clean = re.split(r"\s*(?:\[\d+\]\s*)?(?:https?:|www\.|Wikipedia contributors|Retrieved \d)", full)[0].rstrip(" ,;<")
            full = clean
            yield ev({"replace": clean})
            stopped = None
        if not full.strip():
            yield from finish_fallback("The AI didn't answer in time, so here is the article's own summary.")
            return
        if stopped and len(full) < 160:     # too little to be useful: swap in the article's summary
            text = extractive_summary(srcs)
            _cache[q] = (meta, text, True)
            yield ev({"replace": text, "fallback": True})
            yield ev({"done": True, "fallback": True,
                      "note": "The AI stalled, so here is the article's own summary."})
            return
        if stopped:
            full = full.rstrip() + "…"
            yield ev({"token": "…"})
        _cache[q] = (meta, full, False)
        if len(_cache) > 300:
            _cache.popitem(last=False)
        yield ev({"done": True})

    return Response(gen(), mimetype="text/event-stream",
                    headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


# ---------------------------------------------------------------- the Oracle (the orb)
MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September",
          "October", "November", "December"]
_day_cache = {}


def on_this_day_events(month, day):
    """Events listed on Wikipedia's own date page, e.g. "November 29" -> [(year, text, path)]."""
    key = (month, day)
    if key in _day_cache:
        return _day_cache[key]
    from urllib.parse import unquote
    events = []
    try:
        with zim_lock:
            e = resolve(zim.get_entry_by_path(f"{MONTHS[month - 1]}_{day}"))
            raw = bytes(e.get_item().content)
        doc = lhtml.fromstring(raw)
        head = doc.xpath('//*[@id="Events"]')
        sec = head[0].xpath("ancestor::section[1]") if head else []
        for li in (sec[0].xpath(".//li") if sec else []):
            for bad in li.xpath('.//sup[contains(@class,"reference")]'):
                bad.drop_tree()
            t = re.sub(r"\s+", " ", li.text_content()).strip()
            m = re.match(r"^(\d{1,4}(?:\s?BC)?)\s*[–—-]\s*(.{25,})$", t)
            if not m:
                continue
            links = []
            for a in li.xpath(".//a[@href]"):
                h = a.get("href", "")
                if h.startswith("#") or "://" in h:
                    continue
                links.append(unquote(h[2:] if h.startswith("./") else h).split("#")[0])
            target = next((l for l in links[1:] if l and not re.fullmatch(r"\d{1,4}(_BC)?", l)), links[0] if links else None)
            events.append((m.group(1), m.group(2).rstrip("."), target))
    except Exception:
        pass
    _day_cache[key] = events
    return events


def first_sentences(text, limit=230):
    sents = re.split(r"(?<=[.!?])\s+(?=[A-Z])", text)
    out = ""
    for snt in sents:
        if out and len(out) + len(snt) > limit:
            break
        out += (" " if out else "") + snt
    return out[: limit + 60]


@app.route("/api/oracle")
def api_oracle():
    kind = request.args.get("kind", "wonder")
    if kind == "day":
        now = time.localtime()
        events = on_this_day_events(now.tm_mon, now.tm_mday)
        if events:
            year, text, path = random.choice(events)
            return {"kind": "day", "kicker": f"On this day · {now.tm_mday} {MONTHS[now.tm_mon - 1]}",
                    "year": year, "text": text + ".", "path": path, "pillar": pillar_of(path) if path else None}
    # a wonder: a random article from a random pillar (or anywhere, before the pillars are sorted)
    for attempt in range(16):
        i = random.randrange(4)
        paths = random_in_pillar(i, 1) if pdb is not None else []
        if paths and paths[0].startswith(("List_of", "Lists_of")):
            continue
        if not paths:
            with zim_lock:
                e = resolve(zim.get_random_entry())
            if (not e.get_item().mimetype.startswith("text/html") or stub_target(e.path)
                    or e.path.startswith(("_", "Category:", "Template:", "Portal:", "Wikipedia:", "Help:", "List_of"))):
                continue
            paths, i = [e.path], pillar_of(e.path)
        try:
            with zim_lock:
                size = resolve(zim.get_entry_by_path(paths[0])).get_item().size
            if attempt < 12 and size < 60000:   # prefer substantial articles: more wonder, fewer beetles
                continue
            title, text = article_text(paths[0], 600)
        except Exception:
            continue
        if len(text) < 80:
            continue
        name = PILLARS[i]["name"] if i is not None else "the archive"
        return {"kind": "wonder", "kicker": f"A wonder from {name}", "title": title,
                "text": first_sentences(text), "path": paths[0], "pillar": i}
    return {"kind": "none", "kicker": "The Oracle is quiet", "text": "Try again in a moment.", "path": None, "pillar": None}


@app.route("/random")
def random_article():
    with zim_lock:
        e = resolve(zim.get_random_entry())
    return redirect("/wiki/" + quote(e.path))


@app.route("/wiki/")
def wiki_main():
    return redirect("/wiki/" + quote(resolve(zim.main_entry).path))


THEME_HEAD = '<link rel="stylesheet" href="/static/article.css">'
THEME_BAR = ('<div id="ow-bar"><a href="javascript:history.back()" class="ow-back" title="Back" aria-label="Back">&#8249;</a>'
             '<a href="/" class="ow-logo">Omniscience</a>'
             '<form action="/search" role="search"><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="8.5" cy="8.5" r="5.75"/>'
             '<path d="M13 13l4.25 4.25"/></svg><input name="q" placeholder="Search Wikipedia" autocomplete="off" '
             'spellcheck="false" aria-label="Search Wikipedia"></form><a href="/random" class="ow-rand">Random</a></div>')


@app.route("/wiki/<path:path>")
def wiki(path):
    try:
        with zim_lock:
            entry = zim.get_entry_by_path(path)
            if entry.is_redirect:
                return redirect("/wiki/" + quote(resolve(entry).path))
            item = entry.get_item()
            data, mime = bytes(item.content), item.mimetype
    except KeyError:
        abort(404)
    if mime.startswith("text/html"):
        page = data.decode("utf-8", "replace")
        page = page.replace("</head>", THEME_HEAD + "</head>", 1)
        page = re.sub(r"(<body[^>]*>)", r"\1" + THEME_BAR, page, count=1)
        data = page.encode()
    resp = Response(data, mimetype=mime)
    if not mime.startswith("text/html"):
        resp.headers["Cache-Control"] = "public, max-age=86400"
    return resp


if __name__ == "__main__":
    import socket
    # The stdlib server does a reverse-DNS lookup at startup, which can hang forever
    # with no network. Skip it so the app starts instantly fully offline.
    socket.getfqdn = lambda name="": name or "localhost"
    z = find_zim()
    if not z:
        sys.exit("No Wikipedia .zim file found in data/")
    load(z)
    start_llama()
    port = int(os.environ.get("PORT", 8080))
    print(f"Archive: {ZIM_PATH}\nOpen http://127.0.0.1:{port}")
    app.run(host="127.0.0.1", port=port, threaded=True)

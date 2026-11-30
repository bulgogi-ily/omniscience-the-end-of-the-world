# Omniscience: The End of the World

**All of English Wikipedia on your Mac, with an AI overview, and no internet needed. Ever.**

![The Omniscience home screen: four carved marble pillars around a gold armillary sphere](docs/home.png)

**Omniscience** is a macOS app that holds a complete offline copy of English Wikipedia
(every article, with images) and puts a small AI model on top of it. Type a question and you get
Google-style results with a short **AI Overview** above them, written on your own laptop from the
articles themselves and linked to its sources. It's built to keep working with no network at all.

The home screen is an interactive 3D temple of knowledge: four carved marble pillars, one for each
part of Wikipedia, around a gold armillary sphere. Drag to walk around, scroll to come closer,
choose a pillar to enter.

| Pillar | What lives there | Articles* |
| --- | --- | ---: |
| **Science** | nature, life, mathematics, medicine, technology, space | 905,199 |
| **History** | the past, politics, war, religion, philosophy, law, society | 2,617,149 |
| **Culture** | art, music, film, literature, sport, games, food | 2,280,707 |
| **Geography** | countries, cities, landscapes, landmarks, transport | 1,427,339 |

Every article sits in exactly one pillar (see *How the pillars are made* below).
\*From the 25 August 2026 archive: 7,230,394 articles in total, not counting redirects or category pages.
The fast classifier agrees with the 7B model's labels about 81% of the time on articles it hasn't seen,
so roughly one article in five sits in a debatable pillar.

## Features

- **Complete English Wikipedia offline**, from the official [Kiwix](https://kiwix.org) archive (`wikipedia_en_all_maxi`, about 119 GB, images included).
- **Instant search** on the archive's built-in full-text index, with title suggestions as you type. An exact title or redirect always comes first, and redirects that point into a section land on that section.
- **An AI Overview that never hangs**: if the model is warming up, stalls or crashes, it restarts itself and you get the article's own summary instead, within 30 seconds at most.
- **AI Overview**: a local [Qwen2.5 1.5B](https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct) model running in [llama.cpp](https://github.com/ggml-org/llama.cpp) on the Apple GPU. It reads the top matching articles and writes 3–5 sentences with numbered citations, in about a second.
- **Four pillars**: browse or search within Science, History, Culture or Geography.
- **Native Mac app**: its own window, with Python, the AI engine and the model all bundled inside, so it doesn't depend on Homebrew at runtime.
- **Design**: beige, Times New Roman throughout, and article pages restyled to match.

## Requirements

- An Apple Silicon Mac (M1 or newer), macOS 13 or later
- About **130 GB** of free disk space
- [Homebrew](https://brew.sh), for the one-time setup
- Internet **once**, for setup

## Setup

```bash
git clone https://github.com/bulgogi-ily/omniscience-the-end-of-the-world.git
cd omniscience-the-end-of-the-world
./setup.sh
```

`setup.sh` installs the tools, downloads the AI model and the newest full Wikipedia archive
(from every Kiwix mirror in parallel, and resumable), checks the archive against Kiwix's published
SHA-256, then builds and installs **/Applications/Omniscience.app**.

You can also keep the `.zim` file anywhere, such as an external drive: if the app can't find it,
it asks you where it is and remembers.

### Sorting into pillars (optional, one time)

```bash
mkdir -p tools/models
curl -L -o tools/models/qwen2.5-7b-instruct-q4_k_m.gguf \
  https://huggingface.co/bartowski/Qwen2.5-7B-Instruct-GGUF/resolve/main/Qwen2.5-7B-Instruct-Q4_K_M.gguf
venv/bin/python tools/build_pillars.py data/wikipedia_en_all_maxi_*.zim \
  --model tools/models/qwen2.5-7b-instruct-q4_k_m.gguf
```

## How the pillars are made

Asking an AI about seven million articles would take days, so `tools/build_pillars.py` does it in
four resumable steps:

1. **Extract**: read the opening paragraph of every article, in on-disk order (fast).
2. **Label**: a larger local model (Qwen2.5 7B) labels a random sample of a few thousand articles,
   constrained to answer with exactly one pillar.
3. **Train**: fit a fast text classifier (hashed word and bigram features with logistic regression) on those labels.
   It reports how often it agrees with the AI on articles it hasn't seen.
4. **Classify**: sort every article and write `<archive>.zim.pillars.sqlite` next to the archive.

## Verifying the archive

```bash
shasum -a 256 -c data/*.zim.sha256                 # byte-identical to Kiwix's file
zimcheck -C -I -M -L data/*.zim                    # Kiwix's own integrity checker (zim-tools)
venv/bin/python tools/verify_coverage.py data/*.zim  # random live-Wikipedia titles & redirects found offline
```

## Project layout

```
app/app.py            Flask server: search, AI overview, pillars, article pages
app/desktop.py        native window (pywebview), starts the server and the AI engine
app/templates/        home (3D temple), search results, pillar pages
app/static/temple.js  the 3D scene (three.js)
app/static/vendor/    three.js and its add-ons, vendored so it works offline
tools/build_pillars.py   sorts every article into a pillar
tools/verify_coverage.py compares the archive with live Wikipedia
build/                py2app build, the llama.cpp bundler, the app icon
setup.sh              one-step setup
```

For development, run `venv/bin/python app/app.py` and open http://127.0.0.1:8080.

## What it is not

The archive is a snapshot. Articles written or edited after its date aren't in it until you
download a newer one (Kiwix publishes new archives every few months). It holds the encyclopedia
articles, redirects and the images shown in them, at display size. It does not include talk pages,
user pages, edit history, or full-resolution originals. Search ranking also differs from
Wikipedia's own search engine.

## Credits and licences

- Code: MIT (see [LICENSE](LICENSE)).
- Wikipedia content: © Wikipedia contributors, [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). It is not stored in this repository; you download it from Kiwix.
- Offline archives: [Kiwix](https://kiwix.org) / [openZIM](https://openzim.org).
- AI models: [Qwen2.5](https://github.com/QwenLM/Qwen2.5), Apache 2.0. Run with [llama.cpp](https://github.com/ggml-org/llama.cpp), MIT.
- 3D: [three.js](https://threejs.org), MIT.

Omniscience is an independent project and is not affiliated with or endorsed by the Wikimedia Foundation.

#!/bin/bash
# One-time setup for Omniscience on an Apple Silicon Mac. Needs internet ONCE; afterwards everything is offline.
# Downloads ~125 GB: English Wikipedia (Kiwix ZIM, ~119 GB) + a 1.1 GB AI model.
set -e
cd "$(dirname "$0")"

echo "1/5  Tools (Homebrew): llama.cpp, aria2, Python 3.12"
brew install llama.cpp aria2 python@3.12

echo "2/5  Python environment"
python3.12 -m venv venv
venv/bin/pip install -q -r requirements.txt

echo "3/5  AI model for overviews (Qwen2.5 1.5B Instruct, 1.1 GB)"
mkdir -p models
[ -f models/qwen2.5-1.5b-instruct-q4_k_m.gguf ] || curl -L -o models/qwen2.5-1.5b-instruct-q4_k_m.gguf \
  "https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/main/qwen2.5-1.5b-instruct-q4_k_m.gguf"

echo "4/5  English Wikipedia (latest full Kiwix archive, with images)"
mkdir -p data
ZIM=$(curl -sL https://download.kiwix.org/zim/wikipedia/ | grep -oE 'wikipedia_en_all_maxi_[0-9-]+\.zim' | sort -u | tail -1)
echo "     $ZIM"
URLS=$(curl -sL "https://download.kiwix.org/zim/wikipedia/$ZIM.meta4" | grep -oE '<url[^>]*>https://[^<]+\.zim' | sed 's/<url[^>]*>//')
(cd data && aria2c -c -x 16 -s 16 -k 16M --auto-file-renaming=false --follow-metalink=false \
  --uri-selector=adaptive --max-tries=0 -o "$ZIM" "https://download.kiwix.org/zim/wikipedia/$ZIM" $URLS)
(cd data && curl -sL -o "$ZIM.sha256" "https://download.kiwix.org/zim/wikipedia/$ZIM.sha256" && shasum -a 256 -c "$ZIM.sha256")

echo "5/5  Build and install /Applications/Omniscience.app"
venv/bin/python build/bundle_llama.py build/llama
build/rebuild.sh

echo
echo "Optional: sort every article into the four pillars (about an hour; uses a 4.7 GB model once):"
echo "  mkdir -p tools/models && curl -L -o tools/models/qwen2.5-7b-instruct-q4_k_m.gguf https://huggingface.co/bartowski/Qwen2.5-7B-Instruct-GGUF/resolve/main/Qwen2.5-7B-Instruct-Q4_K_M.gguf"
echo "  venv/bin/python tools/build_pillars.py data/$ZIM --model tools/models/qwen2.5-7b-instruct-q4_k_m.gguf"

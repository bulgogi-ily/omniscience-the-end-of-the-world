#!/bin/bash
# Starts offline Wikipedia (if not already running) and opens it in your browser.
DIR="$(cd "$(dirname "$0")" && pwd)"
if ! curl -s -m 1 -o /dev/null http://127.0.0.1:8080/; then
  nohup "$DIR/venv/bin/python" "$DIR/app/app.py" > "$DIR/app.log" 2>&1 &
  for i in $(seq 1 100); do curl -s -m 1 -o /dev/null http://127.0.0.1:8080/ && break; sleep 0.2; done
fi
open http://127.0.0.1:8080/

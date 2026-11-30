#!/bin/bash
# Rebuild and install the app into /Applications
set -e
cd "$(dirname "$0")"
APP="Omniscience.app"
rm -rf dist bwork
PYTHONPATH=../app ../venv/bin/python setup.py py2app --dist-dir dist --bdist-base bwork > py2app.log 2>&1
codesign --force --deep -s - "dist/$APP"
pkill -f "Omniscience.*\.app/Contents" || true
sleep 1
rm -rf "/Applications/$APP"
ditto "dist/$APP" "/Applications/$APP"
echo "Installed /Applications/$APP"

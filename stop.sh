#!/bin/bash
# Stops offline Wikipedia and the AI model, freeing their memory.
kill $(lsof -ti tcp:8080 -sTCP:LISTEN) $(lsof -ti tcp:8081 -sTCP:LISTEN) 2>/dev/null
pkill -f "app/app.py"; pkill -f "OfflineWiki/models/"; echo "Stopped."

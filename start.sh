#!/bin/sh

APP_DIR="/volume1/lohasc/backend"
VENV_BIN="/volume1/Lohas_Medical/myapp/venv/bin"
LOG_FILE="/volume1/lohasc/uvicorn.log"

cd "$APP_DIR" || exit 1

# Stop any existing uvicorn main:app process (including PID 4416)
for pid in $(ps aux | grep -E "[u]vicorn main:app|[p]ython.*uvicorn main:app" | awk '{print $2}'); do
    kill "$pid" 2>/dev/null
done

sleep 1

# Force-kill if still running
for pid in $(ps aux | grep -E "[u]vicorn main:app|[p]ython.*uvicorn main:app" | awk '{print $2}'); do
    kill -9 "$pid" 2>/dev/null
done

# Clear stale bytecode cache so Python compiles fresh main.py
rm -rf "$APP_DIR/__pycache__"

# Start fresh Uvicorn from the venv
nohup env -u HTTP_PROXY -u HTTPS_PROXY -u http_proxy -u https_proxy \
    "$VENV_BIN/uvicorn" main:app --host 0.0.0.0 --port 8000 >> "$LOG_FILE" 2>&1 &
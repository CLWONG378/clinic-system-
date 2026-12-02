#!/bin/sh

APP_DIR="/volume1/lohasc/backend"
VENV_BIN="/volume1/Lohas_Medical/venv/bin"
LOG_FILE="/volume1/Lohas_Medical/uvicorn.log"

cd "$APP_DIR" || exit 1

for pid in $(ps aux | grep -E "[u]vicorn|[p]ython.*main:app" | awk '{print $2}'); do
    kill -9 "$pid" 2>/dev/null
done

rm -rf "$APP_DIR/__pycache__"

nohup env -u HTTP_PROXY -u HTTPS_PROXY -u http_proxy -u https_proxy \
    "$VENV_BIN/uvicorn" main:app --host 0.0.0.0 --port 8000 >> "$LOG_FILE" 2>&1 &
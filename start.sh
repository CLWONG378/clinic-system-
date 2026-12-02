#!/bin/sh

APP_DIR="/volume1/lohasc/backend"
LOG_FILE="/volume1/lohasc/uvicorn.log"

# If you use a Python virtual environment, uncomment and set its path:
# VENV_BIN="/volume1/lohasc/venv/bin"
# PATH="$VENV_BIN:/usr/local/bin:/usr/bin:/bin:$PATH"

PATH="/usr/local/bin:/usr/bin:/bin:$PATH"

cd "$APP_DIR" || exit 1

# Stop any existing uvicorn main:app instance so code updates take effect cleanly
EXISTING_PIDS=$(ps aux | grep "[u]vicorn main:app" | awk '{print $1}')
if [ -n "$EXISTING_PIDS" ]; then
    for pid in $EXISTING_PIDS; do
        kill "$pid" 2>/dev/null
    done
    sleep 1
fi

# Start Uvicorn detached from the Task Scheduler shell session
nohup env -u HTTP_PROXY -u HTTPS_PROXY -u http_proxy -u https_proxy \
    uvicorn main:app --host 0.0.0.0 --port 8000 >> "$LOG_FILE" 2>&1 &
#!/bin/sh

cd /volume1/Lohas_Medical/myapp/clinic-system--main/backend

. /volume1/Lohas_Medical/myapp/venv/bin/activate

exec env -u HTTP_PROXY -u HTTPS_PROXY -u http_proxy -u https_proxy \
uvicorn main:app --host 0.0.0.0 --port 8000

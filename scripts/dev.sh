#!/usr/bin/env sh
# Local development without Docker (Linux/macOS). Ctrl+C stops both processes.
set -e
ROOT=$(cd "$(dirname "$0")/.." && pwd)
(cd "$ROOT/backend" && python -m uvicorn app.main:create_app --factory --port 8000 --reload) &
(cd "$ROOT/frontend" && npm run dev) &
echo "API  http://localhost:8000/api/docs"; echo "Web  http://localhost:5173"
wait

#!/usr/bin/env bash
# macOS / Linux equivalent of start.bat
set -e
cd "$(dirname "$0")"
command -v node >/dev/null || { echo "Install Node.js LTS from https://nodejs.org first."; exit 1; }
[ -d node_modules ] || npm install --no-audit --no-fund
npm run build --silent
OPEN_BROWSER=1 npm start --silent

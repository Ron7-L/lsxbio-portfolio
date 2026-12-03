#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
PATH="$PWD/.runtime/bin:$PATH"
export PATH
exec node server.mjs --with-tunnel

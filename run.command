#!/bin/sh
set -eu
base=$(CDPATH='' cd -P -- "$(dirname -- "$0")" && pwd)
exec "$base/run.sh"

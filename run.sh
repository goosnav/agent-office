#!/bin/sh
set -eu
base=$(CDPATH='' cd -P -- "$(dirname -- "$0")" && pwd)
case "$(uname -s)" in
    Darwin) exec /usr/bin/open "$base/Agent Office.app" ;;
    Linux) exec "$base/Agent Office" ;;
    *) printf '%s\n' 'Agent Office requires macOS on Apple silicon, Linux x64 or Windows x64.' >&2; exit 1 ;;
esac

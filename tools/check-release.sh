#!/bin/sh
# Release checks, run by CI and by the Release workflow:
# - the version is the same in src-tauri/Cargo.toml, src-tauri/tauri.conf.json and src-tauri/Cargo.lock, and
#   matches the tag when one is given (tools/check-release.sh v1.2.3)
set -eu
root=$(cd "$(dirname "$0")/.." && pwd)
fail=0

cargo=$(awk '/^\[/ { section = $0 } section == "[package]" && /^version *=/ { gsub(/.*= *"|".*/, ""); print; exit }' "$root/src-tauri/Cargo.toml")
tauri=$(sed -n 's/^  "version": *"\([^"]*\)".*/\1/p' "$root/src-tauri/tauri.conf.json" | head -n 1)
lock=$(awk '/^name = "coralline"$/ { getline; gsub(/.*= *"|".*/, ""); print; exit }' "$root/src-tauri/Cargo.lock")
echo "Version: Cargo.toml ${cargo:-none}, tauri.conf.json ${tauri:-none}, Cargo.lock ${lock:-none}"
if [ -z "$cargo" ] || [ "$cargo" != "$tauri" ] || [ "$cargo" != "$lock" ]; then
	echo "The versions differ: set the same version in src-tauri/Cargo.toml and src-tauri/tauri.conf.json, then run cargo build to update Cargo.lock." >&2
	fail=1
fi
if [ $# -gt 0 ]; then
	tag=${1#v}
	if [ "$tag" != "$cargo" ]; then
		echo "The tag $1 doesn't match version $cargo in src-tauri/Cargo.toml. Bump the version (and CHANGELOG.md) first, then tag." >&2
		fail=1
	fi
fi

exit $fail

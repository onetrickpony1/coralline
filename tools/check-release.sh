#!/bin/sh
# Release checks, run by CI and by the Release workflow:
# - the version is the same in src-tauri/Cargo.toml, src-tauri/tauri.conf.json and src-tauri/Cargo.lock, and
#   matches the tag when one is given (tools/check-release.sh v1.2.3)
# - the files .github/workflows/release.yml adds to a release are the ones install.sh, install.ps1 and the README
#   download, and the other way round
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

workflow="$root/.github/workflows/release.yml"
built=$(sed -n 's/^ *asset: *\([^ #]*\).*/\1/p' "$workflow")
# Files the release job adds besides the builds
# shellcheck disable=SC2016  # the workflow's own text
extra=$(grep -o 'gh release upload "$GITHUB_REF_NAME" [^ ]*' "$workflow" | awk '{ print $5 }' | grep -v '^[$-]' || true)
released=" $(echo "$built" "$extra" | tr '\n' ' ') "
# Files the installers and the README download from the release
wanted=$( (grep -ohE 'coralline-[a-z0-9_-]+\.(tar\.gz|zip)|SHA256SUMS' "$root/install.sh" "$root/install.ps1"
	grep -o 'releases/latest/download/[^)" ]*' "$root/README.md" | sed 's|.*/||') | sort -u)
echo "Release files:$released"
for file in $wanted; do
	case "$released" in
		*" $file "*) ;;
		*) echo "$file is downloaded by the installers or the README, but release.yml doesn't add it to the release." >&2; fail=1 ;;
	esac
done
for file in $built; do
	case "$file" in
		*windows*) installer=install.ps1 ;;
		*) installer=install.sh ;;
	esac
	if ! grep -q "$file" "$root/$installer"; then
		echo "release.yml builds $file, but $installer doesn't download it." >&2
		fail=1
	fi
done

exit $fail

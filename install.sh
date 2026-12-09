#!/bin/sh
# Installs Coralline from the latest GitHub release, or updates it: run the same line again.
#   curl -LsSf https://raw.githubusercontent.com/onetrickpony1/coralline/main/install.sh | sh
# Uninstall (removes the program, its menu entries, settings and cache):
#   curl -LsSf https://raw.githubusercontent.com/onetrickpony1/coralline/main/install.sh | sh -s -- --uninstall
set -eu

repo="onetrickpony1/coralline"
# CORALLINE_DOWNLOAD_URL: a folder with the release's files instead of the latest release (for testing the installer)
download="${CORALLINE_DOWNLOAD_URL:-https://github.com/$repo/releases/latest/download}"
# XDG folders count only when they are full paths, as the XDG Base Directory Specification says (so does the app)
case "${XDG_DATA_HOME:-}" in
	/*) data="$XDG_DATA_HOME" ;;
	*) data="$HOME/.local/share" ;;
esac
dir="$data/coralline"
bin="$HOME/.local/bin"
id="io.github.onetrickpony1.coralline"

# Everything Coralline and this installer write, including the settings
uninstall() {
	case "${XDG_CACHE_HOME:-}" in
		/*) cache="$XDG_CACHE_HOME" ;;
		*) cache="$HOME/.cache" ;;
	esac
	set -- "$dir" "$cache/coralline" "$data/$id" "$cache/$id"
	for variant in "" -blue -dark -pink -green; do
		set -- "$@" "$data/applications/coralline$variant.desktop"
	done
	set -- "$@" "$data/mime/packages/coralline.xml"  # the .jasp file type (Linux)
	if [ "$(uname -s)" = "Darwin" ]; then
		for base in "Application Support" Caches WebKit HTTPStorages; do
			set -- "$@" "$HOME/Library/$base/$id" "$HOME/Library/$base/coralline"
		done
		set -- "$@" "$HOME/Applications/Coralline.app" "$HOME/Library/Saved Application State/$id.savedState"
		# Takes the app's file types (Open With for .jasp) out of the system's list
		lsregister=/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister
		if [ -x "$lsregister" ] && [ -d "$HOME/Applications/Coralline.app" ]; then "$lsregister" -u "$HOME/Applications/Coralline.app" >/dev/null 2>&1 || true; fi
	fi
	# The command, only when it is this installer's link
	case "$(readlink "$bin/coralline" 2>/dev/null || true)" in
		"$dir/coralline") set -- "$@" "$bin/coralline" ;;
	esac
	removed=""
	for path in "$@"; do
		if [ -e "$path" ] || [ -L "$path" ]; then
			rm -rf "$path"
			echo "Removed $path"
			removed=1
		fi
	done
	# The caches that list file types and which apps open them, without Coralline's entries
	if [ -n "$removed" ] && [ "$(uname -s)" = "Linux" ]; then
		if command -v update-mime-database >/dev/null 2>&1 && [ -d "$data/mime/packages" ]; then update-mime-database "$data/mime" >/dev/null 2>&1 || true; fi
		if command -v update-desktop-database >/dev/null 2>&1 && [ -d "$data/applications" ]; then update-desktop-database "$data/applications" >/dev/null 2>&1 || true; fi
	fi
	if [ -n "$removed" ]; then echo "Coralline is uninstalled."; else echo "Coralline isn't installed here."; fi
}

case "${1:-}" in
	"") ;;
	--uninstall) uninstall; exit 0 ;;
	*) echo "Usage: install.sh [--uninstall]" >&2; exit 2 ;;
esac

case "$(uname -s)-$(uname -m)" in
	Linux-x86_64)  asset="coralline-linux-x86_64.tar.gz" ;;
	Darwin-arm64)  asset="coralline-macos-aarch64.tar.gz" ;;
	Darwin-x86_64) asset="coralline-macos-x86_64.tar.gz" ;;
	*) echo "Coralline has no build for $(uname -s) $(uname -m) yet." >&2; exit 1 ;;
esac

mkdir -p "$dir" "$bin"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

echo "Downloading $asset"
# Releases up to 0.1.0 were named japasp-*: fall back to that name until a Coralline release is out
curl -fsL "$download/$asset" -o "$tmp/$asset" \
	|| curl -fL --progress-bar "$download/$(echo "$asset" | sed 's/^coralline/japasp/')" -o "$tmp/$asset" || {
	echo "Couldn't download Coralline. Check your internet connection. If it works, there may be no release yet: see https://github.com/$repo/releases"
	exit 1
}

# Check the download against the release's checksums (older releases have none)
if curl -fsL "$download/SHA256SUMS" -o "$tmp/SHA256SUMS"; then
	want=$(awk -v f="$asset" '$2 == f || $2 == "*" f { print $1; exit }' "$tmp/SHA256SUMS")
	if command -v sha256sum >/dev/null 2>&1; then
		got=$(sha256sum "$tmp/$asset" | cut -d ' ' -f 1)
	elif command -v shasum >/dev/null 2>&1; then
		got=$(shasum -a 256 "$tmp/$asset" | cut -d ' ' -f 1)
	else
		echo "Couldn't check the download: neither sha256sum nor shasum is installed. Nothing was installed." >&2
		exit 1
	fi
	if [ -z "$want" ]; then
		echo "The release's SHA256SUMS doesn't list $asset, so the download can't be checked. Nothing was installed." >&2
		exit 1
	fi
	if [ "$got" != "$want" ]; then
		echo "The download of $asset is damaged or isn't the release's own file: its SHA-256 checksum doesn't match the release's SHA256SUMS. Nothing was installed. Run this again; if it keeps happening, report it at https://github.com/$repo/issues" >&2
		exit 1
	fi
	echo "Download checked against the release checksums"
fi
tar -xzf "$tmp/$asset" -C "$tmp"
[ -f "$tmp/coralline" ] || mv "$tmp/japasp" "$tmp/coralline"
# Replace the file instead of writing into it, so a running copy keeps working until it closes
cp "$tmp/coralline" "$dir/coralline.new"
chmod 755 "$dir/coralline.new"
mv -f "$dir/coralline.new" "$dir/coralline"
ln -sf "$dir/coralline" "$bin/coralline"

# Up to 0.1.0 the app was called jAPAsp (command japasp): remove that install. Its settings move over when Coralline starts.
old="$data/japasp"
if [ -f "$old/japasp" ]; then
	rm -f "$old/japasp"
	[ "$(readlink "$bin/japasp" 2>/dev/null)" = "$old/japasp" ] && rm -f "$bin/japasp"
	rmdir "$old" 2>/dev/null || true
	echo "Removed the old jAPAsp install"
fi

start=""
if [ "$(uname -s)" = "Linux" ]; then
	missing=$(ldd "$dir/coralline" 2>/dev/null | grep "not found" || true)
	if [ -n "$missing" ]; then
		echo
		echo "Coralline needs WebKitGTK 4.1, which isn't installed. Install it, then run this installer again to add Coralline to your app menu:"
		echo "  Debian, Ubuntu:  sudo apt install libwebkit2gtk-4.1-0"
		echo "  Fedora:          sudo dnf install webkit2gtk4.1"
		echo "  Arch:            sudo pacman -S webkit2gtk-4.1"
	elif "$dir/coralline" --desktop-entry; then
		start="Start it from your app menu"
	fi
fi

# macOS: a Coralline.app around the program in ~/Applications, so it can be opened from Finder, Launchpad and
# Spotlight. It has no developer signature: made on this Mac (not downloaded), it needs none to open.
if [ "$(uname -s)" = "Darwin" ]; then
	app="$HOME/Applications/Coralline.app"
	version=$("$dir/coralline" --version 2>/dev/null | sed 's/^coralline //' || true)
	mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
	cp "$dir/coralline" "$app/Contents/MacOS/coralline.new"
	chmod 755 "$app/Contents/MacOS/coralline.new"
	mv -f "$app/Contents/MacOS/coralline.new" "$app/Contents/MacOS/coralline"
	# Builds from 0.4.0 on include the icon; older ones get the plain app icon
	[ -f "$tmp/Coralline.icns" ] && cp "$tmp/Coralline.icns" "$app/Contents/Resources/Coralline.icns"
	cat > "$app/Contents/Info.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>CFBundleDevelopmentRegion</key><string>en</string>
	<key>CFBundleDisplayName</key><string>Coralline</string>
	<key>CFBundleExecutable</key><string>coralline</string>
	<key>CFBundleIconFile</key><string>Coralline</string>
	<key>CFBundleIdentifier</key><string>$id</string>
	<key>CFBundleInfoDictionaryVersion</key><string>6.0</string>
	<key>CFBundleName</key><string>Coralline</string>
	<key>CFBundlePackageType</key><string>APPL</string>
	<key>CFBundleShortVersionString</key><string>${version:-0}</string>
	<key>CFBundleVersion</key><string>${version:-0}</string>
	<key>LSApplicationCategoryType</key><string>public.app-category.education</string>
	<key>NSHighResolutionCapable</key><true/>
	<key>UTImportedTypeDeclarations</key>
	<array>
		<dict>
			<key>UTTypeIdentifier</key><string>org.jasp-stats.jasp.jasp</string>
			<key>UTTypeDescription</key><string>JASP file</string>
			<key>UTTypeConformsTo</key><array><string>public.data</string><string>public.archive</string></array>
			<key>UTTypeTagSpecification</key><dict><key>public.filename-extension</key><array><string>jasp</string></array></dict>
		</dict>
	</array>
	<key>CFBundleDocumentTypes</key>
	<array>
		<dict>
			<key>CFBundleTypeName</key><string>JASP file</string>
			<key>CFBundleTypeRole</key><string>Viewer</string>
			<key>LSHandlerRank</key><string>Alternate</string>
			<key>LSItemContentTypes</key><array><string>org.jasp-stats.jasp.jasp</string></array>
			<key>CFBundleTypeExtensions</key><array><string>jasp</string></array>
		</dict>
	</array>
</dict>
</plist>
EOF
	# An ad-hoc signature (no certificate) for the whole bundle, which Apple silicon Macs expect of an app
	codesign --force --sign - "$app" >/dev/null 2>&1 || true
	touch "$app"  # so Finder and Launchpad pick up the change
	# Registers the app's file types (Open With for .jasp files) without waiting for Finder to find the app
	lsregister=/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister
	[ -x "$lsregister" ] && "$lsregister" -f "$app" >/dev/null 2>&1 || true
	start="Open it from Applications (in your home folder), Launchpad or Spotlight"
fi

echo
echo "Installed $("$dir/coralline" --version 2>/dev/null || echo coralline) in $dir"
case ":$PATH:" in
	*":$bin:"*) run="coralline"; hint="" ;;
	*) run="$bin/coralline"; hint="  (add $bin to your PATH to type just 'coralline')" ;;
esac
if [ -n "$start" ]; then
	echo "$start, or run: $run$hint"
else
	echo "Run it with: $run$hint"
fi

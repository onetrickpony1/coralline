#!/bin/sh
# Window smoke test (Linux, KDE's kwin): runs the real app window in a private, invisible compositor and takes
# screenshots, so the window side (WebKitGTK, the Content Security Policy, the navigation guard, the commands the
# page calls, opening a file) can be checked before a release without anything appearing on the screen.
#
#   tools/window-smoke.sh [FILE.jasp]
#
# FILE.jasp defaults to an example from JASP's Data Library (needs JASP's Flatpak). Needs kwin_wayland, Xwayland,
# dbus-run-session, spectacle and xdotool. Uses the program in src-tauri/target/debug/coralline (build it with
# `cargo build` in src-tauri) or $CORALLINE_BIN. Writes screenshots, the app's output (with the page's console
# messages) and a summary to $SMOKE_OUT (default: a new folder in /tmp), and prints the summary.
#
# Two runs, each in its own nested kwin with its own D-Bus session, home folder and runtime folder:
#   1. Wayland: the file given on the command line opens and renders; the figures section starts.
#   2. X11 (through the nested Xwayland, so xdotool can press keys and click): the shortcuts window (F1), the menu,
#      Feedback (a stand-in xdg-open records the link instead of opening a browser), and the open-file dialog
#      (Ctrl+O) with a file whose name isn't UTF-8.
# The test stops the app when free memory drops under 3 GB.
set -eu

here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/.." && pwd)

if [ "${1:-}" = "--driver" ]; then
	# ---- Inside the nested session (started by kwin with WAYLAND_DISPLAY and DISPLAY set) ----
	mode=$2
	out=$SMOKE_DIR
	log="$out/$mode-app.log"
	note() { echo "$mode: $*" >> "$out/summary.txt"; }
	shot() { spectacle -b -n -f -o "$out/$mode-$1.png" >/dev/null 2>&1 || note "screenshot $1 failed"; [ -s "$out/$mode-$1.png" ] && note "screenshot $out/$mode-$1.png"; }
	enough_memory() { [ "$(awk '/MemAvailable/ { print $2 }' /proc/meminfo)" -gt 3000000 ]; }
	# wait up to $1 seconds, checking the app and free memory every second
	wait_s() {
		i=0
		while [ "$i" -lt "$1" ]; do
			if ! enough_memory; then note "STOPPED: less than 3 GB of memory free"; kill "$app" 2>/dev/null; exit 1; fi
			if ! kill -0 "$app" 2>/dev/null; then note "FAIL: the app ended early (see $log)"; exit 1; fi
			sleep 1
			i=$((i + 1))
		done
	}
	if [ "$mode" = "x11" ]; then
		export GDK_BACKEND=x11
		# the nested Xwayland has no GPU buffers to share: without this WebKit draws an empty page there
		export WEBKIT_DISABLE_DMABUF_RENDERER=1
	else
		export GDK_BACKEND=wayland
	fi
	CORALLINE_CONSOLE=1 "$SMOKE_BIN" "$SMOKE_FILE" > "$log" 2>&1 &
	app=$!
	wait_s 12
	shot 1-opened
	if [ "$mode" = "x11" ]; then
		win=$(xdotool search --sync --name 'Coralline' | head -n 1)
		eval "$(xdotool getwindowgeometry --shell "$win")"
		note "window $WIDTH x $HEIGHT at $X,$Y"
		# check NAME TEXT: PASS when the window title has TEXT in it
		check() { t=$(xdotool getwindowname "$win"); case $t in *"$2"*) note "PASS $1 ($t)";; *) note "FAIL $1 (window title: $t)";; esac; }
		check "the file given on the command line opened" "$(basename "$SMOKE_FILE") "
		# Keys and clicks go through XTEST, as a person's would (keys sent to a window directly are ignored).
		# click X Y: relative to the window's top left
		click() { xdotool mousemove $((X + $1)) $((Y + $2)); sleep 0.5; xdotool click 1; }
		click 700 100; wait_s 1  # the page heading: gives the window the keyboard
		xdotool key F1; wait_s 2; shot 2-shortcuts
		xdotool key Escape; wait_s 2
		# the menu button, at the right end of the title bar
		click $((WIDTH - 38)) 38; wait_s 2; shot 3-menu
		xdotool key Escape; wait_s 1
		# Feedback and problems, in the side panel's footer
		click 140 $((HEIGHT - 56)); wait_s 3; shot 4-feedback
		# the open-file dialog: to the folder with the file whose name isn't UTF-8, then that file
		click 700 100; xdotool key ctrl+o; wait_s 4; shot 5-dialog
		xdotool key ctrl+l; sleep 1
		xdotool type --delay 30 "$SMOKE_ODD_DIR/"; sleep 1; xdotool key Return; wait_s 3; shot 6-dialog-folder
		# GTK lists a name that isn't UTF-8 only under "All files" (the second filter): choose it, then the file
		xdotool mousemove $((X + WIDTH - 60)) $((Y + HEIGHT - 70)); sleep 0.5; xdotool click 1; sleep 1
		xdotool key Down Return; wait_s 2; shot 7-all-files
		# the first row of the dialog's file list (the dialog's own window, below its path bar and column heads)
		dialog=$(xdotool search --name 'Open a JASP file' | head -n 1)
		eval "$(xdotool getwindowgeometry --shell "$dialog" | sed 's/^/D_/')"
		xdotool mousemove $((D_X + 300)) $((D_Y + 85)); sleep 0.5; xdotool click 1; sleep 1; shot 8-file-chosen
		xdotool key Return; wait_s 6; shot 9-odd-name
		check "the file whose name isn't UTF-8 opened from the dialog" "caf"
	else
		wait_s 20
		shot 2-figures
	fi
	kill "$app" 2>/dev/null || true
	wait "$app" 2>/dev/null || true
	exit 0
fi

# ---- Outside: set up, run both sessions, sum up ----
for tool in kwin_wayland dbus-run-session spectacle xdotool Xwayland; do
	command -v "$tool" >/dev/null 2>&1 || { echo "window-smoke: $tool isn't installed" >&2; exit 2; }
done
free=$(awk '/MemAvailable/ { print $2 }' /proc/meminfo)
if [ "$free" -lt 3000000 ]; then
	echo "window-smoke: only $((free / 1024)) MB of memory free, 3 GB needed" >&2
	exit 2
fi
bin=${CORALLINE_BIN:-$root/src-tauri/target/debug/coralline}
[ -x "$bin" ] || { echo "window-smoke: no program at $bin (run cargo build in src-tauri)" >&2; exit 2; }
file=${1:-}
if [ -z "$file" ]; then
	library="$(flatpak info --show-location org.jaspstats.JASP 2>/dev/null)/files/Resources/Data Sets/Data Library"
	file=$(find "$library" -name 'Beer Goggles.jasp' 2>/dev/null | head -n 1)
	[ -n "$file" ] || { echo "window-smoke: give a .jasp file (JASP's Data Library wasn't found)" >&2; exit 2; }
fi
out=${SMOKE_OUT:-$(mktemp -d "${TMPDIR:-/tmp}/coralline-smoke.XXXXXX")}
mkdir -p "$out"
: > "$out/summary.txt"

# A file whose name isn't UTF-8 (byte 0xE9, "é" in Latin-1), for the dialog
odd="$out/odd"
mkdir -p "$odd"
cp "$file" "$odd/$(printf 'caf\351').jasp"

# A stand-in xdg-open: records what the app asks to open
mkdir -p "$out/bin"
printf '#!/bin/sh\necho "$@" >> "%s/opened-links.txt"\n' "$out" > "$out/bin/xdg-open"
chmod +x "$out/bin/xdg-open"

for mode in ${SMOKE_MODES:-wayland x11}; do
	home="$out/$mode-home"
	run="$out/$mode-run"
	mkdir -p "$home/.config" "$run"
	chmod 700 "$run"
	# xdotool's key presses and clicks are let through without KWin asking first
	printf '[Xwayland]\nXwaylandEisNoPrompt=true\n' > "$home/.config/kwinrc"
	# Its own home, config, data, cache and runtime folders: nothing of the real session is read or changed
	env -i PATH="$out/bin:$PATH" HOME="$home" XDG_RUNTIME_DIR="$run" XDG_CONFIG_HOME="$home/.config" \
		XDG_DATA_HOME="$home/.local/share" XDG_CACHE_HOME="$home/.cache" LANG="${LANG:-C.UTF-8}" \
		SMOKE_DIR="$out" SMOKE_BIN="$bin" SMOKE_FILE="$file" SMOKE_ODD_DIR="$odd" QT_QPA_PLATFORM=wayland \
		timeout 300 dbus-run-session -- kwin_wayland --virtual --xwayland --no-lockscreen --no-global-shortcuts \
		--no-kactivities --socket coralline-smoke --width 1280 --height 800 \
		--exit-with-session "$here/window-smoke.sh --driver $mode" > "$out/$mode-kwin.log" 2>&1 || echo "$mode: the session ended with an error (see $out/$mode-kwin.log)" >> "$out/summary.txt"
done

# What the page logged: anything that looks like an error is listed
for mode in ${SMOKE_MODES:-wayland x11}; do
	# (GTK's accessibility warnings are left out: the nested session has no accessibility bus)
	if grep -iE "error|refused|content security|violat|exception|unhandled" "$out/$mode-app.log" | grep -viE "atspi|at-spi|atk-bridge" > "$out/$mode-errors.txt"; then
		echo "$mode: page or app errors, see $out/$mode-errors.txt" >> "$out/summary.txt"
	fi
done
case " ${SMOKE_MODES:-x11} " in *" x11 "*)
	if grep -q "^https://github.com/onetrickpony1/coralline/issues/new" "$out/opened-links.txt" 2>/dev/null; then
		echo "x11: PASS Feedback asked the system to open the feedback page in the browser" >> "$out/summary.txt"
	else
		echo "x11: FAIL Feedback didn't ask for the feedback page" >> "$out/summary.txt"
	fi;;
esac
grep -q FAIL "$out/summary.txt" && failed=1 || failed=0
cat "$out/summary.txt"
echo "Screenshots and logs: $out (look at the screenshots too: styles, tables, menu)"
exit "$failed"

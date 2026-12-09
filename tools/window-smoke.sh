#!/bin/sh
# Window smoke test (Linux, KDE's kwin): runs the real app window in a private, invisible compositor and takes
# screenshots, so the window side (WebKitGTK, the Content Security Policy, the navigation guard, the commands the
# page calls, opening files, one window per user) can be checked before a release without anything appearing on the
# screen.
#
#   tools/window-smoke.sh [FILE.jasp [OTHER.jasp]]
#
# The files default to examples from JASP's Data Library (needs JASP's Flatpak). Needs kwin_wayland, Xwayland,
# dbus-run-session, spectacle, xdotool and gio. Uses the program in src-tauri/target/debug/coralline (build it with
# `cargo build` in src-tauri) or $CORALLINE_BIN. Writes screenshots, the app's output (with the page's console
# messages) and a summary to $SMOKE_OUT (default: a new folder in /tmp), prints the summary, and exits with 1 when a
# check fails. SMOKE_MODES=x11 (or wayland) runs one of the two runs.
#
# Each run has its own nested kwin, D-Bus session, home folder and runtime folder:
#   1. Wayland: the first file opens and its figures finish; starting Coralline again with the other file and with a
#      file whose name isn't UTF-8 hands them to the open window.
#   2. X11 (through the nested Xwayland, so xdotool can press keys, click and count windows), with the program copied
#      to a folder whose name needs escaping in a desktop entry: the figures (a figure card), the shortcuts window,
#      the menu, the dark theme (the app icon and the desktop entries it writes), Ctrl+R, Feedback, opening the other
#      file through the desktop entry (gio launch: the Exec line works and the window is reused), a second launch
#      with a file whose name isn't UTF-8, and the open-file dialog with such a file.
# The test stops the app when free memory drops under 3 GB.
set -eu

here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/.." && pwd)

if [ "${1:-}" = "--driver" ]; then
	# ---- Inside the nested session (started by kwin with WAYLAND_DISPLAY and DISPLAY set) ----
	mode=$2
	out=$SMOKE_DIR
	log="$out/$mode-app.log"
	bin=$SMOKE_BIN
	[ "$mode" = "x11" ] && bin=$SMOKE_ODD_BIN
	note() { echo "$mode: $*" >> "$out/summary.txt"; }
	pass() { note "PASS $*"; }
	fail() { note "FAIL $*"; }
	shot() { spectacle -b -n -f -o "$out/$mode-$1.png" >/dev/null 2>&1 || note "screenshot $1 failed"; [ -s "$out/$mode-$1.png" ] && note "screenshot $out/$mode-$1.png"; }
	enough_memory() { [ "$(awk '/MemAvailable/ { print $2 }' /proc/meminfo)" -gt 3000000 ]; }
	alive() {
		if ! enough_memory; then note "STOPPED: less than 3 GB of memory free"; kill "$app" 2>/dev/null; exit 1; fi
		if ! kill -0 "$app" 2>/dev/null; then fail "the app ended early (see $log)"; exit 1; fi
	}
	# wait_s N: waits N seconds, checking the app and free memory every second
	wait_s() {
		i=0
		while [ "$i" -lt "$1" ]; do alive; sleep 1; i=$((i + 1)); done
	}
	# logged N TEXT: waits up to N seconds for a line of the page's console with TEXT in it
	logged() {
		i=0
		while [ "$i" -lt "$1" ]; do
			grep -aqF "coralline: $2" "$log" && return 0
			alive; sleep 1; i=$((i + 1))
		done
		return 1
	}
	# expect N TEXT WHAT: PASS when TEXT is logged within N seconds
	expect() { if logged "$1" "$2"; then pass "$3"; else fail "$3 (no \"$2\" in $log)"; fi; }
	# hand_over FILE WHAT [launcher] [NAME]: starts Coralline again with FILE; it should end at once, its file opening in
	# the window already open (the page shows it as NAME, by default the file's name)
	hand_over() {
		name=${4:-$(basename "$1")}
		before=$(grep -ac "coralline: opened $name" "$log" || true)
		if [ "${3:-}" = "launcher" ]; then
			gio launch "$XDG_DATA_HOME/applications/coralline.desktop" "$1" >> "$out/$mode-second.log" 2>&1 &
		else
			"$bin" "$1" >> "$out/$mode-second.log" 2>&1 &
		fi
		second=$!
		i=0
		while kill -0 "$second" 2>/dev/null && [ "$i" -lt 15 ]; do sleep 1; i=$((i + 1)); done
		if kill -0 "$second" 2>/dev/null; then
			fail "$2: the second launch is still running after 15 s"
			kill "$second" 2>/dev/null || true
			return
		fi
		i=0
		while [ "$i" -lt 15 ]; do
			[ "$(grep -ac "coralline: opened $name" "$log" || true)" -gt "$before" ] && break
			alive; sleep 1; i=$((i + 1))
		done
		if [ "$i" -lt 15 ]; then pass "$2: the open window opened it"; else fail "$2: the open window didn't open $name"; fi
		# the program itself (not WebKit's helpers) runs once in this session
		wait_s 2
		count=0
		for pid in $(pgrep -x coralline || true); do
			tr '\0' '\n' < "/proc/$pid/environ" 2>/dev/null | grep -qxF "SMOKE_DIR=$out" && count=$((count + 1))
		done
		if [ "$count" = 1 ]; then pass "$2: still one Coralline"; else fail "$2: $count Coralline programs run"; fi
	}

	if [ "$mode" = "x11" ]; then
		export GDK_BACKEND=x11
		# the nested Xwayland has no GPU buffers to share: without this WebKit draws an empty page there
		export WEBKIT_DISABLE_DMABUF_RENDERER=1
	else
		export GDK_BACKEND=wayland
	fi
	export CORALLINE_CONSOLE=1
	"$bin" "$SMOKE_FILE" > "$log" 2>&1 &
	app=$!
	expect 30 "opened $(basename "$SMOKE_FILE")" "the file given on the command line opened"
	wait_s 2
	shot 1-opened
	# Figures: the run starts, and ends within 5 minutes
	expect 20 "figures running" "the figures run started"
	if logged 300 "figures done"; then pass "the figures run finished"
	elif grep -aqF "coralline: figures error" "$log"; then fail "the figures run failed (see $log)"
	else fail "the figures run took more than 5 minutes"
	fi
	wait_s 1
	shot 2-figures

	if [ "$mode" = "wayland" ]; then
		hand_over "$SMOKE_FILE2" "a second launch with another file"
		wait_s 2; shot 3-second-launch
		hand_over "$SMOKE_ODD2" "a second launch with a name that isn't UTF-8" "" "$SMOKE_ODD2_SHOWN"
		wait_s 2; shot 4-odd-name
	else
		win=$(xdotool search --sync --name ' – Coralline$' | head -n 1)
		eval "$(xdotool getwindowgeometry --shell "$win")"
		note "window $WIDTH x $HEIGHT at $X,$Y"
		# Keys and clicks go through XTEST, as a person's would (keys sent to a window directly are ignored).
		# click X Y: relative to the window's top left
		click() { xdotool mousemove $((X + $1)) $((Y + $2)); sleep 0.5; xdotool click 1; }
		# the first figure in the side list (under the tables' three rows and the Figures heading)
		click 140 385; wait_s 2; shot 3-figure-card
		click 700 100; wait_s 1  # the page heading: gives the window the keyboard
		xdotool key F1; wait_s 2; shot 4-shortcuts
		xdotool key Escape; wait_s 2
		# the menu button, at the right end of the title bar
		click $((WIDTH - 38)) 38; wait_s 2; shot 5-menu
		# Theme: Dark (the third of five buttons); with the app icon matching the theme, the icon turns dark
		click $((WIDTH - 162)) 431; wait_s 3; shot 6-dark
		xdotool key Escape; wait_s 1
		apps="$XDG_DATA_HOME/applications"
		if grep -q '^Icon=.*/icon-dark-[0-9a-f]*\.png$' "$apps/coralline.desktop" 2>/dev/null; then
			pass "the dark theme gave the launcher entry the dark icon"
		else
			fail "the launcher entry's icon didn't turn dark: $(grep '^Icon=' "$apps/coralline.desktop" 2>/dev/null)"
		fi
		note "launcher entry: $(grep '^Exec=' "$apps/coralline.desktop" 2>/dev/null)"
		# The program's folder has a % (and a =): the entry starts it through a script in Coralline's own folder
		if grep -qx "Exec=\"$XDG_DATA_HOME/coralline/coralline-launch\" %f" "$apps/coralline.desktop" && [ -x "$XDG_DATA_HOME/coralline/coralline-launch" ]; then
			pass "the launcher entry starts the program through coralline-launch"
		else
			fail "the launcher entry's Exec line: $(grep '^Exec=' "$apps/coralline.desktop" 2>/dev/null)"
		fi
		if grep -qx 'MimeType=application/x-jaspstats-jasp;' "$apps/coralline.desktop" 2>/dev/null && [ "$(grep -l '^MimeType=' "$apps"/coralline*.desktop | wc -l)" = 1 ]; then
			pass "only the launcher entry is offered for .jasp files"
		else
			fail "MimeType lines: $(grep -H '^MimeType=' "$apps"/coralline*.desktop 2>/dev/null | tr '\n' ' ')"
		fi
		type=$(gio info -a standard::content-type "$SMOKE_FILE" 2>/dev/null | sed -n 's/^ *standard::content-type: //p')
		if [ "$type" = "application/x-jaspstats-jasp" ]; then pass "a .jasp file has JASP's file type"; else fail "a .jasp file's type is \"$type\""; fi
		if gio mime application/x-jaspstats-jasp 2>/dev/null | grep -q 'coralline\.desktop'; then
			pass "Coralline is offered for .jasp files"
		else
			fail "Coralline isn't among the apps for .jasp files: $(gio mime application/x-jaspstats-jasp 2>&1 | tr '\n' ' ')"
		fi
		# Ctrl+R reloads the file
		click 700 100; xdotool key ctrl+r
		expect 10 "toast: Reloaded $(basename "$SMOKE_FILE")." "Ctrl+R reloaded the file"
		shot 7-reloaded
		# Feedback and problems, in the side panel's footer
		click 140 $((HEIGHT - 56)); wait_s 3; shot 8-feedback
		# Coralline started again: through the desktop entry (its Exec line, with the odd folder name), then directly
		# with a file whose name isn't UTF-8
		# (minimised first: the window should come back to the front)
		active_before=$(xdotool getactivewindow 2>&1)
		xdotool windowminimize --sync "$win"; wait_s 1
		hand_over "$SMOKE_FILE2" "opening another file through the desktop entry" launcher
		wait_s 2; shot 9-second-launch
		if xdotool search --onlyvisible --name ' – Coralline$' | grep -qx "$win"; then
			pass "the minimised window came back"
		else
			fail "the minimised window stayed minimised"
		fi
		note "active window after the second launch: $(xdotool getactivewindow 2>&1) (Coralline's: $win, before: $active_before)"
		# An executable file ending in .jasp, opened through the launcher, must reach Coralline (which refuses it), not run
		evil="$out/$mode-evil.jasp"
		printf '#!/bin/sh\ntouch "%s"\n' "$out/$mode-evil-ran" > "$evil"
		chmod +x "$evil"
		gio launch "$apps/coralline.desktop" "$evil" >> "$out/$mode-second.log" 2>&1 || true
		expect 15 "toast: Couldn't open $mode-evil.jasp" "an executable .jasp opened through the launcher went to Coralline"
		if [ -e "$out/$mode-evil-ran" ]; then fail "the launcher ran the opened file"; else pass "the launcher didn't run the opened file"; fi
		windows=$(xdotool search --name ' – Coralline$' | wc -l)
		if [ "$windows" = 1 ]; then pass "one Coralline window"; else fail "$windows Coralline windows"; fi
		hand_over "$SMOKE_ODD2" "a second launch with a name that isn't UTF-8" "" "$SMOKE_ODD2_SHOWN"
		wait_s 2; shot 10-odd-launch
		# The open-file dialog: to the folder with the file whose name isn't UTF-8, then that file
		click 700 100; xdotool key ctrl+o; wait_s 4; shot 11-dialog
		xdotool key ctrl+l; sleep 1
		xdotool type --delay 30 "$SMOKE_ODD_DIR/"; sleep 1; xdotool key Return; wait_s 3
		# GTK lists a name that isn't UTF-8 only under "All files" (the second filter): choose it, then the file
		xdotool mousemove $((X + WIDTH - 60)) $((Y + HEIGHT - 70)); sleep 0.5; xdotool click 1; sleep 1
		xdotool key Down Return; wait_s 2; shot 12-all-files
		# the first row of the dialog's file list (the dialog's own window, below its path bar and column heads)
		dialog=$(xdotool search --name 'Open a JASP file' | head -n 1)
		eval "$(xdotool getwindowgeometry --shell "$dialog" | sed 's/^/D_/')"
		xdotool mousemove $((D_X + 300)) $((D_Y + 85)); sleep 0.5; xdotool click 1; sleep 1
		xdotool key Return
		expect 10 "opened $SMOKE_ODD_SHOWN" "the file whose name isn't UTF-8 opened from the dialog"
		wait_s 2; shot 13-dialog-odd-name
	fi
	kill "$app" 2>/dev/null || true
	wait "$app" 2>/dev/null || true
	exit 0
fi

# ---- Outside: set up, run both sessions, sum up ----
for tool in kwin_wayland dbus-run-session spectacle xdotool Xwayland gio; do
	command -v "$tool" >/dev/null 2>&1 || { echo "window-smoke: $tool isn't installed" >&2; exit 2; }
done
free=$(awk '/MemAvailable/ { print $2 }' /proc/meminfo)
if [ "$free" -lt 3000000 ]; then
	echo "window-smoke: only $((free / 1024)) MB of memory free, 3 GB needed" >&2
	exit 2
fi
bin=${CORALLINE_BIN:-$root/src-tauri/target/debug/coralline}
[ -x "$bin" ] || { echo "window-smoke: no program at $bin (run cargo build in src-tauri)" >&2; exit 2; }
library="$(flatpak info --show-location org.jaspstats.JASP 2>/dev/null)/files/Resources/Data Sets/Data Library"
file=${1:-$(find "$library" -name 'Beer Goggles.jasp' 2>/dev/null | head -n 1)}
file2=${2:-$(find "$library" -name 'Invisibility Cloak.jasp' 2>/dev/null | head -n 1)}
[ -n "$file" ] && [ -n "$file2" ] || { echo "window-smoke: give two .jasp files (JASP's Data Library wasn't found)" >&2; exit 2; }
out=${SMOKE_OUT:-$(mktemp -d "${TMPDIR:-/tmp}/coralline-smoke.XXXXXX")}
mkdir -p "$out"
: > "$out/summary.txt"

# Files whose names aren't UTF-8 (bytes 0xE9 and 0xEF, "é" and "ï" in Latin-1): one for the dialog, alone in its
# folder, and one for a second launch
odd="$out/odd"
mkdir -p "$odd" "$out/odd2"
odd_file="$odd/$(printf 'caf\351').jasp"
odd2_file="$out/odd2/$(printf 'na\357ve').jasp"
# (the page shows each byte that isn't UTF-8 as U+FFFD)
odd_shown=$(printf 'caf\357\277\275.jasp')
odd2_shown=$(printf 'na\357\277\275ve.jasp')
cp "$file" "$odd_file"
cp "$file2" "$odd2_file"

# The X11 run's program, in a folder whose name has every character a desktop entry's Exec line must escape
odd_bin_dir="$out/$(printf 'prog dir a=b $HOME "q" `b` 50%% \\x')"
mkdir -p "$odd_bin_dir"
cp "$bin" "$odd_bin_dir/coralline"

# A stand-in xdg-open: records what the app asks to open
mkdir -p "$out/bin"
printf '#!/bin/sh\necho "$@" >> "%s/opened-links.txt"\n' "$out" > "$out/bin/xdg-open"
chmod +x "$out/bin/xdg-open"

modes=${SMOKE_MODES:-wayland x11}
for mode in $modes; do
	home="$out/$mode-home"
	run="$out/$mode-run"
	mkdir -p "$home/.config" "$run"
	chmod 700 "$run"
	# xdotool's key presses and clicks are let through without KWin asking first
	printf '[Xwayland]\nXwaylandEisNoPrompt=true\n' > "$home/.config/kwinrc"
	# Its own home, config, data, cache and runtime folders: nothing of the real session is read or changed
	env -i PATH="$out/bin:$PATH" HOME="$home" XDG_RUNTIME_DIR="$run" XDG_CONFIG_HOME="$home/.config" \
		XDG_DATA_HOME="$home/.local/share" XDG_CACHE_HOME="$home/.cache" LANG="${LANG:-C.UTF-8}" \
		SMOKE_DIR="$out" SMOKE_BIN="$bin" SMOKE_ODD_BIN="$odd_bin_dir/coralline" SMOKE_FILE="$file" SMOKE_FILE2="$file2" \
		SMOKE_ODD="$odd_file" SMOKE_ODD2="$odd2_file" SMOKE_ODD_DIR="$odd" \
		SMOKE_ODD_SHOWN="$odd_shown" SMOKE_ODD2_SHOWN="$odd2_shown" QT_QPA_PLATFORM=wayland \
		timeout 900 dbus-run-session -- kwin_wayland --virtual --xwayland --no-lockscreen --no-global-shortcuts \
		--no-kactivities --socket coralline-smoke --width 1280 --height 800 \
		--exit-with-session "$here/window-smoke.sh --driver $mode" > "$out/$mode-kwin.log" 2>&1 || echo "$mode: FAIL the session ended with an error (see $out/$mode-kwin.log)" >> "$out/summary.txt"
done

# What the page logged: anything that looks like an error is listed
for mode in $modes; do
	# (GTK's accessibility warnings are left out: the nested session has no accessibility bus)
	if grep -aiE "error|refused|content security|violat|exception|unhandled" "$out/$mode-app.log" | grep -aviE "atspi|at-spi|atk-bridge|coralline: figures error" > "$out/$mode-errors.txt"; then
		echo "$mode: page or app errors, see $out/$mode-errors.txt" >> "$out/summary.txt"
	fi
done
case " $modes " in *" x11 "*)
	if grep -q "^https://github.com/onetrickpony1/coralline/issues/new" "$out/opened-links.txt" 2>/dev/null; then
		echo "x11: PASS Feedback asked the system to open the feedback page in the browser" >> "$out/summary.txt"
	else
		echo "x11: FAIL Feedback didn't ask for the feedback page" >> "$out/summary.txt"
	fi;;
esac
grep -q FAIL "$out/summary.txt" && failed=1 || failed=0
cat "$out/summary.txt"
echo "Screenshots and logs: $out (look at the screenshots too: styles, tables, figures, menu)"
exit "$failed"

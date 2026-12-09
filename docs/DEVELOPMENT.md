# Development

You need Rust 1.90 or newer and, on Linux, WebKitGTK 4.1 and its build packages (`libwebkit2gtk-4.1-dev libgtk-3-dev librsvg2-dev libxdo-dev` on Debian and Ubuntu, `webkit2gtk-4.1` on Arch).

```sh
cd src-tauri
cargo run --release -- path/to/file.jasp     # the app
cargo test --no-default-features             # the .jasp reader, no WebKit needed
../tests/apa/run.sh                          # the APA rules (JASP's own tests), in headless Chrome
../tests/ui/run.sh                           # the interface with real tables, and its contrast, in headless Chrome
```

`tests/ui/run.sh` uses JSON dumps in `tests/ui/fixtures/`, made with `coralline --json`. They aren't in the repo.
It ends with `tests/ui/contrast.py`, which checks every piece of interface text outside the table paper against its real background (read from a screenshot of the same page with the text hidden, through Chrome's DevTools pipe), in all four themes, with and without Reduce effects, including hover, focus, the menus, the shortcuts sheet, cards further down, the narrow-window drawer, figures and their status lines, tables JASP left empty and the recent files: 4.5:1, or 3:1 for large text, icons, field edges, the focus ring and the outlines that mark a control's state (WCAG AA). A box passes when its 10th percentile does, so the light top of a gradient counts. `--all` lists every ratio; `CONTRAST_SHOTS=DIR` keeps the screenshots.

Figures need Linux and JASP from [Flathub](https://flathub.org/apps/org.jaspstats.JASP): Coralline reruns the analyses in that JASP's own R. `coralline --figures FILE.jasp` prints a file's figures as JSON. The figure helpers (`apastyle.R`), the stand-in for JASP's engine (`engine.R`) and the data reader (`readjasp.R`) have their own tests, run from `src-tauri/r` with JASP's R:

```sh
cd src-tauri/r
flatpak run --command=Rscript --filesystem="$(dirname "$PWD")" org.jaspstats.JASP test-apastyle.R
flatpak run --command=Rscript --filesystem="$PWD" org.jaspstats.JASP test-engine.R
flatpak run --command=Rscript --filesystem="$PWD" org.jaspstats.JASP test-readjasp.R
flatpak run --command=Rscript --filesystem="$PWD" org.jaspstats.JASP test-paths.R
flatpak run --command=Rscript --filesystem="$PWD" org.jaspstats.JASP test-sessions.R
```

(test-apastyle.R also reads `src-tauri/fonts`.) `test-paths.R` checks where the scripts find JASP's packages, on made-up Flatpak, Windows and macOS layouts and on unpacked JASP installers when they are there (see the file's top). The scripts find JASP's modules above R's own folder (`paths.R`), so on another system any JASP's `Rscript` run from `src-tauri/r` works too; `CORALLINE_MODULE_LIBS` and `JASP_MODULES` point them elsewhere.

On Windows and macOS JASP has Liberation Sans, the figures' font, only inside its R package fontLiberation, which `apaUseFonts` registers. `src-tauri/fonts` holds Noto Sans 2.015 (SIL Open Font License, licence alongside), built into the program to draw the few characters Liberation Sans lacks there, cut down with fontTools to what a figure can need:

```sh
for s in Regular Bold Italic; do
  pyftsubset /usr/share/fonts/noto/NotoSans-$s.ttf --output-file=src-tauri/fonts/NotoSans-$s.ttf \
    --unicodes="U+0020-007E,U+00A0-024F,U+0370-03FF,U+0400-04FF,U+1E00-1EFF,U+2000-206F,U+2070-209F,U+20A0-20CF,U+2100-214F,U+2150-218F,U+2190-21FF,U+2200-22FF,U+2300-23FF,U+25A0-25FF,U+FFFD"
done
```

The corpus check runs every table in JASP's Data Library through the copier and checks it: no crashes, every number of JASP's in the copy, APA *p* values, no exponents outside Bayes factors, every column headed, *N* from the tables matching *N* from the data.

```sh
tests/corpus/dump.sh     # JSON from the installed JASP's Data Library (or a folder of .jasp files); needs a release build
tests/corpus/run.sh      # summary in the terminal, details in tests/corpus/report.html
```

What a pass looks like: `tests/apa/run.sh` ends with `passed N failed 0`, `tests/ui/run.sh` with `errors: 0 failed checks: 0` and a contrast line with 0 boxes below the limit, and `tests/corpus/run.sh` with 0 tables with problems and 0 with numbers missing from the copy. The counts grow with the tests and depend on your fixtures; on 2026-12-08 they were 570 APA tests, 31 interface tables, 9,208 contrast boxes and 472 corpus tables, and `cargo test --no-default-features` ran 66 + 2 + 2 tests.

## Performance

Coralline has to stay smooth on a basic laptop. `tests/perf/bench.py` measures it; it isn't run in CI, as the numbers depend on the computer, so compare two versions on the same computer in one run.

```sh
(cd src-tauri && cargo build --release --no-default-features)
python3 -I tests/perf/bench.py cli --bin old=/path/to/old/coralline --bin new=src-tauri/target/release/coralline
python3 -I tests/perf/bench.py ui --ui old=/path/to/old/ui --ui new=ui --figures FOLDER --profile 25
```

- `cli` times `coralline --json` and its peak memory on every file of the installed JASP's Data Library, and on three it makes bigger (200 analyses, 197,000 rows, a data set of 178,000 rows by 29 columns). `BENCH_ALL=1` lists every file.
- `ui` opens one big file (every table of `tests/corpus/fixtures`, about 470, and 60 or more figures) in headless Chrome with the processor slowed down four times, through a stand-in for the app's commands, and times the first render, the figures arriving, a reload (Ctrl+R), a new first table number, leaving a table out and putting it back, typing a search, J and K, C, Shift+C and scrolling. `--figures FOLDER` takes real figures: `coralline --figures FILE.jasp > FOLDER/NAME.json` for Data Library files (NAME as the file is called there, such as `Album Sales`); without it the figures are made up. `--profile N` lists the functions that take the most time (`--profile-step reload` for one step), `--reduced` turns on Reduce effects, `--throttle 1` runs at full speed.
- `--snapshot FILE` writes every card and every copy as HTML (`FILE-NAME.json` per `--ui`): two versions that should give the same output must give the same snapshot, byte for byte.

## The window test

The tests above run the page in Chrome. `tools/window-smoke.sh` runs the real app window (WebKitGTK, with the app's Content Security Policy, navigation guard and commands) on Linux, in a private KDE compositor that draws to memory, so nothing appears on the screen. Run it before a release and after changes to `app.rs`, `tauri.conf.json`, the capabilities or how the page talks to the app.

```sh
(cd src-tauri && cargo build)     # the program it runs; CORALLINE_BIN=path runs another one
tools/window-smoke.sh             # Beer Goggles and Invisibility Cloak from JASP's Data Library, or: tools/window-smoke.sh FILE.jasp OTHER.jasp
```

It needs `kwin_wayland`, Xwayland, `dbus-run-session`, `spectacle`, `xdotool` and `gio`, JASP's Flatpak for the figures, and at least 3 GB of free memory (it stops the app below that). Each run gets its own D-Bus session, home and runtime folders, and a stand-in `xdg-open` that records links rather than opening a browser. There are two runs:

- Wayland: the first file opens and its figures finish (it waits up to 5 minutes); starting Coralline again with the other file, then with a file whose name isn't UTF-8, opens them in the window already open, and no second Coralline stays running;
- X11, through the compositor's own Xwayland, so `xdotool` can press keys, click and count windows, with the program copied to a folder whose name has every character a desktop entry has to escape (`$`, `"`, `` ` ``, `%`, `\`, a space) and a `=` (so the entry starts it through `coralline-launch`, and an executable file ending in `.jasp` opened through the entry must reach Coralline, not run): a figure card, the shortcuts sheet (F1), the menu, the Dark theme (the launcher entry gets the dark icon; its `MimeType` and the file type are checked with `gio`), Ctrl+R, Feedback (the link it asks for is checked), opening the other file through the launcher entry with `gio launch` while the window is minimised (the Exec line works, the same window opens it and comes back, still one window), a second launch with a name that isn't UTF-8, and the open-file dialog with such a file.

It prints PASS and FAIL lines and exits with 1 on a FAIL. The screenshots, each run's output and the summary go to a new folder in `/tmp` (or `SMOKE_OUT=DIR`); look at the screenshots as well, for styles, tables, figures and the menu. `CORALLINE_CONSOLE=1`, which the test sets, makes the app write the page's console messages (Content Security Policy refusals among them) to its output; the page logs `coralline: ...` lines when a file opens, the figures change state and a message shows, which the test waits for. Lines that look like errors are collected in `wayland-errors.txt` and `x11-errors.txt`. `SMOKE_MODES=x11` runs one of the two. Not tested: dropping files (`xdotool` can't drag from another app), and keyboard focus after a second launch (KWin gives it only with an activation token, which the hand-over doesn't carry).

## The APA code

The APA rules are JASP code (`table.js` and its tests in `utils-test.js`). They are changed in a jasp-desktop checkout first and copied here with `tools/sync-jasp-js.sh`, which also records the commit in `ui/vendor/jasp/SOURCE.md`. Don't edit the copies in `ui/vendor/jasp` or `tests/apa`.

## CI

CI (`.github/workflows/ci.yml`) runs on every push to `main` and every pull request, and the Release workflow runs it again before it releases:

- the Rust tests and a debug build on Linux, macOS and Windows, with Rust 1.90 and stable;
- clippy with warnings as errors (`cargo clippy --all-targets -- -D warnings`, with and without `--no-default-features`), on Linux with stable Rust;
- `tests/apa/run.sh`;
- `tools/check-release.sh`: the version is the same in `Cargo.toml`, `tauri.conf.json` and `Cargo.lock`, and the files the release workflow builds are the ones the installers and the README download;
- shellcheck on `install.sh`, `install.command` and `tools/check-release.sh`, and PSScriptAnalyzer on `install.ps1`;
- `install.sh` and `install.ps1` install the latest release on a clean runner and uninstall it again, checking that nothing is left and that the Windows user PATH comes back unchanged.

The `figures` job installs JASP 0.99.0 on Windows (the MSI, and in a second leg the zip unpacked into `Program Files\JASP 0.99`) and macOS (arm64, in /Applications) and checks `coralline --figures` on four files of JASP's Data Library with `tools/check-figures.py` (no errors, at least 75% of each file's figures trusted), on Windows with a cache folder whose path has a space and `Ħ`. It then stops a run of a file with two modules after 15 seconds (`CORALLINE_RUN_LIMIT`) and checks that no R is left running. The results are kept as the run's `figures-*` artifacts. It is slow (JASP is 1.3 to 1.6 GB, kept in the Actions cache), so it runs only on pushes to main and from the Actions tab (**Run workflow**). Finding JASP on Windows and macOS (`src-tauri/src/runner.rs`) is also tested on Linux, against unpacked installers when they are in `~/.cache/jasp-installers/x` (or `CORALLINE_TEST_INSTALLERS`): `Windows-0.99.0` and `Windows-0.98.8` (the zips, `7z x`), `msi-0.99.0/ProgramFiles64Folder/JASP` and `mac-0.99.0/JASP-0.99.0.0-macOS-arm64/JASP.app` (`7z x -snld -sns-`).

Not in CI: the R tests (`test-apastyle.R`, `test-engine.R`, `test-readjasp.R`, `test-paths.R`, `test-sessions.R`) need JASP's own R from Flathub, which is too heavy for every push, so run them by hand when you change `src-tauri/r/`. The release builds (`--release` for the four targets) only run when a tag is pushed; if one fails, the release stays a draft.

## Releases

Set the version in `src-tauri/Cargo.toml` and `src-tauri/tauri.conf.json` (then build once, which updates `Cargo.lock`), and push a tag `vX.Y.Z` with that version and a section in `CHANGELOG.md`. The Release workflow first runs all of CI (above), then stops when the tag and the two files don't agree (`tools/check-release.sh vX.Y.Z` checks it locally; CI checks that the files agree on every push). It creates a draft GitHub release from that section, adds the Linux, Windows and macOS builds, and publishes the release only when every build is in it, together with `SHA256SUMS`, the checksums the installers check their download against. The installers download from the latest published release, so they never see a half-built one. If a build fails, the release stays a draft: fix the cause and re-run the failed jobs, or delete the draft and the tag and tag again.

To try the installers against your own files, put the release's files (the builds and `SHA256SUMS`) in a folder and point `CORALLINE_DOWNLOAD_URL` at it: `HOME=$(mktemp -d) CORALLINE_DOWNLOAD_URL=file:///path/to/folder sh install.sh`. `install.ps1` needs an `http://` address (`python3 -m http.server` in that folder).

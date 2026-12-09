"""Performance benchmark: how fast Coralline reads files and how smooth its window stays on a slow computer.
Not part of CI: the numbers depend on the computer, so compare two versions on the same one.

  python3 -I tests/perf/bench.py cli [--bin NAME=PATH ...] [--library DIR] [--runs N] [--keep DIR]
      Times `coralline --json` and its peak memory on every .jasp file in the Data Library (default: the installed
      JASP Flatpak's) and on three files made bigger from it: 200 analyses, 197,000 rows, and 178,000 rows by 29
      columns. BENCH_ALL=1 lists every file.
      Default binary: src-tauri/target/release/coralline. Give two --bin to compare builds.

  python3 -I tests/perf/bench.py ui [--ui NAME=DIR ...] [--figures DIR] [--runs N] [--throttle N] [--profile N] [--snapshot FILE] [--reduced]
      Opens one big file (every table of tests/corpus/fixtures, about 470, and 60 figures) in headless Chrome with
      the CPU slowed down 4 times (a basic laptop), through a stand-in for the app's Tauri commands, and times: the
      first render, the figures arriving, a reload (Ctrl+R), a new first table number (a render of the same file),
      leaving the first table out and putting it back, typing a search, J/K, copying one table (C) and all of them
      (Shift+C), and scrolling. Default: ui/.
      --figures: a folder of `coralline --figures FILE.jasp` outputs named like the Data Library file
      ("Album Sales.json"); without it the figures are JASP's own pictures with made-up titles. --profile N lists
      the N functions with the most time of their own (--profile-step NAME: in one step only: open, figures,
      reload, renumber, leave, back, search, jk, copy, copyAll or scroll). --snapshot FILE writes every card's APA output and the
      page's HTML, to check that a change leaves the output byte for byte the same. --reduced: Reduce effects on.
"""
import json, os, pathlib, re, shutil, sqlite3, statistics, subprocess, sys, tempfile, zipfile

here = pathlib.Path(__file__).resolve().parent
root = here.parent.parent


def library_default():
    try:
        loc = subprocess.run(["flatpak", "info", "--show-location", "org.jaspstats.JASP"], capture_output=True, text=True, check=True).stdout.strip()
    except (OSError, subprocess.CalledProcessError):
        sys.exit("bench: JASP's Flatpak not found; give --library DIR")
    return pathlib.Path(loc) / "files/Resources/Data Sets/Data Library"


def option(args, name, default=None, many=False):
    found = [args[i + 1] for i, a in enumerate(args) if a == name and i + 1 < len(args)]
    return found if many else (found[-1] if found else default)


# ---- The command line ----

def rewrite_jasp(src, dst, analyses=None, sqlite_path=None):
    """A copy of the .jasp file src with its analyses.json and/or internal.sqlite replaced"""
    with zipfile.ZipFile(src) as zin, zipfile.ZipFile(dst, "w", zipfile.ZIP_DEFLATED) as zout:
        for info in zin.infolist():
            if info.filename == "analyses.json" and analyses is not None:
                zout.writestr("analyses.json", json.dumps(analyses))
            elif info.filename == "internal.sqlite" and sqlite_path is not None:
                zout.write(sqlite_path, "internal.sqlite")
            else:
                zout.writestr(info, zin.read(info))


def more_rows(src, dst, work, doublings):
    """src with every data set row repeated 2^doublings times"""
    db = work / ("rows-" + dst.stem + ".sqlite")
    with zipfile.ZipFile(src) as z:
        db.write_bytes(z.read("internal.sqlite"))
    con = sqlite3.connect(db)
    for (table,) in con.execute("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'DataSet\\_%' ESCAPE '\\'").fetchall():
        cols = [r[1] for r in con.execute('PRAGMA table_info("%s")' % table) if r[1] != "rowNumber"]
        names = ", ".join('"%s"' % c for c in cols)
        for _ in range(doublings):
            con.execute('INSERT INTO "%s" (%s) SELECT %s FROM "%s"' % (table, names, names, table))
    con.commit()
    rows = con.execute('SELECT count(*) FROM "DataSet_1"').fetchone()[0]
    con.close()
    rewrite_jasp(src, dst, sqlite_path=db)
    db.unlink()
    return rows


def more_analyses(src, dst, copies):
    """src with its analyses repeated `copies` times (each with its own id)"""
    with zipfile.ZipFile(src) as z:
        data = json.loads(z.read("analyses.json"))
    first = data["analyses"]
    top = max(a.get("id", 0) for a in first) + 1
    data["analyses"] = [dict(a, id=a.get("id", 0) + k * top) for k in range(copies) for a in first]
    rewrite_jasp(src, dst, analyses=data)
    return len(data["analyses"])


def big_files(library, out):
    out.mkdir(parents=True, exist_ok=True)
    made = []
    plans = [("Many analyses (x50)", "3. ANOVA/Erotic Pictures and Love.jasp", lambda s, d: "%d analyses" % more_analyses(s, d, 50)),
             ("Many rows", "3. ANOVA/Beer Goggles.jasp", lambda s, d: "%d rows" % more_rows(s, d, out, 12)),
             ("Big data set", "4. Regression/Glasgow Norms.jasp", lambda s, d: "%d rows" % more_rows(s, d, out, 5))]
    for name, rel, make in plans:
        src, dst = library / rel, out / (name + ".jasp")
        if not src.exists():
            print("  skipped %s: %s not found" % (name, rel))
            continue
        if not dst.exists():
            what = make(src, dst)
            print("  made %s: %s, %.0f MB" % (dst.name, what, dst.stat().st_size / 1e6))
        made.append(dst)
    return made


# Run from a small process of its own: a child's peak memory includes what its parent held when it forked
RUN_ONE = r"""
import os, sys, time
start = time.perf_counter()
pid = os.fork()
if pid == 0:
    fd = os.open(os.devnull, os.O_WRONLY)
    os.dup2(fd, 1)
    os.dup2(fd, 2)
    os.execv(sys.argv[1], [sys.argv[1], "--json", sys.argv[2]])
_, status, usage = os.wait4(pid, 0)
print(time.perf_counter() - start, usage.ru_maxrss, os.waitstatus_to_exitcode(status))
"""


def run_once(binary, path):
    """Wall time in seconds and peak memory in MB of one `coralline --json` (the floor is about 5 MB)"""
    out = subprocess.run([sys.executable, "-I", "-S", "-c", RUN_ONE, binary, str(path)], capture_output=True, text=True, check=True).stdout.split()
    return float(out[0]), int(out[1]) / 1024, int(out[2])


def cli(args):
    bins = [b.split("=", 1) for b in option(args, "--bin", many=True)] or [["current", str(root / "src-tauri/target/release/coralline")]]
    for _, path in bins:
        if not os.access(path, os.X_OK):
            sys.exit("bench: no program at %s (cargo build --release --no-default-features)" % path)
    library = pathlib.Path(option(args, "--library") or library_default())
    runs = int(option(args, "--runs", "3"))
    keep = option(args, "--keep")
    work = pathlib.Path(keep) if keep else pathlib.Path(tempfile.mkdtemp(prefix="coralline-bench-"))
    try:
        files = sorted(library.rglob("*.jasp"))
        print("Data Library: %d files; big files in %s" % (len(files), work))
        big = big_files(library, work)
        rows = []
        for group, paths in (("Data Library", files), ("big", big)):
            for path in paths:
                row = {"file": path.stem, "group": group}
                for name, binary in bins:
                    results = [run_once(binary, path) for _ in range(runs)]
                    row[name] = (statistics.median(r[0] for r in results), max(r[1] for r in results), results[0][2])
                rows.append(row)
        names = [n for n, _ in bins]
        print("\n%-40s" % "file" + "".join("%22s" % ("%s s / MB" % n) for n in names))
        for row in rows:
            if row["group"] == "big" or os.environ.get("BENCH_ALL"):
                print("%-40s" % row["file"][:40] + "".join("%13.3f %7.0f%s" % (row[n][0], row[n][1], "!" if row[n][2] else " ") for n in names))
        lib = [r for r in rows if r["group"] == "Data Library"]
        if lib:
            print("%-40s" % ("Data Library, all %d (sum s / max MB)" % len(lib)) + "".join("%13.3f %7.0f " % (sum(r[n][0] for r in lib), max(r[n][1] for r in lib)) for n in names))
            slow = max(lib, key=lambda r: r[names[0]][0])
            print("%-40s" % ("slowest: " + slow["file"])[:40] + "".join("%13.3f %7.0f " % slow[n][:2] for n in names))
        failed = [(r["file"], n) for r in rows for n in names if r[n][2]]
        if failed:
            print("non-zero exit (marked !):", ", ".join("%s (%s)" % f for f in failed))
    finally:
        if not keep:
            shutil.rmtree(work, ignore_errors=True)


# ---- The window ----

class DevTools:
    """Chrome's DevTools protocol over --remote-debugging-pipe (fd 3 in, fd 4 out, messages end in NUL)"""
    def __init__(self, browser, profile):
        r_in, w_in = os.pipe()
        r_out, w_out = os.pipe()
        def fds():
            os.dup2(r_in, 3)
            os.dup2(w_out, 4)
        self.proc = subprocess.Popen([browser, "--headless=new", "--disable-gpu", "--no-first-run", "--hide-scrollbars",
                                      "--allow-file-access-from-files", "--remote-debugging-pipe", "--user-data-dir=" + profile],
                                     preexec_fn=fds, pass_fds=(3, 4), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        os.close(r_in)
        os.close(w_out)
        self.w, self.r = os.fdopen(w_in, "wb", buffering=0), os.fdopen(r_out, "rb", buffering=0)
        self.buf, self.next, self.events = b"", 0, []

    def _read(self):
        while b"\0" not in self.buf:
            chunk = self.r.read(1 << 20)
            if not chunk:
                raise RuntimeError("Chrome closed the pipe")
            self.buf += chunk
        msg, self.buf = self.buf.split(b"\0", 1)
        return json.loads(msg)

    def call(self, method, session=None, **params):
        self.next += 1
        msg = {"id": self.next, "method": method, "params": params}
        if session:
            msg["sessionId"] = session
        self.w.write(json.dumps(msg).encode() + b"\0")
        while True:
            m = self._read()
            if m.get("id") == self.next:
                if "error" in m:
                    raise RuntimeError(method + ": " + m["error"].get("message", ""))
                return m["result"]
            self.events.append(m)

    def wait_event(self, name):
        while True:
            for i, m in enumerate(self.events):
                if m.get("method") == name:
                    return self.events.pop(i)
            self.events.append(self._read())

    def close(self):
        try:
            self.call("Browser.close")
        except Exception:
            pass
        self.proc.wait(timeout=30)


PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="


def big_fixture(figures_dir, min_figures):
    """Every corpus fixture as one file, and figures for its analyses"""
    analyses, offsets = [], {}
    for p in sorted((root / "tests/corpus/fixtures").glob("*.json")):
        data = json.loads(p.read_text(encoding="utf-8"))
        offsets[p.stem.split("~")[-1]] = len(analyses)
        for a in data.get("analyses", []):
            analyses.append(dict(a, id=len(analyses) + 1))
    if not analyses:
        sys.exit("bench: no fixtures in tests/corpus/fixtures (tests/corpus/dump.sh)")
    options = [{} for _ in analyses]
    found = []
    for p in sorted(pathlib.Path(figures_dir).glob("*.json")) if figures_dir else []:
        if p.stem not in offsets:
            continue
        run = json.loads(p.read_text(encoding="utf-8"))
        at = offsets[p.stem]
        for k, o in enumerate(run.get("options") or []):
            if at + k < len(options):
                options[at + k] = o
        for fig in run.get("figures") or []:
            found.append(dict(fig, analysis=at + fig["analysis"]))
    if not found:
        # Made-up figures, one per analysis with a table, with JASP's picture only
        for k, a in enumerate(analyses):
            if a.get("tables"):
                found.append({"analysis": k + 1, "name": "plot%d" % k, "title": (a["tables"][0] or {}).get("title") or "Plot",
                              "original": PNG, "widthIn": 6, "heightIn": 4, "why": "made up for the benchmark"})
    figs = []
    while len(figs) < min_figures:
        figs += [dict(f, name="%s_%d" % (f.get("name", "p"), len(figs) // max(1, len(found)))) if figs else f for f in found]
    return {"analyses": analyses}, {"figures": figs, "options": options}


# Steps run in the page; each returns after the next two frames, so style, layout and paint are in the time.
PAGE_JS = r"""
window.perf = (function () {
	const frames = function () { return new Promise(function (done) { requestAnimationFrame(function () { requestAnimationFrame(function () { setTimeout(done, 0); }); }); }); };
	const key = function (k, shift) { document.dispatchEvent(new KeyboardEvent("keydown", { key: k, shiftKey: !!shift, bubbles: true })); };
	const timed = async function (fn) { const t = performance.now(); await fn(); await frames(); return performance.now() - t; };
	const ready = async function () { while (!window.__perfReady) await frames(); };
	return {
		open: async function () { await ready(); return timed(async function () { window.__perfOpen(); await window.__perfOpened; }); },
		figures: function () { return timed(async function () { window.__perfFigures(); await window.__perfFiguresDone; }); },
		reload: function () { return timed(async function () { const opened = window.__perfNextOpen(); document.dispatchEvent(new KeyboardEvent("keydown", { key: "r", ctrlKey: true, bubbles: true })); await opened; }); },
		renumber: function () { return timed(function () { const f = document.getElementById("startNumber"); f.value = String((+f.value || 1) + 1); f.dispatchEvent(new Event("change")); }); },
		// Leave the first table out, then put it back (both renumber every table after it)
		leave: function () { return timed(function () { document.querySelector("#tables .card:not(.left-out) .card-menu button:nth-of-type(2)").click(); }); },
		back: function () { return timed(function () { document.querySelector('#tables .card.left-out [data-ctl="back"]').click(); }); },
		search: async function () {
			const s = document.getElementById("search"), word = "regression";
			const times = [];
			for (let i = 1; i <= word.length; i++)
				times.push(await timed(function () { s.value = word.slice(0, i); s.dispatchEvent(new Event("input")); }));
			times.push(await timed(function () { s.value = ""; s.dispatchEvent(new Event("input")); }));
			return times;
		},
		jk: async function (n) {
			const times = [];
			for (let i = 0; i < n; i++) times.push(await timed(function () { key("k"); }));
			for (let i = 0; i < n; i++) times.push(await timed(function () { key("j"); }));
			return times;
		},
		copy: function () { return timed(async function () { const done = window.__perfCopied(); key("c"); await done; }); },
		copyAll: function () { return timed(async function () { const done = window.__perfCopied(); key("C", true); await done; }); },
		scroll: async function () {
			const t = document.getElementById("tables"), times = [];
			t.scrollTop = 0;
			await frames();
			let last = performance.now();
			for (let y = 0; y < t.scrollHeight - t.clientHeight && times.length < 120; y += 600) {
				t.scrollTop = y;
				await new Promise(requestAnimationFrame);
				const now = performance.now();
				times.push(now - last);
				last = now;
			}
			return times;
		},
		cards: function () { return document.querySelectorAll("#tables .card").length; },
		snapshot: async function () {
			await new Promise(function (done) { setTimeout(done, 3000); });  // the copy buttons' "Copied" is over
			// Without the classes that depend on timing (animations, the current card)
			const tidy = function (html) { return html.replace(/ class="([^"]*)"/g, function (all, c) { return ' class="' + c.split(" ").filter(function (x) { return !/^(enter|settle|leaving|current|swap-in|pop-in|out)$/.test(x); }).join(" ") + '"'; }).replace(/ class=""/g, ""); };
			const out = { page: tidy(document.getElementById("tables").innerHTML), side: tidy(document.getElementById("side").innerHTML), copies: window.__perfCopies };
			return JSON.stringify(out);
		}
	};
})();
"""

# A stand-in for window.__TAURI__: the file and the figures come from the bench, the clipboard is a list
TAURI_JS = r"""
(function () {
	let openFile, figuresDone, pending = [];
	window.__perfCopies = [];
	let copied = null;
	window.__perfOpened = new Promise(function (r) { openFile = r; });
	window.__perfFiguresDone = new Promise(function (r) { figuresDone = r; });
	let figuresStart, nextOpen = null;
	const figuresWait = new Promise(function (r) { figuresStart = r; });
	window.__perfOpen = function () { pending.shift()(); };
	window.__perfFigures = function () { figuresStart(); };
	window.__perfNextOpen = function () { return new Promise(function (r) { nextOpen = r; }); };
	window.__perfCopied = function () { return new Promise(function (r) { copied = r; }); };
	const fresh = function () { return JSON.parse(window.__perfFileText); };
	const commands = {
		initial_file: function () { return new Promise(function (r) { pending.push(function () { r("/bench/Big file.jasp"); }); }); },
		file_stamp: function () { return Promise.resolve("1"); },
		open_jasp: function () { const done = nextOpen || openFile; nextOpen = null; setTimeout(done, 0); return Promise.resolve(fresh()); },
		figures_available: function () { return Promise.resolve(true); },
		make_figures: function () { return figuresWait.then(function () { const d = JSON.parse(window.__perfFiguresText); setTimeout(figuresDone, 0); return d; }); },
		copy_apa: function (a) { window.__perfCopies.push(a.html); if (copied) copied(); return Promise.resolve(); },
		copy_text: function (a) { window.__perfCopies.push(a.text); if (copied) copied(); return Promise.resolve(); },
		app_info: function () { return Promise.resolve({ version: "bench", os: "linux" }); }
	};
	window.__TAURI__ = {
		core: { invoke: function (name, args) { return commands[name] ? commands[name](args || {}) : Promise.resolve(null); } },
		event: { listen: function () { return Promise.resolve(function () {}); } },
		window: { getCurrentWindow: function () { return { setTitle: function () { return Promise.resolve(); } }; } },
		webview: { getCurrentWebview: function () { return { onDragDropEvent: function () { return Promise.resolve(function () {}); } }; } },
		dialog: { open: function () { return Promise.resolve(null); } }
	};
	window.addEventListener("load", function () { window.__perfReady = true; });
})();
"""


def build_page(ui, file, figs, reduced):
    page = (ui / "index.html").read_text(encoding="utf-8")
    data = ("<script>window.__perfFileText = " + json.dumps(json.dumps(file)).replace("</", "<\\/") + ";"
            "window.__perfFiguresText = " + json.dumps(json.dumps(figs)).replace("</", "<\\/") + ";"
            + ("localStorage.setItem('coralline.reduced', 'true');" if reduced else "") + "</script>")
    page = page.replace('<script src="app.js"></script>', data + "<script>" + TAURI_JS + "</script>" + '<script src="app.js"></script><script>' + PAGE_JS + "</script>")
    path = ui / "_perf.html"
    path.write_text(page, encoding="utf-8")
    return path


def profile_top(profile, n):
    nodes = {node["id"]: node for node in profile["nodes"]}
    interval = {}
    stamps, samples = profile.get("timeDeltas", []), profile.get("samples", [])
    for sid, dt in zip(samples, stamps[1:] + [0]):
        interval[sid] = interval.get(sid, 0) + dt
    own = {}
    for nid, us in interval.items():
        f = nodes[nid]["callFrame"]
        name = "%s %s:%d" % (f["functionName"] or "(anonymous)", f["url"].rsplit("/", 1)[-1], f["lineNumber"] + 1) if f["url"] else f["functionName"]
        own[name] = own.get(name, 0) + us
    total = sum(own.values()) or 1
    return [(name, us / 1000, 100 * us / total) for name, us in sorted(own.items(), key=lambda x: -x[1])[:n]]


def ui_run(browser, page, throttle, profile_n, snapshot, profile_step=None):
    with tempfile.TemporaryDirectory(prefix="coralline-bench-") as profile:
        dt = DevTools(browser, profile)
        try:
            target = dt.call("Target.createTarget", url="about:blank")["targetId"]
            s = dt.call("Target.attachToTarget", targetId=target, flatten=True)["sessionId"]
            dt.call("Emulation.setDeviceMetricsOverride", s, width=1280, height=800, deviceScaleFactor=1, mobile=False)
            dt.call("Page.enable", s)
            dt.call("Performance.enable", s)
            if profile_n:
                dt.call("Profiler.enable", s)
                dt.call("Profiler.setSamplingInterval", s, interval=200)
            dt.call("Page.navigate", s, url=page.as_uri())
            dt.wait_event("Page.loadEventFired")
            dt.call("Emulation.setCPUThrottlingRate", s, rate=throttle)
            js = lambda expr: dt.call("Runtime.evaluate", s, expression=expr, awaitPromise=True, returnByValue=True, timeout=600000)["result"].get("value")
            metrics = lambda: {m["name"]: m["value"] for m in dt.call("Performance.getMetrics", s)["metrics"]}
            out, costs = {}, {}
            if profile_n and not profile_step:
                dt.call("Profiler.start", s)
            top = None
            for name, expr in (("open", "perf.open()"), ("figures", "perf.figures()"), ("reload", "perf.reload()"), ("renumber", "perf.renumber()"), ("leave", "perf.leave()"), ("back", "perf.back()"),
                               ("search", "perf.search()"), ("jk", "perf.jk(10)"), ("copy", "perf.copy()"), ("copyAll", "perf.copyAll()"), ("scroll", "perf.scroll()")):
                if profile_n and profile_step == name:
                    dt.call("Profiler.start", s)
                before = metrics()
                out[name] = js(expr)
                after = metrics()
                if profile_n and profile_step == name:
                    top = profile_top(dt.call("Profiler.stop", s)["profile"], profile_n)
                costs[name] = {k: 1000 * (after[k] - before[k]) for k in ("ScriptDuration", "RecalcStyleDuration", "LayoutDuration", "TaskDuration")}
            if profile_n and not profile_step:
                top = profile_top(dt.call("Profiler.stop", s)["profile"], profile_n)
            out["cards"] = js("perf.cards()")
            snap = js("perf.snapshot()") if snapshot else None
        finally:
            dt.close()
    return out, costs, top, snap


def ui(args):
    uis = [u.split("=", 1) for u in option(args, "--ui", many=True)] or [["current", str(root / "ui")]]
    runs = int(option(args, "--runs", "3"))
    throttle = float(option(args, "--throttle", "4"))
    profile_n = int(option(args, "--profile", "0"))
    profile_step = option(args, "--profile-step")
    snapshot = option(args, "--snapshot")
    reduced = "--reduced" in args
    browser = next((shutil.which(n) for n in ("google-chrome-stable", "google-chrome", "chromium", "chromium-browser") if shutil.which(n)), None)
    if not browser:
        sys.exit("bench: Chrome not found")
    file, figs = big_fixture(option(args, "--figures"), int(option(args, "--min-figures", "60")))
    tables = sum(len(a.get("tables") or []) for a in file["analyses"])
    print("Big file: %d analyses, %d tables, %d figures; CPU %gx slower%s" % (len(file["analyses"]), tables, len(figs["figures"]), throttle, ", Reduce effects" if reduced else ""))
    results = {}
    for name, folder in uis:
        page = build_page(pathlib.Path(folder).resolve(), file, figs, reduced)
        try:
            runs_out = [ui_run(browser, page, throttle, profile_n if k == 0 else 0, snapshot if k == 0 else None, profile_step) for k in range(runs)]
        finally:
            page.unlink(missing_ok=True)
        results[name] = runs_out
        if snapshot:
            target = snapshot if len(uis) == 1 else re.sub(r"(\.\w+)?$", "-" + name + r"\1", snapshot, count=1)
            pathlib.Path(target).write_text(runs_out[0][3], encoding="utf-8")
        if profile_n:
            print("\n%s: functions with the most time of their own (first run, %s)" % (name, profile_step or "all steps"))
            for fn, ms, pc in runs_out[0][2]:
                print("  %8.0f ms %5.1f%%  %s" % (ms, pc, fn))
    names = list(results)
    med = lambda xs: statistics.median(xs)
    def value(name, step, how):
        vals = []
        for out, _, _, _ in results[name]:
            v = out[step]
            vals.append(how(v) if isinstance(v, list) else v)
        return med(vals)
    rows = [("first render (ms)", "open", None), ("figures arrive (ms)", "figures", None), ("reload, Ctrl+R (ms)", "reload", None),
            ("render, new first number (ms)", "renumber", None), ("leave out the first table (ms)", "leave", None),
            ("put it back in (ms)", "back", None), ("search, per key (ms, median)", "search", med),
            ("search, slowest key (ms)", "search", max), ("J/K, per step (ms, median)", "jk", med), ("copy one, C (ms)", "copy", None),
            ("copy all, Shift+C (ms)", "copyAll", None), ("scroll, per frame (ms, median)", "scroll", med), ("scroll, slowest frame (ms)", "scroll", max)]
    print("\n%-34s" % "median of %d runs" % runs + "".join("%14s" % n for n in names))
    for label, step, how in rows:
        print("%-34s" % label + "".join("%14.1f" % value(n, step, how) for n in names))
    print("%-34s" % "cards" + "".join("%14d" % results[n][0][0]["cards"] for n in names))
    print("\nMain-thread time per step (first run, ms): script / style / layout")
    for n in names:
        costs = results[n][0][1]
        print("  %s: " % n + ", ".join("%s %.0f/%.0f/%.0f" % (k, c["ScriptDuration"], c["RecalcStyleDuration"], c["LayoutDuration"]) for k, c in costs.items()))


def main():
    args = sys.argv[1:]
    if not args or args[0] not in ("cli", "ui"):
        sys.exit(__doc__)
    (cli if args[0] == "cli" else ui)(args[1:])


if __name__ == "__main__":
    main()

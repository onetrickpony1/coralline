"""Contrast check: every piece of interface text outside the white table paper, in every theme, with and
without Reduce effects, in the main view, its hover states, the menus, the shortcuts sheet, a toast and the
open What changed and to-do help. WCAG AA: 4.5:1, or 3:1 for large text.

Each scene is opened in headless Chrome (driven over its DevTools pipe). The page lists the text boxes and
their colours (contrast.js), then all text is made transparent and the same page is screenshotted, so each
box's real background (glass over the coloured field) can be read pixel by pixel. The text colour, with the
opacity of everything above it, is blended over each pixel. A box passes when its 10th percentile ratio does:
the median would hide the lighter top of a gradient. Also checked at 3:1 (WCAG 1.4.11): icons, field edges,
the focus ring, the off switch and the chosen filter.

Usage: python3 -I tests/ui/contrast.py [--json OUT.json] [--all]   (--all lists passing text too)
Needs the fixtures in tests/ui/fixtures and Chrome. Exit code 1 when any text is below the limit."""
import base64, concurrent.futures, html, urllib.parse, json, os, pathlib, re, shutil, struct, subprocess, sys, tempfile, zlib

here = pathlib.Path(__file__).resolve().parent
root = here.parent.parent
W, H = 1280, 800


def chrome():
    for name in ("google-chrome-stable", "google-chrome", "chromium", "chromium-browser"):
        path = shutil.which(name)
        if path:
            return path
    sys.exit("contrast: Chrome not found")


def read_png(data):
    """RGB rows of an 8-bit, non-interlaced PNG (what Chrome writes)."""
    assert data[:8] == b"\x89PNG\r\n\x1a\n"
    pos, idat = 8, b""
    while pos < len(data):
        length, kind = struct.unpack(">I4s", data[pos:pos + 8])
        chunk = data[pos + 8:pos + 8 + length]
        if kind == b"IHDR":
            width, height, depth, ctype, _, _, interlace = struct.unpack(">IIBBBBB", chunk)
            assert depth == 8 and interlace == 0 and ctype in (2, 6)
        elif kind == b"IDAT":
            idat += chunk
        pos += 12 + length
    bpp = 4 if ctype == 6 else 3
    raw = zlib.decompress(idat)
    stride = width * bpp
    rows, prev = [], bytearray(stride)
    for y in range(height):
        f = raw[y * (stride + 1)]
        line = bytearray(raw[y * (stride + 1) + 1:(y + 1) * (stride + 1)])
        if f == 1:
            for i in range(bpp, stride):
                line[i] = (line[i] + line[i - bpp]) & 255
        elif f == 2:
            line = bytearray((a + b) & 255 for a, b in zip(line, prev))
        elif f == 3:
            for i in range(stride):
                left = line[i - bpp] if i >= bpp else 0
                line[i] = (line[i] + ((left + prev[i]) >> 1)) & 255
        elif f == 4:
            for i in range(stride):
                a = line[i - bpp] if i >= bpp else 0
                b = prev[i]
                c = prev[i - bpp] if i >= bpp else 0
                p = a + b - c
                pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
                line[i] = (line[i] + (a if pa <= pb and pa <= pc else b if pb <= pc else c)) & 255
        rows.append(line)
        prev = line
    return width, height, bpp, rows


LIN = [((c / 255) / 12.92 if c / 255 <= 0.04045 else (((c / 255) + 0.055) / 1.055) ** 2.4) for c in range(256)]


def lum(r, g, b):
    return 0.2126 * LIN[r] + 0.7152 * LIN[g] + 0.0722 * LIN[b]


def parse_color(text):
    m = re.match(r"rgba?\(([^)]*)\)", text)
    if m:
        parts = [float(x) for x in re.split(r"[ ,/]+", m.group(1).strip()) if x]
        return parts[:3], (parts[3] if len(parts) > 3 else 1.0)
    m = re.match(r"color\(srgb ([^)]*)\)", text)   # what color-mix() computes to
    if m:
        parts = [x for x in re.split(r"[ /]+", m.group(1).strip()) if x]
        return [float(x) * 255 for x in parts[:3]], (float(parts[3]) if len(parts) > 3 else 1.0)
    raise ValueError("colour " + text)


def ratio_of(item, png):
    width, height, bpp, rows = png
    (cr, cg, cb), alpha = parse_color(item["color"])
    a = alpha * item["opacity"]
    s = item.get("dpr", 1)
    x0, y0, x1, y1 = [int(round(v * s)) for v in item["box"]]
    ratios = []
    for y in range(max(y0, 0), min(y1, height)):
        row = rows[y]
        for x in range(max(x0, 0), min(x1, width)):
            i = x * bpp
            r, g, b = row[i], row[i + 1], row[i + 2]
            fr, fg, fb = (round(a * cr + (1 - a) * r), round(a * cg + (1 - a) * g), round(a * cb + (1 - a) * b))
            l1, l2 = lum(min(max(fr, 0), 255), min(max(fg, 0), 255), min(max(fb, 0), 255)), lum(r, g, b)
            hi, lo = max(l1, l2), min(l1, l2)
            ratios.append((hi + 0.05) / (lo + 0.05))
    if not ratios:
        return None
    ratios.sort()
    return ratios[len(ratios) // 10], ratios[len(ratios) // 2]   # 10th percentile, median


def scenes():
    out = []
    for theme in ("light", "dark", "pink", "green"):
        for reduced in (False, True):
            base = {"theme": theme, "reduced": reduced}
            out += [
                dict(base, scene="main", fixture="Beer Goggles"),
                dict(base, scene="main", fixture="Beer Goggles", hover=True),
                dict(base, scene="open", fixture="Exam Anxiety"),
                dict(base, scene="filter", fixture="Exam Anxiety"),
                dict(base, scene="toast", fixture="Beer Goggles"),
                dict(base, scene="menu", fixture="Beer Goggles"),
                dict(base, scene="menu", fixture="Beer Goggles", hover=True),
                dict(base, scene="keys", fixture="Beer Goggles"),
                dict(base, scene="empty"),
                dict(base, scene="menu"),   # no file: disabled items
                dict(base, scene="main", fixture="Exam Anxiety", height=2400),   # the cards further down
                dict(base, scene="main", fixture="Album Sales", height=2400),
                dict(base, scene="focus", fixture="Beer Goggles", focus=".card .btn.primary"),
                dict(base, scene="focus", fixture="Beer Goggles", focus="#search"),
                dict(base, scene="focus", fixture="Beer Goggles", focus=".filters [aria-checked=true]"),
                dict(base, scene="drawer", fixture="Exam Anxiety", width=700),   # the table list over the tables in a narrow window
                dict(base, scene="drawer", fixture="Exam Anxiety", width=700, hover=True),
                dict(base, scene="figures", fixture="Beer Goggles", height=1400),
                dict(base, scene="figures", fixture="Beer Goggles", figures="running"),
                dict(base, scene="figures", fixture="Beer Goggles", figures="error"),
                dict(base, scene="jasp", fixture="Beer Goggles"),   # tables JASP couldn't compute or left empty
                dict(base, scene="empty", recent=True),
                dict(base, scene="empty", recent=True, hover=True),
                dict(base, scene="menu", fixture="Beer Goggles", recent=True),
            ]
    return out


def build_page():
    fixtures = {p.stem: json.loads(p.read_text(encoding="utf-8")) for p in sorted((here / "fixtures").glob("*.json"))}
    css = (root / "ui/app.css").read_text(encoding="utf-8")
    forced = css.replace(":hover", ".f-hover")
    still = "*, *::before, *::after, ::backdrop { animation: none !important; transition: none !important; }"
    page = (root / "ui/index.html").read_text(encoding="utf-8")
    page = page.replace('<link rel="stylesheet" href="app.css">', '<link rel="stylesheet" href="app.css"><style>' + forced + "\n" + still + "</style>")
    # Recent files for the start screen and the menu, when the scene asks for them (read by app.js at start)
    seed = ("<script>if (/%22recent%22/.test(location.hash)) localStorage.setItem('coralline.recent', JSON.stringify("
            "['/home/student/Documents/Statistics/Week 3 ANOVA.jasp', '/home/student/Documents/Thesis/Pilot study (final).jasp']));</script>")
    inject = seed + "<script>window.FIXTURES = " + json.dumps(fixtures).replace("</", "<\\/") + ";</script>"
    page = page.replace('<script src="app.js"></script>', inject + '<script src="app.js"></script><script src="../tests/ui/contrast.js"></script>')
    path = root / "ui/_contrast.html"
    path.write_text(page, encoding="utf-8")
    return path


class DevTools:
    """Chrome's DevTools protocol over --remote-debugging-pipe (fd 3 in, fd 4 out, messages end in NUL)."""
    def __init__(self, browser, profile):
        r_in, w_in = os.pipe()     # we write, Chrome reads (its fd 3)
        r_out, w_out = os.pipe()   # Chrome writes (its fd 4), we read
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
            chunk = self.r.read(1 << 16)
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


def run(args):
    page, opt, browser = args
    name = "-".join([opt["theme"], "reduced" if opt["reduced"] else "full", opt["scene"]] + (["hover"] if opt.get("hover") else [])
                    + ([re.sub(r"\W", "", opt["focus"])] if opt.get("focus") else []) + (["tall"] if opt.get("height") else []) + (["w%d" % opt["width"]] if opt.get("width") else [])
                    + ([opt["figures"]] if opt.get("figures") else []) + (["recent"] if opt.get("recent") else [])
                    + ([opt["fixture"].replace(" ", "")] if opt.get("fixture") else []))
    height, width = opt.get("height", H), opt.get("width", W)
    with tempfile.TemporaryDirectory() as profile:
        dt = DevTools(browser, profile)
        try:
            target = dt.call("Target.createTarget", url="about:blank")["targetId"]
            session = dt.call("Target.attachToTarget", targetId=target, flatten=True)["sessionId"]
            dt.call("Emulation.setDeviceMetricsOverride", session, width=width, height=height, deviceScaleFactor=1, mobile=False)
            dt.call("Page.enable", session)
            dt.call("Page.navigate", session, url=page.as_uri() + "#" + urllib.parse.quote(json.dumps(opt)))
            dt.wait_event("Page.loadEventFired")
            js = lambda expr: dt.call("Runtime.evaluate", session, expression=expr, awaitPromise=True, returnByValue=True)["result"].get("value")
            raw = js("window.contrastMeasure ? window.contrastMeasure() : null")
            if not raw:
                return name, None, "the page did not finish"
            result = json.loads(raw)
            if result["size"] != [width, height]:
                return name, None, "the page was measured at %s, not %dx%d" % (result["size"], width, height)
            if not js("window.contrastHide()"):
                return name, None, "hiding the text moved something"
            js("new Promise(function (done) { requestAnimationFrame(function () { requestAnimationFrame(done); }); })")
            shot = base64.b64decode(dt.call("Page.captureScreenshot", session, format="png")["data"])
        finally:
            dt.close()
    if os.environ.get("CONTRAST_SHOTS"):   # keep the text-less screenshots, to look at
        pathlib.Path(os.environ["CONTRAST_SHOTS"], name + ".png").write_bytes(shot)
    png = read_png(shot)
    rows = []
    for item in result["items"]:
        item["dpr"] = result["dpr"]
        r = ratio_of(item, png)
        if r is not None:
            rows.append({"scene": name, "text": item["text"], "where": item["where"], "ratio": round(r[0], 2), "median": round(r[1], 2),
                         "need": 3.0 if item["large"] else 4.5, "box": item["box"], "color": item["color"], "opacity": round(item["opacity"], 3)})
    return name, rows, None


def main():
    args = sys.argv[1:]
    if not list((here / "fixtures").glob("*.json")):
        print("contrast: no fixtures, skipped")
        return 0
    browser = chrome()
    page = build_page()
    everything, problems = [], []
    try:
        # Separate processes: the PNG decoding and the ratios are plain Python, which threads can't share out
        workers = max(1, min(6, (os.cpu_count() or 2) - 1))
        with concurrent.futures.ProcessPoolExecutor(max_workers=workers) as pool:
            for name, rows, error in pool.map(run, [(page, o, browser) for o in scenes()]):
                if error:
                    problems.append(name + ": " + error)
                    continue
                everything += rows
    finally:
        page.unlink(missing_ok=True)
    low = [r for r in everything if r["ratio"] < r["need"]]
    if "--json" in args:
        pathlib.Path(args[args.index("--json") + 1]).write_text(json.dumps(everything, indent=1, ensure_ascii=False), encoding="utf-8")
    print("contrast: %d boxes checked (text, icons, edges), %d below the limit at their 10th percentile" % (len(everything), len(low)))
    for r in sorted(low if "--all" not in args else everything, key=lambda r: r["ratio"]):
        print("  %5.2f (median %5.2f, needs %.1f)  %-40s %-28s %s" % (r["ratio"], r["median"], r["need"], r["scene"], r["text"][:28], r["where"]))
    for p in problems:
        print("  FAIL", p)
    return 1 if low or problems else 0


if __name__ == "__main__":
    sys.exit(main())

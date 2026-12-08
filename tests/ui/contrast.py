"""Contrast check: every piece of interface text outside the white table paper, in every theme, with and
without Reduce effects, in the main view, its hover states, the menus, the shortcuts sheet, a toast and the
open What changed and to-do help. WCAG AA: 4.5:1, or 3:1 for large text.

Each scene is opened twice in headless Chrome: once listing the text boxes and their colours (contrast.js,
"measure"), once with all text transparent and screenshotted ("hide"), so each box's real background (glass
over the coloured field) can be read pixel by pixel. The text colour, with the opacity of everything above
it, is blended over each pixel and the median ratio over the box is taken.

Usage: python3 -I tests/ui/contrast.py [--json OUT.json] [--all]   (--all lists passing text too)
Needs the fixtures in tests/ui/fixtures and Chrome. Exit code 1 when any text is below the limit."""
import concurrent.futures, html, urllib.parse, json, os, pathlib, re, shutil, struct, subprocess, sys, tempfile, zlib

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
    return ratios[len(ratios) // 2]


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
            ]
    return out


def build_page():
    fixtures = {p.stem: json.loads(p.read_text(encoding="utf-8")) for p in sorted((here / "fixtures").glob("*.json"))}
    css = (root / "ui/app.css").read_text(encoding="utf-8")
    forced = css.replace(":hover", ".f-hover")
    still = "*, *::before, *::after, ::backdrop { animation: none !important; transition: none !important; }"
    page = (root / "ui/index.html").read_text(encoding="utf-8")
    page = page.replace('<link rel="stylesheet" href="app.css">', '<link rel="stylesheet" href="app.css"><style>' + forced + "\n" + still + "</style>")
    inject = "<script>window.FIXTURES = " + json.dumps(fixtures).replace("</", "<\\/") + ";</script>"
    page = page.replace('<script src="app.js"></script>', inject + '<script src="app.js"></script><script src="../tests/ui/contrast.js"></script>')
    path = root / "ui/_contrast.html"
    path.write_text(page, encoding="utf-8")
    return path


def extra_height(browser):
    """--dump-dom lays the page out in the window minus the browser's bars; --screenshot uses the whole window.
    The height of those bars, so both see a W x H page."""
    with tempfile.TemporaryDirectory() as tmp:
        probe = pathlib.Path(tmp, "probe.html")
        probe.write_text("<script>document.write('<p id=size>' + innerHeight + '</p>')</script>")
        dom = subprocess.run([browser, "--headless=new", "--disable-gpu", "--no-first-run", "--hide-scrollbars", "--force-device-scale-factor=1",
                              "--window-size=%d,%d" % (W, H), "--user-data-dir=" + tmp + "/p", "--dump-dom", probe.as_uri()], capture_output=True, text=True, timeout=60).stdout
    return H - int(re.search(r"<p id=\"?size\"?>(\d+)", dom).group(1))


def run(page, opt, browser, extra):
    name = "-".join([opt["theme"], "reduced" if opt["reduced"] else "full", opt["scene"]] + (["hover"] if opt.get("hover") else []) + ([opt["fixture"].replace(" ", "")] if opt.get("fixture") else []))
    common = ["--headless=new", "--disable-gpu", "--no-first-run", "--hide-scrollbars", "--allow-file-access-from-files",
              "--force-device-scale-factor=1", "--window-size=%d,%d" % (W, H), "--virtual-time-budget=5000"]
    with tempfile.TemporaryDirectory() as profile, tempfile.TemporaryDirectory() as shots:
        url = "file://" + str(page) + "#" + urllib.parse.quote(json.dumps(dict(opt, mode="measure")))
        measure = [a if not a.startswith("--window-size") else "--window-size=%d,%d" % (W, H + extra) for a in common]
        dom = subprocess.run([browser] + measure + ["--user-data-dir=" + profile + "/m", "--dump-dom", url], capture_output=True, text=True, timeout=120).stdout
        m = re.search(r'<pre id="result"[^>]*>(.*?)</pre>', dom, re.S)
        if not m:
            return name, None, "the page did not finish"
        result = json.loads(html.unescape(m.group(1)))
        if result["size"] != [W, H]:
            return name, None, "the page was measured at %s, not %dx%d" % (result["size"], W, H)
        shot = os.path.join(shots, "s.png")
        url = "file://" + str(page) + "#" + urllib.parse.quote(json.dumps(dict(opt, mode="hide")))
        subprocess.run([browser] + common + ["--user-data-dir=" + profile + "/h", "--screenshot=" + shot, url], capture_output=True, timeout=120)
        png = read_png(pathlib.Path(shot).read_bytes())
        if os.environ.get("CONTRAST_SHOTS"):   # keep the text-less screenshots, to look at
            shutil.copy(shot, os.path.join(os.environ["CONTRAST_SHOTS"], name + ".png"))
    rows = []
    for item in result["items"]:
        item["dpr"] = result["dpr"]
        r = ratio_of(item, png)
        if r is not None:
            rows.append({"scene": name, "text": item["text"], "where": item["where"], "ratio": round(r, 2), "need": 3.0 if item["large"] else 4.5, "box": item["box"], "color": item["color"], "opacity": round(item["opacity"], 3)})
    return name, rows, None


def main():
    args = sys.argv[1:]
    if not list((here / "fixtures").glob("*.json")):
        print("contrast: no fixtures, skipped")
        return 0
    browser = chrome()
    page = build_page()
    extra = extra_height(browser)
    everything, problems = [], []
    try:
        with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
            for name, rows, error in pool.map(lambda o: run(page, o, browser, extra), scenes()):
                if error:
                    problems.append(name + ": " + error)
                    continue
                everything += rows
    finally:
        page.unlink(missing_ok=True)
    low = [r for r in everything if r["ratio"] < r["need"]]
    if "--json" in args:
        pathlib.Path(args[args.index("--json") + 1]).write_text(json.dumps(everything, indent=1, ensure_ascii=False), encoding="utf-8")
    print("contrast: %d text boxes checked, %d below the limit" % (len(everything), len(low)))
    for r in sorted(low if "--all" not in args else everything, key=lambda r: r["ratio"]):
        print("  %5.2f (needs %.1f)  %-40s %-28s %s" % (r["ratio"], r["need"], r["scene"], r["text"][:28], r["where"]))
    for p in problems:
        print("  FAIL", p)
    return 1 if low or problems else 0


if __name__ == "__main__":
    sys.exit(main())

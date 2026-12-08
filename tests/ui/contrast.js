// Contrast check, page side. Opens a scene (theme, Reduce effects, menu, hover...) from the settings in
// location.hash. contrast.py then calls contrastMeasure(), which lists every visible piece of text (and the
// outlines that mark controls) with its colour, and contrastHide(), which makes all text transparent so a
// screenshot of the same page shows the real background under each box.
(function () {
	var opt = JSON.parse(decodeURIComponent(location.hash.slice(1)));
	var $ = function (s) { return document.querySelector(s); };
	var app = window.coralline;
	if (opt.fixture) {
		var file = JSON.parse(JSON.stringify(window.FIXTURES[opt.fixture]));
		if (opt.scene === "jasp") {
			// Tables JASP couldn't compute or left empty, at the top
			var tables = file.analyses[0].tables;
			tables[0].status = "error";
			tables[0].error = { errorMessage: "The dependent variable has no variance." };
			if (tables[1])
				tables[1].data = [];
		}
		app.show(file, opt.fixture + ".jasp");
	}
	var themeButton = $('[data-theme-choice="' + opt.theme + '"]');
	if (themeButton)
		themeButton.click();
	var reduce = document.getElementById("reduceEffects");
	if (reduce.checked !== !!opt.reduced)
		reduce.click();

	// The scene
	if (opt.scene === "menu")
		$("#menu").hidden = false;
	if (opt.recent) {
		// The recent files (seeded by contrast.py before app.js ran); the app shows them only in its window
		$("#recent").hidden = !!opt.fixture;
		$("#menuRecent").hidden = false;
	}
	if (opt.scene === "drawer")
		$("#sideButton").click();
	if (opt.scene === "figures") {
		var pixel = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
		if (opt.figures === "running" || opt.figures === "error")
			app.showFigures({ status: opt.figures, error: "R stopped: the rerun took longer than 30 minutes." });
		else
			app.showFigures({ options: [{}], figures: [
				{ analysis: 1, name: "descriptivesPlot", title: "Attractiveness by alcohol", trusted: true, src: pixel, original: pixel, widthIn: 4, heightIn: 3, facts: {} },
				{ analysis: 1, name: "qqPlot", title: "Q-Q plot", why: "the rerun took longer than 3 minutes", original: pixel, widthIn: 4, heightIn: 3 },
				{ analysis: 1, name: "broken", title: "Broken plot", error: "no picture", why: "no picture", original: pixel, widthIn: 4, heightIn: 3 }
			] });
		var section = document.getElementById("figures");
		if (section)
			section.scrollIntoView({ block: "start" });
		var list = document.getElementById("figureList");
		if (list)
			list.scrollIntoView({ block: "start" });
	}
	if (opt.scene === "keys")
		document.getElementById("keys").showModal();
	if (opt.scene === "toast") {
		var t = $("#toast");
		t.textContent = "Table 1 copied. Paste it into your document.";
		t.classList.add("show");
	}
	if (opt.scene === "open") {
		// What changed and a to-do's help, opened on the first card that has them, scrolled to the top
		var card = Array.from(document.querySelectorAll(".card")).find(function (c) { return c.querySelector(".todo button"); }) || $(".card");
		var chip = card.querySelector(".todo button");
		if (chip)
			chip.click();
		var changes = Array.from(card.querySelectorAll(".card-head .btn")).find(function (b) { return /What changed/.test(b.textContent); });
		if (changes)
			changes.click();
		var rule = card.querySelector(".changes button.rule");
		if (rule)
			rule.click();
		var more = card.querySelector(".card-menu");
		if (more)
			more.hidden = false;
		card.scrollIntoView({ block: "start" });
	}
	if (opt.scene === "filter") {
		var to = $('[data-filter="todo"]');
		if (to)
			to.click();
	}
	// Hover: every control at once (their hover backgrounds stay inside each control)
	if (opt.hover)
		document.querySelectorAll("button, a, li, summary, label, .bar-progress").forEach(function (e) { e.classList.add("f-hover"); });
	document.querySelectorAll(".enter, .leaving").forEach(function (e) { e.classList.remove("enter", "leaving"); });

	if (opt.scene === "focus") {
		// The focus ring on a button in a card, a field and a menu item
		var target = document.querySelector(opt.focus);
		if (target)
			target.focus({ focusVisible: true });
	}

	// Text made transparent; returns where the text boxes are, so contrast.py can check nothing moved
	window.contrastHide = function () {
		var before = window.contrastLayout();
		var style = document.createElement("style");
		style.textContent = "*, *::before, *::after { color: transparent !important; -webkit-text-fill-color: transparent !important; text-shadow: none !important; caret-color: transparent !important; } ::placeholder { color: transparent !important; -webkit-text-fill-color: transparent !important; }";
		document.head.appendChild(style);
		return before === window.contrastLayout();
	};
	window.contrastLayout = function () {
		return Array.from(document.querySelectorAll("body *")).slice(0, 4000).map(function (e) { var r = e.getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map(Math.round).join(","); }).join(";");
	};

	// Measure, once the fonts are in (before that the text boxes have the fallback font's sizes)
	window.contrastMeasure = function () {
		return document.fonts.ready.then(function () {
			return new Promise(function (done) { requestAnimationFrame(function () { requestAnimationFrame(function () { done(measure()); }); }); });
		});
	};
	function measure() {
	// The toast lets clicks through but still covers what is under it
	var through = document.createElement("style");
	through.textContent = ".toast.show { pointer-events: auto !important; }";
	document.head.appendChild(through);
	var items = [];
	var visibleIn = function (el, r) {
		for (var a = el; a && a !== document.documentElement; a = a.parentElement) {
			var cs = getComputedStyle(a);
			if (cs.visibility === "hidden" || cs.display === "none" || cs.opacity === "0")
				return null;
			if (/(auto|scroll|hidden|clip)/.test(cs.overflowX + cs.overflowY) && a !== document.body) {
				var c = a.getBoundingClientRect();
				r = { left: Math.max(r.left, c.left), top: Math.max(r.top, c.top), right: Math.min(r.right, c.right), bottom: Math.min(r.bottom, c.bottom) };
			}
		}
		r = { left: Math.max(r.left, 0), top: Math.max(r.top, 0), right: Math.min(r.right, innerWidth), bottom: Math.min(r.bottom, innerHeight) };
		return r.right - r.left >= 3 && r.bottom - r.top >= 4 ? r : null;
	};
	var opacityOf = function (el) {
		var o = 1;
		for (var a = el; a; a = a.parentElement)
			o *= parseFloat(getComputedStyle(a).opacity);
		return o;
	};
	var on_top = function (el, r) {
		var hit = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
		return hit && (hit === el || el.contains(hit) || hit.contains(el));
	};
	var label = function (el) {
		var parts = [];
		for (var a = el; a && a !== document.body && parts.length < 3; a = a.parentElement)
			parts.unshift(a.tagName.toLowerCase() + (a.id ? "#" + a.id : "") + (a.classList.length ? "." + Array.from(a.classList).filter(function (c) { return c !== "f-hover"; }).join(".") : ""));
		return parts.join(" > ");
	};
	var add = function (el, r, color, text, graphic) {
		var cs = getComputedStyle(el);
		var size = parseFloat(cs.fontSize), weight = parseInt(cs.fontWeight, 10);
		items.push({
			text: text.slice(0, 60), where: label(el), color: color, opacity: opacityOf(el),
			large: graphic || size >= 24 || (size >= 18.66 && weight >= 700),   // icons need 3:1 (WCAG 1.4.11), like large text
			box: [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)]
		});
	};
	// Disabled items (the menu's copy commands with no file open) are held to 4.5:1 too, although WCAG exempts
	// them: they still tell the reader what the menu can do.
	var walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
	for (var node = walker.nextNode(); node; node = walker.nextNode()) {
		var text = node.textContent.trim();
		var el = node.parentElement;
		if (!text || !el || el.closest(".paper, script, style, #result, svg, .sr, [hidden]"))
			continue;
		var range = document.createRange();
		range.selectNodeContents(node);
		Array.from(range.getClientRects()).forEach(function (rect) {
			var r = visibleIn(el, { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom });
			if (r && on_top(el, r))
				add(el, r, getComputedStyle(el).color, text);
		});
	}
	// Text inside fields: values and placeholders
	document.querySelectorAll("input:not([type=checkbox]):not([type=file])").forEach(function (input) {
		var value = input.value, color = getComputedStyle(input).color;
		if (!value) {
			value = input.placeholder;
			color = getComputedStyle(input, "::placeholder").color;
		}
		if (!value)
			return;
		var b = input.getBoundingClientRect(), cs = getComputedStyle(input);
		var ctx = document.createElement("canvas").getContext("2d");
		ctx.font = cs.font;
		var w = ctx.measureText(value).width, size = parseFloat(cs.fontSize);
		var left = cs.textAlign === "right" ? b.right - parseFloat(cs.paddingRight) - w : b.left + parseFloat(cs.paddingLeft);
		var top = b.top + (b.height - size * 1.2) / 2;
		var r = visibleIn(input, { left: left, top: top, right: left + w, bottom: top + size * 1.2 });
		if (r && on_top(input, r))
			add(input, r, color, (input.value ? "" : "placeholder: ") + value);
	});
	// Icons drawn in the text colour (WCAG 1.4.11: 3:1)
	document.querySelectorAll("svg:not(.ring)").forEach(function (svg) {
		if (svg.closest(".paper, [hidden]") || getComputedStyle(svg).stroke === "none" && getComputedStyle(svg).fill === "none")
			return;
		var b = svg.getBoundingClientRect();
		var r = visibleIn(svg, { left: b.left, top: b.top, right: b.right, bottom: b.bottom });
		var owner = svg.parentElement;
		if (r && on_top(owner, r))
			add(owner, r, getComputedStyle(svg).color, "icon: " + (owner.getAttribute("aria-label") || owner.title || owner.textContent.trim()), true);
	});
	// Outlines that mark a control or its state (WCAG 1.4.11: 3:1 against what is next to them): the off
	// switch's outline and knob, and the outline of the chosen option in the table filter. Measured against
	// thin strips just outside and inside the outline.
	var edgeColour = function (el, token) {
		var probe = document.createElement("span");
		probe.style.color = "var(" + (token || "--control-edge") + ")";
		el.appendChild(probe);
		var c = getComputedStyle(probe).color;
		probe.remove();
		return c;
	};
	var strip = function (el, box, colour, what) {
		var r = visibleIn(el.parentElement || el, box);   // from the parent: a field clips to its own box
		var hit = r && document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
		var layer = function (e) { return e.closest(".menu, .card-menu, .keys, .toast") || document.body; };
		if (hit && layer(hit) === layer(el))   // not under a menu or dialog that isn't the control's own
			add(el, r, colour, what, true);
	};
	document.querySelectorAll(".switch input:not(:checked) + i").forEach(function (track) {
		var b = track.getBoundingClientRect(), mid = (b.top + b.bottom) / 2;
		strip(track, { left: b.left - 4, top: mid - 4, right: b.left - 1, bottom: mid + 4 }, edgeColour(track), "outline: off switch (outside)");
		strip(track, { left: b.right - 12, top: mid - 4, right: b.right - 3, bottom: mid + 4 }, getComputedStyle(track, "::after").backgroundColor, "knob: off switch (against its track)");
	});
	document.querySelectorAll('.filters [aria-checked="true"]:not(:focus-visible)').forEach(function (button) {
		var b = button.getBoundingClientRect(), mid = (b.top + b.bottom) / 2;
		var colour = edgeColour(button);
		strip(button, { left: b.right + 1, top: mid - 4, right: b.right + 4, bottom: mid + 4 }, colour, "outline: chosen filter (outside)");
		strip(button, { left: b.left + 2, top: mid - 4, right: b.left + 6, bottom: mid + 4 }, colour, "outline: chosen filter (inside)");
	});
	// The edges of fields (WCAG 1.4.11): the search box, the number field and the preview-size stepper
	document.querySelectorAll("#searchWrap:not(:focus-within), .menu input[type=number]:not(:focus), .stepper").forEach(function (field) {
		var b = field.getBoundingClientRect(), mid = (b.top + b.bottom) / 2;
		var colour = edgeColour(field.parentElement);
		strip(field, { left: b.left - 4, top: mid - 4, right: b.left - 1, bottom: mid + 4 }, colour, "edge: " + (field.id || field.className || field.type) + " (outside)");
		strip(field, { left: b.left + 1, top: mid - 4, right: b.left + 4, bottom: mid + 4 }, colour, "edge: " + (field.id || field.className || field.type) + " (inside)");
	});
	// The focus ring: against what is just outside it (the gap inside is the same background)
	var focused = document.activeElement;
	var searchWrap = document.getElementById("searchWrap");
	if (focused && searchWrap.contains(focused)) {
		// The search box shows focus with an accent ring along its inside edge
		var sb = searchWrap.getBoundingClientRect(), smid = (sb.top + sb.bottom) / 2;
		strip(searchWrap, { left: sb.left + 2, top: smid - 4, right: sb.left + 5, bottom: smid + 4 }, edgeColour(searchWrap, "--accent"), "focus ring: search box");
	}
	else if (focused && focused !== document.body && focused.matches(":focus-visible")) {
		var fs = getComputedStyle(focused), fb = focused.getBoundingClientRect(), fmid = (fb.top + fb.bottom) / 2;
		var ringLeft = fb.left - parseFloat(fs.outlineOffset) - parseFloat(fs.outlineWidth);
		strip(focused, { left: ringLeft - 4, top: fmid - 4, right: ringLeft - 1, bottom: fmid + 4 }, fs.outlineColor, "focus ring: " + label(focused));
	}
	through.remove();
	return JSON.stringify({ items: items, dpr: devicePixelRatio, size: [innerWidth, innerHeight], layout: window.contrastLayout() });
	}
})();

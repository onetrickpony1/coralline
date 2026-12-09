// Runs every fixture through the app's build() and checks the APA output. Results go into #result as JSON.
(function () {
	var out = { tables: 0, errors: [], failures: [], notes: {} };
	var expect = function (ok, what) { if (!ok) out.failures.push(what); };
	var byName = {};
	for (var name in window.FIXTURES) {
		var groups = window.coralline.show(window.FIXTURES[name], name + ".jasp");
		byName[name] = groups;
		groups.forEach(function (g) {
			g.items.forEach(function (item) {
				out.tables++;
				if (item.error)
					out.errors.push(name + " / " + item.title + ": " + item.error);
			});
		});
	}
	var note = function (file, number) {
		var all = [].concat.apply([], (byName[file] || []).map(function (g) { return g.items; }));
		var item = all.find(function (i) { return i.number === number; });
		if (!item || !item.apa)
			return "";
		return item.apa.text.split("\n").filter(function (l) { return /^Note\./.test(l); }).join(" ");
	};
	if (byName["Album Sales"]) {
		expect(/N = 200\./.test(note("Album Sales", 1)), "Album Sales table 1: N = 200 in the note");
		expect(/N = 200\./.test(note("Album Sales", 2)), "Album Sales table 2: N = 200 from the descriptives");
	}
	if (byName["Directed Reading Activities"])
		expect(/N = 44\./.test(note("Directed Reading Activities", 1)), "t-test: N = 44");
	if (byName["Beer Goggles"])
		expect(/N = 48\./.test(note("Beer Goggles", 1)), "ANOVA: N = 48");
	if (byName["Exam Anxiety"])
		expect(/N = 103\./.test(note("Exam Anxiety", 1)), "correlation without n: N = 103 from the data");
	if (byName["Fear of Statistics"])
		expect(/N = 2,571\./.test(note("Fear of Statistics", 1)), "reliability: N = 2,571 from the data");
	if (byName["Beer Goggles"])
		expect(/N = 48\./.test(note("Beer Goggles", 2)), "simple main effects: N = 48 from the ANOVA table");
	if (byName["Beer Goggles"])
		expect([].concat.apply([], byName["Beer Goggles"].map(function (g) { return g.items; })).some(function (i) { return /Levene/.test(i.rawTitle) && i.check && !i.number; }), "Levene's test (\"Test for Equality of Variances\") starts out of the report");
	var app = window.coralline;
	var itemsOf = function (groups) { return [].concat.apply([], groups.map(function (g) { return g.items; })); };
	var copy = function (x) { return JSON.parse(JSON.stringify(x)); };
	// A new number put into kept tables gives what building them with it gives, byte for byte (every fixture,
	// numbered from 1 and then from 12)
	(function () {
		var app = window.coralline;
		var apaOf = function (groups) { return [].concat.apply([], groups.map(function (g) { return g.items; })).map(function (i) { return i.apa ? i.number + "\n" + i.apa.html + "\n" + i.apa.text : String(i.error || i.failed); }); };
		for (var name in window.FIXTURES) {
			app.forgetBuilt();
			var fresh = apaOf(app.build(copy(window.FIXTURES[name]), 12));
			app.forgetBuilt();
			app.build(copy(window.FIXTURES[name]), 1);
			var kept = apaOf(app.build(copy(window.FIXTURES[name]), 12));
			expect(fresh.length > 0 && fresh.join("\u0000") === kept.join("\u0000"), name + ": renumbered tables are the same as tables built with the new number");
		}
		app.forgetBuilt();
	})();
	var find = function (groups, title) { return itemsOf(groups).find(function (i) { return i.rawTitle === title; }); };

	// Table titles (#103): the list shows the suggested title, a title still to check is marked like other work, and two
	// tables with one title each ask to say how they differ
	if (byName["Beer Goggles"]) {
		var goggles = itemsOf(app.show(window.FIXTURES["Beer Goggles"], "Beer Goggles.jasp"));
		var anovaItem = goggles.find(function (i) { return /^ANOVA/.test(i.rawTitle); });
		expect(!!anovaItem && anovaItem.title === "Analysis of Variance of Attractiveness by Face Type and Alcohol" && anovaItem.link.textContent.indexOf(anovaItem.title) !== -1,
			"#103: the list shows the suggested table title (" + (anovaItem && anovaItem.title) + ")");
		// (without the variables' roles, the ANOVA's title is a suggestion to check)
		var noRoles = copy(window.FIXTURES["Beer Goggles"]);
		noRoles.analyses.forEach(function (a) { delete a.roles; });
		var titleWork = itemsOf(app.show(noRoles, "Beer Goggles.jasp")).filter(function (i) { return i.apa && !i.left && i.apa.todo.length > 0 && i.apa.todo.every(function (x) { return /title/.test(x); }); });
		expect(titleWork.length > 0 && titleWork.every(function (i) { var m = i.link.querySelector(".mark"); return m.classList.contains("todo") && !m.classList.contains("title"); }),
			"#103: a table whose only to-do is its title is marked as work, not muted (" + titleWork.length + ")");
		var twice = copy(window.FIXTURES["Beer Goggles"]);
		twice.analyses = twice.analyses.concat(copy(twice.analyses));
		var doubled = itemsOf(app.show(twice, "Beer Goggles twice.jasp")).filter(function (i) { return i.apa && !i.left; });
		var dupes = doubled.filter(function (i) { return i.apa.todo.some(function (x) { return /^make the title differ from Table \d+'s$/.test(x); }); });
		expect(dupes.length === doubled.length && dupes.every(function (i) { return /\[say how it differs from Table \d+\]$/.test(i.apa.text.split("\n")[1]) && i.title.indexOf("[") === -1; }),
			"#103: tables with the same title each ask to say how they differ, and the list shows the title without the reminder (" + dupes.length + " of " + doubled.length + ")");
		app.forgetBuilt();
	}

	// A copy mark's fingerprint of JASP's values is taken from the table as it came, before markup in it is cleaned,
	// so a change in the cleaning isn't taken for a change in JASP
	if (byName["Beer Goggles"]) {
		var fingerprint = function (v) {
			var json = function (x) {
				if (Array.isArray(x)) return "[" + x.map(json).join(",") + "]";
				if (x && typeof x === "object") return "{" + Object.keys(x).sort().map(function (k) { return JSON.stringify(k) + ":" + json(x[k]); }).join(",") + "}";
				return JSON.stringify(x === undefined ? null : x);
			};
			var text = json(v), h = 0;
			for (var i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) | 0;
			return (h >>> 0).toString(36);
		};
		var marked = copy(window.FIXTURES["Beer Goggles"]);
		var first = marked.analyses[0].tables[0];
		first.title = "ANOVA <span onclick=\"x()\">Attractiveness</span>";
		first.footnotes = [{ text: "p < .05 <b data-x=\"1\">here</b>" }];
		var expected = fingerprint({ title: first.title, subtitle: first.subtitle, schema: first.schema, data: first.data, footnotes: first.footnotes });
		var built = itemsOf(window.coralline.show(marked, "Raw values.jasp"))[0];
		expect(first.title.indexOf("onclick") === -1, "the file's markup is cleaned (" + first.title + ")");
		expect(built && built.jaspHash === expected, "a table's fingerprint of JASP's values is taken before cleaning (" + (built && built.jaspHash) + " vs " + expected + ")");
		var again = itemsOf(window.coralline.show(marked, "Raw values.jasp"))[0];
		expect(again && again.jaspHash === expected, "the fingerprint stays the same when the cleaned file is shown again");
	}

	// #3: tables keep their settings when an analysis before them is deleted in JASP
	if (byName["Beer Goggles"] && byName["Directed Reading Activities"]) {
		var beer = window.FIXTURES["Beer Goggles"], reading = window.FIXTURES["Directed Reading Activities"];
		var mixed = { analyses: [Object.assign(copy(beer.analyses[0]), { id: 10 }), Object.assign(copy(reading.analyses[0]), { id: 11 }), Object.assign(copy(reading.analyses[1]), { id: 12 })] };
		var groups = app.show(mixed, "Moved.jasp");
		var anova = find(groups, "ANOVA - Attractiveness");
		expect(anova && anova.key === "a10-anovaContainer_anovaTable", "#3: a table's key is its analysis's id and its name (" + (anova && anova.key) + ")");
		var leave = anova && Array.from(document.getElementById(anova.id).querySelectorAll("button")).find(function (b) { return /Leave out of report/.test(b.textContent); });
		if (leave)
			leave.click();
		expect(find(app.state.groups, "ANOVA - Attractiveness").left, "#3: the ANOVA is left out");
		app.state.files["Moved.jasp"].copied = { "a11-ttest": { n: 1, h: "x" } };
		groups = app.show({ analyses: mixed.analyses.slice(1) }, "Moved.jasp");  // the ANOVA deleted in JASP
		var ttest = find(groups, "Independent Samples T-Test");
		expect(ttest && !ttest.left && ttest.number === 1, "#3: after deleting the ANOVA, the t test is still in the report as Table 1");
		expect(app.state.copied.has("a11-ttest") && ttest.key === "a11-ttest", "#3: the copy mark stays on the t test");
		// Settings saved with the old position keys move to the new keys once
		app.state.files["Old.jasp"] = { start: 1, out: ["a0-t0"], in: ["a0-t1"], copied: { "a1-t0": { n: 3, h: "x" } } };
		groups = app.show(mixed, "Old.jasp");
		var saved = app.state.files["Old.jasp"];
		expect(saved.keys === 2 && saved.out.join() === "a10-anovaContainer_anovaTable" && saved.in.join() === "a10-anovaContainer_assumptionsContainer_leveneTable", "#3: old left-out and put-back keys are moved to the new keys (" + JSON.stringify(saved) + ")");
		expect(find(groups, "ANOVA - Attractiveness").left && !find(groups, "Test for Equality of Variances (Levene's)").left, "#3: old settings still apply after the move");
		expect(app.state.copied.has("a11-ttest") && !app.state.copied.has("a1-t0"), "#3: old copy marks are moved to the new keys");
	}

	// #4: "Same numbers as" only for tables whose rows repeat
	if (byName["Directed Reading Activities"]) {
		var stats = find(app.show(window.FIXTURES["Directed Reading Activities"], "Directed Reading Activities.jasp"), "Descriptive Statistics");
		expect(stats && stats.duplicateOf && stats.duplicateOf.rawTitle === "Group Descriptives", "#4: Descriptive Statistics repeats the t test's Group Descriptives");
	}
	if (byName["Album Sales"]) {
		var extra = itemsOf(app.show(window.FIXTURES["Album Sales"], "Album Sales.jasp")).find(function (i) { return i.rawTitle === "Descriptives"; });
		expect(extra && !extra.duplicateOf, "#4: a Descriptives table with two more variables is not the same as one with two");
	}
	(function () {
		var num = function (name) { return { name: name, title: name, type: "number", format: "dp:2" }; };
		var table = function (name, fields, rows) { return { name: name, title: "Descriptive Statistics", status: "complete", schema: { fields: fields }, data: rows }; };
		var str = function (name) { return { name: name, title: "", type: "string" }; };
		var byGroup = table("a", [str("Variable"), str("Group"), num("Mean"), num("SD"), num("Minimum"), num("Maximum")], [
			{ Variable: "Libido", Group: "Placebo", Mean: 3.22, SD: 1.79, Minimum: 2, Maximum: 7 },
			{ Variable: "", Group: "Low dose", Mean: 4.88, SD: 1.46, Minimum: 3, Maximum: 7 },
			{ Variable: "", Group: "High dose", Mean: 4.85, SD: 2.12, Minimum: 2, Maximum: 9 },
			{ Variable: "Partner libido", Group: "Placebo", Mean: 3.44, SD: 2.07, Minimum: 1, Maximum: 7 },
			{ Variable: "", Group: "High dose", Mean: 2.00, SD: 1.63, Minimum: 0, Maximum: 5 }]);
		var overall = table("b", [str("Variable"), num("Mean"), num("SD"), num("Minimum"), num("Maximum")], [
			{ Variable: "Libido", Mean: 4.37, SD: 1.96, Minimum: 2, Maximum: 9 },
			{ Variable: "Partner libido", Mean: 2.73, SD: 1.86, Minimum: 0, Maximum: 7 }]);
		var groups = app.show({ analyses: [{ id: 1, name: "Descriptives", title: "Descriptive Statistics", tables: [byGroup], variables: [] }, { id: 2, name: "Descriptives", title: "Descriptive Statistics", tables: [overall], variables: [] }] }, "Viagra like.jasp");
		var later = itemsOf(groups)[1];
		expect(later && later.apa && !later.duplicateOf, "#4: overall descriptives that share only whole minimums and maximums are not the same numbers");
	})();

	// #6: C on a left-out table copies nothing
	if (byName["Beer Goggles"]) {
		var levene = find(app.show(window.FIXTURES["Beer Goggles"], "Beer Goggles.jasp"), "Test for Equality of Variances (Levene's)");
		var card = document.getElementById(levene.id);
		card.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
		expect(app.state.current === levene.id, "#6: a left-out card can be the current one");
		document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "c", bubbles: true }));
		document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "t", bubbles: true }));
		expect(!app.state.copied.has(levene.key), "#6: C and T don't copy a left-out table or mark it copied");
		expect(/Put it in your report first/.test(document.getElementById("toast").textContent), "#6: C on a left-out table says to put it in the report first");
	}

	// #7: figures take part in the list's highlight, search, filters and J/K
	if (byName["Beer Goggles"]) {
		var beerGroups = app.show(window.FIXTURES["Beer Goggles"], "Beer Goggles.jasp");
		var pixel = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
		var fig = function (name, title) { return { analysis: 1, name: name, title: title, original: pixel, widthIn: 4, heightIn: 3 }; };
		app.showFigures({ figures: [fig("descriptivesPlot", "Attractiveness by Alcohol"), fig("qqPlot", "Q-Q Plot")], options: [{}] });
		// the first figure of a pair with one title is asked to differ too (re-audit)
		app.showFigures({ figures: [fig("qqPlot", "Q-Q Plot"), fig("qqPlot", "Q-Q Plot")], options: [{}] });
		var pair = app.state.figureItems;
		expect(pair.length === 2 && pair[0].apa.todo.indexOf("make the title differ from Figure 2's") !== -1 && pair[1].apa.todo.indexOf("make the title differ from Figure 1's") !== -1,
			"figures with one title both ask to say how they differ (" + pair.map(function (f) { return f.apa && f.apa.todo.join("; "); }).join(" | ") + ")");
		app.showFigures({ figures: [fig("descriptivesPlot", "Attractiveness by Alcohol"), fig("qqPlot", "Q-Q Plot")], options: [{}] });
		var figs = app.state.figureItems;
		var figLinks = document.querySelectorAll("#figureList a[data-id]");
		expect(beerGroups.length > 0 && figs.length === 2 && figLinks.length === 2, "#7: figure links have a data-id");
		// A screen reader hears what the list's counts count, not "ANOVA 2" (as if it were a second ANOVA)
		var spoken = function (node) { return Array.from(node.childNodes).filter(function (n) { return !(n.getAttribute && n.getAttribute("aria-hidden") === "true"); }).map(function (n) { return n.textContent; }).join(""); };
		var summaries = Array.from(document.querySelectorAll("#side summary")).map(spoken);
		expect(summaries.length === 2 && summaries[0] === "ANOVA, 2 in your report" && summaries[1] === "Figures, 2 figures", "the list's headings say what their count counts (" + summaries.join(" | ") + ")");
		var titleOnly = figs.filter(function (f) { return f.apa && f.apa.todo.length > 0 && f.apa.todo.every(function (t) { return /title/.test(t); }); });
		expect(titleOnly.length > 0 && titleOnly.every(function (f) { return f.link.querySelector(".mark").title === "Finish the title after pasting"; }),
			"a figure whose only to-dos are about its title is marked to finish the title, not to add one (" + titleOnly.map(function (f) { return f.apa.todo.join("; ") + ": " + f.link.querySelector(".mark").title; }).join(" | ") + ")");
		var leftLink = Array.from(document.querySelectorAll("#side a[data-id]")).find(function (a) { return /Levene/.test(a.textContent); });
		expect(!!leftLink && !/–/.test(spoken(leftLink)), "a left-out table's dash isn't read out");
		expect(figs.length === 2 && figs[0].key === "f0-descriptivesPlot", "#7: a figure's key is its analysis's id and its plot's name (" + (figs[0] && figs[0].key) + ")");
		if (figs.length === 2) {
			figLinks[1].click();
			expect(app.state.current === figs[1].id && figLinks[1].classList.contains("current") && figs[1].card.classList.contains("current"), "#7: clicking a figure link makes it the current one");
			var tableItems = itemsOf(app.state.groups);
			figs[0].card.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
			tableItems[tableItems.length - 1].card.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
			document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "k", bubbles: true }));
			expect(app.state.current === figs[0].id, "#7: K goes from the last table to the first figure (" + app.state.current + ")");
			document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "j", bubbles: true }));
			expect(app.state.current === tableItems[tableItems.length - 1].id, "#7: J goes back to the last table");
			var search = document.getElementById("search");
			var type = function (text) { search.value = text; search.dispatchEvent(new Event("input", { bubbles: true })); };
			type("zzzz nothing");
			expect(figs.every(function (f) { return f.card.hidden && f.link.hidden; }) && document.getElementById("figureList").hidden, "#7: a search that matches nothing hides the figures");
			expect(!!document.getElementById("noMatch"), "#7: and says nothing matches");
			type("q-q");
			expect(figs[1].card.hidden === false && figs[0].card.hidden === true, "#7: a search finds a figure by its title");
			expect(!document.getElementById("noMatch"), "#7: a figure match is a match");
			type("figure 1");
			expect(!figs[0].card.hidden && figs[1].card.hidden, "#7: \"figure 1\" finds Figure 1");
			type("");
			document.querySelector("[data-filter=done]").click();
			expect(figs.every(function (f) { return f.card.hidden && f.link.hidden; }), "#7: the Copied filter hides figures not copied");
			document.querySelector("[data-filter=todo]").click();
			expect(figs.every(function (f) { return !f.card.hidden; }), "#7: the To copy filter shows them");
			document.querySelector("[data-filter=all]").click();
		}
		// Figure to-dos are chips like a table's: each opens its help and flashes its own highlight
		var drawn = function (title) { return { analysis: 1, name: "customPlot", title: title, trusted: true, src: pixel, original: pixel, widthIn: 4, heightIn: 3,
			facts: { panels: 1, plots: [{ geoms: ["GeomErrorbar", "GeomPoint"], x: "Group", y: "Score" }] } }; };
		app.showFigures({ figures: [drawn("Means"), drawn("Means")], options: [{}] });
		var twinFigs = app.state.figureItems;
		var chipsOf = function (f) { return Array.from(f.card.querySelectorAll(".todo button")); };
		var flashed = function (f) { var spot = f.card.querySelector(".paper .flash"); return spot ? spot.textContent : ""; };
		var hintOf = function (f) { var hint = f.card.querySelector(".todo-hint"); return hint && !hint.hidden ? hint.textContent : ""; };
		if (twinFigs.length === 2) {
			var first = twinFigs[0], second = twinFigs[1];
			expect(chipsOf(first).length === first.apa.todo.length && first.apa.todo.length >= 2, "figure to-dos are chips, one per to-do (" + first.apa.todo.join("; ") + ")");
			var barsChip = chipsOf(first).find(function (b) { return /error bars/.test(b.textContent); });
			var titleChip = chipsOf(first).find(function (b) { return /suggested title/.test(b.textContent); });
			expect(!!barsChip && !!titleChip, "the figure has an error-bar and a title chip");
			if (barsChip) {
				barsChip.click();
				expect(/Say in the note/.test(hintOf(first)), "a figure note to-do opens its help (" + hintOf(first) + ")");
				expect(flashed(first) === "[say what the error bars show]", "a figure note to-do flashes its own highlight in the note (" + flashed(first) + ")");
			}
			if (titleChip) {
				titleChip.click();
				expect(/wrote this title/.test(hintOf(first)) && flashed(first) === first.apa.title, "a figure's title to-do flashes the suggested title (" + flashed(first) + ")");
			}
			var twinChip = chipsOf(second).find(function (b) { return /differ from Figure 1/.test(b.textContent); });
			expect(!!twinChip, "a figure titled like an earlier one has a chip for it");
			if (twinChip) {
				twinChip.click();
				expect(/Figure 1 has the same title/.test(hintOf(second)), "its help names the other figure");
			}
		}
		else
			expect(false, "two drawn figures shown");
		// figures that would share a title each take their own heading, the first one too
		var headed = function (c) { var f = drawn(""); f.containerTitles = [c]; return f; };
		app.showFigures({ figures: [headed("Gamma"), headed("Exponential")], options: [{}] });
		var headedTitles = app.state.figureItems.map(function (f) { return f.title; }).join(" | ");
		expect(headedTitles === "Score by Group (Gamma) | Score by Group (Exponential)", "figures sharing a title are told apart by their headings, each of them (" + headedTitles + ")");
		// the redraw's to-dos about the picture (facts.todos) flash their reminder above it; dashed lines get a note to-do
		var wideHeading = "shorten the panel heading “Posttreatment” or make the figure wider: at 8 pt it is wider than its panel";
		var pictured = drawn("Means");
		var noFont = "no installed font draws 选 中, so they show as boxes: install a font that has them (for Chinese, Japanese or Korean, Noto Sans CJK) and copy again";
		var smallPowers = "the exponents of the powers of ten in the plot print at about 7 pt, under 8 pt: give the values in the text or the note";
		pictured.facts = { panels: 1, plots: [{ geoms: ["GeomPoint", "GeomVline"], dashedLines: ["GeomVline"], x: "Group", y: "Score" }], todos: [wideHeading, smallPowers, noFont] };
		app.showFigures({ figures: [pictured], options: [{}] });
		var pic = app.state.figureItems[0];
		if (pic) {
			// the copy for Word keeps the picture's alt text, which Word shows as its description (#78)
			var copied = new DOMParser().parseFromString(app.cleanHTML(pic.apa.html, "page"), "text/html").querySelector("img");
			var shownAlt = pic.card.querySelector(".paper img");
			var wantAlt = pic.apa.title.replace(/[.!?]$/, "") + ". Scatter plot; x: Group, y: Score.";
			expect(!!copied && copied.getAttribute("alt") === wantAlt, "the copied figure keeps its alt text: its title and what it draws (" + (copied && copied.getAttribute("alt")) + ")");
			expect(!!shownAlt && !!shownAlt.getAttribute("alt"), "the figure's picture in the window has an alt text");
			var pictureChip = chipsOf(pic).find(function (b) { return /panel heading/.test(b.textContent); });
			var dashedChip = chipsOf(pic).find(function (b) { return /dashed or dotted/.test(b.textContent); });
			expect(!!pictureChip && !!dashedChip, "a figure has chips for the redraw's to-do and for its dashed lines (" + pic.apa.todo.join("; ") + ")");
			// (the note's spot first: a spot keeps its flash for a while, and the reminder comes first on the page)
			if (dashedChip) {
				dashedChip.click();
				expect(/dashed or dotted lines mark/.test(hintOf(pic)) && flashed(pic) === "[say what the dashed or dotted lines show]", "a dashed-lines to-do opens its help and flashes its note highlight (" + flashed(pic) + ")");
			}
			if (pictureChip) {
				pictureChip.click();
				expect(/wider than its panel even at 8 pt/.test(hintOf(pic)) && /delete this reminder/.test(hintOf(pic)), "a picture to-do opens its own help (" + hintOf(pic) + ")");
				expect(/^\[Shorten the panel heading/.test(flashed(pic)), "a picture to-do flashes its reminder above the picture (" + flashed(pic) + ")");
			}
			var powersChip = chipsOf(pic).find(function (b) { return /exponents/.test(b.textContent); });
			if (powersChip) {
				powersChip.click();
				expect(/in your text or in the note/.test(hintOf(pic)), "the small-exponents to-do opens its own help (" + hintOf(pic) + ")");
			}
			else
				expect(false, "the small-exponents to-do has a chip");
			var fontChip = chipsOf(pic).find(function (b) { return /no installed font/i.test(b.textContent); });
			if (fontChip) {
				fontChip.click();
				expect(/no font on this computer has them/.test(hintOf(pic)) && /delete this reminder/.test(hintOf(pic)), "the missing-font to-do opens its own help (" + hintOf(pic) + ")");
			}
			else
				expect(false, "the missing-font to-do has a chip");
		}
		else
			expect(false, "a figure with picture to-dos shown");
		// A figure's What changed lists the builder's changes and, for a redrawn picture, what the redraw changed (W opens it too)
		var thinned = drawn("Means");
		thinned.changes = ["x axis ticks thinned so their labels don't touch: 0 500 1,000 -> 0 1,000", ""];
		var kept = drawn("Q-Q");
		kept.trusted = false;
		kept.why = "the rerun's numbers differ from JASP's";
		kept.changes = ["gridlines removed"];
		app.showFigures({ figures: [thinned, kept], options: [{}] });
		var withChanges = app.state.figureItems;
		var changesOf = function (f) {
			var button = f.card.querySelector("[data-ctl=changes]");
			if (!button) return null;
			button.click();
			var panel = f.card.querySelector(".changes");
			return panel && !panel.hidden ? panel.textContent : "closed";
		};
		var shownChanges = withChanges.length === 2 ? changesOf(withChanges[0]) : null;
		expect(!!shownChanges && /Title/.test(shownChanges) && /The picture/.test(shownChanges) && /X axis ticks thinned so their labels don't touch: 0 500 1,000 \u2192 0 1,000/.test(shownChanges),
			"a redrawn figure's What changed lists the title and what the redraw changed (" + shownChanges + ")");
		var keptChanges = withChanges.length === 2 ? changesOf(withChanges[1]) : null;
		expect(!!keptChanges && !/The picture|gridlines/.test(keptChanges) && /JASP's picture/.test(keptChanges), "JASP's own picture lists only the title and note changes (" + keptChanges + ")");
		if (withChanges.length === 2) {
			withChanges[1].card.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
			document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "w", bubbles: true }));
			expect(withChanges[1].changesButton.getAttribute("aria-expanded") === "false", "W closes a figure's What changed");
		}
		// A page-width reminder is a line of its own: its help says to delete it, not only to remove its yellow
		var wide = drawn("Means");
		wide.widthIn = 10;
		app.showFigures({ figures: [wide], options: [{}] });
		var wideFig = app.state.figureItems[0];
		var pageChips = wideFig ? chipsOf(wideFig).filter(function (b) { return /landscape page|figure smaller/.test(b.textContent); }) : [];
		expect(pageChips.length === 2, "a figure too wide for a landscape page has a landscape and a smaller chip");
		pageChips.forEach(function (chip) {
			chip.click();
			expect(/delete this reminder line/.test(hintOf(wideFig)) && !/remove the yellow/.test(hintOf(wideFig)), "a page-width to-do says to delete its reminder line (" + hintOf(wideFig) + ")");
		});
		app.showFigures(null);
	}

	// Buttons in menus and lists show the focus ring, not only the faint tint they also get on hover
	(function () {
		var feedback = document.querySelector(".side-foot button");
		var menuItem = document.querySelector(".menu > button");
		var ringed = function (node) {
			if (!node) return "missing";
			node.focus();
			var cs = getComputedStyle(node), shown = node.matches(":focus-visible") ? cs.outlineStyle + " " + cs.outlineWidth : "no focus-visible";
			node.blur();
			return shown;
		};
		var foot = ringed(feedback);
		expect(foot === "solid 2px" || foot === "no focus-visible", "the side list's footer buttons show the focus ring (" + foot + ")");
		document.getElementById("menu").hidden = false;
		var item = ringed(menuItem);
		document.getElementById("menu").hidden = true;
		expect(item === "solid 2px" || item === "no focus-visible", "menu items show the focus ring (" + item + ")");
		expect(foot !== "no focus-visible" || item !== "no focus-visible", "focus-visible could be checked");
	})();

	var buttonOf = function (item, text) { return Array.from(document.getElementById(item.id).querySelectorAll("button")).find(function (b) { return b.textContent.indexOf(text) !== -1; }); };
	var press = function (key, shift) { document.body.dispatchEvent(new KeyboardEvent("keydown", { key: key, shiftKey: !!shift, bubbles: true })); };
	var searchBox = document.getElementById("search");
	var hashOf = function (item) { var t = item.apa.text.split("\n").slice(1).join("\n"), h = 0; for (var i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) | 0; return (h >>> 0).toString(36); };
	var byKey = function (key) { return itemsOf(app.state.groups).find(function (i) { return i.key === key; }); };

	// Tables JASP couldn't compute or left empty are information, not Coralline's error: no red
	if (byName["Beer Goggles"]) {
		var calm = copy(window.FIXTURES["Beer Goggles"]);
		calm.analyses[0].tables[0].status = "error";
		calm.analyses[0].tables[0].error = { errorMessage: "No variance." };
		calm.analyses[0].tables[1].data = [];
		var calmItems = itemsOf(app.show(calm, "Calm.jasp"));
		var calmCard = function (i) { return calmItems[i] && document.getElementById(calmItems[i].id); };
		expect(calmItems[0].failed && calmCard(0) && calmCard(0).classList.contains("from-jasp") && !calmCard(0).querySelector(".error"), "JASP's error is shown as information, not as an error (" + (calmCard(0) && calmCard(0).className) + ")");
		expect(calmCard(0) && /Not computed in JASP/.test(calmCard(0).textContent) && /No variance\. There is nothing to copy\./.test(calmCard(0).textContent), "the card says JASP didn't compute it, with JASP's message, and that there is nothing to copy (" + (calmCard(0) && calmCard(0).textContent) + ")");
		expect(!calmItems[0].link.classList.contains("left"), "a table JASP didn't compute isn't greyed like a left-out one in the list");
		expect(calmCard(1) && /Empty in JASP/.test(calmCard(1).textContent) && /nothing to copy/.test(calmCard(1).textContent), "an empty table says it is empty in JASP");
		expect(calmItems.slice(0, 2).every(function (i) { return i.link.querySelector(".mark.jasp") && !i.link.querySelector(".mark.error"); }), "their list marks are the calm kind");
	}

	// #27: search and filter don't carry over to another file
	if (byName["Album Sales"] && byName["Beer Goggles"]) {
		app.show(window.FIXTURES["Album Sales"], "Album 27.jasp");
		searchBox.value = "coeff";
		searchBox.dispatchEvent(new Event("input", { bubbles: true }));
		document.querySelector("[data-filter=done]").click();
		var beer27 = itemsOf(app.show(window.FIXTURES["Beer Goggles"], "Beer 27.jasp"));
		expect(searchBox.value === "" && app.state.query === "" && app.state.filter === "all", "#27: opening another file clears the search and sets the filter to All");
		expect(beer27.every(function (i) { return !i.card.hidden; }), "#27: the new file shows all its tables");
	}

	// #28: every table left out
	if (byName["Beer Goggles"]) {
		var beer28 = itemsOf(app.show(window.FIXTURES["Beer Goggles"], "Beer 28.jasp"));
		document.querySelector("[data-filter=todo]").click();
		beer28.filter(function (i) { return i.apa && !i.left; }).forEach(function (i) { buttonOf(byKey(i.key), "Leave out of report").click(); });
		var text28 = document.getElementById("tables").textContent;
		expect(/All tables are left out of your report/.test(text28) && !/None of this file's tables has anything to copy/.test(text28), "#28: with every table left out, the page says so");
		expect(!/Every table is copied/.test(text28) && app.state.filter === "all", "#28: and doesn't say every table is copied; the filter goes back to All");
		expect(document.querySelector("[data-action=copy-all]").disabled, "#28: Copy all is off when no table shown is in the report");
		document.getElementById("toast").textContent = "";
		press("C", true);
		expect(/nothing to copy/.test(document.getElementById("toast").textContent), "#28: Shift+C says why nothing was copied");
	}

	// #29: keyboard focus stays on the table
	if (byName["Beer Goggles"]) {
		var anova29 = itemsOf(app.show(window.FIXTURES["Beer Goggles"], "Beer 29.jasp"))[0];
		buttonOf(anova29, "Leave out of report").focus();
		buttonOf(anova29, "Leave out of report").click();
		var now29 = find(app.state.groups, anova29.rawTitle);
		expect(document.activeElement === buttonOf(now29, "Put in report"), "#29: after Leave out, the focus is on the table's Put in report (" + document.activeElement.tagName + ")");
		document.activeElement.click();
		now29 = find(app.state.groups, anova29.rawTitle);
		expect(document.activeElement === now29.button, "#29: after Put in report, the focus is on its Copy APA table button");
		now29.changesButton.focus();
		press("w");
		expect(now29.changesPanel.contains(document.activeElement), "#29: W moves the focus into What changed");
		press("w");
		expect(document.activeElement === now29.changesButton, "#29: W again puts the focus back on the What changed button");
		now29.button.focus();
		document.getElementById("startNumber").value = "3";
		document.getElementById("startNumber").dispatchEvent(new Event("change"));
		now29 = find(app.state.groups, anova29.rawTitle);
		expect(document.activeElement === now29.button, "#29: rebuilding the cards keeps the focus on the same control");
		// A card that leaves the To copy view passes the focus on
		document.querySelector("[data-filter=todo]").click();
		now29.button.focus();
		app.state.copied.set(now29.key, { n: now29.number, h: hashOf(now29) });  // stands in for a copy
		document.querySelector("[data-filter=todo]").click();
		expect(now29.card.hidden && document.activeElement !== document.body && document.activeElement.closest(".card") && !document.activeElement.closest(".card").hidden, "#29: a card leaving the view hands the focus to the next card shown");
		document.querySelector("[data-filter=all]").click();
		document.getElementById("startNumber").value = "1";
		document.getElementById("startNumber").dispatchEvent(new Event("change"));
	}

	// #36: copy marks tell JASP's changes from Coralline's
	if (byName["Beer Goggles"]) {
		app.show(window.FIXTURES["Beer Goggles"], "Beer 36.jasp");
		var t36 = itemsOf(app.state.groups).filter(function (i) { return i.apa && !i.left; });
		// A mark saved before this version whose copy still matches gets JASP's values added
		var same = hashOf(t36[0]);
		app.state.files["Beer 36.jasp"] = { keys: 2, copied: {} };
		app.state.files["Beer 36.jasp"].copied[t36[0].key] = { n: 1, h: same };
		app.state.files["Beer 36.jasp"].copied[t36[1].key] = { n: 2, h: "old" };
		app.show(window.FIXTURES["Beer Goggles"], "Beer 36.jasp");
		var mark0 = app.state.copied.get(t36[0].key);
		expect(mark0 && mark0.d && app.state.files["Beer 36.jasp"].copied[t36[0].key].d === mark0.d, "#36: an old mark whose copy matches gets JASP's values, and is saved");
		var c0 = byKey(t36[0].key), c1 = byKey(t36[1].key);
		expect(c0.link.querySelector(".mark").classList.contains("copied"), "#36: it shows as copied");
		expect(c1.link.querySelector(".mark").classList.contains("stale") && /Coralline was updated since, or JASP's values changed/.test(c1.staleNote.textContent), "#36: an old mark whose copy differs can't tell which changed, and says so");
		// New marks: only Coralline's output changed
		app.state.files["Beer 36.jasp"].copied[t36[1].key] = { n: 2, h: "old", d: mark0.d };
		app.state.files["Beer 36.jasp"].copied[t36[0].key] = { n: 1, h: "old", d: mark0.d };
		app.show(window.FIXTURES["Beer Goggles"], "Beer 36.jasp");
		c0 = byKey(t36[0].key);
		c1 = byKey(t36[1].key);
		expect(c0.link.querySelector(".mark").classList.contains("copied") && !/JASP's values changed/.test(c0.staleNote.textContent) && /update of Coralline/.test(c0.staleNote.textContent), "#36: a table whose APA version changed in an update isn't blamed on JASP (" + c0.staleNote.textContent + ")");
		expect(/JASP's values changed/.test(c1.staleNote.textContent) && c1.link.querySelector(".mark").classList.contains("stale"), "#36: a table whose JASP values changed is still reported");
		expect(document.getElementById("readyCount").textContent === "1 of " + t36.length && /Table 2\)/.test(document.getElementById("readyHint").textContent), "#36: the ring counts the updated table as copied, and the hint lists only the changed one (" + document.getElementById("readyHint").textContent + ")");
	}

	// Caps Lock with Shift gives "c": still Copy all
	if (byName["Beer Goggles"]) {
		app.show(window.FIXTURES["Beer Goggles"], "Beer caps.jasp");
		var clip = [], exec = document.execCommand;
		document.execCommand = function () { var dt = new DataTransfer(); document.dispatchEvent(new ClipboardEvent("copy", { clipboardData: dt, bubbles: true, cancelable: true })); clip.push(dt.getData("text/plain")); return true; };
		press("c", true);
		document.execCommand = exec;
		expect(clip.length === 1 && /Table 1[\s\S]*Table 2/.test(clip[0]), "Shift+C with Caps Lock on copies all tables shown");
	}

	// The shortcuts window lists only the shortcuts that work
	(function () {
		var single = document.getElementById("singleKeys");
		single.checked = false;
		single.dispatchEvent(new Event("change"));
		press("F1");
		var keys = document.getElementById("keys");
		var shown = Array.from(keys.querySelectorAll("dt")).filter(function (d) { return !d.hidden; }).map(function (d) { return d.textContent; });
		expect(keys.open && shown.indexOf("C") === -1 && shown.indexOf("Shift C") === -1 && !document.getElementById("keysOff").hidden, "the shortcuts window hides single-key shortcuts when they are off (" + shown.join(", ") + ")");
		keys.close();
		single.checked = true;
		single.dispatchEvent(new Event("change"));
	})();

	// A to-do chip shows hidden highlights for this session only
	if (byName["Album Sales"]) {
		app.show(window.FIXTURES["Album Sales"], "Album chip.jasp");
		press("h");
		var chip = document.querySelector("#tables .card .todo button");
		if (chip) {
			chip.click();
			expect(app.state.highlights && JSON.parse(localStorage.getItem("coralline.highlights")) === false, "a to-do chip shows hidden highlights without saving that");
		}
		press("h");
		press("h");
	}

	// #25: a long R error on a figure card is cut to one short line, the whole text kept in the tooltip
	if (byName["Beer Goggles"]) {
		app.show(window.FIXTURES["Beer Goggles"], "Beer long error.jasp");
		var longError = "Error in str2lang(x): " + "y ~ a + b + c + d + e + f + g + h + i + j + k ".repeat(30) + "\nCalls: runAnalysis -> tryCatch -> doTryCatch";
		app.showFigures({ figures: [{ analysis: 1, name: "p", title: "Plot", error: longError, why: longError, original: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", widthIn: 4, heightIn: 3 }], options: [{}] });
		var longItem = app.state.figureItems[0];
		var source = longItem && longItem.card.querySelector(".figure-source");
		expect(!!source && source.textContent.length < 300 && source.textContent.indexOf("Calls:") === -1 && /\u2026 The title/.test(source.textContent) && !/\.\.|\u2026\./.test(source.textContent), "#25: a long error is cut short on the card (" + (source && source.textContent.length) + " characters)");
		expect(!!source && source.title === longError, "#25: the whole error is in the tooltip");
		app.showFigures({ figures: [{ analysis: 1, name: "p", title: "Plot", why: "the rerun took longer than 3 minutes", original: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", widthIn: 4, heightIn: 3 }], options: [{}] });
		source = app.state.figureItems[0] && app.state.figureItems[0].card.querySelector(".figure-source");
		expect(!!source && /because the rerun took longer than 3 minutes\. The title/.test(source.textContent) && !source.title, "#25: a short reason is shown whole (" + (source && source.textContent) + ")");
		app.showFigures(null);
	}

	// #59: a plot of one group of a split analysis gets that group's N, other plots the whole data set's
	if (byName["Beer Goggles"]) {
		var split = JSON.parse(JSON.stringify(window.FIXTURES["Beer Goggles"]));
		split.analyses[0].sampleSize = { n: 1846 };
		split.analyses[0].splitSampleSizes = { away: 142, dino: 140 };
		app.show(split, "Beer split.jasp");
		var px = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
		app.showFigures({ figures: [
			{ analysis: 1, name: "matrixPlot_away", title: "away", original: px, widthIn: 4, heightIn: 3 },
			{ analysis: 1, name: "matrixPlot_dino", title: "dino", original: px, widthIn: 4, heightIn: 3 },
			{ analysis: 1, name: "boxPlot_away", title: "Box plot", original: px, widthIn: 4, heightIn: 3 }], options: [{}] });
		var notes = app.state.figureItems.map(function (f) { return f.apa ? f.apa.text : ""; });
		expect(/N = 142\./.test(notes[0]) && /N = 140\./.test(notes[1]), "#59: a group's plot gets the group's N (" + notes.slice(0, 2).join(" | ").replace(/\n/g, " ") + ")");
		expect(/N = 1,846\./.test(notes[2]), "#59: a plot that isn't one group's keeps the whole N");
		app.showFigures(null);
		// ANOVA's descriptives plots drawn one per level of a factor ("Gender: Female") get that level's N too
		var separate = JSON.parse(JSON.stringify(window.FIXTURES["Beer Goggles"]));
		separate.analyses[0].sampleSize = { n: 92 };
		separate.analyses[0].separatePlotSampleSizes = { variable: "Gender", sizes: { Female: 61, Male: 31 } };
		app.show(separate, "Beer separate.jasp");
		app.showFigures({ figures: [
			{ analysis: 1, name: "descriptivesPlots_Gender: Female", title: "Gender: Female", original: px, widthIn: 4, heightIn: 3 },
			{ analysis: 1, name: "descriptivesPlots_Gender: Male", title: "Gender: Male", original: px, widthIn: 4, heightIn: 3 },
			{ analysis: 1, name: "qqPlot", title: "Q-Q Plot", original: px, widthIn: 4, heightIn: 3 }], options: [{}] });
		notes = app.state.figureItems.map(function (f) { return f.apa ? f.apa.text : ""; });
		expect(/N = 61\./.test(notes[0]) && /N = 31\./.test(notes[1]), "a separate plot of one level gets the level's N (" + notes.slice(0, 2).join(" | ").replace(/\n/g, " ") + ")");
		expect(/N = 92\./.test(notes[2]), "a plot that isn't one level's keeps the whole N");
		app.showFigures(null);
		// #85: Discover Distributions' plots of the distribution itself get no N, its plots of the data keep it
		var dist = JSON.parse(JSON.stringify(window.FIXTURES["Beer Goggles"]));
		dist.analyses[0].name = "LDgaussianunivariate";
		dist.analyses[0].sampleSize = { n: 1000 };
		app.show(dist, "Beer dist.jasp");
		app.showFigures({ figures: [
			{ analysis: 1, name: "plotPDF_pdfPlot", title: "Density Plot", original: px, widthIn: 4, heightIn: 3 },
			{ analysis: 1, name: "plotCDF_cdfPlot", title: "Cumulative Probability Plot", original: px, widthIn: 4, heightIn: 3 },
			{ analysis: 1, name: "dataContainer_histogram", title: "Histogram", original: px, widthIn: 4, heightIn: 3 }], options: [{}] });
		notes = app.state.figureItems.map(function (f) { return f.apa ? f.apa.text : ""; });
		expect(!/N = /.test(notes[0]) && !/N = /.test(notes[1]), "#85: a plot of the theoretical distribution gets no N (" + notes.slice(0, 2).join(" | ").replace(/\n/g, " ") + ")");
		expect(/N = 1,000\./.test(notes[2]), "#85: a plot of the data keeps its N");
		app.showFigures(null);
		// #92: the pie's labels drawn as H₀ and H₋ are recorded as JASP wrote them, so the note still explains the pie
		var bayes = JSON.parse(JSON.stringify(window.FIXTURES["Beer Goggles"]));
		bayes.analyses[0].name = "TTestBayesianIndependentSamples";
		app.show(bayes, "Beer bayes.jasp");
		var piePlots = function (labels) { return { panels: 3, plots: [{ geoms: ["GeomText"], text: ['"BF[0][\'-\'] == 7.000"', '"BF[\'-\'][0] == 0.143"'] },
			{ geoms: ["GeomBar", "GeomText"], text: labels }, { geoms: ["GeomLine", "GeomJaspPoint"], x: "Effect size \u03b4", y: "Density" }] }; };
		app.showFigures({ figures: [
			{ analysis: 1, name: "ttestContainer_inferentialPlots_drp_priorAndPosteriorPlot", title: "Prior and Posterior", trusted: true, src: px, original: px, widthIn: 4, heightIn: 3,
				facts: piePlots(['"data | H0"', '"data | H-"']) }], options: [{}] });
		notes = app.state.figureItems.map(function (f) { return f.apa ? f.apa.text : ""; });
		expect(/The pie chart shows the posterior probability of each hypothesis/.test(notes[0]), "#92: the note explains the pie (" + notes[0].replace(/\n/g, " ") + ")");
		expect(/BF\u2080\u208b = /.test(notes[0]), "#92: the note writes BF\u2080\u208b");
		app.showFigures(null);
	}

	// Opening another file drops the last file's figures, and opening a file counts as using its settings
	if (byName["Beer Goggles"] && byName["Album Sales"]) {
		app.show(window.FIXTURES["Beer Goggles"], "Beer fig.jasp");
		app.showFigures({ figures: [{ analysis: 1, name: "p", title: "Plot", original: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", widthIn: 4, heightIn: 3 }], options: [{}] });
		app.show(window.FIXTURES["Album Sales"], "Album fig.jasp");
		expect(!document.getElementById("figures") && app.state.figureItems.length === 0, "another file doesn't show the last file's figures");
		var names = Object.keys(app.state.files);
		app.show(window.FIXTURES["Beer Goggles"], names[0]);
		expect(Object.keys(app.state.files).pop() === names[0], "opening a file moves its settings to the most recently used");
	}

	// What changed says when cells were taken out
	if (byName["Album Sales"]) {
		var corr = itemsOf(app.show(window.FIXTURES["Album Sales"], "Album changes.jasp")).find(function (i) { return /Correlations/.test(i.rawTitle); });
		if (corr) {
			corr.changesButton.click();
			var lead = corr.changesPanel.querySelector(".lead").textContent;
			expect(!/same as in JASP/.test(lead) && /taken out or merged/.test(lead), "What changed doesn't call a table with cells taken out the same as JASP's (" + lead + ")");
		}
	}
	app.show(window.FIXTURES["Beer Goggles"], "Beer Goggles.jasp");

	// The page shows the last file: its cards must be there with copy buttons
	expect(document.querySelectorAll(".card button.primary").length > 0, "cards with copy buttons are shown");
	expect(document.querySelectorAll(".side a").length === document.querySelectorAll(".card").length, "one sidebar link per card");
	out.missingN = [].concat.apply([], Object.keys(byName).map(function (f) { return [].concat.apply([], byName[f].map(function (g) { return g.items.filter(function (i) { return i.apa && /add sample size|sample sizes differ/.test(i.apa.text); }).map(function (i) { return f + " / " + g.title + " / " + i.title; }); })); }));
	out.stubs = [].concat.apply([], Object.keys(byName).map(function (f) { return [].concat.apply([], byName[f].map(function (g) { return g.items.filter(function (i) { return i.apa; }).map(function (i) { var lines = i.apa.text.split("\n"); var head = lines.slice(2).find(function (l) { return !/^\t/.test(l); }) || ""; return f + " / " + i.title + ": " + head.split("\t").slice(0, 2).join(" | "); }); })); }));

	// Hostile markup in a file: nothing may navigate, restyle the window, load anything or run a handler
	var clean = window.coralline.cleanHTML;
	[
		["<i>t</i><sub>2</sub> <em>Note.</em> p<sup>a</sup><br>", "file", null],
		["p < .001 & 2 > 1", "file", "p &lt; .001 &amp; 2 &gt; 1"],
		// table parts in file text: the renderer puts the text in a table, where they would become real cells
		["Face<i></i><caption class=\"dropping\" style=\"opacity:1;pointer-events:auto;background:#b00020\">fake app text</caption>", "file", "Face<i></i>fake app text"],
		["<i>x</i><td onclick=\"window.__hostile=1\" background=\"https://example.com/x.png\" style=\"background:url(https://example.com/x.png)\">y", "file", "<i>x</i>y"],
		["<table><tr><td class=\"over-title\">c</td></tr></table>", "file", "c"],
		["<span style=\"position/**/:fixed\">s</span>", "page", "<span>s</span>"],
		["<span style=\"margin: -500px\">s</span>", "page", "<span>s</span>"],
		["<span style=\"transform: translate(10px)\">s</span>", "page", "<span>s</span>"],
		["<span style=\"inset: 0\">s</span>", "page", "<span>s</span>"],
		["<span class=\"dropping glass\">s</span>", "page", "<span>s</span>"],
		["<tr class=\"over-title\"><td style=\"font-size: 12pt; font-style: italic; border-top: 1pt solid black\">c</td></tr>", "page", null],
		["Study variation <b>x</b> <mark>y</mark>", "file", null],
		["<a href=\"https://example.com/\">link</a>", "file", "link"],
		["<a href=\"javascript:window.__hostile=1\">x</a>", "page", "x"],
		["Type III<meta http-equiv=\"refresh\" content=\"1;url=file:///tmp/landed.html\">", "file", "Type III"],
		["a<base href=\"https://example.com/\">b", "file", "ab"],
		["<style>body{background:red}</style>x", "file", "x"],
		["<link rel=\"stylesheet\" href=\"https://example.com/x.css\">x", "page", "x"],
		["<iframe src=\"https://example.com/\"></iframe><object data=\"x\"></object><embed src=\"x\">x", "page", "x"],
		["<form action=\"https://example.com/\"><button formaction=\"https://example.com/\">go</button><input></form>x", "page", "x"],
		["<img src=x onerror=\"window.__hostile=1\">x", "file", "x"],
		["<img src=x onerror=\"window.__hostile=1\">x", "page", "x"],
		["<img src=\"data:image/png;base64,AAAA\" onload=\"window.__hostile=1\" alt=\"a\">", "page", "<img src=\"data:image/png;base64,AAAA\" alt=\"a\">"],
		["<img src=\"data:image/png;base64,AAAA\">", "file", ""],
		["<span style=\"color: red\" class=\"glass\" id=\"tables\" onclick=\"x\">s</span>", "file", "<span>s</span>"],
		["<span style=\"color: red\">s</span>", "page", "<span>s</span>"],
		["<span style=\"position: fixed; inset: 0\">s</span>", "page", "<span>s</span>"],
		["<span style=\"background: url(https://example.com/x.png)\">s</span>", "page", "<span>s</span>"],
		["<sub style=\"position: relative; left: -1ex;\">p</sub>", "page", null],
		["<td colspan=\"2\" onmouseover=\"x\">c</td>", "page", "<td colspan=\"2\">c</td>"],
		["<td colspan=\"2\">c</td>", "file", "c"],
		["<svg onload=\"window.__hostile=1\"><a xlink:href=\"javascript:1\"><text>x</text></a></svg>y", "page", "y"],
		["<math><mi xlink:href=\"javascript:1\">x</mi></math>y", "page", "y"],
		["<noscript><p title=\"</noscript><img src=x onerror=window.__hostile=1>\">", "file", ""],
		["<template><img src=x onerror=window.__hostile=1></template>z<!-- c -->", "file", "z"]
	].forEach(function (c) {
		var got = clean(c[0], c[1]);
		expect(got === (c[2] === null ? c[0] : c[2]), "sanitiser (" + c[1] + "): " + c[0] + " gave " + got);
	});
	// #80: the ring counts figures too, and the labels name them
	if (byName["Beer Goggles"]) {
		app.show(JSON.parse(JSON.stringify(window.FIXTURES["Beer Goggles"])), "Beer Goggles.jasp");
		var px = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
		app.showFigures({ figures: [{ analysis: 1, name: "a", title: "Attractiveness by Alcohol", original: px, widthIn: 4, heightIn: 3 }], options: [{}] });
		var inReport = itemsOf(app.state.groups).filter(function (i) { return i.apa && !i.left; }).length;
		expect(document.getElementById("readyCount").textContent === "0 of " + (inReport + 1) && document.getElementById("readyLabel").textContent === "tables and figures copied",
			"#80: the ring counts the figures too (" + document.getElementById("readyCount").textContent + " " + document.getElementById("readyLabel").textContent + ")");
		expect(document.getElementById("search").placeholder === "Find a table or figure", "#80: the search names figures");
		app.showFigures(null);
		expect(document.getElementById("readyCount").textContent === "0 of " + inReport && document.getElementById("readyLabel").textContent === "tables copied", "#80: without figures the ring counts tables");
	}

	// #79: where figures can't be made, the window says how many plots the file has and why
	(function () {
		var mixed = { analyses: [{ id: 1, name: "Descriptives", title: "Descriptives", variables: [], plots: 2, tables: JSON.parse(JSON.stringify(window.FIXTURES[Object.keys(window.FIXTURES)[0]].analyses[0].tables)) },
			{ id: 2, name: "Plots", title: "Plots", variables: [], plots: 1, tables: [] }] };
		app.show(mixed, "Mixed.jasp");
		app.showFigures({ available: false });
		var note = document.querySelector("#figures .figure-status");
		expect(!!note && note.textContent === "This file has 3 plots. Coralline redraws plots as APA figures with JASP installed: on Linux from Flathub, on Windows 0.98.8 or later, on a Mac 0.99.0 or later.", "#79: the plots a file has are mentioned where figures can't be made (" + (note && note.textContent) + ")");
		app.show({ analyses: [{ id: 1, name: "Plots", title: "Plots", variables: [], plots: 1, tables: [] }] }, "Plots only.jasp");
		var only = document.getElementById("plotsOnly");
		expect(!!only && only.textContent.endsWith("only makes plots. Coralline redraws plots as APA figures with JASP installed: on Linux from Flathub, on Windows 0.98.8 or later, on a Mac 0.99.0 or later.") && !document.querySelector("#figures"),
			"#79: a file of plots only says where figures are made, once (" + (only && only.textContent) + ")");
		// the app's reason, when it gave one (a JASP too old, none found)
		app.show(mixed, "Mixed.jasp");
		app.showFigures({ available: false, why: "JASP 0.98.1 in C:\\JASP is too old for figures: they need JASP 0.98.8 or later on Windows." });
		note = document.querySelector("#figures .figure-status");
		expect(!!note && note.textContent === "This file has 3 plots. Plots aren't redrawn as APA figures on this computer: JASP 0.98.1 in C:\\JASP is too old for figures: they need JASP 0.98.8 or later on Windows.",
			"the app's reason figures can't be made here (" + (note && note.textContent) + ")");
		app.showFigures({ available: false });
		app.show({ analyses: [{ id: 1, name: "Plots", title: "Plots", variables: [], tables: [] }] }, "No count.jasp");
		app.showFigures({ available: null });
		app.showFigures(null);
	})();

	// To-do kinds come from the start of the builder's wording, not from words inside it
	[["write out or explain these names: subtitle, heading", false, "names"], ["make the title describe the variables", false, "title"],
		["give the sample sizes, they differ between variables", false, "sample"], ["add the sample size", false, "sample"],
		["add the missing column headings", false, "heading"], ["put the table on a landscape page, it is too wide for a portrait page", false, "landscape"],
		["split the table in two, it is too wide even for a landscape page", false, "split"], ["check the suggested title", true, "title"],
		["make the figure smaller, it is too wide even for a landscape page", true, "smaller"], ["say what the title strip shows", true, "note:say what the title strip shows"],
		["describe what Panels A and B show", true, "panels"]].forEach(function (c) {
		expect(app.todoKind(c[0], c[1], []) === c[2], "to-do kind of \"" + c[0] + "\": " + app.todoKind(c[0], c[1], []));
	});

	// Copy buttons name their table; Esc closes a to-do's help, then What changed
	if (byName["Directed Reading Activities"]) {
		app.show(JSON.parse(JSON.stringify(window.FIXTURES["Directed Reading Activities"])), "DRA.jasp");
		var dra = itemsOf(app.state.groups).find(function (i) { return i.apa && !i.left && i.apa.todo.length > 0; });
		var esc = function (target) { target.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); };
		expect(dra.button.getAttribute("aria-label") === "Copy APA table: Table " + dra.number, "the copy button names its table (" + dra.button.getAttribute("aria-label") + ")");
		var chip = dra.card.querySelector(".todo button");
		chip.click();
		chip.focus();
		dra.changesButton.click();
		esc(chip);
		expect(chip.getAttribute("aria-expanded") === "false" && dra.changesButton.getAttribute("aria-expanded") === "true", "Esc on a chip closes its help first");
		dra.changesPanel.querySelector("button.rule").focus();
		esc(document.activeElement);
		expect(dra.changesButton.getAttribute("aria-expanded") === "false" && document.activeElement === dra.changesButton, "Esc in What changed closes it, the focus back on its button");
	}

	// A problem's message stays until closed (Esc or its button); a message's text goes once it has faded
	app.toast("Couldn't copy: test", true);
	var toastNode = document.getElementById("toast");
	expect(toastNode.classList.contains("show") && !!toastNode.querySelector(".toast-close"), "a problem's message has a close button");
	esc(document.body);
	expect(!toastNode.classList.contains("show"), "Esc closes a problem's message");

	var hostile = { analyses: [{ id: 1, name: "TTestOneSample", title: "One Sample<img src=x onerror=\"window.__hostile=1\">", variables: ["y"], tables: [{
		title: "One Sample T-Test<meta http-equiv=\"refresh\" content=\"0;url=file:///tmp/landed.html\">", status: "complete",
		schema: { fields: [
			{ name: "v", title: "Variable<i></i><caption class=\"dropping\">fake</caption><style>body{background:red}</style>", type: "string" },
			{ name: "t", title: "<i>t</i><a href=\"javascript:window.__hostile=1\">x</a>", type: "number", format: "dp:3" }
		] },
		data: [{ v: "y<i></i><caption class=\"dropping\" style=\"opacity:1;pointer-events:auto;background:#b00020\">fake app text</caption><iframe src=\"https://example.com/\"></iframe><img src=x onerror=\"window.__hostile=1\">", t: 2.5 }],
		footnotes: [{ symbol: "<em>Note.</em>", cols: null, rows: null, text: "<i>x</i><td onclick=\"window.__hostile=1\" background=\"https://example.com/x.png\" style=\"background:url(https://example.com/x.png)\">Footnote<base href=\"https://example.com/\"><form action=\"https://example.com/\"><button>go</button></form>"
			+ "<svg onload=\"window.__hostile=1\"></svg><span style=\"position:fixed;inset:0\" onclick=\"window.__hostile=1\">s</span><!-- c --><a href=\"https://example.com/\">link</a> p<sub>bonf</sub>" }]
	}] }] };
	window.coralline.show(hostile, "hostile.jasp");
	var papers = Array.from(document.querySelectorAll(".paper"));
	expect(papers.length === 1, "hostile file: one table shown");
	var bad = "meta, style, link, base, iframe, frame, object, embed, form, input, button, svg, math, a, script, img, template, noscript";
	expect(papers.every(function (p) { return p.querySelectorAll(bad).length === 0; }), "hostile file: no navigating, loading or styling elements in the table");
	expect(document.querySelectorAll("#main .dropping, #main [background], .paper caption").length === 0, "hostile file: no table parts or app classes from the file's text");
	expect(document.querySelectorAll("meta[http-equiv], base, style, iframe").length === 0, "hostile file: no meta refresh, base, style or frame on the page");
	expect(Array.from(document.querySelectorAll("#main *")).every(function (n) { return !Array.from(n.attributes).some(function (a) { return /^on/i.test(a.name); }); }), "hostile file: no event handlers on the page");
	expect(papers.every(function (p) { return /Footnote/.test(p.textContent) && /link/.test(p.textContent) && /bonf/.test(p.textContent); }), "hostile file: the footnote's text is kept");
	expect(papers.every(function (p) { return p.querySelector("sub") !== null; }), "hostile file: legitimate formatting (sub) is kept");
	// Handlers would run after a short while (image errors are reported later): the result is written after that
	setTimeout(function () {
		expect(!window.__hostile, "hostile file: no handler from the file ran");
		// (here, after the copies' own messages of the checks above have come)
		window.coralline.toast("Couldn't copy: test", true);
		document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
		setTimeout(function () {
			expect(document.getElementById("toast").textContent === "", "a closed message's text is cleared once it has faded (" + document.getElementById("toast").textContent + ")");
			document.getElementById("result").textContent = JSON.stringify(out);
		}, 400);
	}, 500);
})();

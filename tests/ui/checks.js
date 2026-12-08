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
	var find = function (groups, title) { return itemsOf(groups).find(function (i) { return i.rawTitle === title; }); };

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
		var figs = app.state.figureItems;
		var figLinks = document.querySelectorAll("#figureList a[data-id]");
		expect(beerGroups.length > 0 && figs.length === 2 && figLinks.length === 2, "#7: figure links have a data-id");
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
		app.showFigures(null);
	}

	// The page shows the last file: its cards must be there with copy buttons
	expect(document.querySelectorAll(".card button.primary").length > 0, "cards with copy buttons are shown");
	expect(document.querySelectorAll(".side a").length === document.querySelectorAll(".card").length, "one sidebar link per card");
	out.missingN = [].concat.apply([], Object.keys(byName).map(function (f) { return [].concat.apply([], byName[f].map(function (g) { return g.items.filter(function (i) { return i.apa && /add sample size|sample sizes differ/.test(i.apa.text); }).map(function (i) { return f + " / " + g.title + " / " + i.title; }); })); }));
	out.stubs = [].concat.apply([], Object.keys(byName).map(function (f) { return [].concat.apply([], byName[f].map(function (g) { return g.items.filter(function (i) { return i.apa; }).map(function (i) { var lines = i.apa.text.split("\n"); var head = lines.slice(2).find(function (l) { return !/^\t/.test(l); }) || ""; return f + " / " + i.title + ": " + head.split("\t").slice(0, 2).join(" | "); }); })); }));
	document.getElementById("result").textContent = JSON.stringify(out);
})();

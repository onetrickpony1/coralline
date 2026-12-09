// Coralline: shows every table of a saved JASP file as an APA 7 table, with a copy button for each.
// The tables are drawn by JASP's own code (vendor/jasp), so they match what JASP shows, and the APA copy is
// JASP's "Copy APA Table" code. In the app, Rust reads the file and puts the copy on the clipboard. In a plain
// browser (for tests), a JSON dump from `coralline --json` can be opened instead.
(function () {
	"use strict";

	window.globSet = { decimals: "", pExact: false, normalizedNotation: true };

	const tauri = window.__TAURI__;
	const $id = function (id) { return document.getElementById(id); };
	const root = document.documentElement;

	// ---- Settings, kept in this browser profile (all optional: the app works without storage) ----

	const settings = {
		// A value of the wrong kind (null for the files, a number for the recent list) counts as not set
		read: function (key, fallback) {
			try {
				const value = localStorage.getItem("coralline." + key) ?? localStorage.getItem("japasp." + key);  // saved before the rename
				const parsed = value === null ? null : JSON.parse(value);
				if (parsed === null || typeof parsed !== typeof fallback || Array.isArray(parsed) !== Array.isArray(fallback)
					|| (typeof parsed === "number" && !Number.isFinite(parsed)))
					return fallback;
				return parsed;
			} catch (e) { return fallback; }
		},
		write: function (key, value) {
			try { localStorage.setItem("coralline." + key, JSON.stringify(value)); } catch (e) { /* storage off */ }
		}
	};

	const state = {
		file: null,          // the parsed file
		name: "",
		path: null,          // in the app: the file's path, for reloading
		stamp: null,         // when that file was last saved
		groups: [],
		filter: "all",
		query: "",
		current: null,       // id of the table the keyboard acts on
		copied: new Map(),   // key -> { n: table number, h: content hash } of the tables copied from this file (saved per file)
		figureItems: [],     // the figures shown below the tables, once their run is done
		files: settings.read("files", {}),   // per file: { start, out: [keys left out], in: [checks put back in], keys: 2 }
		theme: settings.read("theme", "system"),
		zoom: settings.read("zoom", 1),
		highlights: settings.read("highlights", true),
		singleKeys: settings.read("singleKeys", true),   // J, K, C, T, W, B, H without Ctrl (off for screen readers)
		sidebar: settings.read("sidebar", true),     // the table list on the left is shown
		autoReload: settings.read("autoReload", true),
		reduced: root.classList.contains("reduced"),
		appIcon: settings.read("appIcon", "theme"),   // "theme", or a fixed "blue", "dark", "pink" or "green"
		shownIcon: null,   // set by theme-boot.js before the first paint
		recent: settings.read("recent", []).filter(function (p) { return typeof p === "string"; })
	};

	// ---- Markup from the file ----

	// Titles, notes, footnotes and cells in a .jasp file are HTML, and they reach the page and the clipboard as HTML.
	// A file can hold any markup, so only the formatting JASP and the APA builder use is kept: anything that could
	// leave the app (links, forms, meta refresh, base), load something (frames, objects, images from the file) or
	// restyle the window (style, link, style attributes and classes from the file) is removed, and so is every event
	// handler. "file" is for strings read from the file, before JASP's renderer and the APA builder see them: text
	// formatting only, without attributes. Table parts are unwrapped too: the renderer puts the text inside a table,
	// where a <td> or <caption> would become a real cell. "page" is for what the builder made from them: tables, its
	// own classes and inline styles (only the properties it writes), and the figure's picture (a data URI).
	const markup = (function () {
		const inline = ["b", "i", "em", "strong", "u", "s", "sub", "sup", "small", "br", "span", "p", "div", "mark"];
		const tables = ["table", "caption", "colgroup", "col", "thead", "tbody", "tfoot", "tr", "td", "th"];
		const kept = { file: new Set(inline), page: new Set(inline.concat(tables, ["img"])) };
		// Removed with everything inside them; other tags (a, font, table parts in file text, unknown ones) are
		// unwrapped, keeping their text
		const dropped = new Set(["script", "style", "link", "meta", "base", "title", "head", "iframe", "frame", "frameset",
			"object", "embed", "applet", "param", "portal", "form", "input", "button", "select", "option", "optgroup",
			"textarea", "datalist", "dialog", "svg", "math", "template", "slot",
			"noscript", "noembed", "noframes", "xmp", "plaintext", "listing", "audio", "video", "source", "track",
			"picture", "canvas", "map", "area", "img", "image"]);
		const xhtml = "http://www.w3.org/1999/xhtml";
		// The CSS the builder writes (tables/corpus: every property in its copies), each with the values it uses:
		// lengths that are never negative, colours, keywords and font names. Nothing can load, move or cover anything.
		const value = /^[\w\s.,#%'"-]*$/;
		const length = /^(\s*(\d+(\.\d+)?(pt|px|in|em|ex|%)?|0|auto|transparent|none|solid|black|#[0-9a-f]{3,6})\s*)+$/i;
		const properties = {
			"width": length, "height": length, "padding": length, "margin": length, "line-height": length,
			"font-family": value, "font-size": length, "font-weight": /^(normal|bold|\d{3})$/, "font-style": /^(normal|italic)$/,
			"background": /^(transparent|#[0-9a-f]{3,6}|none)$/i, "background-color": /^(transparent|#[0-9a-f]{3,6})$/i,
			"mso-highlight": /^[a-z]+$/i, "border-collapse": /^collapse$/,
			"border-top": length, "border-bottom": length, "border-left": length, "border-right": length,
			"vertical-align": /^(top|middle|bottom|baseline)$/, "text-align": /^(left|center|right|justify)$/,
			"white-space": /^(normal|nowrap)$/, "display": /^(block|inline|inline-block)$/,
			"position": /^relative$/, "left": /^-?[01](\.\d+)?ex$/   // JASP's ηp: a subscript nudged left by 1ex
		};
		const classes = new Set(["over-title", "over-title-space", "text"]);
		const cleanStyle = function (style) {
			const kept = [];
			for (const part of style.replace(/\/\*[\s\S]*?(\*\/|$)/g, " ").split(";")) {
				const colon = part.indexOf(":");
				if (colon === -1) {
					if (part.trim() !== "")
						return null;
					continue;
				}
				const name = part.slice(0, colon).trim().toLowerCase(), v = part.slice(colon + 1).trim();
				if (!Object.prototype.hasOwnProperty.call(properties, name) || !value.test(v) || !properties[name].test(v))
					return null;
				kept.push(name);
			}
			return kept;
		};
		const keepAttribute = function (profile, tag, name, v) {
			if (profile !== "page")
				return false;
			if (name === "colspan" || name === "rowspan")
				return /^\s*\d{1,4}\s*$/.test(v);
			if (name === "width" || name === "height")
				return /^\s*\d+(\.\d+)?\s*$/.test(v);
			if (name === "alt" || name === "title" || name === "data-apa-todo")
				return true;
			if (name === "class")
				return v.split(/\s+/).every(function (c) { return c === "" || classes.has(c); });
			if (name === "style")
				return cleanStyle(v) !== null;
			if (name === "src")
				return tag === "img" && /^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/=\s]*$/.test(v);
			return false;
		};
		// Cleans the children of node in place
		const cleanChildren = function (node, profile) {
			for (let child = node.firstChild; child; ) {
				const next = child.nextSibling;
				if (child.nodeType === 1) {
					const tag = child.localName;
					if (child.namespaceURI !== xhtml || (dropped.has(tag) && !kept[profile].has(tag)))
						child.remove();
					else {
						cleanChildren(child, profile);
						if (kept[profile].has(tag)) {
							for (const attribute of Array.from(child.attributes)) {
								if (!keepAttribute(profile, tag, attribute.name.toLowerCase(), attribute.value))
									child.removeAttribute(attribute.name);
							}
							if (tag === "img" && !child.hasAttribute("src"))
								child.remove();
						}
						else {
							while (child.firstChild)
								node.insertBefore(child.firstChild, child);
							child.remove();
						}
					}
				}
				else if (child.nodeType !== 3)  // comments and the like
					child.remove();
				child = next;
			}
		};
		// The markup parsed without running or loading anything (a template's content is inert), then cleaned.
		// The template's parse is what counts: a string is never used as it came, since another parse (in a table,
		// say) can read the same text differently.
		const parse = function (html, profile) {
			const template = document.createElement("template");
			template.innerHTML = html === undefined || html === null ? "" : String(html);
			cleanChildren(template.content, profile);
			return template;
		};
		// A clean string: what is left, written out again
		const clean = function (html, profile) {
			const s = html === undefined || html === null ? "" : String(html);
			if (s.indexOf("<") === -1)
				return s;
			return parse(s, profile || "page").innerHTML;
		};
		// Puts clean markup into node, as nodes (never parsed a second time)
		const fill = function (node, html) {
			node.replaceChildren(parse(html, "page").content);
		};
		// Every string in a file's data (titles, notes, footnotes, cells, options) cleaned in place; done once per object
		const done = new WeakSet();
		const cleanData = function (value) {
			if (Array.isArray(value)) {
				for (let i = 0; i < value.length; i++)
					value[i] = typeof value[i] === "string" ? clean(value[i], "file") : cleanData(value[i]);
			}
			else if (value && typeof value === "object" && !done.has(value)) {
				done.add(value);
				for (const key of Object.keys(value))
					value[key] = typeof value[key] === "string" ? clean(value[key], "file") : cleanData(value[key]);
			}
			return value;
		};
		return { clean: clean, fill: fill, cleanData: cleanData };
	})();

	// HTML for the clipboard: the builder's markup, cleaned again so nothing from the file reaches Word. A table or
	// figure, or several joined by `between` (Copy all), each cleaned once per APA version. Each part is
	// whole (it closes every tag it opens), so cleaning the parts gives what cleaning them joined gives.
	const cleanCopies = new WeakMap();
	function clipboardOf(apas, between) {
		const parts = apas.map(function (apa) {
			let clean = cleanCopies.get(apa);
			if (clean === undefined) {
				clean = markup.clean(apa.html, "page");
				cleanCopies.set(apa, clean);
			}
			return clean;
		});
		return apaClipboardHTML(parts.join(between === undefined ? "" : markup.clean(between, "page")));
	}

	// ---- Building the APA tables ----

	function usable(t) { return !!(t && t.schema && t.data && t.data.length > 0 && t.status !== "error"); }

	function plainTable(model) {
		const view = new JASPWidgets.tablePrimitive({ model: model });
		view.render();
		return view.$el.find("table").get(0);
	}

	// Tables that check a test's assumptions or diagnose a model. Most papers leave them out, so they start out of the
	// numbering; one click puts them back.
	const checkTitles = /^(Test of Normality|Assumption Checks|Tests? (of|for) Equality of Variances|Levene|Summary of test against the normal distribution|Shapiro|Test of Sphericity|Homogeneity|Collinearity Diagnostics|Casewise Diagnostics|Influential Cases|Residuals Statistics|Q-Q|Multicollinearity)/i;

	// What the reader settings for the open file are (table numbering, left-out tables)
	function fileKey() { return state.path || state.name || ""; }
	function fileSettings() {
		const saved = state.files[fileKey()];
		const ok = saved && typeof saved === "object" ? saved : {};
		const list = function (v) { return Array.isArray(v) ? v : []; };
		return { start: Number.isInteger(ok.start) && ok.start > 0 ? ok.start : 1, out: list(ok.out), in: list(ok.in),
			copied: ok.copied && typeof ok.copied === "object" && !Array.isArray(ok.copied) ? ok.copied : {} };
	}
	// Opening a file counts as using its settings, so the 50 kept are the 50 most recently opened files
	function touchFileSettings() {
		const key = fileKey();
		if (!key || !state.files[key] || Object.keys(state.files).pop() === key)
			return;
		const saved = state.files[key];
		delete state.files[key];
		state.files[key] = saved;
		settings.write("files", state.files);
	}
	function saveFileSettings(change) {
		const key = fileKey();
		if (!key)
			return;
		const next = Object.assign(fileSettings(), change, { keys: 2 });  // keys: 2 means stable table keys (see tableKeys)
		// Re-inserted at the end, so the 50 kept are the 50 most recently used files
		delete state.files[key];
		state.files[key] = next;
		const keys = Object.keys(state.files);
		while (keys.length > 50)
			delete state.files[keys.shift()];
		settings.write("files", state.files);
	}

	// A key per table that stays the same when analyses are added, deleted or moved in JASP: the analysis's id and the
	// table's name in its results ("a3-anovaContainer_anovaTable"). Returns, per analysis, the key of each table.
	function tableKeys(file) {
		const used = {};
		return (file.analyses || []).map(function (analysis, a) {
			return (analysis.tables || []).map(function (t, i) {
				return t ? uniqueKey(used, "a" + (analysis.id ?? a) + "-" + (t.name || "t" + i)) : null;
			});
		});
	}
	function uniqueKey(used, key) {
		used[key] = (used[key] || 0) + 1;
		return used[key] > 1 ? key + "~" + used[key] : key;
	}

	// Up to 0.3.0, tables were keyed by position ("a0-t1": first analysis, second table), so left-out tables and copy
	// marks landed on other tables after an analysis was deleted. Settings saved then are moved to the stable keys
	// once, through the file's tables as they are now.
	function upgradeKeys(file) {
		const saved = state.files[fileKey()];
		if (!saved || typeof saved !== "object" || saved.keys === 2)
			return;
		const prefs = fileSettings();
		const keys = tableKeys(file);
		const map = function (old) {
			const m = /^a(\d+)-t(\d+)$/.exec(old);
			return m && keys[+m[1]] ? keys[+m[1]][+m[2]] || null : null;
		};
		const copied = {};
		for (const old in prefs.copied)
			if (map(old))
				copied[map(old)] = prefs.copied[old];
		saveFileSettings({ out: prefs.out.map(map).filter(Boolean), in: prefs.in.map(map).filter(Boolean), copied: copied });
	}

	function hashText(text) {
		let h = 0;
		for (let i = 0; i < text.length; i++)
			h = (h * 31 + text.charCodeAt(i)) | 0;
		return (h >>> 0).toString(36);
	}
	// JSON with the keys sorted, so the same values always give the same text
	function stableJSON(value) {
		if (Array.isArray(value))
			return "[" + value.map(stableJSON).join(",") + "]";
		if (value && typeof value === "object")
			return "{" + Object.keys(value).sort().map(function (k) { return JSON.stringify(k) + ":" + stableJSON(value[k]); }).join(",") + "}";
		return JSON.stringify(value === undefined ? null : value);
	}

	// A short fingerprint of a table's copy, without its number: tells whether Coralline's APA version changed
	// (kept per APA version: copy marks, the filters and the progress ask for it often)
	const contentHashes = new WeakMap();
	function contentHash(item) {
		let h = contentHashes.get(item.apa);
		if (h === undefined) {
			h = hashText(item.apa.text.split("\n").slice(1).join("\n"));
			contentHashes.set(item.apa, h);
		}
		return h;
	}
	// A fingerprint of JASP's own values for the table or figure: tells whether JASP's results changed since a copy.
	// Coralline's output can change with an app update while JASP's values stay the same. Taken from the values as
	// they came, before markup.cleanData (see rawHashes), so a change in the cleaning isn't taken for one in JASP.
	function jaspHash(item) {
		if (item.jaspHash === undefined)
			item.jaspHash = sourceHash(item.source || null);
		return item.jaspHash;
	}
	// The fingerprints of JASP's values per table and figure object of a file or figures run, made before cleaning
	const rawHashes = new WeakMap();
	function tableSource(t) { return { title: t.title, subtitle: t.subtitle, schema: t.schema, data: t.data, footnotes: t.footnotes }; }
	function figureSource(fig) { return { title: fig.title, picture: fig.original || null }; }
	// and each table's whole raw text, which tells whether its APA version can be kept from the last render
	const rawTexts = new WeakMap();
	function hashRaw(objects, source, keepText) {
		for (const o of objects)
			if (o && typeof o === "object" && !rawHashes.has(o)) {
				rawHashes.set(o, hashText(stableJSON(source(o))));
				if (keepText)
					rawTexts.set(o, stableJSON(o));
			}
	}
	// A figure's values are fingerprinted only when asked for (a copy mark), from a copy kept before cleaning: the
	// pictures are large, and most figures are never copied
	const sourceHashes = new WeakMap();
	function sourceHash(source) {
		if (!source || typeof source !== "object")
			return hashText(stableJSON(source));
		let h = sourceHashes.get(source);
		if (h === undefined) {
			h = hashText(stableJSON(source));
			sourceHashes.set(source, h);
		}
		return h;
	}
	const rawFigures = new WeakMap();
	// A figures run, its values kept as they came and then cleaned
	function figuresData(data) {
		const kept = function (v) { return v && typeof v === "object" ? JSON.parse(stableJSON(v)) : v; };  // strings can't change
		for (const fig of data && Array.isArray(data.figures) ? data.figures : [])
			if (fig && typeof fig === "object" && !rawFigures.has(fig))
				rawFigures.set(fig, figureSource({ title: kept(fig.title), original: kept(fig.original) }));
		return markup.cleanData(data);
	}

	// What became of a copied table: null (not copied), "ok", "renumbered", "changed" (JASP's values), "updated"
	// (only Coralline's APA version, after an app update) or "unsure" (a mark saved before JASP's values were kept,
	// whose copy differs: either could have changed)
	function copyState(item) {
		const copy = state.copied.get(item.key);
		if (!copy || !item.apa || item.left)
			return null;
		if (copy.d ? copy.d !== jaspHash(item) : copy.h !== contentHash(item))
			return copy.d ? "changed" : "unsure";
		if (copy.n !== item.number)
			return "renumbered";
		return copy.h !== contentHash(item) ? "updated" : "ok";
	}
	function isCopied(item) { const c = copyState(item); return c === "ok" || c === "updated"; }
	function isStale(item) { const c = copyState(item); return c === "renumbered" || c === "changed" || c === "unsure"; }
	// Marks saved before JASP's values were kept hold only the copy's fingerprint. While that still matches, JASP's
	// values can't have changed, so they are added now and later app updates aren't taken for changes in JASP.
	function upgradeMark(item) {
		const copy = item.apa && state.copied.get(item.key);
		if (!copy || copy.d || copy.h !== contentHash(item))
			return false;
		state.copied.set(item.key, Object.assign({}, copy, { d: jaspHash(item) }));
		return true;
	}

	function saveCopied() {
		const copied = {};
		state.copied.forEach(function (v, k) { copied[k] = v; });
		saveFileSettings({ copied: copied });
	}

	// The APA title as the table will have it, the suggested title included, without the reminders after it: what the
	// sidebar and card header show. A part still to fill in ("[what was measured]") stays, so the list doesn't call a
	// table by a title it won't have.
	function tidyTitle(apa, fallback) {
		const line = apa && apa.text ? apa.text.split("\n")[1] || "" : "";
		const title = line.replace(/(\s*\[(describe what was measured|say how it differs from (Table|Figure) \d+)\])+\s*$/, "").trim();
		return title || fallback;
	}

	// Returns [{ title, items: [{ key, number, title, apa | error | failed, left, check }] }]. Tables are numbered across
	// the whole file, from the first number set for this file, skipping tables left out of the report.
	function build(file, firstNumber) {
		for (const analysis of file.analyses || [])
			hashRaw(analysis && Array.isArray(analysis.tables) ? analysis.tables : [], tableSource, true);
		markup.cleanData(file);
		const prefs = fileSettings();
		let number = (firstNumber || prefs.start) - 1;
		const seen = {};
		const keys = tableKeys(file);
		const memo = new Map();
		const result = file.analyses.map(function (analysis, a) {
			const tables = analysis.tables || [];
			const entries = tables.map(function (t, i) { return { t: t, i: i }; }).filter(function (e) { return e.t; });
			// The APA tables of an analysis whose tables and data N are as in the last render are the same: they are
			// kept, by the table's place, with a new number put in when it changed (a reload after JASP saved, a table left
			// out or put back, or a new first number build only what changed)
			const same = entries.map(function (e) { return rawTexts.get(e.t) || ""; }).join("\u0000") + "\u0000"
				+ stableJSON(analysis.sampleSize === undefined ? null : analysis.sampleSize) + "\u0000" + stableJSON(analysis.variables === undefined ? null : analysis.variables)
				+ "\u0000" + stableJSON(analysis.roles === undefined ? null : analysis.roles) + "\u0000" + (analysis.name || "")
				+ "\u0000" + stableJSON(analysis.tests === undefined ? null : analysis.tests);
			const before = apaMemo.get(same);
			const built = memo.get(same) || new Map();  // (analyses with the same tables share one)
			memo.set(same, built);
			let models = null, plain = null;
			const model = function (j) {
				if (!models) {
					models = entries.map(function (e) { return usable(e.t) ? new JASPWidgets.table(e.t) : null; });
					plain = models.map(function (m) { return m ? plainTable(m) : null; });
				}
				return models[j];
			};
			const items = entries.map(function (entry, j) {
				const key = keys[a][entry.i];
				const rawTitle = _apaPlain(entry.t.title || "");
				const item = { key: key, number: null, title: rawTitle || "Untitled table", rawTitle: rawTitle };
				if (!usable(entry.t)) {
					// JASP shows these, but there is nothing to turn into an APA table
					const message = entry.t.error && entry.t.error.errorMessage ? _apaPlain(entry.t.error.errorMessage) : "";
					item.jasp = entry.t.status === "error" ? "error" : "empty";   // JASP's own state: shown calmly, not as our error
					item.failed = entry.t.status === "error"
						? "JASP couldn't compute this table" + (message ? ": " + message.replace(/[.\s]+$/, "") + ". There is nothing to copy." : ", so there is nothing to copy.")
						: "This table is empty in JASP, so there is nothing to copy.";
					return item;
				}
				item.check = checkTitles.test(rawTitle);
				item.left = prefs.out.indexOf(key) !== -1 || (item.check && prefs.in.indexOf(key) === -1);
				if (!item.left)
					item.number = ++number;
				// JASP's table as a model and as JASP shows it, made only when asked for (tests/corpus) or built
				Object.defineProperty(item, "model", { enumerable: true, get: function () { return model(j); } });
				Object.defineProperty(item, "plain", { enumerable: true, get: function () { model(j); return plain[j]; } });
				item.source = tableSource(entry.t);
				item.jaspHash = rawHashes.get(entry.t);
				const wanted = item.number || "";
				try {
					// Kept from the last render: the same number, or another one put in (renumbered)
					const kept = before && before.get(j) || [];
					const exact = kept.find(function (k) { return k.number === wanted; });
					item.apa = exact ? exact.apa : kept.length > 0 ? renumbered(kept[0].apa, kept[0].number, wanted) : null;
					if (!item.apa) {
						const m = model(j);
						item.apa = buildAPATable(apaRenderTable(m), {
							title: m.get("title"),
							subtitle: m.get("subtitle"),
							footnotes: m.get("footnotes"),
							otherTables: plain.map(function (table, k) { return table && k !== j ? { table: table, title: models[k].get("title") } : null; })
								.filter(Boolean),
							dataSampleSize: analysis.sampleSize,  // counted from the saved data, used when the tables don't say
							variableNames: analysis.variables,    // lets the first column be headed "Variable" when it lists them
							roles: analysis.roles,                // the variables by role (dependent, fixedFactors, ...), for the title
							analysisName: analysis.name,          // the analysis's kind ("Anova"), for the title
							tests: analysis.tests,                // the tests ticked (a t test's "student", "mannWhitneyU"), for the title
							shownTable: plain[j]                  // the table as JASP shows it, so the change list includes decimals
						}, wanted);
					}
					if (!built.has(j))
						built.set(j, []);
					built.get(j).push({ number: wanted, apa: item.apa });
					item.title = tidyTitle(item.apa, item.title);
				} catch (e) {
					item.error = String(e && e.message || e);
				}
				return item;
			});
			// Analyses with the same name get a number ("ANOVA (2)") so the list can tell them apart
			let title = analysis.title || analysis.name || "Analysis";
			seen[title] = (seen[title] || 0) + 1;
			if (seen[title] > 1)
				title += " (" + seen[title] + ")";
			return { title: title, name: analysis.name, sampleSize: analysis.sampleSize, variables: analysis.variables || [], items: items, plotsOnly: items.length === 0 };
		});
		apaMemo = memo;
		differentTitles(result);
		return result;
	}
	// Two tables in the report with the same title: each gets a reminder to say how it differs from the other (APA 7,
	// 7.11), on a copy, so the kept render (apaMemo) stays as built
	function differentTitles(groups) {
		const first = new Map();
		const twins = [];
		for (const group of groups)
			for (const item of group.items) {
				if (!item.apa || item.left || !item.number)
					continue;
				const title = (item.apa.text.split("\n")[1] || "").trim().toLowerCase();
				if (!first.has(title))
					first.set(title, item);
				else
					twins.push([item, first.get(title)]);
			}
		const marked = new Set();
		for (const [item, other] of twins) {
			item.apa = apaTableTitleDiffers(item.apa, other.number);
			if (!marked.has(other)) {
				other.apa = apaTableTitleDiffers(other.apa, item.number);
				marked.add(other);
			}
		}
		for (const [item, other] of twins) {
			item.title = tidyTitle(item.apa, item.title);
			other.title = tidyTitle(other.apa, other.title);
		}
	}
	// The APA tables of the last render, by analysis and the table's place in it (see build)
	let apaMemo = new Map();
	// An APA table with another number. buildAPATable writes the number in one place each: the bold "Table N" line
	// that starts the HTML and the first line of the text. Anything else (the builder changed) gives null, and the
	// table is built again.
	function renumbered(apa, from, to) {
		const head = function (n) { return "<b>" + _apaEscape(i18n("Table")) + " " + n + "</b></p>"; };
		const line = function (n) { return i18n("Table") + " " + n + "\n"; };
		const at = apa.html.indexOf(head(from));
		if (at === -1 || apa.html.indexOf("<b>") !== at || !apa.text.startsWith(line(from)))
			return null;
		return Object.assign({}, apa, {
			html: apa.html.slice(0, at) + head(to) + apa.html.slice(at + head(from).length),
			text: line(to) + apa.text.slice(line(from).length)
		});
	}

	// ---- Small helpers ----

	function el(tag, attrs, children) {
		const node = document.createElement(tag);
		for (const key in attrs || {}) {
			if (key === "text")
				node.textContent = attrs[key];
			else
				node.setAttribute(key, attrs[key]);
		}
		for (const child of children || [])
			node.appendChild(typeof child === "string" ? document.createTextNode(child) : child);
		return node;
	}

	// Showing and hiding with a short animation. Showing plays the CSS "enter" animation; hiding plays "leaving"
	// and sets hidden when it ends (at once with Reduce effects). Showing again cancels a hide still running.
	function reveal(node) {
		node.leaveRun = (node.leaveRun || 0) + 1;
		node.classList.remove("leaving");
		if (node.hidden) {
			node.hidden = false;
			replay(node, "enter");
		}
	}
	function conceal(node, done) {
		if (node.hidden || node.classList.contains("leaving")) {
			if (done) done();
			return;
		}
		if (state.reduced) {
			node.hidden = true;
			if (done) done();
			return;
		}
		const run = node.leaveRun = (node.leaveRun || 0) + 1;
		node.classList.add("leaving");
		const finish = function () {
			if (node.leaveRun !== run)
				return;
			node.leaveRun++;
			node.classList.remove("leaving");
			node.hidden = true;
			if (done) done();
		};
		node.addEventListener("animationend", function (e) { if (e.target === node) finish(); }, { once: true });
		setTimeout(finish, 240);  // if no animation runs
	}
	function isShown(node) { return !node.hidden && !node.classList.contains("leaving"); }
	// Plays a one-off animation class again, even if it is already set. The class comes back in a batch (before the
	// next frame), so restarting many (cards shown again by the search, Copy all's marks) takes one layout, not one each.
	let replays = null;
	function replay(node, cls) {
		if (state.reduced)
			return;
		node.classList.remove(cls);
		if (!replays) {
			replays = [];
			queueMicrotask(function () {
				const batch = replays;
				replays = null;
				void document.body.offsetWidth;  // the removal takes effect, so the animation starts again
				for (const [n, c] of batch) {
					n.classList.add(c);
					n.addEventListener("animationend", function (e) { if (e.target === n) n.classList.remove(c); }, { once: true });
				}
			});
		}
		replays.push([node, cls]);
	}

	function svgIcon(paths) {
		const ns = "http://www.w3.org/2000/svg";
		const svg = document.createElementNS(ns, "svg");
		svg.setAttribute("viewBox", "0 0 20 20");
		svg.setAttribute("aria-hidden", "true");
		for (const d of paths) {
			const path = document.createElementNS(ns, "path");
			path.setAttribute("d", d);
			svg.appendChild(path);
		}
		return svg;
	}
	const tick = function () { return svgIcon(["M4.5 10.5l3.5 3.5 7.5-8"]); };

	function plural(n, one, many) { return n + " " + (n === 1 ? one : many); }

	let toastTimer = null;
	// Status lines in the console, which the window test (tools/window-smoke.sh) reads to know what happened
	function logStatus(text) {
		console.info("coralline: " + text);
	}

	// A message at the bottom right. Others go after 3.2 s; a problem stays until closed (its button, Esc, or the next
	// message), so it can be read at any pace. Once faded, its text is cleared, so a screen reader doesn't come across
	// an old message on the page.
	function toast(message, bad) {
		logStatus("toast: " + message);
		const node = $id("toast");
		node.textContent = "";
		node.appendChild(el("span", { text: message }));
		if (bad) {
			const close = el("button", { type: "button", class: "toast-close", "aria-label": "Close this message", title: "Close (Esc)" }, [svgIcon(["M6 6l8 8M14 6l-8 8"])]);
			close.addEventListener("click", closeToast);
			node.appendChild(close);
		}
		node.classList.toggle("bad", !!bad);
		node.classList.add("show");
		clearTimeout(toastTimer);
		toastTimer = bad ? null : setTimeout(closeToast, 3200);
	}
	function toastOpen() { return $id("toast").classList.contains("show") && $id("toast").classList.contains("bad"); }
	function closeToast() {
		const node = $id("toast");
		clearTimeout(toastTimer);
		node.classList.remove("show");
		if (node.contains(document.activeElement))
			document.activeElement.blur();
		toastTimer = setTimeout(function () { if (!node.classList.contains("show")) node.textContent = ""; }, 300);
	}

	// A name the app gave an id (a file name that isn't plain text, see PageNames in paths.rs) is shown without it
	function shownPath(path) { return String(path).replace(/\u2060\[[0-9a-f]{16}\]$/, ""); }
	function baseName(path) { return shownPath(path).split(/[\\/]/).pop(); }
	function folderOf(path) { const parts = String(path).split(/[\\/]/); parts.pop(); return parts.join("/"); }

	// ---- Themes ----

	const darkQuery = window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null;
	function applyTheme() {
		const resolved = state.theme === "system" ? (darkQuery && darkQuery.matches ? "dark" : "light") : state.theme;
		root.setAttribute("data-theme", resolved);
		for (const button of document.querySelectorAll("[data-theme-choice]"))
			button.setAttribute("aria-checked", String(button.dataset.themeChoice === state.theme));
		applyIcon();
		rove();
	}
	// The icon follows the theme (light: blue, dark: dark grey, pink: pink, green: green) unless one is chosen in the menu
	function applyIcon() {
		const theme = root.getAttribute("data-theme");
		const variant = state.appIcon !== "theme" ? state.appIcon : theme === "dark" ? "dark" : theme === "pink" ? "pink" : theme === "green" ? "green" : "blue";
		for (const button of document.querySelectorAll("[data-icon-choice]"))
			button.setAttribute("aria-checked", String(button.dataset.iconChoice === state.appIcon));
		rove();
		if (variant === state.shownIcon)
			return;
		state.shownIcon = variant;
		const src = "icons/icon-" + variant + ".svg";
		for (const img of document.querySelectorAll("img[data-app-icon]"))
			img.src = src;
		$id("favicon").href = src;
		if (tauri)
			tauri.core.invoke("set_app_icon", { variant: variant }).catch(function (e) { console.warn("app icon:", e); });
	}

	function setTheme(theme) {
		state.theme = theme;
		settings.write("theme", theme);
		applyTheme();
	}
	if (darkQuery && darkQuery.addEventListener)
		darkQuery.addEventListener("change", function () { if (state.theme === "system") applyTheme(); });

	// ---- Showing a file ----

	// `same`: the file shown is opened again, so the search, filter, place and figures stay
	function show(file, name, same) {
		if (!same)
			resetView();
		state.file = file;
		state.name = name || "";
		upgradeKeys(file);
		touchFileSettings();
		state.copied = new Map(Object.entries(fileSettings().copied));
		$id("startNumber").value = String(fileSettings().start);
		$id("startNumber").disabled = false;
		$id("openButton").classList.remove("primary");  // with a file open, copying is the main action
		$id("closeFile").hidden = false;
		$id("fileRule").hidden = false;
		const groups = render();
		$id("empty").hidden = true;
		$id("layout").hidden = false;
		$id("filePill").hidden = false;
		$id("sideButton").hidden = false;
		$id("searchWrap").hidden = false;
		$id("fileName").textContent = state.name;
		$id("fileName").title = state.path ? shownPath(state.path) : state.name;
		document.title = state.name ? state.name + " – Coralline" : "Coralline";
		if (tauri && tauri.window && tauri.window.getCurrentWindow)
			tauri.window.getCurrentWindow().setTitle(document.title).catch(function () {});
		$id("tables").scrollTop = 0;
		updateMenu();
		return groups;
	}

	// What belongs to the file shown: cleared when another file is opened or the file is closed
	function resetView() {
		resetFigures();
		state.query = "";
		search.value = "";
		state.filter = "all";
		state.current = null;
		state.groups = [];
		state.stamp = null;
		reloadFailures = 0;
	}

	// Draws the sidebar and the cards from state.file. Keeps the reader's place when the file is reloaded.
	function render() {
		const tables = $id("tables");
		const focused = focusedControl();
		const keep = state.current;
		const keepTop = keep && $id(keep) ? $id(keep).getBoundingClientRect().top : null;

		// The open "What changed" panels stay open across reloads
		const openPanels = new Set();
		for (const group of state.groups || [])
			for (const item of group.items)
				if (item.changesPanel && isShown(item.changesPanel))
					openPanels.add(item.key);

		const all = build(state.file);
		const groups = all.filter(function (g) { return !g.plotsOnly; });
		state.groups = groups;
		let upgraded = false;
		for (const group of groups)
			for (const item of group.items)
				upgraded = upgradeMark(item) || upgraded;
		if (upgraded)
			saveCopied();
		markDuplicates(groups);
		shownCurrent = null;
		const side = $id("side");
		side.textContent = "";
		tables.textContent = "";

		for (const group of groups) {
			// The count is the tables in the report; the tooltip gives all of them
			const inReport = group.items.filter(function (i) { return i.apa && !i.left; }).length;
			const list = el("details", { open: "" }, [el("summary", { title: group.title + ": " + plural(group.items.length, "table", "tables") + ", " + inReport + " in your report" }, [
				// (the count alone would be read as part of the name, "ANOVA 2", like a second ANOVA)
				el("span", { class: "g", text: group.title }), el("span", { class: "count", "aria-hidden": "true", text: String(inReport) }), el("span", { class: "sr", text: ", " + inReport + " in your report" })])]);
			side.appendChild(list);
			// One table named like its analysis: the card says it all, so no heading above it
			const sameName = group.items.length === 1 && group.title.toLowerCase().replace(/\W/g, "") === group.items[0].title.toLowerCase().replace(/\W/g, "");
			if (!sameName)
				tables.appendChild(el("h2", { class: "analysis-title", text: group.title }));
			const shortTitles = shortenTitles(group.items);
			for (const item of group.items) {
				const id = "table-" + item.key;
				item.id = id;
				const link = el("a", { href: "#" + id, "data-id": id, title: item.title }, [
					item.number ? el("span", { class: "n", text: String(item.number) }) : el("span", { class: "n", "aria-hidden": "true", text: "–" }),
					el("span", { class: "t", text: shortTitles.get(item) }),
					el("span", { class: "mark" })
				]);
				link.addEventListener("click", function (e) {
					e.preventDefault();
					goTo(id);
					if (isNarrow())
						setDrawer(false);
				});
				item.link = link;
				list.appendChild(link);
				item.card = card(item, id);
				tables.appendChild(item.card);
				if (openPanels.has(item.key))
					toggleChanges(item, true);
				updateMark(item);
			}
		}
		const count = countable().length;
		if (count === 0) {
			state.filter = "all";  // the filter buttons are hidden with the progress, and would only hide tables
			const plotsOnly = all.filter(function (g) { return g.plotsOnly; }).length;
			const leftOut = groups.some(function (g) { return g.items.some(function (i) { return i.apa && i.left; }); });
			const message = el("p", { class: "no-match", text: all.length === 0
				? "This file has no analyses yet. Run them in JASP, save, and open the file again."
				: plotsOnly === all.length ? plotsOnlyText()
					: leftOut ? "All tables are left out of your report. Use Put in report on a table to number it."
					: "None of this file's tables has anything to copy." });
			if (all.length > 0 && plotsOnly === all.length)
				message.id = "plotsOnly";
			tables.appendChild(message);
		}
		renderFigures();
		updateProgress();

		applyFilter();
		watchCurrent();
		if (keep && $id(keep)) {
			setCurrent(keep);
			if (keepTop !== null)
				tables.scrollTop += $id(keep).getBoundingClientRect().top - keepTop;
		}
		else
			setCurrent(groups.length && groups[0].items.length ? groups[0].items[0].id : null);
		if (focused && (!document.activeElement || document.activeElement === document.body))
			restoreFocus(focused);
		return groups;
	}

	// Where figures are made and where they aren't: said when a file has plots that can't become figures here, with
	// the reason the app gave (figures.why: JASP not found, or a JASP too old), which already says where they work
	const figuresWhere = "Coralline redraws plots as APA figures with JASP installed: on Linux from Flathub, on Windows 0.98.8 or later, on a Mac 0.99.0 or later.";
	function whereFigures() {
		return figures.why ? "Plots aren't redrawn as APA figures on this computer: " + figures.why : figuresWhere;
	}
	// A file whose analyses only make plots. Whether figures can be made here is known only after the app was asked
	// (startFigures), so renderFigures writes it again then.
	function plotsOnlyText() {
		const n = (state.file.analyses || []).length;
		return "This file has " + plural(n, "analysis", "analyses") + ", but " + (n === 1 ? "it only makes" : "they only make") + " plots."
			+ (figures.available ? " Its plots are below, as APA figures." : " " + whereFigures());
	}
	// How many plots the file saved (`plots` per analysis, from the app)
	function savedPlots() {
		return (state.file && state.file.analyses || []).reduce(function (n, a) { return n + (Number.isInteger(a && a.plots) && a.plots > 0 ? a.plots : 0); }, 0);
	}

	// ---- Keyboard focus that survives rebuilding the cards ----
	// A control is found again by its card's id and its role (data-ctl), so a reload or renumbering doesn't send the
	// focus back to the top of the page

	function focusedControl() {
		const active = document.activeElement;
		if (!active || active === document.body || !active.closest)
			return null;
		const link = active.closest("#side a[data-id]");
		if (link)
			return { id: link.dataset.id, link: true };
		const card = active.closest("#tables .card");
		if (!card)
			return null;
		return { id: card.id, ctl: active.dataset.ctl || (active.closest(".changes") ? "changes" : null) };
	}
	function restoreFocus(saved) {
		if (saved.link) {
			const link = Array.from(document.querySelectorAll("#side a[data-id]")).find(function (a) { return a.dataset.id === saved.id && !a.hidden; });
			if (link) {
				link.focus({ preventScroll: true });
				return;
			}
		}
		focusCard(saved.id, saved.ctl);
	}
	// Focuses a control of a card (the primary button when that control isn't there). When the card is hidden by the
	// search or filter, the next card shown gets the focus instead (or the one before, or the search).
	function focusCard(id, ctl) {
		const all = [];
		for (const group of state.groups)
			for (const item of group.items)
				all.push(item);
		const items = all.concat(state.figureItems);
		const at = items.findIndex(function (i) { return i.id === id; });
		if (at === -1)
			return;
		let item = items[at];
		if (item.card.hidden) {
			ctl = null;
			item = items.slice(at + 1).find(function (i) { return !i.card.hidden; })
				|| items.slice(0, at).reverse().find(function (i) { return !i.card.hidden; });
		}
		if (!item) {
			const other = document.querySelector("#noMatch button") || ($id("searchWrap").hidden ? null : search);
			if (other)
				other.focus({ preventScroll: true });
			return;
		}
		const card = item.card;
		const target = (ctl && card.querySelector("[data-ctl=\"" + ctl + "\"]")) || card.querySelector("button.primary") || card.querySelector("button");
		if (target)
			target.focus({ preventScroll: true });
		else {
			card.tabIndex = -1;
			card.focus({ preventScroll: true });
		}
	}

	// In the list, titles that share a start ("Post Hoc Comparisons - Charisma", "... - Looks") show only what tells
	// them apart ("… Charisma"); the full title is in the tooltip
	function shortenTitles(items) {
		const out = new Map();
		const prefixOf = function (t) { const m = /^(.+? - )\S/.exec(t); return m ? m[1] : null; };
		const counts = {};
		items.forEach(function (i) { const p = prefixOf(i.title); if (p) counts[p] = (counts[p] || 0) + 1; });
		items.forEach(function (i) {
			const p = prefixOf(i.title);
			out.set(i, p && counts[p] > 1 ? "\u2026 " + i.title.slice(p.length) : i.title);
		});
		return out;
	}

	// Tables that go in the report: converted and not left out
	function countable() {
		const out = [];
		for (const group of state.groups)
			for (const item of group.items)
				if (item.apa && !item.left)
					out.push(item);
		return out;
	}

	// What the ring counts: the tables in the report and the figures shown
	function reportItems() {
		return countable().concat(state.figureItems.filter(function (i) { return i.apa; }));
	}
	// The words for a set of tables and figures: ["table", "tables"], ["figure", "figures"] or both
	function nounOf(items) {
		const figs = items.filter(function (i) { return i.fig; }).length;
		return figs === 0 ? ["table", "tables"] : figs === items.length ? ["figure", "figures"] : ["table or figure", "tables and figures"];
	}
	// "Tables 1, 2 and Figure 1"
	function numbersOf(items) {
		const part = function (list, one, many) { return list.length === 0 ? "" : (list.length === 1 ? one : many) + " " + list.map(function (i) { return i.number; }).join(", "); };
		return [part(items.filter(function (i) { return !i.fig; }), "Table", "Tables"), part(items.filter(function (i) { return i.fig; }), "Figure", "Figures")].filter(Boolean).join(" and ");
	}

	// To-dos still open, the title's included: a title to check or finish is work like any other
	function extraTodos(item) { return item.apa ? item.apa.todo : []; }

	// The ring counts copies (the yellow parts can only be finished in the document, so "copied" is what the app can
	// know). It turns amber while copied tables still have yellow parts, and the line under it says what's left.
	function updateProgress() {
		const items = reportItems();
		const copied = items.filter(isCopied);
		const stale = items.filter(isStale);
		$id("progress").hidden = items.length === 0;
		$id("readyCount").textContent = copied.length + " of " + items.length;
		$id("readyLabel").textContent = (items.length === 1 ? nounOf(items)[0] : nounOf(items)[1]) + " copied";
		const yellow = copied.reduce(function (n, i) { return n + i.apa.todo.length; }, 0);
		const hint = $id("readyHint");
		if (stale.length > 0) {
			const them = stale.length === 1 ? "it" : "them";
			const changed = stale.some(function (i) { return copyState(i) !== "renumbered"; });
			const noun = nounOf(stale);
			hint.textContent = plural(stale.length, "copied " + noun[0] + " has", "copied " + noun[1] + " have") + (changed ? " changed" : " a new number") + " since you copied " + them + ": copy " + them + " again (" + numbersOf(stale) + ").";
		}
		else if (copied.length === 0)
			hint.textContent = items.some(function (i) { return i.apa.todo.length > 0; }) ? "After pasting, replace the highlighted parts (yellow in Word) in your document." : "";
		else if (yellow > 0) {
			hint.textContent = "Still to do in your document: " + highlightedParts(yellow) + " (" + numbersOf(copied.filter(function (i) { return i.apa.todo.length > 0; })) + ").";
		}
		else
			hint.textContent = "";
		const wasHidden = hint.hidden;
		hint.hidden = hint.textContent === "";
		if (!hint.hidden && (wasHidden || hint.dataset.said !== hint.textContent))
			replay(hint, "enter");
		hint.dataset.said = hint.textContent;
		hint.classList.toggle("warn", stale.length > 0);
		$id("progress").classList.toggle("unfinished", yellow > 0 || stale.length > 0);
		const circumference = 113.1;
		$id("ringDone").style.strokeDashoffset = String(items.length === 0 ? circumference : circumference * (1 - copied.length / items.length));
		updateBarProgress(copied.length, items.length);
	}

	// The same count in the title bar, for when the table list is hidden or folded into a drawer
	function updateBarProgress(copied, total) {
		$id("barCount").textContent = copied + " of " + total;
		$id("barRingDone").style.strokeDashoffset = String(total === 0 ? 113.1 : 113.1 * (1 - copied / total));
		$id("barProgress").classList.toggle("unfinished", $id("progress").classList.contains("unfinished"));
		showBarProgress();
	}
	function showBarProgress() {
		$id("barProgress").hidden = !state.file || reportItems().length === 0 || (state.sidebar && !isNarrow());
	}

	// The mark after a table's name. Copied: a tick (with a small yellow dot while it has yellow parts left).
	// Not copied: a yellow dot for work after pasting (the title, headings, names, page), green when there is nothing
	// to add. Renumbered or changed since copying: a "copy again" mark.
	function updateMark(item) {
		const mark = item.link.querySelector(".mark");
		mark.textContent = "";
		const todo = item.apa ? item.apa.todo.length : 0;
		const extra = extraTodos(item).length;
		const copy = copyState(item);
		let kind, label;
		if (item.failed) { kind = "jasp"; label = item.failed; }
		else if (item.error) { kind = "error"; label = "Couldn't convert"; }
		else if (item.left) { kind = "left"; label = "Left out of your report"; }
		else if (copy === "renumbered") { const noun = item.fig ? "Figure " : "Table "; kind = "stale"; label = "Now " + noun + item.number + ": copy it again (you copied it as " + noun + state.copied.get(item.key).n + ")"; }
		else if (copy === "changed") { kind = "stale"; label = "JASP's values changed since you copied it: copy it again"; }
		else if (copy === "unsure") { kind = "stale"; label = "Different from your copy (Coralline was updated, or JASP's values changed): copy it again to be sure"; }
		else if (copy === "updated") { kind = "copied" + (extra > 0 ? " more" : ""); label = "Copied. Coralline's APA version changed since then (an app update): copy it again if you want the update"; }
		else if (copy === "ok") { kind = "copied" + (extra > 0 ? " more" : ""); label = todo > 0 ? "Copied. Finish the " + highlightedParts(todo) + " in your document" : "Copied"; }
		else if (todo > 0 && item.apa.todo.every(function (t) { return todoKind(t) === "title"; })) { kind = "todo"; label = item.fig ? "Finish the title after pasting" : "Check or finish the title after pasting"; }
		else if (todo > 0) { kind = "todo"; label = plural(todo, "highlighted part", "highlighted parts") + " to finish after pasting"; }
		else { kind = "ready"; label = "Nothing to add: ready to paste"; }
		mark.className = "mark " + kind;
		mark.title = label;
		if (copy === "ok" || copy === "updated")
			mark.appendChild(tick());
		if (kind === "stale")
			mark.appendChild(svgIcon(["M15 8.5A5.5 5.5 0 1 0 14 13", "M15 4.5v4h-4"]));
		mark.appendChild(el("span", { class: "sr", text: label }));
		item.link.classList.toggle("left", kind === "left" || kind === "error");   // JASP's empty tables keep full ink: not left out by the reader
	}

	function staleCount() { return countable().filter(isStale).length; }

	function highlightedParts(n) { return n === 1 ? "highlighted part" : n + " highlighted parts"; }

	// Leaves a table out of the report (no number, not in Copy all) or puts it back
	function setLeftOut(item, left) {
		const prefs = fileSettings();
		const out = prefs.out.filter(function (k) { return k !== item.key; });
		const back = prefs.in.filter(function (k) { return k !== item.key; });
		if (left && !item.check)
			out.push(item.key);
		if (!left && item.check)
			back.push(item.key);
		saveFileSettings({ out: out, in: back });
		state.current = item.id;
		render();
		const now = itemById(item.id);
		if (now && now.card)
			replay(now.card, "settle");
		// The focus stays on the table: its Put in report button after leaving it out, its copy button after putting it back
		focusCard(item.id, left ? "back" : "copy");
		const stale = staleCount();
		toast((left ? "Left out of your report. The tables after it are renumbered." : "Back in your report as Table " + (now ? now.number : "") + ".")
			+ (stale > 0 ? " " + plural(stale, "copied table has", "copied tables have") + " a new number: copy " + (stale === 1 ? "it" : "them") + " again." : ""));
	}

	// A click outside an open card menu closes it. One listener for all cards: one per card would pile up with every
	// render (a reload when JASP saves), each keeping its old card alive.
	const openCardMenus = new Set();
	document.addEventListener("pointerdown", function (e) {
		for (const menu of Array.from(openCardMenus)) {
			if (!menu.isConnected)
				openCardMenus.delete(menu);
			else
				menu.closeFrom(e.target);
		}
	});

	function card(item, id) {
		const numberText = item.number ? "Table " + item.number : item.failed ? (item.jasp === "error" ? "Not computed in JASP" : "Empty in JASP") : item.error ? "Not converted" : "Not in report";
		const head = el("header", { class: "card-head" }, [
			el("div", { class: "label" }, [el("span", { class: "num", text: numberText }), el("span", { class: "t", text: item.title, title: item.title })])
		]);
		const node = el("article", { class: "card glass" + (item.left ? " left-out" : "") + (item.failed ? " from-jasp" : ""), id: id, "aria-label": numberText + ", " + item.title }, [head]);
		if (item.failed) {
			// Nothing went wrong in Coralline: JASP left the table empty or couldn't compute it. Said calmly, as information.
			node.appendChild(el("ul", { class: "info jasp-info" }, [el("li", { text: item.failed })]));
			return node;
		}
		if (item.error) {
			node.appendChild(el("div", { class: "error", text: "This table couldn't be converted: " + item.error }));
			return node;
		}
		node.addEventListener("pointerdown", function () { setCurrent(id); });
		const safe = "Only changes this list: your JASP file stays the same.";

		if (item.left) {
			const back = el("button", { type: "button", class: "btn", "data-ctl": "back", title: "Give it a table number and include it in Copy all. " + safe, text: "Put in report" });
			back.addEventListener("click", function () { setLeftOut(item, false); });
			head.appendChild(el("div", { class: "actions" }, [back]));
			node.appendChild(el("p", { class: "left-note", text: item.check
				? "This table checks the test's assumptions. Reports usually describe that in a sentence, not a table (for example, “Levene's test was not significant”). Put it in your report only if your marking guide asks for it."
				: "Left out of your report: it has no table number and isn't in Copy all." }));
			return node;
		}

		const changesButton = el("button", { type: "button", class: "btn quiet", "data-ctl": "changes", title: "What was changed to match APA 7 (W)", "aria-expanded": "false", "aria-controls": id + "-changes", text: "What changed" });
		const button = el("button", { type: "button", class: "btn primary", "data-ctl": "copy", "aria-label": "Copy APA table: " + numberText, title: "Copy for Word or Google Docs (C)" }, [el("span", { class: "swap", text: "Copy APA table" })]);
		// The less used actions sit in a small menu on the card
		const moreButton = el("button", { type: "button", class: "icon-btn card-more", "data-ctl": "more", "aria-haspopup": "true", "aria-expanded": "false", "aria-label": "More for " + numberText, title: "More" }, [svgIcon(["M4.5 10h.01", "M10 10h.01", "M15.5 10h.01"])]);
		const textItem = el("button", { type: "button", title: "For spreadsheets and plain text editors, or if pasting the table doesn't work (T)" }, [el("span", { text: "Copy as plain text" }), el("small", { text: "Only if pasting the table doesn't work" })]);
		const leaveItem = el("button", { type: "button", title: safe }, [el("span", { text: "Leave out of report" }), el("small", { text: "No table number, not in Copy all" })]);
		const cardMenu = el("div", { class: "card-menu glass", role: "group", "aria-label": "More for " + numberText }, [textItem, leaveItem]);
		cardMenu.hidden = true;
		const toggleCardMenu = function (open) {
			if (open) {
				reveal(cardMenu);
				openCardMenus.add(cardMenu);
				cardMenu.closeFrom = function (target) {
					if (isShown(cardMenu) && !cardMenu.contains(target) && target.closest(".card-more") !== moreButton)
						toggleCardMenu(false);
				};
			}
			else {
				conceal(cardMenu);
				openCardMenus.delete(cardMenu);
			}
			moreButton.setAttribute("aria-expanded", String(open));
			if (open)
				textItem.focus();
		};
		moreButton.addEventListener("click", function () { toggleCardMenu(!isShown(cardMenu)); });
		cardMenu.addEventListener("keydown", function (e) { if (e.key === "Escape") { e.stopPropagation(); toggleCardMenu(false); moreButton.focus(); } });
		cardMenu.addEventListener("focusout", function (e) { if (!cardMenu.contains(e.relatedTarget) && e.relatedTarget !== moreButton) toggleCardMenu(false); });
		textItem.addEventListener("click", function () { toggleCardMenu(false); copyItem(item, true); });
		leaveItem.addEventListener("click", function () { toggleCardMenu(false); setLeftOut(item, true); });
		head.appendChild(el("div", { class: "actions" }, [changesButton, el("div", { class: "card-more-wrap" }, [moreButton, cardMenu]), button]));

		// Copied, then renumbered or changed by JASP: say so above the table
		item.staleNote = el("p", { class: "stale-note", role: "status" });
		node.appendChild(item.staleNote);

		// To-dos first, so their help is on screen next to the table, not below a tall one
		node.appendChild(todoChips(item));

		const notes = tableNotes(item);
		if (notes.length > 0)
			node.appendChild(el("ul", { class: "info" }, notes.map(function (n) { return el("li", { text: n }); })));
		if (item.duplicateOf) {
			const leave = el("button", { type: "button", class: "link", title: safe, text: "Leave this one out" });
			leave.addEventListener("click", function () { setLeftOut(item, true); });
			node.appendChild(el("p", { class: "dup-note" }, ["Same numbers as Table " + item.duplicateOf.number + " (" + item.duplicateOf.title + "). Most reports use only one of these. ", leave]));
		}

		const paper = el("div", { class: "paper" });
		markup.fill(paper, item.apa.html);
		node.appendChild(el("div", { class: "tray" }, [paper]));

		const changes = el("section", { class: "changes", id: id + "-changes", "aria-label": "What changed in " + numberText });
		changes.hidden = true;
		node.appendChild(changes);
		changesButton.addEventListener("click", function () { toggleChanges(item); });
		item.changesButton = changesButton;
		item.changesPanel = changes;

		button.addEventListener("click", function () { copyItem(item, false); });
		item.button = button;
		updateCardState(item);
		return node;
	}

	function updateCardState(item) {
		if (!item.staleNote)
			return;
		const copy = copyState(item);
		const before = state.copied.get(item.key);
		item.staleNote.textContent = copy === "renumbered" ? "You copied this as Table " + before.n + ". It's now Table " + item.number + ": copy it again."
			: copy === "changed" ? "JASP's values changed since you copied this table: copy it again."
			: copy === "unsure" ? "This table is different from your copy. Coralline was updated since, or JASP's values changed: copy it again to be sure."
			: copy === "updated" ? "JASP's values are the same as when you copied this table, but an update of Coralline changed its APA version. Copy it again if you want the update." : "";
		item.staleNote.className = copy === "updated" ? "left-note" : "stale-note";
		item.staleNote.hidden = item.staleNote.textContent === "";
	}

	// Descriptives tables that repeat each other's numbers (the t test's Group Descriptives and the Descriptives
	// analysis's Descriptive Statistics, for example): the later one gets a note offering to leave it out. Compared row
	// by row, since the two often have different columns (SE in one, minimum and maximum in the other): a row is
	// repeated when one row of the earlier table has at least two of its numbers (one, if either row has only one),
	// and half of them: the same mean and SD, say. The later table is a repeat when 80% of its rows are. Whole numbers
	// (n, 2.00, a minimum of 7.00) are left out, as tables share those by chance.
	function markDuplicates(groups) {
		const rows = function (item) {
			const lines = item.apa.text.split("\n").slice(2).filter(function (l) { return !/^Note\./.test(l); });
			return lines.map(function (line) {
				return new Set((line.match(/-?\d[\d,]*\.\d+|-?\.\d+/g) || []).filter(function (n) { return !/\.0+$/.test(n); }));
			}).filter(function (row) { return row.size > 0; });
		};
		const repeated = function (row, earlier) {
			return earlier.some(function (other) {
				const shared = Array.from(row).filter(function (n) { return other.has(n); }).length;
				return shared >= Math.min(2, row.size, other.size) && shared >= 0.5 * Math.min(row.size, other.size);
			});
		};
		const desc = [];
		for (const group of groups)
			for (const item of group.items)
				if (item.apa && !item.left && /descriptiv/i.test(item.rawTitle))
					desc.push(item);
		for (let b = 1; b < desc.length; b++)
			for (let a = 0; a < b; a++) {
				const x = rows(desc[a]), y = rows(desc[b]);
				const same = y.filter(function (row) { return repeated(row, x); }).length;
				if (y.length > 0 && same >= 0.8 * y.length) {
					desc[b].duplicateOf = desc[a];
					break;
				}
			}
	}


	// The to-do chips of a table or figure card: each opens its help and moves to its highlights in the preview
	function todoChips(item) {
		const figure = !!item.fig;
		const box = document.createDocumentFragment();
		const todo = item.apa.todo;
		if (todo.length > 0) {
			const chips = el("div", { class: "todo" }, [el("span", { class: "lead", text: "Finish after pasting:" })]);
			const hint = el("div", { class: "todo-hint", role: "status" });
			hint.hidden = true;
			for (const thing of todo) {
				const kind = todoKind(thing, figure, item.apa.imageTodo);
				const chip = el("button", { type: "button", title: "How to do this, and where", "aria-expanded": "false", text: thing.charAt(0).toUpperCase() + thing.slice(1) });
				chip.addEventListener("click", function () {
					const open = chip.getAttribute("aria-expanded") !== "true";
					for (const other of chips.querySelectorAll("button"))
						other.setAttribute("aria-expanded", "false");
					chip.setAttribute("aria-expanded", String(open));
					if (open) {
						hint.textContent = "";
						for (const part of todoHelp(kind, thing, item))
							hint.appendChild(part);
						if (isShown(hint))
							replay(hint, "swap-in");  // another chip's help: the text crossfades
						reveal(hint);
						flashHighlight(item, kind);
					}
					else
						conceal(hint);
				});
				chips.appendChild(chip);
			}
			box.appendChild(chips);
			box.appendChild(hint);
			// (Esc) closes the help, giving the focus back to its chip; false when none is open
			item.closeHint = function () {
				const open = chips.querySelector("button[aria-expanded=\"true\"]");
				if (!open || !isShown(hint))
					return false;
				open.setAttribute("aria-expanded", "false");
				conceal(hint);
				if (item.card.contains(document.activeElement))
					open.focus();
				return true;
			};
		}
		else
			box.appendChild(el("div", { class: "todo ready", text: "Nothing to add. Ready to paste." }));
		return box;
	}

	// What each to-do is about, from the builder's wording. A figure's note to-dos are each their own kind (their
	// highlight in the note is the to-do's own text), and its panel to-dos one kind. The to-dos about the picture
	// itself (`pictures`, the builder's imageTodo) are each their own kind too: their highlight is a reminder above it.
	function todoKind(text, figure, pictures) {
		// Each pattern is the start of the builder's own wording, so words inside a to-do (a variable named
		// "subtitle" in "write out or explain these names: subtitle") can't change its kind
		if (figure && pictures && pictures.indexOf(text) !== -1) return "picture:" + text.toLowerCase();
		if (/^(make the title |check the suggested title|write the level in words|spell out )/.test(text)) return "title";
		if (/^put the (table|figure) on a landscape page/.test(text)) return "landscape";
		if (/^make the figure smaller/.test(text)) return "smaller";
		if (figure) return /^describe what Panels? /.test(text) ? "panels" : "note:" + text;
		if (/^write out or explain these names:/.test(text)) return "names";
		if (/^add the missing column headings/.test(text)) return "heading";
		if (/^(add the sample size|give the sample sizes)/.test(text)) return "sample";
		if (/^split the table/.test(text)) return "split";
		if (/^show the correlations as a matrix/.test(text)) return "matrix";
		return "other";
	}


	// Help for a to-do, with an example from the table itself where possible
	function todoHelp(kind, text, item) {
		const parts = [];
		const p = function (html) { const node = el("p"); markup.fill(node, html); parts.push(node); };
		const esc = function (t) { return _apaEscape(String(t)); };
		if (item.fig && kind !== "landscape" && kind !== "smaller") {
			figureHelp(p, kind, text);
			p(/^picture:/.test(kind) ? "Then delete this reminder above the picture after pasting." : "Then remove the yellow: in Word, Home › Text Highlight Colour › No Colour; in Google Docs, the highlighter › None.");
			parts[parts.length - 1].className = "after";
			return parts;
		}
		// Variables in the table's order. Short names the table asks to write out ("drp") become a prompt for the
		// words, so the example is never copied with the code in it.
		const namesTodo = item.apa.todo.find(function (t) { return /names:/.test(t); });
		const unclear = namesTodo ? namesTodo.split(":")[1].split(",").map(function (w) { return w.trim().toLowerCase(); }) : [];
		const vars = tableVariables(item).map(function (v) {
			return unclear.indexOf(v.toLowerCase()) !== -1 ? "[what " + v + " measures]" : apaTitleCase(v);
		});
		// Up to four variables are named; more would make a long title
		const list = vars.length === 0 ? "[what was measured]" : vars.length > 4 ? "the Study Variables"
			: vars.length === 1 ? vars[0] : vars.slice(0, -1).join(", ") + " and " + vars[vars.length - 1];
		if (kind === "title" && /^check the suggested/.test(text))
			p("Coralline wrote this title from the kind of table and the analysis's variables in their roles (what was measured, the groups, the predictors). Check that it says what the table shows, and change it after pasting if it doesn't. Keep it short, in Title Case.");
		else if (kind === "title" && /differ/.test(text)) {
			const other = (/Table (\d+)/.exec(text) || [])[1];
			p((other ? "Table " + other + " has" : "Another table has") + " the same title. Add what sets this one apart, for example the model, group or sample it shows: <i>" + esc(item.title) + " for Women</i>.");
		}
		else if (kind === "title" && /^spell out /.test(text)) {
			const word = text.replace(/^spell out /, "").replace(/ in the title.*$/, "");
			p("<i>" + esc(word) + "</i> is an abbreviation the note can't write out for you. Write it out in the title, or keep it and explain it at the end of the note: <i>" + esc(word) + " = …</i>");
		}
		else if (kind === "title")
			p("Write a short title that says what the table shows, in Title Case. For example: <i>" + esc(/\[/.test(item.title) ? item.title.replace(/\[what was measured\]/g, list) : item.title + " for " + list) + "</i>." + (vars.length > 4 ? " Naming all " + vars.length + " variables would make the title long; the table names them." : "") + " Use words, not JASP's column names. Replace the yellow text with it after pasting.");
		else if (kind === "names") {
			const word = (text.split(":")[1] || "").split(",")[0].trim();
			p("Replace " + (word ? "<i>" + esc(word) + "</i>" : "each short name") + " with what it measures (for example, <i>Reading score</i>), or keep it and explain it in the note: <i>" + esc(word || "drp") + " = …</i>");
		}
		else if (kind === "heading")
			p("Give the column a short heading that says what it holds, for example <i>Group</i>, <i>Condition</i> or <i>Measure</i>.");
		else if (kind === "sample")
			p("Write how many participants the table is based on, for example <i>N</i> = 120. If it differs between rows, give each one.");
		else if (kind === "landscape") {
			const thing = /figure/.test(text) ? "figure" : "table";
			p("Turn the page with this " + thing + " sideways. Word: put a section break before and after the " + thing + ", then Layout › Orientation › Landscape. Google Docs: select the " + thing + ", then File › Page setup › Apply to: Selected content › Landscape.");
		}
		else if (kind === "split")
			p("The table is too wide even for a landscape page at 9 pt. Split it into two tables, for example with some of the columns in each. Give each table its own number and title.");
		else if (kind === "matrix")
			p("JASP listed these correlations pair by pair. APA shows correlations among three or more variables as a matrix, and Coralline turns a list into one only when it holds a single coefficient for every pair; this one doesn't. In JASP, untick Display pairwise table in the analysis's options and save: Coralline then builds the matrix, with each coefficient in its own row if there are several.");
		else if (kind === "smaller")
			p("The figure is wider than a landscape page (9 in). Make it narrower in JASP (drag the plot's corner) and save, or shrink the picture after pasting. Its text shrinks with it, so keep the text at 8 pt or more.");
		// The page-width reminders are lines of their own above the table or figure: they go, not only their yellow
		p(kind === "landscape" || kind === "split" || kind === "smaller" || kind === "matrix"
			? "Then delete this reminder line after pasting."
			: "Then remove the yellow: in Word, Home › Text Highlight Colour › No Colour; in Google Docs, the highlighter › None.");
		parts[parts.length - 1].className = "after";
		return parts;
	}

	// Help for a figure's to-dos (APA 7, 7.24 to 7.28): the title says what the figure shows, the note what each part
	// of it means
	function figureHelp(p, kind, text) {
		if (kind === "title" && /suggested/.test(text))
			p("Coralline wrote this title from what the plot shows: its axes, its legend and JASP's own title. Check that it says what the figure shows, and change it after pasting if it doesn't. Keep it short, in Title Case.");
		else if (kind === "title" && /differ/.test(text)) {
			const other = (/Figure (\d+)/.exec(text) || [])[1];
			p((other ? "Figure " + other + " has" : "Another figure has") + " the same title. Add what sets this one apart, for example the method, group or model it shows: <i>Mean Score by Group for Women</i>.");
		}
		else if (kind === "title")
			p("Write a short title that says what the figure shows, in Title Case: what is plotted, and against what. For example: <i>Mean Reaction Time by Condition</i> or <i>Distribution of Exam Scores</i>. Use words, not JASP's section names. Replace the yellow text with it after pasting.");
		else if (kind === "panels")
			p("Write what each panel shows after its letter in the note, for example <i>Panel A: Women. Panel B: Men.</i>");
		else if (/^note:write out /.test(kind)) {
			const word = kind.replace(/^note:write out /, "");
			p("<i>" + _apaEscape(word) + "</i> comes from JASP's title, and APA asks for every abbreviation in a figure to be written out. Write it out in the note, for example <i>" + _apaEscape(word) + " = …</i>, or use the words in the title instead.");
		}
		else if (/^picture:shorten the panel heading/.test(kind))
			p("A panel heading is wider than its panel even at 8 pt, the smallest text APA allows in a figure, so Coralline can't make it fit. Shorten the name in JASP if it is one you chose (a variable or level name), or make the plot wider in JASP by dragging its corner, and save.");
		else if (/^picture:.*colour alone/.test(kind))
			p("These groups differ only in colour, and some of the colours are too close to tell apart in a greyscale print or for readers with colour-vision deficiency (APA 7, 7.26). Label each group in the figure, or give the groups patterns, before you hand the figure in.");
		else if (/^picture:the exponents of the powers of ten/.test(kind))
			p("The small raised numbers of the powers of ten in the plot (the 44 in 6.22 × 10⁴⁴) print under 8 pt, the smallest text APA allows in a figure. Give these values in your text or in the note instead, for example <i>BF</i><sub>10</sub> = 6.22 × 10<sup>44</sup>.");
		else if (/^picture:no installed font/.test(kind))
			p("Some letters in the plot (in a variable or level name) show as empty boxes, because no font on this computer has them. Install one that does, for example Noto Sans CJK for Chinese, Japanese or Korean, then open the file again in Coralline and copy the figure again. Or rename them in JASP and save.");
		else if (/^picture:/.test(kind))
			p("This is about the picture itself. Change the plot in JASP and save, and Coralline redraws it.");
		else if (kind === "note:say what the dashed or dotted lines show")
			p("Say in the note what the dashed or dotted lines mark, in a full sentence, for example <i>The dotted lines mark the estimate and its 95% confidence limits.</i> Only you know what they mean here, so Coralline doesn't guess.");
		else if (kind === "note:say what the y axis shows")
			p("The y axis has no title. Say in the note what it shows, for example <i>The y axis shows mean reaction time in milliseconds.</i>");
		else if (kind === "note:say what the lines show")
			p("Say in the note what the lines mark, in a full sentence, for example <i>The dashed line shows the chance level.</i> or <i>The line shows the least-squares fit.</i> Only you know what they mean here, so Coralline doesn't guess.");
		else if (kind === "note:say what the shaded band shows" || kind === "note:say what the shaded area shows")
			p("Say in the note what the shaded part shows, in a full sentence, for example <i>The shaded band shows the 95% confidence interval.</i> Only you know what it means here, so Coralline doesn't guess.");
		else
			p("Say in the note what these parts of the figure show, in a full sentence, for example <i>Error bars represent 95% confidence intervals.</i> or <i>The dashed line shows the chance level.</i> Only you know what they mean here, so Coralline doesn't guess.");
	}

	// The analysis's variables that this table shows, in the order it shows them, as the table writes them
	function tableVariables(item) {
		const group = state.groups.find(function (g) { return g.items.indexOf(item) !== -1; });
		const lines = item.apa.text.split("\n").slice(2);
		const noteAt = lines.findIndex(function (l) { return /^Note\./.test(l); });
		const body = lines.slice(0, noteAt === -1 ? lines.length : noteAt).join("\n").toLowerCase();
		const found = [];
		for (const name of group && group.variables || []) {
			const label = apaTidyLabel(String(name), true).text;
			const match = new RegExp("(^|[^\\p{L}\\p{N}])" + label.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?=$|[^\\p{L}\\p{N}])", "u").exec(body);
			const at = match ? match.index : -1;
			if (at !== -1 && !found.some(function (f) { return f.label === label; }))
				found.push({ label: label, at: at });
		}
		return found.sort(function (a, b) { return a.at - b.at; }).map(function (f) { return f.label; });
	}

	// Neutral notes on a table: smaller type, and extras some courses don't use (not advice on what to report)
	function tableNotes(item) {
		const notes = [];
		const size = /<table style="[^"]*font-size: (\d+)pt/.exec(item.apa.html);
		const landscape = item.apa.todo.some(function (t) { return todoKind(t) === "landscape"; });
		const split = item.apa.todo.some(function (t) { return todoKind(t) === "split"; });
		if (split)
			notes.push("Landscape page; type at " + (size ? size[1] : 9) + " pt, the smallest allowed. Still too wide, so split the table.");
		else if (landscape)
			notes.push("Landscape page; type at " + (size ? size[1] : 12) + " pt so the table fits." + (size && +size[1] < 12 ? " APA allows smaller type in tables." : ""));
		else if (size && +size[1] < 12)
			notes.push("Smaller type (" + size[1] + " pt) so the table fits the width of the page. APA allows smaller type in tables.");
		// Extras: name the JASP tick box, and say the other numbers stay the same
		const safe = " Your other numbers don't change, and this table updates by itself when you save in JASP.";
		if (/(^|\t)Student(\t|$)/m.test(item.apa.text) && /(^|\t)Welch(\t|$)/m.test(item.apa.text))
			notes.push("JASP gives two versions of the t test: Student's assumes both groups vary about equally, Welch's doesn't. Most reports give one; check your marking guide. To drop the other, untick it in JASP under Tests (Student or Welch)." + safe);
		if (/VS-MPR/.test(item.apa.text))
			notes.push("VS-MPR is an extra most courses don't use. To drop it and its footnote, untick \u201cVovk-Sellke maximum p-ratio\u201d in JASP (in t tests, under Additional Statistics)." + safe);
		return notes;
	}

	// The change list: every rule that changed something, one line each; a click opens the reason and each change
	function toggleChanges(item, open, fromKeyboard) {
		if (!item || !item.changesPanel)
			return;
		const panel = item.changesPanel;
		const show = open === undefined ? !isShown(panel) : open;
		if (show && panel.childElementCount === 0)
			fillChanges(panel, (item.apa.changes || []).concat(item.fig ? redrawChanges(item) : []), item);
		if (show)
			reveal(panel);
		else {
			if (panel.contains(document.activeElement))
				item.changesButton.focus();  // not left on a panel that is going away
			conceal(panel);
		}
		item.changesButton.setAttribute("aria-expanded", String(show));
		item.changesButton.classList.toggle("on", show);
		if (show && fromKeyboard)
			panel.querySelector(".lead").focus();
	}

	// What the redraw changed in the plot itself (R's list, figures.rs: `changes`), as one entry of a figure's change
	// list: only for a picture that was redrawn
	function redrawChanges(item) {
		const notes = (Array.isArray(item.fig.changes) ? item.fig.changes : []).filter(function (c) { return typeof c === "string" && c.trim() !== ""; })
			.map(function (c) { c = c.trim().replace(/ -> /g, " \u2192 "); return c.charAt(0).toUpperCase() + c.slice(1); });
		if (!item.redrawn || notes.length === 0)
			return [];
		return [{ rule: "The picture", detail: "What the redraw changed in JASP's plot so it follows APA 7 (7.22 to 7.26): lines, colours, text, axes and panels.",
			cells: 0, examples: [], notes: notes }];
	}

	function fillChanges(panel, changes, item) {
		const cells = changes.reduce(function (n, c) { return n + c.cells; }, 0);
		// Changes that leave fewer cells (p values as stars, merged pairs, n rows moved to the note) are named, so the
		// lead doesn't claim the table holds all of JASP's results. Turning a table round moves cells without losing any.
		const fewer = changes.filter(function (c) { return (c.removed || 0) > (c.added || 0); });
		const removed = fewer.reduce(function (n, c) { return n + c.removed - (c.added || 0); }, 0);
		panel.appendChild(el("p", { class: "lead", tabindex: "-1" }, item.fig ? [
			el("strong", { text: "Your results are the same as in JASP." }),
			" " + (item.redrawn ? "The plot was redrawn from your data, and its picture, title and note" : "The title and note around JASP's picture") + " were changed to match APA 7 (" + plural(changes.length, "change", "changes") + "). Open a change to see what it did and why."
		] : removed > 0 ? [
			el("strong", { text: "Nothing was recalculated." }),
			" Rounding, symbols, wording and layout changed to match APA 7, and " + plural(removed, "cell was", "cells were") + " taken out or merged into others (" + fewer.map(function (c) { return c.rule; }).join(", ") + "). Open a change to see what it did and why, with each value as JASP shows it → the APA version."
		] : [
			el("strong", { text: "Your results are the same as in JASP." }),
			" Only rounding, symbols, wording and layout changed to match APA 7 (" + plural(changes.length, "change", "changes") + (cells > 0 ? ", " + plural(cells, "cell", "cells") : "") + "). Open a change to see each value as JASP shows it → the APA version."
		]));
		const fragment = function (html, empty) {
			const span = el("span", { class: "v" + (html === "" ? " none" : "") });
			if (html === "")
				span.textContent = empty;
			else
				markup.fill(span, html);  // table content, inserted like the preview itself
			return span;
		};
		const plainOf = function (html) { const d = document.createElement("div"); markup.fill(d, html); return d.textContent; };
		const list = el("ol", { class: "rules" });
		for (const change of changes) {
			const facts = [];
			if (change.cells > 0)
				facts.push(plural(change.cells, "cell", "cells"));
			if (change.shape)
				facts.push(change.shape.from.rows + " × " + change.shape.from.columns + " → " + change.shape.to.rows + " × " + change.shape.to.columns + " (rows × columns)");
			else if (change.removed > 0)
				facts.push(plural(change.removed, "cell", "cells") + " removed");
			if (change.notes)
				facts.push(plural(change.notes.length, "change", "changes"));
			const toggle = el("button", { type: "button", class: "rule", "aria-expanded": "false" }, [
				el("span", { class: "chev", "aria-hidden": "true" }),
				el("strong", { text: change.rule }),
				facts.length ? el("span", { class: "facts", text: facts.join(", ") }) : null
			].filter(Boolean));
			const body = el("div", { class: "rule-body" }, [el("p", { class: "why", text: change.detail })]);
			if (change.notes)
				body.appendChild(el("ul", { class: "notes" }, change.notes.map(function (n) { return el("li", { text: n }); })));
			body.hidden = true;
			toggle.addEventListener("click", function () {
				const open = !isShown(body);
				if (open)
					reveal(body);
				else
					conceal(body);
				toggle.setAttribute("aria-expanded", String(open));
			});
			if (change.examples.length > 0) {
				const pairs = el("ul", { class: "pairs" });
				change.examples.forEach(function (example, i) {
					const row = el("li", {}, [
						fragment(example.from, "(nothing)"),
						el("span", { class: "arrow", role: "img", "aria-label": "becomes", text: "→" }),
						fragment(example.to, "(removed)")
					]);
					// Only a highlight was added: say why, since the words look the same
					if (example.from !== "" && plainOf(example.from) === plainOf(example.to) && /<mark>/.test(example.to))
						row.appendChild(el("span", { class: "times", text: "highlighted for you to explain" }));
					if (example.times > 1)
						row.appendChild(el("span", { class: "times", text: "×" + example.times }));
					if (i >= 6)
						row.hidden = true;
					pairs.appendChild(row);
				});
				body.appendChild(pairs);
				if (change.examples.length > 6) {
					const extra = change.examples.length - 6;
					const more = el("button", { type: "button", class: "more", "aria-expanded": "false", text: "Show " + extra + " more" });
					more.addEventListener("click", function () {
						const open = more.getAttribute("aria-expanded") !== "true";
						Array.from(pairs.children).forEach(function (row, i) {
							if (i < 6) return;
							if (open) reveal(row);
							else row.hidden = true;  // rows go at once, so the list doesn't jump twice
						});
						more.setAttribute("aria-expanded", String(open));
						more.textContent = open ? "Show less" : "Show " + extra + " more";
						if (!open && more.getBoundingClientRect().top < 0)
							body.scrollIntoView({ block: "nearest", behavior: state.reduced ? "auto" : "smooth" });
					});
					body.appendChild(more);
				}
			}
			list.appendChild(el("li", {}, [toggle, body]));
		}
		panel.appendChild(list);
		const hide = el("button", { type: "button", class: "btn quiet hide-changes", text: "Hide changes" });
		hide.addEventListener("click", function () {
			toggleChanges(item, false);
			item.changesButton.focus();
		});
		panel.appendChild(hide);
	}


	// Which to-do a highlighted spot belongs to, from where it sits in the table
	function spotKind(spot) {
		if (/split this table/.test(spot.textContent)) return "split";
		if (/make this figure smaller/.test(spot.textContent)) return "smaller";
		if (/Too wide/.test(spot.textContent)) return "landscape";
		if (/Listed pair by pair/.test(spot.textContent)) return "matrix";
		if (spot.closest("table"))
			return /Add heading/i.test(spot.textContent) ? "heading" : "names";
		const para = spot.closest("p");
		const paras = para ? Array.from(para.parentNode.children).filter(function (n) { return n.tagName === "P"; }) : [];
		const inNote = para && paras[paras.length - 1] === para && paras.indexOf(para) > 1;
		if (inNote && spot.closest(".figure-card")) {
			const text = spot.textContent.replace(/^\[|\]$/g, "").trim();
			return /^describe what (this panel|Panels? )/.test(text) ? "panels" : "note:" + text;
		}
		// a reminder between a figure's title and its picture (not the page-width ones above): a picture to-do
		if (para && paras.indexOf(para) > 1 && !inNote && spot.closest(".figure-card"))
			return "picture:" + spot.textContent.replace(/^\[|\]$/g, "").trim().toLowerCase();
		return inNote ? "sample" : "title";
	}

	// Moves to the next highlighted spot of one kind (or any kind) in a table
	function flashHighlight(item, kind) {
		// Highlights hidden: shown again so the spot can be seen, for this session only (the saved choice stays)
		if (!state.highlights) {
			setHighlights(true, false);
			toast("Highlights shown again in the preview, to point at this part. H hides them.");
		}
		const spots = Array.from(item.card.querySelectorAll(".paper [style*=\"#ffff00\"]"))
			.filter(function (s) { return !kind || spotKind(s) === kind; });
		if (spots.length === 0)
			return;
		item.spot = item.spotKind === kind ? ((item.spot === undefined ? -1 : item.spot) + 1) % spots.length : 0;
		item.spotKind = kind;
		const spot = spots[item.spot];
		// Scroll only if the spot is out of sight, and keep the help box above it in view
		const box = $id("tables");
		const view = box.getBoundingClientRect(), at = spot.getBoundingClientRect();
		if (at.top < view.top + 40 || at.bottom > view.bottom - 40)
			scrollTablesTo(box.scrollTop + at.top - view.top - box.clientHeight / 3);
		const tray = spot.closest(".tray");
		if (tray && tray.scrollWidth > tray.clientWidth)
			tray.scrollLeft += spot.getBoundingClientRect().left - tray.getBoundingClientRect().left - tray.clientWidth / 2;
		spot.classList.remove("flash");
		void spot.offsetWidth;
		spot.classList.add("flash");
	}

	// Esc on a card: closes what the focus is in (What changed or a to-do's help), else the current card's help, then
	// its What changed. True when something closed.
	function closeCardPanel() {
		const active = document.activeElement;
		const card = active && active.closest ? active.closest("#tables .card") : null;
		const item = card ? itemById(card.id) : currentItem();
		if (!item)
			return false;
		const changesOpen = item.changesPanel && isShown(item.changesPanel);
		const inChanges = changesOpen && item.changesPanel.contains(active);
		if (!inChanges && item.closeHint && item.closeHint())
			return true;
		if (changesOpen) {
			toggleChanges(item, false);
			if (card)
				item.changesButton.focus();
			return true;
		}
		return false;
	}

	// ---- Search and filter ----

	const filterNames = { all: "All", todo: "To copy", done: "Copied" };

	function applyFilter() {
		const focused = focusedControl();
		const query = state.query.trim().toLowerCase();
		const numberQuery = /^(table\s*)?(\d+)$/.exec(query);  // "table 1" or "1" means Table 1, not 10 and 11
		let shown = 0;
		for (const group of state.groups) {
			let groupShown = 0;
			for (const item of group.items) {
				const copied = isCopied(item);
				const inFilter = state.filter === "all" || (item.apa && !item.left && (state.filter === "done") === copied);
				// By number, by title, or (three letters or more) by a variable or label in the table ("adverts", "Welch")
				const inQuery = !query || (numberQuery ? item.number === +numberQuery[2]
					: (item.title + " " + item.rawTitle + " " + group.title).toLowerCase().indexOf(query) !== -1
					|| (query.length >= 3 && item.apa && searchText(item, group).indexOf(query) !== -1));
				const matches = inFilter && inQuery;
				if (matches && item.card.hidden) {
					replay(item.card, "enter");
					replay(item.link, "enter");
				}
				item.card.hidden = !matches;
				item.link.hidden = !matches;
				if (matches)
					groupShown++;
			}
			shown += groupShown;
			const details = group.items[0].link.parentNode;
			details.hidden = groupShown === 0;
			const heading = group.items[0].card.previousElementSibling;
			if (heading && heading.classList.contains("analysis-title"))
				heading.hidden = groupShown === 0;
		}
		shown += filterFigures(query);
		let none = $id("noMatch");
		let sideNone = $id("sideNone");
		if (shown === 0 && state.groups.length > 0) {
			if (!none) {
				none = el("div", { class: "no-match", id: "noMatch" });
				$id("tables").appendChild(none);
			}
			none.textContent = "";
			const where = state.filter !== "all" ? " in " + filterNames[state.filter] : "";
			const all = reportItems(), noun = nounOf(all.length > 0 ? all : visibleItems(true));
			none.appendChild(el("p", { text: query ? "No " + noun[0] + " matches \u201c" + state.query.trim() + "\u201d" + where + "."
				: state.filter === "todo" ? (all.length > 0 && all.every(isCopied) ? "Every " + noun[0].replace(" or ", " and ") + " is copied." : "No table here is in your report.")
				: "No " + noun[0] + " copied yet. Copy one with its Copy APA " + (noun[0] === "figure" ? "figure" : "table") + " button." }));
			const buttons = [];
			if (query) {
				const clear = el("button", { type: "button", class: "btn", text: "Clear search" });
				clear.addEventListener("click", clearSearch);
				buttons.push(clear);
			}
			if (state.filter !== "all") {
				const showAll = el("button", { type: "button", class: "btn", text: "Show all" });
				showAll.addEventListener("click", function () { state.filter = "all"; applyFilter(); });
				buttons.push(showAll);
			}
			if (buttons.length)
				none.appendChild(el("div", { class: "no-match-actions" }, buttons));
			if (!sideNone) {
				sideNone = el("p", { class: "none", id: "sideNone" });
				$id("side").appendChild(sideNone);
			}
			sideNone.textContent = query ? "Nothing matches." : "Nothing here.";
		}
		else {
			if (none) none.remove();
			if (sideNone) sideNone.remove();
		}
		for (const button of document.querySelectorAll("[data-filter]"))
			button.setAttribute("aria-checked", String(button.dataset.filter === state.filter));
		$id("searchClear").hidden = !state.query;
		rove();
		updateMenu();
		// A card that leaves the view (copied in the To copy view, say) hands the focus on to the next one shown
		if (focused && !focused.link && $id(focused.id) && $id(focused.id).hidden)
			focusCard(focused.id, null);
	}

	// The same search and filter for the figures below the tables ("figure 2" or "2" finds Figure 2). Returns how many
	// are shown.
	function filterFigures(query) {
		const numberQuery = /^(figure\s*)?(\d+)$/.exec(query);
		let shown = 0;
		for (const item of state.figureItems) {
			const inFilter = state.filter === "all" || (item.apa && (state.filter === "done") === isCopied(item));
			const inQuery = !query || (numberQuery ? item.number === +numberQuery[2]
				: (item.title + " " + (item.fig.title || "")).toLowerCase().indexOf(query) !== -1
				|| (query.length >= 3 && item.apa && item.apa.text.split("\n").slice(2).join(" ").toLowerCase().indexOf(query) !== -1));
			const matches = inFilter && inQuery;
			if (matches && item.card.hidden) {
				replay(item.card, "enter");
				replay(item.link, "enter");
			}
			item.card.hidden = !matches;
			item.link.hidden = !matches;
			if (matches)
				shown++;
		}
		// The figures' heading and list go when none of them is shown
		const list = $id("figureList"), heading = $id("figures") && $id("figures").querySelector(".analysis-title");
		const none = state.figureItems.length > 0 && shown === 0;
		if (list)
			list.hidden = none;
		if (heading)
			heading.hidden = none;
		return shown;
	}

	// The words in a table (labels and headings, not numbers) and its analysis's variables, for search
	function searchText(item, group) {
		if (item.searchText === undefined)
			item.searchText = (item.apa.text.split("\n").slice(2).join(" ").replace(/[-−]?\d[\d.,]*/g, " ") + " " + (group.variables || []).join(" ")).toLowerCase();
		return item.searchText;
	}

	function clearSearch() {
		search.value = "";
		state.query = "";
		applyFilter();
	}

	// The tables shown (for Copy all), and with figures the figures after them (for J and K)
	function visibleItems(figuresToo) {
		const out = [];
		for (const group of state.groups)
			for (const item of group.items)
				if (!item.card.hidden)
					out.push(item);
		if (figuresToo)
			for (const item of state.figureItems)
				if (!item.card.hidden)
					out.push(item);
		return out;
	}

	// ---- The current table (keyboard target), followed while scrolling ----

	let observer = null;
	function watchCurrent() {
		if (observer)
			observer.disconnect();
		if (!window.IntersectionObserver)
			return;
		let suppressUntil = 0;
		observer = new IntersectionObserver(function (entries) {
			if (Date.now() < suppressUntil)
				return;
			const top = entries.filter(function (e) { return e.isIntersecting; })
				.sort(function (a, b) { return a.boundingClientRect.top - b.boundingClientRect.top; })[0];
			if (top)
				setCurrent(top.target.id, true);
		}, { root: $id("tables"), rootMargin: "0px 0px -70% 0px", threshold: 0 });
		for (const group of state.groups)
			for (const item of group.items)
				observer.observe(item.card);
		for (const item of state.figureItems)
			observer.observe(item.card);
		watchCurrent.pause = function () { suppressUntil = Date.now() + 800; };
	}

	function itemById(id) {
		for (const group of state.groups)
			for (const item of group.items)
				if (item.id === id)
					return item;
		for (const item of state.figureItems)
			if (item.id === id)
				return item;
		return null;
	}

	// Only the old and the new table change, so following the scroll costs almost nothing
	let shownCurrent = null;
	function setCurrent(id, fromScroll) {
		state.current = id;
		const item = itemById(id);
		if (shownCurrent === item)
			return;
		if (shownCurrent) {
			shownCurrent.card.classList.remove("current");
			shownCurrent.link.classList.remove("current");
		}
		shownCurrent = item;
		if (item) {
			item.card.classList.add("current");
			item.link.classList.add("current");
			if (fromScroll)
				keepLinkInView(item.link);
		}
	}

	// Scrolls the sidebar (not the page) just enough to show a link
	function keepLinkInView(link) {
		const list = $id("side");
		const top = link.offsetTop - list.offsetTop, bottom = top + link.offsetHeight;
		if (top < list.scrollTop + 8)
			list.scrollTop = top - 8;
		else if (bottom > list.scrollTop + list.clientHeight - 24)
			list.scrollTop = bottom - list.clientHeight + 24;
	}

	// Eased scrolling, one step per frame. The engine's own smooth scrolling is jumpy in WebKitGTK.
	let scrollAnimation = 0;
	function scrollTablesTo(target) {
		const box = $id("tables");
		target = Math.max(0, Math.min(target, box.scrollHeight - box.clientHeight));
		cancelAnimationFrame(scrollAnimation);
		const from = box.scrollTop, distance = target - from;
		if (state.reduced || Math.abs(distance) < 2) {
			box.scrollTop = target;
			return;
		}
		const duration = Math.min(560, 260 + Math.abs(distance) * 0.12);
		const start = performance.now();
		const ease = function (x) { return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };
		const frame = function (now) {
			const p = Math.min(1, (now - start) / duration);
			box.scrollTop = from + distance * ease(p);
			if (p < 1)
				scrollAnimation = requestAnimationFrame(frame);
		};
		scrollAnimation = requestAnimationFrame(frame);
	}

	function goTo(id) {
		const node = $id(id);
		if (!node)
			return;
		if (watchCurrent.pause)
			watchCurrent.pause();
		setCurrent(id);
		const box = $id("tables");
		scrollTablesTo(box.scrollTop + node.getBoundingClientRect().top - box.getBoundingClientRect().top - 4);
	}

	function step(delta) {
		const items = visibleItems(true);
		if (items.length === 0)
			return;
		const at = items.findIndex(function (i) { return i.id === state.current; });
		const next = items[Math.max(0, Math.min(items.length - 1, at + delta))];
		goTo(next.id);
		keepLinkInView(next.link);
	}

	function currentItem() {
		const item = itemById(state.current);
		if (item && !item.card.hidden)
			return item;
		return visibleItems(true)[0] || null;
	}

	// ---- Figures: the file's plots as APA figures ----
	// The app reruns the analyses in JASP's own R (src-tauri/src/figures.rs) and gets back each plot redrawn in
	// APA style, or JASP's own picture when the rerun can't be trusted. Figures are numbered apart from tables.

	const figures = { token: 0, key: null, status: "idle", data: null, error: null, available: null, why: "", asked: null };

	function resetFigures() {
		figures.token++;
		figures.key = null;
		figures.status = "idle";
		figures.data = null;
		figures.error = null;
		state.figureItems = [];
	}

	// Starts a run for the open file, once per saved version of it (a reload after JASP saves starts a new one)
	function startFigures() {
		if (!tauri || !state.path)
			return;
		const key = state.path + "|" + state.stamp;
		if (figures.key === key && figures.status !== "error")
			return;
		const go = function () {
			const token = ++figures.token;
			const path = state.path;
			figures.key = key;
			figures.status = "running";
			figures.error = null;
			renderFigures();
			tauri.core.invoke("make_figures", { path: path }).then(function (data) {
				if (token !== figures.token)
					return;  // another file, or a newer save, took over
				figures.status = "done";
				figures.data = figuresData(data);  // titles and notes from the file and from R
				renderFigures();
			}, function (e) {
				if (token !== figures.token)
					return;
				figures.status = "error";
				figures.error = String(e && e.message || e);
				renderFigures();
			});
		};
		// asked again for each file or saved version while figures can't be made, so a JASP installed (or, on a Mac,
		// opened once) since counts
		if (figures.available !== true) {
			if (figures.asked === key)
				return;
			figures.asked = key;
			tauri.core.invoke("figures_available").then(function (ok) { figures.available = ok === true; if (figures.available) go(); else renderFigures(); },
				function (why) { figures.available = false; figures.why = typeof why === "string" ? why : ""; renderFigures(); });
		}
		else
			go();
	}

	// What the figure builder needs for one plot, from the run and the opened file
	function figureInfo(fig, data) {
		const analysis = (state.file.analyses || [])[fig.analysis - 1] || {};
		const redrawn = fig.trusted && fig.src;
		return {
			title: fig.title || "",
			containerTitles: fig.containerTitles || [],
			image: redrawn
				? { src: fig.src, widthIn: fig.widthIn, heightIn: fig.heightIn, landscape: fig.landscape === true }
				: { src: fig.original, widthIn: fig.originalWidthIn || fig.widthIn, heightIn: fig.originalHeightIn || fig.heightIn },
			options: (data.options || [])[fig.analysis - 1] || {},
			analysisName: analysis.name || "",
			plotName: fig.name || "",
			facts: redrawn ? fig.facts : null,  // facts describe our redraw, not JASP's picture
			variables: analysis.variables || [],
			dataSampleSize: figureSampleSize(fig, analysis)
		};
	}

	// The N for a figure's note: a plot of one group of a split analysis (Descriptives' correlation and Likert plots,
	// titled and named by their group: "away", matrixPlot_away) gets its group's N, not the whole data set's
	// So does a plot of one level of the factor ANOVA draws its descriptives plots one per level of ("Gender: Female")
	// Discover Distributions' plots of the chosen distribution itself (density, cumulative probability, quantile
	// function: plotPDF_..., plotCDF_..., plotQF_...) show a formula, not the data, so they get no N
	function figureSampleSize(fig, analysis) {
		const name = String(fig.name || ""), title = String(fig.title || "").trim();
		if (/^LD/.test(analysis.name || "") && /^plot(PDF|PMF|CDF|QF)_/.test(name))
			return undefined;
		const separate = analysis.separatePlotSampleSizes;
		if (separate && separate.sizes && name.endsWith("_" + title)) {
			const prefix = separate.variable + ": ";
			const level = title.startsWith(prefix) ? title.slice(prefix.length) : null;
			if (level !== null && Object.prototype.hasOwnProperty.call(separate.sizes, level))
				return { n: separate.sizes[level] };
		}
		const groups = analysis.splitSampleSizes;
		if (!groups)
			return analysis.sampleSize;
		const level = Object.keys(groups).find(function (g) { return title === g && (name === g || name.endsWith("_" + g)); });
		return level !== undefined ? { n: groups[level] } : analysis.sampleSize;
	}

	// buildAPAFigure for a figure, kept until what it is built from changes: the figure (its run), its number, what
	// the opened file says about its analysis, and the other figures' titles (`more`). Renders of the tables (a
	// reload, a table left out) draw the figures again, and each figure is built twice (see figureItems).
	const figuresBuilt = new WeakMap();
	function figureBuilt(fig, data, number, more) {
		const info = figureInfo(fig, data);
		const asked = stableJSON([number, info.analysisName, info.variables, info.dataSampleSize === undefined ? null : info.dataSampleSize, more]);
		const kept = figuresBuilt.get(fig) || {};
		const pass = more ? "final" : "alone";
		const got = kept[pass];
		if (got && got.data === data && got.asked === asked) {
			if (got.error)
				throw got.error;
			return got.apa;
		}
		const now = { data: data, asked: asked };
		try { now.apa = buildAPAFigure(more ? Object.assign(info, more) : info, number); }
		catch (e) { now.error = e; }
		kept[pass] = now;
		figuresBuilt.set(fig, kept);
		if (now.error)
			throw now.error;
		return now.apa;
	}

	function figureItems() {
		const data = figures.data;
		if (!data || !state.file)
			return [];
		let number = 0;
		const used = {};
		const earlier = [];  // titles so far, so a figure titled like an earlier one gets a to-do
		const shown = (Array.isArray(data.figures) ? data.figures : []).filter(function (fig) { return fig && (fig.src || fig.original); });
		// Each figure's title built on its own first: figures that would share one are told apart by their headings,
		// each of them (sameTitle), not only the later one
		const norm = function (t) { return String(t || "").trim().replace(/[\s.,;:!?]+$/, "").toLowerCase(); };
		const alone = shown.map(function (fig, k) {
			try { return { number: k + 1, title: figureBuilt(fig, data, k + 1, null).title || "", containers: fig.containerTitles || [] }; }
			catch (e) { return { number: k + 1, title: "", containers: [] }; }
		});
		const items = shown.map(function (fig, k) {
			const sameTitle = alone.filter(function (o, j) { return j !== k && norm(o.title) !== "" && norm(o.title) === norm(alone[k].title); });
			// Keyed like tables, by the analysis's id and the plot's name, so a copy mark stays on its figure
			const analysis = (state.file.analyses || [])[fig.analysis - 1];
			const key = uniqueKey(used, "f" + (analysis ? analysis.id ?? fig.analysis : fig.analysis) + "-" + (fig.name || k));
			const item = { key: key, fig: fig, number: ++number, redrawn: !!(fig.trusted && fig.src), source: rawFigures.get(fig) || figureSource(fig) };
			try {
				item.apa = figureBuilt(fig, data, item.number, { earlierTitles: earlier.slice(), sameTitle: sameTitle });
				earlier.push({ number: item.number, title: item.apa.title || "", containers: fig.containerTitles || [] });
				// the title for the list and card head, without the to-do placeholders the figure itself carries
				item.title = _apaPlain(item.apa.title || "") || "Untitled figure";
			} catch (e) {
				item.error = String(e && e.message || e);
				item.title = fig.title || "Untitled figure";
			}
			return item;
		});
		// the earlier figure of a pair with one title asks to say how it differs too, not only the later one
		for (const item of items) {
			for (const t of item.apa ? item.apa.todo : []) {
				const other = /^make the title differ from Figure (\d+)'s$/.exec(t);
				const first = other && items.find(function (i) { return i.number === +other[1] && i.apa; });
				if (first)
					first.apa = apaTableTitleDiffers(first.apa, item.number, "Figure");
			}
		}
		return items;
	}

	// A reason short enough for a card: R's errors can run to pages (a deparsed call, a long model formula). Its first
	// line, cut at a sentence's length and ended with an ellipsis; the whole text stays in the card's tooltip and the
	// command line's output.
	function shortReason(text) {
		const first = String(text || "").split("\n").map(function (l) { return l.trim(); }).filter(Boolean)[0] || "";
		const line = first.replace(/\s+/g, " ");
		return line.length > 160 ? line.slice(0, 159).replace(/\s+\S*$/, "").replace(/[\s.,;:]+$/, "") + "\u2026" : line;
	}

	function figureCard(item) {
		const numberText = "Figure " + item.number;
		const id = "figure-" + item.key;
		const head = el("header", { class: "card-head" }, [
			el("div", { class: "label" }, [el("span", { class: "num", text: numberText }), el("span", { class: "t", text: item.title, title: item.title })])
		]);
		const node = el("article", { class: "card glass figure-card", id: id, "aria-label": numberText + ", " + item.title }, [head]);
		item.id = id;
		node.addEventListener("pointerdown", function () { setCurrent(id); });
		if (item.error) {
			node.appendChild(el("div", { class: "error", text: "This figure couldn't be built: " + shortReason(item.error), title: item.error }));
			return node;
		}
		const button = el("button", { type: "button", class: "btn primary", "data-ctl": "copy", "aria-label": "Copy APA figure: " + numberText, title: "Copy for Word or Google Docs (C)" }, [el("span", { class: "swap", text: "Copy APA figure" })]);
		const changesButton = el("button", { type: "button", class: "btn quiet", "data-ctl": "changes", title: "What was changed to match APA 7 (W)", "aria-expanded": "false", "aria-controls": id + "-changes", text: "What changed" });
		// If pasting the whole figure loses the picture, the picture can go on its own
		const picture = el("button", { type: "button", class: "btn quiet", "aria-label": "Copy picture only: " + numberText, title: "Only the picture, if pasting the figure leaves it out", text: "Copy picture only" });
		picture.hidden = !tauri;
		picture.addEventListener("click", function () {
			const src = item.redrawn ? item.fig.src : item.fig.original;
			tauri.core.invoke("copy_picture", { src: src }).then(function () {
				toast("The picture of " + numberText + " is copied. Paste it under the figure's number and title.");
			}, function (e) {
				toast("Couldn't copy the picture: " + (e && e.message || e), true);
			});
		});
		head.appendChild(el("div", { class: "actions" }, [changesButton, picture, button]));
		const why = String(item.fig.why || item.fig.error || "");
		// the reason in the sentence: without its own full stop (a cut reason ends with an ellipsis instead)
		const reason = why ? shortReason(why).replace(/([^.])\.$/, "$1") : "";
		const source = el("p", { class: "figure-source" + (item.redrawn ? " redrawn" : ""), text: item.redrawn
			? "Redrawn in APA style from your data, and checked against JASP's results."
			: "JASP's own picture" + (reason ? ", because " + reason : "") + (/\u2026$/.test(reason) ? " " : ". ") + "The title and note around it are APA style." });
		if (!item.redrawn && shortReason(why) !== why)
			source.title = why;
		node.appendChild(source);
		const todo = item.apa.todo;
		node.appendChild(todoChips(item));
		const paper = el("div", { class: "paper" });
		markup.fill(paper, item.apa.html);
		node.appendChild(el("div", { class: "tray" }, [paper]));
		const changes = el("section", { class: "changes", id: id + "-changes", "aria-label": "What changed in " + numberText });
		changes.hidden = true;
		node.appendChild(changes);
		changesButton.addEventListener("click", function () { toggleChanges(item); });
		item.changesButton = changesButton;
		item.changesPanel = changes;
		// C copies the figure, T its text only (title, note and to-dos, without the picture)
		item.copyFigure = function (asText) {
			setCurrent(id);
			copyRaw(asText ? null : clipboardOf([item.apa]), item.apa.text).then(function () {
				markCopied(item);
				if (!asText) {
					swapLabel(button, [tick(), "Copied"], function () { button.classList.remove("primary"); button.classList.add("done"); });
					clearTimeout(button.back);
					button.back = setTimeout(function () {
						swapLabel(button, ["Copy APA figure"], function () { button.classList.add("primary"); button.classList.remove("done"); });
					}, 2200);
				}
				toast(numberText + " copied" + (asText ? " as plain text, without the picture" : "") + ". " + (todo.length > 0 ? "Paste it, then finish the " + highlightedParts(todo.length) + "." : "Paste it into your document."));
			}, function (e) {
				toast("Couldn't copy: " + (e && e.message || e), true);
			});
		};
		button.addEventListener("click", function () { item.copyFigure(false); });
		return node;
	}

	// The figures section below the tables, and its list in the sidebar. Drawn again when a run starts or ends,
	// and after every render of the tables (which clears the page).
	function renderFigures() {
		logStatus("figures " + figures.status);
		const tables = $id("tables"), side = $id("side");
		const old = $id("figures"), oldList = $id("figureList");
		if (old) old.remove();
		if (oldList) oldList.remove();
		state.figureItems = [];
		if ($id("plotsOnly"))
			$id("plotsOnly").textContent = plotsOnlyText();
		if (state.file && figures.status === "idle" && figures.available === false && !$id("plotsOnly") && savedPlots() > 0) {
			// figures can't be made on this computer: the plots aren't lost without a word
			const n = savedPlots();
			tables.appendChild(el("section", { id: "figures", class: "figures", "aria-label": "Figures" }, [el("h2", { class: "analysis-title", text: "Figures" }),
				el("p", { class: "figure-status", text: "This file has " + plural(n, "plot", "plots") + ". " + whereFigures() }) ]));
		}
		if (!state.file || figures.status === "idle") {
			if (state.file)
				updateProgress();  // figures gone from the ring's count
			return;
		}
		const section = el("section", { id: "figures", class: "figures", "aria-label": "Figures" }, [el("h2", { class: "analysis-title", text: "Figures" })]);
		if (figures.status === "running")
			section.appendChild(el("p", { class: "figure-status", role: "status", text: "Redrawing this file's plots in APA style with JASP. This takes a minute or so; the tables above are ready now." }));
		else if (figures.status === "error")
			section.appendChild(el("p", { class: "figure-status bad", role: "status", text: "Couldn't redraw the plots: " + figures.error }));
		else {
			const items = figureItems();
			let upgraded = false;
			for (const item of items)
				upgraded = upgradeMark(item) || upgraded;
			if (upgraded)
				saveCopied();
			if (items.length === 0)
				section.appendChild(el("p", { class: "figure-status", text: "This file has no plots." }));
			const list = el("details", { open: "", id: "figureList" }, [el("summary", { title: plural(items.length, "figure", "figures") }, [
				el("span", { class: "g", text: "Figures" }), el("span", { class: "count", "aria-hidden": "true", text: String(items.length) }), el("span", { class: "sr", text: ", " + plural(items.length, "figure", "figures") })])]);
			for (const item of items) {
				const card = figureCard(item);
				section.appendChild(card);
				const link = el("a", { href: "#" + card.id, "data-id": card.id, title: item.title }, [
					el("span", { class: "n", text: String(item.number) }), el("span", { class: "t", text: item.title }), el("span", { class: "mark" })]);
				link.addEventListener("click", function (e) {
					e.preventDefault();
					goTo(card.id);
					if (isNarrow())
						setDrawer(false);
				});
				list.appendChild(link);
				item.card = card;
				item.link = link;
				updateMark(item);
			}
			state.figureItems = items;
			if (items.length > 0)
				side.appendChild(list);
		}
		tables.appendChild(section);
		// The new cards join the search, the filters, the list's highlight and the ring's count
		applyFilter();
		updateProgress();
		watchCurrent();
		if (state.current)
			setCurrent(state.current);
	}

	// ---- Clipboard ----

	function copyRaw(html, text) {
		if (tauri)
			return html === null ? tauri.core.invoke("copy_text", { text: text }) : tauri.core.invoke("copy_apa", { html: html, text: text });
		// Browser: a copy event can carry both HTML and plain text
		return new Promise(function (resolve, reject) {
			let done = false;
			const handler = function (e) {
				if (html !== null)
					e.clipboardData.setData("text/html", html);
				e.clipboardData.setData("text/plain", text);
				e.preventDefault();
				done = true;
			};
			document.addEventListener("copy", handler);
			try { document.execCommand("copy"); } finally { document.removeEventListener("copy", handler); }
			done ? resolve() : reject(new Error("the browser refused"));
		});
	}

	// One item or many (Copy all): the settings are saved and the progress drawn once
	function markCopied(item) {
		const items = Array.isArray(item) ? item : [item];
		for (const i of items)
			state.copied.set(i.key, { n: i.number, h: contentHash(i), d: jaspHash(i) });
		saveCopied();
		for (const i of items) {
			updateMark(i);
			replay(i.link.querySelector(".mark"), "pop-in");
			updateCardState(i);
		}
		updateProgress();
		// In the "To copy" view, a copied table leaves the list once the button has said "Copied"
		if (state.filter === "todo") {
			clearTimeout(markCopied.refilter);
			markCopied.refilter = setTimeout(applyFilter, 1400);
		}
	}

	// Blurs the button's label out, swaps it, and blurs the new one in
	function swapLabel(button, content, during) {
		const label = button.querySelector(".swap");
		label.classList.add("out");
		setTimeout(function () {
			label.textContent = "";
			for (const part of content)
				label.appendChild(typeof part === "string" ? document.createTextNode(part) : part);
			if (during) during();
			label.classList.remove("out");
		}, 140);
	}

	function copyItem(item, asText) {
		if (item && item.fig) {
			if (item.copyFigure)
				item.copyFigure(asText);
			return;
		}
		if (!item || !item.apa || item.left) {
			if (item && item.left && item.apa)
				toast("This table is left out of your report. Put it in your report first (Put in report), then copy it.");
			return;
		}
		setCurrent(item.id);
		copyRaw(asText ? null : clipboardOf([item.apa]), item.apa.text).then(function () {
			markCopied(item);
			const button = item.button;
			if (!asText && button) {
				swapLabel(button, [tick(), "Copied"], function () { button.classList.remove("primary"); button.classList.add("done"); });
				clearTimeout(button.back);
				button.back = setTimeout(function () {
					swapLabel(button, ["Copy APA table"], function () { button.classList.add("primary"); button.classList.remove("done"); });
				}, 2200);
			}
			const left = item.apa.todo.length;
			const name = item.number ? "Table " + item.number : "The table";
			toast(name + " copied" + (asText ? " as plain text" : "") + ". " + (left > 0 ? "Paste it into your document, then finish the " + highlightedParts(left) + "." : "Paste it into your document."));
		}, function (e) {
			toast("Couldn't copy: " + (e && e.message || e), true);
		});
	}

	function copyAll(asText) {
		const items = visibleItems().filter(function (i) { return i.apa && !i.left; });
		if (items.length === 0) {
			if (state.file)
				toast("None of the tables shown is in your report, so there is nothing to copy.", true);
			return;
		}
		const between = '<p style="' + apaTextStyle + '; margin: 0pt;">&nbsp;</p>';  // a blank line in the copy's font
		const text = items.map(function (i) { return i.apa.text; }).join("\n\n");
		copyRaw(asText ? null : clipboardOf(items.map(function (i) { return i.apa; }), between), text).then(function () {
			markCopied(items);
			const left = items.reduce(function (n, i) { return n + i.apa.todo.length; }, 0);
			toast(plural(items.length, "table", "tables") + " copied" + (asText ? " as plain text" : "") + ". " + (left > 0 ? "Paste them, then finish the " + highlightedParts(left) + "." : "Paste them into your document."));
		}, function (e) {
			toast("Couldn't copy: " + (e && e.message || e), true);
		});
	}

	// ---- Preview settings ----

	function setZoom(z) {
		state.zoom = Math.round(Math.max(0.6, Math.min(1.8, z)) * 10) / 10;
		settings.write("zoom", state.zoom);
		root.style.setProperty("--zoom", String(state.zoom));
		$id("zoomLabel").textContent = Math.round(state.zoom * 100) + "%";
	}

	// ---- Credit and feedback ----

	const links = {
		profile: "https://github.com/onetrickpony1",
		newIssue: "https://github.com/onetrickpony1/coralline/issues/new"
	};

	// The app asks the system to open the page in the browser (only these GitHub pages); a plain browser opens a tab
	function openLink(url) {
		if (tauri)
			tauri.core.invoke("open_link", { url: url }).catch(function (e) { toast("Couldn't open the browser: " + e, true); });
		else
			window.open(url, "_blank", "noopener");
	}

	// A new GitHub issue from the feedback form (.github/ISSUE_TEMPLATE/feedback.yml), with the version and system filled in
	function openFeedback() {
		const info = tauri ? tauri.core.invoke("app_info") : Promise.resolve({ version: "browser", os: navigator.platform || "" });
		info.catch(function () { return { version: "", os: "" }; }).then(function (about) {
			const params = new URLSearchParams({ template: "feedback.yml", version: about.version || "", system: about.os || "" });
			openLink(links.newIssue + "?" + params.toString());
		});
	}

	document.addEventListener("click", function (e) {
		const button = e.target.closest(".side-foot [data-link]");
		if (button && button.dataset.link === "feedback")
			openFeedback();
		else if (button && button.dataset.link === "credit")
			openLink(links.profile);
	});

	// Narrow windows show the table list as a drawer over the tables, opened with the same button and B
	const narrowQuery = window.matchMedia("(max-width: 760px)");
	function isNarrow() { return narrowQuery.matches; }
	function setDrawer(open) {
		// The drawer starts under the title bar, which can wrap onto two rows in a narrow window
		if (open)
			root.style.setProperty("--drawer-top", Math.round(document.querySelector(".titlebar").getBoundingClientRect().bottom + 10) + "px");
		$id("layout").classList.toggle("drawer-open", open);
		$id("sidePanel").inert = isNarrow() ? !open : !state.sidebar;
		updateSideButton();
	}
	// The list button says what is shown: the drawer in a narrow window, the sidebar in a wide one
	function updateSideButton() {
		const on = isNarrow() ? $id("layout").classList.contains("drawer-open") : state.sidebar;
		const button = $id("sideButton");
		const label = on ? "Hide the table and figure list" : "Show the table and figure list";
		button.setAttribute("aria-expanded", String(on));
		button.setAttribute("aria-label", label);
		button.title = label + " (B)";
		button.classList.toggle("off", !on);
	}
	document.addEventListener("pointerdown", function (e) {
		if (isNarrow() && $id("layout").classList.contains("drawer-open") && !e.target.closest("#sidePanel, #sideButton"))
			setDrawer(false);
	});
	function toggleSidebar() {
		if (isNarrow())
			setDrawer(!$id("layout").classList.contains("drawer-open"));
		else
			setSidebar(!state.sidebar);
	}

	// One tab stop per radio group: the chosen option (arrow keys move within the group)
	function rove() {
		for (const group of document.querySelectorAll("[role=radiogroup]")) {
			const radios = Array.from(group.querySelectorAll("[role=radio]"));
			const chosen = radios.find(function (r) { return r.getAttribute("aria-checked") === "true"; }) || radios[0];
			for (const r of radios)
				r.tabIndex = r === chosen ? 0 : -1;
		}
	}

	// The table list on the left: shown, or folded away so the tables get the whole width
	function setSidebar(on) {
		state.sidebar = on;
		settings.write("sidebar", on);
		$id("layout").classList.toggle("side-hidden", !on);
		$id("sidePanel").inert = isNarrow() ? !$id("layout").classList.contains("drawer-open") : !on;
		updateSideButton();
		showBarProgress();
	}

	function setHighlights(on, save) {
		state.highlights = on;
		if (save !== false)
			settings.write("highlights", on);
		document.body.classList.toggle("hide-highlights", !on);
		$id("showHighlights").checked = on;
	}

	function updateMenu() {
		// Copy all copies the tables shown that are in the report
		const any = !!state.file && visibleItems().some(function (i) { return i.apa && !i.left; });
		for (const button of document.querySelectorAll(".needs-file"))
			button.disabled = !any;
		const live = !!(state.autoReload && state.path);
		const sync = $id("reloadButton");
		sync.classList.toggle("live", live);
		sync.title = live ? "Watching for saves in JASP: the tables update by themselves. Click to reload now (Ctrl+R)."
			: state.path ? "Not watching for saves. Turn it on in ⋯ › Reload when JASP saves. Click to reload now (Ctrl+R)."
			: "Reload the file (Ctrl+R)";
		sync.setAttribute("aria-label", live ? "Reload the file (watching for saves)" : "Reload the file");
	}

	// ---- Opening files ----

	function remember(path) {
		state.recent = [path].concat(state.recent.filter(function (p) { return p !== path; })).slice(0, 8);
		settings.write("recent", state.recent);
		drawRecent();
		keepNames();
	}

	// The app keeps the real paths of names it gave an id only for files the page still has
	function keepNames() {
		if (tauri)
			tauri.core.invoke("keep_page_names", { paths: state.recent.concat(state.path ? [state.path] : []) }).catch(function () {});
	}

	function forget(path) {
		state.recent = state.recent.filter(function (p) { return p !== path; });
		settings.write("recent", state.recent);
		drawRecent();
		keepNames();
	}

	// Back to the start screen
	function closeFile() {
		opens.user++;  // an open or reload still running is dropped
		opens.any++;
		resetView();
		state.file = null;
		state.path = null;
		state.name = "";
		state.copied = new Map();
		$id("tables").textContent = "";
		$id("side").textContent = "";
		$id("empty").hidden = false;
		$id("layout").hidden = true;
		$id("filePill").hidden = true;
		$id("sideButton").hidden = true;
		$id("searchWrap").hidden = true;
		$id("barProgress").hidden = true;
		$id("closeFile").hidden = true;
		$id("fileRule").hidden = true;
		$id("startNumber").disabled = true;
		$id("openButton").classList.add("primary");
		document.title = "Coralline";
		if (tauri && tauri.window && tauri.window.getCurrentWindow)
			tauri.window.getCurrentWindow().setTitle("Coralline").catch(function () {});
		drawRecent();
		updateMenu();
	}

	function drawRecent() {
		// The menu's "Open recent" list: the other recent files, so they can be reached with a file open
		const menuList = $id("menuRecentList");
		menuList.textContent = "";
		const others = state.recent.filter(function (p) { return p !== state.path; }).slice(0, 5);
		$id("menuRecent").hidden = !tauri || others.length === 0;
		for (const path of others) {
			const open = el("button", { type: "button", title: shownPath(path) }, [el("span", { text: baseName(path) }), el("small", { text: folderOf(path) })]);
			open.addEventListener("click", function () { toggleMenu(false); openPath(path); });
			menuList.appendChild(open);
		}
		const list = $id("recentList");
		list.textContent = "";
		$id("recent").hidden = !tauri || state.recent.length === 0;
		for (const path of state.recent) {
			const open = el("button", { type: "button", class: "open-recent", title: shownPath(path) }, [el("strong", { text: baseName(path) }), el("span", { text: folderOf(path) })]);
			open.addEventListener("click", function () { openPath(path); });
			const remove = el("button", { type: "button", class: "icon-btn forget", title: "Remove from this list", "aria-label": "Remove " + baseName(path) + " from recent files" }, [svgIcon(["M6 6l8 8M14 6l-8 8"])]);
			remove.addEventListener("click", function () { forget(path); });
			list.appendChild(el("li", {}, [open, remove]));
		}
	}

	// Each open and reload gets a token: a result that is no longer the newest is dropped (resolves to false), so a
	// slow read of one file can't replace a file opened after it. Opens the student asks for count in `user`; a
	// reload is also dropped when its file is no longer the one shown.
	const opens = { user: 0, any: 0 };
	function openPath(path, quiet) {
		const token = { user: quiet ? opens.user : ++opens.user, any: ++opens.any };
		const current = function () {
			return quiet ? token.user === opens.user && token.any === opens.any && state.path === path : token.user === opens.user;
		};
		// The stamp is taken before reading, so a save while the file is read is seen at the next check
		const stamp = tauri.core.invoke("file_stamp", { path: path }).catch(function () { return null; });
		return stamp.then(function (stamp) {
			return tauri.core.invoke("open_jasp", { path: path }).then(function (file) { return { file: file, stamp: stamp }; });
		}).then(function (got) {
			if (!current())
				return false;
			const same = state.path === path && !!state.file;
			state.path = path;
			if (same && quiet) {
				state.file = got.file;
				render();
			}
			else
				show(got.file, baseName(path), same);
			state.stamp = got.stamp;
			logStatus("opened " + baseName(path));
			remember(path);
			startFigures();
			return true;
		}, function (e) {
			if (!current())
				return false;
			if (quiet)
				throw e;  // reloads decide what to say, and must not report success
			// Only a file that is gone leaves the recent files: one JASP is still saving, or a folder that didn't answer,
			// opens again in a moment ("os error 2" and 3: no such file or folder, on Linux, macOS and Windows alike)
			if (state.recent.indexOf(path) !== -1 && !state.file && /\(os error [23]\)/.test(String(e && e.message || e))) {
				forget(path);
				toast("Couldn't open " + baseName(path) + ": " + (e && e.message || e) + ". It's off your recent files.", true);
			}
			else
				toast("Couldn't open " + baseName(path) + ": " + (e && e.message || e), true);
		});
	}

	function spinSync() {
		const sync = $id("reloadButton");
		sync.classList.remove("spinning");
		void sync.offsetWidth;
		sync.classList.add("spinning");
		setTimeout(function () { sync.classList.remove("spinning"); }, 750);
	}

	function reload() {
		if (tauri && state.path)
			openPath(state.path, true).then(function (done) { if (done) { spinSync(); toast("Reloaded " + state.name + "."); } }, function (e) {
				toast("Couldn't reload " + state.name + ": " + (e && e.message || e) + ". The tables shown are from before.", true);
			});
		else if (state.file)
			toast("Reloading works in the app, where the file's location is known.");
	}

	let reloading = false, reloadFailures = 0;
	// Checks every 2 seconds whether JASP saved the file again
	setInterval(function () {
		if (!tauri || !state.path || !state.autoReload || document.hidden)
			return;
		if (reloading)
			return;
		const path = state.path;
		tauri.core.invoke("file_stamp", { path: path }).then(function (stamp) {
			// (No stamp when the file was opened: its saved state is unknown, so it is read again once.)
			if (stamp && stamp !== state.stamp && path === state.path) {
				// JASP writes the file in steps: wait a moment so the reload reads the finished file. The stamp only
				// moves on after a good read (openPath sets it), so a failed read is tried again at the next check.
				reloading = true;
				setTimeout(function () {
					if (path !== state.path) {
						reloading = false;  // another file was opened meanwhile
						return;
					}
					openPath(path, true).then(function (done) {
						if (!done)
							return;
						reloadFailures = 0;
						spinSync();
						const stale = staleCount();
						toast("JASP saved " + state.name + ". Tables updated." + (stale > 0 ? " " + plural(stale, "copied table has", "copied tables have") + " changed: copy " + (stale === 1 ? "it" : "them") + " again." : ""));
					}, function (e) {
						if (path !== state.path)
							return;
						reloadFailures++;
						if (reloadFailures === 3)
							toast("Couldn't read " + state.name + " after JASP saved it: " + (e && e.message || e) + ". The tables shown are from before. Still trying.", true);
					}).then(function () { reloading = false; });
				}, 600);
			}
		}, function () {});
	}, 2000);

	function openDialog() {
		if (tauri) {
			// shown by the app (pick_file), which keeps file names that aren't UTF-8
			tauri.core.invoke("pick_file").then(function (path) { if (path) openPath(path); }, function (e) { toast(String(e), true); });
			return;
		}
		$id("fileInput").click();
	}

	// Browser only: JSON dumps from `coralline --json`
	function openBrowserFile(file) {
		if (!/\.json$/i.test(file.name)) {
			toast("In a browser, open the JSON from `coralline --json FILE.jasp`. The app opens .jasp files directly.", true);
			return;
		}
		file.text().then(function (text) {
			const data = JSON.parse(text);
			opens.user++;  // a file still being opened is dropped
			opens.any++;
			state.path = null;
			show(data, file.name, false);
		}).catch(function (e) { toast(String(e), true); });
	}

	// ---- Menu ----

	const menu = $id("menu");
	const menuButton = $id("menuButton");
	function toggleMenu(open) {
		const on = open === undefined ? !isShown(menu) : open;
		if (on)
			reveal(menu);
		else
			conceal(menu);
		menuButton.setAttribute("aria-expanded", String(on));
		if (on) {
			updateMenu();
			fitMenu();
			const first = menu.querySelector("button:not(:disabled), input");
			if (first)
				first.focus();
		}
	}
	// The menu ends 12 px above the window's bottom edge and scrolls inside when it's longer than that
	function fitMenu() {
		const top = menuButton.getBoundingClientRect().bottom + 8;
		menu.style.setProperty("--menu-room", Math.max(160, window.innerHeight - top - 12) + "px");
	}
	window.addEventListener("resize", function () { if (isShown(menu)) fitMenu(); });
	menuButton.addEventListener("click", function (e) { e.stopPropagation(); toggleMenu(); });

	// The shortcuts window rises in (CSS) and sinks out: closing waits for the animation, then closes the dialog
	const keysDialog = $id("keys");
	function openKeys() {
		if (keysDialog.open)
			return;
		keysDialog.classList.remove("closing");
		// With single-key shortcuts off, only the ones that work are listed
		for (const node of keysDialog.querySelectorAll("[data-single]")) {
			node.hidden = !state.singleKeys;
			if (node.tagName === "DT")
				node.nextElementSibling.hidden = !state.singleKeys;
		}
		$id("keysOff").hidden = state.singleKeys;
		keysDialog.showModal();
	}
	function closeKeys() {
		if (!keysDialog.open || keysDialog.classList.contains("closing"))
			return;
		if (state.reduced) {
			keysDialog.close();
			return;
		}
		keysDialog.classList.add("closing");
		let done = false;
		const finish = function () {
			if (done)
				return;
			done = true;
			keysDialog.classList.remove("closing");
			keysDialog.close();
		};
		keysDialog.addEventListener("animationend", finish, { once: true });
		setTimeout(finish, 260);  // in case no animation runs
	}
	keysDialog.addEventListener("cancel", function (e) { e.preventDefault(); closeKeys(); });  // Esc
	keysDialog.querySelector("form").addEventListener("submit", function (e) { e.preventDefault(); closeKeys(); });
	// A click on the dimmed backdrop closes it too
	keysDialog.addEventListener("click", function (e) { if (e.target === keysDialog) { const r = keysDialog.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) closeKeys(); } });
	// Tabbing out of the menu closes it, so it never stays open behind the focus
	menu.addEventListener("focusout", function (e) {
		if (e.relatedTarget && !menu.contains(e.relatedTarget) && e.relatedTarget !== menuButton)
			toggleMenu(false);
	});
	document.addEventListener("click", function (e) {
		if (isShown(menu) && !menu.contains(e.target))
			toggleMenu(false);
	});
	menu.addEventListener("click", function (e) {
		const action = e.target.closest("[data-action]");
		if (!action)
			return;
		const name = action.dataset.action;
		if (name === "copy-all") { copyAll(false); toggleMenu(false); }
		else if (name === "copy-all-text") { copyAll(true); toggleMenu(false); }
		else if (name === "zoom-in") setZoom(state.zoom + 0.1);
		else if (name === "zoom-out") setZoom(state.zoom - 0.1);
		else if (name === "shortcuts") { toggleMenu(false); openKeys(); }
		else if (name === "close-file") { toggleMenu(false); closeFile(); }
		else if (name === "feedback") { toggleMenu(false); openFeedback(); }
		else if (name === "credit") { toggleMenu(false); openLink(links.profile); }
	});
	$id("startNumber").addEventListener("change", function () {
		const n = Math.max(1, Math.min(999, parseInt(this.value, 10) || 1));
		this.value = String(n);
		saveFileSettings({ start: n });  // each file keeps its own first number
		if (state.file) {
			state.current = null;
			render();
			const stale = staleCount();
			toast("Tables now start at Table " + n + "." + (stale > 0 ? " " + plural(stale, "copied table has", "copied tables have") + " a new number: copy " + (stale === 1 ? "it" : "them") + " again." : ""));
		}
	});
	$id("showHighlights").addEventListener("change", function () { setHighlights(this.checked); });
	$id("singleKeys").addEventListener("change", function () { state.singleKeys = this.checked; settings.write("singleKeys", this.checked); });
	$id("reduceEffects").addEventListener("change", function () {
		state.reduced = this.checked;
		settings.write("reduced", this.checked);
		root.classList.toggle("reduced", this.checked);
	});
	$id("autoReload").addEventListener("change", function () {
		state.autoReload = this.checked;
		settings.write("autoReload", this.checked);
		updateMenu();
	});

	// ---- Wiring ----

	for (const button of document.querySelectorAll("[data-theme-choice]"))
		button.addEventListener("click", function () { setTheme(this.dataset.themeChoice); });
	for (const button of document.querySelectorAll("[data-icon-choice]"))
		button.addEventListener("click", function () {
			state.appIcon = this.dataset.iconChoice;
			settings.write("appIcon", state.appIcon);
			applyIcon();
		});
	for (const button of document.querySelectorAll("[data-filter]"))
		button.addEventListener("click", function () { state.filter = this.dataset.filter; applyFilter(); });

	const search = $id("search");
	search.addEventListener("input", function () { state.query = this.value; applyFilter(); });
	search.addEventListener("keydown", function (e) {
		if (e.key === "Enter") {
			const first = visibleItems()[0];
			if (first) goTo(first.id);
		}
	});

	$id("openButton").addEventListener("click", openDialog);
	$id("openButton2").addEventListener("click", openDialog);
	$id("reloadButton").addEventListener("click", reload);
	$id("fileInput").addEventListener("change", function () {
		if (this.files[0])
			openBrowserFile(this.files[0]);
		this.value = "";
	});

	document.addEventListener("keydown", function (e) {
		const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable;
		const mod = e.ctrlKey || e.metaKey;
		const key = e.key;

		if ($id("keys").open) {
			// F1 (or ?) again closes it, like Esc; the window handles its other keys
			if (key === "F1" || (key === "?" && state.singleKeys)) { e.preventDefault(); closeKeys(); }
			return;
		}
		if (key === "Escape") {
			if (isShown(menu)) { toggleMenu(false); menuButton.focus(); return; }
			if (toastOpen()) { closeToast(); return; }
			if (isNarrow() && $id("layout").classList.contains("drawer-open")) { setDrawer(false); return; }
			if (!typing && closeCardPanel()) return;
			if (state.query) { clearSearch(); search.blur(); return; }
			if (typing) e.target.blur();
			return;
		}
		if (mod && (key === "o" || key === "O")) { e.preventDefault(); openDialog(); return; }
		if ((mod && (key === "r" || key === "R")) || key === "F5") { e.preventDefault(); reload(); return; }
		if (mod && (key === "f" || key === "F")) { if (state.file) { e.preventDefault(); search.focus(); search.select(); } return; }
		if (mod && (key === "=" || key === "+")) { e.preventDefault(); setZoom(state.zoom + 0.1); return; }
		if (mod && (key === "-" || key === "_")) { e.preventDefault(); setZoom(state.zoom - 0.1); return; }
		if (mod && key === "0") { e.preventDefault(); setZoom(1); return; }
		// F1 works on every keyboard and even while typing; "?" (Shift and /) stays for those used to it
		if (key === "F1" || (key === "?" && !typing && !mod && state.singleKeys)) { e.preventDefault(); openKeys(); return; }
		if (typing || mod || e.altKey || !state.file || !state.singleKeys)
			return;
		if (key === "/") { e.preventDefault(); search.focus(); }
		else if (key === "j" || key === "J") step(-1);
		else if (key === "k" || key === "K") step(1);
		else if ((key === "c" || key === "C") && e.shiftKey) copyAll(false);  // Shift with Caps Lock on gives "c"
		else if (key === "c" || key === "C") copyItem(currentItem(), false);  // C without Shift is Caps Lock
		else if (key === "t" || key === "T") copyItem(currentItem(), true);
		else if (key === "w" || key === "W") toggleChanges(currentItem(), undefined, true);
		else if (key === "b" || key === "B") toggleSidebar();
		else if (key === "h" || key === "H") { setHighlights(!state.highlights); toast(state.highlights ? "Highlights shown in the preview." : "Highlights hidden in the preview. Copies still have them."); }
	});

	// Dropping files
	if (tauri) {
		// Tauri's drag events show the drop target. The dropped paths come from the app (coralline-drop), which
		// also passes on file names that aren't UTF-8; files opened from outside (Finder on a Mac) come as
		// coralline-open. The first file (from the command line) is asked for once both are listened to.
		tauri.webview.getCurrentWebview().onDragDropEvent(function (event) {
			const type = event.payload.type;
			document.body.classList.toggle("dragging", type === "enter" || type === "over");
		});
		Promise.all([
			tauri.event.listen("coralline-drop", function (event) {
				document.body.classList.remove("dragging");
				const paths = Array.isArray(event.payload) ? event.payload : [];
				if (paths.length === 0)
					return;
				const path = paths.find(function (p) { return /\.jasp$/i.test(shownPath(p)); });
				if (path)
					openPath(path);
				else
					toast("That isn't a JASP file. Drop a file ending in .jasp.", true);
			}),
			// A file opened from outside while a menu or the shortcuts window is up: they close, as they do when
			// the open button is clicked, so the file is seen
			tauri.event.listen("coralline-open", function (event) {
				if (typeof event.payload !== "string")
					return;
				if (isShown(menu))
					toggleMenu(false);
				closeKeys();
				openPath(event.payload);
			})
		]).catch(function () {}).then(function () {
			return tauri.core.invoke("initial_file");
		}).then(function (path) { if (path) openPath(path); }, function () {});
	}
	else {
		document.addEventListener("dragover", function (e) { e.preventDefault(); document.body.classList.add("dragging"); });
		document.addEventListener("dragleave", function (e) { if (!e.relatedTarget) document.body.classList.remove("dragging"); });
		document.addEventListener("drop", function (e) {
			e.preventDefault();
			document.body.classList.remove("dragging");
			if (e.dataTransfer.files[0])
				openBrowserFile(e.dataTransfer.files[0]);
		});
	}

	// Start-up
	applyTheme();
	setZoom(state.zoom);
	setHighlights(state.highlights);
	setSidebar(state.sidebar);
	$id("sideButton").addEventListener("click", toggleSidebar);
	$id("searchClear").addEventListener("click", function () { clearSearch(); search.focus(); });
	if (narrowQuery.addEventListener)
		narrowQuery.addEventListener("change", function () { setDrawer(false); showBarProgress(); });
	document.addEventListener("keydown", function (e) {
		// Arrow keys move between the choices of a radio group (themes, filters, app icon)
		const radio = e.target.closest && e.target.closest("[role=radio]");
		if (!radio || !/^Arrow(Left|Right|Up|Down)$/.test(e.key))
			return;
		const group = Array.from(radio.closest("[role=radiogroup]").querySelectorAll("[role=radio]"));
		const next = group[(group.indexOf(radio) + (/Left|Up/.test(e.key) ? -1 : 1) + group.length) % group.length];
		e.preventDefault();
		e.stopPropagation();
		next.click();
		next.focus();
	}, true);
	$id("autoReload").checked = state.autoReload;
	$id("singleKeys").checked = state.singleKeys;
	$id("barProgress").addEventListener("click", function () { if (isNarrow()) setDrawer(true); else setSidebar(true); });
	$id("reduceEffects").checked = state.reduced;
	$id("startNumber").value = String(fileSettings().start);
	drawRecent();
	updateMenu();
	requestAnimationFrame(function () { requestAnimationFrame(function () { root.classList.add("started"); }); });

	// For tests/ui: the state, forgetting the APA tables kept from the last render, and figures shown as if a run had just ended (null clears them; { status: "running" } or { status: "error", error } show the status line)
	const showFigures = function (data) {
		resetFigures();
		if (data && data.available !== undefined) {   // { available: false, why }: as on a computer where figures can't be made
			figures.available = data.available;
			figures.why = data.why || "";
		}
		else if (data && data.status) {   // { status: "running" } or { status: "error", error }
			figures.status = data.status;
			figures.error = data.error || null;
		}
		else if (data) {
			figures.status = "done";
			figures.data = figuresData(data);
		}
		renderFigures();
	};
	window.coralline = { build: build, show: show, forgetBuilt: function () { apaMemo = new Map(); }, state: state, showFigures: showFigures, todoKind: todoKind, toast: toast, cleanHTML: markup.clean, cleanData: markup.cleanData };
})();

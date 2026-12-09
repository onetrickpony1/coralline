var utilsTestResults = [];
var utilsTestPassed = 0;
var utilsTestFailed = 0;

function _reset() {
	setCurrentLocaleID('en', true);
	window.globSet.decimals = "";
	window.globSet.pExact = false;
	window.globSet.normalizedNotation = true;
}

function _assertEq(actual, expected, name) {
	var passed = actual === expected;
	var result = { test: name, passed: passed, actual: actual, expected: expected };
	if (passed) utilsTestPassed++; else utilsTestFailed++;
	utilsTestResults.push(result);
}

function _colVals(vals) {
	return vals.map(function(v) { return { content: v }; });
}

function _fmtCol(vals, type, format, html, combine, footnotes) {
	if (html === undefined) html = true;
	if (combine === undefined) combine = false;
	if (footnotes === undefined) footnotes = null;
	return formatColumn(_colVals(vals), type, format, false, combine, footnotes, html);
}

function _fmtOne(val, type, format, html) {
	return _fmtCol([val], type, format, html)[0].content;
}

var _TS = "&thinsp;";
var _MIN = "&minus;";

// ========== formatFixed ==========
function test_formatFixed() {
	_reset();
	var t = _assertEq;

	t(formatFixed(1.234, 2), "1.23", "formatFixed: 1.234 to 2 decimals");
	t(formatFixed(1.5, 3), "1.500", "formatFixed: 1.5 to 3 decimals pads zeros");
	t(formatFixed(0, 2), "0.00", "formatFixed: zero to 2 decimals");
	t(formatFixed(0, 0), "0", "formatFixed: zero to 0 decimals");
	t(formatFixed(-5.678, 3), "-5.678", "formatFixed: negative to 3 decimals");
	t(formatFixed(1.999, 2), "2.00", "formatFixed: rounding up to 2 decimals");
	t(formatFixed(1.2349, 3), "1.235", "formatFixed: round up last digit");
	t(formatFixed(9.999, 2), "10.00", "formatFixed: rounding carries over decimal");
	t(formatFixed(999.9999, 0), "1000", "formatFixed: rounding to 0 decimals");

	t(formatFixed(12345.678, 2, false, true), "12,345.68", "formatFixed: with thousands grouping");
	t(formatFixed(123456789.1, 1, false, true), "123,456,789.1", "formatFixed: large number grouping");
	t(formatFixed(12345.678, 2, false, false), "12345.68", "formatFixed: without thousands grouping");

	t(formatFixed(0.0001, 4), "0.0001", "formatFixed: small number 4 decimals");
	t(formatFixed(0.001, 3), "0.001", "formatFixed: exactly 3 decimals");
	t(formatFixed(0.25, 4), "0.2500", "formatFixed: fractional pads zeros");

	t(formatFixed(0.5, 2, true), ".50", "formatFixed: noZeroLead strips leading 0");
	t(formatFixed(0.05, 3, true), ".050", "formatFixed: noZeroLead .05");
	t(formatFixed(0.9999, 2, true), "1.00", "formatFixed: noZeroLead with rounding to 1 leaves 1");
	t(formatFixed(0.999, 0, true), "1", "formatFixed: noZeroLead rounding to 1 at 0 decimals");
	t(formatFixed(1.5, 2, true), "1.50", "formatFixed: noZeroLead no effect for >= 1");

	t(formatFixed(1.5, NaN), "2", "formatFixed: NaN digits defaults to 0");

	t(formatFixed(Infinity, 2), "∞", "formatFixed: Infinity");
	t(formatFixed(-Infinity, 2), "-∞", "formatFixed: -Infinity");
}

// ========== formatPrecision ==========
function test_formatPrecision() {
	_reset();
	var t = _assertEq;

	t(formatPrecision(1.234, 2), "1.2", "formatPrecision: 2 sig digits");
	t(formatPrecision(9.876, 3), "9.88", "formatPrecision: 3 sig digits rounds");
	t(formatPrecision(12345, 4), "12350", "formatPrecision: large, 4 sig digits");
	t(formatPrecision(12345, 4, false, true), "12,350", "formatPrecision: large with thousands");
	t(formatPrecision(0.001234, 2), "0.0012", "formatPrecision: very small 2 sig");
	t(formatPrecision(0.001234, 3), "0.00123", "formatPrecision: very small 3 sig");
	t(formatPrecision(999.9, 4), "999.9", "formatPrecision: boundary at 4 sig");
	t(formatPrecision(999.99, 3), "1000", "formatPrecision: rounding up across boundary");
	t(formatPrecision(1e-7, 2), "0.00000010", "formatPrecision: extremely small");
	t(formatPrecision(1e8, 3), "100000000", "formatPrecision: extremely large");
	t(formatPrecision(0.5, 2, true), ".50", "formatPrecision: noZeroLead strips leading 0");
	t(formatPrecision(0.0999, 2, true), ".10", "formatPrecision: noZeroLead with rounding-up");
}

// ========== formatPrecisionWithRespectForFixedDecimals ==========
function test_formatPrecisionWRFD() {
	_reset();
	var f = formatPrecisionWithRespectForFixedDecimals;
	var t = _assertEq;

	t(f(1.23456, 3, 4), "1.23", "formatPrecisionWRFD: sf=3 dp=4, sf wins");
	t(f(100.456, 3, 5), "100", "formatPrecisionWRFD: sf=3 dp=5, sf wins on large");
	t(f(0.1234, 5, 2), "0.12", "formatPrecisionWRFD: sf=5 dp=2, dp wins");
	t(f(12.3456, 6, 3), "12.346", "formatPrecisionWRFD: sf=6 dp=3 balanced");
	t(f(0.05, 4, 3), "0.050", "formatPrecisionWRFD: sf=4 dp=3");
	t(f(0.05, 4, 3, true), ".050", "formatPrecisionWRFD: sf=4 dp=3 noZeroLead");
	t(f(123.456, 4, NaN), "123.5", "formatPrecisionWRFD: NaN dp uses precision only");
}

// ========== formatMoney ==========
function test_formatMoney() {
	_reset();
	var t = _assertEq;

	setCurrentLocaleID('en', true);
	t(formatMoney('EUR', 1234.56), "€1,234.56", "formatMoney: EUR with decimals");
	t(formatMoney('EUR', 1000), "€1,000", "formatMoney: EUR integer strips trailing zeros");
	t(formatMoney('EUR', 0), "€0", "formatMoney: EUR zero strips trailing zeros");
	t(formatMoney('EUR', 1234567.89), "€1,234,567.89", "formatMoney: EUR large with grouping");
	t(formatMoney('USD', 1234.56), "$1,234.56", "formatMoney: USD");
	t(formatMoney('EUR', 1234.56, false), "€1,234.56", "formatMoney: EUR thousands=false but global true overrides");

	setCurrentLocaleID('en', false);
	t(formatMoney('EUR', 1234, false), "€1234", "formatMoney: EUR no grouping when both off");
	t(formatMoney('EUR', 1234, true), "€1,234", "formatMoney: EUR thousands=true overrides global off");
	t(formatMoney('EUR', 0, true), "€0", "formatMoney: EUR zero returns €0");
}

// ========== formatNumber ==========
function test_formatNumber() {
	_reset();
	var t = _assertEq;

	t(formatNumber(1234567), "1234567", "formatNumber: default no grouping");
	t(formatNumber(1234567, true), "1,234,567", "formatNumber: thousands=true");
	t(formatNumber(-1234.56, true), "-1,234.56", "formatNumber: negative with grouping");
	t(formatNumber(0), "0", "formatNumber: zero");
	t(formatNumber(0.12345), "0.123", "formatNumber: small decimal (default digits)");
}

// ========== handleNoZeroLead ==========
function test_handleNoZeroLead() {
	_reset();
	var t = _assertEq;

	t(handleNoZeroLead(0.5, "0.50", true), ".50", "handleNoZeroLead: strips leading zero");
	t(handleNoZeroLead(0.05, "0.05", true), ".05", "handleNoZeroLead: .05");
	t(handleNoZeroLead(0, "0.00", true), ".00", "handleNoZeroLead: zero");
	t(handleNoZeroLead(1.5, "1.50", true), "1.50", "handleNoZeroLead: >=1 no strip");
	t(handleNoZeroLead(-0.5, "-0.50", true), "-0.50", "handleNoZeroLead: negative no strip");
	t(handleNoZeroLead(0.5, "0.50", false), "0.50", "handleNoZeroLead: flag off no strip");
	t(handleNoZeroLead(0.9999, "1.00", true), "1.00", "handleNoZeroLead: rounded to 1 starts with 1 no strip");
}

// ========== toExponential ==========
function test_toExponential() {
	_reset();
	var t = _assertEq;

	window.globSet.normalizedNotation = true;
	t(toExponential(123456, 3, 0, true), "1.235&times;10<sup>+5</sup>", "toExponential: normalized html positive");
	t(toExponential(0.000123, 2, 0, true), "1.23&times;10<sup>" + _MIN + "4</sup>", "toExponential: normalized html negative exp");
	t(toExponential(1.5, 3, 0, true), "1.500&times;10<sup>+0</sup>", "toExponential: zero exponent");

	window.globSet.normalizedNotation = false;
	t(toExponential(123456, 3, 0, true), "1.235e+5", "toExponential: non-normalized html");
	t(toExponential(0.000123, 2, 0, false), "1.23e-4", "toExponential: non-normalized non-html");

	window.globSet.normalizedNotation = true;
	t(toExponential(-1234, 2, 0, true), _MIN + "1.23&times;10<sup>+3</sup>", "toExponential: negative number html");
	t(toExponential(-5.678, 2, 0, true), _MIN + "5.68&times;10<sup>+0</sup>", "toExponential: negative small absolute value");
}

// ========== formatCellforLaTeX ==========
function test_formatCellforLaTeX() {
	_reset();
	var t = _assertEq;

	t(formatCellforLaTeX('&nbsp;'), '', "formatCellforLaTeX: nbsp to empty");
	t(formatCellforLaTeX('42'), '$42$', "formatCellforLaTeX: number in math block");
	t(formatCellforLaTeX('hello'), 'hello', "formatCellforLaTeX: plain text passes through");
	t(formatCellforLaTeX('a<b'), 'a$<$b', "formatCellforLaTeX: less-than sign wrapped");
	t(formatCellforLaTeX('x<sup>2</sup>'), 'x$^{2}$', "formatCellforLaTeX: superscript handled");
	t(formatCellforLaTeX('H<sub>0</sub>'), 'H$_{0}$', "formatCellforLaTeX: subscript handled");
	t(formatCellforLaTeX('<em>text</em>'), '\\textit{text}', "formatCellforLaTeX: emphasis");
	t(formatCellforLaTeX('_underscore'), '\\_underscore', "formatCellforLaTeX: underscore escaped");
}

// ========== formatColumn: string type and null format ==========
function test_formatColumn_string() {
	_reset();
	var f = _fmtCol;
	var t = _assertEq;

	t(f(["hello"], "string", null)[0].content, "hello", "fmtCol: string type pass-through");
	t(f(["hello"], "string", null)[0]["class"], "text", "fmtCol: string type class text");
	t(f(["johndoe"], null, null)[0].content, "johndoe", "fmtCol: null type, null format pass-through");
	t(f(["a\u273Bb"], "string", null)[0].content, "a<small>\u273B</small>b", "fmtCol: string type asterisk wrapped in small");

	// combine
	var cells = _fmtCol(["a", "a", "b"], "string", null, true, true);
	t(cells[0].content, "a", "fmtCol: combine first occurrence shown");
	t(cells[1].content, "&nbsp;", "fmtCol: combine duplicate collapsed to nbsp");
	t(cells[2].content, "b", "fmtCol: combine different value shown");

	cells = _fmtCol(["a", "a"], "string", null, false, true);
	t(cells[0].content, "a", "fmtCol: combine html=false first");
	t(cells[1].content, " ", "fmtCol: combine html=false collapsed to space");
}

// ========== formatColumn: significance (sf) ==========
// Note: sf:N with dp:M uses minLSD for decimal alignment, NOT sig-fig rounding
function test_formatColumn_sigFig() {
	_reset();
	var fm = _fmtOne;
	var fc = _fmtCol;
	var t = _assertEq;

	// Column alignment with sf:4;dp:3 — mixed scales share the same minLSD=-3
	// sf:4;dp:3 with !fixDecimals: values with abs >= 10^sf go exponential, others use formatPrecision(sf)
	var cells = fc([15606, 1.234, 0.00123, -0.5], "number", "sf:4;dp:3");
	t(cells[0].content, "1.561&times;10<sup>+4</sup>", "fmtCol sf: sf:4;dp:3 large integer exponential (>=10^sf)");
	t(cells[1].content, "1.234", "fmtCol sf: sf:4;dp:3 normal decimal precision");
	t(cells[2].content, "0.001230", "fmtCol sf: sf:4;dp:3 very small sig-fig preserved");
	t(cells[3].content, _MIN + "0.5000", "fmtCol sf: sf:4;dp:3 negative sig-fig expanded");
	t(cells[0]["class"], "number", "fmtCol sf: class number");

	// Single-cell sf:4;dp:3 — minLSD computed from one value only
	t(fm(0.5, "number", "sf:4;dp:3"), "0.5000", "fmtCol sf: sf:4;dp:3 single cell sig-fig expanded");

	// Zero
	t(fm(0, "number", "sf:4;dp:3"), "0.000", "fmtCol sf: zero sf:4;dp:3");
	t(fm(0, "number", "sf:3;dp:1"), "0.0", "fmtCol sf: zero sf:3;dp:1");

	// Large number -> exponential
	t(fm(123456789, "number", "sf:3;dp:3"), "1.23&times;10<sup>+8</sup>", "fmtCol sf: large number exponential");

	// Very small number -> exponential
	t(fm(0.00005, "number", "sf:4;dp:3"), "5.000&times;10<sup>" + _MIN + "5</sup>", "fmtCol sf: very small exponential");

	// Thousands token enabled
	t(fm(12345.678, "number", "sf:4;dp:3;thousands"), "1.235&times;10<sup>+4</sup>", "fmtCol sf: thousands in format (>=10^sf → exponential)");

	// fixDecimals=true (globSet.decimals set)
	window.globSet.decimals = 3;
	t(fm(15606, "number", "sf:4"), "15606.000", "fmtCol sf: fixDecimals forces dp alignment");
	t(fm(1.234, "number", "sf:4"), "1.234", "fmtCol sf: fixDecimals normal value");
	window.globSet.decimals = "";

	// Negative minus replacement
	t(fm(-1.5, "number", "sf:4;dp:3"), _MIN + "1.500", "fmtCol sf: negative html has &minus; (sig-fig pads)");

	// Non-number content
	t(fc(["abc"], "number", "sf:4;dp:3")[0].content, "abc", "fmtCol sf: non-number string passes through");
	t(fc(["abc"], "number", "sf:4;dp:3")[0]["class"], "number", "fmtCol sf: non-number gets number class");

	// Various scales from debug.csv data
	t(fm(8.38e98, "number", "sf:3;dp:3"), "8.38&times;10<sup>+98</sup>", "fmtCol sf: 8.38e98 exponential");
	t(fm(1.7e-20, "number", "sf:3;dp:3"), "1.70&times;10<sup>" + _MIN + "20</sup>", "fmtCol sf: 1.7e-20 exponential");
	t(fm(18858693.53, "number", "sf:3;dp:3"), "1.89&times;10<sup>+7</sup>", "fmtCol sf: 18858693.53 -> exponential");
	t(fm(0.99122228, "number", "sf:4;dp:3"), "0.9912", "fmtCol sf: 0.99122228 4sf");
	t(fm(-1.953344972, "number", "sf:4;dp:3"), _MIN + "1.953", "fmtCol sf: -1.953344972 4sf sig-fig");
	t(fm(3.356094448, "number", "sf:4;dp:3"), "3.356", "fmtCol sf: 3.356094448 4sf");
	t(fm(-9.96e-100, "number", "sf:3;dp:3"), _MIN + "9.96&times;10<sup>" + _MIN + "100</sup>", "fmtCol sf: -9.96e-100");
	t(fm(1.28e-100, "number", "sf:3;dp:3"), "1.28&times;10<sup>" + _MIN + "100</sup>", "fmtCol sf: 1.28e-100");
	t(fm(0.008650772, "number", "sf:3;dp:3"), "0.00865", "fmtCol sf: 0.008650772 sf sig-fig");
	t(fm(0.042666202, "number", "sf:3;dp:3"), "0.0427", "fmtCol sf: 0.042666202 sf sig-fig");
}

// ========== formatColumn: decimalPoints (dp) ==========
function test_formatColumn_decimals() {
	_reset();
	var fm = _fmtOne;
	var t = _assertEq;

	t(fm(1.234, "number", "dp:3"), "1.234", "fmtCol dp: 3 decimals");
	t(fm(1.5, "number", "dp:3"), "1.500", "fmtCol dp: pads to 3 decimals");
	t(fm(1.999, "number", "dp:2"), "2.00", "fmtCol dp: rounding 2 decimals");
	t(fm(-5.678, "number", "dp:2"), _MIN + "5.68", "fmtCol dp: negative value uses &minus;");
	t(fm(15606, "number", "dp:3"), "15606.000", "fmtCol dp: integer with 3 decimals");
	t(fm(15606, "number", "dp:3", false), "15606.000", "fmtCol dp: 15606 dp:3 html=false");
	t(fm(0.0005, "number", "dp:3"), "0.001", "fmtCol dp: very small rounds to 0.001");
	t(fm(0, "number", "dp:2"), "0.00", "fmtCol dp: zero 2 decimals");
	t(fm(1234567.89, "number", "dp:1;thousands"), "1,234,567.9", "fmtCol dp: large 1 decimal thousands enabled");

	// Very small number with p: threshold — p is set so small values show threshold
	// 0.0005 < 0.01, shows actual p threshold → "< .0100" with noZeroLead
	t(fm(0.0005, "number", "p:0.01;dp:4"), "<&nbsp;.0100", "fmtCol dp: very small with p threshold");
}

// ========== formatColumn: percentage (pc) ==========
function test_formatColumn_percentage() {
	_reset();
	var fm = _fmtOne;
	var t = _assertEq;

	t(fm(0.5, "number", "pc"), "50.00" + _TS + "%", "fmtCol pc: 50% basic");
	t(fm(0.01, "number", "pc"), "1.00" + _TS + "%", "fmtCol pc: 1%");
	t(fm(0.9999, "number", "pc"), "99.99" + _TS + "%", "fmtCol pc: 99.99% near 100");
	t(fm(1.01, "number", "pc"), "101.00" + _TS + "%", "fmtCol pc: 101% over 100");
	t(fm(0.001, "number", "pc"), "0.10" + _TS + "%", "fmtCol pc: 0.1% small");
	t(fm(0.1234, "number", "pc:3"), "12.340" + _TS + "%", "fmtCol pc: 12.34% 3dp");
	t(fm(0.5, "number", "pc:0"), "50" + _TS + "%", "fmtCol pc: 50% 0dp");
	t(fm(15.0, "number", "pc;thousands"), "1,500.00" + _TS + "%", "fmtCol pc: 1500% with thousands");
	t(fm(0, "number", "pc"), "0.00" + _TS + "%", "fmtCol pc: 0%");
}

// ========== formatColumn: monetary ==========
function test_formatColumn_monetary() {
	_reset();
	var fm = _fmtOne;
	var t = _assertEq;

	setCurrentLocaleID('en', true);
	t(fm(1234.56, "number", "monetary:EUR"), "€1,234.56", "fmtCol monetary: EUR with decimal");
	t(fm(1000, "number", "monetary:EUR"), "€1,000", "fmtCol monetary: EUR integer");
	t(fm(1000234, "number", "monetary:EUR"), "€1,000,234", "fmtCol monetary: EUR large");

	setCurrentLocaleID('en', false);
	t(fm(1000234, "number", "monetary:EUR;thousands"), "€1,000,234", "fmtCol monetary: EUR thousands overrides global false");
	t(fm(1234, "number", "monetary:USD"), "$1234", "fmtCol monetary: USD with grouping off");

	var col = _fmtCol([1234], "number", "monetary:EUR");
	t(col[0]["class"], "monetary", "fmtCol monetary: class monetary");
}

// ========== formatColumn: p-value ==========
function test_formatColumn_pvalue() {
	_reset();
	var fm = _fmtOne;
	var fc = _fmtCol;
	var t = _assertEq;

	// dp-based p:0.01;dp:3 — decimalPoints path
	t(fm(0.9999, "number", "p:0.01;dp:3"), "1.000", "fmtCol pval dp: >=p formatted normally");
	t(fm(0.9, "number", "p:0.01;dp:3"), ".900", "fmtCol pval dp: >=p with noZeroLead");

	// < p threshold — shows actual p value with noZeroLead
	t(fm(0.005, "number", "p:0.01;dp:3"), "<&nbsp;.010", "fmtCol pval dp: < p threshold shows p");
	t(fm(0.0005, "number", "p:0.001;dp:3"), "<&nbsp;.001", "fmtCol pval dp: < p threshold p:0.001");
	t(fm(0.042, "number", "p:0.05;dp:3"), "<&nbsp;.050", "fmtCol pval dp: < .05 threshold shows .050");
	t(fm(0.12, "number", "p:0.05;dp:3"), ".120", "fmtCol pval dp: >= .05 no zero lead");

	// pExact=true forces sf=4 → sf-based formatting with exponential
	window.globSet.pExact = true;
	t(fm(0.05, "number", "p:0.01;dp:3"), "5.000&times;10<sup>" + _MIN + "2</sup>", "fmtCol pval: pExact forces exponential");
	window.globSet.pExact = false;

	// pExact + fixDecimals → also exponential
	window.globSet.pExact = true;
	window.globSet.decimals = 3;
	t(fm(0.05, "number", "p:0.01;dp:3"), "5.000&times;10<sup>" + _MIN + "2</sup>", "fmtCol pval: pExact+fixDecimals exponential");
	window.globSet.pExact = false;
	window.globSet.decimals = "";

	// sf-based p-value: sf:4 → significance path
	// 0.005 < p=0.01 → threshold display using formatPrecisionWRFD(0.01, 4, noZeroLead=true, ...)
	// noZeroLead gets passed as dp param → treated as dp=1 → "0.0"
	t(fm(0.005, "number", "p:0.01;sf:4;dp:3"), "<&nbsp;0.0", "fmtCol pval sf: < p threshold with sf");
	t(fm(0.05, "number", "p:0.01;sf:4;dp:3"), ".050", "fmtCol pval sf: >= p significance");
	// 0 < p=0.01 → goes to < p branch (check comes before ==0 check)
	t(fm(0, "number", "p:0.01;sf:4;dp:3"), "<&nbsp;0.0", "fmtCol pval sf: zero < p shows threshold");

	// p-value class
	t(fc([0.005], "number", "p:0.01;dp:3")[0]["class"], "p-value", "fmtCol pval: class p-value");
}

// ========== formatColumn: mixed type ==========
function test_formatColumn_mixed() {
	_reset();
	var t = _assertEq;

	var col = [{
		content: { value: 1.234, type: "number", format: "sf:4" }
	}, {
		content: { value: "hello", type: "string", format: null }
	}, {
		content: { value: 0.5, type: "number", format: "pc" }
	}];
	var result = formatColumn(col, "mixed", null, false, false, null, true);
	t(result.length, 3, "fmtCol mixed: returns correct length");
	t(result[2].content, "50.00" + _TS + "%", "fmtCol mixed: sub-percentage formatted");

	var nested = [{
		content: { value: { value: 1, type: "number", format: "dp:2" }, type: "mixed", format: null }
	}];
	t(formatColumn(nested, "mixed", null, false, false, null, true, true), "Error: nested mixed columns are not supported!", "fmtCol mixed: nested mixed error");
}

// ========== formatColumn: edge cases ==========
function test_formatColumn_edges() {
	_reset();
	var fm = _fmtOne;
	var fc = _fmtCol;
	var t = _assertEq;

	t(fm(undefined, "number", "dp:2"), ".", "fmtCol edge: undefined -> dot");
	t(fm(undefined, "string", null), ".", "fmtCol edge: undefined string -> dot");

	t(fm("", "number", "dp:2"), "&nbsp;", "fmtCol edge: empty string number -> nbsp");
	// Empty string in string type: parsed, combine check, falls to !isNumber → passes through as ""
	t(fm("", "string", null), "", "fmtCol edge: empty string string type passes through");

	// Approx (~)
	t(fm(1.5, "number", "dp:2;~"), "~" + _TS + "1.50", "fmtCol edge: approx dp");
	t(fm(1.5, "number", "sf:4;dp:3;~"), "~" + _TS + "1.500", "fmtCol edge: approx sf sig-fig");

	// Group markers
	var colWithGroups = [
		{ content: 1.0, isStartOfGroup: true },
		{ content: 2.0 },
		{ content: 3.0, isEndOfGroup: true }
	];
	var res = formatColumn(colWithGroups, "number", "dp:1", false, false, null, true);
	t(res[0]["class"].indexOf("new-group-row") !== -1, true, "fmtCol edge: start of group class");
	t(res[2]["class"].indexOf("last-group-row") !== -1, true, "fmtCol edge: end of group class");

	var colWithSub = [{ content: 1.0, isStartOfSubGroup: true }];
	res = formatColumn(colWithSub, "number", "dp:1", false, false, null, true);
	t(res[0]["class"].indexOf("new-sub-group-row") !== -1, true, "fmtCol edge: sub group class");

	// Footnotes
	var colWithFootnotes = [{ content: 1.23, footnotes: [0] }];
	res = formatColumn(colWithFootnotes, "number", "dp:2", false, false, ["my footnote"], true);
	t(res[0].footnotes[0], "ᵃ", "fmtCol edge: footnote symbol attached");

	// html=false (LaTeX path)
	t(fm(1.234, "number", "dp:2", false), "1.23", "fmtCol edge: html=false basic");
	// Single-cell sf:4;dp:3 html=false: 15606 >= 10^4 → exponential
	t(fm(15606, "number", "sf:4;dp:3", false), "1.561×10<sup>+4</sup>", "fmtCol edge: html=false sf exponential");
	t(fm(0.5, "number", "pc", false), "50.00%", "fmtCol edge: pc html=false");
// 0.005 < 0.01 → shows actual p threshold
	t(fm(0.005, "number", "p:0.01;dp:3", false), "< .010", "fmtCol edge: p-value html=false");

	// NaN content — non-number cell falls through to non-number branch, content = NaN (or null)
	var nanCol = _fmtCol([NaN], "number", "dp:2");
	t(nanCol[0].content === null || nanCol[0].content === "NaN" || typeof nanCol[0].content === "number", true, "fmtCol edge: NaN content handled");
}

// ========== buildAPATable ==========
function _apaRender(attrs) {
	var model = new JASPWidgets.table(attrs);
	return buildAPATable(apaRenderTable(model), { title: attrs.title, subtitle: attrs.subtitle, footnotes: attrs.footnotes }, attrs._number || 1);
}

function _apaHasNot(haystack, needle) { return haystack.indexOf(needle) === -1; }

// True when every value in every margin of the copy has a unit (0pt, not 0)
function _apaMarginsHaveUnits(html) {
	var margins = html.match(/margin:[^;"]*/g) || [];
	return margins.length > 0 && margins.every(function (m) {
		return m.replace(/^margin:\s*/, "").trim().split(/\s+/).every(function (v) { return /^\d+(\.\d+)?pt$/.test(v); });
	});
}

function test_buildAPATable() {
	_reset();
	var t = _assertEq;

	// A t-test style table with a general note
	var tTest = _apaRender({
		title: "Independent Samples T-Test",
		_number: 3,
		schema: { fields: [
			{ name: "v",  title: "",          type: "string" },
			{ name: "t",  title: "t",         type: "number",  format: "dp:3" },
			{ name: "df", title: "df",        type: "integer" },
			{ name: "p",  title: "p",         type: "pvalue",  format: "dp:3;p:.001" },
			{ name: "d",  title: "Cohen's d", type: "number",  format: "dp:3" }
		] },
		data: [ { v: "Score", t: -2.341, df: 58, p: 0.0228, d: -0.61 } ],
		footnotes: [ { symbol: "<em>Note.</em>", text: "Student's t-test." } ]
	});
	var lines = tTest.text.split("\n");
	// APA 7, 7.14: abbreviation definitions come last in the general note, after N and JASP's own general notes
	var ciTable = _apaRender({ title: "Descriptives - Score", schema: { fields: [
			{ name: "v", title: "", type: "string" }, { name: "m", title: "Mean", type: "number", format: "dp:3" },
			{ name: "l", title: "95% CI Lower", type: "number", format: "dp:3" }, { name: "u", title: "95% CI Upper", type: "number", format: "dp:3" }] },
		data: [ { v: "Score", m: 1.5, l: 1.1, u: 1.9 } ], footnotes: [ { symbol: "<em>Note.</em>", text: "Scores were averaged." } ] });
	var ciNote = ciTable.text.split("\n").filter(function (l) { return /^Note\./.test(l); })[0] || "";
	t(/Scores were averaged\. CI = confidence interval\.$/.test(ciNote), true, "apa note order: definitions last in a table's general note");

	t(tTest.html.indexOf("<b>Table 3</b>") !== -1, true, "apa: bold table number");
	t(tTest.html.indexOf("<i>Independent-Samples t Test Comparing <span") !== -1 && tTest.todo.indexOf("make the title describe the variables") !== -1, true, "apa: italic title, t Test, placeholder asking for the variables");
	t(tTest.html.indexOf(">Cohen's <i>d</i><") !== -1, true, "apa: only the symbol is italic inside a heading");
	t(tTest.html.indexOf("<i>df</i>") !== -1 && tTest.html.indexOf("<i>t</i>") !== -1 && tTest.html.indexOf("<i>p</i>") !== -1, true, "apa: t, df and p headings italic");
	t(tTest.html.indexOf("<i>Note.</i> <i>N</i> = 60. Student's t-test.") !== -1, true, "apa: general note after italic Note., N from df + 2 first");
	t(_apaHasNot(tTest.html, "toolbar") && _apaHasNot(tTest.html, "squash-left") && _apaHasNot(tTest.html, "class="), true, "apa: no JASP classes or helpers left");
	t(/>-[\d.]/.test(tTest.html), false, "apa: no hyphens as minus signs in the copy");
	t(/<colgroup><col style="width: \d+pt" width="\d+">/.test(tTest.html), true, "apa: columns get explicit widths, as style and attribute");
	t(/white-space: nowrap[^>]*>&lt;&nbsp;\.001|white-space: nowrap[^>]*>\.023/.test(tTest.html), true, "apa: number cells don't wrap");
	t(/width: \d+pt;"><colgroup>/.test(tTest.html) || /<table style="[^"]*width: \d+pt;?"/.test(tTest.html), true, "apa: table gets a total width");
	t((tTest.html.match(/<t[dh] [^>]*>/g) || []).every(function (tag) { return /border-top: /.test(tag) && /border-bottom: /.test(tag) && /background: transparent/.test(tag); }), true, "apa: every cell sets its borders and background, overriding the clipboard stylesheet");
	t(/font-size: 12pt/.test(tTest.html), true, "apa: a narrow table keeps 12 pt type");
	var wideBody = [65, 65, 65, 65, 65, 65], wideHead = [0, 0, 0, 0, 0, 0];
	var wide = _apaColumnWidths(wideBody, wideHead);
	t(wide.fontSize < 12 && wide.widths.reduce(function (a, b) { return a + b; }, 0) <= apaPageWidth + wide.widths.length, true, "apa: a wide table steps down its type to fit the page");
	var longHeads = _apaColumnWidths([40, 40, 40, 40, 40, 40, 40, 40, 40], [100, 100, 100, 40, 40, 40, 40, 40, 40]);
	t(longHeads.fontSize < 12, true, "apa: long unbreakable heading words count towards the page width");

	// Type size and page: 12 down to 9 pt on a portrait page, then the largest size from 9 to 12 pt on a landscape page.
	// Every text is measured as the same width, so the sizes don't depend on the fonts installed.
	var sumOf = function (list) { return list.reduce(function (a, b) { return a + b; }, 0); };
	var sizeOf = function (each) { var w = Array(6).fill(each); return _apaColumnWidths(w, w); };
	var fit12 = sizeOf(40), fit10 = sizeOf(72), land12 = sizeOf(90), land11 = sizeOf(100), land9 = sizeOf(120), tooWide = sizeOf(150);
	t([fit12.fontSize, fit12.landscape, fit12.tooWideForLandscape].join(), "12,false,false", "apa page: a narrow table is 12 pt on a portrait page");
	t([fit10.fontSize, fit10.landscape, fit10.tooWideForLandscape].join(), "10,false,false", "apa page: a wider table steps down to 10 pt on a portrait page");
	t(sumOf(fit10.widths) <= apaPageTextWidth, true, "apa page: the 10 pt table fits the portrait text width");
	t([land12.fontSize, land12.landscape, land12.tooWideForLandscape].join(), "12,true,false", "apa page: too wide for portrait at 9 pt, landscape at 12 pt");
	t(sumOf(land12.widths) > apaPageTextWidth && sumOf(land12.widths) <= apaLandscapeTextWidth, true, "apa page: the landscape table is sized for the landscape text width");
	t([land11.fontSize, land11.landscape, land11.tooWideForLandscape].join(), "11,true,false", "apa page: landscape at 11 pt, the largest size that fits");
	t([land9.fontSize, land9.landscape, land9.tooWideForLandscape].join(), "9,true,false", "apa page: landscape at 9 pt");
	t(sumOf(land9.widths) <= apaLandscapeTextWidth, true, "apa page: the 9 pt landscape table fits the landscape text width");
	t([tooWide.fontSize, tooWide.landscape, tooWide.tooWideForLandscape].join(), "9,true,true", "apa page: too wide even for landscape keeps 9 pt");
	// 19 narrow columns: Docs's columns fit portrait at 12 pt, but each width rounds up to 24 pt, 456 pt in all,
	// past the 451 pt text width at every size. So the table goes landscape, sized again for that page.
	var rounded = _apaColumnWidths(Array(19).fill(9.5), Array(19).fill(0));
	t([rounded.fontSize, rounded.landscape, rounded.tooWideForLandscape].join(), "12,true,false", "apa page: rounding past the portrait width goes landscape at the largest size that fits");
	t(sumOf(rounded.widths) > 456 && sumOf(rounded.widths) <= apaLandscapeTextWidth, true, "apa page: after rounding, the widths are worked out again for the landscape page");

	// The same through the whole builder: type size, reminders and the change log
	var realTextWidth = _apaTextWidth;
	var buildEach = function (each) {
		_apaTextWidth = function (text) { return text ? each : 0; };
		try {
			var fields = [{ name: "v", title: "Variable", type: "string" }];
			var row = { v: "Score" };
			for (var c = 1; c < 6; c++) {
				fields.push({ name: "c" + c, title: "M" + c, type: "number", format: "dp:2" });
				row["c" + c] = 1.5;
			}
			return _apaRender({ title: "Descriptives - Score", schema: { fields: fields }, data: [row], footnotes: [] });
		} finally {
			_apaTextWidth = realTextWidth;
		}
	};
	var pageLog = function (apa) { var c = apa.changes.filter(function (c) { return c.rule === "Page width"; })[0]; return c ? c.detail : ""; };
	var tableSize = function (apa) { var m = /<table style="[^"]*font-size: (\d+)pt/.exec(apa.html); return m ? +m[1] : 0; };
	var portraitTodo = "put the table on a landscape page, it is too wide for a portrait page";
	var splitTodo = "split the table in two, it is too wide even for a landscape page";
	var b12 = buildEach(40), b10 = buildEach(72), bLand11 = buildEach(100), bLand9 = buildEach(120), bTooWide = buildEach(150);
	t(tableSize(b12) === 12 && b12.todo.indexOf(portraitTodo) === -1 && pageLog(b12) === "", true, "apa build: narrow table, 12 pt, portrait, no page reminder");
	t(tableSize(b10) === 10 && b10.todo.indexOf(portraitTodo) === -1 && /type is 10 pt/.test(pageLog(b10)), true, "apa build: 10 pt on a portrait page, the log says why");
	t((b10.html.match(/<t[dh] [^>]*>/g) || []).every(function (tag) { return /font-size: 10pt/.test(tag); }), true, "apa build: every cell gets the smaller size");
	t(tableSize(bLand11) === 11 && bLand11.todo.indexOf(portraitTodo) !== -1 && bLand11.todo.indexOf(splitTodo) === -1, true, "apa build: landscape at 11 pt, with the landscape reminder");
	t(/fits a landscape page/.test(pageLog(bLand11)) && /type is 11 pt/.test(pageLog(bLand11)), true, "apa build: the log gives the landscape size and why");
	t(bLand11.html.indexOf("put this table on a landscape page") !== -1 && bLand11.html.indexOf("split this table") === -1, true, "apa build: landscape reminder above the table");
	t(+(/<table style="[^"]*width: (\d+)pt/.exec(bLand11.html) || [])[1] <= apaLandscapeTextWidth, true, "apa build: the landscape table width fits a landscape page");
	t(tableSize(bLand9) === 9 && bLand9.todo.indexOf(portraitTodo) !== -1 && bLand9.todo.indexOf(splitTodo) === -1, true, "apa build: landscape at 9 pt");
	t(tableSize(bTooWide) === 9 && bTooWide.todo.indexOf(portraitTodo) !== -1 && bTooWide.todo.indexOf(splitTodo) !== -1, true, "apa build: too wide even for landscape: 9 pt, landscape and split reminders");
	t(bTooWide.html.indexOf("Too wide even for a landscape page: split this table in two") !== -1 && /stays at 9 pt/.test(pageLog(bTooWide)), true, "apa build: split reminder in the copy and the log");

	// Times New Roman on every cell and paragraph, inline, as Google Docs drops styles from some wrappers
	var times = "font-family: 'Times New Roman', Times, serif";
	t((b12.html.match(/<t[dh] [^>]*>/g) || []).every(function (tag) { return tag.indexOf(times) !== -1; }), true, "apa font: every cell names Times New Roman");
	t((b12.html.match(/<(p|div|table) [^>]*>/g) || []).every(function (tag) { return tag.indexOf(times) !== -1; }), true, "apa font: the number, title, note and table name Times New Roman");
	t((b12.html.match(/<p [^>]*>/g) || []).every(function (tag) { return /font-size: 12pt/.test(tag); }), true, "apa font: number, title and note are 12 pt");
	// Margins carry units: LibreOffice reads the unitless zeros in "margin: 6pt 0 0 0" as 6 pt
	t(_apaMarginsHaveUnits(b12.html) && _apaMarginsHaveUnits(bTooWide.html) && /margin: 0pt;/.test(b12.html), true, "apa margins: every margin value has a unit");
	// APA 7, 2.21: the table's number, title and note are double-spaced, with no space added between paragraphs
	var tableParas = b12.html.match(/<p [^>]*>/g) || [];
	t(tableParas.length >= 3 && tableParas.every(function (p) { return /margin: 0pt; line-height: 200%/.test(p) && /font-size: 12pt/.test(p) && p.indexOf("Times New Roman") !== -1; }), true, "apa frame: table number, title and note double-spaced, Times New Roman 12 pt");
	t(lines[0], "Table 3", "apa text: number line");
	t(lines[1], "Independent-Samples t Test Comparing [what was measured] Between [which groups]", "apa text: title line with placeholders where the file doesn't name the variables");
	t(lines[2], "[Add heading]\tt\tdf\tp\tCohen's d", "apa text: heading row, placeholder when the variables are unknown");
	t(lines[3], "Score\t-2.34\t58\t.023\t-0.61", "apa text: data row, 2 decimals, p with 3 and no leading zero, d keeps it");
	t(lines[4], "Note. N = 60. Student's t-test.", "apa text: note line with N");

	// Over-titles, Greek letters and R squared
	var over = _apaRender({
		title: "Model Summary",
		schema: { fields: [
			{ name: "m",  title: "Model", type: "string" },
			{ name: "r2", title: "R²",    type: "number", format: "dp:3" },
			{ name: "e2", title: "η²",    type: "number", format: "dp:3" },
			{ name: "lo", title: "Lower", type: "number", format: "dp:3", overTitle: "95% CI" },
			{ name: "up", title: "Upper", type: "number", format: "dp:3", overTitle: "95% CI" }
		] },
		data: [ { m: "M1", r2: 0.254, e2: 0.12, lo: 0.1, up: 1.4 } ],
		footnotes: []
	});
	var overLines = over.text.split("\n");
	t(over.html.indexOf("<i>R</i>²") !== -1, true, "apa: R² has italic R");
	t(_apaHasNot(over.html, "<i>η</i>"), true, "apa: Greek letters stay upright");
	t(/colspan="2"[^>]*border-bottom[^>]*>95% CI/.test(over.html), true, "apa: spanning heading has a line under it");
	t(overLines[2], "\t\t\t95% CI\t", "apa text: spanning heading row");
	t(overLines[4], "M1\t.25\t.12\t0.10\t1.40", "apa text: R² and η² lose the zero, CI bounds keep it");
	t(over.html.indexOf('<i>N</i> = <span style="background-color: #ffff00; mso-highlight: yellow">[add sample size]</span>.') !== -1, true, "apa: N placeholder when nothing gives the sample size");
	t(over.todo.indexOf("add the sample size") !== -1, true, "apa: missing N in the to-do list");

	// Correlation matrix: the statistic is a row label
	var cor = _apaRender({
		title: "Pearson's Correlations",
		schema: { fields: [
			{ name: "var",  title: "",  type: "string" },
			{ name: "stat", title: "",  type: "string" },
			{ name: "A",    title: "A", type: "number", format: "dp:3" }
		] },
		data: [
			{ var: "B", stat: "Pearson's r", A: -0.25 },
			{ var: "B", stat: "p-value",     A: 0.004 },
			{ var: "C", stat: "n",           A: 40 }
		],
		footnotes: [
			{ symbol: 0, text: "Specific." },
			{ symbol: "<em>Note.</em>", text: "General" },
			{ symbol: "<em>Note.</em>", text: "Second general." }
		]
	});
	var corLines = cor.text.split("\n");
	t(cor.html.indexOf("Pearson's <i>r</i>") !== -1, true, "apa: statistic row labels get italic symbols");
	t(/text-align: left[^>]*>Pearson's/.test(cor.html), true, "apa: text cells are left-aligned");
	t(/text-align: center[^>]*>\u2212\.25</.test(cor.html), true, "apa: numbers are centred, with a true minus sign");
	t(corLines[3], "B\tPearson's r\t-.25", "apa text: r row loses the zero, sign kept");
	// Correlation matrix with confidence intervals and JASP's significance flags
	var ciMatrix = _apaRender({
		title: "Pearson's Correlations",
		schema: { fields: [
			{ name: "var", title: "", type: "string" }, { name: "stat", title: "", type: "string" },
			{ name: "A", title: "A", type: "number", format: "sf:4;dp:3" }, { name: "B", title: "B", type: "number", format: "sf:4;dp:3" } ] },
		data: [
			{ var: "1. A", stat: "Pearson's r", A: "\u2014", B: "" }, { var: "", stat: "Lower 95% CI", A: "\u2014", B: "" }, { var: "", stat: "Upper 95% CI", A: "\u2014", B: "" },
			{ var: "2. B", stat: "Pearson's r", A: 0.2441, B: "\u2014" }, { var: "", stat: "Lower 95% CI", A: -0.1021, B: "\u2014" }, { var: "", stat: "Upper 95% CI", A: 0.5381, B: "\u2014" },
			{ var: "3. C", stat: "Pearson's r", A: 0.0702, B: -0.4703 }, { var: "", stat: "Lower 95% CI", A: -0.2751, B: -0.6972 }, { var: "", stat: "Upper 95% CI", A: 0.3991, B: -0.1561 }
		],
		footnotes: [ { symbol: "*", text: "p < .05, ** p < .01, *** p < .001" } ]
	});
	var ciLines = ciMatrix.text.split("\n");
	t(ciLines.slice(2).join("|"), "Variable\t1\t2|1. A\t—\t|2. B\t.24 [-.10, .54]\t—|3. C\t.07 [-.28, .40]\t-.47 [-.70, -.16]|Note. N = [add sample size]. Values in square brackets indicate the 95% confidence interval for each correlation.|*p < .05. **p < .01. ***p < .001.", "apa text: CIs in brackets under r, two decimals, one row per variable");
	t(ciMatrix.html.indexOf("[\u2212.10,&nbsp;.54]") !== -1 && ciMatrix.html.indexOf("[\u2212.70,&nbsp;\u2212.16]") !== -1, true, "apa: CI in brackets with true minus signs, kept on one line");

	var pRow = _apaRender({
		title: "P",
		schema: { fields: [ { name: "v", title: "", type: "string" }, { name: "p", title: "p", type: "pvalue", format: "dp:3;p:.001" } ] },
		data: [ { v: "x", p: 0.00001 } ],
		footnotes: []
	});
	t(pRow.html.indexOf("&lt;&nbsp;.001") !== -1, true, "apa: no line break inside \"< .001\"");
	t(pRow.text.split("\n")[3], "x\t< .001", "apa text: plain spaces in the text version");
	t(corLines[4], "B\tp\t.004", "apa text: p row is labelled p, 3 decimals, no leading zero");
	t(corLines[5], "C\tn\t40", "apa text: n rows as whole numbers");
	t(cor.html.indexOf("<i>Note.</i> General. Second general.<br>" + symbol(0) + " Specific.") !== -1, true, "apa: general note first, then specific notes");
	t(corLines[6] + "|" + corLines[7], "Note. General. Second general.|" + symbol(0) + " Specific.", "apa text: notes in order, each ending as a sentence");

	// Sentence-case headings, standard abbreviations, title case
	t(apaSentenceCase("Sum of Squares"), "Sum of squares", "apa: sentence case lowers later words");
	t(apaSentenceCase("Mean Difference"), "Mean difference", "apa: sentence case, two words");
	t(apaSentenceCase("Cohen's d"), "Cohen's d", "apa: sentence case keeps names");
	t(apaSentenceCase("Adjusted R²"), "Adjusted R²", "apa: sentence case keeps symbols");
	t(apaSentenceCase("Lower 95% CI"), "Lower 95% CI", "apa: sentence case keeps acronyms");
	t(apaSentenceCase("95% Confidence Interval"), "95% confidence interval", "apa: sentence case after a number");
	t(apaSentenceCase("Shapiro-Wilk Test"), "Shapiro-Wilk test", "apa: sentence case keeps hyphenated names");
	t(apaTitleCase("Test Of Equality Of Variances"), "Test of Equality of Variances", "apa: title case lowers short minor words");
	t(apaTitleCase("Of Mice And Men: A Study"), "Of Mice and Men: A Study", "apa: title case keeps the first word and the word after a colon");

	var anova = _apaRender({
		title: "ANOVA - Score",
		schema: { fields: [
			{ name: "c",  title: "Cases",          type: "string" },
			{ name: "ss", title: "Sum of Squares", type: "number", format: "sf:4;dp:3" },
			{ name: "df", title: "df",             type: "integer" },
			{ name: "m",  title: "Mean",           type: "number", format: "sf:4;dp:3" },
			{ name: "sd", title: "Std. Deviation", type: "number", format: "sf:4;dp:3" },
			{ name: "pc", title: "Share",          type: "number", format: "pc" },
			{ name: "sm", title: "Small",          type: "number", format: "sf:4;dp:3" }
		] },
		data: [ { c: "Group", ss: 433700, df: 1234, m: 12.345, sd: 2.5, pc: 0.2632, sm: 0.007 },
		        { c: "Residuals", ss: 1500.5, df: 2, m: 1, sd: 1, pc: 0.5, sm: 1.25 },
		        { c: "Total", ss: 1296000, df: 1236, m: 2, sd: 2, pc: 1, sm: 2 } ],
		footnotes: [ { symbol: "*", text: "p < .05" }, { symbol: 0, text: "Specific" }, { symbol: "<em>Note.</em>", text: "General" } ]
	});
	var anovaLines = anova.text.split("\n");
	t(anovaLines[2], "Cases\tSum of squares\tdf\tM\tSD\tShare\tSmall", "apa text: sentence-case headings and M, SD");
	t(anovaLines[3], "Group\t433,700.00\t1234\t12.35\t2.50\t26.32%\t0.007", "apa text: 2 decimals, commas in thousands but not df, % without a space, 3 decimals for a column of small values");
	t(anovaLines[4], "Residuals\t1,500.50\t2\t1.00\t1.00\t50.00%\t1.250", "apa text: second row");
	t(anova.html.indexOf("<i>M</i>") !== -1 && anova.html.indexOf("<i>SD</i>") !== -1, true, "apa: M and SD headings are italic");
	t(anovaLines[5], "Total\t1,296,000.00\t1236\t2.00\t2.00\t100.00%\t2.000", "apa text: large numbers written out with commas");
	t(anovaLines.slice(6).join("|"), "Note. N = 1,237. General.|" + symbol(0) + " Specific.|*p < .05.", "apa text: notes in APA order, probability notes last");

	t(apaTitleCase("Path coefficients"), "Path Coefficients", "apa: title case capitalises major words");
	t(apaTitleCase("Model Summary - sales"), "Model Summary - Sales", "apa: title case after a dash");
	t(apaTitleCase("Direct and indirect effects"), "Direct and Indirect Effects", "apa: title case keeps minor words low");

	var misc = _apaRender({
		title: "Chi-Squared tests",
		schema: { fields: [
			{ name: "c",  title: "",      type: "string" },
			{ name: "v",  title: "Value", type: "number", format: "sf:4;dp:3" },
			{ name: "df", title: "df",    type: "number", format: "sf:4;dp:3" },
			{ name: "a",  title: "Estimate", type: "number", format: "sf:4;dp:3", overTitle: "Cronbach's α (if item dropped)" }
		] },
		data: [ { c: "Χ²", v: 25.36, df: 1, a: 0.802 }, { c: "A ✻ B", v: 2, df: 42, a: 0.5 } ],
		footnotes: [ { symbol: "<em>Note.</em>", text: "Compared with group Treat ." } ]
	});
	var miscLines = misc.text.split("\n");
	t(miscLines[1], "Chi-Square Tests [describe what was measured]", "apa text: title in title case, chi-square not chi-squared");
	t(miscLines[4], "χ²\t25.36\t1\t.80", "apa text: lower-case chi, whole-number df without decimals, alpha under a spanning heading loses the zero");
	t(miscLines[5], "A × B\t2.00\t42\t.50", "apa text: × for interactions");
	t(miscLines[6], "Note. N = [add sample size]. Compared with group Treat.", "apa text: no space before a full stop in notes");

	// Variable-name labels in APA wording; abbreviations that can't be guessed are reported
	t(apaTidyLabel("FaceType", true).text, "Face type", "apa: PascalCase names split");
	t(apaTidyLabel("exam_score", true).text, "Exam score", "apa: underscores become spaces");
	t(apaTidyLabel("FramingClimate:Skepticism", true).text, "Framing climate × skepticism", "apa: colon interactions become ×");
	t(apaTidyLabel("Food as Reward", true).text, "Food as reward", "apa: row labels in sentence case");
	t(apaTidyLabel("1. sales", true).text, "1. Sales", "apa: numbered names capitalised");
	t(apaTidyLabel("McDonald's ω", true).text, "McDonald's ω", "apa: names left alone");
	t(apaTidyLabel("drp", true).unclear.join(), "drp", "apa: vowel-less abbreviations reported");
	t(apaTidyLabel("df", true).unclear.length + "|" + apaTidyLabel("df", true).text, "0|df", "apa: statistic symbols are not unclear names");
	t(apaTidyLabel("z-value", true).text, "z-value", "apa: a leading statistic stays lower case");
	t(_apaSentence("Maximum p -Ratio: based on a two-sided p -value,the odds"), "Maximum p-Ratio: based on a two-sided p-value, the odds.", "apa: note typos tidied");

	// p rows of a correlation matrix become asterisks; the lone statistic column goes
	var stars = _apaRender({
		title: "Pearson's Correlations",
		schema: { fields: [
			{ name: "v",  title: "Variable", type: "string" },
			{ name: "s",  title: "",         type: "string" },
			{ name: "a",  title: "sales",    type: "number", format: "dp:3" },
			{ name: "b",  title: "adverts",  type: "number", format: "dp:3" },
			{ name: "c",  title: "airplay",  type: "number", format: "dp:3" }
		] },
		data: [
			{ v: "1. sales",   s: "Pearson's r", a: "—", b: "", c: "" },
			{ v: "",           s: "p-value",     a: "—", b: "", c: "" },
			{ v: "2. adverts", s: "Pearson's r", a: 0.578, b: "—", c: "" },
			{ v: "",           s: "p-value",     a: 0.0001, b: "—", c: "" },
			{ v: "3. airplay", s: "Pearson's r", a: 0.102, b: 0.2, c: "—" },
			{ v: "",           s: "p-value",     a: 0.3, b: 0.02, c: "—" }
		],
		footnotes: []
	});
	var starLines = stars.text.split("\n");
	t(starLines[2], "Variable\t1\t2", "apa text: stars matrix headings, statistic column and last column gone");
	t(starLines[4], "2. Adverts\t.58***\t—", "apa text: r with asterisks instead of a p row");
	t(starLines[5], "3. Airplay\t.10\t.20*", "apa text: non-significant r without asterisks");
	t(starLines[7], "*p < .05. ***p < .001.", "apa text: probability note with the levels used");

	// Statistic heading for t tests, abbreviation note, to-do list
	var tt = _apaRender({
		title: "Independent Samples T-Test",
		schema: { fields: [
			{ name: "v",  title: "",          type: "string" },
			{ name: "tst", title: "Test",     type: "string" },
			{ name: "st", title: "Statistic", type: "number", format: "dp:3" },
			{ name: "lo", title: "Lower",     type: "number", format: "dp:3", overTitle: "95% CI" },
			{ name: "up", title: "Upper",     type: "number", format: "dp:3", overTitle: "95% CI" }
		] },
		data: [ { v: "drp", tst: "Student", st: -2.267, lo: -1, up: 1 }, { v: "", tst: "Welch", st: -2.311, lo: -1, up: 1 } ],
		footnotes: []
	});
	var ttLines = tt.text.split("\n");
	t(ttLines[3], "[Add heading]\tTest\tt\tLower\tUpper", "apa text: Statistic becomes t for Student and Welch rows");
	t(tt.html.indexOf("<i>t</i>") !== -1, true, "apa: t heading italic");
	t(ttLines[ttLines.length - 1], "Note. N = [add sample size]. CI = confidence interval.", "apa text: abbreviation explained in the note");
	t(tt.html.indexOf('background-color: #ffff00; mso-highlight: yellow">drp</span>') !== -1, true, "apa: unclear name highlighted");
	t(tt.todo.length, 4, "apa: to-do list has the unclear name, the missing heading, the title and N (no df given)");

	// Sample size from the analysis's other tables
	var mk = function (html) { var d = document.createElement("div"); d.innerHTML = html; return d.firstChild; };
	var groupDesc = mk("<table><thead><tr><th>Group Descriptives</th></tr><tr><th></th><th>Group</th><th>N</th><th>Mean</th></tr></thead><tbody><tr><td>drp</td><td>Control</td><td>23</td><td>41.5</td></tr><tr><td></td><td>Treat</td><td>21</td><td>51.5</td></tr></tbody></table>");
	var descr = mk("<table><thead><tr><th>Descriptive Statistics</th></tr><tr><th></th><th>sales</th><th>adverts</th></tr></thead><tbody><tr><td>Valid</td><td>200</td><td>200</td></tr><tr><td>Missing</td><td>0</td><td>0</td></tr></tbody></table>");
	var descrDiff = mk("<table><thead><tr><th>Descriptive Statistics</th></tr><tr><th></th><th>sales</th><th>adverts</th></tr></thead><tbody><tr><td>Valid</td><td>200</td><td>198</td></tr></tbody></table>");
	var lone = mk("<table><thead><tr><th>Coefficients</th></tr><tr><th>Model</th><th>t</th></tr></thead><tbody><tr><td>M1</td><td>2.1</td></tr></tbody></table>");
	t(apaSampleSize(lone, "Coefficients", [groupDesc]).n, 44, "apa: N summed over the groups of a descriptives table");
	t(apaSampleSize(lone, "Coefficients", [descr]).n, 200, "apa: N from the Valid row");
	var cellDesc = mk("<table><thead><tr><th>Descriptives - Attractiveness</th></tr><tr><th>FaceType</th><th>Alcohol</th><th>N</th></tr></thead><tbody><tr><td>0</td><td>Low</td><td>8</td></tr><tr><td></td><td>High</td><td>8</td></tr><tr><td>1</td><td>Low</td><td>8</td></tr><tr><td></td><td>High</td><td>8</td></tr></tbody></table>");
	t(apaSampleSize(lone, "ANOVA", [cellDesc]).n, 32, "apa: cells of one variable add up to N");
	t(apaSampleSize(lone, "Coefficients", [descrDiff]).varies, true, "apa: differing Ns are reported as differing");
	t(apaSampleSize(descr, "Descriptive Statistics", []).shown, true, "apa: no N note when the table shows it");
	t(JSON.stringify(apaSampleSize(lone, "Coefficients", [])), "{}", "apa: nothing known without sources");
	var untitled = mk("<table><thead><tr><th>Cases</th><th>df</th></tr></thead><tbody><tr><td>A</td><td>2</td></tr><tr><td>Residuals</td><td>45</td></tr></tbody></table>");
	t(apaSampleSize(lone, "Simple Main Effects", [{ table: untitled, title: "ANOVA - Score" }]).n, 48, "apa: other tables given with their titles");
	var fromData = buildAPATable(apaRenderTable(new JASPWidgets.table({ title: "Reliability", schema: { fields: [{ name: "a", title: "Estimate", type: "number", format: "dp:3" }] }, data: [{ a: 0.8 }], footnotes: [] })), { title: "Reliability", footnotes: [], dataSampleSize: { n: 2571 } }, 1);
	t(fromData.text.split("\n").pop(), "Note. N = 2,571.", "apa: N from the data when the tables don't say");
	var tbl1 = function (title, fields, rows, more) { return buildAPATable(apaRenderTable(new JASPWidgets.table({ title: title, schema: { fields: fields }, data: rows, footnotes: [] })), Object.assign({ title: title, footnotes: [] }, more || {}), 1); };
	var meta = tbl1("Meta-Analytic Estimates", [{ name: "a", title: "Estimate", type: "number", format: "dp:3" }], [{ a: 0.3 }], { dataSampleSize: { meta: { studies: 18, total: 2345 } } });
	t(meta.text.split("\n").pop(), "Note. Number of studies = 18, total N = 2,345.", "apa: meta-analysis counts studies, not people");
	var nothing = tbl1("Test results for x-bar chart", [{ name: "a", title: "Tests", type: "string" }], [{ a: "No test violations occurred." }]);
	t(nothing.todo.join("|").indexOf("sample size"), -1, "apa: a table without numbers needs no sample size");
	var coin = tbl1("Binomial Test", [{ name: "s", title: "Successes", type: "integer" }, { name: "f", title: "Failures", type: "integer" }], [{ s: 132, f: 868 }]);
	t(coin.text.split("\n").pop(), "Note. N = 1,000.", "apa: binomial summary N is successes plus failures");
	var shown = tbl1("Evaluation Summary", [{ name: "k", title: "", type: "string" }, { name: "v", title: "Value", type: "number", format: "dp:3" }], [{ k: "Sample size", v: 34 }]);
	t(shown.todo.join("|").indexOf("sample size"), -1, "apa: a Sample size row shows N");
	var ranged = buildAPATable(apaRenderTable(new JASPWidgets.table({ title: "T-Test", schema: { fields: [{ name: "a", title: "t", type: "number", format: "dp:3" }] }, data: [{ a: 0.8 }], footnotes: [] })), { title: "T-Test", footnotes: [], dataSampleSize: { range: { min: 8, max: 9 } } }, 1);
	t(ranged.text.split("\n").pop(), "Note. Ns range from 8 to 9 because of missing values.", "apa: a range of N when tests differ");
	t(ranged.todo.join("|").indexOf("sample size"), -1, "apa: a known range needs no to-do");
	// APA 7, 6.43: multilevel data give summary statistics for each level, so a mixed model's note names both
	var mixedN = tbl1("Fixed Effects Estimates", [{ name: "a", title: "Estimate", type: "number", format: "dp:3" }], [{ a: 0.3 }], { dataSampleSize: { n: 130, observations: 260, group: "subject" } });
	t(mixedN.text.split("\n").pop(), "Note. N = 130 participants (260 observations).", "apa: a mixed model's N gives participants and observations");
	var oneRowEach = tbl1("Fixed Effects Estimates", [{ name: "a", title: "Estimate", type: "number", format: "dp:3" }], [{ a: 0.3 }], { dataSampleSize: { n: 40, observations: 40 } });
	t(oneRowEach.text.split("\n").pop(), "Note. N = 40.", "apa: one observation per participant is a plain N");
	var anovaTable = mk("<table><thead><tr><th>ANOVA - Attractiveness</th></tr><tr><th>Cases</th><th>df</th><th>F</th></tr></thead><tbody><tr><td>FaceType</td><td>1</td><td>15.6</td></tr><tr><td>Alcohol</td><td>2</td><td>6.0</td></tr><tr><td>FaceType ✻ Alcohol</td><td>2</td><td>5.1</td></tr><tr><td>Residuals</td><td>42</td><td></td></tr></tbody></table>");
	var levene = mk("<table><thead><tr><th>Test for Equality of Variances (Levene's)</th></tr><tr><th>F</th><th>df1</th><th>df2</th></tr></thead><tbody><tr><td>0.70</td><td>5</td><td>42</td></tr></tbody></table>");
	t(apaSampleSize(anovaTable, "ANOVA - Attractiveness", []).n, 48, "apa: N from the df of a between-subjects ANOVA");
	t(apaSampleSize(levene, "Test for Equality of Variances (Levene's)", []).n, 48, "apa: N from Levene's df1 + df2 + 1");

	// n rows of a correlation matrix: one N in the note when they agree
	var nMatrix = _apaRender({
		title: "Pearson's Correlations",
		schema: { fields: [
			{ name: "v", title: "Variable", type: "string" },
			{ name: "s", title: "",         type: "string" },
			{ name: "a", title: "liking",   type: "number", format: "dp:3" },
			{ name: "b", title: "threat",   type: "number", format: "dp:3" }
		] },
		data: [
			{ v: "1. liking", s: "n",           a: "—", b: "" },
			{ v: "",          s: "Pearson's r", a: "—", b: "" },
			{ v: "2. threat", s: "n",           a: 34, b: "—" },
			{ v: "",          s: "Pearson's r", a: 0.244, b: "—" }
		],
		footnotes: []
	});
	var nLines = nMatrix.text.split("\n");
	t(nLines.slice(2, 5).join("|"), "Variable\t1|1. Liking\t—|2. Threat\t.24", "apa text: equal n rows removed, names kept, statistic column gone");
	t(nLines[5], "Note. N = 34.", "apa text: N from the matrix n rows");

	// Descriptive statistics: variables in rows, statistics across the top
	var descr = function (validB, missingB) {
		return _apaRender({
			title: "Descriptive Statistics",
			schema: { fields: [
				{ name: "s", title: "",        type: "string" },
				{ name: "a", title: "liking",  type: "number", format: "dp:3" },
				{ name: "b", title: "threat",  type: "number", format: "dp:3" }
			] },
			data: [
				{ s: "Valid",          a: 34, b: validB },
				{ s: "Missing",        a: 0,  b: missingB },
				{ s: "Mean",           a: 3.541, b: 3.951 },
				{ s: "Std. Deviation", a: 1.461, b: 1.709 }
			],
			footnotes: []
		}).text.split("\n");
	};
	var dEqual = descr(34, 0);
	t(dEqual.slice(2, 5).join("|"), "Variable\tM\tSD|Liking\t3.54\t1.46|Threat\t3.95\t1.71", "apa text: descriptives turned, Valid and Missing gone when equal");
	t(dEqual[5], "Note. N = 34.", "apa text: descriptives N in the note");
	var dDiff = descr(30, 4);
	t(dDiff[2], "Variable\tn\tMissing\tM\tSD", "apa text: descriptives keep n and Missing when they differ");
	t(dDiff[4], "Threat\t30\t4\t3.95\t1.71", "apa text: descriptives turned row");

	// Pairs and paths over three unheaded columns become one stub column
	var pairs = _apaRender({
		title: "Pearson's Correlations",
		schema: { fields: [
			{ name: "a", title: "", type: "string" }, { name: "s", title: "", type: "separator" }, { name: "b", title: "", type: "string" },
			{ name: "r", title: "Pearson's r", type: "number", format: "dp:3" },
			{ name: "lo", title: "Lower", type: "number", format: "dp:3", overTitle: "95% CI" },
			{ name: "up", title: "Upper", type: "number", format: "dp:3", overTitle: "95% CI" }
		] },
		data: [ { a: "Revise", s: "-", b: "Exam", r: 0.397, lo: 0.22, up: 0.548 }, { a: "Revise", s: "-", b: "Anxiety", r: -0.709, lo: -0.794, up: -0.598 } ],
		footnotes: []
	});
	var pairLines = pairs.text.split("\n");
	t(pairLines.slice(2, 6).join("|"), "\t\t95% CI\t|Variable pair\tr\tLower\tUpper|Revise – Exam\t.40\t.22\t.55|Revise – Anxiety\t-.71\t-.79\t-.60", "apa text: pairs merged under Variables");
	t(pairs.todo.join("|").indexOf("missing column headings"), -1, "apa: no heading to add after merging pairs");
	var paths = _apaRender({
		title: "Path Coefficients",
		schema: { fields: [
			{ name: "a", title: "", type: "string" }, { name: "s", title: "", type: "string" }, { name: "b", title: "", type: "string" },
			{ name: "e", title: "Estimate", type: "number", format: "dp:3" }
		] },
		data: [ { a: "Framing", s: "→", b: "Justification", e: -0.562 } ],
		footnotes: []
	});
	t(paths.text.split("\n").slice(2, 4).join("|"), "Path\tEstimate|Framing → Justification\t-0.56", "apa text: paths merged under Path");

	// Contingency tables: a statistic column with one label goes, with several it is headed
	var cont = function (labels) {
		return _apaRender({
			title: "Contingency Tables",
			schema: { fields: [
				{ name: "t", title: "Training", type: "string" }, { name: "s", title: "", type: "string" },
				{ name: "n", title: "No", type: "integer", overTitle: "Dance" }, { name: "y", title: "Yes", type: "integer", overTitle: "Dance" }
			] },
			data: [ { t: "Food", s: labels[0], n: 10, y: 28 }, { t: "Affection", s: labels[1], n: 114, y: 48 } ],
			footnotes: []
		}).text.split("\n");
	};
	t(cont(["Count", "Count"]).slice(2, 5).join("|"), "\tDance\t|Training\tNo\tYes|Food\t10\t28", "apa text: a Count-only column goes");
	t(cont(["Count", "Expected count"])[3], "Training\tStatistic\tNo\tYes", "apa text: several statistics are headed Statistic");
	t(cont(["Count", "Expected count"])[4], "Food\tCount\t10\t28", "apa text: counts as whole numbers");

	// "Variable" only when the entries are known variables
	var withVars = function (names) {
		return buildAPATable(apaRenderTable(new JASPWidgets.table({ title: "Test of Normality", schema: { fields: [
			{ name: "v", title: "", type: "string" }, { name: "w", title: "W", type: "number", format: "dp:3" } ] },
			data: [ { v: "FaceType", w: 0.9 }, { v: "exam_score", w: 0.8 } ], footnotes: [] })),
			{ title: "Test of Normality", footnotes: [], variableNames: names }, 1).text.split("\n")[2];
	};
	t(withVars(["FaceType", "exam_score", "other"]), "Variable\tW", "apa text: Variable heading when the entries are the analysis's variables");
	t(withVars(["FaceType"]), "[Add heading]\tW", "apa text: placeholder when one entry isn't a known variable");
	t(withVars(undefined), "[Add heading]\tW", "apa text: placeholder without variable names");

	var sw = function (title) {
		return _apaRender({ title: title, schema: { fields: [ { name: "v", title: "", type: "string" }, { name: "w", title: "W", type: "number", format: "dp:3" } ] },
			data: [ { v: "drp", w: 0.973 } ], footnotes: [] }).text.split("\n")[3];
	};
	t(sw("Test of Normality (Shapiro-Wilk)"), "drp\t.97", "apa text: Shapiro-Wilk W loses the zero");
	t(sw("Mann-Whitney U Test"), "drp\t0.97", "apa text: other W keeps it");

	var ci = _apaRender({
		title: "Conditional independence tests",
		schema: { fields: [
			{ name: "a", title: "", type: "string" }, { name: "s", title: "", type: "string" }, { name: "b", title: "", type: "string" },
			{ name: "bar", title: "", type: "string" }, { name: "c", title: "", type: "string" },
			{ name: "e", title: "Estimate", type: "number", format: "dp:3" } ] },
		data: [ { a: "Age", s: "⫫", b: "MoodDisturb", bar: "", c: "", e: -0.305 }, { a: "Age", s: "⫫", b: "Fatigue", bar: "|", c: "Memory", e: 0.1 } ],
		footnotes: []
	}).text.split("\n");
	t(ci.slice(2, 5).join("|"), "Variables\tEstimate|Age ⫫ Mood disturb\t-0.31|Age ⫫ Fatigue | Memory\t0.10", "apa text: conditioning set joins the pair");
	var paired = _apaRender({ title: "Paired Samples T-Test", schema: { fields: [
			{ name: "a", title: "Measure 1", type: "string" }, { name: "s", title: "", type: "separator" }, { name: "b", title: "Measure 2", type: "string" },
			{ name: "t", title: "t", type: "number", format: "dp:3" } ] },
		data: [ { a: "Moon", s: "-", b: "Other", t: 6.452 } ], footnotes: [] }).text.split("\n");
	t(paired.slice(2, 4).join("|"), "Measures\tt|Moon – Other\t6.45", "apa text: headed pairs become Measures");

	// Post hoc comparisons and confusion matrices
	var ph = _apaRender({ title: "Post Hoc Comparisons - Drink", schema: { fields: [
			{ name: "a", title: "", type: "string", combine: true }, { name: "b", title: "", type: "string" },
			{ name: "d", title: "Mean Difference", type: "number", format: "dp:3" } ] },
		data: [ { a: "Beer", b: "Wine", d: 3.5 }, { a: "Beer", b: "Water", d: 8.3 }, { a: "Wine", b: "Water", d: 4.8 } ], footnotes: [] }).text.split("\n");
	t(ph.slice(2, 6).join("|"), "Comparison\tMean difference|Beer \u2013 Wine\t3.50|Beer \u2013 Water\t8.30|Wine \u2013 Water\t4.80", "apa text: post hoc levels become one Comparison column");
	var cm = _apaRender({ title: "Confusion Matrix", schema: { fields: [
			{ name: "o", title: "", type: "string" }, { name: "c", title: "", type: "string" },
			{ name: "x", title: "No", type: "integer", overTitle: "Predicted" }, { name: "y", title: "Yes", type: "integer", overTitle: "Predicted" } ] },
		data: [ { o: "Observed", c: "No", x: 50, y: 5 }, { o: "", c: "Yes", x: 4, y: 41 } ], footnotes: [] }).text.split("\n");
	t(cm.slice(3, 5).join("|"), "Observed\tNo\tYes|No\t50\t5", "apa text: confusion matrix headed Observed");
	var hyp = _apaRender({ title: "Bain ANOVA", schema: { fields: [ { name: "h", title: "", type: "string" }, { name: "b", title: "BF.u", type: "number", format: "dp:3" } ] },
		data: [ { h: "H1", b: 2 }, { h: "Hu", b: 1 } ], footnotes: [] }).text.split("\n");
	t(hyp[2].split("\t")[0], "Hypothesis", "apa text: hypothesis rows headed Hypothesis");

	// Correlation matrix: numbered column headings, no last column of only dashes, CI rows lose the zero
	var matrix = _apaRender({
		title: "Pearson's Correlations",
		schema: { fields: [
			{ name: "v",  title: "Variable", type: "string" },
			{ name: "s",  title: "",         type: "string" },
			{ name: "a",  title: "sales",    type: "number", format: "dp:3" },
			{ name: "b",  title: "adverts",  type: "number", format: "dp:3" }
		] },
		data: [
			{ v: "1. sales",   s: "Pearson's r",  a: "—", b: "" },
			{ v: "",           s: "Lower 95% CI", a: "—", b: "" },
			{ v: "2. adverts", s: "Pearson's r",  a: 0.578,    b: "—" },
			{ v: "",           s: "Lower 95% CI", a: 0.4,      b: "—" }
		],
		footnotes: []
	});
	var matrixLines = matrix.text.split("\n");
	t(matrixLines[2], "Variable\tStatistic\t1", "apa text: matrix headings are the variable numbers, last column dropped, statistic column headed");
	t(matrixLines[5], "2. Adverts\tPearson's r\t.58", "apa text: matrix r value, 2 decimals, no zero, name capitalised");
	t(matrixLines[6], "\tLower 95% CI\t.40", "apa text: correlation CI loses the zero");
	var dropped = (matrix.changes || []).find(function (c) { return c.rule === "Last column left out"; });
	t(!!dropped && /Column 2 \(adverts\) is left out: it would only hold the dash for adverts against itself/.test(dropped.detail) && /its correlations with every other variable are in row 2\./.test(dropped.detail), true, "apa log: the dropped last column of a correlation matrix is named and explained");
}

function test_apaMixedDf() {
	_reset();
	var t = _assertEq;
	var apa = buildAPATable(apaRenderTable(new JASPWidgets.table({ title: "Independent Samples T-Test", schema: { fields: [
		{ name: "v", title: "", type: "string" }, { name: "test", title: "Test", type: "string" },
		{ name: "s", title: "Statistic", type: "number", format: "sf:4;dp:3" }, { name: "df", title: "df", type: "number", format: "sf:4;dp:3" },
		{ name: "p", title: "p", type: "pvalue", format: "dp:3;p:.001" } ] },
		data: [ { v: "drp", test: "Student", s: -2.267, df: 42, p: 0.028 }, { v: "", test: "Welch", s: -2.31, df: 37.855, p: 0.026 } ], footnotes: [] })),
		{ title: "Independent Samples T-Test", footnotes: [] }, 1);
	var lines = apa.text.split("\n");
	t(lines[3].split("\t")[3], "42", "apa: Student's whole df without decimals next to Welch's");
	t(lines[4].split("\t")[3], "37.86", "apa: Welch's df keeps its decimals");
}

function test_apaTableTitles() {
	_reset();
	var t = _assertEq;
	// A one-row table with JASP's title, and the analysis's kind and variable roles as the file saves them
	// (roles.__tests: the tests ticked in the saved options, as --json gives them)
	var build = function (title, analysisName, roles, variables) {
		var model = new JASPWidgets.table({ title: title, schema: { fields: [{ name: "a", title: "Estimate", type: "number", format: "dp:3" }] }, data: [{ a: 0.5 }], footnotes: [] });
		var tests = roles && roles.__tests;
		if (tests) { roles = Object.assign({}, roles); delete roles.__tests; }
		return buildAPATable(apaRenderTable(model), { title: title, footnotes: [], analysisName: analysisName, roles: roles, tests: tests, variableNames: variables, dataSampleSize: { n: 40 } }, 1);
	};
	var titleOf = function (apa) { return apa.text.split("\n")[1]; };
	var titleTodos = function (apa) { return apa.todo.filter(function (x) { return /title|names:|spell out/.test(x); }).join("|"); };
	var cases = [
		// [JASP title, analysis, roles, variables, title, title to-dos]
		["ANOVA - Attractiveness", "Anova", { dependent: ["Attractiveness"], fixedFactors: ["FaceType", "Alcohol"] }, ["Attractiveness", "FaceType", "Alcohol"],
			"Analysis of Variance of Attractiveness by Face Type and Alcohol", "", "ANOVA: outcome by factors, final"],
		["ANOVA - Attractiveness", "Anova", undefined, ["Attractiveness"],
			"Analysis of Variance of Attractiveness", "check the suggested title", "ANOVA without the roles: never final from the name after the dash"],
		["ANCOVA - libido", "Ancova", { dependent: ["libido"], fixedFactors: ["dose"], covariates: ["partnerLibido"] }, ["libido", "dose", "partnerLibido"],
			"Analysis of Covariance of Libido by Dose, Controlling for Partner Libido", "", "ANCOVA: the covariate controlled for; camel-case plain words are words"],
		["Post Hoc Comparisons - Pitch", "AnovaBayesian", { dependent: ["Height"], fixedFactors: ["Gender", "Pitch"] }, ["Height", "Gender", "Pitch"],
			"Post Hoc Comparisons of Height Between Pitch Levels", "", "post hoc: between the levels of the factor"],
		["Simple Main Effects - Alcohol", "Anova", { dependent: ["Attractiveness"], fixedFactors: ["FaceType", "Alcohol"], simpleMainEffectModeratorFactorOne: ["FaceType"] }, ["Attractiveness", "FaceType", "Alcohol"],
			"Simple Main Effects of Alcohol on Attractiveness at Each Level of Face Type", "", "simple main effects: at each level of the moderator"],
		["Polynomial Contrast - Friends", "Anova", { dependent: ["Score"], fixedFactors: ["Friends"] }, ["Score", "Friends"],
			"Polynomial Contrasts of Score Across Levels of Friends", "", "contrasts: the kind of contrast"],
		["Marginal Means - dose", "Ancova", { dependent: ["libido"], fixedFactors: ["dose"] }, ["libido", "dose"],
			"Estimated Marginal Means of Libido by Dose", "", "marginal means"],
		["Within Subjects Effects", "AnovaRepeatedMeasures", { repeatedMeasuresFactors: ["Drink", "Imagery"] }, ["beerpos"],
			"Within-Subjects Effects of Drink and Imagery on [what was measured]", "make the title describe the variables", "repeated measures: the file doesn't name what was measured"],
		["Test of Sphericity", "AnovaRepeatedMeasures", { repeatedMeasuresFactors: ["Drink", "Imagery"] }, [],
			"Mauchly's Test of Sphericity for Drink and Imagery", "", "sphericity"],
		["Test for Equality of Variances (Levene's)", "Anova", { dependent: ["Score"], fixedFactors: ["Group"] }, ["Score", "Group"],
			"Levene's Test of Equality of Variances for Score", "", "Levene's test"],
		["Independent Samples T-Test", "TTestIndependentSamples", { dependent: ["Mischief"], group: ["Cloak"], __tests: ["student"] }, ["Mischief", "Cloak"],
			"Independent-Samples t Test Comparing Mischief Between Cloak Groups", "", "independent-samples t test, hyphenated"],
		["Independent Samples T-Test", "TTestIndependentSamples", { dependent: ["Score"], group: ["group"], __tests: ["student", "welch"] }, ["Score", "group"],
			"Independent-Samples t Test Comparing Score Between Groups", "", "a factor called group: not 'Group Groups'"],
		["Paired Samples T-Test", "TTestPairedSamples", { pairs: ["Moon", "Other"], __tests: ["student"] }, ["Moon", "Other"],
			"Paired-Samples t Test Comparing Moon and Other", "", "paired-samples t test"],
		["One Sample T-Test", "TTestOneSample", { dependent: ["Reaction Time"], __tests: ["student"] }, ["Reaction Time"],
			"One-Sample t Test of Reaction Time", "", "one-sample t test"],
		["One Sample T-Test", "TTestOneSample", { dependent: ["Difference"], __tests: ["student"] }, ["Difference"],
			"One-Sample t Test of Difference", "check the suggested title", "a vague name ('Difference') is to check"],
		["Group Descriptives", "TTestIndependentSamples", { dependent: ["Mischief"], group: ["Cloak"] }, ["Mischief", "Cloak"],
			"Means and Standard Deviations of Mischief by Cloak", "", "a t test's descriptives"],
		["Coefficients", "RegressionLinear", { dependent: ["sales"], covariates: ["adverts"] }, ["sales", "adverts"],
			"Regression Coefficients for Adverts Predicting Sales", "", "regression coefficients"],
		["Model Summary - sales", "RegressionLinear", { dependent: ["sales"], covariates: ["adverts", "airplay", "attract"] }, ["sales", "adverts", "airplay", "attract"],
			"Fit of the Regression Models Predicting Sales", "", "model summary"],
		["ANOVA", "RegressionLinear", { dependent: ["sales"], covariates: ["adverts"] }, ["sales", "adverts"],
			"Analysis of Variance for the Regression Predicting Sales", "", "a regression's ANOVA"],
		["Pearson's Correlations", "Correlation", { variables: ["Revise", "Exam", "Anxiety"] }, ["Revise", "Exam", "Anxiety"],
			"Correlations Among Revise, Exam, and Anxiety", "", "correlations: the serial comma"],
		["Pearson's Correlations", "Correlation", { variables: ["Position", "Creativity"] }, ["Position", "Creativity"],
			"Correlation Between Position and Creativity", "", "one correlation"],
		["Pearson's Correlations", "Correlation", { variables: ["A1", "A2", "A3", "A4", "A5"] }, ["A1", "A2", "A3", "A4", "A5"],
			"Correlations Among the Study Variables", "check the suggested title", "more than four variables: not listed, to check"],
		["Descriptive Statistics", "Descriptives", { variables: ["sales", "adverts", "airplay"] }, ["sales", "adverts", "airplay"],
			"Descriptive Statistics for Sales, Adverts, and Airplay", "", "descriptives: the serial comma"],
		["Descriptive Statistics", "Descriptives", { variables: ["Sleep Gain"], splitBy: ["group"] }, ["Sleep Gain", "group"],
			"Descriptive Statistics for Sleep Gain by Group", "", "descriptives split by a variable"],
		["Descriptive Statistics", "Descriptives", { variables: ["extra"], splitBy: ["group"] }, ["extra", "group"],
			"Descriptive Statistics for Extra by Group", "check the suggested title", "'extra' alone says too little: to check, written as the table's rows write it (#104)"],
		// the re-audit's cases (#103)
		["Descriptives", "RegressionLinear", { dependent: ["sales"], covariates: ["adverts", "airplay", "attract"] }, ["sales", "adverts", "airplay", "attract"],
			"Descriptive Statistics for Sales, Adverts, Airplay, and Attract", "", "a regression's descriptives name the outcome and the predictors"],
		["Descriptives", "RegressionLinear", { dependent: ["sales"], covariates: ["adverts", "airplay", "attract", "image"] }, ["sales", "adverts", "airplay", "attract", "image"],
			"Descriptive Statistics for the Study Variables", "check the suggested title", "a regression's descriptives with more than four variables"],
		["Descriptive Statistics", "BainAnovaBayesian", { dependent: ["Score"], fixedFactors: ["Site"] }, ["Score", "Site"],
			"Descriptive Statistics for Score", "check the suggested title", "descriptives outside the Descriptives analysis are to check"],
		["One-way ANOVA", "CircularStatisticsMultipleSampleTests", { dependent: ["WindDirection"], fixedFactors: ["Month"] }, ["WindDirection", "Month"],
			"Tests of the Difference in Wind Direction Between Month Groups", "check the suggested title", "circular statistics' 'One-way ANOVA' is no analysis of variance"],
		["Circular Descriptives", "CircularStatisticsDescriptives", { variables: ["WindDirection"], splitVariable: ["Month"] }, ["WindDirection", "Month"],
			"Circular Descriptive Statistics for Wind Direction by Month", "", "circular descriptives by the split"],
		["Contingency Tables", "ContingencyTables", { rows: ["Training"], columns: ["Dance"], layers: ["Layer 1", "Animal"] }, ["Training", "Dance", "Animal"],
			"Frequencies of Training by Dance for Each Level of Animal", "", "a layer is named"],
		["Chi-Squared Tests", "ContingencyTables", { rows: ["Training", "Reward"], columns: ["Dance"] }, ["Training", "Reward", "Dance"],
			"Chi-Square Test of the Association Between Training and Reward and Dance", "check the suggested title", "several row variables: to check"],
		["ANCOVA - Score", "Ancova", { dependent: ["Score"], fixedFactors: ["Group"], covariates: ["Age", "Income", "Height", "Weight", "Anxiety"] }, ["Score", "Group", "Age", "Income", "Height", "Weight", "Anxiety"],
			"Analysis of Covariance of Score by Group, Controlling for the Covariates", "check the suggested title", "five covariates: never 'Controlling for null'"],
		["Kruskal-Wallis Test", "Anova", { dependent: ["Score"], fixedFactors: ["Gender", "Group"], kruskalWallisFactors: ["Group"] }, ["Score", "Gender", "Group"],
			"Kruskal-Wallis Test of Score by Group", "", "Kruskal-Wallis by its own factors"],
		["Post Hoc Comparisons - Gender \u273B Group", "Anova", { dependent: ["Score"], fixedFactors: ["Gender", "Group"] }, ["Score", "Gender", "Group"],
			"Post Hoc Comparisons of Score Between Levels of the Gender × Group Interaction", "", "an interaction in words"],
		["Marginal Means - Gender \u273B Group", "Anova", { dependent: ["Score"], fixedFactors: ["Gender", "Group"] }, ["Score", "Gender", "Group"],
			"Estimated Marginal Means of Score by Gender and Group", "", "marginal means of an interaction"],
		["Paired Samples T-Test", "TTestPairedSamples", { pairs: ["Pre", "Post", "Before", "After"], __tests: ["student"] }, ["Pre", "Post", "Before", "After"],
			"Paired-Samples t Test Comparing Pre, Post, Before, and After", "check the suggested title|write out or explain these names: Pre, Post", "several pairs: to check"],
		["Simple Main Effects - Alcohol", "Anova", { dependent: ["Attractiveness"], fixedFactors: ["FaceType", "Alcohol", "Gender"], simpleMainEffectModeratorFactorOne: ["FaceType"], simpleMainEffectModeratorFactorTwo: ["Gender"] }, ["Attractiveness", "FaceType", "Alcohol", "Gender"],
			"Simple Main Effects of Alcohol on Attractiveness at Each Combination of Face Type and Gender", "", "two moderators"],
		["Model Comparison", "AncovaBayesian", { dependent: ["Score"], fixedFactors: ["Group"], covariates: ["Age"] }, ["Score", "Group", "Age"],
			"Comparison of Bayesian Analysis of Covariance Models of Score", "check the suggested title", "Bayesian ANCOVA: covariance, to check"],
		["Independent Samples T-Test", "TTestIndependentSamples", { dependent: ["Mischief"], group: ["Cloak"], __tests: ["mannWhitneyU"] }, ["Mischief", "Cloak"],
			"Mann-Whitney U Test Comparing Mischief Between Cloak Groups", "", "only Mann-Whitney ticked: no 't Test'"],
		["Independent Samples T-Test", "TTestIndependentSamples", { dependent: ["Mischief"], group: ["Cloak"], __tests: ["student", "mannWhitneyU"] }, ["Mischief", "Cloak"],
			"Independent-Samples t Test and Mann-Whitney U Test Comparing Mischief Between Cloak Groups", "", "both tests ticked: both named"],
		["Paired Samples T-Test", "TTestPairedSamples", { pairs: ["Moon", "Other"], __tests: ["wilcoxon"] }, ["Moon", "Other"],
			"Wilcoxon Signed-Rank Test Comparing Moon and Other", "", "only Wilcoxon ticked"],
		["One Sample T-Test", "TTestOneSample", { dependent: ["Reaction Time"], __tests: ["zTest"] }, ["Reaction Time"],
			"One-Sample z Test of Reaction Time", "", "only the z test ticked"],
		["Independent Samples T-Test", "TTestIndependentSamples", { dependent: ["Mischief"], group: ["Cloak"] }, ["Mischief", "Cloak"],
			"Independent-Samples t Test Comparing Mischief Between Cloak Groups", "check the suggested title", "without the ticked tests the name is to check"],
		["Between Subjects Effects", "AnovaRepeatedMeasures", { repeatedMeasuresFactors: ["Drink"] }, [],
			"Between-Subjects Error Term for [what was measured]", "make the title describe the variables", "no between-subjects factor: the error term"],
		["Frequencies for Gender", "Descriptives", { variables: ["Gender"] }, ["Gender"],
			"Frequency of Each Gender Category", "", "a frequency table"],
		["Contingency Tables", "ContingencyTables", { rows: ["Training"], columns: ["Dance"] }, ["Training", "Dance"],
			"Frequencies of Training by Dance", "", "a contingency table"],
		["Chi-Squared Tests", "ContingencyTables", { rows: ["Training"], columns: ["Dance"] }, ["Training", "Dance"],
			"Chi-Square Test of the Association Between Training and Dance", "", "chi-square, not chi-squared"],
		["Table 1. Evaluation Summary", "auditBayesianEvaluation", {}, [],
			"Sample Results and Upper Bound on the Misstatement", "check the suggested title", "JASP's own 'Table 1.' is dropped"],
		["Bain ANOVA", "BainAnovaBayesian", { dependent: ["postnumb"], fixedFactors: ["site"] }, ["postnumb", "site"],
			"Bayesian Informative Hypothesis Evaluation for postnumb", "check the suggested title|write out or explain these names: postnumb", "no package names ('Bain')"],
		["Descriptives", "TTestIndependentSamples", { dependent: ["drp"], group: ["group"] }, ["drp", "group"],
			"Means and Standard Deviations of drp by Group", "check the suggested title|write out or explain these names: drp", "a coded name stays as written, with the write-out to-do"],
		["ANOVA - len", "Anova", { dependent: ["len"], fixedFactors: ["supp", "dose"] }, ["len", "supp", "dose"],
			"Analysis of Variance of len by supp and Dose", "check the suggested title|write out or explain these names: len, supp", "lower-case codes stay as written; plain words get title case"],
		["Model Summary: K-Nearest Neighbors (KNN) Classification", "mlClassificationKnn", { target: ["Churn"] }, ["Churn"],
			"Fit of the K-Nearest Neighbors (KNN) Classification Model Predicting Churn", "check the suggested title|spell out KNN in the title, or explain it in the note", "an abbreviation the note can't write out"],
		["Spearman's Correlations", "Correlation", { variables: ["Revise", "Exam", "Anxiety"] }, ["Revise", "Exam", "Anxiety"],
			"Spearman's Rank Correlations Among Revise, Exam, and Anxiety", "", "a matrix of Spearman's rho says so: the table doesn't"],
		["Kendall's Tau Correlations", "Correlation", { variables: ["Revise", "Exam"] }, ["Revise", "Exam"],
			"Kendall's Tau Correlation Between Revise and Exam", "", "Kendall's tau"],
		["Bayesian Kendall's Tau Correlations", "CorrelationBayesian", { variables: ["Revise", "Exam", "Anxiety"] }, ["Revise", "Exam", "Anxiety"],
			"Bayesian Kendall's Tau Correlations Among Revise, Exam, and Anxiety", "", "Bayesian Kendall's tau"],
		["Pearson's Partial Correlations", "Correlation", { variables: ["Revise", "Exam"], partialOutVariables: ["Anxiety"] }, ["Revise", "Exam", "Anxiety"],
			"Partial Correlation Between Revise and Exam, Controlling for Anxiety", "", "a partial correlation says what it controls for"],
		["Group A vs B", "Unknown", {}, [],
			"Group A vs. B [describe what was measured]", "make the title describe the variables", "vs. with its full stop; an unknown table asks for the variables"]
	];
	for (var c of cases) {
		var apa = build(c[0], c[1], c[2], c[3]);
		t(titleOf(apa) + " | " + titleTodos(apa), c[4] + " | " + c[5], "table titles: " + c[6]);
		// a final title is not highlighted; a suggested one is, as a whole
		if (c[5] === "")
			t(/<i>[^<]*<\/i>/.test(apa.html.split("</p>")[1] + "</p>") && apa.html.indexOf(">" + c[4] + "<") !== -1, true, "table titles: a final title is plain italics (" + c[6] + ")");
	}
	// a known abbreviation the title keeps is written out in the note (APA 7, 7.14)
	var anovaTable = build("ANOVA Results", "Unknown", {}, []);
	t(/ANOVA = analysis of variance/.test(anovaTable.text), true, "table titles: ANOVA in a title is written out in the note");
	// JASP's " - " is never a finished title
	t(titleTodos(build("Descriptives - AveragePleasantness", "Unknown", {}, [])) !== "", true, "table titles: a JASP name with a dash always has a title to-do");
	// two tables with one title: both say how they differ
	var one = build("Coefficients", "RegressionLinear", { dependent: ["sales"], covariates: ["adverts"] }, ["sales", "adverts"]);
	var twin = apaTableTitleDiffers(one, 4);
	t(twin.todo.indexOf("make the title differ from Table 4's") !== -1 && /\[say how it differs from Table 4\]$/.test(titleOf(twin)) && one.todo.length === 0, true, "table titles: a duplicate title gets a to-do, on a copy");
	t(apaTableTitleDiffers(twin, 4).todo.length === twin.todo.length, true, "table titles: the duplicate to-do is added once");
	// names that are words, and names that are codes (#102)
	var plainNames = ["group", "sales", "dose", "site", "Box Office ($M)", "Growth (%)", "partnerLibido", "Heart Rate", "Department of employment at time of survey", "LoveForPartner"];
	var codes = ["ablat", "drp", "rel_len", "RelLen", "FinalE", "PClass", "MWCount", "q1_tot", "Normal100", "BMI", "hse", "TwoYrRecidivism"];
	t(plainNames.filter(_apaCodedName).join(", "), "", "coded names: plain words, also with $ and %, are not codes");
	t(codes.filter(function (n) { return !_apaCodedName(n); }).join(", "), "", "coded names: codes are codes");
}

function test_apaGroupsAndNotes() {
	_reset();
	var t = _assertEq;
	var apa = buildAPATable(apaRenderTable(new JASPWidgets.table({ title: "Group Descriptives", schema: { fields: [
		{ name: "v", title: "", type: "string" }, { name: "g", title: "Group", type: "string" }, { name: "n", title: "N", type: "integer" },
		{ name: "m", title: "Mean", type: "number", format: "sf:4;dp:3" } ] },
		data: [ { v: "drp", g: "Control", n: 23, m: 41.52 }, { v: "", g: "Treat", n: 21, m: 51.48 } ],
		footnotes: [ { symbol: "<em>Note.</em>", text: "For all tests, group <em> Control </em> is less than group <em> Treat </em>." } ] })),
		{ title: "Group Descriptives", footnotes: [ { symbol: "<em>Note.</em>", text: "For all tests, group <em> Control </em> is less than group <em> Treat </em>." } ] }, 1);
	var lines = apa.text.split("\n");
	t(lines[2].split("\t")[2], "n", "apa: group sizes are n");
	t(/group Treat\.$/.test(lines.filter(function (l) { return /^Note\./.test(l); })[0]), true, "apa: no space before the full stop after an italic word");
}

function test_apaChangeLog() {
	_reset();
	var t = _assertEq;
	var model = new JASPWidgets.table({
		title: "Descriptives",
		schema: { fields: [
			{ name: "v",  title: "",               type: "string" },
			{ name: "sd", title: "Std. Deviation", type: "number", format: "sf:4;dp:3" },
			{ name: "p",  title: "p",              type: "pvalue", format: "dp:3;p:.001" },
			{ name: "x",  title: "Sum of Squares", type: "number", format: "dp:3" },
			{ name: "r",  title: "r",              type: "number", format: "dp:3" }
		] },
		data: [ { v: "Score", sd: 1.23456, p: 0.0228, x: 12345.678, r: 0.452 } ],
		footnotes: [ "Some note" ]
	});
	var shown = new JASPWidgets.tablePrimitive({ model: model });
	shown.render();
	var apa = buildAPATable(apaRenderTable(model), { title: "Descriptives", footnotes: ["Some note"], shownTable: shown.$el.find("table").get(0) }, 1);
	var rule = function (name) { return apa.changes.find(function (c) { return c.rule === name; }); };
	var has = function (name, from, to) { var c = rule(name); return !!c && c.examples.some(function (e) { return e.from === from && e.to === to; }); };

	t(Array.isArray(apa.changes) && apa.changes.length > 0, true, "apa log: changes listed");
	t(apa.changes.every(function (c) { return c.rule && c.detail; }), true, "apa log: every change has a rule and a reason");
	t(has("Decimals", "1.235", "1.23"), true, "apa log: decimals against the table as shown");
	t(has("Abbreviations", "Std. Deviation", "SD"), true, "apa log: abbreviation from and to");
	t(has("Sentence case", "Sum of Squares", "Sum of squares"), true, "apa log: sentence case from and to");
	t(has("Italic symbols", "SD", "<i>SD</i>"), true, "apa log: italics show as markup");
	t(has("Leading zeros", "0.45", ".45"), true, "apa log: leading zero dropped");
	t(has("Number format", "12345.68", "12,345.68"), true, "apa log: thousands separator");
	t(has("Column headings", "", "<mark>[Add heading]</mark>"), true, "apa log: placeholder heading marked");
	t(!!rule("Title above the table") && !!rule("Lines and type") && !!rule("Title"), true, "apa log: fixed layout rules listed");
	t(rule("Note").examples[0].from, "Some note", "apa log: note from JASP's footnote");
	t(!rule("Correlation matrix") && !rule("Missing values"), true, "apa log: rules that changed nothing are left out");
	t(apa.changes.every(function (c) { return c.examples.every(function (e) { return !/style=|data-apa-todo|class=/.test(e.from + e.to); }); }), true, "apa log: examples carry no styles or helpers");
	t(rule("Abbreviations").cells, 1, "apa log: counts changed cells");
}

// ========== Figures: plotmath, dashed lines and the redraw's to-dos ==========
function test_apaFigurePlotmath() {
	_reset();
	var t = _assertEq;
	var image = { src: "data:image/png;base64,AAAA", widthIn: 5, heightIn: 3.75 };

	// plotmath as the reader sees it (#60, #61)
	t(_apaPlotmathText('sigma[1]^2 ~ "Value"'), "σ₁² Value", "plotmath: subscript and superscript of a Greek letter");
	t(_apaPlotmathText("tau^{2}"), "τ²", "plotmath: a braced power");
	t(_apaPlotmathText('paste("Effect Size", ~delta)'), "Effect Size δ", "plotmath: plain Greek letters as before");
	t(_apaPlotmathText("frac(a, b)"), null, "plotmath: what only R can draw stays null");
	t(_apaPlotmathScripts("BF['+'][0]"), "BF₊₀", "plotmath: quoted subscripts");
	t(_apaPlotmathScripts("Beta(1, 1) and beta"), "Beta(1, 1) and beta", "plotmath: names without a script stay words");
	t(_apaPlotmathScripts("y[ij]^q"), "y[ij]^q", "plotmath: scripts Unicode can't write are left as they are");
	t(_apaPlotmathScripts("sigma[theta]"), "sigma[theta]", "plotmath: a Greek letter as a script is left as it is");
	t(_apaPlotmathScripts("y[ij]"), "yᵢⱼ", "plotmath: letter subscripts Unicode has");
	t(_apaPowersOfTen("BF[1][0] == 6.22 %*% 10^{44}"), "BF[1][0] == 6.22 × 10⁴⁴", "plotmath: a power of ten");
	t(_apaPowersOfTen("1.61 %*% 10^-45"), "1.61 × 10⁻⁴⁵", "plotmath: a negative power of ten with a true minus");
	t(_apaPowersOfTen("10^{44} and 5%"), "10^{44} and 5%", "plotmath: other text with % or ^ stays");

	// a profile likelihood plot: the title in the plot's own notation, its dotted reference lines asked about (#60)
	var profile = { panels: 1, plots: [{ geoms: ["GeomJaspLine", "GeomLine", "GeomPoint"], dashedLines: ["GeomLine"], x: "sigma[1]^2 ~ \"Value\"", y: "Log-Likelihood" }] };
	var prof = buildAPAFigure({ title: "Profile Plot for sigma[1]^2", containerTitles: ["Profile Likelihood Plot"], plotName: "profileLikelihoodPlot_plot1",
		analysisName: "ClassicalMetaAnalysisMultilevelMultivariate", options: {}, facts: profile, variables: [], image: image }, 1);
	t(prof.title.indexOf("σ₁²") !== -1 && prof.title.indexOf("sigma") === -1, true, "figure: plotmath in JASP's title written as in the plot");
	t(prof.todo.indexOf("say what the dashed or dotted lines show") !== -1, true, "figure: dashed reference lines drawn as plain lines get a to-do");
	t(prof.html.indexOf("[say what the dashed or dotted lines show]") !== -1, true, "figure: the dashed-lines to-do is highlighted in the note");
	var vline = { panels: 1, plots: [{ geoms: ["GeomLine", "GeomVline"], dashedLines: ["GeomVline"], x: "Score", y: "Density" }] };
	var dashedOnly = buildAPAFigure({ title: "Density of Score", plotName: "p", analysisName: "Other", options: {}, facts: vline, variables: ["Score"], image: image }, 1);
	t(dashedOnly.todo.indexOf("say what the dashed or dotted lines show") !== -1 && dashedOnly.todo.indexOf("say what the lines show") === -1, true,
		"figure: a reference line that is dashed is asked about once");
	var solid = { panels: 1, plots: [{ geoms: ["GeomLine", "GeomVline", "GeomHline"], dashedLines: ["GeomHline"], x: "Score", y: "Density" }] };
	var both = buildAPAFigure({ title: "Density of Score", plotName: "p", analysisName: "Other", options: {}, facts: solid, variables: ["Score"], image: image }, 1);
	t(both.todo.indexOf("say what the dashed or dotted lines show") !== -1 && both.todo.indexOf("say what the lines show") !== -1, true,
		"figure: solid reference lines beside dashed ones keep their own to-do");
	var explained = buildAPAFigure({ title: "Mean of Score", plotName: "descriptivesPlot", analysisName: "TTestOneSample", options: { testValue: 0 },
		facts: { panels: 1, plots: [{ geoms: ["GeomPoint", "GeomErrorbar", "GeomHline"], dashedLines: ["GeomHline"], x: "", y: "Score" }] }, variables: ["Score"], image: image }, 1);
	t(explained.todo.indexOf("say what the dashed or dotted lines show"), -1, "figure: a dashed line the note explains needs no to-do");
	t(prof.imageTodo.length, 0, "figure: no picture to-dos without facts.todos");

	// to-dos only the redraw can see (facts.todos): in the to-do list and as a reminder above the picture
	var wide = "shorten the panel heading “Posttreatment” or make the figure wider: at 8 pt it is wider than its panel";
	var colour = "the 5 condition groups are told apart by colour alone (their fills can't all be 3:1 apart): label them in the figure or add patterns";
	var redraw = buildAPAFigure({ title: "Mean Score by Condition", plotName: "p", analysisName: "Anova", options: {}, variables: ["Score", "Condition"], image: image,
		facts: { panels: 1, plots: [{ geoms: ["GeomCol"], x: "Condition", y: "Score" }], todos: [wide, colour, wide] } }, 1);
	t(redraw.todo.filter(function (x) { return x === wide; }).length === 1 && redraw.todo.indexOf(colour) !== -1, true, "figure: the redraw's to-dos join the list once each");
	t(redraw.imageTodo.length === 2 && redraw.imageTodo[0] === wide, true, "figure: the redraw's to-dos are listed as picture to-dos");
	var at = redraw.html.indexOf("[Shorten the panel heading “Posttreatment”"), img = redraw.html.indexOf("<img");
	t(at !== -1 && at < img && redraw.html.indexOf("[The 5 condition groups are told apart") < img, true, "figure: each picture to-do is a reminder above the picture");
	t(redraw.text.indexOf("Shorten") === -1, true, "figure: the reminders stay out of the plain text, as the page-width ones do");
	var single = buildAPAFigure({ title: "Mean Score by Condition", plotName: "p", analysisName: "Anova", options: {}, variables: ["Score", "Condition"], image: image,
		facts: { panels: 1, plots: [{ geoms: ["GeomCol"], x: "Condition", y: "Score" }], todos: colour } }, 1);
	t(single.imageTodo.length, 1, "figure: a single to-do from R (not an array) still counts");

	// numbers times a power of ten in the plot's text (#61): never raw in the note
	var bf = buildAPAFigure({ title: "", containerTitles: ["Prior and Posterior"], plotName: "priorPosteriorPlot", analysisName: "BinomialTestBayesian", options: {}, variables: ["Outcome"], image: image,
		facts: { panels: 2, panelLetters: ["A", "B"], panelHeadings: ["Prior Based on 1 %*% 10^{3} Draws", "Posterior Based on 1 %*% 10^{3} Draws"],
			plots: [{ geoms: ["GeomLine"], text: ["BF[1][0] == 6.22 %*% 10^{44}"], x: "Population proportion", y: "Density" }, { geoms: ["GeomLine"], x: "Population proportion", y: "Density" }] } }, 1);
	t(bf.html.indexOf("%*%") === -1 && bf.text.indexOf("%*%") === -1, true, "figure: no raw plotmath power in the figure");
	t(bf.html.indexOf("Panel A: Prior Based on 1 × 10³ Draws.") !== -1, true, "figure: a power of ten in a panel heading quoted in the note");
	t(bf.html.indexOf("BF₁₀ = Bayes factor") !== -1, true, "figure: the Bayes factor in the plot's text is still written out");
}

// ========== _apaPlain, _apaLabel and _apaCellHtml: fast paths give the parsed result ==========
function test_apaPlainFast() {
	_reset();
	var t = _assertEq;
	var parsed = function (html) {
		var template = document.createElement("template");
		template.innerHTML = html;
		return template.content.textContent.replace(/ /g, " ").replace(/\s+/g, " ").trim();
	};
	var samples = ["  Mean  Score\n", "Cohen's d", "a b", "x\u0000y", "p<sub>bonf</sub>", "R &amp; D", "&lt;b&gt;", "5 < 6", "Tom & Jerry", "a\r\nb", "", " x "];
	t(samples.every(function (h) { return _apaPlain(h) === parsed(h); }), true, "_apaPlain: text without markup gives what parsing gives");
	t(samples.every(function (h) { return _apaPlain(h) === parsed(h); }), true, "_apaPlain: the cached results are the same the second time");
	t(_apaPlain(null) + "|" + _apaPlain(undefined) + "|" + _apaPlain(12), "||12", "_apaPlain: null, undefined and numbers");
	t(_apaPlain('<img src="x" onerror="alert(1)">Title'), "Title", "_apaPlain: markup is still parsed inertly");
	for (var k = 0; k < apaPlainCacheSize + 10; k++)
		_apaPlain("<i>" + k + "</i>");
	t(apaPlainCache.size <= apaPlainCacheSize, true, "_apaPlain: the cache stays bounded");
	t(_apaPlain("<i>7</i>"), "7", "_apaPlain: right after the cache was emptied");

	var cell = document.createElement("td");
	cell.innerHTML = "<i>p</i><sub>bonf</sub> ᵃ";
	t(_apaLabel(cell), "p", "_apaLabel: subscripts and footnote letters left out");
	t(cell.innerHTML, "<i>p</i><sub>bonf</sub>&nbsp;ᵃ", "_apaLabel: the cell itself is unchanged");
	cell.innerHTML = " Mean ";
	t(_apaLabel(cell), "Mean", "_apaLabel: a cell of text only");

	var slow = function (c) {
		// _apaCellHtml's own path, through a copy of the cell
		var copy = c.cloneNode(true);
		return copy.innerHTML.replace(/&nbsp;| | | /g, " ").replace(/\s+/g, " ").trim();
	};
	var texts = ["5 < 6 & 7 > 2", "a b c d", "  x  ", "&nbsp; as text"];
	t(texts.every(function (x) { var c = document.createElement("td"); c.textContent = x; return _apaCellHtml(c) === slow(c); }), true, "_apaCellHtml: a cell of text only is written as innerHTML writes it");
	var twoTexts = document.createElement("td");
	twoTexts.append("a < b", " & c\u00a0");
	t(_apaCellHtml(twoTexts) === slow(twoTexts) && _apaCellHtml(document.createElement("td")) === "", true, "_apaCellHtml: two text nodes and an empty cell");
}

// ========== Figure sweep fixes (#81 to #92) ==========
function test_apaFigureSweep() {
	_reset();
	var t = _assertEq;
	var image = { src: "data:image/png;base64,AAAA", widthIn: 5, heightIn: 3.75 };
	var noteOf = function (f) { return f.text.split("\n").filter(function (l) { return /^Note\./.test(l); }).join(" "); };

	// #81: a heading that repeats the plot's title is said once
	var path = buildAPAFigure({ title: "Path Diagram", containerTitles: ["Path Diagram"], plotName: "pathDiagram", analysisName: "SEM", options: {}, variables: [], image: image }, 1);
	t(path.title, "Path Diagram of the Model", "figure titles: a heading repeating the plot's title is left out (#81)");
	t(path.todo.indexOf("check the suggested title") !== -1, true, "figure titles: the general title becomes a suggestion to check (#81)");
	var range = buildAPAFigure({ title: "Range Chart by Operator", containerTitles: ["range chart by operator"], plotName: "rangeChart", analysisName: "msaGaugeRR", options: {}, variables: ["Operator"], image: image }, 1);
	t(range.title, "Range Chart by Operator", "figure titles: the repeat is found whatever its case (#81)");

	// #100: JASP's word before a level that starts with the same word is said once
	var opA = buildAPAFigure({ title: "Operator Operator A", containerTitles: ["Measurements by part x operator"], plotName: "NRpartOperatorGraph_Operator A", analysisName: "msaGaugeRR", options: {}, variables: [], image: image }, 1);
	t(opA.title, "Measurements by Part for Operator A", "figure titles: a doubled first word is said once (#100)");
	var bora = buildAPAFigure({ title: "Bora Bora Lagoon", containerTitles: ["Island"], plotName: "plots_Island_Bora Bora Lagoon", analysisName: "Descriptives", options: {}, variables: ["Island"], image: image }, 1);
	t(bora.title.indexOf("Bora Bora Lagoon") !== -1, true, "figure titles: a level that repeats a word keeps it (#100)");
	var boraLevel = buildAPAFigure({ title: "Island Bora Bora", containerTitles: ["Beaches"], plotName: "plots_Bora Bora", analysisName: "Descriptives", options: {}, variables: ["Island"], image: image }, 1);
	t(boraLevel.title.indexOf("Island Bora Bora") !== -1, true, "figure titles: JASP's word before a level that doesn't start with it stays (#100)");
	var noLevel = buildAPAFigure({ title: "Walla Walla", containerTitles: ["Towns"], plotName: "townPlot", analysisName: "Descriptives", options: {}, variables: [], image: image }, 1);
	t(noLevel.title.indexOf("Walla Walla") !== -1, true, "figure titles: a repeated word in a title without a level stays (#100)");

	// APA titles, not JASP's headings joined by colons (APA 7, 7.25): what the figure shows, the headings only as hints
	var titled = function (o) { return buildAPAFigure(Object.assign({ options: {}, facts: null, variables: [], image: image }, o), 1); };
	var lp = function (x, y) { return { panels: 1, plots: [{ geoms: ["GeomPoint"], x: x, y: y }] }; };
	var noChain = function (f) { return /:\s/.test(f.title) ? "colon: " + f.title : f.title; };
	var resid = titled({ title: "Residuals vs. hss", containerTitles: ["Residuals vs. Covariates"], plotName: "residualsVsCovariates_hss", analysisName: "RegressionLinear", variables: ["gpa", "hss"], facts: lp("hss", "Residuals") });
	t(noChain(resid) + " | " + resid.todo.join("|"), "Residuals Plotted Against hss | check the suggested title|write out or explain these names: hss", "apa titles: 'Residuals vs. Covariates: Residuals vs. hss' is the residuals plotted against hss");
	var pathPlot = titled({ title: "Statistical Path Plot", containerTitles: ["Path Plots", "Model 1"], plotName: "pathPlotContainer_Model 1_statPathPlot", analysisName: "ClassicProcess" });
	t(noChain(pathPlot), "Statistical Path Diagram of Model 1", "apa titles: a path plot of a model names the model, not 'Path Plots'");
	var glm = titled({ title: "Partial Residual Plot for Hours", containerTitles: ["Diagnostics", "Partial Residual Plots"], plotName: "diagnostics_partial_Hours", analysisName: "GeneralizedLinearModel", variables: ["Hours", "Pass"], facts: lp("Hours", "Partial Residual") });
	t(noChain(glm), "Partial Residuals for Hours", "apa titles: 'Diagnostics: Partial Residual Plots: ...' keeps the plot's own words only");
	var working = titled({ title: "Working Responses vs. Linear Predictor", containerTitles: ["Diagnostics", "Plot"], plotName: "diagnostics_working", analysisName: "GeneralizedLinearModel" });
	t(noChain(working), "Working Responses vs. Linear Predictor", "apa titles: 'Diagnostics: Plot:' is left out; without the plot's axes the order stays JASP's");
	var workingDrawn = titled({ title: "Working Responses vs. Linear Predictor", containerTitles: ["Diagnostics", "Plot"], plotName: "diagnostics_working", analysisName: "GeneralizedLinearModel", facts: lp("Linear Predictor", "Working Responses") });
	t(noChain(workingDrawn), "Working Responses Plotted Against Linear Predictor", "apa titles: 'A vs. B' with the plot's axes is its y plotted against its x");
	var overview = titled({ title: "Histogram", containerTitles: ["Overview - Normal100(mu=0,sigma=1)"], plotName: "overview_hist", analysisName: "LDgaussianunivariate" });
	t(noChain(overview), "Histogram of Normal100 (μ = 0, σ = 1)", "apa titles: 'Overview - x: Histogram' is a histogram of x, its parameters as symbols");
	var pdf = titled({ title: "Density Plot", containerTitles: ["Probability Density Function"], plotName: "pdfContainer_pdfPlot", analysisName: "LDgaussianunivariate" });
	t(noChain(pdf), "Probability Density Function of the Normal Distribution", "apa titles: a title naming only the kind gives way to its heading, which names the distribution (#102)");
	var split = titled({ title: "Data Split", plotName: "plotDataSplit", analysisName: "mlClassificationKnn" });
	var roc = titled({ title: "ROC Curves Plot", plotName: "rocCurve", analysisName: "mlClassificationKnn" });
	t(split.title + " | " + roc.title + " | " + split.todo.join("|"), "Split of the Data Into Training and Test Sets | Receiver Operating Characteristic Curves for Each Class | check the suggested title", "apa titles: poor plot names say what is shown, ROC in words (#104)");
	var scatter = titled({ title: "Scatterplot of 1st Measurement vs 2nd Measurement", plotName: "scatter", analysisName: "msaTestRetest" });
	t(scatter.title, "Scatter Plot of First Measurement and Second Measurement", "apa titles: a JASP picture's 'A vs B' isn't reordered; ordinals under 10 in words");
	var vsDot = titled({ title: "Each Appraiser vs Standard", containerTitles: ["Attributes Agreement Analysis"], plotName: "x", analysisName: "msaAttribute" });
	t(noChain(vsDot), "Agreement of Each Appraiser With the Standard", "apa titles: the analysis's title is never in the figure's");
	var est = titled({ title: "PClass", containerTitles: ["Estimates plots"], plotName: "estimatesPlots_PClass", analysisName: "RegressionLogistic", variables: ["PClass", "Survived"], facts: lp("PClass", "\"P(\" * \"Survived\" ~ \"=\" ~ \"1\" * \")\"") });
	t(noChain(est) + " | " + est.todo.join("|"), "Estimated Probability of the Survived Level 1 by PClass | check the suggested title|write the level in words|write out or explain these names: PClass", "apa titles: an estimates plot from its plotmath y axis, its level to write in words");
	// #102: the remaining figure wording
	var wordy = titled({ title: "PClass", containerTitles: ["Estimates plots"], plotName: "estimatesPlots_PClass", analysisName: "RegressionLogistic", variables: ["PClass", "Survived"], facts: lp("PClass", "\"P(\" * \"Survived\" ~ \"=\" ~ \"Yes\" * \")\"") });
	t(noChain(wordy) + " | " + wordy.todo.indexOf("write the level in words"), "Estimated Probability of the Survived Level Yes by PClass | 1", "#102: a level in words still asks to be written as the reader knows it ('Level Yes')");
	var quantile = titled({ title: "Standardized Quantile Residuals vs. Fitted Values", containerTitles: ["Diagnostic Plots"], plotName: "quantileResidualsVsFittedPlot", analysisName: "GeneralizedLinearModel", variables: ["Proportion", "Hours"] });
	t(noChain(quantile), "Standardized Quantile Residuals Plotted Against Fitted Values", "#102: residuals 'vs.' a plotmath axis are plotted against it");
	var capitalised = titled({ title: "Residuals vs. hse", containerTitles: ["Residuals vs. Covariates"], plotName: "residualsVsCovContainer_hse", analysisName: "RegressionLinear", variables: ["gpa", "hse", "hsm"], facts: lp("Hse", "Residuals") });
	t(noChain(capitalised) + " | " + capitalised.todo.filter(function (x) { return /names/.test(x); }).join(""), "Residuals Plotted Against hse | write out or explain these names: hse", "#102: a code JASP's axis capitalised is written as the data has it");
	var forecast = titled({ title: "Overall Forecast", containerTitles: [], plotName: "forecastPlots_overall", analysisName: "Prophet", variables: ["visits", "date"], options: { dependent: "visits" } });
	t(noChain(forecast), "Overall Forecast of Visits", "#102: a plain lower-case name gets title case");
	var strata = titled({ title: "Survival Curves", containerTitles: [], plotName: "surivalPlot", analysisName: "NonParametricSurvivalAnalysis", variables: ["time", "status", "x"], options: { strata: ["x"] } });
	t(noChain(strata) + " | " + strata.todo.filter(function (x) { return /names/.test(x); }).join(""), "Survival Curves by x | write out or explain these names: x", "#102: a code stays as written, with its to-do");
	var normal = titled({ title: "Histogram", containerTitles: ["Overview - Normal100(mu=0,sigma=1)"], plotName: "overview_hist", analysisName: "LDgaussianunivariate", variables: ["Normal100(mu=0,sigma=1)"] });
	t(normal.todo.indexOf("write out or explain these names: Normal100") !== -1, true, "#102: Normal100 gets the write-out to-do (" + normal.todo.join("|") + ")");
	var funnel = titled({ title: "Funnel Plot", containerTitles: [], plotName: "funnelPlotContainer_funnelPlot", analysisName: "ClassicalMetaAnalysis", variables: [], facts: lp("Effect Size", "Standard Error") });
	t(noChain(funnel), "Funnel Plot of Effect Size Against Standard Error", "#102: a funnel plot says it is one");
	var grid = titled({ title: "Combined Plot Grid", containerTitles: ["Plot Grid"], plotName: "plotGridContainer_plotGrid", analysisName: "jaspPlotBuilder", variables: [] });
	t(grid.todo.indexOf("make the title say what the figure shows") !== -1, true, "#102: a grid of figures asks for a title, not 'Grid Combining the Custom Figures'");
	t(grid.title + " | " + grid.text.split("\n")[1], "Grid of | Grid of [say what the panels show]", "re-audit: a grid's title is no colon chain");
	var roc = titled({ title: "ROC Curves Plot", containerTitles: [], plotName: "rocCurve", analysisName: "mlClassificationDecisionTree", variables: [] });
	t(roc.title, "Receiver Operating Characteristic Curves for Each Class", "#104: ROC in a figure title is said in words");
	var tsne = titled({ title: "t-SNE Cluster Plot", containerTitles: [], plotName: "plot2dCluster", analysisName: "mlClusteringKMeans", variables: [] });
	t(tsne.title, "Clusters in a t-Distributed Stochastic Neighbor Embedding Projection", "#104: t-SNE in a figure title is said in words, spelt as JASP spells (Neighbor)");
	var rocVariable = titled({ title: "", containerTitles: ["Descriptives plots"], plotName: "anovaContainer_descriptivesContainer_containerDescriptivesPlots_", analysisName: "Anova", variables: ["ROC", "Group"], facts: { panels: 1, plots: [{ geoms: ["GeomErrorbar", "GeomPoint"], x: "Group", y: "ROC" }] } });
	t(/\bROC\b/.test(rocVariable.title) && !/Receiver/.test(rocVariable.title), true, "a variable named ROC outside machine learning is left alone (" + rocVariable.title + ")");
	var residualPair = titled({ title: "Residuals Pitch - Residuals Light", plotName: "corrPlot_Residuals Pitch_Residuals Light", analysisName: "Correlation", options: { variables: { value: ["Residuals Pitch", "Residuals Light"] }, partialOutVariables: { value: [] } }, variables: ["Residuals Pitch", "Residuals Light"] });
	t(residualPair.title, "Correlation Between the Residuals of Pitch and Light", "#104: columns of residuals are the residuals of each variable");
	var partialPair = titled({ title: "Revise - Exam", plotName: "corrPlot_Revise_Exam", analysisName: "Correlation", options: { variables: { value: ["Revise", "Exam"] }, partialOutVariables: { value: ["Anxiety"] } }, variables: ["Revise", "Exam", "Anxiety"] });
	t(partialPair.title, "Partial Correlation Between Revise and Exam, Controlling for Anxiety", "#104: a partial correlation says so and what it controls for");
	var scatterBuilt = titled({ title: "Plot 1", containerTitles: ["Plots"], plotName: "tidyPlotsContainer_tidyPlot_Plot 1", analysisName: "jaspPlotBuilder", variables: ["Neuroticism", "Conscientiousness"],
		options: { PlotBuilderTab: [{ variableXPlotBuilder: { types: ["scale"], value: "Neuroticism" }, variableYPlotBuilder: { types: ["scale"], value: "Conscientiousness" }, addDataPoint: true }] } });
	t(scatterBuilt.title, "Conscientiousness Plotted Against Neuroticism", "#104: a plot builder scatter plot is y plotted against x");
	var groupsBuilt = titled({ title: "Plot 1", containerTitles: ["Plots"], plotName: "tidyPlotsContainer_tidyPlot_Plot 1", analysisName: "jaspPlotBuilder", variables: ["Weight", "Time"],
		options: { PlotBuilderTab: [{ variableXPlotBuilder: { types: ["nominal"], value: "Time" }, variableYPlotBuilder: { types: ["scale"], value: "Weight" }, addDataPoint: true }] } });
	t(groupsBuilt.title, "Weight by Time", "#104: points by a nominal variable stay 'by'");
	var firstOfPair = apaTableTitleDiffers(funnel, 3, "Figure");
	t(firstOfPair.todo.indexOf("make the title differ from Figure 3's") !== -1 && /\[say how it differs from Figure 3\]$/.test(firstOfPair.text.split("\n")[1]), true, "re-audit: the first figure of a pair can be asked to differ too");
	var growth = titled({ title: "", containerTitles: ["Curve plot"], plotName: "modelContainer_curveplot", analysisName: "LatentGrowthCurve", variables: ["gpa1", "gpa2"], facts: { panels: 1, plots: [{ geoms: ["GeomLine"], x: "Time", y: "Value" }] } });
	t(noChain(growth), "Observed and Model-Implied Growth Curves Over Time", "#102: a growth curve plot is named, not 'Value by Time'");
	var anova = titled({ title: "", containerTitles: ["Descriptives", "Descriptives plots"], plotName: "descriptivesContainer_containerDescriptivesPlots_", analysisName: "AnovaBayesian", variables: ["Height", "Pitch"],
		options: { dependent: { types: ["scale"], value: "Height" }, descriptivePlotHorizontalAxis: { types: ["nominal"], value: "Pitch" } } });
	t(noChain(anova), "Mean Height by Pitch", "apa titles: JASP's picture of a means plot from the options");
	var gender = titled({ title: "Male", containerTitles: ["Descriptives Plots", "Gender"], plotName: "descriptivesPlots_Gender_Male", analysisName: "Descriptives", variables: ["Gender", "Score"], options: { splitBy: "Gender" } });
	t(noChain(gender) + " | " + gender.todo.join("|"), "Gender for the Male Group | make the title say what the figure shows", "apa titles: a split's level is its group; with the kind unknown, no 'Plot of' and a to-do");
	var sun2 = titled({ title: "Yours", containerTitles: ["Descriptives Plots", "Product"], plotName: "containerPlots_Product_Yours", analysisName: "BinomialTest", variables: ["Product"] });
	t(noChain(sun2), "Proportion of the Product Level Yours", "apa titles: a binomial test's level is the tested value, never 'variable = level'");
	var forecast = titled({ title: "Trend", containerTitles: ["Forecast Plots"], plotName: "forecastPlots_trend", analysisName: "Prophet" });
	var growth = titled({ title: "Growth Rate", containerTitles: ["Parameter Plots", "Posterior Distributions"], plotName: "parameterPlots_k", analysisName: "Prophet" });
	t(noChain(forecast) + " | " + noChain(growth), "Trend Forecast | Posterior Distribution of Growth Rate", "apa titles: a heading's kind with the level it is for");
	var builder = titled({ title: "Plot 1", containerTitles: ["Plots"], plotName: "tidyPlotsContainer_tidyPlot_Plot 1", analysisName: "jaspPlotBuilder", variables: ["Species"],
		options: { PlotBuilderTab: [{ variableXPlotBuilder: { types: ["nominal"], value: "Species" }, variableYPlotBuilder: { types: ["scale"], value: "Sepal.Length" }, addBoxplot: true }] } });
	t(noChain(builder), "Distribution of Sepal Length by Species", "apa titles: a plot builder's plot from its variables");
	var empty = titled({ title: "Plot 2", containerTitles: ["Plots"], plotName: "tidyPlotsContainer_tidyPlot_Plot 2", analysisName: "jaspPlotBuilder", options: { PlotBuilderTab: [{}, {}] } });
	t(noChain(empty), "Custom Plot 2", "apa titles: a plot builder's plot without variables gets a neutral title");
	t(titled({ title: "Egger (Unweighted)", containerTitles: ["Point Plots"], plotName: "semMainContainer_pointPlotsContainer_x", analysisName: "standardErrorOfMeasurement", variables: ["item1"], facts: lp("Sum Score", "SEM") }).title, "Standard Error of Measurement by Sum Score (Egger, Unweighted)", "apa titles: JASP's bracketed words aren't nested in brackets");
	var named = titled({ title: "Ratio: Before and After", plotName: "ratio", analysisName: "Descriptives" });
	t(named.title.indexOf("Ratio: Before and After") === 0, true, "apa titles: a colon that is part of a name, not after a heading, stays");
	var profile = titled({ title: "Profile Plot for σ₁²", containerTitles: ["Profile Likelihood Plot"], plotName: "profile_1", analysisName: "ClassicalMetaAnalysisMultilevelMultivariate" });
	t(noChain(profile), "Profile Likelihood of σ₁²", "apa titles: a profile likelihood plot names its parameter");

	// what the plot's name and the options add to a title; "and" for "&"
	t(titled({ title: "Autocorrelation Function", plotName: "autocorrelationPlot_Yield", analysisName: "variablesChartsIndividuals" }).title, "Autocorrelation Function of Yield", "apa titles: an autocorrelation plot names its variable from the plot's name");
	t(titled({ title: "Trend", containerTitles: ["Forecast Plots"], plotName: "prophetForecastPlots_trend", analysisName: "Prophet", options: { dependent: { types: ["scale"], value: "Visits" } } }).title, "Trend Forecast of Visits", "apa titles: a Prophet forecast names its dependent variable");
	t(titled({ title: "Survival Plot", plotName: "surivalPlot", analysisName: "NonParametricSurvivalAnalysis", options: { strata: { types: ["nominal"], value: ["Treatment"] } } }).title, "Survival Curves by Treatment", "apa titles: survival curves name their groups");
	t(titled({ title: "Standard Error by Effect Size", plotName: "funnelPlotContainer_funnelPlot", analysisName: "ClassicalMetaAnalysis", options: { effectSize: "Hedges g" }, facts: lp("Effect Size", "Standard Error") }).title.indexOf("for Hedges g") !== -1, true, "apa titles: a funnel plot names its effect size");
	t(titled({ title: "X-bar & R Control Chart", plotName: "xBar_plot", analysisName: "processCapabilityStudies" }).title, "Subgroup Means and Ranges of the Measurements", "apa titles: an X-bar and R chart in words (#104)");
	t(titled({ title: "X-bar & s control chart", plotName: "xBar_plot", analysisName: "processCapabilityStudies" }).title, "Subgroup Means and Standard Deviations of the Measurements", "#104: an X-bar and s chart in words");
	t(titled({ title: "Range chart by part", containerTitles: ["Range chart by part"], plotName: "rChart_plot", analysisName: "msaTestRetest", options: { measurementLongFormat: { value: "Diameter" } } }).title, "Ranges of Diameter for Each Part", "#104: a range chart names its measurement and what it is split by");
	t(titled({ title: "Prior and posterior distribution", plotName: "evaluationContainer_plotPriorAndPosterior", analysisName: "auditBayesianEvaluation" }).title, "Prior and Posterior Distributions of the Misstatement", "#104: an audit plot says what it shows");
	t(titled({ title: "Residuals vs. Predicted", plotName: "modelContainer_residualsVsPredPlot", analysisName: "RegressionLinear", variables: ["Sales"] }).title, "Residuals Plotted Against Predicted Values", "apa titles: residuals plotted against predicted values");
	// Title cases from the title review (2026-12-09): each input, its title and its to-dos
	var titleCases = [
		["dutch-box", {"title": "Leeftijd", "containerTitles": ["Boxplots"], "plotName": "boxPlot_Leeftijd", "analysisName": "TTestIndependentSamples", "variables": ["Leeftijd", "Groep"], "facts": {"panels": 1, "plots": [{"geoms": ["GeomBoxplot"], "x": "Groep", "y": "Leeftijd"}]}}, "Distribution of Leeftijd by Groep | "],
		["dutch-headings", {"title": "Leeftijd", "containerTitles": ["Beschrijvende grafieken"], "plotName": "descriptivesPlots_Leeftijd", "analysisName": "Descriptives", "variables": ["Leeftijd"], "facts": {"panels": 1, "plots": [{"geoms": ["GeomHistogram"], "x": "Leeftijd", "y": "Aantal"}]}}, "Distribution of Leeftijd | check the suggested title"],
		["dutch-colon-nofacts", {"title": "Grafieken: Leeftijd", "containerTitles": ["Beschrijvende statistiek"], "plotName": "plots_Leeftijd", "analysisName": "Descriptives", "variables": ["Leeftijd"]}, "Beschrijvende Statistiek: Grafieken: Leeftijd | make the title say what the figure shows"],
		["german-colon", {"title": "Streudiagramme: Alter", "containerTitles": ["Deskriptive Diagramme"], "plotName": "x_Alter", "analysisName": "Descriptives", "variables": ["Alter"]}, "Deskriptive Diagramme: Streudiagramme: Alter | make the title say what the figure shows"],
		["long-name", {"title": "", "containerTitles": ["Descriptives", "Descriptives plots"], "plotName": "anovaContainer_descriptivesContainer_containerDescriptivesPlots_", "analysisName": "Anova", "variables": ["How satisfied are you with your current job on a scale from 1 to 10", "Department of employment at time of survey"], "facts": {"panels": 1, "plots": [{"geoms": ["GeomErrorbar", "GeomLine", "GeomPoint"], "x": "Department of employment at time of survey", "y": "How satisfied are you with your current job on a scale from 1 to 10"}]}}, "Mean How Satisfied Are You With Your Current Job on a Scale From 1 to 10 by Department of Employment at Time of Survey | check the suggested title; say what the error bars show; write out or explain these names: How satisfied are you with your current job on a scale from 1 to 10"],
		["colon-var", {"title": "Time: Pre", "containerTitles": ["Boxplots"], "plotName": "boxPlot_Time: Pre", "analysisName": "TTestIndependentSamples", "variables": ["Time: Pre", "Group"], "facts": {"panels": 1, "plots": [{"geoms": ["GeomBoxplot"], "x": "Group", "y": "Time: Pre"}]}}, "Distribution of Time: Pre by Group | check the suggested title; write out or explain these names: Time: Pre"],
		["colon-var-nofacts", {"title": "Time: Pre", "containerTitles": ["Boxplots"], "plotName": "boxPlot_Time: Pre", "analysisName": "TTestIndependentSamples", "variables": ["Time: Pre", "Group"]}, "Boxplot of Time: Pre | check the suggested title; write out or explain these names: Time: Pre"],
		["colon-var-desc", {"title": "Time: Pre", "containerTitles": ["Descriptives", "Descriptives Plots"], "plotName": "ttestDescriptives_plots_Time: Pre", "analysisName": "TTestIndependentSamples", "variables": ["Time: Pre", "Group"], "facts": {"panels": 1, "plots": [{"geoms": ["GeomErrorbar", "GeomLine", "GeomPoint"], "x": "Group", "y": "Time: Pre"}]}}, "Mean Time: Pre by Group | check the suggested title; say what the error bars show; write out or explain these names: Time: Pre"],
		["no-axes", {"title": "Score", "containerTitles": ["Boxplots"], "plotName": "boxPlot_Score", "analysisName": "TTestIndependentSamples", "variables": ["Score", "Group"], "facts": {"panels": 1, "plots": [{"geoms": ["GeomBoxplot"], "x": "", "y": ""}]}}, "Boxplot of Score | check the suggested title; say what the y axis shows"],
		["emm", {"title": "", "containerTitles": ["Marginal Means Plots"], "plotName": "anovaContainer_marginalMeansContainer_plot", "analysisName": "Anova", "variables": ["Score", "Group"], "facts": {"panels": 1, "plots": [{"geoms": ["GeomErrorbar", "GeomPoint"], "x": "Group", "y": "Score"}]}}, "Score by Group | check the suggested title; say what the error bars show"],
		["raincloud", {"title": "Score", "containerTitles": ["Raincloud Plots"], "plotName": "anovaContainer_rainCloudPlots_Score", "analysisName": "Anova", "variables": ["Score", "Group"], "facts": {"panels": 1, "plots": [{"geoms": ["GeomViolin", "GeomPoint", "GeomBoxplot"], "x": "Group", "y": "Score"}]}}, "Distribution of Score by Group | "],
		["option-loophole", {"title": "Score", "containerTitles": ["Distribution Plots"], "plotName": "distributionPlots_Score", "analysisName": "Descriptives", "variables": ["Score"], "options": {"distPlotType": "Density"}, "facts": {"panels": 1, "plots": [{"geoms": ["GeomLine"], "x": "Score", "y": "Density"}]}}, "Distribution of Score | check the suggested title"],
		["option-loophole2", {"title": "", "containerTitles": ["Plots"], "plotName": "customPlot", "analysisName": "Regression", "variables": ["Score", "Group"], "options": {"errorBarType": "Confidence Interval"}, "facts": {"panels": 1, "plots": [{"geoms": ["GeomPoint"], "x": "Group", "y": "Confidence Interval"}]}}, "Confidence Interval by Group | check the suggested title"],
		["qq-var", {"title": "Score", "containerTitles": ["Q-Q Plots"], "plotName": "qqPlot_Score", "analysisName": "Descriptives", "variables": ["Score", "Group"], "facts": {"panels": 1, "plots": [{"geoms": ["GeomPoint", "GeomLine"], "x": "Group", "y": "Score"}]}}, "Q-Q Plot of Score | check the suggested title"],
		["many-groups-split", {"title": "Female, 18-25", "containerTitles": ["Descriptives", "Descriptives plots"], "plotName": "anovaContainer_descriptivesContainer_containerDescriptivesPlots_Female, 18-25", "analysisName": "Anova", "variables": ["Score", "Time", "Gender"], "options": {"descriptivePlotSeparatePlot": "Gender", "dependent": "Score", "descriptivePlotHorizontalAxis": "Time"}, "facts": {"panels": 1, "plots": [{"geoms": ["GeomErrorbar", "GeomLine", "GeomPoint"], "x": "Time", "y": "Score", "colour": "Gender"}]}}, "Mean Score by Time and Gender (Female, 18-25) | check the suggested title; say what the error bars show"],
		["dash-var", {"title": "Pre - Post", "containerTitles": ["Boxplots"], "plotName": "boxPlot_Pre - Post", "analysisName": "Descriptives", "variables": ["Pre - Post", "Group"], "facts": {"panels": 1, "plots": [{"geoms": ["GeomBoxplot"], "x": "Group", "y": "Pre - Post"}]}}, "Distribution of Pre - Post by Group | check the suggested title; write out or explain these names: Pre - Post"],
		["vs-name", {"title": "Score vs Time", "containerTitles": [], "plotName": "plot", "analysisName": "Descriptives", "variables": ["Score vs Time"]}, "Score vs Time | make the title say what the figure shows"],
		["scatter-vs", {"title": "Scatterplot of Height vs Weight", "containerTitles": ["Scatter Plots"], "plotName": "scatter_Height", "analysisName": "Descriptives", "variables": ["Height", "Weight"], "facts": {"panels": 1, "plots": [{"geoms": ["GeomPoint"], "x": "Height", "y": "Weight"}]}}, "Weight Plotted Against Height | check the suggested title"],
		["interaction-facets", {"title": "", "containerTitles": ["Descriptives", "Descriptives plots"], "plotName": "anovaContainer_descriptivesContainer_containerDescriptivesPlots_", "analysisName": "Anova", "variables": ["Score", "A", "B", "C"], "options": {"dependent": "Score", "descriptivePlotHorizontalAxis": "A", "descriptivePlotSeparateLines": "B", "descriptivePlotSeparatePlot": "C"}, "facts": {"panels": 3, "plots": [{"geoms": ["GeomErrorbar", "GeomLine", "GeomPoint"], "x": "A", "y": "Score", "colour": "B"}]}}, "Mean Score by A and B for Each Level of C | check the suggested title; say what the error bars show; write out or explain these names: A, B, C"],
		["onechar", {"title": "", "containerTitles": ["Descriptives", "Descriptives plots"], "plotName": "anovaContainer_descriptivesContainer_containerDescriptivesPlots_", "analysisName": "Anova", "variables": ["y", "a", "b"], "facts": {"panels": 1, "plots": [{"geoms": ["GeomErrorbar", "GeomLine", "GeomPoint"], "x": "a", "y": "y", "colour": "b"}]}}, "Mean Y by a and b | check the suggested title; say what the error bars show; write out or explain these names: y, a, b"],
		["snake", {"title": "q1_tot", "containerTitles": ["Boxplots"], "plotName": "boxPlot_q1_tot", "analysisName": "TTestIndependentSamples", "variables": ["q1_tot", "cond"], "facts": {"panels": 1, "plots": [{"geoms": ["GeomBoxplot"], "x": "cond", "y": "q1_tot"}]}}, "Distribution of q1 Tot by cond | check the suggested title; write out or explain these names: q1_tot, cond"],
		["level-colon-split", {"title": "Gender: Non-binary: other", "containerTitles": ["Descriptives", "Descriptives plots"], "plotName": "rmAnovaContainer_descriptivesContainer_containerDescriptivesPlots_Gender: Non-binary: other", "analysisName": "AnovaRepeatedMeasures", "variables": ["Gender", "Time"], "options": {"descriptivePlotSeparatePlot": "Gender", "descriptivePlotYAxisLabel": "Mean Score"}, "facts": {"panels": 1, "plots": [{"geoms": ["GeomErrorbar", "GeomLine", "GeomPoint"], "x": "Time", "y": "Mean Score"}]}}, "Mean Score by Time for the Non-Binary: Other Group | check the suggested title; say what the error bars show"],
		["custom-label-wrong", {"title": "", "containerTitles": ["Descriptives", "Descriptives plots"], "plotName": "rmAnovaContainer_descriptivesContainer_containerDescriptivesPlots_", "analysisName": "AnovaRepeatedMeasures", "variables": ["Time", "Cond"], "options": {"descriptivePlotYAxisLabel": "Median reaction time (ms)"}, "facts": {"panels": 1, "plots": [{"geoms": ["GeomErrorbar", "GeomLine", "GeomPoint"], "x": "Time", "y": "Median reaction time (ms)", "colour": "Cond"}]}}, "Median Reaction Time (ms) by Time and Cond | check the suggested title; say what the error bars show; write out or explain these names: Cond"],
		["mean-of-variance", {"title": "", "containerTitles": ["Descriptives", "Descriptives plots"], "plotName": "anovaContainer_descriptivesContainer_containerDescriptivesPlots_", "analysisName": "Anova", "variables": ["SD of RT", "Group"], "facts": {"panels": 1, "plots": [{"geoms": ["GeomErrorbar", "GeomLine", "GeomPoint"], "x": "Group", "y": "SD of RT"}]}}, "SD of RT by Group | check the suggested title; say what the error bars show; write out or explain these names: SD of RT"],
		["level-is-variable-name", {"title": "Male", "containerTitles": ["Descriptives Plots", "Gender"], "plotName": "descriptivesPlots_Gender_Male", "analysisName": "Descriptives", "variables": ["Gender", "Score"], "options": {"splitBy": "Gender"}}, "Gender for the Male Group | make the title say what the figure shows"],
		["level-is-number", {"title": "2", "containerTitles": ["Boxplots", "Score"], "plotName": "boxPlot_Score_2", "analysisName": "Descriptives", "variables": ["Score", "Dose"], "options": {"splitBy": "Dose"}, "facts": {"panels": 1, "plots": [{"geoms": ["GeomBoxplot"], "x": "Total", "y": "Score"}]}}, "Distribution of Score for the Dose 2 Group | check the suggested title; write the level in words"]
	];
	titleCases.forEach(function (c) {
		var f = buildAPAFigure(Object.assign({ options: {}, facts: null, variables: [], image: image }, c[1]), 1);
		t(f.title + " | " + f.todo.join("; "), c[2], "title review: " + c[0]);
	});
	// #82: a lone capital letter is a label, not the article
	t(apaTitleCase("Operator A"), "Operator A", "apa: a capital letter label keeps its case (#82)");
	t(apaTitleCase("Odds OR Risk"), "Odds OR Risk", "apa: a minor word written in capitals keeps them (#82)");
	t(apaTitleCase("analysis of a sample"), "Analysis of a Sample", "apa: the article still goes in lower case (#82)");

	// #83: the whole suggested title in title case
	t(_apaFigureTitleFromKind({ facts: { panels: 1, plots: [{ geoms: ["GeomLine", "GeomJaspPoint"], x: "", y: "Percent" }] }, plotName: "probabilityContainer_ProbabilityPlot", analysisName: "processCapabilityStudies", containerTitles: [], variables: [] }),
		"Probability Plot of the Measurements", "figure titles: the fallback words of a suggestion in title case (#83)");

	// #84: an attribute chart's statistic keeps its case
	t(apaTitleCase("np Chart") + " | " + apaTitleCase("p Chart") + " | " + apaTitleCase("u chart") + " | " + apaTitleCase("c Chart"), "np Chart | p Chart | u Chart | c Chart", "apa: np, p, u and c charts keep the statistic's case (#84)");
	t(apaTitleCase("np values"), "Np Values", "apa: np only before Chart (#84)");

	// #86: meta-analysis figures give the number of studies
	var funnel = buildAPAFigure({ title: "Funnel Plot", plotName: "funnelPlot", analysisName: "ClassicalMetaAnalysis", options: {}, variables: [], image: image, dataSampleSize: { meta: { studies: 13 } } }, 1);
	t(noteOf(funnel).indexOf("Number of studies = 13.") !== -1, true, "figure: a meta-analysis's note gives the number of studies (#86)");
	var meta3 = buildAPAFigure({ title: "Forest Plot", plotName: "forestPlot", analysisName: "ClassicalMetaAnalysis", options: {}, variables: [], image: image, dataSampleSize: { meta: { studies: 120, effects: 782, total: 52578 } } }, 1);
	t(noteOf(meta3).indexOf("Number of studies = 120, number of effects = 782, total N = 52,578.") !== -1, true, "figure: studies, effects and total N as in tables (#86)");

	// #88: the circular distribution plot's marks
	var circ = buildAPAFigure({ title: "July", containerTitles: ["Circular Descriptives Plots", "Wind Direction"], plotName: "Plots_WindDirection_July", analysisName: "CircularStatisticsDescriptives",
		options: { distributionPlotHistogram: true, distributionPlotMeanVector: true, distributionPlotPointStack: true }, variables: ["WindDirection"], image: image, dataSampleSize: { n: 60 },
		facts: { panels: 1, plots: [{ geoms: ["GeomPoint", "GeomSegment", "GeomBar"], x: "", y: null, yHidden: true }] } }, 1);
	var circNote = noteOf(circ);
	t(/Dots show the observed directions/.test(circNote) && /rose diagram/.test(circNote) && /mean resultant length/.test(circNote), true, "figure: the circular plot's dots, rose diagram and arrow are explained (#88)");
	var circPlain = buildAPAFigure({ title: "July", plotName: "Plots_WindDirection_July", analysisName: "CircularStatisticsDescriptives", options: {}, variables: ["WindDirection"], image: image,
		facts: { panels: 1, plots: [{ geoms: ["GeomPoint", "GeomSegment"], x: "", y: null, yHidden: true }] } }, 1);
	t(/rose diagram|arrow/.test(noteOf(circPlain)), false, "figure: only the marks the options draw are explained (#88)");

	// #89: the short names of one analysis are written alike
	var college = ["gpa", "hsm", "hss", "hse", "satm", "satv"];
	t(_apaTidyVariableNames("Correlations Among gpa, hsm, hss, hse, satm, and satv", college, apaTitleCase), "Correlations Among gpa, hsm, hss, hse, satm, and satv", "figure titles: short names stay alike when one is kept (#89)");
	t(_apaTidyVariableNames("Residuals vs. hse", college, apaTitleCase), "Residuals vs. hse", "figure titles: also in a title naming only one of them (#89)");
	t(_apaTidyVariableNames("Mean age by group", ["age", "group"], apaTitleCase), "Mean Age by Group", "figure titles: short names are words when none is kept (#89)");

	// #92: the note writes one-sided Bayes factors with subscript signs, whatever the picture's plotmath
	var zombies = buildAPAFigure({ title: "Prior and Posterior", plotName: "priorposterior", analysisName: "BinomialTestBayesian", options: {}, variables: ["Outcome"], image: image,
		facts: { panels: 1, plots: [{ geoms: ["GeomLine"], x: "Population proportion", y: "Density", text: ["\"BF[0]['-'] == 7.000\"", "\"BF['-'][0] == 0.143\""] }] } }, 1);
	t(/BF₀₋ = Bayes factor in favour of the null hypothesis over a negative effect/.test(noteOf(zombies)) && /BF₋₀ = /.test(noteOf(zombies)), true, "figure: one-sided Bayes factors in the note with subscript signs (#92)");
}

// ========== Run all tests ==========
// ========== buildAPAFigure ==========
function test_buildAPAFigure() {
	_reset();
	var t = _assertEq;
	var bars = { panels: 1, plots: [{ geoms: ["GeomErrorbar", "GeomLine", "GeomPoint"] }] };

	var anova = buildAPAFigure({ title: "", containerTitles: ["Descriptives Plots"], plotName: "anovaContainer_descriptivesContainer_containerDescriptivesPlots_", analysisName: "Anova",
		options: { descriptivePlotErrorBar: true, descriptivePlotErrorBarType: "ci", descriptivePlotCiLevel: 0.95, barPlotErrorBarType: "se" },
		facts: bars, variables: ["Attractiveness", "FaceType"], image: { src: "data:image/png;base64,AAAA", widthIn: 5, heightIn: 3.75 }, dataSampleSize: { n: 48 } }, 2);
	t(anova.html.indexOf("<b>Figure 2</b>") !== -1, true, "figure: bold figure number");
	t(anova.html.indexOf("Points show means; error bars represent 95% confidence intervals.") !== -1, true, "figure: CI error bars from the descriptives plot's own options, not the bar plot's");
	t(anova.html.indexOf("<i>N</i> = 48.") !== -1, true, "figure: N in the note");
	t(anova.html.indexOf('width="480"') !== -1 && anova.html.indexOf("width: 5.00in") !== -1, true, "figure: picture pasted at its APA size");
	t(anova.todo.length, 1, "figure: a title that names no variable asks for one");
	t(anova.text.split("\n")[0], "Figure 2", "figure: plain text starts with the number");
	var mixedFig = buildAPAFigure({ title: "Mean drp by Group", plotName: "p", analysisName: "MixedModelsLMM", options: {}, variables: ["drp", "Group"], dataSampleSize: { n: 130, observations: 260, group: "ParticipantID" } }, 1);
	t(mixedFig.html.indexOf("<i>N</i> = 130 participants (260 observations).") !== -1, true, "figure: a mixed model's N gives participants and observations");

	var rm = buildAPAFigure({ title: "Gender: Male", plotName: "rmAnovaContainer_descriptivesContainer_containerDescriptivesPlots_gender", analysisName: "AnovaRepeatedMeasures",
		options: { descriptivePlotErrorBar: true, descriptivePlotErrorBarType: "se", normalizeErrorBarsDescriptives: true }, facts: bars, variables: ["Gender", "Looks"] }, 1);
	t(rm.html.indexOf("Points show means; error bars represent standard errors, adjusted for the within-subjects design.") !== -1, true, "figure: within-subjects standard errors");
	t(rm.todo.join("|"), "make the title say what the figure shows", "figure: a title of only a variable and its level (\"Gender: Male\") asks what the figure shows");

	var bayes = buildAPAFigure({ title: "Descriptives Plot", plotName: "descriptivesContainer_containerDescriptivesPlots_", analysisName: "AnovaBayesian",
		options: { descriptivePlotCi: true, descriptivePlotCiLevel: 0.9 }, facts: bars }, 1);
	t(bayes.html.indexOf("Points show means; error bars represent 90% credible intervals.") !== -1, true, "figure: Bayesian error bars are credible intervals at their level");

	var unknown = buildAPAFigure({ title: "Means", plotName: "customPlot", analysisName: "Something", options: {}, facts: bars }, 1);
	t(unknown.todo.indexOf("say what the error bars show") !== -1, true, "figure: unexplained error bars ask the user");

	var plain = buildAPAFigure({ title: "Q-Q Plot Standardized Residuals", plotName: "modelContainer_residualsQQPlot", analysisName: "RegressionLinear",
		options: { qqPlotCi: false, qqPlotCiLevel: 0.95 }, facts: { panels: 1, plots: [{ geoms: ["GeomLine", "GeomPoint"] }] } }, 3);
	t(plain.html.indexOf("rror bars") === -1 && plain.html.indexOf("band") === -1 && plain.html.indexOf("The diagonal line shows") !== -1, true, "figure: a Q-Q plot without its band gets only the diagonal explained");
	t(plain.html.indexOf("<i><span") !== -1 && plain.text.split("\n")[1] === "Q-Q Plot of Standardized Residuals", true, "figure: a diagnostic plot's title is suggested in italics, marked to check");

	var robust = buildAPAFigure({ title: "Bayes Factor Robustness Check", plotName: "ttestContainer_inferentialPlots_drp_robustnessPlot", analysisName: "TTestBayesianIndependentSamples",
		options: {}, facts: { panels: 2, plots: [{ geoms: ["GeomLine", "GeomPoint"], x: "Cauchy prior width", y: "BF[10]", text: ["max BF[10]"] }] }, variables: ["drp"] }, 4);
	t(robust.html.indexOf("BF₁₀ = Bayes factor in favour of the alternative hypothesis.") !== -1, true, "figure: BF10 written as plotmath is explained in the note");
	var ci = buildAPAFigure({ title: "Reading", plotName: "x", analysisName: "TTestIndependentSamples", options: {}, facts: { panels: 1, plots: [{ geoms: ["GeomPoint"], y: "Mean (95% CI)" }] }, variables: ["Reading"] }, 1);
	t(ci.html.indexOf("CI = confidence interval.") !== -1, true, "figure: CI in an axis title is explained");

	var means = buildAPAFigure({ title: "", containerTitles: ["Descriptives", "Descriptives plots"], plotName: "anovaContainer_descriptivesContainer_containerDescriptivesPlots_", analysisName: "Anova", options: {},
		facts: { panels: 1, plots: [{ geoms: ["GeomErrorbar", "GeomPoint"], x: "Group", y: "Heart Rate", colour: "Gender" }] }, variables: ["Heart Rate", "Group", "Gender"] }, 1);
	t(means.text.split("\n")[1], "Mean Heart Rate by Group and Gender", "figure: a title suggested from the axes and legend");
	t(means.todo.indexOf("check the suggested title"), -1, "figure: a title from the redrawn plot's own axes, every one a variable, needs no check");
	var guessed = buildAPAFigure({ title: "", containerTitles: ["Descriptives", "Descriptives plots"], plotName: "anovaContainer_descriptivesContainer_containerDescriptivesPlots_", analysisName: "Anova", options: {},
		facts: { panels: 1, plots: [{ geoms: ["GeomErrorbar", "GeomPoint"], x: "Group", y: "Heart Rate", colour: "Gender" }] }, variables: ["Group", "Gender"] }, 1);
	t(guessed.todo.indexOf("check the suggested title") !== -1, true, "figure: the suggested title is marked to check when an axis isn't a variable");
	t(means.html.indexOf("Mean Heart Rate by Group and Gender") !== -1 && !/background-color[^>]*>Mean Heart Rate by/.test(means.html) && /background-color[^>]*>Mean Heart Rate by/.test(guessed.html), true, "figure: a title with nothing to check isn't highlighted");
	var notDescriptive = buildAPAFigure({ title: "", containerTitles: ["Marginal Means Plots"], plotName: "anovaContainer_marginalMeansContainer_plot", analysisName: "Anova", options: {},
		facts: { panels: 1, plots: [{ geoms: ["GeomErrorbar", "GeomPoint"], x: "Group", y: "Heart Rate" }] }, variables: ["Heart Rate", "Group"] }, 1);
	t(notDescriptive.todo.indexOf("check the suggested title") !== -1, true, "figure: only descriptives means, box, violin and scatter plots can have a final title");
	var labelled = buildAPAFigure({ title: "gender: Male", containerTitles: ["Descriptives", "Descriptives plots"], plotName: "rmAnovaContainer_descriptivesContainer_containerDescriptivesPlots_gender: Male", analysisName: "AnovaRepeatedMeasures",
		options: { descriptivePlotYAxisLabel: "Mean Rating of Date", descriptivePlotSeparatePlot: { types: ["nominal"], value: "gender" } },
		facts: { panels: 1, plots: [{ geoms: ["GeomErrorbar", "GeomLine", "GeomPoint"], x: "Looks", y: "Mean Rating of Date", colour: "Charisma" }] }, variables: ["Looks", "Charisma", "gender"] }, 1);
	t(labelled.title + " | " + labelled.todo.join("|"), "Mean Rating of Date by Looks and Charisma for the Male Group | check the suggested title|say what the error bars show", "figure: an axis named only by the student's label is checked");
	var histogram = buildAPAFigure({ title: "", plotName: "p", analysisName: "Descriptives", options: {}, facts: { panels: 1, plots: [{ geoms: ["GeomBar"], x: "Sum Score", y: "Counts" }] }, variables: ["Sum Score"] }, 1);
	t(histogram.text.split("\n")[1], "Distribution of Sum Score", "figure: histograms suggest a distribution title");
	var qq = buildAPAFigure({ title: "Q-Q Plot", plotName: "p", analysisName: "Anova", options: {}, facts: { panels: 1, plots: [{ geoms: ["GeomPoint"], x: "Theoretical quantiles", y: "Standardized residuals" }] } }, 1);
	t(qq.todo.indexOf("make the title say what the figure shows") !== -1, true, "figure: diagnostic plots get no suggestion");
	var wide = buildAPAFigure({ title: "Mean Reading by Group", plotName: "p", analysisName: "x", options: {}, variables: ["Reading"], image: { src: "x", widthIn: 8.4, heightIn: 6 } }, 1);
	t(wide.html.indexOf("put this figure on a landscape page") !== -1 && wide.todo.length === 1, true, "figure: too wide for portrait asks for landscape");
	t(wide.html.indexOf("width: 8.40in") !== -1, true, "figure: a wide figure keeps its size");
	var narrow = buildAPAFigure({ title: "Mean drp by Group", plotName: "p", analysisName: "x", options: {}, variables: ["drp"], image: { src: "x", widthIn: 6.27, heightIn: 4 } }, 1);
	t(narrow.html.indexOf("landscape") === -1, true, "figure: a figure as wide as an A4 page's text fits portrait");
	var letterWide = buildAPAFigure({ title: "Mean drp by Group", plotName: "p", analysisName: "x", options: {}, variables: ["drp"], image: { src: "x", widthIn: 6.4, heightIn: 4 } }, 1);
	t(letterWide.todo.indexOf("put the figure on a landscape page, it is too wide for a portrait page") !== -1, true, "figure: 6.4 in is too wide for A4 portrait, so it asks for landscape");
	var nineIn = buildAPAFigure({ title: "Mean Reading by Group", plotName: "p", analysisName: "x", options: {}, variables: ["Reading"], image: { src: "x", widthIn: 9, heightIn: 6 } }, 1);
	t(nineIn.todo.join("|"), "put the figure on a landscape page, it is too wide for a portrait page", "figure: a 9 in figure fits a landscape page, no request to make it smaller");
	var huge = buildAPAFigure({ title: "Mean drp by Group", plotName: "p", analysisName: "x", options: {}, variables: ["drp"], image: { src: "x", widthIn: 9.6, heightIn: 6 } }, 1);
	t(huge.todo.indexOf("put the figure on a landscape page, it is too wide for a portrait page") !== -1 && huge.todo.indexOf("make the figure smaller, it is too wide even for a landscape page") !== -1, true, "figure: wider than a landscape page asks for landscape and a smaller figure");
	t(huge.html.indexOf("Too wide even for a landscape page: make this figure smaller") !== -1 && huge.html.indexOf("width: 9.60in") !== -1, true, "figure: smaller-figure reminder in the copy, the figure keeps its size");
	t(huge.changes.some(function (c) { return c.rule === "Page width" && /wider than a landscape page/.test(c.detail); }), true, "figure: the log says it is wider than a landscape page");
	t(Math.abs(apaFigurePortraitWidth * 72 - apaPageTextWidth) < 0.001 && apaFigureLandscapeWidth === 9, true, "figure: page widths come from the table constants (A4 portrait, 9 in landscape)");
	t(_apaMarginsHaveUnits(huge.html) && _apaMarginsHaveUnits(ci.html), true, "figure margins: every margin value has a unit");
	// APA 7, 2.21: number, title and note double-spaced; the picture's paragraph keeps its own spacing
	var figParas = (ci.html.match(/<p [^>]*>[\s\S]*?<\/p>/g) || []);
	t(figParas.filter(function (p) { return p.indexOf("<img") === -1; }).every(function (p) { return /margin: 0pt; line-height: 200%/.test(p); })
		&& figParas.filter(function (p) { return p.indexOf("<img") !== -1; }).every(function (p) { return p.indexOf("line-height") === -1; }) && figParas.length === 4, true, "figure frame: number, title and note double-spaced, not the picture");
	var figureTimes = "font-family: 'Times New Roman', Times, serif";
	t((wide.html.match(/<(p|div) [^>]*>/g) || []).every(function (tag) { return tag.indexOf(figureTimes) !== -1 && /font-size: 12pt/.test(tag); }), true, "figure font: number, title, picture and note paragraphs name Times New Roman 12 pt");

	// Notes checked against APA 7 for the plots of t tests, descriptives, ANOVA and regression
	var note = function (f) { return f.text.split("\n").slice(3).join(" "); };
	var ttestDesc = buildAPAFigure({ title: "Mischief", containerTitles: ["Descriptives", "Descriptives Plots"], plotName: "ttestDescriptives_plots_Mischief", analysisName: "TTestIndependentSamples",
		options: { descriptivesPlot: true, descriptivesPlotCiLevel: 0.99 }, facts: { panels: 1, plots: [{ geoms: ["GeomErrorbar", "GeomPoint"], x: "Cloak", y: "Mischief" }] }, variables: ["Mischief", "Cloak"] }, 1);
	t(note(ttestDesc).indexOf("Points show means; error bars represent 99% confidence intervals.") !== -1, true, "figure: t test descriptives plots show confidence intervals at their level");
	t(ttestDesc.text.split("\n")[1], "Mean Mischief by Cloak", "figure: a title of section names gets one from the axes, saying the points are means");
	var oneSample = buildAPAFigure({ title: "", plotName: "ttestDescriptives_plots_Difference", analysisName: "TTestOneSample", options: { descriptivesPlotCiLevel: 0.95, testValue: 16 },
		facts: { panels: 1, plots: [{ geoms: ["GeomErrorbar", "GeomPoint", "GeomHline"], x: null, y: "Difference" }] }, variables: ["Difference"] }, 1);
	t(note(oneSample).indexOf("Points show means; error bars represent 95% confidence intervals. The dashed line shows the test value of 16.") !== -1, true, "figure: the one-sample test value line is explained");
	var paired = buildAPAFigure({ title: "Moon - Other", plotName: "ttestDescriptives_plots_Moon - Other", analysisName: "TTestPairedSamples", options: { descriptivesPlotCiLevel: 0.95 },
		facts: { panels: 1, plots: [{ geoms: ["GeomErrorbar", "GeomPoint", "GeomLine"], x: null, y: null }] }, variables: ["Moon", "Other"] }, 1);
	t(paired.todo.indexOf("say what the y axis shows") !== -1, true, "figure: an unlabelled y axis is explained in the note");
	var rain = buildAPAFigure({ title: "Mischief", plotName: "ttestDescriptives_plotsRainCloud_Mischief", analysisName: "TTestIndependentSamples", options: {},
		facts: { panels: 1, plots: [{ geoms: ["GeomFlatViolin", "GeomBoxplot", "GeomErrorbar", "GeomPoint"], x: "Cloak", y: "Mischief" }] }, variables: ["Mischief", "Cloak"] }, 1);
	t(note(rain).indexOf("Boxes show the middle 50% of scores") !== -1 && note(rain).indexOf("distribution of scores") !== -1 && rain.todo.indexOf("say what the error bars show") === -1, true, "figure: box plots explain the box, not error bars");
	var density = buildAPAFigure({ title: "sales", plotName: "densityPlot_sales", analysisName: "Descriptives", options: { scatterPlotRegressionLineCi: true, scatterPlotRegressionLineCiLevel: 0.95 },
		facts: { panels: 1, plots: [{ geoms: ["GeomRibbon", "GeomLine"], x: "sales", y: "Density" }] }, variables: ["sales"] }, 1);
	t(note(density).indexOf("band") === -1, true, "figure: a density's filled shape isn't a confidence band");
	var interval = buildAPAFigure({ title: "sales", plotName: "IntervalPlots_sales", analysisName: "Descriptives", options: {}, facts: { panels: 1, plots: [{ geoms: ["GeomPoint", "GeomErrorbar"], x: null, y: "sales" }] }, variables: ["sales"] }, 1);
	t(note(interval).indexOf("Points show means; error bars represent 95% confidence intervals.") !== -1, true, "figure: interval plots explained");
	var marginal = buildAPAFigure({ title: "adverts", plotName: "marginalPlotsContainer_adverts", analysisName: "RegressionLinear",
		options: { coefficientCi: true, coefficientCiLevel: 0.95, marginalPlotCi: true, marginalPlotCiLevel: 0.95, marginalPlotPredictionInterval: true, marginalPlotPredictionIntervalLevel: 0.9 },
		facts: { panels: 1, plots: [{ geoms: ["GeomRibbon", "GeomLine"], x: "adverts", y: "sales" }] }, variables: ["adverts", "sales"] }, 1);
	t(note(marginal).indexOf("The shaded band shows the 95% confidence interval and the dashed lines the 90% prediction interval.") !== -1, true, "figure: the confidence band and the dashed prediction lines both explained");
	var marginalRug = buildAPAFigure({ title: "adverts", plotName: "marginalPlotsContainer_adverts", analysisName: "RegressionLinear", options: { marginalPlotPredictionInterval: true, marginalPlotPredictionIntervalLevel: 0.95 },
		facts: { panels: 1, plots: [{ geoms: ["GeomLine", "GeomRug"], x: "adverts", y: "sales" }] }, variables: ["adverts", "sales"] }, 1);
	t(note(marginalRug).indexOf("The dashed lines show the 95% prediction interval. Tick marks along the x axis show the observed values.") !== -1, true, "figure: prediction lines alone, and rug marks, explained");
	var qqReg = buildAPAFigure({ title: "Q-Q Plot Standardized Residuals", plotName: "modelContainer_residualsQQPlot", analysisName: "RegressionLinear", options: { dependent: "sales" },
		facts: { panels: 1, plots: [{ geoms: ["GeomPoint", "GeomLine"], x: "Theoretical quantiles", y: "Observed quantiles" }] }, variables: ["sales", "adverts"] }, 1);
	t(qqReg.text.split("\n")[1], "Q-Q Plot of Standardized Residuals for Sales", "figure: a regression Q-Q plot gets a title naming the outcome");
	var partial = buildAPAFigure({ title: "", plotName: "partialPlotContainer_adverts", analysisName: "RegressionLinear", options: { dependent: "sales" },
		facts: { panels: 1, plots: [{ geoms: ["GeomPoint", "GeomLine"], x: "Residuals adverts", y: "Residuals sales" }] }, variables: ["sales", "adverts"] }, 1);
	t(partial.text.split("\n")[1], "Partial Regression Plot for Adverts", "figure: partial regression plots name their predictor");
	var jaspPicture = buildAPAFigure({ title: "Mischief", plotName: "ttestDescriptives_plots_Mischief", analysisName: "TTestIndependentSamples", options: { descriptivesPlot: true, descriptivesPlotCiLevel: 0.95 }, facts: null, variables: ["Mischief"] }, 1);
	t(note(jaspPicture).indexOf("Error bars represent 95% confidence intervals.") !== -1, true, "figure: JASP's own picture still gets its error bars explained");
	var dots = buildAPAFigure({ title: "sales", plotName: "DotPlots_sales", analysisName: "Descriptives", options: {}, facts: { panels: 1, plots: [{ geoms: ["GeomDotplot"], x: "sales", y: null, yHidden: true }] }, variables: ["sales"] }, 1);
	t(dots.todo.indexOf("say what the y axis shows"), -1, "figure: a hidden axis needs no title");
	var box = buildAPAFigure({ title: "sales", plotName: "boxPlot_sales", analysisName: "Descriptives", options: {}, facts: { panels: 1, plots: [{ geoms: ["GeomBoxplot", "GeomPoint"], x: "Total", y: "sales" }] }, variables: ["sales"] }, 1);
	t(box.text.split("\n")[1] + " | " + (note(box).indexOf("Dots show individual scores.") !== -1), "Distribution of Sales | true", "figure: an ungrouped box plot is a distribution, its dots explained");
	var boxOut = buildAPAFigure({ title: "sales", plotName: "boxPlot_sales", analysisName: "Descriptives", options: {}, facts: { panels: 1, plots: [{ geoms: ["GeomErrorbar", "GeomBoxplot", "GeomPoint"], x: "Total", y: "sales", boxOutliers: true }] }, variables: ["sales"] }, 1);
	t((note(boxOut).indexOf("Dots show outliers, scores beyond the whiskers.") !== -1) + " | " + (note(boxOut).indexOf("individual scores") !== -1), "true | false", "figure: JASP's outlier dots in a box plot are named as outliers, not as every score");
	var boxJit = buildAPAFigure({ title: "sales", plotName: "boxPlot_sales", analysisName: "Descriptives", options: {}, facts: { panels: 1, plots: [{ geoms: ["GeomBoxplot", "GeomPoint"], x: "Total", y: "sales", boxOutliers: false }] }, variables: ["sales"] }, 1);
	t(note(boxJit).indexOf("Dots show individual scores.") !== -1, true, "figure: jittered dots in a box plot are the scores");
	var densityTitle = buildAPAFigure({ title: "", plotName: "densityPlot_sales", analysisName: "Descriptives", options: {}, facts: { panels: 1, plots: [{ geoms: ["GeomRibbon"], x: "sales", y: "Density" }] }, variables: ["sales"] }, 1);
	t(densityTitle.text.split("\n")[1], "Distribution of Sales", "figure: variable names in suggested titles are written as the tables write them");
	var tidyTitle = buildAPAFigure({ title: "Mean TimeOfDay and drp: exam_score", plotName: "plot", analysisName: "Descriptives", options: {}, facts: { panels: 1, plots: [] }, variables: ["TimeOfDay", "drp", "exam_score", "x"] }, 1);
	t(tidyTitle.text.split("\n")[1], "Mean Time of Day and drp: Exam Score [say what the figure shows]", "figure titles: a colon left in a title asks what the figure shows; variable names tidied as the axes are, short unclear names kept as written");
	t(_apaTidyVariableNames("x by TimeOfDay", ["x", "TimeOfDay", "Time"]), "x by Time of Day", "figure titles: one-letter names and names inside longer ones are left alone");
	// APA 7, 7.25 (RULES A3): a title isn't overly general. Section names around a variable ("Boxplots: Score") don't
	// say what is shown, and a suggestion keeps JASP's own words that tell neighbouring figures apart.
	var box2 = buildAPAFigure({ title: "Score", containerTitles: ["Boxplots"], plotName: "descriptivesContainer_boxPlots_Score", analysisName: "Anova", options: {},
		facts: { panels: 1, plots: [{ geoms: ["GeomBoxplot", "GeomPoint"], x: "Group", y: "Score" }] }, variables: ["Score", "Group"] }, 1);
	t(box2.title + " | " + box2.todo.join("|"), "Distribution of Score by Group | ", "figure titles: 'Boxplots: Score' becomes a title saying what is plotted");
	var boxNoFacts = buildAPAFigure({ title: "Score", containerTitles: ["Boxplots"], plotName: "descriptivesContainer_boxPlots_Score", analysisName: "Anova", options: {}, facts: null, variables: ["Score", "Group"] }, 1);
	t(boxNoFacts.text.split("\n")[1] + " | " + boxNoFacts.todo.join("|"), "Boxplot of Score | check the suggested title", "figure titles: section names and a variable, with nothing better, give the heading's kind of plot of the variable");
	var estimates = buildAPAFigure({ title: "Age", containerTitles: ["Estimates plots"], plotName: "estimatesPlots_Age", analysisName: "RegressionLogistic", options: {}, facts: null, variables: ["Age", "Survived"] }, 1);
	t(estimates.title + " | " + estimates.todo.join("|"), "Estimates Plot of Age | check the suggested title", "figure titles: 'Estimates Plots: Age' without facts is the heading's kind of plot of Age, to check");
	var described = buildAPAFigure({ title: "Measurements by part", plotName: "gaugeByPart", analysisName: "msaGaugeRR", options: {}, facts: null, variables: ["Part", "Measurement"] }, 1);
	t(described.title + " | " + described.todo.join("|"), "Measurements of Each Part | check the suggested title", "figure titles: a quality-control plot is titled by what it shows, to check (#104)");
	var describedWide = buildAPAFigure({ title: "Measurements by part", plotName: "gaugeByPart", analysisName: "msaGaugeRR", options: {}, facts: null, variables: ["Operator A", "Operator B"] }, 1);
	t(describedWide.todo.join("|"), described.todo.join("|"), "figure titles: a quality-control title's to-dos don't depend on the data's format");
	var bugs = buildAPAFigure({ title: "Gender: Female", containerTitles: ["Descriptives", "Descriptives plots"], plotName: "rmAnovaContainer_descriptivesContainer_containerDescriptivesPlots_Female", analysisName: "AnovaRepeatedMeasures", options: {},
		facts: { panels: 1, plots: [{ geoms: ["GeomErrorbar", "GeomPoint", "GeomLine"], x: "Disgust", y: "Hostility", colour: "Fright" }] }, variables: ["Gender", "Region"] }, 1);
	t(bugs.title, "Mean Hostility by Disgust and Fright for the Female Group", "figure titles: a split's level stays in the suggestion, as its group (no colon)");
	var sem = function (title, container) { return buildAPAFigure({ title: title, containerTitles: container ? [container] : [], plotName: "semMainContainer_pointPlotsContainer_x", analysisName: "standardErrorOfMeasurement", options: {},
		facts: { panels: 1, plots: [{ geoms: ["GeomPoint"], x: "Sum Score", y: "SEM" }] }, variables: ["item1", "item2"] }, 1); };
	t(sem("Thorndike", "Point Plots").title + " | " + sem("Feldt", "Point Plots").title, "Standard Error of Measurement by Sum Score (Thorndike) | Standard Error of Measurement by Sum Score (Feldt)", "figure titles: the method JASP's title names stays in the suggestion, in brackets; SEM in words (#104)");
	t(sem("Combined Plot").title, "Standard Error of Measurement by Sum Score", "figure titles: a name for the kind of plot isn't added to the suggestion");
	var saurus = buildAPAFigure({ title: "dino", containerTitles: ["Correlation plots"], plotName: "matrixPlot_dino", analysisName: "Descriptives", options: { variables: ["y", "x"] }, facts: { panels: 4, plots: [] }, variables: ["y", "x", "dataset"] }, 1);
	t(saurus.title, "Correlation Between y and x (Dino)", "figure titles: a split's level ('dino', which the plot's name ends in) stays in a kind's title, also in the first figure");
	var saurus2 = buildAPAFigure({ title: "slant_up", containerTitles: ["Correlation plots"], plotName: "matrixPlot_slant_up", analysisName: "Descriptives", options: { variables: ["y", "x"] }, facts: { panels: 4, plots: [] }, variables: ["y", "x", "dataset"],
		earlierTitles: [{ number: 1, title: "Correlation Between y and x", containers: ["Correlation plots"] }] }, 2);
	t(saurus2.title + " | " + saurus2.todo.join("|"), "Correlation Between y and x (Slant Up) | check the suggested title|write out or explain these names: y, x", "figure titles: a split's level ('slant_up') tells a kind's title apart from an earlier figure's, in title case");
	var pair = buildAPAFigure({ title: "Revise vs. Exam", containerTitles: ["Scatter Plots"], plotName: "corrPlot_Revise_Exam", analysisName: "Correlation", options: { variables: ["Revise", "Exam", "Anxiety"] },
		facts: { panels: 1, plots: [{ geoms: ["GeomPoint", "GeomLine"], x: "Revise", y: "Exam" }] }, variables: ["Revise", "Exam", "Anxiety"] }, 1);
	t(pair.title, "Correlation Between Revise and Exam", "figure titles: one pair's scatter plot names its pair, not every variable of the matrix");
	var zombie = buildAPAFigure({ title: "Prior and Posterior", containerTitles: ["Inferential Plots", "Outcome - Hungry"], plotName: "binomContainer_inferentialPlots_Outcome - Hungry_priorPosteriorPlot", analysisName: "BinomialTestBayesian", options: {},
		facts: { panels: 1, plots: [{ geoms: ["GeomLine", "GeomPoint"], x: "Population proportion θ", y: "Density" }] }, variables: ["Outcome"] }, 1);
	t(zombie.title, "Prior and Posterior Distributions of Population Proportion θ for the Outcome Level Hungry", "figure titles: a kind's own title is preferred to section names around it, its axis text in title case and the binomial outcome as a level");
	var earlier = [{ number: 1, title: "Prior and Posterior Distributions of Population Proportion θ for the Outcome Level Hungry." }];
	var zombie2 = buildAPAFigure({ title: "Prior and Posterior", containerTitles: ["Inferential Plots", "Outcome - Hungry"], plotName: "binomContainer_inferentialPlots_Outcome - Hungry_priorPosteriorPlot", analysisName: "BinomialTestBayesian", options: {},
		facts: { panels: 1, plots: [{ geoms: ["GeomLine", "GeomPoint"], x: "Population proportion θ", y: "Density" }] }, variables: ["Outcome"], earlierTitles: earlier }, 3);
	t(zombie2.todo.indexOf("make the title differ from Figure 1's") !== -1 && zombie2.text.split("\n")[1].indexOf("[say how it differs from Figure 1]") !== -1, true, "figure titles: a title the same as an earlier figure's asks how it differs");
	t(sem("Thorndike", "Point Plots").todo.join("|").indexOf("differ"), -1, "figure titles: no twin without earlier figures");
	// RULES A3: levels of a split as their own part, section names inside one title, headings ending in plots or chart
	var stereo = buildAPAFigure({ title: "NV", containerTitles: ["Distribution Plots", "fuseTime"], plotName: "distributionPlots_fuseTime_NV", analysisName: "Descriptives", options: {}, facts: null, variables: ["condition", "fuseTime"] }, 1);
	t(stereo.title + " | " + stereo.todo.join("|"), "Distribution of Fuse Time for NV | check the suggested title", "figure titles: 'Distribution Plots: fuseTime: NV' is a variable and a split's level, without a colon");
	var stereoFacts = buildAPAFigure({ title: "NV", containerTitles: ["Distribution Plots", "fuseTime"], plotName: "distributionPlots_fuseTime_NV", analysisName: "Descriptives", options: { splitBy: "condition" },
		facts: { panels: 1, plots: [{ geoms: ["GeomBar"], x: "fuseTime", y: "Counts" }] }, variables: ["condition", "fuseTime"] }, 1);
	t(stereoFacts.title + " | " + stereoFacts.todo.join("|"), "Distribution of Fuse Time for the NV Group | check the suggested title|write out NV", "figure titles: a split's level with the split variable, and an unexplained abbreviation from JASP's title gets a to-do");
	t(note(stereoFacts).indexOf("[write out NV].") !== -1, true, "figure notes: the abbreviation to-do is in the note");
	var sun = buildAPAFigure({ title: "Theirs", containerTitles: ["Descriptives Plots", "Product"], plotName: "containerPlots_Product_Theirs", analysisName: "TTestIndependentSamples", options: {}, facts: null, variables: ["Product", "Rating"] }, 1);
	t(sun.title + " | " + sun.todo.join("|"), "Product for Theirs | make the title say what the figure shows", "figure titles: 'Descriptives Plots: Product: Theirs' leaves out JASP's heading");
	var circular = buildAPAFigure({ title: "July", containerTitles: ["Circular Descriptives Plots", "WindDirection"], plotName: "Plots_WindDirection_July", analysisName: "CircularStatisticsDescriptives", options: {}, facts: null, variables: ["Month", "WindDirection"] }, 1);
	t(circular.title + " | " + circular.todo.join("|"), "Circular Distribution of Wind Direction for July | check the suggested title", "figure titles: a heading ending in Plots is a section name");
	var wholeTitle = buildAPAFigure({ title: "Boxplots: Score", plotName: "p", analysisName: "x", options: {}, facts: null, variables: ["Score"] }, 1);
	t(wholeTitle.title + " | " + wholeTitle.todo.join("|"), "Boxplot of Score | check the suggested title", "figure titles: section names are found inside one title too");
	var pareto = buildAPAFigure({ title: "Complaint", containerTitles: ["Pareto Plots"], plotName: "paretoPlots_Complaint", analysisName: "Descriptives", options: {}, facts: null, variables: ["Complaint"] }, 1);
	t(pareto.title + " | " + pareto.todo.join("|"), "Pareto Plot of Complaint | check the suggested title", "figure titles: 'Pareto Plots: Complaint' is a Pareto plot of the variable");
	var kindWords = buildAPAFigure({ title: "Prior and Posterior", containerTitles: ["Inferential Plots", "CriticalRecall"], plotName: "ttestContainer_inferentialPlots_CriticalRecall_priorAndPosteriorPlot", analysisName: "TTestBayesianOneSample", options: {},
		facts: { panels: 1, plots: [{ geoms: ["GeomLine"], x: "Effect size δ", y: "Density" }] }, variables: ["CriticalRecall"] }, 1);
	t(kindWords.title, "Prior and Posterior Distributions of Effect Size δ for Critical Recall", "figure titles: the kind's title, not 'Inferential Plots: Critical Recall: Prior and Posterior'");
	var cdf = buildAPAFigure({ title: "Empirical vs. Theoretical CDF", containerTitles: ["Maximum likelihood", "Fit Assessment"], plotName: "mleContainer_mleFitAssessment_estCDF", analysisName: "LDnormal", options: {},
		facts: { panels: 1, plots: [{ geoms: ["GeomStep", "GeomLine"], x: "x", y: "F(x)" }] }, variables: ["x"] }, 1);
	t(cdf.title, "Observed and Fitted Cumulative Distributions", "figure titles: a kind's title takes no JASP words without a twin");
	t(sem("IRT-GRM", "Point Plots").todo.join("|"), "check the suggested title|write out IRT-GRM", "figure titles: an abbreviation JASP's title adds that the list doesn't know gets a to-do");
	t(sem("ANOVA", "Point Plots").title + " | " + sem("ANOVA", "Point Plots").todo.join("|") + " | " + /SEM = standard error of measurement/.test(sem("ANOVA", "Point Plots").text), "Standard Error of Measurement by Sum Score (Analysis of Variance) | check the suggested title | true", "figure titles: a known abbreviation added from JASP's title is said in words, and the axis's SEM is written out in the note (#104)");
	// "Mean" isn't written twice: the tidied name already says it
	var meanOf = function (y) { return buildAPAFigure({ title: "", containerTitles: ["Descriptives", "Descriptives plots"], plotName: "anovaContainer_descriptivesContainer_containerDescriptivesPlots_", analysisName: "Anova", options: {},
		facts: { panels: 1, plots: [{ geoms: ["GeomErrorbar", "GeomPoint"], x: "Condition", y: y }] }, variables: [y, "Condition"] }, 1).title; };
	t(meanOf("AveragePleasantness") + " | " + meanOf("mean_rt") + " | " + meanOf("avg score") + " | " + meanOf("Score"), "Average Pleasantness by Condition | Mean Rt by Condition | Avg Score by Condition | Mean Score by Condition", "figure titles: no Mean before a name that starts with a statistic word (Average, Mean, Total, Median, Sum)");
	t(meanOf("Total Score") + " | " + meanOf("Median Time") + " | " + meanOf("Sum Score"), "Total Score by Condition | Median Time by Condition | Sum Score by Condition", "figure titles: no Mean before Total, Median or Sum");
	t(meanOf("SD of RT"), "SD of RT by Condition", "figure titles: no Mean before a name that is another statistic");
	// a suggestion that would be an earlier figure's title takes the containers' words that differ
	var dist = function (c, earlier) { return buildAPAFigure({ title: "", containerTitles: [c, "Empirical plots"], plotName: "distributionResults1_empiricalPlots_hist", analysisName: "LDgammaunivariate", options: {},
		facts: { panels: 1, plots: [{ geoms: ["GeomBar"], x: "contGamma", y: "Density" }] }, variables: ["contGamma"], earlierTitles: earlier }, 2); };
	var gamma = dist("Gamma", []);
	var expo = dist("Exponential", [{ number: 1, title: gamma.title, containers: ["Gamma", "Empirical plots"] }]);
	t(gamma.title + " | " + expo.title + " | " + expo.todo.join("|"), "Distribution of Cont Gamma | Distribution of Cont Gamma (Exponential) | check the suggested title|write out or explain these names: contGamma", "figure titles: the containers' words that differ tell twins apart");
	var bsts = function (c, earlier) { return buildAPAFigure({ title: "", containerTitles: [c], plotName: "p", analysisName: "bayesianStateSpace", options: {}, facts: { panels: 1, plots: [{ geoms: ["GeomPoint"], x: "Time", y: "Distribution" }] }, variables: [], earlierTitles: earlier }, 2).title; };
	t(bsts("Error Plots", [{ number: 1, title: bsts("Control Plots", []), containers: ["Control Plots"] }]), "Distribution by Time (Error)", "figure titles: 'Control Plots' and 'Error Plots' tell twins apart");
	// a split variable saved as { types, value }
	var stereoObject = buildAPAFigure({ title: "NV", containerTitles: ["Distribution Plots", "fuseTime"], plotName: "distributionPlots_fuseTime_NV", analysisName: "Descriptives", options: { splitBy: { types: ["nominal"], value: "condition" } },
		facts: { panels: 1, plots: [{ geoms: ["GeomBar"], x: "fuseTime", y: "Counts" }] }, variables: ["condition", "fuseTime"] }, 1);
	t(stereoObject.title, "Distribution of Fuse Time for the NV Group", "figure titles: the split variable from the saved { types, value } option");
	// a heading of plots is a section name only when it names a general kind
	var logOdds = buildAPAFigure({ title: "Method - Outcome", containerTitles: ["Log Odds Ratio Plots"], plotName: "logOddsRatioPlots_Method - Outcome", analysisName: "ContingencyTablesBayesian", options: {}, facts: null, variables: ["Method", "Outcome"] }, 1);
	t(logOdds.title + " | " + logOdds.todo.join("|"), "Log Odds Ratio of Method and Outcome | check the suggested title|say what the lines and marks show", "figure titles: 'Log Odds Ratio Plots: Method - Outcome' says what is shown");
	// a split's level and the heading under a section stay in a kind's title
	var hypothesis = buildAPAFigure({ title: "", containerTitles: ["Conditional Prior and Posterior Plots"], plotName: "containerBoth_priorAndPosteriorDistributionPlot_Hypothesis Beta", analysisName: "LSbinomialtesting", options: {},
		facts: { panels: 1, plots: [{ geoms: ["GeomLine"], x: "Population proportion θ", y: "Density" }] }, variables: [] }, 1);
	t(hypothesis.title, "Prior and Posterior Distributions of Population Proportion θ (Hypothesis Beta)", "figure titles: the plot name's last part ('Hypothesis Beta') stays in a kind's title");
	var trace = buildAPAFigure({ title: "", containerTitles: ["Traceplot", "pa_with_bmi"], plotName: "bfpackContainer_traceplotContainer_cor1", analysisName: "bfpackCorrelation", options: {},
		facts: { panels: 1, plots: [{ geoms: ["GeomLine"], x: "Iteration", y: "cor1" }] }, variables: [] }, 1);
	t(trace.title, "Trace Plot of cor1 (Pa With Bmi)", "figure titles: the heading under a section name ('pa_with_bmi') stays in a kind's title");
	// figures that would share a title each take the innermost heading that differs
	var twinDist = function (c, other) { return buildAPAFigure({ title: "", containerTitles: [c, "Empirical plots"], plotName: "distributionResults1_empiricalPlots_hist", analysisName: "LDgammaunivariate", options: {},
		facts: { panels: 1, plots: [{ geoms: ["GeomBar"], x: "contGamma", y: "Density" }] }, variables: ["contGamma"], sameTitle: [{ number: 2, title: "Distribution of Cont Gamma", containers: [other, "Empirical plots"] }] }, 1).title; };
	t(twinDist("Gamma", "Exponential") + " | " + twinDist("Exponential", "Gamma"), "Distribution of Cont Gamma (Gamma) | Distribution of Cont Gamma (Exponential)", "figure titles: both figures of a pair take their own heading");
	var capability = buildAPAFigure({ title: "", containerTitles: ["Capability study", "Process capability"], plotName: "capabilityAnalysis_normalCapabilityAnalysis_capabilityPlot", analysisName: "processCapabilityStudies", options: {},
		facts: { panels: 1, plots: [{ geoms: ["GeomBar"], x: "Measurement", y: "Counts" }] }, variables: ["Measurement"], earlierTitles: [{ number: 2, title: "Distribution of Measurement", containers: [] }] }, 3);
	t(capability.title + " | " + capability.todo.join("|"), "Distribution of Measurement (Process Capability) | check the suggested title", "figure titles: only the innermost heading that differs");
	var cdfPeer = buildAPAFigure({ title: "Empirical vs. Theoretical CDF", containerTitles: ["Maximum likelihood", "Fit Assessment"], plotName: "mleContainer_mleFitAssessment_estCDF", analysisName: "LDnormal", options: {},
		facts: { panels: 1, plots: [{ geoms: ["GeomStep", "GeomLine"], x: "x", y: "F(x)" }] }, variables: ["x"], sameTitle: [{ number: 5, title: "Observed and Fitted Cumulative Distributions", containers: ["Maximum likelihood", "Fit Assessment"] }] }, 1);
	t(cdfPeer.title, "Observed and Fitted Cumulative Distributions (Empirical vs. Theoretical CDF)", "figure titles: a kind's title takes JASP's other words when another figure has the same title");
	// suggestions from the axes in title case, names and capitals as written
	var lowerAxes = buildAPAFigure({ title: "", containerTitles: ["Plots"], plotName: "p", analysisName: "x", options: {}, facts: { panels: 1, plots: [{ geoms: ["GeomPoint"], x: "sum score", y: "standard error" }] }, variables: ["item1"] }, 1);
	var capitalAxes = buildAPAFigure({ title: "", plotName: "p", analysisName: "x", options: {}, facts: { panels: 1, plots: [{ geoms: ["GeomPoint"], x: "Variable A", y: "mean of x" }] }, variables: ["x"] }, 1);
	t(lowerAxes.title + " | " + capitalAxes.title, "Standard Error by Sum Score | Mean of x by Variable A", "figure titles: axis suggestions in title case, one-letter names and capitals kept");
	// the abbreviation to-do joins the abbreviation sentence, last in the note
	t(note(sem("IRT-GRM", "Point Plots")).slice(-57), "SEM = standard error of measurement; [write out IRT-GRM].", "figure notes: an abbreviation to write out ends the abbreviation sentence");
	// grouping factors: only nouns with known plurals
	var groupWords = ["ClassID", "child", "Stimulus", "species", "klas", "Mouse", "Bus", "status", "person", "SUBJ", "site_no", "Teacher ID", "schools"].map(function (g) { return _apaGroupWord(g, 12) + "/" + _apaGroupWord(g, 1); }).join(" ");
	t(groupWords, "classes/class children/child stimuli/stimulus groups/group groups/group groups/group groups/group groups/group participants/participant participants/participant sites/site teachers/teacher schools/school", "figure notes: group words only for nouns with known plurals");
	var mixedSchools = function (group, n) { return buildAPAFigure({ title: "Mean Reading by Group", plotName: "p", analysisName: "MixedModelsLMM", options: {}, variables: ["Reading", "Group"], dataSampleSize: { n: n, observations: 600, group: group } }, 1).text.split("\n").pop(); };
	t(mixedSchools("school", 12) + " | " + mixedSchools("Schools", 12) + " | " + mixedSchools("ClassID", 12) + " | " + mixedSchools("pp", 1) + " | " + mixedSchools("cluster_2", 12) + " | " + mixedSchools(undefined, 12),
		"Note. N = 12 schools (600 observations). | Note. N = 12 schools (600 observations). | Note. N = 12 classes (600 observations). | Note. N = 1 participant (600 observations). | Note. N = 12 groups (600 observations). | Note. N = 12 groups (600 observations).", "figure notes: the grouping factor names the groups; participants for subject-like names; singular for 1");
	// "Sequential analysis of the Bayes factor" only for plots of a Bayes factor
	var seq = function (name, analysis, plots) { return buildAPAFigure({ title: "", plotName: name, analysisName: analysis, options: {}, facts: plots ? { panels: 1, plots: plots } : null, variables: [] }, 1); };
	t(seq("ttestContainer_inferentialPlots_drp_sequentialPlot", "TTestBayesianIndependentSamples", [{ geoms: ["GeomLine"], x: "n", y: "BF[10]" }]).title, "Sequential Analysis of the Bayes Factor", "figure titles: a Bayes factor's sequential plot");
	t(seq("ttestContainer_inferentialPlots_drp_sequentialPlot", "TTestBayesianIndependentSamples", null).title, "Sequential Analysis of the Bayes Factor", "figure titles: a Bayes factor's sequential plot without facts, by its name");
	t(seq("sequentialEvidenceStoppingProbabilitiesUnderH0Plot", "BayesFactorSequentialDesign", null).title.indexOf("Sequential Analysis"), -1, "figure titles: stopping probabilities of a Bayes factor design aren't a sequential analysis of the Bayes factor");
	t(seq("containerSequentialTests_sequentialAnalysisPredictivePerformancePlot", "LSbinomialtesting", [{ geoms: ["GeomLine"], x: "Observation", y: "Joint Probability" }]).title.indexOf("Sequential Analysis"), -1, "figure titles: a sequential plot of probabilities isn't one of the Bayes factor");
	t(seq("containerSequentialTests_sequentialAnalysisPredictivePerformancePlot", "LSbinomialtesting", [{ geoms: ["GeomLine"], x: "Observation", y: "\"BF\"[\"10\"]" }]).title, "Sequential Analysis of the Bayes Factor", "figure titles: the same plot showing a Bayes factor is one");
	var figTitle = function (title, vars) { return buildAPAFigure({ title: title, plotName: "plot", analysisName: "Descriptives", options: {}, facts: { panels: 1, plots: [] }, variables: vars }, 1).text.split("\n")[1]; };
	t(figTitle("iPhone use", ["iPhone"]), "iPhone Use", "figure titles: a name with an inner capital stays as written");
	t(figTitle("eBay sales", ["eBay"]), "eBay Sales", "figure titles: eBay");
	t(figTitle("Mean Drp of drp", ["drp"]), "Mean Drp of drp", "figure titles: only the variable itself is held as written");
	t(figTitle("Distribution of height_cm", ["height_cm"]), "Distribution of Height (cm)", "figure titles: a unit at the end of a name goes in brackets");
	t(figTitle("Mean rt_ms", ["rt_ms"]), "Mean rt (ms)", "figure titles: an unclear name before a unit stays as written");
	t(figTitle("log(income_level)", ["income_level"]), "log(Income Level)", "figure titles: a math function keeps its lower case");
	t(figTitle("facGender:facExperim", ["facGender", "facExperim"]), "Fac Gender × Fac Experim", "figure titles: an interaction of two variables");
	t(figTitle("t-test results for exam_score", ["exam_score"]), "t-Test Results for Exam Score", "figure titles: t-test before a noun keeps its hyphen");
	t(figTitle("Bayesian t-test (one-sided)", ["x"]).replace(/ \[.*$/, ""), "Bayesian t Test (One-Sided)", "figure titles: t-test as a noun loses it");
	t(_apaTTest("Results of T-Test and T-Test Results"), "Results of t Test and t-Test Results", "apa: t Test as a noun, t-Test as an adjective");
	t(_apaTTest("Results of T-Tests, T-Test From Summary, P-Value Plot, Z-Score, T-Test-Based"), "Results of t Tests, t Test From Summary, p-Value Plot, z Score, t-Test-Based", "apa: plurals, p and z, nouns before from, compounds");
	t(figTitle("results of t-tests", ["x"]).replace(/ \[.*$/, "") + " | " + figTitle("p-value plot", ["x"]).replace(/ \[.*$/, ""), "Results of t Tests | p-Value Plot", "figure titles: t-tests and p-values");
	t(apaTidyLabel("beta(1, 1)", true).text + " | " + apaTidyLabel("log(x)", true).text, "Beta(1, 1) | log(x)", "apa: a distribution's name gets its capital, a math function doesn't");
	t(apaTidyLabel("freq_Hz", true).text + " | " + apaTidyLabel("bp_mmHg", true).text + " | " + apaTidyLabel("dose_mg/kg", true).text, "Freq (Hz) | bp (mmHg) | Dose mg/kg", "apa: units at the end of names keep their spelling");
	t(apaTitleCase("sqrt(x) by group (a), rate (per cent)"), "sqrt(x) by Group (a), Rate (per Cent)", "apa: a one-letter argument, a letter in brackets and a minor word in brackets keep their case");
	t(figTitle("Score in item_s", ["in", "item_s"]), "Score in Item s", "figure titles: a name that is a minor word, a one-letter part of a name");
	t(apaTitleCase("reaction time (ms) by dose (mg/L), area (cm²)"), "Reaction Time (ms) by Dose (mg/L), Area (cm²)", "apa: units in brackets keep their case");
	t(apaTidyLabel("height_cm", true).text + " | " + apaTidyLabel("Height_ms", true).text + " | " + apaTidyLabel("loglik_ml", true).text, "Height (cm) | Height (ms) | Loglik ml", "apa: a unit at the end of a name goes in brackets, ml isn't taken for one");
	t(apaTidyLabel("café_au_lait", true).text, "Café au lait", "apa: names with accents and underscores");
	var panelFig = buildAPAFigure({ title: "exam_score", plotName: "plot", analysisName: "Descriptives", options: {}, facts: { panels: 2, plots: [{ geoms: ["GeomPoint"], x: "Time of Day", y: "Exam Score" }], panelLetters: ["A", "B"], panelHeadings: ["exam_score", "TimeOfDay"] }, variables: ["exam_score", "TimeOfDay"] }, 1);
	t(note(panelFig).indexOf("Panel A: Exam Score. Panel B: Time of Day.") !== -1, true, "panels: variable names in headings written as in titles");
	var marginalFig = buildAPAFigure({ title: "", plotName: "Container_marginalPlotsContainer_TimeOfDay", analysisName: "RegressionLinear", options: { dependent: "exam_score" }, facts: { panels: 1, plots: [{ geoms: ["GeomLine"], x: "Time of Day", y: "Exam Score" }] }, variables: ["TimeOfDay", "exam_score"] }, 1);
	t(note(marginalFig).indexOf("predicted values of exam score,") !== -1, true, "figure: the marginal plot's note writes the dependent variable readably");
	var quoted = buildAPAFigure({ title: 'Scores "high" & low', plotName: "plot", analysisName: "Descriptives", options: {}, facts: { panels: 1, plots: [] }, variables: [], image: { src: "data:image/png;base64,AAAA\"x", widthIn: 5, heightIn: 3.75 } }, 1);
	var quotedImg = new DOMParser().parseFromString(quoted.html, "text/html").querySelector("img");
	t(quotedImg.getAttribute("alt") + " | " + quotedImg.attributes.length + " | " + (quoted.html.indexOf('alt="Scores "') === -1), 'Scores "High" and Low. | 5 | true', "figure: quotes in the title can't leave the alt attribute");
	// alt text: the figure's own title and what the facts say it draws (#78)
	var altOf = function (fig) { return new DOMParser().parseFromString(fig.html, "text/html").querySelector("img").getAttribute("alt"); };
	var beer = buildAPAFigure({ title: "", containerTitles: ["Descriptives", "Descriptives Plots"], plotName: "anovaContainer_descriptivesContainer_containerDescriptivesPlots_", analysisName: "Anova", options: {},
		facts: { panels: 1, plots: [{ geoms: ["GeomBar", "GeomErrorbar"], x: "Alcohol", y: "Mean Attractiveness" }] }, variables: ["Attractiveness", "Alcohol"], image: { src: "data:image/png;base64,AAAA", widthIn: 5, heightIn: 3.75 } }, 2);
	t(altOf(beer), beer.title + ". Bar chart; x: Alcohol, y: Mean Attractiveness.", "figure alt: the figure's own title, its kind and its axes");
	t(altOf(beer).indexOf("Descriptives Plots"), -1, "figure alt: not JASP's section names");
	var untitled = buildAPAFigure({ title: "", containerTitles: [], plotName: "p", analysisName: "Other", options: {}, facts: null, variables: [], image: { src: "data:image/png;base64,AAAA", widthIn: 5, heightIn: 3.75 } }, 4);
	t(altOf(untitled), "Figure 4.", "figure alt: never empty, a figure without a title is named by its number");
	var twoPanels = buildAPAFigure({ title: "Distribution of Score", plotName: "p", analysisName: "Descriptives", options: {}, variables: ["Score", "Group"], image: { src: "data:image/png;base64,AAAA", widthIn: 5, heightIn: 3.75 },
		facts: { panels: 2, plots: [{ geoms: ["GeomHistogram"], x: "Score", y: "Counts" }, { geoms: ["GeomHistogram"], x: "Score", y: "Counts" }] } }, 1);
	t(altOf(twoPanels), "Distribution of Score. Histogram in 2 panels; x: Score, y: Counts.", "figure alt: the number of panels");
	var mathAxis = _apaFigureAltText("Prior and Posterior", { panels: 1, plots: [{ geoms: ["GeomLine"], x: "sigma[1]^2 ~ \"Value\"", y: "frac(a, b)" }] }, [], 1);
	t(mathAxis, "Prior and Posterior. Line chart; x: σ₁² Value.", "figure alt: plotmath axis titles as drawn, ones only R can draw left out");
	t(_apaFigureAltText("Group Means", { panels: 1, plots: [{ geoms: ["GeomPoint", "GeomErrorbar"], x: "time_of_day", y: null }] }, ["time_of_day"], 1), "Group Means. Point plot with error bars; x: Time of Day.", "figure alt: variable names written readably, a missing axis title left out");
	t(_apaAttribute("a\"b'c<d&"), "a&quot;b&#39;c&lt;d&amp;", "apa: attribute values escape both quotes");
	t(_apaPlain('Title<img src="x" onerror="alert(1)">'), "Title", "apa: plain text from HTML without loading or running anything");
	var two = buildAPAFigure({ title: "Correlation plot", plotName: "matrixPlot", analysisName: "Descriptives", options: { variables: { value: ["sales", "adverts"] } }, facts: { panels: 4, plots: [] }, variables: ["adverts", "sales"] }, 1);
	t(two.text.split("\n")[1], "Correlation Between Sales and Adverts", "figure: two variables, in the plot's order");
	var oneTitle = buildAPAFigure({ title: "", plotName: "ttestDescriptives_plots_Difference", analysisName: "TTestOneSample", options: { testValue: 16, descriptivesPlotCiLevel: 0.95 }, facts: { panels: 1, plots: [{ geoms: ["GeomPoint"], x: null, y: "Difference" }] }, variables: ["Difference"] }, 1);
	t(oneTitle.text.split("\n")[1], "Mean Difference Compared With the Test Value of 16", "figure: one-sample plot title");
	var pairTitle = buildAPAFigure({ title: "Moon - Other", containerTitles: ["Descriptives", "Descriptives Plots"], plotName: "ttestDescriptives_plots_Moon - Other", analysisName: "TTestPairedSamples", options: {}, facts: { panels: 1, plots: [{ geoms: ["GeomPoint"], x: null, y: null }] }, variables: ["Moon", "Other"] }, 1);
	t(pairTitle.text.split("\n")[1] + " | " + pairTitle.todo.indexOf("make the title say what the figure shows"), "Mean [what was measured] in the Moon and Other Conditions | " + pairTitle.todo.indexOf("make the title say what the figure shows"), "figure: paired plot title names both measures as conditions, the measure left to fill in (#104)");
	t(pairTitle.todo.indexOf("make the title say what the figure shows") !== -1 && /\[what was measured\]/.test(pairTitle.html), true, "figure: the measure a paired plot doesn't name is a highlighted gap");
	var pairedBars = buildAPAFigure({ title: "", plotName: "ttestDescriptives_plots_Moon - Other", analysisName: "TTestPairedSamples", options: { descriptivesPlotCiLevel: 0.95 }, facts: { panels: 1, plots: [{ geoms: ["GeomErrorbar", "GeomPoint"], x: null, y: "Score" }] }, variables: ["Moon", "Other"] }, 1);
	t(note(pairedBars).indexOf("Points show means; error bars represent 95% confidence intervals, adjusted for the within-subjects design.") !== -1, true, "figure: paired t test bars are within-subjects intervals");
	var oneRain = buildAPAFigure({ title: "", plotName: "ttestDescriptives_plotsRainCloud_Difference", analysisName: "TTestOneSample", options: { testValue: 16 }, facts: { panels: 1, plots: [{ geoms: ["GeomPoint", "GeomPolygon", "GeomBoxplot", "GeomHline"], x: null, y: "Difference" }] }, variables: ["Difference"] }, 1);
	t(oneRain.text.split("\n")[1], "Distribution of Difference", "figure: a one-sample raincloud is a distribution");
	var marginalTitle = buildAPAFigure({ title: "", plotName: "Container_marginalPlotsContainer_adverts", analysisName: "RegressionLinear", options: { dependent: "sales" }, facts: { panels: 1, plots: [{ geoms: ["GeomLine"], x: "adverts", y: "sales" }] }, variables: ["adverts", "sales"] }, 1);
	t(marginalTitle.text.split("\n")[1] + " | " + (note(marginalTitle).indexOf("The line shows predicted values of sales, with the other predictors held at their means.") !== -1), "Predicted Sales by Adverts | true", "figure: marginal plots show predictions");
	var qqNote = buildAPAFigure({ title: "", plotName: "modelContainer_residualsQQPlot", analysisName: "RegressionLinear", options: { dependent: "sales" }, facts: { panels: 1, plots: [{ geoms: ["GeomPoint", "GeomLine"], x: "Theoretical Quantiles", y: "Observed Quantiles" }] }, variables: [] }, 1);
	t(note(qqNote).indexOf("The diagonal line shows where") !== -1, true, "figure: the Q-Q diagonal explained");
	var matrix = buildAPAFigure({ title: "Correlation plot", plotName: "matrixPlot", analysisName: "Descriptives", options: {}, facts: { panels: 9, plots: [] }, variables: ["sales", "adverts", "airplay"] }, 1);
	t(matrix.text.split("\n")[1], "Correlations Among Sales, Adverts, and Airplay", "figure: correlation matrix title lists the variables");
	// Lists from R's JSON writer that aren't arrays: a jaspGraphsPlot's named subplots become an object, a list of one a bare value
	var named = buildAPAFigure({ title: "x1 - y1", containerTitles: ["Descriptives Plots"], plotName: "modelContainer_descriptivePlotsContainer_x1 - y1", analysisName: "RegressionLinear",
		options: { descriptivePlotErrorBar: true, descriptivePlotErrorBarType: "ci", descriptivePlotCiLevel: 0.95 },
		facts: { panels: 1, plots: { mainPlot: { geoms: ["GeomJaspPoint", "GeomSmooth", "GeomRangeFrame"], x: "x1", y: "y1", text: null } } }, variables: ["x1", "y1"] }, 1);
	t(named.text.split("\n")[1], "y1 Plotted Against x1", "figure: facts with named plots (an object, not an array) still build; a scatter plot is y plotted against x (#104)");
	var single = buildAPAFigure({ title: "", plotName: "descriptivesPlot", analysisName: "Anova", options: { descriptivePlotErrorBarType: "se" },
		facts: { panels: 1, plots: [{ geoms: "GeomErrorbar", x: "group", y: "score", text: "SE" }] }, variables: ["group", "score"] }, 1);
	t(note(single).indexOf("Error bars represent standard errors.") !== -1, true, "figure: a single geom as a bare string still counts");
	var empty = buildAPAFigure({ title: "Plot", containerTitles: {}, plotName: "somePlot", analysisName: "Something", options: [], facts: { panels: 0, plots: {} }, variables: {} }, 1);
	t(empty.text.split("\n")[0], "Figure 1", "figure: empty lists written as {} still build");
	t(_apaSuggestFigureTitle({ plots: { mainPlot: { x: "x1", y: "y1" } } }), "y1 by x1", "figure: a suggested title from named plots");
	t(_apaFigureIntervalNote({ plotName: "descriptivesPlot", options: { descriptivePlotErrorBarType: "ci", descriptivePlotCiLevel: 0.9 }, facts: { plots: { a: { geoms: "GeomErrorbar" } } } }).text, "Error bars represent 90% confidence intervals.", "figure: interval note from named plots and a bare geom");

	// Notes by plot kind (apaFigureKinds): lines, bands, colours and dots explained; no error-bar to-do for marks that aren't error bars
	var priorPost = buildAPAFigure({ title: "", containerTitles: ["Inferential Plots", "CriticalRecall"], plotName: "ttestContainer_inferentialPlots_CriticalRecall_priorAndPosteriorPlot", analysisName: "TTestBayesianIndependentSamples", options: {},
		facts: { panels: 4, plots: [{ geoms: ["GeomText"], text: ["\"BF[0]['-'] == 11.7107\"", "\"BF['-'][0] ==  0.0854\""], xHidden: true, yHidden: true },
			{ geoms: ["GeomBar", "GeomText"], text: ["\"data | H0\"", "\"data | H-\""], xHidden: true, yHidden: true },
			{ geoms: ["GeomText"], text: ["\"95% CI: [−0.294, −0.002]\"", "\"Median: −0.063\""], xHidden: true, yHidden: true },
			{ geoms: ["GeomJaspLine", "GeomPoint", "GeomErrorbar", "GeomRangeFrame"], x: "paste(\"Effect Size\", ~delta)", y: "Density" }] }, variables: ["CriticalRecall"] }, 1);
	t(note(priorPost).indexOf("The solid line shows the posterior distribution and the dashed line the prior distribution.") !== -1
		&& note(priorPost).indexOf("The horizontal bar shows the 95% credible interval of the posterior.") !== -1
		&& note(priorPost).indexOf("The pie chart shows the posterior probability of each hypothesis") !== -1, true, "figure kinds: prior and posterior lines, the credible interval from the image, the pie");
	t(priorPost.todo.indexOf("say what the error bars show") + " | " + (note(priorPost).indexOf("confidence interval") !== -1), "-1 | false", "figure kinds: a Bayesian interval is a credible interval, with no error-bar to-do");
	t(note(priorPost).indexOf("BF₀₋ = Bayes factor in favour of the null hypothesis over a negative effect; BF₋₀ = Bayes factor in favour of a negative effect over the null hypothesis; CI = credible interval.") !== -1, true, "figure abbreviations: signed Bayes factors from plotmath, and CI as a credible interval, in the order they appear");
	t(priorPost.text.split("\n")[1], "Prior and Posterior Distributions of Effect Size δ for Critical Recall", "figure titles: prior and posterior plots titled by kind, for their variable");

	var pdf = buildAPAFigure({ title: "", containerTitles: ["Probability Density Function"], plotName: "plotPDF_pdfPlot", analysisName: "LDgaussianunivariate", options: {},
		facts: { panels: 1, plots: [{ geoms: ["GeomFunction", "GeomArea", "GeomText", "GeomSegment", "GeomLinerange", "GeomJaspPoint", "GeomRangeFrame"], x: null, y: "Density", text: ["0.08"] }] } }, 1);
	t(pdf.todo.indexOf("say what the error bars show") + " | " + (note(pdf).indexOf("The curve shows the probability density. The shaded area shows the probability of the chosen interval.") !== -1), "-1 | true", "figure kinds: a pdf plot's marker isn't an error bar; its curve and area are explained");
	var acf = buildAPAFigure({ title: "Autocorrelation Function", plotName: "acfPlot", analysisName: "StationarityTimeSeries", options: { acfCi: true, acfCiLevel: 0.95 },
		facts: { panels: 1, plots: [{ geoms: ["GeomLinerange", "GeomRibbon", "GeomSegment"], x: "Lag", y: "ACF" }] } }, 1);
	t(acf.todo.indexOf("say what the error bars show") + " | " + (note(acf).indexOf("The shaded band marks the 95% confidence bounds for zero autocorrelation.") !== -1) + " | " + (note(acf).indexOf("ACF = autocorrelation function") !== -1), "-1 | true | true", "figure kinds: ACF spikes aren't error bars; the band and ACF explained");
	var chart = buildAPAFigure({ title: "", plotName: "controlCharts_plot", analysisName: "variablesChartsSubgroups", options: {},
		facts: { panels: 1, plots: [{ geoms: ["GeomStep", "GeomLabel", "GeomJaspLine", "GeomJaspPoint"], x: "Time", y: "Sample Average", text: ["\"CL = −7.08\"", "\"LCL = −9.56\"", "\"UCL = −4.6\""] }] } }, 1);
	t(note(chart).indexOf("The solid line shows the centre line and the dashed lines the control limits.") !== -1 && note(chart).indexOf("red") === -1
		&& note(chart).indexOf("CL = centre line; LCL = lower control limit; UCL = upper control limit.") !== -1, true, "figure kinds: control limits explained, their abbreviations defined in order");
	t(chart.text.split("\n")[1], "Subgroup Means and Ranges of the Measurements", "figure titles: an untitled control chart is named by what it charts (#104)");
	var refLine = buildAPAFigure({ title: "Weights", plotName: "weightsPlot", analysisName: "Something", options: {}, facts: { panels: 1, plots: [{ geoms: ["GeomPoint", "GeomHline"], x: "Index", y: "Weight" }] } }, 1);
	t(refLine.todo.indexOf("say what the lines show") !== -1, true, "figure kinds: an unknown kind with a reference line asks what the lines show");
	var barZero = buildAPAFigure({ title: "Means", plotName: "barPlot", analysisName: "Something", options: {}, facts: { panels: 1, plots: [{ geoms: ["GeomBar", "GeomHline"], x: "Group", y: "Score" }] } }, 1);
	t(barZero.todo.indexOf("say what the lines show"), -1, "figure kinds: a bar chart's zero line needs no explanation");
	var aoq = buildAPAFigure({ title: "AOQ Curve", plotName: "singleContainer_aoqCurve", analysisName: "AnalyzeAttributePlan", options: {},
		facts: { panels: 1, plots: [{ geoms: ["GeomPoint", "GeomLine", "GeomHline", "GeomText"], x: "Proportion Non-conforming", y: "AOQ", text: ["\"AOQL: 0.026\""] }] } }, 1);
	t(aoq.todo.indexOf("say what the lines show") + " | " + (note(aoq).indexOf("AOQL = average outgoing quality limit") !== -1), "-1 | true", "figure abbreviations: AOQ and AOQL defined, the labelled line explained");
	var scatter = buildAPAFigure({ title: "sales - adverts", plotName: "scatterPlots_sales - adverts", analysisName: "Descriptives",
		options: { scatterPlotRegressionLine: true, scatterPlotRegressionLineType: "linear", scatterPlotRegressionLineCi: true, scatterPlotRegressionLineCiLevel: 0.9 },
		facts: { panels: 1, plots: [{ geoms: ["GeomJaspPoint", "GeomSmooth", "GeomRibbon", "GeomLine"], x: "adverts", y: "sales" }] }, variables: ["sales", "adverts"] }, 1);
	t(note(scatter).indexOf("The line shows the least-squares regression fit.") !== -1 && note(scatter).indexOf("The shaded band shows the 90% confidence interval.") !== -1, true, "figure kinds: the regression line and its band at the option's level");
	// Descriptives' correlation plot draws a least-squares line; the Scatter plots section's smoother isn't its option
	var corrLine = function (name) { return note(buildAPAFigure({ title: "", plotName: name, analysisName: "Descriptives", options: { scatterPlot: false, scatterPlotRegressionLineType: "smooth", variables: ["sales", "adverts"] },
		facts: { panels: 4, plots: [{ geoms: ["GeomJaspPoint", "GeomLine"], x: "adverts", y: "sales" }] }, variables: ["sales", "adverts"] }, 1)); };
	t(corrLine("matrixPlot").indexOf("The line shows the least-squares regression fit.") !== -1 && corrLine("matrixPlot").indexOf("loess") === -1, true, "figure kinds: a correlation plot's line is the least-squares fit, whatever the scatter plots' option says");
	t(corrLine("scatterPlots_sales - adverts").indexOf("The curve shows a smoothed (loess) fit.") !== -1, true, "figure kinds: a scatter plot with the smooth option draws a loess curve");
	var ldQQ = buildAPAFigure({ title: "", plotName: "mleContainer_mleFitAssessment_qqplot", analysisName: "LDgamma", options: {}, facts: { panels: 1, plots: [{ geoms: ["GeomLine", "GeomPoint"], x: "Theoretical", y: "Sample" }] } }, 1);
	t(note(ldQQ).indexOf("if the data followed the fitted distribution") !== -1 && ldQQ.text.split("\n")[1] === "Q-Q Plot of the Fitted Distribution" && note(ldQQ).indexOf("Q-Q = quantile-quantile") !== -1, true, "figure kinds: a fitted-distribution Q-Q plot, its title and Q-Q defined");
	var forest = buildAPAFigure({ title: "Forest Plot", plotName: "forestPlot", analysisName: "BayesianBinomialMetaAnalysis", options: {}, facts: { panels: 1, plots: [{ geoms: ["GeomPolygon", "GeomPoint", "GeomSegment", "GeomText"], x: "Effect Size", y: null }] } }, 1);
	t(note(forest).indexOf("horizontal lines its confidence interval. The diamond shows the pooled estimate and its credible interval.") !== -1 && forest.todo.indexOf("say what the y axis shows") === -1, true, "figure kinds: a Bayesian forest plot's study rows have confidence intervals, only the pooled estimate a credible one; no y title needed");
	var heat = buildAPAFigure({ title: "Heatmap", plotName: "heatmaps", analysisName: "Correlation", options: {}, facts: { panels: 1, plots: [{ geoms: ["GeomTile", "GeomText"], x: "", y: null }] } }, 1);
	t(heat.todo.indexOf("say what the y axis shows"), -1, "figure: a heatmap gets no y-axis to-do");
	var robustBF = buildAPAFigure({ title: "", plotName: "ttestContainer_robustnessPlot", analysisName: "TTestBayesianOneSample", options: {}, facts: { panels: 1, plots: [{ geoms: ["GeomJaspLine"], x: "Cauchy prior width", y: "BF[1][0]", text: ["BF[\"+\"][0]", "max BF"] }] } }, 1);
	t(note(robustBF).indexOf("BF₁₀ = Bayes factor in favour of the alternative hypothesis") !== -1 && note(robustBF).indexOf("BF₊₀ = Bayes factor in favour of a positive effect") !== -1 && note(robustBF).indexOf("BF = Bayes factor") !== -1, true, "figure abbreviations: BF₁₀ from BF[1][0], BF₊₀ from a quoted sign, and a plain BF");
	var mcd = buildAPAFigure({ title: "McDonald's omega", plotName: "x", analysisName: "reliabilityUnidimensionalBayesian", options: {}, facts: { panels: 1, plots: [{ geoms: ["GeomPoint"], x: "Item", y: "McDonald's omega" }] } }, 1);
	t(/McDonald =/.test(mcd.text), false, "figure abbreviations: a name such as McDonald isn't an abbreviation");
	var anovaWord = buildAPAFigure({ title: "", plotName: "x", analysisName: "msaGaugeRR", options: {}, facts: { panels: 1, plots: [{ geoms: ["GeomBar"], x: "Source", y: "Percent", text: ["ANOVA"] }] } }, 1);
	t(note(anovaWord).indexOf("ANOVA = analysis of variance") !== -1, true, "figure abbreviations: ANOVA defined");
	var bayesCi = buildAPAFigure({ title: "drp", plotName: "x", analysisName: "TTestBayesianIndependentSamples", options: {}, facts: { panels: 1, plots: [{ geoms: ["GeomPoint"], y: "Mean (95% CI)" }] }, variables: ["drp"] }, 1);
	t(note(bayesCi).indexOf("CI = credible interval") !== -1 && note(bayesCi).indexOf("confidence") === -1, true, "figure abbreviations: never CI = confidence interval in a Bayesian figure");

	var order = buildAPAFigure({ title: "", plotName: "modelContainer_residualsQQPlot", analysisName: "RegressionLinear", options: { dependent: "sales" }, dataSampleSize: { n: 100 },
		facts: { panels: 1, plots: [{ geoms: ["GeomPoint", "GeomLine"], x: "Theoretical Quantiles", y: "Observed Quantiles" }] }, variables: [] }, 1);
	t(/N = 100\. Q-Q = quantile-quantile\.$/.test(note(order)), true, "figure note order: the sample size before the definitions, which come last");
	var learnBayes = buildAPAFigure({ title: "Posterior", plotName: "containerPlotsPosterior_plotsPosterior", analysisName: "LSbinomialestimation", options: {}, facts: { panels: 1, plots: [{ geoms: ["GeomLine"], x: "Population Proportion", y: "Density", text: ["95% CI"] }] } }, 1);
	t(note(learnBayes).indexOf("CI = credible interval") !== -1, true, "figure abbreviations: Learn Bayes intervals are credible intervals");
	var bainDesc = buildAPAFigure({ title: "", plotName: "bainContainer_descriptivesPlots_age", analysisName: "BainTTestBayesianOneSample", options: { credibleInterval: 0.95 }, facts: { panels: 1, plots: [{ geoms: ["GeomErrorbar", "GeomJaspPoint", "GeomSegment"], x: null, y: "age" }] }, variables: ["age"] }, 1);
	t(note(bainDesc).indexOf("Points show means; error bars represent 95% credible intervals.") !== -1, true, "figure kinds: Bain's descriptives plot shows credible intervals");
	var bfpackPost = buildAPAFigure({ title: "Posterior Distribution", plotName: "bfpackContainer_posteriorPlotContainer_cor1", analysisName: "bfpackCorrelation", options: { ciLevel: 0.95 }, facts: { panels: 1, plots: [{ geoms: ["GeomLine", "GeomErrorbar"], x: "cor1", y: "Density", text: ["BF0u"] }] } }, 1);
	t(note(bfpackPost).indexOf("confidence") + " | " + bfpackPost.todo.indexOf("say what the error bars show"), "-1 | -1", "figure kinds: a BFpack posterior is Bayesian, its bar a credible interval");
	var survBand = buildAPAFigure({ title: "Probability Plot", plotName: "probabilityPlot", analysisName: "ParametricSurvivalAnalysis", options: { probabilityPlotConfidenceInterval: true, probabilityPlotConfidenceIntervalLevel: 0.9 },
		facts: { panels: 1, plots: [{ geoms: ["GeomLine", "GeomPoint", "GeomRibbon"], x: "Time", y: "Probability" }] } }, 1);
	t(note(survBand).indexOf("each line shows a fitted distribution, and the shaded band its 90% confidence interval.") !== -1 && note(survBand).indexOf("diagonal") === -1, true, "figure kinds: a survival probability plot has fitted lines with bands, not a diagonal");

	var bainProb = buildAPAFigure({ title: "Posterior Probabilities", plotName: "bainContainer_posteriorProbabilityPlot", analysisName: "BainAnovaBayesian", options: {}, facts: { panels: 1, plots: [{ geoms: ["GeomBar"], x: null, y: null }] } }, 1);
	t(note(bainProb).indexOf("diagonal"), -1, "figure kinds: a posterior probability plot isn't a P-P plot");
	var lambdaTrace = buildAPAFigure({ title: "Variable Trace", plotName: "variableTrace", analysisName: "mlRegressionRegularized", options: {}, facts: { panels: 1, plots: [{ geoms: ["GeomLine"], x: "Lambda", y: "Coefficient" }] } }, 1);
	t(note(lambdaTrace).indexOf("chain"), -1, "figure kinds: a variable trace over lambda isn't an MCMC trace plot");
	var survProb = buildAPAFigure({ title: "", plotName: "survivalProbabilityPlot_table1", analysisName: "ParametricSurvivalAnalysis", options: { predictionsConfidenceIntervalLevel: 0.95 },
		facts: { panels: 1, plots: [{ geoms: ["GeomLine", "GeomRibbon"], x: "Time", y: "Survival Probability" }] } }, 1);
	t(note(survProb).indexOf("The line shows the estimated survival probability, and the shaded band its 95% confidence interval.") !== -1 && note(survProb).indexOf("diagonal") === -1, true, "figure kinds: a survival curve and its band, not a P-P plot");
	var laney = buildAPAFigure({ title: "", plotName: "LaneyPPlot", analysisName: "attributesCharts", options: {}, facts: { panels: 1, plots: [{ geoms: ["GeomHline", "GeomStep", "GeomJaspLine", "GeomJaspPoint", "GeomLabel"], x: "Sample", y: "Proportion", text: ["\"CL = 0.2\""] }] } }, 1);
	t(note(laney).indexOf("dashed lines the control limits") !== -1 && laney.todo.indexOf("say what the lines show") === -1, true, "figure kinds: a Laney p' chart is a control chart");
	var bayesBand = buildAPAFigure({ title: "", plotName: "descriptivesContainer_containerDescriptivesPlots_x", analysisName: "AncovaBayesian", options: { descriptivesPlotCi: true, descriptivesPlotCiLevel: 0.95 },
		facts: { panels: 1, plots: [{ geoms: ["GeomJaspPoint", "GeomSmooth"], x: "cov", y: "score" }] }, variables: ["cov", "score"] }, 1);
	t(note(bayesBand).indexOf("confidence"), -1, "figure kinds: a Bayesian band is never a confidence interval");


	// The notes critique (NOTES-CRITIQUE.md): each false claim, with facts like the corpus figure's
	var fig = function (analysisName, plotName, plots, options, extra) { return buildAPAFigure(Object.assign({ title: "", plotName: plotName, analysisName: analysisName, options: options || {}, facts: { panels: plots.length, plots: plots } }, extra || {}), 1); };
	var prophetPost = fig("Prophet", "prophetMainContainer_prophetParameterPlots_prophetParameterPlotMarginal_k", [{ geoms: ["GeomErrorbar", "GeomLine", "GeomRangeFrame"], x: "Growth Rate", y: "Density" }], { estimation: "mcmc", ciLevel: 0.95 });
	t(note(prophetPost).indexOf("95% credible interval") !== -1 && note(prophetPost).indexOf("confidence") === -1, true, "critique 1: Prophet's posteriors have credible intervals");
	t(_apaFigureIsBayesian({ analysisName: "LSgameofchance", plotName: "ciPlot" }), true, "critique 1: every Learn Bayes analysis is Bayesian");
	var abRobust = fig("ABTestBayesian", "abTestRobustnessPlot", [{ geoms: ["GeomContourFilled", "GeomRangeFrame"], x: "mu[psi]", y: "sigma[psi]", fill: "BF[\"1\"][\"0\"]" }]);
	t(note(abRobust).indexOf("Colours show the Bayes factor for each combination of prior mean and prior standard deviation.") !== -1 && note(abRobust).indexOf("line") === -1, true, "critique 2: the A/B test robustness plot is a contour map, not a line");
	var abSeq = fig("ABTestBayesian", "abTestSequentialPlot", [{ geoms: ["GeomPolygon"], y: "Prior Probabilities", xHidden: true, yHidden: true }, { geoms: ["GeomPoint", "GeomText"], text: ["\"P(H+ | data) = 0.552\""], xHidden: true, yHidden: true }, { geoms: ["GeomLine", "GeomPoint", "GeomRangeFrame"], x: "n", y: "Posterior Probability" }]);
	t(note(abSeq).indexOf("Lines show the posterior probability of each hypothesis as the data accumulate. The pie charts show the prior and posterior probabilities.") !== -1 && note(abSeq).indexOf("Bayes factor as") === -1, true, "critique 3: the A/B test sequential plot shows posterior probabilities and pies");
	var pointPrior = fig("SummaryStatsGeneralBayesianTests", "priorsPlot_priorNullPlot", [{ geoms: ["GeomPoint", "GeomLinerange", "GeomBlank", "GeomRangeFrame"], x: "theta", y: "P(theta)" }]);
	t(note(pointPrior).indexOf("curve") + " | " + (note(pointPrior).indexOf("marks a point mass: all the probability at one value") !== -1), "-1 | true", "critique 4: a point prior is a spike and a dot, no curve");
	var tsq = fig("multivariateControlCharts", "tsqChart", [{ geoms: ["GeomSegment", "GeomVline", "GeomJaspLine", "GeomJaspPoint", "GeomLabel", "GeomText"], x: "Sample", y: "Hotelling T²", text: ["\"UCL = 7.595\"", "\"LCL = 0\"", "\"Training (Training)\"", "\"Test\""] }]);
	t(note(tsq).indexOf("centre line") === -1 && note(tsq).indexOf("The vertical line separates the training and test samples.") !== -1, true, "critique 5: a Hotelling T² chart has no centre line");
	var schoenfeld = fig("SemiParametricSurvivalAnalysis", "proportionalHazardsPlots_plot1", [{ geoms: ["GeomPolygon", "GeomJaspLine", "GeomJaspPoint", "GeomRangeFrame"], x: "Time", y: "Beta(t)" }]);
	t(note(schoenfeld).indexOf("hazard") === -1 && note(schoenfeld).indexOf("scaled Schoenfeld residuals") !== -1 && note(schoenfeld).indexOf("shaded band its confidence interval") !== -1, true, "critique 6: the proportional-hazards check is Schoenfeld residuals, not a hazard");
	var lda = fig("mlClassificationLda", "matrixPlot", [{ geoms: ["GeomText"], text: ["\"LD1\""], xHidden: true, yHidden: true }, { geoms: ["GeomJaspLine", "GeomRangeFrame"], y: "Density", yHidden: true }, { geoms: ["GeomJaspPoint", "GeomRangeFrame"], fill: "Type" }]);
	t(note(lda).indexOf("regression") === -1 && note(lda).indexOf("density of each discriminant function by class") !== -1, true, "critique 7: the LDA matrix plot has no regression line");
	var history = fig("Prophet", "historyPlot", [{ geoms: ["GeomLine", "GeomPoint", "GeomRangeFrame"], x: "timeSecond", y: "contNormal" }], { estimation: "mcmc" });
	t(note(history).indexOf("The line and dots show the observed series.") !== -1 && note(history).indexOf("forecast") === -1, true, "critique 8: Prophet's history plot joins the observed points, no forecast");
	var mlBubble = fig("ClassicalMetaAnalysisMultilevelMultivariate", "bubblePlot", [{ geoms: ["GeomBoxplot", "GeomJaspPoint", "GeomRangeFrame"], x: "time", y: "Effect Size" }]);
	t(note(mlBubble).indexOf("whiskers") + " | " + note(mlBubble).indexOf("individual scores") + " | " + (mlBubble.todo.indexOf("say what the boxes show") !== -1), "-1 | -1 | true", "critique 9: a multilevel bubble plot's boxes aren't box plots, its dots are studies");
	var ppFunnel = fig("ClassicalPredictionPerformance", "funnelTestPlots_E-UW", [{ geoms: ["GeomPolygon", "GeomPoint", "GeomLine", "GeomVline", "GeomRangeFrame"], x: "Effect Size", y: "Standard Error" }]);
	t(note(ppFunnel).indexOf("heterogeneity") === -1 && ppFunnel.todo.indexOf("say what the lines and the shaded band show") !== -1, true, "critique 10: a prediction-performance funnel gets a to-do, not the pseudo-confidence funnel sentence");
	var survPP = fig("ParametricSurvivalAnalysis", "probabilityPlot", [{ geoms: ["GeomRibbon", "GeomJaspLine", "GeomPoint", "GeomText", "GeomRug", "GeomRangeFrame"], x: "Time (log Scale)", y: "Failure Probability (Weibull Scale)" }], { probabilityPlotConfidenceInterval: true, probabilityPlotConfidenceIntervalLevel: 0.9 });
	t(note(survPP).indexOf("diagonal") + " | " + note(survPP).indexOf("observed values") + " | " + (survPP.todo.indexOf("say what the tick marks along the x axis show") !== -1), "-1 | -1 | true", "critique 11: survival probability plot: fitted lines with bands, the ticks a to-do");
	var bForest = fig("BayesianMetaAnalysisDeprecated", "forestContainer_forestPlotEffect", [{ geoms: ["GeomVline", "GeomErrorbar", "GeomPoint", "GeomRangeFrame", "GeomPolygon"], x: "paste(\"Effect Size\", ~mu)" }]);
	t(note(bForest).indexOf("observed effect size and horizontal lines its confidence interval. The diamonds show the pooled estimates and their credible intervals.") !== -1, true, "critique 12: Bayesian forest rows are confidence intervals; the pooled diamonds credible, plural when there are several");
	// The incomplete list
	var bfpackPP = fig("bfpackCorrelation", "bfpackContainer_posteriorPlotContainer_cor1", [{ geoms: ["GeomText"], text: ["\"data | H0\""], xHidden: true, yHidden: true }, { geoms: ["GeomJaspLine", "GeomPoint", "GeomErrorbar", "GeomRangeFrame"], x: "ρ", y: "Density" }]);
	t(note(bfpackPP).indexOf("dashed line the prior distribution") !== -1, true, "critique: a BFpack posterior is a jaspGraphs prior and posterior plot");
	var relPost = fig("reliabilityUnidimensionalBayesian", "stateContainer_plotContainer_alpha", [{ geoms: ["GeomLine", "GeomErrorbar", "GeomText", "GeomRibbon", "GeomRangeFrame"], x: "\"Cronbach's\" ~ alpha", y: "Density" }], { posteriorPlotPriorDisplayed: true, posteriorPlotShaded: true });
	t(note(relPost).indexOf("The dashed line shows the prior distribution.") !== -1 && relPost.todo.indexOf("say what the shaded area shows") !== -1, true, "critique: reliability posterior names its dashed prior and asks about the shaded area");
	var spike = fig("RegressionLinearBayesian", "basreg_postDistContainer_contGamma", [{ geoms: ["GeomLine", "GeomText", "GeomErrorbar", "GeomRangeFrame"], x: "contGamma", y: "Density", text: ["\"0.728\"", "\"−0.1062\"", "\" 0.0578\""] }]);
	t(note(spike).indexOf("The spike at zero shows the posterior probability that the predictor is excluded") !== -1, true, "critique: the spike at zero in a Bayesian regression posterior is explained");
	var intercept = fig("RegressionLinearBayesian", "basreg_postDistContainer_Intercept", [{ geoms: ["GeomLine", "GeomErrorbar", "GeomText", "GeomRangeFrame"], x: "Intercept", y: "Density", text: ["\"−4.25e-01\"", "\"−9.06e-03\""] }]);
	t(note(intercept).indexOf("spike"), -1, "critique: the intercept's posterior has no spike at zero");
	var noFacts = buildAPAFigure({ title: "Bayes Factor Robustness Check", plotName: "ttestContainer_inferentialPlots_drp_robustnessPlot", analysisName: "TTestBayesianIndependentSamples", options: {}, facts: { panels: 1, plots: [{ geoms: ["GeomJaspLine"], x: null, y: null }] } }, 1);
	t(note(noFacts).indexOf("prior widths") !== -1, true, "critique: a t test's robustness plot is over prior widths even without axis text");
	var audit = fig("auditBayesianEvaluation", "evaluationContainer_plotPriorAndPosterior", [{ geoms: ["GeomLine", "GeomSegment", "GeomPoint", "GeomRangeFrame"], x: "Population Misstatement", y: "Density" }]);
	t(audit.todo.indexOf("say which line is the prior and which the posterior") !== -1 && audit.todo.indexOf("say what the arrows or bars show") !== -1, true, "critique: non-jaspGraphs prior and posterior plots ask which line is which and what the segments show");
	var benford = fig("auditClassicalBenfordsLaw", "benfordsLawContainer_robustnessPlot", [{ geoms: ["GeomPath", "GeomPoint", "GeomSegment", "GeomText"], x: "Dirichlet Prior Concentration", y: "BF[10]" }]);
	t(note(benford).indexOf("prior settings") !== -1 && note(benford).indexOf("prior widths") === -1, true, "critique: Benford's robustness is over prior settings, not widths");
	var cdfT = fig("LDbetaPrime", "plotCDF_cdfPlot", [{ geoms: ["GeomFunction", "GeomSegment", "GeomText", "GeomLinerange", "GeomJaspPoint", "GeomAbline"], y: "\"Probability\" ~ (X <= x)", colour: "Slope" }]);
	t(note(cdfT).indexOf("their slopes show the density there") !== -1, true, "critique: the CDF's tangent lines are explained");
	var qcProb = fig("processCapabilityStudies", "probabilityContainer_ProbabilityPlot", [{ geoms: ["GeomLine", "GeomJaspPoint"], x: "Measurement", y: "Percent" }]);
	t(note(qcProb).indexOf("The dashed lines either side of it show its confidence bounds.") !== -1, true, "critique: the QC probability plot's confidence bounds are explained");
	var ba = fig("blandAltman", "plotsBlandAltman_a - b", [{ geoms: ["GeomHline", "GeomRect", "GeomPoint"], x: "Mean of Measurements", y: "Difference of Measurements" }]);
	t(note(ba).indexOf("Shaded bands show the confidence intervals of these lines.") !== -1, true, "critique: Bland-Altman's shaded bands are explained");
	var bsts = fig("bayesianStateSpace", "bstsMainContainer_bstsControlPlots_bstsControlPlotThreshold", [{ geoms: ["GeomRibbon", "GeomLine", "GeomHline"], x: "Time", y: "Value" }]);
	t(note(bsts).indexOf("The dashed lines mark the threshold.") !== -1, true, "critique: the bsts threshold lines are explained");
	var classicFunnel = fig("FunnelPlot", "funnelPlotContainer_funnelPlot", [{ geoms: ["GeomPolygon", "GeomLine", "GeomJaspPoint", "GeomText"], x: "Effect Size", y: "Standard Error" }]);
	t(classicFunnel.todo.indexOf("say what the funnels and the coloured bands show") !== -1, true, "critique: the funnel plot analysis asks about its funnels and power bands");
	var qqRes = fig("Anova", "anovaContainer_assumptionsContainer_qqPlot", [{ geoms: ["GeomLine", "GeomJaspPoint"], x: "Theoretical Quantiles", y: "Standardized Residuals" }]);
	t(note(qqRes).indexOf("if the residuals were normally distributed") !== -1, true, "critique: a residual Q-Q plot speaks of residuals");
	var forestPI = fig("BayesianBinomialMetaAnalysis", "forestPlot", [{ geoms: ["GeomPoint", "GeomSegment", "GeomPolygon", "GeomText"], text: ["\"PI [−1.46, 3.21]\""], xHidden: true, yHidden: true }]);
	t(note(forestPI).indexOf("The PI row shows the prediction interval.") !== -1 && forestPI.todo.indexOf("say what the second interval in each study row shows") !== -1, true, "critique: the forest plot's PI row explained, the second study interval a to-do");

	// The recheck (NOTES-CRITIQUE.md, "Recheck")
	var lbCond = fig("LSbinomialtesting", "containerSequentialTests_sequentialAnalysisPredictivePerformancePlot", [{ geoms: ["GeomLine", "GeomRangeFrame"], x: "Observation", y: "Conditional Probability" }]);
	t(note(lbCond).indexOf("Bayes factor") + " | " + (note(lbCond).indexOf("conditional probability of the data under each hypothesis") !== -1), "-1 | true", "recheck A: a Learn Bayes sequential plot of probabilities isn't a Bayes factor");
	var lbInterval = fig("LSbinomialestimation", "containerIterativeInterval_sequentialAnalysisIntervalEstimatePlot", [{ geoms: ["GeomLine", "GeomRangeFrame"], x: "Observation", y: "\"P(\" ~ {    0.25 <= theta} <= 0.75 ~ \")\"" }]);
	t(note(lbInterval).indexOf("Bayes factor") + " | " + (lbInterval.todo.indexOf("say what the lines show") !== -1), "-1 | true", "recheck A: an interval-probability sequence gets a to-do");
	var lbBF = fig("LSbinomialtesting", "containerSequentialTests_sequentialAnalysisPredictivePerformancePlot", [{ geoms: ["GeomLine"], x: "Observation", y: "\"BF\"[\"01\"]" }]);
	t(note(lbBF).indexOf("The line shows the Bayes factor as the data accumulate.") !== -1, true, "recheck A: the Bayes factor sentence where the y axis is a Bayes factor");
	var itemDropped = fig("reliabilityUnidimensionalBayesian", "stateContainer_plotContainerItem_alpha", [{ geoms: ["GeomDensityRidges", "GeomRangeFrame"], x: "\"Cronbach's\" ~ alpha", y: "Item Dropped" }], { posteriorPlotPriorDisplayed: true });
	t(note(itemDropped).indexOf("dashed") + " | " + (note(itemDropped).indexOf("when that item is dropped") !== -1) + " | " + (itemDropped.todo.indexOf("say what the vertical marks on each curve show") !== -1), "-1 | true | true", "recheck B: item-dropped ridge plots get no prior sentence");
	var groupedForest = fig("ForestPlot", "forestPlot", [{ geoms: ["GeomBoxplot", "GeomPolygon", "GeomText", "GeomSegment"], x: "", y: "", text: ["\"Author\""] }]);
	t(note(groupedForest).indexOf("Boxes show the middle") + " | " + note(groupedForest).indexOf("Points show each study") + " | " + (groupedForest.todo.indexOf("say what the boxes show") !== -1 && groupedForest.todo.indexOf("say what the bars under the diamonds show") !== -1) + " | " + (note(groupedForest).indexOf("The diamonds show the pooled estimates") !== -1), "-1 | -1 | true | true", "recheck C: a grouped forest plot: no box-plot or study-row sentences, to-dos for boxes and bars, plural diamonds");
	var gauge = fig("msaGaugeRR", "xBarChart_plot", [{ geoms: ["GeomStep", "GeomLabel", "GeomJaspLine", "GeomJaspPoint"], x: "Operator", y: "Sample Average", text: ["\"CL = 2\"", "\"UCL = 3\"", "\"LCL = 1\""] }]);
	t(/\bred\b|green|blue/.test(note(gauge)), false, "recheck D and colours: control chart notes name no colours and no red points");
	t(/\b(red|green|blue|grey|gray)\b/.test(note(tsq) + note(chart) + note(laney)), false, "recheck colours: notes describe lines by type, not colour");
	var deprPost = fig("BayesianMetaAnalysisDeprecated", "postContainer_ES", [{ geoms: ["GeomText"], text: ["\"data | H0\"", "\"data | H1\""], xHidden: true, yHidden: true }, { geoms: ["GeomJaspLine", "GeomErrorbar", "GeomRangeFrame", "GeomArea"], x: "paste(\"Effect Size\", ~mu)", y: "Density", colour: "", linetype: "" }]);
	t(note(deprPost).indexOf("The lines show the prior and posterior distributions.") !== -1 && note(deprPost).indexOf("The curve shows the posterior") === -1 && deprPost.todo.indexOf("say which posterior the horizontal bar belongs to") !== -1, true, "recheck: the deprecated meta-analysis posterior plot has several posteriors and a prior");

	var forestNoFacts = buildAPAFigure({ title: "Forest Plot", plotName: "forestPlot", analysisName: "ForestPlot", options: {}, facts: null }, 1);
	t(forestNoFacts.todo.indexOf("say what the rows, intervals and diamonds show") !== -1 && note(forestNoFacts).indexOf("Points show") === -1, true, "no facts: a forest plot gets a to-do, not an unsure sentence or no note");
	var screeNoFacts = buildAPAFigure({ title: "Scree Plot", plotName: "modelContainer_scree", analysisName: "exploratoryFactorAnalysis", options: {}, facts: null }, 1);
	t(screeNoFacts.todo.indexOf("say what the lines and marks show") !== -1, true, "no facts: any kind left with no note gets a general to-do");

	var xmr = fig("processCapabilityStudies", "xmr_plot", [{ geoms: ["GeomStep", "GeomLine", "GeomLabel", "GeomJaspLine", "GeomJaspPoint"], x: "Sample", y: "Individual Value", text: ["\"LSL = 0\"", "\"Tar. = 6\"", "\"USL = 12\"", "\"CL = 7.08\"", "\"LCL = 1.49\"", "\"UCL = 12.67\""] }]);
	t(note(xmr).indexOf("The labelled solid lines show the centre line, the specification limits and the target; the dashed lines show the control limits.") !== -1, true, "final: a control chart with specification limits names all its solid lines");
	var mixNoFacts = buildAPAFigure({ title: "Probability Plot", plotName: "probabilityPlot", analysisName: "ParametricMixtureSurvivalAnalysis", options: {}, facts: null }, 1);
	t(note(mixNoFacts).indexOf("diagonal") + " | " + (mixNoFacts.todo.indexOf("say what the dots, lines and bands show") !== -1), "-1 | true", "final: a mixture survival probability plot without facts gets a to-do, not the diagonal");
	var qcAcfNoFacts = buildAPAFigure({ title: "Autocorrelation", plotName: "autocorrelationPlot_Yield", analysisName: "variablesChartsIndividuals", options: {}, facts: null }, 1);
	t(note(qcAcfNoFacts).indexOf("Vertical lines") + " | " + (qcAcfNoFacts.todo.indexOf("say what the marks at each lag and the bounds show") !== -1), "-1 | true", "final: an autocorrelation plot without facts gets a to-do, not a guess at its marks");
	var abNoFacts = buildAPAFigure({ title: "Robustness", plotName: "abTestRobustnessPlot", analysisName: "ABTestBayesian", options: {}, facts: null }, 1);
	t(note(abNoFacts).indexOf("line") === -1 || note(abNoFacts).indexOf("[say what the lines and marks show]") !== -1, true, "final: the A/B robustness map without facts isn't called a line");

	// Panels described by their letters in the general note, in the manual's form (APA 7, 7.26 and 7.28, Figures 7.18
	// and 7.19): "Panel A: ... Panel B: ..."; headings only from the facts, in sentence case
	var pt = { geoms: ["GeomPoint"], x: "Lambda", y: "z" };
	var panelFig = function (facts, extra) { return buildAPAFigure(Object.assign({ title: "Centrality Plot", plotName: "centralityPlot", analysisName: "NetworkAnalysis", options: {}, facts: facts }, extra || {}), 1); };
	var three = panelFig({ panels: 1, plots: [pt], panelLetters: ["A", "B", "C"], panelHeadings: ["Strength", "Betweenness", "Closeness"] });
	t(note(three), "Note. Panel A: Strength. Panel B: Betweenness. Panel C: Closeness.", "panels: three headings, each panel by its letter");
	var two = panelFig({ panels: 2, plots: [pt, pt], panelLetters: ["A", "B"], panelHeadings: ["a) Prior", "b) Posterior"] });
	t(note(two), "Note. Panel A: Prior. Panel B: Posterior.", "panels: two headings, JASP's a) dropped");
	var noHeads = panelFig({ panels: 1, plots: [pt], panelLetters: ["A", "B", "C"] });
	t(note(noHeads) + " | " + (noHeads.todo.indexOf("describe what Panels A to C show") !== -1), "Note. [describe what Panels A to C show]. | true", "panels: no headings in the facts, a to-do instead of a guess");
	var twoNoHeads = panelFig({ panels: 2, plots: [pt, pt], panelLetters: ["A", "B"] });
	t(twoNoHeads.todo.indexOf("describe what Panels A and B show") !== -1, true, "panels: two letters without headings");
	var someHeads = panelFig({ panels: 1, plots: [pt], panelLetters: ["A", "B", "C", "D"], panelHeadings: ["Strength", null, "", "Closeness"] });
	t(note(someHeads) + " | " + (someHeads.todo.indexOf("describe what Panels B and C show") !== -1), "Note. Panel A: Strength. Panel B: [describe what this panel shows]. Panel C: [describe what this panel shows]. Panel D: Closeness. | true", "panels: the known headings stated, the others asked in letter order");
	var gapHeads = panelFig({ panels: 1, plots: [pt], panelLetters: ["A", "B", "C", "D"], panelHeadings: ["x", "Strength", "x", "Closeness"] });
	t(gapHeads.todo.indexOf("describe what Panels A and C show") !== -1, true, "panels: repeated headings don't tell panels apart");
	var oneLeft = panelFig({ panels: 1, plots: [pt], panelLetters: ["A", "B"], panelHeadings: ["Strength", ""] });
	t(oneLeft.todo.indexOf("describe what Panel B shows") !== -1, true, "panels: one panel left, singular");
	var odd = panelFig({ panels: 1, plots: [pt], panelLetters: ["A", "B", "C"], panelHeadings: ["Strength", "Betweenness"] });
	t(note(odd).indexOf("Strength") + " | " + (odd.todo.indexOf("describe what Panels A to C show") !== -1), "-1 | true", "panels: headings that don't match the letters aren't used");
	var single = panelFig({ panels: 1, plots: [pt], panelLetters: ["A"], panelHeadings: ["Strength"] });
	t(/Panel/.test(single.text) + " | " + /Panel/.test(panelFig({ panels: 2, plots: [pt, pt] }).text), "false | false", "panels: no note for one letter or none (flipped or zoomed plots get no letters)");
	var panelN = panelFig({ panels: 2, plots: [{ geoms: ["GeomPoint"], x: "Lambda", y: "BF" }, pt], panelLetters: ["A", "B"], panelHeadings: ["CI Width", "Posterior"] }, { dataSampleSize: { n: 120 } });
	t(note(panelN), "Note. Panel A: CI Width. Panel B: Posterior. <i>N</i> = 120. BF = Bayes factor; CI = credible interval.".replace(/<\/?i>/g, ""), "panels: first in the note, then N, then the abbreviations (headings included)");
	var panelLine = panelFig({ panels: 1, plots: [{ geoms: ["GeomPoint", "GeomHline"], x: "Lambda", y: "z" }], panelLetters: ["A", "B"], panelHeadings: ["Regression Line", "Residuals"] });
	t(panelLine.todo.indexOf("say what the lines show") !== -1, true, "panels: a heading naming a line doesn't explain the line");
	var sentence = panelFig({ panels: 1, plots: [pt], panelLetters: ["A", "B"], panelHeadings: ["Prior Distribution of the Meta-Analysis Mean", "Posterior Distribution of the Between-Study Standard Deviation"],
		panelHeadingsJasp: ["prior distribution of the meta-analysis mean", "posterior distribution of the between-study standard deviation"] });
	t(note(sentence), "Note. Panel A: Prior distribution of the meta-analysis mean. Panel B: Posterior distribution of the between-study standard deviation.", "panels: words the tool capitalised go back to JASP's lower case");
	var names = panelFig({ panels: 1, plots: [pt], panelLetters: ["A", "B", "C"], panelHeadings: ["Sales in the United States", "Effect Size by Cohen", "Scores on Monday"],
		panelHeadingsJasp: ["sales in the United States", "effect size by Cohen", "scores on Monday"] });
	t(note(names), "Note. Panel A: Sales in the United States. Panel B: Effect size by Cohen. Panel C: Scores on Monday.", "panels: proper names and weekdays JASP capitalised keep their capitals");
	var noJasp = panelFig({ panels: 1, plots: [pt], panelLetters: ["A", "B"], panelHeadings: ["Bayesian Pearson Correlation", "Cronbach's Alpha"] });
	t(note(noJasp), "Note. Panel A: Bayesian Pearson Correlation. Panel B: Cronbach's Alpha.", "panels: without JASP's heading, the heading as drawn");
	var symbols = panelFig({ panels: 1, plots: [pt], panelLetters: ["A", "B", "C"], panelHeadings: ["mu", "tau", "Hu"] });
	t(note(symbols) + " | " + (symbols.todo.indexOf("describe what Panels A to C show") !== -1), "Note. [describe what Panels A to C show]. | true", "panels: symbols and codes as headings get a to-do");
	var notNoun = panelFig({ panels: 1, plots: [pt], panelLetters: ["A", "B"], panelHeadings: ["Excluding Hu and Hc", "Including Hu"] });
	t(notNoun.todo.indexOf("describe what Panels A and B show") !== -1, true, "panels: a heading that isn't a noun phrase gets a to-do");
	var mixed = panelFig({ panels: 1, plots: [pt], panelLetters: ["A", "B"], panelHeadings: ["Strength", "mu"] });
	t(note(mixed), "Note. Panel A: Strength. Panel B: [describe what this panel shows].", "panels: a usable heading kept beside a symbol's to-do");
	var order = panelFig({ panels: 1, plots: [pt], panelLetters: ["A", "B", "C"], panelHeadings: ["Strength", "tau", "Closeness"] });
	t(note(order) + " | " + order.todo.filter(function (x) { return /Panel/.test(x); }).length, "Note. Panel A: Strength. Panel B: [describe what this panel shows]. Panel C: Closeness. | 1", "panels: a to-do in its letter's place, one entry in the to-do list");
	var varName = panelFig({ panels: 1, plots: [pt], panelLetters: ["A", "B"], panelHeadings: ["Scores by Group", "Scores by Treatment"] }, { variables: ["Group", "Treatment"] });
	t(note(varName), "Note. Panel A: Scores by Group. Panel B: Scores by Treatment.", "panels: variable names keep their case");

	// Suggested titles from the plot kind, not misleading ones from the axes
	var rmMeans = buildAPAFigure({ title: "", containerTitles: ["Descriptives Plots"], plotName: "rmAnovaContainer_descriptivesContainer_containerDescriptivesPlots_", analysisName: "AnovaRepeatedMeasures", options: {},
		facts: { panels: 1, plots: [{ geoms: ["GeomErrorbar", "GeomLine", "GeomPoint"], x: "Entity", y: "" }] }, variables: ["Entity"] }, 1);
	t(rmMeans.text.split("\n")[1], "Means by Entity", "figure titles: a means plot isn't a distribution");
	var trace = buildAPAFigure({ title: "", containerTitles: ["Trace Plots"], plotName: "bfpackContainer_traceplotContainer_cor1", analysisName: "bfpackCorrelation", options: {}, facts: { panels: 1, plots: [{ geoms: ["GeomLine"], x: "Iterations", y: "x" }] } }, 1);
	t(trace.text.split("\n")[1] + " | " + (note(trace).indexOf("Lines show the sampled values of each chain across iterations.") !== -1), "Trace Plot of cor1 | true", "figure titles: trace plots aren't distributions; each keeps its own name");
	var pp = buildAPAFigure({ title: "", plotName: "mleContainer_mleFitAssessment_ppplot", analysisName: "LDbeta", options: {}, facts: { panels: 1, plots: [{ geoms: ["GeomJaspPoint", "abline2"], x: "Theoretical", y: "Sample" }] } }, 1);
	t(pp.text.split("\n")[1] + " | " + (pp.todo.indexOf("say what the lines show") === -1), "P-P Plot of the Fitted Distribution | true", "figure titles: P-P plots named by kind, not 'Sample by Theoretical'");
	t(_apaSuggestFigureTitle({ plots: [{ geoms: ["GeomJaspPoint"], x: "Theoretical", y: "Sample" }] }), null, "figure titles: theoretical against sample gets no axis title");
	var month = buildAPAFigure({ title: "", containerTitles: ["Circular Descriptives Plots", "WindDirection"], plotName: "Plots_WindDirection_August", analysisName: "CircularStatisticsDescriptives", options: {},
		facts: { panels: 1, plots: [{ geoms: ["GeomPoint", "GeomSegment", "GeomBar"], x: "", y: null, yHidden: true }] }, variables: ["WindDirection"] }, 1);
	t(month.text.split("\n")[1].indexOf("August") !== -1, true, "figure titles: a panel's label from the plot name keeps neighbouring titles apart");
	var binom = buildAPAFigure({ title: "", containerTitles: ["Inferential Plots", "contBinom - 0"], plotName: "inferentialPlots_contBinom - 0_contBinom0priorposterior", analysisName: "BinomialTestBayesian", options: {},
		facts: { panels: 1, plots: [{ geoms: ["GeomJaspLine", "GeomPoint", "GeomErrorbar"], x: "paste(\"Population Proportion\", ~theta)", y: "Density" }] }, variables: ["contBinom"] }, 1);
	t(binom.text.split("\n")[1], "Prior and Posterior Distributions of Population Proportion θ for the Cont Binom Level 0", "figure titles: a variable name is split as tables split it, and the level stays in the title");
	t(apaTidyLabel("Inferential Plots: contBinom - 0", true, ["contBinom"]).text, "Inferential plots: contBinom - 0", "apa: a known variable name isn't split at its capitals");
	var postLine = _apaSuggestFigureTitle({ plots: [{ geoms: ["GeomLine", "GeomSegment"], x: "Population Misstatement", y: "Density" }] });
	t(postLine, null, "figure titles: a density curve of a prior isn't 'Distribution of' the parameter");

	// Title case in the frame: words after an opening bracket, both halves of hyphenated words, no markup
	t(apaTitleCase("Heterogeneity (precision allocation)"), "Heterogeneity (Precision Allocation)", "apa: title case after an opening bracket");
	t(apaTitleCase("Time (year)"), "Time (Year)", "apa: a bracketed word alone");
	t(apaTitleCase("Log-logistic and log-normal fits"), "Log-Logistic and Log-Normal Fits", "apa: both halves of hyphenated words");
	t(_apaStripMarkup("Distribution of *M* - <i>M</i><sub>Reference</sub>"), "Distribution of M - MReference", "apa: markdown and html dropped from a title");
	var marked = buildAPAFigure({ title: "*r*: Skill-practice correlation<br>by study", plotName: "x", analysisName: "jasp_meta_r", options: {}, facts: null }, 1);
	t(/[*<>]|&lt;/.test(marked.text.split("\n")[1]) + " | " + marked.text.split("\n")[1].replace(/ \[.*$/, ""), "false | r: Skill-Practice Correlation by Study", "figure titles: markup stripped, hyphenated halves capitalised");
}

// Correlations JASP lists pair by pair ("Display pairwise table") come out as the matrix JASP gives without it
function test_apaCorrelationPairs() {
	_reset();
	var t = _assertEq;
	var build = function (attrs, more) {
		return buildAPATable(apaRenderTable(new JASPWidgets.table(attrs)), Object.assign({ title: attrs.title, footnotes: attrs.footnotes, dataSampleSize: { n: 103 } }, more || {}), 1);
	};
	var num = { format: "sf:4;dp:3", type: "number" };
	var pval = { format: "dp:3;p:.001", type: "pvalue" };
	var pairFields = [{ name: "variable1", title: "", type: "string" }, { name: "separator", title: "", type: "separator" }, { name: "variable2", title: "", type: "string" }];
	// Exam Anxiety's three correlations, as JASP lists them and as JASP's matrix (written out by hand, as JASP's R
	// makes it: a data row per variable, turned so the variables run down the side)
	var r = { RE: [0.3967, 1.2e-5, 0.2201, 0.5482], RA: [-0.7092, 1e-16, -0.7938, -0.5978], EA: [-0.4410, 0.0031, -0.5846, -0.2706] };
	var pairwise = {
		title: "Pearson's Correlations", status: "complete", casesAcrossColumns: false, footnotes: [],
		schema: { fields: pairFields.concat([Object.assign({ name: "pearson_estimate", title: "Pearson's r" }, num), Object.assign({ name: "pearson_p.value", title: "p" }, pval),
			Object.assign({ name: "pearson_lower.ci", title: "Lower 95% CI" }, num), Object.assign({ name: "pearson_upper.ci", title: "Upper 95% CI" }, num)]) },
		data: [["Revise", "Exam", r.RE], ["Revise", "Anxiety", r.RA], ["Exam", "Anxiety", r.EA]].map(function (p) {
			return { variable1: p[0], separator: "-", variable2: p[1], "pearson_estimate": p[2][0], "pearson_p.value": p[2][1], "pearson_lower.ci": p[2][2], "pearson_upper.ci": p[2][3] };
		})
	};
	var vars = ["Revise", "Exam", "Anxiety"];
	var matrixFields = [{ name: "var1", title: "", type: "string", combine: false, overTitle: "Variable" }];
	vars.forEach(function (v, i) {
		[["pearson_estimate", "Pearson's r", num], ["pearson_p.value", "p-value", pval], ["pearson_lower.ci", "Lower 95% CI", num], ["pearson_upper.ci", "Upper 95% CI", num]].forEach(function (f) {
			matrixFields.push(Object.assign({ name: v + "_" + f[0], title: f[1], overTitle: (i + 1) + ". " + v }, f[2]));
		});
	});
	var cells = function (v, values) { return { [v + "_pearson_estimate"]: values[0], [v + "_pearson_p.value"]: values[1], [v + "_pearson_lower.ci"]: values[2], [v + "_pearson_upper.ci"]: values[3] }; };
	var dash = ["\u2014", "\u2014", "\u2014", "\u2014"], none = ["", "", "", ""];
	var matrix = {
		title: "Pearson's Correlations", status: "complete", casesAcrossColumns: true, footnotes: [],
		schema: { fields: matrixFields },
		data: [
			Object.assign({ var1: "Revise" }, cells("Revise", dash), cells("Exam", r.RE), cells("Anxiety", r.RA)),
			Object.assign({ var1: "Exam" }, cells("Revise", none), cells("Exam", dash), cells("Anxiety", r.EA)),
			Object.assign({ var1: "Anxiety" }, cells("Revise", none), cells("Exam", none), cells("Anxiety", dash))
		]
	};
	var fromPairs = build(pairwise), fromMatrix = build(matrix);
	t(fromPairs.html, fromMatrix.html, "correlation pairs: the matrix built from the pairs equals JASP's own matrix");
	t(fromPairs.text, fromMatrix.text, "correlation pairs: the same plain text as JASP's own matrix");
	var lines = fromPairs.text.split("\n");
	t(lines[2] + " | " + lines[3] + " | " + lines[4] + " | " + lines[5], "Variable\t1\t2 | 1. Revise\t\u2014\t | 2. Exam\t.40*** [.22, .55]\t\u2014 | 3. Anxiety\t-.71*** [-.79, -.60]\t-.44** [-.58, -.27]",
		"correlation pairs: numbered variables, dashes on the diagonal, stars and the interval under each r");
	t(/Values in square brackets indicate the 95% confidence interval/.test(fromPairs.text) && /\*\*p < \.01\. \*\*\*p < \.001\./.test(fromPairs.text), true, "correlation pairs: the note explains the brackets and the stars");
	t(/Pearson's|Lower 95%|Variables\t/.test(fromPairs.text), false, "correlation pairs: no JASP headings left");
	var change = fromPairs.changes.find(function (c) { return c.rule === "Pairs turned into a matrix"; });
	t(!!change && /3 correlations pair by pair/.test(change.detail) && /3 variables/.test(change.detail), true, "correlation pairs: What changed says the pairs became a matrix");
	t(fromMatrix.changes.some(function (c) { return c.rule === "Pairs turned into a matrix"; }), false, "correlation pairs: a matrix from JASP isn't said to come from pairs");
	// JASP's significance flags (footnotes on the cells) move with their values
	var flagged = JSON.parse(JSON.stringify(pairwise));
	flagged.footnotes = [{ symbol: "*", text: "p < .05, ** p < .01, *** p < .001" }, { symbol: "***", text: "" }];
	flagged.data[1][".footnotes"] = { "pearson_estimate": [1] };
	var flaggedApa = build(flagged);
	t(flaggedApa.text.split("\n")[5].split("\t")[1], "-.71*** [-.79, -.60]", "correlation pairs: a flagged value keeps one set of stars");

	// Bayesian: BF rows stay (with their leading zero), the limits come upper first, the intervals are credible
	var bayesPairs = {
		title: "Bayesian Pearson Correlations", status: "complete", casesAcrossColumns: false, footnotes: [],
		schema: { fields: pairFields.concat([Object.assign({ name: "pearsonstat", title: "Pearson's r" }, num), Object.assign({ name: "pearsonbf", title: "BF\u2081\u2080" }, num),
			Object.assign({ name: "pearsonlowerCi", title: "Lower 95% CI" }, num), Object.assign({ name: "pearsonupperCi", title: "Upper 95% CI" }, num)]) },
		data: [["Revise", "Exam", 0.82, 22.9, 0.32, 0.94], ["Revise", "Anxiety", -0.31, 0.55, -0.71, 0.31], ["Exam", "Anxiety", -0.16, 0.41, -0.62, 0.43]].map(function (p) {
			return { variable1: p[0], separator: "-", variable2: p[1], pearsonstat: p[2], pearsonbf: p[3], pearsonlowerCi: p[4], pearsonupperCi: p[5] };
		})
	};
	var bayesRow = function (v, item, values) { var row = { variable: item === "Pearson's r" ? v : "", itemColumn: item, ".isNewGroup": item === "Pearson's r" }; vars.forEach(function (w, k) { row[w] = values[k]; }); return row; };
	var bayesMatrix = {
		title: "Bayesian Pearson Correlations", status: "complete", casesAcrossColumns: false, footnotes: [],
		schema: { fields: [{ name: "variable", title: "Variable", type: "string", combine: true }, { name: "itemColumn", title: "", type: "string" }]
			.concat(vars.map(function (v) { return Object.assign({ name: v, title: v }, num); })) },
		data: [
			bayesRow("1. Revise", "Pearson's r", ["\u2014", null, null]), bayesRow("", "BF\u2081\u2080", ["\u2014", null, null]), bayesRow("", "Upper 95% CI", ["\u2014", null, null]), bayesRow("", "Lower 95% CI", ["\u2014", null, null]),
			bayesRow("2. Exam", "Pearson's r", [0.82, "\u2014", null]), bayesRow("", "BF\u2081\u2080", [22.9, "\u2014", null]), bayesRow("", "Upper 95% CI", [0.94, "\u2014", null]), bayesRow("", "Lower 95% CI", [0.32, "\u2014", null]),
			bayesRow("3. Anxiety", "Pearson's r", [-0.31, -0.16, "\u2014"]), bayesRow("", "BF\u2081\u2080", [0.55, 0.41, "\u2014"]), bayesRow("", "Upper 95% CI", [0.31, 0.43, "\u2014"]), bayesRow("", "Lower 95% CI", [-0.71, -0.62, "\u2014"])
		]
	};
	var bayesFromPairs = build(bayesPairs, { analysisName: "CorrelationBayesian" }), bayesFromMatrix = build(bayesMatrix, { analysisName: "CorrelationBayesian" });
	t(bayesFromPairs.html, bayesFromMatrix.html, "correlation pairs: a Bayesian matrix from the pairs equals JASP's own");
	var bayesLines = bayesFromPairs.text.split("\n");
	t(bayesLines.slice(7, 9).join(" | "), "3. Anxiety\tPearson's r\t-.31 [-.71, .31]\t-.16 [-.62, .43] | \tBF\u2081\u2080\t0.55\t0.41", "correlation pairs: Bayes factors keep the leading zero, the limits go under r in either order");
	t(/95% credible interval for each correlation/.test(bayesFromPairs.text), true, "correlation pairs: a Bayesian interval is a credible interval");

	// Pairs that can't become a matrix (two coefficients): APA headings, and a reminder for the matrix
	var two = {
		title: "Correlation Table", status: "complete", casesAcrossColumns: false, footnotes: [],
		schema: { fields: pairFields.concat([Object.assign({ name: "pearson_estimate", title: "r", overTitle: "Pearson" }, num), Object.assign({ name: "pearson_lower.ci", title: "Lower 95% CI", overTitle: "Pearson" }, num),
			Object.assign({ name: "pearson_upper.ci", title: "Upper 95% CI", overTitle: "Pearson" }, num), Object.assign({ name: "spearman_estimate", title: "rho", overTitle: "Spearman" }, num)]) },
		data: pairwise.data.map(function (row) { return Object.assign({}, row, { "spearman_estimate": row["pearson_estimate"] / 2 }); })
	};
	var twoApa = build(two);
	var twoLines = twoApa.text.split("\n");
	t(twoLines[3] + " | " + twoLines[4], "Variable pair\tr\t95% CI\trs | Revise \u2013 Exam\t.40\t[.22, .55]\t.20", "correlation pairs: left as pairs, the headings are APA's and the limits share a column");
	t(twoLines[2], "\tPearson\t\tSpearman", "correlation pairs: the spanning heading loses the merged column");
	t(/<i>r<\/i><sub>s<\/sub>/.test(twoApa.html), true, "correlation pairs: Spearman's coefficient is r with subscript s (APA), not rho");
	t(twoApa.todo.indexOf("show the correlations as a matrix: untick Display pairwise table in JASP") !== -1 && /Listed pair by pair/.test(twoApa.html), true, "correlation pairs: a reminder suggests the matrix");
	// One pair: nothing to turn, no reminder
	var single = JSON.parse(JSON.stringify(pairwise));
	single.data = single.data.slice(0, 1);
	var singleApa = build(single);
	t(singleApa.text.split("\n")[2] + " | " + singleApa.todo.some(function (x) { return /matrix/.test(x); }), "Variable pair\tr\tp\t95% CI | false", "correlation pairs: a single pair gets APA headings and no reminder");
	// A pair missing: not a matrix
	var gap = JSON.parse(JSON.stringify(pairwise));
	gap.data = gap.data.slice(0, 2);
	var gapApa = build(gap);
	t(/^Variable pair/.test(gapApa.text.split("\n")[2]) && gapApa.todo.some(function (x) { return /matrix/.test(x); }), true, "correlation pairs: with a pair missing the list stays, with the reminder");
	// Critic round: log Bayes factors keep their zero and the statistic column its heading
	var logBf = JSON.parse(JSON.stringify(bayesPairs));
	logBf.schema.fields[4].title = "Log(BF\u2081\u2080)";
	logBf.data[1].pearsonbf = -0.597;
	var logApa = build(logBf, { analysisName: "CorrelationBayesian" });
	t(/\tLog\(BF\u2081\u2080\)\t-0\.60\t/.test(logApa.text) && logApa.todo.indexOf("add the missing column headings") === -1 && /\tStatistic\t/.test(logApa.text), true, "correlation pairs: Log(BF) rows keep the leading zero, and the label column is headed Statistic");
	// No intervals (a partial correlation's limits are empty): no bracket note
	var noLimits = JSON.parse(JSON.stringify(pairwise));
	noLimits.data.forEach(function (row) { row["pearson_lower.ci"] = ""; row["pearson_upper.ci"] = ""; });
	var noLimitsApa = build(noLimits);
	t(/square brackets/.test(noLimitsApa.text) || /\[/.test(noLimitsApa.text.split("\n").slice(2, 6).join("")), false, "correlation pairs: empty limits give no brackets and no bracket note");
	// Sample sizes that differ stay as whole numbers in a Bayesian matrix
	var bayesN = JSON.parse(JSON.stringify(bayesPairs));
	bayesN.schema.fields.splice(3, 0, { name: "n", title: "n", type: "integer" });
	bayesN.data.forEach(function (row, k) { row.n = 10 + k; });
	var bayesNApa = build(bayesN, { analysisName: "CorrelationBayesian" });
	t(bayesNApa.text.split("\n").filter(function (l) { return /\tn\t/.test(l); }).slice(1).join(" | "), "2. Exam\tn\t10\t\u2014 | 3. Anxiety\tn\t11\t12", "correlation pairs: n in a Bayesian matrix is a whole number");
	// Variables named like the matrix's own fields
	var clash = JSON.parse(JSON.stringify(bayesPairs));
	clash.data.forEach(function (row) { ["variable1", "variable2"].forEach(function (k) { row[k] = { Revise: "variable", Exam: "itemColumn", Anxiety: "var1" }[row[k]]; }); });
	var clashLines = build(clash, { analysisName: "CorrelationBayesian" }).text.split("\n");
	t(clashLines[5] + " | " + clashLines[7], "2. Item column\tPearson's r\t.82 [.32, .94]\t\u2014 | 3. var1\tPearson's r\t-.31 [-.71, .31]\t-.16 [-.62, .43]", "correlation pairs: variables named variable, itemColumn or var1 don't garble the matrix");
	var clashClassical = JSON.parse(JSON.stringify(pairwise));
	clashClassical.data.forEach(function (row) { ["variable1", "variable2"].forEach(function (k) { row[k] = { Revise: "var1", Exam: "v0_pearson_estimate", Anxiety: "Anxiety" }[row[k]]; }); });
	t(build(clashClassical).text.split("\n")[5], "3. Anxiety\t-.71*** [-.79, -.60]\t-.44** [-.58, -.27]", "correlation pairs: a classical matrix with clashing names keeps its values");
	// Huge Bayes factors as powers of ten
	var huge = JSON.parse(JSON.stringify(bayesPairs));
	huge.data[0].pearsonbf = 8.503722540877e41;
	var hugeApa = build(huge, { analysisName: "CorrelationBayesian" });
	t(/8\.50×10<sup>41<\/sup>/.test(hugeApa.html) && hugeApa.text.indexOf("8.50×10⁴¹") !== -1, true, "correlation pairs: a huge Bayes factor is written 8.50×10⁴¹, also in plain text");
	var edge = JSON.parse(JSON.stringify(bayesPairs));
	edge.data[0].pearsonbf = 9995000;
	t(/1\.00×10<sup>7<\/sup>/.test(build(edge, { analysisName: "CorrelationBayesian" }).html), true, "correlation pairs: 9,995,000 rounds up to 1.00×10⁷");
	// One decimal count for every r in the matrix
	var small = JSON.parse(JSON.stringify(pairwise));
	small.data[2]["pearson_estimate"] = -0.0071;
	var smallLines = build(small).text.split("\n");
	t(smallLines[4].split("\t")[1] + " " + smallLines[5].split("\t")[2], ".40*** [.22, .55] -.01** [-.58, -.27]", "correlation pairs: every r in the matrix has two decimals");
	// Names with digits or a spaced dash keep their own case
	var named = JSON.parse(JSON.stringify(pairwise));
	named.data.forEach(function (row) { ["variable1", "variable2"].forEach(function (k) { row[k] = { Revise: "y1", Exam: "Neuro \u2013 ticism", Anxiety: "x1" }[row[k]]; }); });
	var namedLines = build(named).text.split("\n");
	t(namedLines.slice(3, 6).map(function (l) { return l.split("\t")[0]; }).join(" | "), "1. y1 | 2. Neuro \u2013 ticism | 3. x1", "correlation pairs: matrix names keep their own case");
	// One-tailed flags: APA's form
	var oneTailed = JSON.parse(JSON.stringify(pairwise));
	oneTailed.footnotes = [{ symbol: "*", text: "p < .05, ** p < .01, *** p < .001, one-tailed" }];
	t(build(oneTailed).text.split("\n").pop(), "*p < .05. **p < .01. ***p < .001, one-tailed.", "correlation pairs: the one-tailed flag note in APA's form");
	// Other tables with pairs aren't touched
	var paired = JSON.parse(JSON.stringify(pairwise));
	paired.title = "Paired Samples T-Test";
	t(/^Variables/.test(build(paired).text.split("\n")[2]), true, "correlation pairs: other tables with pairs keep their layout");
}

function runAllUtilTests() {
	utilsTestResults = [];
	utilsTestPassed = 0;
	utilsTestFailed = 0;

	test_formatFixed();
	test_formatPrecision();
	test_formatPrecisionWRFD();
	test_formatMoney();
	test_formatNumber();
	test_handleNoZeroLead();
	test_toExponential();
	test_formatCellforLaTeX();
	test_formatColumn_string();
	test_formatColumn_sigFig();
	test_formatColumn_decimals();
	test_formatColumn_percentage();
	test_formatColumn_monetary();
	test_formatColumn_pvalue();
	test_formatColumn_mixed();
	test_formatColumn_edges();
	test_buildAPATable();
	test_buildAPAFigure();
	test_apaFigurePlotmath();
	test_apaPlainFast();
	test_apaFigureSweep();
	test_apaChangeLog();
	test_apaMixedDf();
	test_apaGroupsAndNotes();
	test_apaTableTitles();
	test_apaCorrelationPairs();

	return {
		passed: utilsTestPassed,
		failed: utilsTestFailed,
		total: utilsTestPassed + utilsTestFailed,
		results: utilsTestResults
	};
}
# Tests for the text helpers in apastyle.R. Run with JASP's R:
#   flatpak run --command=Rscript --filesystem="$(dirname "$PWD")" org.jaspstats.JASP test-apastyle.R
source("paths.R"); libs <- list.dirs(jaspModuleLibs(), recursive = FALSE); .libPaths(c(libs, .libPaths()))
suppressPackageStartupMessages(library(ggplot2))
source("apastyle.R")
check <- function(got, want, what) if (!identical(got, want)) { cat("FAIL", what, "\n  got: ", deparse(got), "\n  want:", deparse(want), "\n"); failed <<- failed + 1 }
failed <- 0

# title case
apaVariables <- c("hse", "income level", "Box Office ($M)")
check(apaTitleCase("mean of the scores"), "Mean of the Scores", "minor words stay lower case")
check(apaTitleCase("the mean"), "The Mean", "the first word is capitalised")
check(apaTitleCase("density: a look"), "Density: A Look", "the word after a colon")
check(apaTitleCase("self-esteem score"), "Self-Esteem Score", "both parts of a hyphenated word")
check(apaTitleCase("n"), "n", "single letters are symbols")
check(apaTitleCase("standardized residuals, z"), "Standardized Residuals, z", "a symbol at the end")
check(apaTitleCase("hse"), "hse", "a variable name")
check(apaTitleCase("mean income level"), "Mean income level", "a variable name with a space")
check(apaTitleCase("ANOVA residuals"), "ANOVA Residuals", "acronyms stay")
check(apaTitleCase("logLik"), "logLik", "camelCase stays")
check(apaTitleCase("Rel. freq (betaBinom in bin)"), "Rel. Freq (betaBinom in Bin)", "camelCase after a bracket stays")
check(apaTitleCase("time (log scale)"), "Time (Log Scale)", "a word after a bracket")
check(apaTitleCase(""), "", "empty")
# a title wrapped onto two lines (long y titles) comes back once, each line's words in title case
check(apaTitleCase("Rel. freq (normal100(mu=0) in\nbin)"), "Rel. Freq (normal100(mu=0) in\nBin)", "a two-line title is not doubled")
check(apaTitleCase("pretest and posttest data,\nmean and 95% confidence\ninterval"),
  "Pretest and Posttest Data,\nMean and 95% Confidence\nInterval", "each line of a wrapped title")
check(apaTitleCase(" mean of the "), " Mean of the ", "spaces at the ends stay")

# minus signs and leading zeros
check(trueMinus(c("-1", "0", "2.5", "-0.3")), c("−1", "0", "2.5", "−0.3"), "minus on numbers")
check(trueMinus("Ref. - 0.10 * tol."), "Ref. - 0.10 * tol.", "a spaced dash is not a minus")
check(trueMinus("t(9) = -2.04"), "t(9) = −2.04", "minus after an equals sign")
check(trueMinus("x-1"), "x-1", "a hyphen inside a name stays")
check(noLeadingZero("r = 0.578"), "r = .578", "r loses its zero")
check(noLeadingZero("r = -0.578"), "r = -.578", "negative r")
check(noLeadingZero("p < 0.001"), "p < .001", "p")
check(noLeadingZero("t = 0.578"), "t = 0.578", "t keeps its zero")
check(noLeadingZero("r = 10.5"), "r = 10.5", "only a lone zero")
check(noLeadingZero('italic(r) ~ "=" ~ "0.578"'), 'italic(r) ~ "=" ~ ".578"', "plotmath")
check(noLeadingZero(c("alloc: F(2, 9) = 0.60, p = 0.569", 'italic(F) == "0.60" * "," ~ italic(p) == "0.569"', "Q(9) = 26.20, p < 0.001", "top = 0.5")),
  c("alloc: F(2, 9) = 0.60, p = .569", 'italic(F) == "0.60" * "," ~ italic(p) == ".569"', "Q(9) = 26.20, p < .001", "top = 0.5"), "B7: a p later in the text loses its zero, the F keeps it")
check(quotedMinus('italic(t) ~ "=" ~ "-2.04"'), 'italic(t) ~ "=" ~ "−2.04"', "plotmath minus inside quotes")
check(quotedMinus('a - b'), 'a - b', "no quotes: nothing changes")
check(quotedMinus(c(NA, '"-1"')), c(NA, '"\u22121"'), "a missing label stays missing (decision tree crash)")
check(is.expression(parse(text = quotedMinus('italic(t) ~ "=" ~ "-2.04"'))), TRUE, "still parses")

# thinning keeps JASP's own ticks and both ends
p <- ggplot(data.frame(x = 0:10, y = 0:10), aes(x, y)) + geom_point() + scale_x_continuous(breaks = 0:10) + scale_y_continuous(breaks = seq(0, 10, 2.5))
t <- thinBreaks(p)
xb <- t$scales$get_scales("x")$breaks
check(as.numeric(c(head(xb, 1), tail(xb, 1))), c(0, 10), "both ends kept")
check(all(xb %in% 0:10), TRUE, "only JASP's own ticks")
check(length(xb) <= 5, TRUE, "fewer ticks")
check(t$scales$get_scales("y")$breaks, seq(0, 10, 2.5), "five ticks or fewer stay")
check(as.numeric(thinBreaks(p + scale_x_continuous(breaks = 0:6))$scales$get_scales("x")$breaks), c(0, 2, 4, 6), "seven ticks: every other one")

# reversed and log axes keep the right numbers
p <- ggplot(data.frame(x = c(1, 100), y = c(0, 0.5)), aes(x, y)) + geom_point() + scale_x_log10() + scale_y_reverse()
b <- ggplot_build(apaScales(p))$layout$panel_params[[1]]; a <- ggplot_build(p)$layout$panel_params[[1]]
check(b$y$get_labels(), a$y$get_labels(), "reverse axis labels as ggplot's own")
check(b$x$get_labels(), a$x$get_labels(), "log axis labels as ggplot's own")
check(ggplot_build(apaScales(p + scale_y_continuous(limits = c(-1, 1))))$layout$panel_params[[1]]$y$get_labels(),
  c("\u22121.0", "\u22120.5", "0.0", "0.5", "1.0"), "a linear axis gets true minus signs")
t6 <- thinBreaks(p + scale_x_continuous(breaks = seq(0, 2500, 500)))$scales$get_scales("x")
check(as.numeric(t6$breaks), c(0, 1500, 3000), "long labels, no even step: 3 ticks, axis one step longer")
check(as.numeric(t6$limits), c(0, 3000), "the axis still covers the data")
t8 <- thinBreaks(p + scale_x_continuous(breaks = seq(0, 70, 10)))$scales$get_scales("x")
check(as.numeric(t8$breaks), c(0, 20, 40, 60, 80), "short labels, no even step: every other tick")
q <- apaGgplot(ggplot(data.frame(x = 1, y = 1), aes(x, y)) + geom_point() + theme(axis.text = element_text(size = 10), axis.title = element_text(size = 10)), list(add = function(x) NULL))
check(calc_element("axis.title.y", ggplot2:::plot_theme(q))$size, 11, "axis titles a step above the ticks")
# B7: every axis gets true minus signs, also one ggplot adds by itself; no leading zero only where values can't exceed 1
labelsOf <- function(q, a) { b <- ggplot_build(q)$layout$panel_params[[1]][[a]]; b$get_labels() }
p <- ggplot(data.frame(x = c(-2, 2), y = c(0, 1)), aes(x, y)) + geom_point() + labs(y = "Probability")
check(any(grepl("−", labelsOf(apaScales(p), "x"))), TRUE, "a default x axis gets true minus signs")
check(labelsOf(apaScales(p), "y"), c(".00", ".25", ".50", ".75", "1.00"), "a probability axis within [0, 1] loses its zeros")
check(labelsOf(apaScales(p + labs(y = "Density")), "y"), c("0.00", "0.25", "0.50", "0.75", "1.00"), "a density axis keeps its zeros")
p2 <- ggplot(data.frame(x = 1:3, y = c(0, 1, 2.5)), aes(x, y)) + geom_point() + labs(y = "Probability")
check(any(grepl("^\\.", labelsOf(apaScales(p2), "y"))), FALSE, "values past 1: zeros stay, whatever the title")
check(labelsOf(apaScales(p + scale_y_continuous("Proportion", breaks = c(0, .5, 1))), "y"), c(".0", ".5", "1.0"), "a title set on the scale")
# #46: P(...) titles, plain and in plotmath, and the binomial test's untitled proportion axis
check(labelsOf(apaScales(p + labs(y = "P(Survived = 1)")), "y")[1:2], c(".00", ".25"), "#46: a P(...) axis")
check(labelsOf(apaScales(p + labs(y = quote("P(" * "Survived" ~ "=" ~ "1" * ")"))), "y")[1:2], c(".00", ".25"), "#46: a P(...) axis in plotmath")
check(labelsOf(apaScales(p + labs(y = "exp(x)")), "y")[1:2], c("0.00", "0.25"), "#46: exp( is no probability")
apaAnalysisName <- "BinomialTest"; apaPlotName <- "containerPlots_x_a"
check(labelsOf(apaScales(p + labs(y = NULL)), "y")[1:2], c(".00", ".25"), "#46: the binomial test's untitled proportion axis")
apaAnalysisName <- ""; apaPlotName <- ""
check(labelsOf(apaScales(p + labs(y = NULL)), "y")[1:2], c("0.00", "0.25"), "#46: other untitled axes keep their zeros")
pe <- ggplot(data.frame(x = c(-1, 0, 3)), aes(x)) + stat_ecdf()
check(labelsOf(apaScales(pe), "y")[1:2], c(".00", ".25"), "an empirical CDF's y axis")
check(labelsOf(apaScales(ggplot(data.frame(x = 1:2, y = c(-.5, .5)), aes(x, y)) + geom_point() + labs(y = expression("Pearson's" ~ rho))), "y")[1],
  "−.50", "a plotmath correlation title, negative values")
sec <- ggplot(data.frame(x = 1:2, y = c(-5, 5)), aes(x, y)) + geom_point() + scale_y_continuous(sec.axis = sec_axis(~ . * 2))
check(any(grepl("\u2212", ggplot_build(apaScales(sec))$layout$panel_params[[1]]$y.sec$get_labels())), TRUE, "a second axis gets true minus signs")
pd <- ggplot(data.frame(x = as.Date(c("2020-01-01", "2021-01-01")), y = 1:2), aes(x, y)) + geom_point()
check(is.null(apaScales(pd)$scales$get_scales("x")), TRUE, "a date axis is left to ggplot")
check(labelsOf(thinBreaks(apaScales(ggplot(data.frame(x = 1:2, y = c(0, 1)), aes(x, y)) + geom_point() +
  scale_y_continuous("Probability", breaks = seq(0, 1, .1)))), "y"), c(".0", ".5", "1.0"), "thinned ticks: no leading zeros, decimals alike")
# numbers drawn in the plot: a correlation heatmap's cells, a correlation's interval
hm <- ggplot(data.frame(x = 1:2, y = 1, v = c(-0.059, 0.161)), aes(x, y, fill = v, label = v)) + geom_tile() + geom_text() +
  scale_fill_gradient2(name = "cor", limits = c(-1, 1))
hq <- apaText(apaScales(hm))
check(ggplot_build(hq)$data[[2]]$label, c("−.059", ".161"), "heatmap numbers: true minus, no leading zero")
check(any(grepl("^\\.", labelsOf(hq, "x"))), FALSE, "the heatmap's own axes keep their zeros")
nt <- ggplot(data.frame(x = 1:2, y = c(-3, 3), v = c(-3.5, 0.5)), aes(x, y, label = v)) + geom_text()
check(ggplot_build(apaText(apaScales(nt)))$data[[1]]$label, c("−3.5", "0.5"), "numbers elsewhere: true minus, zeros stay")
ct <- ggplot(data.frame(x = 1, y = 1:2, lab = c("r = 0.5", "95% CI: [-0.25, 0.13]")), aes(x, y, label = lab)) + geom_text()
check(ggplot_build(apaText(ct))$data[[1]]$label, c("r = .5", "95% CI [−.25, .13]"), "an interval next to r loses its zeros")
ct2 <- ggplot(data.frame(x = 1, y = 1:2, lab = c("M = 0.5", "95% CI: [-0.25, 0.13]")), aes(x, y, label = lab)) + geom_text()
check(ggplot_build(apaText(ct2))$data[[1]]$label[2], "95% CI [−0.25, 0.13]", "an interval of a mean keeps them")
apaVariables <- c("hse")
check(apaTitleCaseAny(quote("Population proportion" ~ theta)), quote("Population Proportion" ~ theta), "plotmath: words change, theta stays")
check(apaTitleCaseAny(quote(Effect ~ size ~ delta)), quote(Effect ~ Size ~ delta), "plotmath: bare words")
check(apaTitleCaseAny(quote("Linear predictor," ~ hat(eta))), quote("Linear Predictor," ~ hat(eta)), "plotmath: hat stays")
check(apaTitleCaseAny(quote(paste("mean of the ", italic(x)))), quote(paste("Mean of the ", italic(x))), "plotmath: one-letter symbol stays")
check(apaTitleCaseAny(quote("BF" ~ "of" ~ "the" ~ "model")), quote("BF" ~ "of" ~ "the" ~ "Model"), "plotmath: minor words later in the title")
check(apaTitleCaseAny(expression("replication effect")), expression("Replication Effect"), "expression objects")
check(apaTitleCaseAny(quote(hse ~ score)), quote(hse ~ Score), "plotmath: variable names stay")
check(apaTitleCaseAny(""), "", "empty text")
check(apaTitleCaseAny(5), 5, "a number is left alone")
# math functions keep their lower case (issue #12)
check(apaTitleCaseAny(quote(sin^-1 * (sqrt(x)))), quote(sin^-1 * (sqrt(x))), "plotmath: sin stays")
check(apaTitleCaseAny(expression(sin^-1 * sqrt("Fitted values"))), expression(sin^-1 * sqrt("Fitted Values")), "plotmath: sin stays, the words change")
check(apaTitleCaseAny(quote(log(Frequency) ~ "density"))[[2]], quote(log(Frequency)), "plotmath: log stays")
check(apaTitleCase("log(Frequency)"), "log(Frequency)", "log( in text")
check(apaTitleCase("log(depth.inch)"), "log(depth.inch)", "a dotted name inside log( stays as written")
check(apaTitleCase("log(income level)"), "log(Income Level)", "the argument of log( is a word")
check(apaTitleCase("mean exp(score)"), "Mean exp(Score)", "exp( later in a title")
check(apaTitleCase("log odds"), "Log Odds", "log as a word still gets its capital")
# statistic letters in hyphenated words keep their case (issue #13)
check(apaTitleCase("p-value"), "p Value", "p-value: a statistic noun loses the hyphen (APA Figure 7.18)")
check(apaTitleCase("one-sample t-test"), "One-Sample t Test", "t-test (APA Table 7.8)")
check(apaTitleCase("z-score"), "z Score", "z-score")
check(apaTitleCase("p-values of the T-Test"), "p Values of the t Test", "plurals, and T-Test as table.js writes it")
check(apaTitleCase("F-ratio"), "F Ratio", "F-ratio")
check(apaTitleCase("k-means clusters"), "k-Means Clusters", "a statistic letter in another hyphenated word keeps its case")
check(apaTitleCase("e-mail and x-ray"), "E-Mail and X-Ray", "other single letters are plain parts")
check(apaTitleCase("P-value (one-sided)"), "p Value (One-Sided)", "P-value, and a word after a bracket gets a capital")
check(apaTitleCase("rate (per cent)"), "Rate (per Cent)", "a minor word in brackets")
# unit symbols in brackets and statistic abbreviations keep their case (APA 6.27, 6.44, Table 6.5)
check(apaTitleCase("reaction time (ms)"), "Reaction Time (ms)", "a unit in brackets")
check(apaTitleCase("concentration (mg/L)"), "Concentration (mg/L)", "a compound unit")
check(apaTitleCase("weight [kg], duration (min)"), "Weight [kg], Duration (min)", "square brackets, a unit before a comma")
check(apaTitleCase("min and max"), "Min and Max", "a unit word outside brackets is a word")
check(apaTitleCase("df"), "df", "df on its own")
check(apaTitleCase("mean (sd)"), "Mean (sd)", "sd")
check(apaTitleCase("residuals (sqrt)"), "Residuals (sqrt)", "a math function in brackets")
check(apaTitleCase("ηp² by group"), "ηp² by Group", "a Greek letter stays")
check(apaTitleCase("données moyennes"), "Données Moyennes", "accented words")
check(apaTitleCase(NA_character_), NA_character_, "NA")
check(apaTitleCaseAny(quote(log ~ "odds")), quote(Log ~ "Odds"), "plotmath: log as a word of its own")
# units with superscripts, slashes and µ stay as written (round 2)
check(apaTitleCase("area (cm²)"), "Area (cm²)", "a unit with a superscript")
check(apaTitleCase("BMI (kg/m²)"), "BMI (kg/m²)", "kg/m²")
check(apaTitleCase("speed (m/s²)"), "Speed (m/s²)", "m/s²")
check(apaTitleCase("concentration (µg/m³)"), "Concentration (µg/m³)", "µg/m³")
check(apaTitleCase("time (ms/item)"), "Time (ms/item)", "a unit per item")
# t-test as a noun and as an adjective (APA Table 6.1)
check(apaTitleCase("t-test results"), "t-Test Results", "an adjective keeps the hyphen")
check(apaTitleCase("results of t-tests"), "Results of t Tests", "a noun loses it")
check(apaTitleCase("t-test (one-sided)"), "t Test (One-Sided)", "a noun before a bracket")
check(apaTitleCase("p-value distribution"), "p-Value Distribution", "p-value as an adjective")
check(apaTitleCase("p-value for the slope"), "p Value for the Slope", "p-value before a minor word")
check(apaTitleCase("t-test-based estimate"), "t-Test-Based Estimate", "a longer compound")
check(apaTitleCase("t-test from summary data"), "t Test From Summary Data", "a noun before from")
check(apaTitleCase("t-test between groups"), "t Test Between Groups", "a noun before between")
check(apaTitleCase("t-test – results"), "t Test – Results", "a noun before a dash")
check(apaTitleCase("p-value-adjusted"), "p-Value-Adjusted", "a longer compound at the end")
check(apaTitleCase("x.y data"), "x.y Data", "a dotted name stays")
# axis titles: decoded, variable names tidied as the tables write them, then title case (issue #14)
apaVariables <- c("TimeOfDay", "extra", "exam_score", "drp", "MWCount", "income level")
assign(".decodeColNamesLax", function(x) gsub("JaspColumn_6_Encoded", "TimeOfDay", x, fixed = TRUE), envir = globalenv())
enc <- c(variable = "JaspColumn_6_Encoded")
check(apaAxisTitle(enc), c(variable = "Time of Day"), "an encoded camelCase name, with its name attribute")
check(apaAxisTitle("extra"), "Extra", "a lower-case name")
check(apaAxisTitle("mean exam_score"), "Mean Exam Score", "a name with an underscore")
check(apaAxisTitle("drp"), "drp", "an abbreviation only the student can write out")
check(apaAxisTitle("MWCount"), "MWCount", "an acronym name")
check(apaAxisTitle("mean income level"), "Mean Income Level", "a name with a space")
check(apaAxisTitle("density"), "Density", "no variable name")
apaVariables <- c(apaVariables, "exam_score_2", "café_au_lait", "naïveScore", "income_level", "height_cm", "ReactionTime_ms", "Score.1")
check(apaAxisTitle("exam_score_2"), "Exam Score 2", "an underscore before a number")
check(apaAxisTitle("naïveScore"), "Naïve Score", "camelCase with an accent")
check(apaAxisTitle("café_au_lait"), "Café Au Lait", "accented names with underscores")
check(apaAxisTitle("log(income_level)"), "log(Income Level)", "a variable inside log()")
check(apaAxisTitle("height_cm"), "Height (cm)", "a unit at the end of a name goes in brackets")
check(apaAxisTitle("ReactionTime_ms"), "Reaction Time (ms)", "camelCase with a unit")
check(apaAxisTitle("Score.1"), "Score.1", "a name with a decimal stays whole")
check(apaAxisTitle(NA_character_), NA_character_, "NA")
apaVariables <- c(apaVariables, "BMI (kg/m²)", "rt_ms", "freq_hz", "rt_min", "rest_hr", "score_pt", "loglik_ml", "data_db")
check(apaAxisTitle("BMI (kg/m²)"), "BMI (kg/m²)", "a name that is not plain words stays as written")
check(apaAxisTitle("mean BMI (kg/m²)"), "Mean BMI (kg/m²)", "and inside a title")
check(apaAxisTitle("log(drp)"), "log(drp)", "an unclear name inside log(")
check(apaAxisTitle("(drp)"), "(drp)", "an unclear name in brackets")
check(apaAxisTitle("drp-score"), "drp-Score", "an unclear name in a hyphenated word, the rest still in title case")
check(apaAxisTitle("rt_ms"), "rt (ms)", "an unclear name before a unit")
check(apaAxisTitle("freq_hz"), "Freq (Hz)", "hz is spelt Hz")
check(apaAxisTitle("rt_min"), "rt Min", "min is not taken for a unit")
check(apaAxisTitle("rest_hr"), "Rest hr", "hr is not taken for a unit (and stays as written)")
check(apaAxisTitle("score_pt"), "Score pt", "pt is not taken for a unit")
check(apaAxisTitle("loglik_ml"), "Loglik ml", "ml is not taken for a unit")
check(apaAxisTitle("data_db"), "Data db", "db is not taken for a unit")
# panel headings (facet strips): variable names tidied, as in axis titles
facetPlot <- ggplot(data.frame(a = 1:4, b = 1:4, TimeOfDay = c("morning", "evening")), aes(a, b)) + geom_point() + facet_wrap(~TimeOfDay, labeller = label_both)
fb <- ggplot_build(apaGgplot(facetPlot, list(add = function(x) NULL)))
strips <- unlist(fb$plot$facet$params$labeller(data.frame(TimeOfDay = c("evening", "morning"))))
check(unname(strips), c("Time of Day: Evening", "Time of Day: Morning"), "label_both strips")
check(titleChanged(c(variable = "Proportion"), "Proportion"), FALSE, "a dropped name attribute is no change")
check(titleChanged(enc, "TimeOfDay"), FALSE, "decoding is no change")
log <- character()
axisPlot <- ggplot(data.frame(a = 1:2, b = 1:2), aes(a, b)) + geom_point() + labs(x = enc, y = c(variable = "Proportion"))
axisDone <- apaGgplot(axisPlot, list(add = function(x) log <<- c(log, x)))
check(unname(axisDone$labels$x), "Time of Day", "the plot's axis title")
check(any(grepl("Proportion", log)), FALSE, "What changed leaves out titles that didn't change")
check(grep("title", log, value = TRUE), "axis title 'TimeOfDay' -> 'Time of Day'", "What changed lists the tidied title, decoded")
axisScale <- ggplot(data.frame(a = 1:2, b = 1:2), aes(a, b)) + geom_point() + scale_x_continuous(name = enc)
log <- character(); invisible(apaGgplot(axisScale, list(add = function(x) log <<- c(log, x))))
check(grep("title", log, value = TRUE), "axis title 'TimeOfDay' -> 'Time of Day'", "What changed for a scale's title, decoded")
# #91: category labels are measured as drawn, decoded: repeated measures levels are encoded names ("Low" and
# "High" in Bugs), which measured as "JaspColumn_9_Encoded" put two short labels on two rows
assign(".decodeColNamesLax", function(x) { x <- gsub("JaspColumn_9_Encoded", "Low", x, fixed = TRUE); gsub("JaspColumn_10_Encoded", "High", x, fixed = TRUE) }, envir = globalenv())
check(textWidthIn("JaspColumn_9_Encoded", 10), textWidthIn("Low", 10), "an encoded name measured as its decoded text")
lv <- c("JaspColumn_9_Encoded", "JaspColumn_10_Encoded")
rm2 <- data.frame(x = factor(lv[c(1, 2, 1, 2)], levels = lv), y = c(6, 6.5, 7.4, 8.1), g = factor(lv[c(1, 1, 2, 2)], levels = lv))
rmPlot <- ggplot(rm2, aes(x, y, group = g, shape = g)) + geom_line() + geom_point() + labs(shape = "Frighteningness")
oldPanel <- apaPanelIn; apaPanelIn <- 4.06
log <- character(); invisible(apaGgplot(rmPlot, list(add = function(x) log <<- c(log, x))))
check(any(grepl("two rows", log)), FALSE, "#91: two short encoded labels stay on one row")
apaPanelIn <- oldPanel
rm(".decodeColNamesLax", envir = globalenv())
# #101: Looks or Personality: the legend's levels are encoded names, and decodeplot lays the plot out before decoding
# them, so the legend kept their width, the panel shrank to a third of the picture and "Attractive" ran into "Average"
enc101 <- c(JaspColumn_12_Encoded = "High", JaspColumn_13_Encoded = "Some", JaspColumn_14_Encoded = "None")
assign(".decodeColNamesLax", function(x) { for (n in names(enc101)) x <- gsub(n, enc101[[n]], x, fixed = TRUE); x }, envir = globalenv())
lop <- data.frame(x = factor(rep(c("Attractive", "Average", "Ugly"), 3), levels = c("Attractive", "Average", "Ugly")),
  y = c(88, 83, 57, 88, 72, 48, 87, 48, 46), g = factor(rep(names(enc101), each = 3), levels = names(enc101)))
lopPlot <- ggplot(lop, aes(x, y, group = g, shape = g)) + geom_line() + geom_point(size = 3) + labs(x = "Looks", y = "Mean Rating of Date", shape = "Charisma") +
  jaspGraphs::geom_rangeframe() + jaspGraphs::themeJaspRaw(legend.position = "right")
oldFig <- apaFigureIn; apaFigureIn <- c(4.06, 2.83); apaPanelIn <- 4.06
dl <- decodedLegendLabels(lopPlot)
check(ggplot2::ggplot_build(dl)$plot$scales$get_scales("shape")$get_labels(), c("High", "Some", "None"), "#101: the legend's labels decoded before the layout")
check(isTRUE(panelSizeIn(dl)[1] > 1.5 * panelSizeIn(lopPlot)[1]), TRUE, sprintf("#101: the panel gets the room the encoded legend took (%.2f in, was %.2f)", panelSizeIn(dl)[1], panelSizeIn(lopPlot)[1]))
check(identical(lopPlot$scales$get_scales("shape"), NULL), TRUE, "#101: the caller's plot keeps its scales")
check(is.null(dl$scales$get_scales("shape")$palette.cache) && is.null(dl$scales$get_scales("shape")$range$range), TRUE,
  "#101: an untrained scale is added, not the built one (its palette no longer matched the levels in a later build)")
# a layer added after the decoding brings a level the first build didn't have: the plot still draws
grow <- decodedLegendLabels(ggplot(lop[lop$g == "JaspColumn_12_Encoded", ], aes(x, y, colour = g, group = g)) + geom_line())
grow <- grow + geom_point(data = lop, aes(x, y, colour = g))
check(inherits(tryCatch(ggplotGrob(grow), error = function(e) e), "gtable"), TRUE, "#101: a level added later still gets a colour")
log <- character(); invisible(apaGgplot(lopPlot, list(add = function(x) log <<- c(log, x))))
check(any(grepl("crowded category labels", log)), FALSE, "#101: with the room back, the three looks fit on one row")
# alone in the picture, with the legend title also an encoded name (decoded only when drawn): the panel is measured
# as it will be laid out, so the looks still fit on one row
enc101 <- c(enc101, JaspColumn_15_Encoded = "Charisma")
apaOnePlot <- TRUE
log <- character(); invisible(apaGgplot(lopPlot + labs(shape = "JaspColumn_15_Encoded"), list(add = function(x) log <<- c(log, x))))
check(any(grepl("crowded category labels", log)), FALSE, "#101: measured with its titles decoded, as drawn")
apaOnePlot <- FALSE
# where the drawn panel is still narrower than the guess (a long legend title, which the guess leaves out), a plot
# alone in the picture is fitted to the panel as drawn; inside a figure of several plots the cell's width is used, as
# before
longLegend <- lopPlot + labs(shape = "Charisma of the person in the photograph")
apaOnePlot <- TRUE
log <- character(); invisible(apaGgplot(longLegend, list(add = function(x) log <<- c(log, x))))
check(any(grepl("crowded category labels", log)), TRUE, "#101: labels fitted to the panel as drawn")
apaOnePlot <- FALSE
log <- character(); invisible(apaGgplot(longLegend, list(add = function(x) log <<- c(log, x))))
check(any(grepl("crowded category labels", log)), FALSE, "#101: the guess inside a figure of several plots")
rm(".decodeColNamesLax", envir = globalenv())
apaFigureIn <- oldFig; apaPanelIn <- oldPanel
# themes of other packages: no crash on elements of another class (ggtext's element_markdown, ggplot2 4), no gridlines
noChanges <- list(add = function(x) NULL)
if (requireNamespace("ggtext", quietly = TRUE)) {
  md <- ggplot(data.frame(x = 1:2, y = 1:2, g = c("a", "b")), aes(x, y, colour = g)) + geom_point() +
    theme(legend.text = ggtext::element_markdown(), axis.title.x = ggtext::element_markdown(family = "serif"))
  q <- tryCatch(apaGgplot(md, noChanges), error = function(e) conditionMessage(e))
  check(inherits(q, "ggplot"), TRUE, "element_markdown in the theme: no crash")
  check(inherits(tryCatch(ggplotGrob(q), error = function(e) NULL), "gtable"), TRUE, "and the plot still draws")
}
grey <- apaGgplot(ggplot(data.frame(x = 1:3, y = 1:3), aes(x, y)) + geom_point() + theme_grey(), noChanges)
gth <- ggplot2:::plot_theme(grey)
check(vapply(c("panel.grid.major.x", "panel.grid.minor.y"), function(e) inherits(calc_element(e, gth), "element_blank"), FALSE),
  c(panel.grid.major.x = TRUE, panel.grid.minor.y = TRUE), "gridlines removed")
check(calc_element("panel.background", gth)$fill, "white", "grey panel made white")
check(inherits(calc_element("axis.line.x", gth), "element_line"), TRUE, "axis lines where the grey panel stood in for them")
# a font that has the characters: Chinese labels are not forced into Liberation Sans
check(plotFamily(ggplot(data.frame(x = c("a", "b"), y = 1:2), aes(x, y)) + geom_point()), "Liberation Sans", "Latin text: the APA font")
check(plotFamily(ggplot(data.frame(x = c("选中", "未选中"), y = 1:2), aes(x, y)) + geom_point()) != "Liberation Sans", TRUE,
  "Chinese levels: another font")
check(plotFamily(ggplot(data.frame(x = 1:2, y = 1:2), aes(x, y)) + geom_point() + labs(x = "ρ − ≤")), "Liberation Sans", "Greek and maths symbols: the APA font")
# category labels and legend words in title case (owner decision 1); codes and variable names stay
apaVariables <- c("hse")
cat3 <- ggplot(data.frame(x = c("young adult", "older adult", "hse"), y = 1:3, g = c("in group", "a", "b")), aes(x, y, colour = g)) + geom_point()
cb <- ggplot_build(apaGgplot(cat3, noChanges))
check(cb$layout$panel_params[[1]]$x$get_labels(), c("hse", "Older Adult", "Young Adult"), "category ticks in title case, a variable name stays")
check(get_guide_data(cb, "colour")$.label, c("a", "b", "In Group"), "legend words in title case, one-letter codes stay")
check(levels(factor(cat3$data$x)), c("hse", "older adult", "young adult"), "the data itself is not renamed")
fc <- ggplot(data.frame(x = 1:2, y = 1:2, f = c("strength", "closeness")), aes(x, y)) + geom_point() + facet_wrap(~f)
fg <- ggplotGrob(apaGgplot(fc, noChanges))
stripText <- unlist(lapply(fg$grobs[grepl("strip", fg$layout$name)], function(g) unlist(lapply(g$grobs, function(h) {
  tx <- NULL; walk <- function(x) { if (inherits(x, "text")) tx <<- c(tx, x$label); if (!is.null(x$children)) for (ch in x$children) walk(ch); if (!is.null(x$grobs)) for (ch in x$grobs) walk(ch) }; walk(h); tx }))))
check(sort(stripText), c("Closeness", "Strength"), "panel headings in title case")
# category tick labels that collide: wrapped, then on two rows
apaPanelIn <- 3
long <- ggplot(data.frame(x = c("Mannequin", "Human", "Shapeshifter", "Alien", "Werewolf"), y = 1:5), aes(x, y)) + geom_point()
lq <- apaGgplot(long, noChanges)
check(lq$scales$get_scales("x")$guide$params$n.dodge, 2, "crowded single-word ticks go on two rows")
spaced <- ggplot(data.frame(x = c("very young adult", "older adult person", "middle aged adult"), y = 1:3), aes(x, y)) + geom_point()
check(any(grepl("\n", ggplot_build(apaGgplot(spaced, noChanges))$layout$panel_params[[1]]$x$get_labels())), TRUE, "long labels with spaces wrap")
check(any(grepl("\n", ggplot_build(apaGgplot(ggplot(data.frame(x = c("ab", "cd"), y = 1:2), aes(x, y)) + geom_point(), noChanges))$layout$panel_params[[1]]$x$get_labels())), FALSE,
  "short ticks stay on one row")
apaPanelIn <- Inf
# colour contrast (D4): groups told apart by colour alone reach 3:1 (2 or 3 groups); shapes too: left alone
lumOf <- function(q, a, alpha = 1) { b <- ggplot_build(q); d <- get_guide_data(b, a); wcagLum(d[[a]], alpha) }
two <- ggplot(data.frame(x = 1:4, y = 1:4, g = rep(c("a", "b"), 2)), aes(x, y, colour = g)) + geom_line() +
  scale_colour_manual(values = c("#E41A1C", "#377EB8"))
l2 <- lumOf(apaGgplot(two, noChanges), "colour")
check(minPair(l2) >= 3 && all(vapply(l2, contrastRatio, 1, 1) >= 3), TRUE, "two line colours: 3:1 apart and against white")
three <- ggplot(data.frame(x = c("a", "b", "c"), y = 1:3), aes(x, y, fill = x)) + geom_col(alpha = 0.5)
tq <- apaGgplot(three, noChanges)
check(tq$layers[[1]]$aes_params$alpha > 0.5, TRUE, "translucent fills get enough opacity")
check(minPair(lumOf(tq, "fill", tq$layers[[1]]$aes_params$alpha)) >= 3, TRUE, "three fills: 3:1 apart")
four <- ggplot(data.frame(x = letters[1:4], y = 1:4), aes(x, y, fill = x)) + geom_col()
check(minPair(lumOf(apaGgplot(four, noChanges), "fill")) > minPair(lumOf(four, "fill")), TRUE, "four fills: as far apart as possible")
shp <- ggplot(data.frame(x = 1:2, y = 1:2, g = c("a", "b")), aes(x, y, colour = g, shape = g)) + geom_point()
check(lumOf(apaGgplot(shp, noChanges), "colour"), lumOf(shp, "colour"), "groups that differ in shape keep their colours")
hue <- grDevices::convertColor(t(grDevices::col2rgb(get_guide_data(ggplot_build(apaGgplot(two, noChanges)), "colour")$colour[1])) / 255, from = "sRGB", to = "Luv")
check(abs(atan2(hue[3], hue[2]) * 180 / pi - 12) < 25, TRUE, "a group keeps its hue (red stays red)")
lab <- 'italic(r) ~ "=" ~ "0.5"'; cilab <- "95% CI: [-0.25, 0.13]"   # JASP's correlation matrix maps labels to its own variables
cm <- ggplot() + geom_text(aes(1, 1, label = lab), data = data.frame(a = 1), parse = TRUE) + geom_text(aes(1, 2, label = cilab), data = data.frame(a = 1))
check(ggplot_build(apaText(cm))$data[[2]]$label, "95% CI [\u2212.25, .13]", "an interval beside a mapped r label")
mkFive <- function() ggplot(data.frame(x = rep(1:2, 5), y = 1:10, g = rep(c("a1", "b1", "c1", "d1", "e1"), each = 2)), aes(x, y, colour = g)) + geom_line() + geom_point()
five <- ggplot(data.frame(x = rep(1:2, 5), y = 1:10, g = rep(c("a1", "b1", "c1", "d1", "e1"), each = 2)), aes(x, y, colour = g)) + geom_line() + geom_point()
fb <- ggplot_build(apaGgplot(five, noChanges))
check(c(length(unique(fb$data[[1]]$linetype)), length(unique(fb$data[[2]]$shape))), c(5L, 5L), "five groups: line styles and shapes too")
check(sum(vapply(c("colour", "shape", "linetype"), function(a) nrow(get_guide_data(fb, a)) == 5, FALSE)) == 3, TRUE, "one legend lists all five")
check("shape" %in% names(ggplot_build(apaGgplot(mkFive() + theme(legend.position = "none"), noChanges))$plot$layers[[2]]$mapping), FALSE, "no legend (labelled directly): no shapes")
check(is.null(apaGgplot(two, noChanges)$layers[[1]]$mapping$linetype), TRUE, "two groups: colour steps only")
box <- ggplot(data.frame(g = rep(c("a", "b"), each = 5), y = 1:10), aes(g, y, fill = g)) + geom_boxplot() + scale_fill_manual(values = c("#E41A1C", "#D7301F"))
bl <- lumOf(apaGgplot(box, noChanges), "fill")
rain <- ggplot(data.frame(g = rep(c("a", "b"), each = 5), y = 1:10), aes(g, y, fill = g)) + geom_violin(alpha = 0.65) + geom_boxplot(width = 0.1) +
  scale_fill_manual(values = c("#E41A1C", "#D7301F"))
check(min(lumOf(apaGgplot(rain, noChanges), "fill")) >= 0.1, TRUE, "rain cloud: the opaque boxes stay light enough for their black lines")
check(min(bl) >= 0.1 && minPair(bl) >= 3, TRUE, "fills under black boxes stay light enough for the boxes (D7)")
dens <- ggplot(data.frame(v = c(rnorm(50), rnorm(50, 1)), g = rep(c("a", "b"), each = 50)), aes(v, fill = g)) + geom_density(alpha = 0.3)
check(apaGgplot(dens, noChanges)$layers[[1]]$aes_params$alpha, 0.3, "overlapping translucent densities stay see-through")
both <- ggplot(data.frame(x = rep(1:2, 2), y = 1:4, g = rep(c("a", "b"), each = 2)), aes(x, y, colour = g, fill = g)) + geom_area(position = "identity") + geom_line() +
  scale_fill_manual(values = c("#E41A1C", "#D7301F")) + scale_colour_manual(values = c("#E41A1C", "#D7301F"))
bq <- ggplot_build(apaGgplot(both, noChanges))
check(unique(bq$data[[1]]$colour), "#333333", "outlined areas of pale steps: a dark outline")
bars <- ggplot(data.frame(x = c("a", "b"), y = 1:2), aes(x, y, colour = x, fill = x)) + geom_col() + geom_line(aes(group = 1)) +
  scale_fill_manual(values = c("#A82918", "#B82918")) + scale_colour_manual(values = c("#A82918", "#B82918"))
bb <- ggplot_build(apaGgplot(bars, noChanges))
check(all(vapply(wcagLum(unique(bb$data[[2]]$colour)), contrastRatio, 1, 1) >= 3), TRUE, "colour and fill of one variable, pale steps: the line takes darker ones")
# rain clouds: points coloured, boxes and clouds filled by the same groups; each group one colour on every layer,
# and the boxes' black lines still readable on the fills (D7)
rc <- ggplot(data.frame(g = rep(c("0", "1"), each = 5), y = 1:10, xj = rep(1:2, each = 5)), aes(y = y)) +
  geom_point(aes(x = xj, colour = g)) + geom_boxplot(aes(x = xj + 2, group = g, fill = g), width = 0.2) +
  scale_fill_manual(values = c("#1B9E77", "#D95F02")) + scale_colour_manual(values = c("#1B9E77", "#D95F02"))
rq <- ggplot_build(apaGgplot(rc, noChanges))
check(rq$data[[1]]$fill[c(1, 6)], unique(rq$data[[2]]$fill), "rain cloud: a group's points and box share one colour")
check(c(unique(rq$data[[1]]$shape), unique(rq$data[[1]]$colour)), c("21", "#333333"), "rain cloud: pale points get a dark outline (3:1 on the white page)")
check(min(wcagLum(unique(rq$data[[2]]$fill))) >= 0.1 && minPair(wcagLum(unique(rq$data[[2]]$fill))) >= 3, TRUE, "rain cloud: 3:1 apart, boxes readable (D7)")
sep <- ggplot(data.frame(x = rep(1:2, 2), y = 1:4, g = rep(c("a", "b"), each = 2), h = rep(c("c", "d"), 2)), aes(x, y, colour = g, fill = h)) + geom_area(position = "identity") + geom_line() +
  scale_fill_manual(values = c("#E41A1C", "#D7301F")) + scale_colour_manual(values = c("#E41A1C", "#D7301F"))
sq <- ggplot_build(apaGgplot(sep, noChanges))
check(identical(get_guide_data(sq, "fill")$fill, get_guide_data(sq, "colour")$colour), FALSE, "colour and fill of different variables: steps of their own")
# Bain's pies: labels of thin slices share one label instead of overlapping
pie <- ggplot(data.frame(x = "", y = c(.97, .02, .01), h = c("H1", "H2", "H3")), aes(x, y, fill = h)) + geom_col(width = 1) +
  coord_polar(theta = "y") + scale_y_continuous(breaks = c(.485, .98, .995), labels = c("H1", "H2", "H3"))
pl <- pieLabels(pie, apaFamily)$scales$get_scales("y")
check(pl$labels, c("H1", "H2, H3"), "thin slices share a label")
# a pie drawn with its outline over a narrower copy of its slices (Bain): the copy gets no outline, no ring in the pie
pie2 <- ggplot(data.frame(x = "", y = c(.97, .02, .01), h = c("H1", "H2", "H3")), aes(x, y, fill = h)) + geom_bar(stat = "identity", width = 1e10, colour = "black") +
  geom_col() + coord_polar(theta = "y") + scale_fill_manual(values = c("#FFFFE0", "#377EB8", "#4DAF4A"))
p2 <- outlineFills(pie2, ggplot_build(pie2), c("#FFFFE0", "#377EB8", "#4DAF4A"), noChanges)
check(is.null(p2$layers[[2]]$aes_params$colour), TRUE, "a pie's narrower copy gets no outline ring")
# a figure's panels share colours: one hypothesis, one colour in every pie; the three every panel shows reach 3:1
pieOf <- function(h) ggplot(data.frame(x = "", y = rep(1, length(h)), h = h), aes(x, y, fill = h)) + geom_col(width = 1, colour = "black") +
  coord_polar(theta = "y") + scale_fill_manual(values = setNames(c("#E41A1C", "#377EB8", "#4DAF4A", "#984EA3")[seq_along(h)], h))
pp <- apaPlot(jaspGraphs::ggMatrixPlot(list(pieOf(c("H1", "H2", "H3")), pieOf(c("H1", "H2", "H3", "Hu"))), layout = matrix(1:2, 1)))
f1 <- ggplot_build(pp$subplots[[1]])$data[[1]]$fill; f2 <- ggplot_build(pp$subplots[[2]])$data[[1]]$fill
check(f1, f2[1:3], "panels: one colour per hypothesis in every panel")
check(minPair(wcagLum(f1)) >= 3, TRUE, "panels: the groups every panel shows reach 3:1")
check(length(unique(f2)), 4L, "panels: the extra group gets a colour of its own")
check(length(apaShared), 0L, "panels: the shared colours are cleared after the figure")
# a matrix cell's text fits the cell (8 pt at least) and is not cut at the panel's edge
cell <- ggplot(data.frame(x = 0.5, y = 0.5, l = "95% CI [−.253, .139]"), aes(x, y, label = l)) + geom_text(size = 9 / (2.845 * apaScaleK))
fq <- fitCellText(cell, 0.9, apaFamily)
check(fq$layers[[1]]$aes_params$size * 2.845 * apaScaleK < 9 && fq$layers[[1]]$aes_params$size * 2.845 * apaScaleK >= 8 - 1e-9, TRUE, "cell text smaller, 8 pt at least")
check(fq$coordinates$clip, "off", "cell text not cut at the panel's edge")
# text at ggplot2 4's default size (from_theme(fontsize), not a number): 8 pt or more once printed, as the
# meta-analysis funnel plot's study labels
labelled <- ggplot(data.frame(x = 1:2, y = 1:2, l = c("Aronson (1948)", "Hart & Sutherland (1977)")), aes(x, y, label = l)) + geom_point() + geom_text()
lq <- apaGgplot(labelled, list(add = function(x) NULL))
check(isTRUE(min(ggplot_build(lq)$data[[2]]$size) * 2.845 * apaScaleK >= 8 - 1e-9), TRUE, "default-sized text raised to 8 pt")
# a legend titled by its guide (ANOVA's descriptives plots) is tidied like other legend titles, and the facts see it
guided <- ggplot(data.frame(x = 1:2, y = 1:2, g = c("OJ", "VC")), aes(x, y, shape = g)) + geom_point() + scale_shape_manual(values = c(21, 19), guide = guide_legend(title = "supp"))
check(plotFacts(guided)$plots[[1]]$shape, "supp", "facts: a guide's legend title")
gq <- apaGgplot(guided, list(add = function(x) NULL))
check(gq$scales$get_scales("shape")$guide$params$title, "Supp", "a guide's legend title in title case")
check(guided$scales$get_scales("shape")$guide$params$title, "supp", "the plot passed in keeps its own guide")
check(inherits(tryCatch(ggplotGrob(gq), error = function(e) e), "gtable"), TRUE, "a plot with a retitled guide draws")
check(plotFacts(labelled + geom_text(data = data.frame(x = 1, y = 1, f = factor("Comstock et al (1974)")), aes(x, y, label = f), inherit.aes = FALSE))$plots[[1]]$text,
  c("\"Aronson (1948)\"", "\"Hart & Sutherland (1977)\"", "\"Comstock et al (1974)\""), "facts: labels from a factor are their text, not R code")
check(ggplot_build(apaText(ggplot(data.frame(x = 1, y = 1, l = "95% CI: [1.2, 3.4]"), aes(x, y, label = l)) + geom_text()))$data[[1]]$label,
  "95% CI [1.2, 3.4]", "an interval without the colon (6.43)")
# panel letters on a figure of several plots; none on a plot with a header or a pie beside it
pa <- ggplot(data.frame(x = 1:2, y = 1:2), aes(x, y)) + geom_point()
mp <- jaspGraphs::ggMatrixPlot(list(pa, pa), layout = matrix(1:2, 1))
lp <- apaPlot(mp)
check(attr(lp, "apaPanelLetters"), c("A", "B"), "two panels: A and B")
check(vapply(lp$subplots, function(s) s$labels$tag, ""), c("A", "B"), "each panel's tag")
check(plotFacts(lp)$panelLetters, c("A", "B"), "the facts record the letters")
hd <- ggplot(data.frame(x = 0, y = 0, l = "BF = 3"), aes(x, y, label = l)) + geom_text()
check(is.null(attr(apaPlot(jaspGraphs::ggMatrixPlot(list(hd, pa), layout = matrix(1:2, 1))), "apaPanelLetters")), TRUE, "a header and one plot: no letters")
# #90: a scatter plot by group with densities above and to the right: the legend goes below, not in the clipped corner
set.seed(1)
sp <- jaspGraphs::JASPScatterPlot(rnorm(40), rnorm(40), group = factor(rep(c("Not significant", "Significant"), 20)), xName = "Original Effect", yName = "Replication Effect", legendTitle = "Rep Sig")
check(isTRUE(sp$plotArgs$showLegend), TRUE, "#90: JASP puts the legend in the corner")
spq <- apaPlot(sp)
check(list(isTRUE(spq$plotArgs$showLegend), ggplot2:::plot_theme(spq$subplots$mainPlot)$legend.position), list(FALSE, "bottom"), "#90: the legend below the plot")
sg <- jaspGraphs:::reDrawAlignedPlot(spq$subplots, spq$plotArgs, grob = TRUE, decodeplotFun = NULL)
check(list(inherits(sg, "gtable"), "legendMargPlot" %in% sg$layout$name), list(TRUE, FALSE), "#90: drawn without the corner legend")
# facts as JSON: named subplots (jaspGraphsPlot's mainPlot) and lists of one must stay arrays
facts <- list(panels = 1L, plots = list(mainPlot = list(geoms = "GeomPoint", x = "a", text = "r = .5")))
check(as.character(jsonlite::toJSON(factsArrays(facts), auto_unbox = TRUE, null = "null")),
  '{"panels":1,"plots":[{"geoms":["GeomPoint"],"x":"a","text":["r = .5"]}]}', "facts: named plots and single geoms become arrays")
check(as.character(jsonlite::toJSON(factsArrays(list(panels = 0L, plots = setNames(list(), character()))), auto_unbox = TRUE)),
  '{"panels":0,"plots":[]}', "facts: no plots is an empty array")
check(factsArrays(NULL), NULL, "facts: none")
# ML's decision tree: each leaf label drawn twice (a plain label and ggparty's node label); both in one font, so
# the copies sit on top of each other
GeomNodeLabel <- ggproto("GeomNodeLabel", GeomLabel)
tree <- ggplot(data.frame(x = 1, y = 1, info = "setosa\nn = 30")) + geom_label(aes(x, y, label = info)) +
  layer(geom = GeomNodeLabel, stat = "identity", position = "identity", mapping = aes(x, y, label = info), params = list(alpha = 0.3))
tq <- apaGgplot(tree, noChanges)
check(tq$layers[[1]]$aes_params$family, tq$layers[[2]]$aes_params$family, "decision tree: both copies of a leaf label in one font")
edge <- ggplot(data.frame(x = 1:2, y = 1:2, lab = I(list('NA >= NA*" -0.741"', 'NA <  NA*" 0.591"')))) + geom_text(aes(x, y, label = unlist(lab)), parse = TRUE)
edge2 <- ggplot(data.frame(x = 1:2, y = 1:2)) + geom_text(aes(x, y, label = as.list(c('NA >= NA*" -0.741"', 'NA <  NA*" 0.591"'))), parse = TRUE)
check(grepl("−", ggplot_build(apaText(edge2))$data[[1]]$label[[1]]), TRUE, "decision tree edges (a list of labels): true minus")
# crowded ticks staggered in the order the axis shows them (JASP gives the breaks in another order than the levels)
apaPanelIn <- 2.83
ent <- data.frame(x = factor(c("Mannequin", "Human", "Shapeshifter", "Alien"), levels = c("Mannequin", "Human", "Shapeshifter", "Alien")), y = 1:4)
eq <- apaGgplot(ggplot(ent, aes(x, y)) + geom_point() + scale_x_discrete(breaks = c("Alien", "Human", "Mannequin", "Shapeshifter")) +
  theme(axis.text = element_text(size = 10 / apaScaleK)), noChanges)
ev <- ggplot_build(eq)$layout$panel_params[[1]]$x
check(as.numeric(ev$break_positions()), sort(as.numeric(ev$break_positions())), "stagger: breaks in the order the axis shows them, so the dodge alternates left to right")
check(eq$scales$get_scales("x")$guide$params$n.dodge, 2, "stagger: two rows")
many <- data.frame(x = factor(c("Mannequinesque", "Humanoidal", "Shapeshifterish", "Alienated", "Werewolfish", "Vampiresque")), y = 1:6)
mq <- apaGgplot(ggplot(many, aes(x, y)) + geom_point() + theme(axis.text = element_text(size = 10 / apaScaleK)), noChanges)
check(calc_element("axis.text.x", ggplot2:::plot_theme(mq))$angle, 45, "labels that still collide on two rows: angled")
check(as.numeric(calc_element("axis.title.x", ggplot2:::plot_theme(eq))$margin)[1] > as.numeric(calc_element("axis.title.x", ggplot2:::plot_theme(ggplot(ent, aes(x, y)) + geom_point()))$margin)[1],
  TRUE, "stagger: the axis title moves clear of the lower row")
# crowded x labels and a legend of the same groups: the x labels' wrap survives the legend's turn in the loop
crowd <- ggplot(ent, aes(x, y, colour = x)) + geom_point() + theme(axis.text = element_text(size = 10 / apaScaleK))
check(inherits(tryCatch(ggplotGrob(apaGgplot(crowd, noChanges)), error = function(e) e), "gtable"), TRUE, "crowded ticks plus a legend: still draws")
apaPanelIn <- Inf
# a correlation heat map with its legend hidden: numbers in the tiles are correlations
hm2 <- ggplot(data.frame(a = c("u", "v", "u", "v"), b = c("u", "u", "v", "v"), r = c(1, -0.059, -0.059, 1)), aes(a, b, fill = r, label = r)) +
  geom_tile() + geom_text() + theme(legend.position = "none")
check(ggplot_build(apaText(apaScales(hm2)))$data[[2]]$label[2], "−.059", "heat map with a hidden legend: no leading zero")
grid2 <- ggplot(data.frame(a = c("u", "v"), b = c("p", "q"), r = c(0.5, 2.5)), aes(a, b, fill = r, label = r)) + geom_tile() + geom_text()
check(ggplot_build(apaText(apaScales(grid2)))$data[[2]]$label[1], "0.5", "tiles over different variables: zeros stay")
# room on the right for the last tick label, centred on the panel's edge
wide <- ggplot(data.frame(x = c(0, 10000), y = 1:2), aes(x, y)) + geom_point() + scale_x_continuous(breaks = c(0, 5000, 10000), expand = c(0, 0)) +
  theme(axis.text = element_text(size = 10 / apaScaleK))
check(rightRoom(wide, ggplot_build(wide)) > 6, TRUE, "a wide last tick label at the edge gets more room than 6 pt")
check(rightRoom(wide + scale_x_continuous(breaks = c(0, 5000), limits = c(0, 10000), expand = c(0, 0)), ggplot_build(wide + scale_x_continuous(breaks = c(0, 5000), limits = c(0, 10000), expand = c(0, 0)))), 6,
  "a last tick well inside the panel: 6 pt")
# plotmath with single quotes: the interval's colon goes, the label still parses
pm <- "'mean'==' 0.500; '~'95% CI':' [0.050, 0.950] '"
pq <- ggplot_build(apaText(ggplot(data.frame(x = 1, y = 1, l = pm), aes(x, y, label = l)) + geom_text(parse = TRUE)))$data[[1]]$label
check(grepl("CI'\\s*:", pq) || grepl("CI:", pq), FALSE, "plotmath interval: no colon")
check(is.expression(parse(text = pq)), TRUE, "plotmath interval: still parses")
check(quotedMinus("'a'~'-1'"), "'a'~'−1'", "plotmath in single quotes: true minus")
# #93: labels beside points that run into each other give a to-do; the plot is left as JASP drew it
oldFig <- apaFigureIn; apaFigureIn <- c(5, 4)
near <- ggplot(data.frame(x = c(1, 1.05, 3), y = c(1, 1.02, 3), s = c("Frimodt-Moller et al (1973)", "Coetzee & Berjak (1968)", "Aronson (1948)")), aes(x, y, label = s)) +
  geom_point() + geom_text(hjust = 0, nudge_x = 0.05) + xlim(0, 4) + ylim(0, 4)
nq <- pointLabelsTodo(near)
check(grepl("labels in the plot run into each other (\u201cFrimodt-Moller et al (1973)\u201d and \u201cCoetzee & Berjak (1968)\u201d)", attr(nq, "apaTodos"), fixed = TRUE), TRUE, "#93: touching point labels: a to-do naming them")
check(identical(nq$layers, near$layers) && identical(nq$data, near$data), TRUE, "#93: the layers and the data stay as JASP drew them")
far <- ggplot(data.frame(x = c(1, 3), y = c(1, 3), s = c("Aronson (1948)", "Hart (1977)")), aes(x, y, label = s)) + geom_point() + geom_text(hjust = 0) + xlim(0, 4) + ylim(0, 4)
check(is.null(attr(pointLabelsTodo(far), "apaTodos")), TRUE, "#93: labels apart: no to-do")
# labels justified by words, either side of their points (the funnel plot: hjust "right" left of a point, "left" right
# of it), touch only when they reach each other
sides <- ggplot(data.frame(x = c(1.5, 2), y = c(1, 1.05), s = c("Stein & Aronson (1953)", "TPT Madras (1980)"), h = c("right", "left")),
  aes(x, y, label = s, hjust = h)) + geom_point() + geom_text(nudge_x = c(-0.05, 0.05)) + xlim(0, 4) + ylim(0, 4)
check(is.null(attr(pointLabelsTodo(sides), "apaTodos")), TRUE, "#93: labels on either side of their points: no to-do")
sides2 <- ggplot(data.frame(x = c(1.5, 2), y = c(1, 1.05), s = c("Stein & Aronson (1953)", "TPT Madras (1980)"), h = c("left", "right")),
  aes(x, y, label = s, hjust = h)) + geom_point() + geom_text() + xlim(0, 4) + ylim(0, 4)
check(is.character(attr(pointLabelsTodo(sides2), "apaTodos")), TRUE, "#93: labels written towards each other: a to-do")
cols <- ggplot(data.frame(x = c(3, 3.2), y = c(1, 1.05), s = c("Frimodt-Moller et al", "Comstock et al")), aes(x, y)) + geom_point() +
  geom_text(aes(x = 0, label = s), hjust = 0) + geom_text(aes(x = 0.3, label = "1973"), hjust = 0) + xlim(0, 4) + ylim(0, 4)
check(is.null(attr(pointLabelsTodo(cols), "apaTodos")), TRUE, "#93: text columns away from the points: no to-do (forest plot)")
nf <- plotFacts(apaPlot(near))
check(any(grepl("labels in the plot run into each other", nf$todos)), TRUE, "#93: the to-do reaches the figure's facts")
apaFigureIn <- oldFig
# #92: one-sided hypotheses in Bayesian plots: a true minus in plotmath subscripts, subscripts in the pie's labels
check(hypothesisMinus(c("BF[0]['-'] == 7", "Evidence~'for'~H[\"-\"]", "BF['+'][0] == 1", "a - b")),
  c("BF[0]['\u2212'] == 7", "Evidence~'for'~H[\"\u2212\"]", "BF['+'][0] == 1", "a - b"), "#92: plotmath subscript minus")
check(hypothesisPlotmath(c("data | H0", "data | H-", "H+", "data | H1", "Hello", NA)),
  c('"data | "*H[0]', '"data | "*H[\'\u2212\']', "H['+']", '"data | "*H[1]', '"Hello"', NA), "#92: pie labels as plotmath subscripts")
check(is.null(hypothesisPlotmath(c("Hello", "H2"))), TRUE, "#92: other labels stay plain")
bfPlot <- ggplot(data.frame(x = 1, y = 1)) + annotate("text", x = 1, y = 1, label = "BF[0]['-'] == 7", parse = TRUE) + annotate("text", x = 1, y = 2, label = "data | H-")
bq <- apaText(bfPlot)
check(c(bq$layers[[1]]$aes_params$label, bq$layers[[2]]$aes_params$label), c("BF[0]['\u2212'] == 7", '"data | "*H[\'\u2212\']'), "#92: in the plot's text layers")
check(isTRUE(bq$layers[[2]]$geom_params$parse) && is.expression(parse(text = bq$layers[[2]]$aes_params$label)), TRUE, "#92: the pie label is parsed")
pie <- ggplot(data.frame(x = 1:2, y = 1:2, lab = c("data | H0", "data | H-")), aes(x, y, label = lab)) + geom_text()
pq <- apaText(pie)
check(list(pq$layers[[1]]$data$.apaLabel, isTRUE(pq$layers[[1]]$geom_params$parse)), list(c('"data | "*H[0]', '"data | "*H[\'\u2212\']'), TRUE), "#92: mapped pie labels")
check(inherits(tryCatch(ggplotGrob(pq), error = function(e) e), "gtable"), TRUE, "#92: the pie labels draw")
check(plotFacts(pq)$plots[[1]]$text, c('"data | H0"', '"data | H-"'), "#92: the facts keep the pie labels as JASP wrote them (the note looks for \"data | H\")")
check(plotFacts(bq)$plots[[1]]$text[2], '"data | H-"', "#92: also a label set on the layer")
check(plainHypotheses(c('"data | "*H[0]', "H['\u2212']", "H['+']", "Hello")), c("data | H0", "H-", "H+", "Hello"), "#92: plotmath hypotheses back to JASP's text")
seqp <- ggplot(data.frame(n = 1:3, bf = 1:3), aes(n, bf)) + geom_line() + ylab(expression(BF[0]["-"]))
sq <- apaGgplot(seqp, noChanges)
check(identical(sq$labels$y, expression(BF[0]["\u2212"])) || identical(sq$labels$y, quote(BF[0]["\u2212"])), TRUE, "#92: the sequential plot's y axis title gets a true minus")
check(plotFacts(sq)$plots[[1]]$y, 'BF[0]["-"]', "#92: the facts keep the axis title's hyphen")
check(is.expression(parse(text = bq$layers[[1]]$aes_params$label)), TRUE, "#92: still parses")
check(any(grepl("BF[0]['-']", plotFacts(bq)$plots[[1]]$text, fixed = TRUE)), TRUE, "#92: the facts keep the form the note reads")
# panel letters on a faceted plot; JASP's "a) " before the headings goes
fw <- ggplot(data.frame(x = 1:4, y = 1:4, f = rep(c("a) Prior", "b) Posterior"), each = 2)), aes(x, y)) + geom_point() + facet_wrap(~f, ncol = 1)
fp <- apaPlot(fw)
check(attr(fp, "apaPanelLetters"), c("A", "B"), "facets: letters A and B")
check(plotFacts(fp)$panelLetters, c("A", "B"), "facets: the facts record the letters")
fgb <- ggplotGrob(fp)
fstrips <- unlist(lapply(fgb$grobs[grepl("strip", fgb$layout$name)], function(g) { tx <- NULL; walk <- function(x) { if (inherits(x, "text")) tx <<- c(tx, x$label); for (ch in c(x$children, x$grobs)) walk(ch) }; walk(g); tx }))
check(sort(fstrips), c("Posterior", "Prior"), "facets: JASP's a) and b) give way to the letters")
check(is.null(attr(apaPlot(fw + coord_cartesian(xlim = c(1, 3))), "apaPanelLetters")), TRUE, "zoomed facets: no letters (they would need the clipping off)")
# groupMarks: one shape scale; a filled-shape layer beside plain points keeps its own shape
mix <- ggplot(data.frame(x = rep(1:2, 5), y = 1:10, g = rep(letters[1:5], each = 2)), aes(x, y, colour = g)) + geom_point(shape = 21, fill = "white") + geom_point(size = 1)
mb <- ggplot_build(apaGgplot(mix, noChanges))
check(c(unique(mb$data[[1]]$shape), length(unique(mb$data[[2]]$shape))), c(21, 5), "mixed point layers: filled shapes kept, plain points get shapes")
# an interval is a correlation's only beside an r in the same layer, or in a text cell
mixed <- ggplot(data.frame(x = 1:2, y = 1:2), aes(x, y)) + geom_point() + annotate("text", x = 1, y = 2, label = "r = 0.5") + annotate("text", x = 2, y = 1, label = "95% CI: [0.25, 0.40]")
check(ggplot_build(apaText(mixed))$data[[3]]$label, "95% CI [0.25, 0.40]", "an interval in another layer of a data plot keeps its zeros")
# the fallback font only for the parts that need it
cjk <- apaGgplot(ggplot(data.frame(x = c("选中", "未选中"), y = 1:2), aes(x, y)) + geom_point() + labs(x = "Selected"), noChanges)
cth <- ggplot2:::plot_theme(cjk)
check(c(calc_element("axis.text.x", cth)$family != apaFamily, calc_element("axis.title.x", cth)$family), c(TRUE, apaFamily), "CJK ticks: fallback font there only")
# numbers written at their own height beside a probability axis (Distributions' CDF: "0.08" at .08)
cdf <- ggplot(data.frame(x = c(-3, 3), y = c(0, 1)), aes(x, y)) + geom_line() + labs(y = "Probability") +
  geom_text(data = data.frame(x = c(-3, 1), y = c(0.08, 0.9), label = c("0.08", "0.5")), aes(x, y, label = label))
cq <- ggplot_build(apaText(apaScales(cdf)))$data[[2]]$label
check(cq, c(".08", "0.5"), "a number at its own height on a probability axis loses its zero; other numbers keep theirs")
check(isBoundedPlot(ggplot(data.frame(x = 1, y = 1), aes(x, y)) + labs(x = "Population misstatement")), TRUE, "Audit's misstatement is bounded")
check(isBoundedPlot(ggplot(data.frame(x = 1, y = 1), aes(x, y)) + labs(x = expression(paste("Kendall's", ~tau)))), TRUE, "Kendall's tau is bounded")
check(isBoundedPlot(ggplot(data.frame(x = 1, y = 1), aes(x, y)) + labs(x = expression(tau))), FALSE, "tau alone (heterogeneity) is not")
# a second axis titled by a bounded quantity, its values within [0, 1]
sec2 <- ggplot(data.frame(x = 1:2, y = c(0, .6)), aes(x, y)) + geom_point() + labs(y = "Density") +
  scale_y_continuous(sec.axis = sec_axis(~ . / 1.2, name = "Probability", breaks = c(0, .25, .5)))
check(ggplot_build(apaScales(sec2))$layout$panel_params[[1]]$y.sec$get_labels(), c(".00", ".25", ".50"), "a probability second axis loses its zeros, zero written like the others")
# colour and fill shared, with lines (QC's operator plot: lines coloured, points filled): the lines take darker steps
# of the same hues, 3:1 against white; points keep the fill colours
log <- local({ v <- character(); list(add = function(x) v <<- c(v, x), get = function() v) })
ops <- ggplot(data.frame(x = rep(1:3, 3), y = c(1:3, 2:4, 3:5), g = rep(c("A", "B", "C"), each = 3)), aes(x, y)) +
  geom_line(aes(group = g, colour = g)) + geom_point(aes(fill = g), shape = 21, size = 3) +
  scale_colour_manual(values = c("#F8766D", "#00BA38", "#619CFF")) + scale_fill_manual(values = c("#F8766D", "#00BA38", "#619CFF"))
ob <- ggplot_build(apaGgplot(ops, log))
check(all(vapply(wcagLum(unique(ob$data[[1]]$colour)), contrastRatio, 1, 1) >= 3), TRUE, "shared colours: lines 3:1 against white")
lineHue <- function(c) { l <- grDevices::convertColor(t(grDevices::col2rgb(c)) / 255, from = "sRGB", to = "Luv"); atan2(l[3], l[2]) }
check(abs(lineHue(ob$data[[1]]$colour[4]) - lineHue(ob$data[[2]]$fill[4])) < 0.6, TRUE, "shared colours: a group's line keeps its points' hue")
check(sum(grepl("spaced from dark to light", log$get())), 1L, "shared colours: one change-log line, not two")
check(any(grepl(":1|3:1|facets", log$get())), FALSE, "change lines in plain words: no contrast ratios or facets")
pale <- ggplot(data.frame(x = c("a", "b", "c"), y = 1:3), aes(x, y, fill = x)) + geom_col() + scale_fill_manual(values = c("#F8766D", "#00BA38", "#619CFF"))
pb <- ggplot_build(apaGgplot(pale, noChanges))
check(unique(pb$data[[1]]$colour), "#333333", "fills too pale for the page get a dark outline")
# narrow facet panels: the letter goes into the heading; the headings are recorded for the note
apaPanelIn <- 2.2
nar <- ggplot(data.frame(x = 1:6, y = 1:6, f = rep(c("strength", "betweenness", "closeness"), 2)), aes(x, y)) + geom_point() + facet_wrap(~f, nrow = 1) +
  theme(strip.text = element_text(size = 10 / apaScaleK))
np <- apaPlot(nar)
ng <- ggplotGrob(np)
nstrips <- unlist(lapply(ng$grobs[grepl("strip", ng$layout$name)], function(g) { tx <- NULL; walk <- function(x) { if (inherits(x, "text")) tx <<- c(tx, x$label); for (ch in c(x$children, x$grobs)) walk(ch) }; walk(g); tx }))
check(sort(gsub("-\n", "", sub("^\n", "", nstrips))), c("Betweenness", "Closeness", "Strength"), "narrow panels: headings left on a line below the letters' line")
check(any(grepl("-\n", nstrips)), FALSE, "#56: very narrow panels: no word split with a hyphen Coralline made up")
check(abs(calc_element("strip.text.x", ggplot2:::plot_theme(np))$size * apaScaleK - 8) < 1e-9, TRUE, "#56: very narrow panels: headings shrink to 8 pt, not below")
check(any(grepl("Betweenness", plotFacts(np)$todos)), TRUE, "#56: a heading too wide even at 8 pt is a to-do in the facts")
check(calc_element("strip.clip", ggplot2:::plot_theme(np)), "off", "very narrow panels: a heading's hyphen is never cut off")
# a word fits at a smaller size: shrunk, not split
apaPanelIn <- 2.6
sp <- ggplotGrob(apaPlot(nar))
sps <- unlist(lapply(sp$grobs[grepl("strip", sp$layout$name)], function(g) { tx <- NULL; walk <- function(x) { if (inherits(x, "text")) tx <<- c(tx, x$label); for (ch in c(x$children, x$grobs)) walk(ch) }; walk(g); tx }))
check(any(grepl("-\n", sps)), FALSE, "a word that fits once the heading shrinks is not split")
apaPanelIn <- 2.2
nl <- Filter(function(l) ".apaLetter" %in% names(l$data), np$layers)
check(length(nl) == 1 && identical(nl[[1]]$aes_params$fontface, "bold") && identical(nl[[1]]$aes_params$hjust, 0), TRUE, "narrow panels: the letters bold at the left, as on wider panels")
check(identical(calc_element("strip.text.x", ggplot2:::plot_theme(np))$hjust, 0), TRUE, "narrow panels: headings left-aligned under the letters")
check(plotFacts(np)$panelHeadings, c("Betweenness", "Closeness", "Strength"), "facets: the headings for the note")
apaPanelIn <- Inf
check(plotFacts(fp)$panelHeadings, c("Prior", "Posterior"), "facets: headings without JASP's a) and b)")
check(any(grepl("Text", plotFacts(fp)$plots[[1]]$geoms)), FALSE, "facets: the letters are not the plot's own text")
check(as.character(jsonlite::toJSON(factsArrays(list(panels = 2L, plots = list(), panelLetters = c("A", "B"), panelHeadings = c("Prior", NA))), auto_unbox = TRUE, na = "null")),
  '{"panels":2,"plots":[],"panelLetters":["A","B"],"panelHeadings":["Prior",null]}', "facts: headings an array, null where unknown")
titled <- pa + ggtitle("Prior")
hp <- apaPlot(jaspGraphs::ggMatrixPlot(list(titled, pa), layout = matrix(1:2, 1)))
check(attr(hp, "apaPanelHeadings"), c("Prior", NA), "panels: each lettered plot's own title, NA without one")
zl <- local({ v <- character(); list(add = function(x) v <<- c(v, x), get = function() v) })
invisible(facetLetters(fw + coord_flip(), zl))
check(any(grepl("panel letters not added", zl$get())), TRUE, "facets on flipped axes: no letters, said in the change log")
# a default axis is the one ggplot would add where the plot was made (jaspGraphs' own scale_x_continuous)
envPlot <- local({ scale_x_continuous <- function(...) ggplot2::scale_x_continuous(breaks = c(0, 5, 10), limits = c(0, 10)); ggplot(data.frame(x = c(1, 9), y = 1:2), aes(x, y)) + geom_point() })
check(as.numeric(ggplot_build(apaScales(envPlot))$layout$panel_params[[1]]$x$get_breaks()), c(0, 5, 10), "default axis: the plot's own scale function, its ticks kept")
# characters Liberation Sans lacks: the fallback names the font installed for them (stand-ins for a CJK font)
fakeFallback <- function(str, family) data.frame(path = "/fonts/NotoSansCJK.ttc", index = 0)
fakeFonts <- function() data.frame(path = c("/fonts/NotoSansCJK.ttc", "/fonts/LiberationSans.ttf"), family = c("Noto Sans CJK SC", "Liberation Sans"))
check(plotGlyphs(ggplot(data.frame(x = c("选中", "未选中"), y = 1:2), aes(x, y)) + geom_point(), fakeFallback, fakeFonts)$family,
  "Noto Sans CJK SC", "CJK labels: the installed CJK font is picked")
# a covariance matrix (diagonal not 1) keeps its zeros; a heat map titled r loses them
cov <- ggplot(data.frame(a = c("u", "v", "u", "v"), b = c("u", "u", "v", "v"), v = c(0.8, -0.059, -0.059, 0.6)), aes(a, b, fill = v, label = v)) +
  geom_tile() + geom_text() + theme(legend.position = "none")
check(ggplot_build(apaText(apaScales(cov)))$data[[2]]$label[2], "−0.059", "covariance heat map: zeros stay")
check(ggplot_build(apaText(apaScales(cov + labs(fill = "r"))))$data[[2]]$label[2], "−.059", "heat map with a fill titled r: no leading zero")
# one bounded axis, one set of decimals: zero reads like the other ticks
check(sameDecimals(c("0", "0.05", "0.1", "−0.05")), c("0.00", "0.05", "0.10", "−0.05"), "same decimals on one axis")
check(labelsOf(apaScales(ggplot(data.frame(x = 1:2, y = c(-.05, .15)), aes(x, y)) + geom_point() + labs(y = "Cronbach's alpha") +
  scale_y_continuous(breaks = c(-.05, 0, .05, .1, .15), labels = function(b) format(b, drop0trailing = TRUE, trim = TRUE))), "y"),
  c("−.05", ".00", ".05", ".10", ".15"), "Cronbach's alpha axis: bounded, decimals alike")
check(isBoundedPlot(ggplot(data.frame(x = 1, y = 1), aes(x, y)) + labs(x = expression(theta))), FALSE, "theta alone (an IRT ability) is not bounded")
check(isBoundedPlot(ggplot(data.frame(x = 1, y = 1), aes(x, y)) + labs(x = "Cumulative hazard")), FALSE, "a cumulative hazard is not bounded")
# facets side by side with free x axes: the gap holds the end labels of both neighbours
apaPanelIn <- 4
fx <- ggplot(data.frame(x = c(-1.5, 1.5, -1.5, 1.5), y = 1:4, f = rep(c("a", "b"), each = 2)), aes(x, y)) + geom_point() +
  facet_wrap(~f, scales = "free_x") + scale_x_continuous(breaks = c(-1.5, 0, 1.5), expand = c(0, 0)) + theme(axis.text = element_text(size = 10 / apaScaleK))
check(facetGap(fx, ggplot_build(fx)) > 5.5, TRUE, "neighbouring facets: a wider gap for their end tick labels")
apaPanelIn <- Inf
# round 4
# bars with JASP's white outline count as unoutlined: pale fills get a dark one
wb <- ggplot(data.frame(x = c("a", "b", "c"), y = 1:3), aes(x, y, fill = x)) + geom_col(colour = "white") + scale_fill_manual(values = c("#F8766D", "#00BA38", "#619CFF"))
check(unique(ggplot_build(apaGgplot(wb, noChanges))$data[[1]]$colour), "#333333", "white outlines count as none: pale fills get a dark outline")
# headings for the note as drawn: lower-case values in title case; two facet variables give no heading (NA)
low <- ggplot(data.frame(x = 1:4, y = 1:4, f = rep(c("trend", "seasonal"), each = 2)), aes(x, y)) + geom_point() + facet_wrap(~f)
check(plotFacts(apaPlot(low))$panelHeadings, c("Seasonal", "Trend"), "headings for the note as the strips show them (title case)")
two <- ggplot(data.frame(x = 1:4, y = 1:4, f = c("mu", "mu", "tau", "tau"), g = c("1", "2", "1", "2")), aes(x, y)) + geom_point() + facet_wrap(f ~ g)
check(plotFacts(apaPlot(two))$panelHeadings, rep(NA_character_, 4), "two facet variables: no heading (the note's to-do)")
# 3 lines: all 3:1 against white, as far apart as they can be
l3 <- ggplot(data.frame(x = rep(1:3, 3), y = c(1:3, 2:4, 3:5), g = rep(c("1", "2", "3"), each = 3)), aes(x, y, colour = g)) + geom_line() +
  scale_colour_manual(values = c("#F8766D", "#00BA38", "#619CFF"))
lc <- unique(ggplot_build(apaGgplot(l3, noChanges))$data[[1]]$colour)
check(all(vapply(wcagLum(lc), contrastRatio, 1, 1) >= 3), TRUE, "3 lines: each 3:1 against white")
check(min(combn(wcagLum(lc), 2, function(v) contrastRatio(v[1], v[2]))) > 2.4, TRUE, "3 lines: about 2.6:1 apart")
check(any(grepl("linetype", names(ggplot_build(apaGgplot(l3, noChanges))$data[[1]]))) && length(unique(ggplot_build(apaGgplot(l3, noChanges))$data[[1]]$linetype)) > 1, FALSE, "3 lines: no line styles")
# a fixed light line colour (QC's green centre line) darkened, its hue kept
gl <- ggplot(data.frame(x = 1:3, y = 1:3), aes(x, y)) + geom_step(colour = "#00FF00")
gc <- unique(ggplot_build(apaGgplot(gl, noChanges))$data[[1]]$colour)
check(contrastRatio(wcagLum(gc), 1) >= 3 && abs(lineHue(gc) - lineHue("#00FF00")) < 0.3, TRUE, "light fixed line colour darkened to 3:1, same hue")
# facet tick thinning keeps at least 3 ticks
apaPanelIn <- 2
ft <- ggplot(data.frame(x = c(0, 30, 0, 30), y = 1:4, f = rep(c("a", "b"), each = 2)), aes(x, y)) + geom_point() + facet_wrap(~f) +
  scale_x_continuous(breaks = c(0, 10, 20, 30)) + theme(axis.text = element_text(size = 14 / apaScaleK))
fb <- ggplot_build(thinFacetTicks(ft, ggplot_build(ft), apaFamily, noChanges))
check(sum(!is.na(fb$layout$panel_params[[1]]$x$get_breaks())), 4L, "facet ticks: 4 stay 4 (thinning would leave 2)")
apaPanelIn <- Inf
# bounded titles: reliability coefficients and ACF in, Log(Power) out; an axis running past 1 is not bounded
bt <- function(t, x = c(0, 1)) isBoundedPlot(ggplot(data.frame(x = x, y = 1:2), aes(x, y)) + geom_point() + labs(x = t))
check(c(bt("Guttman's λ2"), bt("McDonald's ω"), bt("Split-half reliability"), bt("ACF"), bt("Log(Power)"), bt("Probability", c(0, 5))),
  c(TRUE, TRUE, TRUE, TRUE, FALSE, FALSE), "bounded: lambda 2, omega, split-half, ACF; not Log(Power) nor an axis past 1")
# a square matrix of values within [-1, 1] with neither a title nor a diagonal of ones is not a correlation map
sq <- ggplot(data.frame(a = c("u", "v", "u", "v"), b = c("u", "u", "v", "v"), r = c(0.2, -0.3, 0.4, 0.5)), aes(a, b, fill = r)) + geom_tile() + labs(fill = "Weight")
check(corrHeatmap(sq), FALSE, "square matrix without a correlation sign: no correlation map")
check(corrHeatmap(ggplot(data.frame(a = c("u", "u", "v"), b = c("v", "w", "w"), cor = c(0.2, -0.3, 0.4)), aes(a, b, fill = cor)) + geom_tile()), FALSE,
  "not square: no correlation map")
tri <- ggplot(data.frame(a = c("u", "u", "v", "v", "w", "w"), b = c("v", "w", "w", "u", "u", "v"), cor = c(0.2, -0.3, 0.4, 0.2, -0.3, 0.4)), aes(a, b, fill = cor)) + geom_tile()
check(corrHeatmap(tri), TRUE, "no diagonal, but the fill shows a column named cor: a correlation map")
# the facets' log line only when there are panels to letter
ol <- local({ v <- character(); list(add = function(x) v <<- c(v, x), get = function() v) })
invisible(facetLetters(ggplot(data.frame(x = 1, y = 1, f = "a"), aes(x, y)) + geom_point() + facet_wrap(~f) + coord_flip(), ol))
check(length(ol$get()), 0L, "one facet on flipped axes: nothing to letter, nothing logged")
# a legend JASP draws by hand (line samples and names) in title case
hl <- ggplot(data.frame(x = 0, xend = 1, y = 1:3, yend = 1:3, l = c("user", "wide", "ultrawide")), aes(x = x, y = y, xend = xend, yend = yend, label = l)) +
  geom_segment() + geom_text(aes(x = xend), hjust = 0)
check(handLegend(hl, noChanges)$data$l, c("User", "Wide", "Ultrawide"), "hand-drawn legend names in title case")
# no installed font for some characters: a to-do in the change log
cj <- local({ v <- character(); list(add = function(x) v <<- c(v, x), get = function() v) })
cjk <- ggplot(data.frame(x = c("选中", "未选中"), y = 1:2), aes(x, y)) + geom_point()
if (!isTRUE(plotGlyphs(cjk)$found)) {
  cjDrawn <- apaGgplot(cjk, cj)
  check(any(grepl("^to-do: no installed font", cj$get())), TRUE, "CJK without a font: a to-do")
  check(any(grepl("^no installed font draws", plotFacts(cjDrawn)$todos)), TRUE, "CJK without a font: one of the figure's to-dos, with a chip")
}
check(plotGlyphs(cjk, function(str, family) data.frame(path = "/x/LiberationSans.ttf", index = 0), function() data.frame(path = "/x/LiberationSans.ttf", family = "Liberation Sans"))$found,
  FALSE, "fallback to Liberation Sans: no font found")
# a short panel in a JASP layout: y ticks cut to 3 (or the two ends)
sh <- ggplot(data.frame(x = 1:2, y = c(-9, 0)), aes(x, y)) + geom_point() + scale_y_continuous(breaks = c(-9, -6, -3, 0)) + theme(axis.text = element_text(size = 9 / apaScaleK))
check(length(na.omit(ggplot_build(fewerYTicks(sh, 0.9, noChanges))$layout$panel_params[[1]]$y$get_breaks())) < 4, TRUE, "short panel: fewer y ticks")
check(length(na.omit(ggplot_build(fewerYTicks(sh, 4, noChanges))$layout$panel_params[[1]]$y$get_breaks())), 4L, "tall panel: y ticks kept")
# group lines told apart by line style as well: a light one still darkens
qs <- ggplot(data.frame(x = rep(1:3, 2), y = c(1:3, 2:4), g = rep(c("UCL", "LCL"), each = 3)), aes(x, y, colour = g, linetype = g)) + geom_step() +
  scale_colour_manual(values = c("#F8766D", "#00BFC4"))
check(all(vapply(wcagLum(unique(ggplot_build(apaGgplot(qs, noChanges))$data[[1]]$colour)), contrastRatio, 1, 1) >= 3), TRUE, "group lines with line styles: 3:1 against white")
check(c(bt("Accuracy", c(0.5, 1)), bt("Mean Decrease in Accuracy", c(-0.05, 0.2))), c(TRUE, FALSE), "accuracy bounded; a decrease in accuracy is not (it can pass 1)")
# one constant colour mapped (aes(colour = "red")): a light line darkens
cr <- ggplot(data.frame(x = 1:3, y = 1:3), aes(x, y)) + geom_step(aes(colour = "red"))
check(contrastRatio(wcagLum(unique(ggplot_build(apaGgplot(cr, noChanges))$data[[1]]$colour)), 1) >= 3, TRUE, "constant mapped line colour: 3:1 against white")
# round 5
# lightness steps keep the hue: blue stays blue at low lightness (no clipping into red-brown)
hueDeg <- function(c) { l <- grDevices::convertColor(t(grDevices::col2rgb(c)) / 255, from = "sRGB", to = "Luv"); atan2(l[3], l[2]) * 180 / pi }
hueOff <- function(a, b) { d <- abs(hueDeg(a) - hueDeg(b)) %% 360; min(d, 360 - d) }
for (c0 in c("#619CFF", "#00BA38", "#F8766D", "#0000FF", "#00FF00")) for (tg in c(0.02, 0.06, 0.15, 0.3)) {
  x <- withLum(c0, tg)
  if (!is.na(x)) check(hueOff(x, c0) < 5 && abs(wcagLum(x) - tg) < 0.01, TRUE, sprintf("withLum keeps the hue of %s at %.2f", c0, tg))
}
dl <- unique(ggplot_build(apaGgplot(ggplot(data.frame(x = c("a", "b", "c"), y = 1:3), aes(x, y, fill = x)) + geom_col(), noChanges))$data[[1]]$fill)
check(all(mapply(function(a, b) hueOff(a, b) < 5, dl, c("#F8766D", "#00BA38", "#619CFF"))), TRUE, "ggplot's 3 default colours stepped: hues kept")
# a legend drawn as a panel of its own: the plot and its keys keep JASP's colours and shapes alike
keyP <- ggplot(data.frame(x = 1, y = 1:4, g = factor(1:4)), aes(x, y, fill = g)) + geom_point(shape = 21) + geom_text(aes(label = g), hjust = 0) + theme_void()
mainP <- ggplot(data.frame(x = 1:4, y = 1:4, g = factor(1:4)), aes(x, y, fill = g)) + geom_point(shape = 21) +
  scale_fill_manual(values = c("white", "grey", "black", "red"))
keyP <- keyP + scale_fill_manual(values = c("white", "grey", "black", "red"))
kp <- apaPlot(jaspGraphs::ggMatrixPlot(list(keyP, mainP), layout = matrix(1:2, 2)))
check(c(unique(ggplot_build(kp$subplots[[1]])$data[[1]]$fill), unique(ggplot_build(kp$subplots[[2]])$data[[1]]$shape)),
  c("white", "grey", "black", "red", "21"), "hand-drawn legend panel: keys and points keep JASP's colours and shapes")
# colours that carry meaning stay (risk of bias)
rob <- ggplot(data.frame(x = c("D1", "D1", "D1", "D1"), w = 1, j = c("Low", "Some concerns", "Serious", "Critical")), aes(x, w, fill = j)) +
  geom_col(colour = "black") + scale_fill_manual(values = c(Low = "#02C100", "Some concerns" = "#E2DF07", Serious = "#BF0000", Critical = "#820000"))
check(sort(unique(ggplot_build(apaGgplot(rob, noChanges))$data[[1]]$fill)), sort(c("#02C100", "#E2DF07", "#BF0000", "#820000")), "risk-of-bias colours stay")
o4 <- ggplot(data.frame(x = letters[1:4], y = 1:4), aes(x, y, fill = x)) + geom_col(colour = "black")
check(unique(ggplot_build(apaGgplot(o4, noChanges))$data[[1]]$fill), unique(ggplot_build(o4)$data[[1]]$fill), "4 outlined fills: not stepped")
# long headings on narrow panels: wrapped at spaces, broken after their own hyphen, never "--"
apaPanelIn <- 2.4
lh <- ggplot(data.frame(x = 1:4, y = 1:4, f = rep(c("Posterior Distribution of the Between-Study Standard Deviation", "Prior Mean"), each = 2)), aes(x, y)) +
  geom_point() + facet_wrap(~f, nrow = 1) + theme(strip.text = element_text(size = 10 / apaScaleK))
lg <- ggplotGrob(apaPlot(lh))
ls <- unlist(lapply(lg$grobs[grepl("strip", lg$layout$name)], function(g) { tx <- NULL; walk <- function(x) { if (inherits(x, "text")) tx <<- c(tx, x$label); for (ch in c(x$children, x$grobs)) walk(ch) }; walk(g); tx }))
check(any(grepl("-\n-|--", ls)) || !any(grepl("\n", ls)), FALSE, "long heading: wrapped, no doubled hyphen")
check(gsub("\n", " ", gsub("-\n", "-", ls[1])), "Posterior Distribution of the Between-Study Standard Deviation", "long heading: broken at spaces or after its own hyphen, words whole")
check(any(grepl(" \n|\n ", ls)), FALSE, "long heading: no stray spaces at the breaks")
apaPanelIn <- Inf
# leading zeros: rates, relative frequencies and an ROC axis padded to 1.1 can't exceed 1; a probability drawn in a
# shaded area under a density loses its zero, the density values beside the axis keep theirs
roc <- ggplot(data.frame(x = c(0, .5, 1), y = c(0, .8, 1)), aes(x, y)) + geom_line() + labs(x = "False Positive Rate", y = "True Positive Rate") +
  scale_y_continuous(limits = c(0, 1.1), breaks = seq(0, 1, .2))
rb <- ggplot_build(apaPlot(roc))
check(c(rb$layout$panel_params[[1]]$y$get_labels()[2], rb$layout$panel_params[[1]]$x$get_labels()[2]), c(".2", ".25"), "ROC axes: rates without leading zeros, y padded to 1.1")
rf <- ggplot(data.frame(x = 1:9, y = seq(.05, .3, length.out = 9)), aes(x, y)) + geom_col() + labs(y = "Relative frequency")
check(ggplot_build(apaPlot(rf))$layout$panel_params[[1]]$y$get_labels()[2], ".1", "relative frequency: no leading zero")
dx <- seq(0, 3, .05)
pdfp <- ggplot(data.frame(x = dx, y = dnorm(dx, 1.5, .7)), aes(x, y)) + geom_line() +
  geom_area(data = data.frame(x = dx[dx >= 1 & dx <= 2], y = dnorm(dx[dx >= 1 & dx <= 2], 1.5, .7)), aes(x, y), fill = "grey") +
  geom_text(data = data.frame(x = 1.5, y = .1, label = "0.52"), aes(x, y, label = label)) +
  geom_text(data = data.frame(x = c(0, 0), y = c(.31, .13), label = c("0.31", "0.13")), aes(x, y, label = label)) + labs(y = "Density")
pq <- apaPlot(pdfp)
check(c(pq$layers[[3]]$data$label, pq$layers[[4]]$data$label), c(".52", "0.31", "0.13"), "a probability in a shaded area loses its zero; density values keep theirs")
band <- ggplot(data.frame(x = dx, y = .5 + .1 * sin(dx)), aes(x, y)) + geom_ribbon(aes(ymin = y - .2, ymax = y + .2), fill = "grey80") + geom_line() +
  geom_text(data = data.frame(x = 1.5, y = .5, label = "0.52"), aes(x, y, label = label)) + labs(y = "Score")
check(apaPlot(band)$layers[[3]]$data$label, "0.52", "a number inside a confidence band keeps its zero")
pdfParsed <- pdfp; pdfParsed$layers[[3]] <- geom_text(data = data.frame(x = 1.5, y = .1, label = "0.52"), aes(x, y, label = label), parse = TRUE)
check(ggplot_build(apaPlot(pdfParsed))$data[[3]]$label, "\".52\"", "a parsed probability label keeps its form (.52, not the number 0.52)")
# a P-P plot's axes (Theoretical, Sample, ticks from 0 to 1) lose their zeros; a Q-Q plot's keep theirs
pp <- ggplot(data.frame(x = seq(0, 1, .1), y = seq(0, 1, .1)), aes(x, y)) + geom_point() + labs(x = "Theoretical", y = "Sample") +
  scale_x_continuous(breaks = seq(0, 1, .25)) + scale_y_continuous(breaks = seq(0, 1, .25))
qq <- ggplot(data.frame(x = seq(-1.5, 1.5, .5), y = seq(-1.5, 1.5, .5)), aes(x, y)) + geom_point() + labs(x = "Theoretical", y = "Sample") +
  scale_x_continuous(breaks = seq(-1, 1, .5))
check(c(ggplot_build(apaPlot(pp))$layout$panel_params[[1]]$x$get_labels()[2], ggplot_build(apaPlot(qq))$layout$panel_params[[1]]$x$get_labels()[2]),
  c(".25", "\u22120.5"), "P-P axes without leading zeros; Q-Q axes keep them")
# no stepped fill near white: the lightest group at 0.85 luminance at most (ML's cluster means)
check(max(c(stepTargets(3, FALSE, TRUE), stepTargets(4, FALSE, TRUE), stepTargets(3, FALSE, FALSE), stepTargets(5, FALSE, FALSE))) <= 0.85 + 1e-9, TRUE, "stepped fills stay below 0.85 luminance")
check(min(stepTargets(5, FALSE, TRUE)) >= min(0.16 * (0.97 / 0.16)^(seq(0, 1, length.out = 5)) - 0.05) - 1e-9, TRUE, "4 or more fills: the darkest stays light enough for black marks on it")
check(min(c(stepTargets(2, FALSE, TRUE), stepTargets(3, FALSE, TRUE))) >= 0.1, TRUE, "2 or 3 fills with error bars or boxes on them: the darkest stays light enough for black marks on it")
# a continuous axis with no breaks doesn't stop the redraw
nb <- ggplot(data.frame(x = 1:3, y = c(.1, .5, .9)), aes(x, y)) + geom_point() + scale_y_continuous(breaks = NULL) + labs(y = "Proportion")
check(inherits(tryCatch(apaPlot(nb), error = function(e) e), "ggplot"), TRUE, "an axis without breaks: redrawn")
# a bottom legend wider than the picture goes into two rows
apaFigureIn <- c(4, 3)
wl <- ggplot(data.frame(x = c("a", "b", "c", "d"), y = 1:4, g = c("Low Risk of Bias", "Moderate Risk of Bias", "Serious Risk of Bias", "Critical Risk of Bias")), aes(x, y, fill = g)) +
  geom_col() + scale_fill_manual(values = c("#02C100", "#E2DF07", "#BF0000", "#820000")) + theme(legend.position = "bottom")
wq <- apaPlot(wl)
check(any(grepl("legend in two rows", attr(wq, "apaChanges"))), TRUE, "a legend wider than the picture: two rows")
apaFigureIn <- c(NA_real_, NA_real_)
# a failing step leaves the plot as it was and says so
sl <- local({ v <- character(); list(add = function(x) v <<- c(v, x), get = function() v) })
check(identical(safeStep(pa, "a step", sl, function(p) stop("boom")), pa) && grepl("a step left as JASP drew it \\(boom\\)", sl$get()), TRUE, "a failing step: input kept, change-log line")
# a step that changes a layer in place, logs a line and then fails leaves no trace but its own line
hl <- local({ v <- "earlier line"; list(add = function(x) v <<- c(v, x), get = function() v, set = function(x) v <<- x) })
hp <- ggplot(data.frame(x = 1:3, y = 1:3, g = c("a", "b", "c")), aes(x, y, colour = g)) + geom_point(size = 2)
hb <- ggplot_build(hp)
half <- safeStep(hp, "a half step", hl, function(p) {
  l <- hb$plot$layers[[1]]; l$aes_params$size <- 9; l$mapping$fill <- quote(g); hl$add("points outlined"); stop("late failure")
})
check(list(half$layers[[1]]$aes_params$size, is.null(half$layers[[1]]$mapping$fill), hl$get()),
  list(2, TRUE, c("earlier line", "a half step left as JASP drew it (late failure)")), "a failed step: layer edits and its log lines undone")
# letters on facets with date and discrete x axes draw
dt <- ggplot(data.frame(x = as.Date("2020-01-01") + 0:3, y = 1:4, f = rep(c("a", "b"), 2)), aes(x, y)) + geom_line() + facet_wrap(~f)
ds <- ggplot(data.frame(x = c("u", "v", "u", "v"), y = 1:4, f = rep(c("a", "b"), each = 2)), aes(x, y)) + geom_col() + facet_wrap(~f)
check(c(inherits(tryCatch(ggplotGrob(apaPlot(dt)), error = function(e) e), "gtable"), inherits(tryCatch(ggplotGrob(apaPlot(ds)), error = function(e) e), "gtable")),
  c(TRUE, TRUE), "facet letters on date and discrete axes draw")
# the caller's plot stays as it was
cp <- ggplot(data.frame(x = c("a", "b"), y = 1:2), aes(x, y, fill = x)) + geom_col(colour = "white") + scale_fill_manual(values = c("#FFF5B0", "#1A1A80"))
before <- ggplot_build(cp)$data[[1]][, c("fill", "colour")]
invisible(apaPlot(cp))
check(ggplot_build(cp)$data[[1]][, c("fill", "colour")], before, "the caller's plot unchanged")
# the caller's facet labeller stays as it was (a second redraw of the same plot is drawn the same)
apaPanelIn <- 2.2
fc <- ggplot(data.frame(x = 1:4, y = 1:4, f = rep(c("strength", "betweenness"), 2)), aes(x, y)) + geom_point() + facet_wrap(~f, nrow = 1)
labBefore <- fc$facet$params$labeller
invisible(apaPlot(fc))
check(identical(fc$facet$params$labeller, labBefore), TRUE, "the caller's facet labeller unchanged")
# the caller's legend title stays as it was when the redraw title-cases it
lt <- ggplot(data.frame(x = c("a", "b"), y = 1:2), aes(x, y, fill = x)) + geom_col() + scale_fill_manual("group size", values = c("#1A1A80", "#E0E0FF"))
invisible(apaPlot(lt))
check(lt$scales$get_scales("fill")$name, "group size", "the caller's scale title unchanged")
# a failing step on a figure of several plots leaves its attributes (panel letters) as they were
fg <- jaspGraphs::ggMatrixPlot(list(ggplot(data.frame(x = 1:2, y = 1:2), aes(x, y)) + geom_point(), ggplot(data.frame(x = 1:2, y = 1:2), aes(x, y)) + geom_point()), layout = matrix(1:2, 1))
gl <- local({ v <- character(); list(add = function(x) v <<- c(v, x), get = function() v, set = function(x) v <<- x) })
invisible(safeStep(fg, "letters", gl, function(p) { attr(p, "apaPanelLetters") <- c("A", "B"); stop("late") }))
check(is.null(attr(fg, "apaPanelLetters")), TRUE, "a failed step on a figure: its attributes undone")
apaPanelIn <- Inf
# a matrix cell's text plot gets a coord of its own that draws past the panel, and the coord still finds its parent
# (a child built from `q$coordinates` found itself and looped: "node stack overflow" on every big correlation matrix)
cell <- ggplot(data.frame(x = 0, y = 0, l = "r = 0.512"), aes(x, y, label = l)) + geom_text(size = 4)
fitted <- fitCellText(cell, 1.5, apaFamily)
check(fitted$coordinates$clip, "off", "a cell's text may run past the panel")
check(identical(fitted$coordinates, cell$coordinates), FALSE, "the cell's coord is its own")
check(tryCatch({ fitted$coordinates$is_free(); ggplotGrob(fitted); "drawn" }, error = function(e) conditionMessage(e)), "drawn", "a fitted cell draws")
# apaPlot leaves no device open: a stray pdf device became the current one when jaspBase closed its own png, and the
# picture then failed on it ("invalid font type", Network centrality plots)
while (grDevices::dev.cur() > 1) grDevices::dev.off()
fw <- ggplot(data.frame(x = c(-1.5, 1.5, -1.5, 1.5), y = 1:4, f = rep(c("a", "b"), each = 2)), aes(x, y)) + geom_point() + facet_wrap(~f, nrow = 1)
invisible(apaPlot(fw))
check(grDevices::dev.cur(), c("null device" = 1L), "apaPlot leaves no device open")
# with a device already open, apaPlot leaves the devices and the current one as they were
ragg::agg_png(tempfile(fileext = ".png")); grDevices::pdf(NULL); ragg::agg_png(tempfile(fileext = ".png")); grDevices::dev.set(3)
# #42: fills that tell no groups apart are left alone (all one colour; or groups the x axis names, no legend)
oneFill <- ggplot(data.frame(g = rep(c("a", "b", "c", "d"), each = 3), y = 1:12), aes(g, y, fill = g)) + geom_boxplot() +
  scale_fill_manual(values = rep("#BEBEBE", 4)) + theme(legend.position = "none")
check(unique(ggplot_build(apaGgplot(oneFill, noChanges))$data[[1]]$fill), "#BEBEBE", "#42: one fill for every group stays")
xFill <- ggplot(data.frame(g = rep(c("a", "b", "c", "d"), each = 3), y = 1:12), aes(g, y, fill = g)) + geom_boxplot() +
  scale_fill_manual(values = c("#BEBEBE", "#C0C0C0", "#C8C8C8", "#D0D0D0")) + theme(legend.position = "none")
check(unique(ggplot_build(apaGgplot(xFill, noChanges))$data[[1]]$fill), c("#BEBEBE", "#C0C0C0", "#C8C8C8", "#D0D0D0"), "#42: fills of the x axis's groups, no legend: kept")
# (the BCG forest plot: layers map colour, and x, to different variables; aesVariable gives NA for both, and that
# is no sign the colour repeats x)
mixed2 <- ggplot(data.frame(a = c(1, 2), b = c(3, 4), g = c("u", "v"), h = c("u", "v"), y = 1:2)) +
  geom_point(aes(a, y, colour = g)) + geom_point(aes(b, y, colour = h)) + theme(legend.position = "none")
mc <- unique(ggplot_build(apaGgplot(mixed2, noChanges))$data[[1]]$colour)
check(minPair(wcagLum(mc)) >= 3 - 1e-6, TRUE, "#42: colours that do tell groups apart, layers mapping different variables: stepped")
# #47: floorFonts (engine.R) raises text whose size comes from cex, also cex inherited from a parent
for (e in parse("engine.R")) if (is.call(e) && identical(e[[1]], as.name("<-")) && identical(e[[2]], as.name("floorFonts"))) eval(e)
tg <- grid::gTree(children = grid::gList(grid::textGrob("11", gp = grid::gpar(cex = 0.8)), grid::textGrob("At risk")), gp = grid::gpar(fontsize = 8))
fl <- floorFonts(tg, 8)
eff <- function(parent, child) (child$gp$fontsize %||% parent$gp$fontsize) * (child$gp$cex %||% 1) * (parent$gp$cex %||% 1)
check(c(eff(fl, fl$children[[1]]), eff(fl, fl$children[[2]])), c(8, 8), "#47: 8 pt times cex 0.8 is raised to 8 pt")
tg2 <- grid::gTree(children = grid::gList(grid::textGrob("11")), gp = grid::gpar(fontsize = 8, cex = 0.8))
fl2 <- floorFonts(tg2, 8)
check(isTRUE(eff(fl2, fl2$children[[1]]) >= 8 - 1e-9), TRUE, "#47: cex on the parent")
# #87: a risk table's row labels move left, clear of the first count; a plot without text in its panel stays
for (e in parse("engine.R")) if (is.call(e) && identical(e[[1]], as.name("<-")) && identical(e[[2]], as.name("roomForRowLabels"))) eval(e)
risk <- ggplotGrob(ggplot(data.frame(x = c(0, 50), y = c("At Risk", "Events"), n = c("11", "0")), aes(x, y, label = n)) + geom_text())
rl <- roomForRowLabels(risk, 3)
ax <- rl$grobs[[which(rl$layout$name == "axis-l")]]
check(identical(ax$name, "apaRowLabels") && isTRUE(abs(grid::convertX(ax$vp$x, "pt", valueOnly = TRUE) - grid::convertX(grid::unit(0.5, "npc") - grid::unit(3, "pt"), "pt", valueOnly = TRUE)) < 1e-6), TRUE, "#87: row labels moved 3 pt left")
check(identical(rl$widths, risk$widths), TRUE, "#87: the columns keep their widths, so the panel stays lined up")
km <- ggplotGrob(ggplot(data.frame(x = 1:3, y = 3:1), aes(x, y)) + geom_step())
check(identical(roomForRowLabels(km, 3)$grobs[[which(km$layout$name == "axis-l")]]$name, km$grobs[[which(km$layout$name == "axis-l")]]$name), TRUE, "#87: a plot with no text in its panel keeps its axis")
# #93: labels of a diagram that overlap give the figure a to-do; labels apart give none
for (e in parse("engine.R")) if (is.call(e) && identical(e[[1]], as.name("<-")) && identical(e[[2]], as.name("textBoxes"))) eval(e)
ov <- data.frame(label = c("1.00", "2.00", "x1"), x0 = c(0, 0.05, 2), x1 = c(0.3, 0.35, 2.2), y0 = c(0, 0.02, 2), y1 = c(0.1, 0.12, 2.1))
check(grepl("\u201c1.00\u201d and \u201c2.00\u201d", labelOverlapTodo(ov)), TRUE, "#93: overlapping diagram labels: a to-do naming them")
check(is.null(labelOverlapTodo(ov[c(1, 3), ])), TRUE, "#93: labels apart: no to-do")
check(is.null(labelOverlapTodo(data.frame(label = c("a", "b"), x0 = 0, x1 = 1, y0 = c(0, 0.13), y1 = c(0.1, 0.23)))), TRUE, "#93: labels with room between them: no to-do")
check(is.character(labelOverlapTodo(data.frame(label = c("0.98", "0.26"), x0 = 0, x1 = 0.1, y0 = c(0.12, 0), y1 = c(0.22, 0.1)))), TRUE, "#93: labels closer than a quarter of their height: a to-do")
grDevices::pdf(NULL); plot.new(); plot.window(c(0, 1), c(0, 1))
tb <- textBoxes(c(0.2, 0.8), c(0.5, 0.5), labels = c("ab", ""), cex = 1)
check(list(nrow(tb), isTRUE(abs((tb$x0 + tb$x1) / 2 - 0.2) < 1e-9)), list(1L, TRUE), "#93: text boxes centred, empty labels left out")
grDevices::dev.off()
# #48: qgraph labels at the floor or more (plotQgraph, engine.R)
for (e in parse("engine.R")) if (is.call(e) && identical(e[[1]], as.name("<-")) && identical(e[[2]], as.name("plotQgraph"))) eval(e)
if (requireNamespace("qgraph", quietly = TRUE)) {
  m <- matrix(c(0, .5, .3, .5, 0, .2, .3, .2, 0), 3, dimnames = list(c("Neuroticism", "b", "c"), c("Neuroticism", "b", "c")))
  q <- qgraph::qgraph(m, DoNotPlot = TRUE, edge.labels = TRUE)
  sizes <- numeric()
  trace("text.default", tracer = quote(sizes <<- c(sizes, (if (is.null(cex)) 1 else cex) * par("ps") * par("cex"))), where = asNamespace("graphics"), print = FALSE)
  grDevices::pdf(NULL, width = 3, height = 3); plotQgraph(q, 12); grDevices::dev.off()
  untrace("text.default", where = asNamespace("graphics"))
  check(length(sizes) > 0 && min(sizes) >= 12 - 1e-6, TRUE, "#48: qgraph node and edge labels at 12 pt or more")
  # #93: edges that cross in the middle put their labels on top of each other: the drawing leaves a to-do
  x4 <- matrix(0, 4, 4); x4[1, 3] <- .4; x4[2, 4] <- .7
  q4 <- qgraph::qgraph(x4, layout = rbind(c(0, 0), c(1, 0), c(1, 1), c(0, 1)), DoNotPlot = TRUE, edge.labels = TRUE, directed = TRUE)
  assign("apaDrawTodos", character(), envir = globalenv())
  grDevices::pdf(NULL, width = 3, height = 3); plotQgraph(q4, 8); grDevices::dev.off()
  check(length(grep("run into each other", get("apaDrawTodos", envir = globalenv()))), 1L, "#93: crossing edge labels: a to-do")
  assign("apaDrawTodos", character(), envir = globalenv())
  grDevices::pdf(NULL, width = 3, height = 3); plotQgraph(q, 8); grDevices::dev.off()
  check(length(get("apaDrawTodos", envir = globalenv())), 0L, "#93: a diagram whose labels are apart: no to-do")
}
# #61: scientific notation in text layers as a power of ten
check(sciNotation(c("BF01 = 1.61e-45", "6.22e+44", "x1e5", "abc", NA)), c("BF01 = 1.61 \u00d7 10\u207b\u2074\u2075", "6.22 \u00d7 10\u2074\u2074", "x1e5", "abc", NA), "#61: text")
check(plotmathSci(c("BF[0][1] == 1.61e-45", "BF[1][0] == 6.22e+44", "x == 1e0")), c("BF[0][1] == 1.61 %*% 10^{-45}", "BF[1][0] == 6.22 %*% 10^{44}", "x == 1"), "#61: plotmath")
bfPlot <- ggplot(data.frame(x = 1, y = 1, lab = "BF[0][1] == 1.61e-45"), aes(x, y, label = lab)) + geom_text(parse = TRUE)
check(ggplot_build(apaText(bfPlot))$data[[1]]$label, "BF[0][1] == 1.61 %*% 10^{-45}", "#61: a parsed text layer")
# #50: correlations and their intervals in the image with two decimals; p keeps three
check(corrDecimals(c('italic(r) ~ "=" ~ ".397"', "95% CI [−.585, −.271]", "p = .023", "ρ = .130"), TRUE),
  c('italic(r) ~ "=" ~ ".40"', "95% CI [−.59, −.27]", "p = .023", "ρ = .13"), "#50: r, rho and the interval")
check(corrDecimals(c("r = .397, p < .001", 'italic(r) == ".397" * "," ~ italic(p) < ".001"', "r = .397, 95% CI [.112, .154], p = .023"), FALSE),
  c("r = .40, p < .001", 'italic(r) == ".40" * "," ~ italic(p) < ".001"', "r = .40, 95% CI [.11, .15], p = .023"), "#50: a p beside r keeps its three decimals")
check(corrDecimals("95% CI [.112, .154]", FALSE), "95% CI [.112, .154]", "#50: an interval of something else keeps its decimals")
rPlot <- ggplot(data.frame(x = 1, y = 1:2, lab = c("r = 0.397", "95% CI: [0.220, 0.548]")), aes(x, y, label = lab)) + geom_text()
check(ggplot_build(apaText(rPlot))$data[[1]]$label, c("r = .40", "95% CI [.22, .55]"), "#50: a correlation's text layer")
# #54: a distribution in the margin (no axis text or titles) is part of its panel: no letters
ts <- ggplot(data.frame(t = 1:20, v = (1:20)^2), aes(t, v)) + geom_line() + labs(x = "t", y = "Visits")
mh <- ggplot(data.frame(v = (1:20)^2), aes(v)) + geom_histogram(bins = 5) + coord_flip() + theme_void()
check(is.null(attr(apaPlot(jaspGraphs::ggMatrixPlot(list(ts, mh), layout = matrix(1:2, 1))), "apaPanelLetters")), TRUE, "#54: a margin histogram gets no letter")
# #53: commas in tick labels of 1,000 or more, not on year axes; crowded x labels thinned
check(thousands(c("0", "500", "1000", "2500", "−12000")), c("0", "500", "1,000", "2,500", "−12,000"), "#53: commas")
check(thousands(c("1990", "2000", "2010")), c("1990", "2000", "2010"), "#53: years keep theirs")
check(thousandsExcepted("Frequency (Hz)") && thousandsExcepted("Year") && !thousandsExcepted("Adverts"), TRUE, "#53: excepted titles")
check(vapply(c("Income per Year", "Days Since the Date of Birth", "Sales (Units per Year)", "Temperature (\u00b0C)", "Pitch (Hz)", "Calendar Year", "Date", "Page"), thousandsExcepted, FALSE, USE.NAMES = FALSE),
  c(FALSE, FALSE, FALSE, TRUE, TRUE, TRUE, TRUE, TRUE), "#53: only titles naming years, dates and APA's other exceptions")
check(vapply(c("Pages Read", "Years of Education", "Year of Birth", "Page Number", "Temperature (\u00b0F)", "Pages"), thousandsExcepted, FALSE, USE.NAMES = FALSE),
  c(FALSE, FALSE, TRUE, TRUE, TRUE, FALSE), "#53: page and year counts get commas, page numbers and years don't")
check(thousands(c("1500", "2000"), untitled = FALSE), c("1,500", "2,000"), "#53: on a titled axis, 1,500 to 2,100 are amounts too")
ty <- ggplot(data.frame(x = c(0, 2000), y = 1:2), aes(x, y)) + geom_point() + scale_x_continuous(breaks = c(1500, 2000)) + labs(x = "Income per Year")
check(labelsOf(apaScales(ty), "x"), c("1,500", "2,000"), "#53: Income per Year gets commas")
big <- ggplot(data.frame(x = c(0, 2500), y = 1:2), aes(x, y)) + geom_point() + scale_x_continuous(breaks = seq(0, 2500, 500)) + labs(x = "Adverts")
check(labelsOf(apaScales(big), "x"), c("0", "500", "1,000", "1,500", "2,000", "2,500"), "#53: axis labels get commas")
apaPanelIn <- 1.6
check(length(crowdedXTicks(apaScales(big), 1.6)$scales$get_scales("x")$breaks) < 6, TRUE, "#53: crowded on a narrow panel: thinned")
check(length(crowdedXTicks(apaScales(big), 6)$scales$get_scales("x")$breaks), 6L, "#53: a wide panel keeps its ticks")
# measured as drawn, commas included: what is left doesn't touch; a single panel never runs past its data, and the
# thinning is in the change log
log <- character(); cx <- crowdedXTicks(apaScales(big), 1.6, list(add = function(x) log <<- c(log, x)))
csx <- cx$scales$get_scales("x")
check(xLabelsTouch(cx, csx, csx$breaks, xAxisGeometry(cx, 1.6)), FALSE, "#53: thinned labels, commas and all, don't touch")
check(max(csx$breaks) <= 2500 && (is.null(csx$limits) || max(csx$limits) <= 2500), TRUE, "#53: a single panel's axis doesn't run past the data")
check(any(grepl("thinned so their labels don't touch", log)), TRUE, "#53: the thinning is in the change log")
spaced <- ggplot(data.frame(x = c(2, 5), y = 1:2), aes(x, y)) + geom_point() + scale_x_continuous(breaks = seq(2, 5, .5))
check(length(crowdedXTicks(apaScales(spaced), 1.85)$scales$get_scales("x")$breaks), 7L, "#53: labels well apart (Big Five, 7 on 1.85 in) are kept")
mx <- thinBreaks(apaScales(big), "x", panelIn = 1.3)
msx <- mx$scales$get_scales("x")
check(xLabelsTouch(mx, msx, msx$breaks, list(width = 1.3 - 0.8, range = NULL)), FALSE, "#53: a matrix cell's labels with commas don't touch (\"1,5003,000\")")
# G Factor's partial correlation plot: "−20 −10 ... 50" at 10 pt on a 2.2 in panel are about 0.4 em apart: kept
gf <- ggplot(data.frame(x = c(-23.5, 53.5), y = c(-4, 6)), aes(x, y)) + geom_point() +
  scale_x_continuous(breaks = seq(-20, 50, 10), expand = c(0, 0)) + scale_y_continuous(breaks = seq(-4, 6, 2)) +
  labs(x = "Residuals Pitch", y = "Residuals Light") + theme(axis.text = element_text(size = 10 / apaScaleK))
check(length(crowdedXTicks(apaScales(gf), 2.83)$scales$get_scales("x")$breaks), 8L, "#53: G Factor's 8 labels, 0.4 em apart, are kept")
# thinned on a single panel: both end ticks stay, so the axis line ends on a label
log <- character(); ends <- crowdedXTicks(apaScales(big), 1.6, list(add = function(x) log <<- c(log, x)))$scales$get_scales("x")$breaks
check(c(min(ends), max(ends)), c(0, 2500), "#53: thinned, both ends kept")
named <- ggplot(data.frame(x = 1:13, y = 1:13), aes(x, y)) + geom_point() + scale_x_continuous(breaks = 1:13, labels = paste0("Predictor", 1:13))
check(length(crowdedXTicks(named, 1.6)$scales$get_scales("x")$breaks), 13L, "#53: named ticks are never thinned")
check(length(crowdedXTicks(apaScales(big) + theme(axis.text.x = element_text(angle = 30)), 1.6)$scales$get_scales("x")$breaks), 6L, "#53: angled labels are not thinned")
apaPanelIn <- Inf
# #61: a power of ten's exponent under 8 pt is a to-do (plotmath and plain text); none at a size that prints it at 8
for (pz in c(TRUE, FALSE)) {
  st <- apaText(ggplot(data.frame(x = 1, y = 1)) + annotate("text", x = 1, y = 1, label = if (pz) 'BF[0][1] == "1.61e-45"' else "BF01 = 1.61e-45", parse = pz, size = 3.5))
  check(any(grepl("exponents of the powers of ten", attr(st, "apaTodos"))), TRUE, paste("#61: small exponent: a to-do, parse =", pz))
}
check(is.null(attr(apaText(ggplot(data.frame(x = 1, y = 1)) + annotate("text", x = 1, y = 1, label = "BF01 = 1.61e-45", size = 6)), "apaTodos")), TRUE, "#61: exponent at 8 pt: no to-do")
check(is.null(attr(apaText(ggplot(data.frame(x = 1, y = 1)) + annotate("text", x = 1, y = 1, label = "BF01 = 1.61", size = 3.5)), "apaTodos")), TRUE, "#61: no power of ten: no to-do")
# #55: 5 bar fills can't all be 3:1 apart: a to-do says colour alone tells them apart
bars5 <- ggplot(data.frame(x = letters[1:5], y = 1:5, g = factor(1:5)), aes(x, y, fill = g)) + geom_col() + labs(fill = "Cluster")
check(any(grepl("the 5 Cluster groups are told apart by colour alone", plotFacts(apaPlot(bars5))$todos)), TRUE, "#55: bars of 5 groups: a to-do, the title's case kept")
check(any(grepl("3:1", plotFacts(apaPlot(bars5))$todos)), FALSE, "#55: the to-do says why in plain words, not as a contrast ratio")
check(any(grepl("the 5 groups are", plotFacts(apaPlot(bars5 + labs(fill = "group")))$todos)), TRUE, "#55: a title 'group' is not doubled")
check(any(grepl("the 5 Treatment Groups are", plotFacts(apaPlot(bars5 + labs(fill = "Treatment Group")))$todos)), TRUE, "#55: a title ending in group")
# figures.json: a figure's changes are an array, also with one change (as figures.R writes them, auto_unbox on)
check(any(grepl("entry$changes <- I(as.character(entry$changes))", readLines("figures.R"), fixed = TRUE)) && as.character(jsonlite::toJSON(list(changes = I(as.character("one"))), auto_unbox = TRUE)) == '{"changes":["one"]}', TRUE, "figures.json: changes always an array")
# #60: reference lines drawn as plain line layers in one dashed or dotted style are in the facts
refl <- ggplot(data.frame(x = 1:3, y = 1:3), aes(x, y)) + geom_line() + geom_line(aes(y = 2), linetype = "dotted") + geom_vline(xintercept = 2, linetype = 2)
check(plotFacts(refl)$plots[[1]]$dashedLines, c("GeomLine", "GeomVline"), "#60: dashed and dotted line layers")
# #49: text running past the panel's edge: the x axis runs on; tick labels without a y title get room on the left
apaFigureIn <- c(3, 3)
cutText <- ggplot(data.frame(x = c(0, 1), y = 1:2, l = c("Ferguson & Simes (1949)", "")), aes(x, y, label = l)) + geom_point() + geom_text(hjust = 1)
log <- character()
ft <- fitTextX(cutText, list(add = function(x) log <<- c(log, x)))
xr <- ggplot_build(ft)$layout$panel_params[[1]]$x.range
check(xr[1] < -0.3 && any(grepl("isn't cut", log)), TRUE, "#49: the x axis runs on for a label left of its point")
check(identical(fitTextX(ggplot(data.frame(x = 0:1, y = 0:1, l = c("a", "b")), aes(x, y, label = l)) + geom_text(), noChanges)$layers, NULL), FALSE, "#49: short labels: plot kept")
apaFigureIn <- c(NA_real_, NA_real_)
noTitle <- ggplot(data.frame(x = 1:2, y = 1:2), aes(x, y)) + geom_point() + labs(y = NULL) + theme(plot.margin = margin(0, 6, 0, 0))
check(grid::convertWidth(calc_element("plot.margin", ggplot2:::plot_theme(leftRoom(noTitle)))[4], "pt", valueOnly = TRUE) >= 6 / apaScaleK - 1e-9, TRUE, "#49: no y title: room on the left")
withTitle <- ggplot(data.frame(x = 1:2, y = 1:2), aes(x, y)) + geom_point() + labs(y = "Residuals Light") + theme(plot.margin = margin(0, 6, 0, 0))
check(grid::convertWidth(calc_element("plot.margin", ggplot2:::plot_theme(leftRoom(withTitle)))[4], "pt", valueOnly = TRUE) >= 3 / apaScaleK - 1e-9, TRUE, "B9: a y title at the edge gets 3 pt")
devBefore <- list(grDevices::dev.cur(), grDevices::dev.list())
invisible(apaPlot(fw))
check(list(grDevices::dev.cur(), grDevices::dev.list()), devBefore, "apaPlot keeps the caller's devices and current device")
while (grDevices::dev.cur() > 1) grDevices::dev.off()

# fontLiberation's Liberation Sans and the Noto Sans Coralline ships (src-tauri/fonts), last: registered fonts stay for the session
fontDir <- normalizePath(file.path("..", "fonts"))
glyphsBF <- function() plotGlyphs(ggplot(data.frame(x = 1:2, y = 1:2), aes(x, y)) + geom_point() + labs(y = "BF₀₋"))
check(apaUseFonts(fontDir), character(), "fonts the system has: none registered")
check(is.na(apaBundledFallback), TRUE, "the system's Liberation Sans: the system's fallback")
check(glyphsBF()$family != "Noto Sans" || "Noto Sans" %in% systemfonts::system_fonts()$family, TRUE, "and its fallback font for the subscript minus")
check(apaUseFonts("", installed = "Liberation Sans", as = c("Liberation Sans", "Test Noto Sans 0")), character(), "no fonts folder")
check(apaUseFonts(file.path(tempdir(), "none"), installed = "Liberation Sans", as = c("Liberation Sans", "Test Noto Sans 0")), character(), "a fonts folder that isn't there")
check(nzchar(system.file("fonts", "liberation-fonts", "LiberationSans-Regular.ttf", package = "fontLiberation")), TRUE, "JASP's R has Liberation Sans in fontLiberation")
apaFamily <- "Test Liberation Sans"   # a system with Liberation Sans can't register another under its name
check(apaUseFonts(fontDir, installed = "Arial", as = c(apaFamily, "Test Noto Sans")), c(apaFamily, "Test Noto Sans"), "a system without them: both registered")
check(dirname(systemfonts::match_fonts(apaFamily)$path), system.file("fonts", "liberation-fonts", package = "fontLiberation"), "fontLiberation's folder")
check(basename(systemfonts::match_fonts(apaFamily)$path), "LiberationSans-Regular.ttf", "Liberation Sans from fontLiberation")
check(basename(systemfonts::match_fonts(apaFamily, weight = "bold")$path), "LiberationSans-Bold.ttf", "its bold face")
check(basename(systemfonts::match_fonts(apaFamily, italic = TRUE)$path), "LiberationSans-Italic.ttf", "its italic face")
check(all(systemfonts::glyph_info(c("ħ", "ż", "χ", "−", "≤"), family = apaFamily)$index != 0), TRUE, "Maltese, Greek and maths letters")
check(apaBundledFallback, "Test Noto Sans", "the shipped fallback")
check(glyphsBF()[c("family", "missing", "found")], list(family = "Test Noto Sans", missing = c("₀", "₋"), found = TRUE), "subscripts fontLiberation lacks: the shipped Noto Sans")
check(all(systemfonts::glyph_info(c("₀", "₋", "₊", "⁻", "⁰", "B", "F", "ħ"), family = "Test Noto Sans")$index != 0), TRUE, "Noto Sans has the characters Liberation Sans lacks")
check(plotGlyphs(cjk)$family != "Test Noto Sans", TRUE, "CJK: not the shipped Noto Sans, which hasn't them")
apaFamily <- "Liberation Sans"
apaBundledFallback <- NA_character_
cat(if (failed) paste(failed, "failed\n") else "all passed\n"); quit(status = failed > 0)

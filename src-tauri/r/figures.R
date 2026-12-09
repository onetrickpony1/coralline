# Coralline figures: reruns every analysis in a .jasp file with JASP's own R and draws its plots as APA 7 figures.
#   Rscript figures.R <file.jasp> <out folder> <work folder> [modules folder [module]]
# The modules folder is JASP's Modules/module_libs (paths.R finds it when it isn't given or is empty); with a module,
# only that module's analyses are rerun (figures.R starts itself so for each module of a file). Environment:
# JASP_MODULES (Modules/binary_pkgs, engine.R) and CORALLINE_FONTS (the fonts Coralline ships, apastyle.R).
# Writes <out>/figures.json (analyses, plots with their picture, size and facts) and <out>/rerun.json (the rerun's
# results, so the caller can check them against the file's saved ones), plus one PNG per plot.
args <- commandArgs(trailingOnly = TRUE)
if (length(args) < 3) stop("usage: figures.R <file.jasp> <out folder> <work folder> [modules folder [module]]")
jaspFile <- args[1]; outDir <- args[2]; workDir <- args[3]
# Rscript passes this script's path as --file=, with each space written as "~+~"
here <- dirname(normalizePath(gsub("~+~", " ", sub("^--file=", "", grep("^--file=", commandArgs(FALSE), value = TRUE)[1]), fixed = TRUE)))
source(file.path(here, "paths.R"))
modulesRoot <- if (length(args) >= 4 && nzchar(args[4])) args[4] else jaspModuleLibs()
onlyModule <- if (length(args) >= 5) args[5] else ""
dir.create(outDir, showWarnings = FALSE, recursive = TRUE); dir.create(workDir, showWarnings = FALSE, recursive = TRUE)

# jaspTools writes its set-up into its own folder, which is read-only inside JASP: use a copy in the work folder
libs <- jaspLibPaths(modulesRoot)
rlib <- file.path(workDir, "rlib")
src <- Filter(dir.exists, file.path(libs, "jaspTools"))[1]
if (is.na(src)) stop("jaspTools not found in JASP's modules")
# copied again when JASP brings a different jaspTools (an update), so the copy never goes stale
same <- function(a, b) isTRUE(tryCatch(identical(readLines(a, warn = FALSE), readLines(b, warn = FALSE)), error = function(e) FALSE))
if (!same(file.path(src, "DESCRIPTION"), file.path(rlib, "jaspTools", "DESCRIPTION"))) {
  unlink(rlib, recursive = TRUE)
  dest <- file.path(rlib, "jaspTools"); dir.create(dest, recursive = TRUE)
  # the module library holds a link to a folder with a hash name: copy its contents under the package's own name
  file.copy(list.files(normalizePath(src), full.names = TRUE, all.files = TRUE, no.. = TRUE), dest, recursive = TRUE)
}

# Each analysis runs with its own module's folder first, as in JASP, which starts an engine per module: modules bundle
# copies of other modules in other versions (jaspAnova and jaspClassicalTests carry a newer jaspTTests and
# jaspFrequencies than those modules' own folders), and one R session can only load one version of a package. A file
# with analyses from several modules gets one R session per module (the fifth argument), merged at the end.
analysisModules <- tryCatch({
  .libPaths(c(libs, .libPaths()))
  con <- unz(jaspFile, "analyses.json"); text <- paste(readLines(con, warn = FALSE), collapse = "\n"); close(con)
  saved <- jsonlite::fromJSON(text, simplifyVector = FALSE)$analyses
  analysisVersions <- vapply(saved, function(a) { v <- a$dynamicModule$moduleVersion; if (is.character(v)) v else "" }, "")
  vapply(saved, function(a) { m <- a$dynamicModule$moduleName; if (is.character(m)) m else "" }, "")
}, error = function(e) character())
if (!exists("analysisVersions") || length(analysisVersions) != length(analysisModules)) analysisVersions <- rep("", length(analysisModules))
moduleList <- unique(analysisModules[nzchar(analysisModules)])
if (!nzchar(onlyModule) && length(moduleList) > 1) {
  windows <- .Platform$OS.type == "windows"
  rscript <- file.path(R.home("bin"), if (windows) "Rscript.exe" else "Rscript")
  childArgs <- function(m) c(file.path(here, "figures.R"), jaspFile, outDir, workDir, modulesRoot, m)
  # one session at a time: with processx when there is one, so its process id goes to sessions.pid as it starts
  # (Coralline stops it with the run), else with system2, the arguments quoted for the system's own command line
  # (the module is an argument: system2's env argument only works on Unix, Windows puts it on the command line)
  pidFile <- file.path(outDir, "sessions.pid")
  hasProcessx <- requireNamespace("processx", quietly = TRUE)
  if (hasProcessx) source(file.path(here, "sessions.R"))
  runAlone <- function(m) system2(rscript, shQuote(childArgs(m), type = if (windows) "cmd" else "sh"))
  runNow <- function(m) {
    p <- if (hasProcessx) startSessions(rscript, list(childArgs(m)), pidFile)[[1]] else NULL
    if (is.null(p) || is.character(p)) runAlone(m) else p$wait()
  }
  # side by side, so a file with two modules takes about as long as its slower module, not both added up, with
  # processx, which JASP bundles with its modules on every system (parallel's forks don't exist on Windows); the
  # very first run on this computer sets jaspTools up, which one session must finish before the others start
  rest <- moduleList
  if (!file.exists(file.path(rlib, "jaspTools", "setup_complete.txt"))) { runNow(rest[1]); rest <- rest[-1] }
  if (length(rest) > 1 && hasProcessx) {
    sessions <- startSessions(rscript, lapply(rest, childArgs), pidFile)
    for (p in sessions) if (is.character(p)) runAlone(p[length(p)]) else p$wait()   # (a session that couldn't start: alone, after)
  } else for (m in rest) runNow(m)
  analyses <- list(); figures <- list(); rerun <- vector("list", length(analysisModules))
  for (m in moduleList) {
    part <- tryCatch(jsonlite::read_json(file.path(outDir, paste0("figures-", m, ".json")), simplifyVector = FALSE), error = function(e) NULL)
    again <- tryCatch(jsonlite::read_json(file.path(outDir, paste0("rerun-", m, ".json")), simplifyVector = FALSE), error = function(e) NULL)
    for (a in part$analyses) if (is.list(a) && !is.null(a$analysis)) analyses[[a$analysis]] <- a
    figures <- c(figures, part$figures)
    for (i in seq_along(again)) if (!is.null(again[[i]])) rerun[i] <- list(again[[i]])
  }
  for (i in seq_along(analysisModules)) if (length(analyses) < i || is.null(analyses[[i]]))
    analyses[[i]] <- list(analysis = i, name = NA, status = "error", error = "the rerun of this module stopped", seconds = 0)
  figures <- figures[order(vapply(figures, function(f) as.numeric(f$analysis), 0))]
  jsonlite::write_json(list(file = basename(jaspFile), analyses = analyses, figures = figures), file.path(outDir, "figures.json"), auto_unbox = TRUE, null = "null", na = "null", pretty = TRUE)
  jsonlite::write_json(rerun, file.path(outDir, "rerun.json"), auto_unbox = TRUE, digits = NA, null = "null", na = "null")
  quit(save = "no")
}
ownModule <- if (nzchar(onlyModule)) onlyModule else if (length(moduleList) == 1) moduleList else ""
libs <- jaspLibPaths(modulesRoot, ownModule)
mine <- function(i) !nzchar(onlyModule) || i > length(analysisModules) || analysisModules[i] == onlyModule ||
  (!nzchar(analysisModules[i]) && onlyModule == moduleList[1])   # analyses without a module go with the first
.libPaths(c(rlib, libs, .libPaths()))
suppressPackageStartupMessages({ library(jaspTools); library(jaspBase); library(jaspGraphs) })
if (!jaspTools:::.isSetupComplete()) suppressMessages(setupJaspTools(installJaspModules = FALSE, installJaspCorePkgs = FALSE, quiet = TRUE))
suppressMessages({ setPkgOption("module.dirs", jaspModuleDirs(libs, modulesRoot)); setPkgOption("reinstall.modules", FALSE) })
oldwd <- setwd(here); source("readjasp.R"); source("apastyle.R"); setwd(oldwd)
apaUseFonts(Sys.getenv("CORALLINE_FONTS"))   # Liberation Sans and Noto Sans where the system lacks them
source(file.path(here, "engine.R"))   # what JASP's engine provides: globals, name encoding, decoding, drawing

pt <- 10; portraitw <- 451 / 72; landscapew <- 9; portraith <- 8; landscapeh <- 451 / 72; dpi <- 300; k <- 5 / (530 / 72)   # one scale: a 530 px JASP plot becomes 5 in, its text 10 pt
jaspGraphs::graphOptions(fontsize = pt / k, family = apaFamily, axis.title.cex = 1.1, legend.cex = 1)
opts <- tryCatch(analysisOptions(jaspFile), error = function(e) list())   # a file without analyses
if (!is.null(attr(opts, "analysisName"))) opts <- list(opts)
# files of summary statistics have no data; their analyses get an empty data set
ds <- tryCatch(readJaspData(jaspFile), error = function(e) data.frame())
apaVariables <- colnames(ds)   # title case leaves the data's own names alone
analyses <- list(); figures <- list(); rerun <- vector("list", length(opts))
timeLimit <- 180   # seconds an analysis may take
# Analyses the caller won't trust whatever the rerun draws (random draws: figures.rs, random_analysis): not rerun
skip <- suppressWarnings(as.integer(tryCatch(readLines(file.path(outDir, "skip.txt"), warn = FALSE), error = function(e) character())))
for (i in seq_along(opts)) {
  if (!mine(i)) next
  if (i %in% skip) {
    analyses[[i]] <- list(analysis = i, name = attr(opts[[i]], "analysisName"), status = "skipped", error = "not rerun, as its plots have random parts", seconds = 0)
    next
  }
  o <- opts[[i]]; err <- NULL; t0 <- Sys.time()
  if (i <= length(analysisVersions) && nzchar(analysisVersions[i])) attr(o, "moduleVersion") <- analysisVersions[i]   # for JASP's upgrade rules
  setTimeLimit(elapsed = timeLimit, transient = TRUE)
  res <- tryCatch(runJasp(o, ds), error = function(e) { err <<- conditionMessage(e); NULL })
  setTimeLimit(elapsed = Inf)
  timedOut <- as.numeric(Sys.time() - t0, units = "secs") >= timeLimit - 1
  if (!is.null(res)) rerun[i] <- list(res$results)   # [i] <- list(): a NULL result must not shift the others
  decode <- get(".decodeColNamesLax", envir = globalenv())
  decodeNames <- function(x) if (is.character(x)) decode(x) else x
  for (fig in res$state$figures) {
    size <- function(v, fallback) if (is.numeric(v) && length(v) == 1 && is.finite(v) && v > 0) v else fallback
    w <- size(fig$width, 480) / 72; h <- size(fig$height, 320) / 72   # JASP's default size when a plot has none
    # Busy plots of many panels (correlation matrices) grow until each panel is about 1.5 in wide, so their 8 to
    # 10 pt text fits; a plot wider than an A4 portrait page (451 pt, as in table.js) keeps its width up to a landscape page's (9 in),
    # and the figure asks for a landscape page. Only beyond that is a plot drawn smaller than JASP's size.
    cols <- if (inherits(fig$obj, "jaspGraphsPlot") && dataPanels(fig$obj) >= 4) ceiling(sqrt(length(fig$obj$subplots))) else 1
    if (cols > 1 && w * k < min(cols * 1.5, landscapew)) { f <- min(cols * 1.5, landscapew) / (w * k); w <- w * f; h <- h * f }
    # (the height keeps at least its own size up to 3 in, or a wide plot (ML's cluster means, 13 panels in a row)
    # becomes too short for its legend and y axis title, #55)
    if (w * k > landscapew) { h <- max(h * landscapew / (w * k), min(h, 3 / k)); w <- landscapew / k }
    landscape <- w * k > portraitw + 0.01
    maxh <- if (landscape) landscapeh else portraith
    if (h * k > maxh) { w <- w * maxh / (h * k); h <- maxh / k }   # too tall for a page with its title and note
    landscape <- w * k > portraitw + 0.01
    apaPanelIn <- w * k / cols   # read by thinBreaks (apastyle.R)
    apaAnalysisName <- as.character(attr(o, "analysisName") %||% ""); apaPlotName <- as.character(fig$getUnique %||% "")   # read by boundedScale
    apaFigureIn <- c(w * k, h * k)   # the printed picture (apastyle.R: each panel of a JASP layout gets its own share)
    png <- sprintf("a%d-%d-%s.png", i, length(figures) + 1, substr(gsub("[^A-Za-z0-9_.-]", "_", fig$getUnique), 1, 80))
    q <- NULL
    drawn <- if (is.null(fig$obj)) {
      "JASP couldn't draw this plot either"
    } else if (cols > 8) {
      "too many panels to fit even a landscape page with readable text"   # JASP's own picture is better
    } else tryCatch({
      q <- nameYAxis(apaPlot(fig$obj), decodeNames(fig$title))
      assign("apaDrawTodos", character(), envir = globalenv())   # to-dos the drawing itself finds (engine.R: labels of a diagram that overlap)
      ragg::agg_png(file.path(outDir, png), width = w, height = h, units = "in", res = dpi * k); drawJasp(q); dev.off()
      # a picture of one flat colour means nothing was drawn (some plot kinds draw outside ggplot)
      pixels <- png::readPNG(file.path(outDir, png))
      if (sd(as.vector(pixels[, , 1:min(3, dim(pixels)[3])])) < 1e-6) "nothing was drawn" else TRUE
    }, error = function(e) { while (dev.cur() > 1) dev.off(); conditionMessage(e) })
    # names decoded for the caller (titles, facts), but the picture's file name stays as written
    entry <- rapply(list(analysis = i, name = fig$getUnique, title = fig$title, error = if (isTRUE(drawn)) NULL else drawn,
      widthIn = w * k, heightIn = h * k, landscape = landscape, facts = tryCatch(plotFacts(if (is.null(q)) fig$obj else q), error = function(e) NULL), changes = if (is.null(q)) NULL else attr(q, "apaChanges")),
      decode, classes = "character", how = "replace")
    drawTodos <- get0("apaDrawTodos", envir = globalenv(), ifnotfound = character())
    if (length(drawTodos) && is.list(entry$facts)) entry$facts$todos <- unique(c(entry$facts$todos, decode(drawTodos)))
    assign("apaDrawTodos", character(), envir = globalenv())
    entry$facts <- factsArrays(entry$facts)
    if (!is.null(entry$changes)) entry$changes <- I(as.character(entry$changes))   # an array, also with one change
    entry$png <- if (isTRUE(drawn)) png else NULL
    figures[[length(figures) + 1]] <- entry
  }
  if (is.null(err) && !is.null(res) && !identical(as.character(res$status), "complete")) {
    # JASP's own message (an analysis that stops with a fatal error), as plain text: the first line that says something
    m <- unlist(res$results); m <- m[grepl("errorMessage", names(m))]
    if (length(m)) err <- head(Filter(nzchar, trimws(gsub("<[^>]+>", "", strsplit(m[[1]], "<br>", fixed = TRUE)[[1]]))), 2) |> paste(collapse = " ")
  }
  # stopped by the time limit: modules catch the interruption and report an error of their own (Prophet: "'data' must
  # be of a vector type"), which isn't why the analysis ended
  if (timedOut && (is.null(res) || !identical(as.character(res$status), "complete"))) err <- sprintf("the rerun took longer than %d minutes", timeLimit %/% 60)
  analyses[[i]] <- list(analysis = i, name = attr(o, "analysisName"), status = if (is.null(res)) "error" else as.character(res$status),
    error = err, seconds = round(as.numeric(Sys.time() - t0, units = "secs"), 1))
}
suffix <- if (nzchar(onlyModule)) paste0("-", onlyModule) else ""
jsonlite::write_json(list(file = basename(jaspFile), analyses = analyses, figures = figures), file.path(outDir, paste0("figures", suffix, ".json")), auto_unbox = TRUE, null = "null", na = "null", pretty = TRUE)
jsonlite::write_json(rerun, file.path(outDir, paste0("rerun", suffix, ".json")), auto_unbox = TRUE, digits = NA, null = "null", na = "null")
cat("done\n")

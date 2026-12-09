# What JASP's engine provides around an analysis, for reruns outside JASP
# Values JASP's engine sets before an analysis runs (some modules read them): number of decimals and the version
assign(".numDecimals", 3L, envir = globalenv())
assign(".jaspVersion", Sys.getenv("JASP_VERSION", "0.98.1"), envir = globalenv())

# Like JASP, encode the variable names (names with spaces break model formulas), run, then decode: the decoders are
# the two functions JASP's engine defines and jaspBase looks up by name (also used by jaspBase::decodeplot)
setDecoders <- function(map) {
  enc <- if (is.null(map)) character() else map$encoded; orig <- if (is.null(map)) character() else map$original
  o <- order(-nchar(enc)); enc <- enc[o]; orig <- orig[o]   # jaspColumn12 before jaspColumn1
  lax <- function(x) { if (!is.character(x)) return(x); for (i in seq_along(enc)) x <- gsub(enc[i], orig[i], x, fixed = TRUE); x }
  strict <- function(x) { if (!is.character(x)) return(x); m <- match(x, enc); ifelse(is.na(m), x, orig[m]) }
  assign(".decodeColNamesLax", lax, envir = globalenv()); assign(".decodeColNamesStrict", strict, envir = globalenv())
  lax
}
# ggplot2 4 hashes each guide's title to tell guides apart. JASP's plots can give a function as the title (jaspBase's
# column-name decoder), and in a rerun outside JASP, jaspTools' copy of jaspBase makes that function serialise to
# hundreds of MB, so every guide took seconds (a correlation matrix: minutes). Hash functions by their code instead:
# ggplot2 only compares the hashes, and the same code means the same title function.
local({
  imp <- parent.env(asNamespace("ggplot2"))
  if (exists("hash", envir = imp, inherits = FALSE)) {
    full <- get("hash", envir = imp)
    light <- function(x) {
      if (is.function(x)) return(c("<function>", deparse(x)))
      if (is.list(x) && !is.object(x)) return(lapply(x, light))
      x
    }
    unlockBinding("hash", imp)
    assign("hash", function(x) full(light(x)), envir = imp)
    lockBinding("hash", imp)
  }
})

# Options the file doesn't have, because a newer JASP added them (JASP 0.99 added descriptivePlotHorizontalAxis to
# linear regression, for example): JASP fills them from the analysis form's defaults when it opens an older file, so
# the rerun does the same. The defaults come from the form (QML) of the installed module, through jaspTools; when
# JASP bundles two versions of a module, the one whose version is installed is used. Saved options always win.
moduleRoot <- Sys.getenv("JASP_MODULES", "/app/Modules/binary_pkgs")
formDefaults <- function(name) {
  forms <- list.files(moduleRoot, pattern = paste0("^", name, "\\.qml$"), recursive = TRUE, full.names = TRUE)
  dirs <- unique(dirname(dirname(forms)))
  installed <- function(d) {
    desc <- tryCatch(read.dcf(file.path(d, "DESCRIPTION"), fields = c("Package", "Version")), error = function(e) NULL)
    !is.null(desc) && isTRUE(tryCatch(as.character(packageVersion(desc[1, "Package"])) == desc[1, "Version"], error = function(e) FALSE))
  }
  dirs <- c(Filter(installed, dirs), Filter(Negate(installed), dirs))
  for (d in dirs) {
    old <- jaspTools:::getPkgOption("module.dirs")
    jaspTools::setPkgOption("module.dirs", d)
    defaults <- tryCatch(suppressMessages(jaspTools::analysisOptions(name)), error = function(e) NULL)
    jaspTools::setPkgOption("module.dirs", old)
    if (is.list(defaults)) return(defaults)
  }
  NULL
}
# JASP's upgrade rules (each module's Upgrades.qml): when JASP opens an older file it renames analyses and options
# that later versions renamed. Like JASP, a step applies only to files saved by its fromVersion or an older one, and
# the steps run in version order (some names were renamed and later renamed back). The rerun applies the two simple
# kinds, a new function name and ChangeRename; steps written in JavaScript (ChangeJS) can't run here, and an
# analysis they would change falls back to JASP's picture through the trust check. Without the version that saved
# the analysis (attribute moduleVersion, from the file) nothing is applied.
upgradeRules <- local({
  rules <- NULL
  function() {
    if (!is.null(rules)) return(rules)
    found <- list()
    for (f in list.files(moduleRoot, pattern = "^Upgrades\\.qml$", recursive = TRUE, full.names = TRUE)) {
      text <- paste(readLines(f, warn = FALSE), collapse = "\n")
      for (block in strsplit(text, "\\bUpgrade\\s*\\{")[[1]][-1]) {
        field <- function(key) { m <- regmatches(block, regexec(paste0("\\b", key, ":\\s*\"([^\"]+)\""), block))[[1]]; if (length(m) > 1) m[2] else NA }
        fn <- field("functionName"); from <- field("fromVersion"); to <- field("toVersion")
        if (is.na(fn) || is.na(from) || is.na(to)) next
        renames <- regmatches(block, gregexpr("ChangeRename\\s*\\{[^}]*\\}", block))[[1]]
        pairs <- lapply(renames, function(r) c(sub('.*from:\\s*"([^"]+)".*', "\\1", r), sub('.*to:\\s*"([^"]+)".*', "\\1", r)))
        rule <- list(fn = fn, newFn = field("newFunctionName"), from = from, to = to, renames = pairs)
        key <- paste(fn, from, to, rule$newFn, paste(unlist(pairs), collapse = ","))
        found[[key]] <- rule   # the same step appears in every bundled copy of a module
      }
    }
    toV <- vapply(found, function(r) tryCatch(as.character(package_version(r$to)), error = function(e) "0"), "")
    rules <<- unname(found[order(package_version(toV))])
    rules
  }
})
applyUpgrades <- function(o) {
  v <- attr(o, "moduleVersion")
  saved <- if (is.character(v) && length(v) == 1 && nzchar(v)) tryCatch(package_version(v), error = function(e) NULL)
  if (is.null(saved)) return(o)
  name <- attr(o, "analysisName")
  for (r in upgradeRules()) {
    if (r$fn != name || saved > tryCatch(package_version(r$from), error = function(e) package_version("0"))) next
    for (pair in r$renames) if (pair[1] %in% names(o) && !pair[2] %in% names(o)) names(o)[names(o) == pair[1]] <- pair[2]
    if (!is.na(r$newFn)) name <- r$newFn
  }
  attr(o, "analysisName") <- name
  o
}

fillDefaults <- function(o) {
  defaults <- tryCatch(suppressMessages(formDefaults(attr(o, "analysisName"))), error = function(e) NULL)
  missing <- setdiff(names(defaults), c(names(o), ".meta"))
  if (length(missing) == 0) return(o)
  a <- attributes(o)
  o[missing] <- defaults[missing]
  for (k in setdiff(names(a), "names")) attr(o, k) <- a[[k]]
  attr(o, "filledDefaults") <- missing
  o
}

# The options JASP encodes: those its form marks shouldEncode in the options' .meta (anywhere inside an option's meta,
# as list options carry it per field), and the names to encode besides the data's columns, which a form lists under
# encodeThis: the repeated-measures factors and their levels ("RM Factor 1", "Level 1")
encodedOptionNames <- function(o) {
  meta <- o[[".meta"]]
  marked <- function(m) is.list(m) && (isTRUE(m$shouldEncode) || !is.null(m$encodeThis) || any(vapply(m, marked, FALSE)))
  if (!is.list(meta) || is.null(names(meta))) return(character())
  intersect(names(meta)[vapply(meta, marked, FALSE)], names(o))
}
extraEncodings <- function(o) {
  found <- character()
  walk <- function(m) {
    if (!is.list(m)) return()
    if (!is.null(m$encodeThis)) found <<- c(found, as.character(unlist(m$encodeThis)))
    else for (x in m) walk(x)
  }
  walk(o[[".meta"]])
  unique(found[nzchar(found)])
}
# Every text in an option, or each replaced by f: the option's values, not its types or its optionKey
optionTexts <- function(x, f = NULL) {
  if (is.character(x)) return(if (is.null(f)) x else f(x))
  if (!is.list(x)) return(if (is.null(f)) character() else x)
  skip <- if (is.null(names(x))) logical(length(x)) else names(x) %in% c("types", "optionKey")
  if (is.null(f)) return(unname(unlist(lapply(x[!skip], optionTexts))))
  for (i in which(!skip)) if (!is.null(x[[i]])) x[[i]] <- optionTexts(x[[i]], f)
  x
}

# Model syntax (SEM's lavaan models) comes as { model, modelOriginal, columns }: JASP gives the module the columns the
# syntax uses, encoded, under `columns`. jaspTools reads them from the file as `value` and drops `columns`, so the
# module saw a model without variables: not ready, it drew no path diagram and filled no tables.
syntaxColumns <- function(x) {
  if (!is.list(x)) return(x)
  if (all(c("model", "modelOriginal", "value") %in% names(x)) && is.null(x[["columns"]])) x[["columns"]] <- x[["value"]]
  for (i in seq_along(x)) if (is.list(x[[i]])) x[[i]] <- syntaxColumns(x[[i]])
  x
}

# The R function to run. Modules export a wrapper under the analysis's name, which jaspTools calls, but some export
# only the function behind it (jaspJags has JAGSInternal and no JAGS), which JASP itself calls.
runnableName <- function(name) {
  exported <- function(n) !inherits(tryCatch(suppressMessages(jaspTools:::getModulePathFromRFunction(n)), error = function(e) e), "error")
  if (!exported(name) && exported(paste0(name, "Internal"))) paste0(name, "Internal") else name
}

runJasp <- function(o, ds) {
  o <- fillDefaults(applyUpgrades(o))
  name <- runnableName(attr(o, "analysisName"))
  enc <- if (ncol(ds) == 0) NULL else tryCatch(suppressWarnings(encodeOptionsAndDataset(o, ds)), error = function(e) NULL)
  map <- if (is.null(enc)) NULL else enc$encodingMap
  # Columns named in options without types, which jaspTools doesn't encode: the repeated-measures cells, a
  # contingency table's layers. Like JASP, every option marked for encoding has its column names encoded.
  untyped <- encodedOptionNames(o)
  named <- unique(unlist(lapply(o[untyped], optionTexts)))
  extra <- setdiff(named[named %in% colnames(ds)], map$original)
  if (length(extra)) {
    cells <- unlist(optionTexts(o[["repeatedMeasuresCells"]]))
    type <- ifelse(extra %in% cells | !vapply(extra, function(v) is.factor(ds[[v]]) || is.character(ds[[v]]), FALSE), "scale", "nominal")
    map <- rbind(map[, c("original", "encoded", "type")], data.frame(original = extra, encoded = "", type = type))
  }
  if (ncol(ds) == 0 || is.null(map) || nrow(map) == 0) { setDecoders(NULL); return(runAnalysis(name, ds, o, view = FALSE, quiet = TRUE)) }
  # Number the encoded names by the variable's place in the data, as JASP does (JaspColumn_<n>_Encoded), not by
  # where it first shows up in the options: analyses that sort variables (pairs like "a-b") then sort like JASP
  pos <- match(map$original, colnames(ds)) - 1L
  if (anyNA(pos)) pos[is.na(pos)] <- 10000L + seq_len(sum(is.na(pos)))
  map$encoded <- ifelse(duplicated(map$original) | duplicated(map$original, fromLast = TRUE),
    sprintf("JaspColumn_%d_Encoded_%s", pos, map$type), sprintf("JaspColumn_%d_Encoded", pos))
  rebuilt <- tryCatch(list(
    options = jaspTools:::encodeOptionsWithMap(o, map, colnames(ds)),
    dataset = jaspTools:::createEncodedDataset(ds, map), encodingMap = map), error = function(e) NULL)
  if (is.null(rebuilt)) { if (is.null(enc) || nrow(enc$encodingMap) == 0) { setDecoders(NULL); return(runAnalysis(name, ds, o, view = FALSE, quiet = TRUE)) } }
  else enc <- rebuilt
  # The form's extra names (factor and level names, which modules put into formulas) get names of their own after the
  # data's columns, as JASP's encoder gives them
  extraNames <- setdiff(extraEncodings(o), enc$encodingMap$original)
  if (length(extraNames)) enc$encodingMap <- rbind(enc$encodingMap[, c("original", "encoded", "type")], data.frame(original = extraNames,
    encoded = sprintf("JaspColumn_%d_Encoded", ncol(ds) + seq_along(extraNames) - 1L), type = "unknown"))
  first <- !duplicated(enc$encodingMap$original)
  lookup <- setNames(enc$encodingMap$encoded[first], enc$encodingMap$original[first])
  encodeText <- function(v) { k <- match(v, names(lookup)); v[!is.na(k)] <- lookup[k[!is.na(k)]]; v }
  for (u in untyped) enc$options[[u]] <- optionTexts(enc$options[[u]], encodeText)
  enc$options <- syntaxColumns(enc$options)
  attr(enc$options, "analysisName") <- name
  decode <- setDecoders(enc$encodingMap)
  res <- runAnalysis(name, enc$dataset, enc$options, view = FALSE, quiet = TRUE, encodedDataset = TRUE)
  deep <- function(x) {   # values and names (table column keys hold variable names too)
    if (is.list(x)) { if (!is.null(names(x))) names(x) <- decode(names(x)); for (i in seq_along(x)) if (!is.null(x[[i]])) x[[i]] <- deep(x[[i]]); x }
    else if (is.character(x)) decode(x) else x
  }
  res$results <- deep(res$results)
  res
}
# The plot as JASP draws it: names decoded everywhere (titles, legends, text in the plot), as a grid object
# Raises every font size in a finished drawing to at least `smallest` (in the drawing's own points), in the APA
# font; used for
# patchworks, whose wrapped parts (survival risk tables) are grid drawings the plot theme never reaches
floorFonts <- function(g, smallest, fs = NA_real_, cex = 1) {
  # the size text is drawn at: grid's fontsize (inherited from the parents unless set) times cex (multiplied down
  # the tree); risk tables set cex 0.8 on 8 pt, which printed 6.4 pt (#47)
  gp <- g$gp
  own <- !is.null(gp) && is.numeric(gp$fontsize) && length(gp$fontsize) >= 1
  if (own) fs <- min(gp$fontsize)
  if (!is.null(gp) && is.numeric(gp$cex) && length(gp$cex) >= 1 && all(is.finite(gp$cex))) cex <- cex * min(gp$cex)
  if (is.finite(fs) && fs * cex < smallest - 1e-9 && (own || inherits(g, "text")))
    g$gp$fontsize <- smallest / cex
  if (!is.null(gp) && !is.null(gp$fontfamily) && !identical(gp$fontfamily, apaFamily))
    g$gp$fontfamily <- apaFamily   # the APA font also in parts drawn outside ggplot
  if (inherits(g, "text") && (is.null(g$gp) || is.null(g$gp$fontfamily)))
    g$gp <- if (is.null(g$gp)) grid::gpar(fontfamily = apaFamily) else { x <- g$gp; x$fontfamily <- apaFamily; x }
  # (the child's sizes as they are now: a raised parent counts)
  if (!is.null(g$gp) && is.numeric(g$gp$fontsize) && length(g$gp$fontsize) >= 1) fs <- min(g$gp$fontsize)
  if (inherits(g, "gtable") && length(g$grobs)) g$grobs <- lapply(g$grobs, floorFonts, smallest = smallest, fs = fs, cex = cex)
  if (inherits(g, "gTree") && length(g$children)) {
    g <- grid::setChildren(g, do.call(grid::gList, unname(lapply(g$children, floorFonts, smallest = smallest, fs = fs, cex = cex))))
  }
  g
}
# jaspBase's decodeplot (on ggplot2 4) takes a legend a plot hid (guide = NULL) or a legend title it removed
# (guide_legend(title = NULL)) for one not set, and draws it: JASP's PROCESS diagrams get an "as.factor(nodeVis)"
# legend and a "nodeType" title. Marked so that decoding keeps them hidden: "none", and a title that stays empty.
keepHiddenGuides <- function(p) {
  if (inherits(p, "jaspGraphsPlot")) { p$subplots <- lapply(p$subplots, keepHiddenGuides); return(p) }
  if (!inherits(p, "ggplot") || utils::packageVersion("ggplot2") < "4.0.0") return(p)
  p$scales$scales <- lapply(p$scales$scales, function(s) {
    if (!any(s$aesthetics %in% c("colour", "fill", "shape", "linetype", "alpha", "size"))) return(s)
    if (is.null(s$guide)) { s <- s$clone(); s$guide <- "none" }
    else if (inherits(s$guide, "Guide") && "title" %in% names(s$guide$params) && is.null(s$guide$params$title)) {
      # in place: the plot comes from our own rerun, and a ggproto child copy (as decodeplot makes one) loops
      params <- s$guide$params; params$title <- function(t) NULL; s$guide$params <- params
    }
    s
  })
  p
}
# Text in a qgraph picture (path diagrams, networks: node labels, edge weights) at `smallest` points or more, in the
# drawing's own points (#48). qgraph sizes its labels itself while drawing (node labels shrunk to fit their nodes,
# edge labels scaled with the plot region), so the floor goes into the drawing: plot.qgraph runs with a text() that
# raises any smaller cex, and larger labels stay as qgraph made them.
plotQgraph <- function(q, smallest) {
  pq <- qgraph:::plot.qgraph
  env <- new.env(parent = environment(pq))
  boxes <- list()
  env$text <- function(..., cex = 1) {
    ps <- graphics::par("ps"); pc <- graphics::par("cex")
    floorCex <- smallest / (ps * pc)
    cex <- pmax(if (is.null(cex)) 1 else cex, floorCex)
    boxes[[length(boxes) + 1]] <<- tryCatch(textBoxes(..., cex = cex), error = function(e) NULL)
    graphics::text(..., cex = cex)
  }
  environment(pq) <- env
  pq(q)
  todo <- labelOverlapTodo(do.call(rbind, boxes))
  if (!is.null(todo)) assign("apaDrawTodos", unique(c(get0("apaDrawTodos", envir = globalenv(), ifnotfound = character()), todo)), envir = globalenv())
  invisible()
}
# The boxes (user coordinates) of the labels a call to text() draws, as it draws them: centred unless adj says otherwise
textBoxes <- function(x, y = NULL, labels = seq_along(x), adj = NULL, pos = NULL, offset = 0.5, vfont = NULL, cex = 1, font = NULL, ...) {
  xy <- grDevices::xy.coords(x, y, recycle = TRUE)
  n <- length(xy$x)
  labels <- rep_len(as.character(if (is.expression(labels)) vapply(labels, function(e) paste(deparse(e), collapse = ""), "") else labels), n)
  cex <- rep_len(cex, n)
  w <- vapply(seq_len(n), function(i) graphics::strwidth(labels[i], cex = cex[i], font = font), 0)
  h <- vapply(seq_len(n), function(i) graphics::strheight(labels[i], cex = cex[i], font = font), 0)
  ax <- if (length(adj)) adj[1] else 0.5; ay <- if (length(adj) > 1) adj[2] else 0.5
  data.frame(label = labels, x0 = xy$x - ax * w, x1 = xy$x + (1 - ax) * w, y0 = xy$y - ay * h, y1 = xy$y + (1 - ay) * h)[nzchar(trimws(labels)) & is.finite(xy$x) & is.finite(xy$y), ]
}
# Labels drawn in a network or path diagram that run into each other (#93: SEM loadings where arrows cross, residual
# variances side by side): qgraph places them itself and has no way to move them apart, so the figure gets a to-do.
# The boxes are R's measure of the ink (strwidth, strheight: no room above or below); labels closer than a quarter of
# their height (less than a word space) read as one ("0.98" over "0.26" above Txt in Mental Ability).
labelOverlapTodo <- function(b) {
  if (!is.data.frame(b) || nrow(b) < 2) return(NULL)
  pairs <- character()
  for (a in seq_len(nrow(b) - 1)) for (z in (a + 1):nrow(b)) {
    m <- 0.25 * min(b$y1[a] - b$y0[a], b$y1[z] - b$y0[z])
    if (b$x0[a] < b$x1[z] + m && b$x0[z] < b$x1[a] + m && b$y0[a] < b$y1[z] + m && b$y0[z] < b$y1[a] + m)
      pairs <- c(pairs, sprintf("\u201c%s\u201d and \u201c%s\u201d", b$label[a], b$label[z]))
  }
  if (!length(pairs)) return(NULL)
  sprintf("labels in the diagram run into each other (%s%s): move them apart in the picture, or give the values in the text or a table",
    paste(head(unique(pairs), 2), collapse = ", "), if (length(unique(pairs)) > 2) sprintf(" and %d more", length(unique(pairs)) - 2) else "")
}
# Row labels of a table drawn as a plot (survival risk tables: "At Risk", "Events" beside the counts) moved left by
# `pad` points. floorFonts raises the counts to 8 pt in a drawing whose columns are already laid out, and the first
# count, centred on the panel's left edge, grows towards its row label until they nearly touch (#87). Only the
# axis labels move: the panel keeps its place, lined up with the plot above it.
roomForRowLabels <- function(g, pad) {
  hasText <- function(x) inherits(x, "text") || (inherits(x, "gTree") && any(vapply(x$children, hasText, FALSE))) ||
    (inherits(x, "gtable") && any(vapply(x$grobs, hasText, FALSE)))
  if (inherits(g, "gtable") && length(g$grobs)) {
    names <- g$layout$name
    panel <- which(names == "panel")
    axis <- which(names == "axis-l")
    if (length(panel) == 1 && length(axis) == 1 && hasText(g$grobs[[panel]]) && hasText(g$grobs[[axis]]))
      g$grobs[[axis]] <- grid::gTree(children = grid::gList(g$grobs[[axis]]), name = "apaRowLabels",
        vp = grid::viewport(x = grid::unit(0.5, "npc") - grid::unit(pad, "pt")))
    else g$grobs <- lapply(g$grobs, roomForRowLabels, pad = pad)
  }
  if (inherits(g, "gTree") && !inherits(g, "gtable") && length(g$children))
    g <- grid::setChildren(g, do.call(grid::gList, unname(lapply(g$children, roomForRowLabels, pad = pad))))
  g
}
drawJasp <- function(p) {
  d <- jaspBase:::decodeplot(keepHiddenGuides(p))
  if (inherits(d, "patchwork")) {
    g <- tryCatch(roomForRowLabels(floorFonts(patchwork::patchworkGrob(d), 8 / apaScaleK), 3 / apaScaleK), error = function(e) NULL)
    if (!is.null(g)) { grid::grid.newpage(); grid::grid.draw(g); return(invisible()) }
  }
  if (inherits(d, "grob")) grid::grid.draw(d)
  else if (inherits(d, "qgraph")) plotQgraph(d, 8 / apaScaleK)   # networks and path diagrams: base graphics
  else if (inherits(d, "recordedplot")) grDevices::replayPlot(d)
  else print(d)
}

# A group column as numbers: each row's original value, as readjasp.R keeps it (a label renamed to "low" still gives
# 1), else the label's text read as a number
groupValues <- function(f) {
  v <- attr(f, "jaspValues")
  if (is.numeric(v) && length(v) == length(f)) as.numeric(v) else suppressWarnings(as.numeric(as.character(f)))
}

# jaspTools turns the data into the types an analysis asks for. A group column (factor) asked for as a scale must
# give its labels' numbers (JASP's ordinal 1-10 ratings), not R's group codes; everything else as jaspTools does.
local({
  original <- get("convertToTypes", envir = asNamespace("jaspTools"))
  fixed <- function(dataset, types, datasetPathOrObject) {
    for (i in seq_along(dataset)) {
      if (identical(types[i], "scale") && is.factor(dataset[[i]]))
        dataset[[i]] <- groupValues(dataset[[i]])
      attr(dataset[[i]], "jaspValues") <- NULL   # the module gets the column as JASP gives it
    }
    original(dataset, types, datasetPathOrObject)
  }
  utils::assignInNamespace("convertToTypes", fixed, ns = "jaspTools")
  # the same for the encoded data set runJasp builds, which turned such a column into R's group codes (Turbines:
  # 6, 9, 3 instead of 39, 53, 33 turbines as a GLM's weights)
  encoded <- get("createEncodedDataset", envir = asNamespace("jaspTools"))
  fixedEncoded <- function(dataset, encodingMap) {
    out <- encoded(dataset, encodingMap)
    for (i in seq_len(nrow(encodingMap))) {
      col <- dataset[[encodingMap$original[i]]]
      if (identical(encodingMap$type[i], "scale") && is.factor(col) && encodingMap$encoded[i] %in% names(out))
        out[[encodingMap$encoded[i]]] <- groupValues(col)
    }
    for (k in seq_along(out)) attr(out[[k]], "jaspValues") <- NULL   # the module gets the columns as JASP gives them
    out
  }
  utils::assignInNamespace("createEncodedDataset", fixedEncoded, ns = "jaspTools")
})

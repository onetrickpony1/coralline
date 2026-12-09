# Tests for engine.R: which option texts a rerun encodes, as JASP's engine does. Run with JASP's R:
#   flatpak run --command=Rscript --filesystem="$PWD" org.jaspstats.JASP test-engine.R
source("paths.R"); libs <- list.dirs(jaspModuleLibs(), recursive = FALSE); .libPaths(c(libs, .libPaths()))
suppressPackageStartupMessages(library(jaspTools))
source("engine.R")
check <- function(got, want, what) if (!identical(got, want)) { cat("FAIL", what, "\n  got: ", deparse(got), "\n  want:", deparse(want), "\n"); failed <<- failed + 1 }
failed <- 0

# a repeated measures ANOVA as JASP saves it: factor and level names listed under encodeThis
rm <- list(
  repeatedMeasuresFactors = list(list(levels = list("Level 1", "Level 2"), name = "RM Factor 1")),
  repeatedMeasuresCells = list("before", "after"),
  withinModelTerms = list(optionKey = "components", types = list("unknown"), value = list(list(components = list("RM Factor 1")))),
  descriptivePlotHorizontalAxis = list(types = list("unknown"), value = "RM Factor 1"),
  plotWidth = 480, title = "RM Factor 1",
  .meta = list(repeatedMeasuresFactors = list(encodeThis = list("RM Factor 1", "Level 1", "Level 2"), shouldEncode = TRUE),
    repeatedMeasuresCells = list(shouldEncode = TRUE), withinModelTerms = list(shouldEncode = TRUE),
    descriptivePlotHorizontalAxis = list(shouldEncode = TRUE)))
check(sort(encodedOptionNames(rm)), sort(c("repeatedMeasuresFactors", "repeatedMeasuresCells", "withinModelTerms", "descriptivePlotHorizontalAxis")), "the options marked for encoding")
check(extraEncodings(rm), c("RM Factor 1", "Level 1", "Level 2"), "the factor and level names to encode")
check(optionTexts(rm$withinModelTerms), "RM Factor 1", "an option's texts leave out its optionKey and types")
up <- function(v) toupper(v)
check(optionTexts(rm$withinModelTerms, up)$value[[1]]$components[[1]], "RM FACTOR 1", "texts are replaced inside lists")
check(optionTexts(rm$withinModelTerms, up)$optionKey, "components", "the optionKey stays")
check(optionTexts(rm$withinModelTerms, up)$types[[1]], "unknown", "the types stay")
check(optionTexts(rm$plotWidth, up), 480, "numbers stay")

# a contingency table's layers: names without types, marked for encoding through the option's meta
ct <- list(rows = list(types = list("nominal"), value = list("Training")), layers = list(list(name = "Layer 1", variables = list("Animal"))),
  .meta = list(rows = list(shouldEncode = TRUE), layers = list(shouldEncode = TRUE)))
check(sort(encodedOptionNames(ct)), c("layers", "rows"), "layers are marked for encoding")
check(optionTexts(ct$layers), c("Layer 1", "Animal"), "a layer's texts")
check(extraEncodings(ct), character(), "no extra names without encodeThis")
# meta given per field of a list option counts too
check(encodedOptionNames(list(a = list(), .meta = list(a = list(x = list(shouldEncode = TRUE))))), "a", "meta inside an option's meta")
check(encodedOptionNames(list(a = 1)), character(), "options without meta")
# model syntax (SEM): the module reads the variables the syntax uses from `columns`, which jaspTools leaves out
sem <- list(models = list(list(name = "Model 1", syntax = list(value = c("jaspColumn1", "jaspColumn2"), model = "f =~ jaspColumn1 + jaspColumn2", modelOriginal = "f =~ x1 + x2"))), plotWidth = 480)
check(syntaxColumns(sem)$models[[1]]$syntax$columns, c("jaspColumn1", "jaspColumn2"), "syntax gets its columns")
kept <- list(model = "m", modelOriginal = "m", value = "a", columns = "b")
check(syntaxColumns(kept)$columns, "b", "columns already there stay")
check(syntaxColumns(list(value = "a"))$columns, NULL, "only model syntax")
# a group column asked for as a scale gives its labels' numbers, also in the encoded data set (a GLM's weights)
turb <- data.frame(n = factor(c("39", "53", "33"), levels = c("33", "39", "53")), h = c(400, 1000, 1400))
map <- data.frame(original = c("n", "n", "h"), encoded = c("JaspColumn_0_Encoded_scale", "JaspColumn_0_Encoded_nominal", "JaspColumn_1_Encoded"), type = c("scale", "nominal", "scale"))
encodedTurb <- jaspTools:::createEncodedDataset(turb, map)
check(encodedTurb$JaspColumn_0_Encoded_scale, c(39, 53, 33), "a group column as a scale: its labels' numbers")
check(levels(encodedTurb$JaspColumn_0_Encoded_nominal), c("33", "39", "53"), "the same column as a group keeps its levels")
check(encodedTurb$JaspColumn_1_Encoded, c(400, 1000, 1400), "a scale column stays")
# renamed labels: the value readjasp.R keeps, not the label's text ("low" for 1)
renamed <- factor(c("low", "high", NA), levels = c("low", "high")); attr(renamed, "jaspValues") <- c(1, 3, NA)
rn <- jaspTools:::createEncodedDataset(data.frame(g = I(renamed)), data.frame(original = "g", encoded = "JaspColumn_0_Encoded", type = "scale"))
check(rn$JaspColumn_0_Encoded, c(1, 3, NA), "a renamed label gives its value, in the encoded data set")
check(jaspTools:::convertToTypes(data.frame(g = I(renamed)), "scale", NULL)$g, c(1, 3, NA), "and through jaspTools' types")
asGroups <- jaspTools:::createEncodedDataset(data.frame(g = I(renamed)), data.frame(original = "g", encoded = "JaspColumn_0_Encoded", type = "nominal"))
check(attr(asGroups$JaspColumn_0_Encoded, "jaspValues"), NULL, "the module never sees the values' attribute")
cat(if (failed) paste(failed, "failed\n") else "all passed\n"); quit(status = failed > 0)

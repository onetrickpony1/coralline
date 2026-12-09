# Tests for paths.R: where JASP's packages are on each system, and the library path a module's rerun gets. Runs with
# any R (it needs no package); from src-tauri/r:
#   flatpak run --command=Rscript --filesystem="$PWD" org.jaspstats.JASP test-paths.R
# Unpacked JASP installers are checked too when they are there: CORALLINE_TEST_JASP_WINDOWS (the folder holding
# JASPDesktop.exe) and CORALLINE_TEST_JASP_MAC (JASP.app), else ~/.cache/jasp-installers/x/... (pass them to the
# Flatpak with --filesystem).
source("paths.R")
check <- function(got, want, what) if (!identical(got, want)) { cat("FAIL", what, "\n  got: ", deparse(got), "\n  want:", deparse(want), "\n"); failed <<- failed + 1 }
failed <- 0
root <- file.path(tempdir(), "Ħarsa ż jasp")   # a name with a space and letters outside ASCII, like a Windows user's
mk <- function(...) { d <- file.path(root, ...); dir.create(d, recursive = TRUE, showWarnings = FALSE); invisible(d) }
put <- function(text, ...) { f <- file.path(root, ...); dir.create(dirname(f), recursive = TRUE, showWarnings = FALSE); writeLines(text, f) }

## 1. JASP's Modules folder, found above R's own folder
mk("flatpak", "lib64", "R"); mk("flatpak", "Modules", "module_libs")
check(jaspModulesDir(file.path(root, "flatpak", "lib64", "R")), normalizePath(file.path(root, "flatpak", "Modules"), winslash = "/"), "Flatpak: two folders up")
mk("win", "R"); mk("win", "Modules", "module_libs")
check(jaspModulesDir(file.path(root, "win", "R")), normalizePath(file.path(root, "win", "Modules"), winslash = "/"), "Windows: one folder up")
mac <- mk("JASP.app", "Contents", "Frameworks", "R.framework", "Versions", "4.5-arm64", "Resources"); mk("JASP.app", "Contents", "Modules", "module_libs")
check(jaspModulesDir(mac), normalizePath(file.path(root, "JASP.app", "Contents", "Modules"), winslash = "/"), "macOS: up to Contents")
check(jaspModulesDir(mk("nothing", "R")), NA_character_, "no JASP: NA")
old <- Sys.getenv(c("CORALLINE_MODULE_LIBS", "JASP_MODULES"), unset = NA)
Sys.setenv(CORALLINE_MODULE_LIBS = "/x/module_libs", JASP_MODULES = "/x/binary_pkgs")
check(c(jaspModuleLibs(), jaspBinaryPkgs()), c("/x/module_libs", "/x/binary_pkgs"), "the environment wins")
for (n in names(old)) if (is.na(old[[n]])) Sys.unsetenv(n) else do.call(Sys.setenv, as.list(old[n]))

## 2. Flatpak and macOS layout: every module library, the module's own first
for (m in c("jaspAnova", "jaspClassicalTests", "jaspDescriptives")) { mk("flatpak", "Modules", "module_libs", m, "jaspBase"); mk("flatpak", "Modules", "module_libs", m, m) }
ml <- file.path(root, "flatpak", "Modules", "module_libs")
libs <- jaspLibPaths(ml)
check(basename(libs), c("jaspAnova", "jaspClassicalTests", "jaspDescriptives"), "no module: all, in order")
check(basename(jaspLibPaths(ml, "jaspDescriptives")), c("jaspDescriptives", "jaspAnova", "jaspClassicalTests"), "a module: its own first")
check(basename(jaspLibPaths(ml, "jaspNone")), basename(libs), "a module JASP doesn't have: all")
check(jaspNestedLayout(ml), FALSE, "Flatpak: not the Windows layout")
check(jaspModuleDirs(jaspLibPaths(ml, "jaspAnova"), ml), file.path(jaspLibPaths(ml, "jaspAnova"), basename(jaspLibPaths(ml, "jaspAnova"))), "module folders: <lib>/<module>")

## 3. Windows layout: the module's own copies, its manifest's one-package libraries, then the donor's
h <- function(i) strrep(as.character(i), 64)
wm <- file.path(root, "win", "Modules")
for (i in 1:5) mk("win", "Modules", "binary_pkgs", h(i), c("jaspBase", "ggplot2", "jaspTools", "RSQLite", "jsonlite")[i])
mk("win", "Modules", "binary_pkgs", h(6))                                  # empty (BH): left out
put("Package: x", "win", "Modules", "binary_pkgs", h(7), "DESCRIPTION")    # a package at its root (old layout): left out
mk("win", "Modules", "module_libs", "jaspDescriptives", "jaspDescriptives")
mk("win", "Modules", "module_libs", "jaspClassicalTests", "jaspClassicalTests"); mk("win", "Modules", "module_libs", "jaspClassicalTests", "jaspTTests")
put(c("{", '"mapping":[', paste0('"', h(1), ' => jaspBase_0.20.4",'), paste0('"', h(2), ' => ggplot2_4.0.2",'), paste0('"', h(6), ' => BH_1.0",'),
  paste0('"', h(7), ' => old_1.0"'), "]}"), "win", "Modules", "manifests", "jaspDescriptives_manifest.json")
put(c("{", '"mapping":[', paste0('"', h(c(1, 3, 4, 5)), ' => p_1",'), paste0('"', h(9), ' => missing_1"'), "]}"), "win", "Modules", "manifests", "jaspClassicalTests_manifest.json")
wl <- file.path(wm, "module_libs")
check(jaspNestedLayout(wl), TRUE, "Windows layout: found by the donor's manifest")
rel <- function(p) sub(paste0("^", normalizePath(wm, winslash = "/"), "/"), "", normalizePath(p, winslash = "/"))
check(rel(jaspLibPaths(wl, "jaspDescriptives")), c("module_libs/jaspDescriptives", paste0("binary_pkgs/", h(1:2)), "module_libs/jaspClassicalTests",
  paste0("binary_pkgs/", h(3:5))), "a module: its folder, its packages, then the donor's (each once)")
check(rel(jaspLibPaths(wl)), c("module_libs/jaspClassicalTests", paste0("binary_pkgs/", h(c(1, 3, 4, 5))), "module_libs/jaspDescriptives", paste0("binary_pkgs/", h(2))),
  "no module: the donor's, then a module with what it lacks (ggplot2)")
check(rel(jaspModuleDirs(jaspLibPaths(wl, "jaspDescriptives"), wl)), c("module_libs/jaspDescriptives/jaspDescriptives", "module_libs/jaspClassicalTests/jaspClassicalTests"),
  "module folders: only module_libs, not the package folders")
check(basename(dirname(Filter(dir.exists, file.path(jaspLibPaths(wl), "jaspTools"))[1])), h(3), "jaspTools found the same way as on Linux")
# a package neither the module nor the first donor has comes with the first module whose manifest lists it
mk("win", "Modules", "binary_pkgs", h(8), "processx"); mk("win", "Modules", "module_libs", "jaspAudit", "jaspAudit")
put(c("{", '"mapping":[', paste0('"', h(8), ' => processx_3.8.6"'), "]}"), "win", "Modules", "manifests", "jaspAudit_manifest.json")
check(rel(jaspLibPaths(wl, "jaspDescriptives")), c("module_libs/jaspDescriptives", paste0("binary_pkgs/", h(1:2)), "module_libs/jaspClassicalTests",
  paste0("binary_pkgs/", h(3:5)), "module_libs/jaspAudit", paste0("binary_pkgs/", h(8))), "a package no donor has: the first module that has it")
check(rel(jaspLibPaths(wl, "jaspDescriptives", need = "jaspBase")), c("module_libs/jaspDescriptives", paste0("binary_pkgs/", h(1:2))), "nothing missing: no donor")

## 4. The unpacked installers, when they are here: every module's rerun finds what it needs and what it imports
pick <- function(var, default) { v <- Sys.getenv(var); if (nzchar(v)) v else path.expand(default) }
wins <- if (nzchar(Sys.getenv("CORALLINE_TEST_JASP_WINDOWS"))) Sys.getenv("CORALLINE_TEST_JASP_WINDOWS") else
  path.expand(file.path("~/.cache/jasp-installers/x", c("Windows-0.99.0", "Windows-0.98.8", "msi-0.99.0/ProgramFiles64Folder/JASP")))
for (win in wins) {
  if (!dir.exists(file.path(win, "Modules", "manifests"))) { cat("SKIPPED JASP for Windows: no unpacked copy at", win, "\n"); next }
  what <- paste("JASP for Windows", basename(win))
  wl <- file.path(win, "Modules", "module_libs")
  check(jaspModulesDir(file.path(win, "R")), normalizePath(file.path(win, "Modules"), winslash = "/"), paste(what, "Modules found from R"))
  check(jaspNestedLayout(wl), TRUE, paste(what, "the nested layout"))
  rlibrary <- basename(list.dirs(file.path(win, "R", "library"), recursive = FALSE))
  for (m in c("", basename(list.dirs(wl, recursive = FALSE)))) {
    libs <- jaspLibPaths(wl, m)
    pkgs <- unlist(lapply(libs, function(l) list.dirs(l, full.names = FALSE, recursive = FALSE)))
    check(setdiff(jaspRerunPackages, pkgs), character(), paste(what, "what a rerun needs, module", m))
    if (!nzchar(m)) next
    check(basename(libs[1]), m, paste(what, "the module's own folder first,", m))
    check(m %in% basename(jaspModuleDirs(libs, wl)), TRUE, paste(what, "its form folder,", m))
    # what the module and the rerun's packages import, found in its libraries or R's own (first copy found)
    found <- c(pkgs, rlibrary)
    for (p in unique(c(m, jaspRerunPackages))) {
      lib <- Filter(function(l) file.exists(file.path(l, p, "DESCRIPTION")), libs)[1]
      if (is.na(lib)) next
      d <- read.dcf(file.path(lib, p, "DESCRIPTION"), fields = c("Imports", "Depends", "LinkingTo"))[, c("Imports", "Depends")]
      deps <- trimws(sub("\\(.*", "", unlist(strsplit(paste(d[!is.na(d)], collapse = ","), ","))))
      deps <- setdiff(deps[nzchar(deps)], c("R", "base", "methods", "utils", "stats", "graphics", "grDevices", "grid", "tools", "parallel", "splines", "stats4", "tcltk", "compiler"))
      check(setdiff(deps, found), character(), paste(what, m, ": what", p, "imports"))
    }
  }
  # the module's own version of a package before a donor's (jaspAnova bundles its own jaspTTests)
  libs <- jaspLibPaths(wl, "jaspAnova")
  first <- function(p) Filter(dir.exists, file.path(libs, p))[1]
  check(basename(dirname(first("jaspTTests"))), "jaspAnova", paste(what, "jaspAnova's jaspTTests first"))
}
mac <- pick("CORALLINE_TEST_JASP_MAC", "~/.cache/jasp-installers/x/mac-0.99.0/JASP-0.99.0.0-macOS-arm64/JASP.app")
if (dir.exists(file.path(mac, "Contents", "Modules", "module_libs"))) {
  ml <- file.path(mac, "Contents", "Modules", "module_libs")
  rh <- file.path(mac, "Contents", "Frameworks", "R.framework", "Versions", "4.5-arm64", "Resources")
  check(jaspModulesDir(rh), normalizePath(file.path(mac, "Contents", "Modules"), winslash = "/"), "JASP for macOS: Modules found from R")
  check(jaspNestedLayout(ml), FALSE, "JASP for macOS: the Flatpak's layout")
  check(basename(jaspLibPaths(ml, "jaspAnova")[1]), "jaspAnova", "JASP for macOS: the module's own folder first")
  check(length(Filter(dir.exists, file.path(jaspLibPaths(ml), "jaspTools"))) > 0, TRUE, "JASP for macOS: jaspTools")
} else cat("SKIPPED JASP for macOS: no unpacked copy at", mac, "\n")

unlink(root, recursive = TRUE)
if (failed) { cat(failed, "failed\n"); quit(status = 1) } else cat("all passed\n")

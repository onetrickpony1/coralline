# Where JASP keeps its R packages: Modules/module_libs (one library per module) and Modules/binary_pkgs (the packages
# those libraries use, and the modules' forms). CORALLINE_MODULE_LIBS and JASP_MODULES name them; when they are
# not set, they are found above R's own folder, as every JASP has them there: the Flatpak's R is in <app>/lib64/R, the
# Windows one in <JASP>/R and the macOS one in JASP.app/Contents/Frameworks/R.framework/Versions/<v>/Resources.
jaspModulesDir <- function(start = R.home()) {
  d <- normalizePath(start, winslash = "/", mustWork = FALSE)
  repeat {
    m <- file.path(d, "Modules")
    if (dir.exists(file.path(m, "module_libs"))) return(m)
    up <- dirname(d)
    if (identical(up, d)) return(NA_character_)
    d <- up
  }
}
jaspModuleLibs <- function() {
  e <- Sys.getenv("CORALLINE_MODULE_LIBS")
  if (nzchar(e)) e else file.path(jaspModulesDir(), "module_libs")
}
jaspBinaryPkgs <- function() {
  e <- Sys.getenv("JASP_MODULES")
  if (nzchar(e)) e else file.path(jaspModulesDir(), "binary_pkgs")
}

# The packages a rerun needs besides the module's own: figures.R, readjasp.R and apastyle.R use them
jaspRerunPackages <- c("jaspTools", "jaspBase", "jaspGraphs", "ggplot2", "systemfonts", "ragg", "png", "jsonlite", "RSQLite", "DBI",
  "ggrepel", "fontLiberation", "processx", "ps")
# The package libraries for a rerun of `module`'s analyses ("" for none), in the order R searches them.
# Linux and macOS: module_libs/<module> holds (links to) every package the module uses, so all of module_libs, the
# module's own first, as JASP starts an engine per module and modules bundle other versions of each other.
# Windows (JASP 0.98.8 and later): module_libs/<module> holds only the module and the JASP modules it imports; every
# other package is a one-package library binary_pkgs/<hash>/<package>, listed per module in
# manifests/<module>_manifest.json ("<hash> => <package>_<version>"). Like JASP (DynamicModule::getLibPathsToUse):
# module_libs/<module>, then its manifest's folders in order. Then, for each package of `need` still missing, the first
# module whose manifest has it (`donors` first, then every module in name order), with its whole manifest, so the
# package comes with the versions of its own dependencies it was built with. No single module has them all in every
# JASP (0.98.8's jaspClassicalTests lacks jaspTools, RSQLite and DBI). R's own library comes last by itself.
jaspLibPaths <- function(moduleLibs, module = "", donors = "jaspClassicalTests", need = jaspRerunPackages) {
  if (!jaspNestedLayout(moduleLibs)) {
    libs <- list.dirs(moduleLibs, recursive = FALSE)
    own <- file.path(moduleLibs, module)
    return(if (nzchar(module) && dir.exists(own)) c(own, setdiff(libs, own)) else libs)
  }
  modules <- dirname(moduleLibs)
  # a module's libraries: its own folder, then its manifest's one-package libraries, with the packages each holds
  seen <- new.env()
  manifest <- function(m) if (!is.null(seen[[m]])) seen[[m]] else (seen[[m]] <- readManifest(m))
  readManifest <- function(m) {
    f <- file.path(modules, "manifests", paste0(m, "_manifest.json"))
    # (read without jsonlite, which is one of the packages these paths lead to)
    text <- if (file.exists(f)) tryCatch(readLines(f, warn = FALSE, encoding = "UTF-8"), error = function(e) character()) else character()
    hashes <- regmatches(text, regexpr("[0-9a-fA-F]{64}(?=\\s*=>)", text, perl = TRUE))
    dirs <- file.path(modules, "binary_pkgs", hashes)
    # as JASP: a folder that exists, isn't itself a package and holds one package
    dirs <- Filter(function(d) dir.exists(d) && !file.exists(file.path(d, "DESCRIPTION")) && length(list.dirs(d, recursive = FALSE)) == 1, dirs)
    own <- file.path(moduleLibs, m)
    dirs <- c(if (dir.exists(own)) own, dirs)
    list(dirs = dirs, packages = unique(unlist(lapply(dirs, function(d) basename(list.dirs(d, recursive = FALSE))))))
  }
  paths <- character(); have <- character()
  add <- function(m) { x <- manifest(m); paths <<- c(paths, x$dirs); have <<- union(have, x$packages) }
  if (nzchar(module)) add(module)
  candidates <- unique(c(donors, sub("_manifest\\.json$", "", sort(list.files(file.path(modules, "manifests"), pattern = "_manifest\\.json$")))))
  for (p in need) {
    if (p %in% have) next
    for (m in setdiff(candidates, module)) {
      x <- manifest(m)
      if (p %in% x$packages) { add(m); break }
    }
  }
  unique(paths)
}
# Whether JASP keeps its packages the Windows way (one-package libraries under binary_pkgs, found through manifests)
jaspNestedLayout <- function(moduleLibs) {
  manifests <- list.files(file.path(dirname(moduleLibs), "manifests"), pattern = "_manifest\\.json$")
  mods <- sub("_manifest\\.json$", "", manifests)
  length(mods) > 0 && !any(dir.exists(file.path(moduleLibs, mods, "jaspBase")))
}
# The module folders jaspTools reads the analyses' forms from: module_libs/<module>/<module>
jaspModuleDirs <- function(libs, moduleLibs) {
  mods <- libs[basename(dirname(libs)) == basename(moduleLibs)]
  file.path(mods, basename(mods))
}

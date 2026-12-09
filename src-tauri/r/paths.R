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

# The package libraries for a rerun of `module`'s analyses ("" for none), in the order R searches them.
# Linux and macOS: module_libs/<module> holds (links to) every package the module uses, so all of module_libs, the
# module's own first, as JASP starts an engine per module and modules bundle other versions of each other.
# Windows (JASP 0.98.8 and later): module_libs/<module> holds only the module and the JASP modules it imports; every
# other package is a one-package library binary_pkgs/<hash>/<package>, listed per module in
# manifests/<module>_manifest.json ("<hash> => <package>_<version>"). Like JASP (DynamicModule::getLibPathsToUse):
# module_libs/<module>, then its manifest's folders in order, then those of `donor`, a module whose manifest has
# everything the rerun itself needs (jaspTools, RSQLite, png, ggrepel), for what the module lacks. R's own library
# comes last by itself.
jaspLibPaths <- function(moduleLibs, module = "", donor = "jaspClassicalTests") {
  modules <- dirname(moduleLibs)
  manifest <- function(m) {
    f <- file.path(modules, "manifests", paste0(m, "_manifest.json"))
    if (!file.exists(f)) return(NULL)
    # (read without jsonlite, which is one of the packages these paths lead to)
    text <- tryCatch(readLines(f, warn = FALSE, encoding = "UTF-8"), error = function(e) character())
    hashes <- regmatches(text, regexpr("[0-9a-fA-F]{64}(?=\\s*=>)", text, perl = TRUE))
    dirs <- file.path(modules, "binary_pkgs", hashes)
    # as JASP: a folder that exists, isn't itself a package and holds one package
    Filter(function(d) dir.exists(d) && !file.exists(file.path(d, "DESCRIPTION")) && length(list.dirs(d, recursive = FALSE)) == 1, dirs)
  }
  if (jaspNestedLayout(moduleLibs, donor)) {
    paths <- character()
    for (m in unique(c(module[nzchar(module)], donor))) paths <- c(paths, file.path(moduleLibs, m), manifest(m))
    return(unique(Filter(dir.exists, paths)))
  }
  libs <- list.dirs(moduleLibs, recursive = FALSE)
  own <- file.path(moduleLibs, module)
  if (nzchar(module) && dir.exists(own)) c(own, setdiff(libs, own)) else libs
}
# Whether JASP keeps its packages the Windows way (one-package libraries under binary_pkgs, found through manifests)
jaspNestedLayout <- function(moduleLibs, donor = "jaspClassicalTests") {
  !dir.exists(file.path(moduleLibs, donor, "jaspBase")) && file.exists(file.path(dirname(moduleLibs), "manifests", paste0(donor, "_manifest.json")))
}
# The module folders jaspTools reads the analyses' forms from: module_libs/<module>/<module>
jaspModuleDirs <- function(libs, moduleLibs) {
  mods <- libs[basename(dirname(libs)) == basename(moduleLibs)]
  file.path(mods, basename(mods))
}

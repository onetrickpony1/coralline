# Where JASP keeps its R packages: Modules/module_libs (one library per module) and Modules/binary_pkgs (the packages
# those libraries link to, and the modules' forms). CORALLINE_MODULE_LIBS and JASP_MODULES name them; when they are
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

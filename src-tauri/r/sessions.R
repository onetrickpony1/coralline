# R sessions side by side (figures.R: one per module of a file), with processx, which JASP bundles with its modules on
# every system (parallel's forks don't exist on Windows). processx starts each session in a session of its own
# (setsid), so it leaves the process group Coralline stops when a run takes too long: each session's process id is
# written to `pidFile` (one per line), and Coralline stops those groups too (runner.rs). On Unix processx's
# supervisor also stops them when this R ends. Returns the sessions (a session that couldn't be started: its args).
startSessions <- function(rscript, argsList, pidFile) {
  unix <- .Platform$OS.type == "unix"
  lapply(argsList, function(a) {
    p <- tryCatch(processx::process$new(rscript, a, stdout = "", stderr = "", supervise = unix,
      cleanup_tree = requireNamespace("ps", quietly = TRUE), windows_hide_window = TRUE), error = function(e) NULL)
    if (is.null(p)) return(a)
    # at once, as it starts (cat opens, writes and closes the file: nothing waits in a buffer)
    cat(p$get_pid(), "\n", file = pidFile, sep = "", append = TRUE)
    p
  })
}

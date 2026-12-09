# Tests for sessions.R: R sessions started side by side can be stopped with the run (Unix: macOS and the Flatpak).
# Run with JASP's R, from src-tauri/r:
#   flatpak run --command=Rscript --filesystem="$PWD" org.jaspstats.JASP test-sessions.R
source("paths.R"); libs <- list.dirs(jaspModuleLibs(), recursive = FALSE); .libPaths(c(libs, .libPaths()))
source("sessions.R")
check <- function(got, want, what) if (!identical(got, want)) { cat("FAIL", what, "\n  got: ", deparse(got), "\n  want:", deparse(want), "\n"); failed <<- failed + 1 }
failed <- 0
if (.Platform$OS.type != "unix") { cat("SKIPPED: Unix only (Windows stops the sessions with a Job Object)\n"); quit(status = 0) }
rscript <- file.path(R.home("bin"), "Rscript")
alive <- function(pid) isTRUE(tools::pskill(pid, 0L)) && !any(grepl(") Z ", tryCatch(readLines(sprintf("/proc/%d/stat", pid), warn = FALSE), error = function(e) "")))
waitGone <- function(pids) { for (i in 1:50) { if (!any(vapply(pids, alive, FALSE))) return(TRUE); Sys.sleep(0.1) }; FALSE }
# a process's group: from /proc (Linux), else from ps (macOS)
group <- function(pid) { s <- tryCatch(readLines(sprintf("/proc/%d/stat", pid), warn = FALSE), error = function(e) NA_character_)
  if (is.na(s[1])) as.integer(trimws(system(sprintf("ps -o pgid= -p %d", pid), intern = TRUE))) else as.integer(strsplit(sub("^.*\\) ", "", s), " ")[[1]][3]) }
# kill(-group, SIGKILL), as Runner::stop does (tools::pskill takes no group)
killGroup <- function(pid) system(sprintf("kill -9 -- -%d", pid))
dir <- tempfile("sessions ħ "); dir.create(dir)
pidFile <- file.path(dir, "sessions.pid")

## 1. Each session's process id is written down, and each session leads a process group of its own (processx's
##    setsid), which is why Coralline stops those groups by these ids
s <- startSessions(rscript, list(c("-e", "Sys.sleep(60)"), c("-e", "Sys.sleep(60)")), pidFile)
pids <- as.integer(readLines(pidFile))
check(sort(pids), sort(vapply(s, function(p) p$get_pid(), 0L)), "every session's id in the file")
check(vapply(pids, group, 0L) == pids, c(TRUE, TRUE), "each session leads its own process group")
## 2. Stopping those groups, as Coralline's Runner::stop does, ends the sessions
for (p in pids) killGroup(p)
check(waitGone(pids), TRUE, "the groups killed: the sessions are gone")

## 3. An R that started sessions and is killed (as on a time-out) takes them with it (processx's supervisor)
unlink(pidFile)
parent <- processx::process$new(rscript, c("-e", sprintf('.libPaths(%s); source("sessions.R"); invisible(startSessions("%s", list(c("-e", "Sys.sleep(60)")), "%s")); Sys.sleep(60)',
  paste(deparse(.libPaths()), collapse = ""), rscript, pidFile)), wd = getwd(), stdout = "", stderr = "")
for (i in 1:100) { if (file.exists(pidFile) && length(readLines(pidFile))) break; Sys.sleep(0.1) }
child <- as.integer(readLines(pidFile))
check(length(child), 1L, "the parent started its session")
invisible(parent$kill())
check(waitGone(child), TRUE, "the parent killed: its session stops too")

unlink(dir, recursive = TRUE)
if (failed) { cat(failed, "failed\n"); quit(status = 1) } else cat("all passed\n")

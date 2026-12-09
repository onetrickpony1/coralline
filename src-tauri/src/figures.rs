//! Plots as APA figures: reruns a file's analyses in JASP's own R (`r/figures.R`) and reads back what it drew:
//! one PNG per plot (returned as a data URI), its size and facts, and the rerun's results so the caller can check
//! them against the file before trusting the pictures. Only JASP's Flatpak on Linux is supported so far; `Runner`
//! holds what differs between systems, with stubs for Windows and macOS.
use std::path::{Path, PathBuf};
use std::process::Command;

const SCRIPTS: [(&str, &str); 5] = [
    ("figures.R", include_str!("../r/figures.R")),
    ("paths.R", include_str!("../r/paths.R")),
    ("engine.R", include_str!("../r/engine.R")),
    ("readjasp.R", include_str!("../r/readjasp.R")),
    ("apastyle.R", include_str!("../r/apastyle.R")),
];

#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error("JASP isn't installed on this computer in a way Coralline can use yet (on Linux it needs JASP's Flatpak)")]
    NoJasp,
    #[error("{0}")]
    Io(#[from] std::io::Error),
    #[error("{0}: {1}")]
    Work(&'static str, std::io::Error),
    #[error("couldn't start JASP's R ({0}): {1}")]
    Start(String, std::io::Error),
    #[error("JASP's R stopped: {0}")]
    R(String),
    #[error("{0}")]
    File(#[from] crate::jasp::Error),
    #[error("couldn't read what JASP's R wrote: {0}")]
    Json(#[from] serde_json::Error),
}

/// Where Coralline keeps its working files (the R scripts, a copy of jaspTools, the pictures)
pub fn work_dir() -> PathBuf {
    crate::jasp::cache_dir().join("figures")
}

/// Whether this computer has a JASP that Coralline can redraw plots with
pub fn available() -> bool {
    Runner::find().is_some()
}

/// Noto Sans (SIL Open Font License, licence alongside in `fonts/`), cut down to Latin, Greek, Cyrillic, punctuation,
/// super- and subscripts, arrows and maths (docs/DEVELOPMENT.md): on a computer without Liberation Sans, apastyle.R
/// registers JASP's own copy (the R package fontLiberation) and lets this draw the few characters Liberation Sans
/// lacks, so the figures don't depend on each system's fallback fonts. JASP's Flatpak has both and keeps its own.
const FONTS: [(&str, &[u8]); 3] = [
    ("NotoSans-Regular.ttf", include_bytes!("../fonts/NotoSans-Regular.ttf")),
    ("NotoSans-Bold.ttf", include_bytes!("../fonts/NotoSans-Bold.ttf")),
    ("NotoSans-Italic.ttf", include_bytes!("../fonts/NotoSans-Italic.ttf")),
];

/// How to start JASP's R on this computer: the program, the arguments that come before figures.R's own, and the
/// environment R gets (on top of each run's own: `TMPDIR`, `CORALLINE_FONTS`, and `R_LIBS_USER`, `R_PROFILE_USER` and
/// `R_ENVIRON_USER` set to a file that doesn't exist, plus empty `R_LIBS` and `R_LIBS_SITE` outside the Flatpak, so
/// the user's own R set-up stays out). figures.R reads
/// `CORALLINE_MODULE_LIBS` (JASP's `Modules/module_libs`) and `JASP_MODULES` (`Modules/binary_pkgs`), and finds
/// both above R's own folder when they aren't set (r/paths.R).
#[derive(Debug, Clone)]
pub(crate) struct Runner {
    program: std::ffi::OsString,
    args: Vec<std::ffi::OsString>,
    env: Vec<(std::ffi::OsString, std::ffi::OsString)>,
    sandbox: Sandbox,
}

#[derive(Debug, Clone, PartialEq)]
enum Sandbox {
    /// R runs as a child of Coralline (Windows, macOS): the environment is set on the process, R gets its own process
    /// group (Unix) or no console window (Windows), and a run that takes too long is stopped with all its children.
    None,
    /// JASP's Flatpak (Linux): the environment goes in as `--env=` options, the work folder is shared with
    /// `--filesystem=`, and `--die-with-parent` ends the sandbox, with every R in it, when its process is killed.
    Flatpak { app: &'static str },
}

impl Runner {
    /// The JASP this computer has, or None when there's none Coralline can use
    fn find() -> Option<Runner> {
        if cfg!(target_os = "linux") {
            return Runner::flatpak();
        }
        if cfg!(windows) {
            return Runner::windows();
        }
        if cfg!(target_os = "macos") {
            return Runner::macos();
        }
        None
    }

    /// JASP's Flatpak, installed for the user or the whole system
    fn flatpak() -> Option<Runner> {
        let app = "org.jaspstats.JASP";
        let ok = Command::new("flatpak").args(["info", app]).output().map(|o| o.status.success()).unwrap_or(false);
        ok.then(|| Runner {
            program: "flatpak".into(),
            args: ["run", "--die-with-parent", "--env=LC_ALL=C.UTF-8", "--command=Rscript"].iter().map(Into::into).collect(),
            env: Vec::new(),
            sandbox: Sandbox::Flatpak { app },
        })
    }

    /// JASP on Windows: not supported yet. To fill in: find JASP's folder `<J>` (the one holding JASPDesktop.exe: the
    /// MSI's `JASP.Document\shell\open\command`, an MSIX package's install location, or a zip folder the user picks;
    /// JASP 0.98.8 or later, whose `Modules\manifests` paths.R reads), then `program` = `<J>\R\bin\x64\Rscript.exe`
    /// (not `R\bin\Rscript.exe`, a launcher that starts that one as a child), and `env` = `R_HOME` and `RHOME` =
    /// `<J>\R`, `TZDIR` = `<J>\R\share\zoneinfo`, `JAGS_HOME` = `<J>\R\opt\jags\`, `JASP_MODULES` =
    /// `<J>\Modules\binary_pkgs`, `CORALLINE_MODULE_LIBS` = `<J>\Modules\module_libs`, `JASP_VERSION` when known.
    /// `command` already adds no console window and the user-R variables; `stop` kills the tree with taskkill (a Job
    /// Object with kill-on-close would also cover Coralline crashing).
    fn windows() -> Option<Runner> {
        None
    }

    /// JASP on macOS: not supported yet. To fill in: find `JASP.app` (`/Applications`, `~/Applications`, or by its
    /// bundle id `org.jaspstats.jasp` through `mdfind`; the newest `CFBundleVersion`), `<R>` = the canonical path of
    /// `Contents/Frameworks/R.framework/Versions/<4.5-arm64 or 4.5-x86_64>/Resources`, then `program` =
    /// `<R>/bin/Rscript` and `env` = `RHOME`, `R_HOME` and `JASP_R_HOME` = `<R>` (without them Rscript runs a CRAN R
    /// or fails), `LANG` and `LC_ALL` = `en_US.UTF-8`, `TZDIR` = `<R>/share/zoneinfo`, `JAGS_HOME` =
    /// `<R>/opt/jags/lib/JAGS/`, `JASP_MODULES` = `Contents/Modules/binary_pkgs`, `CORALLINE_MODULE_LIBS` =
    /// `Contents/Modules/module_libs`, `JASP_VERSION` from Info.plist. `command` and `stop` already use a process group.
    fn macos() -> Option<Runner> {
        None
    }

    /// The command for one run: `script_args` after figures.R's path, `temp` as R's temporary folder (None: R's
    /// default), `fonts` as the folder of `FONTS`
    fn command(&self, work: &Path, temp: Option<&Path>, fonts: &Path, script_args: &[&std::ffi::OsStr]) -> Command {
        let mut command = Command::new(&self.program);
        command.args(&self.args);
        let mut env = self.env.clone();
        if let Some(temp) = temp {
            env.push(("TMPDIR".into(), temp.into()));
        }
        env.push(("CORALLINE_FONTS".into(), fonts.into()));
        // the user's own R set-up stays out (a CRAN R's library, ~/.Rprofile, ~/.Renviron): files that don't exist
        let none = work.join("no-user-r");
        for name in ["R_LIBS_USER", "R_PROFILE_USER", "R_ENVIRON_USER"] {
            env.push((name.into(), none.clone().into()));
        }
        if self.sandbox == Sandbox::None {
            for name in ["R_LIBS", "R_LIBS_SITE"] {
                env.push((name.into(), "".into()));
            }
        }
        match &self.sandbox {
            Sandbox::Flatpak { app } => {
                for (name, value) in &env {
                    command.arg(env_arg(name, value));
                }
                command.arg(filesystem_arg(work));
                command.arg(app);
            }
            Sandbox::None => {
                command.envs(env);
                #[cfg(unix)]
                std::os::unix::process::CommandExt::process_group(&mut command, 0);
                #[cfg(windows)]
                std::os::windows::process::CommandExt::creation_flags(&mut command, CREATE_NO_WINDOW);
            }
        }
        command.args(script_args);
        command
    }

    /// Stops a run and everything it started. Flatpak: killing its process ends the sandbox (`--die-with-parent`).
    /// Otherwise R's process group on Unix (figures.R starts an R per module), and on Windows the whole tree with
    /// taskkill, as Rscript.exe starts R.exe as a child that killing Rscript.exe alone leaves running.
    fn stop(&self, child: &mut std::process::Child) {
        if self.sandbox == Sandbox::None {
            #[cfg(unix)]
            if let Ok(group) = libc::pid_t::try_from(child.id()) {
                // SAFETY: kill() with a negative pid signals that process group, the one R was put in at its start
                unsafe { libc::kill(-group, libc::SIGKILL) };
            }
            #[cfg(windows)]
            {
                use std::os::windows::process::CommandExt;
                let _ = Command::new("taskkill")
                    .args(["/T", "/F", "/PID", &child.id().to_string()])
                    .stdout(std::process::Stdio::null())
                    .stderr(std::process::Stdio::null())
                    .creation_flags(CREATE_NO_WINDOW)
                    .status();
            }
        }
        let _ = child.kill();
        let _ = child.wait();
    }
}

/// Windows: start a console program (Rscript.exe, taskkill) without opening a console window
#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// Reruns the file's analyses and draws their plots. Returns figures.json with each picture as `src` (a data
/// URI), plus `rerun`: the rerun's results, one entry per analysis.
pub fn render(jasp: &Path) -> Result<serde_json::Value, Error> {
    crate::jasp::read_path(jasp)?; // the same check as opening a file: a .jasp with results, else a clear message
    let runner = Runner::find().ok_or(Error::NoJasp)?;
    render_with(jasp, &runner, &work_dir(), RUN_LIMIT)
}

/// `render` with a given way to start JASP's R, work folder and time limit (the tests pass stand-ins)
fn render_with(jasp: &Path, runner: &Runner, work: &Path, limit: std::time::Duration) -> Result<serde_json::Value, Error> {
    clear_leftovers(work);
    let scripts = work.join("r");
    let fonts = work.join("fonts");
    // one output folder per run, so runs at the same time (two windows, two files) don't clear each other's pictures
    static RUNS: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);
    let run = format!("{}-{}", std::process::id(), RUNS.fetch_add(1, std::sync::atomic::Ordering::Relaxed));
    let out = work.join(format!("out-{run}"));
    let workplace = "couldn't write Coralline's work folder for figures";
    std::fs::create_dir_all(&scripts).map_err(|e| Error::Work(workplace, e))?;
    std::fs::create_dir_all(&fonts).map_err(|e| Error::Work(workplace, e))?;
    let files = SCRIPTS.iter().map(|(name, text)| (scripts.join(name), text.as_bytes())).chain(FONTS.iter().map(|(name, bytes)| (fonts.join(name), *bytes)));
    for (path, bytes) in files {
        if std::fs::read(&path).map(|old| old != bytes).unwrap_or(true) {
            std::fs::write(&path, bytes).map_err(|e| Error::Work(workplace, e))?;
        }
    }
    // a copy of the file inside the work folder, so JASP's sandbox only needs access to that one folder
    let input = work.join(format!("input-{run}.jasp"));
    let log = work.join(format!("log-{run}.txt"));
    // R's own temporary files (it unpacks the data there) go in the work folder too, not in /tmp
    let temp = work.join(format!("tmp-{run}"));
    // JASP's R unpacks the file without limits, and reads some of it with libarchive, which also takes a tar or
    // compressed stream hidden in front of the zip. So R gets a fresh zip that Coralline writes itself from the
    // entries it read within its limits, never the file as it is.
    let result = crate::jasp::rewrite(jasp, &input)
        .map_err(Error::from)
        .and_then(|()| std::fs::create_dir_all(&temp).map_err(|e| Error::Work(workplace, e)))
        // the analyses not to rerun, for figures.R (in the out folder, which every R session of the run shares),
        // from the copy R gets
        .and_then(|()| {
            std::fs::create_dir_all(&out).map_err(|e| Error::Work(workplace, e))?;
            let skip: Vec<String> = skipped_analyses(&input).iter().map(usize::to_string).collect();
            std::fs::write(out.join("skip.txt"), skip.join("\n")).map_err(|e| Error::Work(workplace, e))
        })
        .and_then(|()| run_r(runner, limit, work, &scripts, &fonts, &input, &log, &temp, &out));
    // checked against the copy that was rerun, not the file as it is now: JASP may have saved it during the run
    let figures = result.and_then(|()| collect(&input, &out));
    let _ = std::fs::remove_dir_all(&out);
    let _ = std::fs::remove_dir_all(&temp);
    let _ = std::fs::remove_file(&input);
    let _ = std::fs::remove_file(&log);
    figures
}

/// Removes what runs that were stopped (the app closed, the computer slept) left behind: files of a run are named
/// out-*, input-*, log-* and tmp-*, and anything of those older than a day can't belong to a run still going.
fn clear_leftovers(work: &Path) {
    let Ok(entries) = std::fs::read_dir(work) else { return };
    let day = std::time::Duration::from_secs(24 * 60 * 60);
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        let ours = ["out-", "input-", "log-", "tmp-"].iter().any(|p| name.starts_with(p)) || name == "out" || name == "input.jasp";
        let old = entry.metadata().and_then(|m| m.modified()).ok().and_then(|t| t.elapsed().ok()).is_some_and(|age| age > day);
        if ours && (old || name == "out" || name == "input.jasp") {
            let path = entry.path();
            let _ = if path.is_dir() { std::fs::remove_dir_all(&path) } else { std::fs::remove_file(&path) };
        }
    }
}

/// Longest a whole file may take. figures.R stops each analysis after 3 minutes, but R can't stop code that is
/// busy inside a compiled library, so the app stops the whole run here instead of waiting for ever.
const RUN_LIMIT: std::time::Duration = std::time::Duration::from_secs(30 * 60);

#[allow(clippy::too_many_arguments)]
fn run_r(runner: &Runner, limit: std::time::Duration, work: &Path, scripts: &Path, fonts: &Path, input: &Path, log: &Path, temp: &Path, out: &Path) -> Result<(), Error> {
    let script = scripts.join("figures.R");
    // R refuses to start with a temporary folder whose path has a space ("'R_TempDir' contains space"); then R keeps
    // its default, inside the sandbox for the Flatpak. (R on Windows first tries the folder's short 8.3 name.)
    let temp = if cfg!(windows) || !has_space(temp) { Some(temp) } else { None };
    let mut command = runner.command(work, temp, fonts, &[script.as_os_str(), input.as_os_str(), out.as_os_str(), work.as_os_str()]);
    // R's messages go to a file: a pipe nobody reads while we wait could fill up and stall R
    let messages = std::fs::File::create(log).map_err(|e| Error::Work("couldn't write Coralline's work folder for figures", e))?;
    command.stdout(std::process::Stdio::null()).stderr(messages);
    let mut child = command.spawn().map_err(|e| Error::Start(runner.program.to_string_lossy().into_owned(), e))?;
    let began = std::time::Instant::now();
    let status = loop {
        if let Some(status) = child.try_wait()? {
            break status;
        }
        if began.elapsed() > limit {
            runner.stop(&mut child);
            return Err(Error::R(format!("it took longer than {} minutes, so Coralline stopped it", limit.as_secs() / 60)));
        }
        std::thread::sleep(std::time::Duration::from_millis(200));
    };
    let read_log = || String::from_utf8_lossy(&std::fs::read(log).unwrap_or_default()).into_owned();
    if !status.success() {
        #[cfg(unix)]
        let signal = std::os::unix::process::ExitStatusExt::signal(&status);
        #[cfg(not(unix))]
        let signal = None;
        return Err(Error::R(failure(status.code(), signal, &read_log())));
    }
    if !out.join("figures.json").is_file() {
        let detail = messages_shown(&read_log());
        let detail = if detail.is_empty() { String::new() } else { format!("\n{detail}") };
        return Err(Error::R(format!("R finished without writing its results (figures.json){detail}")));
    }
    Ok(())
}

/// Whether a path has a space in it (R takes no temporary folder with one), whatever its encoding
fn has_space(path: &Path) -> bool {
    #[cfg(unix)]
    return std::os::unix::ffi::OsStrExt::as_bytes(path.as_os_str()).contains(&b' ');
    #[cfg(windows)]
    return std::os::windows::ffi::OsStrExt::encode_wide(path.as_os_str()).any(|c| c == u16::from(b' '));
    #[cfg(not(any(unix, windows)))]
    return path.to_string_lossy().contains(' ');
}

/// An `--env=NAME=VALUE` option for Flatpak, with the value (a path) passed as bytes like `filesystem_arg`
fn env_arg(name: &std::ffi::OsStr, value: &std::ffi::OsStr) -> std::ffi::OsString {
    let mut arg = std::ffi::OsString::from("--env=");
    arg.push(name);
    arg.push("=");
    arg.push(value);
    arg
}

/// The `--filesystem` option that shares the work folder with JASP's sandbox. Flatpak reads anything after a `:` as
/// a mode (`:ro`, `:create`) and takes `\` as an escape, so both are escaped; the path is passed as bytes, so a
/// folder name that isn't UTF-8 still arrives as it is.
fn filesystem_arg(work: &Path) -> std::ffi::OsString {
    let mut arg = std::ffi::OsString::from("--filesystem=");
    #[cfg(unix)]
    {
        use std::os::unix::ffi::{OsStrExt, OsStringExt};
        let mut bytes = arg.into_vec();
        for &b in work.as_os_str().as_bytes() {
            if b == b'\\' || b == b':' {
                bytes.push(b'\\');
            }
            bytes.push(b);
        }
        arg = std::ffi::OsString::from_vec(bytes);
    }
    #[cfg(not(unix))]
    arg.push(work.to_string_lossy().replace('\\', "\\\\").replace(':', "\\:"));
    arg
}

/// At most this many of R's last message lines are shown, each cut at `LINE_LIMIT` characters: enough for R's error,
/// not a whole log in the window.
const SHOWN_LINES: usize = 8;
const LINE_LIMIT: usize = 300;

/// Why a run that ended badly ended, in words: R's own error when it wrote one, else what the exit status says
/// (a signal, or exit code 137 from Flatpak's sandbox for a killed R, usually means the computer ran out of memory).
fn failure(code: Option<i32>, signal: Option<i32>, log: &str) -> String {
    let lower = log.to_lowercase();
    let detail = messages_shown(log);
    let killed = signal == Some(9) || code == Some(137);
    let cause = if lower.contains("cannot allocate") || lower.contains("out of memory") {
        Some("R ran out of memory. Close other programs and try again.".to_string())
    } else if lower.contains("org.jaspstats.jasp") && lower.contains("not installed") {
        Some("JASP's Flatpak isn't installed for this user or system.".to_string())
    } else if killed {
        Some("R was killed (signal 9), most often because the computer ran out of memory. Close other programs and try again.".to_string())
    } else if let Some(s) = signal {
        Some(format!("R was stopped by signal {s}."))
    } else if detail.is_empty() {
        Some(match code {
            Some(c) => format!("R ended with exit code {c} and no message."),
            None => "R ended with no exit code and no message.".to_string(),
        })
    } else {
        None
    };
    match (cause, detail.is_empty()) {
        (Some(c), true) => c,
        (Some(c), false) => format!("{c}\n{detail}"),
        (None, _) => detail,
    }
}

/// The part of R's messages worth showing: from R's last error on (or the last lines when there is none), without
/// the locale warnings JASP's R prints at every start and R's closing "Execution halted"; at most `SHOWN_LINES`
/// lines of at most `LINE_LIMIT` characters.
fn messages_shown(log: &str) -> String {
    let noise = |l: &str| {
        let t = l.trim();
        t.is_empty()
            || t.starts_with("During startup - Warning message")
            || (t.contains("Setting LC_") && t.contains("failed"))
            || t.contains("setlocale")
            || t == "Execution halted"
    };
    let lines: Vec<&str> = log.lines().filter(|l| !noise(l)).collect();
    let from = lines.iter().rposition(|l| l.starts_with("Error")).unwrap_or(lines.len().saturating_sub(SHOWN_LINES));
    let mut shown: Vec<String> = lines[from..]
        .iter()
        .take(SHOWN_LINES)
        .map(|l| if l.chars().count() > LINE_LIMIT { format!("{}...", l.chars().take(LINE_LIMIT).collect::<String>()) } else { l.to_string() })
        .collect();
    if lines.len() - from > SHOWN_LINES {
        shown.push("...".into());
    }
    shown.join("\n")
}

fn collect(jasp: &Path, out: &Path) -> Result<serde_json::Value, Error> {
    let read = |name: &str| std::fs::read_to_string(out.join(name)).map_err(|e| Error::Work("couldn't read what JASP's R wrote", e));
    let mut figures: serde_json::Value = serde_json::from_str(&read("figures.json")?)?;
    if let Some(list) = figures.get_mut("figures").and_then(|f| f.as_array_mut()) {
        for figure in list {
            if let Some(png) = figure.get("png").and_then(|p| p.as_str()).map(String::from) {
                let bytes = std::fs::read(out.join(&png)).map_err(|e| Error::Work("couldn't read a picture JASP's R drew", e))?;
                figure["src"] = serde_json::Value::String(format!("data:image/png;base64,{}", base64(&bytes)));
            }
        }
    }
    figures["rerun"] = serde_json::from_str(&read("rerun.json")?)?;
    add_originals(jasp, &mut figures);
    add_trust(jasp, &mut figures);
    Ok(figures)
}

/// Marks each figure `trusted` when its analysis's rerun reproduced every table the file saved (all values equal,
/// up to rounding in the last digits). Otherwise `trusted` is false and `why` says what differed: the caller then
/// shows JASP's own picture. An analysis without tables can't be checked, so its figures aren't trusted either.
fn add_trust(jasp: &Path, figures: &mut serde_json::Value) {
    let saved = saved_analyses(jasp);
    let rerun = figures.get("rerun").cloned().unwrap_or_default();
    let analyses = figures.get("analyses").cloned().unwrap_or_default();
    let Some(list) = figures.get_mut("figures").and_then(|f| f.as_array_mut()) else { return };
    for figure in list {
        let index = figure.get("analysis").and_then(|a| a.as_u64()).unwrap_or(0) as usize;
        let before = saved.get("analyses").and_then(|a| a.get(index.wrapping_sub(1))).and_then(|a| a.get("results"));
        let after = rerun.get(index.wrapping_sub(1)).filter(|r| !r.is_null());
        let status = analyses.get(index.wrapping_sub(1)).and_then(|a| a.get("status")).and_then(|s| s.as_str()).unwrap_or("");
        let saved_analysis = saved.get("analyses").and_then(|a| a.get(index.wrapping_sub(1)));
        let plot = figure.get("name").and_then(|n| n.as_str()).unwrap_or("");
        // random parts first: such a plot keeps JASP's picture whatever the rerun did (or it wasn't rerun at all)
        let verdict = if let Some(why) = saved_analysis.and_then(|a| random_parts(a, plot)) {
            Err(why)
        } else if figure.get("src").is_none() {
            Err(figure.get("error").and_then(|e| e.as_str()).unwrap_or("the plot wasn't redrawn").to_string())
        } else if status != "complete" {
            Err(format!("the rerun ended with {}", if status.is_empty() { "no status" } else { status }))
        } else {
            // randomised quantile residuals' outlier tables differ in every run: the other plots don't show them
            let quantile = saved_analysis.is_some_and(random_quantile_residuals);
            match (before, after) {
                (Some(b), Some(a)) => same_tables_except(b, a, &|path| quantile && path.to_lowercase().contains("quantileresidual"))
                    .map_err(|why| saved_analysis.and_then(sampled_bayes_factors).unwrap_or(why)),
                _ => Err("the analysis didn't rerun".to_string()),
            }
        };
        figure["trusted"] = serde_json::Value::Bool(verdict.is_ok());
        if let Err(why) = verdict {
            figure["why"] = serde_json::Value::String(why);
        }
    }
}

/// Analyses whose every plot is random: random draws (machine learning, clustering, forecasts, MCMC, bootstrap,
/// networks, simulations). A rerun can't make their pictures trusted, so figures.R doesn't rerun them (`skip.txt`).
/// Named by JASP's analysis functions: every analysis of jaspMachineLearning (`ml...`: random data splits and
/// starts), jaspBain (`Bain...`: sampled Bayes factors) and jaspAudit (`audit...`: sampling), and those listed in
/// `RANDOM_ANALYSES`; any other analysis only when it bootstraps.
fn random_analysis(analysis: &serde_json::Value) -> Option<String> {
    let name = analysis.get("name").and_then(|n| n.as_str()).unwrap_or("");
    let random_kind = ["ml", "Bain", "audit"].iter().any(|p| name.starts_with(p)) || RANDOM_ANALYSES.contains(&name);
    let options = analysis.get("options").and_then(|o| o.as_object());
    // a bootstrap switched on, or chosen as the method for intervals or standard errors (ciMethod,
    // errorCalculationMethod in SEM and PLS-SEM)
    let bootstrap = switched_on(analysis, "bootstrap")
        || options.is_some_and(|o| o.iter().any(|(k, v)| k.to_lowercase().contains("method") && v.as_str().is_some_and(|s| s.to_lowercase().contains("bootstrap"))));
    (random_kind || bootstrap).then(|| "the analysis has random parts, so a rerun draws a slightly different picture".into())
}

/// Analyses outside those modules that draw at random whatever their options: forecasts with simulated intervals
/// (Prophet), MCMC (JAGS, Bayesian state space models), networks (layout and bootstraps), Bayesian process models
/// (MCMC) and Learn Bayes's simulations without a seed. Learn Stats's sampling lessons and Learn Bayes's MCMC set a
/// seed, so they rerun the same. Bayesian contingency tables draw only the log odds ratio plot, from posterior samples
/// (and sample the Bayes factor of an independent multinomial design), so a rerun never matches either.
const RANDOM_ANALYSES: [&str; 10] = [
    "ContingencyTablesBayesian",
    "Prophet",
    "JAGS",
    "bayesianStateSpace",
    "NetworkAnalysis",
    "BayesianNetworkAnalysis",
    "BayesianProcess",
    "LSBuffonsneedlesimulation",
    "LSgameofchance",
    "LSgameofskill",
];

/// Bayesian ANOVAs: BayesFactor samples the Bayes factors of models with several terms (JASP's Singers example gave
/// 167, 157 and 161 in three reruns where the file saved 152.66); a one-factor model is integrated numerically and
/// reruns the same (Pain Thresholds). So they are rerun and checked like any analysis, and only when a table differs
/// and no seed was set (`setSeed`) does the card say why (`sampled_bayes_factors`) instead of naming a number.
const SAMPLED_BAYES_FACTORS: [&str; 3] = ["AnovaBayesian", "AncovaBayesian", "AnovaRepeatedMeasuresBayesian"];

/// The reason a Bayesian ANOVA without a set seed can differ in a rerun, or None for any other analysis
fn sampled_bayes_factors(analysis: &serde_json::Value) -> Option<String> {
    let name = analysis.get("name").and_then(|n| n.as_str()).unwrap_or("");
    let seeded = analysis.get("options").and_then(|o| o.get("setSeed")).and_then(|v| v.as_bool()) == Some(true);
    (SAMPLED_BAYES_FACTORS.contains(&name) && !seeded)
        .then(|| "the analysis samples its Bayes factors without a set seed, so a rerun gives slightly different ones".into())
}

/// Whether an option whose name contains `part` (lower case) is switched on
fn switched_on(analysis: &serde_json::Value, part: &str) -> bool {
    analysis.get("options").and_then(|o| o.as_object()).is_some_and(|o| o.iter().any(|(k, v)| k.to_lowercase().contains(part) && v.as_bool() == Some(true)))
}

/// Quantile residuals of a model of counts or proportions (a GLM's binomial, Bernoulli or Poisson family) are
/// randomised (Dunn and Smyth's method draws a uniform value within each discrete step), so their plots and
/// outlier tables differ in every run, unless the analysis sets a seed (then a rerun draws the same values)
fn random_quantile_residuals(analysis: &serde_json::Value) -> bool {
    let options = analysis.get("options");
    let family = options.and_then(|o| o.get("family")).and_then(|f| f.as_str()).unwrap_or("").to_lowercase();
    let seeded = options.and_then(|o| o.get("setSeed")).and_then(|s| s.as_bool()) == Some(true);
    !seeded && ["binomial", "bernoulli", "poisson"].iter().any(|f| family.contains(f))
}

/// Plots that a rerun can't reproduce exactly even when the tables match: those of random analyses
/// (`random_analysis`), randomised quantile residuals, simulations and Bayes factor robustness curves. Their
/// pictures stay JASP's.
fn random_parts(analysis: &serde_json::Value, plot: &str) -> Option<String> {
    if let Some(why) = random_analysis(analysis) {
        return Some(why);
    }
    let plot = plot.to_lowercase();
    let module = analysis.get("dynamicModule").and_then(|m| m.get("moduleName")).and_then(|m| m.as_str()).unwrap_or("");
    if plot.contains("quantile") && random_quantile_residuals(analysis) {
        Some("quantile residuals of this model are randomised, so a rerun draws different points".into())
    } else if plot.contains("scree") && switched_on(analysis, "parallel") {
        // parallel analysis simulates data, and no saved table holds the simulated points
        Some("the scree plot's parallel analysis is a simulation, so a rerun draws different points".into())
    } else if plot.contains("robustness") {
        Some("robustness curves can differ a little between runs".into())
    } else if plot.contains("forest") {
        Some("redrawn forest plots don't keep JASP's study order yet".into())
    } else if module == "jaspQualityControl" {
        Some("quality control charts get crowded when redrawn with APA text sizes".into())
    } else {
        None
    }
}

/// The analyses figures.R needn't rerun (numbered from 1): every plot of theirs keeps JASP's picture anyway
fn skipped_analyses(jasp: &Path) -> Vec<usize> {
    let saved = saved_analyses(jasp);
    let list = saved.get("analyses").and_then(|a| a.as_array()).map(Vec::as_slice).unwrap_or_default();
    list.iter().enumerate().filter(|(_, a)| random_analysis(a).is_some()).map(|(i, _)| i + 1).collect()
}

/// The file's analyses.json, or null
fn saved_analyses(jasp: &Path) -> serde_json::Value {
    crate::jasp::open_file(jasp)
        .ok()
        .and_then(|f| zip::ZipArchive::new(f).ok())
        .and_then(|mut a| crate::jasp::read_entry(&mut a, "analyses.json").ok().flatten())
        .and_then(|bytes| crate::jasp::parse_results(&bytes).ok())
        .unwrap_or_default()
}

/// Every table (an object with `data` rows and a `schema`) by its key path
fn tables<'a>(value: &'a serde_json::Value, path: String, out: &mut Vec<(String, &'a serde_json::Value)>) {
    match value {
        serde_json::Value::Object(map) => {
            if map.get("data").is_some_and(|d| d.is_array()) && map.contains_key("schema") {
                out.push((path, value));
                return;
            }
            for (key, v) in map {
                tables(v, format!("{path}/{key}"), out);
            }
        }
        serde_json::Value::Array(items) => {
            for (i, v) in items.iter().enumerate() {
                tables(v, format!("{path}/{i}"), out);
            }
        }
        _ => {}
    }
}

fn number(value: &serde_json::Value) -> Option<f64> {
    match value {
        serde_json::Value::Number(n) => n.as_f64(),
        serde_json::Value::String(s) => match s.trim() {
            // JASP writes R's Inf as ∞
            "∞" | "+∞" => Some(f64::INFINITY),
            "-∞" | "−∞" => Some(f64::NEG_INFINITY),
            t => t.parse().ok(),
        },
        _ => None,
    }
}

/// How closely a rerun must reproduce a saved number.
///
/// Analyses fitted by a numerical optimiser (mixed models, SEM, logistic regression and others) stop when the fit
/// improves by less than a small tolerance, so a rerun with another BLAS or R build lands on a slightly different
/// point: derived numbers agree to 5 or 6 significant digits (JASP's Larks and Owls example: a p value of
/// .0017687595 saved and .0017687699 rerun, 5.9e-6 apart relative to its size). The check therefore allows a
/// relative difference of `RELATIVE` (1e-4): over 10 times the noise seen, yet at most one unit in the fourth
/// significant digit (`sf:4`, JASP's most common format) and usually a tenth of one, so an accepted difference can
/// at most tip the rounding of the last digit shown. A real mismatch moves numbers by far more: one changed value in
/// 100 cases shifts a mean or a test statistic by around 1e-2, and a different analysis or option changes them
/// outright.
///
/// Relative differences mean nothing near zero (an estimate of 1e-12 saved and -3e-12 rerun are both zero), so a
/// difference below a hundredth of the last decimal JASP shows (`dp:3` gives 1e-5) is also accepted; without a
/// `dp` format the floor is `ABSOLUTE` (1e-6).
///
/// p values: a statistic that differs by a relative `e` moves ln p by about `2 e |ln p|` (for normal and chi-squared
/// tails, ln p falls with the square of the statistic), so tiny p values differ by much more than `RELATIVE` when
/// the statistic itself agrees well. They are compared on that log scale as well: |ln a - ln b| at most
/// `2 RELATIVE |ln p|`. p values that differ by less than the floor are both shown as < .001 and pass as near zero.
///
/// Counts (columns of JASP's type `integer` holding whole numbers: df, N, frequencies) must match exactly.
///
/// Bayes factors (the fields in `BAYES_FACTOR_FIELDS`, such as BF10 and BFInclusion, but not a log Bayes factor
/// stored under one of those names) of `BF_CAP` (1e10) or more are all the same overwhelming evidence, and past a
/// point R can't hold the odds: a posterior probability that rounds to 1 makes an inclusion Bayes factor infinite,
/// where another run of the same numbers gives 1e14. Two such values, both at the cap or above (infinite included),
/// count as the same; one huge and one ordinary don't.
const RELATIVE: f64 = 1e-4;
const ABSOLUTE: f64 = 1e-6;
const BF_CAP: f64 = 1e10;
/// The table fields that hold Bayes factors, as JASP's analyses name them (checked against the Data Library's tables)
const BAYES_FACTOR_FIELDS: [&str; 20] = [
    "BF", "BF10", "BF01", "BF0+", "BF+0", "BF-0", "BF0-", "BF-+", "BF+-", "BFM", "BFInclusion", "BFincl", "BFu", "BFc",
    "BF[equal]", "BF[greater]", "BF[less]", "bf", "pearsonbf", "kendallbf",
];

/// What a table column says about comparing its numbers: JASP's `type` and `format` for it (from the schema)
#[derive(Clone, Copy, Default, Debug, PartialEq)]
struct Column {
    integer: bool,
    pvalue: bool,
    /// the last decimal JASP shows (`dp:3` gives 0.001)
    unit: Option<f64>,
    /// a Bayes factor column (BF10, BF01, BFInclusion, ...)
    bayes_factor: bool,
}

impl Column {
    fn of(field: Option<&serde_json::Value>) -> Column {
        let Some(field) = field else { return Column::default() };
        let kind = field.get("type").and_then(|t| t.as_str()).unwrap_or("");
        let format = field.get("format").and_then(|f| f.as_str()).unwrap_or("");
        let name = field.get("name").and_then(|n| n.as_str()).unwrap_or("");
        // (a log Bayes factor can be stored under the same name: Log(BF₁₀) in the binomial test)
        let log = field.get("title").and_then(|t| t.as_str()).is_some_and(|t| t.trim_start().to_lowercase().starts_with("log"));
        let bayes_factor = BAYES_FACTOR_FIELDS.contains(&name) && !log;
        Column { bayes_factor, ..Column::from_format(format, kind) }
    }

    fn from_format(format: &str, kind: &str) -> Column {
        let unit = format
            .split(';')
            .find_map(|part| part.trim().strip_prefix("dp:"))
            .and_then(|n| n.trim().parse::<i32>().ok())
            .filter(|n| (0..=15).contains(n))
            .map(|n| 10f64.powi(-n));
        let pvalue = kind == "pvalue" || format.split(';').any(|part| part.trim().starts_with("p:"));
        Column { integer: kind == "integer", pvalue, unit, bayes_factor: false }
    }

    fn same(&self, x: f64, y: f64) -> bool {
        if x.is_nan() || y.is_nan() {
            return x.is_nan() && y.is_nan();
        }
        if x == y {
            return true;
        }
        if self.bayes_factor && x >= BF_CAP && y >= BF_CAP {
            return true;
        }
        if x.is_infinite() || y.is_infinite() {
            return false;
        }
        if self.integer && x.fract() == 0.0 && y.fract() == 0.0 {
            return false;
        }
        let floor = self.unit.map_or(ABSOLUTE, |u| u / 100.0);
        let size = x.abs().max(y.abs());
        if (x - y).abs() <= floor.max(RELATIVE * size) {
            return true;
        }
        if self.pvalue && x > 0.0 && y > 0.0 {
            let (lx, ly) = (x.ln(), y.ln());
            return (lx - ly).abs() <= 2.0 * RELATIVE * lx.abs().max(ly.abs());
        }
        false
    }
}

fn same_value(a: &serde_json::Value, b: &serde_json::Value, column: Column) -> bool {
    match (number(a), number(b)) {
        (Some(x), Some(y)) => column.same(x, y),
        _ => match (a, b) {
            // cells like { format, type, value }: field by field, so 360.0 and 360 are the same number, with the
            // cell's own format for its value
            (serde_json::Value::Object(x), serde_json::Value::Object(y)) => {
                let own = match (x.get("format").and_then(|f| f.as_str()), x.get("type").and_then(|t| t.as_str())) {
                    (None, None) => column,
                    (format, kind) => Column { bayes_factor: column.bayes_factor, ..Column::from_format(format.unwrap_or(""), kind.unwrap_or("")) },
                };
                x.len() == y.len() && x.iter().all(|(k, v)| y.get(k).is_some_and(|w| same_value(v, w, own)))
            }
            (serde_json::Value::Array(x), serde_json::Value::Array(y)) => {
                x.len() == y.len() && x.iter().zip(y).all(|(v, w)| same_value(v, w, column))
            }
            // an empty cell: older JASP saved null, JASP 0.99 writes "" (both show as a blank cell)
            (serde_json::Value::Null, serde_json::Value::String(t)) | (serde_json::Value::String(t), serde_json::Value::Null) => t.is_empty(),
            _ => a == b,
        },
    }
}

#[cfg(test)]
fn same_tables(saved: &serde_json::Value, rerun: &serde_json::Value) -> Result<(), String> {
    same_tables_except(saved, rerun, &|_| false)
}

/// `same_tables`, leaving out the tables whose key path `skip` picks
fn same_tables_except(saved: &serde_json::Value, rerun: &serde_json::Value, skip: &dyn Fn(&str) -> bool) -> Result<(), String> {
    let (mut before, mut after) = (Vec::new(), Vec::new());
    tables(saved, String::new(), &mut before);
    tables(rerun, String::new(), &mut after);
    before.retain(|(path, _)| !skip(path));
    if before.is_empty() {
        return Err("the analysis has no tables to check the rerun against".into());
    }
    let missing = serde_json::Value::String("<missing>".into());
    for (path, table) in &before {
        let Some((_, other)) = after.iter().find(|(p, _)| p == path) else {
            return Err(format!("the rerun has no table {path}"));
        };
        let rows = table["data"].as_array().map(Vec::as_slice).unwrap_or_default();
        let others = other["data"].as_array().map(Vec::as_slice).unwrap_or_default();
        if rows.len() != others.len() {
            return Err(format!("{path}: {} rows saved, {} in the rerun", rows.len(), others.len()));
        }
        let fields = table["schema"]["fields"].as_array().map(Vec::as_slice).unwrap_or_default();
        let column = |key: &str| Column::of(fields.iter().find(|f| f.get("name").and_then(|n| n.as_str()) == Some(key)));
        for (i, (row, again)) in rows.iter().zip(others).enumerate() {
            let (Some(row), Some(again)) = (row.as_object(), again.as_object()) else { continue };
            // "error": the estimated error of a Bayes factor's numerical integration, which varies a little
            // between runs and isn't plotted (the Bayes factors themselves are still compared)
            for key in row.keys().chain(again.keys()).filter(|k| !k.starts_with('.') && *k != "error") {
                let (a, b) = (row.get(key).unwrap_or(&missing), again.get(key).unwrap_or(&missing));
                if !same_value(a, b, column(key)) {
                    return Err(format!("{path}: row {} {key}: {a} saved, {b} in the rerun", i + 1));
                }
            }
        }
    }
    Ok(())
}

/// JASP's own picture of each plot, from the file (`original`, a data URI, with `originalWidthIn`/`HeightIn` at
/// the same scale as the redrawn ones): used when the rerun can't be trusted. A plot the file has but the rerun
/// didn't draw (the analysis failed, or drew a different set) is added with only JASP's picture, so no plot is lost.
fn add_originals(jasp: &Path, figures: &mut serde_json::Value) {
    let Ok(file) = crate::jasp::open_file(jasp) else { return };
    let Ok(mut archive) = zip::ZipArchive::new(file) else { return };
    let analyses: serde_json::Value = match crate::jasp::read_entry(&mut archive, "analyses.json") {
        Ok(Some(bytes)) => crate::jasp::parse_results(&bytes).unwrap_or_default(),
        _ => return,
    };
    // JASP's pictures go to the window as data URIs: each within the picture limit, all of them within MAX_PICTURES.
    // Every use counts, also of an entry several plots point at: each use is another copy sent to the window.
    let mut budget = Pictures { left: MAX_PICTURES, read: std::collections::HashMap::new() };
    let Some(list) = figures.get_mut("figures").and_then(|f| f.as_array_mut()) else { return };
    let saved = analyses.get("analyses").and_then(|a| a.as_array()).map(Vec::as_slice).unwrap_or_default();
    let of = |f: &serde_json::Value| f.get("analysis").and_then(|a| a.as_u64()).unwrap_or(0) as usize;
    let mut all = Vec::new();
    for (i, analysis) in saved.iter().enumerate() {
        let mut found = Vec::new();
        if let Some(results) = analysis.get("results") {
            images(results, "", &[], &mut found);
        }
        let mut used = vec![false; found.len()];
        let mut drawn: Vec<serde_json::Value> = list.iter().filter(|f| of(f) == i + 1).cloned().collect();
        for figure in drawn.iter_mut() {
            let name = figure.get("name").and_then(|n| n.as_str()).unwrap_or("").to_string();
            // the same name, else the same name with its parts in another order (JASP versions sort pairs differently),
            // else in other capitals (keys made from a title: SEM's "Path diagram" became "Path Diagram")
            let hit = (0..found.len())
                .find(|&k| !used[k] && found[k].0 == name)
                .or_else(|| (0..found.len()).find(|&k| !used[k] && same_letters(&found[k].0, &name)))
                .or_else(|| (0..found.len()).find(|&k| !used[k] && found[k].0.to_lowercase() == name.to_lowercase()));
            if let Some(k) = hit {
                used[k] = true;
                // the file's name for the plot, whatever order the rerun gave its parts: the window keys copy marks
                // by it, and a failed rerun gives the file's name
                figure["name"] = serde_json::json!(found[k].0);
                attach(&mut archive, figure, found[k].1, &mut budget);
                figure["containerTitles"] = serde_json::json!(found[k].2);
                // JASP's own title as shown (the rerun's can lack a level name the container adds)
                if let Some(t) = found[k].1.get("title").filter(|t| t.as_str().is_some_and(|t| !t.is_empty())) {
                    figure["title"] = t.clone();
                }
            }
        }
        for (k, (key, image, titles)) in found.iter().enumerate() {
            if used[k] {
                continue;
            }
            // an analysis left out of the rerun (`skipped_analyses`) has no error: `add_trust` gives its reason in `why`
            let error = if random_analysis(analysis).is_some() { serde_json::Value::Null } else { serde_json::json!("the rerun didn't draw this plot") };
            let mut figure = serde_json::json!({
                "analysis": i + 1, "name": key, "title": image.get("title").cloned().unwrap_or_default(),
                "containerTitles": titles, "error": error, "facts": null,
            });
            attach(&mut archive, &mut figure, image, &mut budget);
            if figure.get("original").is_some() {
                drawn.push(figure);
            }
        }
        all.extend(drawn);
    }
    all.extend(list.iter().filter(|f| of(f) == 0 || of(f) > saved.len()).cloned());
    *list = all;
    // each analysis's options, for the figure notes (what error bars show, and the like)
    figures["options"] = serde_json::Value::Array(saved.iter().map(|a| a.get("options").cloned().unwrap_or_default()).collect());
}

/// The two names hold the same characters (pair names like "a-b" and "b-a")
fn same_letters(a: &str, b: &str) -> bool {
    let sorted = |s: &str| {
        let mut c: Vec<char> = s.chars().collect();
        c.sort_unstable();
        c
    };
    a.len() == b.len() && sorted(a) == sorted(b)
}

/// The most picture data one file's figures may bring back from JASP's saved plots
const MAX_PICTURES: u64 = 128 << 20;

/// What is left of MAX_PICTURES, and the pictures already read (each entry is unpacked once)
struct Pictures {
    left: u64,
    read: std::collections::HashMap<String, Option<(u64, std::rc::Rc<str>)>>,
}

fn attach<R: std::io::Read + std::io::Seek>(archive: &mut zip::ZipArchive<R>, figure: &mut serde_json::Value, image: &serde_json::Value, budget: &mut Pictures) {
    let Some(path) = image.get("data").and_then(|d| d.as_str()) else { return };
    if !budget.read.contains_key(path) {
        let mut bytes = Vec::new();
        let read = archive
            .by_name(path)
            .ok()
            .and_then(|mut entry| crate::jasp::copy_capped(&mut entry, crate::jasp::LIMITS.picture.min(budget.left), &mut bytes).ok())
            .filter(|&n| n > 0)
            .map(|n| (n, std::rc::Rc::from(format!("data:image/png;base64,{}", base64(&bytes)))));
        budget.read.insert(path.to_string(), read);
    }
    // too large, unreadable or over what is left: the figure is left without JASP's picture
    let Some(Some((size, uri))) = budget.read.get(path).cloned() else { return };
    if size > budget.left {
        return;
    }
    budget.left -= size;
    figure["original"] = serde_json::Value::String(uri.to_string());
    // JASP's size in CSS pixels (72 per inch), on the same scale as figures.R: a 530 px plot becomes 5 in
    let scale = 5.0 / (530.0 / 72.0);
    let inches = |key: &str| image.get(key).and_then(|v| v.as_f64()).filter(|v| v.is_finite() && *v > 0.0).map(|px| px / 72.0 * scale);
    if let (Some(w), Some(h)) = (inches("width"), inches("height")) {
        let (w, h) = page_fit(w, h);
        figure["originalWidthIn"] = serde_json::json!(w);
        figure["originalHeightIn"] = serde_json::json!(h);
    }
}

/// A picture's size made to fit a page, as figures.R fits the plots it draws: no wider than a landscape page's
/// text (9 in), and no taller than a page leaves room for (8 in on a portrait page, 6.26 in on a landscape one),
/// keeping its shape. JASP's big plots (a correlation matrix of many variables) are saved far larger.
fn page_fit(w: f64, h: f64) -> (f64, f64) {
    const PORTRAIT_W: f64 = 451.0 / 72.0;
    const LANDSCAPE_W: f64 = 9.0;
    let (mut w, mut h) = (w, h);
    if w > LANDSCAPE_W {
        h *= LANDSCAPE_W / w;
        w = LANDSCAPE_W;
    }
    let max_h = if w > PORTRAIT_W + 0.01 { PORTRAIT_W } else { 8.0 };
    if h > max_h {
        w *= max_h / h;
        h = max_h;
    }
    (w, h)
}

type Found<'a> = (String, &'a serde_json::Value, Vec<String>);

/// Every saved plot picture in an analysis's results: (its key, the image object, the titles of the containers
/// around it, outermost first), in the results' order
fn images<'a>(value: &'a serde_json::Value, key: &str, titles: &[String], out: &mut Vec<Found<'a>>) {
    match value {
        serde_json::Value::Object(map) => {
            if map.get("data").and_then(|d| d.as_str()).is_some_and(|d| d.ends_with(".png")) {
                out.push((key.to_string(), value, titles.to_vec()));
                return;
            }
            let mut inner = titles.to_vec();
            if let Some(title) = map.get("title").and_then(|t| t.as_str()).filter(|t| !t.trim().is_empty()) {
                if map.contains_key("collection") {
                    inner.push(title.to_string());
                }
            }
            for (k, v) in map {
                images(v, k, &inner, out);
            }
        }
        serde_json::Value::Array(items) => items.iter().for_each(|v| images(v, key, titles, out)),
        _ => {}
    }
}

/// The bytes of a base64 data URI ("data:image/png;base64,..."), or None when it isn't one
pub fn data_uri_bytes(uri: &str) -> Option<Vec<u8>> {
    let text = uri.strip_prefix("data:")?.split_once(";base64,")?.1;
    let value = |c: u8| -> Option<u32> {
        Some(match c {
            b'A'..=b'Z' => c - b'A',
            b'a'..=b'z' => c - b'a' + 26,
            b'0'..=b'9' => c - b'0' + 52,
            b'+' => 62,
            b'/' => 63,
            _ => return None,
        } as u32)
    };
    let clean: Vec<u8> = text.bytes().filter(|c| !c.is_ascii_whitespace() && *c != b'=').collect();
    let mut out = Vec::with_capacity(clean.len() * 3 / 4);
    for chunk in clean.chunks(4) {
        let mut n = 0u32;
        for (i, c) in chunk.iter().enumerate() {
            n |= value(*c)? << (18 - 6 * i);
        }
        out.extend(&n.to_be_bytes()[1..chunk.len()]);
    }
    Some(out)
}

fn base64(bytes: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let n = (chunk[0] as u32) << 16 | (*chunk.get(1).unwrap_or(&0) as u32) << 8 | *chunk.get(2).unwrap_or(&0) as u32;
        for i in 0..4 {
            out.push(if i <= chunk.len() { TABLE[(n >> (18 - 6 * i) & 63) as usize] as char } else { '=' });
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    fn table(rows: serde_json::Value) -> serde_json::Value {
        json!({ "main": { "schema": {}, "data": rows, "title": "T" } })
    }

    #[test]
    fn a_rerun_is_trusted_only_when_its_tables_match() {
        let saved = table(json!([{ "v": "a", "x": 0.30000000000000004, ".isNewGroup": true }]));
        assert!(super::same_tables(&saved, &table(json!([{ "v": "a", "x": 0.3 }]))).is_ok(), "rounding in the last digits");
        assert!(super::same_tables(&saved, &table(json!([{ "v": "a", "x": "0.3" }]))).is_ok(), "numbers written as text");
        assert!(super::same_tables(&saved, &table(json!([{ "v": "a", "x": 0.31 }]))).is_err(), "a different value");
        assert!(super::same_tables(&saved, &table(json!([{ "v": "b", "x": 0.3 }]))).is_err(), "a different label");
        assert!(super::same_tables(&saved, &table(json!([]))).is_err(), "missing rows");
        assert!(super::same_tables(&saved, &json!({})).is_err(), "a missing table");
        let bf = table(json!([{ "BF": 6.33, "error": 0.0016 }]));
        assert!(super::same_tables(&bf, &table(json!([{ "BF": 6.33, "error": 0.0019 }]))).is_ok(), "a Bayes factor's error estimate");
        assert!(super::same_tables(&bf, &table(json!([{ "BF": 6.4, "error": 0.0016 }]))).is_err(), "the Bayes factor itself");
        assert!(super::same_tables(&json!({}), &saved).is_err(), "nothing to check against");
        let cell = table(json!([{ "m": { "format": "dp:3", "value": 360.0 } }]));
        assert!(super::same_tables(&cell, &table(json!([{ "m": { "format": "dp:3", "value": 360 } }]))).is_ok(), "cells with a format, 360.0 = 360");
        let blank = table(json!([{ "v": "Residuals", "eta": null }]));
        assert!(super::same_tables(&blank, &table(json!([{ "v": "Residuals", "eta": "" }]))).is_ok(), "an empty cell: null saved, \"\" in JASP 0.99");
        assert!(super::same_tables(&blank, &table(json!([{ "v": "Residuals", "eta": "x" }]))).is_err(), "text where the file had nothing");
    }

    #[test]
    fn optimiser_noise_passes_but_real_differences_fail() {
        use super::Column;
        let p = Column::from_format("dp:3;p:.001", "pvalue");
        let stat = Column::from_format("sf:4;dp:3", "number");
        let count = Column::from_format("", "integer");
        let plain = Column::default();
        assert_eq!(p, Column { integer: false, pvalue: true, unit: Some(0.001), bayes_factor: false });
        // Larks and Owls (MixedModelsGLMM): the saved p and the rerun's, 5.9e-6 apart relative to their size
        assert!(p.same(0.0017687594858039433, 0.00176876985131035), "Larks and Owls p value");
        assert!(plain.same(0.0017687594858039433, 0.00176876985131035), "the same without a format");
        assert!(stat.same(4.323369862662308, 4.32338), "a z statistic agreeing to 6 digits");
        assert!(stat.same(14.05099750699958, 14.0510), "an estimate agreeing to 6 digits");
        assert!(plain.same(1e-12, -3e-12), "both zero");
        assert!(stat.same(0.0, 4e-6), "below a hundredth of the last decimal shown");
        assert!(p.same(1.0e-20, 3.0e-20), "tiny p values, both shown as < .001");
        // a statistic 1.5e-4 apart moves p = .02 by about 6e-4 relative: allowed for p values only
        assert!(p.same(0.02, 0.020012) && !stat.same(0.02, 0.020012), "p values on the log scale");
        assert!(count.same(10.0, 10.0) && count.same(1.0, 1.0000001), "counts, and a count that isn't whole");
        assert!(plain.same(f64::NAN, f64::NAN) && plain.same(f64::INFINITY, f64::INFINITY));
        // real mismatches: other data, another analysis
        assert!(!stat.same(4.3234, 4.3301), "a statistic 1.5e-3 apart");
        assert!(!stat.same(14.051, 14.06), "an estimate 6e-4 apart");
        assert!(!p.same(0.0177, 0.0180), "p values .018 and .018 that differ in the third digit");
        assert!(!p.same(0.0002, 0.00025), "small p values a quarter apart");
        assert!(!stat.same(0.0, 0.001), "zero and the last decimal shown");
        assert!(!count.same(10.0, 11.0) && !count.same(100000.0, 100001.0), "counts must match exactly");
        assert!(!plain.same(f64::NAN, 1.0) && !plain.same(f64::INFINITY, 1e300));
    }

    #[test]
    fn tables_compare_with_their_columns_formats() {
        let schema = json!({ "fields": [
            { "name": "df", "type": "integer" },
            { "name": "stat", "type": "number", "format": "sf:4;dp:3" },
            { "name": "pval", "type": "pvalue", "format": "dp:3;p:.001" } ] });
        let t = |df: f64, stat: f64, p: f64| json!({ "c": { "schema": schema, "data": [{ "df": df, "stat": stat, "pval": p }] } });
        let saved = t(12.0, 4.323369862662308, 0.0017687594858039433);
        assert!(super::same_tables(&saved, &t(12.0, 4.32337, 0.00176876985131035)).is_ok(), "Larks and Owls");
        assert!(super::same_tables(&saved, &t(13.0, 4.323369862662308, 0.0017687594858039433)).is_err(), "another df");
        assert!(super::same_tables(&saved, &t(12.0, 4.41, 0.0015)).is_err(), "other data");
        // a cell's own format wins
        let cell = |v: f64| json!({ "c": { "schema": { "fields": [] }, "data": [{ "m": { "format": "dp:3", "value": v } }] } });
        assert!(super::same_tables(&cell(0.0), &cell(5e-6)).is_ok());
        assert!(super::same_tables(&cell(0.0), &cell(2e-4)).is_err());
    }

    #[test]
    fn huge_bayes_factors_count_as_the_same() {
        // #95, JASP's Singers example: BFInclusion 1.6e14 saved, "∞" in the rerun
        let schema = json!({ "fields": [{ "name": "BFInclusion", "type": "number", "format": "sf:4;dp:3" }, { "name": "stat", "type": "number" }] });
        let t = |bf: serde_json::Value, stat: serde_json::Value| json!({ "c": { "schema": schema, "data": [{ "BFInclusion": bf, "stat": stat }] } });
        let saved = t(json!(162291878463800.94), json!(1.0));
        assert!(super::same_tables(&saved, &t(json!("∞"), json!(1.0))).is_ok(), "1.6e14 and ∞");
        assert!(super::same_tables(&saved, &t(json!(3.2e12), json!(1.0))).is_ok(), "two Bayes factors past the cap");
        assert!(super::same_tables(&saved, &t(json!(5.0e9), json!(1.0))).is_err(), "one under the cap");
        assert!(super::same_tables(&t(json!(12.5), json!(1.0)), &t(json!(12.6), json!(1.0))).is_err(), "ordinary Bayes factors still compared closely");
        let huge = super::same_tables(&t(json!(1e1), json!(2e14)), &t(json!(1e1), json!("∞")));
        assert!(huge.is_err(), "other columns aren't Bayes factors");
        // only the fields that hold Bayes factors, and not a log Bayes factor under such a name
        let field = |name: &str, title: &str| super::Column::of(Some(&json!({ "name": name, "title": title, "type": "number" }))).bayes_factor;
        for name in ["BF", "BF10", "BF01", "BF0+", "BF+0", "BF-0", "BF0-", "BFM", "BFInclusion", "BFincl", "BFu", "bf", "pearsonbf"] {
            assert!(field(name, "BF"), "{name}");
        }
        assert!(!field("BF", "Log(BF₁₀)"), "a log Bayes factor");
        assert!(!field("BFstat", "") && !field("BFormat", "") && !field("logBF10", ""), "other names starting with BF");
        assert_eq!(super::number(&json!("∞")), Some(f64::INFINITY));
        assert_eq!(super::number(&json!("−∞")), Some(f64::NEG_INFINITY));
    }

    #[test]
    fn failures_say_why() {
        let oom = super::failure(None, Some(9), "");
        assert!(oom.contains("signal 9") && oom.contains("memory"), "{oom}");
        let oom = super::failure(Some(137), None, "");
        assert!(oom.contains("memory"), "{oom}");
        let r = super::failure(Some(1), None, "Error in loadNamespace: package LC_foo missing\nExecution halted\n");
        assert_eq!(r, "Error in loadNamespace: package LC_foo missing");
        let quiet = super::failure(Some(1), None, "");
        assert!(quiet.contains("exit code 1"), "{quiet}");
        let locale = "During startup - Warning messages:\n1: Setting LC_CTYPE failed, using \"C\"\n2: Setting LC_COLLATE failed\n";
        assert!(super::failure(Some(2), None, locale).contains("exit code 2"), "only locale warnings count as no message");
        let alloc = super::failure(Some(1), None, "Error: cannot allocate vector of size 2.3 Gb\nExecution halted");
        assert!(alloc.starts_with("R ran out of memory") && alloc.contains("2.3 Gb"), "{alloc}");
        let missing = super::failure(Some(1), None, "error: app/org.jaspstats.JASP/x86_64/master not installed");
        assert!(missing.contains("isn't installed"), "{missing}");
        // a huge log: only the end from R's last error, a few short lines
        let mut log: String = (0..5000).map(|i| format!("chatter {i}\n")).collect();
        log.push_str(&format!("Error in f(): {}\n", "x".repeat(5000)));
        log.push_str(&(0..50).map(|i| format!("traceback {i}\n")).collect::<String>());
        let shown = super::failure(Some(1), None, &log);
        assert!(shown.starts_with("Error in f()") && !shown.contains("chatter"), "{}", &shown[..80]);
        assert!(shown.len() < 3000 && shown.lines().count() <= super::SHOWN_LINES + 1, "{} chars", shown.len());
        let tail = super::failure(Some(1), None, &(0..100).map(|i| format!("line {i}\n")).collect::<String>());
        assert!(tail.starts_with("line 92") && tail.ends_with("line 99"), "{tail}");
    }

    #[cfg(unix)]
    #[test]
    fn the_sandbox_gets_the_work_folder_whatever_its_name() {
        use std::os::unix::ffi::{OsStrExt, OsStringExt};
        let arg = |p: &[u8]| super::filesystem_arg(std::path::Path::new(std::ffi::OsStr::from_bytes(p))).into_vec();
        assert_eq!(arg(b"/home/a b/.cache/coralline"), b"--filesystem=/home/a b/.cache/coralline");
        assert_eq!(arg(b"/tmp/c:ache/x"), b"--filesystem=/tmp/c\\:ache/x");
        assert_eq!(arg(b"/tmp/back\\slash"), b"--filesystem=/tmp/back\\\\slash");
        assert_eq!(arg("/tmp/Ħarsa 'q\"/é".as_bytes()), "--filesystem=/tmp/Ħarsa 'q\"/é".as_bytes());
        assert_eq!(arg(b"/tmp/\xff\xfe"), b"--filesystem=/tmp/\xff\xfe", "not UTF-8");
    }

    #[test]
    fn pictures_that_many_plots_share_count_for_each_plot() {
        use std::io::Write;
        // twenty plots all pointing at one 16 MB picture (zeros, a few kilobytes packed): only 128 MB of them come back
        let mut results = serde_json::Map::new();
        for i in 0..20 {
            results.insert(format!("p{i}"), json!({ "title": "P", "data": "p.png" }));
        }
        let analyses = json!({ "analyses": [{ "name": "Descriptives", "results": results }] });
        let path = std::env::temp_dir().join(format!("coralline-shared-picture-{}.jasp", std::process::id()));
        {
            let mut z = zip::ZipWriter::new(std::fs::File::create(&path).unwrap());
            let options = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
            z.start_file("analyses.json", options).unwrap();
            z.write_all(analyses.to_string().as_bytes()).unwrap();
            z.start_file("p.png", options).unwrap();
            z.write_all(&vec![0u8; 16 << 20]).unwrap();
            z.finish().unwrap();
        }
        let mut figures = json!({ "figures": [] });
        super::add_originals(&path, &mut figures);
        std::fs::remove_file(&path).unwrap();
        let with_picture = figures["figures"].as_array().unwrap().iter().filter(|f| f.get("original").is_some()).count();
        assert_eq!(with_picture, (super::MAX_PICTURES / (16 << 20)) as usize);
    }

    #[test]
    fn a_plot_keeps_the_files_name_when_the_rerun_orders_its_parts_otherwise() {
        use std::io::Write;
        let analyses = json!({ "analyses": [{ "name": "TTestPairedSamples", "results": {
            "pairs_Box Office-Freshness_scatterPlot": { "title": "Box Office - Freshness", "data": "p.png" } } }] });
        let path = std::env::temp_dir().join(format!("coralline-pair-name-{}.jasp", std::process::id()));
        {
            let mut z = zip::ZipWriter::new(std::fs::File::create(&path).unwrap());
            let options = zip::write::SimpleFileOptions::default();
            z.start_file("analyses.json", options).unwrap();
            z.write_all(analyses.to_string().as_bytes()).unwrap();
            z.start_file("p.png", options).unwrap();
            z.write_all(b"saved").unwrap();
            z.finish().unwrap();
        }
        let mut drawn = json!({ "figures": [{ "analysis": 1, "name": "pairs_Freshness-Box Office_scatterPlot", "src": "data:," }] });
        super::add_originals(&path, &mut drawn);
        let mut failed = json!({ "figures": [] });
        super::add_originals(&path, &mut failed);
        std::fs::remove_file(&path).unwrap();
        assert_eq!(drawn["figures"].as_array().unwrap().len(), 1, "{drawn}");
        assert_eq!(drawn["figures"][0]["name"], failed["figures"][0]["name"], "the same name, redrawn or not");
        assert_eq!(drawn["figures"][0]["name"], "pairs_Box Office-Freshness_scatterPlot");
    }

    #[test]
    fn a_plot_of_an_analysis_left_out_of_the_rerun_has_no_error() {
        use std::io::Write;
        // a skipped analysis (random) gets no "the rerun didn't draw this plot": add_trust says why it isn't redrawn
        let analyses = json!({ "analyses": [
            { "name": "mlClusteringKMeans", "options": {}, "results": { "p": { "title": "P", "data": "p.png" } } },
            { "name": "Descriptives", "options": {}, "results": { "q": { "title": "Q", "data": "p.png" } } }] });
        let path = std::env::temp_dir().join(format!("coralline-skipped-{}.jasp", std::process::id()));
        {
            let mut z = zip::ZipWriter::new(std::fs::File::create(&path).unwrap());
            let options = zip::write::SimpleFileOptions::default();
            z.start_file("analyses.json", options).unwrap();
            z.write_all(analyses.to_string().as_bytes()).unwrap();
            z.start_file("p.png", options).unwrap();
            z.write_all(b"saved").unwrap();
            z.finish().unwrap();
        }
        let mut figures = json!({ "figures": [] });
        super::add_originals(&path, &mut figures);
        std::fs::remove_file(&path).unwrap();
        let list = figures["figures"].as_array().unwrap();
        assert_eq!(list.len(), 2, "{figures}");
        assert!(list[0]["error"].is_null(), "{}", list[0]);
        assert_eq!(list[1]["error"], "the rerun didn't draw this plot");
    }

    #[test]
    fn a_bayesian_anova_is_trusted_when_it_reruns_the_same_and_explained_when_it_differs() {
        use std::io::Write;
        // Pain Thresholds (one factor, integrated numerically) reruns the same; Singers (sampled) doesn't
        let table = |bf: f64| json!({ "t": { "title": "T", "schema": { "fields": [{ "name": "BF10", "type": "number", "format": "sf:4" }] }, "data": [{ "BF10": bf }], "status": "complete" } });
        let verdict = |seed: bool, rerun: f64| {
            let analyses = json!({ "analyses": [{ "name": "AnovaBayesian", "options": { "setSeed": seed }, "results": table(152.66) }] });
            let path = std::env::temp_dir().join(format!("coralline-banova-{}-{seed}-{rerun}.jasp", std::process::id()));
            {
                let mut z = zip::ZipWriter::new(std::fs::File::create(&path).unwrap());
                z.start_file("analyses.json", zip::write::SimpleFileOptions::default()).unwrap();
                z.write_all(analyses.to_string().as_bytes()).unwrap();
                z.finish().unwrap();
            }
            let mut figures = json!({ "figures": [{ "analysis": 1, "name": "descriptivesPlot", "src": "data:," }],
                "rerun": [table(rerun)], "analyses": [{ "status": "complete" }] });
            super::add_trust(&path, &mut figures);
            std::fs::remove_file(&path).unwrap();
            (figures["figures"][0]["trusted"].as_bool().unwrap(), figures["figures"][0]["why"].as_str().unwrap_or("").to_string())
        };
        assert_eq!(verdict(false, 152.66), (true, String::new()), "the same Bayes factors: trusted");
        let (trusted, why) = verdict(false, 167.48);
        assert!(!trusted && why.contains("samples its Bayes factors"), "{why}");
        let (trusted, why) = verdict(true, 167.48);
        assert!(!trusted && why.contains("BF10"), "with a seed set, the difference itself: {why}");
    }

    /// A .jasp holding one analysis with one table (`v`) and one saved plot
    #[cfg(unix)]
    fn write_jasp(path: &std::path::Path, v: i64) {
        use std::io::Write;
        let analyses = json!({ "analyses": [{ "name": "Descriptives", "title": "Descriptives", "options": {}, "results": {
            "t": { "title": "T", "schema": { "fields": [{ "name": "v", "type": "integer" }] }, "data": [{ "v": v }], "status": "complete" },
            "p": { "title": "P", "data": "p.png", "width": 480, "height": 320 } } }] });
        let mut z = zip::ZipWriter::new(std::fs::File::create(path).unwrap());
        let options = zip::write::SimpleFileOptions::default();
        z.start_file("analyses.json", options).unwrap();
        z.write_all(analyses.to_string().as_bytes()).unwrap();
        z.start_file("p.png", options).unwrap();
        z.write_all(format!("saved {v}").as_bytes()).unwrap();
        z.finish().unwrap();
    }

    /// Runs `render_with` with a shell script in place of JASP's R, started as the Flatpak is: it gets the same
    /// arguments (after the `--env=` options, `--filesystem` and the app id: figures.R, the input copy, the out
    /// folder, the work folder)
    #[cfg(unix)]
    fn fake_run(name: &str, script: &str, jasp_v: i64) -> (Result<serde_json::Value, super::Error>, std::path::PathBuf) {
        let flatpak = super::Sandbox::Flatpak { app: "org.jaspstats.JASP" };
        fake_run_with(name, &format!("while [ \"${{1#--}}\" != \"$1\" ]; do shift; done; shift; input=\"$2\"; out=\"$3\"\n{script}"), jasp_v, flatpak, "c:ache 'é\\x", super::RUN_LIMIT)
    }

    /// `fake_run` with the script started directly (`sandbox`), in a work folder of the given name, with a time limit
    #[cfg(unix)]
    fn fake_run_with(name: &str, script: &str, jasp_v: i64, sandbox: super::Sandbox, work: &str, limit: std::time::Duration) -> (Result<serde_json::Value, super::Error>, std::path::PathBuf) {
        use std::os::unix::fs::PermissionsExt;
        let dir = std::env::temp_dir().join(format!("coralline-fake-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let work = dir.join(work);
        std::fs::create_dir_all(&work).unwrap();
        let jasp = dir.join("file.jasp");
        write_jasp(&jasp, jasp_v);
        let fake = dir.join("fake-r.sh");
        std::fs::write(&fake, format!("#!/bin/sh\ninput=\"$2\"; out=\"$3\"; jasp='{}'\n{script}\n", jasp.display())).unwrap();
        std::fs::set_permissions(&fake, std::fs::Permissions::from_mode(0o755)).unwrap();
        let runner = super::Runner { program: fake.into(), args: Vec::new(), env: vec![("CORALLINE_TEST".into(), "ħ".into())], sandbox };
        let result = super::render_with(&jasp, &runner, &work, limit);
        (result, dir)
    }

    #[cfg(unix)]
    #[test]
    fn r_started_directly_gets_the_environment_and_the_fonts() {
        // the script's path first, the work folder's temporary folder, the fonts and the runner's own environment
        let check = r#"case "$1" in */r/figures.R) ;; *) exit 11;; esac
case "$TMPDIR" in "$4"/tmp-*) ;; *) exit 12;; esac
[ -d "$TMPDIR" ] || exit 13
[ -s "$CORALLINE_FONTS/NotoSans-Regular.ttf" ] && [ -s "$CORALLINE_FONTS/NotoSans-Italic.ttf" ] || exit 14
[ "$CORALLINE_TEST" = "ħ" ] || exit 15
[ "$R_LIBS_USER" = "$4/no-user-r" ] && [ "$R_PROFILE_USER" = "$4/no-user-r" ] && [ "$R_ENVIRON_USER" = "$4/no-user-r" ] || exit 19
[ -z "$R_LIBS" ] && [ "${R_LIBS_SITE-unset}" = "" ] || exit 20"#;
        let (result, dir) = fake_run_with("direct", &format!("{check}\n{WRITE_RESULTS}"), 1, super::Sandbox::None, "cache-ċ", super::RUN_LIMIT);
        std::fs::remove_dir_all(dir).unwrap();
        assert!(result.is_ok(), "{:?}", result.err().map(|e| e.to_string()));
        // a work folder with a space: R would refuse it as its temporary folder, so it keeps its own
        let check = r#"case "$TMPDIR" in "$4"/*) exit 16;; esac"#;
        let (result, dir) = fake_run_with("space", &format!("{check}\n{WRITE_RESULTS}"), 1, super::Sandbox::None, "my cache", super::RUN_LIMIT);
        std::fs::remove_dir_all(dir).unwrap();
        assert!(result.is_ok(), "{:?}", result.err().map(|e| e.to_string()));
        // the Flatpak gets them as options (and no TMPDIR in a folder with a space)
        let check = r#"for a in "$@"; do case "$a" in --env=TMPDIR=*) exit 17;; esac; done
case "$*" in *--env=CORALLINE_TEST=ħ*--env=CORALLINE_FONTS=*--filesystem=*org.jaspstats.JASP*) ;; *) exit 18;; esac
while [ "${1#--}" != "$1" ]; do shift; done; shift; input="$2"; out="$3""#;
        let flatpak = super::Sandbox::Flatpak { app: "org.jaspstats.JASP" };
        let (result, dir) = fake_run_with("flatpak-env", &format!("{check}\n{WRITE_RESULTS}"), 1, flatpak, "my cache", super::RUN_LIMIT);
        std::fs::remove_dir_all(dir).unwrap();
        assert!(result.is_ok(), "{:?}", result.err().map(|e| e.to_string()));
    }

    #[cfg(unix)]
    #[test]
    fn a_run_that_takes_too_long_is_stopped_with_everything_it_started() {
        // R per module: figures.R starts more R sessions, which must stop with it
        let script = r#"sleep 120 & echo $! > "$4/child.pid"; sleep 120"#;
        let (result, dir) = fake_run_with("limit", script, 1, super::Sandbox::None, "work", std::time::Duration::from_secs(1));
        let error = result.unwrap_err().to_string();
        assert!(error.contains("took longer"), "{error}");
        let pid: libc::pid_t = std::fs::read_to_string(dir.join("work/child.pid")).unwrap().trim().parse().unwrap();
        let gone = (0..50).any(|_| {
            // SAFETY: signal 0 only checks whether the process exists
            let alive = unsafe { libc::kill(pid, 0) } == 0 && !std::fs::read_to_string(format!("/proc/{pid}/stat")).is_ok_and(|s| s.contains(") Z "));
            if alive {
                std::thread::sleep(std::time::Duration::from_millis(100));
            }
            !alive
        });
        std::fs::remove_dir_all(dir).unwrap();
        assert!(gone, "the session it started was left running");
    }

    /// figures.json and rerun.json as figures.R writes them, with the rerun's table holding `v`
    #[cfg(unix)]
    const WRITE_RESULTS: &str = r#"mkdir -p "$out"; printf 'png' > "$out/a1.png"
printf '{"analyses":[{"analysis":1,"status":"complete"}],"figures":[{"analysis":1,"name":"p","title":"P","png":"a1.png"}]}' > "$out/figures.json"
printf '[{"t":{"schema":{"fields":[{"name":"v","type":"integer"}]},"data":[{"v":1}]}}]' > "$out/rerun.json""#;

    #[cfg(unix)]
    #[test]
    fn the_trust_check_uses_the_copy_that_was_rerun() {
        // JASP saves a new version (v: 2) while R reruns the old one (v: 1), and the rerun reproduces v: 1
        let next = std::env::temp_dir().join(format!("coralline-next-{}.jasp", std::process::id()));
        write_jasp(&next, 2);
        let (result, dir) = fake_run("saved", &format!("{WRITE_RESULTS}\ncp '{}' \"$jasp\"", next.display()), 1);
        assert_eq!(std::fs::read(dir.join("file.jasp")).unwrap(), std::fs::read(&next).unwrap(), "the file was saved during the run");
        let figures = result.unwrap();
        let figure = &figures["figures"][0];
        assert_eq!(figure["trusted"], json!(true), "{figure}");
        assert_eq!(super::data_uri_bytes(figure["original"].as_str().unwrap()).unwrap(), b"saved 1", "the rerun version's picture");
        // and a rerun that doesn't match the file it ran on still fails
        let (result, _) = fake_run("saved", &WRITE_RESULTS.replace("\"v\":1", "\"v\":3"), 1);
        let figure = &result.unwrap()["figures"][0];
        assert_eq!(figure["trusted"], json!(false));
        assert!(figure["why"].as_str().unwrap().contains("v: 1 saved, 3 in the rerun"), "{figure}");
        std::fs::remove_dir_all(&dir).unwrap();
        std::fs::remove_file(&next).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn failed_runs_say_why() {
        let message = |name: &str, script: &str| {
            let (result, dir) = fake_run(name, script, 1);
            std::fs::remove_dir_all(dir).unwrap();
            result.unwrap_err().to_string()
        };
        let killed = message("killed", "kill -9 $$");
        assert!(killed.contains("signal 9") && killed.contains("memory"), "{killed}");
        let error = message("error", "echo 'Setting LC_CTYPE failed' >&2; echo 'Error in loadNamespace: package LC_foo missing' >&2; echo 'Execution halted' >&2; exit 1");
        assert_eq!(error, "JASP's R stopped: Error in loadNamespace: package LC_foo missing");
        let nothing = message("nothing", "exit 0");
        assert!(nothing.contains("without writing its results"), "{nothing}");
        let quiet = message("quiet", "exit 3");
        assert!(quiet.contains("exit code 3"), "{quiet}");
        // the work folder's odd name reached the script intact
        let (result, dir) = fake_run("path", &format!("case \"$out\" in *\"c:ache 'é\\\\x\"*) ;; *) exit 5;; esac\n{WRITE_RESULTS}"), 1);
        std::fs::remove_dir_all(dir).unwrap();
        assert!(result.is_ok(), "{:?}", result.err().map(|e| e.to_string()));
    }

    #[test]
    fn only_old_run_files_are_cleared() {
        let dir = std::env::temp_dir().join(format!("coralline-leftovers-{}", std::process::id()));
        std::fs::create_dir_all(dir.join("out-1-0")).unwrap();
        std::fs::create_dir_all(dir.join("out")).unwrap();
        std::fs::create_dir_all(dir.join("rlib")).unwrap();
        std::fs::write(dir.join("log-1-0.txt"), "").unwrap();
        let old = std::time::SystemTime::now() - std::time::Duration::from_secs(2 * 24 * 60 * 60);
        std::fs::File::options().write(true).open(dir.join("log-1-0.txt")).unwrap().set_modified(old).unwrap();
        super::clear_leftovers(&dir);
        assert!(dir.join("out-1-0").exists(), "a run from today may still be going");
        assert!(!dir.join("log-1-0.txt").exists(), "two days old");
        assert!(!dir.join("out").exists(), "the old fixed folder");
        assert!(dir.join("rlib").exists(), "not a run's file");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn pair_names_match_in_either_order() {
        assert!(super::same_letters("pairs_Box Office-Freshness_scatterPlot", "pairs_Freshness-Box Office_scatterPlot"));
        assert!(!super::same_letters("pairs_a-b_scatterPlot", "pairs_a-c_scatterPlot"));
    }

    #[test]
    fn random_analyses_are_named_precisely() {
        let random = |name: &str| super::random_analysis(&json!({ "name": name, "options": {} })).is_some();
        for name in ["mlClassificationKnn", "BainAnovaBayesian", "auditClassicalPlanning", "Prophet", "JAGS", "bayesianStateSpace", "NetworkAnalysis", "LSgameofskill"] {
            assert!(random(name), "{name}");
        }
        // names that merely contain a random analysis's part: PLS-SEM, Learn Stats, process models without MCMC
        for name in ["PLSSEM", "LSTnormDist", "LSTcentralLimitTheorem", "ClassicProcess", "SEM", "RegressionLinear"] {
            assert!(!random(name), "{name}");
        }
        assert!(super::random_analysis(&json!({ "name": "PLSSEM", "options": { "errorCalculationMethod": "bootstrap" } })).is_some(), "bootstrapped standard errors");
        assert!(super::random_analysis(&json!({ "name": "SEM", "options": { "errorCalculationMethod": "standard" } })).is_none());
    }

    #[test]
    fn random_analyses_keep_jasps_picture() {
        assert!(super::random_parts(&json!({ "name": "mlClassificationDecisionTree", "options": {} }), "tree").is_some());
        assert!(super::random_parts(&json!({ "name": "ClassicProcess", "options": { "ciMethod": "bootstrap" } }), "path").is_some());
        assert!(super::random_parts(&json!({ "name": "TTestBayesianIndependentSamples", "options": {} }), "drp_robustnessPlot").is_some());
        assert!(super::random_parts(&json!({ "name": "TTestBayesianIndependentSamples", "options": {} }), "drp_priorAndPosteriorPlot").is_none());
        assert!(super::random_parts(&json!({ "name": "Anova", "options": { "bootstrapEstimates": false } }), "descriptivesPlot").is_none());
        let efa = json!({ "name": "exploratoryFactorAnalysis", "options": { "screePlotParallelAnalysisResults": true } });
        assert!(super::random_parts(&efa, "modelContainer_screePlot").is_some(), "parallel analysis is simulated");
        assert!(super::random_parts(&efa, "pathPlot").is_none());
        assert!(super::random_parts(&json!({ "name": "ClassicMetaAnalysis", "options": {} }), "forestPlot").is_some());
        // #94: the log odds ratio plot is drawn from posterior samples
        assert!(super::random_parts(&json!({ "name": "ContingencyTablesBayesian", "options": {} }), "oddsRatioPlots_container_Method_Outcome_plot").is_some());
        assert!(super::random_parts(&json!({ "name": "ContingencyTables", "options": {} }), "mosaicPlot").is_none());
        // the Bayesian ANOVAs are rerun and checked (a one-factor model reruns the same); without a set seed a
        // difference is explained by the sampling
        for name in ["AnovaBayesian", "AncovaBayesian", "AnovaRepeatedMeasuresBayesian"] {
            assert!(super::random_analysis(&json!({ "name": name, "options": { "setSeed": false } })).is_none(), "{name} is rerun");
            assert!(super::sampled_bayes_factors(&json!({ "name": name, "options": { "setSeed": false } })).is_some(), "{name}");
            assert!(super::sampled_bayes_factors(&json!({ "name": name, "options": {} })).is_some(), "{name} without the option");
            assert!(super::sampled_bayes_factors(&json!({ "name": name, "options": { "setSeed": true, "seed": 1 } })).is_none(), "{name} with a seed");
        }
        assert!(super::sampled_bayes_factors(&json!({ "name": "Anova", "options": { "setSeed": false } })).is_none());
        assert!(super::random_parts(&json!({ "name": "attributesCharts", "options": {}, "dynamicModule": { "moduleName": "jaspQualityControl" } }), "pChart").is_some());
    }

    #[test]
    fn randomised_quantile_residuals_keep_jasps_picture_and_dont_spoil_the_check() {
        let glm = json!({ "name": "GeneralizedLinearModel", "options": { "family": "binomial" } });
        assert!(super::random_parts(&glm, "diagnosticsContainer_quantileResidualVsPredictorPlot_Hours").is_some());
        assert!(super::random_parts(&glm, "diagnosticsContainer_partialResidualPlot_Hours").is_none());
        assert!(super::random_parts(&json!({ "name": "GeneralizedLinearModel", "options": { "family": "gaussian" } }), "quantileResidualQqPlot").is_none());
        assert!(super::random_analysis(&glm).is_none(), "the rest of the analysis is rerun");
        let seeded = json!({ "name": "GeneralizedLinearModel", "options": { "family": "binomial", "setSeed": true } });
        assert!(super::random_parts(&seeded, "quantileResidualQqPlot").is_none(), "a seed makes them the same in a rerun");
        // the outlier table of quantile residuals differs between runs: left out of the check
        let saved = json!({ "fit": table(json!([{ "d": 1.5 }])), "quantileResidualOutlierTable": table(json!([{ "caseN": 9 }])) });
        let rerun = json!({ "fit": table(json!([{ "d": 1.5 }])), "quantileResidualOutlierTable": table(json!([{ "caseN": 11 }])) });
        assert!(super::same_tables(&saved, &rerun).is_err());
        assert!(super::same_tables_except(&saved, &rerun, &|p| p.to_lowercase().contains("quantileresidual")).is_ok());
    }

    #[test]
    fn random_analyses_are_not_rerun() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("f.jasp");
        let analyses = json!({ "analyses": [{ "name": "Descriptives", "options": {} }, { "name": "Prophet", "options": {} },
            { "name": "Anova", "options": { "bootstrapEstimates": true } }] });
        let mut z = zip::ZipWriter::new(std::fs::File::create(&path).unwrap());
        z.start_file("analyses.json", zip::write::SimpleFileOptions::default()).unwrap();
        std::io::Write::write_all(&mut z, analyses.to_string().as_bytes()).unwrap();
        z.finish().unwrap();
        assert_eq!(super::skipped_analyses(&path), vec![2, 3]);
    }

    #[test]
    fn jasps_pictures_fit_a_page() {
        let close = |(w, h): (f64, f64), (ew, eh): (f64, f64)| (w - ew).abs() < 1e-9 && (h - eh).abs() < 1e-9;
        assert!(close(super::page_fit(5.0, 3.3), (5.0, 3.3)), "a picture that fits keeps its size");
        assert!(close(super::page_fit(9.6, 9.6), (451.0 / 72.0, 451.0 / 72.0)), "a big square matrix: portrait width");
        assert!(close(super::page_fit(12.0, 4.0), (9.0, 3.0)), "a wide one: a landscape page's width");
        assert!(close(super::page_fit(4.0, 10.0), (3.2, 8.0)), "a tall one: a portrait page's height");
    }

    #[test]
    fn base64_matches_the_standard() {
        assert_eq!(super::base64(b""), "");
        assert_eq!(super::base64(b"f"), "Zg==");
        assert_eq!(super::base64(b"fo"), "Zm8=");
        assert_eq!(super::base64(b"foo"), "Zm9v");
        assert_eq!(super::base64(b"foobar"), "Zm9vYmFy");
    }

    #[test]
    fn data_uris_decode_back() {
        for text in [&b""[..], b"f", b"fo", b"foo", b"foobar", &[0, 255, 128, 7, 9]] {
            let uri = format!("data:image/png;base64,{}", super::base64(text));
            assert_eq!(super::data_uri_bytes(&uri).as_deref(), Some(text));
        }
        assert_eq!(super::data_uri_bytes("not a uri"), None);
        assert_eq!(super::data_uri_bytes("data:image/png;base64,***"), None);
    }
}

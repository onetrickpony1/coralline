//! How to start JASP's own R on each system, for the figures (figures.rs): where JASP is, the program, its arguments
//! and the environment R gets, and how a run is stopped with everything it started.
//!
//! - Linux: JASP's Flatpak from Flathub (`flatpak run --command=Rscript`).
//! - Windows: JASP 0.98.8 or later (MSI, MSIX or zip), its `R\bin\x64\Rscript.exe`. Found through the `.jasp` file
//!   type's open command (HKLM, then HKCU), then Program Files, then the MSIX packages. Earlier versions keep their
//!   packages in a layout figures.R can't read.
//! - macOS: `JASP.app` in /Applications, ~/Applications or anywhere Spotlight knows of, its R framework's Rscript.
//!
//! The paths and environment come from the installers themselves (JASP 0.99.0: the Windows zip and msi, the arm64
//! dmg) and JASP's own source (Desktop/utilities/processhelper.cpp, the environment JASP gives its engine).
// Each system uses its own part of this module; the builders for Windows and macOS compile everywhere, so the tests
// check them against the unpacked installers on any system
#![allow(dead_code)]
use std::ffi::{OsStr, OsString};
use std::path::{Path, PathBuf};
use std::process::Command;

/// The oldest JASP that figures work with on Windows: 0.98.8 moved each package into a library of its own
/// (`Modules\binary_pkgs\<hash>\<package>`, listed in `Modules\manifests`), which is what paths.R reads
pub const MIN_WINDOWS: &str = "0.98.8";

/// The oldest JASP that figures work with on a Mac: the version they were tested with (older ones may work, but
/// their layout wasn't checked)
pub const MIN_MAC: &str = "0.99.0";

/// What figures need, per system, for messages
pub const WHERE: &str = "Figures need JASP: on Linux from Flathub, on Windows 0.98.8 or later, on a Mac 0.99.0 or later.";

#[derive(Debug, Clone)]
pub(crate) struct Runner {
    pub(crate) program: OsString,
    pub(crate) args: Vec<OsString>,
    pub(crate) env: Vec<(OsString, OsString)>,
    pub(crate) sandbox: Sandbox,
}

#[derive(Debug, Clone, PartialEq)]
pub(crate) enum Sandbox {
    /// R runs as a child of Coralline (Windows, macOS): the environment is set on the process, R gets its own process
    /// group (Unix) or a Job Object and no console window (Windows), and a run that takes too long is stopped with
    /// all its children.
    None,
    /// JASP's Flatpak (Linux): the environment goes in as `--env=` options, the work folder is shared with
    /// `--filesystem=`, and `--die-with-parent` ends the sandbox, with every R in it, when its process is killed.
    Flatpak { app: &'static str },
}

impl Runner {
    /// The JASP this computer has, or why there is none Coralline can use
    pub(crate) fn find() -> Result<Runner, String> {
        #[cfg(target_os = "linux")]
        return Runner::flatpak();
        #[cfg(windows)]
        return Runner::windows();
        #[cfg(target_os = "macos")]
        return Runner::macos();
        #[allow(unreachable_code)]
        Err(format!("Figures aren't made on this system. {WHERE}"))
    }

    /// JASP's Flatpak, installed for the user or the whole system
    #[cfg(target_os = "linux")]
    fn flatpak() -> Result<Runner, String> {
        let app = "org.jaspstats.JASP";
        let ok = Command::new("flatpak").args(["info", app]).output().map(|o| o.status.success()).unwrap_or(false);
        if !ok {
            return Err(format!("JASP from Flathub isn't installed. {WHERE}"));
        }
        Ok(Runner {
            program: "flatpak".into(),
            args: ["run", "--die-with-parent", "--env=LC_ALL=C.UTF-8", "--command=Rscript"].iter().map(Into::into).collect(),
            env: Vec::new(),
            sandbox: Sandbox::Flatpak { app },
        })
    }

    /// JASP on Windows: the first install that works, in the order of `windows_places`
    #[cfg(windows)]
    fn windows() -> Result<Runner, String> {
        let mut why = Vec::new();
        for place in windows::places() {
            match windows_runner(&place.root, place.version.as_deref()).and_then(|r| probe(r, place.msix)) {
                Ok(runner) => return Ok(runner),
                Err(e) => why.push(e),
            }
        }
        Err(unavailable("JASP isn't installed (Coralline looks in Program Files, at the program that opens .jasp files, and at JASP from the Microsoft Store).", why))
    }

    /// JASP on macOS: /Applications, then ~/Applications, then wherever Spotlight finds JASP's bundle id; in each
    /// folder the newest version first
    #[cfg(target_os = "macos")]
    fn macos() -> Result<Runner, String> {
        mac_find()
    }
}

/// `Runner::macos`, compiled on every Unix so Linux checks it too
#[cfg(unix)]
fn mac_find() -> Result<Runner, String> {
    {
        let mut apps = Vec::new();
        let home = std::env::var_os("HOME").map(PathBuf::from);
        for folder in [Some(PathBuf::from("/Applications")), home.map(|h| h.join("Applications"))].into_iter().flatten() {
            let mut found: Vec<(Vec<u32>, PathBuf)> = std::fs::read_dir(&folder)
                .into_iter()
                .flatten()
                .flatten()
                .map(|e| e.path())
                .filter(|p| p.extension() == Some(OsStr::new("app")))
                .filter_map(|p| mac_bundle(&p).filter(|(id, _)| id == MAC_BUNDLE_ID).map(|(_, v)| (version_parts(&v), p)))
                .collect();
            found.sort_by(|a, b| b.0.cmp(&a.0));
            apps.extend(found.into_iter().map(|(_, p)| p));
        }
        if let Ok(out) = Command::new("mdfind").arg(format!("kMDItemCFBundleIdentifier == '{MAC_BUNDLE_ID}'")).output() {
            use std::os::unix::ffi::OsStrExt;
            for line in out.stdout.split(|&b| b == b'\n').filter(|l| !l.is_empty()) {
                let p = PathBuf::from(OsStr::from_bytes(line));
                if !apps.contains(&p) {
                    apps.push(p);
                }
            }
        }
        let mut why = Vec::new();
        for app in apps {
            match mac_runner(&app).and_then(|r| probe(r, false)) {
                Ok(runner) => return Ok(runner),
                Err(e) => why.push(e),
            }
        }
        Err(unavailable("JASP isn't in Applications, and Spotlight doesn't know of it.", why))
    }
}

impl Runner {

    /// The command for one run: `script_args` after the runner's own arguments, `temp` as R's temporary folder
    /// (None: R's default), `fonts` as the folder of the fonts Coralline ships. On top of the runner's environment,
    /// R gets `R_LIBS_USER`, `R_PROFILE_USER`, `R_ENVIRON_USER`, `R_PROFILE` and `R_ENVIRON` set to a file that doesn't
    /// exist and empty `R_LIBS` and `R_LIBS_SITE`, so no other R set-up (a CRAN R's library, ~/.Rprofile, ~/.Renviron,
    /// R_LIBS from the user's shell, which reach even the Flatpak) gets into JASP's R.
    pub(crate) fn command(&self, work: &Path, temp: Option<&Path>, fonts: &Path, script_args: &[&OsStr]) -> Command {
        let mut command = Command::new(&self.program);
        command.args(&self.args);
        let mut env = self.env.clone();
        if let Some(temp) = temp {
            env.push(("TMPDIR".into(), temp.into()));
        }
        env.push(("CORALLINE_FONTS".into(), fonts.into()));
        let none = work.join("no-user-r");
        for name in ["R_LIBS_USER", "R_PROFILE_USER", "R_ENVIRON_USER", "R_PROFILE", "R_ENVIRON"] {
            env.push((name.into(), none.clone().into()));
        }
        for name in ["R_LIBS", "R_LIBS_SITE"] {
            env.push((name.into(), "".into()));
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

    /// Ties a started run to Coralline: on Windows a Job Object that kills R and everything it started when the run
    /// is stopped, and when Coralline ends without stopping it (a crash), as closing the job's last handle does
    pub(crate) fn guard(&self, child: &std::process::Child) -> Guard {
        #[cfg(windows)]
        if self.sandbox == Sandbox::None {
            return Guard(windows::Job::attach(child));
        }
        let _ = child;
        Guard(None)
    }

    /// Stops a run and everything it started. Flatpak: killing its process ends the sandbox (`--die-with-parent`).
    /// Unix: first every process that descends from the run's R, each with its group: the R sessions figures.R
    /// starts, whose process ids it writes to `sessions` (sessions.R: processx gives each a session of its own,
    /// outside R's group), and any other found in the live process table; an id in `sessions` the system has given
    /// since to another program doesn't descend from R and is left alone. Then R and its own group (processx's
    /// supervisor is in it). Windows: the Job Object, which holds the sessions too; without one, taskkill on R's process tree,
    /// which reaches the sessions while R runs (the ids in `sessions` aren't used there: Windows reuses them soon).
    pub(crate) fn stop(&self, child: &mut std::process::Child, guard: &Guard, sessions: &Path) {
        if self.sandbox == Sandbox::None {
            #[cfg(unix)]
            {
                let r = child.id();
                let started: Vec<u32> = std::fs::read_to_string(sessions).unwrap_or_default().lines().filter_map(|l| l.trim().parse().ok()).collect();
                let listed: Vec<u32> = started.iter().copied().filter(|&pid| descends_from(pid, r)).collect();
                // and whatever else descends from R now, whether or not its id was written down (a session started
                // some other way, or killed before its id reached the file): found from the live process table, a few
                // times over, since a session may start another while the first ones are being stopped
                let mut stopped: Vec<u32> = Vec::new();
                for round in 0..3 {
                    let mut now = descendants(r);
                    if round == 0 {
                        now.extend(listed.iter().copied());
                    }
                    now.retain(|pid| !stopped.contains(pid));
                    now.sort_unstable();
                    now.dedup();
                    if now.is_empty() {
                        break;
                    }
                    for &pid in &now {
                        kill_with_group(pid);
                    }
                    stopped.extend(now);
                }
                if std::env::var_os("CORALLINE_TRACE_STOP").is_some() {
                    // for CI: what was listed, each one's parent, and what was stopped
                    let parents: Vec<String> = started.iter().map(|&pid| format!("{pid} (parent {:?})", parent_of(pid))).collect();
                    eprintln!("stopping R {r}: sessions listed {parents:?}, descendants stopped {stopped:?}");
                }
                kill_with_group(r);
            }
            #[cfg(windows)]
            match &guard.0 {
                Some(job) => job.kill(),
                None => {
                    let _ = taskkill(child.id());
                }
            }
            let _ = sessions;
        }
        let _ = guard;
        let _ = child.kill();
        let _ = child.wait();
    }
}

/// Unix: a process's parent (from /proc on Linux, the kernel's proc_pidinfo on a Mac, else from ps), or None when it
/// is gone
#[cfg(unix)]
pub(crate) fn parent_of(pid: u32) -> Option<u32> {
    if let Ok(stat) = std::fs::read_to_string(format!("/proc/{pid}/stat")) {
        // "pid (name) state ppid ...": the name may hold spaces and brackets, so after the last ")"
        return stat.rsplit_once(')')?.1.split_whitespace().nth(1)?.parse().ok();
    }
    if std::path::Path::new("/proc/self/stat").exists() {
        return None; // a Linux /proc without this process: it is gone
    }
    #[cfg(target_os = "macos")]
    {
        // SAFETY: proc_pidinfo fills at most `size` bytes of a zeroed proc_bsdinfo
        let mut info: libc::proc_bsdinfo = unsafe { std::mem::zeroed() };
        let size = std::mem::size_of::<libc::proc_bsdinfo>() as libc::c_int;
        let n = unsafe { libc::proc_pidinfo(libc::c_int::try_from(pid).ok()?, libc::PROC_PIDTBSDINFO, 0, (&mut info as *mut libc::proc_bsdinfo).cast(), size) };
        if n == size {
            return Some(info.pbi_ppid);
        }
    }
    parent_from_ps(pid)
}

/// A process's parent as ps tells it (a Mac has no /proc); ps pads the number with spaces
#[cfg(unix)]
pub(crate) fn parent_from_ps(pid: u32) -> Option<u32> {
    let out = Command::new("ps").args(["-o", "ppid=", "-p", &pid.to_string()]).output().ok()?;
    String::from_utf8_lossy(&out.stdout).trim().parse().ok()
}

/// Unix: whether `pid` is a child, grandchild or later descendant of `ancestor`, walking up its parents while
/// they run (an id that belongs to another program now has a chain that doesn't reach `ancestor`)
#[cfg(unix)]
pub(crate) fn descends_from(pid: u32, ancestor: u32) -> bool {
    let mut current = pid;
    for _ in 0..64 {
        match parent_of(current) {
            Some(parent) if parent == ancestor => return true,
            Some(parent) if parent > 1 && parent != current => current = parent,
            _ => return false,
        }
    }
    false
}

/// Unix: kills a process and its process group (a session's, which processx or R made it leader of, or R's own),
/// unless that group is Coralline's own
#[cfg(unix)]
fn kill_with_group(pid: u32) {
    let Ok(pid) = libc::pid_t::try_from(pid) else { return };
    // SAFETY: getpgid and kill on a process id; a group is signalled only when it isn't this process's own
    unsafe {
        let group = libc::getpgid(pid);
        if group > 1 && group != libc::getpgrp() {
            libc::kill(-group, libc::SIGKILL);
        }
        libc::kill(pid, libc::SIGKILL);
    }
}

/// Unix: every running process with its parent (/proc on Linux, the kernel's process list on a Mac, else ps)
#[cfg(unix)]
fn process_table() -> Vec<(u32, u32)> {
    if let Ok(entries) = std::fs::read_dir("/proc") {
        let pids: Vec<u32> = entries.flatten().filter_map(|e| e.file_name().to_str()?.parse().ok()).collect();
        if !pids.is_empty() {
            return pids.into_iter().filter_map(|pid| Some((pid, parent_of(pid)?))).collect();
        }
    }
    #[cfg(target_os = "macos")]
    {
        let mut pids = vec![0 as libc::pid_t; 8192];
        // SAFETY: the buffer's size in bytes is given; the call returns how many ids it wrote
        let n = unsafe { libc::proc_listallpids(pids.as_mut_ptr().cast(), (pids.len() * std::mem::size_of::<libc::pid_t>()) as libc::c_int) };
        if n > 0 {
            return pids[..(n as usize).min(pids.len())].iter().filter_map(|&pid| u32::try_from(pid).ok()).filter(|&pid| pid > 0).filter_map(|pid| Some((pid, parent_of(pid)?))).collect();
        }
    }
    let out = Command::new("ps").args(["-axo", "pid=,ppid="]).output().map(|o| String::from_utf8_lossy(&o.stdout).into_owned()).unwrap_or_default();
    out.lines()
        .filter_map(|line| {
            let mut parts = line.split_whitespace();
            Some((parts.next()?.parse().ok()?, parts.next()?.parse().ok()?))
        })
        .collect()
}

/// Unix: the running children of `ancestor`, their children and so on
#[cfg(unix)]
pub(crate) fn descendants(ancestor: u32) -> Vec<u32> {
    let table = process_table();
    let mut found = Vec::new();
    let mut next = vec![ancestor];
    while let Some(parent) = next.pop() {
        for &(pid, ppid) in &table {
            if ppid == parent && pid != ancestor && !found.contains(&pid) {
                found.push(pid);
                next.push(pid);
            }
        }
    }
    found
}

/// Windows: ends a process and every process it started
#[cfg(windows)]
fn taskkill(pid: u32) -> std::io::Result<std::process::ExitStatus> {
    use std::os::windows::process::CommandExt;
    Command::new("taskkill")
        .args(["/T", "/F", "/PID", &pid.to_string()])
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .creation_flags(CREATE_NO_WINDOW)
        .status()
}

/// What keeps a run's processes tied to Coralline (`Runner::guard`): a Job Object on Windows, nothing elsewhere
pub(crate) struct Guard(#[cfg(windows)] Option<windows::Job>, #[cfg(not(windows))] #[allow(dead_code)] Option<()>);

/// The reason figures can't be made, from what was tried
fn unavailable(nothing: &str, why: Vec<String>) -> String {
    if why.is_empty() {
        format!("{nothing} {WHERE}")
    } else {
        format!("{} {WHERE}", why.join(" "))
    }
}

/// Longest JASP's R may take to start and answer (`probe`)
const PROBE_LIMIT: std::time::Duration = std::time::Duration::from_secs(60);

/// Runs a command to its end and returns its output, or None when it takes longer than `limit` (then it is killed,
/// with its process group on Unix, where it gets one of its own)
fn run_for(mut command: Command, limit: std::time::Duration) -> std::io::Result<Option<std::process::Output>> {
    use std::io::Read;
    let mut child = command.spawn()?;
    let began = std::time::Instant::now();
    let status = loop {
        if let Some(status) = child.try_wait()? {
            break status;
        }
        if began.elapsed() > limit {
            #[cfg(unix)]
            if let Ok(group) = libc::pid_t::try_from(child.id()) {
                // SAFETY: the group the command was started in (process_group(0))
                unsafe { libc::kill(-group, libc::SIGKILL) };
            }
            let _ = child.kill();
            let _ = child.wait();
            return Ok(None);
        }
        std::thread::sleep(std::time::Duration::from_millis(50));
    };
    // (the few bytes R writes fit in the pipes, so reading after the end can't block it)
    let (mut stdout, mut stderr) = (Vec::new(), Vec::new());
    if let Some(mut o) = child.stdout.take() {
        let _ = o.read_to_end(&mut stdout);
    }
    if let Some(mut e) = child.stderr.take() {
        let _ = e.read_to_end(&mut stderr);
    }
    Ok(Some(std::process::Output { status, stdout, stderr }))
}

/// Runs JASP's R once (`-e`) before the first run, so a JASP whose R the system won't start says so here, and not as
/// a failed run: Windows refusing a Store (MSIX) package's R to other programs, macOS refusing a program it can't
/// check. Each R that worked is remembered for the rest of the session.
fn probe(runner: Runner, msix: bool) -> Result<Runner, String> {
    static WORKED: std::sync::Mutex<Vec<OsString>> = std::sync::Mutex::new(Vec::new());
    if WORKED.lock().map(|w| w.contains(&runner.program)).unwrap_or(false) {
        return Ok(runner);
    }
    let mut command = Command::new(&runner.program);
    command.args(["--vanilla", "-e", "cat('coralline-ok')"]).envs(runner.env.iter().map(|(k, v)| (k, v)));
    command.stdin(std::process::Stdio::null()).stderr(std::process::Stdio::piped()).stdout(std::process::Stdio::piped());
    #[cfg(windows)]
    std::os::windows::process::CommandExt::creation_flags(&mut command, CREATE_NO_WINDOW);
    #[cfg(unix)]
    std::os::unix::process::CommandExt::process_group(&mut command, 0);
    let shown = Path::new(&runner.program).display().to_string();
    let output = match run_for(command, PROBE_LIMIT) {
        Ok(Some(o)) => o,
        Ok(None) => return Err(format!("JASP's R ({shown}) didn't answer within {} seconds, so Coralline stopped it.", PROBE_LIMIT.as_secs())),
        Err(e) if msix && e.kind() == std::io::ErrorKind::PermissionDenied => {
            return Err(format!("JASP from the Microsoft Store or its MSIX package is installed, but Windows doesn't let other programs run its R ({shown}: access denied). Install JASP with the MSI or the zip from jasp-stats.org for figures."));
        }
        Err(e) => return Err(format!("JASP's R ({shown}) couldn't be started: {e}.")),
    };
    if String::from_utf8_lossy(&output.stdout).contains("coralline-ok") {
        if let Ok(mut w) = WORKED.lock() {
            w.push(runner.program.clone());
        }
        return Ok(runner);
    }
    #[cfg(unix)]
    let signal = std::os::unix::process::ExitStatusExt::signal(&output.status);
    #[cfg(not(unix))]
    let signal: Option<i32> = None;
    let detail = crate::figures::failure(output.status.code(), signal, &String::from_utf8_lossy(&output.stderr));
    if cfg!(target_os = "macos") && signal == Some(9) {
        return Err(format!("macOS didn't let JASP's R ({shown}) run. Open JASP once, so macOS checks it, then open your file again in Coralline."));
    }
    Err(format!("JASP's R ({shown}) didn't start: {detail}"))
}

/// The runner for a JASP installed in `root` on Windows (the folder with JASPDesktop.exe), with its version when it is
/// known (`JASP_VERSION`, which some modules read). Works on any system, so the tests check it against the unpacked
/// installers. The environment is what JASP gives its own engine, less what only JASP's engine needs.
pub(crate) fn windows_runner(root: &Path, version: Option<&str>) -> Result<Runner, String> {
    let r_home = root.join("R");
    let rscript = r_home.join("bin").join("x64").join("Rscript.exe");
    let modules = root.join("Modules");
    let shown = root.display();
    if !rscript.is_file() {
        return Err(format!("{shown} holds no JASP with R (R\\bin\\x64\\Rscript.exe)."));
    }
    if let Some(v) = version.filter(|v| version_parts(v) < version_parts(MIN_WINDOWS)) {
        return Err(format!("JASP {v} in {shown} is too old for figures: they need JASP {MIN_WINDOWS} or later on Windows."));
    }
    if !windows_layout(&modules) {
        return Err(format!("The JASP in {shown} is older than {MIN_WINDOWS}, whose packages figures can't read: they need JASP {MIN_WINDOWS} or later on Windows."));
    }
    let mut env: Vec<(OsString, OsString)> = vec![
        ("R_HOME".into(), r_home.clone().into()),
        ("RHOME".into(), r_home.clone().into()),
        ("TZDIR".into(), r_home.join("share").join("zoneinfo").into()),
        ("JAGS_HOME".into(), with_separator(&r_home.join("opt").join("jags"))),
        ("JASP_MODULES".into(), modules.join("binary_pkgs").into()),
        ("CORALLINE_MODULE_LIBS".into(), modules.join("module_libs").into()),
    ];
    if let Some(v) = version {
        env.push(("JASP_VERSION".into(), short_version(v).into()));
    }
    Ok(Runner { program: rscript.into(), args: Vec::new(), env, sandbox: Sandbox::None })
}

/// Whether `Modules` has the layout of JASP 0.98.8 and later on Windows: `manifests`, `module_libs`, and packages in
/// libraries of their own (`binary_pkgs\<hash>\<package>\DESCRIPTION`, where 0.98.1 and earlier had the package
/// itself at `binary_pkgs\<hash>\DESCRIPTION`). This is the version check: Windows JASP keeps no version in its files.
pub(crate) fn windows_layout(modules: &Path) -> bool {
    if !modules.join("manifests").is_dir() || !modules.join("module_libs").is_dir() {
        return false;
    }
    let Ok(entries) = std::fs::read_dir(modules.join("binary_pkgs")) else { return false };
    let mut nested = 0;
    for entry in entries.flatten().take(50) {
        let dir = entry.path();
        if dir.join("DESCRIPTION").exists() {
            return false;
        }
        if std::fs::read_dir(&dir).into_iter().flatten().flatten().any(|p| p.path().join("DESCRIPTION").is_file()) {
            nested += 1;
        }
    }
    nested > 0
}

/// macOS: JASP's bundle id
pub(crate) const MAC_BUNDLE_ID: &str = "org.jaspstats.jasp";

/// The runner for `JASP.app` (any name) on macOS: its R framework's Rscript, for this computer's processor when the
/// bundle has more than one. Works on any system, so the tests check it against the unpacked installer.
pub(crate) fn mac_runner(app: &Path) -> Result<Runner, String> {
    let contents = app.join("Contents");
    let shown = app.display();
    let (id, version) = mac_bundle(app).ok_or_else(|| format!("{shown} isn't an app (no Info.plist)."))?;
    if id != MAC_BUNDLE_ID {
        return Err(format!("{shown} isn't JASP ({id})."));
    }
    if version_parts(&version) < version_parts(MIN_MAC) {
        return Err(format!("JASP {version} in {shown} is older than the JASP figures were tested with: they need JASP {MIN_MAC} or later on a Mac."));
    }
    let arch = if cfg!(target_arch = "x86_64") { "x86_64" } else { "arm64" };
    let versions = contents.join("Frameworks").join("R.framework").join("Versions");
    let mut found: Vec<PathBuf> = std::fs::read_dir(&versions)
        .into_iter()
        .flatten()
        .flatten()
        .filter(|e| e.file_name() != "Current")
        .map(|e| e.path().join("Resources"))
        .filter(|r| r.join("bin").join("Rscript").is_file())
        .collect();
    found.sort_by_key(|r| !r.parent().and_then(|v| v.file_name()).is_some_and(|n| n.to_string_lossy().ends_with(arch)));
    let r_home = found.into_iter().next().ok_or_else(|| format!("JASP {version} in {shown} has no R (Contents/Frameworks/R.framework)."))?;
    // JASP's bin/R script reads JASP_R_HOME, and links resolve relative to the real folder
    let r_home = std::fs::canonicalize(&r_home).unwrap_or(r_home);
    let modules = contents.join("Modules");
    if !modules.join("module_libs").is_dir() {
        return Err(format!("JASP {version} in {shown} has no modules (Contents/Modules/module_libs)."));
    }
    let mut env: Vec<(OsString, OsString)> = vec![
        ("RHOME".into(), r_home.clone().into()),
        ("R_HOME".into(), r_home.clone().into()),
        ("JASP_R_HOME".into(), r_home.clone().into()),
        // an app started from Finder has no locale, and R in the C locale can't read UTF-8 names
        ("LANG".into(), "en_US.UTF-8".into()),
        ("LC_ALL".into(), "en_US.UTF-8".into()),
        ("TZDIR".into(), r_home.join("share").join("zoneinfo").into()),
        ("JAGS_HOME".into(), with_separator(&r_home.join("opt").join("jags").join("lib").join("JAGS"))),
        ("JASP_MODULES".into(), modules.join("binary_pkgs").into()),
        ("CORALLINE_MODULE_LIBS".into(), modules.join("module_libs").into()),
    ];
    if !version.is_empty() {
        env.push(("JASP_VERSION".into(), short_version(&version).into()));
    }
    Ok(Runner { program: r_home.join("bin").join("Rscript").into(), args: Vec::new(), env, sandbox: Sandbox::None })
}

/// A macOS app's bundle id and version (`CFBundleIdentifier`, `CFBundleVersion`) from its Info.plist (XML, as JASP's)
pub(crate) fn mac_bundle(app: &Path) -> Option<(String, String)> {
    let text = std::fs::read_to_string(app.join("Contents").join("Info.plist")).ok()?;
    let value = |key: &str| -> Option<String> {
        let after = &text[text.find(&format!("<key>{key}</key>"))? ..];
        let start = after.find("<string>")? + "<string>".len();
        let end = after[start..].find("</string>")?;
        Some(after[start..start + end].trim().to_string())
    };
    Some((value("CFBundleIdentifier")?, value("CFBundleVersion").unwrap_or_default()))
}

/// A version's numbers, for comparing ("0.98.8.0" > "0.98.1")
pub(crate) fn version_parts(v: &str) -> Vec<u32> {
    let mut parts: Vec<u32> = v.split(['.', '-', '_']).map_while(|p| p.parse().ok()).collect();
    while parts.last() == Some(&0) {
        parts.pop();
    }
    parts
}

/// The first three numbers of a version, as JASP gives modules its version ("0.99.0.0" becomes "0.99.0")
fn short_version(v: &str) -> String {
    v.split('.').take(3).collect::<Vec<_>>().join(".")
}

/// A folder's path with a separator at the end, as JASP sets JAGS_HOME
fn with_separator(path: &Path) -> OsString {
    let mut s = path.as_os_str().to_owned();
    s.push(std::path::MAIN_SEPARATOR_STR);
    s
}

/// The temporary folder R gets for a run, and a folder to remove after it. R refuses one whose path has a space
/// ("'R_TempDir' contains space"), so: `wanted` (in the work folder) when its path has none. Elsewhere than Windows,
/// none then, and R keeps its default (inside the sandbox for the Flatpak, $TMPDIR on a Mac). On Windows, where a
/// user name with a space puts one in every folder of the user's own: `wanted`'s short 8.3 name; else a folder of the
/// run's in the user's own %TEMP%, by its path or its short name; else a folder in `%ProgramData%\coralline-tmp`
/// that only this user (and the system) can open, set so when it is made. Never a folder other users can read: when
/// none of these works, the run stops with a message.
pub(crate) fn r_temp(wanted: &Path, run: &str) -> Result<(Option<PathBuf>, Option<PathBuf>), String> {
    if !has_space(wanted) {
        return Ok((Some(wanted.to_path_buf()), None));
    }
    #[cfg(windows)]
    {
        if let Some(short) = windows::short_path(wanted).filter(|s| !has_space(s)) {
            return Ok((Some(short), None));
        }
        if let Some(temp) = std::env::var_os("TEMP").map(PathBuf::from).filter(|t| t.is_absolute()) {
            if let Ok(own) = windows::private_dir(&temp, run) {
                let usable = if has_space(&own) { windows::short_path(&own).filter(|s| !has_space(s)) } else { Some(own.clone()) };
                match usable {
                    Some(path) => return Ok((Some(path), Some(own))),
                    None => {
                        let _ = std::fs::remove_dir(&own);
                    }
                }
            }
        }
        if let Some(data) = std::env::var_os("ProgramData").map(PathBuf::from).filter(|d| !has_space(d)) {
            let shared = data.join("coralline-tmp");
            if windows::safe_parent(&shared) {
                // what runs stopped halfway left (the app closed, the computer slept): older than a day can't be
                // running; other users' folders are closed to this user and stay
                let day = std::time::Duration::from_secs(24 * 60 * 60);
                for entry in std::fs::read_dir(&shared).into_iter().flatten().flatten() {
                    if entry.metadata().and_then(|m| m.modified()).ok().and_then(|t| t.elapsed().ok()).is_some_and(|age| age > day) {
                        let _ = std::fs::remove_dir_all(entry.path());
                    }
                }
                if let Ok(own) = windows::private_dir(&shared, run) {
                    return Ok((Some(own.clone()), Some(own)));
                }
            }
        }
        return Err("JASP's R needs a temporary folder whose path has no space, and there is none here: your user folder's name has a space and the drive has no short names. Set the TEMP variable to a folder of yours without a space (for example C:\\Temp\\you), then start Coralline again.".to_string());
    }
    #[allow(unreachable_code)]
    {
        let _ = run;
        Ok((None, None))
    }
}

/// Whether a path has a space in it (R takes no temporary folder with one), whatever its encoding
pub(crate) fn has_space(path: &Path) -> bool {
    #[cfg(unix)]
    return std::os::unix::ffi::OsStrExt::as_bytes(path.as_os_str()).contains(&b' ');
    #[cfg(windows)]
    return std::os::windows::ffi::OsStrExt::encode_wide(path.as_os_str()).any(|c| c == u16::from(b' '));
    #[cfg(not(any(unix, windows)))]
    return path.to_string_lossy().contains(' ');
}

/// An `--env=NAME=VALUE` option for Flatpak, with the value (a path) passed as bytes like `filesystem_arg`
pub(crate) fn env_arg(name: &OsStr, value: &OsStr) -> OsString {
    let mut arg = OsString::from("--env=");
    arg.push(name);
    arg.push("=");
    arg.push(value);
    arg
}

/// The `--filesystem` option that shares the work folder with JASP's sandbox. Flatpak reads anything after a `:` as
/// a mode (`:ro`, `:create`) and takes `\` as an escape, so both are escaped; the path is passed as bytes, so a
/// folder name that isn't UTF-8 still arrives as it is.
pub(crate) fn filesystem_arg(work: &Path) -> OsString {
    let mut arg = OsString::from("--filesystem=");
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
        arg = OsString::from_vec(bytes);
    }
    #[cfg(not(unix))]
    arg.push(work.to_string_lossy().replace('\\', "\\\\").replace(':', "\\:"));
    arg
}

/// Windows: start a console program (Rscript.exe, taskkill) without opening a console window
#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// The program in a file type's open command (`"C:\Program Files\JASP\JASPDesktop.exe" "%1"`), quoted or not
pub(crate) fn command_program(command: &str) -> Option<PathBuf> {
    let c = command.trim();
    let program = if let Some(rest) = c.strip_prefix('"') { &rest[..rest.find('"')?] } else { c.split(" \"").next()?.split(" %").next()?.trim() };
    (!program.is_empty()).then(|| PathBuf::from(program))
}

/// The MSIX packages JASP comes in (the download, the Store, the Store's beta, nightly builds)
pub(crate) const MSIX_NAMES: [&str; 4] = ["JASP.STANDALONE_", "45842JASP.JASP_", "45842JASP.JASPBeta_", "JASP.SIDELOAD.NIGHTLY_"];

/// An MSIX package's version, from its full name (`JASP.STANDALONE_0.99.0.0_x64__8wekyb3d8bbwe`)
pub(crate) fn msix_version(full_name: &str) -> Option<String> {
    let v = full_name.split('_').nth(1)?;
    (!version_parts(v).is_empty()).then(|| v.to_string())
}

#[cfg(windows)]
mod windows {
    use std::path::{Path, PathBuf};
    use windows_sys::Win32::Foundation::{CloseHandle, ERROR_SUCCESS, HANDLE};
    use windows_sys::Win32::System::Registry::{
        RegCloseKey, RegEnumKeyExW, RegGetValueW, RegOpenKeyExW, HKEY, HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, KEY_READ, RRF_RT_REG_SZ,
    };

    /// A place JASP may be installed: its folder, its version when the place says it, and whether it is an MSIX package
    pub(super) struct Place {
        pub root: PathBuf,
        pub version: Option<String>,
        pub msix: bool,
    }

    fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(Some(0)).collect()
    }

    /// A text value from the registry (`name` None: the key's default value)
    fn reg_text(root: HKEY, key: &str, name: Option<&str>) -> Option<String> {
        let key = wide(key);
        let name = name.map(wide);
        let name_ptr = name.as_ref().map_or(std::ptr::null(), |n| n.as_ptr());
        let mut size: u32 = 0;
        // SAFETY: valid NUL-terminated strings; the first call only asks for the size
        let first = unsafe { RegGetValueW(root, key.as_ptr(), name_ptr, RRF_RT_REG_SZ, std::ptr::null_mut(), std::ptr::null_mut(), &mut size) };
        if first != ERROR_SUCCESS || size == 0 {
            return None;
        }
        let mut buf = vec![0u16; (size as usize).div_ceil(2)];
        // SAFETY: buf holds `size` bytes
        let second = unsafe { RegGetValueW(root, key.as_ptr(), name_ptr, RRF_RT_REG_SZ, std::ptr::null_mut(), buf.as_mut_ptr().cast(), &mut size) };
        if second != ERROR_SUCCESS {
            return None;
        }
        let end = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
        Some(String::from_utf16_lossy(&buf[..end]))
    }

    /// The names of a registry key's subkeys
    fn reg_subkeys(root: HKEY, key: &str) -> Vec<String> {
        let key = wide(key);
        let mut handle: HKEY = std::ptr::null_mut();
        // SAFETY: valid NUL-terminated string; the handle is closed below
        if unsafe { RegOpenKeyExW(root, key.as_ptr(), 0, KEY_READ, &mut handle) } != ERROR_SUCCESS {
            return Vec::new();
        }
        let mut names = Vec::new();
        for i in 0.. {
            let mut buf = [0u16; 512];
            let mut len = buf.len() as u32;
            // SAFETY: buf holds len characters
            let r = unsafe { RegEnumKeyExW(handle, i, buf.as_mut_ptr(), &mut len, std::ptr::null(), std::ptr::null_mut(), std::ptr::null_mut(), std::ptr::null_mut()) };
            if r != ERROR_SUCCESS {
                break;
            }
            names.push(String::from_utf16_lossy(&buf[..len as usize]));
        }
        // SAFETY: opened above
        unsafe { RegCloseKey(handle) };
        names
    }

    /// The version of JASP installed with its MSI (the Uninstall entry's DisplayVersion; the MSI keeps no install
    /// folder there), the newest when there are several
    fn msi_version() -> Option<String> {
        let uninstall = r"Software\Microsoft\Windows\CurrentVersion\Uninstall";
        let mut found: Vec<String> = reg_subkeys(HKEY_LOCAL_MACHINE, uninstall)
            .into_iter()
            .filter(|key| reg_text(HKEY_LOCAL_MACHINE, &format!(r"{uninstall}\{key}"), Some("DisplayName")).is_some_and(|n| n.starts_with("JASP")))
            .filter_map(|key| reg_text(HKEY_LOCAL_MACHINE, &format!(r"{uninstall}\{key}"), Some("DisplayVersion")))
            .collect();
        found.sort_by_key(|v| std::cmp::Reverse(super::version_parts(v)));
        found.into_iter().next()
    }

    /// Where JASP may be, in this order, leaving out folders that don't exist: the `.jasp` file type's open command
    /// (all users, then this user), Program Files' `JASP` folder and other folders starting with JASP (a zip
    /// unpacked there), then the MSIX packages (the version comes from the package's name). The MSI's version goes
    /// with the open command's folder and Program Files\JASP, where the MSI installs.
    pub(super) fn places() -> Vec<Place> {
        let mut places: Vec<Place> = Vec::new();
        let mut add = |root: PathBuf, version: Option<String>, msix: bool| {
            if root.is_dir() && !places.iter().any(|p| p.root == root) {
                places.push(Place { root, version, msix });
            }
        };
        let msi = msi_version();
        for root in [HKEY_LOCAL_MACHINE, HKEY_CURRENT_USER] {
            if let Some(program) = reg_text(root, r"Software\Classes\JASP.Document\shell\open\command", None).and_then(|c| super::command_program(&c)) {
                if let Some(folder) = program.parent() {
                    add(folder.to_path_buf(), msi.clone(), false);
                }
            }
        }
        for var in ["ProgramW6432", "ProgramFiles"] {
            let Some(pf) = std::env::var_os(var).map(PathBuf::from) else { continue };
            add(pf.join("JASP"), msi.clone(), false);
            let mut others: Vec<PathBuf> = std::fs::read_dir(&pf)
                .into_iter()
                .flatten()
                .flatten()
                .map(|e| e.path())
                .filter(|p| p.file_name().is_some_and(|n| n.to_string_lossy().to_ascii_uppercase().starts_with("JASP")))
                .collect();
            others.sort_by(|a, b| b.cmp(a));
            for other in others {
                add(other, None, false);
            }
        }
        let packages = r"Software\Classes\Local Settings\Software\Microsoft\Windows\CurrentVersion\AppModel\Repository\Packages";
        let mut msix: Vec<(Vec<u32>, PathBuf, String)> = reg_subkeys(HKEY_CURRENT_USER, packages)
            .into_iter()
            .filter(|name| super::MSIX_NAMES.iter().any(|n| name.starts_with(n)))
            .filter_map(|name| {
                let root = reg_text(HKEY_CURRENT_USER, &format!(r"{packages}\{name}"), Some("PackageRootFolder"))?;
                let version = super::msix_version(&name)?;
                Some((super::version_parts(&version), PathBuf::from(root), version))
            })
            .collect();
        msix.sort_by(|a, b| b.0.cmp(&a.0));
        for (_, root, version) in msix {
            add(root, Some(version), true);
        }
        places
    }

    /// A path's short 8.3 form, when the drive has short names
    pub(super) fn short_path(path: &Path) -> Option<PathBuf> {
        use std::os::windows::ffi::{OsStrExt, OsStringExt};
        use windows_sys::Win32::Storage::FileSystem::GetShortPathNameW;
        let long: Vec<u16> = path.as_os_str().encode_wide().chain(Some(0)).collect();
        let mut buf = vec![0u16; 32768];
        // SAFETY: valid NUL-terminated input; buf holds its length
        let n = unsafe { GetShortPathNameW(long.as_ptr(), buf.as_mut_ptr(), buf.len() as u32) } as usize;
        (n > 0 && n < buf.len()).then(|| PathBuf::from(std::ffi::OsString::from_wide(&buf[..n])))
    }

    /// A new folder in `parent` that only the current user and the system can open (a protected DACL, set as it
    /// is made), with a random name; a name that exists already is never reused
    pub(super) fn private_dir(parent: &Path, run: &str) -> std::io::Result<PathBuf> {
        use std::hash::{BuildHasher, Hasher};
        use std::os::windows::ffi::OsStrExt;
        use windows_sys::Win32::Foundation::{GetLastError, LocalFree, ERROR_ALREADY_EXISTS};
        use windows_sys::Win32::Security::Authorization::{ConvertStringSecurityDescriptorToSecurityDescriptorW, SDDL_REVISION_1};
        use windows_sys::Win32::Security::{PSECURITY_DESCRIPTOR, SECURITY_ATTRIBUTES};
        use windows_sys::Win32::Storage::FileSystem::CreateDirectoryW;
        std::fs::create_dir_all(parent)?;
        let user = user_sid().ok_or_else(std::io::Error::last_os_error)?;
        let sddl = wide(&format!("D:P(A;OICI;FA;;;{user})(A;OICI;FA;;;SY)"));
        let mut sd: PSECURITY_DESCRIPTOR = std::ptr::null_mut();
        // SAFETY: a valid NUL-terminated SDDL string; the descriptor is freed below
        if unsafe { ConvertStringSecurityDescriptorToSecurityDescriptorW(sddl.as_ptr(), SDDL_REVISION_1, &mut sd, std::ptr::null_mut()) } == 0 {
            return Err(std::io::Error::last_os_error());
        }
        let attributes = SECURITY_ATTRIBUTES { nLength: std::mem::size_of::<SECURITY_ATTRIBUTES>() as u32, lpSecurityDescriptor: sd, bInheritHandle: 0 };
        let mut result = Err(std::io::Error::from(std::io::ErrorKind::AlreadyExists));
        for _ in 0..16 {
            let mut h = std::collections::hash_map::RandomState::new().build_hasher();
            h.write(run.as_bytes());
            h.write_u128(std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0));
            let dir = parent.join(format!("coralline-{:016x}", h.finish()));
            let path: Vec<u16> = dir.as_os_str().encode_wide().chain(Some(0)).collect();
            // SAFETY: valid path and attributes; the descriptor lives until LocalFree below
            if unsafe { CreateDirectoryW(path.as_ptr(), &attributes) } != 0 {
                result = Ok(dir);
                break;
            }
            // SAFETY: plain call
            let error = unsafe { GetLastError() };
            if error != ERROR_ALREADY_EXISTS {
                result = Err(std::io::Error::from_raw_os_error(error as i32));
                break;
            }
        }
        // SAFETY: allocated by ConvertStringSecurityDescriptorToSecurityDescriptorW
        unsafe { LocalFree(sd) };
        result
    }

    /// The current user's SID as text (S-1-5-21-...)
    fn user_sid() -> Option<String> {
        use windows_sys::Win32::Foundation::{LocalFree, HANDLE};
        use windows_sys::Win32::Security::Authorization::ConvertSidToStringSidW;
        use windows_sys::Win32::Security::{GetTokenInformation, TokenUser, TOKEN_QUERY, TOKEN_USER};
        use windows_sys::Win32::System::Threading::{GetCurrentProcess, OpenProcessToken};
        // SAFETY: the token is closed and the string freed below; the buffer is sized by the first call
        unsafe {
            let mut token: HANDLE = std::ptr::null_mut();
            if OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token) == 0 {
                return None;
            }
            let mut size = 0u32;
            GetTokenInformation(token, TokenUser, std::ptr::null_mut(), 0, &mut size);
            let mut buf = vec![0u64; (size as usize).div_ceil(8).max(1)];
            let ok = GetTokenInformation(token, TokenUser, buf.as_mut_ptr().cast(), size, &mut size) != 0;
            CloseHandle(token);
            if !ok {
                return None;
            }
            let user = &*(buf.as_ptr() as *const TOKEN_USER);
            let mut text: *mut u16 = std::ptr::null_mut();
            if ConvertSidToStringSidW(user.User.Sid, &mut text) == 0 {
                return None;
            }
            let len = (0..).take_while(|&i| *text.add(i) != 0).count();
            let sid = String::from_utf16_lossy(std::slice::from_raw_parts(text, len));
            LocalFree(text.cast());
            Some(sid)
        }
    }

    /// Whether a folder shared by every user (`%ProgramData%\coralline-tmp`) is one others can't have set up to
    /// read what goes in it: it is made now (then this user owns it), or the system, the administrators or this user
    /// own it
    pub(super) fn safe_parent(dir: &Path) -> bool {
        use std::os::windows::ffi::OsStrExt;
        use windows_sys::Win32::Foundation::LocalFree;
        use windows_sys::Win32::Security::Authorization::{ConvertSidToStringSidW, GetNamedSecurityInfoW, SE_FILE_OBJECT};
        use windows_sys::Win32::Security::{IsWellKnownSid, WinBuiltinAdministratorsSid, WinLocalSystemSid, OWNER_SECURITY_INFORMATION, PSECURITY_DESCRIPTOR, PSID};
        if std::fs::create_dir_all(dir).is_err() {
            return false;
        }
        let Some(user) = user_sid() else { return false };
        let path: Vec<u16> = dir.as_os_str().encode_wide().chain(Some(0)).collect();
        // SAFETY: the descriptor that holds the owner is freed below
        unsafe {
            let mut owner: PSID = std::ptr::null_mut();
            let mut sd: PSECURITY_DESCRIPTOR = std::ptr::null_mut();
            if GetNamedSecurityInfoW(path.as_ptr(), SE_FILE_OBJECT, OWNER_SECURITY_INFORMATION, &mut owner, std::ptr::null_mut(), std::ptr::null_mut(), std::ptr::null_mut(), &mut sd) != ERROR_SUCCESS {
                return false;
            }
            let mut safe = IsWellKnownSid(owner, WinLocalSystemSid) != 0 || IsWellKnownSid(owner, WinBuiltinAdministratorsSid) != 0;
            let mut text: *mut u16 = std::ptr::null_mut();
            if !safe && ConvertSidToStringSidW(owner, &mut text) != 0 {
                let len = (0..).take_while(|&i| *text.add(i) != 0).count();
                safe = String::from_utf16_lossy(std::slice::from_raw_parts(text, len)) == user;
                LocalFree(text.cast());
            }
            LocalFree(sd);
            safe
        }
    }

    /// A file or folder's DACL as Windows stores it, in SDDL (for tests): read back with the system's own calls
    #[cfg(test)]
    pub(super) fn dacl_sddl(path: &Path) -> Result<String, String> {
        use std::os::windows::ffi::OsStrExt;
        use windows_sys::Win32::Foundation::LocalFree;
        use windows_sys::Win32::Security::Authorization::{ConvertSecurityDescriptorToStringSecurityDescriptorW, GetNamedSecurityInfoW, SDDL_REVISION_1, SE_FILE_OBJECT};
        use windows_sys::Win32::Security::{DACL_SECURITY_INFORMATION, PSECURITY_DESCRIPTOR};
        let wide_path: Vec<u16> = path.as_os_str().encode_wide().chain(Some(0)).collect();
        // SAFETY: the descriptor and the string are freed below
        unsafe {
            let mut sd: PSECURITY_DESCRIPTOR = std::ptr::null_mut();
            let error = GetNamedSecurityInfoW(wide_path.as_ptr(), SE_FILE_OBJECT, DACL_SECURITY_INFORMATION, std::ptr::null_mut(), std::ptr::null_mut(), std::ptr::null_mut(), std::ptr::null_mut(), &mut sd);
            if error != ERROR_SUCCESS {
                return Err(format!("GetNamedSecurityInfoW: {}", std::io::Error::from_raw_os_error(error as i32)));
            }
            let mut text: *mut u16 = std::ptr::null_mut();
            let ok = ConvertSecurityDescriptorToStringSecurityDescriptorW(sd, SDDL_REVISION_1, DACL_SECURITY_INFORMATION, &mut text, std::ptr::null_mut()) != 0;
            let result = if ok {
                let len = (0..).take_while(|&i| *text.add(i) != 0).count();
                let s = String::from_utf16_lossy(std::slice::from_raw_parts(text, len));
                LocalFree(text.cast());
                Ok(s)
            } else {
                Err(format!("ConvertSecurityDescriptorToStringSecurityDescriptorW: {}", std::io::Error::last_os_error()))
            };
            LocalFree(sd);
            result
        }
    }

    /// Who an access entry is for, compared as SIDs (EqualSid), so the same whether SDDL writes the SID in full or
    /// as an alias (the built-in Administrator's is "LA")
    #[cfg(test)]
    #[derive(Debug, PartialEq)]
    pub(super) enum Who {
        User,
        System,
        Other(String),
    }

    /// An access entry: its type, who it is for, its flags and its rights
    #[cfg(test)]
    pub(super) type Entry = (u8, Who, u8, u32);

    /// A file or folder's DACL (for tests): whether it is protected, and its entries
    #[cfg(test)]
    pub(super) fn dacl_entries(path: &Path) -> Result<(bool, Vec<Entry>), String> {
        use std::os::windows::ffi::OsStrExt;
        use windows_sys::Win32::Foundation::LocalFree;
        use windows_sys::Win32::Security::Authorization::{ConvertSidToStringSidW, ConvertStringSidToSidW, GetNamedSecurityInfoW, SE_FILE_OBJECT};
        use windows_sys::Win32::Security::{
            AclSizeInformation, EqualSid, GetAce, GetAclInformation, GetSecurityDescriptorControl, ACCESS_ALLOWED_ACE, ACL, ACL_SIZE_INFORMATION, DACL_SECURITY_INFORMATION,
            PSECURITY_DESCRIPTOR, PSID, SE_DACL_PROTECTED,
        };
        let sid_of = |text: &str| -> Result<PSID, String> {
            let w = wide(text);
            let mut sid: PSID = std::ptr::null_mut();
            // SAFETY: valid NUL-terminated input; freed by the caller with LocalFree
            if unsafe { ConvertStringSidToSidW(w.as_ptr(), &mut sid) } == 0 {
                return Err(format!("ConvertStringSidToSidW({text}): {}", std::io::Error::last_os_error()));
            }
            Ok(sid)
        };
        let user = sid_of(&user_sid().ok_or("no SID for this user")?)?;
        let system = sid_of("S-1-5-18")?;
        let wide_path: Vec<u16> = path.as_os_str().encode_wide().chain(Some(0)).collect();
        // SAFETY: the descriptor, which holds the DACL, and the SIDs are freed below; each entry is read within the
        // ACL's own bounds as GetAce gives it
        let result = unsafe {
            let mut dacl: *mut ACL = std::ptr::null_mut();
            let mut sd: PSECURITY_DESCRIPTOR = std::ptr::null_mut();
            let error = GetNamedSecurityInfoW(wide_path.as_ptr(), SE_FILE_OBJECT, DACL_SECURITY_INFORMATION, std::ptr::null_mut(), std::ptr::null_mut(), &mut dacl, std::ptr::null_mut(), &mut sd);
            if error != ERROR_SUCCESS {
                Err(format!("GetNamedSecurityInfoW: {}", std::io::Error::from_raw_os_error(error as i32)))
            } else if dacl.is_null() {
                LocalFree(sd);
                Err("no DACL at all (open to everyone)".to_string())
            } else {
                let mut control = 0u16;
                let mut revision = 0u32;
                GetSecurityDescriptorControl(sd, &mut control, &mut revision);
                let mut info: ACL_SIZE_INFORMATION = std::mem::zeroed();
                GetAclInformation(dacl, (&mut info as *mut ACL_SIZE_INFORMATION).cast(), std::mem::size_of::<ACL_SIZE_INFORMATION>() as u32, AclSizeInformation);
                let mut entries = Vec::new();
                for i in 0..info.AceCount {
                    let mut ace: *mut core::ffi::c_void = std::ptr::null_mut();
                    if GetAce(dacl, i, &mut ace) == 0 {
                        continue;
                    }
                    let ace = &*(ace as *const ACCESS_ALLOWED_ACE);
                    let sid: PSID = (&ace.SidStart as *const u32).cast_mut().cast();
                    let who = if EqualSid(sid, user) != 0 {
                        Who::User
                    } else if EqualSid(sid, system) != 0 {
                        Who::System
                    } else {
                        let mut text: *mut u16 = std::ptr::null_mut();
                        let mut name = String::from("?");
                        if ConvertSidToStringSidW(sid, &mut text) != 0 {
                            let len = (0..).take_while(|&i| *text.add(i) != 0).count();
                            name = String::from_utf16_lossy(std::slice::from_raw_parts(text, len));
                            LocalFree(text.cast());
                        }
                        Who::Other(name)
                    };
                    entries.push((ace.Header.AceType, who, ace.Header.AceFlags, ace.Mask));
                }
                LocalFree(sd);
                Ok((control & SE_DACL_PROTECTED != 0, entries))
            }
        };
        // SAFETY: allocated by ConvertStringSidToSidW
        unsafe {
            LocalFree(user);
            LocalFree(system);
        }
        result
    }

    /// A Job Object that kills every process in it when it is closed: R, the R sessions figures.R starts, and
    /// anything they start
    pub(crate) struct Job(HANDLE);

    // SAFETY: a job handle can be used from any thread
    unsafe impl Send for Job {}

    impl Job {
        pub(crate) fn attach(child: &std::process::Child) -> Option<Job> {
            use std::os::windows::io::AsRawHandle;
            use windows_sys::Win32::System::JobObjects::{
                AssignProcessToJobObject, CreateJobObjectW, JobObjectExtendedLimitInformation, SetInformationJobObject,
                JOBOBJECT_EXTENDED_LIMIT_INFORMATION, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
            };
            // SAFETY: plain Win32 calls on a new job and the child's own handle; the job is closed on failure
            unsafe {
                let job = CreateJobObjectW(std::ptr::null(), std::ptr::null());
                if job.is_null() {
                    return None;
                }
                let mut info: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = std::mem::zeroed();
                info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
                let set = SetInformationJobObject(
                    job,
                    JobObjectExtendedLimitInformation,
                    (&info as *const JOBOBJECT_EXTENDED_LIMIT_INFORMATION).cast(),
                    std::mem::size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
                );
                if set == 0 || AssignProcessToJobObject(job, child.as_raw_handle() as HANDLE) == 0 {
                    CloseHandle(job);
                    return None;
                }
                Some(Job(job))
            }
        }

        pub(crate) fn kill(&self) {
            // SAFETY: the job handle is open until drop
            unsafe { windows_sys::Win32::System::JobObjects::TerminateJobObject(self.0, 1) };
        }
    }

    impl Drop for Job {
        fn drop(&mut self) {
            // SAFETY: closing the last handle kills what is left in the job (JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE)
            unsafe { CloseHandle(self.0) };
        }
    }
}

#[cfg(test)]
mod tests {
    use std::path::{Path, PathBuf};

    fn installers() -> PathBuf {
        std::env::var_os("CORALLINE_TEST_INSTALLERS").map(PathBuf::from).unwrap_or_else(|| {
            PathBuf::from(std::env::var_os("HOME").unwrap_or_default()).join(".cache/jasp-installers/x")
        })
    }

    fn env_of<'a>(r: &'a super::Runner, name: &str) -> Option<&'a std::ffi::OsStr> {
        r.env.iter().find(|(k, _)| k == name).map(|(_, v)| v.as_os_str())
    }

    #[test]
    fn versions_compare_by_their_numbers() {
        use super::version_parts as v;
        assert!(v("0.98.8") > v("0.98.1"));
        assert!(v("0.99.0.0") > v("0.98.8"));
        assert_eq!(v("0.98.8.0"), v("0.98.8"));
        assert!(v("0.98.10") > v("0.98.8"));
        assert!(v("0.98.1-release.803") < v("0.98.8"));
        assert_eq!(super::short_version("0.99.0.0"), "0.99.0");
        assert_eq!(super::msix_version("JASP.STANDALONE_0.99.0.0_x64__8wekyb3d8bbwe").as_deref(), Some("0.99.0.0"));
        assert_eq!(super::msix_version("JASP.STANDALONE"), None);
    }

    #[test]
    fn the_jasp_file_types_open_command_gives_jasps_folder() {
        let p = |c: &str| super::command_program(c).map(|p| p.to_string_lossy().into_owned());
        assert_eq!(p(r#""C:\Program Files\JASP\JASPDesktop.exe" "%1""#).as_deref(), Some(r"C:\Program Files\JASP\JASPDesktop.exe"));
        assert_eq!(p(r#"C:\JASP\JASPDesktop.exe "%1""#).as_deref(), Some(r"C:\JASP\JASPDesktop.exe"));
        assert_eq!(p(r"C:\JASP\JASPDesktop.exe %1").as_deref(), Some(r"C:\JASP\JASPDesktop.exe"));
        assert_eq!(p(r#""D:\Ħ ż\JASPDesktop.exe""#).as_deref(), Some(r"D:\Ħ ż\JASPDesktop.exe"));
        assert_eq!(p(""), None);
        assert_eq!(p(r#""unterminated"#), None);
    }

    /// A made-up Windows JASP in `dir`: R, and Modules in the layout of 0.98.8 and later (`nested`) or of earlier ones
    fn fake_windows(dir: &Path, nested: bool) {
        let _ = std::fs::remove_dir_all(dir);
        std::fs::create_dir_all(dir.join("R/bin/x64")).unwrap();
        std::fs::write(dir.join("R/bin/x64/Rscript.exe"), "").unwrap();
        for d in ["Modules/manifests", "Modules/module_libs/jaspDescriptives"] {
            std::fs::create_dir_all(dir.join(d)).unwrap();
        }
        let pkg = if nested { dir.join("Modules/binary_pkgs/aaaa/jaspBase") } else { dir.join("Modules/binary_pkgs/aaaa") };
        std::fs::create_dir_all(&pkg).unwrap();
        std::fs::write(pkg.join("DESCRIPTION"), "Package: jaspBase").unwrap();
    }

    #[test]
    fn windows_jasp_is_used_from_0_98_8_with_the_environment_jasp_gives_its_engine() {
        let dir = std::env::temp_dir().join(format!("coralline-winjasp-{}", std::process::id())).join("Program Files ħ").join("JASP");
        fake_windows(&dir, true);
        let r = super::windows_runner(&dir, Some("0.99.0.0")).unwrap();
        assert_eq!(Path::new(&r.program), dir.join("R").join("bin").join("x64").join("Rscript.exe"));
        assert_eq!(r.sandbox, super::Sandbox::None);
        assert_eq!(env_of(&r, "R_HOME"), Some(dir.join("R").as_os_str()));
        assert_eq!(env_of(&r, "RHOME"), Some(dir.join("R").as_os_str()));
        assert_eq!(env_of(&r, "TZDIR"), Some(dir.join("R").join("share").join("zoneinfo").as_os_str()));
        assert!(env_of(&r, "JAGS_HOME").unwrap().to_string_lossy().ends_with(&format!("jags{}", std::path::MAIN_SEPARATOR)));
        assert_eq!(env_of(&r, "JASP_MODULES"), Some(dir.join("Modules").join("binary_pkgs").as_os_str()));
        assert_eq!(env_of(&r, "CORALLINE_MODULE_LIBS"), Some(dir.join("Modules").join("module_libs").as_os_str()));
        assert_eq!(env_of(&r, "JASP_VERSION"), Some(std::ffi::OsStr::new("0.99.0")));
        assert!(super::windows_runner(&dir, None).is_ok(), "the zip says no version: the layout decides");
        let old = super::windows_runner(&dir, Some("0.98.1.0")).unwrap_err();
        assert!(old.contains("0.98.1.0") && old.contains("0.98.8 or later"), "{old}");
        fake_windows(&dir, false);
        let old = super::windows_runner(&dir, None).unwrap_err();
        assert!(old.contains("older than 0.98.8"), "{old}");
        let none = super::windows_runner(&dir.join("nothing"), None).unwrap_err();
        assert!(none.contains("Rscript.exe"), "{none}");
        std::fs::remove_dir_all(dir.parent().unwrap().parent().unwrap()).unwrap();
    }

    #[test]
    fn the_unpacked_windows_installers_are_read_as_jasp_would() {
        for (name, ok) in [("Windows-0.99.0", true), ("Windows-0.98.8", true), ("msi-0.99.0/ProgramFiles64Folder/JASP", true)] {
            let root = installers().join(name);
            if !root.join("JASPDesktop.exe").exists() {
                eprintln!("skipped: no unpacked {name}");
                continue;
            }
            assert_eq!(super::windows_runner(&root, None).is_ok(), ok, "{name}");
        }
    }

    #[test]
    fn the_unpacked_mac_installer_is_read_as_jasp_would() {
        let app = installers().join("mac-0.99.0/JASP-0.99.0.0-macOS-arm64/JASP.app");
        if !app.join("Contents/Info.plist").exists() {
            eprintln!("skipped: no unpacked JASP.app");
            return;
        }
        assert_eq!(super::mac_bundle(&app), Some((super::MAC_BUNDLE_ID.to_string(), "0.99.0.0".to_string())));
        let r = super::mac_runner(&app).unwrap();
        let program = PathBuf::from(&r.program);
        assert!(program.ends_with("4.5-arm64/Resources/bin/Rscript"), "{}", program.display());
        let home = env_of(&r, "RHOME").unwrap();
        assert_eq!(env_of(&r, "R_HOME"), Some(home));
        assert_eq!(env_of(&r, "JASP_R_HOME"), Some(home));
        assert_eq!(env_of(&r, "LC_ALL"), Some(std::ffi::OsStr::new("en_US.UTF-8")));
        assert_eq!(env_of(&r, "JASP_VERSION"), Some(std::ffi::OsStr::new("0.99.0")));
        assert!(env_of(&r, "JAGS_HOME").unwrap().to_string_lossy().ends_with("opt/jags/lib/JAGS/"));
        assert!(Path::new(env_of(&r, "CORALLINE_MODULE_LIBS").unwrap()).ends_with("Contents/Modules/module_libs"));
    }

    #[test]
    fn a_mac_app_that_isnt_jasp_is_passed_over() {
        let app = std::env::temp_dir().join(format!("coralline-notjasp-{}", std::process::id())).join("Other.app");
        std::fs::create_dir_all(app.join("Contents")).unwrap();
        std::fs::write(app.join("Contents/Info.plist"), "<plist><dict><key>CFBundleIdentifier</key>\n<string>org.example.other</string></dict></plist>").unwrap();
        let e = super::mac_runner(&app).unwrap_err();
        assert!(e.contains("isn't JASP"), "{e}");
        assert!(super::mac_runner(&app.with_file_name("Missing.app")).unwrap_err().contains("no Info.plist"));
        std::fs::write(app.join("Contents/Info.plist"), "<plist><dict><key>CFBundleIdentifier</key><string>org.jaspstats.jasp</string><key>CFBundleVersion</key><string>0.98.1.0</string></dict></plist>").unwrap();
        let old = super::mac_runner(&app).unwrap_err();
        assert!(old.contains("0.98.1.0") && old.contains("0.99.0 or later"), "{old}");
        std::fs::remove_dir_all(app.parent().unwrap()).unwrap();
    }

    /// Windows: the private folder R may get is closed to everyone but this user and the system from the start
    /// (a protected DACL, no inherited entries), and gets a new name each time
    #[cfg(windows)]
    #[test]
    fn rs_private_temporary_folder_on_windows_is_for_this_user_only() {
        let parent = std::env::temp_dir().join(format!("coralline-private-{}", std::process::id()));
        let a = super::windows::private_dir(&parent, "1").unwrap();
        let b = super::windows::private_dir(&parent, "1").unwrap();
        assert_ne!(a, b, "a new name each time");
        // the DACL as stored, read back with the system's own calls and compared as SIDs: protected, exactly this
        // user and the system, each allowed full control for the folder and all in it (OI, CI), nothing inherited
        use super::windows::Who;
        let full = windows_sys::Win32::Storage::FileSystem::FILE_ALL_ACCESS;
        let (oi, ci, inherited) = (windows_sys::Win32::Security::OBJECT_INHERIT_ACE as u8, windows_sys::Win32::Security::CONTAINER_INHERIT_ACE as u8, windows_sys::Win32::Security::INHERITED_ACE as u8);
        let sddl = super::windows::dacl_sddl(&a).unwrap_or_else(|e| e);
        let (protected, entries) = super::windows::dacl_entries(&a).unwrap();
        assert!(protected, "protected: {sddl}");
        assert_eq!(entries, vec![(0, Who::User, oi | ci, full), (0, Who::System, oi | ci, full)], "the folder's DACL: {sddl}");
        // this user can work in it as R does: make a file and a folder, read the file back
        let file = a.join("Rf1a2b");
        std::fs::write(&file, "R writes here").unwrap();
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "R writes here");
        std::fs::create_dir(a.join("Rtmp1a2b")).unwrap();
        std::fs::write(a.join("Rtmp1a2b").join("x"), "x").unwrap();
        // what is made inside gets the same two, inherited
        let inner_sddl = super::windows::dacl_sddl(&file).unwrap_or_else(|e| e);
        let (_, inner) = super::windows::dacl_entries(&file).unwrap();
        assert_eq!(inner, vec![(0, Who::User, inherited, full), (0, Who::System, inherited, full)], "a file inside: {inner_sddl}");
        assert!(super::windows::safe_parent(&parent), "a folder this user made");
        std::fs::remove_dir_all(&parent).unwrap();
    }

    #[test]
    fn r_gets_no_temporary_folder_with_a_space() {
        let plain = Path::new("/c/work/tmp-1");
        assert_eq!(super::r_temp(plain, "1"), Ok((Some(plain.to_path_buf()), None)));
        // on Unix R keeps its own (Windows tries short names and private folders first)
        #[cfg(unix)]
        assert_eq!(super::r_temp(Path::new("/home/a b/work/tmp-1"), "1"), Ok((None, None)));
    }
}

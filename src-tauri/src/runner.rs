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
        Err(unavailable("JASP isn't installed in a place Coralline knows (Program Files, or the .jasp file type's program).", why))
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
    /// R gets `R_LIBS_USER`, `R_PROFILE_USER` and `R_ENVIRON_USER` set to a file that doesn't exist (plus empty
    /// `R_LIBS` and `R_LIBS_SITE` outside the Flatpak), so the user's own R set-up (a CRAN R's library, ~/.Rprofile,
    /// ~/.Renviron) stays out.
    pub(crate) fn command(&self, work: &Path, temp: Option<&Path>, fonts: &Path, script_args: &[&OsStr]) -> Command {
        let mut command = Command::new(&self.program);
        command.args(&self.args);
        let mut env = self.env.clone();
        if let Some(temp) = temp {
            env.push(("TMPDIR".into(), temp.into()));
        }
        env.push(("CORALLINE_FONTS".into(), fonts.into()));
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
    /// Otherwise R's process group on Unix (figures.R starts an R per module), and on Windows the Job Object, or the
    /// whole process tree with taskkill when R couldn't be put in one.
    pub(crate) fn stop(&self, child: &mut std::process::Child, guard: &Guard) {
        if self.sandbox == Sandbox::None {
            #[cfg(unix)]
            if let Ok(group) = libc::pid_t::try_from(child.id()) {
                // SAFETY: kill() with a negative pid signals that process group, the one R was put in at its start
                unsafe { libc::kill(-group, libc::SIGKILL) };
            }
            #[cfg(windows)]
            match &guard.0 {
                Some(job) => job.kill(),
                None => {
                    use std::os::windows::process::CommandExt;
                    let _ = Command::new("taskkill")
                        .args(["/T", "/F", "/PID", &child.id().to_string()])
                        .stdout(std::process::Stdio::null())
                        .stderr(std::process::Stdio::null())
                        .creation_flags(CREATE_NO_WINDOW)
                        .status();
                }
            }
        }
        let _ = guard;
        let _ = child.kill();
        let _ = child.wait();
    }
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
    let shown = Path::new(&runner.program).display().to_string();
    let output = match command.output() {
        Ok(o) => o,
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
        return Err(format!("macOS didn't let JASP's R ({shown}) run. Open JASP once, so macOS checks it, then try again."));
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

/// The temporary folder R gets for a run: `wanted` (in the work folder) unless its path has a space, which R refuses
/// ("'R_TempDir' contains space"). Then, on Windows, its short 8.3 name, else `%ProgramData%\coralline-tmp\<run>`
/// (a user name with a space is in every folder of the user's own); elsewhere none, so R keeps its default (inside
/// the sandbox for the Flatpak). The second value is a folder to remove after the run.
pub(crate) fn r_temp(wanted: &Path, run: &str) -> (Option<PathBuf>, Option<PathBuf>) {
    if !has_space(wanted) {
        return (Some(wanted.to_path_buf()), None);
    }
    #[cfg(windows)]
    {
        if let Some(short) = windows::short_path(wanted).filter(|s| !has_space(s)) {
            return (Some(short), None);
        }
        if let Some(data) = std::env::var_os("ProgramData") {
            let shared = PathBuf::from(data).join("coralline-tmp");
            // what runs stopped halfway left (the app closed, the computer slept): older than a day can't be running;
            // other users' folders can't be removed and stay
            let day = std::time::Duration::from_secs(24 * 60 * 60);
            for entry in std::fs::read_dir(&shared).into_iter().flatten().flatten() {
                if entry.metadata().and_then(|m| m.modified()).ok().and_then(|t| t.elapsed().ok()).is_some_and(|age| age > day) {
                    let _ = std::fs::remove_dir_all(entry.path());
                }
            }
            let own = shared.join(run);
            if !has_space(&own) && std::fs::create_dir_all(&own).is_ok() {
                return (Some(own.clone()), Some(own));
            }
        }
    }
    let _ = run;
    (None, None)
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

    /// Where JASP may be, in this order: the `.jasp` file type's open command (all users, then this user), Program
    /// Files, then the MSIX packages (the version comes from the package's name)
    pub(super) fn places() -> Vec<Place> {
        let mut places: Vec<Place> = Vec::new();
        let mut add = |root: PathBuf, version: Option<String>, msix: bool| {
            if !places.iter().any(|p| p.root == root) {
                places.push(Place { root, version, msix });
            }
        };
        for root in [HKEY_LOCAL_MACHINE, HKEY_CURRENT_USER] {
            if let Some(program) = reg_text(root, r"Software\Classes\JASP.Document\shell\open\command", None).and_then(|c| super::command_program(&c)) {
                if let Some(folder) = program.parent() {
                    add(folder.to_path_buf(), None, false);
                }
            }
        }
        for var in ["ProgramW6432", "ProgramFiles"] {
            if let Some(pf) = std::env::var_os(var) {
                add(PathBuf::from(pf).join("JASP"), None, false);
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
        std::fs::remove_dir_all(app.parent().unwrap()).unwrap();
    }

    #[test]
    fn r_gets_no_temporary_folder_with_a_space() {
        let plain = Path::new("/c/work/tmp-1");
        assert_eq!(super::r_temp(plain, "1"), (Some(plain.to_path_buf()), None));
        // on Unix R keeps its own (Windows tries the short name and %ProgramData% first)
        #[cfg(unix)]
        assert_eq!(super::r_temp(Path::new("/home/a b/work/tmp-1"), "1"), (None, None));
    }
}

// Hides the console window on Windows release builds
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::ffi::OsString;
use std::io::Write;
use std::path::{Path, PathBuf};

const USAGE: &str = "Usage:\n  coralline [FILE.jasp]       open the app (with a file)\n  coralline --json FILE.jasp  print the file's tables as JSON\n  coralline --figures FILE.jasp  rerun the analyses in JASP's R and print the APA figures as JSON\n  coralline --version         print the version";

fn main() {
    // args_os, not args: on Linux a file name can be any bytes, and args() stops the program on one that isn't UTF-8.
    // Older macOS versions pass a -psn_... process number to an app opened from Finder: not a file
    let args: Vec<OsString> = std::env::args_os().skip(1).filter(|a| !a.as_encoded_bytes().starts_with(b"-psn_")).collect();
    if args.first().is_some_and(|a| a.as_encoded_bytes().starts_with(b"-")) {
        console::attach();
    }
    match args.first().and_then(|a| a.to_str()) {
        Some("--help") | Some("-h") => print_out(USAGE),
        Some("--version") | Some("-V") => print_out(&format!("coralline {}", env!("CARGO_PKG_VERSION"))),
        Some("--desktop-entry") => desktop_entry(),
        Some("--json") => {
            let path = file_argument(&args);
            match coralline_lib::jasp::read_path(&path) {
                Ok(file) => print_out(&serde_json::to_string(&file).expect("tables are valid JSON")),
                Err(e) => {
                    eprintln!("{}: {e}", path.display());
                    std::process::exit(1);
                }
            }
        }
        Some("--figures") => {
            let path = file_argument(&args);
            match coralline_lib::figures::render(&path) {
                Ok(figures) => print_out(&figures.to_string()),
                Err(e) => {
                    eprintln!("{}: {e}", path.display());
                    std::process::exit(1);
                }
            }
        }
        // A path that isn't UTF-8, as main itself passes it on (see open_app)
        Some(a) if a.starts_with(coralline_lib::OPEN_BYTES) => match coralline_lib::from_hex(&a[coralline_lib::OPEN_BYTES.len()..]) {
            Some(path) => open_app(Some(absolute(&path)), false),
            None => {
                eprintln!("{USAGE}");
                std::process::exit(2);
            }
        },
        _ => open_app(args.first().map(|a| absolute(Path::new(a))), true),
    }
}

/// The file after `--json` or `--figures`
fn file_argument(args: &[OsString]) -> PathBuf {
    match args.get(1) {
        Some(path) => PathBuf::from(path),
        None => {
            eprintln!("{USAGE}");
            std::process::exit(2);
        }
    }
}

/// Prints a line to standard output. println! stops the program with a panic when the reader has gone (a closed
/// pipe: `coralline --json f.jasp | head`); this ends quietly then, and with a message on other write errors.
fn print_out(text: &str) {
    let mut out = std::io::stdout().lock();
    if let Err(e) = writeln!(out, "{text}").and_then(|()| out.flush()) {
        if e.kind() != std::io::ErrorKind::BrokenPipe {
            eprintln!("couldn't write the output: {e}");
        }
        std::process::exit(1);
    }
}

/// The file's full path, so recent files and per-file settings work from any folder (`coralline data.jasp` gives
/// `/home/me/a/data.jasp`, not `data.jasp`).
fn absolute(path: &Path) -> PathBuf {
    std::path::absolute(path).unwrap_or_else(|_| path.to_path_buf())
}

/// `pass_on`: a path that isn't UTF-8 still has to be passed on as `--open-bytes` (false once it was)
#[cfg(feature = "app")]
fn open_app(file: Option<PathBuf>, pass_on: bool) {
    // When Coralline already runs, this program hands its command line to it as text, which would lose a path that
    // isn't UTF-8 (Linux). Such a path is passed on as hex instead: the program starts again with `--open-bytes=HEX`.
    #[cfg(unix)]
    if let Some(arg) = file.as_deref().filter(|_| pass_on).and_then(coralline_lib::to_hex) {
        use std::os::unix::process::CommandExt;
        if let Ok(program) = std::env::current_exe() {
            let error = std::process::Command::new(program).arg(arg).exec();
            eprintln!("couldn't restart Coralline with the file: {error}");
        }
    }
    #[cfg(not(unix))]
    let _ = pass_on;
    coralline_lib::run(file);
}

#[cfg(not(feature = "app"))]
fn open_app(_file: Option<PathBuf>, _pass_on: bool) {
    eprintln!("This build has no app window (built without the \"app\" feature).\n{USAGE}");
    std::process::exit(2);
}

/// Used by install.sh: adds Coralline to the Linux app menu
#[cfg(feature = "app")]
fn desktop_entry() {
    if let Err(e) = coralline_lib::install_desktop_entry() {
        eprintln!("{e}");
        std::process::exit(1);
    }
}

#[cfg(not(feature = "app"))]
fn desktop_entry() {}

#[cfg(test)]
mod tests {
    use super::absolute;

    #[test]
    fn relative_paths_become_absolute() {
        let path = absolute(std::path::Path::new("data.jasp"));
        assert!(path.is_absolute());
        assert_eq!(path, std::env::current_dir().unwrap().join("data.jasp"));
        let full = std::env::temp_dir().join("data.jasp");
        assert_eq!(absolute(&full), full);
    }

    #[cfg(unix)]
    #[test]
    fn file_names_that_are_not_utf8_are_kept() {
        use std::os::unix::ffi::OsStrExt;
        let name = std::ffi::OsStr::from_bytes(b"caf\xe9.jasp");
        let path = absolute(std::path::Path::new(name));
        assert_eq!(path.file_name().unwrap().as_bytes(), b"caf\xe9.jasp");
    }
}
/// The Windows release build is a window program, which Windows starts without a console, so what the command-line
/// options print would go nowhere. When started from Command Prompt or PowerShell, join that terminal's console.
/// Output that is already redirected (to a file or a pipe) is left as it is. Opening the window never gets here.
#[cfg(windows)]
mod console {
    use std::ffi::c_void;

    const ATTACH_PARENT_PROCESS: u32 = u32::MAX;
    const STD_OUTPUT_HANDLE: u32 = -11i32 as u32;
    const STD_ERROR_HANDLE: u32 = -12i32 as u32;
    const GENERIC_READ: u32 = 0x8000_0000;
    const GENERIC_WRITE: u32 = 0x4000_0000;
    const FILE_SHARE_READ: u32 = 1;
    const FILE_SHARE_WRITE: u32 = 2;
    const OPEN_EXISTING: u32 = 3;
    const INVALID_HANDLE_VALUE: isize = -1;

    #[link(name = "kernel32")]
    extern "system" {
        fn AttachConsole(process: u32) -> i32;
        fn GetStdHandle(which: u32) -> *mut c_void;
        fn SetStdHandle(which: u32, handle: *mut c_void) -> i32;
        fn CreateFileW(name: *const u16, access: u32, share: u32, security: *const c_void, disposition: u32, flags: u32, template: *mut c_void) -> *mut c_void;
    }

    fn missing(handle: *mut c_void) -> bool {
        handle.is_null() || handle as isize == INVALID_HANDLE_VALUE
    }

    pub fn attach() {
        unsafe {
            let saved = [(STD_OUTPUT_HANDLE, GetStdHandle(STD_OUTPUT_HANDLE)), (STD_ERROR_HANDLE, GetStdHandle(STD_ERROR_HANDLE))];
            // Both already go somewhere (a redirect, or a console build): nothing to do
            if saved.iter().all(|(_, handle)| !missing(*handle)) || AttachConsole(ATTACH_PARENT_PROCESS) == 0 {
                return;
            }
            let name: Vec<u16> = "CONOUT$\0".encode_utf16().collect();
            for (which, handle) in saved {
                if !missing(handle) {
                    // A redirect (coralline --json FILE > out.json) keeps going to its file
                    SetStdHandle(which, handle);
                } else if missing(GetStdHandle(which)) {
                    // Joining a console usually fills in the missing handles; if not, open the console's output
                    let console = CreateFileW(name.as_ptr(), GENERIC_READ | GENERIC_WRITE, FILE_SHARE_READ | FILE_SHARE_WRITE, std::ptr::null(), OPEN_EXISTING, 0, std::ptr::null_mut());
                    if !missing(console) {
                        SetStdHandle(which, console);
                    }
                }
            }
        }
    }
}

#[cfg(not(windows))]
mod console {
    pub fn attach() {}
}

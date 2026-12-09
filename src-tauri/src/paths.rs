//! Paths turned into text: file names the window's page carries, and the program in the launcher's Exec line.
#![cfg_attr(not(feature = "app"), allow(dead_code))]

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

/// A file name that isn't UTF-8 (possible on Linux, and on Windows with a lone surrogate) can't go to the page and
/// back as text. The page gets a readable version (bad bytes as U+FFFD) with the file's own id after it (`MARK`, a
/// hash of the real name, which the page leaves out when it shows the name), and the commands map that text back to
/// the real path. Names that are UTF-8 but have a U+FFFD in them get an id too, so every text with a U+FFFD is one
/// of these and every other text is the path itself: two files never share a text. The map is also kept in a small
/// file (`page-names.json` in the cache folder) for the files in the recent list, so such a file still opens from
/// there after a restart.
pub struct PageNames {
    names: Mutex<HashMap<String, PathBuf>>,
    file: Option<PathBuf>,
}

impl Default for PageNames {
    fn default() -> Self {
        PageNames::kept_in(Some(crate::jasp::cache_dir().join("page-names.json")))
    }
}

/// The most names kept in the file (the page also tells which ones its recent list still has: `keep_only`)
const KEPT_NAMES: usize = 50;

/// Starts the id after the readable name: a word joiner (invisible) and `[`, then 16 hex digits and `]`
pub const MARK: &str = "\u{2060}[";

impl PageNames {
    /// Names kept in `file` (none: only while the app runs)
    pub fn kept_in(file: Option<PathBuf>) -> Self {
        PageNames { names: Mutex::new(HashMap::new()), file }
    }

    /// The path as text for the page
    pub fn to_page(&self, path: &Path) -> String {
        let Some(text) = page_text(path) else {
            return path.to_string_lossy().into_owned();
        };
        if let Ok(mut names) = self.names.lock() {
            names.insert(text.clone(), path.to_path_buf());
        }
        if let (Some(file), Some(encoded)) = (&self.file, encode(path)) {
            let mut kept: Vec<(String, String)> = read_kept(file).into_iter().filter(|(t, _)| *t != text).collect();
            kept.push((text.clone(), encoded));
            write_kept(file, &kept);
        }
        text
    }

    /// The real path for text the page sends. A text with a U+FFFD that isn't known (any more) is refused: it can't
    /// be the path itself.
    pub fn real_path(&self, text: &str) -> Result<PathBuf, String> {
        if !text.contains('\u{fffd}') {
            return Ok(PathBuf::from(text));
        }
        if let Some(path) = self.names.lock().ok().and_then(|names| names.get(text).cloned()) {
            return Ok(path);
        }
        // a name shown before a restart
        self.file
            .as_deref()
            .and_then(|f| read_kept(f).into_iter().find(|(t, _)| t == text))
            .and_then(|(_, e)| decode(&e))
            .filter(|path| page_text(path).as_deref() == Some(text))
            .ok_or_else(|| "Coralline doesn't know this file's name any more (it has characters that need a special look-up). Open it again from its folder.".to_string())
    }

    /// Keeps in the file only the names the page still has (its recent files and the open file)
    pub fn keep_only(&self, texts: &[String]) {
        let Some(file) = &self.file else { return };
        let kept = read_kept(file);
        let left: Vec<(String, String)> = kept.iter().filter(|(t, _)| texts.contains(t)).cloned().collect();
        if left.len() != kept.len() {
            write_kept(file, &left);
        }
    }
}

/// The page text of a path that needs an id (not UTF-8, or UTF-8 with a U+FFFD), or None for one that is its text
fn page_text(path: &Path) -> Option<String> {
    if path.to_str().is_some_and(|t| !t.contains('\u{fffd}')) {
        return None;
    }
    let id = encode(path).map(|hex| fnv1a(hex.as_bytes())).unwrap_or(0);
    Some(format!("{}{MARK}{id:016x}]", path.to_string_lossy()))
}

/// 64-bit FNV-1a: an id that stays the same across runs and versions
fn fnv1a(bytes: &[u8]) -> u64 {
    bytes.iter().fold(0xcbf2_9ce4_8422_2325, |h: u64, b| (h ^ u64::from(*b)).wrapping_mul(0x0000_0100_0000_01b3))
}

fn write_kept(file: &Path, kept: &[(String, String)]) {
    let from = kept.len().saturating_sub(KEPT_NAMES);
    if let Ok(json) = serde_json::to_string(&kept[from..]) {
        let _ = std::fs::create_dir_all(file.parent().unwrap_or(Path::new(".")));
        let _ = std::fs::write(file, json);
    }
}

/// The names kept in the file, oldest first (none when it is missing or damaged)
fn read_kept(file: &Path) -> Vec<(String, String)> {
    std::fs::read(file)
        .ok()
        .filter(|bytes| bytes.len() < 1 << 20)
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_default()
}

/// The path's own bytes (Unix) or UTF-16 units (Windows) in hexadecimal
fn encode(path: &Path) -> Option<String> {
    #[cfg(unix)]
    {
        use std::os::unix::ffi::OsStrExt;
        Some(path.as_os_str().as_bytes().iter().map(|b| format!("{b:02x}")).collect())
    }
    #[cfg(windows)]
    {
        use std::os::windows::ffi::OsStrExt;
        Some(path.as_os_str().encode_wide().map(|u| format!("{u:04x}")).collect())
    }
    #[cfg(not(any(unix, windows)))]
    {
        let _ = path;
        None
    }
}

/// Bytes from hex digits (two per byte); None for anything else, `+` and `-` included (which `from_str_radix` takes)
pub fn hex_bytes(hex: &str) -> Option<Vec<u8>> {
    if !hex.bytes().all(|b| b.is_ascii_hexdigit()) || !hex.len().is_multiple_of(2) {
        return None;
    }
    let digit = |b: u8| (b as char).to_digit(16).map(|d| d as u8);
    hex.as_bytes().chunks(2).map(|c| Some(digit(c[0])? * 16 + digit(c[1])?)).collect()
}

fn decode(hex: &str) -> Option<PathBuf> {
    #[cfg(unix)]
    {
        use std::os::unix::ffi::OsStringExt;
        Some(PathBuf::from(std::ffi::OsString::from_vec(hex_bytes(hex)?)))
    }
    #[cfg(windows)]
    {
        use std::os::windows::ffi::OsStringExt;
        let bytes = hex_bytes(hex)?;
        if !bytes.len().is_multiple_of(2) {
            return None;
        }
        let units: Vec<u16> = bytes.chunks(2).map(|c| u16::from_be_bytes([c[0], c[1]])).collect();
        Some(PathBuf::from(std::ffi::OsString::from_wide(&units)))
    }
    #[cfg(not(any(unix, windows)))]
    {
        let _ = hex;
        None
    }
}

/// An XDG base folder from its variable (XDG_DATA_HOME, XDG_CACHE_HOME): None when it is unset, empty or relative,
/// which the XDG Base Directory Specification says to ignore
pub fn xdg_dir(variable: &str) -> Option<PathBuf> {
    std::env::var_os(variable).map(PathBuf::from).filter(|dir| dir.is_absolute())
}

/// The program the launcher should start. When an update has replaced the program file while it runs (install.sh
/// moves the new one over it), Linux gives the running copy's path with " (deleted)" added: the new program is at
/// the plain path. None when neither exists, or the path isn't UTF-8 (desktop entries are UTF-8 text).
#[cfg(any(target_os = "linux", test))] // the Linux launcher entry
pub fn launcher_program(exe: &Path) -> Option<String> {
    let path = if exe.is_file() {
        exe.to_path_buf()
    } else {
        let plain = PathBuf::from(exe.to_str()?.strip_suffix(" (deleted)")?);
        if !plain.is_file() {
            return None;
        }
        plain
    };
    path.into_os_string().into_string().ok()
}

/// The Exec line's command for a program and the file argument, escaped as the Desktop Entry Specification asks:
/// the path in double quotes with `"`, `` ` ``, `$` and `\` escaped by a backslash and `%` doubled, then the
/// string escapes of every value (a literal backslash ends up as four). A path with a `%` can't be used: see
/// `launcher_script`.
#[cfg(any(target_os = "linux", test))] // the Linux launcher entry
pub fn exec_value(program: &str) -> String {
    let mut quoted = String::from("\"");
    for c in program.chars() {
        match c {
            '"' | '`' | '$' | '\\' => {
                quoted.push('\\');
                quoted.push(c);
            }
            '%' => quoted.push_str("%%"),
            _ => quoted.push(c),
        }
    }
    quoted.push('"');
    format!("{} %f", entry_string(&quoted))
}

/// Whether the program has to be started through `launcher_script`: GLib (GNOME, gio) looks for the Exec line's
/// program before it turns `%%` back into `%`, so it refuses an entry whose program path has a `%` in it. (Starting
/// it through `env` instead would read a path that also has a `=` as a variable, and run the opened file.)
#[cfg(any(target_os = "linux", test))] // the Linux launcher entry
pub fn needs_launcher_script(program: &str) -> bool {
    program.contains('%')
}

/// A shell script that starts the program with the launcher's arguments, for a program path the Exec line can't hold
#[cfg(any(target_os = "linux", all(test, unix)))] // the Linux launcher entry
pub fn launcher_script(program: &str) -> String {
    format!(
        "#!/bin/sh\n# Starts Coralline for its launcher entry: the program's folder has a name the entry can't hold\nexec '{}' \"$@\"\n",
        program.replace('\'', "'\\''")
    )
}

/// A desktop entry string value: backslash, newline, tab and carriage return escaped
#[cfg(any(target_os = "linux", test))] // the Linux launcher entry
pub fn entry_string(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for c in text.chars() {
        match c {
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\t' => out.push_str("\\t"),
            '\r' => out.push_str("\\r"),
            _ => out.push(c),
        }
    }
    out
}

/// The value of an existing entry's Exec line, kept when the program's own path can't be used
#[cfg(any(target_os = "linux", test))] // the Linux launcher entry
pub fn existing_exec(entry: &str) -> Option<String> {
    // (not one that starts the program through env, which earlier builds wrote and which can run the opened file)
    entry.lines().find_map(|line| line.strip_prefix("Exec=")).map(str::to_string).filter(|v| !v.trim().is_empty() && !v.starts_with("env "))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exec_lines_are_escaped() {
        assert_eq!(exec_value("/home/me/.local/share/coralline/coralline"), r#""/home/me/.local/share/coralline/coralline" %f"#);
        assert_eq!(exec_value("/home/my apps/coralline"), r#""/home/my apps/coralline" %f"#);
        assert_eq!(exec_value(r#"/a/100% "b" $c `d`/coralline"#), r#""/a/100%% \\"b\\" \\$c \\`d\\`/coralline" %f"#);
        assert!(needs_launcher_script("/x/a=b%/coralline") && !needs_launcher_script("/x/a=b/coralline"));
        assert_eq!(exec_value(r"/a\b/coralline"), r#""/a\\\\b/coralline" %f"#);
    }

    #[test]
    fn a_replaced_program_is_found_at_its_plain_path() {
        let dir = tempfile::tempdir().unwrap();
        let exe = dir.path().join("coralline");
        std::fs::write(&exe, b"new").unwrap();
        let running = dir.path().join("coralline (deleted)");
        assert_eq!(launcher_program(&running), Some(exe.to_str().unwrap().to_string()));
        assert_eq!(launcher_program(&exe), Some(exe.to_str().unwrap().to_string()));
        std::fs::remove_file(&exe).unwrap();
        assert_eq!(launcher_program(&running), None, "neither exists");
        assert_eq!(launcher_program(&exe), None);
        assert_eq!(existing_exec("[Desktop Entry]\nExec=\"/x/coralline\" %f\nIcon=a\n").as_deref(), Some("\"/x/coralline\" %f"));
        assert_eq!(existing_exec("[Desktop Entry]\nIcon=a\n"), None);
        assert_eq!(existing_exec("[Desktop Entry]\nExec=env \"/x/a=b%%/coralline\" %f\n"), None);
    }

    #[cfg(unix)]
    #[test]
    fn names_that_are_not_utf8_come_back_from_the_page() {
        use std::os::unix::ffi::OsStrExt;
        let dir = tempfile::tempdir().unwrap();
        let kept = dir.path().join("cache").join("page-names.json");
        let names = PageNames::kept_in(Some(kept.clone()));
        let odd = Path::new(std::ffi::OsStr::from_bytes(b"/tmp/caf\xe9.jasp"));
        let text = names.to_page(odd);
        assert!(text.starts_with("/tmp/caf\u{fffd}.jasp\u{2060}["), "{text}");
        assert_eq!(text, names.to_page(odd), "the same file always gets the same text");
        assert_eq!(names.real_path(&text).unwrap(), odd);
        assert_eq!(names.real_path("/tmp/plain.jasp").unwrap(), PathBuf::from("/tmp/plain.jasp"));
        assert_eq!(names.to_page(Path::new("/tmp/plain.jasp")), "/tmp/plain.jasp");
        // after a restart (a new map), from the kept file
        assert_eq!(PageNames::kept_in(Some(kept.clone())).real_path(&text).unwrap(), odd);
        // names that differ only in bytes that aren't UTF-8 get texts of their own
        let other = Path::new(std::ffi::OsStr::from_bytes(b"/tmp/caf\xe8.jasp"));
        let other_text = names.to_page(other);
        assert_ne!(other_text, text);
        let restarted = PageNames::kept_in(Some(kept.clone()));
        assert_eq!(restarted.real_path(&text).unwrap(), odd);
        assert_eq!(restarted.real_path(&other_text).unwrap(), other);
        // a real UTF-8 name with a U+FFFD in it: its own text too, never the other file's
        let replaced = Path::new("/tmp/caf\u{fffd}.jasp");
        let replaced_text = names.to_page(replaced);
        assert!(replaced_text != text && replaced_text != other_text);
        assert_eq!(names.real_path(&replaced_text).unwrap(), replaced);
        // the bare readable text (no id) is nobody's: refused, not opened as some file
        assert!(names.real_path("/tmp/caf\u{fffd}.jasp").is_err());
        assert!(restarted.real_path(&format!("/tmp/caf\u{fffd}.jasp{MARK}0000000000000000]")).is_err());
        // only the names the page still has stay in the file
        names.keep_only(&[other_text.clone(), "/tmp/plain.jasp".into()]);
        let restarted = PageNames::kept_in(Some(kept.clone()));
        assert!(restarted.real_path(&text).is_err(), "gone from the recent files, gone from the file");
        assert_eq!(restarted.real_path(&other_text).unwrap(), other);
        for i in 0..60u8 {
            names.to_page(Path::new(std::ffi::OsStr::from_bytes(&[b'/', 0xff, i])));
        }
        assert_eq!(read_kept(&kept).len(), KEPT_NAMES);
        std::fs::write(&kept, b"damaged").unwrap();
        assert!(PageNames::kept_in(Some(kept)).real_path(&other_text).is_err(), "a damaged file is ignored");
    }

    #[cfg(unix)]
    #[test]
    fn the_launcher_script_starts_the_program_with_its_arguments() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let folder = dir.path().join(r#"a=b% 'q' $x "y" `z` \w"#);
        std::fs::create_dir(&folder).unwrap();
        let program = folder.join("coralline");
        let out = dir.path().join("args");
        std::fs::write(&program, format!("#!/bin/sh\nprintf '%s|' \"$0\" \"$@\" > '{}'\n", out.display())).unwrap();
        std::fs::set_permissions(&program, std::fs::Permissions::from_mode(0o755)).unwrap();
        let script = dir.path().join("launch");
        std::fs::write(&script, launcher_script(program.to_str().unwrap())).unwrap();
        let status = std::process::Command::new("sh").arg(&script).arg("x=1 y.jasp").status().unwrap();
        assert!(status.success());
        assert_eq!(std::fs::read_to_string(&out).unwrap(), format!("{}|x=1 y.jasp|", program.display()));
    }

    #[test]
    fn hex_is_only_hex() {
        assert_eq!(hex_bytes("2f61"), Some(vec![0x2f, 0x61]));
        assert_eq!(hex_bytes("2F61"), Some(vec![0x2f, 0x61]));
        for bad in ["+f", "-1", "2f6", " 2f", "2f\n", "zz", "\u{0663}\u{0663}"] {
            assert_eq!(hex_bytes(bad), None, "{bad:?}");
        }
    }
}

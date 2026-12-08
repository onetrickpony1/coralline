//! Paths turned into text: file names the window's page carries, and the program in the launcher's Exec line.
#![cfg_attr(not(feature = "app"), allow(dead_code))]

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

/// A file name that isn't UTF-8 (possible on Linux, and on Windows with a lone surrogate) can't go to the page and
/// back as text. The page gets a readable version (bad bytes as U+FFFD), and the commands map that text back to the
/// real path. The map is also kept in a small file (`page-names.json` in the cache folder, the last 50 names), so
/// such a file still opens from the recent files after a restart.
pub struct PageNames {
    names: Mutex<HashMap<String, PathBuf>>,
    file: Option<PathBuf>,
}

impl Default for PageNames {
    fn default() -> Self {
        PageNames::kept_in(Some(crate::jasp::cache_dir().join("page-names.json")))
    }
}

/// The most names kept in the file
const KEPT_NAMES: usize = 50;

impl PageNames {
    /// Names kept in `file` (none: only while the app runs)
    pub fn kept_in(file: Option<PathBuf>) -> Self {
        PageNames { names: Mutex::new(HashMap::new()), file }
    }

    /// The path as text for the page
    pub fn to_page(&self, path: &Path) -> String {
        if let Some(text) = path.to_str() {
            return text.to_string();
        }
        let text = path.to_string_lossy().into_owned();
        if let Ok(mut names) = self.names.lock() {
            names.insert(text.clone(), path.to_path_buf());
        }
        if let (Some(file), Some(encoded)) = (&self.file, encode(path)) {
            let mut kept: Vec<(String, String)> = read_kept(file).into_iter().filter(|(t, _)| *t != text).collect();
            kept.push((text.clone(), encoded));
            let from = kept.len().saturating_sub(KEPT_NAMES);
            if let Ok(json) = serde_json::to_string(&kept[from..]) {
                let _ = std::fs::create_dir_all(file.parent().unwrap_or(Path::new(".")));
                let _ = std::fs::write(file, json);
            }
        }
        text
    }

    /// The real path for text the page sends
    pub fn real_path(&self, text: &str) -> PathBuf {
        if let Some(path) = self.names.lock().ok().and_then(|names| names.get(text).cloned()) {
            return path;
        }
        // a name shown before a restart
        if text.contains('\u{fffd}') {
            if let Some(path) = self.file.as_deref().and_then(|f| read_kept(f).into_iter().rev().find(|(t, _)| t == text)).and_then(|(_, e)| decode(&e)) {
                return path;
            }
        }
        PathBuf::from(text)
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

fn decode(hex: &str) -> Option<PathBuf> {
    #[cfg(unix)]
    {
        use std::os::unix::ffi::OsStringExt;
        let bytes = (0..hex.len()).step_by(2).map(|i| hex.get(i..i + 2).and_then(|h| u8::from_str_radix(h, 16).ok())).collect::<Option<Vec<u8>>>()?;
        Some(PathBuf::from(std::ffi::OsString::from_vec(bytes)))
    }
    #[cfg(windows)]
    {
        use std::os::windows::ffi::OsStringExt;
        let units = (0..hex.len()).step_by(4).map(|i| hex.get(i..i + 4).and_then(|h| u16::from_str_radix(h, 16).ok())).collect::<Option<Vec<u16>>>()?;
        Some(PathBuf::from(std::ffi::OsString::from_wide(&units)))
    }
    #[cfg(not(any(unix, windows)))]
    {
        let _ = hex;
        None
    }
}

/// The program the launcher should start. When an update has replaced the program file while it runs (install.sh
/// moves the new one over it), Linux gives the running copy's path with " (deleted)" added: the new program is at
/// the plain path. None when neither exists, or the path isn't UTF-8 (desktop entries are UTF-8 text).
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
/// string escapes of every value (a literal backslash ends up as four). A path with a `%` is started through `env`.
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
    // GLib (GNOME, gio) checks that the program exists before it turns %% back into %, so it refuses the entry when
    // the path has a %; through env the first word is a program it finds
    let env = if program.contains('%') { "env " } else { "" };
    format!("{env}{} %f", entry_string(&quoted))
}

/// A desktop entry string value: backslash, newline, tab and carriage return escaped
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
pub fn existing_exec(entry: &str) -> Option<String> {
    entry.lines().find_map(|line| line.strip_prefix("Exec=")).map(str::to_string).filter(|v| !v.trim().is_empty())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exec_lines_are_escaped() {
        assert_eq!(exec_value("/home/me/.local/share/coralline/coralline"), r#""/home/me/.local/share/coralline/coralline" %f"#);
        assert_eq!(exec_value("/home/my apps/coralline"), r#""/home/my apps/coralline" %f"#);
        assert_eq!(exec_value(r#"/a/100% "b" $c `d`/coralline"#), r#"env "/a/100%% \\"b\\" \\$c \\`d\\`/coralline" %f"#);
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
        assert_eq!(text, "/tmp/caf\u{fffd}.jasp");
        assert_eq!(names.real_path(&text), odd);
        assert_eq!(names.real_path("/tmp/plain.jasp"), PathBuf::from("/tmp/plain.jasp"));
        assert_eq!(names.to_page(Path::new("/tmp/plain.jasp")), "/tmp/plain.jasp");
        // after a restart (a new map), from the kept file; a newer file with the same text wins
        assert_eq!(PageNames::kept_in(Some(kept.clone())).real_path(&text), odd);
        let other = Path::new(std::ffi::OsStr::from_bytes(b"/tmp/caf\xe8.jasp"));
        names.to_page(other);
        assert_eq!(PageNames::kept_in(Some(kept.clone())).real_path(&text), other);
        for i in 0..60u8 {
            names.to_page(Path::new(std::ffi::OsStr::from_bytes(&[b'/', 0xff, i])));
        }
        assert_eq!(read_kept(&kept).len(), KEPT_NAMES);
        std::fs::write(&kept, b"damaged").unwrap();
        assert_eq!(PageNames::kept_in(Some(kept)).real_path(&text), PathBuf::from(&text), "a damaged file is ignored");
    }
}

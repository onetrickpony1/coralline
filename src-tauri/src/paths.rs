//! Paths turned into text: file names the window's page carries, and the program in the launcher's Exec line.
#![cfg_attr(not(feature = "app"), allow(dead_code))]

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

/// A file name that isn't UTF-8 (possible on Linux) can't go to the page and back as text. The page gets a
/// readable version (bad bytes as U+FFFD), and the commands map that text back to the real path.
#[derive(Default)]
pub struct PageNames(Mutex<HashMap<String, PathBuf>>);

impl PageNames {
    /// The path as text for the page
    pub fn to_page(&self, path: &Path) -> String {
        if let Some(text) = path.to_str() {
            return text.to_string();
        }
        let text = path.to_string_lossy().into_owned();
        if let Ok(mut names) = self.0.lock() {
            names.insert(text.clone(), path.to_path_buf());
        }
        text
    }

    /// The real path for text the page sends
    pub fn from_page(&self, text: &str) -> PathBuf {
        self.0.lock().ok().and_then(|names| names.get(text).cloned()).unwrap_or_else(|| PathBuf::from(text))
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
/// string escapes of every value (a literal backslash ends up as four).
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
        assert_eq!(exec_value(r#"/a/100% "b" $c `d`/coralline"#), r#""/a/100%% \\"b\\" \\$c \\`d\\`/coralline" %f"#);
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
        let names = PageNames::default();
        let odd = Path::new(std::ffi::OsStr::from_bytes(b"/tmp/caf\xe9.jasp"));
        let text = names.to_page(odd);
        assert_eq!(text, "/tmp/caf\u{fffd}.jasp");
        assert_eq!(names.from_page(&text), odd);
        assert_eq!(names.from_page("/tmp/plain.jasp"), PathBuf::from("/tmp/plain.jasp"));
        assert_eq!(names.to_page(Path::new("/tmp/plain.jasp")), "/tmp/plain.jasp");
    }
}

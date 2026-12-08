pub mod data;
pub mod figures;
pub mod jasp;
mod paths;

#[cfg(feature = "app")]
mod app;
#[cfg(feature = "app")]
pub use app::{install_desktop_entry, run};

/// `coralline --open-bytes=HEX`: a file whose path isn't UTF-8, as the hex of its bytes (Linux)
pub const OPEN_BYTES: &str = "--open-bytes=";

/// The path in `--open-bytes=HEX`; None when the hex isn't valid or the system has no byte paths
pub fn from_hex(hex: &str) -> Option<std::path::PathBuf> {
    #[cfg(unix)]
    {
        use std::os::unix::ffi::OsStringExt;
        if hex.is_empty() || !hex.len().is_multiple_of(2) {
            return None;
        }
        let bytes = (0..hex.len()).step_by(2).map(|i| u8::from_str_radix(hex.get(i..i + 2)?, 16).ok()).collect::<Option<Vec<u8>>>()?;
        Some(std::path::PathBuf::from(std::ffi::OsString::from_vec(bytes)))
    }
    #[cfg(not(unix))]
    {
        let _ = hex;
        None
    }
}

/// The argument for a path that isn't UTF-8 (Linux), or None when it is
pub fn to_hex(path: &std::path::Path) -> Option<String> {
    #[cfg(unix)]
    {
        use std::os::unix::ffi::OsStrExt;
        if path.to_str().is_some() {
            return None;
        }
        Some(format!("{OPEN_BYTES}{}", path.as_os_str().as_bytes().iter().map(|b| format!("{b:02x}")).collect::<String>()))
    }
    #[cfg(not(unix))]
    {
        let _ = path;
        None
    }
}

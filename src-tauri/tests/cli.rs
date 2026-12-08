//! The command line, run as a program

use std::io::Write;
use std::process::{Command, Stdio};

/// A small .jasp file (a zip with analyses.json and no data) at `path`
fn write_jasp(path: &std::path::Path) {
    let mut z = zip::ZipWriter::new(std::fs::File::create(path).unwrap());
    z.start_file("analyses.json", zip::write::SimpleFileOptions::default()).unwrap();
    let title = "x".repeat(200_000); // more than a pipe holds
    z.write_all(format!(r#"{{"analyses": [{{"id": 1, "name": "Descriptives", "title": "{title}", "results": {{}}}}]}}"#).as_bytes()).unwrap();
    z.finish().unwrap();
}

#[cfg(unix)]
#[test]
fn json_reads_a_file_whose_name_is_not_utf8() {
    use std::os::unix::ffi::OsStrExt;
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join(std::ffi::OsStr::from_bytes(b"caf\xe9.jasp"));
    // macOS file systems refuse names that aren't UTF-8, so there only the missing-file case below can be tried
    if std::fs::File::create(&file).is_ok() {
        write_jasp(&file);
        let out = Command::new(env!("CARGO_BIN_EXE_coralline")).arg("--json").arg(&file).output().unwrap();
        assert!(out.status.success(), "{}", String::from_utf8_lossy(&out.stderr));
        assert!(out.stdout.starts_with(b"{\"analyses\""));
    }
    // a missing file with such a name gets a message, not a crash
    let out = Command::new(env!("CARGO_BIN_EXE_coralline")).arg("--json").arg(dir.path().join(std::ffi::OsStr::from_bytes(b"gone\xe9"))).output().unwrap();
    assert_eq!(out.status.code(), Some(1));
    assert!(!String::from_utf8_lossy(&out.stderr).contains("panicked"));
}

#[test]
fn json_into_a_closed_pipe_ends_without_a_panic() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("a.jasp");
    write_jasp(&file);
    let (reader, writer) = std::io::pipe().unwrap();
    drop(reader); // nobody reads: writing fails with a broken pipe
    let out = Command::new(env!("CARGO_BIN_EXE_coralline")).arg("--json").arg(&file).stdout(writer).stderr(Stdio::piped()).output().unwrap();
    let stderr = String::from_utf8_lossy(&out.stderr);
    assert!(!stderr.contains("panicked"), "{stderr}");
    assert_eq!(out.status.code(), Some(1));
}

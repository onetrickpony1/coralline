//! Reads the results tables out of a saved JASP file.
//!
//! A `.jasp` file is a zip. `analyses.json` holds every analysis with its results tree. The tree's
//! objects are stored with sorted keys, so the on-screen order comes from each level's `.meta` list.

use serde::Serialize;
use serde_json::{Map, Value};
use std::io::{Read, Seek};
use std::path::Path;

#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error("can't open the file: {0}")]
    Io(#[from] std::io::Error),
    #[error("this isn't a JASP file (not a zip archive): {0}")]
    Zip(#[from] zip::result::ZipError),
    #[error("the file has no results in it (analyses.json is missing)")]
    NoResults,
    #[error("the results in the file can't be read: {0}")]
    Json(#[from] serde_json::Error),
    #[error("the file's {name} unpacks to more than {} MB, more than Coralline reads (is the file damaged?)", limit >> 20)]
    TooLarge { name: String, limit: u64 },
    #[error("the file's results hold more than {0} values, more than Coralline reads (is the file damaged?)")]
    TooManyValues(usize),
    #[error("JASP's R can't safely rerun this file: {0}")]
    UnsafeData(String),
}

/// The most Coralline unpacks from a `.jasp` file. A zip entry can claim any size, and zeros pack about 1000 to 1,
/// so a small file could otherwise unpack gigabytes. The limits are far above real files: in JASP's Data Library
/// the largest analyses.json is 20 MB, internal.sqlite 4 MB and a plot picture 12 MB.
#[derive(Debug, Clone, Copy)]
pub struct Limits {
    /// analyses.json
    pub results: u64,
    /// internal.sqlite
    pub data: u64,
    /// any other entry (plot pictures, ...)
    pub picture: u64,
    /// all entries together (checked before JASP's R unpacks the file for figures)
    pub total: u64,
}

pub const LIMITS: Limits = Limits { results: 48 << 20, data: 1 << 30, picture: 64 << 20, total: 2 << 30 };

/// The most values (numbers, strings, lists, ...) analyses.json may hold. Each read value takes memory, and with
/// short values that is up to 30 times the file's size, so the limit is on their number: JASP's Data Library holds
/// at most 454,334 (Grand Point Average, 20 MB).
pub const MAX_VALUES: usize = 2_000_000;

/// Roughly how many values the JSON holds (commas and opening brackets outside strings): an upper bound, quick
fn value_count(json: &[u8]) -> usize {
    let (mut count, mut in_string, mut escaped) = (1usize, false, false);
    for &b in json {
        if in_string {
            if escaped {
                escaped = false;
            } else if b == b'\\' {
                escaped = true;
            } else if b == b'"' {
                in_string = false;
            }
        } else {
            match b {
                b'"' => in_string = true,
                b',' | b'[' | b'{' => count += 1,
                _ => {}
            }
        }
    }
    count
}

/// analyses.json read as JSON, refused when it holds more than MAX_VALUES values
pub fn parse_results(json: &[u8]) -> Result<Value, Error> {
    check_values(json)?;
    Ok(serde_json::from_slice(json)?)
}

fn check_values(json: &[u8]) -> Result<(), Error> {
    if value_count(json) > MAX_VALUES {
        return Err(Error::TooManyValues(MAX_VALUES));
    }
    Ok(())
}

/// What the app reads of each analysis; anything else in the file is skipped while reading, without being kept
#[derive(serde::Deserialize)]
struct Saved {
    analyses: Option<Vec<SavedAnalysis>>,
}

#[derive(serde::Deserialize)]
struct SavedAnalysis {
    #[serde(default)]
    id: Value,
    #[serde(default)]
    name: Value,
    #[serde(default)]
    title: Value,
    #[serde(default)]
    results: Value,
    #[serde(default)]
    options: Value,
}

fn parse_saved(json: &[u8]) -> Result<JaspFile, Error> {
    check_values(json)?;
    let saved: Saved = serde_json::from_slice(json)?;
    let analyses = saved.analyses.ok_or(Error::NoResults)?;
    let list = analyses
        .into_iter()
        .map(|a| serde_json::json!({ "id": a.id, "name": a.name, "title": a.title, "results": a.results, "options": a.options }))
        .collect();
    parse_analyses(&serde_json::json!({ "analyses": Value::Array(list) }))
}

impl Limits {
    /// The limit for one entry of the zip, by its name
    fn of(&self, name: &str) -> u64 {
        match name {
            "analyses.json" => self.results,
            "internal.sqlite" => self.data,
            _ => self.picture,
        }
    }
}

/// Copies an entry to `out`, at most `limit` bytes: refused when it claims more or turns out to hold more.
/// Returns the bytes copied.
pub fn copy_capped<R: Read, W: std::io::Write>(entry: &mut zip::read::ZipFile<'_, R>, limit: u64, out: &mut W) -> Result<u64, Error> {
    let name = entry.name().to_string();
    if entry.size() > limit {
        return Err(Error::TooLarge { name, limit });
    }
    let copied = std::io::copy(&mut Read::by_ref(entry).take(limit + 1), out)?;
    if copied > limit {
        return Err(Error::TooLarge { name, limit });
    }
    Ok(copied)
}

/// An entry of the zip, unpacked into memory within its limit; None when there is no such entry
pub fn read_entry<R: Read + Seek>(archive: &mut zip::ZipArchive<R>, name: &str) -> Result<Option<Vec<u8>>, Error> {
    let mut entry = match archive.by_name(name) {
        Ok(entry) => entry,
        Err(zip::result::ZipError::FileNotFound) => return Ok(None),
        Err(e) => return Err(e.into()),
    };
    let mut bytes = Vec::new();
    copy_capped(&mut entry, LIMITS.of(name), &mut bytes)?;
    Ok(Some(bytes))
}

/// Writes a fresh zip at `to` from the entries of the file at `from`, each read within its limit and all of them
/// within the total. This is what JASP's R gets for figures: R unpacks without limits, and jaspTools reads with
/// libarchive, which takes a tar, gzip or bzip2 stream it finds at the start of a file over the zip around it. The
/// fresh zip starts with a fixed entry of Coralline's own, so its first bytes can't be read as anything else.
pub fn rewrite(from: &Path, to: &Path) -> Result<(), Error> {
    let out = std::fs::File::create(to)?;
    rewrite_within(std::fs::File::open(from)?, LIMITS, out)
}

fn rewrite_within<R: Read + Seek, W: std::io::Write + Seek>(reader: R, limits: Limits, out: W) -> Result<(), Error> {
    let mut archive = open_archive(reader)?;
    let mut writer = zip::ZipWriter::new(out);
    let options = zip::write::SimpleFileOptions::default()
        .compression_method(zip::CompressionMethod::Deflated)
        .compression_level(Some(1))
        .large_file(true);
    writer.start_file(".coralline", zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Stored)).map_err(Error::Zip)?;
    std::io::Write::write_all(&mut writer, &[b' '; 1024])?;
    let names: Vec<String> = archive.file_names().map(String::from).collect();
    let mut total = 0u64;
    for name in names {
        // only plain relative names: nothing that could point outside the folder it is unpacked in
        if name.is_empty() || name.ends_with('/') || name.starts_with(['/', '\\']) || name.contains("..") || name.contains(':') || name == ".coralline" {
            continue;
        }
        let mut entry = archive.by_name(&name)?;
        let limit = limits.of(&name);
        let left = limits.total - total;
        let too_large = |e: Error| match e {
            Error::TooLarge { .. } if left < limit => Error::TooLarge { name: "contents".into(), limit: limits.total },
            e => e,
        };
        if name == "internal.sqlite" {
            // the data is checked before R gets it (see data::check_for_rerun): unpacked, checked, then copied in
            let mut temp = data_temp_file()?;
            total += copy_capped(&mut entry, limit.min(left), temp.as_file_mut()).map_err(too_large)?;
            crate::data::check_for_rerun(temp.path()).map_err(Error::UnsafeData)?;
            writer.start_file(name.as_str(), options).map_err(Error::Zip)?;
            std::io::copy(&mut std::fs::File::open(temp.path())?, &mut writer)?;
            continue;
        }
        writer.start_file(name.as_str(), options).map_err(Error::Zip)?;
        total += copy_capped(&mut entry, limit.min(left), &mut writer).map_err(too_large)?;
    }
    writer.finish().map_err(Error::Zip)?;
    Ok(())
}

/// Opens the zip, refusing anything but a plain one: it starts with its first entry, and nothing comes after its
/// end record. Data in front could be read as another archive (see `rewrite`), and JASP never writes either.
fn open_archive<R: Read + Seek>(mut reader: R) -> Result<zip::ZipArchive<R>, Error> {
    let mut start = [0u8; 4];
    reader.seek(std::io::SeekFrom::Start(0))?;
    if reader.read_exact(&mut start).is_err() || start != *b"PK\x03\x04" {
        return Err(Error::Zip(zip::result::ZipError::InvalidArchive("it doesn't start with a zip entry".into())));
    }
    let length = reader.seek(std::io::SeekFrom::End(0))?;
    let tail_length = length.min(22 + 65535);
    reader.seek(std::io::SeekFrom::Start(length - tail_length))?;
    let mut tail = vec![0u8; tail_length as usize];
    reader.read_exact(&mut tail)?;
    // the end record (PK 5 6, 22 bytes and its comment) must end exactly where the file ends
    let ends_at_end = (0..tail.len().saturating_sub(21)).rev().any(|p| {
        tail[p..p + 4] == *b"PK\x05\x06" && p + 22 + u16::from_le_bytes([tail[p + 20], tail[p + 21]]) as usize == tail.len()
    });
    if !ends_at_end {
        return Err(Error::Zip(zip::result::ZipError::InvalidArchive("there is data after its end".into())));
    }
    reader.seek(std::io::SeekFrom::Start(0))?;
    let archive = zip::ZipArchive::new(reader)?;
    if archive.offset() != 0 {
        return Err(Error::Zip(zip::result::ZipError::InvalidArchive("there is data in front of it".into())));
    }
    Ok(archive)
}

/// Where Coralline keeps its working files: the user's cache folder (on disk, unlike /tmp on many Linux systems,
/// which is memory)
pub fn cache_dir() -> std::path::PathBuf {
    use std::path::PathBuf;
    let base = std::env::var_os("XDG_CACHE_HOME")
        .filter(|d| !d.is_empty())
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("LOCALAPPDATA").map(PathBuf::from))
        .or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".cache")))
        .unwrap_or_else(std::env::temp_dir);
    base.join("coralline")
}

/// One analysis and its tables, in the order JASP shows them.
#[derive(Debug, Serialize)]
pub struct Analysis {
    pub id: i64,
    pub name: String,
    pub title: String,
    /// JASP's table objects, unchanged: title, schema, data, footnotes, ...
    pub tables: Vec<Value>,
    /// N counted from the saved data, for tables that don't report it (see data.rs)
    #[serde(rename = "sampleSize", skip_serializing_if = "Option::is_none")]
    pub sample_size: Option<crate::data::SampleSize>,
    /// N of each group of a split analysis, by the group's label (see data.rs `split_sizes`)
    #[serde(rename = "splitSampleSizes", skip_serializing_if = "Option::is_none")]
    pub split_sample_sizes: Option<std::collections::BTreeMap<String, u64>>,
    /// The variables the analysis uses, from its options (to recognise them in tables)
    pub variables: Vec<String>,
    #[serde(skip)]
    options: Value,
}

#[derive(Debug, Serialize)]
pub struct JaspFile {
    pub analyses: Vec<Analysis>,
}

pub fn read_path(path: &Path) -> Result<JaspFile, Error> {
    read(std::fs::File::open(path)?)
}

pub fn read<R: Read + Seek>(reader: R) -> Result<JaspFile, Error> {
    read_within(reader, LIMITS)
}

fn read_within<R: Read + Seek>(reader: R, limits: Limits) -> Result<JaspFile, Error> {
    let mut archive = open_archive(reader)?;
    let bytes = match archive.by_name("analyses.json") {
        Ok(mut entry) => {
            let mut bytes = Vec::new();
            copy_capped(&mut entry, limits.results, &mut bytes)?;
            bytes
        }
        Err(zip::result::ZipError::FileNotFound) => return Err(Error::NoResults),
        Err(e) => return Err(e.into()),
    };
    // JASP writes UTF-8, but a bad byte in one title (text from an old R package, a damaged file) shouldn't keep
    // every table from opening: it becomes a replacement character
    let text = match String::from_utf8(bytes) {
        Ok(text) => text,
        Err(e) => {
            eprintln!("analyses.json isn't valid UTF-8 ({}): bad bytes are shown as \u{fffd}", e.utf8_error());
            String::from_utf8_lossy(e.as_bytes()).into_owned()
        }
    };
    let mut file = parse_saved(text.as_bytes())?;
    drop(text);
    count_samples(&mut archive, &mut file, limits.data)?;
    Ok(file)
}

/// Adds the sample sizes counted from `internal.sqlite`. A file without data, or data that can't be read, just
/// gets none: the tables' own numbers still work. Data larger than the limit is refused with the whole file.
fn count_samples<R: Read + Seek>(archive: &mut zip::ZipArchive<R>, file: &mut JaspFile, limit: u64) -> Result<(), Error> {
    let Ok(mut entry) = archive.by_name("internal.sqlite") else { return Ok(()) };
    // SQLite needs a file. It goes in the cache folder and is deleted when done (also when reading fails).
    let Ok(mut temp) = data_temp_file() else { return Ok(()) };
    match copy_capped(&mut entry, limit, temp.as_file_mut()) {
        Ok(_) => {}
        Err(e @ Error::TooLarge { .. }) => return Err(e),
        Err(_) => return Ok(()),
    }
    drop(entry);
    let Ok(data) = crate::data::Data::open(temp.path()) else { return Ok(()) };
    for analysis in &mut file.analyses {
        // Audit data is the population the analysis samples from: the tables give the audit sample
        if !analysis.name.starts_with("audit") {
            analysis.sample_size = data.sample_size(&analysis.options);
            if matches!(analysis.sample_size, Some(crate::data::SampleSize::N(_))) {
                analysis.split_sample_sizes = data.split_sizes(&analysis.options);
            }
        }
    }
    Ok(())
}

/// A temporary file for the unpacked data, in the cache folder; the system's temp folder when that can't be made.
/// Files that a run stopped before it could delete them (the app was killed) are cleared after an hour: reading takes
/// seconds, so no file that old is still in use.
fn data_temp_file() -> std::io::Result<tempfile::NamedTempFile> {
    let dir = cache_dir().join("data");
    if std::fs::create_dir_all(&dir).is_err() {
        return tempfile::Builder::new().prefix("coralline-data-").tempfile();
    }
    if let Ok(entries) = std::fs::read_dir(&dir) {
        let hour = std::time::Duration::from_secs(60 * 60);
        for entry in entries.flatten() {
            let old = entry.metadata().and_then(|m| m.modified()).ok().and_then(|t| t.elapsed().ok()).is_some_and(|age| age > hour);
            if old && entry.file_name().to_string_lossy().starts_with("data-") {
                let _ = std::fs::remove_file(entry.path());
            }
        }
    }
    tempfile::Builder::new().prefix("data-").tempfile_in(&dir).or_else(|_| tempfile::Builder::new().prefix("coralline-data-").tempfile())
}

pub fn parse_analyses(root: &Value) -> Result<JaspFile, Error> {
    let list = root
        .get("analyses")
        .and_then(Value::as_array)
        .ok_or(Error::NoResults)?;
    let analyses = list
        .iter()
        .map(|a| {
            let mut tables = Vec::new();
            if let Some(results) = a.get("results").and_then(Value::as_object) {
                let meta = results.get(".meta").and_then(Value::as_array);
                collect(results, meta, &mut tables);
            }
            Analysis {
                id: a.get("id").and_then(Value::as_i64).unwrap_or(0),
                name: text(a.get("name")),
                title: text(a.get("title")),
                tables,
                sample_size: None,
                split_sample_sizes: None,
                variables: {
                    let mut names = std::collections::BTreeSet::new();
                    crate::data::variables(a.get("options").unwrap_or(&Value::Null), &mut names);
                    names.into_iter().collect()
                },
                options: a.get("options").cloned().unwrap_or(Value::Null),
            }
        })
        .collect();
    Ok(JaspFile { analyses })
}

fn text(value: Option<&Value>) -> String {
    value.and_then(Value::as_str).unwrap_or("").to_string()
}

fn is_table(value: &Value) -> bool {
    value.get("schema").is_some() && value.get("data").is_some()
}

/// Walks one level of the results tree in `.meta` order; falls back to key order when there is no `.meta`.
fn collect(container: &Map<String, Value>, meta: Option<&Vec<Value>>, out: &mut Vec<Value>) {
    match meta {
        Some(entries) => {
            for entry in entries {
                let Some(name) = entry.get("name").and_then(Value::as_str) else { continue };
                let Some(child) = container.get(name) else { continue };
                match entry.get("type").and_then(Value::as_str) {
                    Some("table") if is_table(child) => out.push(child.clone()),
                    Some("collection") => {
                        if let Some(inner) = child.get("collection").and_then(Value::as_object) {
                            collect(inner, entry.get("meta").and_then(Value::as_array), out);
                        }
                    }
                    _ => {}
                }
            }
        }
        None => {
            for (name, child) in container {
                if name.starts_with('.') {
                    continue;
                }
                if is_table(child) {
                    out.push(child.clone());
                } else if let Some(inner) = child.get("collection").and_then(Value::as_object) {
                    collect(inner, child.get(".meta").and_then(Value::as_array), out);
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::io::{Cursor, Write};

    fn table(title: &str) -> Value {
        json!({ "title": title, "schema": { "fields": [] }, "data": [], "status": "complete" })
    }

    fn zip_with(analyses: &Value) -> Cursor<Vec<u8>> {
        let mut buffer = Cursor::new(Vec::new());
        {
            let mut z = zip::ZipWriter::new(&mut buffer);
            let options = zip::write::SimpleFileOptions::default();
            z.start_file("manifest.json", options).unwrap();
            z.write_all(b"{}").unwrap();
            z.start_file("analyses.json", options).unwrap();
            z.write_all(analyses.to_string().as_bytes()).unwrap();
            z.finish().unwrap();
        }
        buffer.set_position(0);
        buffer
    }

    #[test]
    fn tables_follow_meta_order_through_collections() {
        let analyses = json!({ "analyses": [{
            "id": 2, "name": "RegressionLinear", "title": "Linear Regression",
            "results": {
                ".meta": [
                    { "name": "modelContainer", "type": "collection", "meta": [
                        { "name": "modelContainer_summaryTable", "type": "table" },
                        { "name": "modelContainer_anovaTable", "type": "table" }
                    ]},
                    { "name": "plot", "type": "image" },
                    { "name": "aTable", "type": "table" }
                ],
                "aTable": table("Last"),
                "modelContainer": { "collection": {
                    "modelContainer_anovaTable": table("ANOVA"),
                    "modelContainer_summaryTable": table("Model Summary")
                }},
                "plot": { "data": "x.png" }
            }
        }]});
        let file = read(zip_with(&analyses)).unwrap();
        let titles: Vec<_> = file.analyses[0].tables.iter().map(|t| t["title"].as_str().unwrap()).collect();
        assert_eq!(titles, ["Model Summary", "ANOVA", "Last"]);
        assert_eq!(file.analyses[0].title, "Linear Regression");
        assert_eq!(file.analyses[0].id, 2);
    }

    #[test]
    fn without_meta_every_table_is_found() {
        let analyses = json!({ "analyses": [{ "id": 1, "name": "X", "title": "X",
            "results": { "a": table("A"), "c": { "collection": { "b": table("B") } } } }] });
        let file = read(zip_with(&analyses)).unwrap();
        assert_eq!(file.analyses[0].tables.len(), 2);
    }

    #[test]
    fn analyses_without_results_have_no_tables() {
        let analyses = json!({ "analyses": [{ "id": 1, "name": "X", "title": "X" }] });
        assert!(read(zip_with(&analyses)).unwrap().analyses[0].tables.is_empty());
    }

    #[test]
    fn a_zip_without_results_is_refused() {
        let mut buffer = Cursor::new(Vec::new());
        {
            let mut z = zip::ZipWriter::new(&mut buffer);
            z.start_file("other.txt", zip::write::SimpleFileOptions::default()).unwrap();
            z.finish().unwrap();
        }
        buffer.set_position(0);
        assert!(matches!(read(buffer), Err(Error::NoResults)));
    }

    #[test]
    fn numbers_beyond_f64_are_kept() {
        let text = r#"{ "analyses": [{ "id": 1, "name": "X", "title": "X", "results": { "t": { "title": "T", "schema": { "fields": [] }, "data": [{ "v": 1e400 }] } } }] }"#;
        let mut buffer = Cursor::new(Vec::new());
        {
            let mut z = zip::ZipWriter::new(&mut buffer);
            z.start_file("analyses.json", zip::write::SimpleFileOptions::default()).unwrap();
            z.write_all(text.as_bytes()).unwrap();
            z.finish().unwrap();
        }
        buffer.set_position(0);
        let file = read(buffer).unwrap();
        let out = serde_json::to_string(&file).unwrap();
        assert!(out.contains("1e+400"), "{out}");
    }

    /// A zip bomb: valid results, plus `entry` holding `zeros` zero bytes, deflated (about 1000 to 1)
    fn bomb(entry: &str, zeros: usize) -> Vec<u8> {
        let analyses = json!({ "analyses": [{ "id": 1, "name": "X", "title": "X", "results": { "t": table("T") } }] });
        let mut buffer = Cursor::new(Vec::new());
        {
            let mut z = zip::ZipWriter::new(&mut buffer);
            let options = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
            z.start_file("analyses.json", options).unwrap();
            z.write_all(analyses.to_string().as_bytes()).unwrap();
            z.start_file(entry, options).unwrap();
            let block = vec![0u8; 1 << 16];
            for _ in 0..zeros / block.len() {
                z.write_all(&block).unwrap();
            }
            z.finish().unwrap();
        }
        buffer.into_inner()
    }

    const SMALL: Limits = Limits { results: 1 << 20, data: 1 << 20, picture: 1 << 20, total: 3 << 20 };

    #[test]
    fn data_that_unpacks_too_large_is_refused() {
        let bytes = bomb("internal.sqlite", 16 << 20);
        assert!(bytes.len() < 200_000, "the test bomb should be small packed: {}", bytes.len());
        let result = read_within(Cursor::new(bytes), SMALL);
        assert!(matches!(&result, Err(Error::TooLarge { name, limit }) if name == "internal.sqlite" && *limit == 1 << 20), "{result:?}");
        assert!(result.unwrap_err().to_string().contains("more than 1 MB"));
    }

    #[test]
    fn results_that_unpack_too_large_are_refused() {
        // valid JSON, padded with 16 MB of spaces
        let mut buffer = Cursor::new(Vec::new());
        {
            let mut z = zip::ZipWriter::new(&mut buffer);
            z.start_file("analyses.json", zip::write::SimpleFileOptions::default()).unwrap();
            z.write_all(br#"{ "analyses": [] "#).unwrap();
            let spaces = vec![b' '; 1 << 16];
            for _ in 0..256 {
                z.write_all(&spaces).unwrap();
            }
            z.write_all(b"}").unwrap();
            z.finish().unwrap();
        }
        buffer.set_position(0);
        assert!(matches!(read_within(buffer, SMALL), Err(Error::TooLarge { name, .. }) if name == "analyses.json"));
    }

    #[test]
    fn an_entry_that_hides_its_size_is_stopped_at_the_limit() {
        // The zip claims the data unpacks to 100 bytes; it unpacks to 16 MB. Reading stops just past the limit.
        let mut bytes = bomb("internal.sqlite", 16 << 20);
        let (local, central) = {
            let mut archive = zip::ZipArchive::new(Cursor::new(&bytes)).unwrap();
            let entry = archive.by_name("internal.sqlite").unwrap();
            (entry.header_start() as usize, entry.central_header_start() as usize)
        };
        bytes[local + 22..local + 26].copy_from_slice(&100u32.to_le_bytes());
        bytes[central + 24..central + 28].copy_from_slice(&100u32.to_le_bytes());
        assert_eq!(zip::ZipArchive::new(Cursor::new(&bytes)).unwrap().by_name("internal.sqlite").unwrap().size(), 100);
        let result = read_within(Cursor::new(bytes), SMALL);
        assert!(matches!(&result, Err(Error::TooLarge { name, .. }) if name == "internal.sqlite"), "{result:?}");
    }

    fn rewrite_check(reader: Cursor<Vec<u8>>) -> Result<(), Error> {
        rewrite_within(reader, SMALL, Cursor::new(Vec::new()))
    }

    #[test]
    fn the_rewritten_zip_is_plain_and_has_every_entry() {
        let mut out = Cursor::new(Vec::new());
        rewrite_within(Cursor::new(bomb("1/plot.png", 512 << 10)), SMALL, &mut out).unwrap();
        let bytes = out.into_inner();
        assert_eq!(&bytes[..4], b"PK\x03\x04");
        assert_eq!(&bytes[30..40], b".coralline");
        assert!(bytes[40..1064].iter().all(|&b| b == b' '), "Coralline's own bytes cover the first kilobyte");
        let mut archive = zip::ZipArchive::new(Cursor::new(bytes)).unwrap();
        assert_eq!(archive.by_name("1/plot.png").unwrap().size(), 512 << 10);
        assert!(read(archive.into_inner()).is_ok());
    }

    #[test]
    fn data_in_front_of_or_after_the_zip_is_refused() {
        let zip = bomb("internal.sqlite", 1 << 16);
        // a bzip2 stream in front (libarchive would read it instead of the zip)
        let mut front = b"BZh91AY&SY".to_vec();
        front.extend_from_slice(&zip);
        assert!(matches!(read(Cursor::new(front.clone())), Err(Error::Zip(_))));
        assert!(matches!(rewrite_check(Cursor::new(front)), Err(Error::Zip(_))));
        // a zip entry header in front, then other data: the zip then starts later in the file
        let mut padded = b"PK\x03\x04".to_vec();
        padded.extend_from_slice(&[0u8; 600]);
        padded.extend_from_slice(&zip);
        assert!(matches!(read(Cursor::new(padded)), Err(Error::Zip(_))));
        let mut after = zip.clone();
        after.extend_from_slice(b"trailing");
        assert!(matches!(read(Cursor::new(after)), Err(Error::Zip(_))));
        assert!(read(Cursor::new(zip)).is_ok());
    }

    #[test]
    fn the_size_check_counts_every_entry_and_the_total() {
        assert!(rewrite_check(Cursor::new(bomb("plot.png", 512 << 10))).is_ok());
        assert!(matches!(rewrite_check(Cursor::new(bomb("plot.png", 2 << 20))), Err(Error::TooLarge { name, .. }) if name == "plot.png"));
        assert!(matches!(rewrite_check(Cursor::new(bomb("internal.sqlite", 2 << 20))), Err(Error::TooLarge { name, .. }) if name == "internal.sqlite"));
        // each entry within its own limit, all four together over the total
        let mut buffer = Cursor::new(Vec::new());
        {
            let mut z = zip::ZipWriter::new(&mut buffer);
            let options = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
            let block = vec![0u8; (1 << 20) - 1];
            for name in ["a.png", "b.png", "c.png", "d.png"] {
                z.start_file(name, options).unwrap();
                z.write_all(&block).unwrap();
            }
            z.finish().unwrap();
        }
        buffer.set_position(0);
        assert!(matches!(rewrite_check(buffer), Err(Error::TooLarge { name, .. }) if name == "contents"));
    }

    #[test]
    fn the_real_limits_leave_room_for_large_files() {
        // JASP's Data Library: analyses.json up to 20 MB, internal.sqlite up to 4 MB, a picture up to 12 MB
        assert!(LIMITS.results >= 40 << 20 && LIMITS.data >= 1 << 30 && LIMITS.picture >= 60 << 20);
        assert!(LIMITS.total >= LIMITS.results + LIMITS.data);
        assert!(read(Cursor::new(bomb("internal.sqlite", 1 << 20))).is_ok());
    }

    #[test]
    fn a_title_that_is_not_utf8_does_not_stop_the_file() {
        let analyses = json!({ "analyses": [{ "id": 1, "name": "Descriptives", "title": "TITLE",
            "results": { "t": table("x"), ".meta": [{ "name": "t", "type": "table" }] } }] });
        // "Café" in Latin-1: the é is the single byte 0xE9, which isn't UTF-8
        let bad: Vec<u8> = analyses.to_string().replace("TITLE", "Caf~").bytes().map(|b| if b == b'~' { 0xe9 } else { b }).collect();
        let mut buffer = Cursor::new(Vec::new());
        {
            let mut z = zip::ZipWriter::new(&mut buffer);
            z.start_file("analyses.json", zip::write::SimpleFileOptions::default()).unwrap();
            z.write_all(&bad).unwrap();
            z.finish().unwrap();
        }
        buffer.set_position(0);
        let file = read(buffer).unwrap();
        assert_eq!(file.analyses[0].title, "Caf\u{fffd}");
        assert_eq!(file.analyses[0].tables.len(), 1);
    }

    #[test]
    fn results_with_too_many_values_are_refused() {
        // 2 bytes per value: within the size limit, but read into memory it would take about 30 times that
        let mut text = br#"{ "analyses": [{ "id": 1, "name": "X", "title": "X", "results": {}, "userData": ["#.to_vec();
        text.extend(std::iter::repeat_n(b"0,".as_slice(), MAX_VALUES).flatten());
        text.extend_from_slice(b"0] }] }");
        assert!(matches!(parse_saved(&text), Err(Error::TooManyValues(_))));
        assert!(matches!(parse_results(&text), Err(Error::TooManyValues(_))));
        // strings with commas and brackets in them aren't counted, and other keys are skipped
        let text = br#"{ "analyses": [{ "id": 1, "name": "X", "title": "a, [b] {c} \", d", "progress": [1, 2], "results": {} }] }"#;
        assert_eq!(value_count(text), 11);
        assert_eq!(parse_saved(text).unwrap().analyses[0].title, "a, [b] {c} \", d");
    }

    #[test]
    fn a_non_zip_is_refused() {
        assert!(matches!(read(Cursor::new(b"not a zip".to_vec())), Err(Error::Zip(_))));
    }

    /// Runs on JASP's own example files when they are around (they aren't part of this repo).
    #[test]
    fn example_files_if_present() {
        let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../jAPAsp/scratch/examples");
        let Ok(entries) = std::fs::read_dir(&dir) else { return };
        let mut tables = 0;
        for entry in entries.flatten() {
            if entry.path().extension().is_some_and(|e| e == "jasp") {
                let file = read_path(&entry.path()).unwrap();
                tables += file.analyses.iter().map(|a| a.tables.len()).sum::<usize>();
            }
        }
        assert!(tables > 0);
        let reliability = dir.join("Fear of Statistics.jasp");
        if reliability.exists() {
            let file = read_path(&reliability).unwrap();
            assert!(matches!(file.analyses[0].sample_size, Some(crate::data::SampleSize::N(n)) if n > 0));
        }
    }

    #[test]
    fn sample_size_comes_from_the_saved_data() {
        let dir = tempfile::tempdir().unwrap();
        let db = dir.path().join("internal.sqlite");
        crate::data::tests::sample_db(&db);
        let analyses = json!({ "analyses": [{ "id": 1, "name": "X", "title": "X", "results": {},
            "options": { ".meta": { "variables": { "shouldEncode": true } }, "variables": { "types": ["scale"], "value": ["y"] } } }] });
        let mut buffer = Cursor::new(Vec::new());
        {
            let mut z = zip::ZipWriter::new(&mut buffer);
            let options = zip::write::SimpleFileOptions::default();
            z.start_file("analyses.json", options).unwrap();
            z.write_all(analyses.to_string().as_bytes()).unwrap();
            z.start_file("internal.sqlite", options).unwrap();
            z.write_all(&std::fs::read(&db).unwrap()).unwrap();
            z.finish().unwrap();
        }
        buffer.set_position(0);
        let file = read(buffer).unwrap();
        assert_eq!(file.analyses[0].sample_size, Some(crate::data::SampleSize::N(4)));
        assert_eq!(file.analyses[0].variables, ["y"]);
        assert_eq!(serde_json::to_value(&file).unwrap()["analyses"][0]["sampleSize"], json!({ "n": 4 }));
    }
}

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
    /// The file isn't a whole zip: damaged, not a JASP file, or still being written by JASP (a student opening it
    /// while JASP saves), which is why the message says to wait and try again
    #[error("this isn't a complete JASP file. It may be damaged, or JASP may still be saving it: then wait a moment and try again. ({0})")]
    Zip(#[from] zip::result::ZipError),
    /// Writing the copy R gets (`rewrite`) failed: the file was read fine
    #[error("couldn't write the copy of the file for JASP's R: {0}")]
    Write(zip::result::ZipError),
    #[error("the file has no results in it (analyses.json is missing)")]
    NoResults,
    #[error("the results in the file can't be read: {0}")]
    Json(#[from] serde_json::Error),
    #[error("the file's {name} unpacks to more than {} MB, more than Coralline reads (is the file damaged?)", limit >> 20)]
    TooLarge { name: String, limit: u64 },
    /// what is kept of analyses.json (its tables and text, without the plots' interactive data) is over the limit
    #[error("the file's results hold more than {} MB of tables and text, more than Coralline reads (is the file damaged?)", .0 >> 20)]
    ResultsTooLarge(u64),
    #[error("the file's results hold more than {0} values, more than Coralline reads (is the file damaged?)")]
    TooManyValues(usize),
    #[error("JASP's R can't safely rerun this file: {0}")]
    UnsafeData(String),
}

/// The most Coralline unpacks from a `.jasp` file. A zip entry can claim any size, and zeros pack about 1000 to 1,
/// so a small file could otherwise unpack gigabytes. The limits are far above real files: in JASP's Data Library
/// the largest analyses.json is 20 MB (14.5 MB of it one plot's interactive data, which isn't kept: see
/// `read_results`), internal.sqlite 4 MB and a plot picture 12 MB.
#[derive(Debug, Clone, Copy)]
pub struct Limits {
    /// what is kept of analyses.json (all of it but the plots' interactive data)
    pub results: u64,
    /// analyses.json as unpacked: its plots' interactive data grows with the data's rows (a growth curve plot on
    /// 200 people holds 14.5 MB), and is skipped while reading, so it only costs time
    pub results_file: u64,
    /// internal.sqlite
    pub data: u64,
    /// any other entry (plot pictures, ...)
    pub picture: u64,
    /// all entries together (checked before JASP's R unpacks the file for figures)
    pub total: u64,
}

pub const LIMITS: Limits = Limits { results: 48 << 20, results_file: 1 << 30, data: 1 << 30, picture: 64 << 20, total: 2 << 30 };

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

/// What the app reads of the file: the list of analyses (None when there is no list); anything else in the file is
/// skipped while reading, without being kept. Read as leniently as serde_json's Value: a key given twice counts
/// once, with its last value.
struct Saved {
    analyses: Option<Vec<SavedAnalysis>>,
}

/// What the app reads of each analysis. An entry that isn't an object (null, say) reads as an empty analysis, so
/// the others keep their place in the list (figures refer to analyses by position).
#[derive(Default)]
struct SavedAnalysis {
    id: Value,
    name: Value,
    title: Value,
    results: Value,
    options: Value,
}

/// Skips a value of any kind, for the lenient readers below
macro_rules! skip_any {
    ($t:ty, $default:expr) => {
        fn visit_bool<E: serde::de::Error>(self, _: bool) -> Result<$t, E> { Ok($default) }
        fn visit_i64<E: serde::de::Error>(self, _: i64) -> Result<$t, E> { Ok($default) }
        fn visit_u64<E: serde::de::Error>(self, _: u64) -> Result<$t, E> { Ok($default) }
        fn visit_f64<E: serde::de::Error>(self, _: f64) -> Result<$t, E> { Ok($default) }
        fn visit_str<E: serde::de::Error>(self, _: &str) -> Result<$t, E> { Ok($default) }
        fn visit_unit<E: serde::de::Error>(self) -> Result<$t, E> { Ok($default) }
        fn visit_none<E: serde::de::Error>(self) -> Result<$t, E> { Ok($default) }
    };
}

impl<'de> serde::Deserialize<'de> for Saved {
    fn deserialize<D: serde::Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        struct Top;
        impl<'de> serde::de::Visitor<'de> for Top {
            type Value = Saved;
            fn expecting(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
                f.write_str("JASP's results")
            }
            fn visit_map<A: serde::de::MapAccess<'de>>(self, mut map: A) -> Result<Saved, A::Error> {
                let mut analyses = None;
                while let Some(key) = map.next_key::<String>()? {
                    if key == "analyses" {
                        analyses = map.next_value::<List>()?.0;
                    } else {
                        map.next_value::<serde::de::IgnoredAny>()?;
                    }
                }
                Ok(Saved { analyses })
            }
        }
        deserializer.deserialize_map(Top)
    }
}

/// The analyses list; anything but a list is no list
struct List(Option<Vec<SavedAnalysis>>);

impl<'de> serde::Deserialize<'de> for List {
    fn deserialize<D: serde::Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        struct Entries;
        impl<'de> serde::de::Visitor<'de> for Entries {
            type Value = List;
            fn expecting(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
                f.write_str("a list of analyses")
            }
            fn visit_seq<A: serde::de::SeqAccess<'de>>(self, mut seq: A) -> Result<List, A::Error> {
                let mut list = Vec::new();
                while let Some(analysis) = seq.next_element::<SavedAnalysis>()? {
                    list.push(analysis);
                }
                Ok(List(Some(list)))
            }
            fn visit_map<A: serde::de::MapAccess<'de>>(self, mut map: A) -> Result<List, A::Error> {
                while map.next_entry::<serde::de::IgnoredAny, serde::de::IgnoredAny>()?.is_some() {}
                Ok(List(None))
            }
            skip_any!(List, List(None));
        }
        deserializer.deserialize_any(Entries)
    }
}

impl<'de> serde::Deserialize<'de> for SavedAnalysis {
    fn deserialize<D: serde::Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        struct One;
        impl<'de> serde::de::Visitor<'de> for One {
            type Value = SavedAnalysis;
            fn expecting(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
                f.write_str("an analysis")
            }
            // (with serde_json's arbitrary_precision a number also comes here, as a map with one private key: it
            // reads as an empty analysis like any other value that isn't an object)
            fn visit_map<A: serde::de::MapAccess<'de>>(self, mut map: A) -> Result<SavedAnalysis, A::Error> {
                let mut a = SavedAnalysis::default();
                while let Some(key) = map.next_key::<String>()? {
                    let slot = match key.as_str() {
                        "id" => &mut a.id,
                        "name" => &mut a.name,
                        "title" => &mut a.title,
                        "results" => &mut a.results,
                        "options" => &mut a.options,
                        _ => {
                            map.next_value::<serde::de::IgnoredAny>()?;
                            continue;
                        }
                    };
                    *slot = map.next_value()?;
                }
                Ok(a)
            }
            fn visit_seq<A: serde::de::SeqAccess<'de>>(self, mut seq: A) -> Result<SavedAnalysis, A::Error> {
                while seq.next_element::<serde::de::IgnoredAny>()?.is_some() {}
                Ok(SavedAnalysis::default())
            }
            skip_any!(SavedAnalysis, SavedAnalysis::default());
        }
        deserializer.deserialize_any(One)
    }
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
            "analyses.json" => self.results_file,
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
    if name == "analyses.json" {
        return read_results(&mut entry, LIMITS).map(Some);
    }
    let mut bytes = Vec::new();
    copy_capped(&mut entry, LIMITS.of(name), &mut bytes)?;
    Ok(Some(bytes))
}

/// The keys whose values Coralline never reads and doesn't keep: JASP's interactive (plotly) copy of a plot, which
/// holds every data point and grows with the data's rows
const SKIPPED: &[&[u8]] = &[b"interactiveJsonData"];

/// The most levels of objects and lists kept (serde_json reads at most 128)
const MAX_DEPTH: usize = 512;

/// analyses.json from the zip, as UTF-8, with the value of every key in SKIPPED written as `null`. The entry may
/// unpack to `results_file`; what is kept must fit in `results` (and later MAX_VALUES), so the skipped parts cost
/// time while reading but no memory. A bad byte (text from an old R package, a damaged file) becomes a replacement
/// character instead of keeping every table from opening.
pub fn read_results<R: Read>(entry: &mut zip::read::ZipFile<'_, R>, limits: Limits) -> Result<Vec<u8>, Error> {
    let name = entry.name().to_string();
    if entry.size() > limits.results_file {
        return Err(Error::TooLarge { name, limit: limits.results_file });
    }
    let mut strip = Strip::new(limits.results);
    let mut reader = Read::by_ref(entry).take(limits.results_file + 1);
    let mut buffer = vec![0u8; 1 << 16];
    let mut read = 0u64;
    loop {
        let n = match reader.read(&mut buffer) {
            Ok(0) => break,
            Ok(n) => n,
            Err(e) if e.kind() == std::io::ErrorKind::Interrupted => continue,
            Err(e) => return Err(e.into()),
        };
        read += n as u64;
        if read > limits.results_file {
            return Err(Error::TooLarge { name, limit: limits.results_file });
        }
        if !strip.feed(&buffer[..n]) {
            return Err(if strip.too_deep {
                Error::Json(serde::de::Error::custom("the results are nested too deeply"))
            } else {
                Error::ResultsTooLarge(limits.results)
            });
        }
    }
    Ok(match String::from_utf8(strip.out) {
        Ok(text) => text.into_bytes(),
        Err(e) => {
            eprintln!("analyses.json isn't valid UTF-8 ({}): bad bytes are shown as \u{fffd}", e.utf8_error());
            String::from_utf8_lossy(e.as_bytes()).into_owned().into_bytes()
        }
    })
}

/// The JSON reader behind `read_results`: copies the text, but writes `null` for the value of a SKIPPED key
struct Strip {
    out: Vec<u8>,
    limit: usize,
    /// open objects (b'{') and lists (b'[')
    stack: Vec<u8>,
    in_string: bool,
    escaped: bool,
    /// the next string is a key
    expect_key: bool,
    string_is_key: bool,
    /// the start of the key being read, or of the last one
    key: Vec<u8>,
    key_skipped: bool,
    skip: Option<Skip>,
    too_deep: bool,
}

/// Reading past a skipped value
#[derive(Default)]
struct Skip {
    started: bool,
    depth: u64,
    in_string: bool,
    escaped: bool,
    scalar: bool,
}

impl Strip {
    fn new(limit: u64) -> Strip {
        Strip {
            out: Vec::new(),
            limit: usize::try_from(limit).unwrap_or(usize::MAX),
            stack: Vec::new(),
            in_string: false,
            escaped: false,
            expect_key: false,
            string_is_key: false,
            key: Vec::new(),
            key_skipped: false,
            skip: None,
            too_deep: false,
        }
    }

    /// Reads more of the text; false when what is kept grows past the limit or nests too deeply
    fn feed(&mut self, bytes: &[u8]) -> bool {
        for &b in bytes {
            if let Some(skip) = &mut self.skip {
                if !skip.started {
                    if b.is_ascii_whitespace() {
                        continue;
                    }
                    skip.started = true;
                    match b {
                        b'{' | b'[' => skip.depth = 1,
                        b'"' => skip.in_string = true,
                        _ => skip.scalar = true,
                    }
                    continue;
                }
                if skip.in_string {
                    if skip.escaped {
                        skip.escaped = false;
                    } else if b == b'\\' {
                        skip.escaped = true;
                    } else if b == b'"' {
                        skip.in_string = false;
                        if skip.depth == 0 {
                            self.skip = None;
                        }
                    }
                    continue;
                }
                if skip.scalar {
                    if !(b.is_ascii_whitespace() || matches!(b, b',' | b'}' | b']')) {
                        continue;
                    }
                    self.skip = None;  // the byte after the value is read as usual
                } else {
                    match b {
                        b'"' => skip.in_string = true,
                        b'{' | b'[' => skip.depth += 1,
                        b'}' | b']' => {
                            skip.depth -= 1;
                            if skip.depth == 0 {
                                self.skip = None;
                            }
                        }
                        _ => {}
                    }
                    continue;
                }
            }
            self.out.push(b);
            if self.in_string {
                if self.escaped {
                    self.escaped = false;
                } else if b == b'\\' {
                    self.escaped = true;
                } else if b == b'"' {
                    self.in_string = false;
                    if self.string_is_key {
                        self.key_skipped = SKIPPED.contains(&self.key.as_slice());
                    }
                    continue;
                }
                if self.string_is_key && self.key.len() <= 64 {
                    self.key.push(b);
                }
                continue;
            }
            match b {
                b'"' => {
                    self.in_string = true;
                    self.string_is_key = self.expect_key && self.stack.last() == Some(&b'{');
                    self.key.clear();
                    self.key_skipped = false;
                }
                b'{' | b'[' => {
                    self.stack.push(b);
                    if self.stack.len() > MAX_DEPTH {
                        self.too_deep = true;
                        return false;
                    }
                    self.expect_key = b == b'{';
                }
                b'}' | b']' => {
                    self.stack.pop();
                    self.expect_key = false;
                }
                b',' => self.expect_key = self.stack.last() == Some(&b'{'),
                b':' => {
                    self.expect_key = false;
                    if self.key_skipped && self.stack.last() == Some(&b'{') {
                        self.key_skipped = false;
                        self.out.extend_from_slice(b"null");
                        self.skip = Some(Skip::default());
                    }
                }
                _ => {}
            }
            if self.out.len() > self.limit {
                return false;
            }
        }
        self.out.len() <= self.limit
    }
}

/// Writes a fresh zip at `to` from the entries of the file at `from`, each read within its limit and all of them
/// within the total. This is what JASP's R gets for figures: R unpacks without limits, and jaspTools reads with
/// libarchive, which takes a tar, gzip or bzip2 stream it finds at the start of a file over the zip around it. The
/// fresh zip starts with a fixed entry of Coralline's own, so its first bytes can't be read as anything else.
pub fn rewrite(from: &Path, to: &Path) -> Result<(), Error> {
    let input = open_file(from)?;
    let out = std::fs::File::create(to)?;
    rewrite_within(input, LIMITS, out)
}

fn rewrite_within<R: Read + Seek, W: std::io::Write + Seek>(reader: R, limits: Limits, out: W) -> Result<(), Error> {
    let mut archive = open_archive(reader)?;
    let mut writer = zip::ZipWriter::new(out);
    let options = zip::write::SimpleFileOptions::default()
        .compression_method(zip::CompressionMethod::Deflated)
        .compression_level(Some(1))
        .large_file(true);
    writer.start_file(".coralline", zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Stored)).map_err(Error::Write)?;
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
        if name == "analyses.json" {
            // what Coralline reads of it (without the plots' interactive data, which R doesn't need either)
            let text = read_results(&mut entry, Limits { results: limits.results.min(left), ..limits }).map_err(too_large)?;
            total += text.len() as u64;
            writer.start_file(name.as_str(), options).map_err(Error::Write)?;
            std::io::Write::write_all(&mut writer, &text)?;
            continue;
        }
        if name == "internal.sqlite" {
            // the data is checked before R gets it (see data::check_for_rerun): unpacked, checked, then copied in
            let mut temp = data_temp_file()?;
            total += copy_capped(&mut entry, limit.min(left), temp.as_file_mut()).map_err(too_large)?;
            crate::data::check_for_rerun(temp.path()).map_err(Error::UnsafeData)?;
            writer.start_file(name.as_str(), options).map_err(Error::Write)?;
            std::io::copy(&mut std::fs::File::open(temp.path())?, &mut writer)?;
            continue;
        }
        writer.start_file(name.as_str(), options).map_err(Error::Write)?;
        total += copy_capped(&mut entry, limit.min(left), &mut writer).map_err(too_large)?;
    }
    writer.finish().map_err(Error::Write)?;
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
        return Err(Error::Zip(zip::result::ZipError::InvalidArchive("it is cut short, or has data after its end".into())));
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
    let base = crate::paths::xdg_dir("XDG_CACHE_HOME")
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
    /// N of each level of the factor ANOVA's descriptives plots are drawn one per level of (see data.rs
    /// `separate_plot_sizes`)
    #[serde(rename = "separatePlotSampleSizes", skip_serializing_if = "Option::is_none")]
    pub separate_plot_sample_sizes: Option<crate::data::PlotGroups>,
    /// The variables the analysis uses, from its options (to recognise them in tables)
    pub variables: Vec<String>,
    /// The variables by role, from the options that name only variables or repeated measures factors
    /// ("dependent": ["Libido"], "fixedFactors": ["Dose"], "repeatedMeasuresFactors": ["Looks", "Charisma"]), so table
    /// titles can say what was compared (see `roles`). Left out when there are none.
    #[serde(skip_serializing_if = "std::collections::BTreeMap::is_empty")]
    pub roles: std::collections::BTreeMap<String, Vec<String>>,
    /// The tests ticked in a t test or another analysis that offers several ("student", "welch", "mannWhitneyU",
    /// "wilcoxon", "zTest"), so a table title names the test the table reports (see `ticked_tests`). Left out when
    /// the analysis offers none of them.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tests: Option<Vec<String>>,
    /// How many plots the file saved for the analysis (pictures in its results, as figures.rs finds them), so the
    /// window can say they are there where figures can't be made. Left out when there are none.
    #[serde(skip_serializing_if = "is_zero")]
    pub plots: usize,
    #[serde(skip)]
    options: Value,
}

#[derive(Debug, Serialize)]
pub struct JaspFile {
    pub analyses: Vec<Analysis>,
}

pub fn read_path(path: &Path) -> Result<JaspFile, Error> {
    read(open_file(path)?)
}

/// Opens a file to read, only when it is a regular file. A named pipe, a terminal or another device would make the
/// open (or the reads) wait forever: on Unix the open doesn't wait (`O_NONBLOCK`, which reading a regular file
/// ignores), and what was opened is then checked, so a link or a file swapped in after a check can't get past it.
pub fn open_file(path: &Path) -> std::io::Result<std::fs::File> {
    let not_regular = || std::io::Error::new(std::io::ErrorKind::InvalidInput, "it isn't a file (a folder, named pipe or device)");
    #[cfg(unix)]
    let file = {
        use std::os::unix::fs::OpenOptionsExt;
        std::fs::OpenOptions::new().read(true).custom_flags(libc::O_NONBLOCK | libc::O_NOCTTY).open(path)?
    };
    #[cfg(not(unix))]
    let file = {
        // Windows: named pipes and devices have their own paths (\\.\pipe\..., \\.\COM1), which aren't files
        if !std::fs::metadata(path)?.is_file() {
            return Err(not_regular());
        }
        std::fs::File::open(path)?
    };
    if !file.metadata()?.is_file() {
        return Err(not_regular());
    }
    Ok(file)
}

pub fn read<R: Read + Seek>(reader: R) -> Result<JaspFile, Error> {
    read_within(reader, LIMITS)
}

fn read_within<R: Read + Seek>(reader: R, limits: Limits) -> Result<JaspFile, Error> {
    let mut archive = open_archive(reader)?;
    let text = match archive.by_name("analyses.json") {
        Ok(mut entry) => read_results(&mut entry, limits)?,
        Err(zip::result::ZipError::FileNotFound) => return Err(Error::NoResults),
        Err(e) => return Err(e.into()),
    };
    let mut file = parse_saved(&text)?;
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
                analysis.separate_plot_sample_sizes = data.separate_plot_sizes(&analysis.options);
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
            let plots = a.get("results").map_or(0, count_plots);
            Analysis {
                id: a.get("id").and_then(Value::as_i64).unwrap_or(0),
                name: text(a.get("name")),
                title: text(a.get("title")),
                tables,
                plots,
                sample_size: None,
                split_sample_sizes: None,
                separate_plot_sample_sizes: None,
                variables: {
                    let mut names = std::collections::BTreeSet::new();
                    crate::data::variables(a.get("options").unwrap_or(&Value::Null), &mut names);
                    names.into_iter().collect()
                },
                roles: roles(a.get("options").unwrap_or(&Value::Null)),
                tests: ticked_tests(a.get("options").unwrap_or(&Value::Null)),
                options: a.get("options").cloned().unwrap_or(Value::Null),
            }
        })
        .collect();
    Ok(JaspFile { analyses })
}

/// The tests an analysis offers and has ticked, from its boolean options: Some(empty) when it offers them and none
/// is ticked, None when it offers none of them.
pub fn ticked_tests(options: &Value) -> Option<Vec<String>> {
    const TESTS: [&str; 5] = ["student", "welch", "mannWhitneyU", "wilcoxon", "zTest"];
    let offered: Vec<(&str, bool)> = TESTS
        .iter()
        .filter_map(|t| options.get(*t).and_then(Value::as_bool).map(|on| (*t, on)))
        .collect();
    if offered.is_empty() {
        return None;
    }
    Some(offered.into_iter().filter(|(_, on)| *on).map(|(t, _)| t.to_string()).collect())
}

/// The variables of an analysis by role: each option whose strings are all variable names (the `shouldEncode`
/// options) or the names of repeated measures factors, in the option's order; `repeatedMeasuresFactors` lists the
/// factors' names. Type names and option values that aren't names ("mean", "ci") are never roles.
pub fn roles(options: &Value) -> std::collections::BTreeMap<String, Vec<String>> {
    let mut known = std::collections::BTreeSet::new();
    crate::data::variables(options, &mut known);
    let mut out = std::collections::BTreeMap::new();
    let factors: Vec<String> = options
        .get("repeatedMeasuresFactors")
        .and_then(|f| f.get("value").or(Some(f)))
        .and_then(Value::as_array)
        .map(|list| list.iter().filter_map(|f| f.get("name").and_then(Value::as_str)).filter(|n| !n.is_empty()).map(String::from).collect())
        .unwrap_or_default();
    known.extend(factors.iter().cloned());
    if !factors.is_empty() {
        out.insert("repeatedMeasuresFactors".to_string(), factors);
    }
    let Some(map) = options.as_object() else { return out };
    for (key, value) in map {
        if key.starts_with('.') || key == "repeatedMeasuresFactors" || out.len() >= 64 {
            continue;
        }
        let mut names = Vec::new();
        ordered_strings(value, &mut names);
        if !names.is_empty() && names.len() <= 256 && names.iter().all(|n| known.contains(n)) {
            let mut seen = std::collections::BTreeSet::new();
            names.retain(|n| seen.insert(n.clone()));
            out.insert(key.clone(), names);
        }
    }
    out
}

/// Every string in an option's value, in order, except type names and keys that aren't names
fn ordered_strings(value: &Value, out: &mut Vec<String>) {
    match value {
        Value::String(s) if !s.is_empty() => out.push(s.clone()),
        Value::Array(items) => items.iter().for_each(|v| ordered_strings(v, out)),
        Value::Object(map) => {
            for (key, v) in map {
                if key != "types" && key != "optionKey" && key != "contrast" && key != "isNuisance" {
                    ordered_strings(v, out);
                }
            }
        }
        _ => {}
    }
}

fn is_zero(n: &usize) -> bool {
    *n == 0
}

/// The plots in an analysis's results: objects whose `data` is a saved picture ("....png"), as `images` in
/// figures.rs finds them
fn count_plots(value: &Value) -> usize {
    match value {
        Value::Object(map) if map.get("data").and_then(Value::as_str).is_some_and(|d| d.ends_with(".png")) => 1,
        Value::Object(map) => map.values().map(count_plots).sum(),
        Value::Array(items) => items.iter().map(count_plots).sum(),
        _ => 0,
    }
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
    #[test]
    fn only_regular_files_are_opened() {
        let dir = tempfile::tempdir().unwrap();
        let folder = super::read_path(dir.path()).unwrap_err().to_string();
        assert!(folder.contains("isn't a file"), "{folder}");
        #[cfg(unix)]
        {
            // a named pipe with no writer: opening it the usual way would wait forever
            let pipe = dir.path().join("pipe.jasp");
            let name = std::ffi::CString::new(pipe.to_str().unwrap()).unwrap();
            assert_eq!(unsafe { libc::mkfifo(name.as_ptr(), 0o600) }, 0);
            let (send, receive) = std::sync::mpsc::channel();
            let p = pipe.clone();
            std::thread::spawn(move || {
                let _ = send.send(super::read_path(&p).map(|_| ()).map_err(|e| e.to_string()));
            });
            let got = receive.recv_timeout(std::time::Duration::from_secs(5)).expect("reading a named pipe returned at once");
            assert!(got.unwrap_err().contains("isn't a file"));
            let out = dir.path().join("out.jasp");
            assert!(super::rewrite(&pipe, &out).is_err());
            assert!(!out.exists(), "nothing is written for a file that can't be read");
            // a link to the pipe is the pipe
            let link = dir.path().join("link.jasp");
            std::os::unix::fs::symlink(&pipe, &link).unwrap();
            assert!(super::open_file(&link).is_err());
        }
    }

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
        // the saved plot is counted, so the window can mention it where figures can't be made
        assert_eq!(file.analyses[0].plots, 1);
        assert_eq!(serde_json::to_value(&file.analyses[0]).unwrap()["plots"], 1);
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

    const SMALL: Limits = Limits { results: 1 << 20, results_file: 32 << 20, data: 1 << 20, picture: 1 << 20, total: 3 << 20 };

    fn strip(text: &str) -> String {
        let mut s = Strip::new(1 << 20);
        // fed in small pieces, so values and strings are split between reads
        for piece in text.as_bytes().chunks(3) {
            assert!(s.feed(piece));
        }
        String::from_utf8(s.out).unwrap()
    }

    #[test]
    fn plots_interactive_data_is_not_kept() {
        assert_eq!(strip(r#"{"a":1,"interactiveJsonData":{"data":[{"x":[1,2,"}]"]}],"l":"\"{"},"b":[2]}"#), r#"{"a":1,"interactiveJsonData":null,"b":[2]}"#);
        assert_eq!(strip(r#"{"interactiveJsonData" : "x\"y" ,"b":2}"#), r#"{"interactiveJsonData" :null ,"b":2}"#);
        assert_eq!(strip(r#"{"interactiveJsonData":12.5e3}"#), r#"{"interactiveJsonData":null}"#);
        assert_eq!(strip(r#"{"interactiveJsonData":[[],{}] }"#), r#"{"interactiveJsonData":null }"#);
        // only as a key: the same text as a value, in a list or inside another key is kept
        let kept = r#"{"t":"interactiveJsonData","l":["interactiveJsonData",{"x":"interactiveJsonData"}],"interactiveJsonDataX":[1]}"#;
        assert_eq!(strip(kept), kept);
        let value: Value = serde_json::from_str(&strip(r#"{"a":{"interactiveJsonData":{"q":1}},"b":"\\"}"#)).unwrap();
        assert_eq!(value, json!({ "a": { "interactiveJsonData": null }, "b": "\\" }));
    }

    /// A zip with analyses.json holding one table and `size` bytes of interactive plot data
    fn with_plot_data(size: usize) -> Vec<u8> {
        let mut buffer = Cursor::new(Vec::new());
        {
            let mut z = zip::ZipWriter::new(&mut buffer);
            z.start_file("analyses.json", zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated)).unwrap();
            let start = json!({ "analyses": [{ "id": 3, "name": "X", "title": "X", "results": { "t": table("T") } }] }).to_string();
            let (head, tail) = start.split_at(start.len() - 3);  // before the closing "}]}"
            z.write_all(head.as_bytes()).unwrap();
            z.write_all(br#","plot":{"interactiveJsonData":{"data":[{"text":["#).unwrap();
            let point = br#""xx: 0<br />Val: 2.3","#;
            for _ in 0..size / point.len() {
                z.write_all(point).unwrap();
            }
            z.write_all(br#""last"]}]}}"#).unwrap();
            z.write_all(tail.as_bytes()).unwrap();
            z.finish().unwrap();
        }
        buffer.into_inner()
    }

    #[test]
    fn large_interactive_plot_data_doesnt_keep_a_file_from_opening() {
        // 16 times what may be kept, and far more values than MAX_VALUES allows
        let file = read_within(Cursor::new(with_plot_data(16 << 20)), Limits { results: 1 << 20, ..LIMITS }).unwrap();
        assert_eq!(file.analyses[0].id, 3);
        assert_eq!(file.analyses[0].tables.len(), 1);
        // the unpacked file still has a limit
        let result = read_within(Cursor::new(with_plot_data(40 << 20)), SMALL);
        assert!(matches!(&result, Err(Error::TooLarge { name, limit }) if name == "analyses.json" && *limit == 32 << 20), "{result:?}");
        // R gets the file without the plot data
        let mut out = Cursor::new(Vec::new());
        rewrite_within(Cursor::new(with_plot_data(16 << 20)), Limits { results: 1 << 20, ..LIMITS }, &mut out).unwrap();
        let mut archive = zip::ZipArchive::new(out).unwrap();
        let mut text = String::new();
        archive.by_name("analyses.json").unwrap().read_to_string(&mut text).unwrap();
        assert!(text.len() < 10_000 && text.contains(r#""interactiveJsonData":null"#), "{}", &text[..200.min(text.len())]);
    }

    #[test]
    fn entries_that_arent_analyses_and_repeated_keys_read_as_before() {
        let text = br#"{ "analyses": [null, 7, { "id": 1, "name": "X", "title": "A", "title": "B", "results": {} }, [1]], "analyses2": 1 }"#;
        let file = parse_saved(text).unwrap();
        assert_eq!(file.analyses.len(), 4, "null and other values keep their place as empty analyses");
        assert_eq!((file.analyses[0].id, file.analyses[0].tables.len()), (0, 0));
        assert_eq!(file.analyses[2].title, "B", "a repeated key: the last value counts");
        assert_eq!(file.analyses[1].name, "");
        assert!(matches!(parse_saved(br#"{ "analyses": { "x": 1 } }"#), Err(Error::NoResults)));
        assert!(matches!(parse_saved(br#"{ "other": [] }"#), Err(Error::NoResults)));
        assert_eq!(parse_saved(br#"{ "analyses": [], "analyses": [{ "id": 2 }] }"#).unwrap().analyses[0].id, 2);
    }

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
        let result = read_within(buffer, SMALL);
        assert!(matches!(result, Err(Error::ResultsTooLarge(limit)) if limit == 1 << 20), "{result:?}");
        assert!(result.unwrap_err().to_string().contains("more than 1 MB of tables and text"));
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
        const _: () = assert!(LIMITS.results >= 40 << 20 && LIMITS.data >= 1 << 30 && LIMITS.picture >= 60 << 20);
        const _: () = assert!(LIMITS.total >= LIMITS.results + LIMITS.data);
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

    #[test]
    fn plots_are_counted_in_collections_and_left_out_when_none() {
        let analyses = json!({ "analyses": [
            { "id": 1, "name": "A", "title": "A", "results": {
                "t": table("x"),
                "box": { "collection": { "p1": { "data": "_1.png", "title": "One" }, "p2": { "data": "_2.png" }, "empty": { "data": "" } } }
            } },
            { "id": 2, "name": "B", "title": "B", "results": { "t": table("y") } }
        ]});
        let file = read(zip_with(&analyses)).unwrap();
        assert_eq!(file.analyses[0].plots, 2);
        let json = serde_json::to_value(&file).unwrap();
        assert_eq!(json["analyses"][0]["plots"], 2);
        assert!(json["analyses"][1].get("plots").is_none(), "no key for an analysis without plots, as before");
    }

    #[test]
    fn a_file_cut_short_says_it_may_still_be_saving() {
        // half of a file, as read while JASP is still writing it
        let zip = bomb("internal.sqlite", 1 << 16);
        let half = zip[..zip.len() / 2].to_vec();
        let message = read(Cursor::new(half)).expect_err("refused").to_string();
        assert!(message.contains("JASP may still be saving it") && message.contains("cut short"), "{message}");
        assert!(!message.contains("isn't a JASP file"), "{message}");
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

    #[test]
    fn roles_list_the_options_that_name_only_variables() {
        let options = json!({
            ".meta": { "dependent": { "shouldEncode": true }, "fixedFactors": { "shouldEncode": true } },
            "dependent": { "types": ["scale"], "value": "Libido" },
            "fixedFactors": { "types": ["nominal", "nominal"], "value": ["Dose", "Sex"] },
            "repeatedMeasuresFactors": [{ "name": "Looks", "levels": ["Attractive", "Ugly"] }],
            "postHocTerms": [{ "components": ["Dose"] }, { "components": ["Looks"] }],
            "effectSizeEstimates": true,
            "errorBarType": "ci",
            "vovkSellke": ""
        });
        let roles = roles(&options);
        assert_eq!(roles["dependent"], ["Libido"]);
        assert_eq!(roles["fixedFactors"], ["Dose", "Sex"]);
        assert_eq!(roles["repeatedMeasuresFactors"], ["Looks"]);
        assert_eq!(roles["postHocTerms"], ["Dose", "Looks"]);
        assert!(!roles.contains_key("errorBarType") && !roles.contains_key("effectSizeEstimates"));
    }

    #[test]
    fn ticked_tests_name_the_tests_a_table_reports() {
        let t = |v: Value| ticked_tests(&v);
        assert_eq!(t(json!({ "student": true, "welch": false, "mannWhitneyU": true })), Some(vec!["student".to_string(), "mannWhitneyU".to_string()]));
        assert_eq!(t(json!({ "student": false, "wilcoxon": false })), Some(vec![]));
        assert_eq!(t(json!({ "fixedFactors": ["a"] })), None);
    }
}

//! Counts the sample size of an analysis from the data saved in the `.jasp` file (`internal.sqlite`).
//!
//! Used only when the analysis's own tables don't report N. The count is the number of rows that pass the
//! data filter and have a value in every variable the analysis uses. It is given only when it is the N the
//! analysis used: when none of those variables has missing values, or when the analysis drops incomplete
//! rows (listwise). With missing values and pairwise or per-variable handling, N differs per test.

use rusqlite::Connection;
use serde::Serialize;
use serde_json::Value;
use std::cell::RefCell;
use std::collections::{BTreeMap, BTreeSet};

/// N of each level of a factor whose plots are drawn one per level (`Data::separate_plot_sizes`), by the level's label
#[derive(Debug, Serialize, PartialEq)]
pub struct PlotGroups {
    pub variable: String,
    pub sizes: BTreeMap<String, u64>,
}

#[derive(Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum SampleSize {
    /// One N for the whole analysis
    N(u64),
    /// Each test has its own N, from min to max (missing values handled per variable or pair)
    Range { min: u64, max: u64 },
    /// Variables have different numbers of values, and how they combine isn't known
    Varies,
    /// A meta-analysis: rows are studies (or effects, in a multilevel model), not people.
    /// APA's sample note: "Number of studies = 120, number of effects = 782, total N = 52,578."
    Meta {
        #[serde(skip_serializing_if = "Option::is_none")]
        studies: Option<u64>,
        #[serde(skip_serializing_if = "Option::is_none")]
        effects: Option<u64>,
        #[serde(skip_serializing_if = "Option::is_none")]
        total: Option<u64>,
    },
    /// A mixed model: rows are observations, grouped by one random-effects grouping factor (participants, or
    /// schools, or anything else). Serialised as `{ "n": levels, "observations": rows, "group": factor name }`, so N
    /// is the levels of the factor, which the note names after `group`.
    #[serde(untagged)]
    Grouped { n: u64, observations: u64, group: String },
}

/// The dataset: column names and their stored columns, plus the filter column
pub struct Data {
    connection: Connection,
    table: String,
    filter: Option<String>,
    /// (name, stored column, column id)
    columns: Vec<(String, String, i64)>,
    /// Stored columns of nominal or ordinal type (they mark a missing level with -1)
    categorical: BTreeSet<String>,
    /// Stored columns that hold the values themselves, never label codes: the `_DBL` half of JASP 0.95 and
    /// 0.96 files, whose `_INT` half holds the codes
    plain: BTreeSet<String>,
    /// Each stored column's own missing-value list (Columns.emptyValuesJson when it is custom), which JASP joins
    /// with the file's list
    own_empties: BTreeMap<String, Vec<String>>,
    /// Text that JASP reads as missing ("NaN", ".", "NA", ...), from the file's settings
    empty_values: Vec<String>,
    /// Stored columns that hold label codes (Labels.value), not values
    labelled: BTreeSet<String>,
    /// Each stored column's type (scale, ordinal, nominal, nominalText)
    column_types: BTreeMap<String, String>,
    /// Stored columns the analysis being counted reads as scale (set by `sample_size`): JASP gives those as numbers,
    /// so text that isn't a number is missing there
    as_scale: RefCell<BTreeSet<String>>,
    /// Answers to the counting queries already run: analyses often count the same variables, and each query reads
    /// the whole data set
    answers: RefCell<BTreeMap<String, f64>>,
}

/// JASP's own missing-value list (Settings::defaultEmptyValues), used when the file has none
const DEFAULT_EMPTY_VALUES: [&str; 4] = ["NaN", "nan", ".", "NA"];

/// A number as JASP reads text (ColumnUtils::getDoubleValue): "∞", "-∞" and what boost's lexical_cast takes
/// (decimals, exponents, inf, infinity, nan). None for any other text.
fn jasp_number(text: &str) -> Option<f64> {
    match text {
        "∞" => Some(f64::INFINITY),
        "-∞" => Some(f64::NEG_INFINITY),
        _ => text.parse::<f64>().ok(),
    }
}

/// A label's original value as a number (Label::originalValueAsDouble): a JSON number, or a JSON string that
/// is a number. NaN for text, null or a value that isn't JSON.
fn label_number(json: Option<&str>) -> f64 {
    let Some(text) = json.map(str::trim) else { return f64::NAN };
    match serde_json::from_str::<Value>(text) {
        Ok(Value::Number(n)) => n.as_f64().unwrap_or(f64::NAN),
        Ok(Value::String(s)) => jasp_number(&s).unwrap_or(f64::NAN),
        Ok(_) => f64::NAN,
        Err(_) => jasp_number(text).unwrap_or(f64::NAN),
    }
}

/// A missing-value list (emptyValuesJson) longer than this is refused: the data then gives no sample size. Real
/// lists are a few dozen bytes; a list is joined into the queries, so a huge one would take all the memory.
const MAX_LIST_JSON: i64 = 64 << 10;
/// Of a list, at most this many different texts are used, each at most MAX_LIST_TEXT characters long
const MAX_LIST: usize = 1000;
const MAX_LIST_TEXT: usize = 256;

/// The texts of a missing-value list (`{"strings": [...]}`), without repeats and within the limits above
fn list_strings(list: &Value) -> Vec<String> {
    let mut seen = BTreeSet::new();
    list.get("strings")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .filter(|s| s.chars().count() <= MAX_LIST_TEXT && seen.insert(s.to_string()))
        .take(MAX_LIST)
        .map(str::to_string)
        .collect()
}

/// Reads one emptyValuesJson, refused (an error) when it is longer than MAX_LIST_JSON
fn list_json(connection: &Connection, sql: &str, id: i64) -> rusqlite::Result<Option<Value>> {
    let (length, json): (Option<i64>, Option<String>) = match connection.query_row(sql, [id, MAX_LIST_JSON], |r| Ok((r.get(0)?, r.get(1).ok().flatten()))) {
        Ok(row) => row,
        Err(rusqlite::Error::QueryReturnedNoRows) => return Ok(None),
        Err(e) => return Err(e),
    };
    if length.unwrap_or(0) > MAX_LIST_JSON {
        return Err(rusqlite::Error::InvalidQuery);
    }
    Ok(json.and_then(|json| serde_json::from_str::<Value>(&json).ok()))
}

/// The longest the data may take to read and count: far more than real files need (JASP's Data Library: well under
/// a second each). A file that takes longer just gets no sample size from its data.
const QUERY_LIMIT: std::time::Duration = std::time::Duration::from_secs(10);

/// JASP's integer code for a missing value in nominal and ordinal columns
const MISSING_INT: i64 = i32::MIN as i64;

/// Checks a data file before JASP's R reads it for figures (`r/readjasp.R`), which has no time limit of its own and
/// reads whole tables into memory: the tables it reads must be real tables (a view can run for ever) and their
/// texts within the limits. Err says what is wrong.
pub fn check_for_rerun(path: &std::path::Path) -> Result<(), String> {
    let fail = |e: rusqlite::Error| format!("its data can't be read ({e})");
    let connection = Connection::open_with_flags(path, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY).map_err(fail)?;
    let deadline = std::time::Instant::now() + QUERY_LIMIT;
    connection.progress_handler(10_000, Some(move || std::time::Instant::now() > deadline));
    connection.pragma_update(None, "trusted_schema", "OFF").map_err(fail)?;
    for table in ["DataSets", "DataSet_1", "Columns", "Labels"] {
        let is_table: bool = connection
            .query_row("SELECT EXISTS (SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?1)", [table], |r| r.get(0))
            .map_err(fail)?;
        if !is_table {
            return Err(format!("its data has no table {table} as JASP writes it"));
        }
    }
    let longest = |sql: &str| -> Result<i64, String> { connection.query_row(sql, [], |r| r.get::<_, Option<i64>>(0)).map(|n| n.unwrap_or(0)).map_err(fail) };
    let fields = |table: &str| -> Result<Vec<String>, String> {
        let mut statement = connection.prepare(&format!("PRAGMA table_info({table})")).map_err(fail)?;
        let names = statement.query_map([], |r| r.get::<_, String>(1)).map_err(fail)?.collect::<Result<Vec<_>, _>>().map_err(fail);
        names
    };
    for table in ["DataSets", "Columns"] {
        if fields(table)?.iter().any(|n| n == "emptyValuesJson")
            && longest(&format!("SELECT max(length(CAST(emptyValuesJson AS BLOB))) FROM {table}"))? > MAX_LIST_JSON
        {
            return Err(format!("its missing-value list is longer than {} KB", MAX_LIST_JSON >> 10));
        }
    }
    if longest("SELECT max(length(CAST(name AS BLOB))) FROM Columns")? > MAX_NAME {
        return Err("a column name in its data is too long".into());
    }
    if longest("SELECT max(max(length(CAST(label AS BLOB))), max(length(CAST(originalValueJson AS BLOB)))) FROM Labels")? > MAX_LIST_JSON {
        return Err("a label in its data is too long".into());
    }
    if longest("SELECT count(*) FROM Labels")? > MAX_LABELS {
        return Err("its data has too many labels".into());
    }
    Ok(())
}

/// Longest column name read (in bytes), and the most labels a file's data may have for a figures run
const MAX_NAME: i64 = 4096;
const MAX_LABELS: i64 = 2_000_000;

impl Data {
    pub fn open(path: &std::path::Path) -> rusqlite::Result<Data> {
        Self::open_within(path, QUERY_LIMIT)
    }

    /// `open`, with all of the reading (opening and every count after it) stopped after `limit`. The file's data is
    /// a database from the file: a view in place of a table can make a query run for ever.
    fn open_within(path: &std::path::Path, limit: std::time::Duration) -> rusqlite::Result<Data> {
        let connection = Connection::open_with_flags(path, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY)?;
        let deadline = std::time::Instant::now() + limit;
        connection.progress_handler(10_000, Some(move || std::time::Instant::now() > deadline));
        connection.pragma_update(None, "trusted_schema", "OFF")?;
        // JASP's reading of text as a number, for the queries: whether a label's original value is NaN, and whether
        // a text value is no number (0), NaN (1) or a number (2)
        let flags = rusqlite::functions::FunctionFlags::SQLITE_UTF8 | rusqlite::functions::FunctionFlags::SQLITE_DETERMINISTIC;
        connection.create_scalar_function("coralline_label_nan", 1, flags, |ctx| {
            Ok(label_number(ctx.get::<Option<String>>(0).ok().flatten().as_deref()).is_nan())
        })?;
        connection.create_scalar_function("coralline_text_kind", 1, flags, |ctx| {
            Ok(match ctx.get::<Option<String>>(0).ok().flatten().as_deref().and_then(jasp_number) {
                None => 0,
                Some(n) if n.is_nan() => 1,
                Some(_) => 2,
            })
        })?;
        let data_set: i64 = connection.query_row("SELECT id FROM DataSets ORDER BY id LIMIT 1", [], |r| r.get(0))?;
        let table = format!("DataSet_{data_set}");
        // JASP writes the data set as a table; anything else (a view) isn't read
        let is_table: bool = connection.query_row("SELECT EXISTS (SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?1)", [&table], |r| r.get(0))?;
        if !is_table {
            return Err(rusqlite::Error::QueryReturnedNoRows);
        }
        let stored: BTreeSet<String> = {
            let mut statement = connection.prepare(&format!("PRAGMA table_info(\"{table}\")"))?;
            let names = statement.query_map([], |r| r.get::<_, String>(1))?.collect::<Result<_, _>>()?;
            names
        };
        let filter = connection
            .query_row("SELECT id FROM Filters WHERE dataSet = ?1 ORDER BY id LIMIT 1", [data_set], |r| r.get::<_, i64>(0))
            .ok()
            .map(|id| format!("Filter_{id}"))
            .filter(|name| stored.contains(name));
        // JASP 0.95 and most 0.96 files keep two columns per variable: Column_<id>_INT, the label code, and
        // Column_<id>_DBL, the value. Groups are counted from their codes, scale columns from their values
        // (their codes can be broken, as JASP's Column::dbLoadOldIndex notes).
        let old_layout = stored.iter().any(|name| name.starts_with("Column_") && name.ends_with("_INT"));
        let mut plain = BTreeSet::new();
        let mut own = BTreeMap::new();
        let column_fields: Vec<String> = {
            let mut statement = connection.prepare("PRAGMA table_info(Columns)")?;
            let names = statement.query_map([], |r| r.get::<_, String>(1))?.collect::<Result<Vec<_>, _>>()?;
            names
        };
        let has_column_empties = column_fields.iter().any(|n| n == "emptyValuesJson");
        // JASP reads a column as codes when Columns.hasLabels says so (files without that field: when it has labels)
        let has_labels_sql =
            if column_fields.iter().any(|n| n == "hasLabels") { "hasLabels <> 0" } else { "EXISTS (SELECT 1 FROM Labels WHERE columnId = Columns.id)" };
        // each list is read only when it is short enough (see MAX_LIST_JSON), else refused
        let own_empties = |id: i64| -> rusqlite::Result<Vec<String>> {
            if !has_column_empties {
                return Ok(Vec::new());
            }
            let list = list_json(
                &connection,
                "SELECT length(CAST(emptyValuesJson AS BLOB)), CASE WHEN length(CAST(emptyValuesJson AS BLOB)) <= ?2 THEN emptyValuesJson END FROM Columns WHERE id = ?1",
                id,
            )?;
            Ok(list.filter(|v| v.get("custom").and_then(Value::as_bool) == Some(true)).map(|v| list_strings(&v)).unwrap_or_default())
        };
        let mut categorical = BTreeSet::new();
        let mut labelled = BTreeSet::new();
        let mut column_types = BTreeMap::new();
        let columns = {
            let mut statement = connection.prepare(&format!(
                "SELECT id, name, columnType IN ('nominal', 'ordinal', 'nominalText'), \
                 EXISTS (SELECT 1 FROM Labels WHERE columnId = Columns.id), {has_labels_sql}, COALESCE(columnType, '') \
                 FROM Columns WHERE dataSet = ?1 AND length(CAST(name AS BLOB)) <= {MAX_NAME}"
            ))?;
            let rows = statement
                .query_map([data_set], |r| {
                    Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?, r.get::<_, bool>(2)?, r.get::<_, bool>(3)?, r.get::<_, bool>(4)?, r.get::<_, String>(5)?))
                })?
                .collect::<Result<Vec<_>, _>>()?;
            let mut columns = Vec::new();
            for (id, name, is_group, has_labels, codes, column_type) in rows {
                let stored_as = if !old_layout {
                    format!("Column_{id}")
                } else if is_group && has_labels {
                    format!("Column_{id}_INT")
                } else {
                    plain.insert(format!("Column_{id}_DBL"));
                    format!("Column_{id}_DBL")
                };
                if is_group {
                    categorical.insert(stored_as.clone());
                }
                if if old_layout { stored_as.ends_with("_INT") } else { codes } {
                    labelled.insert(stored_as.clone());
                }
                column_types.insert(stored_as.clone(), column_type);
                if stored.contains(&stored_as) {
                    own.insert(stored_as.clone(), own_empties(id)?);
                    columns.push((name, stored_as, id));
                }
            }
            columns
        };
        // JASP uses the file's own list and nothing else (EmptyValues::fromJson), plus empty text: a value the user
        // took off the list ("NA" for Namibia) is a value. Only a file without a list gets JASP's default list.
        let settings = list_json(
            &connection,
            "SELECT length(CAST(emptyValuesJson AS BLOB)), CASE WHEN length(CAST(emptyValuesJson AS BLOB)) <= ?2 THEN emptyValuesJson END FROM DataSets WHERE id = ?1",
            data_set,
        )
        .or_else(|e| match e {
            rusqlite::Error::InvalidQuery => Err(e),
            _ => Ok(None),  // a file without the field
        })?;
        let list: Vec<String> = match settings.filter(Value::is_object) {
            Some(v) => list_strings(&v),
            None => DEFAULT_EMPTY_VALUES.iter().map(|s| s.to_string()).collect(),
        };
        let empty_values = std::iter::once(String::new()).chain(list).collect();
        Ok(Data {
            connection,
            table,
            filter,
            columns,
            categorical,
            plain,
            own_empties: own,
            empty_values,
            labelled,
            column_types,
            as_scale: RefCell::new(BTreeSet::new()),
            answers: RefCell::new(BTreeMap::new()),
        })
    }

    fn stored(&self, name: &str) -> Option<&str> {
        self.columns.iter().find(|(n, _, _)| n == name).map(|(_, s, _)| s.as_str())
    }

    /// SQL that is true when a stored column has a value: not NULL, not JASP's missing code, not one of the
    /// empty-value texts, and not a label that is one of them (nominal columns keep "." as a label)
    fn present(&self, column: &str) -> String {
        let id = self.columns.iter().find(|(_, s, _)| s == column).map_or(-1, |(_, _, id)| *id);
        let quote = |v: &String| format!("'{}'", v.replace('\'', "''"));
        // the file's missing-value list joined with the column's own
        let list: Vec<&String> =
            self.empty_values.iter().chain(self.own_empties.get(column).into_iter().flatten()).collect();
        let empties = list.iter().map(|v| quote(v)).collect::<Vec<_>>().join(", ");
        // Every value has a label row, "" when it has no label: only real labels can mark a missing value
        let empty_labels = list.iter().filter(|v| !v.is_empty()).map(|v| quote(v)).collect::<Vec<_>>().join(", ");
        // missing-value numbers (such as -99)
        let numbers: Vec<String> = list
            .iter()
            .filter_map(|v| v.trim().parse::<f64>().ok())
            .filter(|n| n.is_finite())
            .map(|n| format!("{n:?}"))
            .collect();
        // What JASP reads as a number (an analysis gets a scale variable as numbers, Column::dataAsRDoubles)
        let scale = self.as_scale.borrow().contains(column);
        let numbers_only = if self.labelled.contains(column) {
            // codes: the label's original value must be a number (a text label such as "unknown" is NaN)
            if scale {
                format!(" AND \"{column}\" NOT IN (SELECT value FROM Labels WHERE columnId = {id} AND coralline_label_nan(originalValueJson))")
            } else {
                String::new()
            }
        } else {
            // values: text that is NaN to JASP ("nan") is always missing; as a scale, so is text that isn't a number
            // (worked out in the query by `coralline_text_kind`, so no list of the column's texts is built)
            let nan = format!(" AND NOT (typeof(\"{column}\") = 'text' AND coralline_text_kind(\"{column}\") = 1)");
            let text = if scale { format!(" AND (typeof(\"{column}\") <> 'text' OR coralline_text_kind(\"{column}\") = 2)") } else { String::new() };
            nan + &text
        };
        // Coded columns (nominal, ordinal, or any column with value labels) mark a missing value with -1,
        // unless -1 is a real code
        if self.plain.contains(column) {
            // values, not codes: a missing value is NULL, a missing-value text ("nan"), or a missing-value number
            let numbers = if numbers.is_empty() {
                String::new()
            } else {
                format!(" AND NOT (typeof(\"{column}\") IN ('real', 'integer') AND \"{column}\" IN ({}))", numbers.join(", "))
            };
            return format!(
                "\"{column}\" IS NOT NULL AND NOT (typeof(\"{column}\") = 'text' AND \"{column}\" IN ({empties})){numbers}{numbers_only}"
            );
        }
        // codes only when the column holds them (Columns.hasLabels): leftover labels of a value column mean nothing
        let labelled = self.labelled.contains(column);
        let coded = self.categorical.contains(column) || labelled;
        let no_level = if coded {
            format!(" AND (\"{column}\" <> -1 OR EXISTS (SELECT 1 FROM Labels WHERE columnId = {id} AND value = -1))")
        } else {
            String::new()
        };
        // a label is a missing value when its text is on the list, or when its original value is a number on it
        let number_labels = if numbers.is_empty() {
            String::new()
        } else {
            format!(
                " OR (trim(originalValueJson, ' ' || char(10)) GLOB '[0-9+.-]*' AND CAST(originalValueJson AS REAL) IN ({}))",
                numbers.join(", ")
            )
        };
        let empty_label = if labelled {
            format!(" AND \"{column}\" NOT IN (SELECT value FROM Labels WHERE columnId = {id} AND (label IN ({empty_labels}){number_labels}))")
        } else {
            String::new()
        };
        format!(
            "\"{column}\" IS NOT NULL AND \"{column}\" <> {MISSING_INT} \
             AND NOT (typeof(\"{column}\") = 'text' AND \"{column}\" IN ({empties})){empty_label}{no_level}{numbers_only}"
        )
    }

    /// Marks the stored columns the analysis reads as scale: the type its options ask for (`types` next to each
    /// variable), or the column's own type when they don't say (JASP's rbridge_readDataSet)
    fn read_types(&self, options: &Value) {
        let mut requested: BTreeMap<String, BTreeSet<String>> = BTreeMap::new();
        requested_types(options, &mut requested);
        let scale = self
            .columns
            .iter()
            .filter(|(name, stored, _)| {
                let asked: BTreeSet<&str> = requested.get(name).into_iter().flatten().map(String::as_str).filter(|t| *t != "unknown").collect();
                if asked.is_empty() {
                    self.column_types.get(stored).is_some_and(|t| t == "scale")
                } else {
                    asked.contains("scale")
                }
            })
            .map(|(_, stored, _)| stored.clone())
            .collect();
        *self.as_scale.borrow_mut() = scale;
    }

    /// The one number a query gives, worked out once per data set (it can't change while it is open)
    fn answer(&self, sql: &str) -> rusqlite::Result<f64> {
        if let Some(&known) = self.answers.borrow().get(sql) {
            return Ok(known);
        }
        let value: f64 = self.connection.query_row(sql, [], |r| r.get(0))?;
        self.answers.borrow_mut().insert(sql.to_string(), value);
        Ok(value)
    }

    /// A count (exact: counts are far below 2^53)
    fn count_query(&self, sql: &str) -> rusqlite::Result<u64> {
        self.answer(sql).map(|n| n as u64)
    }

    fn count(&self, columns: &[&str]) -> rusqlite::Result<u64> {
        let mut conditions: Vec<String> = columns.iter().map(|c| self.present(c)).collect();
        if let Some(filter) = &self.filter {
            conditions.push(format!("\"{filter}\" = 1"));
        }
        let condition = if conditions.is_empty() { "1".to_string() } else { conditions.join(" AND ") };
        self.count_query(&format!("SELECT COUNT(*) FROM \"{}\" WHERE {condition}", self.table))
    }

    fn sum(&self, count_column: &str, columns: &[&str]) -> rusqlite::Result<u64> {
        let mut conditions: Vec<String> = columns.iter().map(|c| self.present(c)).collect();
        conditions.push(self.present(count_column));
        if let Some(filter) = &self.filter {
            conditions.push(format!("\"{filter}\" = 1"));
        }
        // Columns with value labels store codes: the number itself is the label's original value
        let id = self.columns.iter().find(|(_, s, _)| s == count_column).map_or(-1, |(_, _, id)| *id);
        let value = if self.plain.contains(count_column) {
            format!("CAST(\"{count_column}\" AS REAL)")
        } else {
            format!(
            "COALESCE((SELECT CAST(originalValueJson AS REAL) FROM Labels WHERE columnId = {id} AND value = \"{count_column}\" LIMIT 1), CAST(\"{count_column}\" AS REAL))"
            )
        };
        let total: f64 =
            self.answer(&format!("SELECT COALESCE(SUM({value}), 0) FROM \"{}\" WHERE {}", self.table, conditions.join(" AND ")))?;
        Ok(total.round() as u64)
    }

    /// Rows with a value in at least one of the columns (what full-information maximum likelihood uses)
    fn count_any(&self, columns: &[&str]) -> rusqlite::Result<u64> {
        let any = columns.iter().map(|c| format!("({})", self.present(c))).collect::<Vec<_>>().join(" OR ");
        let filter = self.filter.as_ref().map_or("1".to_string(), |f| format!("\"{f}\" = 1"));
        self.count_query(&format!("SELECT COUNT(*) FROM \"{}\" WHERE ({any}) AND {filter}", self.table))
    }

    /// Names in an option's value that are columns of the dataset
    fn columns_in(&self, value: Option<&Value>) -> Vec<String> {
        let mut names = BTreeSet::new();
        if let Some(v) = value {
            strings(v, &mut names);
        }
        names.into_iter().filter(|n| self.stored(n).is_some()).collect()
    }

    fn count_distinct(&self, column: &str, columns: &[&str]) -> rusqlite::Result<u64> {
        let mut conditions: Vec<String> = columns.iter().map(|c| self.present(c)).collect();
        conditions.push(self.present(column));
        if let Some(filter) = &self.filter {
            conditions.push(format!("\"{filter}\" = 1"));
        }
        // Codes are groups by their label's text: JASP makes codes that share a label one level (Column::dataAsRLevels).
        // A label stored empty repeats its number, so the number is the text then.
        let group = if self.labelled.contains(column) {
            let id = self.columns.iter().find(|(_, s, _)| s == column).map_or(-1, |(_, _, id)| *id);
            format!(
                "COALESCE((SELECT CASE WHEN label <> '' THEN 'l' || label ELSE 'v' || CAST(trim(originalValueJson, ' \"' || char(10)) AS REAL) END \
                 FROM Labels WHERE columnId = {id} AND value = \"{column}\" LIMIT 1), 'c' || \"{column}\")"
            )
        } else {
            format!("\"{column}\"")
        };
        self.count_query(&format!("SELECT COUNT(DISTINCT {group}) FROM \"{}\" WHERE {}", self.table, conditions.join(" AND ")))
    }

    /// Meta-analyses: studies (rows with every variable the analysis drops rows on), effects in multilevel
    /// models, and the total N when a column gives each study's sample size
    fn meta_analysis(&self, options: &Value) -> Option<SampleSize> {
        self.columns_in(options.get("effectSize")).first()?;
        let sizes = self.columns_in(options.get("sampleSize")).into_iter().next();
        // Classical, multilevel and Bayesian meta-analyses (.maCheckData, .mammCheckData in jaspMetaAnalysis) drop
        // rows missing the effect size, its standard error, the clustering, study-level, subgroup or moderator
        // variables (and the random-effects ones); PET-PEESE, WAAP-WLS, selection models and penalized
        // meta-analysis (na.omit) drop rows missing any of their variables. Only the study labels never drop a row.
        let mut names = BTreeSet::new();
        variables(options, &mut names);
        for key in ["effectSize", "effectSizeStandardError", "effectSizeSe", "clustering", "studyLevelMultilevel", "subgroup", "predictors"] {
            names.extend(self.columns_in(options.get(key)));
        }
        if options.get("effectSizeSe").is_some() {
            names.extend(sizes.clone());
        }
        // without a standard error the analysis weighs by sample size (the classical case has no sampleSize option)
        if options.get("effectSizeStandardError").is_none() && options.get("effectSizeSe").is_none() {
            names.extend(sizes.clone());
        }
        // Prediction model performance (metamisc) drops no rows itself: it works out each study's precision from
        // the standard error, the confidence interval or the event counts, whichever is there ("Based on 23 studies.")
        // The standalone forest plot (.fpStandaloneCheckData) drops no rows either: only a missing effect size leaves
        // a study out of the plot. "visualizationType" is an option only it has.
        if options.get("effectSizeCi").is_some() || options.get("visualizationType").is_some() {
            names = self.columns_in(options.get("effectSize")).into_iter().collect();
        }
        let labels = self.columns_in(options.get("studyLabels"));
        let used: Vec<&str> = names.iter().filter(|n| !labels.contains(n)).filter_map(|n| self.stored(n)).collect();
        let rows = self.count(&used).ok()?;
        let total = match &sizes {
            Some(c) => Some(self.sum(self.stored(c)?, &used).ok()?),
            None => None,
        };
        if options.get("randomEffectsSpecification").is_some() {
            // Multilevel: rows are effects; studies are the levels of the clustering variable, when one is set
            let studies = match self.columns_in(options.get("clustering")).first() {
                Some(c) => Some(self.count_distinct(self.stored(c)?, &used).ok()?),
                None => None,
            };
            return Some(SampleSize::Meta { studies, effects: Some(rows), total });
        }
        Some(SampleSize::Meta { studies: Some(rows), effects: None, total })
    }

    /// N of each group of a split analysis (Descriptives' `splitBy`), by the group's label as JASP shows it: the
    /// rows `sample_size` counts as N, per group. Plots of one group (correlation and Likert plots, one per group)
    /// get their group's N. Call after `sample_size` gave an N (it sets the types the analysis reads).
    pub fn split_sizes(&self, options: &Value) -> Option<BTreeMap<String, u64>> {
        self.group_sizes(options, "splitBy")
    }

    /// N of each level of the factor that ANOVA's descriptives plots are drawn one per level of
    /// (`descriptivePlotSeparatePlot`, the plots titled "Gender: Female"), counted like `split_sizes`. Each of those
    /// plots shows only its level's rows.
    pub fn separate_plot_sizes(&self, options: &Value) -> Option<PlotGroups> {
        let [variable] = self.columns_in(options.get("descriptivePlotSeparatePlot")).try_into().ok()?;
        let sizes = self.group_sizes(options, "descriptivePlotSeparatePlot")?;
        Some(PlotGroups { variable, sizes })
    }

    /// N per level of the one variable in option `key`, for `split_sizes` and `separate_plot_sizes`
    fn group_sizes(&self, options: &Value, key: &str) -> Option<BTreeMap<String, u64>> {
        let split = self.columns_in(options.get(key));
        let [split] = split.as_slice() else { return None };
        // N counted some other way (summed counts, rows with any value) isn't rows per group
        let counted = ["counts", "count", "frequency", "frequencyVariable", "countVariable"].iter().any(|k| !self.columns_in(options.get(*k)).is_empty());
        if counted || options.get("naAction").and_then(Value::as_str) == Some("fiml") {
            return None;
        }
        let column = self.stored(split)?;
        let mut names = BTreeSet::new();
        variables(options, &mut names);
        let mut conditions: Vec<String> = names.iter().filter_map(|n| self.stored(n)).map(|c| self.present(c)).collect();
        conditions.push(self.present(column));
        if let Some(filter) = &self.filter {
            conditions.push(format!("\"{filter}\" = 1"));
        }
        // a code is shown as its label, else its original value (a label stored empty); a value as itself
        let group = if self.labelled.contains(column) {
            let id = self.columns.iter().find(|(_, s, _)| s == column).map_or(-1, |(_, _, id)| *id);
            format!(
                "COALESCE((SELECT CASE WHEN label <> '' THEN label ELSE trim(originalValueJson, ' \"' || char(10)) END \
                 FROM Labels WHERE columnId = {id} AND value = \"{column}\" LIMIT 1), CAST(\"{column}\" AS TEXT))"
            )
        } else {
            format!("CAST(\"{column}\" AS TEXT)")
        };
        let sql = format!("SELECT {group}, COUNT(*) FROM \"{}\" WHERE {} GROUP BY 1", self.table, conditions.join(" AND "));
        let mut statement = self.connection.prepare(&sql).ok()?;
        let rows = statement.query_map([], |r| Ok((r.get::<_, Option<String>>(0)?, r.get::<_, u64>(1)?))).ok()?;
        let mut sizes = BTreeMap::new();
        for (level, n) in rows.flatten() {
            let level = level.unwrap_or_default();
            // a whole number as R writes it: 1, not 1.0
            let level = match level.parse::<f64>() {
                Ok(x) if x.is_finite() && x.fract() == 0.0 && level.contains('.') => format!("{x}"),
                _ => level,
            };
            *sizes.entry(level).or_insert(0) += n;
        }
        (!sizes.is_empty()).then_some(sizes)
    }

    /// N for an analysis, from its options. None when it uses no known variables or rows aren't cases.
    pub fn sample_size(&self, options: &Value) -> Option<SampleSize> {
        if let Some(n) = user_data_n(options) {
            return Some(SampleSize::N(n));
        }
        // SEM, factor analyses and PCA can read a variance-covariance matrix: its rows are variables, and the
        // number of cases is the sample size the user typed
        if options.get("dataType").and_then(Value::as_str) == Some("varianceCovariance") {
            let n = options.get("sampleSize")?;
            return n.as_u64().or_else(|| n.as_str().and_then(|s| s.trim().parse().ok())).filter(|n| *n > 0).map(SampleSize::N);
        }
        self.read_types(options);
        // (an effect size variable, not the "effect size" checkbox of t-tests and correlations)
        if !self.columns_in(options.get("effectSize")).is_empty() {
            return self.meta_analysis(options);
        }
        // Measurement-system data (quality control) has several measurements per part, in a row (wide format)
        // or one per row (long format): either way rows aren't N, and the tables give the parts
        if options.get("dataFormat").is_some() {
            return None;
        }
        let mut names = BTreeSet::new();
        variables(options, &mut names);
        let mut known: Vec<String> = names.into_iter().filter(|n| self.stored(n).is_some()).collect();
        if known.is_empty() {
            // Models written as syntax (SEM) don't mark their variables: take option values that are column names
            // (only from JASP's variable lists, { types, value }, so a plot title can't pass for a column)
            let mut all = BTreeSet::new();
            variable_lists(options, &mut all);
            known = all.into_iter().filter(|n| self.stored(n).is_some()).collect();
        }
        if known.is_empty() {
            return None;
        }

        // Frequency data: each row stands for as many cases as its count, so N is the sum of the counts.
        // (Weights in regression and GLM don't make rows into cases: those rows are counted as usual.)
        for key in ["counts", "count", "frequency", "frequencyVariable", "countVariable"] {
            if let Some(counts) = self.columns_in(options.get(key)).first() {
                let counts_stored = self.stored(counts)?.to_string();
                let rest: Vec<&str> = known.iter().filter(|n| *n != counts).filter_map(|n| self.stored(n)).collect();
                return self.sum(&counts_stored, &rest).ok().map(SampleSize::N);
            }
        }

        let stored: Vec<&str> = known.iter().filter_map(|n| self.stored(n)).collect();

        // Mixed models: rows are observations, and a participant has several. N is the number of levels of the
        // random-effects grouping factor among the rows the model uses. With more than one grouping factor
        // (crossed or nested) which one holds the participants isn't known, so there is no data N.
        let groups = self.columns_in(options.get("randomVariables"));
        if !groups.is_empty() {
            let [group] = groups.as_slice() else { return None };
            let observations = self.count(&stored).ok()?;
            let n = self.count_distinct(self.stored(group)?, &stored).ok()?;
            return Some(SampleSize::Grouped { n, observations, group: group.clone() });
        }

        let complete = self.count(&stored).ok()?;
        let rows = self.count(&[]).ok()?;
        let any_missing = stored.iter().any(|c| !matches!(self.count(&[c]), Ok(n) if n == rows));
        let na_action = options.get("naAction").and_then(Value::as_str);
        if !any_missing || na_action.is_none_or(|a| a == "listwise") {
            return Some(SampleSize::N(complete));
        }
        if na_action == Some("fiml") {
            return self.count_any(&stored).ok().map(SampleSize::N);
        }

        // Each test uses its own rows: work out the N of every test
        let mut sizes = Vec::new();
        let dependents = self.columns_in(options.get("dependent"));
        let pairs: Vec<Vec<String>> = options
            .get("pairs")
            .and_then(|p| p.get("value").or(Some(p)))
            .and_then(Value::as_array)
            .map(|list| {
                list.iter()
                    .filter_map(|pair| pair.as_array())
                    .map(|pair| pair.iter().filter_map(|v| v.as_str()).filter(|n| self.stored(n).is_some()).map(str::to_string).collect())
                    .filter(|pair: &Vec<String>| pair.len() == 2)
                    .collect()
            })
            .unwrap_or_default();
        // the one-sample t-test calls it "perVariable", the other t-tests "perDependent"
        let per_variable = matches!(na_action, Some("perDependent" | "perVariable"));
        if per_variable && !pairs.is_empty() {
            // Paired tests: each pair of measures has its own rows
            for pair in &pairs {
                let columns: Vec<&str> = pair.iter().filter_map(|n| self.stored(n)).collect();
                sizes.push(self.count(&columns).ok()?);
            }
        } else if per_variable && !dependents.is_empty() {
            let others: Vec<&str> = known.iter().filter(|n| !dependents.contains(n)).filter_map(|n| self.stored(n)).collect();
            for dependent in &dependents {
                let mut columns = others.clone();
                columns.push(self.stored(dependent)?);
                sizes.push(self.count(&columns).ok()?);
            }
        } else if na_action == Some("pairwise") {
            let pair_vars = self.columns_in(options.get("variables"));
            let partial: Vec<&str> = self.columns_in(options.get("partialOutVariables")).iter().filter_map(|n| self.stored(n)).collect();
            for (i, a) in pair_vars.iter().enumerate() {
                for b in &pair_vars[i + 1..] {
                    let mut columns = partial.clone();
                    columns.push(self.stored(a)?);
                    columns.push(self.stored(b)?);
                    sizes.push(self.count(&columns).ok()?);
                }
            }
        }
        match (sizes.iter().min(), sizes.iter().max()) {
            (Some(&min), Some(&max)) if min == max => Some(SampleSize::N(min)),
            (Some(&min), Some(&max)) => Some(SampleSize::Range { min, max }),
            _ => Some(SampleSize::Varies),
        }
    }
}

/// JAGS models take their data size as a constant the user sets ("n" = 94), which the model loops over
fn user_data_n(options: &Value) -> Option<u64> {
    let table = options.get("userData")?.as_array()?;
    let column = |name: &str| table.iter().find(|c| c.get("name").and_then(Value::as_str) == Some(name)).and_then(|c| c.get("values")).and_then(Value::as_array);
    let (names, values) = (column("Parameter")?, column("R Code")?);
    let i = names.iter().position(|v| matches!(v.as_str(), Some("n" | "N")))?;
    values.get(i)?.as_str()?.trim().parse().ok()
}

/// The type each variable is asked for, from every { types, value } object in the options (the types run
/// alongside the values, also into nested lists, rows and interaction terms)
fn requested_types(value: &Value, out: &mut BTreeMap<String, BTreeSet<String>>) {
    fn pair(types: &Value, value: &Value, out: &mut BTreeMap<String, BTreeSet<String>>) {
        match (types, value) {
            (Value::String(t), Value::String(v)) => {
                out.entry(v.clone()).or_default().insert(t.clone());
            }
            (Value::String(_), Value::Array(values)) => values.iter().for_each(|v| pair(types, v, out)),
            (Value::Array(ts), Value::String(_)) if ts.len() == 1 => pair(&ts[0], value, out),
            (Value::Array(ts), Value::Array(values)) if ts.len() == values.len() => ts.iter().zip(values).for_each(|(t, v)| pair(t, v, out)),
            (_, Value::Object(row)) => {
                // a row of a list with extra columns: the variable is under its optionKey (or "value")
                let key = row.get("optionKey").and_then(Value::as_str).unwrap_or("value");
                if let Some(v) = row.get(key).or_else(|| row.get("value")) {
                    pair(types, v, out);
                }
            }
            _ => {}
        }
    }
    match value {
        Value::Object(map) => {
            if let (Some(types), Some(v)) = (map.get("types"), map.get("value")) {
                match (types, v) {
                    // rows with extra columns: their own optionKey names the variable
                    (Value::Array(ts), Value::Array(rows)) if ts.len() == rows.len() && map.get("optionKey").is_some() => {
                        let key = map.get("optionKey").and_then(Value::as_str).unwrap_or("value");
                        for (t, row) in ts.iter().zip(rows) {
                            match row.get(key) {
                                Some(v) => pair(t, v, out),
                                None => pair(t, row, out),
                            }
                        }
                    }
                    _ => pair(types, v, out),
                }
            }
            for (key, v) in map {
                if key != ".meta" {
                    requested_types(v, out);
                }
            }
        }
        Value::Array(items) => items.iter().for_each(|v| requested_types(v, out)),
        _ => {}
    }
}

/// Strings in every { types, value } object anywhere in the options: JASP's format for lists of variables
fn variable_lists(value: &Value, out: &mut BTreeSet<String>) {
    match value {
        Value::Object(map) => {
            if map.contains_key("types") {
                if let Some(v) = map.get("value") {
                    strings(v, out);
                }
            }
            for (key, v) in map {
                if key != ".meta" {
                    variable_lists(v, out);
                }
            }
        }
        Value::Array(items) => items.iter().for_each(|v| variable_lists(v, out)),
        _ => {}
    }
}

/// The variable names in an analysis's options: the options marked `shouldEncode` in `.meta`.
pub fn variables(options: &Value, out: &mut BTreeSet<String>) {
    let Some(meta) = options.get(".meta").and_then(Value::as_object) else { return };
    for (key, info) in meta {
        if info.get("shouldEncode").and_then(Value::as_bool) == Some(true) {
            if let Some(value) = options.get(key) {
                strings(value, out);
            }
        }
    }
}

/// Every string in an option's value ({ types, value }, lists, nested lists and rows), except type names
fn strings(value: &Value, out: &mut BTreeSet<String>) {
    match value {
        Value::String(s) if !s.is_empty() => {
            out.insert(s.clone());
        }
        Value::Array(items) => items.iter().for_each(|v| strings(v, out)),
        Value::Object(map) => {
            for (key, v) in map {
                if key != "types" && key != "optionKey" && key != "contrast" {
                    strings(v, out);
                }
            }
        }
        _ => {}
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use serde_json::json;

    /// A dataset like JASP's: 5 rows, x has one missing value, row 5 is filtered out
    pub fn sample_db(path: &std::path::Path) {
        let c = Connection::open(path).unwrap();
        c.execute_batch(
            "CREATE TABLE DataSets (id INTEGER PRIMARY KEY);
             CREATE TABLE Filters (id INTEGER PRIMARY KEY, dataSet INT);
             CREATE TABLE Columns (id INTEGER PRIMARY KEY, dataSet INT, name TEXT, columnType TEXT);
             CREATE TABLE Labels (id INTEGER PRIMARY KEY, columnId INT, value INT, label TEXT, originalValueJson TEXT);
             INSERT INTO DataSets VALUES (1);
             INSERT INTO Filters VALUES (1, 1);
             INSERT INTO Columns VALUES (1, 1, 'x', 'scale'), (2, 1, 'y', 'scale'), (3, 1, 'group', 'nominal'), (4, 1, 'z', 'scale'), (5, 1, 'sex', 'nominal'), (6, 1, 'w', 'scale'), (7, 1, 'g2', 'nominal');
             INSERT INTO Labels VALUES (1, 5, 0, 'F', 'F'), (2, 5, 1, 'M', 'M'), (3, 5, 2, '.', '.'), (4, 2, 2, '', '2'), (5, 2, 3, '', '3');
             CREATE TABLE DataSet_1 (rowNumber INTEGER PRIMARY KEY, Filter_1 INT NOT NULL DEFAULT 1, Column_1 NUM NULL, Column_2 NUM NULL, Column_3 NUM NULL, Column_4 NUM NULL, Column_5 INT NULL, Column_6 NUM NULL, Column_7 INT NULL);
             INSERT INTO DataSet_1 VALUES (1, 1, 1.0, 2.0, 0, 'nan', 0, -1, 0), (2, 1, NULL, 3.0, 1, 1.5, 2, -1, -1), (3, 1, 2.0, 4.0, 0, 2.5, 1, 2, 1), (4, 1, 3.0, 5.0, -2147483648, 3.5, 0, 3, 0), (5, 0, 4.0, 6.0, 1, 4.5, 1, 4, 1);",
        )
        .unwrap();
    }

    #[test]
    fn views_and_endless_queries_give_no_data() {
        let dir = tempfile::tempdir().unwrap();
        // a recursive view in place of the data set
        let view = dir.path().join("view.sqlite");
        Connection::open(&view).unwrap().execute_batch(
            "CREATE TABLE DataSets (id INTEGER PRIMARY KEY); INSERT INTO DataSets VALUES (1);
             CREATE VIEW DataSet_1 AS WITH RECURSIVE r(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM r) SELECT x AS Column_1 FROM r;",
        ).unwrap();
        assert!(Data::open(&view).is_err());
        // a query that never ends stops at the limit
        let endless = dir.path().join("endless.sqlite");
        Connection::open(&endless).unwrap().execute_batch(
            "CREATE VIEW DataSets AS WITH RECURSIVE r(id) AS (SELECT 1 UNION ALL SELECT id + 1 FROM r) SELECT id FROM r ORDER BY id DESC;",
        ).unwrap();
        let began = std::time::Instant::now();
        assert!(Data::open_within(&endless, std::time::Duration::from_millis(300)).is_err());
        assert!(began.elapsed() < std::time::Duration::from_secs(5), "{:?}", began.elapsed());
        // and a real data set still opens
        let db = dir.path().join("ok.sqlite");
        sample_db(&db);
        assert!(Data::open(&db).is_ok());
    }

    #[test]
    fn huge_missing_value_lists_are_refused_and_long_ones_cut() {
        let dir = tempfile::tempdir().unwrap();
        let db = dir.path().join("lists.sqlite");
        sample_db(&db);
        let c = Connection::open(&db).unwrap();
        c.execute_batch("ALTER TABLE DataSets ADD COLUMN emptyValuesJson TEXT; ALTER TABLE Columns ADD COLUMN emptyValuesJson TEXT;").unwrap();
        let list = |n: usize| json!({ "custom": true, "strings": vec![""; n] }).to_string();
        // a list of a million empty strings (3 MB; the attack used 16 million): no data N, at once
        c.execute("UPDATE DataSets SET emptyValuesJson = ?1", [list(1_000_000)]).unwrap();
        assert!(Data::open(&db).is_err());
        c.execute("UPDATE DataSets SET emptyValuesJson = NULL", []).unwrap();
        c.execute("UPDATE Columns SET emptyValuesJson = ?1 WHERE id = 2", [list(1_000_000)]).unwrap();
        assert!(Data::open(&db).is_err());
        // within the size limit: repeats are dropped, and at most MAX_LIST texts are kept
        let many: Vec<String> = (0..5000).map(|i| format!("m{i}")).chain(std::iter::repeat_n("m1".to_string(), 3000)).collect();
        c.execute("UPDATE Columns SET emptyValuesJson = ?1 WHERE id = 2", [json!({ "custom": true, "strings": many }).to_string()]).unwrap();
        c.execute("UPDATE DataSets SET emptyValuesJson = ?1", [json!({ "strings": ["NaN", "NaN", "."] }).to_string()]).unwrap();
        drop(c);
        let data = Data::open(&db).unwrap();
        assert_eq!(data.own_empties["Column_2"].len(), MAX_LIST);
        assert_eq!(data.empty_values, ["", "NaN", "."]);
        assert_eq!(data.sample_size(&options(json!({ "types": ["scale"], "value": ["y"] }), None)), Some(SampleSize::N(4)));
    }

    #[test]
    fn data_for_a_figures_run_is_checked_first() {
        let dir = tempfile::tempdir().unwrap();
        let db = dir.path().join("ok.sqlite");
        sample_db(&db);
        assert_eq!(check_for_rerun(&db), Ok(()));
        let c = Connection::open(&db).unwrap();
        c.execute_batch("ALTER TABLE DataSets ADD COLUMN emptyValuesJson TEXT").unwrap();
        c.execute("UPDATE DataSets SET emptyValuesJson = ?1", [json!({ "strings": vec![""; 100_000] }).to_string()]).unwrap();
        assert!(check_for_rerun(&db).unwrap_err().contains("missing-value list"));
        c.execute_batch("UPDATE DataSets SET emptyValuesJson = NULL; DROP TABLE DataSet_1; CREATE VIEW DataSet_1 AS SELECT 1 AS rowNumber").unwrap();
        assert!(check_for_rerun(&db).unwrap_err().contains("DataSet_1"));
    }

    fn options(vars: Value, na: Option<&str>) -> Value {
        let mut o = json!({ ".meta": { "variables": { "shouldEncode": true }, "plotTitle": {} }, "variables": vars, "plotTitle": "x" });
        if let Some(na) = na {
            o["naAction"] = json!(na);
        }
        o
    }

    #[test]
    fn complete_variables_give_n_without_filtered_rows() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("d.sqlite");
        sample_db(&path);
        let data = Data::open(&path).unwrap();
        // y has no missing values; row 5 is filtered out
        assert_eq!(data.sample_size(&options(json!({ "types": ["scale"], "value": ["y"] }), Some("pairwise"))), Some(SampleSize::N(4)));
    }

    #[test]
    fn listwise_counts_complete_rows() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("d.sqlite");
        sample_db(&path);
        let data = Data::open(&path).unwrap();
        // x is missing in row 2, group in row 4
        let o = options(json!({ "types": ["scale", "nominal"], "value": ["x", "group"] }), Some("listwise"));
        assert_eq!(data.sample_size(&o), Some(SampleSize::N(2)));
    }

    #[test]
    fn repeated_counts_are_read_once() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("d.sqlite");
        sample_db(&path);
        let data = Data::open(&path).unwrap();
        let o = options(json!({ "types": ["scale", "nominal"], "value": ["x", "group"] }), Some("listwise"));
        assert_eq!(data.sample_size(&o), Some(SampleSize::N(2)));
        let asked = data.answers.borrow().len();
        assert!(asked > 0);
        // the same variables again (another analysis of them): the same N, from the answers already found
        assert_eq!(data.sample_size(&o), Some(SampleSize::N(2)));
        assert_eq!(data.answers.borrow().len(), asked);
    }

    #[test]
    fn pairwise_with_missing_values_varies() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("d.sqlite");
        sample_db(&path);
        let data = Data::open(&path).unwrap();
        // x and y: one pair, x is missing once -> one N
        let o = options(json!({ "types": ["scale", "scale"], "value": ["x", "y"] }), Some("pairwise"));
        assert_eq!(data.sample_size(&o), Some(SampleSize::N(3)));
        // x, y, w: pairs (x,y)=3, (x,w)=3, (y,w)=4 -> 3 to 4
        let o = options(json!({ "types": ["scale", "scale", "scale"], "value": ["x", "y", "w"] }), Some("pairwise"));
        assert_eq!(data.sample_size(&o), Some(SampleSize::Range { min: 3, max: 4 }));
        // per dependent with a grouping variable: x with group (2), y with group (3)
        let o = json!({ ".meta": { "dependent": { "shouldEncode": true }, "group": { "shouldEncode": true } },
            "dependent": { "types": ["scale", "scale"], "value": ["x", "y"] }, "group": { "types": ["nominal"], "value": "group" }, "naAction": "perDependent" });
        assert_eq!(data.sample_size(&o), Some(SampleSize::Range { min: 2, max: 3 }));
        // full-information maximum likelihood uses every row with any value
        let o = options(json!({ "types": ["scale", "scale"], "value": ["x", "z"] }), Some("fiml"));
        assert_eq!(data.sample_size(&o), Some(SampleSize::N(4)));
    }

    #[test]
    fn text_nan_and_empty_value_labels_are_missing() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("d.sqlite");
        sample_db(&path);
        let data = Data::open(&path).unwrap();
        // z is 'nan' in row 1; sex is the "." label in row 2; row 5 is filtered out
        let o = options(json!({ "types": ["scale", "nominal"], "value": ["z", "sex"] }), Some("listwise"));
        assert_eq!(data.sample_size(&o), Some(SampleSize::N(2)));
    }

    #[test]
    fn minus_one_is_missing_only_in_categorical_columns() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("d.sqlite");
        sample_db(&path);
        let data = Data::open(&path).unwrap();
        // w is a scale column where -1 is a value; g2 is nominal with -1 (no level) in row 2
        let o = options(json!({ "types": ["scale", "nominal"], "value": ["w", "g2"] }), Some("listwise"));
        assert_eq!(data.sample_size(&o), Some(SampleSize::N(3)));
    }

    #[test]
    fn old_files_count_groups_by_code_and_scales_by_value() {
        // JASP 0.95 and 0.96 store Column_<id>_INT (codes) and Column_<id>_DBL (values, "nan" when missing)
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("d.sqlite");
        let c = Connection::open(&path).unwrap();
        c.execute_batch(
            "CREATE TABLE DataSets (id INTEGER PRIMARY KEY, emptyValuesJson TEXT);
             CREATE TABLE Filters (id INTEGER PRIMARY KEY, dataSet INT);
             CREATE TABLE Columns (id INTEGER PRIMARY KEY, dataSet INT, name TEXT, columnType TEXT, emptyValuesJson TEXT);
             CREATE TABLE Labels (id INTEGER PRIMARY KEY, columnId INT, value INT, label TEXT, originalValueJson TEXT);
             INSERT INTO DataSets VALUES (1, '{\"custom\": true, \"strings\": [\".\", \"nan\"]}');
             INSERT INTO Filters VALUES (1, 1);
             INSERT INTO Columns VALUES (1, 1, 'x', 'scale', '{\"custom\": true, \"strings\": [\"-99\"]}'), (2, 1, 'sex', 'nominal', NULL), (3, 1, 'n', 'scale', NULL);
             INSERT INTO Labels VALUES (1, 1, 1, '', '-1'), (2, 1, 2, '', '2.5'), (3, 2, 0, 'F', '\"F\"'), (4, 2, 1, 'M', '\"M\"'), (5, 3, 1, '', '10'), (6, 3, 2, '', '20');
             CREATE TABLE DataSet_1 (rowNumber INTEGER PRIMARY KEY, Filter_1 INT NOT NULL DEFAULT 1, Column_1_DBL REAL NULL, Column_1_INT INT NULL, Column_2_DBL REAL NULL, Column_2_INT INT NULL, Column_3_DBL REAL NULL, Column_3_INT INT NULL);
             INSERT INTO DataSet_1 VALUES (1, 1, -1.0, 1, 'nan', 0, 10.0, 1), (2, 1, 2.5, 2, 'nan', -2147483648, 20.0, 2), (3, 1, 'nan', -2147483648, 'nan', 1, 10.0, 1), (4, 1, 2.5, 2, 'nan', 1, 20.0, 2), (5, 0, 2.5, 2, 'nan', 0, 10.0, 1), (6, 1, -99.0, 3, 'nan', 0, 0.0, 3);",
        )
        .unwrap();
        drop(c);
        let data = Data::open(&path).unwrap();
        // x: -1 is a value, 'nan' (row 3) and the column's own missing number -99 (row 6) are missing;
        // sex: row 2 is missing; row 5 is filtered out
        let o = options(json!({ "types": ["scale", "nominal"], "value": ["x", "sex"] }), Some("listwise"));
        assert_eq!(data.sample_size(&o), Some(SampleSize::N(2)));
        // counts add up their values, not their codes: 10 + 20 + 10 + 20 (row 5 is filtered out)
        assert_eq!(data.sum("Column_3_DBL", &[]).ok(), Some(60));
    }

    #[test]
    fn coded_columns_join_their_own_missing_list_with_the_files() {
        // a labelled column whose own list adds -99: the label with original value -99 is missing, and the
        // file's "." still counts
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("d.sqlite");
        let c = Connection::open(&path).unwrap();
        c.execute_batch(
            "CREATE TABLE DataSets (id INTEGER PRIMARY KEY, emptyValuesJson TEXT);
             CREATE TABLE Filters (id INTEGER PRIMARY KEY, dataSet INT);
             CREATE TABLE Columns (id INTEGER PRIMARY KEY, dataSet INT, name TEXT, columnType TEXT, emptyValuesJson TEXT);
             CREATE TABLE Labels (id INTEGER PRIMARY KEY, columnId INT, value INT, label TEXT, originalValueJson TEXT);
             INSERT INTO DataSets VALUES (1, '{\"custom\": true, \"strings\": [\".\"]}');
             INSERT INTO Filters VALUES (1, 1);
             INSERT INTO Columns VALUES (1, 1, 'score', 'ordinal', '{\"custom\": true, \"strings\": [\"-99\"]}'), (2, 1, 'other', 'ordinal', NULL);
             INSERT INTO Labels VALUES (1, 1, 0, '', '1'), (2, 1, 1, '', '-99.0'), (3, 1, 2, '.', '\".\"'), (4, 1, 3, 'abc', 'abc'),
                                       (5, 2, 0, '', '1'), (6, 2, 1, '', '-99');
             CREATE TABLE DataSet_1 (rowNumber INTEGER PRIMARY KEY, Filter_1 INT NOT NULL DEFAULT 1, Column_1 NUM NULL, Column_2 NUM NULL);
             INSERT INTO DataSet_1 VALUES (1, 1, 0, 0), (2, 1, 1, 1), (3, 1, 2, 1), (4, 1, 3, 0), (5, 1, 0, 1);",
        )
        .unwrap();
        drop(c);
        let data = Data::open(&path).unwrap();
        // score: rows 1, 4 and 5 (row 2 is -99, row 3 is ".")
        let o = options(json!({ "types": ["ordinal"], "value": ["score"] }), None);
        assert_eq!(data.sample_size(&o), Some(SampleSize::N(3)));
        // other has no list of its own, so -99 is a value there
        let o = options(json!({ "types": ["ordinal"], "value": ["other"] }), None);
        assert_eq!(data.sample_size(&o), Some(SampleSize::N(5)));
    }

    #[test]
    fn counts_add_up_and_weights_do_not() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("d.sqlite");
        sample_db(&path);
        let data = Data::open(&path).unwrap();
        // y as the counts, group as the factor: rows 1-3 pass (row 4 has no group, row 5 is filtered) -> 2 + 3 + 4
        let mut o = options(json!({ "types": ["nominal"], "value": ["group"] }), None);
        o["count"] = json!({ "types": ["scale"], "value": "y" });
        o[".meta"]["count"] = json!({ "shouldEncode": true });
        assert_eq!(data.sample_size(&o), Some(SampleSize::N(9)));
        // weights in a regression don't change N
        let mut o = options(json!({ "types": ["scale"], "value": ["y"] }), None);
        o["weights"] = json!({ "types": ["scale"], "value": "x" });
        assert_eq!(data.sample_size(&o), Some(SampleSize::N(4)));
        let mut o = options(json!({ "types": ["scale"], "value": ["y"] }), None);
        o["counts"] = json!({ "types": [], "value": "" });  // the option is there but empty
        assert_eq!(data.sample_size(&o), Some(SampleSize::N(4)));
        o["dataFormat"] = json!("wideFormat");
        assert_eq!(data.sample_size(&o), None);
    }

    #[test]
    fn coded_counts_add_up_their_real_values_and_pairs_get_their_own_n() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("d.sqlite");
        sample_db(&path);
        let c = Connection::open(&path).unwrap();
        // column 8: counts stored as codes 1..2 meaning 10 and 20; a -1 code is missing
        c.execute_batch(
            "INSERT INTO Columns VALUES (8, 1, 'freq', 'scale');
             INSERT INTO Labels VALUES (10, 8, 1, '', '10'), (11, 8, 2, '', '20');
             ALTER TABLE DataSet_1 ADD COLUMN Column_8 INT NULL;
             UPDATE DataSet_1 SET Column_8 = CASE rowNumber WHEN 1 THEN 1 WHEN 2 THEN 2 WHEN 3 THEN -1 ELSE 1 END;",
        )
        .unwrap();
        drop(c);
        let data = Data::open(&path).unwrap();
        // factor y (all present in rows 1-4), counts: 10 + 20 + (missing) + 10
        let mut o = options(json!({ "types": ["scale"], "value": ["y"] }), None);
        o["counts"] = json!({ "types": ["scale"], "value": "freq" });
        assert_eq!(data.sample_size(&o), Some(SampleSize::N(40)));
        // pairs: (x, y) = 3 rows, (y, w) = 4 rows
        let o = json!({ ".meta": { "pairs": { "shouldEncode": true } }, "naAction": "perDependent",
            "pairs": { "types": [["scale", "scale"], ["scale", "scale"]], "value": [["x", "y"], ["y", "w"]] } });
        assert_eq!(data.sample_size(&o), Some(SampleSize::Range { min: 3, max: 4 }));
    }

    #[test]
    fn meta_analyses_count_studies_and_jags_takes_its_own_n() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("d.sqlite");
        sample_db(&path);
        let data = Data::open(&path).unwrap();
        // effect size x (present in rows 1, 3, 4), study sizes in y (2, 4, 5): 3 studies, total 11
        let o = json!({ "effectSize": { "types": ["scale"], "value": "x" }, "sampleSize": { "types": ["scale"], "value": "y" } });
        assert_eq!(data.sample_size(&o), Some(SampleSize::Meta { studies: Some(3), effects: None, total: Some(11) }));
        // multilevel, clustered by sex (rows 1, 3, 4 are F, M, F): 3 effects in 2 studies
        let o = json!({ "effectSize": { "types": ["scale"], "value": "x" }, "randomEffectsSpecification": [],
            "clustering": { "types": ["nominal"], "value": "sex" } });
        assert_eq!(data.sample_size(&o), Some(SampleSize::Meta { studies: Some(2), effects: Some(3), total: None }));
        let o = json!({ "userData": [{ "name": "Parameter", "values": ["n"] }, { "name": "R Code", "values": ["94"] }] });
        assert_eq!(data.sample_size(&o), Some(SampleSize::N(94)));
    }

    #[test]
    fn syntax_models_find_their_variables_in_the_options() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("d.sqlite");
        sample_db(&path);
        let data = Data::open(&path).unwrap();
        let o = json!({ ".meta": { "models": {} }, "models": [{ "syntax": { "model": "f =~ y + w", "types": ["scale", "scale"], "value": ["y", "w"] } }] });
        assert_eq!(data.sample_size(&o), Some(SampleSize::N(4)));
    }

    #[test]
    fn unknown_variables_give_nothing() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("d.sqlite");
        sample_db(&path);
        let data = Data::open(&path).unwrap();
        assert_eq!(data.sample_size(&options(json!({ "types": [], "value": [] }), None)), None);
    }

    /// A JASP 0.98 dataset (Columns.hasLabels, the file's own missing-value list) from SQL for its rows
    fn db_098(sql: &str) -> (tempfile::TempDir, Data) {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("d.sqlite");
        let c = Connection::open(&path).unwrap();
        c.execute_batch(
            "CREATE TABLE DataSets (id INTEGER PRIMARY KEY, emptyValuesJson TEXT);
             CREATE TABLE Filters (id INTEGER PRIMARY KEY, dataSet INT);
             CREATE TABLE Columns (id INTEGER PRIMARY KEY, dataSet INT, name TEXT, columnType TEXT, emptyValuesJson TEXT, hasLabels INT DEFAULT 0);
             CREATE TABLE Labels (id INTEGER PRIMARY KEY, columnId INT, value INT, label TEXT, originalValueJson TEXT);
             INSERT INTO Filters VALUES (1, 1);",
        )
        .unwrap();
        c.execute_batch(sql).unwrap();
        drop(c);
        let data = Data::open(&path).unwrap();
        (dir, data)
    }

    #[test]
    fn only_the_files_own_missing_values_count() {
        // the user took NA and . off the list (NA is Namibia): JASP keeps them as levels
        let (_dir, data) = db_098(
            r#"INSERT INTO DataSets VALUES (1, '{"custom": true, "strings": ["NaN", "nan"]}');
             INSERT INTO Columns VALUES (1, 1, 'country', 'nominal', NULL, 1), (2, 1, 'score', 'scale', NULL, 0), (3, 1, 'x', 'scale', NULL, 0);
             INSERT INTO Labels VALUES (1, 1, 0, 'MT', '"MT"'), (2, 1, 1, 'NA', '"NA"'), (3, 1, 2, '.', '"."');
             CREATE TABLE DataSet_1 (rowNumber INTEGER PRIMARY KEY, Filter_1 INT, Column_1 INT, Column_2 NUM, Column_3 NUM);
             INSERT INTO DataSet_1 VALUES (1, 1, 0, 1.0, 1), (2, 1, 1, 2.0, 'nan'), (3, 1, 1, 3.0, 3), (4, 1, 2, 4.0, ''), (5, 1, 0, 5.0, 5);"#,
        );
        let o = json!({ ".meta": { "dependent": { "shouldEncode": true }, "fixedFactors": { "shouldEncode": true } },
            "dependent": { "types": ["scale"], "value": "score" }, "fixedFactors": { "types": ["nominal"], "value": ["country"] } });
        assert_eq!(data.sample_size(&o), Some(SampleSize::N(5)));
        // the text nan (how JASP stores NaN) and empty text are missing whatever the list says
        assert_eq!(data.sample_size(&options(json!({ "types": ["scale"], "value": ["x"] }), None)), Some(SampleSize::N(3)));
        // a file without a list gets JASP's default one
        let (_dir, data) = db_098(
            "INSERT INTO DataSets VALUES (1, NULL);
             INSERT INTO Columns VALUES (1, 1, 'country', 'nominal', NULL, 1);
             INSERT INTO Labels VALUES (1, 1, 0, 'MT', '\"MT\"'), (2, 1, 1, 'NA', '\"NA\"');
             CREATE TABLE DataSet_1 (rowNumber INTEGER PRIMARY KEY, Filter_1 INT, Column_1 INT);
             INSERT INTO DataSet_1 VALUES (1, 1, 0), (2, 1, 1), (3, 1, 0);",
        );
        assert_eq!(data.sample_size(&options(json!({ "types": ["nominal"], "value": ["country"] }), None)), Some(SampleSize::N(2)));
    }

    #[test]
    fn leftover_labels_of_a_value_column_mean_nothing() {
        // hasLabels 0: the column holds values; a leftover "." label with code 2 doesn't make the value 2 missing
        let (_dir, data) = db_098(
            r#"INSERT INTO DataSets VALUES (1, '{"custom": true, "strings": ["."]}');
             INSERT INTO Columns VALUES (1, 1, 'v', 'scale', NULL, 0);
             INSERT INTO Labels VALUES (1, 1, 2, '.', '"."');
             CREATE TABLE DataSet_1 (rowNumber INTEGER PRIMARY KEY, Filter_1 INT, Column_1 NUM);
             INSERT INTO DataSet_1 VALUES (1, 1, 1.0), (2, 1, 2.0), (3, 1, 3.0);"#,
        );
        assert_eq!(data.sample_size(&options(json!({ "types": ["scale"], "value": ["v"] }), None)), Some(SampleSize::N(3)));
    }

    #[test]
    fn text_in_a_variable_read_as_scale_is_missing() {
        // ages with "unknown": as labels (age) and as plain values (age2); "inf" is a number to JASP
        let (_dir, data) = db_098(
            r#"INSERT INTO DataSets VALUES (1, '{"custom": true, "strings": [".", "NA", "NaN", "nan"]}');
             INSERT INTO Columns VALUES (1, 1, 'age', 'scale', NULL, 1), (2, 1, 'score', 'scale', NULL, 0), (3, 1, 'age2', 'scale', NULL, 0), (4, 1, 'code', 'nominal', NULL, 1);
             INSERT INTO Labels VALUES (1, 1, 0, '25', '25'), (2, 1, 1, '31', '"31"'), (3, 1, 2, 'unknown', '"unknown"'),
                                       (4, 4, 0, 'a', '"a"'), (5, 4, 1, '2', '2');
             CREATE TABLE DataSet_1 (rowNumber INTEGER PRIMARY KEY, Filter_1 INT, Column_1 INT, Column_2 NUM, Column_3 NUM, Column_4 INT);
             INSERT INTO DataSet_1 VALUES (1, 1, 0, 1.0, 25, 0), (2, 1, 1, 2.0, 'inf', 1), (3, 1, 2, 3.0, 'unknown', 0), (4, 1, 2, 4.0, 'unknown', 1), (5, 1, 0, 5.0, 25, 1);"#,
        );
        for age in ["age", "age2"] {
            let o = json!({ ".meta": { "dependent": { "shouldEncode": true }, "covariates": { "shouldEncode": true } },
                "dependent": { "types": ["scale"], "value": "score" }, "covariates": { "types": ["scale"], "value": [age] } });
            assert_eq!(data.sample_size(&o), Some(SampleSize::N(3)), "{age}");
        }
        // a nominal column: its text labels are groups, unless the analysis asks for it as a scale
        assert_eq!(data.sample_size(&options(json!({ "types": ["nominal"], "value": ["code"] }), None)), Some(SampleSize::N(5)));
        assert_eq!(data.sample_size(&options(json!({ "types": ["scale"], "value": ["code"] }), None)), Some(SampleSize::N(3)));
        // with no type in the options the column's own type counts ("unknown" says nothing)
        let o = json!({ ".meta": { "variables": { "shouldEncode": true } }, "variables": ["age2"] });
        assert_eq!(data.sample_size(&o), Some(SampleSize::N(3)));
        let o = json!({ ".meta": { "variables": { "shouldEncode": true } }, "variables": { "types": ["unknown"], "value": ["code"] } });
        assert_eq!(data.sample_size(&o), Some(SampleSize::N(5)));
    }

    #[test]
    fn meta_analyses_drop_studies_missing_any_variable_they_use() {
        let (_dir, data) = db_098(
            r#"INSERT INTO DataSets VALUES (1, '{"custom": true, "strings": [".", "NA", "NaN", "nan"]}');
             INSERT INTO Columns VALUES (1, 1, 'es', 'scale', NULL, 0), (2, 1, 'se', 'scale', NULL, 0), (3, 1, 'year', 'scale', NULL, 0), (4, 1, 'n', 'scale', NULL, 0), (5, 1, 'study', 'nominal', NULL, 0);
             CREATE TABLE DataSet_1 (rowNumber INTEGER PRIMARY KEY, Filter_1 INT, Column_1 NUM, Column_2 NUM, Column_3 NUM, Column_4 NUM, Column_5 NUM);
             INSERT INTO DataSet_1 VALUES (1, 1, 0.1, 0.05, 2001, 50, NULL), (2, 1, 0.2, 0.04, NULL, 60, 2), (3, 1, 0.3, NULL, 2003, 70, 3), (4, 1, 0.4, 0.06, 2004, 80, 4);"#,
        );
        // classical, with year as moderator: studies 1 and 4 (the study labels drop nothing)
        let o = json!({ ".meta": { "effectSize": { "shouldEncode": true }, "studyLabels": { "shouldEncode": true } },
            "effectSize": { "types": ["scale"], "value": "es" }, "effectSizeStandardError": { "types": ["scale"], "value": "se" },
            "predictors": { "types": ["scale"], "value": ["year"] }, "sampleSize": { "types": ["scale"], "value": "n" },
            "studyLabels": { "types": ["nominal"], "value": "study" } });
        assert_eq!(data.sample_size(&o), Some(SampleSize::Meta { studies: Some(2), effects: None, total: Some(130) }));
        // PET-PEESE (effectSizeSe): studies 1, 2 and 4
        let o = json!({ "effectSize": { "types": ["scale"], "value": "es" }, "effectSizeSe": { "types": ["scale"], "value": "se" },
            "sampleSize": { "types": ["scale"], "value": "n" } });
        assert_eq!(data.sample_size(&o), Some(SampleSize::Meta { studies: Some(3), effects: None, total: Some(190) }));
        // prediction model performance drops no studies for a missing standard error
        let o = json!({ "effectSize": { "types": ["scale"], "value": "es" }, "effectSizeSe": { "types": ["scale"], "value": "se" },
            "effectSizeCi": { "types": [["scale", "scale"]], "value": [["year", "n"]] } });
        assert_eq!(data.sample_size(&o), Some(SampleSize::Meta { studies: Some(4), effects: None, total: None }));
        // the standalone forest plot leaves out only studies without an effect size
        let o = json!({ "effectSize": { "types": ["scale"], "value": "es" }, "effectSizeStandardError": { "types": ["scale"], "value": "se" },
            "subgroup": { "types": ["nominal"], "value": "year" }, "visualizationType": "forest" });
        assert_eq!(data.sample_size(&o), Some(SampleSize::Meta { studies: Some(4), effects: None, total: None }));
    }

    #[test]
    fn mixed_models_count_participants_and_observations() {
        // 3 participants, 2 rows each; participant 3's second row has no score; row 6 is filtered out
        let (_dir, data) = db_098(
            r#"INSERT INTO DataSets VALUES (1, '{"custom": true, "strings": [".", "NA", "NaN", "nan"]}');
             INSERT INTO Columns VALUES (1, 1, 'subject', 'nominal', NULL, 1), (2, 1, 'score', 'scale', NULL, 0), (3, 1, 'time', 'nominal', NULL, 1), (4, 1, 'item', 'nominal', NULL, 1);
             INSERT INTO Labels VALUES (1, 1, 0, 's1', '"s1"'), (2, 1, 1, 's2', '"s2"'), (3, 1, 2, 's3', '"s3"'), (4, 3, 0, 'am', '"am"'), (5, 3, 1, 'pm', '"pm"'), (6, 4, 0, 'i1', '"i1"');
             CREATE TABLE DataSet_1 (rowNumber INTEGER PRIMARY KEY, Filter_1 INT, Column_1 INT, Column_2 NUM, Column_3 INT, Column_4 INT);
             INSERT INTO DataSet_1 VALUES (1, 1, 0, 1.0, 0, 0), (2, 1, 0, 2.0, 1, 0), (3, 1, 1, 3.0, 0, 0), (4, 1, 1, 4.0, 1, 0), (5, 1, 2, 5.0, 0, 0), (6, 0, 2, 6.0, 1, 0), (7, 1, 2, NULL, 1, 0);"#,
        );
        let mut o = json!({ ".meta": { "dependent": { "shouldEncode": true }, "fixedVariables": { "shouldEncode": true }, "randomVariables": { "shouldEncode": true } },
            "dependent": { "types": ["scale"], "value": "score" }, "fixedVariables": { "types": ["nominal"], "value": ["time"] },
            "randomVariables": { "types": ["nominal"], "value": ["subject"] } });
        assert_eq!(data.sample_size(&o), Some(SampleSize::Grouped { n: 3, observations: 5, group: "subject".into() }));
        assert_eq!(serde_json::to_value(data.sample_size(&o)).unwrap(), json!({ "n": 3, "observations": 5, "group": "subject" }));
        // two codes with the same label are one participant
        let (_dir2, merged) = db_098(
            r#"INSERT INTO DataSets VALUES (1, '{"custom": true, "strings": ["."]}');
             INSERT INTO Columns VALUES (1, 1, 'subject', 'nominal', NULL, 1), (2, 1, 'score', 'scale', NULL, 0), (3, 1, 'num', 'nominal', NULL, 1);
             INSERT INTO Labels VALUES (1, 1, 0, 's1', '"s1"'), (2, 1, 1, 's1', '"S1"'), (3, 1, 2, 's2', '"s2"'), (4, 3, 0, '', '1'), (5, 3, 1, '', '1.0'), (6, 3, 2, '', '2');
             CREATE TABLE DataSet_1 (rowNumber INTEGER PRIMARY KEY, Filter_1 INT, Column_1 INT, Column_2 NUM, Column_3 INT);
             INSERT INTO DataSet_1 VALUES (1, 1, 0, 1.0, 0), (2, 1, 1, 2.0, 1), (3, 1, 2, 3.0, 2), (4, 1, 2, 4.0, 2);"#,
        );
        assert_eq!(merged.sample_size(&o), Some(SampleSize::Grouped { n: 2, observations: 4, group: "subject".into() }));
        let mut by_number = o.clone();
        by_number["randomVariables"] = json!({ "types": ["nominal"], "value": ["num"] });
        assert_eq!(merged.sample_size(&by_number), Some(SampleSize::Grouped { n: 2, observations: 4, group: "num".into() }), "1 and 1.0 are one level");
        // crossed grouping factors (participants and items): which holds the participants isn't known
        o["randomVariables"] = json!({ "types": ["nominal", "nominal"], "value": ["subject", "item"] });
        assert_eq!(data.sample_size(&o), None);
    }

    #[test]
    fn split_analyses_count_each_group() {
        // groups by label (two codes labelled "a" are one group, an empty label shows its value); row 5 has no
        // score, row 6 no group, row 7 is filtered out
        let (_dir, data) = db_098(
            r#"INSERT INTO DataSets VALUES (1, '{"custom": true, "strings": ["."]}');
             INSERT INTO Columns VALUES (1, 1, 'group', 'nominal', NULL, 1), (2, 1, 'score', 'scale', NULL, 0), (3, 1, 'num', 'nominal', NULL, 1);
             INSERT INTO Labels VALUES (1, 1, 0, 'a', '"a"'), (2, 1, 1, 'a', '"A"'), (3, 1, 2, 'b c', '"b c"'), (4, 3, 0, '', '1.0'), (5, 3, 1, '', '2');
             CREATE TABLE DataSet_1 (rowNumber INTEGER PRIMARY KEY, Filter_1 INT, Column_1 INT, Column_2 NUM, Column_3 INT);
             INSERT INTO DataSet_1 VALUES (1, 1, 0, 1.0, 0), (2, 1, 1, 2.0, 0), (3, 1, 2, 3.0, 1), (4, 1, 2, 4.0, 1), (5, 1, 2, NULL, 1), (6, 1, -2147483648, 6.0, 1), (7, 0, 0, 7.0, 0);"#,
        );
        let mut o = json!({ ".meta": { "variables": { "shouldEncode": true }, "splitBy": { "shouldEncode": true } },
            "variables": { "types": ["scale"], "value": ["score"] }, "splitBy": { "types": ["nominal"], "value": "group" } });
        assert_eq!(data.sample_size(&o), Some(SampleSize::N(4)));
        assert_eq!(data.split_sizes(&o), Some(BTreeMap::from([("a".to_string(), 2), ("b c".to_string(), 2)])));
        o["splitBy"] = json!({ "types": ["nominal"], "value": "num" });
        data.sample_size(&o);
        assert_eq!(data.split_sizes(&o), Some(BTreeMap::from([("1".to_string(), 2), ("2".to_string(), 3)])), "a label's value as R writes it");
        o["splitBy"] = json!({ "types": [], "value": "" });
        assert_eq!(data.split_sizes(&o), None, "no split");
    }

    #[test]
    fn separate_plots_count_each_level() {
        // ANOVA's descriptives plots drawn one per gender: each level's rows with a score (row 3 has none, row 5 is
        // filtered out)
        let (_dir, data) = db_098(
            r#"INSERT INTO DataSets VALUES (1, '{"custom": true, "strings": ["."]}');
             INSERT INTO Columns VALUES (1, 1, 'Gender', 'nominal', NULL, 1), (2, 1, 'score', 'scale', NULL, 0), (3, 1, 'dose', 'nominal', NULL, 1);
             INSERT INTO Labels VALUES (1, 1, 0, 'Female', '"f"'), (2, 1, 1, 'Male', '"m"'), (3, 3, 0, 'low', '"low"'), (4, 3, 1, 'high', '"high"');
             CREATE TABLE DataSet_1 (rowNumber INTEGER PRIMARY KEY, Filter_1 INT, Column_1 INT, Column_2 NUM, Column_3 INT);
             INSERT INTO DataSet_1 VALUES (1, 1, 0, 1.0, 0), (2, 1, 0, 2.0, 1), (3, 1, 0, NULL, 1), (4, 1, 1, 4.0, 0), (5, 0, 1, 5.0, 1);"#,
        );
        let mut o = json!({ ".meta": { "dependent": { "shouldEncode": true }, "fixedFactors": { "shouldEncode": true }, "descriptivePlotSeparatePlot": { "shouldEncode": true } },
            "dependent": { "types": ["scale"], "value": "score" }, "fixedFactors": { "types": ["nominal", "nominal"], "value": ["Gender", "dose"] },
            "descriptivePlotSeparatePlot": { "types": ["nominal"], "value": "Gender" } });
        assert_eq!(data.sample_size(&o), Some(SampleSize::N(3)));
        let groups = data.separate_plot_sizes(&o).expect("sizes");
        assert_eq!(groups.variable, "Gender");
        assert_eq!(groups.sizes, BTreeMap::from([("Female".to_string(), 2), ("Male".to_string(), 1)]));
        o["descriptivePlotSeparatePlot"] = json!({ "types": [], "value": "" });
        assert_eq!(data.separate_plot_sizes(&o), None, "one plot");
    }

    #[test]
    fn one_sample_t_tests_give_the_range_per_variable() {
        let (_dir, data) = db_098(
            r#"INSERT INTO DataSets VALUES (1, '{"custom": true, "strings": [".", "NA", "NaN", "nan"]}');
             INSERT INTO Columns VALUES (1, 1, 'x', 'scale', NULL, 0), (2, 1, 'y', 'scale', NULL, 0);
             CREATE TABLE DataSet_1 (rowNumber INTEGER PRIMARY KEY, Filter_1 INT, Column_1 NUM, Column_2 NUM);
             INSERT INTO DataSet_1 VALUES (1, 1, 1.0, 1.0), (2, 1, NULL, 2.0), (3, 1, 3.0, 3.0), (4, 1, 4.0, 4.0);"#,
        );
        let o = json!({ ".meta": { "dependent": { "shouldEncode": true } }, "naAction": "perVariable",
            "dependent": { "types": ["scale", "scale"], "value": ["x", "y"] } });
        assert_eq!(data.sample_size(&o), Some(SampleSize::Range { min: 3, max: 4 }));
    }

    #[test]
    fn a_covariance_matrix_takes_n_from_the_sample_size_option() {
        let (_dir, data) = db_098(
            r#"INSERT INTO DataSets VALUES (1, '{"custom": true, "strings": [".", "NA", "NaN", "nan"]}');
             INSERT INTO Columns VALUES (1, 1, 'x1', 'scale', NULL, 0), (2, 1, 'x2', 'scale', NULL, 0), (3, 1, 'x3', 'scale', NULL, 0);
             CREATE TABLE DataSet_1 (rowNumber INTEGER PRIMARY KEY, Filter_1 INT, Column_1 NUM, Column_2 NUM, Column_3 NUM);
             INSERT INTO DataSet_1 VALUES (1, 1, 1.0, 0.5, 0.4), (2, 1, 0.5, 1.0, 0.3), (3, 1, 0.4, 0.3, 1.0);"#,
        );
        let mut o = json!({ ".meta": { "factors": { "shouldEncode": true } }, "dataType": "varianceCovariance", "sampleSize": 300,
            "factors": [{ "indicators": { "types": ["scale", "scale", "scale"], "value": ["x1", "x2", "x3"] }, "name": "Factor1" }] });
        assert_eq!(data.sample_size(&o), Some(SampleSize::N(300)));
        o["dataType"] = json!("raw");
        assert_eq!(data.sample_size(&o), Some(SampleSize::N(3)));
    }

    #[test]
    fn requested_types_follow_the_values() {
        let o = json!({ "randomEffects": [{ "randomComponents": { "optionKey": "value", "types": ["unknown", "nominal", ["nominal", "scale"]],
            "value": [{ "value": ["Intercept"] }, { "value": ["a"] }, { "value": ["b", "c"] }] }, "value": { "types": ["nominal"], "value": ["s"] } }],
            "pairs": { "types": [["scale", "ordinal"]], "value": [["p", "q"]] } });
        let mut out = BTreeMap::new();
        requested_types(&o, &mut out);
        let of = |n: &str| out.get(n).map(|s| s.iter().cloned().collect::<Vec<_>>()).unwrap_or_default();
        assert_eq!(of("a"), ["nominal"]);
        assert_eq!(of("b"), ["nominal"]);
        assert_eq!(of("c"), ["scale"]);
        assert_eq!(of("s"), ["nominal"]);
        assert_eq!(of("p"), ["scale"]);
        assert_eq!(of("q"), ["ordinal"]);
    }

    #[test]
    fn variables_are_found_in_nested_options_but_not_types_or_unmarked_options() {
        let o = json!({
            ".meta": { "contrasts": { "shouldEncode": true }, "modelTerms": { "shouldEncode": true }, "title": {} },
            "contrasts": { "optionKey": "variable", "types": ["nominal"], "value": [{ "contrast": "none", "variable": ["FaceType"] }] },
            "modelTerms": [{ "components": { "types": ["scale"], "value": [["adverts"]] }, "name": "model1" }],
            "title": "sales"
        });
        let mut names = BTreeSet::new();
        variables(&o, &mut names);
        assert!(names.contains("FaceType") && names.contains("adverts"));
        assert!(!names.contains("nominal") && !names.contains("none") && !names.contains("sales"));
    }
}

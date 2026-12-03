//! Static-link self test of the bundled SQLite (WP-OPS-50): in-memory database plus an online
//! backup into a second in-memory database.

use crate::error::DbError;
use rusqlite::{Connection, backup::Backup};

/// Result of [`sqlite_selftest`].
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SqliteSelftest {
    /// `sqlite3_libversion()` of the bundled library.
    pub sqlite_version: String,
    /// Rows copied through the backup API.
    pub rows_backed_up: i64,
}

/// Creates a table in memory, copies it through the SQLite backup API and verifies the copy.
pub fn sqlite_selftest() -> Result<SqliteSelftest, DbError> {
    let src = Connection::open_in_memory()?;
    src.execute_batch(
        "CREATE TABLE t (id INTEGER PRIMARY KEY, v TEXT NOT NULL);
         INSERT INTO t (v) VALUES ('alpha'), ('beta'), ('gamma');",
    )?;
    let mut dst = Connection::open_in_memory()?;
    {
        let backup = Backup::new(&src, &mut dst)?;
        backup.run_to_completion(5, std::time::Duration::from_millis(0), None)?;
    }
    let rows: i64 = dst.query_row("SELECT COUNT(*) FROM t", [], |r| r.get(0))?;
    let version: String = dst.query_row("SELECT sqlite_version()", [], |r| r.get(0))?;
    Ok(SqliteSelftest {
        sqlite_version: version,
        rows_backed_up: rows,
    })
}

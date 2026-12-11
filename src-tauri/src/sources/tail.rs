//! Cheap, incremental reading of append-only JSONL logs.
//!
//! The first read of a file only looks at its last [`TAIL_BYTES`]; later reads
//! pick up just the bytes appended since. Transcripts can be tens of megabytes,
//! and over `\\wsl.localhost` every byte is a round trip, so whole-file reads are
//! never done.

use std::fs::File;
use std::io::{self, Read, Seek, SeekFrom};
use std::path::Path;
use std::time::SystemTime;

/// How much of a file's end the first read looks at.
pub const TAIL_BYTES: u64 = 64 * 1024;
/// If a first read finds no useful line (a few huge lines filled the tail),
/// look this far back once.
pub const WIDE_TAIL_BYTES: u64 = 512 * 1024;
/// If more than this was appended between polls, skip to the tail instead.
const MAX_CATCH_UP: u64 = 1024 * 1024;

/// Where reading a file got to.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Tail {
    /// Byte offset just past the last complete line read.
    offset: u64,
    /// Whether any read has happened yet.
    started: bool,
    /// The file's modification time at the last read.
    pub modified: Option<SystemTime>,
}

impl Tail {
    /// Reads complete lines appended since the last call. The first call (or a
    /// call after the file shrank) reads the last `first_bytes` instead.
    pub fn read_new(&mut self, path: &Path, first_bytes: u64) -> io::Result<Vec<String>> {
        let mut file = File::open(path)?;
        let meta = file.metadata()?;
        let len = meta.len();
        self.modified = meta.modified().ok();

        let fresh = !self.started || len < self.offset;
        let start = if fresh || len - self.offset > MAX_CATCH_UP {
            len.saturating_sub(first_bytes)
        } else {
            self.offset
        };
        // Starting mid-file means the first line is probably cut: drop it.
        let skip_first = start > 0 && start != self.offset;
        self.started = true;
        if start >= len {
            self.offset = len;
            return Ok(Vec::new());
        }

        file.seek(SeekFrom::Start(start))?;
        let mut buf = Vec::with_capacity((len - start) as usize);
        file.take(len - start).read_to_end(&mut buf)?;

        // Only complete lines; a half-written last line is read next time.
        let Some(end) = buf.iter().rposition(|&b| b == b'\n') else {
            self.offset = start;
            return Ok(Vec::new());
        };
        self.offset = start + end as u64 + 1;
        let mut lines: Vec<String> = buf[..end]
            .split(|&b| b == b'\n')
            .map(|line| String::from_utf8_lossy(line).trim().to_owned())
            .collect();
        if skip_first && !lines.is_empty() {
            lines.remove(0);
        }
        lines.retain(|l| !l.is_empty());
        Ok(lines)
    }

    /// Forgets the position so the next read starts from the tail again.
    pub fn reset(&mut self) {
        *self = Self::default();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    fn temp_file(name: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("office-tail-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join(name);
        let _ = std::fs::remove_file(&path);
        path
    }

    fn append(path: &Path, text: &str) {
        let mut f = std::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(path)
            .unwrap();
        f.write_all(text.as_bytes()).unwrap();
    }

    #[test]
    fn reads_only_new_complete_lines() {
        let path = temp_file("new-lines.jsonl");
        append(&path, "a\nb\nhalf");
        let mut tail = Tail::default();
        assert_eq!(tail.read_new(&path, TAIL_BYTES).unwrap(), vec!["a", "b"]);
        assert!(tail.read_new(&path, TAIL_BYTES).unwrap().is_empty());
        append(&path, "-done\nc\n");
        assert_eq!(
            tail.read_new(&path, TAIL_BYTES).unwrap(),
            vec!["half-done", "c"]
        );
    }

    #[test]
    fn first_read_skips_the_cut_line() {
        let path = temp_file("cut.jsonl");
        append(&path, "0123456789\nshort\nlast\n");
        let mut tail = Tail::default();
        // The last 9 bytes start inside "short".
        assert_eq!(tail.read_new(&path, 9).unwrap(), vec!["last"]);
    }

    #[test]
    fn a_shrunk_file_is_read_again() {
        let path = temp_file("shrunk.jsonl");
        append(&path, "one\ntwo\nthree\n");
        let mut tail = Tail::default();
        tail.read_new(&path, TAIL_BYTES).unwrap();
        std::fs::write(&path, "new\n").unwrap();
        assert_eq!(tail.read_new(&path, TAIL_BYTES).unwrap(), vec!["new"]);
    }
}

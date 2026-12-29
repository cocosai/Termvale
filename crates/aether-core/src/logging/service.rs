use crate::error::CoreResult;
use crate::models::{LogCategory, LogEntry, LogLevel};
use crate::storage::atomic::write_bytes_atomic;
use chrono::Utc;
use parking_lot::RwLock;
use std::collections::VecDeque;
use std::fs::{self, File, OpenOptions};
use std::io::{BufRead, BufReader, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::sync::{Arc, mpsc};
use std::time::Duration;
use uuid::Uuid;

const MAX_IN_MEMORY_LOGS: usize = 2000;
const MAX_LOG_FILE_BYTES: u64 = 4 * 1024 * 1024;
const STARTUP_TAIL_BYTES: u64 = 1024 * 1024;

pub type LogListener = Arc<dyn Fn(LogEntry) + Send + Sync>;

enum DiskLogCmd {
    Append(String),
    Clear,
    Flush(mpsc::SyncSender<()>),
}

/// Structured, thread-safe audit and telemetry logger with bounded memory footprint,
/// non-blocking background JSONL writer, automatic 4MB file rotation, and live listener support.
pub struct LogService {
    entries: RwLock<VecDeque<LogEntry>>,
    disk_tx: mpsc::SyncSender<DiskLogCmd>,
    listener: RwLock<Option<LogListener>>,
}

impl LogService {
    pub fn open(data_dir: &Path) -> CoreResult<Self> {
        let log_dir = data_dir.join("logs");
        fs::create_dir_all(&log_dir)?;
        let log_file = log_dir.join("aetherterm.jsonl");

        let mut entries = VecDeque::with_capacity(MAX_IN_MEMORY_LOGS);
        if let Ok(mut file) = File::open(&log_file) {
            if let Ok(meta) = file.metadata()
                && meta.len() > STARTUP_TAIL_BYTES
            {
                let _ = file.seek(SeekFrom::End(-(STARTUP_TAIL_BYTES as i64)));
            }
            let mut reader = BufReader::new(file);
            // If we sought mid-file, discard the partial first line.
            if reader.stream_position().unwrap_or(0) > 0 {
                let mut skip = String::new();
                let _ = reader.read_line(&mut skip);
            }
            for line in reader.lines().map_while(Result::ok) {
                if let Ok(entry) = serde_json::from_str::<LogEntry>(&line) {
                    if entries.len() >= MAX_IN_MEMORY_LOGS {
                        entries.pop_front();
                    }
                    entries.push_back(entry);
                }
            }
        }

        let (disk_tx, disk_rx) = mpsc::sync_channel::<DiskLogCmd>(1024);
        let writer_path = log_file.clone();
        std::thread::Builder::new()
            .name("aether-log-writer".to_string())
            .spawn(move || run_disk_writer(writer_path, disk_rx))?;

        Ok(Self {
            entries: RwLock::new(entries),
            disk_tx,
            listener: RwLock::new(None),
        })
    }

    /// Registers a real-time log event callback (e.g., to push live entries to the UI).
    pub fn set_listener(&self, cb: LogListener) {
        *self.listener.write() = Some(cb);
    }

    /// Flushes all queued disk log writes within `timeout` (used on graceful app exit).
    pub fn flush(&self, timeout: Duration) {
        let (ack_tx, ack_rx) = mpsc::sync_channel::<()>(1);
        if self.disk_tx.try_send(DiskLogCmd::Flush(ack_tx)).is_ok() {
            let _ = ack_rx.recv_timeout(timeout);
        }
    }

    pub fn record(
        &self,
        level: LogLevel,
        category: LogCategory,
        session_id: Option<String>,
        message: impl Into<String>,
        details: Option<String>,
    ) -> LogEntry {
        let entry = LogEntry {
            id: Uuid::new_v4().to_string(),
            timestamp: Utc::now().to_rfc3339(),
            level,
            category,
            session_id,
            message: message.into(),
            details,
        };

        {
            let mut guard = self.entries.write();
            if guard.len() >= MAX_IN_MEMORY_LOGS {
                guard.pop_front();
            }
            guard.push_back(entry.clone());
        }

        if let Ok(line) = serde_json::to_string(&entry) {
            let _ = self.disk_tx.try_send(DiskLogCmd::Append(line));
        }

        if let Some(cb) = self.listener.read().as_ref().cloned() {
            cb(entry.clone());
        }

        entry
    }

    pub fn info(
        &self,
        category: LogCategory,
        session_id: Option<String>,
        message: impl Into<String>,
    ) {
        self.record(LogLevel::Info, category, session_id, message, None);
    }

    pub fn warn(
        &self,
        category: LogCategory,
        session_id: Option<String>,
        message: impl Into<String>,
    ) {
        self.record(LogLevel::Warn, category, session_id, message, None);
    }

    pub fn error(
        &self,
        category: LogCategory,
        session_id: Option<String>,
        message: impl Into<String>,
        details: Option<String>,
    ) {
        self.record(LogLevel::Error, category, session_id, message, details);
    }

    pub fn query(
        &self,
        level: Option<LogLevel>,
        category: Option<LogCategory>,
        search: Option<&str>,
    ) -> Vec<LogEntry> {
        let needle = search.map(|s| s.to_lowercase());
        let guard = self.entries.read();
        guard
            .iter()
            .filter(|e| level.is_none_or(|l| e.level == l))
            .filter(|e| category.is_none_or(|c| e.category == c))
            .filter(|e| {
                needle.as_ref().is_none_or(|q| {
                    e.message.to_lowercase().contains(q)
                        || e.details
                            .as_ref()
                            .is_some_and(|d| d.to_lowercase().contains(q))
                })
            })
            .cloned()
            .collect()
    }

    pub fn clear(&self) -> CoreResult<()> {
        self.entries.write().clear();
        let _ = self.disk_tx.send(DiskLogCmd::Clear);
        Ok(())
    }

    pub fn export(&self, target_path: &Path, format: &str) -> CoreResult<usize> {
        let snapshot: Vec<LogEntry> = self.entries.read().iter().cloned().collect();
        let count = snapshot.len();
        if format.eq_ignore_ascii_case("json") {
            let content = serde_json::to_string_pretty(&snapshot)?;
            write_bytes_atomic(target_path, content.as_bytes(), false)?;
        } else {
            let mut out = String::with_capacity(count * 96);
            for e in &snapshot {
                out.push_str(&format!(
                    "[{}] [{}] [{}] {}{}\n",
                    e.timestamp,
                    e.level.as_str(),
                    e.category.as_str(),
                    e.message,
                    e.details
                        .as_deref()
                        .map(|d| format!(" — {d}"))
                        .unwrap_or_default()
                ));
            }
            write_bytes_atomic(target_path, out.as_bytes(), false)?;
        }
        Ok(count)
    }
}

fn run_disk_writer(log_file: PathBuf, rx: mpsc::Receiver<DiskLogCmd>) {
    let rotate_file = log_file.with_file_name("aetherterm.1.jsonl");
    let mut approx_size: u64 = fs::metadata(&log_file).map(|m| m.len()).unwrap_or(0);

    while let Ok(cmd) = rx.recv() {
        match cmd {
            DiskLogCmd::Append(line) => {
                if approx_size >= MAX_LOG_FILE_BYTES {
                    let _ = fs::remove_file(&rotate_file);
                    if fs::rename(&log_file, &rotate_file).is_ok() {
                        approx_size = 0;
                    } else if OpenOptions::new()
                        .write(true)
                        .truncate(true)
                        .open(&log_file)
                        .is_ok()
                    {
                        // Fallback: truncate in-place if external viewer/AV prevents rename on Windows.
                        approx_size = 0;
                    }
                }
                if let Ok(mut f) = OpenOptions::new().create(true).append(true).open(&log_file)
                    && writeln!(f, "{line}").is_ok()
                {
                    approx_size += line.len() as u64 + 1;
                }
            }
            DiskLogCmd::Clear => {
                let _ = fs::write(&log_file, "");
                let _ = fs::remove_file(&rotate_file);
                approx_size = 0;
            }
            DiskLogCmd::Flush(ack) => {
                let _ = ack.send(());
            }
        }
    }
}

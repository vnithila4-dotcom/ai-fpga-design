"""Tiny SQLite layer. One connection guarded by a lock is plenty for a single-user local studio."""
from __future__ import annotations

import sqlite3
import threading
from contextlib import contextmanager

from .config import settings

SCHEMA = """
CREATE TABLE IF NOT EXISTS projects(
  id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
  language TEXT NOT NULL DEFAULT 'SystemVerilog', board TEXT NOT NULL DEFAULT 'Generic',
  template TEXT, config TEXT NOT NULL DEFAULT '{}',
  created_at REAL NOT NULL, updated_at REAL NOT NULL);
CREATE TABLE IF NOT EXISTS files(
  project_id TEXT NOT NULL, path TEXT NOT NULL, content TEXT NOT NULL DEFAULT '',
  is_dir INTEGER NOT NULL DEFAULT 0, updated_at REAL NOT NULL,
  PRIMARY KEY(project_id, path));
CREATE TABLE IF NOT EXISTS versions(
  id TEXT PRIMARY KEY, project_id TEXT NOT NULL, state_hash TEXT NOT NULL,
  source TEXT NOT NULL, label TEXT NOT NULL DEFAULT '', snapshot TEXT NOT NULL,
  changed TEXT NOT NULL DEFAULT '[]', created_at REAL NOT NULL);
CREATE INDEX IF NOT EXISTS idx_versions_project ON versions(project_id, created_at);
CREATE TABLE IF NOT EXISTS runs(
  id TEXT PRIMARY KEY, project_id TEXT NOT NULL, kind TEXT NOT NULL,
  state_hash TEXT NOT NULL, status TEXT NOT NULL, summary TEXT NOT NULL DEFAULT '{}',
  log TEXT NOT NULL DEFAULT '', params TEXT NOT NULL DEFAULT '{}',
  created_at REAL NOT NULL, finished_at REAL);
CREATE INDEX IF NOT EXISTS idx_runs_project ON runs(project_id, created_at);
CREATE TABLE IF NOT EXISTS proposals(
  id TEXT PRIMARY KEY, project_id TEXT NOT NULL, status TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '', changes TEXT NOT NULL, verification TEXT NOT NULL DEFAULT '{}',
  base_hash TEXT NOT NULL, created_at REAL NOT NULL, resolved_at REAL);
CREATE TABLE IF NOT EXISTS messages(
  id INTEGER PRIMARY KEY AUTOINCREMENT, project_id TEXT NOT NULL, role TEXT NOT NULL,
  content TEXT NOT NULL, created_at REAL NOT NULL);
CREATE INDEX IF NOT EXISTS idx_messages_project ON messages(project_id, id);
"""

_lock = threading.RLock()
_conn: sqlite3.Connection | None = None


def conn() -> sqlite3.Connection:
    global _conn
    if _conn is None:
        _conn = sqlite3.connect(settings.db_path, check_same_thread=False, isolation_level=None)
        _conn.row_factory = sqlite3.Row
        _conn.execute("PRAGMA journal_mode=WAL")
        _conn.execute("PRAGMA foreign_keys=ON")
        _conn.executescript(SCHEMA)
    return _conn


@contextmanager
def tx():
    with _lock:
        c = conn()
        c.execute("BEGIN")
        try:
            yield c
            c.execute("COMMIT")
        except BaseException:
            c.execute("ROLLBACK")
            raise


def q(sql: str, args: tuple = ()) -> list[sqlite3.Row]:
    with _lock:
        return conn().execute(sql, args).fetchall()


def q1(sql: str, args: tuple = ()) -> sqlite3.Row | None:
    rows = q(sql, args)
    return rows[0] if rows else None


def x(sql: str, args: tuple = ()) -> None:
    with _lock:
        conn().execute(sql, args)

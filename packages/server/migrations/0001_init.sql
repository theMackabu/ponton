CREATE TABLE repos (
  name TEXT PRIMARY KEY,
  url TEXT NOT NULL,
  webhookSecret TEXT,
  createdAt TEXT NOT NULL
);

CREATE TABLE secrets (
  repo TEXT NOT NULL,
  key TEXT NOT NULL,
  value TEXT NOT NULL,
  PRIMARY KEY (repo, key)
);

CREATE TABLE runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  repo TEXT NOT NULL,
  branch TEXT NOT NULL,
  sha TEXT NOT NULL,
  message TEXT,
  status TEXT NOT NULL,
  trigger TEXT NOT NULL,
  createdAt TEXT NOT NULL,
  startedAt TEXT,
  finishedAt TEXT
);
CREATE INDEX runs_branch ON runs (repo, branch, id);
CREATE INDEX runs_finished ON runs (finishedAt);

CREATE TABLE jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  runId INTEGER NOT NULL,
  name TEXT NOT NULL,
  label TEXT NOT NULL,
  file TEXT NOT NULL,
  status TEXT NOT NULL,
  exitCode INTEGER,
  error TEXT,
  config TEXT NOT NULL,
  token TEXT NOT NULL,
  startedAt TEXT,
  finishedAt TEXT
);
CREATE INDEX jobs_run ON jobs (runId);
CREATE INDEX jobs_token ON jobs (token);

CREATE TABLE logs (
  jobId INTEGER NOT NULL,
  seq INTEGER NOT NULL,
  ts TEXT NOT NULL,
  stream TEXT NOT NULL,
  text TEXT NOT NULL,
  PRIMARY KEY (jobId, seq)
);

CREATE TABLE steps (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  jobId INTEGER NOT NULL,
  label TEXT,
  command TEXT NOT NULL,
  exitCode INTEGER NOT NULL,
  durationMs INTEGER NOT NULL,
  startedAt TEXT NOT NULL
);
CREATE INDEX steps_job ON steps (jobId);

CREATE TABLE annotations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  runId INTEGER NOT NULL,
  jobId INTEGER NOT NULL,
  kind TEXT NOT NULL,
  level TEXT NOT NULL DEFAULT 'notice',
  label TEXT,
  description TEXT,
  href TEXT,
  filename TEXT,
  line INTEGER,
  endLine INTEGER,
  color TEXT,
  icon TEXT,
  createdAt TEXT NOT NULL
);
CREATE INDEX annotations_run ON annotations (runId);

CREATE TABLE gauges (
  runId INTEGER NOT NULL,
  name TEXT NOT NULL,
  jobId INTEGER NOT NULL,
  type TEXT NOT NULL DEFAULT 'percent',
  value REAL,
  unit TEXT,
  max REAL,
  previous REAL,
  state TEXT,
  display TEXT NOT NULL DEFAULT 'table',
  label TEXT,
  description TEXT,
  href TEXT,
  color TEXT,
  icon TEXT,
  updatedAt TEXT NOT NULL,
  PRIMARY KEY (jobId, name)
);
CREATE INDEX gauges_run ON gauges (runId);

CREATE TABLE store (
  repo TEXT NOT NULL,
  key TEXT NOT NULL,
  value TEXT NOT NULL,
  updatedAt TEXT NOT NULL,
  PRIMARY KEY (repo, key)
);

CREATE TABLE images (
  tag TEXT PRIMARY KEY,
  lastUsedAt TEXT NOT NULL
);
CREATE INDEX images_used ON images (lastUsedAt);

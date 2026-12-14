CREATE TABLE schedule_revisions (
 course INTEGER NOT NULL CHECK(course BETWEEN 1 AND 4),
 version INTEGER NOT NULL CHECK(version > 0),
 payload TEXT NOT NULL,
 updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
 PRIMARY KEY(course, version)
);
--> statement-breakpoint
CREATE TABLE schedule_editors (
 email TEXT PRIMARY KEY,
 added_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);

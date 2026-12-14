CREATE TABLE schedule_login (
 email TEXT PRIMARY KEY,
 invitation_hash TEXT UNIQUE,
 invitation_until INTEGER,
 access_hash TEXT,
 generation INTEGER NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE TABLE schedule_sessions (
 token_hash TEXT PRIMARY KEY,
 email TEXT NOT NULL,
 generation INTEGER NOT NULL,
 expiry INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX schedule_sessions_email ON schedule_sessions(email);
--> statement-breakpoint
CREATE INDEX schedule_sessions_expiry ON schedule_sessions(expiry);

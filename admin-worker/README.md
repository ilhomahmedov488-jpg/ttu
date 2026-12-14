# TTU schedule editor

The public timetable and protected /admin are served by an OpenAI Sites Worker. The GitHub Pages root is still the read-only timetable snapshot; GitHub Pages cannot host this Worker or write revisions.

Set .openai/hosting.json to the Sites project ID plus d1 binding DB, use the supplied drizzle migration and set SCHEDULE_OWNER_EMAIL as a runtime secret, not in source. This worker expects identity injected by the authenticated Sites dispatcher; do not deploy it to a host that accepts those headers directly from clients. The owner grants and revokes editor access by matching verified ChatGPT account email. A same-origin check and explicit role check protect each write. Builds: node scripts/build-admin.mjs. Optional integration test: place the supplied original four workbooks beside this package, then run node scripts/test-admin.mjs. Raw workbooks and secrets are not in this repository.

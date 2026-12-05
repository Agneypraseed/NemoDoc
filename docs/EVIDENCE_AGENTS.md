# Local evidence workspace

## Docker and data

Set `POSTGRES_PASSWORD` and `AGENT_READ_PASSWORD` in the local `.env` using URL-safe random passwords, then run:

```sh
docker compose up --build
```

Open [NemoDoc](http://127.0.0.1:3001). The browser keeps a different notebook library for each origin. Use a ZIP backup to transfer notebooks between the development and Docker origins.

Run one app worker per workspace. The local server's trust model assumes a single user on loopback. Keep the published app endpoint local. Named volumes hold PostgreSQL data and server settings. Removing volumes erases that data.

For a dedicated PostgreSQL server, configure `DATABASE_URL` for ownership and `AGENT_READ_DATABASE_URL` for a separate, restricted reader. Create that reader with `LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT`, then run `npm run db:migrate` to apply the migrations and grants. Without a database URL, the development server stores workspace data in local JSON.

## Import and backups

Stop the app worker before importing. To copy an explicitly approved export to the chosen workspace, run:

```sh
npm run db:import -- path/to/agent-workspace.json
```

For an approved JSON workspace file, provide its local path. For approved legacy source/note snapshots, use `npm run db:import -- --legacy-approved data/agent.json`. Preserve the input. If storage fails partway through, rerun the same file after fixing storage so completed items can be recognized.

Back up database and connection settings separately from browser ZIP exports. Use separate restore storage, provision the reader there, run migrations, and inspect restored records before scheduling work:

```sh
docker compose exec -T db pg_dump -U nemodoc -d nemodoc -Fc > workspace.dump
docker compose exec -T db pg_restore -U nemodoc -d restored_notebook --no-owner < workspace.dump
```

## Proposals and trace retention

Review the exact selected actions and any email recipient and text in the proposal before approval. Check the destination after uncertain delivery. Hosted results and citations need review against original passages.

Use **Agent → Dashboard → Activity retention → Delete activity…** after finishing or cancelling active work. This clears activity for the current notebook. Exported trace files and database backups require their own deletion.

[Recorded workflows and verification](EVIDENCE_VERIFICATION.md)

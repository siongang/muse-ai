# Use Alembic to provision the backend database

The API previously called `create_all` when imported. Alembic started with artifacts and assumed the projects and jobs tables already existed. A new PostgreSQL database could not reach the migration head on its own, and starting the API could hide the difference between the migrated schema and the ORM schema.

The baseline creates the projects, jobs, conversation and mixer tables before the existing artifact migrations. It adopts tables already created by the API, while a new head fills in artifact indexes missing from those databases. The historical audio cutover stops if it encounters legacy recordings. Migrations run in a transaction and must complete before the API or workers start. The [backend setup guide](../../backend/README.md) documents the commands and the legacy recovery boundary.

The architecture review found that the capability, provider and artifact contracts also fit automatic beat detection. The benchmark can proceed independently. Before publishing beat maps through production jobs, HTTP and agent submissions need the same provider and project checks, and workers need atomic claims and publication that survives retries. Those are MUS-9 and MUS-10. SoundFont timing and instrument playback belong in the local audio engine so preview, seek and cancel stay on the shared clock.

The migration tests exercise clean and populated SQLite and PostgreSQL databases, repeated upgrades, schema parity with the ORM, and rollback when a retired audio table contains recordings.

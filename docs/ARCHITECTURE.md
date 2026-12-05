# Architecture

## Desktop boundary

The renderer loads packaged assets from the application's registered local protocol. The window disables Node integration and webviews, enables Chromium sandboxing and context isolation, and denies navigations and popups. The preload exposes a single invoke method with a fixed channel list. IPC accepts requests from the application's main frame and validates payloads with channel-specific Zod schemas. Main-process errors return structured failure responses.

## Sessions and authorization

The main process tracks the active local user. Password authentication uses bcrypt, a failed-attempt cooldown, and temporary-password enforcement. Every protected request reloads the user's role and archive status. Cashiers can access their own sales, receive customer names for checkout, and add new customers. The catalog view for cashiers omits acquisition costs and supplier details. Managers have operational and reporting access. Administrators manage users and settings and can run the assistant and cancel sales. The application keeps demo accounts and records in a separate development workspace.

## Business services

`electron/ipc/routes.ts` maps contracts to catalog, transaction, finance, contact, and identity services. A single process owns the database and serializes writes through Prisma interactive transactions. SQLite applies constraints and commits cash records, inventory movements, and audit rows together. Any error inside a transaction rolls back its writes.

The PDF service uses original invoice snapshots. The main process owns PDF, CSV, and backup file dialogs and the print window. The database backup uses SQLite's `VACUUM INTO` statement, which makes a consistent standalone snapshot. The AI secret is stored separately from SQLite and protected by operating-system encryption.

## NEXORA Intelligence

The administrator's question is matched to a supported intent. The server-side assistant supplies date-bounded financial aggregates, stock summaries, and ranked product or category data. The AI provider receives a structured request with a question, an intent, and the approved context. Customer records and credentials are excluded from that context. A system prompt instructs the model to use verified values and identify unavailable information. The model receives no write tools or query interface. If no key is configured, business queries are summarized by deterministic application code and explicitly labeled offline.

## Extending to multiple stores

Move authoritative writes to a central service with per-store authorization, PostgreSQL row-level integrity, and store-scoped sequences and inventory. Give each terminal an identity, keep client-generated idempotency keys, and reconcile offline outbox entries on reconnect. Concurrency, backup policy, user identity, tax document numbering, and printer integration would need store-level operational policies.

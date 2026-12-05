# Technical interview guide

## Why these technologies?

Electron provides one Windows desktop package for React screens, native save and print dialogs, OS-backed secret protection, and locally hosted business logic. The preload lets the UI use a small typed contract while Chromium's renderer sandbox isolates it from Node and the database.

TypeScript catches disagreements between renderer requests, IPC contracts, business service arguments, and Prisma results. Zod protects the runtime boundary because static types are erased when the code executes.

Prisma maps entities and relations to typed queries and manages interactive transactions. Its migration SQL makes schema changes reviewable. SQLite supports ACID changes without a separate database server and fits a single-store local prototype. A shared service and stronger centralized identity would make sense for a distributed deployment.

## How does inventory stay consistent?

Every stock change writes a movement and a new balance within one transaction. Checkout validates active products, available stock, and the actual payable amount before writing. The update guards the expected stock balance. If any change fails, SQLite rolls back the invoice, item, payment, movement, audit, and sequence writes. A client-generated request ID handles repeated checkout submissions. Purchase receipt changes a pending order to received exactly once and then applies the movements inside that same transaction.

## Where is authorization enforced?

Electron verifies that an IPC request came from the expected main frame. It validates data using the schema for that channel, then loads the current account and checks its role in the main process. Sales lookup also applies a cashier-ID filter. Permission failures occur before privileged queries. bcrypt hashes credentials, failed sign-ins are rate-limited in memory, and passwords are replaced after a temporary sign-in.

## How does the assistant obtain real data?

The application classifies the question into an approved reporting intent. Shared analytics derive the authorized context from completed sales, ledger information, and operating expenses. The app sends limited context to the configured provider, along with instructions to use supplied figures and distinguish facts from recommendations. It exposes neither SQL nor write tools. It saves the resulting message with its origin so the user can see whether it came from a configured provider or from offline queries.

## How would you scale it?

Introduce a central API and PostgreSQL database with store-scoped inventory, roles, tax settings, and numbering. Use append-only sale and stock events, terminal-specific credentials, and idempotent requests. An offline outbox can queue terminal activity, with reconciliation and permissions handled when a terminal reconnects. Track store-specific accounting rules, historical inventory valuation conventions, and payment settlements at the service boundary.

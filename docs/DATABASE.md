# Database design

SQLite stores all ERP records. The Electron main process chooses the file under its persistent application-data directory. Prisma generates the typed business data access layer from the committed schema.

| Records | Purpose |
| --- | --- |
| Role, User | Local identities, roles, password hashes, password reset requirements, and archive status |
| Category, Product | Catalog and stock, with unique SKUs and optional unique barcodes |
| Supplier, Customer | Contact directories and links to orders or sales |
| Sale, SaleItem, Payment | Historical invoices, recorded payments, original cost and selling price, and payment reversals |
| Purchase, PurchaseItem | Purchase order status and the recorded cost of each item |
| StockMovement | Each opening balance, adjustment, receipt, sale deduction, and return |
| Expense | Operating cost with date, amount, payment method, and recorder |
| Setting | Business configuration, invoice and purchase numbering, and AI provider metadata |
| AuditLog | Event, entity, actor, timestamp, and non-sensitive details |
| ChatSession, ChatMessage | User-owned conversation history with assistant response source |

## Reconciliation

- Checkout snapshots customer and business invoice information, the sale currency and rate, and each item's selling price and cost. Order-level discounts are allocated across lines with exact integer arithmetic. The tax amount is rounded to the nearest minor unit after discounts.
- The request ID makes a checkout retry return the original sale when the caller and checkout details match. The sale number, payment, stock movement, and audit record commit with the sale. A failed write leaves the stock and the invoice sequence unchanged.
- A purchase starts as pending and has no stock effect. Receiving it claims the pending status inside the same transaction as the stock updates and ledger entries. The receipt sets current cost to that order's unit cost. Inventory valuation uses current cost, and cost of goods sold uses historical sale-item cost.
- Cancellation retains the sale and payment records, timestamps the recorded payment reversal, and restores inventory. Period reports exclude cancelled sales. Archived records remain available to historical transactions.

## Migrations and backups

The initial SQL migration was generated with Prisma Migrate. At startup the desktop applies new migration folders in order, tracks checksums in the Prisma migration table, and validates foreign keys before committing. Migration SQL uses SQLite syntax and is committed with LF line endings. Keep applied migration files intact and create a new migration for schema changes.

For local schema development, use Prisma Migrate to generate migration SQL and commit it with the updated schema. To apply committed migrations, set `DATABASE_URL` using `.env.example` and run `npm run db:migrate`. This script uses the same SQLite migration runner as the desktop app. Verify existing data on a copy of the database before replacing a business database or rolling back an application version.

Use **Settings → Data and audit → Back up database** to export a consistent SQLite snapshot. To restore it, quit NEXORA, preserve a copy of the current data directory, and replace `nexora.db` with the backed-up file. On restart the app checks and applies pending migrations. The AI key remains stored separately on the existing device.

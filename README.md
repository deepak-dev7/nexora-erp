# NEXORA ERP

**Intelligence Meets Business.** NEXORA ERP is a single-store desktop ERP and point-of-sale prototype by Deepak S. It runs on a local SQLite database and supports administrators, managers, and cashiers.

## What you can do

- Sell products by name, SKU, or barcode. Record discounts, taxes, and cash, UPI, or card payments. Save PDF invoices, print receipts, and export sales.
- Manage products, categories, stock adjustments, reorder levels, customers, and suppliers. Create purchase orders and receive them into inventory. Administrators can cancel entire sales and return the items to stock.
- View sales trends, today's sales, category and payment breakdowns, inventory alerts, and operating profit. Export reports as Excel-readable CSV or print them.
- Use NEXORA Intelligence to answer common questions from real business records. It supports OpenAI-compatible providers and offers offline analytics without a key.
- Configure business and invoice details, manage local accounts, view audit history, and save a SQLite backup.

## Run locally on Windows

Install Node.js 22.13 or later and run these commands from the repository.

```powershell
npm ci
npm run dev
```

`npm run dev` builds and starts the desktop application with fictional demonstration data. Click a demo role on the sign-in screen, or sign in using one of these accounts. The shared demo password is `NexoraDemo!2026`.

| Role | Email |
| --- | --- |
| Administrator | `admin@nexora.example` |
| Manager | `manager@nexora.example` |
| Cashier | `cashier@nexora.example` |

The demo workspace includes 30 products, 6 categories, 20 customers, 5 suppliers, 100 sales, 5 purchases, and 14 expenses. Its original transaction dates are relative to the first launch. Set a custom range to view them after they age out of the default dashboard period.

![NEXORA dashboard showing demo sales, category analytics, and stock alerts](docs/screenshots/overview.png)

[View the point-of-sale screen](docs/screenshots/pos.png).

For a clean workspace, run `npm run build` and then `npm start`. Create your administrator account on first launch. New users created by an administrator must replace their temporary passwords. The packaged app starts in clean-workspace mode and cannot enable the demo profiles.

| Workspace | Windows database path |
| --- | --- |
| Clean / installed | `%APPDATA%\NEXORA ERP\nexora.db` |
| Development demo | `%APPDATA%\NEXORA ERP Demo\nexora.db` |

Migrations are applied when Electron opens the database. To apply the same migrations to a separate development database, copy `.env.example` to `.env` and run `npm run db:migrate`. With the example URL, the development database is `prisma/dev.db`. For an independent demo database, run `npm run db:seed`. Its default output is `.local/demo.db`.

## Connect an AI provider

Sign in as an administrator and open **Settings → Preferences → NEXORA Intelligence**. Enter a Chat Completions API base URL ending in the provider's API path such as `https://api.openai.com/v1`, an available model, and the provider key. On Windows, NEXORA encrypts the key with Electron's OS-backed storage. The endpoint receives the question and a limited set of approved business aggregates. Messages and their response source are saved locally. Configured provider errors are shown in the assistant. Without a key, the assistant uses predefined queries and labels conversations **Offline analytics**.

## Architecture and data

The renderer uses React, strict TypeScript, Vite, Tailwind CSS, React Router, Lucide, Recharts, and React Hook Form. Electron exposes a sandboxed preload bridge, and the main process validates requests with Zod before applying role and record-level permissions. Main-process services use Prisma, SQLite, bcryptjs, date-fns, PDFKit, CSV Stringify, and the OpenAI SDK.

```mermaid
flowchart LR
    UI[React renderer] --> Bridge[Sandboxed Electron preload]
    Bridge --> IPC[Validated IPC]
    IPC --> Services[Authenticated business services]
    Services --> ORM[Prisma ORM]
    ORM --> DB[(SQLite)]
    Services --> AI[Approved AI context]
```

Money is stored in minor units. Revenue excludes tax and applies discounts before gross profit is calculated. Gross profit subtracts historical cost of goods sold. Net operating profit also subtracts recorded operating expenses. Sales and purchases update the inventory ledger atomically. The schema and migration files are under `prisma/`.

## Verification and packaging

```powershell
npm run typecheck
npm test
npm run build
npm run test:desktop
npm run package:win
```

The desktop test opens Electron and uses temporary data. The Windows package script outputs an x64 NSIS installer in `release/`. See the [test report](docs/TEST_REPORT.md) for the checks actually run.

## Documentation

- [Architecture](docs/ARCHITECTURE.md)
- [Database design and migrations](docs/DATABASE.md)
- [Technical interview guide](docs/INTERVIEW_GUIDE.md)
- [Acceptance test results](docs/TEST_REPORT.md)

## Scope and next steps

NEXORA runs on one workstation. Payments are recorded after the cashier receives them. Cancellation records a reversal, and the operator handles any external refund. The invoice uses a configurable general tax rate. Features to add include multi-store synchronization, payment gateway settlement, statutory invoicing, native Excel workbooks, and partial returns.

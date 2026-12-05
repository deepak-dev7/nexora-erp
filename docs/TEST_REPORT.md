# Acceptance test report

Tested on Windows x64 on 5 December 2026. The desktop tests used a temporary seeded workspace. The service tests used temporary SQLite files created from the checked-in migration.

| # | Acceptance check | Result | Evidence |
| --- | --- | --- | --- |
| 1 | Application opens | Pass | Electron rendered the sign-in screen and dashboard in the desktop smoke test. |
| 2 | Demo roles sign in | Pass | Administrator, manager, and cashier authenticated against the seed. The desktop test signed in as administrator and cashier. |
| 3 | Incorrect password is rejected | Pass | Invalid credentials were rejected by the service and in the sign-in screen. |
| 4 | Cashier is blocked from administrator operations | Pass | Desktop IPC rejected the cashier's settings request. Service tests also rejected purchase and AI operations. |
| 5 | Products can be created and edited | Pass | Desktop created a product through the form. Service tests updated that workflow's product fields. |
| 6 | Products persist after restart | Pass | Desktop reopened the same temporary database and verified the saved product and remaining stock. |
| 7 | Checkout creates a sale | Pass | The desktop completed a barcode checkout with a discount, tax, and UPI. Service checks verified the payment and invoice records and an idempotent concurrent retry. |
| 8 | Checkout reduces stock | Pass | Desktop confirmed a 12-unit product had 10 remaining after selling two. The service verified the stock ledger. |
| 9 | Insufficient stock blocks checkout | Pass | The service rejected a cart with an insufficient second line. |
| 10 | A failed checkout leaves stock and sales consistent | Pass | The rejected cart produced no payment, sale, or sale movement. Stock on the first item stayed unchanged. |
| 11 | PDF invoice is generated | Pass | Desktop save wrote a PDF to the chosen test path and the test checked its PDF signature. |
| 12 | Dashboard reflects actual records | Pass | Fixtures reconciled net revenue, tax, payments, recorded item costs, and order count. The desktop rendered the dashboard. |
| 13 | Purchase receipt increases stock | Pass | Service verified pending and received balances and the updated acquisition cost. |
| 14 | Duplicate receipt is blocked | Pass | Two concurrent attempts yielded one receipt and one stock increase. |
| 15 | Expenses contribute to profit analytics | Pass | The report calculated gross profit of 800 minor units and net operating profit of 450 after a 350-minor-unit expense. |
| 16 | Reports export | Pass | Desktop wrote and read a gross-profit CSV. Report printing construction was separately verified through the service. Physical printing was not tested. |
| 17 | AI receives approved real business data | Pass with test provider | The actual OpenAI SDK sent verified profit fields to a local compatible test provider. The request body excluded stored customer information and credentials. A live third-party provider was not tested. |
| 18 | Missing credentials trigger labeled fallback | Pass | Desktop showed the offline label and an answer derived from real demo sales. |
| 19 | Strict TypeScript checks pass | Pass | `npm run typecheck` checked the renderer, main process, shared code, and tests. |
| 20 | Production build succeeds | Pass | `npm run build` compiled the main process and generated the Vite renderer bundle. |

Additional checks covered migration startup and reapplication, purchase cost snapshots, full-sale cancellation, temporary password enforcement, chat ownership, demo ledger reconciliation, sandboxed renderer access, low-stock notifications, and consistent SQLite backup. The desktop test also verified that the Windows AI key file contained ciphertext and that removing the key deleted the file.

## Windows installer

`npm run package:win` built the unsigned x64 NSIS installer. The packaged executable opened its SQLite-backed administrator setup screen, confirmed no demo seed, and contained the native Prisma Windows engine and migration SQL. Running the interactive installer and printing to physical hardware were outside these checks.

## Reproduce

```powershell
npm ci
npm run typecheck
npm test
npm run build
npm run test:desktop
```

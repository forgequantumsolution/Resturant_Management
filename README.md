# Saffron Table: Restaurant Management System

This is a multi-branch restaurant ERP. It covers POS billing, the kitchen display, tables and reservations, inventory with recipe-based stock deduction, purchasing, HR and payroll, expenses, CRM and loyalty, delivery, reports and audit logs.

| Layer | Stack |
|---|---|
| Web (`web/`) | Next.js 16 (App Router), React 19, TypeScript, Tailwind v4, Radix/shadcn-style components, TanStack Query, Zustand, React Hook Form + Zod, Recharts, Socket.IO client |
| API (`server/`) | Node 22, Express 5, TypeScript, Mongoose 9, Zod, JWT (access + rotating refresh), Socket.IO, Redis (cache + job locks), pino, PDFKit, ExcelJS, Swagger |
| Data | MongoDB 7 as a single-node replica set (needed for multi-document transactions), Redis 7 |

## Quick start (local development)

```bash
# 1. Start MongoDB (replica set rs0 on :27018) and Redis (:6396)
docker compose up -d

# 2. Start the API on :5100
cd server
cp .env.example .env        # then set the two JWT secrets
npm install
npm run seed                # ~1–2 min: 2 branches, 3 weeks of realistic trading
npm run dev

# 3. Start the web app on :3100 (in another terminal)
cd web
npm install
npm run dev
```

Open http://localhost:3100. The API docs are at http://localhost:5100/api/docs.

### Run everything in containers

```bash
JWT_ACCESS_SECRET=$(openssl rand -hex 32) JWT_REFRESH_SECRET=$(openssl rand -hex 32) \
  docker compose --profile app up -d --build
# Seed from the host: Mongo is published on 127.0.0.1:27018
cd server && npm install && npm run seed
```

## Demo accounts

Every account uses the password `Password@123`. The login page also has one-click demo chips.

| Email | Role | Lands on |
|---|---|---|
| admin@rms.local | Super Admin | Dashboard |
| owner@rms.local | Restaurant Owner | Dashboard (all branches) |
| manager@rms.local | Restaurant Manager | Dashboard |
| branch@rms.local | Branch Manager (Koramangala) | Dashboard |
| cashier@rms.local / cashier.ind@rms.local | Cashier | POS |
| accountant@rms.local | Accountant | Expenses / reports |
| inventory@rms.local | Inventory Manager | Inventory |
| kitchen@rms.local / chef@rms.local | Kitchen Manager / Chef | Kitchen display |
| waiter@rms.local | Waiter | Tables |
| hr@rms.local | HR Manager | Staff / attendance / payroll |
| reception@rms.local | Receptionist | Reservations |

## Architecture

```
server/src
├── config/        env (Zod-validated), db (connect + withTransaction), redis (cache), logger
├── core/          auth (JWT, RBAC authorize), http (ApiError, envelope, error handler), crud factory,
│                  query (pagination, filters, date ranges), socket, jobs, swagger, permissions catalog
├── modules/       one folder per business domain: model · service · routes (+ validators inline)
│   auth roles users org audit notifications inventory menu suppliers purchases
│   tables customers orders billing hr expenses reports common
├── seed/          deterministic seed that trades through the real services
└── tests/         vitest unit + HTTP integration tests
web/src
├── app/(auth)     login, forgot/reset password
├── app/(app)      one route per module (dashboard, pos, kitchen, tables, orders, …)
├── components/    ui (primitives, overlays), common (DataTable, FormDialog, confirm, …), shell, charts,
│                  and per-domain components (pos, orders, inventory, purchases, crm, hr, admin, …)
├── hooks/         useList / useApi (TanStack Query), useMutate, useRealtime (Socket.IO → cache invalidation)
└── lib/           api client (auto refresh), auth store (Zustand), formatters, nav + permissions
```

### Key business rules and where they are enforced

- **Every stock change is a ledger entry.** `inventory.service.applyMovement` is the only code path that writes stock. It runs inside a transaction, records an immutable `stockMovements` row, keeps a weighted-average cost, consumes batches FEFO (first expiring, first out), and refuses to go negative unless the branch allows it.
- **Recipe/BOM deduction.** When an order completes, or when it starts preparing if the branch is set that way, the recipe lines are deducted. This covers variant multipliers, add-on ingredients and nested combos. Cancelled items and orders reverse their stock according to the branch's `reverseStockOnCancel` setting.
- **Concurrent orders.** The shortage checks and the deduction run in the same transaction, so two parallel orders cannot both consume the last unit.
- **Billing safety.** Each payment carries an idempotency key with a unique index, so a replayed payment is not charged twice. A partial unique index allows only one active invoice per order. Refunds and cancellations need the `orders.approve` permission. An order cannot be cancelled while it still has unrefunded payments.
- **Purchasing.** The workflow is request → approval → PO → GRN with QC accept/reject → stock in → supplier invoice → payment. Supplier outstanding balances and price history are updated along the way.
- **HR.** A unique index on (employee, date) blocks duplicate check-ins. Late arrival uses a per-branch grace period. Payroll covers LOP, overtime, PF, professional tax and recovery of salary advances.
- **Audit.** Critical operations write `activityLogs` with the user, action, module, before/after values and IP address.
- **Snapshots.** Order lines keep the name, price and tax at the time of sale. Menu and ingredient prices keep a history.
- **Branch isolation.** Every request is scoped by the `x-branch-id` header, which is validated against the user's branch access. Inventory, tables, orders and reports are all per-branch.

### Barcode inventory (Inventory → Scan station)

- **Scanners.** USB and Bluetooth scanners in keyboard mode work anywhere on the page (`web/src/hooks/use-scanner.ts` spots the fast keystroke burst that ends in Enter). The camera button uses the browser's `BarcodeDetector`, or a ZXing WASM build served locally from `/vendor/zxing_reader.wasm`. Camera access needs HTTPS or localhost.
- **What a code can be.** A pack barcode linked to an ingredient with a pack size (scanning a "5 kg bag" adds 5 kg), the ingredient's SKU, or a batch lot label. `GET /inventory/scan?code=` resolves all three. An unknown code opens a "link to ingredient" dialog.
- **Internal codes.** Items without a supplier barcode get a generated EAN-13 in the GS1 in-store range: `29…` for packs and `28…` for batch lot labels. Every received batch gets a lot label automatically. Labels print on 50×25 mm thermal rolls or A4 sheets of 24.
- **Modes.** *Look up* shows stock, open batches (first to expire first) and recent movements. *Receive* scans a delivery and posts it through `POST /inventory/receive`, which creates a PO and a GRN (with QC rejects) and, if given, the supplier invoice, so receipts stay linked to a supplier and to supplier dues. This skips the approval step, so it needs `purchases.create` and `purchases.approve`. *Count* posts a stock audit of the scanned items. *Write off* records wastage, damaged or expired stock with a reason.

### Real-time

Socket.IO rooms are created per branch and per user. Orders, KOTs, tables, reservations and notifications emit events. The web app's `useRealtime` hook turns these into TanStack Query invalidations, so screens update live without polling. The kitchen display also plays a chime for new tickets.

## Scripts

| | server | web |
|---|---|---|
| dev | `npm run dev` (tsx watch, :5100) | `npm run dev` (:3100) |
| build | `npm run build` → `dist/` | `npm run build` (standalone) |
| test | `npm test` (needs Mongo for the API suite; skipped otherwise) | — |
| other | `npm run seed`, `npm run typecheck` | `npx tsc --noEmit` |

## Notes and known gaps

- Email and SMS are development stubs: the reset link and messages are logged unless `SMTP_URL` is set. There is no SMS provider.
- Uploads go to local disk (`server/uploads`). The upload route is the one place to swap in S3 or Cloudinary.
- Order items are embedded in `orders` instead of a separate `orderItems` collection, because they are always read and written with their order. Kitchen tickets are a separate collection.
- The integration tests run read-only against the seeded development database. A disposable test database with fixtures would be the next step for write-path tests.

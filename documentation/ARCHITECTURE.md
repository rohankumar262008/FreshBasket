# System Architecture — Grocery Delivery Platform ("FreshBasket")

## 1. Executive Summary & System Goals

FreshBasket is a full-stack, multi-client grocery delivery platform designed around a single authoritative **Node.js + Express + MongoDB** backend serving three client applications:

1. **`customer_app`** — Flutter Android application for grocery browsing, cart/coupon management, checkout (COD & Razorpay), order tracking, and profile management.
2. **`delivery_app`** — Flutter Android application for delivery staff to receive, accept/reject, navigate, and fulfill assigned orders, plus track delivery history and earnings.
3. **`admin_web`** — Responsive React + TypeScript + Vite + Tailwind CSS dashboard for catalog, inventory, order dispatch, delivery partner, customer, coupon, banner, notification, reconciliation, audit, and analytics management.

### Core Architectural Principles
- **Zero Client Trust for Money or State**: Prices, discounts, coupons, delivery fees, stock availability, and order state transitions are always computed and enforced server-side.
- **Integer Paise Monetary Precision**: All monetary values across backend models, services, calculations, payments, and APIs are stored and processed as **integer paise** (`100 paise = ₹1 INR`), eliminating floating-point rounding drift. Presentation formatting occurs strictly in client UIs.
- **MongoDB Replica-Set ACID Transactions**: All multi-document state and inventory mutations (order placement, stock reservation/deduction, reservation expiry, payment capture, order cancellation, and delivery completion) execute inside MongoDB multi-document ACID transactions (`session.withTransaction`). Compensation rollbacks are not used as a substitute for replica-set transactions.
- **Role Isolation & Least Privilege**: Strict RBAC separating `customer`, `delivery_partner`, and `admin` across dedicated collections/claims and middleware guards, with hardened `HttpOnly` cookie + CSRF auth for the browser admin dashboard.
- **Free-First Local Development**: Every external service (MongoDB Atlas M0 / local RS, Cloudinary, FCM, Razorpay Test Mode, Maps) supports free tiers and clean local adapters so the entire stack runs locally without paid subscriptions.

---

## 2. High-Level System Architecture

```mermaid
flowchart TB
    subgraph Clients
        CA["customer_app (Flutter Android)<br/>com.freshbasket.customer<br/>Bearer JWT + SecureStorage Refresh"]
        DA["delivery_app (Flutter Android)<br/>com.freshbasket.delivery<br/>Bearer JWT + SecureStorage Refresh"]
        AW["admin_web (React + TS + Vite)<br/>In-Memory JWT + HttpOnly Cookie + CSRF"]
    end

    subgraph Backend["backend (Node.js + Express REST API)"]
        GW["Security & Middleware Layer<br/>Helmet, Strict CORS, Rate Limit, CSRF Guard, Zod/Joi, JWT + RBAC"]
        SVC["Domain Services<br/>Auth, Catalog, Cart, Order Tx, Payment Lifecycle, Dispatch, Reconciliation, Audit"]
        JOBS["Background Workers<br/>Reservation Expiry Sweeper, Payment Reconciliation"]
        ADP["Integration Adapters<br/>Cloudinary/Local, FCM/Console, Razorpay, Maps"]
        GW --> SVC --> ADP
        JOBS --> SVC
    end

    subgraph Data["Persistence & External Services"]
        DB[("MongoDB Replica Set<br/>(Mongoose ODM + ACID Tx)")]
        CLD["Cloudinary / Local Storage"]
        RZP["Razorpay Gateway + Webhooks"]
        FCM["Firebase Cloud Messaging"]
        MAP["Google Maps / Deep Links"]
    end

    CA -->|HTTPS / JSON| GW
    DA -->|HTTPS / JSON| GW
    AW -->|HTTPS / JSON + Credentials| GW
    SVC --> DB
    ADP --> CLD
    ADP --> RZP
    ADP --> FCM
    CA -.-> MAP
    DA -.-> MAP
```

---

## 3. Monorepo Folder Layout

```text
grocery_delivery/
├── backend/
│   ├── src/
│   │   ├── config/             # Env validation, MongoDB RS connection, logger, constants
│   │   ├── middlewares/        # Auth, RBAC, CSRF, validation, rate limiter, upload, error handler
│   │   ├── models/             # Mongoose schemas & indexes (18 core models)
│   │   ├── routes/             # Versioned API route definitions (/api/v1/...)
│   │   ├── controllers/        # HTTP request/response orchestration
│   │   ├── services/           # Business logic, ACID transactions, state machine, audit, reconciliation
│   │   ├── jobs/               # Reservation expiry sweeper & reconciliation scheduler
│   │   ├── validators/         # Request schema validators
│   │   ├── integrations/       # Cloudinary, Razorpay, FCM, OTP provider abstractions
│   │   ├── utils/              # ApiError, ApiResponse, pagination, money (paise), crypto helpers
│   │   └── seeds/              # Idempotent seeders (categories, demo admin, sample products, settings)
│   ├── tests/                  # Jest + Supertest + MongoMemoryReplSet integration & unit tests
│   ├── .env.example
│   └── package.json
├── customer_app/               # Flutter Android app (Customer)
│   ├── lib/
│   │   ├── core/               # Theme (Material 3), Dio client, GoRouter, storage, constants
│   │   ├── shared/             # Reusable widgets (product card, states, buttons, shimmer)
│   │   └── features/           # auth, home, catalog, product_detail, wishlist, cart, checkout, orders, profile, notifications
│   ├── android/
│   └── pubspec.yaml
├── delivery_app/               # Flutter Android app (Delivery Partner)
│   ├── lib/
│   │   ├── core/               # Theme, Dio client, GoRouter, location/map helpers
│   │   ├── shared/             # Order status badges, loading/empty/error states
│   │   └── features/           # auth, dashboard, orders, delivery_flow, history, earnings, profile
│   ├── android/
│   └── pubspec.yaml
├── admin_web/                  # React + TypeScript + Vite + Tailwind CSS
│   ├── src/
│   │   ├── api/                # Axios client (withCredentials + X-CSRF-Token + refresh rotation)
│   │   ├── components/         # Layout shell, sidebar, tables, modals, badges, charts
│   │   ├── context/            # In-memory auth context & protected route wrappers
│   │   ├── pages/              # Dashboard, Products, Categories, Orders, Customers, Delivery, Coupons, Banners, Notifications, Inventory, Reconciliation, AuditLogs, Reports, Settings
│   │   └── types/              # Shared TypeScript interfaces
│   ├── .env.example
│   └── package.json
├── documentation/
│   ├── ARCHITECTURE.md
│   ├── DEVELOPMENT_ROADMAP.md
│   └── API_SPECIFICATION.md
└── README.md
```

---

## 4. Backend Architecture (`backend/`)

### 4.1 Layered Request Lifecycle
1. **Global Middlewares**: `helmet`, strict `cors` allowlist (`credentials: true` for `admin_web` origin), raw-body capture for Razorpay webhook signature verification, JSON body size limits, request ID & structured logging, global & route-specific `express-rate-limit` (stricter limits on `/auth/*` and `/payments/*`).
2. **Routing (`/api/v1`)**: Modular routers grouped by domain (`/health`, `/auth`, `/users`, `/categories`, `/products`, `/cart`, `/coupons`, `/orders`, `/payments`, `/delivery`, `/admin`, `/notifications`, `/banners`).
3. **Validation Middleware**: Validates `body`, `query`, and `params` using schema validation (`zod` or `joi`) before controllers run; strips unknown fields to prevent mass assignment.
4. **Authentication, CSRF & RBAC Middleware**:
   - `authenticate`: Verifies `Authorization: Bearer <accessToken>` JWT signature, expiry, and `role` + `sub` claims.
   - `verifyCsrf`: Enforces double-submit CSRF validation (`X-CSRF-Token` header matching `XSRF-TOKEN` cookie) plus `Origin` check on cookie-authenticated admin session endpoints (`/auth/admin/refresh`, `/auth/admin/logout`, and cookie-backed requests).
   - `authorize(...roles)`: Enforces allowed roles (`customer`, `delivery_partner`, `admin`).
5. **Controllers**: Thin handlers extracting validated inputs, calling service functions, and returning standardized `ApiResponse` envelopes.
6. **Services**: Domain logic, MongoDB replica-set transactions, state machine validation, integer-paise pricing, audit logging, and reconciliation.
7. **Centralized Error Handler**: Maps `ApiError`, Mongoose validation/cast/duplicate-key errors, transaction write-conflict errors, JWT errors, and Multer errors into consistent JSON without leaking stack traces in production.

### 4.2 Standardized API Response Envelope
Success response:
```json
{
  "success": true,
  "message": "Operation completed",
  "data": {},
  "meta": {
    "page": 1,
    "limit": 20,
    "total": 100,
    "totalPages": 5
  }
}
```
Error response:
```json
{
  "success": false,
  "message": "Validation failed",
  "error": {
    "code": "VALIDATION_ERROR",
    "details": [{ "field": "phone", "message": "Invalid phone number" }]
  }
}
```

---

## 5. Database Design (MongoDB Replica Set + Mongoose)

### 5.1 Replica Set Requirement (Dev, Test & Production)
- **Production & Staging**: MongoDB Atlas or self-hosted 3-node Replica Set.
- **Local Development**: MongoDB Atlas M0 free tier (replica set by default) or local single-node `mongod --replSet rs0`. Server startup verifies replica-set support and fails fast if transactions are unavailable in non-mock environments.
- **Automated Testing**: Jest test suites configure `MongoMemoryReplSet` (from `mongodb-memory-server`) so every transaction-dependent test executes against real MongoDB ACID transactions.

### 5.2 Entity Relationship Overview

```mermaid
erDiagram
    User ||--o{ Address : "has"
    User ||--o| Cart : "owns"
    User ||--o{ Order : "places"
    User ||--o{ NotificationReceipt : "tracks"
    Category ||--o{ Product : "contains"
    Order ||--o{ Payment : "settled_by"
    DeliveryPartner ||--o{ Order : "delivers"
    Coupon ||--o{ Order : "applied_to"
    Notification ||--o{ NotificationReceipt : "read_by"
    Admin ||--o{ AuditLog : "recorded_in"
```

### 5.3 Core Models & Key Indexes (All Money in Integer Paise)

1. **`User` (Customers)**
   - Fields: `phone` (unique), `name`, `email`, `avatarUrl`, `isPhoneVerified`, `wishlist` (`[ObjectId -> Product]`), `defaultAddressId`, `fcmTokens` (`[String]`), `isActive`, `lastLoginAt`, `createdAt`.
   - Indexes: `{ phone: 1 }` (unique), `{ isActive: 1 }`.
2. **`OtpChallenge`**
   - Fields: `phone` (indexed), `purpose` (`LOGIN` | `VERIFY`, default `LOGIN`), `otpHash` (HMAC-SHA256 / SHA-256 salted hash of 6-digit OTP; never stored in plaintext), `expiresAt` (TTL index `{ expiresAt: 1 }, { expireAfterSeconds: 0 }`), `resendAvailableAt` (60s cooldown timestamp), `attempts` (default `0`), `maxAttempts` (default `5`), `lockedUntil` (optional temporary lockout timestamp), `createdAt`, `updatedAt`.
   - Indexes: `{ phone: 1, purpose: 1 }` (unique), `{ expiresAt: 1 }` (TTL).
3. **`DeliveryPartner`**
   - Fields: `name`, `phone` (unique), `email` (unique sparse), `passwordHash`, `vehicleType`, `vehicleNumber`, `licenseNumber`, `isAvailable`, `isVerified`, `isActive`, `currentLocation` (`GeoJSON Point`), `fcmTokens`, `earningsTotalPaise` (integer, default `0`), `codCashCollectedPaise` (integer, default `0`), `completedDeliveries` (integer, default `0`).
   - Indexes: `{ phone: 1 }` (unique), `{ isAvailable: 1, isActive: 1 }`, `{ currentLocation: "2dsphere" }`.
4. **`Admin`**
   - Fields: `name`, `email` (unique), `passwordHash`, `role` (`admin` | `super_admin`), `isActive`, `lastLoginAt`.
   - Indexes: `{ email: 1 }` (unique).
5. **`RefreshToken`**
   - Fields: `tokenHash` (SHA-256 hash of opaque refresh token, unique), `familyId` (UUID for rotation reuse detection), `subjectId`, `subjectRole` (`customer` | `delivery_partner` | `admin`), `expiresAt` (TTL index), `revokedAt`, `replacedByHash`, `userAgent`, `ipAddress`.
   - Indexes: `{ tokenHash: 1 }` (unique), `{ familyId: 1 }`, `{ expiresAt: 1 }` (TTL).
6. **`Address`**
   - Fields: `userId` (`ref: User`), `label` (`Home` | `Work` | `Other`), `recipientName`, `phone`, `line1`, `line2`, `landmark`, `city`, `state`, `postalCode`, `location` (`{ lat, lng }`, optional — populated via GPS/Google Maps when configured or omitted during manual entry), `isDefault`.
   - Indexes: `{ userId: 1, isDefault: -1 }`.
7. **`Category`**
   - Fields: `name` (unique), `slug` (unique), `description`, `imageUrl`, `displayOrder`, `isActive`.
   - Seeded with the 12 core grocery categories (Fruits, Vegetables, Dairy, Milk and eggs, Bakery, Rice and grains, Pulses, Snacks, Beverages, Personal care, Household essentials, Frozen foods).
8. **`Product`**
   - Fields: `name`, `slug` (unique), `sku` (unique), `description`, `categoryId` (`ref: Category`), `images` (`[{ url, publicId }]`), `unit` (e.g. `500g`, `1L`, `1 pack`), `pricePaise` (integer >= 0), `discountPricePaise` (integer >= 0, nullable, `<= pricePaise`), `gstRateBps` (basis points integer e.g. `0`, `500`, `1200`, `1800`, default `0`), `hsnCode` (optional), `stock` (physical on-hand units, integer >= 0), `reservedStock` (units held by active `AWAITING_PAYMENT` Razorpay orders, integer >= 0), `lowStockThreshold`, `tags` (`[String]`), `isPopular`, `isBestSeller`, `isRecommended`, `ratingAverage`, `ratingCount`, `soldCount`, `isActive`.
   - Computed purchasable availability: `availableStock = stock - reservedStock`.
   - Indexes: Text index on `{ name: "text", description: "text", tags: "text" }`, compound `{ categoryId: 1, isActive: 1 }`, `{ isPopular: 1, isBestSeller: 1 }`, `{ pricePaise: 1 }`.
9. **`Cart`**
   - Fields: `userId` (unique, `ref: User`), `items` (`[{ productId, quantity }]`), `couponCode`, `updatedAt`.
   - Note: Stores product IDs and quantities only; subtotals, discounts, delivery fees, and totals (all integer paise) are dynamically computed from live `Product`, `Coupon`, and `StoreSettings` documents.
10. **`Coupon` & `CouponUsage`**
    - `Coupon` fields: `code` (unique uppercase), `description`, `discountType` (`PERCENTAGE` | `FLAT`), `discountValue` (percentage integer `1–100` for `PERCENTAGE`, or integer paise for `FLAT`), `maxDiscountAmountPaise` (integer, optional), `minOrderAmountPaise` (integer, default `0`), `usageLimit`, `usedCount` (confirmed uses), `reservedCount` (held by `AWAITING_PAYMENT` orders), `perUserLimit`, `startsAt`, `expiresAt`, `isActive`.
    - `CouponUsage` fields: `couponId`, `userId`, `orderId` (unique), `status` (`RESERVED` | `CONFIRMED` | `RELEASED`), `expiresAt`, `releasedAt`.
    - **Reuse Rule**: Pre-delivery cancellations (`AWAITING_PAYMENT`, `PLACED`, `CONFIRMED`, `PACKED`, `ASSIGNED`) and pre-delivery full refunds transition `CouponUsage` to `RELEASED` and decrement `reservedCount` or `usedCount` (-1) atomically once, restoring the user/global quota. Delivered orders keep `CONFIRMED` permanently.
    - Indexes: `Coupon`: `{ code: 1 }` (unique), `{ isActive: 1, expiresAt: 1 }`; `CouponUsage`: `{ orderId: 1 }` (unique), `{ couponId: 1, userId: 1, status: 1 }`.
11. **`Order`**
    - Fields:
      - `orderNumber` (unique, e.g., `FB-20261209-0001`), `userId`, `deliveryPartnerId` (nullable), `idempotencyKey` (unique sparse per user `{ userId: 1, idempotencyKey: 1 }`).
      - `items`: `[{ productId, nameSnapshot, imageSnapshot, unitSnapshot, unitPricePaise, discountPricePaise, effectivePricePaise, quantity, lineTotalPaise }]`.
      - `shippingAddressSnapshot`, `deliveryInstructions`.
      - `pricing`: `{ subtotalPaise, discountPaise, deliveryFeePaise, taxPaise, totalAmountPaise }`.
      - `couponSnapshot`: `{ code, discountType, discountPaise }` (nullable).
      - `paymentMethod` (`COD` | `RAZORPAY`), `paymentStatus` (`PENDING` | `PAID` | `FAILED` | `REFUNDED`).
      - `status`: `AWAITING_PAYMENT` | `PLACED` | `CONFIRMED` | `PACKED` | `ASSIGNED` | `PICKED_UP` | `OUT_FOR_DELIVERY` | `DELIVERED` | `CANCELLED`.
      - `reservationExpiresAt` (set for `AWAITING_PAYMENT` Razorpay checkouts; cleared on capture or cancellation).
      - `inventoryState` (`NONE` | `RESERVED` | `DEDUCTED` | `RELEASED` | `PENDING_INSPECTION` | `RESTORED` | `WRITTEN_OFF`) — idempotency guard ensuring stock deduction, reservation release, inspection hold, and cancellation restoration execute at most once per order.
      - `reconciliationStatus` (`NONE` | `NEEDS_REFUND` | `AMOUNT_MISMATCH` | `RESOLVED`, default `NONE`).
      - `assignmentStatus` (`UNASSIGNED` | `PENDING_ACCEPTANCE` | `ACCEPTED` | `REJECTED`), `acceptedAt`.
      - `deliveryFeePayoutPaise` (integer), `estimatedDeliveryMinutes`, `cancelReason`, `deliveredAt`, `statusHistory` (`[{ status, changedByRole, changedById, note, timestamp }]`).
    - Indexes: `{ userId: 1, createdAt: -1 }`, `{ deliveryPartnerId: 1, status: 1 }`, `{ status: 1, reservationExpiresAt: 1 }`, `{ status: 1, createdAt: -1 }`, `{ reconciliationStatus: 1 }`, `{ orderNumber: 1 }` (unique), `{ userId: 1, idempotencyKey: 1 }` (unique sparse).
12. **`Payment`**
    - Fields: `orderId` (`ref: Order`, indexed), `userId`, `method` (`COD` | `RAZORPAY`), `gatewayOrderId` (Razorpay `order_...`, unique sparse), `gatewayPaymentId` (unique sparse), `gatewaySignature`, `amountPaise` (integer), `currency` (`INR`), `status` (`CREATED` | `PENDING_COLLECTION` | `AUTHORIZED` | `CAPTURED` | `CAPTURED_AFTER_EXPIRY` | `FAILED` | `EXPIRED` | `REFUNDED`), `idempotencyKey` (unique sparse), `collectedByPartnerId` (nullable, for COD), `failureReason`, `rawWebhookPayload`, `verifiedAt`.
    - Indexes: `{ orderId: 1 }`, `{ gatewayOrderId: 1 }` (unique sparse), `{ gatewayPaymentId: 1 }` (unique sparse), `{ status: 1, createdAt: -1 }`.
13. **`WebhookEvent`**
    - Fields: `provider` (`RAZORPAY`), `eventId` (from `X-Razorpay-Event-Id` or deterministic payload event key), `eventType`, `payloadHash`, `status` (`PROCESSED` | `IGNORED_DUPLICATE` | `FAILED`), `processedAt`, `errorMessage`.
    - Indexes: `{ provider: 1, eventId: 1 }` (unique).
14. **`Banner`**
    - Fields: `title`, `subtitle`, `imageUrl`, `targetType` (`CATEGORY` | `PRODUCT` | `COUPON` | `NONE`), `targetValue`, `displayOrder`, `isActive`, `startsAt`, `endsAt`.
15. **`Notification`**
    - Fields: `audienceType` (`USER` | `ROLE` | `ALL`), `targetRole` (`customer` | `delivery_partner` | `admin` | null), `targetUserId` (ObjectId | null), `title`, `body`, `type`, `data` (JSON payload e.g. `{ orderId }`), `createdByAdminId`, `createdAt`, `expiresAt`.
    - Indexes: `{ audienceType: 1, targetRole: 1, targetUserId: 1, createdAt: -1 }`.
16. **`NotificationReceipt`**
    - Fields: `notificationId` (`ref: Notification`), `recipientRole` (`customer` | `delivery_partner` | `admin`), `recipientId` (`ObjectId`), `isRead` (boolean, default `false`), `readAt` (`Date | null`).
    - Indexes: `{ notificationId: 1, recipientRole: 1, recipientId: 1 }` (unique), `{ recipientRole: 1, recipientId: 1, isRead: 1 }`.
    - **Independent Read Design**: Targeted notifications create a `NotificationReceipt` on send; broadcast notifications (`ROLE` or `ALL`) create/upsert a `NotificationReceipt` per recipient when read (`PATCH /notifications/:id/read` or `read-all`), queried alongside `Notification.createdAt >= recipient.createdAt` so every recipient maintains an independent unread count and read status without broadcast write amplification.
17. **`AuditLog`**
    - Fields: `actorRole` (`admin` | `system`), `actorId`, `action` (enum of critical actions e.g. `ORDER_STATUS_UPDATED`, `ORDER_ASSIGNED`, `ORDER_CANCELLED`, `PRODUCT_CREATED`, `PRODUCT_UPDATED`, `PRODUCT_DELETED`, `STOCK_ADJUSTED`, `COUPON_MUTATED`, `DELIVERY_PARTNER_UPDATED`, `CUSTOMER_STATUS_UPDATED`, `PAYMENT_RECONCILED`, `SETTINGS_UPDATED`), `resourceType`, `resourceId`, `beforeState`, `afterState`, `metadata` (`{ ipAddress, userAgent, reason }`), `createdAt`.
    - Indexes: `{ resourceType: 1, resourceId: 1, createdAt: -1 }`, `{ actorId: 1, createdAt: -1 }`, `{ action: 1, createdAt: -1 }`.
18. **`StoreSettings`**
    - Fields: `singletonKey` (unique `"DEFAULT"`), `deliveryFeePaise` (integer, e.g., `2900`), `freeDeliveryThresholdPaise` (integer, e.g., `49900`), `taxRateBps` (basis points integer, e.g., `0` or `500` for 5%), `defaultDeliveryFeePayoutPaise` (integer, e.g., `4000`), `paymentReservationTtlMinutes` (integer, default `15`), `supportPhone`, `supportEmail`.

---

## 6. Security, Authentication & Operational Integrity

### 6.1 Customer & Delivery Mobile Authentication + `OtpChallenge`
- **Customer Auth (Phone + OTP)**:
  - `POST /auth/customer/otp/request`:
    - Protected by **both IP-based rate limiting and phone-based rate limiting** (plus `OtpChallenge` 60s `resendAvailableAt` cooldown and lockout checks).
    - Generates a CSPRNG 6-digit OTP, stores `otpHash = HMAC-SHA256(otp, OTP_HASH_SECRET)` with `expiresAt = now + 5 min`, `resendAvailableAt = now + 60s`, `attempts = 0`, `maxAttempts = 5`.
    - **Zero Secret/OTP Leakage**: `OTP_HASH_SECRET` is never logged in any environment; plaintext OTPs are never logged or returned in `production` (console logging is strictly gated to `NODE_ENV !== 'production' && OTP_MODE === 'console'`).
  - `POST /auth/customer/otp/verify`:
    - Protected by IP-based and phone-based rate limiting; atomically checks expiry, lockout, and `attempts < maxAttempts`.
    - Compares `HMAC-SHA256(submittedOtp, OTP_HASH_SECRET)` using `crypto.timingSafeEqual`.
    - On mismatch: atomically increments `attempts` (`$inc: { attempts: 1 }`); if `attempts >= maxAttempts`, sets `lockedUntil = now + 15 min`.
    - On success: deletes `OtpChallenge`, upserts `User`, issues JWT access token (`15m`) + rotating refresh token (`RefreshToken` SHA-256 hash + `familyId`).
- **Delivery Partner Auth**: Phone/email + password verified via `bcryptjs` (cost >= 12); issues JWT access token + rotating refresh token stored in `flutter_secure_storage`.

### 6.2 Admin Browser Authentication (HttpOnly Cookies + CSRF Protection)
- **`admin_web` Token Storage**:
  - **Access Token (`15m` TTL)**: Returned in JSON response body and held **strictly in React memory** (never `localStorage` or `sessionStorage`).
  - **Refresh Token**: Never exposed to JavaScript in the browser. Issued by `POST /auth/admin/login` and rotated by `POST /auth/admin/refresh` via an **`HttpOnly` cookie** (`fb_admin_refresh`) with attributes:
    - `HttpOnly: true` (blocks XSS script access)
    - `Secure: true` in production HTTPS (`COOKIE_SECURE=true`, set `false` only for local `http://localhost` development)
    - `SameSite: "Strict"` (or `"Lax"` if cross-subdomain navigation is needed; `"Strict"` by default for same-origin/proxied deployment)
    - `Path: "/api/v1/auth/admin"` (scopes cookie strictly to admin auth refresh/logout endpoints)
- **CSRF Protection**:
  - On `/auth/admin/login` and `/auth/admin/refresh`, the server generates a cryptographically random CSRF token and sets a non-HttpOnly `XSRF-TOKEN` cookie (`SameSite=Strict`, `Secure` in prod).
  - Axios (`admin_web`) reads `XSRF-TOKEN` and attaches it as the `X-CSRF-Token` header on state-changing/auth-cookie requests (`/auth/admin/refresh`, `/auth/admin/logout`, and admin mutations).
  - Backend `verifyCsrf` middleware validates `X-CSRF-Token` against the `XSRF-TOKEN` cookie using `crypto.timingSafeEqual`, alongside strict `Origin` / `Referer` allowlist validation and `CORS` (`credentials: true`, explicit origin list, never `*`).
- **Refresh Token Reuse Detection**: Applies across all roles (`customer`, `delivery_partner`, `admin`): presenting a previously rotated/revoked token immediately revokes the entire `familyId`.

### 6.3 Order Status State Machine & Concurrency Control

```mermaid
stateDiagram-v2
    [*] --> AWAITING_PAYMENT : Razorpay checkout (reserves stock)
    [*] --> PLACED : COD checkout (deducts stock, payment PENDING)
    AWAITING_PAYMENT --> PLACED : Razorpay payment captured (deducts stock)
    AWAITING_PAYMENT --> CANCELLED : Payment failed / abandoned / TTL expired (releases reservation)
    PLACED --> CONFIRMED : Admin confirms
    PLACED --> CANCELLED : Customer / Admin cancels (restores stock)
    CONFIRMED --> PACKED : Admin packs
    CONFIRMED --> CANCELLED : Customer / Admin cancels (restores stock)
    PACKED --> ASSIGNED : Admin assigns partner (PENDING_ACCEPTANCE)
    PACKED --> CANCELLED : Admin cancels (restores stock)
    ASSIGNED --> ASSIGNED : Partner accepts (ACCEPTED)
    ASSIGNED --> PICKED_UP : Partner picks up (requires ACCEPTED)
    ASSIGNED --> PACKED : Partner rejects (returns to pool)
    ASSIGNED --> CANCELLED : Admin cancels (restores stock)
    PICKED_UP --> OUT_FOR_DELIVERY : Partner starts trip
    OUT_FOR_DELIVERY --> DELIVERED : Partner completes delivery (COD becomes PAID)
    DELIVERED --> [*]
    CANCELLED --> [*]
```

- **Preventing Concurrent Delivery Partner Acceptance**:
  - Admin assignment (`POST /admin/orders/:orderId/assign`) executes inside a MongoDB transaction using a conditional atomic update `{ _id: orderId, status: "PACKED", assignmentStatus: { $in: ["UNASSIGNED", "REJECTED"] } }`, preventing two concurrent admin requests from assigning different partners.
  - Partner acceptance (`POST /delivery/orders/:orderId/respond` with `ACCEPT`) executes inside a MongoDB transaction using `Order.findOneAndUpdate` with filter `{ _id: orderId, deliveryPartnerId: partnerId, status: "ASSIGNED", assignmentStatus: "PENDING_ACCEPTANCE" }` -> `{ $set: { assignmentStatus: "ACCEPTED", acceptedAt: now } }`.
  - MongoDB's document-level write lock ensures only **one** concurrent accept (or reject) succeeds; all competing concurrent requests match `null` and immediately receive `409 Conflict` (`ASSIGNMENT_ALREADY_PROCESSED`).
  - `PICKED_UP` is only permitted when `assignmentStatus === "ACCEPTED"`.

### 6.4 Complete Razorpay & COD Lifecycle (Transactions + Reconciliation)

#### A. Razorpay Checkout, Reservation, Expiry, Failure & Restoration
1. **Checkout & Stock Reservation (`POST /orders`, `paymentMethod: "RAZORPAY"`) — No External Gateway Calls Inside Transactions**:
   - **Step 1 (MongoDB Replica-Set Transaction)**:
     - Checks `idempotencyKey` (`{ userId, idempotencyKey }`) and returns the existing order idempotently if already created.
     - Validates `Cart`, `Address`, `Coupon`, and computes all integer-paise amounts (`subtotalPaise`, `discountPaise`, `deliveryFeePaise`, `taxPaise`, `totalAmountPaise`) server-side.
     - For each item, atomically checks and reserves stock:
       `Product.findOneAndUpdate({ _id: productId, isActive: true, $expr: { $gte: [{ $subtract: ["$stock", "$reservedStock"] }, qty] } }, { $inc: { reservedStock: qty } })`.
       If any item returns `null`, the transaction aborts cleanly (`409 INSUFFICIENT_STOCK`) with zero partial reservations.
     - Creates `Order` with `status: "AWAITING_PAYMENT"`, `paymentStatus: "PENDING"`, `inventoryState: "RESERVED"`, `reservationExpiresAt = now + paymentReservationTtlMinutes` (default `15m`), creates `Payment` (`status: "CREATED"`, `gatewayOrderId: null`), and clears user `Cart`.
     - **Transaction commits before any external HTTP call.**
   - **Step 2 (External Razorpay Order Creation Outside Transaction + Failure Recovery)**:
     - Calls Razorpay `orders.create({ amount: totalAmountPaise, currency: "INR", receipt: order.orderNumber })` **outside** the MongoDB transaction, then updates `Payment.gatewayOrderId` (`status: "GATEWAY_ORDER_CREATED"`).
     - **Gateway Failure Recovery**: If Razorpay API times out or fails, the `Order` remains safely in `AWAITING_PAYMENT` (`Payment.status: "GATEWAY_ORDER_PENDING"`). The client can either retry `POST /payments/razorpay/create-order` (which is idempotent: reuses an existing `gatewayOrderId` or creates one on demand before `reservationExpiresAt`) or cancel (`POST /orders/:orderId/cancel`) to release `reservedStock`; otherwise the background expiry sweeper automatically releases `reservedStock` after TTL.
2. **Payment Success (`POST /payments/razorpay/verify` or `payment.captured` webhook)**:
   - Verifies Razorpay HMAC-SHA256 signature using `crypto.timingSafeEqual`.
   - Inside a MongoDB transaction:
     - Checks `Order.status === "AWAITING_PAYMENT"` and `Payment.status !== "CAPTURED"` (idempotency guard against client-verify + webhook racing).
     - Verifies captured amount equals `Order.pricing.totalAmountPaise` (flags `AMOUNT_MISMATCH` if not).
     - Transitions `Payment.status = "CAPTURED"`, `Order.paymentStatus = "PAID"`, `Order.status = "PLACED"`, clears `reservationExpiresAt`.
     - Converts reservation into permanent stock deduction: `Product.updateOne({ _id }, { $inc: { stock: -qty, reservedStock: -qty, soldCount: qty } })`.
     - Increments `Coupon.usedCount` if coupon applied.
3. **Payment Failure (`POST /payments/razorpay/fail` or `payment.failed` webhook)**:
   - Records `Payment.status = "FAILED"` and `failureReason`.
   - While `now < reservationExpiresAt`, the customer may retry payment (`POST /payments/razorpay/create-order`) on the same `AWAITING_PAYMENT` order, or explicitly abandon checkout (`POST /orders/:orderId/cancel`), which immediately releases `reservedStock` and transitions `Order.status = "CANCELLED"`.
4. **Abandoned Checkout & Reservation Expiry (Background Sweeper)**:
   - Scheduled sweeper runs every 60 seconds, querying `{ status: "AWAITING_PAYMENT", reservationExpiresAt: { $lte: now } }`.
   - For each expired order, inside a MongoDB transaction (re-verifying `status: "AWAITING_PAYMENT"`):
     - Sets `Order.status = "CANCELLED"`, `Order.paymentStatus = "FAILED"`, `Order.cancelReason = "PAYMENT_TIMEOUT"`.
     - Updates open `Payment` documents to `EXPIRED`.
     - Releases reserved stock (`Product.updateOne({ _id }, { $inc: { reservedStock: -qty } })`).
5. **Late Capture / Edge-Case Reconciliation**:
   - If a `payment.captured` webhook arrives *after* the order was already expired/cancelled (`Order.status === "CANCELLED"` and `cancelReason === "PAYMENT_TIMEOUT"`):
     - Does **not** re-deduct released stock or silently ship an expired order.
     - Records `Payment.status = "CAPTURED_AFTER_EXPIRY"`, sets `Order.reconciliationStatus = "NEEDS_REFUND"`, writes an `AuditLog` entry, and alerts admin in the **Reconciliation** dashboard for refund/resolution.
   - A periodic & on-demand reconciliation job queries Razorpay's API for stuck `AWAITING_PAYMENT` / `PENDING` / `NEEDS_REFUND` orders and logs discrepancies in `AuditLog`.

#### B. Duplicate Webhook Idempotency
- Every incoming Razorpay webhook checks `X-Razorpay-Signature` against the raw request body using `crypto.timingSafeEqual`.
- Extracts `X-Razorpay-Event-Id` (or deterministic `event + paymentId + orderId` key) and inserts into `WebhookEvent` (`{ provider: "RAZORPAY", eventId }`).
- Unique index `{ provider: 1, eventId: 1 }` catches duplicate deliveries (`E11000`), returning `200 OK` immediately without re-executing payment or inventory mutations.

#### C. Cash on Delivery (COD) Settlement & Idempotent Stock / Cancellation Lifecycle
1. **Idempotent Checkout (`POST /orders`, `paymentMethod: "COD"`)**:
   - Inside a MongoDB transaction:
     - Checks `{ userId, idempotencyKey }` first; if an order already exists for that key, returns it without deducting stock again.
     - Verifies `availableStock >= qty`, **immediately deducts `Product.stock`** (`$inc: { stock: -qty, soldCount: qty }`), creates `Order` (`status: "PLACED"`, `inventoryState: "DEDUCTED"`, `paymentMethod: "COD"`, `paymentStatus: "PENDING"`), creates `Payment` (`method: "COD"`, `status: "PENDING_COLLECTION"`, `amountPaise`), increments `Coupon.usedCount`, and clears `Cart`.
2. **Idempotent Cancellation, Post-Pack Inspection & Durable Refunds (`POST /orders/:orderId/cancel` / `/admin/orders/:orderId/status`)**:
   - **Pre-packing (`AWAITING_PAYMENT`, `PLACED`, `CONFIRMED`)**: Inside a MongoDB transaction, conditionally transitions `RESERVED -> RELEASED` (releasing `reservedStock`) or `DEDUCTED -> RESTORED` (restoring `Product.stock`), and releases `CouponUsage` (`-> RELEASED`).
   - **Post-packing / Assigned (`PACKED`, `ASSIGNED`, Admin only)**: Groceries may already be packed or chilled, so sellable `Product.stock` is **not** automatically restored. Transitions `Order.status = "CANCELLED"`, `inventoryState = "PENDING_INSPECTION"`, releases `CouponUsage`, and creates an `InventoryInspection` record. Admins inspect and resolve items via `RESTOCK` (increments `Product.stock` + `InventoryAdjustment` `RETURN`) or `WRITE_OFF` (`InventoryAdjustment` `DAMAGE` with zero stock added).
   - **Fulfilled (`PICKED_UP`, `OUT_FOR_DELIVERY`, `DELIVERED`)**: Cancellation forbidden (`400 CANCELLATION_NOT_ALLOWED`).
   - **Durable Refunds (Survives Crashes & Timeouts)**:
     1. Persist `Payment.refunds[]` entry (`status: "REQUESTED"`, unique `idempotencyKey`) and `Order.reconciliationStatus = "REFUND_INITIATED"` inside a MongoDB transaction **before** calling Razorpay.
     2. Outside the transaction, check Razorpay for an existing refund matching `idempotencyKey` before calling `razorpay.payments.refund(...)` so uncertain timeouts never create duplicate refunds.
     3. Transition `Order.reconciliationStatus = "RESOLVED"` and `Order.paymentStatus = "REFUNDED"` only once Razorpay confirms `status === "processed"` (synchronously or via `refund.processed` webhook / reconciliation sweep).
3. **Product-Level GST & Tax Calculation**:
   - Tax-exclusive per-item GST (`Product.gstRateBps`, e.g., `0`, `500`, `1200`, `1800`) computed on `item.lineTotalPaise - item.discountSharePaise` (proportional coupon discount allocation with largest-remainder paise distribution).
   - `deliveryFeePaise` is evaluated on `discountedSubtotalPaise` against `StoreSettings.freeDeliveryThresholdPaise`, with optional `deliveryTaxRateBps` (`Math.round((deliveryFeePaise * deliveryTaxRateBps) / 10000)`).
4. **Fulfillment**: Progresses `PLACED -> CONFIRMED -> PACKED -> ASSIGNED -> PICKED_UP -> OUT_FOR_DELIVERY` with `paymentStatus: "PENDING"`.
5. **Delivery Completion (`PATCH /delivery/orders/:orderId/status` -> `DELIVERED`)**:
   - For `COD` orders, request requires `{ status: "DELIVERED", cashCollectedConfirmed: true }`.
   - Inside a MongoDB transaction:
     - Verifies `deliveryPartnerId === req.user.id` and `Order.status === "OUT_FOR_DELIVERY"`.
     - Sets `Order.status = "DELIVERED"`, `Order.paymentStatus = "PAID"`, `Order.deliveredAt = now`.
     - Updates `Payment.status = "CAPTURED"`, `Payment.collectedByPartnerId = partnerId`, `Payment.verifiedAt = now`.
     - Atomically credits `DeliveryPartner`: `$inc: { completedDeliveries: 1, earningsTotalPaise: order.deliveryFeePayoutPaise, codCashCollectedPaise: order.pricing.totalAmountPaise }`.

---

## 7. Client Applications Architecture

### 7.1 `customer_app` & `delivery_app` (Flutter + Material 3)
- **State Management**: `flutter_riverpod` separating API repositories from UI state.
- **Networking**: `dio` with `AuthInterceptor` queuing concurrent `401` requests during single-flight refresh token rotation + `flutter_secure_storage`.
- **Routing**: `go_router` with auth-bound `refreshListenable`.
- **Configuration**: `--dart-define=API_BASE_URL=...` and `--dart-define=ENV=dev|prod`.
- **Separate Android Application IDs**: `com.freshbasket.customer` and `com.freshbasket.delivery`.
- **Money Display**: Backend returns integer paise; Flutter formatters convert `amountPaise / 100` to `₹` currency strings only at display time.

### 7.2 `admin_web` (React + TypeScript + Vite + Tailwind CSS)
- **Auth & Security**: In-memory access token, `HttpOnly` refresh cookie (`withCredentials: true`), `X-CSRF-Token` header on cookie/mutating requests, Axios 401 refresh interceptor.
- **Modules**: Dashboard analytics, Product/Category/Inventory CRUD, Order dispatch & lifecycle, Customer & Delivery Partner management, Coupons, Banners, Notifications broadcast, **Reconciliation**, **Audit Logs**, Sales Reports, and Store Settings.

---

## 8. Free Local Development & Integration Strategy

| Capability | Production Service | Free Local / Dev Mode |
| :--- | :--- | :--- |
| **Database** | MongoDB Atlas (M0 Free) / RS Cluster | Atlas M0 Free Tier (3-node RS) or local `mongod --replSet rs0`; `MongoMemoryReplSet` for automated tests |
| **Image Storage** | Cloudinary (Free 25GB plan) | Multer validation (MIME + size <= 5MB) -> Cloudinary if keys present, else local `/uploads` static serving |
| **Push Notifications** | Firebase Cloud Messaging (Free) | `firebase-admin` if service account JSON present, else persisted in `Notification` + `NotificationReceipt` + console log |
| **Online Payments** | Razorpay (Test/Live keys) | Razorpay Test Mode keys; COD works out-of-the-box |
| **OTP Delivery** | SMS Provider | Console OTP adapter in `development` mode |
| **Maps & Navigation** | Google Maps SDK / Directions | Manual address entry works out-of-the-box without Google Maps credentials; `geolocator` + optional Google Maps picker + free OpenStreetMap/Google Maps deep-link URLs |

---

## 9. Environment & Toolchain Notes (Observed Workspace)
- **OS**: Windows (PowerShell 5.1; use `npm.cmd` due to script execution policy on `npm.ps1`).
- **Node.js**: `v26.14.0` (`npm 11.21.3`) available.
- **Flutter / Dart**: `Flutter 3.50.2` / `Dart 3.14.2` available.
- **Java / Android SDK / Local MongoDB**: `flutter doctor` verified Flutter 3.50.2 is ready, while the Android toolchain (`cmdline-tools`, `ANDROID_HOME`, and JDK) must be configured before Phase 10 APK builds. `mongod` and `docker` are not in `PATH`, so local development will use MongoDB Atlas M0 free tier (replica set) or a local MongoDB replica-set install, while automated tests run against `MongoMemoryReplSet`.

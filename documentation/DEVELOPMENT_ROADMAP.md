# Development Roadmap — Grocery Delivery Platform

This roadmap breaks delivery into **10 structured phases** following strict quality gates: compile/lint checks, automated tests against a MongoDB Replica Set (`MongoMemoryReplSet`) after major phases, zero hardcoded secrets, integer-paise money handling, and incremental module-by-module verification.

---

## Pre-Phase Gate (Current Step)
- [x] Inspect workspace and local toolchains (`Node v26.14.0`, `npm.cmd 11.21.3`, `Flutter 3.50.2`, `Dart 3.14.2`, `Git 2.56.1`)
- [x] Create monorepo directory structure (`customer_app`, `delivery_app`, `admin_web`, `backend`, `documentation`)
- [x] Update `documentation/ARCHITECTURE.md`
- [x] Update `documentation/DEVELOPMENT_ROADMAP.md`
- [x] Update `documentation/API_SPECIFICATION.md`
- [x] User approval of updated Architecture, Roadmap & API Specification

---

## Phase 1: Backend Initialization, Replica-Set Database Connection & Health Check *(Completed)*
**Goal**: Establish a rock-solid Node.js + Express foundation with strict configuration, logging, security middleware, and MongoDB Replica Set connectivity.
- Initialize `backend/package.json` with Express, Mongoose, Helmet, CORS, cookie-parser, rate-limiter, Zod/Joi, dotenv, and Jest + Supertest + `mongodb-memory-server` (`MongoMemoryReplSet`) for transaction tests.
- Create `.env.example` (never commit `.env`), `.gitignore`, and fail-fast environment config loader (including `COOKIE_SECURE`, `OTP_HASH_SECRET`, `PAYMENT_RESERVATION_TTL_MINUTES`).
- Implement `ApiError`, `ApiResponse`, integer-paise money utilities, centralized error handler, and async route wrapper.
- Implement MongoDB connection manager verifying Replica Set transaction support (`session.withTransaction`) with graceful shutdown.
- Implement `GET /api/v1/health` (service uptime, DB connection status, replica-set readiness, environment mode).
- **Exit Criteria**: Server boots cleanly, `/api/v1/health` returns `200 OK`, and Phase 1 smoke tests pass on `MongoMemoryReplSet`.

## Phase 2: Authentication, `OtpChallenge`, Cookie/CSRF Security, Roles & Permissions *(Completed)*
**Goal**: Secure multi-role authentication with `OtpChallenge`, rotating refresh tokens, and `HttpOnly` cookie + CSRF auth for `admin_web`.
- Implement Mongoose models: `User`, `OtpChallenge` (hashed OTP, TTL expiry, 60s resend cooldown, 5-attempt cap + lockout), `DeliveryPartner`, `Admin`, `RefreshToken`, `Address`, `AuditLog`.
- Implement Customer Phone + OTP request/verify endpoints backed by `OtpChallenge` and dev console OTP adapter.
- Implement Delivery Partner login (`bcryptjs`, JSON refresh rotation for mobile).
- Implement Admin browser auth: `POST /auth/admin/login`, `POST /auth/admin/refresh`, `POST /auth/admin/logout` using `HttpOnly`, `Secure`, `SameSite` refresh cookies + `XSRF-TOKEN` / `X-CSRF-Token` CSRF protection + `Origin` validation.
- Implement Refresh Token Rotation with SHA-256 token hashing and reuse detection (family revocation) across all roles.
- Implement RBAC middleware (`authenticate`, `authorize('customer' | 'delivery_partner' | 'admin')`) and audit logging helper.
- Implement Customer profile, FCM token registration, and Address CRUD endpoints.
- Implement idempotent seed script for initial Admin account and `StoreSettings`.
- **Exit Criteria**: Auth integration tests cover `OtpChallenge` cooldown/lockout, password login, token rotation, reuse revocation, admin cookie+CSRF checks, and RBAC denial (`403`).

## Phase 3: Product Catalog, Categories, Inventory & Search APIs *(Completed)*
**Goal**: Complete grocery catalog (integer paise pricing & `reservedStock`), search, filtering, pagination, banners, and image upload pipeline.
- Implement Mongoose models: `Category`, `Product` (`pricePaise`, `discountPricePaise`, `stock`, `reservedStock`), `Banner`.
- Seed all 12 required grocery categories (Fruits, Vegetables, Dairy, Milk and eggs, Bakery, Rice and grains, Pulses, Snacks, Beverages, Personal care, Household essentials, Frozen foods) and sample products.
- Implement image upload middleware (Multer MIME/size validation) + Cloudinary/local storage adapter.
- Implement public catalog endpoints: categories, home feed (banners, popular, best sellers, recommended, recently purchased), product search/filter/sort/pagination, product details.
- Implement customer Wishlist toggle/list endpoints.
- Implement Admin CRUD endpoints for categories, products, stock adjustments, and banners with `AuditLog` entries.
- **Exit Criteria**: Catalog, search, pagination, wishlist, and admin CRUD + audit tests pass.

## Phase 4: Customer Flutter Application (`customer_app`) *(Completed — Core Auth, Catalog, Profile & Addresses)*
**Goal**: Build a polished, responsive Material 3 Flutter Android app (fresh green & white design) wired to the live backend.
- Initialize Flutter project with `applicationId`: `com.freshbasket.customer`, Material 3 theme, Riverpod, Dio (with `flutter_secure_storage` & refresh token interceptor), GoRouter, and integer-paise currency formatting.
- Build Auth flow: Phone entry, OTP verification (showing cooldown timer), session persistence, logout.
- Build Home Screen: Delivery location selector, search bar, FreshBasket promotional hero card, category horizontal browser, Featured, Popular, and Fresh Arrivals sections (powered by `/categories` and `/products`; `/banners` & `/home` pending backend).
- Build Catalog & Product Details: Multi-image gallery, price & discount badge, available stock (`availableStock`), unit info, search, category/price/availability filters, sorting, and pagination.
- Build Profile, Address management (supporting both manual address entry without API keys and optional GPS/Google Maps coordinates), Support, Privacy Policy, and Terms & Conditions screens.
- Deferred to Phase 5 / Phase 8 once backend endpoints are implemented: Wishlist (`/users/wishlist`), Notifications (`/notifications`), Cart/Coupons/Checkout/Orders (`/cart`, `/orders`, `/payments`).
- Implement shimmer loading states, empty states, error/retry states, and smooth transitions.
- **Exit Criteria**: `flutter analyze` and widget tests pass with zero errors; app flows run end-to-end against local backend.

## Phase 5: Cart, Coupons, Transactional Checkout, Razorpay Lifecycle & Reconciliation *(Completed)*
**Goal**: End-to-end ACID transactional cart, coupon engine, Razorpay reservation/expiry/failure/success lifecycle, COD checkout, duplicate webhook protection, and reconciliation.
- Backend: Implement `Cart`, `Coupon`, `Order`, `Payment`, `WebhookEvent`, and `StoreSettings` models (all amounts in integer paise).
- Backend: Implement Cart CRUD + coupon application + delivery charge calculation.
- Backend: Implement MongoDB Replica-Set transactional `POST /orders` (idempotent via `Idempotency-Key` and `inventoryState`):
  - `COD`: immediately deducts `Product.stock`, creates `Order` (`PLACED`, `inventoryState: DEDUCTED`, `paymentStatus: PENDING`) and `Payment` (`PENDING_COLLECTION`).
  - `RAZORPAY`: reserves `Product.reservedStock`, creates `Order` (`AWAITING_PAYMENT`, `inventoryState: RESERVED`, `reservationExpiresAt`) and `Payment` (`CREATED`) inside the transaction, then invokes Razorpay gateway order creation **outside** the transaction with idempotent retry/recovery via `/payments/razorpay/create-order`.
- Backend: Implement Razorpay verification (`POST /payments/razorpay/verify`), failure reporting (`POST /payments/razorpay/fail`), idempotent checkout abandonment & order cancellation (`POST /orders/:orderId/cancel` restoring stock at most once), raw-body verified webhooks (`WebhookEvent` duplicate prevention), and background reservation expiry sweeper releasing `reservedStock`.
- Backend: Implement late-capture/mismatch reconciliation service (`NEEDS_REFUND`, `AMOUNT_MISMATCH`) + Admin reconciliation & audit logging + Admin coupon CRUD.
- `customer_app`: Implement Cart screen, Coupon selector/apply, Checkout (Address picker/add, delivery instructions, COD & Razorpay integration with retry/abandon handling), Order History, Live Order Status, Order Tracking, and Reorder.
- **Exit Criteria**: `MongoMemoryReplSet` tests verify atomic stock reservation, expiry restoration, duplicate webhook idempotency, late-capture flagging, concurrent checkout stock protection, and cancellation restoration.

## Phase 6: Delivery Flutter Application (`delivery_app`) & Concurrent-Safe Dispatch APIs — COMPLETED
**Goal**: Dedicated Flutter Android app for delivery partners and race-free server-side dispatch workflow.
- Backend: Implemented Delivery Partner endpoints (`/delivery/*`), Admin Dispatch, COD Deposit Reconciliation & Payout APIs (`/admin/delivery-partners/*`, `/admin/orders/:orderId/assign`, `/admin/notifications/broadcast`), Notification endpoints (`/notifications/*`), HKDF-SHA256 + AES-256-GCM delivery OTP encryption & regeneration (`POST /orders/:orderId/delivery-otp/regenerate`), capacity-checked atomic assignment (`maxActiveDeliveries`), explicit COD accounting (`Payment.status = "COLLECTED"`, `CodCollection`, `CodDeposit`), idempotent `DeliverySettlement` + `DeliveryPayout`, and privacy-gated customer `tracking`.
- Initialized `delivery_app` Flutter project with `applicationId`: `com.freshbasket.delivery`, Material 3 theme, Riverpod, Dio, GoRouter, integer-paise formatting.
- Built Delivery Auth, Active Assignments dashboard (availability toggle, capacity badge, Accept/Reject), Order Detail view (`url_launcher` Google Maps & `tel:` call, status progression, OTP + COD cash-collected verification), Delivery History, Earnings & COD Ledger dashboard, and Profile; updated `customer_app` with active partner tracking & delivery OTP display/regeneration.
- **Exit Criteria Met**: Backend Jest suite (`8/8` suites, `37/37` tests), `delivery_app` (`flutter analyze --no-fatal-infos` + `4/4` tests), and `customer_app` (`flutter analyze --no-fatal-infos` + `7/7` tests) all pass.

## Phase 7: Admin Web Dashboard (`admin_web`) — COMPLETED
**Goal**: Full-featured responsive React + TypeScript + Vite + Tailwind CSS management console with cookie+CSRF auth.
- Backend: Added `GET /admin/dashboard` (integer-paise gross sales, refunds, net revenue in `Asia/Kolkata`), `GET /admin/customers`, `GET /admin/customers/:customerId`, `PATCH /admin/customers/:customerId/status` (revokes customer refresh tokens on deactivation while preserving existing orders + `AuditLog`), and read-only `GET /admin/audit-logs`.
- Initialized `admin_web` with Vite, React, TypeScript, Tailwind CSS v4, React Router, Axios (`withCredentials: true`, in-memory `accessToken`, `XSRF-TOKEN` -> `X-CSRF-Token`, single-flight 401 refresh queue), and Vitest + Testing Library.
- Implemented all 12 admin modules: Login, Dashboard Overview, Products, Categories, Inventory & History, Orders & Dispatch, Delivery Partners, COD Cash Reconciliation, Delivery Payouts, Customers & Order History, and Admin Profile & Audit Logs.
- **Exit Criteria Met**: Backend Jest suite (`9/9` suites, `39/39` tests), `admin_web` Vitest (`4/4` tests), and `tsc -b && vite build` all pass cleanly.

## Phase 8: Notifications (`NotificationReceipt`), Push (FCM), Maps & Integrations — COMPLETED
**Goal**: Independent per-recipient notification tracking, at-least-once FCM outbox push notifications, Google Maps tracking/geocoding with manual fallback, and Cloudinary verified media uploads.
- Backend: Implemented `NotificationOutbox` + `fcmOutboxWorker` (at-least-once delivery with `PROCESSING` lease recovery, bounded exponential backoff, invalid-token pruning, and `eventKey` deduplication), `DELETE /users/fcm-token` & `DELETE /delivery/fcm-token`, `MediaAsset` + signed Cloudinary upload (`POST /admin/uploads/signature`), actual Cloudinary metadata verification (`POST /admin/uploads/verify`), registry-checked deletion (`DELETE /admin/uploads`), `cleanupAbandonedUploads`, privacy-enforced `PATCH /delivery/location`, and `GET /maps/geocode` & `GET /maps/reverse-geocode` proxy.
- `customer_app`: Added `NotificationsScreen`, FCM token sync/unregister, foreground GPS address fill with permission-denied/offline manual fallback, and active partner tracking + OTP UI.
- `delivery_app`: Added `DeliveryNotificationsScreen`, FCM token sync/unregister, and privacy-gated `LocationTrackingService` (active only while online or active deliveries > 0; separate foreground/background permissions).
- `admin_web`: Integrated signed & verified Cloudinary `ImageUploader` into `ProductsPage` with MIME/5 MB validation and old-asset cleanup.
- **Exit Criteria Met**: Backend Jest (`10/10` suites, `42/42` tests), `customer_app` (`flutter analyze` + `7/7` tests), `delivery_app` (`flutter analyze` + `5/5` tests), and `admin_web` (`5/5` Vitest + `tsc -b && vite build`) all pass.

## Phase 9: End-to-End Testing, Security Audit & Bug Fixing — COMPLETED
**Goal**: Harden security, verify all user journeys, and eliminate bugs.
- Bug fixes applied: Removed a duplicate `CANCELLED` notification call inside `regenerateDeliveryOtp` in `order.service.js`; added Razorpay payment-capture `PLACED` notification in `payment.service.js`; added `ACCEPT` notification to customer in `delivery.service.js`; added idempotent `eventKey`s across all order/delivery/admin notifications; wired `fcmOutboxWorker` and `cleanupAbandonedUploads` into `server.js` with graceful shutdown cleanup.
- Added `backend/tests/phase9.e2e_security.test.js` covering full multi-actor Razorpay E2E flow, notification lifecycle coverage, RBAC/IDOR isolation, role-spoofing protection, and admin CSRF/Origin validation.
- **Exit Criteria Met**: All automated tests and builds pass (`backend`: `11/11` suites / `44/44` tests; `customer_app`: `7/7` + analyzer; `delivery_app`: `5/5` + analyzer; `admin_web`: `5/5` Vitest + `tsc -b && vite build`).

## Phase 10: Android Release APK Generation & Deployment Docs — PREPARED (AWAITING KEYSTORE & CMDLINE-TOOLS)
**Goal**: Produce separate signed/configured release APKs and complete setup/deployment guides.
- Host tooling: Configured Flutter `jdk-dir` to `C:\Program Files\Android\Android Studio\jbr`; verified `platforms/android-37.0` and `build-tools/36.0.0`. Host still requires `Android SDK Command-line Tools (latest)` + `flutter doctor --android-licenses`.
- Release signing & manifests: Configured `customer_app` (`com.freshbasket.customer`, label `FreshBasket`) and `delivery_app` (`com.freshbasket.delivery`, label `FreshBasket Delivery`) with `key.properties.example`, fail-fast release signing validation (never silently signs release APKs with debug keys), least-privilege permissions, `GOOGLE_MAPS_API_KEY` manifest placeholder, and HTTPS/non-localhost `AppConfig` validation in `ENV=prod`.
- Production blocker documented: `OTP_MODE=provider` requires a real SMS gateway adapter tested in staging before public production release; initial staging APKs should use staging HTTPS + Razorpay test keys (Firebase optional for staging).
- Build separate release APKs:
  - `customer_app/build/app/outputs/flutter-apk/app-release.apk` (`com.freshbasket.customer`)
  - `delivery_app/build/app/outputs/flutter-apk/app-release.apk` (`com.freshbasket.delivery`)
- Update `README.md` and `documentation/` with complete local dev, testing, environment variables, and production deployment instructions.
- **Exit Criteria**: Both release APKs build cleanly and pass verification checks.

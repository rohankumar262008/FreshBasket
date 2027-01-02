# FreshBasket – Grocery Delivery Application

**FreshBasket** is a full-stack grocery delivery platform consisting of a shared **Node.js / Express.js / MongoDB** REST API backend, two **Flutter** Android mobile applications (**Customer App** and **Delivery Partner App**), and a **React + TypeScript + Vite** **Admin Web Dashboard**.

Repository: [https://github.com/rohankumar262008/FreshBasket](https://github.com/rohankumar262008/FreshBasket)

---

##  Application Screenshots

### Customer Mobile App

| Home | Categories | Products | Cart |
|---|---|---|---|
| <img src="FreshBasket-Screenshots/customer-home.png" width="180"> | <img src="FreshBasket-Screenshots/customer-categories.png" width="180"> | <img src="FreshBasket-Screenshots/customer-products.png" width="180"> | <img src="FreshBasket-Screenshots/customer-cart.png" width="180"> |

### Delivery Partner Mobile App

| Assigned Deliveries |
|---|
| <img src="FreshBasket-Screenshots/delivery-assigned.png" width="220"> |

### Admin Web Dashboard

| Dashboard | Products |
|---|---|
| <img src="FreshBasket-Screenshots/admin-dashboard.png" width="400"> | <img src="FreshBasket-Screenshots/admin-products.png" width="400"> |

| Categories | Orders |
|---|---|
| <img src="FreshBasket-Screenshots/admin-categories.png" width="400"> | <img src="FreshBasket-Screenshots/admin-orders.png" width="400"> |

---

---

## 1. Project Overview & Objectives

FreshBasket is designed to support an end-to-end local grocery ordering, inventory, dispatch, and delivery workflow:

- **Customers** browse categories and products, manage a persistent server-synced cart, apply coupons, save delivery addresses (with optional GPS pin + reverse geocoding), place Cash on Delivery (COD) or online orders, track live delivery status, and verify delivery using a 6-digit OTP.
- **Delivery Partners** authenticate securely, toggle availability, accept or reject assigned orders, update delivery stages (`PICKED_UP`, `OUT_FOR_DELIVERY`, `DELIVERED`), verify customer delivery OTPs, confirm COD cash collection, and track earnings and payouts.
- **Administrators** manage categories, products, and stock adjustments (with an immutable inventory audit ledger), process and assign orders, manage delivery partners, reconcile COD deposits and partner payouts, review customers, and broadcast notifications.

---

## 2. Main Features

### Customer Mobile Application (`customer_app`)
- **Authentication & Session Persistence**: Mobile number + 6-digit OTP authentication (`POST /auth/customer/otp/request`, `POST /auth/customer/otp/verify`), JWT access + rotating refresh tokens stored in `flutter_secure_storage`, and resilient session restoration on app restart.
- **Profile & Photo Upload**: View and edit profile details (name, email) and upload/preview/remove a profile avatar backed by signed Cloudinary uploads.
- **Grocery Browsing & Product Details**: Home feed (featured, popular, and latest products), category browsing, search/filtering, stock availability indicators, and detailed product pages.
- **Shopping Cart & Checkout**: Server-synced cart with quantity updates, coupon application, itemized pricing/GST breakdown, and a 3-step checkout flow.
- **Customer Address & Location Management**: Multiple saved delivery addresses, default address selection, optional GPS coordinate capture via `geolocator`, and reverse geocoding via the backend `/maps/reverse-geocode` endpoint.
- **Cash on Delivery (COD)**: Fully supported end-to-end with atomic stock deduction at order placement and cash collection confirmation upon delivery.
- **Online Payment Integration (Razorpay)**: Code-level integration (`razorpay_flutter` on mobile + Razorpay order creation, HMAC signature verification, server-to-server capture check, and webhook handling on the backend) is implemented. **Live payment activation is pending**: online payment methods remain disabled in the UI until `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` are configured.
- **Order Tracking & Delivery OTP**: Live order status timeline, assigned delivery partner summary, customer-initiated order cancellation (prior to packing/dispatch) with automatic stock/coupon release, reorder-to-cart, and 6-digit delivery OTP display/regeneration while `OUT_FOR_DELIVERY`.

### Delivery Partner Mobile Application (`delivery_app`)
- **Partner Authentication**: Phone/identifier + password login with JWT + rotating refresh tokens stored in `flutter_secure_storage`.
- **Availability & Location Updates**: Toggle online/offline status and send GPS location updates while online or on an active delivery.
- **Assignment & Fulfillment Workflow**: Accept or reject `ASSIGNED` orders, advance statuses (`PICKED_UP` -> `OUT_FOR_DELIVERY` -> `DELIVERED`), verify the customer's 6-digit delivery OTP, and confirm COD cash collection.
- **Delivery History, Earnings & Notifications**: View completed deliveries, daily/weekly/monthly earnings, pending COD deposits, payout history, and in-app notifications.

### Admin Web Dashboard (`admin_web`)
- **Secure Admin Authentication**: Cookie-based refresh sessions (`httpOnly`) paired with double-submit CSRF (`XSRF-TOKEN` / `X-CSRF-Token`) protection and strict CORS allowlisting.
- **Product, Category & Inventory Management**: Create/edit/toggle categories and products, upload product/category images, perform manual stock adjustments (`RESTOCK`, `DEDUCTION`, `CORRECTION`, `DAMAGE`, `RETURN`) with mandatory reasons, and inspect stock adjustment history.
- **Order & Delivery Partner Management**: Advance order statuses (`CONFIRMED`, `PACKED`), assign orders to verified/available delivery partners with capacity checks, cancel orders, resolve post-pack inventory inspections, and create/verify/manage delivery partners.
- **COD Reconciliation & Payouts**: Track partner COD cash collected vs. deposited, record hub COD deposits, and process delivery partner payouts idempotently.
- **Customer Management & Notifications**: View customer records and broadcast announcements to customers, delivery partners, or all users.

---

## 3. Technology Stack

| Layer | Technologies |
|---|---|
| **Mobile Apps (`customer_app`, `delivery_app`)** | Flutter, Dart, Riverpod (`flutter_riverpod`), GoRouter (`go_router`), Dio, `flutter_secure_storage`, `geolocator`, `google_maps_flutter`, `razorpay_flutter`, `image_picker`, `firebase_core`, `firebase_messaging` |
| **Admin Dashboard (`admin_web`)** | React 18, TypeScript, Vite, Tailwind CSS, React Router, Axios, Lucide React, Vitest, Testing Library |
| **Backend API (`backend`)** | Node.js (>= 22), Express.js 5, Zod (request validation), Helmet, CORS, `express-rate-limit`, `bcryptjs`, `jsonwebtoken`, `cookie-parser`, Jest, Supertest |
| **Database** | MongoDB (Replica Set required for ACID multi-document transactions), Mongoose 9 |
| **Media Storage** | Cloudinary (signed uploads + server-side asset verification) |
| **Push Notifications** | Firebase Cloud Messaging (`firebase-admin` + transactional `NotificationOutbox` worker) |
| **Geocoding** | OpenStreetMap Nominatim (with rate limiting & in-memory caching) or Google Maps Geocoding (`GEOCODING_PROVIDER`) |
| **Payments** | Razorpay (server-side order/verify/webhook integration; live activation pending) |

---

## 4. Project Folder Structure

```text
grocery_delivery/
├── admin_web/                  # React + TypeScript + Vite admin dashboard
│   ├── src/
│   │   ├── components/
│   │   ├── config/             # Environment config (VITE_API_BASE_URL)
│   │   ├── context/
│   │   ├── lib/                # Axios client, CSRF handling, shared types
│   │   ├── pages/              # Dashboard, Products, Categories, Inventory, Orders,
│   │   │                       # DeliveryPartners, CodReconciliation, Payouts, Customers, Profile, Login
│   │   └── test/               # Vitest unit/component tests
│   ├── .env.example
│   └── package.json
├── backend/                    # Node.js + Express + MongoDB REST API
│   ├── src/
│   │   ├── config/             # Env validation, database/replica-set, structured logger
│   │   ├── controllers/        # Route handlers
│   │   ├── integrations/       # Cloudinary, FCM, Geocoding, OTP, Razorpay providers
│   │   ├── jobs/               # Reservation sweeper & FCM outbox worker
│   │   ├── middlewares/        # Auth, RBAC, CSRF, rate limiter, error handler, requestId
│   │   ├── models/             # Mongoose schemas (User, Product, Order, Payment, CodCollection, etc.)
│   │   ├── routes/             # Versioned /api/v1/* Express routers
│   │   ├── seeds/              # Initial seed script
│   │   ├── services/           # Business logic & ACID transaction orchestration
│   │   ├── utils/              # ApiError, ApiResponse, crypto helpers
│   │   └── validators/         # Zod validation schemas
│   ├── tests/                  # Jest + Supertest + mongodb-memory-server suites
│   ├── .env.example
│   └── package.json
├── customer_app/               # Flutter Android app (com.freshbasket.customer)
│   ├── android/                # Gradle & signing configuration (key.properties.example)
│   ├── lib/
│   │   ├── core/               # AppConfig, ApiClient, TokenStorage, GoRouter, theme
│   │   ├── features/           # auth, cart, catalog, notifications, orders, profile
│   │   └── shared/             # Reusable state and product widgets
│   ├── test/                   # Flutter unit & widget tests
│   ├── .env.example
│   └── pubspec.yaml
├── delivery_app/               # Flutter Android app (com.freshbasket.delivery)
│   ├── android/                # Gradle & signing configuration (key.properties.example)
│   ├── lib/
│   │   ├── core/               # AppConfig, ApiClient, TokenStorage, GoRouter, theme
│   │   ├── features/           # auth, deliveries, notifications, profile
│   │   └── shared/
│   ├── test/
│   └── pubspec.yaml
├── documentation/              # Architecture, Roadmap, and REST API Specification
│   ├── API_SPECIFICATION.md
│   ├── ARCHITECTURE.md
│   └── DEVELOPMENT_ROADMAP.md
├── .gitignore
└── README.md
```

---

## 5. System Architecture

```text
+-----------------------+   +------------------------+   +----------------------+
|  customer_app         |   |  delivery_app          |   |  admin_web           |
|  (Flutter Android)    |   |  (Flutter Android)     |   |  (React + Vite TS)   |
|  JWT + Refresh Token  |   |  JWT + Refresh Token   |   |  HttpOnly Cookie +   |
|  (Secure Storage)     |   |  (Secure Storage)      |   |  XSRF-TOKEN CSRF     |
+-----------+-----------+   +-----------+------------+   +----------+-----------+
            |                           |                           |
            +---------------------------+---------------------------+
                                        | HTTPS / REST (/api/v1)
                                        v
                        +-------------------------------+
                        |  backend (Node.js / Express)  |
                        |  Helmet, CORS, Rate Limiters, |
                        |  Zod Validation, RBAC, Logger |
                        +--+----+-------+-------+----+--+
                           |    |       |       |    |
         +-----------------+    |       |       |    +------------------+
         v                      v       v       v                       v
+-----------------+  +----------+--+ +--+----------+ +------------+  +--+--------------+
| MongoDB         |  | Cloudinary  | | Razorpay    | | Firebase   |  | Nominatim /     |
| (Replica Set    |  | (Signed     | | (Verify &   | | Admin SDK  |  | Google Maps     |
|  ACID Txns)     |  |  Uploads)   | |  Webhooks)  | | (FCM Push) |  | (Reverse Geo)   |
+-----------------+  +-------------+ +-------------+ +------------+  +-----------------+
```

Key architectural guarantees in the codebase:
- **ACID Transactions**: Order placement, stock reservation/deduction, coupon usage, cancellation, delivery completion, COD deposit, and partner payouts run inside MongoDB Replica Set transactions (`runInTransaction`).
- **Background Workers**:
  - `reservationSweeper.js` expires unpaid `AWAITING_PAYMENT` Razorpay orders after `PAYMENT_RESERVATION_TTL_MINUTES` and releases `reservedStock` and coupon reservations.
  - `fcmOutboxWorker.js` processes `NotificationOutbox` records with retry backoff outside database transactions.
  - `cleanupAbandonedUploads` removes unverified uploaded media assets.

---

## 6. Installation & Local Setup

### Prerequisites
- **Node.js** `>= 22.0.0` and `npm`
- **MongoDB** (local Replica Set `rs0` or MongoDB Atlas cluster with replica set support)
- **Flutter SDK** (compatible with Dart `^3.14.2`) and Android Studio / Android SDK for mobile apps

### 1. Clone the Repository
```bash
git clone https://github.com/rohankumar262008/FreshBasket.git
cd FreshBasket
```

### 2. Install Dependencies
```bash
# Backend
cd backend && npm install

# Admin Web
cd ../admin_web && npm install

# Customer App
cd ../customer_app && flutter pub get

# Delivery App
cd ../delivery_app && flutter pub get
```

---

## 7. Environment Variable Setup

Never commit `.env`, `key.properties`, keystores (`.jks`/`.p12`), or Firebase service account files. Use the tracked `.env.example` templates:

### Backend (`backend/.env.example` -> `backend/.env`)
```bash
cp backend/.env.example backend/.env
```

| Variable | Purpose | Local Dev Default / Notes |
|---|---|---|
| `NODE_ENV` | Runtime mode (`development`, `test`, `staging`, `production`) | `development` |
| `PORT` | HTTP server port | `5000` |
| `API_PREFIX` | Base API path prefix | `/api/v1` |
| `TRUST_PROXY` | Enable behind reverse proxy (e.g., Render) | `false` (set `true` behind proxy) |
| `MONGODB_URI` | MongoDB connection URI (Replica Set required) | `mongodb://127.0.0.1:27017/freshbasket?replicaSet=rs0` |
| `REQUIRE_REPLICA_SET` | Enforce MongoDB transaction support | `true` |
| `CORS_ORIGINS` | Comma-separated allowed browser origins (`*` rejected) | `http://localhost:5173,http://127.0.0.1:5173` |
| `JWT_ACCESS_SECRET` / `JWT_REFRESH_SECRET` | 32+ char random secrets for JWT signing | Replace placeholder values |
| `JWT_ACCESS_EXPIRES_IN` / `JWT_REFRESH_EXPIRES_DAYS` | Token lifetimes | `15m` / `30` |
| `COOKIE_SECURE` / `COOKIE_SAME_SITE` | Admin refresh cookie settings | `false` (local HTTP) / `strict`; set `true` in prod |
| `OTP_HASH_SECRET` / `OTP_MODE` | OTP HMAC secret & delivery mode (`console` in dev/staging only) | `console` (forbidden in `production`) |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Signed image uploads | Optional in local dev |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | Razorpay payment gateway & webhook verification | Optional; leave blank until activated |
| `FIREBASE_SERVICE_ACCOUNT_PATH` | Path to Firebase Admin SDK JSON | Optional; falls back to console no-op when unset |
| `GEOCODING_PROVIDER` | `disabled`, `nominatim`, or `google` | `disabled` |
| `NOMINATIM_USER_AGENT` | Real app name + contact URL/email when using `nominatim` | Required if `GEOCODING_PROVIDER=nominatim` |

### Admin Web (`admin_web/.env.example` -> `admin_web/.env.local`)
```bash
cp admin_web/.env.example admin_web/.env.local
```
- `VITE_API_BASE_URL`: Backend API URL (e.g., `http://localhost:5000/api/v1` or `/api/v1` when using Vite dev proxy).

### Flutter Apps (`customer_app` & `delivery_app`)
See `customer_app/.env.example` for the `--dart-define` keys passed at build/run time:
- `API_BASE_URL` (defaults to `http://10.0.2.2:5000/api/v1` for Android emulator)
- `ENV` (`dev`, `staging`, or `prod`; `prod` enforces `https://` and rejects `localhost`/`127.0.0.1`/`10.0.2.2`)
- `GOOGLE_MAPS_API_KEY` (optional)
- `RAZORPAY_KEY_ID` (`customer_app` only; online payments remain disabled in UI when empty)

For Android release builds, copy `android/key.properties.example` to `android/key.properties` in each Flutter app and configure your local keystore path and credentials locally (never commit `key.properties` or `.jks` files).

---

## 8. Running Each Component Locally

### Backend API
```bash
cd backend
npm run seed    # Optional: seed initial data
npm run dev     # Starts server with --watch on http://localhost:5000
npm test        # Run Jest + Supertest suite
```

### Admin Web Dashboard
```bash
cd admin_web
npm run dev     # Starts Vite dev server on http://localhost:5173
npm test        # Run Vitest suite
npm run build   # TypeScript check + Vite production build
```

### Customer App (`customer_app`)
```bash
cd customer_app
flutter run --dart-define=API_BASE_URL=http://10.0.2.2:5000/api/v1 --dart-define=ENV=dev
flutter analyze
flutter test
```

### Delivery Partner App (`delivery_app`)
```bash
cd delivery_app
flutter run --dart-define=API_BASE_URL=http://10.0.2.2:5000/api/v1 --dart-define=ENV=dev
flutter analyze
flutter test
```

---

## 9. API & Deployment Information

- **API Base Prefix**: `/api/v1`
- **Health Endpoint**: `GET /api/v1/health` (verifies MongoDB connectivity and replica-set transaction readiness).
- **Route Modules** (`backend/src/routes/`): `auth`, `users`, `categories`, `products`, `inventory`, `cart`, `coupons`, `orders`, `payments`, `maps`, `notifications`, `delivery`, `admin/overview`, `admin/uploads`, `admin` (dispatch & reconciliation).
- **Detailed API Reference**: See [`documentation/API_SPECIFICATION.md`](documentation/API_SPECIFICATION.md) and [`documentation/ARCHITECTURE.md`](documentation/ARCHITECTURE.md).
- **Deployment Notes**:
  - **Backend**: Standard Node.js (`>= 22`) Express service (`npm start`), designed for HTTPS deployment behind a reverse proxy (`TRUST_PROXY=true`, `COOKIE_SECURE=true`, explicit `CORS_ORIGINS`, MongoDB Atlas replica set).
  - **Admin Web**: Static SPA bundle (`npm run build` -> `dist/`) requiring `VITE_API_BASE_URL` set at build time.
  - **Mobile Apps**: Android APK/AAB builds with `--dart-define=ENV=prod` and an HTTPS `API_BASE_URL`.

---

## 10. Current Project Status & Known Limitations

- **Core Platform**: Customer, Delivery Partner, Admin Web, and Backend flows are implemented with automated tests in each module.
- **OTP / SMS Delivery**: Only `OTP_MODE=console` (for development and controlled staging) is implemented in `backend/src/integrations/otpProvider.js`. External SMS gateway integration (e.g., MSG91/Twilio/SNS) is **not yet implemented**, which blocks production OTP login (`NODE_ENV=production` forbids console OTPs).
- **Razorpay Online Payments**: Server and mobile integration code is implemented, but **live payment activation is pending** merchant keys and webhook configuration.
- **Firebase Push Notifications**: Backend outbox worker and Flutter dependencies are present, but `google-services.json`, the `google-services` Gradle plugin, `Firebase.initializeApp()`, and production service account credentials are not yet configured.
- **Geocoding**: Public OpenStreetMap Nominatim is intended only for development/low-volume testing (1 req/sec global limit); production traffic requires a self-hosted instance or commercial geocoding provider.
- **Vehicle Type Validation**: `backend/src/validators/adminDispatch.validator.js` uses `'CYCLE'` while `backend/src/models/DeliveryPartner.js` defines `'BICYCLE'` in its Mongoose enum.
- **Backup & Monitoring**: Automated database backup scripts and external APM/crash-reporting tools (e.g., Sentry/Crashlytics) are not yet configured in the repository.

---

## 11. Future Improvements

- Integrate a production SMS OTP provider in `backend/src/integrations/otpProvider.js`.
- Complete live Razorpay merchant activation and end-to-end webhook testing.
- Complete Firebase project setup (`google-services.json`, Gradle plugin, `Firebase.initializeApp()`, and backend service account) for real-time push notifications.
- Align `CYCLE` vs `BICYCLE` between `adminDispatch.validator.js` and `DeliveryPartner.js`.
- Add automated MongoDB backup/restore runbooks and external error monitoring/alerting (Sentry / Crashlytics / uptime checks).
- Build and smoke-test signed Android release APKs/AABs on physical devices.

---

## 12. Author & Contributing

- **Author**: Rohan Kumar ([GitHub](https://github.com/rohankumar262008))
- **Repository**: [https://github.com/rohankumar262008/FreshBasket](https://github.com/rohankumar262008/FreshBasket)

Contributions, issues, and suggestions are welcome:
1. Fork the repository and create a feature branch (`git checkout -b feature/your-change`).
2. Keep secrets, `.env` files, `key.properties`, and keystores out of commits.
3. Run the relevant module tests (`npm test` / `flutter test`) before opening a pull request.

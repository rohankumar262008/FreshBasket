# REST API Specification — Grocery Delivery Platform

**Base URL**: `/api/v1`  
**Content-Type**: `application/json` (or `multipart/form-data` for media uploads)  
**Authentication**: `Authorization: Bearer <accessToken>`  
**Monetary Convention**: All monetary values in request and response payloads are **integer paise** (`100 paise = ₹1 INR`).

---

## 1. Common Conventions

### 1.1 Standard Success Response
```json
{
  "success": true,
  "message": "Descriptive status message",
  "data": {},
  "meta": {
    "page": 1,
    "limit": 20,
    "total": 45,
    "totalPages": 3
  }
}
```
(`meta` is included on paginated endpoints.)

### 1.2 Standard Error Response
```json
{
  "success": false,
  "message": "Human-readable error message",
  "error": {
    "code": "ERROR_CODE",
    "details": []
  }
}
```

### 1.3 Common Error Codes
| HTTP Status | `error.code` | Meaning |
| :--- | :--- | :--- |
| `400` | `VALIDATION_ERROR` / `BAD_REQUEST` | Invalid payload, invalid state transition, or business rule rejection |
| `401` | `UNAUTHORIZED` / `TOKEN_EXPIRED` / `OTP_INVALID_OR_EXPIRED` | Missing, invalid, or expired JWT or OTP |
| `403` | `FORBIDDEN` / `CSRF_INVALID` | Insufficient role/ownership or missing/invalid CSRF token |
| `404` | `NOT_FOUND` | Requested entity does not exist |
| `409` | `CONFLICT` / `INSUFFICIENT_STOCK` / `DUPLICATE_PAYMENT` / `ASSIGNMENT_ALREADY_PROCESSED` | Uniqueness, stock reservation, payment, idempotency, or concurrency conflict |
| `429` | `RATE_LIMITED` / `OTP_COOLDOWN` / `OTP_LOCKED` | Rate limit, OTP resend cooldown, or max OTP verification attempts exceeded |
| `500` | `INTERNAL_ERROR` | Unhandled server error |

### 1.4 Roles
- `public`: Unauthenticated
- `customer`: Verified mobile user (`User`)
- `delivery_partner`: Verified delivery staff (`DeliveryPartner`)
- `admin`: Dashboard administrator (`Admin`)

---

## 2. Health Check

| Method | Path | Access | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/health` | `public` | Returns service status, uptime, environment, MongoDB connection state, and replica-set transaction readiness (`200` if healthy, `503` if DB disconnected). |

---

## 3. Authentication & Session Management (`/auth`)

### 3.1 Mobile App Auth (Customer & Delivery Partner — JSON Token Rotation)
| Method | Path | Access | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/auth/customer/otp/request` | `public` | Request 6-digit OTP for `{ phone, purpose? }` (10-digit numbers normalize to `+91...`, E.164 supported). Enforces IP-based and phone-based rate limiting, `OtpChallenge` 60s resend cooldown (`429 OTP_COOLDOWN`), and lockout check. Stores HMAC-hashed OTP with 5-minute TTL; OTP/secrets never logged in production. |
| `POST` | `/auth/customer/otp/verify` | `public` | Verify `{ phone, otp, name?, purpose? }` against `OtpChallenge` (IP + phone rate-limited, max 5 attempts before lockout). Deletes challenge on success, upserts customer, returns `201` (new registration) or `200` (existing login) with `{ user, isNewUser, accessToken, refreshToken }`. |
| `POST` | `/auth/delivery/login` | `public` | Delivery partner login `{ identifier (phone/email), password }`. Returns `{ deliveryPartner, accessToken, refreshToken }`. |
| `POST` | `/auth/refresh` | `public` | Rotate `{ refreshToken }` (mobile clients) -> returns new `{ accessToken, refreshToken }`. Detects and revokes reused token families. |
| `POST` | `/auth/logout` | `authenticated` | Revoke current `{ refreshToken }` (or all tokens if `allSessions: true`). |
| `GET` | `/auth/me` | `authenticated` | Return current authenticated actor profile and role. |

### 3.2 Admin Web Auth (`HttpOnly` Cookie + CSRF Protection)
| Method | Path | Access | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/auth/admin/login` | `public` | Admin login `{ email, password }`. Returns `{ admin, accessToken }` in JSON (kept in React memory only), sets `HttpOnly`, `Secure`, `SameSite=Strict` `fb_admin_refresh` cookie, and sets readable `XSRF-TOKEN` cookie. |
| `POST` | `/auth/admin/refresh` | `public` (Cookie + CSRF) | Requires valid `fb_admin_refresh` cookie, `Origin` match, and `X-CSRF-Token` header matching `XSRF-TOKEN`. Rotates refresh cookie and returns new in-memory `{ accessToken }`. |
| `POST` | `/auth/admin/logout` | `admin` (Cookie + CSRF) | Requires `X-CSRF-Token` header; revokes refresh token family and clears `fb_admin_refresh` & `XSRF-TOKEN` cookies. |

---

## 4. Customer Profile, Addresses & Wishlist (`/users`)

| Method | Path | Access | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/users/profile` | `customer` | Get customer profile. |
| `PATCH` | `/users/profile` | `customer` | Update `{ name, email, avatarUrl }`. |
| `POST` | `/users/fcm-token` | `customer` | Register/update `{ token }` for push notifications. |
| `GET` | `/users/wishlist` | `customer` | List wishlisted products (populated). |
| `POST` | `/users/wishlist/:productId` | `customer` | Toggle product in/out of wishlist. |
| `GET` | `/users/addresses` | `customer` | List saved delivery addresses. |
| `POST` | `/users/addresses` | `customer` | Add new delivery address (`label`, `recipientName`, `phone`, `line1`, `city`, `postalCode`, `location`, `isDefault`). |
| `PATCH` | `/users/addresses/:addressId` | `customer` | Update address or set default. |
| `DELETE` | `/users/addresses/:addressId` | `customer` | Delete address. |

---

## 5. Catalog, Categories, Products & Inventory (`/categories`, `/products`, `/inventory`)

### 5.1 Categories (`/categories`)
| Method | Path | Access | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/categories` | `public` (optional `admin`) | List active categories ordered by `displayOrder` and `name`. Supports `?parentId=null` or `?parentId=<id>` for subcategories. (`?includeInactive=true` honored only for verified `admin`). |
| `GET` | `/categories/:idOrSlug` | `public` (optional `admin`) | Get category details plus active `subcategories`. |
| `POST` | `/categories` | `admin` | Create category or subcategory (`name`, `slug?`, `description`, `image: { url, publicId }`, `parentId?`, `displayOrder`). Rejects duplicate slugs (`409 DUPLICATE_SLUG`). |
| `PATCH` | `/categories/:id` | `admin` | Update category fields, parent reference (prevents circular hierarchy), or active state. |
| `PATCH` / `DELETE` | `/categories/:id/deactivate` or `/categories/:id` | `admin` | Soft-deactivate category (`isActive: false`) with `AuditLog`. |

### 5.2 Products (`/products`)
| Method | Path | Access | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/products` | `public` (optional `admin`) | Search by `q` (product name or SKU) & filter (`categoryId`, `subcategoryId`, `categorySlug`, `minPricePaise`, `maxPricePaise`, `available`, `inStock`, `featured`, `isPopular`, `isBestSeller`, `isRecommended`, `unitType`). Sort (`price_asc`, `price_desc`, `newest`, `popular`), paginated (`page`, `limit`). |
| `GET` | `/products/:idOrSlug` | `public` (optional `admin`) | Get full product details, Cloudinary-ready `images`, `availableStock` (`stock - reservedStock`), integer-paise `sellingPricePaise`, `mrpPaise`, `discountPaise`, and `discountPercent`. |
| `POST` | `/products` | `admin` | Create product (`name`, `slug?`, `sku`, `barcode?`, `categoryId`, `subcategoryId?`, `images`, `unitType` [`piece`\|`kg`\|`gram`\|`litre`\|`ml`\|`pack`], `unitValue`, `sellingPricePaise`, `mrpPaise?`, `stock?`, flags). Records initial `InventoryAdjustment` and `AuditLog` transactionally. |
| `PATCH` | `/products/:id` | `admin` | Update product metadata/pricing (`mrpPaise >= sellingPricePaise`). |
| `PATCH` / `DELETE` | `/products/:id/deactivate` or `/products/:id` | `admin` | Soft-deactivate product (`isActive: false`, `isAvailable: false`). |

### 5.3 Inventory (`/inventory` — Admin Only)
| Method | Path | Access | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/inventory` | `admin` | Paginated inventory list (`q`, `lowStockOnly`) showing `stock`, `reservedStock`, `availableStock`, and `isAvailable`. |
| `GET` | `/inventory/:productId/history` | `admin` | Paginated `InventoryAdjustment` audit history (`type`, `previousStock`, `quantityDelta`, `newStock`, `reason`, `createdAt`). |
| `POST` | `/inventory/:productId/adjust` | `admin` | Transactional stock adjustment (`{ type: "RESTOCK"\|"DEDUCTION"\|"CORRECTION"\|"DAMAGE"\|"RETURN", quantityDelta, reason }`). Prevents negative stock and stock below `reservedStock`, keeps `isAvailable` consistent, and logs `InventoryAdjustment` + `AuditLog`. |
| `PATCH` | `/inventory/:productId` | `admin` | Transactionally set absolute physical `{ stock, reason }` (`stock >= reservedStock`), logging `InventoryAdjustment` + `AuditLog`. |

*(Home feed `/home`, banners `/banners`, and customer wishlist `/users/wishlist` remain scheduled for subsequent catalog/customer integration.)*

---

## 6. Cart & Coupons (`/cart`, `/coupons`)

| Method | Path | Access | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/cart` | `customer` | Return live cart items with server-computed integer-paise `subtotalPaise`, `discountPaise`, `deliveryFeePaise`, `taxPaise`, `totalAmountPaise`, and applied coupon validity. |
| `POST` | `/cart/items` | `customer` | Add item `{ productId, quantity }`. Validates against `availableStock`. |
| `PATCH` | `/cart/items/:productId` | `customer` | Update item `{ quantity }` (`0` removes item). |
| `DELETE` | `/cart/items/:productId` | `customer` | Remove item from cart. |
| `DELETE` | `/cart` | `customer` | Clear cart. |
| `POST` | `/cart/coupon` | `customer` | Apply `{ code }` to cart; returns recalculated integer-paise totals or coupon validation error. |
| `DELETE` | `/cart/coupon` | `customer` | Remove applied coupon. |
| `GET` | `/coupons/available` | `customer` | List currently active, eligible public coupons. |

---

## 7. Orders & Payments (`/orders`, `/payments`)

### 7.1 Customer Orders
| Method | Path | Access | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/orders` | `customer` | Executes inside MongoDB Replica-Set ACID transaction (`{ addressId, paymentMethod: "COD" | "RAZORPAY", deliveryInstructions }`, optional `Idempotency-Key` header).<br/>• **`COD`**: Idempotently deducts `Product.stock`, creates `Order` (`status: "PLACED"`, `inventoryState: "DEDUCTED"`, `paymentStatus: "PENDING"`), creates `Payment` (`PENDING_COLLECTION`).<br/>• **`RAZORPAY`**: Atomically reserves `Product.reservedStock`, creates `Order` (`status: "AWAITING_PAYMENT"`, `inventoryState: "RESERVED"`, `paymentStatus: "PENDING"`, `reservationExpiresAt`), creates `Payment` (`CREATED`), commits transaction, and **then** creates Razorpay gateway order outside the transaction (with recovery via `/payments/razorpay/create-order` if gateway call fails). |
| `GET` | `/orders` | `customer` | Paginated customer order history (`status`, `page`, `limit`). |
| `GET` | `/orders/:orderId` | `customer` | Full order details, status timeline, privacy-gated `tracking` (only while `ASSIGNED`/`PICKED_UP`/`OUT_FOR_DELIVERY`), decrypted `deliveryOtp` (only while `OUT_FOR_DELIVERY`), payment/reservation status. |
| `POST` | `/orders/:orderId/delivery-otp/regenerate` | `customer` | Regenerates 6-digit HKDF/AES-GCM delivery OTP (`OUT_FOR_DELIVERY` only, 60s cooldown, max 3 regenerations). |
| `POST` | `/orders/:orderId/cancel` | `customer` | Idempotent cancellation inside MongoDB transaction (`{ reason }`), guarded by `inventoryState`:<br/>• If `AWAITING_PAYMENT` (`RESERVED`): sets `CANCELLED`, `inventoryState: "RELEASED"`, releases `Product.reservedStock` once.<br/>• If `PLACED` or `CONFIRMED` (`DEDUCTED`): sets `CANCELLED`, `inventoryState: "RESTORED"`, restores `Product.stock` once. |
| `POST` | `/orders/:orderId/reorder` | `customer` | Re-populate cart with available items from a previous order, reporting any out-of-stock adjustments. |

### 7.2 Payments & Webhooks
| Method | Path | Access | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/payments/razorpay/create-order` | `customer` | Create/fetch Razorpay gateway order for an active `AWAITING_PAYMENT` order before `reservationExpiresAt`. Amount strictly from server `Order.pricing.totalAmountPaise`. |
| `POST` | `/payments/razorpay/verify` | `customer` | Verify `{ orderId, razorpayOrderId, razorpayPaymentId, razorpaySignature }` using constant-time HMAC-SHA256. Inside MongoDB transaction: marks `Payment` `CAPTURED`, `Order.paymentStatus = "PAID"`, `Order.status = "PLACED"`, converts `reservedStock` into `stock` deduction, and clears `reservationExpiresAt`. Idempotent against concurrent webhook capture. |
| `POST` | `/payments/razorpay/fail` | `customer` | Record client-reported Razorpay payment failure `{ orderId, razorpayOrderId, reason, abandonCheckout }`. Updates `Payment.status = "FAILED"`; if `abandonCheckout: true`, cancels `AWAITING_PAYMENT` order and releases `reservedStock` transactionally. |
| `POST` | `/payments/razorpay/webhook` | `public` (Signed) | Verifies `X-Razorpay-Signature` on raw body and deduplicates via `WebhookEvent` (`{ provider: "RAZORPAY", eventId }`, returning `200 OK` idempotently on duplicates). Handles `payment.captured`, `payment.failed`, and `refund.processed`, flagging late post-expiry captures as `NEEDS_REFUND` for reconciliation. |

---

## 8. Delivery Partner Operations (`/delivery`)

| Method | Path | Access | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/delivery/profile` | `delivery_partner` | Get delivery partner profile, vehicle info, `earningsTotalPaise`, and `codCashCollectedPaise`. |
| `PATCH` | `/delivery/availability` | `delivery_partner` | Toggle `{ isAvailable }` status. |
| `PATCH` | `/delivery/location` | `delivery_partner` | Update current coordinates `{ lat, lng }` for active tracking. |
| `POST` | `/delivery/fcm-token` | `delivery_partner` | Register FCM token. |
| `GET` | `/delivery/orders` | `delivery_partner` | List active assigned orders (`ASSIGNED`, `PICKED_UP`, `OUT_FOR_DELIVERY`). |
| `GET` | `/delivery/orders/:orderId` | `delivery_partner` | View assigned order details (customer name, phone, address, items, `paymentMethod`, `totalAmountPaise` to collect if COD). |
| `POST` | `/delivery/orders/:orderId/respond` | `delivery_partner` | Accept or reject assignment (`{ action: "ACCEPT" | "REJECT", reason }`) inside MongoDB transaction using conditional atomic filter `{ _id, deliveryPartnerId, status: "ASSIGNED", assignmentStatus: "PENDING_ACCEPTANCE" }`. Concurrent requests return `409 ASSIGNMENT_ALREADY_PROCESSED`. Rejecting returns order to `PACKED` for reassignment. |
| `PATCH` | `/delivery/orders/:orderId/status` | `delivery_partner` | Advance status (`PICKED_UP` [requires `ACCEPTED`] -> `OUT_FOR_DELIVERY` [generates HKDF + AES-256-GCM OTP] -> `DELIVERED`). For `COD` orders, `DELIVERED` requires `{ deliveryOtp, cashCollectedConfirmed: true }` and transactionally marks `Order.paymentStatus = "PAID"`, `Payment.status = "COLLECTED"`, creates `CodCollection` (`COLLECTED_BY_PARTNER`) + idempotent `DeliverySettlement` (`PENDING_PAYOUT`) using `Order.deliveryFeePayoutPaise` snapshot, and decrements `activeDeliveriesCount`. |
| `GET` | `/delivery/history` | `delivery_partner` | Paginated completed/past deliveries. |
| `GET` | `/delivery/earnings` | `delivery_partner` | Integer-paise earnings summary (`earningsTotalPaise`, `pendingPayoutPaise`, `paidOutTotalPaise`, `codCashCollectedPaise`, `codCashDepositedPaise`, `codPendingDepositPaise`, today/week/month, `recentPayouts`). |

---

## 9. Notifications (`/notifications`)

| Method | Path | Access | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/notifications` | `customer` / `delivery_partner` | Paginated notifications matching recipient (`USER`, `ROLE`, or `ALL` created after user signup) joined with `NotificationReceipt` so each recipient sees an independent `isRead`, `readAt`, and personal `unreadCount`. |
| `PATCH` | `/notifications/:id/read` | `customer` / `delivery_partner` | Upserts `NotificationReceipt` (`isRead: true`, `readAt: now`) for this specific recipient only. |
| `PATCH` | `/notifications/read-all` | `customer` / `delivery_partner` | Bulk-upserts `NotificationReceipt` (`isRead: true`) for all unread notifications visible to this recipient. |

---

## 10. Admin Dashboard & Management (`/admin`)

All `/admin/*` endpoints require `admin` role (`authenticate` + `authorize('admin')`). Mutating admin endpoints enforce CSRF protection when cookie-authenticated and write immutable `AuditLog` entries.

### 10.1 Analytics, Reconciliation, Audit & Reports
| Method | Path | Description |
| :--- | :--- | :--- |
| `GET` | `/admin/dashboard` | Returns integer-paise `grossSalesPaise`, `refundsTotalPaise`, `netRevenuePaise` (`CAPTURED`/`COLLECTED`/`REFUNDED` payments only, zero-duplication), KPI counts, and `Asia/Kolkata` daily sales for `days` (`7`/`14`/`30`). |
| `GET` | `/admin/reports/sales` | Filterable sales report by date range (`from`, `to`, `groupBy: day|month`) + top-selling products (amounts in integer paise). |
| `GET` | `/admin/inventory/low-stock` | Products where `availableStock` (`stock - reservedStock`) is at or below `lowStockThreshold`. |
| `GET` | `/admin/inventory/inspections` | List `InventoryInspection` records (`PENDING_INSPECTION`, `RESTOCKED`, `WRITTEN_OFF`) from cancelled `PACKED`/`ASSIGNED` orders. |
| `POST` | `/admin/inventory/inspections/:inspectionId/resolve` | Resolve inspection (`{ disposition: "RESTOCK" | "WRITE_OFF", note }`), updating `Product.stock` only on `RESTOCK` and logging `InventoryAdjustment` + `AuditLog`. |
| `GET` | `/admin/reconciliation` | List orders/payments flagged `NEEDS_REFUND`, `REFUND_INITIATED`, `AMOUNT_MISMATCH`, or stuck `AWAITING_PAYMENT` past expiry. |
| `POST` | `/admin/reconciliation/run` | Trigger on-demand Razorpay API reconciliation sweep (verifies pending payments and reconciles `REQUESTED`/`INITIATED` refunds). |
| `POST` | `/admin/orders/:orderId/refund` | Initiate durable Razorpay refund (`{ amountPaise?, reason, idempotencyKey }`), persisting `REQUESTED` state before external API call. |
| `POST` | `/admin/orders/:orderId/reconcile` | Mark or resolve a reconciliation case (`{ resolution: "REFUNDED" | "RESOLVED", note }`), writing an `AuditLog` record. |
| `GET` | `/admin/audit-logs` | Read-only paginated audit trail filterable by `action`, `resourceType`, `from`, `to` (sensitive keys stripped). |

### 10.2 Catalog, Media & Promotions
| Method | Path | Description |
| :--- | :--- | :--- |
| `POST` | `/admin/uploads/signature` | Generate backend-owned `publicId` and signed Cloudinary upload params (`folder`, `mimeType`, `fileSizeBytes <= 5MB`) persisted in `MediaAsset` (`SIGNED`). Writes no secret to client. |
| `POST` | `/admin/uploads/verify` | Verify actual uploaded format and byte size directly with Cloudinary API before transitioning `MediaAsset` to `ATTACHED` (`AuditLog`). |
| `DELETE` | `/admin/uploads` | Delete a verified `MediaAsset` from Cloudinary only if present in registry (`AuditLog`). |
| `GET/POST/PATCH/DELETE` | `/admin/categories(/:id)` | Full category management (logged in `AuditLog`). |
| `GET/POST/PATCH/DELETE` | `/admin/products(/:id)` | Full product CRUD, integer-paise pricing/discounts, flags (`isPopular`, `isBestSeller`, `isRecommended`) (logged in `AuditLog`). |
| `PATCH` | `/admin/products/:id/stock` | Adjust physical `stock` (`{ quantityDelta }` or `{ stock }`), ensuring `stock >= reservedStock` (logged in `AuditLog`). |
| `GET/POST/PATCH/DELETE` | `/admin/coupons(/:id)` | Coupon CRUD (integer-paise minimums/caps) and active toggle (logged in `AuditLog`). |
| `GET/POST/PATCH/DELETE` | `/admin/banners(/:id)` | Banner CRUD and display order management. |

### 10.3 Orders, Customers, Delivery Staff & Settings
| Method | Path | Description |
| :--- | :--- | :--- |
| `GET` | `/admin/orders` | List all orders with search (`orderNumber`, customer phone) and filters (`status`, `paymentStatus`, `reconciliationStatus`, `from`, `to`). |
| `GET` | `/admin/orders/:orderId` | Full order, payment attempts, webhook/reconciliation status, and audit view. |
| `PATCH` | `/admin/orders/:orderId/status` | Confirm (`PLACED -> CONFIRMED`), Pack (`CONFIRMED -> PACKED`), or Cancel (`-> CANCELLED` with transactional stock restoration). Writes `AuditLog`. |
| `POST` | `/admin/orders/:orderId/assign` | Atomically assign `deliveryPartnerId` to a `PACKED` order inside a transaction (`ASSIGNED` / `PENDING_ACCEPTANCE`). Prevents concurrent double-assignment. Writes `AuditLog`. |
| `GET` | `/admin/customers` | Paginated customer directory (`search`, `isActive`) with order counts and total spend. |
| `GET` | `/admin/customers/:customerId` | Customer profile and paginated order history. |
| `PATCH` | `/admin/customers/:customerId/status` | Activate/deactivate customer (`{ isActive, reason? }`); deactivation revokes active customer `RefreshToken`s while preserving existing orders and logging `AuditLog`. |
| `GET/POST/PATCH` | `/admin/delivery-partners(/:id)` | Create, list, verify, or update delivery partner accounts (`maxActiveDeliveries`, `isActive`, `isVerified`) (logged in `AuditLog`). |
| `GET` | `/admin/delivery-partners/:id/cod-summary` | View partner COD collected/deposited/pending balances, pending `CodCollection` items, and `CodDeposit` history. |
| `POST` | `/admin/delivery-partners/:id/cod-deposits` | Confirm COD cash deposit (`{ amountPaise, collectionIds, referenceNumber, idempotencyKey? }`). Validates ownership, `COLLECTED_BY_PARTNER` status, and exact `amountPaise` sum inside a transaction + `AuditLog`. |
| `GET` | `/admin/delivery-partners/:id/payouts` | View partner `earningsTotalPaise`, `pendingPayoutPaise`, `paidOutTotalPaise`, pending `DeliverySettlement` items, and `DeliveryPayout` history. |
| `POST` | `/admin/delivery-partners/:id/payouts` | Process partner payout (`{ amountPaise, settlementIds, payoutRef, method?, idempotencyKey? }`). Validates ownership, `PENDING_PAYOUT` status, and exact `amountPaise` sum inside a transaction + `AuditLog`. |
| `POST` | `/admin/notifications/broadcast` | Send `Notification` (`ALL`, `ROLE`, or `USER`) + push notification dispatch (logged in `AuditLog`). |
| `GET/PATCH` | `/admin/settings` | Manage `StoreSettings` (integer-paise delivery fee, free delivery threshold, tax rate bps, reservation TTL minutes, support contact) (logged in `AuditLog`). |

---

## 11. Geocoding & Location Lookup (`/maps`)

| Method | Path | Access | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/maps/geocode?address=...` | `customer` / `admin` | Forward geocode an address via the configured backend provider (`GEOCODING_PROVIDER`). Returns `{ formattedAddress, lat, lng, attribution }`. |
| `GET` | `/maps/reverse-geocode?lat=...&lng=...` | `customer` / `admin` | Reverse geocode GPS coordinates via the configured backend provider (`disabled`, `nominatim`, or `google`). Returns `{ formattedAddress, line1, line2, landmark, city, state, postalCode, lat, lng, attribution }`. |

### Geocoding Privacy, Rate Limits & Provider Policy
- **Backend-only client**: Mobile and web clients never call OpenStreetMap Nominatim or Google Maps Geocoding directly. Switching `GEOCODING_PROVIDER` requires no Flutter app update.
- **Privacy**: Only coordinates (`lat`, `lng`) or address query strings are sent to the configured external geocoding provider. Customer identity, phone, email, order details, and auth tokens are never transmitted.
- **Public Nominatim restrictions**:
  - Allowed **only for development, testing, and low-volume user-triggered lookups** (no autocomplete, no bulk/systematic geocoding).
  - Enforces a **global 1 request/second** serialized queue across all users, coordinate-grid caching (`lat.toFixed(5),lng.toFixed(5)`), and a required real `NOMINATIM_USER_AGENT` (placeholders are rejected).
  - Customer UI must display `© OpenStreetMap contributors` attribution and preserve manual address entry if `429 GEOCODING_RATE_LIMITED`, `503 GEOCODING_UNAVAILABLE`, or `503 MAPS_NOT_CONFIGURED` occurs.
  - **Future production migration**: Before scaling commercial traffic or multi-instance deployments, switch `GEOCODING_PROVIDER` to a self-hosted Nominatim/Photon instance or a commercial SLA-backed provider (e.g., LocationIQ, Geoapify, Mappls, or Google Maps).

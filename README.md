# FreshBasket — Complete Grocery Delivery Platform

A full-stack, production-oriented grocery delivery platform built with a shared Node.js/Express/MongoDB backend, two Flutter Android applications (Customer & Delivery Partner), and a React + TypeScript Admin Web Dashboard.

## Project Structure

```text
grocery_delivery/
├── customer_app/       # Flutter Android app for customers (com.freshbasket.customer)
├── delivery_app/       # Flutter Android app for delivery partners (com.freshbasket.delivery)
├── admin_web/          # React + TypeScript + Vite + Tailwind CSS admin dashboard
├── backend/            # Node.js + Express + MongoDB REST API server
├── documentation/      # Architecture, Roadmap, and API Specification docs
└── README.md
```

## Documentation

- [System Architecture](documentation/ARCHITECTURE.md)
- [Development Roadmap](documentation/DEVELOPMENT_ROADMAP.md)
- [REST API Specification](documentation/API_SPECIFICATION.md)

## Quick Status

- **Phase 1–3, 5–9 (`backend/`)**: Completed and verified (44/44 Jest tests passing across 11 suites).
- **Phase 4–6, 8–9 (`customer_app/`)**: Customer Flutter app completed & verified (7/7 Flutter tests passing).
- **Phase 6, 8–9 (`delivery_app/`)**: Delivery Partner Flutter app (`com.freshbasket.delivery`) completed & verified (5/5 Flutter tests passing).
- **Phase 7–9 (`admin_web/`)**: React + TypeScript + Vite + Tailwind CSS admin dashboard completed & verified (5/5 Vitest tests passing, `tsc -b && vite build` passing).
- **Next**: Phase 10 — Android Release APK Generation & Production Deployment Guide.

## Running `admin_web` Locally

```powershell
cd admin_web
npm.cmd install
npm.cmd test
npm.cmd run build
npm.cmd run dev
```

## Running `customer_app` Locally

```powershell
cd customer_app
flutter pub get
flutter test
flutter run --dart-define=API_BASE_URL=http://10.0.2.2:5000/api/v1 --dart-define=ENV=dev
```

## Running `delivery_app` Locally

```powershell
cd delivery_app
flutter pub get
flutter test
flutter run --dart-define=API_BASE_URL=http://10.0.2.2:5000/api/v1 --dart-define=ENV=dev
```

## Geocoding Configuration & Public Nominatim Notice

- **Default**: `GEOCODING_PROVIDER=disabled` (address entry works manually without external APIs).
- **Development / Low-Volume Reverse Geocoding (`GEOCODING_PROVIDER=nominatim`)**:
  - Set `NOMINATIM_USER_AGENT` to your real application name and contact email or URL (e.g., `FreshBasket/1.0 (+https://yourdomain.com; support@yourdomain.com)`). Placeholder domains/emails are rejected.
  - Public OpenStreetMap Nominatim (`https://nominatim.openstreetmap.org`) is **not production-ready for commercial traffic**: it is capped at **1 request/second globally** across all users, has no SLA, and prohibits autocomplete or bulk geocoding.
  - **Privacy**: Only GPS coordinates (`lat`, `lng`) are sent to the external geocoding provider; customer identity, phone, email, order details, and auth tokens are never transmitted.
  - **Future Migration**: Switch `GEOCODING_PROVIDER` to a self-hosted Nominatim/Photon server or a commercial SLA provider (LocationIQ, Geoapify, Mappls, or Google Maps) without updating the Flutter apps.

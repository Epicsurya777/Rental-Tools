# Rental Tools

Rental Tools is a local Express/MySQL application with static Stitch HTML pages.
The existing UI includes dynamic tool listings, seller listing management,
buyer bookings and pending payment records, and buyer-selected delivery
destinations with seller GPS sharing.

## Project layout

- `BackEnd/` contains the Express API, MySQL connection, and schema setup.
- `FrontEnd/stitch_rental_tools_frontend_app/stitch_rental_tools_frontend_app/`
  contains the static HTML pages.

## Requirements

- Node.js 18 or newer
- MySQL 8 or compatible MySQL server
- A database named `rental_tools` with the application tables

## Configure and run the backend

From PowerShell:

```powershell
cd "D:\App creation\Rental Tools\BackEnd"
Copy-Item .env.example .env
```

Edit `BackEnd\.env` with the MySQL connection values and set `JWT_SECRET` to a
private random value at least 32 bytes long (the example leaves it blank so the
server cannot start with a known sample key). Never commit `.env` or paste its
contents into chats. If database credentials were previously stored in source
control, rotate them in MySQL before using this configuration.

Install dependencies if needed and start the API:

```powershell
npm install
npm start
```

The users, tools, bookings, payments, and tracking schemas are initialized
before the server starts. Initialization is repeatable and only adds missing
tables or supported columns; it does not delete or rewrite existing records.
Startup fails with a message if required environment settings or the database
are unavailable.
Seller-uploaded tool photos are uploaded as multipart files and stored under
`BackEnd/uploads/tool-images`. MySQL stores the public path in
`tools.image_url`; supported formats are JPG/JPEG, PNG, and WEBP, up to 1 MB.
Existing `image_data` columns, if present from an earlier version, are left
untouched but are no longer read or written. Re-upload photos from older
Base64-based listings through the seller dashboard to store them as files.

After updating the code, restart the backend from `BackEnd` so the schema
migrations run. If the home page warns that the image API is outdated or
seller/buyer tracking reports a missing API, the browser is still talking to
an older backend process. Stop that process, configure `BackEnd\.env`, then
run `npm start` again. Photos selected before file uploads were enabled were
only local previews; upload and save those photos again after the restart. The
local uploads folder must be persisted/backed up separately on hosting
platforms with ephemeral filesystems.

## Run the frontend

Open a second PowerShell window and run:

```powershell
cd "D:\App creation\Rental Tools\FrontEnd\stitch_rental_tools_frontend_app\stitch_rental_tools_frontend_app"
py -m http.server 5500
```

Then open `http://localhost:5500/home_rental_tools/code.html`. If `py` is not
available, use the VS Code Live Server extension for that frontend directory.
Browser geolocation requires localhost or HTTPS. Leaflet and map tiles require
network access.

When using the frontend's local port 5500, API requests target
`http://127.0.0.1:5000/api`.

## Deploy as a web app

The Express server also serves the existing frontend pages, so a deployed app
uses one HTTPS origin for both the UI and API. The frontend keeps using
`127.0.0.1:5000` only when opened from a local file or the local port 5500;
otherwise it uses the deployed site's `/api` path.

This repository includes a Render Blueprint in `render.yaml`. To deploy:

1. Push the project to a private GitHub repository and connect that repository
   to Render. The repository root must include `render.yaml`, `BackEnd/`, and
   `FrontEnd/`.
2. In Render, create a Blueprint instance from the repository. It creates the
   Node web service and generates a private `JWT_SECRET`.
3. Before deploying, provision a MySQL 8 database with network access from
   Render. Set `MYSQL_HOST`, `MYSQL_PORT`, `MYSQL_USER`, `MYSQL_PASSWORD`, and
   `MYSQL_DATABASE` in the Render service's environment settings. Render does
   not provide a MySQL database in this Blueprint.
4. Ensure the database contains the application's existing tables and data.
   Back up the database before the first deployment; startup adds the existing
   tracking and booking-quantity schema updates.
5. Deploy and open the Render service URL. Check `/health`; it should return
   `{"status":"ok"}`. The home page is served at `/`.

Do not put database credentials or JWT secrets in source files or the
repository. Configure secrets only in Render's environment settings. The
included Blueprint does not copy or migrate existing local database records.
For local frontend development on port 5500, configure
`CORS_ORIGINS` if you change the development origin.

## Current API

- `POST /api/auth/register` — create a public buyer, seller, or both account.
  Admin and delivery-person roles are not available through public registration.
- `POST /api/auth/login` — authenticate and receive a one-day JWT.
- `GET /api/auth/me`, `PUT /api/auth/me` — read/update the signed-in user's name
  and email.
- `GET /api/tools`, `GET /api/tools/:id` — browse available tools and details.
- `POST /api/tools`, `GET /api/tools/my-listings`, `PUT /api/tools/:id`,
  `DELETE /api/tools/:id` — seller-owned listings.
- `POST /api/bookings`, `GET /api/bookings/my-bookings` — create and list buyer
  bookings. Rental bookings accept a quantity and check overlapping reserved
  stock within a transaction.
- `POST /api/bookings/:id/cancel` — cancel a booking only while it is pending
  and only for its buyer.
- `GET /api/bookings/my-seller-bookings` — list seller bookings available for
  current location sharing.
- `POST /api/bookings/:id/location`, `DELETE /api/bookings/:id/location`,
  `GET /api/bookings/:id/tracking`, `POST /api/bookings/:id/destination` —
  seller GPS sharing and buyer-authorized tracking/destination.
- `POST /api/payments` — create or return the existing pending payment record.
- `GET /api/payments/my-payments` — list payment records belonging to the buyer.

All authenticated API calls require `Authorization: Bearer <token>`.

## Payment and workflow limitations

The payment API records a pending payment only; it does not collect money. No
payment gateway is configured. Do not mark a payment as paid without verified
gateway integration.

The database currently has no delivery-person or admin roles, delivery
assignment tables, seller order-status actions, or address book. Those requested
workflows are not implemented yet. Do not create privileged accounts by public
registration. Delivery/admin functionality needs a separate reviewed migration,
secure provisioning process, backend authorization, and matching UI before it
can be considered complete.

## Verification

Run backend syntax checks from `BackEnd`:

```powershell
node --check .\server.js
node --check .\auth.js
node --check .\auth-middleware.js
node --check .\tools.js
node --check .\bookings.js
node --check .\payments.js
node --check .\tracking-schema.js
```

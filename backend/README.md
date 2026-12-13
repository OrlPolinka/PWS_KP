# Dance Studio Backend

Node.js/TypeScript backend for Dance Studio web application with PostgreSQL database.

## Features

- **Authentication**: JWT tokens + Google OAuth
- **Role-based access control**: Admin, Trainer, Client roles
- **User management**: CRUD operations for all user types
- **Schedule management**: Create and manage class schedules
- **Membership system**: Purchase memberships, request extensions
- **Booking system**: Book and cancel classes
- **Attendance tracking**: Mark client attendance
- **Chat system**: Direct messaging between users
- **News system**: Publish studio news
- **Notifications**: Real-time notifications for users
- **QR codes**: Unique QR codes for clients

## Architecture

The backend follows a clean layered architecture:

- **Controllers**: Handle HTTP requests/responses
- **Services**: Business logic layer
- **Repositories**: Database access layer
- **Middleware**: Authentication, authorization, validation, error handling
- **Routes**: API endpoint definitions

## Prerequisites

- Node.js 18+
- PostgreSQL 14+
- npm or yarn

## Installation

1. Install dependencies:
```bash
npm install
```

2. Set up environment variables:
```bash
cp .env.example .env
```

Edit `.env` with your configuration:
```env
DB_HOST=localhost
DB_PORT=5432
DB_NAME=dance_studio
DB_USER=postgres
DB_PASSWORD=your_password

JWT_SECRET=your_jwt_secret_key_change_this
JWT_EXPIRES_IN=7d

GOOGLE_CLIENT_ID=your_google_client_id
GOOGLE_CLIENT_SECRET=your_google_client_secret
GOOGLE_CALLBACK_URL=http://localhost:3000/api/auth/google/callback

PAYMENT_MODE=mock
FRONTEND_URL=http://localhost:5173

PORT=3000
NODE_ENV=development
```

### Google sign-in and registration

Google OAuth is for client accounts: an existing account is signed in by matching its Google email, and a new Google email creates a client account. To configure it:

1. In [Google Cloud Console](https://console.cloud.google.com/), select or create a project and configure the OAuth consent screen (Google Auth Platform). During development, use **External** audience and add your Google account under **Test users**.
2. Create an OAuth client ID of type **Web application**.
3. Add this authorized redirect URI exactly:
   `http://localhost:3000/api/auth/google/callback`
   Optionally add the frontend origin `http://localhost:5173` to authorized JavaScript origins.
4. Copy the generated client ID and client secret into `backend/.env`; set:
   ```env
   GOOGLE_CLIENT_ID=...apps.googleusercontent.com
   GOOGLE_CLIENT_SECRET=...
   GOOGLE_CALLBACK_URL=http://localhost:3000/api/auth/google/callback
   FRONTEND_URL=http://localhost:5173
   ```
5. In `frontend/.env`, set `VITE_API_URL=http://localhost:3000/api`. Restart both servers.

For deployment, use HTTPS addresses for the frontend and backend and add the exact production callback URL to the Google OAuth client as well. While the consent screen is in testing mode, only listed test users can sign in. If you change hostnames, ports, or the `/api` prefix, update the redirect URI in both Google Cloud Console and `GOOGLE_CALLBACK_URL`.

In development, payments use a local simulator by default. No Stripe account, API keys, or external payment request are needed. After clicking **Оплатить**, a card form opens. Enter `4242 4242 4242 4242` for a successful test payment or `4000 0000 0000 0002` to simulate a bank decline. The form also requires a future expiry date in `MM/YY` format, any three-digit CVC, and a postal code. Confirming the successful test card creates the membership and records a BYN payment; a declined card does not. This is only a local simulation and does not move money. Card details are checked in the browser and are not sent to or stored by the backend.

To use Stripe Checkout instead, set `PAYMENT_MODE=stripe` and configure test keys:
```env
STRIPE_SECRET_KEY=sk_test_...
STRIPE_WEBHOOK_SECRET=whsec_...
```
The client catalog and membership price remain in BYN. Stripe checkout converts the price to USD using the National Bank of the Republic of Belarus exchange rate, and includes the original BYN price and rate date in the product description. Memberships are activated only after Stripe sends a verified successful-payment webhook.

For local Stripe webhook testing, install the [Stripe CLI](https://docs.stripe.com/stripe-cli), then run:
```bash
stripe listen --forward-to localhost:3000/api/payments/stripe/webhook
```
Copy the `whsec_...` value printed by Stripe CLI into `STRIPE_WEBHOOK_SECRET`. The CLI listener must stay running while testing. Use Stripe's test Visa card `4242 4242 4242 4242`, any future expiry date, and any CVC. Test keys and test cards do not move real money.

`PAYMENT_MODE` defaults to `mock` outside production and to `stripe` in production. The application refuses to start in production with `PAYMENT_MODE=mock`.

Clients can request a membership extension within 10 days after expiry. Unlimited memberships request extra days; visit-limited memberships request extra classes and receive a fresh validity period when approved. Administrators review requests at `/membership-extension-requests`; approving or rejecting a request sends the client a notification. Apply `20261017_membership_extension_requests.sql` before using this feature on an existing database.

Clients can find their unique number and downloadable QR code in **Мой QR-код**. Only one usable active membership may be held at a time; a new one can be purchased after the current membership expires or its visits are used. At booking time, the backend assigns the oldest suitable active membership by purchase date, accounting for visit limits and already booked classes; attendance is charged to that membership. Trainers can select one of their own classes and one of the matching dates on **Посещаемость**, review the roster, and mark a visit by client number or QR scan. Present visits are recorded and decrement a limited membership; no-shows are recorded without decrementing. Attendance can be marked or corrected until three hours after a class ends; unmarked bookings are then automatically recorded as no-shows. QR scanning uses a cross-browser scanner and requires camera permission plus HTTPS (localhost is also supported).

All authenticated users can open **Личный кабинет** from their avatar or the floating account button to update their name, email, phone, profile photo, and password. Profile fields are validated by the backend; photos are limited to JPEG, PNG, or WebP up to 5 MB. Password-based accounts must provide their current password when changing it; Google-only accounts can set their first password without one.

3. Set up the database:
```bash
# Create database
createdb dance_studio

# Run the SQL script from the backend folder
psql -U postgres -d dance_studio -f ../database/db_DanceStudio.sql
```

For an existing installation, apply the migrations in this order:
```bash
psql -U postgres -d dance_studio -f ../database/migrations/20261010_weekly_schedule.sql
psql -U postgres -d dance_studio -f ../database/migrations/20261010_manage_dance_styles.sql
psql -U postgres -d dance_studio -f ../database/migrations/20261010_harden_news_notifications.sql
psql -U postgres -d dance_studio -f ../database/migrations/20261010_booking_rules.sql
psql -U postgres -d dance_studio -f ../database/migrations/20261017_membership_prices_byn.sql
psql -U postgres -d dance_studio -f ../database/migrations/20261017_stripe_payment_currency.sql
psql -U postgres -d dance_studio -f ../database/migrations/20261017_membership_extension_requests.sql
psql -U postgres -d dance_studio -f ../database/migrations/20261017_client_checkin_codes.sql
psql -U postgres -d dance_studio -f ../database/migrations/20261122_publish_trainer_profiles.sql
psql -U postgres -d dance_studio -f ../database/migrations/20261125_enforce_schedule_and_record_links.sql
```
The weekly migration preserves booked class dates while converting schedule entries to weekly slots (Monday = 1, Sunday = 7).
The latest integrity migration rejects overlapping recurring slots, enforces hall capacity and client ownership links, and protects booking history. If it reports existing conflicts or mismatched ownership, resolve those rows before retrying.

## Running the Application

Development mode:
```bash
npm run dev
```

Production build:
```bash
npm run build
npm start
```

## Tests

Run the backend unit tests, including CRUD and validation coverage:
```bash
npm test
```

The local load test sends concurrent requests to the health endpoint by default. Start the backend first, then run:
```bash
npm run test:load
```

The load-test target must use HTTP on loopback (`localhost`, `127.0.0.1`, or `::1`). Configure request count, concurrency, latency limit, or the endpoint with `LOAD_TEST_REQUESTS`, `LOAD_TEST_CONCURRENCY`, `LOAD_TEST_P95_LIMIT_MS`, and `LOAD_TEST_URL`. For example, in PowerShell:
```powershell
$env:LOAD_TEST_REQUESTS = "1000"
$env:LOAD_TEST_CONCURRENCY = "50"
npm run test:load
```

## API Endpoints

### Authentication
- `POST /api/auth/register` - Register new user (clients only)
- `POST /api/auth/login` - Login with email/password (all roles)
- `GET /api/auth/google` - Google OAuth sign-in or client registration
- `GET /api/auth/google/callback` - Google OAuth callback
- `POST /api/auth/change-password` - Change password
- `GET /api/auth/me` - Get current user info

### Users
- `GET /api/users` - Get all users (Admin only)
- `POST /api/users/create` - Create user by admin (Admin only - can create trainers and admins, not themselves)
- `GET /api/users/me` - Get the current user's safe profile fields
- `DELETE /api/users/me` - Permanently delete the authenticated client's account and personal data; the client profile asks for confirmation
- `GET /api/users/:id` - Get a safe user profile (own profile or Admin only)
- `PUT /api/users/:id` - Update user (Admin only)
- `DELETE /api/users/:id` - Delete a user with no linked history (Admin only)
- `PATCH /api/users/:id/deactivate` - Deactivate user (Admin only)
- `PATCH /api/users/:id/activate` - Activate user (Admin only)

### Dashboard
- `GET /api/dashboard` - Get role-specific live statistics, upcoming classes, and published news

### Trainers
- `GET /api/trainers` - List published trainers (Admin can list all)
- `GET /api/trainers/:id` - View a published trainer profile
- `POST /api/trainers` - Create trainer profile (Admin)
- `PUT /api/trainers/:id` - Update trainer profile (Admin)
- `PATCH /api/trainers/:id/published` - Publish or archive a trainer profile (Admin)
- `DELETE /api/trainers/:id` - Permanently delete an archived trainer only when no client bookings or attendance depend on the schedules (Admin)
- `GET /api/trainers/me/profile` - Get own profile (Trainer)
- `PATCH /api/trainers/me/profile` - Edit own profile (Trainer)
- `POST /api/trainers/me/media` - Upload up to 8 images/videos, 25 MB each (Trainer)

### Schedule
- `GET /api/schedule` - View weekly slots, ordered Monday to Sunday
- `GET /api/schedule/options` - Load halls and dance styles for the admin form
- `POST /api/schedule` - Add weekly slot (Admin)
- `PUT /api/schedule/:id` - Change a weekly slot (Admin; trainer, hall, style, day, and time cannot change after bookings exist)
- `DELETE /api/schedule/:id` - Archive/cancel a weekly slot without deleting its booking history (Admin)
- `PATCH /api/schedule/:id/cancel` - Cancel slot (Admin)

### Membership Types
- `GET /api/membership-types` - Get all membership types
- `POST /api/membership-types` - Create membership type (Admin)
- `PUT /api/membership-types/:id` - Update membership type (Admin)
- `DELETE /api/membership-types/:id` - Archive membership type (Admin)
- `PATCH /api/membership-types/:id/active` - Restore archived type (Admin)
- `DELETE /api/membership-types/:id/permanent` - Permanently delete an archived type (Admin; blocked while memberships reference it)
- Deletion archives a type so existing memberships retain their references.

### Dance Styles
- `GET /api/dance-styles` - Get active styles (Admin also sees archived styles)
- `POST /api/dance-styles` - Create style (Admin)
- `PUT /api/dance-styles/:id` - Update style (Admin)
- `POST /api/dance-styles/:id/media` - Upload style photos/videos (Admin; up to 8 files, 25 MB each)
- `DELETE /api/dance-styles/:id/media` - Remove media from the style gallery (Admin; shared files are kept while referenced elsewhere)
- `PATCH /api/dance-styles/:id/media/cover` - Set a gallery photo as the style cover (Admin)
- `DELETE /api/dance-styles/:id` - Archive style without removing schedules or history (Admin)
- `PATCH /api/dance-styles/:id/active` - Restore an archived style (Admin)
- `DELETE /api/dance-styles/:id/permanent` - Permanently delete an archived style only when no client booking or membership type depends on it (Admin)

### Halls
- `GET /api/halls` - List halls with capacity, description, active status, and linked schedule count (Admin)
- `POST /api/halls` - Create a hall (Admin)
- `PUT /api/halls/:id` - Update hall name, capacity, or description (Admin)
- `PATCH /api/halls/:id/active` - Archive or restore a hall (Admin)
- `DELETE /api/halls/:id/permanent` - Permanently delete an archived hall not used by a schedule (Admin)

### Memberships
- `GET /api/memberships/my` - Get my memberships (Client)
- `POST /api/memberships/:membership_id/extension` - Request extension (Client)
- `GET /api/memberships/extension-requests` - Get extension requests (Admin)
- `PATCH /api/memberships/extension-requests/:id/approve` - Approve extension (Admin)
- `PATCH /api/memberships/extension-requests/:id/reject` - Reject extension (Admin)

### Bookings
- `GET /api/bookings/my` - Get my bookings (Client)
- `POST /api/bookings` - Create booking (Client)
- `PATCH /api/bookings/:id/cancel` - Cancel booking
- `PATCH /api/bookings/:id/check-in` - Check in client (Trainer)
- `GET /api/bookings/my/history` - Get visit history (Client)

### Attendance (Trainer)
- `POST /api/attendance` - Mark attendance
- `GET /api/attendance/my` - Get my attendance records

### Messages
- `POST /api/messages` - Send message
- `GET /api/messages/dialog/:other_user_id` - Get dialog
- `GET /api/messages/conversations` - Get conversations
- `PATCH /api/messages/:id/read` - Mark message as read

### News
- `GET /api/news` - Get published news (Admin can view drafts too)
- `POST /api/news` - Create news (Admin)
- `PUT /api/news/:id` - Update news (Admin)
- `DELETE /api/news/:id` - Delete news (Admin)

### Notifications
- `GET /api/notifications` - Get user notifications
- `PATCH /api/notifications/:id/read` - Mark as read
- `PATCH /api/notifications/read-all` - Mark all as read
- `GET /api/notifications/unread-count` - Get unread count

### Payments
- `POST /api/payments/checkout` - Create a Stripe Checkout session for an active membership type (Client)
- `GET /api/payments/:id` - Check the current user's Stripe payment status (Client)
- `POST /api/payments/stripe/webhook` - Receive Stripe payment notifications

## Role Permissions

### Admin
- Full access to all endpoints
- Manage users, trainers, schedule, membership types
- Approve/reject membership extensions
- Publish news
- Add, update and remove weekly class slots and trainers
- Schedule capacity cannot exceed the selected hall; trainer styles must match the trainer's listed directions.

### Trainer
- View schedule
- Mark attendance
- Check in clients
- Chat with clients and admin
- View their own attendance records
- Edit their own public profile and upload media

### Client
- View schedule
- Book/cancel classes
- Purchase memberships
- Request membership extensions
- View own memberships and visit history
- Chat with trainers and admin
- Read client recommendations
- Delete own profile
- Unique QR code (generated once at registration)

## Database Schema

The database schema is defined in `db_DanceStudio.sql` and includes:
- Users table with role-based access
- Trainers profile table
- Schedule, halls, dance styles
- Membership types and memberships
- Bookings and attendance
- Messages and notifications
- News

## Security

- Passwords hashed with bcrypt
- JWT tokens for authentication
- Role-based authorization middleware
- Rate limiting on API endpoints
- Helmet for security headers
- CORS enabled

## Development

The project uses:
- TypeScript for type safety
- Express.js for the web framework
- PostgreSQL with pg library
- Passport.js for Google OAuth
- Joi for validation (can be added to controllers)
- QRCode library for QR code generation

## License

ISC

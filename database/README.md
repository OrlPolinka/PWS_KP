# Database

This folder contains the database schema and migration files.

## Setup

1. Create the database:
```bash
createdb dance_studio
```

2. Run the schema script:
```bash
psql -U postgres -d dance_studio -f db_DanceStudio.sql
```

For a new database, use only `database/db_DanceStudio.sql` as the schema source.
The similarly named SQL file in the repository root is an obsolete demo copy and
must not be run: it references the removed `schedule.date` column and contains
booking inserts that omit required class date/time columns.

In pgAdmin, create an empty `dance_studio` database, select it, open **Tools →
Query Tool**, open `database/db_DanceStudio.sql`, and execute the whole file.
This creates the schema but does not insert demo users or other test data.

## Explicit data reset and seed

The repository has one seed script: `backend/src/database/seed.ts`, exposed
as `npm run seed`. It is never run automatically. It truncates all application
data and reloads a linked dataset containing exactly 1 administrator, 30
clients, 15 trainers, 10 halls, and 24 dance styles, plus a weekly schedule,
membership types and records, payments, bookings, attendance, news, training
tips, messages, notifications, extension requests, and chatbot FAQs. The
operation is wrapped in a transaction and rolls back if any insert fails. It
does not remove uploaded files.

From the repository root in PowerShell, rebuild the backend image so the new
script is included, then run it explicitly:

```powershell
docker compose up --build -d backend
$DbName = (docker compose exec -T backend printenv DB_NAME).Trim()
docker compose exec backend npm run seed -- "--confirm-reset=$DbName"
```

The confirmation value must match the target database name. This replaces all
existing application data in that database. All seed accounts use the password
`dance123!`: `admin@studio.demo`, `trainer01@studio.demo` through
`trainer15@studio.demo`, and `client01@studio.demo` through
`client30@studio.demo`.

The seed references the media already present in `backend/uploads/demo/` on
the host. It checks every referenced file before connecting to the database
and reports any missing paths without resetting data. Current inventory and
how the seed reuses it:

- `backend/uploads/demo/admin/studio-admin.jpg` — administrator profile photo.
- `backend/uploads/demo/trainers/` — each trainer has `{slug}.jpg` for their
  profile photo and `{slug}-class.jpg` for class photos. The 15 slugs are
  `alina-gromova`, `anna-kovaleva`, `artem-gonchar`, `daria-belyaeva`,
  `denis-levchenko`, `egor-klimov`, `elena-mironova`, `ilya-romanov`,
  `ksenia-pavlova`, `maria-fomina`, `mark-sokolov`, `polina-orlova`,
  `roman-vasiliev`, `sofia-chernysh`, and `victoria-belova`.
- `backend/uploads/demo/styles/` — one `{slug}.mp4` video for each of the 24
  directions: `argentine-tango`, `bachata`, `ballet`, `ballroom`, `breaking`,
  `contemporary`, `dance-fitness`, `dancehall`, `flamenco`, `folk-dance`,
  `heels`, `hip-hop`, `irish-step`, `jazz-funk`, `jazz-modern`, `k-pop`,
  `kids-choreography`, `latin-dance`, `oriental-dance`, `salsa`, `samba`,
  `stretching`, `waacking`, and `zumba`.
- `backend/uploads/demo/news/new-1.jpg`, `new-2.jpg`, and `new-3.jpg` — reused
  across the 12 news items.

Style pages use the class photo of a trainer who teaches the style as the
cover/gallery image, along with that style's MP4. Trainer profiles use their
portrait and class photo, plus videos for the directions they teach. Client
avatars reuse the trainer portraits; training-tip images reuse trainer class
photos. There is no separate client-photo, certificate, or training-media
folder in the current uploads, so the seed does not reference missing files
for those categories.

The browser serves these files from `/uploads/demo/...`. Missing media normally
uses `frontend/public/media-placeholder.svg` as a UI fallback; the seed's
preflight prevents the configured demo media paths from being missing.

For an existing database, apply migrations in order. The weekly schedule migration preserves each existing booking date as its class occurrence:
```bash
psql -U postgres -d dance_studio -f migrations/20261010_weekly_schedule.sql
psql -U postgres -d dance_studio -f migrations/20261010_manage_dance_styles.sql
psql -U postgres -d dance_studio -f migrations/20261010_harden_news_notifications.sql
psql -U postgres -d dance_studio -f migrations/20261010_booking_rules.sql
psql -U postgres -d dance_studio -f migrations/20261017_membership_prices_byn.sql
psql -U postgres -d dance_studio -f migrations/20261017_stripe_payment_currency.sql
psql -U postgres -d dance_studio -f migrations/20261017_membership_extension_requests.sql
psql -U postgres -d dance_studio -f migrations/20261017_client_checkin_codes.sql
psql -U postgres -d dance_studio -f migrations/20261116_chatbot_faq.sql
psql -U postgres -d dance_studio -f migrations/20261122_publish_trainer_profiles.sql
psql -U postgres -d dance_studio -f migrations/20261125_enforce_schedule_and_record_links.sql
psql -U postgres -d dance_studio -f migrations/20261206_membership_unlimited_duration.sql
```
The integrity migration stops without changing data if it finds overlapping active schedules, class capacity above a room's capacity, mismatched client/membership ownership, or active booking date/time mismatches. It reports existing trainer-specialization mismatches as notices for manual review.

The Docker Compose database service persists PostgreSQL files in the `postgres_data`
named volume and mounts the initial schema plus the chatbot FAQ migration read-only
under `/docker-entrypoint-initdb.d/`. These init scripts run automatically only when
PostgreSQL initializes an empty data volume. For an existing Compose database, apply each pending migration once from the
repository root. To apply the latest migration:

```powershell
Get-Content database\migrations\20261206_membership_unlimited_duration.sql | docker compose exec -T database psql -U postgres -d dance_studio
```

## Schema

The schema includes tables for:
- users (with roles: admin, trainer, client)
- trainers
- halls
- dance_styles
- schedule
- membership_types
- memberships
- payments
- bookings
- attendance
- messages
- chatbot_faqs (вопросы и ответы чат-бота)
- notifications
- news

BEGIN;

WITH selected_schedule AS (
    SELECT s.id, s.start_time, s.end_time
    FROM schedule s
    JOIN trainers t ON t.id = s.trainer_id
    JOIN users u ON u.id = t.user_id
    WHERE u.email = 'trainer03@studio.com'
      AND s.day_of_week = 2
      AND s.status = 'scheduled'
    ORDER BY s.start_time
    LIMIT 1
),
selected_clients AS (
    SELECT c.id AS client_id, m.id AS membership_id
    FROM users c
    JOIN LATERAL (
        SELECT m.id
        FROM memberships m
        JOIN membership_types mt ON mt.id = m.membership_type_id
        WHERE m.client_id = c.id
          AND m.status = 'active'
          AND m.start_date <= DATE '2026-12-29'
          AND (m.end_date IS NULL OR m.end_date >= DATE '2026-12-29')
          AND (m.remaining_visits IS NULL OR m.remaining_visits > 0)
          AND (mt.dance_style_id IS NULL OR mt.dance_style_id = (
              SELECT s.dance_style_id
              FROM schedule s
              JOIN trainers t ON t.id = s.trainer_id
              JOIN users u ON u.id = t.user_id
              WHERE u.email = 'trainer03@studio.com'
                AND s.day_of_week = 2
                AND s.status = 'scheduled'
              ORDER BY s.start_time
              LIMIT 1
          ))
        ORDER BY m.purchase_date DESC
        LIMIT 1
    ) m ON TRUE
    WHERE c.role = 'client'
      AND c.is_active = TRUE
    ORDER BY c.full_name
    LIMIT 3
),
new_bookings AS (
    SELECT ss.id AS schedule_id,
           DATE '2026-12-29' AS class_date,
           DATE '2026-12-29' + ss.start_time AS class_start,
           DATE '2026-12-29' + ss.end_time AS class_end,
           sc.client_id,
           sc.membership_id
    FROM selected_clients sc
    CROSS JOIN selected_schedule ss
)
INSERT INTO bookings (
    schedule_id,
    class_date,
    class_start,
    class_end,
    client_id,
    membership_id,
    status
)
SELECT schedule_id, class_date, class_start, class_end, client_id, membership_id, 'booked'
FROM new_bookings
ON CONFLICT DO NOTHING;

COMMIT;

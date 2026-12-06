BEGIN;

ALTER TABLE membership_types
    ALTER COLUMN duration_days DROP NOT NULL;

ALTER TABLE membership_types
    DROP CONSTRAINT IF EXISTS membership_types_duration_days_check,
    DROP CONSTRAINT IF EXISTS chk_membership_type_has_limit;

ALTER TABLE membership_types
    ADD CONSTRAINT membership_types_duration_days_check
        CHECK (duration_days IS NULL OR duration_days > 0),
    ADD CONSTRAINT chk_membership_type_has_limit
        CHECK (visit_count IS NOT NULL OR duration_days IS NOT NULL);

ALTER TABLE memberships
    ALTER COLUMN end_date DROP NOT NULL;

ALTER TABLE memberships
    DROP CONSTRAINT IF EXISTS chk_membership_dates,
    ADD CONSTRAINT chk_membership_dates
        CHECK (end_date IS NULL OR end_date >= start_date);

COMMIT;

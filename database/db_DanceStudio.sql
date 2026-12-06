
CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TABLE users (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email           VARCHAR(255) NOT NULL UNIQUE,
    password_hash   VARCHAR(255) NOT NULL,
    role            VARCHAR(20)  NOT NULL
                    CHECK (role IN ('admin', 'trainer', 'client')),
    full_name       VARCHAR(255) NOT NULL,
    phone           VARCHAR(20),
    photo_url       TEXT,
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,

    client_code     VARCHAR(20) UNIQUE,
    qr_token        UUID UNIQUE DEFAULT gen_random_uuid(),

    created_at      TIMESTAMP NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_users_role      ON users(role);
CREATE INDEX idx_users_is_active ON users(is_active);


CREATE TABLE trainers (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id             UUID NOT NULL UNIQUE
                        REFERENCES users(id) ON DELETE CASCADE,

    specialization      VARCHAR(255),
    bio                 TEXT,
    experience_years    INTEGER CHECK (experience_years >= 0),
    education           TEXT,
    achievements        TEXT,

    photo_url           TEXT,
    video_url           TEXT,
    gallery             JSONB DEFAULT '[]'::jsonb,  
    certificates        JSONB DEFAULT '[]'::jsonb, 
    social_links        JSONB DEFAULT '[]'::jsonb,
    custom_page_title   VARCHAR(255),
    custom_page_content TEXT,

    hired_at            DATE NOT NULL DEFAULT CURRENT_DATE,
    is_published        BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE INDEX idx_trainers_user ON trainers(user_id);


CREATE TABLE halls (
    id          SERIAL PRIMARY KEY,
    name        VARCHAR(100) NOT NULL UNIQUE,
    capacity    INTEGER NOT NULL CHECK (capacity > 0),
    description TEXT,
    is_active   BOOLEAN NOT NULL DEFAULT TRUE
);


CREATE TABLE dance_styles (
    id                SERIAL PRIMARY KEY,
    name              VARCHAR(100) NOT NULL UNIQUE,
    description       TEXT,

    cover             JSONB,

    gallery           JSONB NOT NULL DEFAULT '[]'::jsonb,

    benefits          JSONB NOT NULL DEFAULT '[]'::jsonb,

    difficulty        VARCHAR(20) NOT NULL DEFAULT 'beginner'
                      CHECK (difficulty IN ('beginner', 'intermediate', 'advanced')),
    is_active         BOOLEAN NOT NULL DEFAULT TRUE,
    
    created_at        TIMESTAMP NOT NULL DEFAULT NOW(),
    updated_at        TIMESTAMP NOT NULL DEFAULT NOW()
);


CREATE TABLE schedule (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    trainer_id      UUID NOT NULL REFERENCES trainers(id) ON DELETE RESTRICT,
    hall_id         INTEGER NOT NULL REFERENCES halls(id) ON DELETE RESTRICT,
    dance_style_id  INTEGER NOT NULL REFERENCES dance_styles(id) ON DELETE RESTRICT,

    day_of_week     SMALLINT NOT NULL CHECK (day_of_week BETWEEN 1 AND 7),
    start_time      TIME NOT NULL,
    end_time        TIME NOT NULL,
    max_capacity    INTEGER NOT NULL CHECK (max_capacity > 0),

    status          VARCHAR(20) NOT NULL DEFAULT 'scheduled'
                    CHECK (status IN ('scheduled', 'cancelled', 'completed', 'rescheduled')),
    cancel_reason   TEXT,
    rescheduled_to  UUID REFERENCES schedule(id) ON DELETE SET NULL,

    created_by      UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    created_at      TIMESTAMP NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMP NOT NULL DEFAULT NOW(),

    CONSTRAINT chk_schedule_time CHECK (end_time > start_time)
);

CREATE INDEX idx_schedule_day     ON schedule(day_of_week);
CREATE INDEX idx_schedule_trainer ON schedule(trainer_id);
CREATE INDEX idx_schedule_status  ON schedule(status);

ALTER TABLE schedule ADD CONSTRAINT ex_schedule_trainer_no_overlap
    EXCLUDE USING gist (
        trainer_id WITH =,
        day_of_week WITH =,
        tsrange(DATE '2000-01-03' + start_time, DATE '2000-01-03' + end_time, '[)') WITH &&
    ) WHERE (status <> 'cancelled');

ALTER TABLE schedule ADD CONSTRAINT ex_schedule_hall_no_overlap
    EXCLUDE USING gist (
        hall_id WITH =,
        day_of_week WITH =,
        tsrange(DATE '2000-01-03' + start_time, DATE '2000-01-03' + end_time, '[)') WITH &&
    ) WHERE (status <> 'cancelled');

CREATE OR REPLACE FUNCTION enforce_schedule_hall_capacity()
RETURNS TRIGGER AS $$
DECLARE
    hall_capacity INTEGER;
BEGIN
    SELECT capacity INTO hall_capacity
    FROM halls
    WHERE id = NEW.hall_id
    FOR KEY SHARE;

    IF hall_capacity IS NULL THEN
        RAISE EXCEPTION 'Selected hall does not exist';
    END IF;
    IF NEW.max_capacity > hall_capacity THEN
        RAISE EXCEPTION 'Schedule capacity (%) exceeds hall capacity (%)', NEW.max_capacity, hall_capacity;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_schedule_hall_capacity
    BEFORE INSERT OR UPDATE OF hall_id, max_capacity ON schedule
    FOR EACH ROW EXECUTE FUNCTION enforce_schedule_hall_capacity();

CREATE OR REPLACE FUNCTION prevent_hall_capacity_reduction_below_schedules()
RETURNS TRIGGER AS $$
BEGIN
    IF NEW.capacity < OLD.capacity AND EXISTS (
        SELECT 1 FROM schedule
        WHERE hall_id = OLD.id AND max_capacity > NEW.capacity
    ) THEN
        RAISE EXCEPTION 'Hall capacity cannot be reduced below a linked schedule capacity';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_hall_capacity_schedule_guard
    BEFORE UPDATE OF capacity ON halls
    FOR EACH ROW EXECUTE FUNCTION prevent_hall_capacity_reduction_below_schedules();


CREATE TABLE membership_types (
    id              SERIAL PRIMARY KEY,
    name            VARCHAR(100) NOT NULL UNIQUE,
    description     TEXT,
    price           NUMERIC(10, 2) NOT NULL CHECK (price >= 0),
    visit_count     INTEGER CHECK (visit_count IS NULL OR visit_count > 0), -- NULL = безлимит
    duration_days   INTEGER CHECK (duration_days IS NULL OR duration_days > 0),
    dance_style_id  INTEGER REFERENCES dance_styles(id) ON DELETE RESTRICT,
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    CONSTRAINT chk_membership_type_has_limit
        CHECK (visit_count IS NOT NULL OR duration_days IS NOT NULL)
);


CREATE TABLE payments (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id             UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,

    amount              NUMERIC(10, 2) NOT NULL CHECK (amount >= 0),
    currency            VARCHAR(3) NOT NULL DEFAULT 'BYN',

    status              VARCHAR(20) NOT NULL DEFAULT 'pending'
                        CHECK (status IN ('pending', 'succeeded', 'failed', 'refunded')),

    provider            VARCHAR(50),                       -- payment provider
    provider_payment_id VARCHAR(255),
    description         TEXT,
    metadata            JSONB DEFAULT '{}'::jsonb,

    created_at          TIMESTAMP NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMP NOT NULL DEFAULT NOW()
);

ALTER TABLE payments ADD CONSTRAINT uq_payment_id_user UNIQUE (id, user_id);

CREATE INDEX idx_payments_user   ON payments(user_id);
CREATE INDEX idx_payments_status ON payments(status);


CREATE TABLE memberships (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    client_id           UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    membership_type_id  INTEGER NOT NULL REFERENCES membership_types(id) ON DELETE RESTRICT,
    payment_id          UUID REFERENCES payments(id) ON DELETE RESTRICT,

    purchase_date       TIMESTAMP NOT NULL DEFAULT NOW(),
    start_date          DATE NOT NULL,
    end_date            DATE,

    remaining_visits    INTEGER CHECK (remaining_visits IS NULL OR remaining_visits >= 0),

    status              VARCHAR(20) NOT NULL DEFAULT 'active'
                        CHECK (status IN ('active', 'expired', 'paused', 'pending_extension', 'cancelled')),
    price_paid          NUMERIC(10, 2) NOT NULL CHECK (price_paid >= 0),

    paused_at           DATE,
    paused_until        DATE,

    CONSTRAINT chk_membership_dates CHECK (end_date IS NULL OR end_date >= start_date),
    CONSTRAINT uq_membership_id_client UNIQUE (id, client_id),
    CONSTRAINT fk_membership_payment_owner
        FOREIGN KEY (payment_id, client_id) REFERENCES payments(id, user_id) ON DELETE RESTRICT
);

CREATE INDEX idx_memberships_client ON memberships(client_id);
CREATE INDEX idx_memberships_status ON memberships(status);


CREATE TABLE membership_extension_requests (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    membership_id   UUID NOT NULL REFERENCES memberships(id) ON DELETE RESTRICT,
    client_id       UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,

    requested_days  INTEGER CHECK (requested_days IS NULL OR requested_days > 0),
    requested_visits INTEGER CHECK (requested_visits IS NULL OR requested_visits > 0),
    requested_unit  VARCHAR(10) NOT NULL DEFAULT 'days'
                    CHECK (requested_unit IN ('days', 'visits')),
    reason          TEXT,

    status          VARCHAR(20) NOT NULL DEFAULT 'pending'
                    CHECK (status IN ('pending', 'approved', 'rejected')),
    reviewed_by     UUID REFERENCES users(id) ON DELETE SET NULL,
    reviewed_at     TIMESTAMP,
    admin_comment   TEXT,

    created_at      TIMESTAMP NOT NULL DEFAULT NOW(),
    CONSTRAINT fk_extension_membership_owner
        FOREIGN KEY (membership_id, client_id) REFERENCES memberships(id, client_id) ON DELETE RESTRICT,
    CONSTRAINT chk_extension_request_quantity CHECK (
        (requested_unit = 'days' AND requested_days > 0 AND requested_visits IS NULL)
        OR
        (requested_unit = 'visits' AND requested_visits > 0 AND requested_days IS NULL)
    )
);

CREATE INDEX idx_ext_req_status ON membership_extension_requests(status);
CREATE INDEX idx_ext_req_client ON membership_extension_requests(client_id);
CREATE INDEX idx_ext_req_membership_pending
    ON membership_extension_requests(membership_id)
    WHERE status = 'pending';


CREATE TABLE bookings (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    schedule_id     UUID NOT NULL REFERENCES schedule(id) ON DELETE RESTRICT,
    class_date      DATE NOT NULL,
    class_start     TIMESTAMP NOT NULL,
    class_end       TIMESTAMP NOT NULL,
    client_id       UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    membership_id   UUID NOT NULL REFERENCES memberships(id) ON DELETE RESTRICT,

    booked_at       TIMESTAMP NOT NULL DEFAULT NOW(),
    status          VARCHAR(20) NOT NULL DEFAULT 'booked'
                    CHECK (status IN ('booked', 'cancelled', 'attended', 'no_show')),
    cancelled_at    TIMESTAMP,
    cancelled_by    UUID REFERENCES users(id) ON DELETE SET NULL,

    checked_in          BOOLEAN NOT NULL DEFAULT FALSE,
	checked_in_at       TIMESTAMP,
	checked_in_by       UUID REFERENCES trainers(id) ON DELETE SET NULL,

    CONSTRAINT chk_booking_class_time CHECK (class_end > class_start),
    CONSTRAINT fk_booking_membership_owner
        FOREIGN KEY (membership_id, client_id) REFERENCES memberships(id, client_id) ON DELETE RESTRICT
);

CREATE INDEX idx_bookings_client   ON bookings(client_id);
CREATE INDEX idx_bookings_schedule ON bookings(schedule_id);
CREATE INDEX idx_bookings_status   ON bookings(status);
CREATE UNIQUE INDEX uq_booking_client_schedule_active
    ON bookings(schedule_id, client_id, class_date)
    WHERE status <> 'cancelled';
ALTER TABLE bookings ADD CONSTRAINT ex_booking_client_no_overlap
    EXCLUDE USING gist (
        client_id WITH =,
        class_date WITH =,
        tsrange(class_start, class_end, '[)') WITH &&
    ) WHERE (status <> 'cancelled');

CREATE OR REPLACE FUNCTION prevent_booking_identity_changes()
RETURNS TRIGGER AS $$
BEGIN
    IF NEW.schedule_id IS DISTINCT FROM OLD.schedule_id
       OR NEW.client_id IS DISTINCT FROM OLD.client_id
       OR NEW.membership_id IS DISTINCT FROM OLD.membership_id
       OR NEW.class_date IS DISTINCT FROM OLD.class_date
       OR NEW.class_start IS DISTINCT FROM OLD.class_start
       OR NEW.class_end IS DISTINCT FROM OLD.class_end THEN
        RAISE EXCEPTION 'Booking ownership and class references cannot be changed';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_booking_identity_immutable
    BEFORE UPDATE OF schedule_id, client_id, membership_id, class_date, class_start, class_end
    ON bookings
    FOR EACH ROW EXECUTE FUNCTION prevent_booking_identity_changes();

CREATE OR REPLACE FUNCTION enforce_booking_matches_schedule()
RETURNS TRIGGER AS $$
DECLARE
    schedule_day SMALLINT;
    schedule_start TIME;
    schedule_end TIME;
BEGIN
    SELECT day_of_week, start_time, end_time
    INTO schedule_day, schedule_start, schedule_end
    FROM schedule
    WHERE id = NEW.schedule_id;

    IF schedule_day IS NULL
       OR EXTRACT(ISODOW FROM NEW.class_date)::SMALLINT <> schedule_day
       OR NEW.class_start <> NEW.class_date + schedule_start
       OR NEW.class_end <> NEW.class_date + schedule_end THEN
        RAISE EXCEPTION 'Booking date or class time does not match the selected schedule';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_booking_matches_schedule
    BEFORE INSERT OR UPDATE OF schedule_id, class_date, class_start, class_end
    ON bookings
    FOR EACH ROW EXECUTE FUNCTION enforce_booking_matches_schedule();

CREATE OR REPLACE FUNCTION prevent_schedule_identity_changes_with_bookings()
RETURNS TRIGGER AS $$
BEGIN
    IF (
        NEW.trainer_id IS DISTINCT FROM OLD.trainer_id
        OR NEW.hall_id IS DISTINCT FROM OLD.hall_id
        OR NEW.dance_style_id IS DISTINCT FROM OLD.dance_style_id
        OR NEW.day_of_week IS DISTINCT FROM OLD.day_of_week
        OR NEW.start_time IS DISTINCT FROM OLD.start_time
        OR NEW.end_time IS DISTINCT FROM OLD.end_time
    ) AND EXISTS (
        SELECT 1 FROM bookings WHERE schedule_id = OLD.id
    ) THEN
        RAISE EXCEPTION 'A schedule with booking history cannot change its trainer, hall, style, day, or time';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_schedule_identity_immutable_with_bookings
    BEFORE UPDATE OF trainer_id, hall_id, dance_style_id, day_of_week, start_time, end_time
    ON schedule
    FOR EACH ROW EXECUTE FUNCTION prevent_schedule_identity_changes_with_bookings();

CREATE OR REPLACE FUNCTION prevent_schedule_capacity_below_bookings()
RETURNS TRIGGER AS $$
BEGIN
    IF NEW.max_capacity < OLD.max_capacity AND EXISTS (
        SELECT 1
        FROM bookings
        WHERE schedule_id = OLD.id AND status <> 'cancelled'
        GROUP BY class_date
        HAVING COUNT(*) > NEW.max_capacity
    ) THEN
        RAISE EXCEPTION 'Schedule capacity is below the number of linked bookings';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_schedule_capacity_booking_guard
    BEFORE UPDATE OF max_capacity ON schedule
    FOR EACH ROW EXECUTE FUNCTION prevent_schedule_capacity_below_bookings();


CREATE TABLE attendance (
    id          BIGSERIAL PRIMARY KEY,
    booking_id  UUID NOT NULL UNIQUE REFERENCES bookings(id) ON DELETE RESTRICT,
    trainer_id  UUID NOT NULL REFERENCES trainers(id) ON DELETE RESTRICT,
    is_present  BOOLEAN NOT NULL,
    marked_at   TIMESTAMP NOT NULL DEFAULT NOW(),
    notes       TEXT
);

CREATE INDEX idx_attendance_trainer ON attendance(trainer_id);

CREATE OR REPLACE FUNCTION enforce_attendance_trainer_matches_schedule()
RETURNS TRIGGER AS $$
DECLARE
    assigned_trainer UUID;
BEGIN
    SELECT s.trainer_id INTO assigned_trainer
    FROM bookings b
    JOIN schedule s ON s.id = b.schedule_id
    WHERE b.id = NEW.booking_id;

    IF assigned_trainer IS DISTINCT FROM NEW.trainer_id THEN
        RAISE EXCEPTION 'Attendance trainer must match the trainer assigned to the booking';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_attendance_trainer_matches_schedule
    BEFORE INSERT OR UPDATE OF booking_id, trainer_id ON attendance
    FOR EACH ROW EXECUTE FUNCTION enforce_attendance_trainer_matches_schedule();


CREATE TABLE messages (
    id          BIGSERIAL PRIMARY KEY,
    sender_id   UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    receiver_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    content     TEXT NOT NULL,
    is_read     BOOLEAN NOT NULL DEFAULT FALSE,
    edited      BOOLEAN NOT NULL DEFAULT FALSE,
    created_at  TIMESTAMP NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMP NOT NULL DEFAULT NOW(),

    CONSTRAINT chk_message_not_self CHECK (sender_id <> receiver_id)
);

CREATE INDEX idx_messages_dialog   ON messages(sender_id, receiver_id);
CREATE INDEX idx_messages_receiver ON messages(receiver_id, is_read);
CREATE INDEX idx_messages_created  ON messages(created_at DESC);

CREATE TABLE chatbot_faqs (
    id          BIGSERIAL PRIMARY KEY,
    question    VARCHAR(250) NOT NULL,
    answer      TEXT NOT NULL,
    keywords    VARCHAR(500) NOT NULL DEFAULT '',
    is_active   BOOLEAN NOT NULL DEFAULT TRUE,
    sort_order  INTEGER NOT NULL DEFAULT 0,
    created_by  UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at  TIMESTAMP NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMP NOT NULL DEFAULT NOW(),
    CONSTRAINT chk_chatbot_faq_question CHECK (length(trim(question)) >= 3),
    CONSTRAINT chk_chatbot_faq_answer CHECK (length(trim(answer)) > 0)
);

CREATE UNIQUE INDEX uq_chatbot_faq_question
    ON chatbot_faqs (lower(question));
CREATE INDEX idx_chatbot_faq_active_order
    ON chatbot_faqs (is_active, sort_order);

INSERT INTO chatbot_faqs (question, answer, keywords, sort_order)
VALUES
    ('Как записаться на занятие?', 'Откройте раздел «Расписание», выберите подходящее занятие и нажмите «Записаться». Ваши записи можно посмотреть в разделе «Бронирования».', 'запись расписание забронировать тренировка', 10),
    ('Где посмотреть расписание занятий?', 'Актуальное расписание доступно в разделе «Расписание». Выберите занятие, чтобы посмотреть тренера, время и свободные места.', 'время занятий график тренировки', 20),
    ('Как отменить запись на занятие?', 'Откройте раздел «Бронирования» и отмените запись у нужного занятия. Если кнопки отмены нет или возникла ошибка, напишите администратору в чате.', 'отменить бронь бронирование запись', 30),
    ('Как купить абонемент?', 'Доступные варианты находятся в разделе «Абонементы». Выберите подходящий абонемент и следуйте инструкциям на странице.', 'оплата стоимость купить цена абонемент', 40),
    ('Как проверить срок действия абонемента?', 'Сведения о вашем абонементе доступны в разделе «Абонементы» в личном кабинете.', 'остаток посещений срок абонемент закончился', 50),
    ('Как записаться на пробное занятие?', 'Посмотрите расписание и выберите подходящее занятие. Если не уверены, какой уровень или направление выбрать, напишите администратору через обычный чат.', 'первый раз новичок пробное бесплатно', 60),
    ('Где найти адрес студии?', 'Адрес и детали визита уточнит администратор — напишите нам в обычный чат, и мы поможем.', 'адрес как добраться местоположение', 70),
    ('Как связаться с тренером или администратором?', 'Откройте раздел «Чат», найдите нужного пользователя и отправьте сообщение. Администратор также поможет, если ответа на ваш вопрос нет в подсказках.', 'контакты помощь поддержка связаться', 80),
    ('Как показать QR-код при посещении?', 'Откройте раздел «Мой QR-код» в личном кабинете и покажите код тренеру для отметки посещения.', 'qr отметка посещение чек-ин', 90),
    ('Как изменить данные профиля?', 'Откройте раздел «Профиль», обновите нужные данные и сохраните изменения.', 'телефон фото имя личные данные', 100);


CREATE TABLE notifications (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,

    type        VARCHAR(50) NOT NULL,
    -- booking_cancelled, class_cancelled, class_rescheduled, membership_expiring,
    -- extension_approved, extension_rejected, new_message, news_published, ...
    title       VARCHAR(255) NOT NULL,
    message     TEXT NOT NULL,
    data        JSONB DEFAULT '{}'::jsonb,   -- {bookingId, scheduleId, ...}

    is_read     BOOLEAN NOT NULL DEFAULT FALSE,
    read_at     TIMESTAMP,
    created_at  TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_notifications_user   ON notifications(user_id, is_read);
CREATE INDEX idx_notifications_created ON notifications(created_at DESC);


CREATE TABLE training_info (
    id          SERIAL PRIMARY KEY,
    title       VARCHAR(255) NOT NULL,
    content     TEXT NOT NULL,
    category    VARCHAR(50) NOT NULL
                CHECK (category IN ('preparation', 'what_to_bring', 'rules', 'tips')),
    video_url   TEXT,
    image_url   TEXT,
    sort_order  INTEGER NOT NULL DEFAULT 0,
    is_active   BOOLEAN NOT NULL DEFAULT TRUE,
    created_at  TIMESTAMP NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_training_info_cat ON training_info(category, is_active);


CREATE TABLE news (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    title        VARCHAR(255) NOT NULL,
    content      TEXT NOT NULL,
    image_url    TEXT,
    is_published BOOLEAN NOT NULL DEFAULT TRUE,
    author_id    UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    created_at   TIMESTAMP NOT NULL DEFAULT NOW(),
    updated_at   TIMESTAMP NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_news_published ON news(is_published, created_at DESC);

-- ============================================================
-- ТРИГГЕРЫ: updated_at
-- ============================================================
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = NOW();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_users_updated          BEFORE UPDATE ON users          FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_schedule_updated       BEFORE UPDATE ON schedule       FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_messages_updated       BEFORE UPDATE ON messages       FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_news_updated           BEFORE UPDATE ON news           FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_training_info_updated  BEFORE UPDATE ON training_info  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_payments_updated       BEFORE UPDATE ON payments       FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ============================================================
-- ТРИГГЕР: автосписание визита при отметке посещения
-- ============================================================
CREATE OR REPLACE FUNCTION decrement_membership_visits()
RETURNS TRIGGER AS $$
DECLARE
    v_membership_id UUID;
    v_remaining     INTEGER;
BEGIN
    SELECT membership_id INTO v_membership_id
    FROM bookings WHERE id = NEW.booking_id;

    IF v_membership_id IS NULL THEN RETURN NEW; END IF;

    SELECT remaining_visits INTO v_remaining
    FROM memberships WHERE id = v_membership_id;

    IF v_remaining IS NOT NULL AND NEW.is_present = TRUE THEN
        UPDATE memberships
        SET remaining_visits = GREATEST(remaining_visits - 1, 0)
        WHERE id = v_membership_id;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_attendance_decrement
    AFTER INSERT ON attendance
    FOR EACH ROW EXECUTE FUNCTION decrement_membership_visits();

-- ============================================================
-- ТРИГГЕР: проверка вместимости при записи
-- ============================================================
CREATE OR REPLACE FUNCTION check_booking_capacity()
RETURNS TRIGGER AS $$
DECLARE
    v_max     INTEGER;
    v_current INTEGER;
BEGIN
    IF NEW.status = 'cancelled' THEN RETURN NEW; END IF;

    SELECT max_capacity INTO v_max FROM schedule WHERE id = NEW.schedule_id;

        SELECT COUNT(*) INTO v_current
    FROM bookings
    WHERE schedule_id = NEW.schedule_id
            AND class_date = NEW.class_date
      AND status <> 'cancelled'
      AND id <> NEW.id;

    IF v_current >= v_max THEN
        RAISE EXCEPTION 'Занятие заполнено: максимум % мест', v_max;
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_booking_capacity
    BEFORE INSERT OR UPDATE ON bookings
    FOR EACH ROW EXECUTE FUNCTION check_booking_capacity();


-- ============================================================
-- ТРИГГЕР: уведомления клиентам при отмене занятия
-- ============================================================
CREATE OR REPLACE FUNCTION notify_on_schedule_cancel()
RETURNS TRIGGER AS $$
BEGIN
    -- срабатывает, когда статус занятия меняется на cancelled
    IF NEW.status = 'cancelled' AND OLD.status <> 'cancelled' THEN
        INSERT INTO notifications (user_id, type, title, message, data)
        SELECT
            b.client_id,
            'class_cancelled',
            'Занятие отменено',
            'Занятие ' || ds.name || ' по ' ||
                CASE NEW.day_of_week
                    WHEN 1 THEN 'понедельникам'
                    WHEN 2 THEN 'вторникам'
                    WHEN 3 THEN 'средам'
                    WHEN 4 THEN 'четвергам'
                    WHEN 5 THEN 'пятницам'
                    WHEN 6 THEN 'субботам'
                    ELSE 'воскресеньям'
                END || ' ' || NEW.start_time ||
            ' отменено. Причина: ' || COALESCE(NEW.cancel_reason, 'не указана'),
            jsonb_build_object(
                'scheduleId', NEW.id,
                'bookingId',  b.id,
                'dayOfWeek',  NEW.day_of_week,
                'startTime',  NEW.start_time
            )
        FROM bookings b
        JOIN dance_styles ds ON ds.id = NEW.dance_style_id
        WHERE b.schedule_id = NEW.id
          AND b.status = 'booked';
    END IF;

    -- при переносе
    IF NEW.status = 'rescheduled' AND OLD.status <> 'rescheduled' THEN
        INSERT INTO notifications (user_id, type, title, message, data)
        SELECT
            b.client_id,
            'class_rescheduled',
            'Занятие перенесено',
            'Занятие ' || ds.name || ' перенесено. Проверьте новое расписание.',
            jsonb_build_object(
                'oldScheduleId', NEW.id,
                'newScheduleId', NEW.rescheduled_to
            )
        FROM bookings b
        JOIN dance_styles ds ON ds.id = NEW.dance_style_id
        WHERE b.schedule_id = NEW.id
          AND b.status = 'booked';
    END IF;

    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_schedule_cancel_notify
    AFTER UPDATE OF status ON schedule
    FOR EACH ROW EXECUTE FUNCTION notify_on_schedule_cancel();

-- ============================================================
-- ТРИГГЕР: уведомление клиенту при решении по продлению
-- ============================================================
CREATE OR REPLACE FUNCTION notify_on_extension_decision()
RETURNS TRIGGER AS $$
BEGIN
    IF NEW.status IN ('approved', 'rejected') AND OLD.status = 'pending' THEN
        INSERT INTO notifications (user_id, type, title, message, data)
        VALUES (
            NEW.client_id,
            CASE WHEN NEW.status = 'approved'
                 THEN 'extension_approved'
                 ELSE 'extension_rejected' END,
            CASE WHEN NEW.status = 'approved'
                 THEN 'Продление одобрено'
                 ELSE 'Продление отклонено' END,
            CASE
              WHEN NEW.status = 'approved' AND NEW.requested_unit = 'visits'
                THEN 'К абонементу добавлено занятий: ' || NEW.requested_visits || '.'
              WHEN NEW.status = 'approved'
                THEN 'К абонементу добавлено дней: ' || NEW.requested_days || '.'
              ELSE 'Запрос на продление абонемента отклонён.'
            END ||
            CASE
              WHEN NEW.admin_comment IS NOT NULL AND NEW.admin_comment <> ''
                THEN ' Комментарий администратора: ' || NEW.admin_comment
              ELSE ''
            END,
            jsonb_build_object('requestId', NEW.id, 'membershipId', NEW.membership_id)
        );
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_extension_notify
    AFTER UPDATE OF status ON membership_extension_requests
    FOR EACH ROW EXECUTE FUNCTION notify_on_extension_decision();

-- ============================================================
-- ТРИГГЕР: уведомление получателю о новом сообщении в чате
-- ============================================================
CREATE OR REPLACE FUNCTION notify_on_new_message()
RETURNS TRIGGER AS $$
BEGIN
    INSERT INTO notifications (user_id, type, title, message, data)
    VALUES (
        NEW.receiver_id,
        'new_message',
        'Новое сообщение',
        LEFT(NEW.content, 100),
        jsonb_build_object('messageId', NEW.id, 'senderId', NEW.sender_id)
    );
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_message_notify
    AFTER INSERT ON messages
    FOR EACH ROW EXECUTE FUNCTION notify_on_new_message();

-- ============================================================
-- ТРИГГЕР: уведомление всем клиентам при публикации новости
-- ============================================================
CREATE OR REPLACE FUNCTION notify_on_news_publish()
RETURNS TRIGGER AS $$
DECLARE
    v_should_notify BOOLEAN;
BEGIN
    IF TG_OP = 'INSERT' THEN
        v_should_notify := NEW.is_published;
    ELSE
        v_should_notify := NEW.is_published AND NOT OLD.is_published;
    END IF;

    IF v_should_notify THEN
        INSERT INTO notifications (user_id, type, title, message, data)
        SELECT id, 'news_published', 'Новость студии', NEW.title,
               jsonb_build_object('newsId', NEW.id)
        FROM users WHERE role = 'client' AND is_active = TRUE;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_news_notify
    AFTER INSERT OR UPDATE OF is_published ON news
    FOR EACH ROW EXECUTE FUNCTION notify_on_news_publish();

-- ============================================================
-- АВТОГЕНЕРАЦИЯ client_code для клиентов
-- (формат: CL-000001)
-- ============================================================
CREATE SEQUENCE IF NOT EXISTS client_code_seq START 1;

CREATE OR REPLACE FUNCTION assign_client_code()
RETURNS TRIGGER AS $$
BEGIN
    IF NEW.role = 'client' AND (NEW.client_code IS NULL OR NEW.client_code = '') THEN
        NEW.client_code := 'CL-' || LPAD(nextval('client_code_seq')::text, 6, '0');
    END IF;
    IF NEW.role = 'client' AND NEW.qr_token IS NULL THEN
        NEW.qr_token := gen_random_uuid();
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_user_client_code
    BEFORE INSERT OR UPDATE OF role ON users
    FOR EACH ROW EXECUTE FUNCTION assign_client_code();

UPDATE users
SET role = role
WHERE role = 'client' AND (client_code IS NULL OR qr_token IS NULL);

-- ============================================================
-- VIEW: история посещений клиента
-- ============================================================
CREATE OR REPLACE VIEW v_client_visit_history AS
SELECT
    b.id              AS booking_id,
    b.client_id,
    u.full_name       AS client_name,
    s.id              AS schedule_id,
    b.class_date AS date,
    s.start_time,
    s.end_time,
    ds.name           AS dance_style,
    h.name            AS hall,
    tu.full_name      AS trainer_name,
    b.status          AS booking_status,
    a.is_present,
    a.marked_at,
    b.checked_in_at
FROM bookings b
JOIN users u              ON u.id = b.client_id
JOIN schedule s           ON s.id = b.schedule_id
JOIN dance_styles ds      ON ds.id = s.dance_style_id
JOIN halls h              ON h.id = s.hall_id
JOIN trainers t           ON t.id = s.trainer_id
JOIN users tu             ON tu.id = t.user_id
LEFT JOIN attendance a    ON a.booking_id = b.id;

-- ============================================================
-- VIEW: актуальные абонементы клиентов
-- ============================================================
CREATE OR REPLACE VIEW v_client_memberships AS
SELECT
    m.id,
    m.client_id,
    u.full_name      AS client_name,
    mt.name          AS membership_type,
    m.start_date,
    m.end_date,
    m.remaining_visits,
    m.status,
    (m.end_date - CURRENT_DATE) AS days_left
FROM memberships m
JOIN users u              ON u.id = m.client_id
JOIN membership_types mt  ON mt.id = m.membership_type_id;

-- ============================================================
-- VIEW: список записавшихся на занятие (для тренера)
-- ============================================================
CREATE OR REPLACE VIEW v_schedule_clients AS
SELECT
    b.id              AS booking_id,
    b.schedule_id,
    b.client_id,
    u.full_name       AS client_name,
    u.phone           AS client_phone,
    u.client_code,
    u.qr_token        AS client_qr_token,
    b.status          AS booking_status,
    a.is_present,
    a.marked_at
FROM bookings b
JOIN users u              ON u.id = b.client_id
LEFT JOIN attendance a    ON a.booking_id = b.id;

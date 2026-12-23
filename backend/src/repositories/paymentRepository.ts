import { getTransactionClient, query } from '../config/database';

export type PaymentStatus = 'pending' | 'succeeded' | 'failed' | 'refunded';

interface PaymentRecord {
  id: string;
  user_id: string;
  amount: string;
  currency: string;
  status: PaymentStatus;
  provider_payment_id: string | null;
  metadata: {
    membership_type_id?: number;
    price_byn?: string;
    duration_days?: number | null;
    visit_count?: number | null;
  };
}

export class PaymentRepository {
  static async createMembershipPayment(
    userId: string,
    amount: number,
    currency: 'USD' | 'BYN',
    provider: 'stripe' | 'mock',
    membershipTypeId: number,
    priceByn: number,
    durationDays: number | null,
    visitCount: number | null,
    description: string | null
  ) {
    const client = await getTransactionClient();
    try {
      await client.query('BEGIN');
      const userResult = await client.query(
        'SELECT id FROM users WHERE id = $1 FOR UPDATE',
        [userId]
      );
      if (!userResult.rowCount) throw new Error('Требуется активный аккаунт клиента');

      const membershipResult = await client.query(
        `SELECT id
         FROM memberships
         WHERE client_id = $1
           AND status = 'active'
           AND start_date <= CURRENT_DATE
           AND (end_date IS NULL OR end_date >= CURRENT_DATE)
           AND (remaining_visits IS NULL OR remaining_visits > 0)
         LIMIT 1`,
        [userId]
      );
      if (membershipResult.rowCount) {
        throw new Error('У вас уже есть действующий абонемент. Новый можно приобрести после окончания срока или использования занятий.');
      }

      const pendingPaymentResult = await client.query(
        `SELECT id
         FROM payments
         WHERE user_id = $1
           AND status = 'pending'
           AND provider IN ('stripe', 'mock')
           AND metadata ? 'membership_type_id'
         LIMIT 1`,
        [userId]
      );
      if (pendingPaymentResult.rowCount) {
        throw new Error('У вас уже есть незавершенная оплата абонемента. Дождитесь ее завершения.');
      }

      const result = await client.query(
        `INSERT INTO payments (user_id, amount, currency, status, provider, description, metadata)
         VALUES ($1, $2, $3, 'pending', $4, $5, $6)
         RETURNING id`,
        [
          userId,
          amount,
          currency,
          provider,
          description,
          JSON.stringify({
            membership_type_id: membershipTypeId,
            price_byn: priceByn.toFixed(2),
            duration_days: durationDays,
            visit_count: visitCount,
          }),
        ]
      );
      await client.query('COMMIT');
      return result.rows[0] as { id: string };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  static async setCheckoutSession(paymentId: string, sessionId: string): Promise<void> {
    await query(
      `UPDATE payments
       SET provider_payment_id = $1
       WHERE id = $2 AND provider = 'stripe' AND status = 'pending'`,
      [sessionId, paymentId]
    );
  }

  static async markFailed(paymentId: string): Promise<void> {
    await query(
      `UPDATE payments
       SET status = 'failed'
       WHERE id = $1 AND provider = 'stripe' AND status = 'pending'`,
      [paymentId]
    );
  }

  static async findStatus(
    paymentId: string,
    userId: string
  ): Promise<{ status: PaymentStatus; provider: string } | null> {
    const result = await query(
      'SELECT status, provider FROM payments WHERE id = $1 AND user_id = $2 AND provider IN ($3, $4)',
      [paymentId, userId, 'stripe', 'mock']
    );
    return result.rows[0] || null;
  }

  static async processPaymentResult(
    paymentId: string,
    provider: 'stripe' | 'mock',
    providerPaymentId: string,
    status: 'succeeded' | 'failed',
    amountInMinorUnits?: number,
    currency?: string,
    userId?: string
  ): Promise<void> {
    const client = await getTransactionClient();
    try {
      await client.query('BEGIN');
      const paymentResult = await client.query<PaymentRecord>(
        `SELECT id, user_id, amount, currency, status, provider_payment_id, metadata
         FROM payments
         WHERE id = $1 AND provider = $2
           AND ($3::uuid IS NULL OR user_id = $3)
         FOR UPDATE`,
        [paymentId, provider, userId || null]
      );
      const payment = paymentResult.rows[0];
      if (!payment) throw new Error('Платёж не найден');

      if (payment.provider_payment_id && payment.provider_payment_id !== providerPaymentId) {
        throw new Error('Ссылка платежа провайдера не совпадает');
      }

      if (payment.status !== 'pending') {
        await client.query('COMMIT');
        return;
      }

      if (status === 'succeeded') {
        const userResult = await client.query(
          'SELECT id FROM users WHERE id = $1 FOR UPDATE',
          [payment.user_id]
        );
        if (!userResult.rowCount) throw new Error('Клиент платежа больше не существует');

        const existingMembershipResult = await client.query(
          `SELECT id
           FROM memberships
           WHERE client_id = $1
             AND status = 'active'
             AND start_date <= CURRENT_DATE
             AND (end_date IS NULL OR end_date >= CURRENT_DATE)
             AND (remaining_visits IS NULL OR remaining_visits > 0)
           LIMIT 1`,
          [payment.user_id]
        );
        if (existingMembershipResult.rowCount) {
          throw new Error('Нельзя активировать второй действующий абонемент. Требуется проверить платеж.');
        }

        if (provider === 'stripe') {
          if (
            amountInMinorUnits !== Math.round(Number(payment.amount) * 100) ||
            currency?.toUpperCase() !== payment.currency
          ) {
            throw new Error('Сумма или валюты платежа Stripe не совпадают');
          }
        } else if (payment.currency !== 'BYN') {
          throw new Error('Локальный тестовый платеж должен использовать BYN');
        }

        const membershipTypeId = Number(payment.metadata?.membership_type_id);
        const durationDays = payment.metadata?.duration_days;
        const priceByn = Number(payment.metadata?.price_byn);
        const visitCount = payment.metadata?.visit_count;
        if (
          !Number.isInteger(membershipTypeId) ||
          membershipTypeId <= 0 ||
          (durationDays != null && (!Number.isInteger(durationDays) || durationDays <= 0)) ||
          (durationDays == null && visitCount == null) ||
          !Number.isFinite(priceByn) ||
          priceByn < 0 ||
          (visitCount !== null && (!Number.isInteger(visitCount) || visitCount! < 0))
        ) {
          throw new Error('Платёж содержит некорректные данные абонемента');
        }

        const membershipResult = await client.query(
          `INSERT INTO memberships (
             client_id, membership_type_id, payment_id, start_date, end_date,
             remaining_visits, status, price_paid
           )
           VALUES ($1, $2, $3, CURRENT_DATE,
                   CASE WHEN $4::integer IS NULL THEN NULL ELSE CURRENT_DATE + $4::integer END,
                   $5, 'active', $6)
           RETURNING id`,
          [
            payment.user_id,
            membershipTypeId,
            payment.id,
            durationDays,
            visitCount,
            priceByn,
          ]
        );
        if (membershipResult.rowCount !== 1) throw new Error('Не удалось создать абонемент');
      }

      await client.query(
        `UPDATE payments
         SET status = $1,
             provider_payment_id = COALESCE(provider_payment_id, $2)
         WHERE id = $3`,
        [status, providerPaymentId, paymentId]
      );
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }
}

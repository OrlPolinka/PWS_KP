import { query, getTransactionClient } from '../config/database';
import { PublicUser, User, UserRole } from '../types';
import bcrypt from 'bcryptjs';

export class UserRepository {
  static async findById(id: string): Promise<User | null> {
    const result = await query('SELECT * FROM users WHERE id = $1', [id]);
    return result.rows[0] || null;
  }

  static async findByEmail(email: string): Promise<User | null> {
    const result = await query('SELECT * FROM users WHERE LOWER(email) = LOWER($1)', [email]);
    return result.rows[0] || null;
  }

  static async findByClientCode(clientCode: string): Promise<User | null> {
    const result = await query('SELECT * FROM users WHERE client_code = $1', [clientCode]);
    return result.rows[0] || null;
  }

  static async findByQrToken(qrToken: string): Promise<User | null> {
    const result = await query('SELECT * FROM users WHERE qr_token = $1', [qrToken]);
    return result.rows[0] || null;
  }

  static async create(data: {
    email: string;
    password_hash: string;
    role: UserRole;
    full_name: string;
    phone?: string;
    photo_url?: string;
  }): Promise<User> {
    const result = await query(
      `INSERT INTO users (email, password_hash, role, full_name, phone, photo_url)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING *`,
      [data.email, data.password_hash, data.role, data.full_name, data.phone, data.photo_url]
    );
    return result.rows[0];
  }

  static async createGoogleUser(data: {
    email: string;
    role: UserRole;
    full_name: string;
    photo_url?: string;
  }): Promise<User> {
    const result = await query(
      `INSERT INTO users (email, password_hash, role, full_name, photo_url)
       VALUES ($1, '', $2, $3, $4)
       RETURNING *`,
      [data.email, data.role, data.full_name, data.photo_url]
    );
    return result.rows[0];
  }

  static async update(id: string, data: Partial<User>): Promise<User | null> {
    const fields: string[] = [];
    const values: any[] = [];
    let paramIndex = 1;

    Object.entries(data).forEach(([key, value]) => {
      if (value !== undefined && key !== 'id' && key !== 'created_at') {
        fields.push(`${key} = $${paramIndex}`);
        values.push(value);
        paramIndex++;
      }
    });

    if (fields.length === 0) {
      return this.findById(id);
    }

    values.push(id);
    const queryText = `UPDATE users SET ${fields.join(', ')} WHERE id = $${paramIndex} RETURNING *`;
    const result = await query(queryText, values);
    return result.rows[0] || null;
  }

  static async delete(id: string): Promise<boolean> {
    try {
      const result = await query('DELETE FROM users WHERE id = $1', [id]);
      return (result.rowCount || 0) > 0;
    } catch (error) {
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === '23503') {
        throw new Error('Пользователя нельзя удалить: с его аккаунтом связаны записи занятий, оплат или переписки. История сохранена.');
      }
      throw error;
    }
  }

  static async deleteClientAccount(id: string): Promise<{ photo_url: string | null } | null> {
    const client = await getTransactionClient();
    try {
      await client.query('BEGIN');
      const userResult = await client.query(
        'SELECT id, role, photo_url FROM users WHERE id = $1 FOR UPDATE',
        [id]
      );
      const user = userResult.rows[0];
      if (!user) {
        await client.query('COMMIT');
        return null;
      }
      if (user.role !== 'client') throw new Error('Таким способом можно удалить только аккаунты клиентов');

      await client.query(
        'DELETE FROM messages WHERE sender_id = $1 OR receiver_id = $1',
        [id]
      );
      await client.query(
        `DELETE FROM attendance
         WHERE booking_id IN (SELECT id FROM bookings WHERE client_id = $1)`,
        [id]
      );
      await client.query('DELETE FROM bookings WHERE client_id = $1', [id]);
      await client.query('DELETE FROM membership_extension_requests WHERE client_id = $1', [id]);
      await client.query('DELETE FROM memberships WHERE client_id = $1', [id]);
      await client.query('DELETE FROM payments WHERE user_id = $1', [id]);

      const deleted = await client.query(
        'DELETE FROM users WHERE id = $1 AND role = $2 RETURNING id',
        [id, 'client']
      );
      if (!deleted.rowCount) throw new Error('Не удалось удалить аккаунт клиента');

      await client.query('COMMIT');
      return { photo_url: user.photo_url };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  static async findAll(filters?: {
    role?: UserRole;
    is_active?: boolean;
    search?: string;
  }): Promise<PublicUser[]> {
    let queryText = `
      SELECT id, email, role, full_name, phone, photo_url, is_active, created_at
      FROM users
      WHERE 1=1
    `;
    const params: any[] = [];
    let paramIndex = 1;

    if (filters?.role) {
      queryText += ` AND role = $${paramIndex}`;
      params.push(filters.role);
      paramIndex++;
    }

    if (filters?.is_active !== undefined) {
      queryText += ` AND is_active = $${paramIndex}`;
      params.push(filters.is_active);
      paramIndex++;
    }

    if (filters?.search) {
      queryText += ` AND (
        LEFT(LOWER(full_name), LENGTH($${paramIndex})) = LOWER($${paramIndex})
        OR LEFT(LOWER(email), LENGTH($${paramIndex})) = LOWER($${paramIndex})
        OR LEFT(LOWER(COALESCE(phone, '')), LENGTH($${paramIndex})) = LOWER($${paramIndex})
        OR EXISTS (
          SELECT 1
          FROM regexp_split_to_table(LOWER(CONCAT_WS(' ', full_name, email, phone)), '[^[:alnum:]]+') AS search_words(word)
          WHERE LEFT(search_words.word, LENGTH($${paramIndex})) = LOWER($${paramIndex})
        )
      )`;
      params.push(filters.search);
      paramIndex++;
    }

    queryText += ' ORDER BY created_at DESC';
    const result = await query(queryText, params);
    return result.rows;
  }

  static async updatePassword(id: string, newPasswordHash: string): Promise<User | null> {
    const result = await query(
      'UPDATE users SET password_hash = $1 WHERE id = $2 RETURNING *',
      [newPasswordHash, id]
    );
    return result.rows[0] || null;
  }

  static async deactivate(id: string): Promise<User | null> {
    const result = await query(
      'UPDATE users SET is_active = false WHERE id = $1 RETURNING *',
      [id]
    );
    return result.rows[0] || null;
  }

  static async activate(id: string): Promise<User | null> {
    const result = await query(
      'UPDATE users SET is_active = true WHERE id = $1 RETURNING *',
      [id]
    );
    return result.rows[0] || null;
  }
}

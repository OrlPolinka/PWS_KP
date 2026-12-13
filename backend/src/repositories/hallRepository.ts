import { query } from '../config/database';

export interface HallRecord {
  id: number;
  name: string;
  capacity: number;
  description: string | null;
  is_active: boolean;
  schedule_count?: number;
}

type HallInput = Pick<HallRecord, 'name' | 'capacity'> & { description?: string | null };

export class HallRepository {
  static async findAll(): Promise<HallRecord[]> {
    const result = await query(
      `SELECT h.id, h.name, h.capacity, h.description, h.is_active,
              COUNT(s.id)::integer AS schedule_count
       FROM halls h
       LEFT JOIN schedule s ON s.hall_id = h.id
       GROUP BY h.id
       ORDER BY h.name`
    );
    return result.rows;
  }

  static async findById(id: number): Promise<HallRecord | null> {
    const result = await query(
      'SELECT id, name, capacity, description, is_active FROM halls WHERE id = $1',
      [id]
    );
    return result.rows[0] || null;
  }

  static async create(data: HallInput): Promise<HallRecord> {
    try {
      const result = await query(
        `INSERT INTO halls (name, capacity, description)
         VALUES ($1, $2, $3)
         RETURNING id, name, capacity, description, is_active`,
        [data.name, data.capacity, data.description]
      );
      return result.rows[0];
    } catch (error) {
      this.throwHallConstraintError(error);
    }
  }

  static async update(id: number, data: Partial<HallInput>): Promise<HallRecord | null> {
    const fields: string[] = [];
    const values: unknown[] = [];
    for (const key of ['name', 'capacity', 'description'] as const) {
      if (data[key] !== undefined) {
        values.push(data[key]);
        fields.push(`${key} = $${values.length}`);
      }
    }
    if (!fields.length) return this.findById(id);

    values.push(id);
    try {
      const result = await query(
        `UPDATE halls SET ${fields.join(', ')}
         WHERE id = $${values.length}
         RETURNING id, name, capacity, description, is_active`,
        values
      );
      return result.rows[0] || null;
    } catch (error) {
      this.throwHallConstraintError(error);
    }
  }

  static async setActive(id: number, isActive: boolean): Promise<HallRecord | null> {
    const result = await query(
      `UPDATE halls SET is_active = $1
       WHERE id = $2
       RETURNING id, name, capacity, description, is_active`,
      [isActive, id]
    );
    return result.rows[0] || null;
  }

  static async delete(id: number): Promise<boolean> {
    try {
      const result = await query('DELETE FROM halls WHERE id = $1', [id]);
      return (result.rowCount || 0) > 0;
    } catch (error) {
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === '23503') {
        throw new Error('Нельзя удалить зал: он используется в расписании. Зал перемещён в архив, связанные занятия и история сохранены.');
      }
      throw error;
    }
  }

  private static throwHallConstraintError(error: unknown): never {
    if (typeof error === 'object' && error !== null && 'code' in error) {
      if (error.code === '23505') throw new Error('Зал с таким названием уже существует.');
      if (error.code === 'P0001' && 'message' in error && String(error.message).includes('Hall capacity cannot be reduced')) {
        throw new Error('Нельзя уменьшить вместимость зала ниже вместимости связанного занятия.');
      }
    }
    throw error;
  }
}

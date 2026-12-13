import { HallRecord, HallRepository } from '../repositories/hallRepository';

type HallInput = Pick<HallRecord, 'name' | 'capacity'> & { description?: string | null };
type HallUpdate = Partial<HallInput>;

export class HallService {
  static async getAll(): Promise<HallRecord[]> {
    return HallRepository.findAll();
  }

  static async create(data: HallInput): Promise<HallRecord> {
    this.validate(data);
    return HallRepository.create({
      name: data.name.trim(),
      capacity: Number(data.capacity),
      description: data.description?.trim() || null,
    });
  }

  static async update(id: number, data: HallUpdate): Promise<HallRecord> {
    this.validateId(id);
    const current = await HallRepository.findById(id);
    if (!current) throw new Error('Зал не найден.');

    this.validate({
      name: data.name ?? current.name,
      capacity: data.capacity ?? current.capacity,
      description: data.description ?? current.description,
    });
    const updated = await HallRepository.update(id, {
      ...data,
      name: data.name?.trim(),
      capacity: data.capacity === undefined ? undefined : Number(data.capacity),
      description: data.description == null ? data.description : data.description.trim() || null,
    });
    if (!updated) throw new Error('Не удалось изменить зал.');
    return updated;
  }

  static async setActive(id: number, isActive: boolean): Promise<HallRecord> {
    this.validateId(id);
    if (typeof isActive !== 'boolean') throw new Error('Некорректный статус зала.');
    const updated = await HallRepository.setActive(id, isActive);
    if (!updated) throw new Error('Зал не найден.');
    return updated;
  }

  static async permanentlyDelete(id: number): Promise<void> {
    this.validateId(id);
    const current = await HallRepository.findById(id);
    if (!current) throw new Error('Зал не найден.');
    if (current.is_active) throw new Error('Сначала переместите зал в архив.');
    const deleted = await HallRepository.delete(id);
    if (!deleted) throw new Error('Зал не найден.');
  }

  private static validateId(id: number): void {
    if (!Number.isSafeInteger(id) || id < 1) throw new Error('Некорректный идентификатор зала.');
  }

  private static validate(data: HallInput): void {
    if (typeof data.name !== 'string' || !data.name.trim()) throw new Error('Укажите название зала.');
    if (data.name.trim().length > 100) throw new Error('Название зала не должно превышать 100 символов.');
    if ((typeof data.capacity !== 'number' && typeof data.capacity !== 'string') ||
      !String(data.capacity).trim() || !Number.isInteger(Number(data.capacity)) || Number(data.capacity) < 1) {
      throw new Error('Вместимость зала должна быть положительным целым числом.');
    }
    if (data.description != null && typeof data.description !== 'string') {
      throw new Error('Описание зала должно быть текстом.');
    }
  }
}

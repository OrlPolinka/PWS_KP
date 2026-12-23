import { DanceStyleRepository, MembershipTypeRepository } from '../repositories';
import { MembershipType } from '../types';

export class MembershipTypeService {
  static async getMembershipTypeById(id: number): Promise<MembershipType> {
    const type = await MembershipTypeRepository.findById(id);
    if (!type) {
      throw new Error('Тип абонемента не найден');
    }
    return type;
  }

  static async getAllMembershipTypes(filters?: { is_active?: boolean }): Promise<MembershipType[]> {
    return MembershipTypeRepository.findAll(filters);
  }

  static async createMembershipType(data: {
    name: string;
    description?: string;
    price: number;
    visit_count?: number | null;
    duration_days?: number | null;
    dance_style_id?: number | null;
  }): Promise<MembershipType> {
    this.validate(data);
    if (data.visit_count == null && data.duration_days == null) {
      throw new Error('Укажите количество занятий или срок действия абонемента.');
    }
    await this.validateDanceStyle(data.dance_style_id);

    const type = await MembershipTypeRepository.create({
      ...data,
      visit_count: data.visit_count ?? null,
      duration_days: data.duration_days ?? null,
    });
    return type;
  }

  private static validate(data: {
    name?: string;
    price?: number;
    visit_count?: number | null;
    duration_days?: number | null;
  }) {
    if (data.name !== undefined && !data.name.trim()) throw new Error('Название не может быть пустым');
    if (data.price !== undefined && (!Number.isFinite(Number(data.price)) || data.price < 0)) {
      throw new Error('Цена не может быть отрицательной');
    }
    if (data.visit_count !== undefined && data.visit_count !== null && data.visit_count <= 0) {
      throw new Error('Количество посещений должно быть положительным или пустым для безлимита');
    }
    if (data.duration_days != null && (!Number.isInteger(Number(data.duration_days)) || data.duration_days <= 0)) {
      throw new Error('Срок действия должен быть положительным');
    }
  }

  static async updateMembershipType(id: number, data: Partial<MembershipType>): Promise<MembershipType> {
    const type = await MembershipTypeRepository.findById(id);
    if (!type) {
      throw new Error('Тип абонемента не найден');
    }

    this.validate(data);
    const visitCount = data.visit_count !== undefined ? data.visit_count : type.visit_count;
    const durationDays = data.duration_days !== undefined ? data.duration_days : type.duration_days;
    if (visitCount == null && durationDays == null) {
      throw new Error('Укажите количество занятий или срок действия абонемента.');
    }
    if (data.dance_style_id !== undefined) await this.validateDanceStyle(data.dance_style_id);

    const updated = await MembershipTypeRepository.update(id, data);
    if (!updated) {
      throw new Error('Не удалось обновить тип абонемента');
    }

    return updated;
  }

  private static async validateDanceStyle(styleId?: number | null) {
    if (styleId == null) return;
    const style = await DanceStyleRepository.findById(styleId);
    if (!style || !style.is_active) throw new Error('Выбранное направление не найдено или удалено');
  }

  static async deleteMembershipType(id: number): Promise<void> {
    const type = await MembershipTypeRepository.findById(id);
    if (!type) {
      throw new Error('Тип абонемента не найден');
    }

    const updated = await MembershipTypeRepository.setActive(id, false);
    if (!updated)     throw new Error('Не удалось архивировать тип абонемента');
  }

  static async setMembershipTypeActive(id: number, isActive: boolean): Promise<MembershipType> {
    const type = await MembershipTypeRepository.findById(id);
    if (!type) {
      throw new Error('Тип абонемента не найден');
    }

    const updated = await MembershipTypeRepository.setActive(id, isActive);
    if (!updated) {
      throw new Error('Не удалось обновить статус типа абонемента');
    }

    return updated;
  }

  static async permanentlyDeleteMembershipType(id: number): Promise<void> {
    const type = await MembershipTypeRepository.findById(id);
    if (!type)     throw new Error('Тип абонемента не найден');
    if (type.is_active)     throw new Error('Перед окончательным удалением тип абонемента нужно архивировать');

    const deleted = await MembershipTypeRepository.delete(id);
    if (!deleted)     throw new Error('Не удалось окончательно удалить тип абонемента');
  }
}

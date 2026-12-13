import { DanceStyleRecord, DanceStyleRepository } from '../repositories/danceStyleRepository';

type DanceStyleInput = Pick<DanceStyleRecord, 'name' | 'description' | 'difficulty'> & {
  benefits?: string[];
};

export class DanceStyleService {
  static async getById(id: number, includeArchived = false): Promise<DanceStyleRecord> {
    const style = await DanceStyleRepository.findById(id);
    if (!style || (!style.is_active && !includeArchived)) throw new Error('Стиль танца не найден');
    return style;
  }

  static async getAll(includeArchived = false): Promise<DanceStyleRecord[]> {
    return DanceStyleRepository.findAll(includeArchived);
  }

  static async create(data: DanceStyleInput): Promise<DanceStyleRecord> {
    this.validate(data);
    return DanceStyleRepository.create({
      ...data,
      name: data.name.trim(),
      description: data.description?.trim() || undefined,
      benefits: this.normalizeBenefits(data.benefits),
    });
  }

  static async update(id: number, data: Partial<DanceStyleInput>): Promise<DanceStyleRecord> {
    const current = await DanceStyleRepository.findById(id);
    if (!current) throw new Error('Стиль танца не найден');
    this.validate({
      name: data.name ?? current.name,
      description: data.description ?? current.description,
      difficulty: data.difficulty ?? current.difficulty,
      benefits: data.benefits ?? current.benefits,
    });
    const updated = await DanceStyleRepository.update(id, {
      ...data,
      name: data.name?.trim(),
      description: data.description?.trim(),
      benefits: data.benefits === undefined ? undefined : this.normalizeBenefits(data.benefits),
    });
    if (!updated) throw new Error('Не удалось изменить стиль танца');
    return updated;
  }

  static async addMedia(
    id: number,
    media: Array<{ url: string; type: 'image' | 'video' }>
  ): Promise<DanceStyleRecord> {
    const current = await this.getById(id, true);
    if (!media.length) throw new Error('Выберите фото или видео для загрузки.');
    const gallery = current.gallery || [];
    if (gallery.length + media.length > 30) throw new Error('В галерее направления может быть не более 30 файлов.');
    const nextGallery = [
      ...gallery,
      ...media.filter((item) => !gallery.some((existing) => this.mediaUrl(existing) === item.url)),
    ];
    const cover = current.cover || media.find((item) => item.type === 'image') || null;
    const updated = await DanceStyleRepository.updateMedia(id, cover, nextGallery);
    if (!updated) throw new Error('Не удалось сохранить медиа направления.');
    return updated;
  }

  static async removeMedia(id: number, url: string): Promise<DanceStyleRecord> {
    const current = await this.getById(id, true);
    const gallery = current.gallery || [];
    const nextGallery = gallery.filter((item) => this.mediaUrl(item) !== url);
    if (nextGallery.length === gallery.length) throw new Error('Медиафайл не найден в галерее направления.');

    const currentCoverUrl = current.cover ? this.mediaUrl(current.cover) : null;
    const nextCover = currentCoverUrl === url
      ? nextGallery.find((item) => this.mediaType(item) === 'image') || null
      : current.cover || null;
    const updated = await DanceStyleRepository.updateMedia(id, nextCover, nextGallery);
    if (!updated) throw new Error('Не удалось удалить медиа направления.');
    return updated;
  }

  static async setCover(id: number, url: string): Promise<DanceStyleRecord> {
    const current = await this.getById(id, true);
    const image = (current.gallery || []).find((item) =>
      this.mediaUrl(item) === url && this.mediaType(item) === 'image'
    );
    if (!image) throw new Error('Обложкой можно сделать только фото из галереи направления.');
    const updated = await DanceStyleRepository.updateMedia(id, image, current.gallery || []);
    if (!updated) throw new Error('Не удалось изменить обложку направления.');
    return updated;
  }

  static async isMediaReferenced(url: string): Promise<boolean> {
    return DanceStyleRepository.isMediaReferenced(url);
  }

  static async remove(id: number): Promise<void> {
    const current = await DanceStyleRepository.findById(id);
    if (!current) throw new Error('Стиль танца не найден');
    if (!current.is_active) return;
    const archived = await DanceStyleRepository.setActive(id, false);
    if (!archived) throw new Error('Не удалось переместить стиль в архив');
  }

  static async setActive(id: number, isActive: boolean): Promise<DanceStyleRecord> {
    if (typeof isActive !== 'boolean') throw new Error('Некорректный статус стиля');
    const current = await DanceStyleRepository.findById(id);
    if (!current) throw new Error('Стиль танца не найден');
    const updated = await DanceStyleRepository.setActive(id, isActive);
    if (!updated) throw new Error('Не удалось изменить статус стиля');
    return updated;
  }

  static async permanentlyDelete(id: number): Promise<void> {
    const current = await DanceStyleRepository.findById(id);
    if (!current) throw new Error('Стиль танца не найден');
    if (current.is_active) throw new Error('Сначала переместите стиль в архив');
    await DanceStyleRepository.delete(id);
  }

  private static validate(data: DanceStyleInput) {
    if (!data.name?.trim()) throw new Error('Укажите название стиля');
    if (!['beginner', 'intermediate', 'advanced'].includes(data.difficulty)) {
      throw new Error('Выберите корректный уровень сложности');
    }
    if (data.benefits !== undefined && (!Array.isArray(data.benefits) || data.benefits.length > 20 ||
      data.benefits.some((benefit) => typeof benefit !== 'string' || benefit.trim().length > 100))) {
      throw new Error('Укажите не более 20 преимуществ длиной до 100 символов каждое.');
    }
  }

  private static normalizeBenefits(benefits: string[] | undefined): string[] {
    return [...new Set((benefits || []).map((benefit) => benefit.trim()).filter(Boolean))];
  }

  private static mediaUrl(media: string | { url: string; type?: string }): string {
    return typeof media === 'string' ? media : media.url;
  }

  private static mediaType(media: string | { url: string; type?: string }): 'image' | 'video' {
    const url = this.mediaUrl(media);
    if (typeof media !== 'string' && media.type) return media.type === 'video' ? 'video' : 'image';
    return /\.(mp4|webm)(\?|$)/i.test(url) ? 'video' : 'image';
  }
}
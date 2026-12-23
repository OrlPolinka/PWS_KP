import { NewsRepository, UserRepository } from '../repositories';
import { News } from '../types';

export class NewsService {
  static async getNewsById(id: string): Promise<News> {
    const news = await NewsRepository.findById(id);
    if (!news) {
      throw new Error('Новость не найдена');
    }
    return news;
  }

  static async getAllNews(filters?: { is_published?: boolean }): Promise<News[]> {
    return NewsRepository.findAll(filters);
  }

  static async createNews(data: {
    title: string;
    content: string;
    image_url?: string;
    author_id: string;
  }): Promise<News> {
    const user = await UserRepository.findById(data.author_id);
    if (!user) {
      throw new Error('Автор не найден');
    }

    if (user.role !== 'admin') {
      throw new Error('Создавать новости могут только администраторы');
    }

    if (!data.title || data.title.trim() === '') {
      throw new Error('Заголовок не может быть пустым');
    }

    if (!data.content || data.content.trim() === '') {
      throw new Error('Содержание не может быть пустым');
    }

    const news = await NewsRepository.create(data);
    return news;
  }

  static async updateNews(id: string, data: Partial<News>): Promise<News> {
    const news = await NewsRepository.findById(id);
    if (!news) {
      throw new Error('Новость не найдена');
    }

    const updated = await NewsRepository.update(id, data);
    if (!updated) {
      throw new Error('Не удалось обновить новость');
    }

    return updated;
  }

  static async deleteNews(id: string): Promise<void> {
    const news = await NewsRepository.findById(id);
    if (!news) {
      throw new Error('Новость не найдена');
    }

    const deleted = await NewsRepository.delete(id);
    if (!deleted) {
      throw new Error('Не удалось удалить новость');
    }
  }

  static async setNewsPublished(id: string, isPublished: boolean): Promise<News> {
    const news = await NewsRepository.findById(id);
    if (!news) {
      throw new Error('Новость не найдена');
    }

    const updated = await NewsRepository.setPublished(id, isPublished);
    if (!updated) {
      throw new Error('Не удалось обновить статус публикации новости');
    }

    return updated;
  }
}

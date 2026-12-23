import { NotificationRepository, UserRepository } from '../repositories';
import { Notification } from '../types';

export class NotificationService {
  static async getNotificationById(id: string): Promise<Notification> {
    const notification = await NotificationRepository.findById(id);
    if (!notification) {
      throw new Error('Уведомление не найдено');
    }
    return notification;
  }

  static async getUserNotifications(userId: string, filters?: { is_read?: boolean }): Promise<Notification[]> {
    const user = await UserRepository.findById(userId);
    if (!user) {
      throw new Error('Пользователь не найден');
    }

    return NotificationRepository.findByUserId(userId, filters);
  }

  static async createNotification(data: {
    user_id: string;
    type: string;
    title: string;
    message: string;
    data?: any;
  }): Promise<Notification> {
    const user = await UserRepository.findById(data.user_id);
    if (!user) {
      throw new Error('Пользователь не найден');
    }

    if (!data.title || data.title.trim() === '') {
      throw new Error('Заголовок не может быть пустым');
    }

    if (!data.message || data.message.trim() === '') {
      throw new Error('Текст не может быть пустым');
    }

    const notification = await NotificationRepository.create(data);
    return notification;
  }

  static async markAsRead(id: string, userId: string): Promise<Notification> {
    const notification = await NotificationRepository.findById(id);
    if (!notification) {
      throw new Error('Уведомление не найдено');
    }

    if (notification.user_id !== userId) {
      throw new Error('Пользователь может отмечать прочитанными только свои уведомления');
    }

    const updated = await NotificationRepository.markAsRead(id);
    if (!updated) {
      throw new Error('Не удалось отметить уведомление прочитанным');
    }

    return updated;
  }

  static async markAllAsRead(userId: string): Promise<void> {
    const user = await UserRepository.findById(userId);
    if (!user) {
      throw new Error('Пользователь не найден');
    }

    await NotificationRepository.markAllAsRead(userId);
  }

  static async getUnreadCount(userId: string): Promise<number> {
    const user = await UserRepository.findById(userId);
    if (!user) {
      throw new Error('Пользователь не найден');
    }

    return NotificationRepository.getUnreadCount(userId);
  }

  static async deleteNotification(id: string, userId: string): Promise<void> {
    const notification = await NotificationRepository.findById(id);
    if (!notification) {
      throw new Error('Уведомление не найдено');
    }

    if (notification.user_id !== userId) {
      throw new Error('Пользователь может удалять только свои уведомления');
    }

    const deleted = await NotificationRepository.delete(id);
    if (!deleted) {
      throw new Error('Не удалось удалить уведомление');
    }
  }
}

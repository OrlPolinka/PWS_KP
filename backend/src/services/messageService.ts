import { MessageRepository, UserRepository } from '../repositories';
import { Message } from '../types';

export class MessageService {
  static async getContacts(userId: string, search = '', role?: string, excludeClients = false) {
    const allowedRoles = ['admin', 'trainer', 'client'];
    if (role && !allowedRoles.includes(role)) {
      throw new Error('Некорректный фильтр роли');
    }

    return MessageRepository.getContacts(userId, search.trim().slice(0, 100), role, excludeClients);
  }

  static async getMessageById(id: number): Promise<Message> {
    const message = await MessageRepository.findById(id);
    if (!message) {
      throw new Error('Сообщение не найдено');
    }
    return message;
  }

  static async sendMessage(data: {
    sender_id: string;
    receiver_id: string;
    content: string;
  }): Promise<Message> {
    if (data.sender_id === data.receiver_id) {
      throw new Error('Нельзя отправить сообщение самому себе');
    }

    const sender = await UserRepository.findById(data.sender_id);
    if (!sender) {
      throw new Error('Отправитель не найден');
    }

    const receiver = await UserRepository.findById(data.receiver_id);
    if (!receiver) {
      throw new Error('Получатель не найден');
    }

    if (sender.role === 'client' && receiver.role === 'client') {
      throw new Error('Клиенты не могут начинать диалог с другими клиентами');
    }

    if (!sender.is_active || !receiver.is_active) {
      throw new Error('Один или оба пользователя неактивны');
    }

    if (!data.content || data.content.trim() === '') {
      throw new Error('Текст сообщения не может быть пустым');
    }

    if (data.content.trim().length > 5000) {
      throw new Error('Сообщение не может содержать более 5000 символов');
    }

    const message = await MessageRepository.create(data);
    return message;
  }

  static async editMessage(id: number, senderId: string, content: string): Promise<Message> {
    const message = await MessageRepository.findById(id);
    if (!message) {
      throw new Error('Сообщение не найдено');
    }

    if (message.sender_id !== senderId) {
      throw new Error('Редактировать сообщение может только отправитель');
    }

    if (!content || content.trim() === '') {
      throw new Error('Текст сообщения не может быть пустым');
    }

    if (content.trim().length > 5000) {
      throw new Error('Сообщение не может содержать более 5000 символов');
    }

    const updated = await MessageRepository.update(id, { content });
    if (!updated) {
      throw new Error('Не удалось изменить сообщение');
    }

    return updated;
  }

  static async getDialog(userId1: string, userId2: string, limit?: number): Promise<Message[]> {
    const user1 = await UserRepository.findById(userId1);
    const user2 = await UserRepository.findById(userId2);

    if (!user1 || !user2) {
      throw new Error('Один или оба пользователя не найдены');
    }

    if (user1.role === 'client' && user2.role === 'client') {
      throw new Error('Клиенты не могут открывать диалоги с другими клиентами');
    }

    return MessageRepository.getDialog(userId1, userId2, limit);
  }

  static async getUserConversations(userId: string): Promise<any[]> {
    const user = await UserRepository.findById(userId);
    if (!user) {
      throw new Error('Пользователь не найден');
    }

    return MessageRepository.getUserConversations(userId, user.role === 'client');
  }

  static async markMessageAsRead(id: number, userId: string): Promise<Message> {
    const message = await MessageRepository.findById(id);
    if (!message) {
      throw new Error('Сообщение не найдено');
    }

    if (message.receiver_id !== userId) {
      throw new Error('Отметить сообщение прочитанным может только получатель');
    }

    const updated = await MessageRepository.markAsRead(id);
    if (!updated) {
      throw new Error('Не удалось отметить сообщение прочитанным');
    }

    return updated;
  }

  static async markConversationAsRead(userId1: string, userId2: string): Promise<void> {
    const user1 = await UserRepository.findById(userId1);
    const user2 = await UserRepository.findById(userId2);

    if (!user1 || !user2) {
      throw new Error('Один или оба пользователя не найдены');
    }

    await MessageRepository.markConversationAsRead(userId1, userId2);
  }

  static async getUnreadCount(userId: string): Promise<number> {
    const user = await UserRepository.findById(userId);
    if (!user) {
      throw new Error('Пользователь не найден');
    }

    return MessageRepository.getUnreadCount(userId);
  }

  static async deleteMessage(id: number, senderId: string): Promise<void> {
    const message = await MessageRepository.findById(id);
    if (!message) {
      throw new Error('Сообщение не найдено');
    }

    if (message.sender_id !== senderId) {
      throw new Error('Удалить сообщение может только отправитель');
    }

    const deleted = await MessageRepository.delete(id, senderId);
    if (!deleted) {
      throw new Error('Не удалось удалить сообщение');
    }
  }
}

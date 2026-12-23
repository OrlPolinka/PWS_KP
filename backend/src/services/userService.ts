import { UserRepository } from '../repositories';
import { PublicUser, User, UserRole } from '../types';
import QRCode from 'qrcode';
import bcrypt from 'bcryptjs';
import { randomUUID } from 'crypto';
import { validatePassword } from '../utils/passwordValidation';

export class UserService {
  static async getUserById(id: string): Promise<User> {
    const user = await UserRepository.findById(id);
    if (!user) {
      throw new Error('Пользователь не найден');
    }
    return user;
  }

  static async getPublicUserById(id: string): Promise<PublicUser> {
    const user = await this.getUserById(id);
    return {
      id: user.id,
      email: user.email,
      role: user.role,
      full_name: user.full_name,
      phone: user.phone,
      photo_url: user.photo_url,
      is_active: user.is_active,
      created_at: user.created_at,
    };
  }

  static async getAllUsers(filters?: {
    role?: UserRole;
    is_active?: boolean;
    search?: string;
  }): Promise<PublicUser[]> {
    return UserRepository.findAll(filters);
  }

  static async createUserByAdmin(data: {
    email: string;
    password: string;
    role: UserRole;
    full_name: string;
    phone?: string;
    createdBy: string;
  }): Promise<User> {
    validatePassword(data.password);
    const existingUser = await UserRepository.findByEmail(data.email);
    if (existingUser) {
      throw new Error('Этот адрес электронной почты уже зарегистрирован');
    }

    // Admin cannot create another admin with the same ID (themselves)
    if (data.role === 'admin' && data.createdBy === data.email) {
      throw new Error('Администратор не может создать самого себя');
    }

    const passwordHash = await bcrypt.hash(data.password, 10);
    const user = await UserRepository.create({
      email: data.email,
      password_hash: passwordHash,
      role: data.role,
      full_name: data.full_name,
      phone: data.phone,
    });

    // Generate QR code for clients
    if (data.role === 'client') {
      await this.generateQRCode(user.id);
    }

    return user;
  }

  static async updateUser(id: string, data: Partial<User>): Promise<User> {
    const user = await UserRepository.findById(id);
    if (!user) {
      throw new Error('Пользователь не найден');
    }

    const updatedUser = await UserRepository.update(id, data);
    if (!updatedUser) {
      throw new Error('Не удалось обновить пользователя');
    }

    return updatedUser;
  }

  static async updateMyProfile(
    userId: string,
    data: { full_name?: unknown; email?: unknown; phone?: unknown; current_password?: unknown; new_password?: unknown },
    photoUrl?: string
  ): Promise<User> {
    const user = await this.getUserById(userId);
    const fullName = typeof data.full_name === 'string' ? data.full_name.trim() : '';
    const email = typeof data.email === 'string' ? data.email.trim().toLowerCase() : '';
    const rawPhone = typeof data.phone === 'string' ? data.phone.trim() : '';
    const phone = rawPhone.replace(/[\s\u00a0\u202f().-]/g, '');

    if (fullName.length < 2 || fullName.length > 100) {
      throw new Error('Имя должно содержать от 2 до 100 символов.');
    }
    if (
      email.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)
    ) {
      throw new Error('Введите корректный адрес электронной почты.');
    }
    if (
      phone &&
      (!/^\+?\d+$/.test(phone) || phone.replace(/\D/g, '').length < 7 || phone.replace(/\D/g, '').length > 15)
    ) {
      throw new Error('Введите корректный номер телефона (от 7 до 15 цифр).');
    }

    const existingEmailUser = await UserRepository.findByEmail(email);
    if (existingEmailUser && existingEmailUser.id !== userId) {
      throw new Error('Этот адрес электронной почты уже используется.');
    }

    const updateData: Partial<User> = { full_name: fullName, email, phone };
    if (photoUrl) updateData.photo_url = photoUrl;

    const newPassword = typeof data.new_password === 'string' ? data.new_password : '';
    if (newPassword) {
      validatePassword(newPassword);

      if (user.password_hash) {
        const currentPassword = typeof data.current_password === 'string' ? data.current_password : '';
        if (!currentPassword || !(await bcrypt.compare(currentPassword, user.password_hash))) {
          throw new Error('Текущий пароль указан неверно.');
        }
      }
      updateData.password_hash = await bcrypt.hash(newPassword, 10);
    }

    const updatedUser = await UserRepository.update(userId, updateData);
    if (!updatedUser) throw new Error('Не удалось сохранить профиль.');
    return updatedUser;
  }

  static async deleteUser(id: string): Promise<void> {
    const user = await UserRepository.findById(id);
    if (!user) {
      throw new Error('Пользователь не найден');
    }

    const deleted = await UserRepository.delete(id);
    if (!deleted) {
      throw new Error('Не удалось удалить пользователя');
    }
  }

  static async deleteClientAccount(id: string): Promise<string | undefined> {
    const deleted = await UserRepository.deleteClientAccount(id);
    if (!deleted) throw new Error('Пользователь не найден');
    return deleted.photo_url || undefined;
  }

  static async deactivateUser(id: string): Promise<User> {
    const user = await UserRepository.findById(id);
    if (!user) {
      throw new Error('Пользователь не найден');
    }

    const deactivated = await UserRepository.deactivate(id);
    if (!deactivated) {
      throw new Error('Не удалось деактивировать пользователя');
    }

    return deactivated;
  }

  static async activateUser(id: string): Promise<User> {
    const user = await UserRepository.findById(id);
    if (!user) {
      throw new Error('Пользователь не найден');
    }

    const activated = await UserRepository.activate(id);
    if (!activated) {
      throw new Error('Не удалось активировать пользователя');
    }

    return activated;
  }

  static async generateQRCode(userId: string): Promise<string> {
    const user = await UserRepository.findById(userId);
    if (!user) {
      throw new Error('Пользователь не найден');
    }

    if (user.role !== 'client') {
      throw new Error('QR-код доступен только для клиентов');
    }

    if (!user.qr_token) {
      const qrToken = randomUUID();
      await UserRepository.update(userId, { qr_token: qrToken });
      user.qr_token = qrToken;
    }

    const qrCodeDataUrl = await QRCode.toDataURL(user.qr_token.toString());
    return qrCodeDataUrl;
  }

  static async getUserByQRToken(qrToken: string): Promise<User> {
    const user = await UserRepository.findByQrToken(qrToken);
    if (!user) {
      throw new Error('Пользователь не найден');
    }
    return user;
  }

  static async getUserByClientCode(clientCode: string): Promise<User> {
    const user = await UserRepository.findByClientCode(clientCode);
    if (!user) {
      throw new Error('Пользователь не найден');
    }
    return user;
  }
}

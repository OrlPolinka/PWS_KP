import { BookingRepository, ScheduleRepository, TrainerRepository, UserRepository } from '../repositories';
import { Booking } from '../types';

export class BookingService {
  static async markPastBookingsAsNoShow(): Promise<number> {
    return BookingRepository.markPastBookingsAsNoShow();
  }

  static async getBookingById(id: string): Promise<Booking> {
    const booking = await BookingRepository.findById(id);
    if (!booking) {
      throw new Error('Запись не найдена');
    }
    return booking;
  }

  static async getClientBookings(clientId: string, filters?: { status?: string }): Promise<Booking[]> {
    const user = await UserRepository.findById(clientId);
    if (!user) {
      throw new Error('Пользователь не найден');
    }

    if (user.role !== 'client') {
      throw new Error('Пользователь должен быть клиентом');
    }

    return BookingRepository.findByClientId(clientId, filters);
  }

  static async getScheduleBookings(scheduleId: string, trainerUserId: string): Promise<Booking[]> {
    const schedule = await ScheduleRepository.findById(scheduleId);
    const trainer = await TrainerRepository.findByUserId(trainerUserId);
    if (!schedule || !trainer || schedule.trainer_id !== trainer.id) {
      throw new Error('Можно просматривать записи только на собственное занятие.');
    }

    return BookingRepository.findByScheduleId(scheduleId);
  }

  static async getAttendanceRoster(scheduleId: string, classDate: string, trainerUserId: string): Promise<any[]> {
    await this.validateTrainerScheduleDate(scheduleId, classDate, trainerUserId);
    return BookingRepository.findAttendanceRoster(scheduleId, classDate, trainerUserId);
  }

  static async markAttendanceByIdentifier(
    scheduleId: string,
    classDate: string,
    identifier: string,
    trainerUserId: string,
    isPresent: boolean
  ): Promise<any> {
    await this.validateTrainerScheduleDate(scheduleId, classDate, trainerUserId);
    if (typeof identifier !== 'string' || !identifier.trim()) {
      throw new Error('Введите номер клиента или отсканируйте QR-код.');
    }
    if (typeof isPresent !== 'boolean') {
      throw new Error('Выберите, отметить ли клиента как присутствующего.');
    }
    return BookingRepository.markAttendanceByIdentifier(
      scheduleId,
      classDate,
      identifier.trim(),
      trainerUserId,
      isPresent
    );
  }

  private static async validateTrainerScheduleDate(
    scheduleId: string,
    classDate: string,
    trainerUserId: string
  ): Promise<void> {
    const schedule = await ScheduleRepository.findById(scheduleId);
    const trainer = await TrainerRepository.findByUserId(trainerUserId);
    if (!schedule || !trainer || schedule.trainer_id !== trainer.id) {
      throw new Error('Можно отмечать посещаемость только на собственном занятии.');
    }
    const date = new Date(`${classDate}T00:00:00Z`);
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(classDate) ||
      Number.isNaN(date.getTime()) ||
      date.toISOString().slice(0, 10) !== classDate ||
      (date.getUTCDay() || 7) !== schedule.day_of_week
    ) {
      throw new Error('Дата не соответствует дню занятия.');
    }
  }

  static async createBooking(data: {
    schedule_id: string;
    client_id: string;
    class_date: string;
  }): Promise<Booking> {
    const user = await UserRepository.findById(data.client_id);
    if (!user) {
      throw new Error('Пользователь не найден');
    }

    if (user.role !== 'client') {
      throw new Error('Пользователь должен быть клиентом');
    }

    const schedule = await ScheduleRepository.findById(data.schedule_id);
    if (!schedule) {
      throw new Error('Занятие не найдено');
    }

    if (schedule.status !== 'scheduled') {
      throw new Error('Нельзя записаться на отменённое или завершённое занятие');
    }

    const requestedDate = new Date(`${data.class_date}T00:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data.class_date) || Number.isNaN(requestedDate.getTime())) {
      throw new Error('Укажите корректную дату занятия');
    }
    if (requestedDate.toISOString().slice(0, 10) !== data.class_date) {
      throw new Error('Укажите корректную дату занятия');
    }
    const requestedDay = requestedDate.getUTCDay() || 7;
    if (requestedDay !== schedule.day_of_week) {
      throw new Error('Выбранная дата не соответствует дню занятия в расписании');
    }
    const requestedStart = new Date(`${data.class_date}T${schedule.start_time}`);
    if (requestedStart.getTime() <= Date.now()) {
      throw new Error('Нельзя записаться на прошедшее занятие');
    }

    const existingBooking = await BookingRepository.findByClientAndSchedule(
      data.client_id,
      data.schedule_id,
      data.class_date
    );
    if (existingBooking && existingBooking.status === 'booked') {
      throw new Error('Вы уже записаны на это занятие');
    }

    if (await BookingRepository.hasOverlappingBooking(
      data.client_id,
      data.class_date,
      schedule.start_time,
      schedule.end_time
    )) {
      throw new Error('У вас уже есть запись на занятие в это время');
    }

    const capacity = await ScheduleRepository.checkCapacity(data.schedule_id, data.class_date);
    if (capacity.current >= capacity.max) {
      throw new Error('На занятие больше нет свободных мест');
    }

    const booking = await BookingRepository.create(data);
    return booking;
  }

  static async cancelBooking(bookingId: string, cancelledBy: string): Promise<Booking> {
    const booking = await BookingRepository.findById(bookingId);
    if (!booking) {
      throw new Error('Запись не найдена');
    }

    if (booking.status !== 'booked') {
      throw new Error('Запись нельзя отменить');
    }

    const user = await UserRepository.findById(cancelledBy);
    if (!user) {
      throw new Error('Пользователь не найден');
    }

    if (user.role === 'client' && booking.client_id !== cancelledBy) {
      throw new Error('Клиент может отменять только свои записи');
    }

    const cancelled = await BookingRepository.cancel(bookingId, cancelledBy);
    if (!cancelled) {
      throw new Error('Не удалось отменить запись');
    }

    return cancelled;
  }

  static async checkInBooking(bookingId: string, checkedInBy: string): Promise<Booking> {
    const booking = await BookingRepository.findById(bookingId);
    if (!booking) {
      throw new Error('Запись не найдена');
    }

    if (booking.status !== 'booked') {
      throw new Error('Запись неактивна');
    }

    if (booking.checked_in) {
      throw new Error('Клиент уже отметил своё посещение');
    }

    const checkedIn = await BookingRepository.checkIn(bookingId, checkedInBy);
    if (!checkedIn) {
      throw new Error('Не удалось отметить посещение клиента');
    }

    return checkedIn;
  }

  static async getClientVisitHistory(clientId: string, limit?: number): Promise<any[]> {
    const user = await UserRepository.findById(clientId);
    if (!user) {
      throw new Error('Пользователь не найден');
    }

    if (user.role !== 'client') {
      throw new Error('Пользователь должен быть клиентом');
    }

    return BookingRepository.getClientVisitHistory(clientId, limit);
  }
}

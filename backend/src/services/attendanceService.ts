import { AttendanceRepository, BookingRepository, ScheduleRepository, TrainerRepository } from '../repositories';

export class AttendanceService {
  static async markAttendance(data: {
    booking_id: string;
    trainer_id: string;
    is_present: boolean;
    notes?: string;
  }): Promise<any> {
    const booking = await BookingRepository.findById(data.booking_id);
    if (!booking) {
      throw new Error('Запись не найдена');
    }

    if (booking.status !== 'booked') {
      throw new Error('Посещение можно отметить только для активной записи');
    }

    const schedule = await ScheduleRepository.findById(booking.schedule_id);
    if (!schedule || schedule.trainer_id !== data.trainer_id) {
      throw new Error('Посещение можно отметить только на своём занятии');
    }

    const existing = await AttendanceRepository.findByBookingId(data.booking_id);
    if (existing) {
      throw new Error('Посещение уже отмечено для этой записи');
    }

    return AttendanceRepository.create(data);
  }

  static async getAttendanceById(id: number): Promise<any> {
    const attendance = await AttendanceRepository.findById(id);
    if (!attendance) {
      throw new Error('Запись о посещении не найдена');
    }
    return attendance;
  }

  static async getTrainerAttendance(trainerId: string, filters?: {
    date_from?: Date;
    date_to?: Date;
  }): Promise<any[]> {
    const trainer = await TrainerRepository.findById(trainerId);
    if (!trainer) {
      throw new Error('Тренер не найден');
    }

    return AttendanceRepository.findByTrainerId(trainerId, filters);
  }

  static async updateAttendance(id: number, trainerId: string, data: {
    is_present?: boolean;
    notes?: string;
  }): Promise<any> {
    const trainer = await TrainerRepository.findByUserId(trainerId);
    if (!trainer) {
      throw new Error('Тренер не найден');
    }

    const updated = await AttendanceRepository.update(id, trainer.id, data);
    if (!updated) throw new Error('Не удалось обновить данные о посещении');
    return updated;
  }
}

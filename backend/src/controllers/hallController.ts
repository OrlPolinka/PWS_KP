import { Request, Response } from 'express';
import { HallService } from '../services';
import { AppError } from '../middleware/errorHandler';

export class HallController {
  static async getAll(_req: Request, res: Response) {
    res.json(await HallService.getAll());
  }

  static async create(req: Request, res: Response) {
    try {
      res.status(201).json(await HallService.create(req.body));
    } catch (error: any) {
      throw new AppError(400, error.message);
    }
  }

  static async update(req: Request, res: Response) {
    try {
      res.json(await HallService.update(Number(req.params.id), req.body));
    } catch (error: any) {
      throw new AppError(400, error.message);
    }
  }

  static async setActive(req: Request, res: Response) {
    try {
      res.json(await HallService.setActive(Number(req.params.id), req.body.is_active));
    } catch (error: any) {
      throw new AppError(400, error.message);
    }
  }

  static async permanentlyDelete(req: Request, res: Response) {
    try {
      await HallService.permanentlyDelete(Number(req.params.id));
      res.json({ message: 'Зал удалён насовсем.' });
    } catch (error: any) {
      throw new AppError(400, error.message);
    }
  }
}

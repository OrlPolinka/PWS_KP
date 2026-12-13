import { Request, Response } from 'express';
import { DanceStyleService } from '../services';
import { AppError } from '../middleware/errorHandler';
import { removeStyleMediaFile, styleMediaUrl } from '../middleware/styleMediaUpload';

export class DanceStyleController {
  static async getById(req: Request, res: Response) {
    try {
      res.json(await DanceStyleService.getById(Number(req.params.id), req.user?.role === 'admin'));
    } catch (error: any) {
      throw new AppError(404, error.message);
    }
  }

  static async getAll(req: Request, res: Response) {
    try {
      res.json(await DanceStyleService.getAll(req.user?.role === 'admin'));
    } catch (error: any) {
      throw new AppError(400, error.message);
    }
  }

  static async create(req: Request, res: Response) {
    try {
      res.status(201).json(await DanceStyleService.create(req.body));
    } catch (error: any) {
      throw new AppError(400, error.message);
    }
  }

  static async update(req: Request, res: Response) {
    try {
      res.json(await DanceStyleService.update(Number(req.params.id), req.body));
    } catch (error: any) {
      throw new AppError(400, error.message);
    }
  }

  static async remove(req: Request, res: Response) {
    try {
      await DanceStyleService.remove(Number(req.params.id));
      res.json({ message: 'Стиль танца перемещён в архив' });
    } catch (error: any) {
      throw new AppError(400, error.message);
    }
  }

  static async setActive(req: Request, res: Response) {
    try {
      res.json(await DanceStyleService.setActive(Number(req.params.id), req.body.is_active));
    } catch (error: any) {
      throw new AppError(400, error.message);
    }
  }

  static async permanentlyDelete(req: Request, res: Response) {
    try {
      await DanceStyleService.permanentlyDelete(Number(req.params.id));
      res.json({ message: 'Стиль танца удалён насовсем' });
    } catch (error: any) {
      throw new AppError(400, error.message);
    }
  }

  static async uploadMedia(req: Request, res: Response) {
    const files = (req.files || []) as Express.Multer.File[];
    try {
      if (!files.length) throw new AppError(400, 'Выберите фото или видео для загрузки.');
      const media = files.map((file) => ({
        url: styleMediaUrl(file.filename),
        type: file.mimetype.startsWith('video/') ? 'video' as const : 'image' as const,
      }));
      res.status(201).json(await DanceStyleService.addMedia(Number(req.params.id), media));
    } catch (error: any) {
      files.forEach((file) => removeStyleMediaFile(styleMediaUrl(file.filename)));
      if (error instanceof AppError) throw error;
      throw new AppError(400, error.message);
    }
  }

  static async removeMedia(req: Request, res: Response) {
    try {
      const { url } = req.body as { url?: unknown };
      if (typeof url !== 'string') throw new AppError(400, 'Не удалось определить медиафайл для удаления.');
      const style = await DanceStyleService.removeMedia(Number(req.params.id), url);
      if (!await DanceStyleService.isMediaReferenced(url)) removeStyleMediaFile(url);
      res.json(style);
    } catch (error: any) {
      if (error instanceof AppError) throw error;
      throw new AppError(400, error.message);
    }
  }

  static async setCover(req: Request, res: Response) {
    try {
      const { url } = req.body as { url?: unknown };
      if (typeof url !== 'string') throw new AppError(400, 'Не удалось определить фото для обложки.');
      res.json(await DanceStyleService.setCover(Number(req.params.id), url));
    } catch (error: any) {
      if (error instanceof AppError) throw error;
      throw new AppError(400, error.message);
    }
  }
}
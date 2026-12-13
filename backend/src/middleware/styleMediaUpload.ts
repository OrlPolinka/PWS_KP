import { randomUUID } from 'crypto';
import fs from 'fs';
import path from 'path';
import multer from 'multer';

const styleMediaDirectory = path.resolve(__dirname, '../../uploads/style-media');
fs.mkdirSync(styleMediaDirectory, { recursive: true });

const extensions: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
};

export const styleMediaUpload = multer({
  storage: multer.diskStorage({
    destination: styleMediaDirectory,
    filename: (_req, file, callback) => callback(null, `${randomUUID()}${extensions[file.mimetype] || ''}`),
  }),
  limits: { fileSize: 25 * 1024 * 1024, files: 8 },
  fileFilter: (_req, file, callback) => {
    if (!extensions[file.mimetype]) {
      callback(new Error('Разрешены изображения JPEG, PNG, WebP, GIF и видео MP4 или WebM.'));
      return;
    }
    callback(null, true);
  },
});

export const styleMediaUrl = (filename: string): string => `/uploads/style-media/${filename}`;

export const removeStyleMediaFile = (url: string): void => {
  const match = url.match(/^\/uploads\/style-media\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp|gif|mp4|webm))$/i);
  if (!match) return;
  const filename = match[1];
  const resolvedPath = path.resolve(styleMediaDirectory, filename);
  if (path.dirname(resolvedPath) === styleMediaDirectory && fs.existsSync(resolvedPath)) {
    fs.unlinkSync(resolvedPath);
  }
};

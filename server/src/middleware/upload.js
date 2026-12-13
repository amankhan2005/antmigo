// One file per request, held in memory (max 5 MB) and checked by content before it is stored.
import multer from 'multer';
import { UPLOADS } from '@antmigo/shared/constants';
import { AppError, badRequest } from '../lib/errors.js';

const parser = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: UPLOADS.MAX_BYTES, files: 1, fields: 5, fieldSize: 1024, parts: 6 },
});

/** Parse a multipart body with a single file in field `file`. */
export function singleFile(req, res, next) {
  parser.single('file')(req, res, (err) => {
    if (!err) return next();
    if (err.code === 'LIMIT_FILE_SIZE') {
      return next(new AppError(413, 'FILE_TOO_LARGE', 'The file is too large. Please upload a file under 5 MB.'));
    }
    if (err instanceof multer.MulterError) return next(badRequest('UPLOAD_INVALID', 'Please upload exactly one file in the "file" field.'));
    next(err);
  });
}

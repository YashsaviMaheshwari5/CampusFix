// Multer multipart/form-data uploads ko receive karke disk par save karta hai; callback completion/error batata hai.
// Buffer image ke raw bytes rakhta hai; fs/promises file ko async read/remove karta hai; path filenames sambhalta hai.
// async/await aur try/catch validation, cleanup aur errors handle karte hain.
import multer from 'multer';
import { Buffer } from 'node:buffer';
import path from 'node:path';
import { open, unlink } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { AppError } from '../utils/AppError.js';
import { isAllowedImageSignature, isAllowedImageType, MAX_IMAGE_SIZE, MAX_IMAGE_FILES } from '../utils/imageValidation.js';
import { uploadDirectory } from '../utils/uploadDirectory.js';

export async function removeUploadedFiles(files = []) {
  await Promise.allSettled(files.map((file) => unlink(file.path)));
}

export function createImageUploadMiddleware(fieldName, directory = uploadDirectory) {
  const storage = multer.diskStorage({ destination: directory, filename: (_req, file, cb) => cb(null, `${randomUUID()}${path.extname(file.originalname).toLowerCase()}`) });
  const upload = multer({
    storage,
    limits: { fileSize: MAX_IMAGE_SIZE, files: MAX_IMAGE_FILES },
    fileFilter: (_req, file, cb) => {
      if (isAllowedImageType(file.originalname, file.mimetype)) return cb(null, true);
      return cb(new AppError('Upload a valid JPEG, PNG, GIF, or WebP image.', 400, 'INVALID_FILE_TYPE'));
    },
  });
  return function imageUpload(req, res, next) {
    upload.array(fieldName, MAX_IMAGE_FILES)(req, res, async (error) => {
      if (error) { await removeUploadedFiles(req.files); return next(error); }
      try {
        for (const file of req.files || []) {
          const handle = await open(file.path, 'r');
          const header = Buffer.alloc(12);
          try { await handle.read(header, 0, header.length, 0); }
          finally { await handle.close(); }
          if (!isAllowedImageSignature(header, file.mimetype)) throw new AppError('The uploaded file content does not match a supported image type.', 400, 'INVALID_FILE_TYPE');
        }
        next();
      } catch (validationError) {
        await removeUploadedFiles(req.files);
        next(validationError);
      }
    });
  };
}

const complaintImageUpload = createImageUploadMiddleware('attachments');
const resolutionEvidenceUpload = createImageUploadMiddleware('evidence');
export function complaintImages(req, res, next) { return complaintImageUpload(req, res, next); }
export function resolutionEvidenceImages(req, res, next) { return resolutionEvidenceUpload(req, res, next); }

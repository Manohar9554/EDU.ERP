const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const multer = require('multer');
const { AppError } = require('./errorHandler');

const MATERIALS_UPLOAD_DIR = path.join(__dirname, '..', 'uploads', 'materials');
const MAX_FILE_SIZE_BYTES = 20 * 1024 * 1024; // 20 MB

const ALLOWED_EXTENSIONS = new Set([
  '.pdf',
  '.doc',
  '.docx',
  '.ppt',
  '.pptx',
  '.xls',
  '.xlsx',
  '.csv',
  '.txt',
  '.md',
  '.zip',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
]);

function ensureUploadDir() {
  fs.mkdirSync(MATERIALS_UPLOAD_DIR, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    ensureUploadDir();
    cb(null, MATERIALS_UPLOAD_DIR);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(String(file.originalname || '')).toLowerCase();
    const safeExt = ALLOWED_EXTENSIONS.has(ext) ? ext : '';
    cb(null, `${Date.now()}-${crypto.randomUUID()}${safeExt}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: MAX_FILE_SIZE_BYTES },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(String(file.originalname || '')).toLowerCase();
    if (!ALLOWED_EXTENSIONS.has(ext)) {
      return cb(
        new AppError(
          400,
          'INVALID_FILE_TYPE',
          `Unsupported file type "${ext || 'unknown'}". Allowed: PDF, Word, PPT, Excel, CSV, TXT, MD, ZIP, or images.`
        )
      );
    }
    return cb(null, true);
  },
});

/** Wraps multer single-file upload so size/type errors pass cleanly to errorHandler. */
function handleMaterialUpload(fieldName = 'file') {
  const middleware = upload.single(fieldName);
  return (req, res, next) => {
    middleware(req, res, (err) => {
      if (!err) return next();
      if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          return next(new AppError(400, 'FILE_TOO_LARGE', 'File must be 20 MB or smaller.'));
        }
        return next(new AppError(400, 'UPLOAD_ERROR', err.message));
      }
      return next(err);
    });
  };
}

module.exports = {
  MATERIALS_UPLOAD_DIR,
  MAX_FILE_SIZE_BYTES,
  ALLOWED_EXTENSIONS,
  ensureUploadDir,
  handleMaterialUpload,
};

const path = require('node:path');
const multer = require('multer');
const { AppError } = require('./errorHandler');

const MAX_STUDENT_CSV_BYTES = 2 * 1024 * 1024; // 2 MB

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_STUDENT_CSV_BYTES, files: 1 },
  fileFilter: (_req, file, cb) => {
    const extension = path.extname(String(file.originalname || '')).toLowerCase();
    const mimetype = String(file.mimetype || '').toLowerCase();

    if (extension === '.csv' || mimetype === 'text/csv') {
      return cb(null, true);
    }

    return cb(
      new AppError(
        400,
        'INVALID_FILE_TYPE',
        'Upload a .csv file (text/csv). Excel workbooks must be saved as CSV first.'
      )
    );
  },
});

/** Wraps multer memory upload so size/type errors pass cleanly to errorHandler. */
function handleStudentCsvUpload(fieldName = 'file') {
  const middleware = upload.single(fieldName);
  return (req, res, next) => {
    middleware(req, res, (err) => {
      if (!err) return next();

      if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') {
          return next(new AppError(400, 'FILE_TOO_LARGE', 'CSV file must be 2 MB or smaller.'));
        }
        if (err.code === 'LIMIT_UNEXPECTED_FILE') {
          return next(
            new AppError(400, 'UPLOAD_ERROR', 'Upload exactly one CSV file in the "file" field.')
          );
        }
        return next(new AppError(400, 'UPLOAD_ERROR', err.message));
      }

      return next(err);
    });
  };
}

module.exports = {
  MAX_STUDENT_CSV_BYTES,
  handleStudentCsvUpload,
};

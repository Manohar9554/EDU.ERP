/**
 * Small RFC-4180 CSV reader used by the bulk student import.
 * Handles quoted commas, escaped double quotes, CRLF/LF endings, and the
 * UTF-8 BOM that Excel prepends to exported CSV files.
 */

const { AppError } = require('../middleware/errorHandler');

const MAX_STUDENT_IMPORT_ROWS = 500;

const STUDENT_IMPORT_HEADERS = [
  'name',
  'email',
  'roll_number',
  'program_code',
  'semester',
  'division_name',
  'teaching_group_name',
  'phone',
  'admission_batch',
];

const REQUIRED_STUDENT_IMPORT_HEADERS = ['name', 'email', 'roll_number', 'program_code', 'semester'];

const HEADER_ALIASES = {
  rollno: 'roll_number',
  roll_no: 'roll_number',
  rollnumber: 'roll_number',
  roll: 'roll_number',
  enrollment_no: 'roll_number',
  enrollment_number: 'roll_number',
  program: 'program_code',
  programcode: 'program_code',
  program_name: 'program_code',
  division: 'division_name',
  divisionname: 'division_name',
  teaching_group: 'teaching_group_name',
  teachinggroup: 'teaching_group_name',
  teaching_group_code: 'teaching_group_name',
  group: 'teaching_group_name',
  group_name: 'teaching_group_name',
  batch: 'admission_batch',
  mobile: 'phone',
  phone_number: 'phone',
  mobile_number: 'phone',
};

function normalizeHeader(value) {
  const normalized = String(value ?? '')
    .replace(/^\uFEFF/, '')
    .trim()
    .toLowerCase()
    .replace(/[\s\-/.]+/g, '_')
    .replace(/_+/g, '_');
  return HEADER_ALIASES[normalized] || normalized;
}

function createCsvError(code, message, details = null) {
  return new AppError(400, code, message, details);
}

/**
 * Parses a CSV string into records retaining their original 1-based line
 * number (header is line 1, so the first data row is line 2).
 */
function parseCsvRecords(text) {
  const source = String(text ?? '').replace(/^\uFEFF/, '');
  if (!source.trim()) {
    throw createCsvError('EMPTY_CSV', 'The uploaded CSV file is empty.');
  }

  const records = [];
  let record = [];
  let field = '';
  let inQuotes = false;
  let line = 1;
  let recordStartLine = 1;

  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];

    if (inQuotes) {
      if (char === '"') {
        if (source[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
        if (char === '\n') line += 1;
      }
      continue;
    }

    if (char === '"') {
      inQuotes = true;
    } else if (char === ',') {
      record.push(field);
      field = '';
    } else if (char === '\r' || char === '\n') {
      if (char === '\r' && source[index + 1] === '\n') index += 1;
      record.push(field);
      field = '';
      records.push({ values: record, line: recordStartLine });
      record = [];
      line += 1;
      recordStartLine = line;
    } else {
      field += char;
    }
  }

  if (inQuotes) {
    throw createCsvError('INVALID_CSV', 'The CSV file contains an unclosed quoted field.');
  }

  if (field !== '' || record.length > 0) {
    record.push(field);
    records.push({ values: record, line: recordStartLine });
  }

  return records;
}

/**
 * Reads the header, validates required columns, and maps data rows to objects.
 * Embedded newlines inside quoted fields are preserved as part of the value.
 */
function parseStudentImportCsv(text) {
  const records = parseCsvRecords(text).filter((record) =>
    record.values.some((value) => String(value ?? '').trim() !== '')
  );

  if (records.length === 0) {
    throw createCsvError('EMPTY_CSV', 'The uploaded CSV file is empty.');
  }

  const headerRecord = records[0];
  const headers = headerRecord.values.map(normalizeHeader);
  const seenHeaders = new Set();
  const duplicateHeaders = new Set();

  headers.forEach((header) => {
    if (!header) return;
    if (seenHeaders.has(header)) duplicateHeaders.add(header);
    seenHeaders.add(header);
  });

  if (duplicateHeaders.size > 0) {
    throw createCsvError(
      'INVALID_CSV_HEADERS',
      `The CSV header contains duplicate column(s): ${Array.from(duplicateHeaders).join(', ')}.`,
      { duplicateHeaders: Array.from(duplicateHeaders) }
    );
  }

  const missingHeaders = REQUIRED_STUDENT_IMPORT_HEADERS.filter((header) => !seenHeaders.has(header));
  if (missingHeaders.length > 0) {
    throw createCsvError(
      'INVALID_CSV_HEADERS',
      `The CSV is missing required column(s): ${missingHeaders.join(', ')}.`,
      { missingHeaders }
    );
  }

  const dataRecords = records.slice(1);
  if (dataRecords.length === 0) {
    throw createCsvError('EMPTY_CSV', 'The CSV must contain at least one student row below the header.');
  }
  if (dataRecords.length > MAX_STUDENT_IMPORT_ROWS) {
    throw createCsvError(
      'CSV_ROW_LIMIT_EXCEEDED',
      `The CSV contains ${dataRecords.length} student rows. The maximum per upload is ${MAX_STUDENT_IMPORT_ROWS}.`,
      { rowCount: dataRecords.length, maxRows: MAX_STUDENT_IMPORT_ROWS }
    );
  }

  const rows = dataRecords.map((record) => {
    const values = {};
    headers.forEach((header, columnIndex) => {
      if (!header) return;
      values[header] = String(record.values[columnIndex] ?? '').trim();
    });
    return { rowNumber: record.line, values };
  });

  return { headers, rows };
}

module.exports = {
  MAX_STUDENT_IMPORT_ROWS,
  REQUIRED_STUDENT_IMPORT_HEADERS,
  STUDENT_IMPORT_HEADERS,
  normalizeHeader,
  parseCsvRecords,
  parseStudentImportCsv,
};

/**
 * Batch-aware matching helpers for admission_batch across subjects, divisions, and students.
 * Rule: if the holder (student or division) has a non-empty admission_batch, only subjects
 * of that exact batch match. If the holder's admission_batch is empty/NULL, keep legacy behavior.
 */

function normalizeBatch(value) {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  return trimmed || null;
}

/**
 * Derives admission batch from leading two-digit enrollment year prefix
 * (e.g. "24032211046" -> "2024-25", "25032211001" -> "2025-26").
 */
function deriveBatchFromRollNumber(rollNumber) {
  const trimmed = typeof rollNumber === 'string' ? rollNumber.trim() : '';
  const match = trimmed.match(/^(\d{2})/);
  if (!match) return null;
  const yy = Number(match[1]);
  if (!Number.isInteger(yy) || yy < 0 || yy > 99) return null;
  const nextYy = (yy + 1) % 100;
  return `20${String(yy).padStart(2, '0')}-${String(nextYy).padStart(2, '0')}`;
}

function matchesBatch(holderBatch, subjectBatch) {
  const holder = normalizeBatch(holderBatch);
  if (!holder) return true;
  const subject = normalizeBatch(subjectBatch);
  return subject === holder;
}

function sqlBatchMatches(holderColExpr, subjectColExpr) {
  return `(NULLIF(TRIM(COALESCE(${holderColExpr}, '')), '') IS NULL OR ${subjectColExpr} = NULLIF(TRIM(COALESCE(${holderColExpr}, '')), ''))`;
}

function sqlParamBatchMatches(paramIndex, subjectColExpr) {
  return `($${paramIndex}::text IS NULL OR ${subjectColExpr} = $${paramIndex})`;
}

module.exports = {
  normalizeBatch,
  deriveBatchFromRollNumber,
  matchesBatch,
  sqlBatchMatches,
  sqlParamBatchMatches,
};

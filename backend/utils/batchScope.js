/**
 * Batch-aware matching helpers for admission_batch across subjects, divisions, and students.
 * Rule: if the holder (student or division) has a non-empty admission_batch, only subjects
 * of that exact batch match. If the holder's admission_batch is empty/NULL, keep legacy behavior.
 */

function normalizeBatch(value) {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  return trimmed || null;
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
  matchesBatch,
  sqlBatchMatches,
  sqlParamBatchMatches,
};

const db = require('../config/db');
const { AppError } = require('../middleware/errorHandler');

const VALID_RULES = new Set(['plain', 'best_of', 'attendance_slab']);
const VALID_OWNER_SCOPES = new Set(['shared', 'lecture', 'lab', 'system']);

function round1(value) {
  return Math.round((Number(value) + Number.EPSILON) * 10) / 10;
}

function resolveProfileCode(subject) {
  if (!subject) {
    throw new AppError(400, 'SUBJECT_REQUIRED', 'Subject metadata is required to resolve assessment profile.');
  }
  const hasPractical = Boolean(subject.has_practical ?? subject.hasPractical);
  const ceMax = Number(subject.ce_max ?? subject.ceMax);
  const totalMarks = Number(subject.total_marks ?? subject.totalMarks ?? ceMax * 2);

  if (hasPractical) {
    if (ceMax !== 50 || totalMarks !== 100) {
      throw new AppError(
        400,
        'UNSUPPORTED_SUBJECT_SCHEME',
        `Practical subject must have CE 50 / Total 100 (got CE ${ceMax} / Total ${totalMarks}).`
      );
    }
    return 'practical';
  }
  if (ceMax === 25 && totalMarks === 50) return 'theory-50';
  if (ceMax === 50 && totalMarks === 100) return 'theory-100';

  throw new AppError(
    400,
    'UNSUPPORTED_SUBJECT_SCHEME',
    `Unsupported subject exam scheme: hasPractical=${hasPractical}, CE=${ceMax}, Total=${totalMarks}.`
  );
}

function validateProfileConfig(profile, components) {
  if (!profile || !profile.code) {
    throw new AppError(400, 'INVALID_PROFILE', 'Assessment profile is missing.');
  }
  const ceMax = Number(profile.ceMax ?? profile.ce_max);
  if (!Number.isFinite(ceMax) || ceMax <= 0) {
    throw new AppError(400, 'INVALID_PROFILE', `Profile "${profile.code}" has invalid ce_max.`);
  }
  if (!Array.isArray(components) || components.length === 0) {
    throw new AppError(400, 'INVALID_PROFILE', `Profile "${profile.code}" has no components configured.`);
  }

  let sum = 0;
  const seenKeys = new Set();

  for (const comp of components) {
    const key = String(comp.componentKey ?? comp.component_key ?? comp.key ?? '').trim();
    const label = String(comp.label ?? '').trim();
    const maxMarks = Number(comp.maxMarks ?? comp.max_marks);
    const rule = String(comp.rule ?? '').trim();
    const ownerScope = String(comp.ownerScope ?? comp.owner_scope ?? 'shared').trim();
    const ruleConfig = comp.ruleConfig ?? comp.rule_config ?? {};

    if (!key || !label) {
      throw new AppError(400, 'INVALID_COMPONENT', `Component in "${profile.code}" is missing key or label.`);
    }
    if (seenKeys.has(key)) {
      throw new AppError(400, 'DUPLICATE_COMPONENT', `Duplicate component "${key}" in "${profile.code}".`);
    }
    seenKeys.add(key);

    if (!Number.isFinite(maxMarks) || maxMarks <= 0) {
      throw new AppError(400, 'INVALID_COMPONENT_MAX', `Component "${key}" must have positive max_marks.`);
    }
    if (!VALID_RULES.has(rule)) {
      throw new AppError(400, 'INVALID_COMPONENT_RULE', `Component "${key}" has unsupported rule "${rule}".`);
    }
    if (!VALID_OWNER_SCOPES.has(ownerScope)) {
      throw new AppError(400, 'INVALID_COMPONENT_OWNER', `Component "${key}" has invalid owner scope "${ownerScope}".`);
    }

    if (rule === 'best_of') {
      const inputs = Array.isArray(ruleConfig.inputs) ? ruleConfig.inputs : [];
      if (inputs.length < 2) {
        throw new AppError(400, 'INVALID_BEST_OF_CONFIG', `best_of component "${key}" requires at least 2 inputs.`);
      }
      for (const inp of inputs) {
        if (!inp?.key || !inp?.label || !(Number(inp?.max) > 0)) {
          throw new AppError(400, 'INVALID_BEST_OF_INPUT', `best_of input in "${key}" requires key, label, and max > 0.`);
        }
      }
      const scaleFrom = Number(ruleConfig.scaleFrom || inputs[0].max);
      const scaleTo = Number(ruleConfig.scaleTo || maxMarks);
      if (!(scaleFrom > 0) || Math.abs(scaleTo - maxMarks) > 0.001) {
        throw new AppError(
          400,
          'INVALID_BEST_OF_SCALE',
          `best_of component "${key}" scaleTo (${scaleTo}) must match max_marks (${maxMarks}).`
        );
      }
    }

    if (rule === 'attendance_slab') {
      const slabs = Array.isArray(ruleConfig.slabs) ? ruleConfig.slabs : [];
      for (const pair of slabs) {
        if (!Array.isArray(pair) || pair.length < 2) {
          throw new AppError(400, 'INVALID_SLAB_ROW', `Invalid slab entry in "${key}".`);
        }
        const [minPct, marks] = pair;
        if (!Number.isFinite(Number(minPct)) || !Number.isFinite(Number(marks)) || Number(marks) < 0 || Number(marks) > maxMarks) {
          throw new AppError(
            400,
            'INVALID_SLAB_VALUE',
            `Attendance slab mark in "${key}" must be between 0 and ${maxMarks}.`
          );
        }
      }
    }

    sum += maxMarks;
  }

  if (Math.abs(round1(sum) - ceMax) > 0.001) {
    throw new AppError(
      400,
      'INVALID_PROFILE_SUM',
      `Profile "${profile.code}" component maxima sum to ${round1(sum)}, which does not equal ce_max (${ceMax}).`
    );
  }

  return true;
}

function validateProfileAgainstSubject(subject, profile, components) {
  validateProfileConfig(profile, components);
  const subjectCeMax = Number(subject.ce_max ?? subject.ceMax);
  const profileCeMax = Number(profile.ceMax ?? profile.ce_max);
  if (subjectCeMax !== profileCeMax) {
    throw new AppError(
      400,
      'PROFILE_CE_MISMATCH',
      `Subject ${subject.code || ''} requires CE max ${subjectCeMax}, but profile "${profile.code}" has CE max ${profileCeMax}.`
    );
  }
  return true;
}

function normalizeComponentRow(row) {
  return {
    key: row.component_key ?? row.key,
    label: row.label,
    maxMarks: Number(row.max_marks ?? row.maxMarks),
    rule: row.rule,
    ownerScope: row.owner_scope ?? row.ownerScope ?? 'shared',
    sortOrder: Number(row.sort_order ?? row.sortOrder ?? 1),
    ruleConfig: row.rule_config ?? row.ruleConfig ?? {},
  };
}

function normalizeProfileRow(row) {
  return {
    code: row.code,
    label: row.label,
    hasPractical: Boolean(row.has_practical ?? row.hasPractical),
    subjectTotal: Number(row.subject_total ?? row.subjectTotal),
    ceMax: Number(row.ce_max ?? row.ceMax),
  };
}

function parseMarkNum(v) {
  if (v === undefined || v === null || v === '' || v === 'AB') return 0;
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : 0;
}

function isInvalidCell(v, max) {
  if (v === undefined || v === null || v === '' || v === 'AB') return false;
  const n = parseFloat(v);
  return !Number.isFinite(n) || n < 0 || n > Number(max);
}

function goodMark(v, max) {
  return isInvalidCell(v, max) ? 0 : parseMarkNum(v);
}

function attendanceMarksFromSlabs(pct, slabs = []) {
  const num = Number(pct || 0);
  const sorted = [...slabs].sort((a, b) => Number(b[0]) - Number(a[0]));
  const found = sorted.find(([min]) => num >= Number(min));
  return found ? Number(found[1]) : 0;
}

function extractInputFields(components, editableKeysSet = null) {
  const fields = [];
  for (const raw of components) {
    const comp = normalizeComponentRow(raw);
    if (comp.rule === 'plain') {
      fields.push({
        k: comp.key,
        label: comp.label,
        max: comp.maxMarks,
        rule: 'plain',
        ownerScope: comp.ownerScope,
        editable: editableKeysSet ? editableKeysSet.has(comp.key) : true,
      });
    } else if (comp.rule === 'best_of') {
      const inputs = Array.isArray(comp.ruleConfig.inputs) ? comp.ruleConfig.inputs : [];
      for (const inp of inputs) {
        fields.push({
          k: inp.key,
          label: inp.label,
          max: Number(inp.max),
          rule: 'best_of_input',
          parentKey: comp.key,
          ownerScope: comp.ownerScope,
          editable: editableKeysSet ? editableKeysSet.has(inp.key) : true,
        });
      }
    } else if (comp.rule === 'attendance_slab') {
      const slabs = Array.isArray(comp.ruleConfig.slabs) ? comp.ruleConfig.slabs : [];
      fields.push({
        k: comp.key,
        label: comp.label,
        max: comp.maxMarks,
        rule: 'attendance_slab',
        slabs,
        ownerScope: comp.ownerScope,
        editable: editableKeysSet ? editableKeysSet.has(comp.key) : true,
      });
    }
  }
  return fields;
}

function isEnteredValue(v) {
  return v !== undefined && v !== null && String(v).trim() !== '';
}

function evaluateProfileScore(marksRow = {}, components = [], attPct = 0, subjectCeMax = null) {
  let total = 0;
  let best = 0;
  let bestMax = 0;
  let am = 0;
  let suggestedAm = null;
  let attMax = 0;
  let componentMaxSum = 0;
  let totalInputs = 0;
  const pendingKeys = [];
  const breakdown = {};

  for (const raw of components) {
    const comp = normalizeComponentRow(raw);
    componentMaxSum += comp.maxMarks;

    if (comp.rule === 'plain') {
      totalInputs += 1;
      const entered = marksRow[comp.key];
      if (!isEnteredValue(entered)) {
        pendingKeys.push(comp.key);
      }
      const val = round1(goodMark(entered, comp.maxMarks));
      breakdown[comp.key] = val;
      total += val;
    } else if (comp.rule === 'best_of') {
      const inputs = Array.isArray(comp.ruleConfig.inputs) ? comp.ruleConfig.inputs : [];
      for (const inp of inputs) {
        totalInputs += 1;
        if (!isEnteredValue(marksRow[inp.key])) {
          pendingKeys.push(inp.key);
        }
      }
      const scaleFrom = Number(comp.ruleConfig.scaleFrom || inputs[0]?.max || comp.maxMarks);
      const scaleTo = Number(comp.ruleConfig.scaleTo || comp.maxMarks);
      const rawBest = inputs.reduce(
        (maxVal, inp) => Math.max(maxVal, goodMark(marksRow[inp.key], Number(inp.max))),
        0
      );
      const scaled = scaleFrom > 0 ? round1((rawBest * scaleTo) / scaleFrom) : 0;
      best = Math.min(comp.maxMarks, scaled);
      bestMax += comp.maxMarks;
      breakdown[comp.key] = best;
      total += best;
    } else if (comp.rule === 'attendance_slab') {
      totalInputs += 1;
      const slabs = Array.isArray(comp.ruleConfig.slabs) ? comp.ruleConfig.slabs : [];
      if (slabs.length > 0) {
        suggestedAm = Math.min(comp.maxMarks, attendanceMarksFromSlabs(attPct, slabs));
      }
      const entered = marksRow[comp.key];
      const hasEntered = isEnteredValue(entered);
      if (!hasEntered) {
        pendingKeys.push(comp.key);
      }
      am = hasEntered ? round1(goodMark(entered, comp.maxMarks)) : 0;
      attMax += comp.maxMarks;
      breakdown[comp.key] = am;
      total += am;
    }
  }

  const effectiveCeMax = subjectCeMax !== null ? Number(subjectCeMax) : round1(componentMaxSum);
  const roundedTotal = round1(total);
  const pendingCount = pendingKeys.length;
  const isComplete = pendingCount === 0;

  return {
    best,
    bestMax,
    am,
    suggestedAm,
    attMax,
    breakdown,
    total: Math.min(effectiveCeMax, roundedTotal),
    rawTotal: roundedTotal,
    internalMax: effectiveCeMax,
    totalInputs,
    enteredCount: totalInputs - pendingCount,
    pendingCount,
    pendingKeys,
    isComplete,
    ceStatus: isComplete ? 'COMPLETE' : 'PARTIAL',
  };
}

async function loadAssessmentProfile(client, profileCode) {
  const runner = client || db;
  const [profRes, compRes] = await Promise.all([
    runner.query(
      `SELECT code, label, has_practical, subject_total, ce_max
       FROM assessment_profiles
       WHERE code = $1`,
      [profileCode]
    ),
    runner.query(
      `SELECT component_key, label, max_marks, rule, owner_scope, sort_order, rule_config
       FROM assessment_components
       WHERE profile_code = $1
       ORDER BY sort_order ASC, id ASC`,
      [profileCode]
    ),
  ]);

  if (profRes.rowCount === 0) {
    throw new AppError(400, 'PROFILE_NOT_FOUND', `Assessment profile "${profileCode}" is not configured.`);
  }

  const profile = normalizeProfileRow(profRes.rows[0]);
  const components = compRes.rows.map(normalizeComponentRow);
  validateProfileConfig(profile, components);

  return { profile, components };
}

async function loadAssessmentProfilesMap(client) {
  const runner = client || db;
  const [profRes, compRes] = await Promise.all([
    runner.query(`SELECT code, label, has_practical, subject_total, ce_max FROM assessment_profiles ORDER BY code`),
    runner.query(
      `SELECT profile_code, component_key, label, max_marks, rule, owner_scope, sort_order, rule_config
       FROM assessment_components
       ORDER BY profile_code ASC, sort_order ASC, id ASC`
    ),
  ]);

  const byProfile = new Map();
  for (const row of profRes.rows) {
    const prof = normalizeProfileRow(row);
    byProfile.set(prof.code, { profile: prof, components: [] });
  }
  for (const row of compRes.rows) {
    const entry = byProfile.get(row.profile_code);
    if (entry) entry.components.push(normalizeComponentRow(row));
  }
  for (const entry of byProfile.values()) {
    validateProfileConfig(entry.profile, entry.components);
  }
  return byProfile;
}

module.exports = {
  resolveProfileCode,
  validateProfileConfig,
  validateProfileAgainstSubject,
  parseMarkNum,
  isInvalidCell,
  attendanceMarksFromSlabs,
  extractInputFields,
  evaluateProfileScore,
  loadAssessmentProfile,
  loadAssessmentProfilesMap,
};

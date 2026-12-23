import { lazy } from 'react';
import { loadStudentOverview } from '../lib/studentApi';

/**
 * Central model registry for EDU.ERP.
 *
 * Add each new model in `src/models/<ModelName>/` and register it here
 * with `status: 'ready'` and `component: lazy(() => import('../models/...'))`.
 */
export const MODELS = [
  {
    id: 'attendance',
    title: 'Attendance',
    category: 'Academics',
    description:
      'Daily, weekly, and semester attendance across your courses with 75% safety status.',
    status: 'ready',
    icon: 'cal',
    tone: 'safe',
    liveSummary: 'Semester attendance across your courses',
    highlight: {
      value: '—',
      label: 'Overall attendance',
      status: 'Loading',
      tone: 'neutral',
    },
    component: lazy(() => import('../models/Attendance/AttendanceModule')),
  },
  {
    id: 'exam-results',
    title: 'Exam Results',
    mobileTitle: 'Results',
    category: 'Academics',
    description:
      'Semester SGPA, overall CGPA, subject-wise grades, and downloadable PDF marksheets.',
    status: 'ready',
    icon: 'trophy',
    tone: 'safe',
    liveSummary: 'Semester SGPA and overall CGPA',
    highlight: {
      value: '—',
      label: 'SGPA',
      secondary: 'CGPA —',
      status: 'Loading',
      tone: 'neutral',
    },
    component: lazy(() => import('../models/ExamResult/ResultModule')),
  },
  {
    id: 'materials',
    title: 'Study Materials',
    mobileTitle: 'Materials',
    category: 'Academics',
    description:
      'Lecture notes, lab manuals, and question papers for your current and previous semesters.',
    status: 'ready',
    icon: 'book',
    tone: 'safe',
    liveSummary: 'Current & previous semester resources',
    highlight: {
      value: '—',
      label: 'Study materials',
      status: 'Loading',
      tone: 'neutral',
    },
    component: lazy(() => import('../models/Materials/MaterialsModule')),
  },
];

export function getModelById(id) {
  return MODELS.find((m) => m.id === id) || null;
}

function formatNumber(value) {
  return value == null || Number.isNaN(Number(value)) ? '—' : Number(value).toFixed(2);
}

function withStudentData(models, overview) {
  const { student, attendance, results, materials } = overview || {};
  if (!student) return models;

  return models.map((model) => {
    if (model.id === 'attendance' && attendance) {
      const pct = attendance.overallPct;
      const tone = pct == null ? 'neutral' : attendance.aboveThreshold ? 'safe' : pct >= 60 ? 'warn' : 'bad';
      const status =
        pct == null
          ? 'Not marked'
          : attendance.aboveThreshold
            ? 'Safe'
            : pct >= 60
              ? 'Watch'
              : 'At risk';

      return {
        ...model,
        tone,
        highlight: {
          value: pct == null ? '—' : `${pct}%`,
          label: `Overall attendance · Semester ${attendance.semester}`,
          status,
          tone,
        },
        liveSummary: `${attendance.courses} course${attendance.courses === 1 ? '' : 's'} · ${attendance.attended}/${attendance.total} classes attended`,
      };
    }

    if (model.id === 'exam-results') {
      if (results) {
        const passed = String(results.status).toUpperCase() === 'PASS';
        return {
          ...model,
          tone: passed ? 'safe' : 'bad',
          highlight: {
            value: formatNumber(results.sgpa),
            label: 'SGPA',
            secondary: `CGPA ${formatNumber(results.cgpa)}`,
            status: passed ? 'Pass' : results.status,
            tone: passed ? 'safe' : 'bad',
          },
          liveSummary: `Semester ${results.semester} · SGPA ${formatNumber(results.sgpa)} · CGPA ${formatNumber(results.cgpa)} · ${passed ? 'Pass' : results.status}`,
        };
      }
      return {
        ...model,
        tone: 'neutral',
        highlight: {
          value: '—',
          label: 'SGPA',
          secondary: 'CGPA —',
          status: 'Not declared',
          tone: 'neutral',
        },
        liveSummary: 'No university exam results published yet',
      };
    }

    if (model.id === 'materials' && materials) {
      return {
        ...model,
        tone: 'safe',
        highlight: {
          value: String(materials.total ?? 0),
          label: `Resources · Sem 1–${materials.currentSemester}`,
          secondary: `${materials.previousSemestersCount} prior sem`,
          status: materials.total > 0 ? 'Available' : 'Empty',
          tone: materials.total > 0 ? 'safe' : 'neutral',
        },
        liveSummary: `${materials.currentSemesterCount} in Sem ${materials.currentSemester} · ${materials.previousSemestersCount} in previous semesters`,
      };
    }

    return model;
  });
}

/**
 * Async hub data adapter. Loads the authenticated student's live overview and
 * decorates the static module registry with their attendance and result data.
 */
export async function defaultLoadHub() {
  const overview = await loadStudentOverview();
  const { student } = overview;

  return {
    context: {
      term: student?.academicYear ? `Academic Year ${student.academicYear}` : 'Current academic year',
    },
    student,
    models: withStudentData(MODELS, overview),
  };
}

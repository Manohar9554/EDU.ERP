import { lazy } from 'react';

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
    liveSummary: 'Semester 5 · 6 courses · Above 75% target',
    highlight: {
      value: '80%',
      label: 'Overall attendance',
      status: 'Safe',
      tone: 'safe',
    },
    component: lazy(() => import('../models/Attendance/AttendanceDashboard')),
  },
  {
    id: 'exam-results',
    title: 'Exam Results',
    category: 'Academics',
    description:
      'Semester SGPA, overall CGPA, subject-wise grades, and downloadable PDF marksheets.',
    status: 'ready',
    icon: 'trophy',
    tone: 'safe',
    liveSummary: 'Semester 3 · SGPA 8.73 · CGPA 8.94 · Pass',
    highlight: {
      value: '8.73',
      label: 'SGPA',
      secondary: 'CGPA 8.94',
      status: 'Pass',
      tone: 'safe',
    },
    component: lazy(() => import('../models/ExamResult/ResultModule')),
  },
];

export function getModelById(id) {
  return MODELS.find((m) => m.id === id) || null;
}

/**
 * Async hub data adapter (mirrors the reference module's loadResult pattern).
 */
export function defaultLoadHub() {
  return Promise.resolve({
    context: { term: 'Academic Year 2025–26' },
    models: MODELS,
  });
}

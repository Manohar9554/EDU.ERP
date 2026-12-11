/**
 * Neutral fallback for portal chrome while the authenticated student profile
 * (`GET /api/student/profile`) is loading or temporarily unavailable.
 */
export const STUDENT_PROFILE = {
  name: 'Student',
  initials: 'ST',
  program: 'Student Portal',
  semester: '',
  academicYear: '',
};

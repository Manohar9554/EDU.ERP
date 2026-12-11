import { apiFetch } from './api';

function buildQuery(filters = {}) {
  const params = new URLSearchParams();
  for (const key of ['year', 'semester', 'session']) {
    if (filters[key]) params.set(key, filters[key]);
  }
  const query = params.toString();
  return query ? `?${query}` : '';
}

export async function loadStudentProfile() {
  const payload = await apiFetch('/api/student/profile');
  return payload.student;
}

export function loadStudentOverview() {
  return apiFetch('/api/student/overview');
}

export function loadStudentAttendance() {
  return apiFetch('/api/student/attendance');
}

export function loadStudentResults(filters = {}) {
  return apiFetch(`/api/student/results${buildQuery(filters)}`);
}

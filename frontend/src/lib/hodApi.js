import { apiFetch } from './api';

export function loadHodDashboard() {
  return apiFetch('/api/hod/dashboard');
}

export async function loadHodFaculty(query = '') {
  const params = new URLSearchParams();
  if (query.trim()) params.set('q', query.trim());
  const suffix = params.toString() ? `?${params.toString()}` : '';
  const payload = await apiFetch(`/api/hod/faculty${suffix}`);
  return payload.faculty || [];
}

export function createHodFaculty(data) {
  return apiFetch('/api/hod/faculty', { method: 'POST', body: data });
}

export function updateHodFaculty(id, data) {
  return apiFetch(`/api/hod/faculty/${id}`, { method: 'PUT', body: data });
}

export function loadHodAssignmentMeta(term = null) {
  const params = new URLSearchParams();
  if (term) params.set('term', String(term).toLowerCase());
  const suffix = params.toString() ? `?${params.toString()}` : '';
  return apiFetch(`/api/hod/assignments/meta${suffix}`);
}

export async function loadHodAssignments(filters = {}) {
  const params = new URLSearchParams();
  if (filters.term && filters.term !== 'all') params.set('term', String(filters.term).toLowerCase());
  if (filters.programId) params.set('programId', String(filters.programId));
  if (filters.semester) params.set('semester', String(filters.semester));
  if (filters.facultyId) params.set('facultyId', String(filters.facultyId));
  if (filters.query && filters.query.trim()) params.set('q', filters.query.trim());
  if (filters.sort) params.set('sort', String(filters.sort));
  if (filters.order) params.set('order', String(filters.order));
  const suffix = params.toString() ? `?${params.toString()}` : '';
  const payload = await apiFetch(`/api/hod/assignments${suffix}`);
  return payload.allocations || [];
}

export function createHodAssignment(data) {
  return apiFetch('/api/hod/assignments', { method: 'POST', body: data });
}

export function updateHodAssignment(id, data) {
  return apiFetch(`/api/hod/assignments/${id}`, { method: 'PUT', body: data });
}

export function deleteHodAssignment(id) {
  return apiFetch(`/api/hod/assignments/${id}`, { method: 'DELETE' });
}

export function loadHodAttendanceOverview() {
  return apiFetch('/api/hod/attendance/overview');
}

export function updateHodGeofence(data) {
  return apiFetch('/api/hod/attendance/geofence', { method: 'PUT', body: data });
}

export function startHodAttendanceSession(data) {
  return apiFetch('/api/hod/attendance/sessions', { method: 'POST', body: data });
}

export function loadHodAttendanceSession(id) {
  return apiFetch(`/api/hod/attendance/sessions/${id}`);
}

export function closeHodAttendanceSession(id, markUnscannedAbsent = false) {
  return apiFetch(`/api/hod/attendance/sessions/${id}/close`, {
    method: 'POST',
    body: { markUnscannedAbsent },
  });
}

export function saveHodManualAttendance(id, records) {
  return apiFetch(`/api/hod/attendance/sessions/${id}/manual`, {
    method: 'PUT',
    body: { records },
  });
}

export function loadHodTimetable(filters = {}) {
  const params = new URLSearchParams();
  if (filters.programId) params.set('programId', String(filters.programId));
  if (filters.semester) params.set('semester', String(filters.semester));
  if (filters.divisionId) params.set('divisionId', String(filters.divisionId));
  if (filters.facultyId) params.set('facultyId', String(filters.facultyId));
  const suffix = params.toString() ? `?${params.toString()}` : '';
  return apiFetch(`/api/hod/timetable${suffix}`);
}

export function createHodTimetableSlot(data) {
  return apiFetch('/api/hod/timetable', { method: 'POST', body: data });
}

export function updateHodTimetableSlot(id, data) {
  return apiFetch(`/api/hod/timetable/${id}`, { method: 'PUT', body: data });
}

export function deleteHodTimetableSlot(id) {
  return apiFetch(`/api/hod/timetable/${id}`, { method: 'DELETE' });
}

export function publishHodTimetable() {
  return apiFetch('/api/hod/timetable/publish', { method: 'POST', body: {} });
}

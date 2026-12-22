import { apiDownload, apiFetch } from './api';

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

export function loadStudentInternalMarks() {
  return apiFetch('/api/student/internal-marks');
}

export function submitStudentQrAttendance(data) {
  return apiFetch('/api/student/attendance/qr-scan', { method: 'POST', body: data });
}

export function loadStudentMaterials(filters = {}) {
  const params = new URLSearchParams();
  if (filters.scope) params.set('scope', filters.scope);
  if (filters.academicYearId) params.set('academicYearId', String(filters.academicYearId));
  if (filters.semester) params.set('semester', String(filters.semester));
  if (filters.subjectId) params.set('subjectId', String(filters.subjectId));
  if (filters.unitFolder && filters.unitFolder.trim()) params.set('unitFolder', filters.unitFolder.trim());
  if (filters.materialType) params.set('materialType', filters.materialType);
  if (filters.query && filters.query.trim()) params.set('q', filters.query.trim());
  const suffix = params.toString() ? `?${params.toString()}` : '';
  return apiFetch(`/api/student/materials${suffix}`);
}

export function downloadStudentMaterial(id, fileName) {
  return apiDownload(`/api/student/materials/${id}/download`, fileName);
}

export function loadStudentNotifications(category = 'all') {
  const query = category && category !== 'all' ? `?category=${encodeURIComponent(category)}` : '';
  return apiFetch(`/api/student/notifications${query}`);
}

export function loadStudentNotificationDetail(id) {
  return apiFetch(`/api/student/notifications/${id}/detail`);
}

export function markAllStudentNotificationsRead() {
  return apiFetch('/api/student/notifications/read-all', { method: 'POST', body: {} });
}

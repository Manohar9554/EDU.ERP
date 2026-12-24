import { apiDownload, apiFetch } from './api';

export function loadHodDashboard() {
  return apiFetch('/api/hod/dashboard');
}

export function loadHodFacultyMeta(query = '') {
  const params = new URLSearchParams();
  if (query.trim()) params.set('q', query.trim());
  const suffix = params.toString() ? `?${params.toString()}` : '';
  return apiFetch(`/api/hod/faculty${suffix}`);
}

export async function loadHodFaculty(query = '') {
  const payload = await loadHodFacultyMeta(query);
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
  if (filters.status) params.set('status', String(filters.status).toUpperCase());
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

function buildHodMaterialQuery(filters = {}) {
  const params = new URLSearchParams();
  if (filters.academicYearId) params.set('academicYearId', String(filters.academicYearId));
  if (filters.semester) params.set('semester', String(filters.semester));
  if (filters.subjectId) params.set('subjectId', String(filters.subjectId));
  if (filters.unitFolder && filters.unitFolder.trim()) params.set('unitFolder', filters.unitFolder.trim());
  if (filters.query && filters.query.trim()) params.set('q', filters.query.trim());
  return params.toString() ? `?${params.toString()}` : '';
}

export function loadHodMaterials(filters = {}) {
  return apiFetch(`/api/hod/materials${buildHodMaterialQuery(filters)}`);
}

export function uploadHodMaterial(formData) {
  return apiFetch('/api/hod/materials', { method: 'POST', body: formData });
}

export function updateHodMaterial(id, formData) {
  return apiFetch(`/api/hod/materials/${id}`, { method: 'PUT', body: formData });
}

export function deleteHodMaterial(id) {
  return apiFetch(`/api/hod/materials/${id}`, { method: 'DELETE' });
}

export function downloadHodMaterial(id, fileName) {
  return apiDownload(`/api/hod/materials/${id}/download`, fileName);
}

export function loadHodScoresQueue(filters = {}) {
  const params = new URLSearchParams();
  if (filters.status && filters.status !== 'ALL') params.set('status', String(filters.status).toUpperCase());
  if (filters.termId && filters.termId !== 'all') params.set('termId', String(filters.termId));
  if (filters.semester && filters.semester !== 'all') params.set('semester', String(filters.semester));
  if (filters.divisionId && filters.divisionId !== 'all') params.set('divisionId', String(filters.divisionId));
  if (filters.q && String(filters.q).trim()) params.set('q', String(filters.q).trim());
  if (filters.limit != null) params.set('limit', String(filters.limit));
  if (filters.offset != null && Number(filters.offset) > 0) params.set('offset', String(filters.offset));
  const suffix = params.toString() ? `?${params.toString()}` : '';
  return apiFetch(`/api/hod/scores/queue${suffix}`);
}

export function loadHodScoreDetail(scopeId) {
  return apiFetch(`/api/hod/scores/${scopeId}`);
}

export function approveHodScores(scopeId, reason = null) {
  return apiFetch(`/api/hod/scores/${scopeId}/approve`, {
    method: 'POST',
    body: reason ? { reason } : {},
  });
}

export function returnHodScores(scopeId, reason) {
  return apiFetch(`/api/hod/scores/${scopeId}/return`, {
    method: 'POST',
    body: { reason },
  });
}

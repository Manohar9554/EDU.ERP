import { apiDownload, apiFetch } from './api';

export function loadFacultyAttendanceWorkspace() {
  return apiFetch('/api/faculty/attendance/workspace');
}

export function startFacultyAttendanceSession(data) {
  return apiFetch('/api/faculty/attendance/sessions', { method: 'POST', body: data });
}

export function loadFacultyAttendanceSession(id) {
  return apiFetch(`/api/faculty/attendance/sessions/${id}`);
}

export function closeFacultyAttendanceSession(id, markUnscannedAbsent = false) {
  return apiFetch(`/api/faculty/attendance/sessions/${id}/close`, {
    method: 'POST',
    body: { markUnscannedAbsent },
  });
}

export function saveFacultyManualAttendance(id, records) {
  return apiFetch(`/api/faculty/attendance/sessions/${id}/manual`, {
    method: 'PUT',
    body: { records },
  });
}

export function loadFacultyScoreSubjects() {
  return apiFetch('/api/faculty/scores/subjects');
}

export function loadFacultyScoreSheet(allocationId) {
  return apiFetch(`/api/faculty/scores/${allocationId}`);
}

export function saveFacultyScoreDraft(allocationId, data) {
  return apiFetch(`/api/faculty/scores/${allocationId}/draft`, {
    method: 'PUT',
    body: data,
  });
}

export function saveAndNotifyFacultyScores(allocationId, data) {
  return apiFetch(`/api/faculty/scores/${allocationId}/notify`, {
    method: 'POST',
    body: data,
  });
}

export function submitFacultyScoreSheet(allocationId, data) {
  return apiFetch(`/api/faculty/scores/${allocationId}/submit`, {
    method: 'POST',
    body: data,
  });
}

export function reopenFacultyScoreSheet(allocationId) {
  return apiFetch(`/api/faculty/scores/${allocationId}/reopen`, {
    method: 'POST',
    body: {},
  });
}

function buildMaterialQuery(filters = {}) {
  const params = new URLSearchParams();
  if (filters.academicYearId) params.set('academicYearId', String(filters.academicYearId));
  if (filters.semester) params.set('semester', String(filters.semester));
  if (filters.subjectId) params.set('subjectId', String(filters.subjectId));
  if (filters.unitFolder && filters.unitFolder.trim()) params.set('unitFolder', filters.unitFolder.trim());
  if (filters.query && filters.query.trim()) params.set('q', filters.query.trim());
  const suffix = params.toString() ? `?${params.toString()}` : '';
  return suffix;
}

export function loadFacultyMaterials(filters = {}) {
  return apiFetch(`/api/faculty/materials${buildMaterialQuery(filters)}`);
}

export function uploadFacultyMaterial(formData) {
  return apiFetch('/api/faculty/materials', { method: 'POST', body: formData });
}

export function updateFacultyMaterial(id, formData) {
  return apiFetch(`/api/faculty/materials/${id}`, { method: 'PUT', body: formData });
}

export function deleteFacultyMaterial(id) {
  return apiFetch(`/api/faculty/materials/${id}`, { method: 'DELETE' });
}

export function downloadFacultyMaterial(id, fileName) {
  return apiDownload(`/api/faculty/materials/${id}/download`, fileName);
}

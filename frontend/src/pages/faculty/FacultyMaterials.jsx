import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useAuth } from '../../context/authUtils';
import {
  deleteFacultyMaterial,
  downloadFacultyMaterial,
  loadFacultyMaterials,
  updateFacultyMaterial,
  uploadFacultyMaterial,
} from '../../lib/facultyApi';
import {
  deleteHodMaterial,
  downloadHodMaterial,
  loadHodMaterials,
  updateHodMaterial,
  uploadHodMaterial,
} from '../../lib/hodApi';
import Button from '../../shared/Button';
import ConfirmDialog from '../../shared/ConfirmDialog';
import CustomSelect from '../../shared/CustomSelect';
import Icon from '../../shared/icons';
import PageHeader from '../../shared/PageHeader';
import useDialogA11y from '../../shared/useDialogA11y';
import '../hod/hod.css';

const TYPE_OPTIONS = [
  { value: 'NOTES', label: 'Lecture Notes' },
  { value: 'LAB', label: 'Lab Manual' },
  { value: 'SYLLABUS', label: 'Syllabus' },
  { value: 'PAPER', label: 'Question Paper' },
  { value: 'ASSIGNMENT', label: 'Assignment' },
  { value: 'REFERENCE', label: 'Reference' },
];

const TYPE_LABELS = Object.fromEntries(TYPE_OPTIONS.map((t) => [t.value, t.label]));
const NO_ASSIGNED_SUBJECTS_MSG = 'No subjects are assigned to you yet. Ask your HOD to assign subjects.';

function formatMaterialError(err, fallback) {
  if (err?.code === 'SUBJECT_NOT_ASSIGNED') {
    return 'This subject is not assigned to you. Ask your HOD to assign it before uploading or editing materials.';
  }
  return err?.message || fallback;
}

function formatBytes(bytes) {
  const b = Number(bytes || 0);
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${Math.round(b / 102.4) / 10} KB`;
  return `${Math.round((b / (1024 * 1024)) * 10) / 10} MB`;
}

export default function FacultyMaterials({ mode = 'faculty' }) {
  const isHodMode = mode === 'hod';
  const { hasPermission } = useAuth();
  const canManage = hasPermission('drive:manage');
  const [state, setState] = useState({ status: 'loading', data: null, error: '' });
  const [banner, setBanner] = useState(null);

  // Filters
  const [yearFilter, setYearFilter] = useState('');
  const [semFilter, setSemFilter] = useState('');
  const [subjFilter, setSubjFilter] = useState('');
  const [folderFilter, setFolderFilter] = useState('');
  const [query, setQuery] = useState('');
  const searchId = useId();

  // Upload / Edit modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [downloadingId, setDownloadingId] = useState(null);
  const uploadRef = useRef(null);
  const uploadCloseRef = useRef(null);

  useDialogA11y({
    open: modalOpen,
    onClose: () => {
      if (!saving) setModalOpen(false);
    },
    containerRef: uploadRef,
    initialFocusRef: uploadCloseRef,
  });

  const [form, setForm] = useState({
    academicYearId: '',
    semester: '',
    subjectId: '',
    unitFolder: 'Unit 1',
    materialType: 'NOTES',
    title: '',
    description: '',
    file: null,
  });

  const fetchMaterials = useCallback(async () => {
    setState((s) => ({ ...s, status: s.data ? s.status : 'loading', error: '' }));
    try {
      const loader = isHodMode ? loadHodMaterials : loadFacultyMaterials;
      const data = await loader({
        academicYearId: yearFilter || undefined,
        semester: semFilter || undefined,
        subjectId: subjFilter || undefined,
        unitFolder: folderFilter || undefined,
        query: query || undefined,
      });
      setState({ status: 'ready', data, error: '' });
    } catch (err) {
      setState({ status: 'error', data: null, error: err.message || 'Unable to load study materials.' });
    }
  }, [isHodMode, yearFilter, semFilter, subjFilter, folderFilter, query]);

  useEffect(() => {
    Promise.resolve().then(() => {
      fetchMaterials();
    });
  }, [fetchMaterials]);

  const meta = useMemo(
    () => state.data?.meta || { academicYears: [], subjects: [], folders: [] },
    [state.data]
  );
  const materials = state.data?.materials || [];

  const yearOptions = useMemo(
    () => [
      { value: '', label: 'All academic years' },
      ...meta.academicYears.map((y) => ({ value: String(y.id), label: y.label })),
    ],
    [meta.academicYears]
  );

  const semesterOptions = useMemo(() => {
    const sems = [...new Set(meta.subjects.map((s) => s.semester))].sort((a, b) => a - b);
    return [{ value: '', label: 'All semesters' }, ...sems.map((s) => ({ value: String(s), label: `Semester ${s}` }))];
  }, [meta.subjects]);

  const subjectFilterOptions = useMemo(
    () => [
      { value: '', label: 'All subjects' },
      ...meta.subjects
        .filter((s) => !semFilter || String(s.semester) === semFilter)
        .map((s) => ({
          value: String(s.id),
          label: `${s.code} · ${s.name}`,
          group: `Semester ${s.semester}`,
        })),
    ],
    [meta.subjects, semFilter]
  );

  const folderOptions = useMemo(
    () => [
      { value: '', label: 'All units / folders' },
      ...meta.folders.map((f) => ({ value: f, label: f })),
    ],
    [meta.folders]
  );

  const formSubjects = useMemo(() => {
    return meta.subjects
      .filter((s) => !form.semester || String(s.semester) === form.semester)
      .map((s) => ({
        value: String(s.id),
        label: `${s.code} · ${s.name}`,
        group: `Semester ${s.semester}`,
      }));
  }, [meta.subjects, form.semester]);

  const formSemesters = useMemo(() => {
    const sems = [...new Set(meta.subjects.map((s) => s.semester))].sort((a, b) => a - b);
    return [
      { value: '', label: 'All assigned semesters' },
      ...sems.map((s) => ({ value: String(s), label: `Semester ${s}` })),
    ];
  }, [meta.subjects]);

  const openUploadModal = () => {
    const activeYear = meta.academicYears.find((y) => y.isActive) || meta.academicYears[0];
    const preferredSubject = meta.subjects[0] || null;
    setEditingItem(null);
    setFormError('');
    setForm({
      academicYearId: activeYear ? String(activeYear.id) : '',
      semester: '',
      subjectId: preferredSubject ? String(preferredSubject.id) : '',
      unitFolder: 'Unit 1',
      materialType: 'NOTES',
      title: '',
      description: '',
      file: null,
    });
    setModalOpen(true);
  };

  const openEditModal = (item) => {
    setEditingItem(item);
    setFormError('');
    setForm({
      academicYearId: item.academicYearId ? String(item.academicYearId) : '',
      semester: String(item.semester),
      subjectId: String(item.subjectId),
      unitFolder: item.unitFolder || 'General',
      materialType: item.materialType || 'NOTES',
      title: item.title,
      description: item.description || '',
      file: null,
    });
    setModalOpen(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (meta.subjects.length === 0) {
      setFormError(NO_ASSIGNED_SUBJECTS_MSG);
      return;
    }
    if (!editingItem && !form.file) {
      setFormError('Choose a file to upload.');
      return;
    }
    if (!form.subjectId) {
      setFormError('Select a subject.');
      return;
    }

    setSaving(true);
    setFormError('');
    try {
      const fd = new FormData();
      if (form.academicYearId) fd.append('academicYearId', form.academicYearId);
      fd.append('subjectId', form.subjectId);
      fd.append('unitFolder', form.unitFolder.trim() || 'General');
      fd.append('materialType', form.materialType);
      fd.append('title', form.title.trim());
      fd.append('description', form.description.trim());
      if (form.file) fd.append('file', form.file);

      if (editingItem) {
        await (isHodMode ? updateHodMaterial : updateFacultyMaterial)(editingItem.id, fd);
        setBanner({ tone: 'safe', text: `Updated "${form.title.trim()}".` });
      } else {
        await (isHodMode ? uploadHodMaterial : uploadFacultyMaterial)(fd);
        setBanner({ tone: 'safe', text: `Uploaded "${form.title.trim()}" to ${form.unitFolder || 'General'}.` });
      }
      setModalOpen(false);
      await fetchMaterials();
    } catch (err) {
      setFormError(formatMaterialError(err, 'Unable to save study material.'));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await (isHodMode ? deleteHodMaterial : deleteFacultyMaterial)(deleteTarget.id);
      setDeleteTarget(null);
      setBanner({ tone: 'safe', text: `Removed "${deleteTarget.title}".` });
      await fetchMaterials();
    } catch (err) {
      setBanner({ tone: 'bad', text: formatMaterialError(err, 'Unable to delete material.') });
    } finally {
      setDeleting(false);
    }
  };

  const handleDownload = async (item) => {
    setDownloadingId(item.id);
    try {
      await (isHodMode ? downloadHodMaterial : downloadFacultyMaterial)(item.id, item.fileName);
    } catch (err) {
      setBanner({ tone: 'bad', text: err.message || 'Unable to download file.' });
    } finally {
      setDownloadingId(null);
    }
  };

  if (state.status === 'loading') {
    return (
      <div className="erp-page">
        <div className="erp-skel h-12 w-60" />
        <div className="erp-skel h-72 mt-6" />
      </div>
    );
  }

  if (state.status === 'error') {
    return (
      <div className="erp-page">
        <div className="erp-card hod-state" role="alert">
          <h2 className="erp-card-title">Unable to load Study Materials</h2>
          <p>{state.error}</p>
          <button type="button" className="erp-btn erp-btn--primary" onClick={fetchMaterials}>
            Retry
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="erp-page hod-page">
      <PageHeader
        eyebrow={isHodMode ? 'Department workspace' : 'Faculty workspace'}
        title="Study Materials"
        description={
          isHodMode
            ? 'Inspect and manage department study materials across semesters, subjects, and unit folders'
            : 'Upload, organize by Academic Year, Semester, Subject, and unit folder'
        }
        actions={
          canManage ? (
            <button type="button" className="erp-btn erp-btn--primary" onClick={openUploadModal}>
              <Icon name="upload" size={16} />
              <span>Upload Material</span>
            </button>
          ) : null
        }
      />

      {banner && (
        <div className={`hod-banner ${banner.tone === 'safe' ? 'is-safe' : 'is-bad'}`} role="status">
          <span>{banner.text}</span>
          <button type="button" className="erp-icon-btn" onClick={() => setBanner(null)} aria-label="Dismiss">
            <Icon name="close" size={14} />
          </button>
        </div>
      )}

      {!isHodMode && meta.subjects.length === 0 && (
        <div className="hod-banner is-warn" role="status">
          <span>{NO_ASSIGNED_SUBJECTS_MSG}</span>
        </div>
      )}

      {/* Filter Bar */}
      <section className="erp-card hod-section">
        <div className="hod-tt-filters hod-tt-filters--materials">
          <div className="hod-search-wrap">
            <label htmlFor={searchId} className="visually-hidden">
              Search study materials
            </label>
            <Icon name="search" size={16} className="hod-search-icon" />
            <input
              id={searchId}
              type="search"
              className="hod-search-input"
              placeholder="Search title, unit, or file…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <CustomSelect label="Academic Year" value={yearFilter} options={yearOptions} onChange={setYearFilter} />
          <CustomSelect
            label="Semester"
            value={semFilter}
            options={semesterOptions}
            onChange={(v) => {
              setSemFilter(v);
              setSubjFilter('');
            }}
          />
          <CustomSelect label="Subject" value={subjFilter} options={subjectFilterOptions} onChange={setSubjFilter} />
          <CustomSelect label="Unit / Folder" value={folderFilter} options={folderOptions} onChange={setFolderFilter} />
        </div>
      </section>

      {/* Materials Table */}
      <section className="erp-card hod-section">
        {materials.length === 0 ? (
          <div className="hod-state">
            <h2 className="erp-card-title">No study materials found</h2>
            <p>
              Upload notes, lab manuals, or previous papers so students can access them across current and past semesters.
            </p>
            {canManage ? (
              <button type="button" className="erp-btn erp-btn--secondary" onClick={openUploadModal}>
                <Icon name="upload" size={16} />
                <span>Upload first material</span>
              </button>
            ) : null}
          </div>
        ) : (
          <div className="hod-table-wrap">
            <table className="hod-table">
              <thead>
                <tr>
                  <th>Title &amp; File</th>
                  <th>Subject &amp; Sem</th>
                  <th>Unit / Folder</th>
                  <th>Type</th>
                  <th className="num">Size</th>
                  <th className="num">Actions</th>
                </tr>
              </thead>
              <tbody>
                {materials.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <strong className="erp-primary-cell">{item.title}</strong>
                      <div className="hod-cell-sub hod-mono">{item.fileName}</div>
                    </td>
                    <td>
                      <strong className="erp-primary-cell">{item.subjectCode}</strong> · Sem {item.semester}
                      <div className="hod-cell-sub">
                        {item.programCode}
                        {item.academicYearLabel ? ` · ${item.academicYearLabel}` : ''}
                      </div>
                    </td>
                    <td>
                      <span className="erp-chip erp-chip--info">{item.unitFolder}</span>
                    </td>
                    <td>
                      <span className="erp-chip">{TYPE_LABELS[item.materialType] || item.materialType}</span>
                    </td>
                    <td className="num hod-mono tabular-nums">{formatBytes(item.fileSizeBytes)}</td>
                    <td className="num">
                      <div className="erp-table-actions">
                        <button
                          type="button"
                          className="erp-table-icon-btn erp-table-icon-btn--accent"
                          disabled={downloadingId === item.id}
                          onClick={() => handleDownload(item)}
                          title={downloadingId === item.id ? 'Downloading…' : 'Download file'}
                          aria-label={downloadingId === item.id ? `Downloading ${item.title}` : `Download ${item.title}`}
                        >
                          {downloadingId === item.id ? (
                            <span className="erp-spinner" aria-hidden="true" />
                          ) : (
                            <Icon name="download" size={15} />
                          )}
                        </button>
                        {item.canEdit && canManage && (
                          <>
                            <button
                              type="button"
                              className="erp-table-icon-btn"
                              onClick={() => openEditModal(item)}
                              title="Edit material"
                              aria-label={`Edit ${item.title}`}
                            >
                              <Icon name="edit" size={15} />
                            </button>
                            <button
                              type="button"
                              className="erp-table-icon-btn erp-table-icon-btn--danger"
                              onClick={() => setDeleteTarget(item)}
                              title="Delete material"
                              aria-label={`Delete ${item.title}`}
                            >
                              <Icon name="trash" size={15} />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Upload / Edit Material Modal */}
      {modalOpen && (
        <div
          className="hod-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="mat-modal-title"
          onClick={(event) => {
            if (event.target === event.currentTarget && !saving) setModalOpen(false);
          }}
        >
          <div className="hod-modal" ref={uploadRef} tabIndex={-1}>
            <div className="hod-modal__head">
              <h2 className="erp-card-title" id="mat-modal-title">
                {editingItem ? 'Edit Study Material' : 'Upload Study Material'}
              </h2>
              <button
                ref={uploadCloseRef}
                type="button"
                className="erp-icon-btn"
                onClick={() => setModalOpen(false)}
                aria-label="Close"
              >
                <Icon name="close" size={16} />
              </button>
            </div>

            <form className="hod-form" onSubmit={handleSave}>
              <div className="hod-grid-2">
                <CustomSelect
                  label="Academic Year"
                  value={form.academicYearId}
                  options={meta.academicYears.map((y) => ({ value: String(y.id), label: y.label }))}
                  placeholder="Select academic year"
                  onChange={(v) => setForm((f) => ({ ...f, academicYearId: v }))}
                />
                <CustomSelect
                  label="Semester"
                  value={form.semester}
                  options={formSemesters}
                  placeholder="All assigned semesters"
                  onChange={(v) => setForm((f) => ({ ...f, semester: v, subjectId: '' }))}
                />
              </div>

              {meta.subjects.length === 0 ? (
                <p className="hod-form-error" role="status">
                  {NO_ASSIGNED_SUBJECTS_MSG}
                </p>
              ) : (
                <CustomSelect
                  label="Subject"
                  value={form.subjectId}
                  options={formSubjects}
                  placeholder="Select assigned subject"
                  onChange={(v) => setForm((f) => ({ ...f, subjectId: v }))}
                />
              )}

              <div className="hod-grid-2">
                <label className="hod-field">
                  <span>Unit / Folder</span>
                  <input
                    type="text"
                    list="faculty-unit-folders"
                    className="hod-input"
                    placeholder="e.g. Unit 1 - Normalization"
                    value={form.unitFolder}
                    onChange={(e) => setForm((f) => ({ ...f, unitFolder: e.target.value }))}
                    required
                  />
                  <datalist id="faculty-unit-folders">
                    {meta.folders.map((folder) => (
                      <option key={folder} value={folder} />
                    ))}
                    <option value="Unit 1" />
                    <option value="Unit 2" />
                    <option value="Lab Manual" />
                    <option value="Question Papers" />
                    <option value="Syllabus" />
                  </datalist>
                </label>

                <CustomSelect
                  label="Material Type"
                  value={form.materialType}
                  options={TYPE_OPTIONS}
                  onChange={(v) => setForm((f) => ({ ...f, materialType: v }))}
                />
              </div>

              <label className="hod-field">
                <span>Title</span>
                <input
                  type="text"
                  className="hod-input"
                  placeholder="e.g. Unit 1 Complete Notes & ER Diagrams"
                  value={form.title}
                  onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
                  required
                />
              </label>

              <label className="hod-field">
                <span>Description (optional)</span>
                <input
                  type="text"
                  className="hod-input"
                  placeholder="Topics covered or exam preparation note"
                  value={form.description}
                  onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
                />
              </label>

              <label className="hod-field">
                <span>{editingItem ? `Replace File (current: ${editingItem.fileName})` : 'Attachment File (PDF, Doc, PPT, Zip, Image — max 20 MB)'}</span>
                <input
                  type="file"
                  className="hod-input"
                  accept=".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.csv,.txt,.md,.zip,.png,.jpg,.jpeg,.webp"
                  onChange={(e) => setForm((f) => ({ ...f, file: e.target.files?.[0] || null }))}
                  required={!editingItem}
                />
              </label>

              {formError && <p className="hod-form-error" role="alert">{formError}</p>}

              <div className="hod-form-actions">
                <button type="button" className="erp-btn erp-btn--ghost" onClick={() => setModalOpen(false)}>
                  Cancel
                </button>
                <Button
                  type="submit"
                  variant="primary"
                  loading={saving}
                  loadingLabel="Saving..."
                  disabled={meta.subjects.length === 0}
                >
                  {editingItem ? 'Save Changes' : 'Upload Material'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete study material?"
        description={
          deleteTarget
            ? `Permanently remove "${deleteTarget.title}" (${deleteTarget.fileName}) from ${deleteTarget.subjectCode}? Students will lose access immediately.`
            : ''
        }
        confirmLabel="Delete Material"
        busy={deleting}
        onCancel={() => {
          if (!deleting) setDeleteTarget(null);
        }}
        onConfirm={handleDelete}
      />
    </div>
  );
}

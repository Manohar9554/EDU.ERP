import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { downloadStudentMaterial, loadStudentMaterials } from '../../lib/studentApi';
import CustomSelect from '../../shared/CustomSelect';
import PageHeader from '../../shared/PageHeader';
import SegmentedControl from '../../shared/SegmentedControl';
import Icon from '../../shared/icons';
import './materials.css';

const TYPE_LABELS = {
  NOTES: 'Notes',
  LAB: 'Lab Manual',
  SYLLABUS: 'Syllabus',
  PAPER: 'Question Paper',
  ASSIGNMENT: 'Assignment',
  REFERENCE: 'Reference',
};

function formatBytes(bytes) {
  const b = Number(bytes || 0);
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${Math.round(b / 102.4) / 10} KB`;
  return `${Math.round((b / (1024 * 1024)) * 10) / 10} MB`;
}

export default function MaterialsModule() {
  const [state, setState] = useState({ status: 'loading', payload: null, error: '' });
  const [scope, setScope] = useState('all');
  const [year, setYear] = useState('');
  const [semester, setSemester] = useState('');
  const [subjectId, setSubjectId] = useState('');
  const [folder, setFolder] = useState('');
  const [query, setQuery] = useState('');
  const [downloadingId, setDownloadingId] = useState(null);
  const [dlError, setDlError] = useState('');
  const searchId = useId();

  const fetchMaterials = useCallback(async () => {
    setState((s) => ({ ...s, status: s.payload ? s.status : 'loading', error: '' }));
    try {
      const payload = await loadStudentMaterials({
        scope,
        academicYearId: year || undefined,
        semester: semester || undefined,
        subjectId: subjectId || undefined,
        unitFolder: folder || undefined,
        query: query || undefined,
      });
      setState({ status: 'ready', payload, error: '' });
    } catch (err) {
      setState({ status: 'error', payload: null, error: err.message || 'Unable to load study materials.' });
    }
  }, [scope, year, semester, subjectId, folder, query]);

  useEffect(() => {
    Promise.resolve().then(() => {
      fetchMaterials();
    });
  }, [fetchMaterials]);

  const currentSem = state.payload?.student?.currentSemester || 1;
  const counts = state.payload?.counts || { total: 0, currentSemesterCount: 0, previousSemestersCount: 0 };
  const filtersMeta = useMemo(
    () => state.payload?.filters || { academicYears: [], semesters: [], subjects: [], folders: [] },
    [state.payload]
  );

  const scopeOptions = useMemo(
    () => [
      { value: 'all', label: `All (Sem 1–${currentSem})` },
      { value: 'current', label: `Current (Sem ${currentSem})` },
      { value: 'previous', label: 'Previous (Revision)' },
    ],
    [currentSem]
  );

  const yearOptions = useMemo(
    () => [
      { value: '', label: 'All years' },
      ...filtersMeta.academicYears.map((y) => ({ value: String(y.id), label: y.label })),
    ],
    [filtersMeta.academicYears]
  );

  const semesterOptions = useMemo(
    () => [
      { value: '', label: 'All semesters' },
      ...filtersMeta.semesters.map((s) => ({
        value: String(s),
        label: s === currentSem ? `Semester ${s} (Current)` : `Semester ${s}`,
      })),
    ],
    [filtersMeta.semesters, currentSem]
  );

  const subjectOptions = useMemo(
    () => [
      { value: '', label: 'All subjects' },
      ...filtersMeta.subjects
        .filter((s) => !semester || String(s.semester) === semester)
        .map((s) => ({ value: String(s.id), label: `${s.code} · ${s.name}` })),
    ],
    [filtersMeta.subjects, semester]
  );

  const folderOptions = useMemo(
    () => [
      { value: '', label: 'All units / folders' },
      ...filtersMeta.folders.map((f) => ({ value: f, label: f })),
    ],
    [filtersMeta.folders]
  );

  // Group materials cleanly by Subject + Unit Folder
  const grouped = useMemo(() => {
    const map = new Map();
    for (const m of state.payload?.materials || []) {
      const key = `${m.semester}:${m.subjectCode}:${m.unitFolder}`;
      if (!map.has(key)) {
        map.set(key, {
          key,
          semester: m.semester,
          subjectCode: m.subjectCode,
          subjectName: m.subjectName,
          unitFolder: m.unitFolder,
          isCurrentSemester: m.isCurrentSemester,
          items: [],
        });
      }
      map.get(key).items.push(m);
    }
    return [...map.values()];
  }, [state.payload]);

  const handleDownload = async (item) => {
    setDownloadingId(item.id);
    setDlError('');
    try {
      await downloadStudentMaterial(item.id, item.fileName);
    } catch (err) {
      setDlError(err.message || 'Could not download file.');
    } finally {
      setDownloadingId(null);
    }
  };

  if (state.status === 'loading') {
    return (
      <section className="erp-page" aria-busy="true" aria-label="Loading study materials">
        <div className="erp-skel h-10 w-60" />
        <div className="erp-skel h-24 mt-6" />
        <div className="erp-skel h-72 mt-6" />
      </section>
    );
  }

  if (state.status === 'error') {
    return (
      <section className="erp-page">
        <PageHeader
          eyebrow="Student workspace"
          title="Study Materials"
          description="Notes, lab manuals, and previous semester revision packs"
        />
        <div className="erp-card mat-state" role="alert">
          <h3>Couldn&apos;t load study materials</h3>
          <p>{state.error}</p>
          <button type="button" className="erp-btn erp-btn--primary" onClick={fetchMaterials}>
            Try again
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="erp-page">
      <PageHeader
        eyebrow="Student workspace"
        title="Study Materials"
        description={`Current Semester ${currentSem} (${counts.currentSemesterCount}) & previous semesters for revision (${counts.previousSemestersCount})`}
      />

      <div className="mat-body">
        <div className="erp-card mat-toolbar">
          <div className="mat-toolbar__top">
            <SegmentedControl
              label="Semester scope"
              value={scope}
              options={scopeOptions}
              onChange={(val) => {
                setScope(val);
                setSemester('');
                setSubjectId('');
              }}
            />
            <span className="mat-badge tabular-nums">
              {counts.total} resource{counts.total === 1 ? '' : 's'} available
            </span>
          </div>

          <div className="mat-filters">
            <div className="mat-search-wrap">
              <label htmlFor={searchId} className="visually-hidden">
                Search study materials
              </label>
              <Icon name="search" size={16} className="mat-search-icon" />
              <input
                id={searchId}
                type="search"
                className="mat-search-input"
                placeholder="Search notes, subject, unit…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
            <CustomSelect label="Academic Year" inlineLabel value={year} options={yearOptions} onChange={setYear} />
            <CustomSelect
              label="Semester"
              inlineLabel
              value={semester}
              options={semesterOptions}
              onChange={(v) => {
                setSemester(v);
                setSubjectId('');
              }}
            />
            <CustomSelect label="Subject" inlineLabel value={subjectId} options={subjectOptions} onChange={setSubjectId} />
            <CustomSelect label="Unit / Folder" inlineLabel value={folder} options={folderOptions} onChange={setFolder} />
          </div>
        </div>

        {dlError && (
          <div className="erp-card mat-state" role="alert">
            <p>{dlError}</p>
          </div>
        )}

        {grouped.length === 0 ? (
          <div className="erp-card mat-state">
            <h3>No materials match your selection</h3>
            <p>
              {counts.total === 0
                ? 'Your faculty have not uploaded study materials yet. Check back after class.'
                : 'Try switching to "All semesters" or clearing a filter to browse past semester revision files.'}
            </p>
          </div>
        ) : (
          <div className="mat-groups">
            {grouped.map((group) => (
              <article key={group.key} className="erp-card mat-group-card">
                <div className="mat-group-head">
                  <div className="mat-group-title">
                    <Icon name="folder" size={18} />
                    <h2>
                      {group.subjectCode} · {group.unitFolder}
                    </h2>
                  </div>
                  <div className="mat-item__meta">
                    <span>{group.subjectName}</span>
                    <span className={`mat-badge ${group.isCurrentSemester ? 'is-current' : 'is-prev'}`}>
                      {group.isCurrentSemester ? `Sem ${group.semester} · Current` : `Sem ${group.semester} · Revision`}
                    </span>
                  </div>
                </div>

                <div className="mat-list">
                  {group.items.map((item) => (
                    <div key={item.id} className="mat-item">
                      <div className="mat-item__main">
                        <div className="mat-item__title-row">
                          <span className="mat-item__title">{item.title}</span>
                          <span className="mat-badge">{TYPE_LABELS[item.materialType] || item.materialType}</span>
                        </div>
                        {item.description && <p className="mat-item__desc">{item.description}</p>}
                        <div className="mat-item__meta">
                          <span className="font-mono">{item.fileName}</span>
                          <span className="tabular-nums">{formatBytes(item.fileSizeBytes)}</span>
                          {item.uploadedByName && <span>By {item.uploadedByName}</span>}
                          {item.academicYearLabel && <span>{item.academicYearLabel}</span>}
                        </div>
                      </div>

                      <button
                        type="button"
                        className="erp-btn erp-btn--secondary"
                        disabled={downloadingId === item.id}
                        onClick={() => handleDownload(item)}
                      >
                        <Icon name="download" size={15} />
                        <span>{downloadingId === item.id ? 'Downloading…' : 'Download'}</span>
                      </button>
                    </div>
                  ))}
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import {
  createHodAssignment,
  deleteHodAssignment,
  loadHodAssignmentMeta,
  loadHodAssignments,
  updateHodAssignment,
} from '../../lib/hodApi';
import { useAuth } from '../../context/authUtils';
import { formatShortDate } from '../../lib/formatUtils';
import Button from '../../shared/Button';
import CustomSelect from '../../shared/CustomSelect';
import Icon from '../../shared/icons';
import SegmentedControl from '../../shared/SegmentedControl';
import TableSortHeader from '../../shared/TableSortHeader';
import {
  TERM_OPTIONS,
  semesterMatchesTerm,
  semestersForTerm,
  subjectGroupsForDivision,
  termDisplayName,
  termFromSemester,
} from '../../lib/termUtils';
import HodPageHeader from './HodPageHeader';

const SORT_OPTIONS = [
  { value: 'semester', label: 'Semester' },
  { value: 'subject_code', label: 'Subject code' },
  { value: 'subject_name', label: 'Subject name' },
  { value: 'faculty_name', label: 'Faculty name' },
  { value: 'division', label: 'Division' },
  { value: 'weekly_hours', label: 'Weekly hours' },
];

function EmptyState({ title, detail, icon = 'layers' }) {
  return (
    <div className="hod-empty">
      <span className="hod-empty__icon" aria-hidden="true">
        <Icon name={icon} size={20} />
      </span>
      <p className="hod-empty__title">{title}</p>
      <p className="hod-empty__detail">{detail}</p>
    </div>
  );
}

function normalizeBatch(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

export default function Assignments() {
  const { hasPermission } = useAuth();
  const canCreate = hasPermission('allocation:create');
  const canUpdate = hasPermission('allocation:update');
  const canDelete = hasPermission('allocation:delete');

  const [allocations, setAllocations] = useState([]);
  const [meta, setMeta] = useState({
    academicYears: [],
    programs: [],
    divisions: [],
    subjects: [],
    faculty: [],
    terms: [],
    activeTerm: null,
    selectedTerm: null,
    unassignedClasses: [],
    workloadRule: null,
  });
  const [status, setStatus] = useState('loading');
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [banner, setBanner] = useState({ type: '', text: '' });

  // Filters
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ACTIVE');
  const [programFilter, setProgramFilter] = useState('all');
  const [termFilter, setTermFilter] = useState('all');
  const [semesterFilter, setSemesterFilter] = useState('all');
  const [facultyFilter, setFacultyFilter] = useState('all');
  const [sort, setSort] = useState('semester');
  const [order, setOrder] = useState('asc');

  // Assign / Edit Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({
    academicYearId: '',
    term: 'ODD',
    programId: '',
    semester: '',
    subjectId: '',
    divisionId: '',
    batchGroup: '',
    teachingGroupId: '',
    facultyId: '',
    role: 'PRIMARY',
    roomCode: '',
    weeklyHours: 4,
  });
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // End Assignment Confirm Modal
  const [endingTarget, setEndingTarget] = useState(null);
  const [endingBusy, setEndingBusy] = useState(false);
  const [endError, setEndError] = useState('');

  const searchId = useId();
  const modalTitleId = useId();
  const endTitleId = useId();

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query), 250);
    return () => window.clearTimeout(timer);
  }, [query]);

  const reload = useCallback(
    async ({ initial = false } = {}) => {
      if (initial) setStatus('loading');
      setRefreshing(true);
      setError('');
      try {
        const [metaData, allocRows] = await Promise.all([
          loadHodAssignmentMeta(),
          loadHodAssignments({
            term: termFilter,
            status: statusFilter,
            programId: programFilter !== 'all' ? programFilter : undefined,
            semester: semesterFilter !== 'all' ? semesterFilter : undefined,
            facultyId: facultyFilter !== 'all' ? facultyFilter : undefined,
            query: debouncedQuery,
            sort,
            order,
          }),
        ]);

        setAllocations(allocRows);
        setMeta({
          academicYears: metaData.academicYears || [],
          programs: metaData.programs || [],
          divisions: metaData.divisions || [],
          subjects: metaData.subjects || [],
          faculty: metaData.faculty || [],
          terms: metaData.terms || [],
          activeTerm: metaData.activeTerm || null,
          selectedTerm: metaData.selectedTerm || null,
          unassignedClasses: metaData.unassignedClasses || [],
          workloadRule: metaData.workloadRule || null,
        });
        setStatus(allocRows.length ? 'ready' : 'empty');
      } catch (err) {
        setStatus('error');
        setError(err?.message || 'Unable to load class assignments.');
      } finally {
        setRefreshing(false);
      }
    },
    [termFilter, statusFilter, programFilter, semesterFilter, facultyFilter, debouncedQuery, sort, order]
  );

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) reload({ initial: true });
    });
    return () => {
      cancelled = true;
    };
  }, [reload]);

  const defaultAcademicYearId =
    meta.academicYears.find((y) => y.is_active)?.id || meta.academicYears[0]?.id || '';

  const filterSemesters = useMemo(
    () => semestersForTerm(termFilter === 'all' ? null : termFilter),
    [termFilter]
  );

  const semesterFilterOptions = [
    { value: 'all', label: 'All semesters' },
    ...filterSemesters.map((n) => ({ value: String(n), label: `Semester ${n}` })),
  ];

  const hasActiveFilters =
    query.trim().length > 0 ||
    statusFilter !== 'ACTIVE' ||
    programFilter !== 'all' ||
    termFilter !== 'all' ||
    semesterFilter !== 'all' ||
    facultyFilter !== 'all';

  const visibleUnassigned = useMemo(() => {
    const q = debouncedQuery.trim().toLowerCase();
    return (meta.unassignedClasses || []).filter((item) => {
      if (termFilter !== 'all' && item.termType !== termFilter) return false;
      if (programFilter !== 'all' && String(item.programId) !== String(programFilter)) return false;
      if (semesterFilter !== 'all' && Number(item.semester) !== Number(semesterFilter)) return false;
      if (
        q &&
        !`${item.subjectCode} ${item.subjectName} ${item.divisionName} ${item.programName}`
          .toLowerCase()
          .includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [meta.unassignedClasses, termFilter, programFilter, semesterFilter, debouncedQuery]);

  const subjectsForProgramSemester = useCallback(
    (progId, sem, targetTerm = form.term) =>
      meta.subjects.filter(
        (s) =>
          String(s.programId) === String(progId) &&
          Number(s.semester) === Number(sem) &&
          semesterMatchesTerm(s.semester, targetTerm)
      ),
    [meta.subjects, form.term]
  );

  const pickDefaultsForProgramSem = useCallback(
    (progId, sem, targetTerm = 'ODD', preferredBatch = null) => {
      const divs = meta.divisions.filter(
        (d) =>
          String(d.programId) === String(progId) &&
          Number(d.semester) === Number(sem) &&
          semesterMatchesTerm(d.semester, targetTerm)
      );
      const firstDiv = divs[0] || null;
      const groups = subjectGroupsForDivision(
        subjectsForProgramSemester(progId, sem, targetTerm),
        firstDiv
      );
      const holderBatch = normalizeBatch(firstDiv?.admissionBatch);
      const chosenGroup =
        groups.find((g) => preferredBatch && g.batch === preferredBatch) ||
        groups.find((g) => holderBatch && g.batch === holderBatch) ||
        groups[0] ||
        null;

      return {
        subjectId: chosenGroup?.subjects?.[0]?.id || '',
        divisionId: firstDiv?.id || '',
        batchGroup: chosenGroup?.key || '',
        teachingGroupId: '',
      };
    },
    [meta.divisions, subjectsForProgramSemester]
  );

  const defaultSemesterForProgram = useCallback(
    (progId, targetTerm = 'ODD') => {
      const program = meta.programs.find((p) => String(p.id) === String(progId));
      const allowed = semestersForTerm(targetTerm || 'ODD', program?.totalSemesters || 8);
      const withBoth = allowed.find(
        (sem) =>
          meta.divisions.some(
            (d) => String(d.programId) === String(progId) && Number(d.semester) === sem
          ) &&
          meta.subjects.some(
            (s) => String(s.programId) === String(progId) && Number(s.semester) === sem
          )
      );
      const withDivision = allowed.find((sem) =>
        meta.divisions.some(
          (d) => String(d.programId) === String(progId) && Number(d.semester) === sem
        )
      );
      const withSubject = allowed.find((sem) =>
        meta.subjects.some(
          (s) => String(s.programId) === String(progId) && Number(s.semester) === sem
        )
      );
      return withBoth || withDivision || withSubject || allowed[0] || 1;
    },
    [meta.programs, meta.divisions, meta.subjects]
  );

  const openAdd = () => {
    const initialTerm =
      termFilter === 'ODD' || termFilter === 'EVEN'
        ? termFilter
        : meta.activeTerm?.termType || 'ODD';
    const firstProg = meta.programs[0];
    const defaultSem = defaultSemesterForProgram(firstProg?.id || '', initialTerm);
    const defaults = pickDefaultsForProgramSem(firstProg?.id || '', defaultSem, initialTerm);

    setEditing(null);
    setForm({
      academicYearId: defaultAcademicYearId,
      term: initialTerm,
      programId: firstProg?.id || '',
      semester: defaultSem,
      subjectId: defaults.subjectId,
      divisionId: defaults.divisionId,
      batchGroup: defaults.batchGroup,
      teachingGroupId: '',
      facultyId: meta.faculty[0]?.id || '',
      role: 'PRIMARY',
      roomCode: '',
      weeklyHours: 4,
    });
    setFormError('');
    setModalOpen(true);
  };

  const openAssignUnassigned = (item) => {
    setEditing(null);
    setForm({
      academicYearId: item.academicYearId || defaultAcademicYearId,
      term: item.termType || termFromSemester(item.semester) || 'ODD',
      programId: item.programId,
      semester: item.semester,
      subjectId: item.subjectId,
      divisionId: item.divisionId,
      batchGroup: item.subjectBatch || 'UNASSIGNED',
      teachingGroupId: '',
      facultyId: meta.faculty[0]?.id || '',
      role: 'PRIMARY',
      roomCode: '',
      weeklyHours: item.weeklyHoursRecommended || 4,
    });
    setFormError('');
    setModalOpen(true);
  };

  const openEdit = (row) => {
    setEditing(row);
    setForm({
      academicYearId: row.academicYearId || defaultAcademicYearId,
      term: row.termType || termFromSemester(row.semester) || 'ODD',
      programId: row.programId,
      semester: row.semester,
      subjectId: row.subjectId,
      divisionId: row.divisionId,
      batchGroup: row.subjectBatch || 'UNASSIGNED',
      teachingGroupId: row.teachingGroupId || '',
      facultyId: row.facultyId,
      role: row.role || 'PRIMARY',
      roomCode: row.roomCode || '',
      weeklyHours: row.weeklyHours || 4,
    });
    setFormError('');
    setModalOpen(true);
  };

  const closeModal = () => {
    if (submitting) return;
    setModalOpen(false);
    setEditing(null);
    setFormError('');
  };

  const modalDivisions = useMemo(
    () =>
      meta.divisions.filter(
        (d) =>
          String(d.programId) === String(form.programId) &&
          Number(d.semester) === Number(form.semester) &&
          semesterMatchesTerm(d.semester, form.term)
      ),
    [meta.divisions, form.programId, form.semester, form.term]
  );

  const activeModalDivision =
    modalDivisions.find((d) => String(d.id) === String(form.divisionId)) || modalDivisions[0] || null;

  const modalTeachingGroups = activeModalDivision?.teachingGroups || [];

  const modalSubjectGroups = useMemo(
    () =>
      subjectGroupsForDivision(
        subjectsForProgramSemester(form.programId, form.semester, form.term),
        activeModalDivision
      ),
    [subjectsForProgramSemester, form.programId, form.semester, form.term, activeModalDivision]
  );

  const selectedBatchGroup =
    modalSubjectGroups.find((group) => group.key === form.batchGroup)?.key ||
    modalSubjectGroups[0]?.key ||
    '';

  const modalSubjects =
    modalSubjectGroups.find((group) => group.key === selectedBatchGroup)?.subjects || [];

  const maxProgramSemesters =
    meta.programs.find((p) => String(p.id) === String(form.programId))?.totalSemesters || 8;
  const modalSemesterOptions = semestersForTerm(form.term || 'ODD', maxProgramSemesters).map((n) => ({
    value: n,
    label: `Semester ${n}`,
  }));

  const facultyHoursForModalTerm = useCallback(
    (facultyMember) => {
      if (!facultyMember) return 0;
      const ayId = Number(form.academicYearId || defaultAcademicYearId || 0);
      const key = `${ayId}:${form.term}`;
      if (
        facultyMember.termHoursByKey &&
        Object.prototype.hasOwnProperty.call(facultyMember.termHoursByKey, key)
      ) {
        return Number(facultyMember.termHoursByKey[key] || 0);
      }
      if (ayId && facultyMember.termHoursByKey) {
        return 0;
      }
      return Number(facultyMember.allocatedHours || 0);
    },
    [form.academicYearId, form.term, defaultAcademicYearId]
  );

  const selectedFaculty = meta.faculty.find((f) => String(f.id) === String(form.facultyId)) || null;
  const workloadProjection = useMemo(() => {
    if (!selectedFaculty) return null;
    const targetAyId = Number(form.academicYearId || defaultAcademicYearId || 0);
    const prevHours =
      editing &&
      editing.isActive !== false &&
      String(editing.facultyId) === String(selectedFaculty.id) &&
      Number(editing.academicYearId || 0) === targetAyId &&
      (editing.termType || termFromSemester(editing.semester)) === form.term
        ? Number(editing.weeklyHours || 0)
        : 0;
    const current = Math.max(0, facultyHoursForModalTerm(selectedFaculty) - prevHours);
    const added = Math.max(0, Number(form.weeklyHours || 0));
    const max = Number(selectedFaculty.maxWeeklyHours || 18);
    const projected = current + added;
    return {
      current,
      projected,
      max,
      overload: projected > max,
      pct: Math.min(100, Math.round((projected / Math.max(1, max)) * 100)),
    };
  }, [selectedFaculty, editing, form.weeklyHours, form.academicYearId, form.term, defaultAcademicYearId, facultyHoursForModalTerm]);

  const submitForm = async (event) => {
    event.preventDefault();
    if (submitting) return;

    const effectiveDivisionId = activeModalDivision?.id || '';
    const effectiveSubjectId = modalSubjects.some((s) => String(s.id) === String(form.subjectId))
      ? form.subjectId
      : modalSubjects[0]?.id || '';

    if (!effectiveDivisionId || !effectiveSubjectId || !form.facultyId) {
      setFormError('Select a valid subject, division, and faculty member.');
      return;
    }
    if (!semesterMatchesTerm(form.semester, form.term)) {
      setFormError(
        `Semester ${form.semester} is a ${termDisplayName(form.semester % 2 === 1 ? 'ODD' : 'EVEN')}-term semester.`
      );
      return;
    }

    setSubmitting(true);
    setFormError('');
    try {
      const payload = {
        academicYearId: form.academicYearId ? Number(form.academicYearId) : null,
        term: form.term,
        facultyId: Number(form.facultyId),
        subjectId: Number(effectiveSubjectId),
        divisionId: Number(effectiveDivisionId),
        teachingGroupId: form.teachingGroupId ? Number(form.teachingGroupId) : null,
        role: form.role || 'PRIMARY',
        roomCode: form.roomCode.trim() ? form.roomCode.trim().toUpperCase() : null,
        weeklyHours: Number(form.weeklyHours),
      };

      const res = editing
        ? await updateHodAssignment(editing.id, payload)
        : await createHodAssignment(payload);

      const wl = res.workload;
      setBanner({
        type: wl?.overload ? 'warn' : 'safe',
        text: wl?.overload
          ? `Assignment saved. Note: ${res.allocation.facultyName} is now at ${wl.projectedHours}/${wl.maxWeeklyHours} hrs/wk for the ${termDisplayName(form.term)} term.`
          : editing
            ? `Updated assignment for ${res.allocation.subjectCode}.`
            : `Assigned ${res.allocation.facultyName} to ${res.allocation.subjectCode} (${res.allocation.divisionName}) for the ${termDisplayName(form.term)} term.`,
      });
      setModalOpen(false);
      setEditing(null);
      await reload();
    } catch (err) {
      setFormError(err?.message || 'Unable to save assignment.');
    } finally {
      setSubmitting(false);
    }
  };

  const confirmEndAssignment = async () => {
    if (!endingTarget || endingBusy) return;
    setEndingBusy(true);
    setEndError('');
    try {
      await deleteHodAssignment(endingTarget.id);
      setBanner({
        type: 'safe',
        text: `Ended assignment for ${endingTarget.subjectCode} (${endingTarget.divisionName}).`,
      });
      setEndingTarget(null);
      await reload();
    } catch (err) {
      setEndError(err?.message || 'Unable to end assignment.');
    } finally {
      setEndingBusy(false);
    }
  };

  const toggleHeaderSort = (field) => {
    if (field === 'subject_name' && (sort === 'subject_code' || sort === 'subject_name')) {
      setOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'));
      return;
    }
    if (sort === field) {
      setOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSort(field);
      setOrder('asc');
    }
  };

  return (
    <div className="erp-page">
      <HodPageHeader
        eyebrow="Teaching operations"
        title="Class Assignments"
        description="Assign department faculty to subjects, divisions, and teaching groups for Odd or Even terms"
        actions={
          canCreate ? (
            <button type="button" onClick={openAdd} className="erp-btn erp-btn--primary">
              <Icon name="plus" size={16} />
              Assign Faculty
            </button>
          ) : null
        }
      />

      {banner.text ? (
        <div className={`hod-banner is-${banner.type}`} role="status">
          <span>{banner.text}</span>
          <button
            type="button"
            className="erp-icon-btn"
            onClick={() => setBanner({ type: '', text: '' })}
            aria-label="Dismiss notice"
          >
            <Icon name="close" size={14} />
          </button>
        </div>
      ) : null}

      <section className="erp-card grid gap-4" aria-label="Department class assignments">
        <div className="hod-filter-bar hod-filter-bar--assignments">
          <label className="hod-search" htmlFor={searchId}>
            <Icon name="search" size={16} />
            <input
              id={searchId}
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search subject, faculty, division, room"
            />
          </label>

          <CustomSelect
            label="Status"
            inlineLabel
            value={statusFilter}
            options={[
              { value: 'ACTIVE', label: 'Active' },
              { value: 'ENDED', label: 'Ended history' },
              { value: 'ALL', label: 'All (Active + Ended)' },
            ]}
            onChange={setStatusFilter}
          />

          <CustomSelect
            label="Term filter"
            inlineLabel
            value={termFilter}
            options={[
              { value: 'all', label: 'All terms' },
              { value: 'ODD', label: 'Odd term' },
              { value: 'EVEN', label: 'Even term' },
            ]}
            onChange={(value) => {
              setTermFilter(value);
              if (
                value !== 'all' &&
                semesterFilter !== 'all' &&
                !semesterMatchesTerm(semesterFilter, value)
              ) {
                setSemesterFilter('all');
              }
            }}
          />

          <CustomSelect
            label="Program filter"
            inlineLabel
            value={programFilter}
            options={[
              { value: 'all', label: 'All programs' },
              ...meta.programs.map((p) => ({ value: String(p.id), label: p.name })),
            ]}
            onChange={setProgramFilter}
          />

          <CustomSelect
            label="Semester filter"
            inlineLabel
            value={semesterFilter}
            options={semesterFilterOptions}
            onChange={setSemesterFilter}
          />

          <CustomSelect
            label="Faculty filter"
            inlineLabel
            value={facultyFilter}
            options={[
              { value: 'all', label: 'All faculty' },
              ...meta.faculty.map((f) => ({
                value: String(f.id),
                label: `${f.name} (${f.shortCode})`,
              })),
            ]}
            onChange={setFacultyFilter}
          />

          <CustomSelect
            label="Sort assignments"
            inlineLabel
            value={sort}
            options={SORT_OPTIONS}
            onChange={setSort}
          />

          <div className="hod-sort-group">
            <button
              type="button"
              className="hod-sort-dir"
              onClick={() => setOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'))}
              aria-label={`Sort ${order === 'asc' ? 'descending' : 'ascending'}`}
              title={order === 'asc' ? 'Ascending' : 'Descending'}
            >
              <Icon name={order === 'asc' ? 'sortAsc' : 'sortDesc'} size={15} />
              <span>{order === 'asc' ? 'Asc' : 'Desc'}</span>
            </button>
          </div>
        </div>

        {refreshing && allocations.length > 0 ? (
          <p className="hod-updating-note" role="status">
            Updating assignments…
          </p>
        ) : null}

        {status === 'loading' ? (
          <div className="grid gap-3" aria-busy="true" aria-label="Loading class assignments">
            {[0, 1, 2].map((item) => (
              <div key={item} className="erp-skel h-14 w-full rounded-[var(--radius-control)]" />
            ))}
          </div>
        ) : status === 'error' ? (
          <div className="grid justify-items-center gap-3 p-6 text-center">
            <Icon name="warn" size={22} />
            <p className="hod-empty__title">Assignments unavailable</p>
            <p className="hod-empty__detail">{error}</p>
            <button type="button" onClick={() => reload({ initial: true })} className="erp-btn erp-btn--secondary">
              Try again
            </button>
          </div>
        ) : allocations.length === 0 ? (
          <EmptyState
            title={hasActiveFilters ? 'No matching assignments' : 'No class assignments yet'}
            detail={
              hasActiveFilters
                ? 'Try adjusting the term, search, or filters.'
                : 'Assign faculty to department subjects and divisions to populate the roster.'
            }
            icon={hasActiveFilters ? 'search' : 'layers'}
          />
        ) : (
          <div className="hod-table-wrap">
            <table className="hod-table">
              <thead>
                <tr>
                  <TableSortHeader
                    label="Subject"
                    active={sort === 'subject_code' || sort === 'subject_name'}
                    direction={order}
                    hint={sort === 'subject_code' ? 'Code' : sort === 'subject_name' ? 'Name' : ''}
                    onSort={() => toggleHeaderSort('subject_name')}
                  />
                  <TableSortHeader
                    label="Program / Sem"
                    active={sort === 'semester'}
                    direction={order}
                    hint="Sem"
                    onSort={() => toggleHeaderSort('semester')}
                  />
                  <TableSortHeader
                    label="Division / Group"
                    active={sort === 'division'}
                    direction={order}
                    onSort={() => toggleHeaderSort('division')}
                  />
                  <TableSortHeader
                    label="Faculty"
                    active={sort === 'faculty_name'}
                    direction={order}
                    onSort={() => toggleHeaderSort('faculty_name')}
                  />
                  <TableSortHeader
                    label="Term workload"
                    align="right"
                    active={sort === 'weekly_hours'}
                    direction={order}
                    hint="Hrs/wk"
                    title="Sort by assigned weekly hours"
                    onSort={() => toggleHeaderSort('weekly_hours')}
                  />
                  <th>Room</th>
                  <th className="num">Actions</th>
                </tr>
              </thead>
              <tbody>
                {allocations.map((row) => (
                  <tr key={row.id}>
                    <td>
                      <div className="erp-primary-cell">{row.subjectName}</div>
                      <div className="hod-mono text-[var(--ink-muted)]">{row.subjectCode}</div>
                    </td>
                    <td className="tabular-nums">
                      <div>
                        {row.programName} · Sem {row.semester}
                      </div>
                      <div className="text-[12px] text-[var(--ink-muted)] whitespace-nowrap">
                        {row.termLabel || '—'}
                        {row.termAcademicYearLabel ? ` · ${row.termAcademicYearLabel}` : ''}
                      </div>
                    </td>
                    <td>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-medium text-[var(--ink-primary)]">{row.divisionName}</span>
                        {row.teachingGroupCode ? (
                          <span className="hod-status is-info hod-mono">{row.teachingGroupCode}</span>
                        ) : null}
                      </div>
                      {row.divisionBatch ? (
                        <div className="text-[12px] text-[var(--ink-muted)]">Batch {row.divisionBatch}</div>
                      ) : row.subjectBatch ? (
                        <div className="text-[12px] text-[var(--ink-muted)]">Batch {row.subjectBatch}</div>
                      ) : null}
                    </td>
                    <td>
                      <div className="erp-primary-cell">{row.facultyName}</div>
                      <div className="flex items-center gap-2 flex-wrap mt-0.5">
                        <span className="text-[12px] text-[var(--ink-muted)] whitespace-nowrap">
                          <span className="hod-mono">{row.facultyCode || '—'}</span> · +{row.weeklyHours} hrs/wk
                        </span>
                        <span
                          className={`hod-status ${
                            row.role === 'CO_TEACHER' ? 'is-neutral' : 'is-info'
                          }`}
                        >
                          {row.role === 'CO_TEACHER' ? 'Co-Teacher' : 'Primary'}
                        </span>
                        {!row.isActive ? (
                          <span className="hod-status is-warn erp-date-cell">
                            Ended{row.effectiveTo ? ` · ${formatShortDate(row.effectiveTo)}` : ''}
                          </span>
                        ) : null}
                      </div>
                    </td>
                    <td className="num">
                      <span
                        className={`hod-status tabular-nums ${row.overload ? 'is-warn' : 'is-active'}`}
                      >
                        {row.facultyAllocatedHours} / {row.facultyMaxHours} hrs
                      </span>
                    </td>
                    <td className="hod-mono">{row.roomCode || '—'}</td>
                    <td className="num">
                      {row.isActive ? (
                        <div className="erp-table-actions">
                          {canUpdate ? (
                            <button
                              type="button"
                              onClick={() => openEdit(row)}
                              className="erp-table-icon-btn"
                              title="Edit / Reassign"
                              aria-label={`Edit or reassign ${row.subjectCode} (${row.divisionName})`}
                            >
                              <Icon name="edit" size={15} />
                            </button>
                          ) : null}
                          {canDelete ? (
                            <button
                              type="button"
                              onClick={() => {
                                setEndError('');
                                setEndingTarget(row);
                              }}
                              className="erp-table-icon-btn erp-table-icon-btn--danger"
                              title="End assignment"
                              aria-label={`End assignment for ${row.subjectCode} (${row.divisionName})`}
                            >
                              <Icon name="trash" size={15} />
                            </button>
                          ) : null}
                        </div>
                      ) : (
                        <span className="hod-mono text-[var(--ink-muted)]">Read-only</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="erp-card grid gap-3" aria-label="Unassigned scheme classes">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="erp-card-title m-0">Unassigned Scheme Classes</h2>
            <p className="text-[13px] text-[var(--ink-secondary)] m-0">
              Active divisions paired with batch-matching curriculum subjects that currently have no active Primary allocation.
            </p>
          </div>
          <span className="hod-status tabular-nums">
            {visibleUnassigned.length} unassigned
          </span>
        </div>

        {visibleUnassigned.length === 0 ? (
          <p className="text-[13px] text-[var(--ink-muted)] m-0">
            All batch-matching scheme subjects across filtered divisions currently have an active Primary faculty assignment.
          </p>
        ) : (
          <div className="hod-table-wrap">
            <table className="hod-table">
              <thead>
                <tr>
                  <th>Subject</th>
                  <th>Division / Batch</th>
                  <th>Program / Sem</th>
                  <th className="num">Suggested Hrs</th>
                  <th className="num">Action</th>
                </tr>
              </thead>
              <tbody>
                {visibleUnassigned.map((item) => (
                  <tr key={item.key}>
                    <td>
                      <div className="erp-primary-cell">{item.subjectName}</div>
                      <div className="hod-mono text-[var(--ink-muted)]">
                        {item.subjectCode}
                        {item.courseType ? ` · ${item.courseType}` : ''}
                      </div>
                    </td>
                    <td>
                      <span className="font-medium text-[var(--ink-primary)]">{item.divisionName}</span>
                      {item.divisionBatch ? (
                        <div className="hod-mono text-[var(--ink-muted)]">Batch {item.divisionBatch}</div>
                      ) : item.subjectBatch ? (
                        <div className="hod-mono text-[var(--ink-muted)]">Batch {item.subjectBatch}</div>
                      ) : null}
                    </td>
                    <td className="tabular-nums">
                      {item.programName} · Sem {item.semester} ({termDisplayName(item.termType)})
                    </td>
                    <td className="num tabular-nums">{item.weeklyHoursRecommended} hrs/wk</td>
                    <td className="num">
                      {canCreate ? (
                        <div className="erp-table-actions">
                          <button
                            type="button"
                            onClick={() => openAssignUnassigned(item)}
                            className="erp-table-icon-btn erp-table-icon-btn--accent"
                            title="Assign primary faculty"
                            aria-label={`Assign primary faculty for ${item.subjectCode} (${item.divisionName})`}
                          >
                            <Icon name="userPlus" size={15} />
                          </button>
                        </div>
                      ) : (
                        <span className="hod-status is-warn">Pending</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {modalOpen ? (
        <div className="hod-modal-backdrop" role="presentation">
          <div className="hod-modal" role="dialog" aria-modal="true" aria-labelledby={modalTitleId}>
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 id={modalTitleId} className="erp-card-title m-0">
                  {editing ? `Edit ${editing.subjectCode} Assignment` : 'Assign Faculty to Class'}
                </h2>
                <p className="hod-item__detail">
                  Select Odd or Even term, academic year, program, semester, subject,
                  division/group, and faculty.
                </p>
              </div>
              <button type="button" onClick={closeModal} className="erp-icon-btn" aria-label="Close">
                <Icon name="close" size={18} />
              </button>
            </div>

            <form className="hod-form" onSubmit={submitForm}>
              <div className="hod-field">
                <span>Term (Odd = Sem 1/3/5 · Even = Sem 2/4/6)</span>
                <SegmentedControl
                  label="Term"
                  value={form.term}
                  options={TERM_OPTIONS}
                  onChange={(nextTerm) => {
                    const nextSemester = defaultSemesterForProgram(form.programId, nextTerm);
                    const defaults = pickDefaultsForProgramSem(
                      form.programId,
                      nextSemester,
                      nextTerm
                    );
                    setForm((prev) => ({
                      ...prev,
                      term: nextTerm,
                      semester: nextSemester,
                      subjectId: defaults.subjectId,
                      divisionId: defaults.divisionId,
                      batchGroup: defaults.batchGroup,
                      teachingGroupId: '',
                    }));
                  }}
                />
              </div>

              <div className="hod-form-grid">
                <CustomSelect
                  label="Academic Year"
                  value={form.academicYearId}
                  options={meta.academicYears.map((ay) => ({
                    value: ay.id,
                    label: ay.is_active ? `${ay.label} (Active)` : ay.label,
                  }))}
                  onChange={(value) => setForm((prev) => ({ ...prev, academicYearId: value }))}
                />

                <CustomSelect
                  label="Program"
                  value={form.programId}
                  options={meta.programs.map((p) => ({ value: p.id, label: p.name }))}
                  onChange={(value) => {
                    const nextSemester = semesterMatchesTerm(form.semester, form.term)
                      ? form.semester
                      : defaultSemesterForProgram(value, form.term);
                    const defaults = pickDefaultsForProgramSem(
                      value,
                      nextSemester,
                      form.term
                    );
                    setForm((prev) => ({
                      ...prev,
                      programId: value,
                      semester: nextSemester,
                      subjectId: defaults.subjectId,
                      divisionId: defaults.divisionId,
                      batchGroup: defaults.batchGroup,
                      teachingGroupId: '',
                    }));
                  }}
                />

                <CustomSelect
                  label="Semester"
                  value={Number(form.semester)}
                  options={modalSemesterOptions}
                  onChange={(value) => {
                    const nextTerm = termFromSemester(value) || form.term;
                    const defaults = pickDefaultsForProgramSem(form.programId, value, nextTerm);
                    setForm((prev) => ({
                      ...prev,
                      term: nextTerm,
                      semester: value,
                      subjectId: defaults.subjectId,
                      divisionId: defaults.divisionId,
                      batchGroup: defaults.batchGroup,
                      teachingGroupId: '',
                    }));
                  }}
                />

                <CustomSelect
                  label="Division"
                  value={activeModalDivision?.id || ''}
                  placeholder="No divisions in this semester"
                  options={modalDivisions.map((d) => ({
                    value: d.id,
                    label: d.stream ? `${d.name} (${d.stream})` : d.name,
                  }))}
                  onChange={(value) => {
                    const division = modalDivisions.find((d) => String(d.id) === String(value));
                    const groups = subjectGroupsForDivision(
                      subjectsForProgramSemester(form.programId, form.semester, form.term),
                      division
                    );
                    const group =
                      groups.find((g) => g.batch === normalizeBatch(division?.admissionBatch)) ||
                      groups[0] ||
                      null;
                    setForm((prev) => ({
                      ...prev,
                      divisionId: value,
                      batchGroup: group?.key || '',
                      subjectId: group?.subjects?.[0]?.id || '',
                      teachingGroupId: '',
                    }));
                  }}
                />

                {!normalizeBatch(activeModalDivision?.admissionBatch) &&
                modalSubjectGroups.length > 1 ? (
                  <CustomSelect
                    label="Admission batch"
                    value={selectedBatchGroup}
                    options={modalSubjectGroups.map((group) => ({
                      value: group.key,
                      label: `${group.label} · ${group.subjects.length} subject${group.subjects.length === 1 ? '' : 's'}`,
                    }))}
                    onChange={(value) => {
                      const group = modalSubjectGroups.find((g) => g.key === value);
                      setForm((prev) => ({
                        ...prev,
                        batchGroup: value,
                        subjectId: group?.subjects?.[0]?.id || '',
                      }));
                    }}
                  />
                ) : null}

                <CustomSelect
                  label="Subject"
                  value={
                    modalSubjects.some((s) => String(s.id) === String(form.subjectId))
                      ? form.subjectId
                      : modalSubjects[0]?.id || ''
                  }
                  placeholder="No subjects for this batch"
                  options={modalSubjects.map((s) => ({
                    value: s.id,
                    label: `${s.code} · ${s.name}${s.admissionBatch ? ` · ${s.admissionBatch}` : ''}`,
                  }))}
                  onChange={(value) => setForm((prev) => ({ ...prev, subjectId: value }))}
                />

                <CustomSelect
                  label="Teaching Group (Optional)"
                  value={form.teachingGroupId}
                  options={[
                    { value: '', label: 'Whole Division' },
                    ...modalTeachingGroups.map((tg) => ({
                      value: tg.id,
                      label: tg.roomCode ? `${tg.code} (${tg.roomCode})` : tg.code,
                    })),
                  ]}
                  onChange={(value) => setForm((prev) => ({ ...prev, teachingGroupId: value }))}
                />

                <CustomSelect
                  label="Faculty"
                  value={form.facultyId}
                  options={meta.faculty.map((f) => ({
                    value: f.id,
                    label: `${f.name} (${f.shortCode}) · ${facultyHoursForModalTerm(f)}/${f.maxWeeklyHours}h`,
                  }))}
                  onChange={(value) => setForm((prev) => ({ ...prev, facultyId: value }))}
                />

                <CustomSelect
                  label="Assignment Role"
                  value={form.role}
                  options={[
                    { value: 'PRIMARY', label: 'Primary Teacher' },
                    { value: 'CO_TEACHER', label: 'Co-Teacher' },
                  ]}
                  onChange={(value) => setForm((prev) => ({ ...prev, role: value }))}
                />

                <div className="grid grid-cols-2 gap-3">
                  <label className="hod-field">
                    <span>Room / Lab</span>
                    <input
                      maxLength={20}
                      value={form.roomCode}
                      onChange={(event) =>
                        setForm((prev) => ({ ...prev, roomCode: event.target.value.toUpperCase() }))
                      }
                      placeholder="L7 / P1"
                    />
                  </label>
                  <label className="hod-field">
                    <span>Weekly hrs</span>
                    <input
                      type="number"
                      min={1}
                      max={24}
                      required
                      value={form.weeklyHours}
                      onChange={(event) =>
                        setForm((prev) => ({ ...prev, weeklyHours: event.target.value }))
                      }
                    />
                  </label>
                </div>
              </div>

              {normalizeBatch(activeModalDivision?.admissionBatch) ? (
                <p className="hod-batch-note">
                  Showing only <strong>{activeModalDivision.admissionBatch}</strong> subjects for{' '}
                  {activeModalDivision.name}. Other batches stay out of this list.
                </p>
              ) : selectedBatchGroup && modalSubjectGroups.length > 0 ? (
                <p className="hod-batch-note">
                  Subject list is grouped by admission batch. Only the selected batch is shown.
                </p>
              ) : null}

              {workloadProjection ? (
                <div
                  className={`hod-workload-box ${workloadProjection.overload ? 'is-overload' : ''}`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
                    <span className="font-semibold text-[var(--ink-primary)]">
                      {selectedFaculty.name} ({selectedFaculty.shortCode}) ·{' '}
                      {termDisplayName(form.term)} term workload
                    </span>
                    <span className="tabular-nums font-medium">
                      Current {workloadProjection.current}h → Projected{' '}
                      <strong>{workloadProjection.projected}</strong> / {workloadProjection.max} hrs
                    </span>
                  </div>
                  <div className="hod-workload-bar" aria-hidden="true">
                    <span
                      className={workloadProjection.overload ? 'is-overload' : ''}
                      style={{ width: `${workloadProjection.pct}%` }}
                    />
                  </div>
                  {workloadProjection.overload ? (
                    <p className="text-[12px] text-[var(--warn-fg)] m-0">
                      Projected workload exceeds the {workloadProjection.max}-hour weekly capacity
                      for this term.
                    </p>
                  ) : null}
                </div>
              ) : null}

              {formError ? (
                <p className="hod-form-error" role="alert">
                  {formError}
                </p>
              ) : null}

              <div className="hod-form-actions">
                <button type="button" onClick={closeModal} className="erp-btn erp-btn--ghost" disabled={submitting}>
                  Cancel
                </button>
                <Button
                  type="submit"
                  variant="primary"
                  loading={submitting}
                  loadingLabel="Saving..."
                  disabled={
                    !modalSubjects.length ||
                    !modalDivisions.length ||
                    (meta.workloadRule?.enforceHardCap !== false && Boolean(workloadProjection?.overload))
                  }
                >
                  {editing ? 'Save assignment' : 'Confirm assignment'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {endingTarget ? (
        <div className="hod-modal-backdrop" role="presentation">
          <div className="hod-modal" role="dialog" aria-modal="true" aria-labelledby={endTitleId}>
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 id={endTitleId} className="erp-card-title m-0">
                  End class assignment?
                </h2>
                <p className="hod-item__detail">
                  This marks{' '}
                  <strong>
                    {endingTarget.facultyName} ({endingTarget.facultyCode || 'Faculty'})
                  </strong>{' '}
                  as ended on{' '}
                  <strong>
                    {endingTarget.subjectCode} · {endingTarget.divisionName}
                    {endingTarget.teachingGroupCode ? ` (${endingTarget.teachingGroupCode})` : ''}
                  </strong>
                  . Historical sessions, marks, and uploaded materials stay preserved as read-only history while workload hours are released immediately.
                </p>
              </div>
              <button
                type="button"
                onClick={() => !endingBusy && setEndingTarget(null)}
                className="erp-icon-btn"
                aria-label="Close"
              >
                <Icon name="close" size={18} />
              </button>
            </div>

            {endError ? (
              <p className="hod-form-error" role="alert">
                {endError}
              </p>
            ) : null}

            <div className="hod-form-actions">
              <button
                type="button"
                className="erp-btn erp-btn--ghost"
                disabled={endingBusy}
                onClick={() => setEndingTarget(null)}
              >
                Keep assignment
              </button>
              <Button
                variant="danger"
                loading={endingBusy}
                loadingLabel="Saving..."
                onClick={confirmEndAssignment}
              >
                End assignment
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

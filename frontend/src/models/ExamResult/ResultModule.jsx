/**
 * Ganpat University – Result Module (University Exam section)
 *
 * Wire-up: pass `loadResult(filters)` – it must resolve to the shape in
 * DEMO below. Keep your existing backend field names in an adapter inside
 * loadResult so nothing in the API or the calculations changes.
 * Grades / grade points / credit points are displayed exactly as received.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
} from 'recharts';
import CustomSelect from '../../shared/CustomSelect';
import Icon from '../../shared/icons';
import SegmentedControl from '../../shared/SegmentedControl';
import './result.css';

/* ---------------- demo data (replace with API) ---------------- */
const DEMO = {
  filters: {
    years: ['2025-26', '2024-25'],
    semesters: ['Semester 1', 'Semester 2', 'Semester 3'],
    sessions: ['Nov - Dec 2025', 'Apr - May 2025'],
  },
  result: {
    declaredOn: null,
    status: 'PASS',
    extraCredits: 0,
    courses: [
      { code: 'U33A1OOP', title: 'Object Oriented Concepts and Programming', gradePoint: 9, grade: 'A+', credits: 4, creditPoints: 36 },
      { code: 'U33A2DFS', title: 'Data and File Structure', gradePoint: 8, grade: 'A', credits: 4, creditPoints: 32 },
      { code: 'U33A3DBM', title: 'Database Management System', gradePoint: 9, grade: 'A+', credits: 4, creditPoints: 36 },
      { code: 'U33C4DMS', title: 'Discrete Mathematics and Statistical Computation', gradePoint: 9, grade: 'A+', credits: 4, creditPoints: 36 },
      { code: 'U33D5EES', title: 'Employability Enhancement Skills', gradePoint: 8, grade: 'A', credits: 2, creditPoints: 16 },
      { code: 'U33E6SM', title: 'System Maintenance', gradePoint: 9, grade: 'A+', credits: 2, creditPoints: 18 },
      { code: 'U33F7BLG', title: 'Management Lessons from Bhagavadgita', gradePoint: 9, grade: 'A+', credits: 2, creditPoints: 18 },
    ],
    current: { creditsOffered: 22, creditsEarned: 22, gradePoints: 61, creditPoints: 192, sgpa: 8.73, backlog: 0 },
    progressive: { creditsOffered: 66, creditsEarned: 66, gradePoints: 188, creditPoints: 590, cgpa: 8.94, backlog: 0 },
    semesters: [
      { sem: 1, sgpa: 8.21, cgpa: 8.21 },
      { sem: 2, sgpa: 8.48, cgpa: 8.35 },
      { sem: 3, sgpa: 8.73, cgpa: 8.94 },
    ],
  },
};
const demoLoad = () => new Promise((r) => setTimeout(() => r(DEMO), 600));

/* ---------------- helpers ---------------- */
const FAIL_GRADES = new Set(['F', 'FF', 'AB', 'ABSENT', 'I', 'W']);
const isFail = (c) => FAIL_GRADES.has(String(c.grade).toUpperCase()) || Number(c.gradePoint) === 0;
const fmt = (n, d = 2) => (n == null || Number.isNaN(Number(n)) ? '—' : Number(n).toFixed(d));

function gradeTone(grade) {
  const g = String(grade).toUpperCase();
  if (FAIL_GRADES.has(g)) return 'bad';
  if (g === 'O' || g === 'A+') return 'safe';
  if (g === 'A' || g === 'B+') return 'accent';
  if (g === 'B' || g === 'C') return 'warn';
  return 'neutral';
}

function standing(cgpa) {
  if (cgpa >= 9) return { label: 'Outstanding', tone: 'safe' };
  if (cgpa >= 8) return { label: 'Excellent', tone: 'safe' };
  if (cgpa >= 7) return { label: 'Very Good', tone: 'safe' };
  if (cgpa >= 6) return { label: 'Good', tone: 'warn' };
  if (cgpa >= 5) return { label: 'Average', tone: 'warn' };
  return { label: 'Needs Improvement', tone: 'bad' };
}

/* ---------------- sections ---------------- */
function SummaryStrip({ data, trend }) {
  const { current, progressive } = data;
  const st = standing(progressive.cgpa);
  const subjectsCleared = data.courses.filter((c) => !isFail(c)).length;
  const passed = data.status.toUpperCase() === 'PASS';
  const hasBacklog = progressive.backlog > 0 || current.backlog > 0;

  return (
    <section className="erp-card" aria-label="Semester summary">
      <dl className="result-strip">
        <div className="result-strip__cell is-primary">
          <dt>SGPA</dt>
          <dd className="tabular-nums">
            <span className="result-strip__val is-hero">{fmt(current.sgpa)}</span>
            <span className={`result-strip__sub ${trend.delta != null && trend.delta >= 0 ? 'is-safe' : trend.delta != null ? 'is-bad' : ''}`}>
              {trend.delta == null
                ? 'First sem'
                : `${trend.delta >= 0 ? '+' : ''}${fmt(trend.delta)} vs Sem ${trend.prevSem}`}
            </span>
          </dd>
        </div>

        <div className="result-strip__cell is-primary">
          <dt>CGPA</dt>
          <dd className="tabular-nums">
            <span className="result-strip__val is-hero">{fmt(progressive.cgpa)}</span>
            <span className={`result-strip__sub is-${st.tone}`}>{st.label}</span>
          </dd>
        </div>

        <div className="result-strip__cell">
          <dt>Result</dt>
          <dd>
            <span className={`result-strip__val is-${passed ? 'safe' : 'bad'}`}>
              {passed ? 'Pass' : 'Fail'}
            </span>
            <span className={`result-strip__sub tabular-nums ${hasBacklog ? 'is-bad' : ''}`}>
              {subjectsCleared}/{data.courses.length} cleared · {current.backlog} backlog{current.backlog === 1 ? '' : 's'}
            </span>
          </dd>
        </div>

        <div className="result-strip__cell">
          <dt>Credits earned</dt>
          <dd className="tabular-nums">
            <span className="result-strip__val">
              {current.creditsEarned}/{current.creditsOffered}
            </span>
            <span className="result-strip__sub">
              {progressive.creditsEarned}/{progressive.creditsOffered} overall
            </span>
          </dd>
        </div>
      </dl>
    </section>
  );
}

function SubjectTable({ data }) {
  const totals = data.courses.reduce(
    (a, c) => ({ cr: a.cr + c.credits, cp: a.cp + c.creditPoints }),
    { cr: 0, cp: 0 }
  );

  return (
    <section className="result-card erp-card" aria-labelledby="r-sub">
      <div className="result-card__head">
        <h2 className="erp-card-title" id="r-sub">
          Subject-wise results
        </h2>
        <span className="result-card__meta tabular-nums">
          {data.courses.length} courses
        </span>
      </div>

      <div
        className="result-scroll"
        tabIndex={0}
        role="region"
        aria-labelledby="r-sub"
      >
        <table className="result-table">
          <thead>
            <tr>
              <th scope="col">Code</th>
              <th scope="col">Course Title</th>
              <th scope="col" className="num">Grade Pt</th>
              <th scope="col" className="center">Grade</th>
              <th scope="col" className="num">Credits</th>
              <th scope="col" className="num">Credit Pts</th>
            </tr>
          </thead>
          <tbody>
            {data.courses.map((c) => {
              const fail = isFail(c);
              const isAPlus = !fail && String(c.grade).toUpperCase() === 'A+';
              const gTone = gradeTone(c.grade);
              return (
                <tr key={c.code} data-fail={fail} data-top={isAPlus}>
                  <td className="code">{c.code}</td>
                  <td className="title-cell">{c.title}</td>
                  <td className="num tabular-nums">{fmt(c.gradePoint, 1)}</td>
                  <td className="center">
                    <span className={`result-grade is-${gTone} ${isAPlus ? 'is-top' : ''}`}>
                      {c.grade}
                    </span>
                  </td>
                  <td className="num tabular-nums">{c.credits}</td>
                  <td className="num tabular-nums">{c.creditPoints}</td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={4}>Total</td>
              <td className="num tabular-nums">{totals.cr}</td>
              <td className="num tabular-nums">{totals.cp}</td>
            </tr>
          </tfoot>
        </table>
      </div>

      <p className="result-note tabular-nums">
        Extra credits earned in this semester (excluded from CGPA): {data.extraCredits ?? 0}
      </p>
    </section>
  );
}

function Progress({ semesters }) {
  const done = semesters.filter((s) => s.sgpa != null);
  const rows = (done.length ? done : semesters).map((s) => ({
    name: `Sem ${s.sem}`,
    SGPA: s.sgpa ?? null,
    CGPA: s.cgpa ?? null,
  }));

  const allScores = done.flatMap((s) => [s.sgpa, s.cgpa]).filter((v) => v != null);
  const yMin = allScores.length ? Math.max(0, Math.floor((Math.min(...allScores) - 0.4) * 2) / 2) : 0;
  const yMax = allScores.length ? Math.min(10, Math.ceil((Math.max(...allScores) + 0.4) * 2) / 2) : 10;

  return (
    <section className="result-card erp-card result-card--chart" aria-labelledby="r-prog">
      <div className="result-card__head">
        <h2 className="erp-card-title" id="r-prog">
          Progressive performance
        </h2>
        <div className="result-legend" aria-label="Chart legend">
          <span><i className="swatch is-sgpa" aria-hidden="true" />SGPA</span>
          <span><i className="swatch is-cgpa" aria-hidden="true" />CGPA</span>
        </div>
      </div>

      <div className="result-chart">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={rows} margin={{ top: 12, right: 16, left: 4, bottom: 4 }}>
            <CartesianGrid stroke="var(--border-subtle)" strokeDasharray="3 3" vertical={false} />
            <XAxis
              dataKey="name"
              padding={{ left: 24, right: 24 }}
              tickMargin={10}
              tick={{ fill: 'var(--ink-muted)', fontSize: 12 }}
              axisLine={{ stroke: 'var(--border-subtle)' }}
              tickLine={false}
            />
            <YAxis
              width={40}
              domain={[yMin, yMax]}
              tickMargin={8}
              tick={{ fill: 'var(--ink-muted)', fontSize: 12 }}
              axisLine={false}
              tickLine={false}
            />
            <Tooltip
              contentStyle={{
                background: 'var(--bg-elevated)',
                border: '1px solid var(--border-subtle)',
                borderRadius: 12,
                boxShadow: 'var(--shadow-e3)',
                color: 'var(--ink-primary)',
                fontSize: 12,
                padding: '8px 12px',
              }}
            />
            <Line
              type="monotone"
              dataKey="SGPA"
              stroke="var(--accent)"
              strokeWidth={2.5}
              strokeLinecap="round"
              dot={{ r: 4, fill: 'var(--accent)', strokeWidth: 0 }}
              activeDot={{ r: 6 }}
              connectNulls={false}
            />
            <Line
              type="monotone"
              dataKey="CGPA"
              stroke="var(--ink-muted)"
              strokeWidth={2}
              strokeLinecap="round"
              strokeDasharray="4 4"
              dot={{ r: 4, fill: 'var(--ink-muted)', strokeWidth: 0 }}
              connectNulls={false}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </section>
  );
}

function CompareCard({ semesters }) {
  const defaultPrev = semesters.length >= 2 ? String(semesters.at(-2).sem) : '';
  const [other, setOther] = useState(defaultPrev);

  const cur = semesters.at(-1);
  const compareOptions = semesters
    .filter((s) => s.sem !== cur?.sem)
    .map((s) => ({ value: String(s.sem), label: `Semester ${s.sem}` }));

  const cmp = semesters.find((s) => String(s.sem) === other) || null;
  const deltaNum = cur?.sgpa != null && cmp?.sgpa != null ? cur.sgpa - cmp.sgpa : null;
  const deltaText = deltaNum == null ? '—' : `${deltaNum >= 0 ? '+' : ''}${fmt(deltaNum)}`;
  const deltaTone = deltaNum == null ? 'neutral' : deltaNum > 0 ? 'safe' : deltaNum < 0 ? 'bad' : 'neutral';
  const deltaLabel = deltaNum == null ? '' : deltaNum > 0 ? 'Higher' : deltaNum < 0 ? 'Lower' : 'Same';

  return (
    <section className="result-card erp-card" aria-labelledby="r-cmp">
      <div className="result-card__head">
        <h2 className="erp-card-title" id="r-cmp">
          Compare semesters
        </h2>
        {compareOptions.length > 0 && (
          <CustomSelect
            label="Baseline semester"
            inlineLabel
            value={other}
            options={compareOptions}
            placeholder="Select semester"
            onChange={setOther}
            className="w-36"
          />
        )}
      </div>

      {cmp && cur ? (
        <div className="result-compare-row">
          <div className="result-compare-row__pt">
            <span className="result-compare-row__lbl">Before · Sem {cmp.sem}</span>
            <strong className="tabular-nums">{fmt(cmp.sgpa)}</strong>
          </div>

          <div className="result-compare-row__delta">
            <span className={`result-compare-row__num tabular-nums is-${deltaTone}`}>
              {deltaText}
            </span>
            {deltaLabel && (
              <span className={`result-compare-pill is-${deltaTone}`}>{deltaLabel}</span>
            )}
          </div>

          <div className="result-compare-row__pt is-right">
            <span className="result-compare-row__lbl">After · Sem {cur.sem}</span>
            <strong className="tabular-nums">{fmt(cur.sgpa)}</strong>
          </div>
        </div>
      ) : (
        <p className="result-note">
          Select an earlier semester to compare SGPA with Semester {cur?.sem}.
        </p>
      )}
    </section>
  );
}

function GradeDistCard({ courses }) {
  const dist = useMemo(() => {
    const m = {};
    courses.forEach((c) => { m[c.grade] = (m[c.grade] || 0) + 1; });
    return Object.entries(m).sort((a, b) => b[0].localeCompare(a[0]));
  }, [courses]);

  const total = courses.length || 1;

  return (
    <section className="result-card erp-card" aria-labelledby="r-ana">
      <div className="result-card__head">
        <h2 className="erp-card-title" id="r-ana">
          Grade distribution
        </h2>
        <span className="result-card__meta tabular-nums">
          {courses.length} subjects
        </span>
      </div>

      <div className="result-dist-stack" role="img" aria-label={dist.map(([g, n]) => `${g}: ${n}`).join(', ')}>
        {dist.map(([g, n]) => (
          <div
            key={g}
            className={`result-dist-seg is-${gradeTone(g)}`}
            style={{ width: `${(n / total) * 100}%` }}
            title={`${g}: ${n}`}
          />
        ))}
      </div>

      <div className="result-dist-legend">
        {dist.map(([g, n]) => {
          const t = gradeTone(g);
          return (
            <span className="result-dist-legend__item tabular-nums" key={g}>
              <span className={`result-dist-legend__dot is-${t}`} aria-hidden="true" />
              <span className="result-dist-legend__grade">{g}</span>
              <span className="result-dist-legend__count">{n}</span>
            </span>
          );
        })}
      </div>
    </section>
  );
}

/* ---------------- states ---------------- */
const Skeleton = () => (
  <div aria-busy="true" aria-label="Loading results" className="grid gap-6">
    <div className="erp-skel h-28" />
    <div className="erp-skel h-80" />
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      <div className="erp-skel h-72 lg:col-span-7" />
      <div className="erp-skel h-72 lg:col-span-5" />
    </div>
  </div>
);

const Empty = ({ title = 'No results declared yet', body = 'Results for this semester and session are not available. Try another filter.' }) => (
  <div className="result-card erp-card result-state">
    <h3>{title}</h3>
    <p>{body}</p>
  </div>
);

const ErrorState = ({ msg, onRetry }) => (
  <div className="result-card erp-card result-state" role="alert">
    <h3>Couldn&apos;t load your results</h3>
    <p>{msg}</p>
    <button type="button" className="result-btn result-btn--primary" onClick={onRetry}>
      Try again
    </button>
  </div>
);

/* ---------------- PDF ---------------- */
async function buildPdf(data, filters) {
  const { jsPDF } = await import('jspdf');
  const autoTable = (await import('jspdf-autotable')).default;
  const doc = new jsPDF();
  doc.setTextColor(29, 78, 216);
  doc.setFontSize(16);
  doc.text('Ganpat University – University Exam Marksheet', 14, 16);
  doc.setTextColor(60);
  doc.setFontSize(10);
  doc.text(`${filters.year} · ${filters.semester} · ${filters.session}`, 14, 23);
  autoTable(doc, {
    startY: 28,
    headStyles: { fillColor: [29, 78, 216] },
    head: [['Course Code', 'Course Title', 'Grade Point', 'Grade', 'Credits', 'Credit Points']],
    body: data.courses.map((c) => [c.code, c.title, fmt(c.gradePoint, 1), c.grade, c.credits, c.creditPoints]),
  });
  const y = doc.lastAutoTable.finalY + 8;
  doc.text(
    `SGPA: ${fmt(data.current.sgpa)}   CGPA: ${fmt(data.progressive.cgpa)}   Credits earned: ${data.current.creditsEarned}/${data.current.creditsOffered}   Backlog: ${data.current.backlog}`,
    14,
    y
  );
  doc.save(`Marksheet_${filters.semester.replace(/\s/g, '')}.pdf`);
}

/* ---------------- main ---------------- */
const TABS = ['Internal Assessment', 'Other Assessment', 'University Examination'];
const TAB_OPTIONS = TABS.map((t, i) => ({ value: i, label: t }));

export default function ResultModule({ loadResult = demoLoad, renderOtherTab, initialTab = 2 }) {
  const [tab, setTab] = useState(initialTab);
  const [state, setState] = useState({ status: 'loading', payload: null, error: '' });
  const [filters, setFilters] = useState({
    year: '2025-26',
    semester: 'Semester 3',
    session: 'Nov - Dec 2025',
  });
  const [pdfBusy, setPdfBusy] = useState(false);
  const filterOptions = state.payload?.filters || DEMO.filters;

  const fetchIt = useCallback(async (f) => {
    setState((s) => ({ ...s, status: 'loading' }));
    try {
      const payload = await loadResult(f);
      setState({
        status: payload?.result?.courses?.length ? 'ready' : 'empty',
        payload,
        error: '',
      });
    } catch (e) {
      setState({
        status: 'error',
        payload: null,
        error: e?.message || 'Please check your connection and try again.',
      });
    }
  }, [loadResult]);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) fetchIt(filters);
    });
    return () => {
      cancelled = true;
    };
  }, [filters, fetchIt]);

  const data = state.payload?.result;
  const trend = useMemo(() => {
    const s = data?.semesters?.filter((x) => x.sgpa != null) || [];
    if (s.length < 2) return { delta: null };
    const [p, c] = [s.at(-2), s.at(-1)];
    return { delta: c.sgpa - p.sgpa, prevSem: p.sem };
  }, [data]);

  const download = async () => {
    setPdfBusy(true);
    try {
      await buildPdf(data, filters);
    } catch {
      window.print();
    } finally {
      setPdfBusy(false);
    }
  };

  const tabScrollRef = useRef(null);

  return (
    <div className="result erp-page">
      {/* 1. Shared Page Header */}
      <header className="erp-page-header">
        <div className="erp-page-header__title-group">
          <h1 className="erp-page-title">Exam Results</h1>
          <p className="erp-page-meta">Semester grades, credits, and progression</p>
        </div>
        <div className="result-actions">
          <button
            type="button"
            className="result-btn result-btn--primary"
            onClick={download}
            disabled={pdfBusy || state.status !== 'ready' || tab !== 2}
          >
            <Icon name="download" size={15} />
            {pdfBusy ? 'Preparing…' : 'Download Marksheet'}
          </button>
          <button
            type="button"
            className="result-btn result-btn--ghost"
            onClick={() => window.print()}
          >
            <Icon name="print" size={15} />
            Print
          </button>
        </div>
      </header>

      <div className="result-body">
        {/* 2. Control bar: tabs (left) and labeled 170px filters (right) aligned to baseline */}
        <div className="result-toolbar" ref={tabScrollRef}>
          <SegmentedControl
            label="Result sections"
            value={tab}
            options={TAB_OPTIONS}
            onChange={setTab}
            className="w-full xl:w-auto xl:min-w-[440px]"
          />

          <div className="result-filter-group" role="group" aria-label="Result filters">
            <div className="result-filter-cell">
              <CustomSelect
                label="Academic Year"
                inlineLabel
                value={filters.year}
                options={filterOptions.years}
                onChange={(v) => setFilters((f) => ({ ...f, year: v }))}
              />
            </div>
            <div className="result-filter-cell">
              <CustomSelect
                label="Semester"
                inlineLabel
                value={filters.semester}
                options={filterOptions.semesters}
                onChange={(v) => setFilters((f) => ({ ...f, semester: v }))}
              />
            </div>
            <div className="result-filter-cell">
              <CustomSelect
                label="Session"
                inlineLabel
                value={filters.session}
                options={filterOptions.sessions}
                onChange={(v) => setFilters((f) => ({ ...f, session: v }))}
              />
            </div>
          </div>
        </div>

        {tab !== 2 ? (
          renderOtherTab ? (
            renderOtherTab(TABS[tab])
          ) : (
            <Empty
              title={`${TABS[tab]} records unavailable`}
              body="Scores for this assessment section haven't been published yet for the selected semester."
            />
          )
        ) : (
          <>
            {state.status === 'loading' && <Skeleton />}
            {state.status === 'error' && (
              <ErrorState msg={state.error} onRetry={() => fetchIt(filters)} />
            )}
            {state.status === 'empty' && <Empty />}
            {state.status === 'ready' && (
              <>
                {data.declaredOn && (
                  <p className="result-note">
                    Declared on{' '}
                    <strong>
                      {new Date(data.declaredOn).toLocaleDateString('en-IN', { dateStyle: 'long' })}
                    </strong>
                  </p>
                )}

                <SummaryStrip data={data} trend={trend} />

                <SubjectTable data={data} />

                <div className="result-analytics">
                  <Progress semesters={data.semesters} />
                  <div className="result-analytics__side">
                    <CompareCard semesters={data.semesters} />
                    <GradeDistCard courses={data.courses} />
                  </div>
                </div>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}

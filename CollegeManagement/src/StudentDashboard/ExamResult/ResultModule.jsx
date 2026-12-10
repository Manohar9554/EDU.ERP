/**
 * Ganpat University – Result Module (University Exam section)
 *
 * Install once:  npm i recharts jspdf jspdf-autotable
 * (jspdf is loaded lazily, so it only costs bytes when someone downloads.)
 *
 * Wire-up: pass `loadResult(filters)` – it must resolve to the shape in
 * DEMO below. Keep your existing backend field names in an adapter inside
 * loadResult so nothing in the API or the calculations changes.
 * Grades / grade points / credit points are displayed exactly as received.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer,
} from 'recharts';
import './result.css';

/* ---------------- demo data (replace with API) ---------------- */
const DEMO = {
  filters: {
    years: ['2025-26', '2024-25'],
    semesters: ['Semester 1', 'Semester 2', 'Semester 3'],
    sessions: ['Nov - Dec 2025', 'Apr - May 2025'],
  },
  result: {
    declaredOn: null, // e.g. '2025-12-28' when your API provides it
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
    // Placeholder history – MUST come from backend (mockup values were not mathematically consistent).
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
  if (g === 'O' || g === 'A+') return 'ok';
  if (g === 'A' || g === 'B+') return 'ok';
  if (g === 'B' || g === 'C') return 'warn';
  return 'neutral';
}
// Display-only label. Confirm bands with the exam section before publishing.
function standing(cgpa) {
  if (cgpa >= 9) return { label: 'Outstanding', tone: 'ok' };
  if (cgpa >= 8) return { label: 'Excellent', tone: 'ok' };
  if (cgpa >= 7) return { label: 'Very Good', tone: 'ok' };
  if (cgpa >= 6) return { label: 'Good', tone: 'warn' };
  if (cgpa >= 5) return { label: 'Average', tone: 'warn' };
  return { label: 'Needs Improvement', tone: 'bad' };
}

/* ---------------- icons (no extra dependency) ---------------- */
const P = {
  year: 'M12 3 2 8l10 5 8-4v6h2V8L12 3Zm-6 9.5V16c0 1.7 2.7 3 6 3s6-1.3 6-3v-3.5L12 15l-6-2.5Z',
  sem: 'M4 4h16v4H4V4Zm0 6h16v10H4V10Zm4 3v4h8v-4H8Z',
  cal: 'M7 2v2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-2V2h-2v2H9V2H7Zm-2 8h14v10H5V10Z',
  down: 'M12 3v10.2l3.6-3.6L17 11l-5 5-5-5 1.4-1.4 3.6 3.6V3h0ZM5 18h14v2H5v-2Z',
  print: 'M7 3h10v4H7V3Zm-3 6h16a2 2 0 0 1 2 2v6h-4v4H6v-4H2v-6a2 2 0 0 1 2-2Zm4 6v4h8v-4H8Z',
  book: 'M4 4h7v16H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Zm9 0h7a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-7V4Z',
  check: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm-1.2 14.4L6.6 12.2l1.4-1.4 2.8 2.8 5.2-5.2 1.4 1.4-6.6 6.6Z',
  star: 'm12 2 3 6.6 7 .8-5.2 4.8 1.5 7L12 17.6 5.7 21.2l1.5-7L2 9.4l7-.8L12 2Z',
  coins: 'M12 3C7.6 3 4 4.3 4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6c0-1.7-3.6-3-8-3Zm0 2c3.5 0 5.6.9 6 1-.4.1-2.5 1-6 1s-5.6-.9-6-1c.4-.1 2.5-1 6-1Z',
  warn: 'M12 2 1 21h22L12 2Zm-1 7h2v6h-2V9Zm0 8h2v2h-2v-2Z',
  trend: 'M3 17l6-6 4 4 8-8v4h2V3h-8v2h4l-6 6-4-4-8 8 2 2Z',
  trophy: 'M7 3h10v3h3v3a4 4 0 0 1-4 4h-.3A5 5 0 0 1 13 15.9V18h3v3H8v-3h3v-2.1A5 5 0 0 1 8.3 13H8a4 4 0 0 1-4-4V6h3V3Z',
  chev: 'M7 10l5 5 5-5H7Z',
  bars: 'M4 20V10h4v10H4Zm6 0V4h4v16h-4Zm6 0v-7h4v7h-4Z',
};
const Icon = ({ n, size = 18 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d={P[n]} /></svg>
);

/* ---------------- reusable pieces ---------------- */
function Badge({ tone = 'neutral', children, icon }) {
  return <span className={`result-badge result-badge--${tone}`}>{icon && <Icon n={icon} size={12} />}{children}</span>;
}

function Ring({ value, max = 10, size = 84, stroke = 8, label }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(1, value / max));
  return (
    <div className="result-ring" style={{ width: size, height: size }} role="img" aria-label={`${label}: ${fmt(value)} out of ${max}`}>
      <svg width={size} height={size} style={{ transform: 'rotate(-90deg)' }}>
        <circle className="result-ring__track" cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} />
        <circle className="result-ring__bar" cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke}
          strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - pct)} />
      </svg>
      <span className="result-ring__num">{fmt(value)}</span>
    </div>
  );
}

function Select({ label, icon, value, options, onChange }) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const ref = useRef(null);
  useEffect(() => {
    const close = (e) => ref.current && !ref.current.contains(e.target) && setOpen(false);
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);
  const onKey = (e) => {
    if (e.key === 'Escape') return setOpen(false);
    if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setActive((a) => Math.min(a + 1, options.length - 1)); }
    if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
    if (e.key === 'Enter' && open) { e.preventDefault(); onChange(options[active]); setOpen(false); }
  };
  return (
    <div className="result-select" ref={ref} onKeyDown={onKey}>
      <button type="button" className="result-select__btn" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span className="result-select__icon"><Icon n={icon} size={22} /></span>
        <span className="result-select__text">
          <span className="result-select__label">{label}</span>
          <span className="result-select__value">{value || 'Select'}</span>
        </span>
        <Icon n="chev" />
      </button>
      {open && (
        <ul className="result-select__list" role="listbox" aria-label={label}>
          {options.map((o, i) => (
            <li key={o} role="option" aria-selected={o === value} data-active={i === active}
              className="result-select__opt" onMouseEnter={() => setActive(i)}
              onClick={() => { onChange(o); setOpen(false); }}>{o}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* ---------------- sections ---------------- */
function Header({ filters, options, onFilter, onDownload, onPrint, busy }) {
  return (
    <>
      <div className="result__header">
        <div>
          <h1 className="result__title">My Academic Results</h1>
          <p className="result__subtitle">Track your academic performance and examination progress.</p>
        </div>
        <div className="result__actions">
          <button className="result__btn result__btn--primary" onClick={onDownload} disabled={busy}>
            <Icon n="down" size={16} />{busy ? 'Preparing…' : 'Download Marksheet'}
          </button>
          <button className="result__btn result__btn--ghost" onClick={onPrint}><Icon n="print" size={16} />Print</button>
        </div>
      </div>
      <div className="result__filters">
        <Select label="Academic Year" icon="year" value={filters.year} options={options.years} onChange={(v) => onFilter({ year: v })} />
        <Select label="Semester" icon="sem" value={filters.semester} options={options.semesters} onChange={(v) => onFilter({ semester: v })} />
        <Select label="Examination Session" icon="cal" value={filters.session} options={options.sessions} onChange={(v) => onFilter({ session: v })} />
      </div>
    </>
  );
}

function PerformanceCards({ data, trend }) {
  const { current, progressive } = data;
  const st = standing(progressive.cgpa);
  const backlogsCleared = data.courses.filter((c) => !isFail(c)).length;
  const passed = data.status.toUpperCase() === 'PASS';
  return (
    <div className="result__perf">
      <div className="result__card result-pcard">
        <Ring value={current.sgpa} label="SGPA" />
        <div className="result-pcard__body">
          <span className="result-pcard__label">SGPA · Current semester</span>
          {trend.delta == null
            ? <span className="result-pcard__meta">No previous semester</span>
            : <Badge tone={trend.delta >= 0 ? 'ok' : 'bad'} icon="trend">
                {trend.delta >= 0 ? '+' : ''}{fmt(trend.delta)} vs Sem {trend.prevSem}
              </Badge>}
        </div>
      </div>
      <div className="result__card result-pcard">
        <Ring value={progressive.cgpa} label="CGPA" />
        <div className="result-pcard__body">
          <span className="result-pcard__label">CGPA · Overall</span>
          <Badge tone={st.tone} icon="star">{st.label}</Badge>
        </div>
      </div>
      <div className="result__card result-pcard result-pcard--plain">
        <Ring value={progressive.creditsEarned} max={Math.max(progressive.creditsOffered, 1)} label="Credits"
          size={84} />
        <div className="result-pcard__body">
          <span className="result-pcard__label">Total Credits</span>
          <span className="result-pcard__meta">Offered <b>{progressive.creditsOffered}</b></span>
          <span className="result-pcard__meta">Earned <b>{progressive.creditsEarned}</b></span>
        </div>
      </div>
      <div className="result__card result-pcard result-pcard--plain">
        <div className="result-pcard__body">
          <span className="result-pcard__label">Academic Status</span>
          <Badge tone={passed ? 'ok' : 'bad'} icon={passed ? 'check' : 'warn'}>{passed ? 'Pass' : 'Fail'}</Badge>
          <span className="result-pcard__meta">Backlogs <b>{progressive.backlog}</b></span>
          <span className="result-pcard__meta">Subjects cleared <b>{backlogsCleared}/{data.courses.length}</b></span>
        </div>
      </div>
    </div>
  );
}

function SubjectTable({ data }) {
  const top = useMemo(() => Math.max(...data.courses.map((c) => Number(c.gradePoint) || 0)), [data.courses]);
  const totals = data.courses.reduce((a, c) => ({ cr: a.cr + c.credits, cp: a.cp + c.creditPoints }), { cr: 0, cp: 0 });
  return (
    <section className="result__card" aria-labelledby="r-sub">
      <h2 className="result__card-title" id="r-sub"><Icon n="book" />Subject-wise Results</h2>
      <div className="result__scroll" tabIndex={0} role="region" aria-label="Subject-wise results table, scrolls horizontally">
        <table className="result-table">
          <thead>
            <tr>
              <th scope="col">Course Code</th><th scope="col">Course Title</th>
              <th scope="col" className="num">Grade Point</th><th scope="col" className="num">Result / Grade</th>
              <th scope="col" className="num">Credits</th><th scope="col" className="num">Credit Points</th>
            </tr>
          </thead>
          <tbody>
            {data.courses.map((c) => {
              const fail = isFail(c);
              const best = !fail && Number(c.gradePoint) === top;
              return (
                <tr key={c.code} data-fail={fail} data-top={best}>
                  <td className="code">{c.code}</td>
                  <td>{c.title}{best && <> <Badge tone="ok" icon="star">Top</Badge></>}</td>
                  <td className="num">{fmt(c.gradePoint, 1)}</td>
                  <td className="num"><Badge tone={gradeTone(c.grade)}>{c.grade}</Badge></td>
                  <td className="num">{c.credits}</td>
                  <td className="num">{c.creditPoints}</td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr><td colSpan={4}>Total</td><td className="num">{totals.cr}</td><td className="num">{totals.cp}</td></tr>
          </tfoot>
        </table>
      </div>
      <p className="result__note">
        *Extra credits earned in this semester but not considered for CGPA calculation: {data.extraCredits ?? 0} credits
      </p>
    </section>
  );
}

function SemesterStats({ cur }) {
  const items = [
    ['book', 'Credits Offered', cur.creditsOffered],
    ['check', 'Credits Earned', cur.creditsEarned],
    ['star', 'Grade Points Earned', fmt(cur.gradePoints)],
    ['coins', 'Credit Points Earned', fmt(cur.creditPoints)],
    ['trophy', 'SGPA', fmt(cur.sgpa)],
    ['warn', 'Backlog', cur.backlog],
  ];
  return (
    <section className="result__card" aria-labelledby="r-cur">
      <h2 className="result__card-title" id="r-cur"><Icon n="bars" />Current Semester Performance</h2>
      <div className="result__stats">
        {items.map(([ic, l, v]) => (
          <div key={l} className={`result-stat ${l === 'Backlog' && Number(v) > 0 ? 'result-stat--bad' : ''}`}>
            <div className="result-stat__top"><Icon n={ic} /><span className="result-stat__label">{l}</span></div>
            <span className="result-stat__value">{v}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

function Progress({ semesters }) {
  const rows = Array.from({ length: 8 }, (_, i) => semesters.find((s) => s.sem === i + 1) || { sem: i + 1 })
    .map((s) => ({ name: `Sem ${s.sem}`, SGPA: s.sgpa ?? null, CGPA: s.cgpa ?? null }));
  const done = semesters.filter((s) => s.sgpa != null);
  const diffs = done.slice(1).map((s, i) => ({ sem: s.sem, d: s.sgpa - done[i].sgpa }));
  return (
    <section className="result__card" aria-labelledby="r-prog">
      <h2 className="result__card-title" id="r-prog"><Icon n="trend" />Progressive Performance</h2>
      <div className="result__chart">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={rows} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
            <CartesianGrid stroke="var(--r-border)" strokeDasharray="3 3" />
            <XAxis dataKey="name" tick={{ fill: 'var(--r-text-2)', fontSize: 12 }} />
            <YAxis domain={[0, 10]} tick={{ fill: 'var(--r-text-2)', fontSize: 12 }} />
            <Tooltip contentStyle={{ background: 'var(--r-card)', border: '1px solid var(--r-border)', borderRadius: 10 }} />
            <Legend />
            <Line type="monotone" dataKey="SGPA" stroke="var(--r-primary)" strokeWidth={3} dot={{ r: 4 }} connectNulls={false} />
            <Line type="monotone" dataKey="CGPA" stroke="#9a948a" strokeWidth={2} strokeDasharray="5 4" dot={{ r: 3 }} connectNulls={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
      {diffs.length > 0 && (
        <div className="result__trend">
          {diffs.map((x) => (
            <Badge key={x.sem} tone={x.d >= 0 ? 'ok' : 'bad'}>
              Sem {x.sem}: {x.d >= 0 ? '▲ +' : '▼ '}{fmt(x.d)}
            </Badge>
          ))}
        </div>
      )}
    </section>
  );
}

function CgpaSummary({ data }) {
  const st = standing(data.progressive.cgpa);
  const done = data.semesters.filter((s) => s.sgpa != null).length;
  return (
    <section className="result__card result-cgpa" aria-labelledby="r-cgpa">
      <h2 className="result__card-title" id="r-cgpa"><Icon n="trophy" />CGPA Summary</h2>
      <div className="result-cgpa__row">
        <span className="result-cgpa__big">{fmt(data.progressive.cgpa)}</span>
        <Badge tone={st.tone} icon="star">{st.label}</Badge>
      </div>
      <div className="result-cgpa__list">
        <div className="result-cgpa__item"><b>{data.progressive.creditsEarned}</b><span>Credits earned</span></div>
        <div className="result-cgpa__item"><b>{done}</b><span>Semesters completed</span></div>
        <div className="result-cgpa__item"><b>{fmt(data.progressive.creditPoints)}</b><span>Credit points</span></div>
        <div className="result-cgpa__item"><b>{data.progressive.backlog}</b><span>Backlogs</span></div>
      </div>
    </section>
  );
}

function Analysis({ data }) {
  const [other, setOther] = useState('');
  const dist = useMemo(() => {
    const m = {};
    data.courses.forEach((c) => { m[c.grade] = (m[c.grade] || 0) + 1; });
    return Object.entries(m).sort((a, b) => b[0].localeCompare(a[0]));
  }, [data.courses]);
  const max = Math.max(...dist.map(([, n]) => n), 1);
  const cur = data.semesters.at(-1);
  const cmp = data.semesters.find((s) => String(s.sem) === other);
  const d = (a, b) => (a == null || b == null ? '—' : `${a - b >= 0 ? '+' : ''}${fmt(a - b)}`);
  return (
    <div className="result__split">
      <section className="result__card" aria-labelledby="r-ana">
        <h2 className="result__card-title" id="r-ana"><Icon n="bars" />Subject Performance Analysis</h2>
        <div className="result-dist">
          {dist.map(([g, n]) => (
            <div className="result-dist__row" key={g}>
              <Badge tone={gradeTone(g)}>{g}</Badge>
              <div className="result-dist__bar"><div className="result-dist__fill" style={{ width: `${(n / max) * 100}%` }} /></div>
              <b>{n}</b>
            </div>
          ))}
        </div>
      </section>
      <section className="result__card result-compare" aria-labelledby="r-cmp">
        <h2 className="result__card-title" id="r-cmp"><Icon n="trend" />Compare Semesters</h2>
        <div className="result-compare__head">
          <span>Sem {cur?.sem} vs</span>
          <select value={other} onChange={(e) => setOther(e.target.value)} aria-label="Semester to compare">
            <option value="">Select…</option>
            {data.semesters.filter((s) => s.sem !== cur?.sem).map((s) => <option key={s.sem} value={s.sem}>Semester {s.sem}</option>)}
          </select>
        </div>
        {cmp && (
          <div className="result-compare__grid">
            <div className="result-compare__cell"><b>{d(cur.sgpa, cmp.sgpa)}</b>SGPA change</div>
            <div className="result-compare__cell"><b>{fmt(cmp.sgpa)}</b>Sem {cmp.sem} SGPA</div>
            <div className="result-compare__cell"><b>{fmt(cur.sgpa)}</b>Sem {cur.sem} SGPA</div>
          </div>
        )}
      </section>
    </div>
  );
}

/* ---------------- states ---------------- */
const Skeleton = () => (
  <div aria-busy="true" aria-label="Loading results" style={{ display: 'grid', gap: 16 }}>
    <div className="result__perf">{[0, 1, 2, 3].map((i) => <div key={i} className="result-skel" style={{ height: 110 }} />)}</div>
    <div className="result-skel" style={{ height: 300 }} />
    <div className="result-skel" style={{ height: 120 }} />
  </div>
);
const Empty = () => (
  <div className="result__card result-state"><Icon n="book" size={40} /><h3>No result found</h3>
    <p>Results for this semester and session haven't been declared yet. Try a different filter.</p></div>
);
const ErrorState = ({ msg, onRetry }) => (
  <div className="result__card result-state" role="alert"><Icon n="warn" size={40} /><h3>Couldn't load your results</h3>
    <p>{msg}</p><button className="result__btn result__btn--primary" onClick={onRetry}>Try again</button></div>
);

/* ---------------- PDF ---------------- */
async function buildPdf(data, filters) {
  const { jsPDF } = await import('jspdf');
  const autoTable = (await import('jspdf-autotable')).default;
  const doc = new jsPDF();
  doc.setTextColor(122, 48, 64); doc.setFontSize(16); doc.text('Ganpat University – University Exam Marksheet', 14, 16);
  doc.setTextColor(60); doc.setFontSize(10);
  doc.text(`${filters.year} · ${filters.semester} · ${filters.session}`, 14, 23);
  autoTable(doc, {
    startY: 28, headStyles: { fillColor: [122, 48, 64] },
    head: [['Course Code', 'Course Title', 'Grade Point', 'Grade', 'Credits', 'Credit Points']],
    body: data.courses.map((c) => [c.code, c.title, fmt(c.gradePoint, 1), c.grade, c.credits, c.creditPoints]),
  });
  const y = doc.lastAutoTable.finalY + 8;
  doc.text(`SGPA: ${fmt(data.current.sgpa)}   CGPA: ${fmt(data.progressive.cgpa)}   Credits earned: ${data.current.creditsEarned}/${data.current.creditsOffered}   Backlog: ${data.current.backlog}`, 14, y);
  doc.save(`Marksheet_${filters.semester.replace(/\s/g, '')}.pdf`);
}

/* ---------------- main ---------------- */
const TABS = ['Internal Assessment', 'Other Assessment', 'University Examination'];

export default function ResultModule({ loadResult = demoLoad, renderOtherTab, initialTab = 2 }) {
  const [tab, setTab] = useState(initialTab);
  const [state, setState] = useState({ status: 'loading', payload: null, error: '' });
  const [filters, setFilters] = useState({ year: '2025-26', semester: 'Semester 3', session: 'Nov - Dec 2025' });
  const [pdfBusy, setPdfBusy] = useState(false);

  const fetchIt = useCallback(async (f) => {
    setState((s) => ({ ...s, status: 'loading' }));
    try {
      const payload = await loadResult(f);
      setState({ status: payload?.result?.courses?.length ? 'ready' : 'empty', payload, error: '' });
    } catch (e) {
      setState({ status: 'error', payload: null, error: e?.message || 'Please check your connection and try again.' });
    }
  }, [loadResult]);

  useEffect(() => { fetchIt(filters); }, [filters, fetchIt]);

  const data = state.payload?.result;
  const trend = useMemo(() => {
    const s = data?.semesters?.filter((x) => x.sgpa != null) || [];
    if (s.length < 2) return { delta: null };
    const [p, c] = [s.at(-2), s.at(-1)];
    return { delta: c.sgpa - p.sgpa, prevSem: p.sem };
  }, [data]);

  const download = async () => {
    setPdfBusy(true);
    try { await buildPdf(data, filters); } catch { window.print(); } finally { setPdfBusy(false); }
  };

  return (
    <div className="result">
      <div className="result__tabs" role="tablist" aria-label="Result sections">
        {TABS.map((t, i) => (
          <button key={t} role="tab" aria-selected={tab === i} className="result__tab" onClick={() => setTab(i)}>{t}</button>
        ))}
      </div>

      {tab !== 2 ? (
        renderOtherTab ? renderOtherTab(TABS[tab]) : <Empty />
      ) : (
        <>
          <Header
            filters={filters}
            options={state.payload?.filters || DEMO.filters}
            onFilter={(p) => setFilters((f) => ({ ...f, ...p }))}
            onDownload={download} onPrint={() => window.print()} busy={pdfBusy || state.status !== 'ready'}
          />
          {state.status === 'loading' && <Skeleton />}
          {state.status === 'error' && <ErrorState msg={state.error} onRetry={() => fetchIt(filters)} />}
          {state.status === 'empty' && <Empty />}
          {state.status === 'ready' && (
            <>
              {data.declaredOn && <p className="result__note">Result declared on <b>{new Date(data.declaredOn).toLocaleDateString('en-IN', { dateStyle: 'long' })}</b></p>}
              <PerformanceCards data={data} trend={trend} />
              <SubjectTable data={data} />
              <SemesterStats cur={data.current} />
              <div className="result__split">
                <Progress semesters={data.semesters} />
                <CgpaSummary data={data} />
              </div>
              <Analysis data={data} />
            </>
          )}
        </>
      )}
    </div>
  );
}

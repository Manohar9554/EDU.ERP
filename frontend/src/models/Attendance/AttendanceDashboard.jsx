import { useMemo, useState } from "react";
import CustomSelect from "../../shared/CustomSelect";
import Icon from "../../shared/icons";
import PageHeader from "../../shared/PageHeader";
import SegmentedControl from "../../shared/SegmentedControl";
import "./attendance.css";

/*
  Usage:
    <AttendanceDashboard />                          // sample data, light theme
    <AttendanceDashboard records={records} />        // your real data
    <AttendanceDashboard theme="dark" />             // optional dark theme

  records = [{ sem: 5, date: "2026-12-09", course: "AWT", status: "P" }, ...]
  status: "P" = present, "A" = absent, "NA" = not applicable
*/

const MONTHS = ["January","February","March","April","May","June","July","August","September","October","November","December"];
const DAYS = ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];
const SAMPLE_COURSES = { 5: ["AWT","DSMM","RJD","FAD","FCC","STQA"] };
const FALLBACK_COURSES = ["Maths","Physics","Programming","DBMS","Networks","OS"];
const START_YEAR = 2024; // Year 1, Semester 1 starts in July of this year

const D = (y, m, d) => new Date(y, m, d);
const key = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const fmt = (d) => `${d.getDate()} ${MONTHS[d.getMonth()].slice(0, 3)}`;
const pct = (p, a) => (p + a ? Math.round((p * 100) / (p + a)) : 0);
const tone = (p) => (p >= 75 ? "good" : p >= 60 ? "warn" : "bad");

const VIEW_OPTIONS = [
  { value: "month", label: "Month" },
  { value: "week", label: "Week" },
  { value: "day", label: "Day" },
];

function semRange(s, startYear = START_YEAR) {
  const y = startYear + Math.floor((s - 1) / 2);
  return s % 2 ? [D(y, 6, 1), D(y, 11, 31)] : [D(y + 1, 0, 1), D(y + 1, 5, 30)];
}

function hash(n) {
  n = Math.imul(n ^ (n >>> 15), 2246822507);
  n = Math.imul(n ^ (n >>> 13), 3266489909);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function sampleStatus(sem, ci, date, today) {
  if (date > today || date.getDay() === 0) return null;
  const k = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 864e5;
  const b = sem * 100003 + ci * 7919 + k * 31;
  if (hash(b) > 0.5) return null;
  if (hash(b + 1) < 0.12) return "NA";
  return hash(b + 2) < 0.7 + ci * 0.04 ? "P" : "A";
}

function rawPeriod(view, c) {
  if (view === "month") return [D(c.getFullYear(), c.getMonth(), 1), D(c.getFullYear(), c.getMonth() + 1, 0)];
  if (view === "week") {
    const s = D(c.getFullYear(), c.getMonth(), c.getDate() - c.getDay());
    return [s, D(s.getFullYear(), s.getMonth(), s.getDate() + 6)];
  }
  return [c, c];
}

function statusMeta(s) {
  if (s === "P") return { tone: "good", label: "Present" };
  if (s === "A") return { tone: "bad", label: "Absent" };
  return { tone: "neutral", label: "Not applicable" };
}

function courseStatusLabel(t, p) {
  if (!t) return "No classes";
  if (p >= 75) return "Safe";
  if (p >= 60) return "Watch";
  return "Low";
}

export default function AttendanceDashboard({
  records,
  today = new Date(),
  theme = "light",
  semester = 5,
  startYear = START_YEAR,
  headerAction = null,
}) {
  const TODAY = useMemo(() => D(today.getFullYear(), today.getMonth(), today.getDate()), [today]);

  const [year, setYear] = useState(() => Math.ceil(semester / 2));
  const [sem, setSem] = useState(semester);
  const [course, setCourse] = useState("all");
  const [view, setView] = useState("month");
  const [cur, setCur] = useState(TODAY);
  const [popoverKey, setPopoverKey] = useState(null);

  const [rs, re] = semRange(sem, startYear);

  const lookup = useMemo(() => {
    if (!records) return null;
    const m = new Map();
    records.forEach((r) => m.set(`${r.sem}|${r.date}|${r.course}`, r.status));
    return m;
  }, [records]);

  const courses = useMemo(() => {
    if (records) return [...new Set(records.filter((r) => r.sem === sem).map((r) => r.course))];
    return SAMPLE_COURSES[sem] || FALLBACK_COURSES;
  }, [records, sem]);

  const getStatus = (c, date) => {
    if (lookup) return lookup.get(`${sem}|${key(date)}|${c}`) || null;
    return sampleStatus(sem, courses.indexOf(c), date, TODAY);
  };

  function aggregate(from, to, sel) {
    const out = { p: 0, a: 0, n: 0, days: {}, by: {} };
    courses.forEach((c) => (out.by[c] = { p: 0, a: 0 }));
    for (let d = new Date(from); d <= to; d = D(d.getFullYear(), d.getMonth(), d.getDate() + 1)) {
      const day = (out.days[key(d)] = { p: 0, a: 0, list: [] });
      courses.forEach((c) => {
        if (sel !== "all" && sel !== c) return;
        const s = getStatus(c, d);
        if (!s) return;
        day.list.push([c, s]);
        if (s === "P") { out.p++; day.p++; out.by[c].p++; }
        else if (s === "A") { out.a++; day.a++; out.by[c].a++; }
        else out.n++;
      });
    }
    return out;
  }

  const [ps, pe] = rawPeriod(view, cur);
  const from = ps < rs ? rs : ps;
  const to = pe > re ? re : pe;
  const a = aggregate(from, to, course);
  const taken = a.p + a.a;
  const periodPct = pct(a.p, a.a);

  const semEnd = re > TODAY ? TODAY : re;
  const total = rs <= TODAY ? aggregate(rs, semEnd, course) : null;
  const totalTaken = total ? total.p + total.a : 0;
  const totalPct = total ? pct(total.p, total.a) : 0;

  const label =
    view === "month" ? `${MONTHS[cur.getMonth()]} ${cur.getFullYear()}`
    : view === "week" ? `${fmt(from)} – ${fmt(to)}`
    : `${DAYS[cur.getDay()]}, ${fmt(cur)} ${cur.getFullYear()}`;

  function resetCursor(s) {
    const [a1, b1] = semRange(s, startYear);
    setCur(TODAY < a1 ? a1 : TODAY > b1 ? b1 : TODAY);
    setPopoverKey(null);
  }

  function onYear(y) {
    setYear(y);
    const s = 2 * y - 1;
    setSem(s);
    setCourse("all");
    resetCursor(s);
  }

  function onSem(s) {
    setSem(s);
    setCourse("all");
    resetCursor(s);
  }

  function shift(dir) {
    let n;
    if (view === "month") n = D(cur.getFullYear(), cur.getMonth() + dir, 1);
    else if (view === "week") n = D(cur.getFullYear(), cur.getMonth(), cur.getDate() + 7 * dir);
    else n = D(cur.getFullYear(), cur.getMonth(), cur.getDate() + dir);
    const [x, y] = rawPeriod(view, n);
    if (y < rs || x > re) return;
    setCur(n);
    setPopoverKey(null);
  }

  function openDay(date) {
    setCur(date);
    setView("day");
    setPopoverKey(null);
  }

  let advice = "";
  if (totalTaken) {
    const need = 3 * totalTaken - 4 * total.p;
    const skip = Math.floor((4 * total.p) / 3 - totalTaken);
    advice =
      totalPct < 75
        ? `Attend the next ${need} class${need === 1 ? "" : "es"} in a row to reach 75%.`
        : `You can miss ${skip} more class${skip === 1 ? "" : "es"} and stay above 75%.`;
  }

  // Display-sorted courses: below-75% courses surfaced first
  const displayedCourses = (course === "all" ? courses : courses.filter((c) => c === course));
  const sortedCourses = [...displayedCourses].sort((c1, c2) => {
    const b1 = a.by[c1];
    const b2 = a.by[c2];
    const t1 = b1.p + b1.a;
    const t2 = b2.p + b2.a;
    if (t1 === 0 && t2 === 0) return 0;
    if (t1 === 0) return 1;
    if (t2 === 0) return -1;
    const p1 = pct(b1.p, b1.a);
    const p2 = pct(b2.p, b2.a);
    if ((p1 < 75) !== (p2 < 75)) return p1 < 75 ? -1 : 1;
    return p1 - p2;
  });

  function findNearestClassDay(direction) {
    const step = direction >= 0 ? 1 : -1;
    const limit = direction >= 0 ? semEnd : rs;
    for (
      let d = D(cur.getFullYear(), cur.getMonth(), cur.getDate() + step);
      direction >= 0 ? d <= limit : d >= limit;
      d = D(d.getFullYear(), d.getMonth(), d.getDate() + step)
    ) {
      const hasClass = courses.some((c) => {
        if (course !== "all" && course !== c) return false;
        return Boolean(getStatus(c, d));
      });
      if (hasClass) return d;
    }
    return null;
  }

  const nextClassDay = view === "day" && (a.days[key(cur)]?.list || []).length === 0 ? findNearestClassDay(1) : null;
  const prevClassDay = view === "day" && (a.days[key(cur)]?.list || []).length === 0 ? findNearestClassDay(-1) : null;

  const firstOfMonth = D(cur.getFullYear(), cur.getMonth(), 1);
  const daysInMonth = D(cur.getFullYear(), cur.getMonth() + 1, 0).getDate();
  const dayList = a.days[key(cur)]?.list || [];

  const heroTone = totalTaken ? tone(totalPct) : "neutral";
  const heroStatusLabel =
    !totalTaken
      ? "Not started"
      : totalPct >= 75
        ? "Safe · Above 75%"
        : totalPct >= 60
          ? "Watch · Below 75%"
          : "At risk · Below 75%";

  const periodTone = taken ? tone(periodPct) : "neutral";
  const periodNeed = 3 * taken - 4 * a.p;
  const periodSkip = Math.floor((4 * a.p) / 3 - taken);
  const periodAllowance = !taken
    ? "No classes in period"
    : periodPct < 75
      ? `Attend next ${periodNeed} in a row`
      : `Can miss ${periodSkip} more`;

  const yearOptions = [1, 2, 3, 4].map((y) => ({ value: y, label: `Year ${y}` }));
  const semOptions = [2 * year - 1, 2 * year].map((s) => ({ value: s, label: `Semester ${s}` }));
  const courseOptions = [
    { value: "all", label: "All courses" },
    ...courses.map((c) => ({ value: c, label: c })),
  ];

  const selectedDayClasses = popoverKey ? aggregate(cur, cur, course).days[popoverKey]?.list || [] : [];

  const subjectTableCard = (
    <div className="att-table-card erp-card">
      <div className="att-panel__head">
        <div>
          <h2 className="erp-section-title">Subject-wise attendance</h2>
          <p className="att-note">
            {view === "day" ? "Period summary" : `${label} · 75% threshold marked on each bar`}
          </p>
        </div>
        <span className="att-thresh-caption tabular-nums">
          {displayedCourses.length} course{displayedCourses.length === 1 ? "" : "s"}
        </span>
      </div>

      <div className="att-course-table-wrap">
        <table className="att-course-table">
          <thead>
            <tr>
              <th scope="col">Course</th>
              <th scope="col" className="num">Attended / Total</th>
              <th scope="col" className="num is-sorted" aria-sort="ascending" title="Sorted lowest attendance first (below 75% surfaced first)">
                <span className="inline-flex items-center justify-end gap-1">
                  <span>Attendance %</span>
                  <Icon name="sortAsc" size={14} className="erp-sort-icon is-active" />
                </span>
              </th>
              <th scope="col" className="center">Status</th>
              <th scope="col" className="num">Can miss / Need to attend</th>
            </tr>
          </thead>
          <tbody>
            {sortedCourses.map((c) => {
              const b = a.by[c];
              const t = b.p + b.a;
              const p = pct(b.p, b.a);
              const cTone = t ? tone(p) : "neutral";
              const atRisk = t > 0 && p < 75;
              const needC = 3 * t - 4 * b.p;
              const skipC = Math.floor((4 * b.p) / 3 - t);
              const allowance = !t
                ? "No classes"
                : p < 75
                  ? `Attend next ${needC}`
                  : `Can miss ${skipC} more`;
              const statusTxt = courseStatusLabel(t, p);

              return (
                <tr key={c} className={atRisk ? "is-risk" : ""}>
                  <td data-label="Course" className="col-course">
                    <span className="att-course-name erp-primary-cell">{c}</span>
                  </td>
                  <td data-label="Attended / Total" className="num tabular-nums col-ratio">
                    {t ? `${b.p} / ${t}` : "0 / 0"}
                  </td>
                  <td data-label="Attendance %" className="col-pct">
                    <div className="att-pct-cell">
                      <span className="bar-wrap">
                        <span className="bar">
                          <i className={cTone} style={{ width: t ? `${p}%` : 0 }} />
                        </span>
                        <span className="bar-tick" aria-hidden="true" />
                      </span>
                    <span className="att-pct-num tabular-nums">
                      {t ? `${p}%` : "–"}
                    </span>
                    </div>
                  </td>
                  <td data-label="Status" className="center col-status">
                    <span className={`att-status-badge is-${cTone}`}>
                      <span className="att-status-badge__dot" aria-hidden="true" />
                      {statusTxt}
                    </span>
                  </td>
                  <td data-label="Guidance" className={`num col-hint ${atRisk ? "bad" : ""}`}>
                    {allowance}
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr>
              <td className="col-course">Overall ({view})</td>
              <td className="num tabular-nums col-ratio">{a.p} / {taken}</td>
              <td className="col-pct">
                <div className="att-pct-cell">
                  <span className="bar-wrap">
                    <span className="bar">
                      <i className={periodTone} style={{ width: taken ? `${periodPct}%` : 0 }} />
                    </span>
                    <span className="bar-tick" aria-hidden="true" />
                  </span>
                <span className="att-pct-num tabular-nums">
                  {taken ? `${periodPct}%` : "–"}
                </span>
                </div>
              </td>
              <td className="center col-status">
                <span className={`att-status-badge is-${periodTone}`}>
                  <span className="att-status-badge__dot" aria-hidden="true" />
                  {courseStatusLabel(taken, periodPct)}
                </span>
              </td>
              <td className="num col-hint">{periodAllowance}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );

  return (
    <section className={`att erp-page att-${theme}`} aria-labelledby="att-heading">
      <PageHeader
        eyebrow="Student workspace"
        title="Attendance"
        description="Daily classes, course progress, and 75% target"
        titleId="att-heading"
        actions={headerAction ? <div className="att-actions">{headerAction}</div> : null}
      />

      <div className="att-body">
        {/* Summary Card */}
        <div className="att-summary erp-card">
          <div className="att-hero-cell">
            <div className="att-hero-cell__top">
              <span className={`att-hero-pct tabular-nums is-${heroTone}`}>
                {totalTaken ? `${totalPct}%` : "–"}
              </span>
              <span className={`att-status-pill is-${heroTone}`}>
                {heroStatusLabel}
              </span>
            </div>
            <p className="att-hero-advice">
              {total
                ? advice || "No classes recorded in this semester yet."
                : "This semester hasn't started yet."}
            </p>
            {totalTaken > 0 && (
              <div className="bar-wrap att-hero-bar" aria-hidden="true">
                <span className="bar bar--thin">
                  <i className={heroTone} style={{ width: `${totalPct}%` }} />
                </span>
                <span className="bar-tick" />
              </div>
            )}
          </div>

          <dl className={`att-strip${taken > 0 && totalTaken > 0 && periodPct === totalPct ? " is-three" : ""}`}>
            {!(taken > 0 && totalTaken > 0 && periodPct === totalPct) && (
              <div className="att-strip__cell">
                <dt>This {view}</dt>
                <dd className="tabular-nums">{taken ? `${periodPct}%` : "–"}</dd>
              </div>
            )}
            <div className="att-strip__cell">
              <dt>Classes taken</dt>
              <dd className="tabular-nums">{taken}</dd>
            </div>
            <div className="att-strip__cell">
              <dt>Present</dt>
              <dd className="tabular-nums">{a.p}</dd>
            </div>
            <div className="att-strip__cell">
              <dt>Absent</dt>
              <dd className="tabular-nums">{a.a}</dd>
            </div>
          </dl>
        </div>

        {/* Toolbar + Info Chip */}
        <div className="att-toolbar-wrap">
          <div className="att-toolbar">
            <div className="att-filters">
              <CustomSelect label="Year" inlineLabel value={year} options={yearOptions} onChange={onYear} />
              <CustomSelect label="Semester" inlineLabel value={sem} options={semOptions} onChange={onSem} />
              <CustomSelect label="Course" inlineLabel value={course} options={courseOptions} onChange={setCourse} />
            </div>

            <div className="att-view-controls">
              <SegmentedControl
                label="Attendance view"
                value={view}
                options={VIEW_OPTIONS}
                onChange={(v) => {
                  setView(v);
                  setPopoverKey(null);
                }}
                className="w-full sm:w-[228px]"
              />

              <div className="att-nav">
                <button type="button" className="erp-icon-btn" onClick={() => shift(-1)} aria-label={`Previous ${view}`}>
                  <Icon name="chevLeft" size={16} />
                </button>
                <strong className="tabular-nums">{label}</strong>
                <button type="button" className="erp-icon-btn" onClick={() => shift(1)} aria-label={`Next ${view}`}>
                  <Icon name="chevRight" size={16} />
                </button>
              </div>
            </div>
          </div>

          {a.n > 0 && (
            <div className="att-note-chip" role="status">
              <Icon name="minusCircle" size={14} />
              <span>
                {a.n} class{a.n === 1 ? "" : "es"} marked not applicable in this {view}.
              </span>
            </div>
          )}
        </div>

        {/* Main Layout: Left Sticky Compact Column (410px) + Right Primary Table (1fr) */}
        <div className="att-main">
          <div className="att-left">
            {view === "month" && (
              <>
                <div className="att-cal-card erp-card">
                  <div className="att-panel__head">
                    <h2 className="erp-card-title">Monthly calendar</h2>
                    <span className="att-thresh-caption tabular-nums">{label}</span>
                  </div>

                  <div className="att-cal">
                    {DAYS.map((d) => (
                      <div key={d} className="h">{d}</div>
                    ))}
                    {Array.from({ length: firstOfMonth.getDay() }).map((_, i) => (
                      <div key={"e" + i} className="e" />
                    ))}
                    {Array.from({ length: daysInMonth }).map((_, i) => {
                      const dt = D(cur.getFullYear(), cur.getMonth(), i + 1);
                      const dtKey = key(dt);
                      const inRange = dt >= rs && dt <= re;
                      const x = inRange ? aggregate(dt, dt, course).days[dtKey] : null;
                      let cls = "n";
                      let summaryText = "No classes";
                      if (x && x.p + x.a) {
                        const p = pct(x.p, x.a);
                        cls = p >= 75 ? "good" : p >= 50 ? "warn" : "bad";
                        summaryText = `${p}% (${x.p}/${x.p + x.a} present)`;
                      } else if (x && x.list.length > 0) {
                        cls = "na";
                        summaryText = "Not applicable";
                      }
                      const isToday = dtKey === key(TODAY);
                      const isSelected = dtKey === key(cur);

                      return (
                        <button
                          key={i}
                          type="button"
                          onClick={() => {
                            setCur(dt);
                            setPopoverKey((prev) => (prev === dtKey ? null : dtKey));
                          }}
                          aria-label={`${fmt(dt)}: ${summaryText}`}
                          aria-pressed={isSelected}
                          className={`d ${cls}${isToday ? " is-today" : ""}${isSelected ? " is-selected" : ""}`}
                        >
                          <span className="d__num tabular-nums">{i + 1}</span>
                          <span className="d__mark" aria-hidden="true" />
                        </button>
                      );
                    })}
                  </div>

                  <div className="att-legend" aria-label="Attendance status legend">
                    <span><i className="dot good" aria-hidden="true" />75%+</span>
                    <span><i className="dot warn" aria-hidden="true" />50–74%</span>
                    <span><i className="dot bad" aria-hidden="true" />Under 50%</span>
                    <span><i className="dot n" aria-hidden="true" />No class</span>
                  </div>
                </div>

                {/* Inline Selected-Day Panel */}
                <div className="att-day-panel erp-card" role="region" aria-label="Selected day details">
                  {popoverKey ? (
                    <>
                      <div className="att-popover__head">
                        <div>
                          <strong>{DAYS[cur.getDay()]}, {fmt(cur)}</strong>
                          <span className="att-popover__sub">
                            {selectedDayClasses.length
                              ? `${selectedDayClasses.length} class${selectedDayClasses.length === 1 ? "" : "es"}`
                              : "No classes recorded"}
                          </span>
                        </div>
                        <div className="att-popover__actions">
                          <button
                            type="button"
                            className="erp-btn erp-btn--ghost"
                            onClick={() => openDay(cur)}
                          >
                            Day view
                            <Icon name="arrowRight" size={13} />
                          </button>
                          <button
                            type="button"
                            className="erp-icon-btn"
                            onClick={() => setPopoverKey(null)}
                            aria-label="Clear selected day"
                          >
                            <Icon name="close" size={15} />
                          </button>
                        </div>
                      </div>

                      {selectedDayClasses.length > 0 ? (
                        <ul className="att-popover__list">
                          {selectedDayClasses.map(([c, s]) => {
                            const meta = statusMeta(s);
                            return (
                              <li key={c}>
                                <span className="font-medium">{c}</span>
                                <span className={`att-chip is-${meta.tone}`}>{meta.label}</span>
                              </li>
                            );
                          })}
                        </ul>
                      ) : (
                        <p className="att-note">No attendance entries logged for this date.</p>
                      )}
                    </>
                  ) : (
                    <div className="att-day-empty">
                      <span className="att-day-empty__title">Selected day</span>
                      <p className="att-note">
                        Select any date on the calendar to inspect its classes.
                      </p>
                    </div>
                  )}
                </div>
              </>
            )}

            {view === "week" && (
              <div className="att-cal-card erp-card">
                <div className="att-panel__head">
                  <h2 className="erp-card-title">Week breakdown</h2>
                  <span className="att-thresh-caption">75% target</span>
                </div>
                <div className="att-table">
                  {Object.entries(a.days).map(([k, x]) => {
                    const dt = new Date(k + "T00:00:00");
                    const t = x.p + x.a;
                    const p = pct(x.p, x.a);
                    const rowTone = t ? tone(p) : "neutral";
                    return (
                      <button key={k} type="button" className="tr" onClick={() => openDay(dt)}>
                        <span className="c1 tabular-nums">
                          {DAYS[dt.getDay()]} {dt.getDate()}
                        </span>
                        <span className="bar-wrap">
                          <span className="bar">
                            <i className={rowTone} style={{ width: t ? `${p}%` : 0 }} />
                          </span>
                          <span className="bar-tick" aria-hidden="true" />
                        </span>
                        <span className="c3 tabular-nums">
                          {t ? `${x.p}/${t} (${p}%)` : "No class"}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {view === "day" && (
              <div className="att-cal-card erp-card">
                <div className="att-panel__head">
                  <h2 className="erp-card-title">Classes on {fmt(cur)}</h2>
                  <span className="att-thresh-caption">{dayList.length} scheduled</span>
                </div>

                {dayList.length === 0 ? (
                  <div className="att-empty">
                    <h3>No classes on {DAYS[cur.getDay()]}, {fmt(cur)}</h3>
                    <p>
                      {cur.getDay() === 0
                        ? "Sundays don't have scheduled classes."
                        : "No attendance entries were logged for this date."}
                    </p>
                    <div className="att-empty__actions">
                      {nextClassDay && (
                        <button
                          type="button"
                          className="erp-btn erp-btn--secondary"
                          onClick={() => openDay(nextClassDay)}
                        >
                          Jump to next day ({fmt(nextClassDay)})
                        </button>
                      )}
                      {!nextClassDay && prevClassDay && (
                        <button
                          type="button"
                          className="erp-btn erp-btn--secondary"
                          onClick={() => openDay(prevClassDay)}
                        >
                          Previous class day ({fmt(prevClassDay)})
                        </button>
                      )}
                      <button
                        type="button"
                        className="erp-btn erp-btn--ghost"
                        onClick={() => setView("month")}
                      >
                        Month view
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="att-table">
                    {dayList.map(([c, s]) => {
                      const meta = statusMeta(s);
                      return (
                        <div key={c} className="tr static">
                          <span className="c1">{c}</span>
                          <span />
                          <span className="chip-cell">
                            <span className={`att-chip is-${meta.tone}`}>{meta.label}</span>
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="att-right">
            {subjectTableCard}
          </div>
        </div>
      </div>
    </section>
  );
}

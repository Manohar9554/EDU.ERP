import { useMemo, useState } from "react";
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

function semRange(s) {
  const y = START_YEAR + Math.floor((s - 1) / 2);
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

export default function AttendanceDashboard({ records, today = new Date(), theme = "light" }) {
  const TODAY = useMemo(() => D(today.getFullYear(), today.getMonth(), today.getDate()), [today]);

  const [year, setYear] = useState(3);
  const [sem, setSem] = useState(5);
  const [course, setCourse] = useState("all");
  const [view, setView] = useState("month");
  const [cur, setCur] = useState(TODAY);

  const [rs, re] = semRange(sem);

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

  const semEnd = re > TODAY ? TODAY : re;
  const total = rs <= TODAY ? aggregate(rs, semEnd, course) : null;
  const totalTaken = total ? total.p + total.a : 0;
  const totalPct = total ? pct(total.p, total.a) : 0;

  const label =
    view === "month" ? `${MONTHS[cur.getMonth()]} ${cur.getFullYear()}`
    : view === "week" ? `${fmt(from)} – ${fmt(to)}`
    : `${DAYS[cur.getDay()]}, ${fmt(cur)} ${cur.getFullYear()}`;

  function resetCursor(s) {
    const [a1, b1] = semRange(s);
    setCur(TODAY < a1 ? a1 : TODAY > b1 ? b1 : TODAY);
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
  }

  function openDay(date) {
    setCur(date);
    setView("day");
  }

  let advice = "";
  if (totalTaken) {
    const need = 3 * totalTaken - 4 * total.p;
    const skip = Math.floor((4 * total.p) / 3 - totalTaken);
    advice =
      totalPct < 75
        ? `Attend the next ${need} classes in a row to reach 75%.`
        : `You can miss ${skip} more class${skip === 1 ? "" : "es"} and stay at 75% or above.`;
  }

  const firstOfMonth = D(cur.getFullYear(), cur.getMonth(), 1);
  const daysInMonth = D(cur.getFullYear(), cur.getMonth() + 1, 0).getDate();
  const dayList = a.days[key(cur)]?.list || [];

  return (
    <section className={`att att-${theme}`}>
      <h2 className="att-title">My attendance record</h2>

      <div className="att-filters">
        <label className="f-year">
          <span>Year</span>
          <select value={year} onChange={(e) => onYear(+e.target.value)}>
            {[1, 2, 3, 4].map((y) => <option key={y} value={y}>Year {y}</option>)}
          </select>
        </label>
        <label className="f-sem">
          <span>Semester</span>
          <select value={sem} onChange={(e) => onSem(+e.target.value)}>
            {[2 * year - 1, 2 * year].map((s) => <option key={s} value={s}>Semester {s}</option>)}
          </select>
        </label>
        <label className="f-course">
          <span>Course</span>
          <select value={course} onChange={(e) => setCourse(e.target.value)}>
            <option value="all">All courses</option>
            {courses.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
      </div>

      <div className="att-toolbar">
        <div className="att-seg" role="tablist" aria-label="View">
          {["month", "week", "day"].map((v) => (
            <button key={v} role="tab" aria-selected={view === v} className={view === v ? "on" : ""} onClick={() => setView(v)}>
              {v[0].toUpperCase() + v.slice(1)}
            </button>
          ))}
        </div>
        <div className="att-nav">
          <button onClick={() => shift(-1)} aria-label="Previous">‹</button>
          <strong>{label}</strong>
          <button onClick={() => shift(1)} aria-label="Next">›</button>
        </div>
      </div>

      <div className="att-stats">
        <div className="att-stat">
          <small>Attendance</small>
          <b className={taken ? tone(pct(a.p, a.a)) : ""}>{taken ? `${pct(a.p, a.a)}%` : "–"}</b>
        </div>
        <div className="att-stat"><small>Classes taken</small><b>{taken}</b></div>
        <div className="att-stat"><small>Present</small><b>{a.p}</b></div>
        <div className="att-stat"><small>Absent</small><b>{a.a}</b></div>
      </div>
      {a.n > 0 && <p className="att-note">{a.n} classes not applicable in this period</p>}

      <div className="att-main">
        <div className="att-card">
          {view === "month" && (
            <>
              <h3>Calendar</h3>
              <div className="att-cal">
                {DAYS.map((d) => <div key={d} className="h">{d}</div>)}
                {Array.from({ length: firstOfMonth.getDay() }).map((_, i) => <div key={"e" + i} className="e" />)}
                {Array.from({ length: daysInMonth }).map((_, i) => {
                  const dt = D(cur.getFullYear(), cur.getMonth(), i + 1);
                  const inRange = dt >= rs && dt <= re;
                  const x = inRange ? aggregate(dt, dt, course).days[key(dt)] : null;
                  let cls = "n";
                  if (x && x.p + x.a) {
                    const p = pct(x.p, x.a);
                    cls = p >= 75 ? "good" : p >= 50 ? "warn" : "bad";
                  }
                  const isToday = key(dt) === key(TODAY) ? " today" : "";
                  return (
                    <button key={i} className={`d ${cls}${isToday}`} onClick={() => openDay(dt)}>
                      {i + 1}
                    </button>
                  );
                })}
              </div>
              <div className="att-legend">
                <span><i className="good" />75% or more</span>
                <span><i className="warn" />50 to 74%</span>
                <span><i className="bad" />Below 50%</span>
                <span><i className="n" />No class</span>
              </div>
            </>
          )}

          {view === "week" && (
            <>
              <h3>Days</h3>
              <div className="att-table">
                {Object.entries(a.days).map(([k, x]) => {
                  const dt = new Date(k + "T00:00:00");
                  const t = x.p + x.a;
                  const p = pct(x.p, x.a);
                  return (
                    <button key={k} className="tr" onClick={() => openDay(dt)}>
                      <span className="c1">{DAYS[dt.getDay()]} {dt.getDate()}</span>
                      <span className="bar"><i className={tone(p)} style={{ width: t ? `${p}%` : 0 }} /></span>
                      <span className="c3">{t ? `${x.p}/${t}` : "–"}</span>
                    </button>
                  );
                })}
              </div>
            </>
          )}

          {view === "day" && (
            <>
              <h3>Classes</h3>
              <div className="att-table">
                {dayList.length === 0 && <p className="att-note">No classes on this day.</p>}
                {dayList.map(([c, s]) => (
                  <div key={c} className="tr static">
                    <span className="c1">{c}</span>
                    <span />
                    <span className={`chip ${s === "P" ? "good" : s === "A" ? "bad" : "n"}`}>
                      {s === "P" ? "Present" : s === "A" ? "Absent" : "Not applicable"}
                    </span>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>

        <div className="att-side">
          {course === "all" && view !== "day" && (
            <div className="att-card">
              <h3>By course</h3>
              {courses.map((c) => {
                const b = a.by[c];
                const t = b.p + b.a;
                const p = pct(b.p, b.a);
                return (
                  <div key={c} className="att-course">
                    <div>
                      <span>{c}</span>
                      <span className={t ? tone(p) : "muted"}>{t ? `${p}% · ${b.p}/${t}` : "no classes"}</span>
                    </div>
                    <span className="bar"><i className={tone(p)} style={{ width: t ? `${p}%` : 0 }} /></span>
                  </div>
                );
              })}
            </div>
          )}

          <div className="att-card">
            <h3>Semester so far</h3>
            {total ? (
              <>
                <p className="att-big"><b className={totalTaken ? tone(totalPct) : ""}>{totalTaken ? `${totalPct}%` : "–"}</b> <span>{totalTaken} classes taken</span></p>
                {advice && <p className="att-note">{advice}</p>}
              </>
            ) : (
              <p className="att-note">This semester hasn't started yet.</p>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { defaultRouteForRole, useAuth } from '../context/authUtils';
import Icon from '../shared/icons';
import SegmentedControl from '../shared/SegmentedControl';
import { useColorScheme } from '../shared/theme';
import './LandingPage.css';

const ROLE_TABS = [
  { value: 'student', label: 'Student' },
  { value: 'faculty', label: 'Faculty' },
  { value: 'hod', label: 'HOD' },
];

const TAGLINE_WORDS =
  'Built for the daily rhythm of a real college. Attendance takes seconds in class, internal marks move cleanly from draft to lock, and previous semester study materials stay ready for revision.'.split(
    ' '
  );

const FEATURES = [
  {
    icon: 'qr',
    title: 'Rotating QR and GPS attendance',
    body: 'Faculty launch period sessions in seconds. Rotating tokens expire every 15 seconds, GPS coordinates verify campus proximity without college Wi-Fi, and device locking blocks proxy scans.',
  },
  {
    icon: 'cal',
    title: 'Clash checked weekly timetables',
    body: 'Department heads map lectures, tutorials, and parallel lab batches while live checks catch faculty, room, and division overlaps before publishing.',
  },
  {
    icon: 'trophy',
    title: 'Internal marks and semester results',
    body: 'Component entry picks the best of two internal exams, adds attendance slab marks automatically, supports Excel/CSV workflows, and generates student PDF marksheets.',
  },
  {
    icon: 'book',
    title: 'Current and past semester materials',
    body: 'Faculty organize notes, lab manuals, and question papers by academic year, subject, and unit folder. Students download current and earlier semester files for revision.',
  },
];

const STEPS = [
  {
    num: '01 · Schedule',
    title: 'Assign subjects and publish slots',
    body: 'HOD configures faculty workload limits, teaching groups, and weekly timetables with live room and faculty conflict checks.',
  },
  {
    num: '02 · Teach',
    title: 'Run QR attendance, marks, and notes',
    body: 'Faculty launch scheduled QR or manual roll calls with GPS verification, enter component marks, and upload unit folders.',
  },
  {
    num: '03 · Track',
    title: 'Stay above 75% and download results',
    body: 'Students monitor their live attendance safety threshold, review previous semester notes, and export official semester PDF marksheets.',
  },
];

const FAQS = [
  {
    q: 'Why does QR attendance use mobile GPS instead of campus Wi-Fi IP?',
    a: 'Campus Wi-Fi routers frequently drop or reassign external IPs. Checking browser latitude and longitude against the classroom radius works reliably on mobile data and campus networks alike.',
  },
  {
    q: 'How does the portal stop screenshot sharing and proxy check ins?',
    a: 'Every QR code carries a short lived server HMAC token that rotates every 15 seconds with zero student data embedded, paired with GPS radius checks and a one student per device session lock.',
  },
  {
    q: 'Can students access study materials from earlier semesters?',
    a: 'Yes. Students automatically see materials for their current semester as well as every prior semester in their program to support backlog and re exam preparation.',
  },
  {
    q: 'How are internal assessment totals calculated?',
    a: 'For each assigned subject, the system adds Assignment, Viva, Journal/Practical or MCQ (for 100 mark theory), picks the higher of Internal 1 and Internal 2, and applies the attendance slab out of 5.',
  },
  {
    q: 'Can HODs detect timetable conflicts before classes begin?',
    a: 'Yes. Creating or editing a timetable slot checks faculty double booking, room booking, and division overlaps live while permitting parallel lab batches like B1 and B2 in separate rooms.',
  },
  {
    q: 'Which roles have dedicated workspaces?',
    a: 'Student, Faculty, Head of Department, and Super Admin each authenticate through role based permissions and open their scoped portal automatically.',
  },
];

function useInViewOnce(threshold = 0.2) {
  const ref = useRef(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      Promise.resolve().then(() => setVisible(true));
      return undefined;
    }
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          obs.disconnect();
        }
      },
      { threshold }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [threshold]);

  return [ref, visible];
}

export default function LandingPage() {
  const { status, user } = useAuth();
  const { resolved: theme, toggle: toggleTheme } = useColorScheme();
  const [previewRole, setPreviewRole] = useState('student');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [openFaq, setOpenFaq] = useState(0);

  const [revealRef, revealVisible] = useInViewOnce(0.25);
  const [litWords, setLitWords] = useState(0);
  const [featRef, featVisible] = useInViewOnce(0.15);
  const [stepsRef, stepsVisible] = useInViewOnce(0.15);

  useEffect(() => {
    document.title = 'EDU.ERP · College Academic Portal';
  }, []);

  useEffect(() => {
    if (!revealVisible) return undefined;
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      Promise.resolve().then(() => setLitWords(TAGLINE_WORDS.length));
      return undefined;
    }
    let idx = 0;
    const timer = setInterval(() => {
      idx += 1;
      setLitWords(idx);
      if (idx >= TAGLINE_WORDS.length) clearInterval(timer);
    }, 55);
    return () => clearInterval(timer);
  }, [revealVisible]);

  const isAuthenticated = status === 'authenticated' && user;
  const portalHref = isAuthenticated ? defaultRouteForRole(user.role) : '/login';
  const portalCtaLabel = isAuthenticated ? 'Open Workspace' : 'Sign in to Portal';
  const nextThemeLabel = theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme';

  return (
    <div className="lp-root" data-theme={theme}>
      <a href="#lp-main" className="skip-link visually-hidden">
        Skip to content
      </a>

      {/* Floating Compact Header */}
      <div className="lp-nav-shell">
        <div className="lp-wrap">
          <header className="lp-nav">
            <a href="#lp-top" className="lp-brand">
              <span className="erp-brand-mark" aria-hidden="true">
                E
              </span>
              <span className="lp-brand-text">
                <strong>EDU.ERP</strong>
                <span>MPICS Portal</span>
              </span>
            </a>

            <nav className="lp-nav-links" aria-label="Landing sections">
              <a href="#modules" className="lp-nav-link">
                Modules
              </a>
              <a href="#workflow" className="lp-nav-link">
                Workflow
              </a>
              <a href="#faq" className="lp-nav-link">
                FAQ
              </a>
            </nav>

            <div className="lp-nav-actions">
              <button
                type="button"
                className="lp-icon-btn"
                onClick={toggleTheme}
                aria-pressed={theme === 'dark'}
                aria-label={nextThemeLabel}
                title={nextThemeLabel}
              >
                <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={17} />
              </button>
              <Link to={portalHref} className="lp-btn-primary lp-nav-cta">
                <span>{isAuthenticated ? 'Workspace' : 'Sign in'}</span>
                <Icon name="arrowRight" size={15} />
              </Link>
              <button
                type="button"
                className="lp-icon-btn lp-menu-btn"
                onClick={() => setMobileMenuOpen(true)}
                aria-label="Open navigation menu"
                aria-expanded={mobileMenuOpen}
              >
                <Icon name="menu" size={18} />
              </button>
            </div>
          </header>
        </div>
      </div>

      {/* Mobile Full-Height Menu Drawer */}
      {mobileMenuOpen && (
        <div className="lp-mobile-drawer" role="dialog" aria-modal="true" aria-label="Navigation menu">
          <div>
            <div className="lp-mobile-drawer__head">
              <span className="lp-brand">
                <span className="erp-brand-mark" aria-hidden="true">
                  E
                </span>
                <span className="lp-brand-text">
                  <strong>EDU.ERP</strong>
                  <span>MPICS Portal</span>
                </span>
              </span>
              <button
                type="button"
                className="lp-icon-btn"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close navigation menu"
              >
                <Icon name="close" size={18} />
              </button>
            </div>

            <nav className="lp-mobile-drawer__links">
              <a
                href="#modules"
                className="lp-mobile-drawer__link"
                style={{ animationDelay: '0ms' }}
                onClick={() => setMobileMenuOpen(false)}
              >
                Modules
              </a>
              <a
                href="#workflow"
                className="lp-mobile-drawer__link"
                style={{ animationDelay: '60ms' }}
                onClick={() => setMobileMenuOpen(false)}
              >
                Workflow
              </a>
              <a
                href="#faq"
                className="lp-mobile-drawer__link"
                style={{ animationDelay: '120ms' }}
                onClick={() => setMobileMenuOpen(false)}
              >
                FAQ
              </a>
            </nav>
          </div>

          <Link
            to={portalHref}
            className="lp-btn-primary lp-btn-lg"
            onClick={() => setMobileMenuOpen(false)}
          >
            <span>{portalCtaLabel}</span>
            <Icon name="arrowRight" size={16} />
          </Link>
        </div>
      )}

      <main id="lp-main">
        {/* Hero Section */}
        <section id="lp-top" className="lp-hero">
          <div className="lp-wrap">
            <div className="lp-hero-grid">
              <div className="lp-hero-copy">
                <div className="lp-eyebrow">
                  <span className="lp-eyebrow-dot" aria-hidden="true" />
                  <span>Academic Year 2026–27 · BCA (Hons)</span>
                </div>

                <h1 className="lp-h1">
                  One campus workspace
                  <br />
                  for attendance, marks,
                  <br />
                  and daily schedules.
                </h1>

                <p className="lp-lead">
                  Faculty open period QR sessions verified by GPS, submit internal scores, and organize semester materials. Students track their 75% attendance target and download marksheets in one place.
                </p>

                <div className="lp-hero-cta">
                  <Link to={portalHref} className="lp-btn-primary lp-btn-lg">
                    <span>{portalCtaLabel}</span>
                    <Icon name="arrowRight" size={17} />
                  </Link>
                  <a href="#modules" className="lp-btn-secondary lp-btn-lg">
                    <span>Explore modules</span>
                  </a>
                </div>

                <p className="lp-proof-note">
                  Role scoped workspaces for Student, Faculty, HOD, and Super Admin backed by PostgreSQL audit logs.
                </p>
              </div>

              {/* Interactive Live UI Preview Frame */}
              <div className="lp-preview-shell" aria-label="Portal workspace preview">
                <div className="lp-preview-head">
                  <div className="lp-preview-title">
                    <strong>
                      {previewRole === 'student'
                        ? 'Student Portal Snapshot'
                        : previewRole === 'faculty'
                          ? 'Faculty Period Console'
                          : 'HOD Department Monitor'}
                    </strong>
                    <span>
                      {previewRole === 'student'
                        ? 'BCA Sem 3 · Attendance, Results & Materials'
                        : previewRole === 'faculty'
                          ? 'Scheduled Periods · QR GPS & Internal Scores'
                          : 'MPICS Department · Allocations & Timetables'}
                    </span>
                  </div>
                  <SegmentedControl
                    label="Preview role"
                    value={previewRole}
                    options={ROLE_TABS}
                    onChange={setPreviewRole}
                  />
                </div>

                {previewRole === 'student' && (
                  <div className="lp-preview-grid">
                    <div className="lp-preview-panel">
                      <div className="lp-preview-panel__row">
                        <span className="lp-metric-big is-safe">80%</span>
                        <span className="lp-pill is-safe">Safe · Above 75%</span>
                      </div>
                      <div className="lp-bar-track" aria-hidden="true">
                        <span className="lp-bar-fill" style={{ width: '80%' }} />
                        <span className="lp-bar-tick" />
                      </div>
                      <span className="lp-proof-note">
                        Semester 3 course tracking with live 75% marker and mobile QR check in.
                      </span>
                    </div>
                    <div className="lp-preview-cols">
                      <div className="lp-mini-stat">
                        <span>Current SGPA</span>
                        <strong>8.55</strong>
                      </div>
                      <div className="lp-mini-stat">
                        <span>Materials Access</span>
                        <strong>Sem 1–3</strong>
                      </div>
                    </div>
                  </div>
                )}

                {previewRole === 'faculty' && (
                  <div className="lp-preview-grid">
                    <div className="lp-preview-panel">
                      <div className="lp-preview-panel__row">
                        <strong>U33A1OOP · Div III-A</strong>
                        <span className="lp-pill is-accent">GPS 150m · 15s QR</span>
                      </div>
                      <span className="lp-proof-note">
                        Period 09:00–10:00 · Room L1 · Rotating token with single device lock and no Wi-Fi IP check.
                      </span>
                    </div>
                    <div className="lp-preview-cols">
                      <div className="lp-mini-stat">
                        <span>Internal Formula</span>
                        <strong>Best of 2 + Att</strong>
                      </div>
                      <div className="lp-mini-stat">
                        <span>Study Drive</span>
                        <strong>By Unit Folder</strong>
                      </div>
                    </div>
                  </div>
                )}

                {previewRole === 'hod' && (
                  <div className="lp-preview-grid">
                    <div className="lp-preview-panel">
                      <div className="lp-preview-panel__row">
                        <strong>Weekly Timetable Grid</strong>
                        <span className="lp-pill is-safe">0 Clashes</span>
                      </div>
                      <span className="lp-proof-note">
                        Monitors faculty weekly hours, room bookings, parallel lab batches, and under 75% defaulters.
                      </span>
                    </div>
                    <div className="lp-preview-cols">
                      <div className="lp-mini-stat">
                        <span>Weekly Hour Cap</span>
                        <strong>18 hrs</strong>
                      </div>
                      <div className="lp-mini-stat">
                        <span>Audit Trail</span>
                        <strong>Every Action</strong>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* Mandatory Word-by-Word Tagline Reveal Section */}
        <section ref={revealRef} className="lp-reveal-section" aria-label="Core portal promise">
          <div className="lp-wrap">
            <p className="lp-reveal-copy">
              {TAGLINE_WORDS.map((word, idx) => (
                <span key={idx} className={`lp-reveal-word ${idx < litWords ? 'is-lit' : ''}`}>
                  {word}
                  {idx < TAGLINE_WORDS.length - 1 ? ' ' : ''}
                </span>
              ))}
            </p>
          </div>
        </section>

        {/* Modules & Capabilities */}
        <section id="modules" ref={featRef} className="lp-section">
          <div className="lp-wrap">
            <div className="lp-section-head">
              <h2 className="lp-h2">Built around real academic workflows</h2>
              <p className="lp-sub">
                Every screen answers the question that brings a student or faculty member back each day.
              </p>
            </div>

            <div className={`lp-cards-4 lp-fade-up ${featVisible ? 'is-visible' : ''}`}>
              {FEATURES.map((f) => (
                <article key={f.title} className="lp-feature-card">
                  <div className="lp-icon-chip">
                    <Icon name={f.icon} size={20} />
                  </div>
                  <h3>{f.title}</h3>
                  <p>{f.body}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* 3-Step Workflow */}
        <section id="workflow" ref={stepsRef} className="lp-section">
          <div className="lp-wrap">
            <div className="lp-section-head">
              <h2 className="lp-h2">From timetable to final marksheet</h2>
              <p className="lp-sub">
                Department structure, classroom attendance, internal marks, and student progress stay connected in one database.
              </p>
            </div>

            <div className={`lp-steps lp-fade-up ${stepsVisible ? 'is-visible' : ''}`}>
              {STEPS.map((st) => (
                <article key={st.num} className="lp-step-card">
                  <span className="lp-step-num">{st.num}</span>
                  <h3>{st.title}</h3>
                  <p>{st.body}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* FAQ */}
        <section id="faq" className="lp-section">
          <div className="lp-wrap">
            <div className="lp-section-head">
              <h2 className="lp-h2">Common questions</h2>
              <p className="lp-sub">
                How attendance verification, grading rules, and semester revisions work inside EDU.ERP.
              </p>
            </div>

            <div className="lp-faq-list">
              {FAQS.map((item, idx) => {
                const isOpen = openFaq === idx;
                return (
                  <div key={item.q} className="lp-faq-item">
                    <button
                      type="button"
                      className="lp-faq-trigger"
                      aria-expanded={isOpen}
                      onClick={() => setOpenFaq(isOpen ? -1 : idx)}
                    >
                      <span>{item.q}</span>
                      <Icon name="chevDown" size={16} />
                    </button>
                    {isOpen && <p className="lp-faq-answer">{item.a}</p>}
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Final CTA */}
        <section className="lp-section">
          <div className="lp-wrap">
            <div className="lp-cta-box">
              <div className="lp-section-head" style={{ marginBottom: 0 }}>
                <h2 className="lp-h2">Ready to open your portal</h2>
                <p className="lp-sub">
                  Sign in with your institutional account to access your assigned workspace.
                </p>
              </div>
              <Link to={portalHref} className="lp-btn-primary lp-btn-lg">
                <span>{portalCtaLabel}</span>
                <Icon name="arrowRight" size={17} />
              </Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="lp-footer">
        <div className="lp-wrap">
          <div className="lp-footer-inner">
            <span>EDU.ERP · MPICS College Academic Portal</span>
            <div className="lp-footer-links">
              <a href="#modules">Modules</a>
              <a href="#workflow">Workflow</a>
              <a href="#faq">FAQ</a>
              <Link to="/login">Sign in</Link>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}

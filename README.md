# EDU.ERP

Main College ERP application with a modular Hub + Sidebar architecture.

## Project Structure

```text
EDU.ERP/
├── index.html                        # Entry HTML
├── package.json                      # Dependencies & scripts
├── vite.config.js                    # Vite + Tailwind CSS v4 config
├── eslint.config.js                  # ESLint configuration
└── src/
    ├── main.jsx                      # React entry point
    ├── App.jsx                       # Persistent sidebar, mobile drawer, hash routing
    ├── App.css                       # Shell & sidebar styles
    ├── index.css                     # 60/30/10 flat color tokens & utilities
    ├── modules/
    │   └── registry.js               # Central registry for ERP models
    ├── pages/
    │   ├── HomeHub.jsx               # Main workspace hub
    │   └── HomeHub.css
    ├── shared/
    │   ├── CustomSelect.jsx          # Accessible listbox dropdown
    │   ├── SegmentedControl.jsx      # Accessible segmented tablist
    │   ├── ErrorBoundary.jsx         # Per-module error isolation
    │   ├── ModulePlaceholder.jsx     # Placeholder view for future models
    │   ├── icons.jsx                 # Stroke SVG icon set
    │   └── theme.js                  # Light/dark scheme manager
    └── models/                       # Active ERP models
        ├── Attendance/               # AttendanceDashboard + attendance.css
        └── ExamResult/               # ResultModule + result.css
```

## Adding a New Model

1. Create the model folder under `src/models/<ModelName>/`.
2. Add its entry to `MODELS` in `src/modules/registry.js` with `status: 'ready'` and `component: lazy(() => import('../models/...'))`.
3. The sidebar and `HomeHub.jsx` automatically display and route to it.

## Local Setup

```bash
npm install
npm run dev
```

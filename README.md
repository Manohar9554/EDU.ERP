# EDU.ERP

College ERP application organized into separate `frontend/` (and upcoming `backend/`) workspaces.

## Repository Structure

```text
EDU.ERP/
├── frontend/                         # React + Vite + Tailwind CSS v4 frontend
│   ├── index.html                    # Entry HTML
│   ├── package.json                  # Frontend dependencies & scripts
│   ├── vite.config.js                # Vite + Tailwind config
│   ├── eslint.config.js              # ESLint configuration
│   └── src/
│       ├── main.jsx                  # React entry point
│       ├── App.jsx                   # Persistent sidebar, mobile drawer, hash routing
│       ├── App.css                   # Shell & sidebar styles
│       ├── index.css                 # 60/30/10 flat color tokens & utilities
│       ├── modules/
│       │   └── registry.js           # Central registry for ERP models
│       ├── pages/
│       │   ├── HomeHub.jsx           # Main workspace hub
│       │   └── HomeHub.css
│       ├── shared/
│       │   ├── CustomSelect.jsx      # Accessible listbox dropdown
│       │   ├── SegmentedControl.jsx  # Accessible segmented tablist
│       │   ├── ErrorBoundary.jsx     # Per-module error isolation
│       │   ├── ModulePlaceholder.jsx # Placeholder view for future models
│       │   ├── icons.jsx             # Stroke SVG icon set
│       │   └── theme.js              # Light/dark scheme manager
│       └── models/                   # Individual ERP modules
│           ├── Attendance/           # AttendanceDashboard + attendance.css
│           └── ExamResult/           # ResultModule + result.css
├── backend/                          # Backend workspace (upcoming)
├── .gitignore
└── README.md
```

## Adding a New Frontend Model

1. Create the model folder under `frontend/src/models/<ModelName>/`.
2. Register it in `frontend/src/modules/registry.js` with `status: 'ready'` and `component: lazy(() => import('../models/...'))`.
3. The sidebar and `HomeHub.jsx` automatically display and route to it.

## Local Setup (Frontend)

```bash
cd frontend
npm install
npm run dev
```

## Scripts (inside `frontend/`)

- `npm run dev` — Start the Vite development server
- `npm run build` — Build for production (`dist/`)
- `npm run lint` — Run ESLint
- `npm run preview` — Preview the production build

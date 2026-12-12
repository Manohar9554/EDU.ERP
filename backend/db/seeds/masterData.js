/**
 * Verified Course Master Directory (CRS-001 to CRS-015) and
 * Faculty Master Directory (FAC-001 to FAC-023) for BCA (Department of Computer Studies).
 */

const COURSE_MASTER = [
  // Semester 1 (6 Core + 2 Elective-1 options)
  { refId: 'CRS-001', semester: 1, code: 'U31A1LDP', name: 'Logic Development with Programming-I', category: 'Core', isElective: false, credits: 4 },
  { refId: 'CRS-002', semester: 1, code: 'U31A2BWP', name: 'Basic Web Programming', category: 'Core', isElective: false, credits: 4 },
  { refId: 'CRS-003', semester: 1, code: 'U31C4DA', name: 'Data Analytics-I', category: 'Core', isElective: false, credits: 4 },
  { refId: 'CRS-004', semester: 1, code: 'U31D5CS', name: 'Communication Skills', category: 'Core', isElective: false, credits: 2 },
  { refId: 'CRS-005', semester: 1, code: 'U31G6IPL', name: 'Indian Philosophy for Leadership', category: 'Core', isElective: false, credits: 2 },
  { refId: 'CRS-006', semester: 1, code: 'U31F7OS', name: 'Operating System', category: 'Core', isElective: false, credits: 4 },
  { refId: 'CRS-007', semester: 1, code: 'U31B3COA', name: 'Computer Organization and Architecture', category: 'Elective 1', isElective: true, credits: 4 },
  { refId: 'CRS-008', semester: 1, code: 'U31B3DL', name: 'Digital Logic', category: 'Elective 1', isElective: true, credits: 4 },

  // Semester 3 (6 Core + 1 Elective)
  { refId: 'CRS-009', semester: 3, code: 'U33A1OOP', name: 'Object Oriented Concepts and Programming', category: 'Core', isElective: false, credits: 4 },
  { refId: 'CRS-010', semester: 3, code: 'U33A2DFS', name: 'Data and File Structure', category: 'Core', isElective: false, credits: 4 },
  { refId: 'CRS-011', semester: 3, code: 'U33A3DBM', name: 'Database Management System', category: 'Core', isElective: false, credits: 4 },
  { refId: 'CRS-012', semester: 3, code: 'U33C4DMS', name: 'Discrete Mathematics and Statistical Computation', category: 'Core', isElective: false, credits: 4 },
  { refId: 'CRS-013', semester: 3, code: 'U33D5EES', name: 'Employability Enhancement Skills', category: 'Core', isElective: false, credits: 2 },
  { refId: 'CRS-014', semester: 3, code: 'U33E6SM', name: 'System Maintenance', category: 'Core', isElective: false, credits: 2 },
  { refId: 'CRS-015', semester: 3, code: 'U33F7LBG', name: 'Management Lessons from Bhagavad Gita', category: 'Elective', isElective: true, credits: 2 },
];

const FACULTY_MASTER = [
  { refId: 'FAC-001', shortCode: 'AP', name: 'Aska Patel', designation: 'Assistant Professor', phone: '9824105731', email: 'aska.patel@college.edu.in', maxWeeklyHours: 18, password: 'AP@2026#01', role: 'FACULTY' },
  { refId: 'FAC-002', shortCode: 'DJ', name: 'Diwkar Jha', designation: 'Assistant Professor', phone: '9879214682', email: 'diwkar.jha@college.edu.in', maxWeeklyHours: 18, password: 'DJ@2026#02', role: 'FACULTY' },
  { refId: 'FAC-003', shortCode: 'FAS', name: 'Falguni A. Suthar', designation: 'Assistant Professor', phone: '9725389014', email: 'falguni.suthar@college.edu.in', maxWeeklyHours: 18, password: 'FAS@2026#03', role: 'FACULTY' },
  { refId: 'FAC-004', shortCode: 'HBP', name: 'Hiral B. Patel', designation: 'Assistant Professor', phone: '9825471209', email: 'hiral.patel@college.edu.in', maxWeeklyHours: 18, password: 'HBP@2026#04', role: 'FACULTY' },
  { refId: 'FAC-005', shortCode: 'KHP', name: 'Kuldeep H. Padhya', designation: 'Assistant Professor', phone: '9909562348', email: 'kuldeep.padhya@college.edu.in', maxWeeklyHours: 18, password: 'KHP@2026#05', role: 'FACULTY' },
  { refId: 'FAC-006', shortCode: 'NBP', name: 'Nilesh B. Patel', designation: 'Assistant Professor', phone: '9898613490', email: 'nilesh.patel@college.edu.in', legacyEmail: 'nbp@mpics.edu.in', maxWeeklyHours: 18, password: 'NBP@2026#06', role: 'FACULTY' },
  { refId: 'FAC-007', shortCode: 'NDS', name: 'Nitusha D. Soni', designation: 'Assistant Professor', phone: '9712748502', email: 'nitusha.soni@college.edu.in', maxWeeklyHours: 18, password: 'NDS@2026#07', role: 'FACULTY' },
  { refId: 'FAC-008', shortCode: 'PA', name: 'Pritesh Andhariya', designation: 'Assistant Professor', phone: '9824839175', email: 'pritesh.andhariya@college.edu.in', maxWeeklyHours: 18, password: 'PA@2026#08', role: 'FACULTY' },
  { refId: 'FAC-009', shortCode: 'PB', name: 'Piyush Bothiya', designation: 'Assistant Professor', phone: '9924904628', email: 'piyush.bothiya@college.edu.in', maxWeeklyHours: 18, password: 'PB@2026#09', role: 'FACULTY' },
  { refId: 'FAC-010', shortCode: 'PGP', name: 'Parth G. Prajapati', designation: 'Assistant Professor', phone: '9879051836', email: 'parth.prajapati@college.edu.in', maxWeeklyHours: 18, password: 'PGP@2026#10', role: 'FACULTY' },
  { refId: 'FAC-011', shortCode: 'PPM', name: 'Prachi P. Maniyar', designation: 'Assistant Professor', phone: '9727162947', email: 'prachi.maniyar@college.edu.in', maxWeeklyHours: 18, password: 'PPM@2026#11', role: 'FACULTY' },
  { refId: 'FAC-012', shortCode: 'RJP', name: 'Roshani J. Patel', designation: 'Assistant Professor', phone: '9825293051', email: 'roshani.j.patel@college.edu.in', maxWeeklyHours: 18, password: 'RJP@2026#12', role: 'FACULTY' },
  { refId: 'FAC-013', shortCode: 'RKP', name: 'Rina K. Patel', designation: 'Assistant Professor', phone: '9904384169', email: 'rina.patel@college.edu.in', maxWeeklyHours: 18, password: 'RKP@2026#13', role: 'FACULTY' },
  { refId: 'FAC-014', shortCode: 'RNP', name: 'Rutvik N. Patel', designation: 'Assistant Professor', phone: '9898475280', email: 'rutvik.patel@college.edu.in', maxWeeklyHours: 18, password: 'RNP@2026#14', role: 'FACULTY' },
  { refId: 'FAC-015', shortCode: 'RP', name: 'Roshani Patel', designation: 'Assistant Professor', phone: '9714567392', email: 'roshani.patel@college.edu.in', maxWeeklyHours: 18, password: 'RP@2026#15', role: 'FACULTY' },
  { refId: 'FAC-016', shortCode: 'RPP', name: 'Renuka P. Patel', designation: 'Assistant Professor', phone: '9824658403', email: 'renuka.patel@college.edu.in', maxWeeklyHours: 18, password: 'RPP@2026#16', role: 'FACULTY' },
  { refId: 'FAC-017', shortCode: 'SKP', name: 'Savan K. Patel', designation: 'Professor & HOD', phone: '9925749514', email: 'savan.patel@college.edu.in', legacyEmail: 'skp@mpics.edu.in', maxWeeklyHours: 18, password: 'SKP@2026#17', role: 'HOD' },
  { refId: 'FAC-018', shortCode: 'SU', name: 'Shloka Upadhyaya', designation: 'Assistant Professor', phone: '9879830625', email: 'shloka.upadhyaya@college.edu.in', maxWeeklyHours: 18, password: 'SU@2026#18', role: 'FACULTY' },
  { refId: 'FAC-019', shortCode: 'SVP', name: 'Swati V. Patel', designation: 'Assistant Professor', phone: '9725921736', email: 'swati.patel@college.edu.in', maxWeeklyHours: 18, password: 'SVP@2026#19', role: 'FACULTY' },
  { refId: 'FAC-020', shortCode: 'UAB', name: 'Ushma A. Bhatt', designation: 'Assistant Professor', phone: '9825012847', email: 'ushma.bhatt@college.edu.in', maxWeeklyHours: 18, password: 'UAB@2026#20', role: 'FACULTY' },
  { refId: 'FAC-021', shortCode: 'VDP', name: 'Veena D. Patel', designation: 'Assistant Professor', phone: '9909103958', email: 'veena.patel@college.edu.in', maxWeeklyHours: 18, password: 'VDP@2026#21', role: 'FACULTY' },
  { refId: 'FAC-022', shortCode: 'VJU', name: 'Vijay J. Umraniya', designation: 'Assistant Professor', phone: '9898294069', email: 'vijay.umraniya@college.edu.in', maxWeeklyHours: 18, password: 'VJU@2026#22', role: 'FACULTY' },
  { refId: 'FAC-023', shortCode: 'YA', name: 'Yagna Acharya', designation: 'Assistant Professor', phone: '9712385170', email: 'yagna.acharya@college.edu.in', maxWeeklyHours: 18, password: 'YA@2026#23', role: 'FACULTY' },
];

module.exports = {
  COURSE_MASTER,
  FACULTY_MASTER,
};

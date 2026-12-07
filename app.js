/* =========================================================
   SAMS CORE APPLICATION LOGIC & UI VIEWS
   - Admin Authentication
   - Dashboard & Subject Attendance Chart
   - Separate Per-Subject Attendance Marking
   - Manage Students (up to SAMS_CONFIG.MAX_STUDENT_SUBJECTS)
   - Classes & Semesters Management
   - Subjects & Teachers Management
   - Attendance Reports & CSV Export
   - Database Manager (Inline Edit/Delete, Copy/Transfer, JSON Backup)
   ========================================================= */

const STORAGE_KEY = SAMS_CONFIG.STORAGE_KEY;

      const ADMIN_ACCOUNT = SAMS_CONFIG.ADMIN_ACCOUNT;

      function daysAgo(n) {
        const d = new Date();
        d.setDate(d.getDate() - n);
        return d.toISOString().split('T')[0];
      }

      function createInitialData() {
        return {
          classes: [],
          students: [],
          subjects: [],
          attendance: [],
        };
      }

      function loadDB() {
        try {
          const raw = localStorage.getItem(STORAGE_KEY);
          if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed && Array.isArray(parsed.students) && Array.isArray(parsed.classes)) {
              return parsed;
            }
          }
        } catch (_) {}
        return createInitialData();
      }

      function saveDB() {
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
        } catch (_) {}
      }

      let db = loadDB();
      let isAdminLoggedIn = false;
      let activeTab = 'dashboard';
      let mobileMenuOpen = false;
      let activeChart = null;

      const uiState = {
        loginEmail: ADMIN_ACCOUNT.email,
        loginPassword: ADMIN_ACCOUNT.password,
        loginError: '',
        studentClassFilter: '',
        studentSearch: '',
        editingStudentId: null,
        editingClassId: null,
        editingSubjectId: null,
        markSubjectId: '',
        markDate: daysAgo(0),
        markDraft: {},
        reportFilters: { classId: '', subjectId: '', studentId: '', startDate: '', endDate: '' },
        reportMode: 'summary',
        dbSubTab: 'students',
        showAdminPass: false,
        copyTargetMode: 'existing',
      };

      const NAV_ITEMS = [
        { id: 'dashboard', label: 'Dashboard' },
        { id: 'mark', label: 'Mark / Edit Attendance' },
        { id: 'students', label: 'Manage Students' },
        { id: 'classes', label: 'Classes & Semesters' },
        { id: 'subjects', label: 'Subjects & Courses' },
        { id: 'reports', label: 'Attendance Reports' },
        { id: 'database', label: 'Database Manager' },
      ];

      function calcPct(present, total) {
        if (!total) return 0;
        return Number(((present / total) * 100).toFixed(1));
      }

      function escapeHtml(str) {
        return String(str ?? '')
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;')
          .replace(/'/g, '&#39;');
      }

      function showToast(msg, type = 'success') {
        const container = document.getElementById('toast-container');
        if (!container) return;
        const colors = {
          success: 'bg-emerald-600 text-white',
          error: 'bg-red-600 text-white',
          info: 'bg-blue-600 text-white',
        };
        const el = document.createElement('div');
        el.className = `px-4 py-2.5 rounded-lg shadow-lg text-sm font-medium transition ${colors[type] || colors.info}`;
        el.textContent = msg;
        container.appendChild(el);
        setTimeout(() => el.remove(), 3200);
      }

      let pendingConfirmAction = null;
      function openConfirm(title, message, onConfirm) {
        const modal = document.getElementById('confirm-modal');
        document.getElementById('confirm-title').textContent = title;
        document.getElementById('confirm-message').textContent = message;
        pendingConfirmAction = onConfirm;
        modal.classList.remove('hidden');
        modal.classList.add('flex');
      }

      function closeConfirm() {
        const modal = document.getElementById('confirm-modal');
        modal.classList.add('hidden');
        modal.classList.remove('flex');
        pendingConfirmAction = null;
      }

      document.getElementById('confirm-cancel').addEventListener('click', closeConfirm);
      document.getElementById('confirm-ok').addEventListener('click', () => {
        if (typeof pendingConfirmAction === 'function') pendingConfirmAction();
        closeConfirm();
      });

      function getClassById(id) {
        return db.classes.find((c) => c.id === id) || null;
      }

      function getStudentById(id) {
        return db.students.find((s) => s.id === id) || null;
      }

      function getSubjectById(id) {
        return db.subjects.find((s) => s.id === id) || null;
      }

      const MAX_STUDENT_SUBJECTS = SAMS_CONFIG.MAX_STUDENT_SUBJECTS;

      function getStudentSubjectIds(stu) {
        if (Array.isArray(stu.subjectIds) && stu.subjectIds.length > 0) {
          return stu.subjectIds.filter((sid) => db.subjects.some((sb) => sb.id === sid)).slice(0, MAX_STUDENT_SUBJECTS);
        }
        return db.subjects.filter((sb) => sb.classId === stu.classId).map((sb) => sb.id).slice(0, MAX_STUDENT_SUBJECTS);
      }

      function getStudentSubjectCodes(stu) {
        const ids = getStudentSubjectIds(stu);
        return ids.map((id) => getSubjectById(id)?.code).filter(Boolean).join(', ');
      }

      function isStudentInSubject(stu, subj) {
        if (!subj) return false;
        if (Array.isArray(stu.subjectIds) && stu.subjectIds.length > 0) {
          return stu.subjectIds.includes(subj.id);
        }
        return stu.classId === subj.classId;
      }

      function getStudentsForClass(cls) {
        if (!cls) return [];
        const classSubjectIds = db.subjects
          .filter((sb) => sb.classId === cls.id || (sb.code && cls.code && sb.code.toUpperCase() === cls.code.toUpperCase()))
          .map((sb) => sb.id);
        return db.students.filter((st) => {
          if (st.classId === cls.id) return true;
          if (Array.isArray(st.subjectIds) && st.subjectIds.some((sid) => classSubjectIds.includes(sid))) {
            return true;
          }
          return false;
        });
      }

      function initMarkDraft() {
        if (!uiState.markSubjectId || !db.subjects.some((s) => s.id === uiState.markSubjectId)) {
          uiState.markSubjectId = db.subjects[0] ? db.subjects[0].id : '';
        }
        const subj = getSubjectById(uiState.markSubjectId);
        uiState.markDraft = {};
        if (!subj) return;
        const students = db.students
          .filter((s) => isStudentInSubject(s, subj))
          .sort((a, b) => (a.rollNumber || '').localeCompare(b.rollNumber || ''));
        students.forEach((stu) => {
          const existing = db.attendance.find(
            (a) => a.studentId === stu.id && a.subjectId === subj.id && a.date === uiState.markDate
          );
          uiState.markDraft[stu.id] = {
            status: existing ? existing.status : '',
            remarks: existing ? existing.remarks : '',
            isRecorded: Boolean(existing),
          };
        });
      }

      function badgeClass(status) {
        if (status === 'Present' || status === 'Good') {
          return 'bg-emerald-100 text-emerald-700';
        }
        return 'bg-red-100 text-red-700';
      }

      function renderStatCard(label, value, sub, borderColor) {
        return `
          <div class="bg-white rounded-xl border border-slate-200 p-4 shadow-sm" style="border-top: 3px solid ${borderColor}">
            <div class="text-[11px] font-semibold uppercase tracking-wider text-slate-500">${escapeHtml(label)}</div>
            <div class="text-2xl font-bold text-slate-900 mt-1">${escapeHtml(value)}</div>
            ${sub ? `<div class="text-xs text-slate-500 mt-1">${escapeHtml(sub)}</div>` : ''}
          </div>
        `;
      }

      function renderLogin() {
        return `
          <div class="min-h-screen flex items-center justify-center bg-gradient-to-br from-slate-900 via-blue-950 to-indigo-900 p-4">
            <div class="w-full max-w-md bg-white rounded-2xl shadow-2xl p-8 border border-slate-100">
              <div class="text-center mb-6">
                <h1 class="text-2xl font-bold text-slate-900">Student Attendance Management System</h1>
              </div>

              ${uiState.loginError ? `<div class="mb-4 p-3 rounded-lg bg-red-50 border border-red-200 text-red-700 text-sm">${escapeHtml(uiState.loginError)}</div>` : ''}

              <form id="login-form" class="space-y-4">
                <div>
                  <label class="block text-xs font-semibold text-slate-700 mb-1.5">Administrator Email</label>
                  <input id="login-email" type="email" required value="${escapeHtml(uiState.loginEmail)}"
                    class="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                    placeholder="admin@bcrec.ac.in" />
                </div>
                <div>
                  <label class="block text-xs font-semibold text-slate-700 mb-1.5">Password</label>
                  <input id="login-password" type="password" required value="${escapeHtml(uiState.loginPassword)}"
                    class="w-full px-3.5 py-2.5 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                    placeholder="Enter administrator password" />
                </div>
                <button type="submit" class="w-full py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm transition shadow-sm">
                  Sign In as Administrator
                </button>
              </form>

            </div>
          </div>
        `;
      }

      function renderAdminDashboard() {
        const totalRecs = db.attendance.length;
        const present = db.attendance.filter((a) => a.status === 'Present').length;
        const overallPct = calcPct(present, totalRecs);
        const todayStr = daysAgo(0);
        const markedToday = db.attendance.filter((a) => a.date === todayStr).length;

        const stuStats = db.students.map((stu) => {
          const recs = db.attendance.filter((a) => a.studentId === stu.id);
          const p = recs.filter((r) => r.status === 'Present').length;
          const ab = recs.filter((r) => r.status === 'Absent').length;
          return {
            ...stu,
            total: recs.length,
            attended: p,
            absent: ab,
            pct: calcPct(p, recs.length),
          };
        });
        const lowStudents = stuStats.filter((s) => s.total > 0 && s.pct < SAMS_CONFIG.MIN_ATTENDANCE_THRESHOLD).sort((a, b) => a.pct - b.pct);

        return `
          <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4 mb-6">
            ${renderStatCard('Total Students', db.students.length, 'Enrolled', '#2563eb')}
            ${renderStatCard('Classes', db.classes.length, 'Semesters', '#0891b2')}
            ${renderStatCard('Subjects', db.subjects.length, 'Courses', '#4f46e5')}
            ${renderStatCard('Marked Today', markedToday, todayStr, '#d97706')}
            ${renderStatCard('Overall %', overallPct + '%', totalRecs + ' records', overallPct >= SAMS_CONFIG.MIN_ATTENDANCE_THRESHOLD ? '#16a34a' : '#dc2626')}
            ${renderStatCard('Low (<75%)', lowStudents.length, 'Alerts', '#dc2626')}
          </div>

          <div class="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">
            <div class="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
              <h2 class="text-sm font-semibold text-slate-900 mb-3">Subject-Wise Attendance Percentage</h2>
              ${db.subjects.length === 0
                ? `<div class="h-64 flex flex-col items-center justify-center text-center text-sm text-slate-500 gap-2">
                     <p>No subjects in the database yet.</p>
                     <button type="button" data-nav="classes" class="nav-jump px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700">Step 1: Add a Class & Semester</button>
                   </div>`
                : `<div class="relative h-64"><canvas id="subject-chart"></canvas></div>`}
            </div>

            <div class="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
              <div class="flex items-center justify-between mb-3">
                <h2 class="text-sm font-semibold text-slate-900">Low Attendance Alerts (Below 75%)</h2>
                <button type="button" data-nav="reports" class="nav-jump text-xs font-semibold text-blue-600 hover:underline">Full Report →</button>
              </div>
              ${db.attendance.length === 0 ? `<div class="text-sm text-slate-500 py-8 text-center">No attendance records yet. Add classes, subjects, and students to start recording attendance.</div>` : lowStudents.length === 0 ? `<div class="text-sm text-slate-500 py-8 text-center">All students currently meet the 75% attendance threshold.</div>` : `
                <div class="overflow-x-auto">
                  <table class="w-full text-sm text-left">
                    <thead class="bg-slate-50 text-xs uppercase text-slate-500">
                      <tr>
                        <th class="px-3 py-2">Roll No</th>
                        <th class="px-3 py-2">Student</th>
                        <th class="px-3 py-2">Attended</th>
                        <th class="px-3 py-2">Percentage</th>
                      </tr>
                    </thead>
                    <tbody class="divide-y divide-slate-100">
                      ${lowStudents.map((s) => `
                        <tr>
                          <td class="px-3 py-2.5 font-mono text-xs">${escapeHtml(s.rollNumber)}</td>
                          <td class="px-3 py-2.5 font-medium">${escapeHtml(s.name)}</td>
                          <td class="px-3 py-2.5">${s.attended} / ${s.total}</td>
                          <td class="px-3 py-2.5"><span class="px-2 py-0.5 rounded-full text-xs font-semibold bg-red-100 text-red-700">${s.pct}%</span></td>
                        </tr>
                      `).join('')}
                    </tbody>
                  </table>
                </div>
              `}
            </div>
          </div>

          <div class="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
            <h2 class="text-sm font-semibold text-slate-900 mb-3">Quick Admin Actions</h2>
            <div class="flex flex-wrap gap-2.5">
              <button type="button" data-nav="mark" class="nav-jump px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 transition">Mark Daily Attendance</button>
              <button type="button" data-nav="students" class="nav-jump px-4 py-2 rounded-lg bg-slate-100 text-slate-800 text-xs font-semibold hover:bg-slate-200 transition">Manage Students</button>
              <button type="button" data-nav="classes" class="nav-jump px-4 py-2 rounded-lg bg-slate-100 text-slate-800 text-xs font-semibold hover:bg-slate-200 transition">Manage Classes</button>
              <button type="button" data-nav="subjects" class="nav-jump px-4 py-2 rounded-lg bg-slate-100 text-slate-800 text-xs font-semibold hover:bg-slate-200 transition">Manage Subjects</button>
              <button type="button" data-nav="reports" class="nav-jump px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 transition">View & Export Reports</button>
              <button type="button" data-nav="database" class="nav-jump px-4 py-2 rounded-lg bg-indigo-600 text-white text-xs font-semibold hover:bg-indigo-700 transition">Edit Database</button>
              <button type="button" class="export-full-pdf-btn px-4 py-2 rounded-lg bg-rose-600 text-white text-xs font-semibold hover:bg-rose-700 transition">Download Complete PDF</button>
            </div>
          </div>

          <div class="mt-6 bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
            <div class="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 class="text-sm font-semibold text-slate-900">Admin Account Credentials</h2>
                <p class="text-xs text-slate-500 mt-0.5">Visible only inside the signed-in Administrator Dashboard.</p>
              </div>
              <button type="button" id="toggle-admin-pass" class="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition">
                ${uiState.showAdminPass ? 'Hide Password' : 'Show Password'}
              </button>
            </div>
            <div class="mt-3 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div class="p-3 rounded-lg bg-slate-50 border border-slate-200">
                <div class="text-slate-500 font-medium">Admin Email</div>
                <div class="font-mono font-semibold text-slate-800 mt-0.5">${escapeHtml(ADMIN_ACCOUNT.email)}</div>
              </div>
              <div class="p-3 rounded-lg bg-slate-50 border border-slate-200">
                <div class="text-slate-500 font-medium">Password</div>
                <div class="font-mono font-semibold text-slate-800 mt-0.5">${uiState.showAdminPass ? escapeHtml(ADMIN_ACCOUNT.password) : '••••••••••••'}</div>
              </div>
              <div class="p-3 rounded-lg bg-slate-50 border border-slate-200">
                <div class="text-slate-500 font-medium">Admin ID</div>
                <div class="font-mono font-semibold text-slate-800 mt-0.5">${escapeHtml(ADMIN_ACCOUNT.employeeId)}</div>
              </div>
            </div>
          </div>
        `;
      }

      function renderManageStudents() {
        const editing = uiState.editingStudentId ? getStudentById(uiState.editingStudentId) : null;
        const filtered = db.students.filter((s) => {
          if (uiState.studentClassFilter && s.classId !== uiState.studentClassFilter) return false;
          if (uiState.studentSearch) {
            const q = uiState.studentSearch.toLowerCase();
            return (
              s.name.toLowerCase().includes(q) ||
              (s.rollNumber || '').toLowerCase().includes(q) ||
              (s.email || '').toLowerCase().includes(q)
            );
          }
          return true;
        });

        return `
          <div class="bg-white rounded-xl border ${editing ? 'border-blue-500 ring-2 ring-blue-100' : 'border-slate-200'} p-5 shadow-sm mb-6">
            <div class="flex items-center justify-between mb-4">
              <h2 class="text-sm font-semibold text-slate-900">${editing ? 'Editing Student Record' : 'Add New Student'}</h2>
              ${editing ? `<button type="button" id="cancel-student-edit" class="px-3 py-1 rounded-lg bg-slate-100 text-xs font-semibold text-slate-700 hover:bg-slate-200">Cancel Edit</button>` : ''}
            </div>
            <form id="student-form" class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
              <div>
                <label class="block text-xs font-semibold text-slate-600 mb-1">University Roll Number</label>
                <input id="stf-roll" required value="${escapeHtml(editing ? editing.rollNumber : '')}" placeholder="e.g., 120710252099" class="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm" />
              </div>
              <div>
                <label class="block text-xs font-semibold text-slate-600 mb-1">Student Full Name</label>
                <input id="stf-name" required value="${escapeHtml(editing ? editing.name : '')}" placeholder="e.g., Arindam Mallik" class="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm" />
              </div>
              <div>
                <label class="block text-xs font-semibold text-slate-600 mb-1">Email Address</label>
                <input id="stf-email" type="email" value="${escapeHtml(editing ? editing.email : '')}" placeholder="student@bcrec.ac.in" class="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm" />
              </div>
              <div>
                <label class="block text-xs font-semibold text-slate-600 mb-1">Assigned Class / Semester</label>
                <select id="stf-class" required class="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm">
                  <option value="">${db.classes.length === 0 ? 'Add a class first in Classes & Semesters' : '-- Select Class --'}</option>
                  ${db.classes.map((c) => `<option value="${c.id}" ${editing && editing.classId === c.id ? 'selected' : ''}>${escapeHtml(c.name)} (${escapeHtml(c.code)})</option>`).join('')}
                </select>
                ${db.classes.length === 0 ? `<button type="button" data-nav="classes" class="nav-jump mt-1 text-[11px] font-semibold text-blue-600 hover:underline">+ Go to Classes & Semesters to add one</button>` : ''}
              </div>
              <div>
                <label class="block text-xs font-semibold text-slate-600 mb-1">Department</label>
                <input id="stf-dept" value="${escapeHtml(editing ? editing.department : 'Master of Computer Applications')}" class="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm" />
              </div>
              <div class="sm:col-span-2 lg:col-span-3 pt-2 border-t border-slate-100">
                <div class="flex items-center justify-between mb-2">
                  <label class="text-xs font-semibold text-slate-700">Assigned Subjects (Up to 10 per student)</label>
                  <span id="stu-subj-counter" class="text-xs font-semibold text-blue-600">${editing && Array.isArray(editing.subjectIds) ? editing.subjectIds.length : 0} / 10 selected</span>
                </div>
                ${db.subjects.length === 0
                  ? `<div class="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-lg p-3">No subjects added yet. <button type="button" data-nav="subjects" class="nav-jump font-semibold text-blue-600 hover:underline">Add subjects in Subjects & Courses</button> to assign up to 10 subjects to this student.</div>`
                  : `<div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-44 overflow-y-auto p-2.5 bg-slate-50 border border-slate-200 rounded-lg">
                      ${db.subjects.map((sub) => {
                        const checked = editing && Array.isArray(editing.subjectIds) && editing.subjectIds.includes(sub.id);
                        return `
                          <label class="flex items-center gap-2 text-xs bg-white px-2.5 py-2 rounded border border-slate-200 cursor-pointer hover:border-blue-400">
                            <input type="checkbox" value="${sub.id}" class="stf-subject-cb w-3.5 h-3.5 rounded text-blue-600" ${checked ? 'checked' : ''} />
                            <span class="truncate"><strong>${escapeHtml(sub.code)}</strong> - ${escapeHtml(sub.name)}</span>
                          </label>
                        `;
                      }).join('')}
                    </div>`}
              </div>
              <div class="sm:col-span-2 lg:col-span-3 flex justify-end">
                <button type="submit" class="px-6 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold transition">
                  ${editing ? 'Update Student' : 'Add Student'}
                </button>
              </div>
            </form>
          </div>

          <div class="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
            <div class="flex flex-wrap items-center justify-between gap-3 mb-4">
              <h2 class="text-sm font-semibold text-slate-900">Student Directory (${filtered.length})</h2>
              <div class="flex flex-wrap gap-2">
                <select id="student-filter-class" class="px-3 py-1.5 rounded-lg border border-slate-300 text-xs">
                  <option value="">All Classes</option>
                  ${db.classes.map((c) => `<option value="${c.id}" ${uiState.studentClassFilter === c.id ? 'selected' : ''}>${escapeHtml(c.name)} (${escapeHtml(c.code)})</option>`).join('')}
                </select>
                <input id="student-search-input" value="${escapeHtml(uiState.studentSearch)}" placeholder="Search name, roll, email..." class="px-3 py-1.5 rounded-lg border border-slate-300 text-xs w-48" />
              </div>
            </div>
            <div class="overflow-x-auto">
              <table class="w-full text-sm text-left">
                <thead class="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th class="px-3 py-2.5">Roll Number</th>
                    <th class="px-3 py-2.5">Name</th>
                    <th class="px-3 py-2.5">Email</th>
                    <th class="px-3 py-2.5">Semester</th>
                    <th class="px-3 py-2.5">Subject-Wise Attendance</th>
                    <th class="px-3 py-2.5">Actions</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-slate-100">
                  ${filtered.map((s) => {
                    const cls = getClassById(s.classId);
                    const stuSubCodes = getStudentSubjectCodes(s);
                    const recs = db.attendance.filter((a) => a.studentId === s.id);
                    const p = recs.filter((r) => r.status === 'Present').length;
                    const pct = calcPct(p, recs.length);
                    return `
                      <tr class="hover:bg-slate-50">
                        <td class="px-3 py-2.5 font-mono text-xs font-semibold">${escapeHtml(s.rollNumber)}</td>
                        <td class="px-3 py-2.5 font-medium">${escapeHtml(s.name)}</td>
                        <td class="px-3 py-2.5 text-slate-600">${escapeHtml(s.email || '-')}</td>
                        <td class="px-3 py-2.5">${cls ? escapeHtml(cls.name) : '-'}</td>
                        <td class="px-3 py-2.5">
                          <div class="flex flex-wrap gap-1.5">
                            ${getStudentSubjectIds(s).length === 0
                              ? '<span class="text-xs text-slate-400">No subjects</span>'
                              : getStudentSubjectIds(s).map((sid) => {
                                  const subObj = getSubjectById(sid);
                                  if (!subObj) return '';
                                  const sRecs = db.attendance.filter((a) => a.studentId === s.id && a.subjectId === sid);
                                  const sp = sRecs.filter((r) => r.status === 'Present').length;
                                  const sPct = calcPct(sp, sRecs.length);
                                  const pillColor = sRecs.length === 0
                                    ? 'bg-slate-100 text-slate-600'
                                    : sPct >= SAMS_CONFIG.MIN_ATTENDANCE_THRESHOLD
                                    ? 'bg-emerald-100 text-emerald-700'
                                    : 'bg-red-100 text-red-700';
                                  return `<span class="px-2 py-0.5 rounded-full text-[11px] font-semibold ${pillColor}">${escapeHtml(subObj.code)}: ${sRecs.length === 0 ? '—' : sPct + '%'}</span>`;
                                }).join('')}
                          </div>
                        </td>
                        <td class="px-3 py-2.5">
                          <div class="flex gap-1.5">
                            <button type="button" data-edit-stu="${s.id}" class="edit-stu-btn px-2.5 py-1 rounded bg-slate-100 hover:bg-slate-200 text-xs font-semibold">Edit</button>
                            <button type="button" data-del-stu="${s.id}" class="del-stu-btn px-2.5 py-1 rounded bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold">Delete</button>
                          </div>
                        </td>
                      </tr>
                    `;
                  }).join('')}
                </tbody>
              </table>
            </div>
          </div>
        `;
      }

      function renderManageClasses() {
        const editing = uiState.editingClassId ? getClassById(uiState.editingClassId) : null;
        return `
          <div class="bg-white rounded-xl border ${editing ? 'border-blue-500 ring-2 ring-blue-100' : 'border-slate-200'} p-5 shadow-sm mb-6">
            <div class="flex items-center justify-between mb-4">
              <h2 class="text-sm font-semibold text-slate-900">${editing ? 'Editing Class & Semester' : 'Create New Class & Semester'}</h2>
              ${editing ? `<button type="button" id="cancel-class-edit" class="px-3 py-1 rounded-lg bg-slate-100 text-xs font-semibold">Cancel</button>` : ''}
            </div>
            <form id="class-form" class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
              <div>
                <label class="block text-xs font-semibold text-slate-600 mb-1">Semester</label>
                <input id="cf-name" required value="${escapeHtml(editing ? editing.name : '')}" placeholder="e.g., MCA 3rd Semester" class="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm" />
              </div>
              <div>
                <label class="block text-xs font-semibold text-slate-600 mb-1">Subject Code</label>
                <input id="cf-code" required value="${escapeHtml(editing ? editing.code : '')}" placeholder="e.g., CA-301" class="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm" />
              </div>
              <div>
                <label class="block text-xs font-semibold text-slate-600 mb-1">Section</label>
                <input id="cf-sec" value="${escapeHtml(editing ? editing.section : 'A')}" class="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm" />
              </div>
              <div>
                <label class="block text-xs font-semibold text-slate-600 mb-1">Academic Year</label>
                <input id="cf-year" value="${escapeHtml(editing ? editing.academicYear : '2026-2027')}" class="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm" />
              </div>
              <div class="flex items-end">
                <button type="submit" class="w-full py-2 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold transition">
                  ${editing ? 'Update Class' : 'Add Class'}
                </button>
              </div>
            </form>
          </div>

          <div class="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
            <h2 class="text-sm font-semibold text-slate-900 mb-4">All Classes (${db.classes.length})</h2>
            <div class="overflow-x-auto">
              <table class="w-full text-sm text-left">
                <thead class="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th class="px-3 py-2.5">Subject Code</th>
                    <th class="px-3 py-2.5">Semester</th>
                    <th class="px-3 py-2.5">Section</th>
                    <th class="px-3 py-2.5">Year</th>
                    <th class="px-3 py-2.5">Students</th>
                    <th class="px-3 py-2.5">Subjects</th>
                    <th class="px-3 py-2.5">Actions</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-slate-100">
                  ${db.classes.map((c) => {
                    const stCount = getStudentsForClass(c).length;
                    const subCount = db.subjects.filter((s) => s.classId === c.id).length;
                    return `
                      <tr class="hover:bg-slate-50">
                        <td class="px-3 py-2.5 font-bold">${escapeHtml(c.code)}</td>
                        <td class="px-3 py-2.5">${escapeHtml(c.name)}</td>
                        <td class="px-3 py-2.5">${escapeHtml(c.section)}</td>
                        <td class="px-3 py-2.5">${escapeHtml(c.academicYear)}</td>
                        <td class="px-3 py-2.5">${stCount}</td>
                        <td class="px-3 py-2.5">${subCount}</td>
                        <td class="px-3 py-2.5">
                          <div class="flex gap-1.5">
                            <button type="button" data-edit-class="${c.id}" class="edit-class-btn px-2.5 py-1 rounded bg-slate-100 hover:bg-slate-200 text-xs font-semibold">Edit</button>
                            <button type="button" data-del-class="${c.id}" class="del-class-btn px-2.5 py-1 rounded bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold">Delete</button>
                          </div>
                        </td>
                      </tr>
                    `;
                  }).join('')}
                </tbody>
              </table>
            </div>
          </div>
        `;
      }

      function renderManageSubjects() {
        const editing = uiState.editingSubjectId ? getSubjectById(uiState.editingSubjectId) : null;
        return `
          <div class="bg-white rounded-xl border ${editing ? 'border-blue-500 ring-2 ring-blue-100' : 'border-slate-200'} p-5 shadow-sm mb-6">
            <div class="flex items-center justify-between mb-4">
              <h2 class="text-sm font-semibold text-slate-900">${editing ? 'Editing Subject & Teacher' : 'Add New Subject'}</h2>
              ${editing ? `<button type="button" id="cancel-subject-edit" class="px-3 py-1 rounded-lg bg-slate-100 text-xs font-semibold">Cancel</button>` : ''}
            </div>
            <form id="subject-form" class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
              <div>
                <label class="block text-xs font-semibold text-slate-600 mb-1">Subject Code</label>
                <input id="sf-code" required value="${escapeHtml(editing ? editing.code : '')}" placeholder="e.g., CA-304" class="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm" />
              </div>
              <div>
                <label class="block text-xs font-semibold text-slate-600 mb-1">Subject Name</label>
                <input id="sf-name" required value="${escapeHtml(editing ? editing.name : '')}" placeholder="e.g., Computer Networks" class="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm" />
              </div>
              <div>
                <label class="block text-xs font-semibold text-slate-600 mb-1">Class / Semester</label>
                <select id="sf-class" required class="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm">
                  <option value="">${db.classes.length === 0 ? 'Add a class first in Classes & Semesters' : 'Select Class'}</option>
                  ${db.classes.map((c) => `<option value="${c.id}" ${editing && editing.classId === c.id ? 'selected' : ''}>${escapeHtml(c.name)} (${escapeHtml(c.code)})</option>`).join('')}
                </select>
                ${db.classes.length === 0 ? `<button type="button" data-nav="classes" class="nav-jump mt-1 text-[11px] font-semibold text-blue-600 hover:underline">+ Go to Classes & Semesters to add one</button>` : ''}
              </div>
              <div>
                <label class="block text-xs font-semibold text-slate-600 mb-1">Teacher Name</label>
                <input id="sf-instructor" value="${escapeHtml(editing ? editing.instructor : '')}" placeholder="e.g., Prof. Uday Kumar Banerjee" class="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm" />
              </div>
              <div>
                <label class="block text-xs font-semibold text-slate-600 mb-1">Credits</label>
                <input id="sf-credits" type="number" min="1" max="10" value="${editing ? editing.credits : 4}" class="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm" />
              </div>
              <div class="flex items-end">
                <button type="submit" class="w-full py-2 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold transition">
                  ${editing ? 'Update Subject' : 'Create Subject'}
                </button>
              </div>
            </form>
          </div>

          <div class="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
            <h2 class="text-sm font-semibold text-slate-900 mb-4">All Subjects (${db.subjects.length})</h2>
            <div class="overflow-x-auto">
              <table class="w-full text-sm text-left">
                <thead class="bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th class="px-3 py-2.5">Subject Code</th>
                    <th class="px-3 py-2.5">Subject Name</th>
                    <th class="px-3 py-2.5">Semester</th>
                    <th class="px-3 py-2.5">Teacher Name</th>
                    <th class="px-3 py-2.5">Credits</th>
                    <th class="px-3 py-2.5">Actions</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-slate-100">
                  ${db.subjects.map((s) => {
                    const cls = getClassById(s.classId);
                    return `
                      <tr class="hover:bg-slate-50">
                        <td class="px-3 py-2.5 font-bold">${escapeHtml(s.code)}</td>
                        <td class="px-3 py-2.5">${escapeHtml(s.name)}</td>
                        <td class="px-3 py-2.5">${cls ? escapeHtml(cls.name + ' (' + cls.code + ')') : '-'}</td>
                        <td class="px-3 py-2.5">${escapeHtml(s.instructor || '-')}</td>
                        <td class="px-3 py-2.5">${s.credits}</td>
                        <td class="px-3 py-2.5">
                          <div class="flex gap-1.5">
                            <button type="button" data-edit-sub="${s.id}" class="edit-sub-btn px-2.5 py-1 rounded bg-slate-100 hover:bg-slate-200 text-xs font-semibold">Edit</button>
                            <button type="button" data-del-sub="${s.id}" class="del-sub-btn px-2.5 py-1 rounded bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold">Delete</button>
                          </div>
                        </td>
                      </tr>
                    `;
                  }).join('')}
                </tbody>
              </table>
            </div>
          </div>
        `;
      }

      function renderMarkAttendance() {
        const subj = getSubjectById(uiState.markSubjectId);
        const students = subj
          ? db.students
              .filter((s) => isStudentInSubject(s, subj))
              .sort((a, b) => (a.rollNumber || '').localeCompare(b.rollNumber || ''))
          : [];
        const alreadyMarked = students.some((s) => uiState.markDraft[s.id]?.isRecorded);

        return `
          <div class="bg-white rounded-xl border border-slate-200 p-5 shadow-sm mb-6">
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
              <div>
                <label class="block text-xs font-semibold text-slate-600 mb-1">Select Subject (Separate Attendance Sheet)</label>
                <select id="mark-subject-select" class="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm">
                  ${db.subjects.length === 0
                    ? `<option value="">No subjects added yet</option>`
                    : db.subjects.map((s) => {
                        const cls = getClassById(s.classId);
                        return `<option value="${s.id}" ${s.id === uiState.markSubjectId ? 'selected' : ''}>${escapeHtml(s.code)} - ${escapeHtml(s.name)} (${cls ? escapeHtml(cls.name) : ''})</option>`;
                      }).join('')}
                </select>
              </div>
              <div>
                <label class="block text-xs font-semibold text-slate-600 mb-1">Attendance Date</label>
                <input id="mark-date-input" type="date" value="${escapeHtml(uiState.markDate)}" class="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm" />
              </div>
            </div>

            ${db.subjects.length > 0 ? `
              <div class="border-t border-slate-100 pt-3">
                <div class="text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-2">Subject Sheets for ${escapeHtml(uiState.markDate)} (Click to switch)</div>
                <div class="flex flex-wrap gap-2">
                  ${db.subjects.map((s) => {
                    const dayRecs = db.attendance.filter((a) => a.subjectId === s.id && a.date === uiState.markDate);
                    const pCount = dayRecs.filter((r) => r.status === 'Present').length;
                    const aCount = dayRecs.filter((r) => r.status === 'Absent').length;
                    const isSelected = s.id === uiState.markSubjectId;
                    return `
                      <button type="button" data-pick-sub="${s.id}" class="pick-sub-tab px-3 py-1.5 rounded-lg border text-xs font-semibold transition flex items-center gap-1.5 ${isSelected ? 'bg-blue-600 text-white border-blue-600 shadow-sm' : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'}">
                        <span>${escapeHtml(s.code)}</span>
                        <span class="px-1.5 py-0.5 rounded text-[10px] ${dayRecs.length > 0 ? (isSelected ? 'bg-blue-500 text-white' : 'bg-emerald-100 text-emerald-700') : (isSelected ? 'bg-blue-500 text-white' : 'bg-slate-200 text-slate-600')}">
                          ${dayRecs.length > 0 ? `${pCount}P / ${aCount}A` : 'Unmarked'}
                        </span>
                      </button>
                    `;
                  }).join('')}
                </div>
              </div>
            ` : ''}

            ${subj ? (alreadyMarked ? `
              <div class="mt-4 p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs">
                <strong>${escapeHtml(subj.code)} — ${escapeHtml(subj.name)}</strong> already has saved attendance for <strong>${escapeHtml(uiState.markDate)}</strong>. You can edit any student below and click <strong>Save Attendance</strong>.
              </div>
            ` : `
              <div class="mt-4 p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-xs">
                <strong>${escapeHtml(subj.code)} — ${escapeHtml(subj.name)}</strong> is not marked yet for <strong>${escapeHtml(uiState.markDate)}</strong>. Select <strong>Present</strong> or <strong>Absent</strong> for each student (separate from all other subjects) and click <strong>Save Attendance</strong>.
              </div>
            `) : ''}
          </div>

          <div class="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
            <div class="flex flex-wrap items-center justify-between gap-3 mb-4">
              <h2 class="text-sm font-semibold text-slate-900">${subj ? escapeHtml(subj.code + ' - ' + subj.name) + ' Roster' : 'Student Roster'} (${students.length})</h2>
              <div class="flex flex-wrap gap-2">
                <button type="button" id="mark-all-present" class="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold">Mark All Present</button>
                <button type="button" id="mark-all-absent" class="px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold">Mark All Absent</button>
                <button type="button" id="save-attendance-btn" class="px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-sm">${subj ? 'Save ' + escapeHtml(subj.code) + ' Attendance' : 'Save Attendance'}</button>
              </div>
            </div>
            ${students.length === 0 ? `<div class="text-sm text-slate-500 py-8 text-center">No students enrolled in this class.</div>` : `
              <div class="overflow-x-auto">
                <table class="w-full text-sm text-left">
                  <thead class="bg-slate-50 text-xs uppercase text-slate-500">
                    <tr>
                      <th class="px-3 py-2.5">Roll No</th>
                      <th class="px-3 py-2.5">Student Name</th>
                      <th class="px-3 py-2.5">Status</th>
                      <th class="px-3 py-2.5">Remarks</th>
                    </tr>
                  </thead>
                  <tbody class="divide-y divide-slate-100">
                    ${students.map((stu) => {
                      const entry = uiState.markDraft[stu.id] || { status: 'Present', remarks: '' };
                      return `
                        <tr>
                          <td class="px-3 py-2.5 font-mono text-xs font-semibold">${escapeHtml(stu.rollNumber)}</td>
                          <td class="px-3 py-2.5 font-medium">${escapeHtml(stu.name)}</td>
                          <td class="px-3 py-2.5">
                            <div class="inline-flex gap-1.5">
                              ${['Present', 'Absent'].map((st) => {
                                const active = entry.status === st;
                                const activeStyle =
                                  st === 'Present'
                                    ? 'bg-emerald-600 text-white border-emerald-600'
                                    : 'bg-red-600 text-white border-red-600';
                                return `<button type="button" data-stu-id="${stu.id}" data-status="${st}" class="status-pill px-2.5 py-1 rounded-md border text-xs font-semibold transition ${active ? activeStyle : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50'}">${st}</button>`;
                              }).join('')}
                            </div>
                          </td>
                          <td class="px-3 py-2.5">
                            <input type="text" data-remark-stu="${stu.id}" value="${escapeHtml(entry.remarks)}" placeholder="Optional note..." class="remark-input w-full min-w-[140px] px-2.5 py-1.5 rounded-md border border-slate-300 text-xs" />
                          </td>
                        </tr>
                      `;
                    }).join('')}
                  </tbody>
                </table>
              </div>
            `}
          </div>
        `;
      }

      function computeReportData() {
        const f = uiState.reportFilters;
        const filtered = db.attendance
          .filter((rec) => {
            if (f.classId && rec.classId !== f.classId) return false;
            if (f.subjectId && rec.subjectId !== f.subjectId) return false;
            if (f.studentId && rec.studentId !== f.studentId) return false;
            if (f.startDate && rec.date < f.startDate) return false;
            if (f.endDate && rec.date > f.endDate) return false;
            return true;
          })
          .sort((a, b) => b.date.localeCompare(a.date));

        const groupMap = new Map();
        filtered.forEach((rec) => {
          const stu = getStudentById(rec.studentId);
          const sub = getSubjectById(rec.subjectId);
          const cls = getClassById(rec.classId);
          if (!stu || !sub) return;
          const key = `${stu.id}_${sub.id}`;
          if (!groupMap.has(key)) {
            groupMap.set(key, {
              rollNumber: stu.rollNumber || '-',
              studentName: stu.name,
              className: cls ? `${cls.name} (${cls.code})` : '-',
              subjectCode: sub.code,
              subjectName: sub.name,
              total: 0,
              present: 0,
              absent: 0,
            });
          }
          const g = groupMap.get(key);
          g.total += 1;
          if (rec.status === 'Present') g.present += 1;
          else g.absent += 1;
        });

        const summaryRows = Array.from(groupMap.values())
          .map((r) => {
            const pct = calcPct(r.present, r.total);
            return { ...r, pct, standing: pct >= SAMS_CONFIG.MIN_ATTENDANCE_THRESHOLD ? 'Good' : 'Low (<75%)' };
          })
          .sort((a, b) => a.rollNumber.localeCompare(b.rollNumber) || a.subjectCode.localeCompare(b.subjectCode));

        const present = filtered.filter((r) => r.status === 'Present').length;
        const absent = filtered.filter((r) => r.status === 'Absent').length;

        return {
          filtered,
          summaryRows,
          totals: {
            total: filtered.length,
            present,
            absent,
            pct: calcPct(present, filtered.length),
          },
        };
      }

      function renderReports() {
        const f = uiState.reportFilters;
        const data = computeReportData();

        return `
          <div class="bg-white rounded-xl border border-slate-200 p-5 shadow-sm mb-6 no-print">
            <div class="flex flex-wrap items-center justify-between gap-2 mb-4">
              <h2 class="text-sm font-semibold text-slate-900">Filter Attendance Report</h2>
              <div class="flex gap-2">
                <button type="button" class="export-full-pdf-btn px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold">Export Full PDF</button>
                <button type="button" id="export-csv-btn" class="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold">Export CSV</button>
                <button type="button" id="print-report-btn" class="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold">Print Report</button>
              </div>
            </div>
            <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <div>
                <label class="block text-xs font-semibold text-slate-600 mb-1">Class</label>
                <select id="rf-class" class="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs">
                  <option value="">All Classes</option>
                  ${db.classes.map((c) => `<option value="${c.id}" ${f.classId === c.id ? 'selected' : ''}>${escapeHtml(c.name)} (${escapeHtml(c.code)})</option>`).join('')}
                </select>
              </div>
              <div>
                <label class="block text-xs font-semibold text-slate-600 mb-1">Subject</label>
                <select id="rf-subject" class="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs">
                  <option value="">All Subjects</option>
                  ${db.subjects.map((s) => `<option value="${s.id}" ${f.subjectId === s.id ? 'selected' : ''}>${escapeHtml(s.code)} - ${escapeHtml(s.name)}</option>`).join('')}
                </select>
              </div>
              <div>
                <label class="block text-xs font-semibold text-slate-600 mb-1">Student</label>
                <select id="rf-student" class="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs">
                  <option value="">All Students</option>
                  ${db.students.map((st) => `<option value="${st.id}" ${f.studentId === st.id ? 'selected' : ''}>${escapeHtml(st.rollNumber)} - ${escapeHtml(st.name)}</option>`).join('')}
                </select>
              </div>
              <div>
                <label class="block text-xs font-semibold text-slate-600 mb-1">Start Date</label>
                <input id="rf-start" type="date" value="${escapeHtml(f.startDate)}" class="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs" />
              </div>
              <div>
                <label class="block text-xs font-semibold text-slate-600 mb-1">End Date</label>
                <input id="rf-end" type="date" value="${escapeHtml(f.endDate)}" class="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs" />
              </div>
            </div>
            <div class="mt-3 flex gap-2">
              <button type="button" id="reset-report-filters" class="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-700">Reset Filters</button>
            </div>
          </div>

          <div class="grid grid-cols-2 sm:grid-cols-4 gap-4 mb-6">
            ${renderStatCard('Total Records', data.totals.total, '', '#2563eb')}
            ${renderStatCard('Present', data.totals.present, '', '#16a34a')}
            ${renderStatCard('Absent', data.totals.absent, '', '#dc2626')}
            ${renderStatCard('Overall %', data.totals.pct + '%', '', data.totals.pct >= SAMS_CONFIG.MIN_ATTENDANCE_THRESHOLD ? '#16a34a' : '#dc2626')}
          </div>

          <div class="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
            <div class="flex flex-wrap items-center justify-between gap-3 mb-4">
              <h2 class="text-sm font-semibold text-slate-900">
                ${uiState.reportMode === 'summary' ? 'Student & Subject Percentage Summary' : 'Date-Wise Attendance Records'}
              </h2>
              <div class="flex gap-2 no-print">
                <button type="button" data-rmode="summary" class="rmode-btn px-3 py-1.5 rounded-lg text-xs font-semibold ${uiState.reportMode === 'summary' ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-700'}">Percentage Summary</button>
                <button type="button" data-rmode="detailed" class="rmode-btn px-3 py-1.5 rounded-lg text-xs font-semibold ${uiState.reportMode === 'detailed' ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-700'}">Date-Wise Log</button>
              </div>
            </div>

            ${uiState.reportMode === 'summary' ? (
              data.summaryRows.length === 0
                ? `<div class="text-sm text-slate-500 py-8 text-center">No records match the selected filters.</div>`
                : `<div class="overflow-x-auto">
                    <table class="w-full text-sm text-left">
                      <thead class="bg-slate-50 text-xs uppercase text-slate-500">
                        <tr>
                          <th class="px-3 py-2.5">Roll No</th>
                          <th class="px-3 py-2.5">Student</th>
                          <th class="px-3 py-2.5">Semester</th>
                          <th class="px-3 py-2.5">Subject Code</th>
                          <th class="px-3 py-2.5">Subject Name</th>
                          <th class="px-3 py-2.5">Total</th>
                          <th class="px-3 py-2.5">P / A</th>
                          <th class="px-3 py-2.5">%</th>
                          <th class="px-3 py-2.5">Status</th>
                        </tr>
                      </thead>
                      <tbody class="divide-y divide-slate-100">
                        ${data.summaryRows.map((r) => `
                          <tr class="hover:bg-slate-50">
                            <td class="px-3 py-2.5 font-mono text-xs">${escapeHtml(r.rollNumber)}</td>
                            <td class="px-3 py-2.5 font-medium">${escapeHtml(r.studentName)}</td>
                            <td class="px-3 py-2.5">${escapeHtml(r.className)}</td>
                            <td class="px-3 py-2.5 font-mono text-xs font-semibold">${escapeHtml(r.subjectCode)}</td>
                            <td class="px-3 py-2.5">${escapeHtml(r.subjectName)}</td>
                            <td class="px-3 py-2.5">${r.total}</td>
                            <td class="px-3 py-2.5">${r.present} / ${r.absent}</td>
                            <td class="px-3 py-2.5 font-bold">${r.pct}%</td>
                            <td class="px-3 py-2.5"><span class="px-2 py-0.5 rounded-full text-xs font-semibold ${badgeClass(r.standing)}">${r.standing}</span></td>
                          </tr>
                        `).join('')}
                      </tbody>
                    </table>
                  </div>`
            ) : (
              data.filtered.length === 0
                ? `<div class="text-sm text-slate-500 py-8 text-center">No detailed records found.</div>`
                : `<div class="overflow-x-auto">
                    <table class="w-full text-sm text-left">
                      <thead class="bg-slate-50 text-xs uppercase text-slate-500">
                        <tr>
                          <th class="px-3 py-2.5">Date</th>
                          <th class="px-3 py-2.5">Roll No</th>
                          <th class="px-3 py-2.5">Student</th>
                          <th class="px-3 py-2.5">Subject</th>
                          <th class="px-3 py-2.5">Status</th>
                          <th class="px-3 py-2.5">Remarks</th>
                        </tr>
                      </thead>
                      <tbody class="divide-y divide-slate-100">
                        ${data.filtered.slice(0, 150).map((rec) => {
                          const stu = getStudentById(rec.studentId);
                          const sub = getSubjectById(rec.subjectId);
                          return `
                            <tr class="hover:bg-slate-50">
                              <td class="px-3 py-2.5 font-mono text-xs">${escapeHtml(rec.date)}</td>
                              <td class="px-3 py-2.5 font-mono text-xs">${escapeHtml(stu?.rollNumber || '-')}</td>
                              <td class="px-3 py-2.5 font-medium">${escapeHtml(stu?.name || '-')}</td>
                              <td class="px-3 py-2.5">${sub ? escapeHtml(sub.code + ' - ' + sub.name) : '-'}</td>
                              <td class="px-3 py-2.5"><span class="px-2 py-0.5 rounded-full text-xs font-semibold ${badgeClass(rec.status)}">${rec.status}</span></td>
                              <td class="px-3 py-2.5 text-slate-500 text-xs">${escapeHtml(rec.remarks || '-')}</td>
                            </tr>
                          `;
                        }).join('')}
                      </tbody>
                    </table>
                  </div>`
            )}
          </div>
        `;
      }

      function renderDatabaseManager() {
        const subTab = uiState.dbSubTab;

        return `
          <div class="bg-white rounded-xl border border-slate-200 p-5 shadow-sm mb-6">
            <div class="flex flex-wrap items-center justify-between gap-3 mb-4">
              <div>
                <h2 class="text-sm font-semibold text-slate-900">Direct Database Editor</h2>
                <p class="text-xs text-slate-500 mt-0.5">Edit or delete any student, subject name, teacher name, class/semester, or attendance entry directly.</p>
              </div>
              <div class="flex flex-wrap gap-2">
                <button type="button" class="export-full-pdf-btn px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold">Export All Data (PDF)</button>
                <button type="button" id="db-export-json" class="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold">Export DB (JSON)</button>
                <label class="px-3 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-semibold cursor-pointer">
                  Import DB (JSON)
                  <input id="db-import-json" type="file" accept=".json,application/json" class="hidden" />
                </label>
              </div>
            </div>

            <div class="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
              ${[
                { id: 'students', label: `Students (${db.students.length})` },
                { id: 'subjects', label: `Subjects & Teachers (${db.subjects.length})` },
                { id: 'classes', label: `Classes & Semesters (${db.classes.length})` },
                { id: 'attendance', label: `Attendance Records (${db.attendance.length})` },
                { id: 'copy', label: 'Copy / Transfer Data' },
              ].map((t) => `
                <button type="button" data-dbtab="${t.id}" class="db-subtab-btn px-3.5 py-1.5 rounded-lg text-xs font-semibold transition ${subTab === t.id ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'}">
                  ${escapeHtml(t.label)}
                </button>
              `).join('')}
            </div>
          </div>

          ${subTab === 'students' ? `
            <div class="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
              <div class="flex items-center justify-between mb-3">
                <h3 class="text-sm font-semibold text-slate-900">Edit / Delete Students Inline</h3>
                <button type="button" data-nav="students" class="nav-jump text-xs font-semibold text-blue-600 hover:underline">+ Add New Student</button>
              </div>
              <div class="overflow-x-auto">
                <table class="w-full text-xs text-left">
                  <thead class="bg-slate-50 uppercase text-slate-500">
                    <tr>
                      <th class="px-2 py-2">Roll No</th>
                      <th class="px-2 py-2">Student Name</th>
                      <th class="px-2 py-2">Email</th>
                      <th class="px-2 py-2">Class / Semester</th>
                      <th class="px-2 py-2">Actions</th>
                    </tr>
                  </thead>
                  <tbody class="divide-y divide-slate-100">
                    ${db.students.map((stu) => `
                      <tr>
                        <td class="px-2 py-2"><input data-db-stu-roll="${stu.id}" value="${escapeHtml(stu.rollNumber)}" class="w-32 px-2 py-1 rounded border border-slate-300 font-mono text-xs" /></td>
                        <td class="px-2 py-2"><input data-db-stu-name="${stu.id}" value="${escapeHtml(stu.name)}" class="w-40 px-2 py-1 rounded border border-slate-300 text-xs" /></td>
                        <td class="px-2 py-2"><input data-db-stu-email="${stu.id}" value="${escapeHtml(stu.email || '')}" class="w-48 px-2 py-1 rounded border border-slate-300 text-xs" /></td>
                        <td class="px-2 py-2">
                          <select data-db-stu-class="${stu.id}" class="px-2 py-1 rounded border border-slate-300 text-xs">
                            ${db.classes.map((c) => `<option value="${c.id}" ${stu.classId === c.id ? 'selected' : ''}>${escapeHtml(c.name)}</option>`).join('')}
                          </select>
                        </td>
                        <td class="px-2 py-2">
                          <div class="flex gap-1.5">
                            <button type="button" data-save-db-stu="${stu.id}" class="save-db-stu-btn px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white font-semibold">Save</button>
                            <button type="button" data-del-db-stu="${stu.id}" class="del-db-stu-btn px-2.5 py-1 rounded bg-red-50 hover:bg-red-100 text-red-700 font-semibold">Delete</button>
                          </div>
                        </td>
                      </tr>
                    `).join('')}
                  </tbody>
                </table>
              </div>
            </div>
          ` : ''}

          ${subTab === 'subjects' ? `
            <div class="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
              <div class="flex items-center justify-between mb-3">
                <h3 class="text-sm font-semibold text-slate-900">Edit / Delete Subjects & Teacher Names Inline</h3>
                <button type="button" data-nav="subjects" class="nav-jump text-xs font-semibold text-blue-600 hover:underline">+ Add New Subject</button>
              </div>
              <div class="overflow-x-auto">
                <table class="w-full text-xs text-left">
                  <thead class="bg-slate-50 uppercase text-slate-500">
                    <tr>
                      <th class="px-2 py-2">Code</th>
                      <th class="px-2 py-2">Subject Name</th>
                      <th class="px-2 py-2">Teacher Name</th>
                      <th class="px-2 py-2">Class / Semester</th>
                      <th class="px-2 py-2">Credits</th>
                      <th class="px-2 py-2">Actions</th>
                    </tr>
                  </thead>
                  <tbody class="divide-y divide-slate-100">
                    ${db.subjects.map((sub) => `
                      <tr>
                        <td class="px-2 py-2"><input data-db-sub-code="${sub.id}" value="${escapeHtml(sub.code)}" class="w-24 px-2 py-1 rounded border border-slate-300 font-bold text-xs" /></td>
                        <td class="px-2 py-2"><input data-db-sub-name="${sub.id}" value="${escapeHtml(sub.name)}" class="w-48 px-2 py-1 rounded border border-slate-300 text-xs" /></td>
                        <td class="px-2 py-2"><input data-db-sub-teacher="${sub.id}" value="${escapeHtml(sub.instructor || '')}" class="w-48 px-2 py-1 rounded border border-slate-300 text-xs" /></td>
                        <td class="px-2 py-2">
                          <select data-db-sub-class="${sub.id}" class="px-2 py-1 rounded border border-slate-300 text-xs">
                            ${db.classes.map((c) => `<option value="${c.id}" ${sub.classId === c.id ? 'selected' : ''}>${escapeHtml(c.name)}</option>`).join('')}
                          </select>
                        </td>
                        <td class="px-2 py-2"><input type="number" min="1" max="10" data-db-sub-credits="${sub.id}" value="${sub.credits}" class="w-16 px-2 py-1 rounded border border-slate-300 text-xs" /></td>
                        <td class="px-2 py-2">
                          <div class="flex gap-1.5">
                            <button type="button" data-save-db-sub="${sub.id}" class="save-db-sub-btn px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white font-semibold">Save</button>
                            <button type="button" data-del-db-sub="${sub.id}" class="del-db-sub-btn px-2.5 py-1 rounded bg-red-50 hover:bg-red-100 text-red-700 font-semibold">Delete</button>
                          </div>
                        </td>
                      </tr>
                    `).join('')}
                  </tbody>
                </table>
              </div>
            </div>
          ` : ''}

          ${subTab === 'classes' ? `
            <div class="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
              <div class="flex items-center justify-between mb-3">
                <h3 class="text-sm font-semibold text-slate-900">Edit / Delete Classes & Semesters Inline</h3>
                <button type="button" data-nav="classes" class="nav-jump text-xs font-semibold text-blue-600 hover:underline">+ Add New Class</button>
              </div>
              <div class="overflow-x-auto">
                <table class="w-full text-xs text-left">
                  <thead class="bg-slate-50 uppercase text-slate-500">
                    <tr>
                      <th class="px-2 py-2">Subject Code</th>
                      <th class="px-2 py-2">Semester</th>
                      <th class="px-2 py-2">Section</th>
                      <th class="px-2 py-2">Academic Year</th>
                      <th class="px-2 py-2">Actions</th>
                    </tr>
                  </thead>
                  <tbody class="divide-y divide-slate-100">
                    ${db.classes.map((cls) => `
                      <tr>
                        <td class="px-2 py-2"><input data-db-cls-code="${cls.id}" value="${escapeHtml(cls.code)}" class="w-28 px-2 py-1 rounded border border-slate-300 font-bold text-xs" /></td>
                        <td class="px-2 py-2"><input data-db-cls-name="${cls.id}" value="${escapeHtml(cls.name)}" class="w-48 px-2 py-1 rounded border border-slate-300 text-xs" /></td>
                        <td class="px-2 py-2"><input data-db-cls-sec="${cls.id}" value="${escapeHtml(cls.section)}" class="w-16 px-2 py-1 rounded border border-slate-300 text-xs" /></td>
                        <td class="px-2 py-2"><input data-db-cls-year="${cls.id}" value="${escapeHtml(cls.academicYear)}" class="w-28 px-2 py-1 rounded border border-slate-300 text-xs" /></td>
                        <td class="px-2 py-2">
                          <div class="flex gap-1.5">
                            <button type="button" data-save-db-cls="${cls.id}" class="save-db-cls-btn px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white font-semibold">Save</button>
                            <button type="button" data-del-db-cls="${cls.id}" class="del-db-cls-btn px-2.5 py-1 rounded bg-red-50 hover:bg-red-100 text-red-700 font-semibold">Delete</button>
                          </div>
                        </td>
                      </tr>
                    `).join('')}
                  </tbody>
                </table>
              </div>
            </div>
          ` : ''}

          ${subTab === 'attendance' ? `
            <div class="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
              <div class="flex items-center justify-between mb-3">
                <h3 class="text-sm font-semibold text-slate-900">Recent Attendance Entries (Latest 100)</h3>
                <button type="button" id="clear-all-att-btn" class="px-3 py-1.5 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 text-xs font-semibold">Clear All Attendance</button>
              </div>
              <div class="overflow-x-auto">
                <table class="w-full text-xs text-left">
                  <thead class="bg-slate-50 uppercase text-slate-500">
                    <tr>
                      <th class="px-2 py-2">Date</th>
                      <th class="px-2 py-2">Student</th>
                      <th class="px-2 py-2">Subject</th>
                      <th class="px-2 py-2">Status</th>
                      <th class="px-2 py-2">Remarks</th>
                      <th class="px-2 py-2">Actions</th>
                    </tr>
                  </thead>
                  <tbody class="divide-y divide-slate-100">
                    ${[...db.attendance].sort((a, b) => b.date.localeCompare(a.date)).slice(0, 100).map((rec) => {
                      const stu = getStudentById(rec.studentId);
                      const sub = getSubjectById(rec.subjectId);
                      return `
                        <tr>
                          <td class="px-2 py-2 font-mono">${escapeHtml(rec.date)}</td>
                          <td class="px-2 py-2 font-medium">${escapeHtml(stu ? stu.name + ' (' + stu.rollNumber + ')' : '-')}</td>
                          <td class="px-2 py-2">${escapeHtml(sub ? sub.code + ' - ' + sub.name : '-')}</td>
                          <td class="px-2 py-2">
                            <select data-db-att-status="${rec.id}" class="px-2 py-1 rounded border border-slate-300 text-xs">
                              <option value="Present" ${rec.status === 'Present' ? 'selected' : ''}>Present</option>
                              <option value="Absent" ${rec.status === 'Absent' ? 'selected' : ''}>Absent</option>
                            </select>
                          </td>
                          <td class="px-2 py-2"><input data-db-att-rem="${rec.id}" value="${escapeHtml(rec.remarks || '')}" class="w-36 px-2 py-1 rounded border border-slate-300 text-xs" /></td>
                          <td class="px-2 py-2">
                            <div class="flex gap-1.5">
                              <button type="button" data-save-db-att="${rec.id}" class="save-db-att-btn px-2 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white font-semibold">Save</button>
                              <button type="button" data-del-db-att="${rec.id}" class="del-db-att-btn px-2 py-1 rounded bg-red-50 hover:bg-red-100 text-red-700 font-semibold">Delete</button>
                            </div>
                          </td>
                        </tr>
                      `;
                    }).join('')}
                  </tbody>
                </table>
              </div>
            </div>
          ` : ''}
          ${subTab === 'copy' ? `
            <div class="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <!-- Panel 1: Copy Subject Data to Another Subject / Semester / Teacher -->
              <div class="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
                <h3 class="text-sm font-semibold text-slate-900 mb-1">Copy Subject Data to Another Subject, Semester, or Teacher</h3>
                <p class="text-xs text-slate-500 mb-4">Duplicate an existing subject's details and attendance records into another existing subject or a brand-new subject/semester/teacher.</p>

                <div class="flex gap-2 mb-4">
                  <button type="button" data-copymode="existing" class="copy-mode-btn px-3 py-1.5 rounded-lg text-xs font-semibold ${uiState.copyTargetMode === 'existing' ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-700'}">To Existing Subject</button>
                  <button type="button" data-copymode="new" class="copy-mode-btn px-3 py-1.5 rounded-lg text-xs font-semibold ${uiState.copyTargetMode === 'new' ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-700'}">To New Subject / Semester / Teacher</button>
                </div>

                <form id="copy-subject-form" class="space-y-3">
                  <div>
                    <label class="block text-xs font-semibold text-slate-600 mb-1">Source Subject (Copy From)</label>
                    <select id="copy-src-subject" required class="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs">
                      <option value="">${db.subjects.length === 0 ? 'Add a subject first' : '-- Select Source Subject --'}</option>
                      ${db.subjects.map((sub) => {
                        const cls = getClassById(sub.classId);
                        return `<option value="${sub.id}">${escapeHtml(sub.code)} - ${escapeHtml(sub.name)} (${cls ? escapeHtml(cls.name) : '-'} • ${escapeHtml(sub.instructor || 'No teacher')})</option>`;
                      }).join('')}
                    </select>
                  </div>

                  ${uiState.copyTargetMode === 'existing' ? `
                    <div>
                      <label class="block text-xs font-semibold text-slate-600 mb-1">Target Existing Subject (Copy Into)</label>
                      <select id="copy-dst-subject" required class="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs">
                        <option value="">-- Select Target Subject --</option>
                        ${db.subjects.map((sub) => {
                          const cls = getClassById(sub.classId);
                          return `<option value="${sub.id}">${escapeHtml(sub.code)} - ${escapeHtml(sub.name)} (${cls ? escapeHtml(cls.name) : '-'} • ${escapeHtml(sub.instructor || 'No teacher')})</option>`;
                        }).join('')}
                      </select>
                    </div>
                  ` : `
                    <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label class="block text-xs font-semibold text-slate-600 mb-1">New Subject Code</label>
                        <input id="copy-new-code" required placeholder="e.g., CA-305" class="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs" />
                      </div>
                      <div>
                        <label class="block text-xs font-semibold text-slate-600 mb-1">New Subject Name</label>
                        <input id="copy-new-name" required placeholder="e.g., Operating Systems" class="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs" />
                      </div>
                      <div>
                        <label class="block text-xs font-semibold text-slate-600 mb-1">Target Semester</label>
                        <select id="copy-new-class" required class="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs">
                          <option value="">-- Select Semester --</option>
                          ${db.classes.map((c) => `<option value="${c.id}">${escapeHtml(c.name)} (${escapeHtml(c.code)})</option>`).join('')}
                        </select>
                      </div>
                      <div>
                        <label class="block text-xs font-semibold text-slate-600 mb-1">New Teacher Name</label>
                        <input id="copy-new-teacher" required placeholder="e.g., Prof. Sharma" class="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs" />
                      </div>
                    </div>
                  `}

                  <label class="flex items-center gap-2 text-xs text-slate-700 pt-1">
                    <input id="copy-include-att" type="checkbox" checked class="w-4 h-4 rounded border-slate-300 text-blue-600" />
                    Also copy all attendance records from the source subject
                  </label>

                  <button type="submit" class="w-full py-2 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition">
                    Copy Subject Data
                  </button>
                </form>
              </div>

              <!-- Panel 2: Copy Students from One Semester to Another -->
              <div class="bg-white rounded-xl border border-slate-200 p-5 shadow-sm">
                <h3 class="text-sm font-semibold text-slate-900 mb-1">Copy Students Between Semesters</h3>
                <p class="text-xs text-slate-500 mb-4">Quickly copy all existing student records from one semester into another semester without re-entering roll numbers or names.</p>

                <form id="copy-semester-students-form" class="space-y-3">
                  <div>
                    <label class="block text-xs font-semibold text-slate-600 mb-1">Source Semester (Copy From)</label>
                    <select id="copy-src-sem" required class="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs">
                      <option value="">${db.classes.length === 0 ? 'Add semesters first' : '-- Select Source Semester --'}</option>
                      ${db.classes.map((c) => {
                        const count = getStudentsForClass(c).length;
                        return `<option value="${c.id}">${escapeHtml(c.name)} (${escapeHtml(c.code)}) — ${count} student(s)</option>`;
                      }).join('')}
                    </select>
                  </div>

                  <div>
                    <label class="block text-xs font-semibold text-slate-600 mb-1">Target Semester (Copy Into)</label>
                    <select id="copy-dst-sem" required class="w-full px-3 py-2 rounded-lg border border-slate-300 text-xs">
                      <option value="">-- Select Target Semester --</option>
                      ${db.classes.map((c) => `<option value="${c.id}">${escapeHtml(c.name)} (${escapeHtml(c.code)})</option>`).join('')}
                    </select>
                  </div>

                  <button type="submit" class="w-full py-2 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition">
                    Copy Students to Target Semester
                  </button>
                </form>
              </div>
            </div>
          ` : ''}
        `;
      }

      function renderMainContent() {
        if (activeTab === 'mark') return renderMarkAttendance();
        if (activeTab === 'students') return renderManageStudents();
        if (activeTab === 'classes') return renderManageClasses();
        if (activeTab === 'subjects') return renderManageSubjects();
        if (activeTab === 'reports') return renderReports();
        if (activeTab === 'database') return renderDatabaseManager();
        return renderAdminDashboard();
      }

      function renderShell() {
        const activeNav = NAV_ITEMS.find((n) => n.id === activeTab) || NAV_ITEMS[0];

        return `
          <div class="min-h-screen flex flex-col md:flex-row">
            <aside class="w-full md:w-64 bg-slate-900 text-slate-200 flex-shrink-0 flex flex-col no-print">
              <div class="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
                <div>
                  <div class="text-lg font-bold text-white tracking-tight">SAMS Admin</div>
                  <div class="text-[11px] text-slate-400">Attendance Management</div>
                </div>
                <button id="toggle-mobile-nav" type="button" class="md:hidden px-2.5 py-1.5 rounded bg-slate-800 text-xs font-semibold text-white">Menu</button>
              </div>

              <div class="${mobileMenuOpen ? 'flex' : 'hidden'} md:flex flex-col flex-1 justify-between">
                <nav class="p-3 space-y-1">
                  ${NAV_ITEMS.map((item) => `
                    <button type="button" data-tab="${item.id}" class="sidebar-tab w-full text-left px-3.5 py-2.5 rounded-lg text-sm font-medium transition ${activeTab === item.id ? 'bg-blue-600 text-white' : 'text-slate-300 hover:bg-slate-800 hover:text-white'}">
                      ${escapeHtml(item.label)}
                    </button>
                  `).join('')}
                </nav>

                <div class="p-4 border-t border-slate-800 space-y-2.5">
                  <div class="text-xs">
                    <div class="font-semibold text-white truncate">${escapeHtml(ADMIN_ACCOUNT.name)}</div>
                    <div class="text-slate-400">Administrator • ${escapeHtml(ADMIN_ACCOUNT.employeeId)}</div>
                  </div>
                  <div class="flex gap-2">
                    <button id="logout-btn" type="button" class="flex-1 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white transition">Sign Out</button>
                    <button id="reset-demo-btn" type="button" class="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] text-slate-300 transition" title="Clear all database records">Clear DB</button>
                  </div>
                </div>
              </div>
            </aside>

            <div class="flex-1 flex flex-col min-w-0">
              <header class="bg-white border-b border-slate-200 px-6 py-3.5 flex flex-wrap items-center justify-between gap-2 no-print">
                <h1 class="text-lg font-bold text-slate-900">${escapeHtml(activeNav.label)}</h1>
                <div class="text-xs text-slate-500">Student Attendance Management System</div>
              </header>
              <main class="p-5 md:p-6 flex-1">
                ${renderMainContent()}
              </main>
            </div>
          </div>
        `;
      }

      function renderChartIfNeeded() {
        if (activeChart) {
          activeChart.destroy();
          activeChart = null;
        }
        const canvas = document.getElementById('subject-chart');
        if (!canvas || typeof Chart === 'undefined') return;

        const labels = db.subjects.map((s) => s.code);
        const values = db.subjects.map((s) => {
          const recs = db.attendance.filter((a) => a.subjectId === s.id);
          const p = recs.filter((r) => r.status === 'Present').length;
          return calcPct(p, recs.length);
        });

        activeChart = new Chart(canvas, {
          type: 'bar',
          data: {
            labels,
            datasets: [
              {
                label: 'Attendance %',
                data: values,
                backgroundColor: values.map((v) => (v >= SAMS_CONFIG.MIN_ATTENDANCE_THRESHOLD ? '#2563eb' : '#dc2626')),
                borderRadius: 6,
                maxBarThickness: 42,
              },
            ],
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            scales: {
              y: { beginAtZero: true, max: 100, ticks: { callback: (v) => v + '%' } },
            },
            plugins: {
              legend: { display: false },
            },
          },
        });
      }

      function bindEvents() {
        if (!isAdminLoggedIn) {
          const form = document.getElementById('login-form');
          if (form) {
            form.addEventListener('submit', (e) => {
              e.preventDefault();
              const email = document.getElementById('login-email').value.trim().toLowerCase();
              const password = document.getElementById('login-password').value;
              uiState.loginEmail = email;
              uiState.loginPassword = password;
              if (email !== ADMIN_ACCOUNT.email || password !== ADMIN_ACCOUNT.password) {
                uiState.loginError = 'Invalid administrator credentials.';
                render();
                return;
              }
              uiState.loginError = '';
              isAdminLoggedIn = true;
              activeTab = 'dashboard';
              initMarkDraft();
              showToast('Signed in as Administrator.', 'success');
              render();
            });
          }
          return;
        }

        const mobileBtn = document.getElementById('toggle-mobile-nav');
        if (mobileBtn) {
          mobileBtn.addEventListener('click', () => {
            mobileMenuOpen = !mobileMenuOpen;
            render();
          });
        }

        document.querySelectorAll('.sidebar-tab, .nav-jump').forEach((btn) => {
          btn.addEventListener('click', () => {
            const tab = btn.getAttribute('data-tab') || btn.getAttribute('data-nav');
            if (tab) {
              activeTab = tab;
              mobileMenuOpen = false;
              if (tab === 'mark') initMarkDraft();
              render();
            }
          });
        });

        const togglePassBtn = document.getElementById('toggle-admin-pass');
        if (togglePassBtn) {
          togglePassBtn.addEventListener('click', () => {
            uiState.showAdminPass = !uiState.showAdminPass;
            render();
          });
        }

        const logoutBtn = document.getElementById('logout-btn');
        if (logoutBtn) {
          logoutBtn.addEventListener('click', () => {
            isAdminLoggedIn = false;
            activeTab = 'dashboard';
            render();
          });
        }

        const resetBtn = document.getElementById('reset-demo-btn');
        if (resetBtn) {
          resetBtn.addEventListener('click', () => {
            openConfirm('Clear Database', 'Remove all classes, students, subjects, and attendance records from the database?', () => {
              db = createInitialData();
              saveDB();
              if (activeTab === 'mark') initMarkDraft();
              showToast('Database cleared.', 'info');
              render();
            });
          });
        }

        // Students CRUD
        const studentForm = document.getElementById('student-form');
        if (studentForm) {
          studentForm.addEventListener('submit', (e) => {
            e.preventDefault();
            const selectedSubjectIds = Array.from(document.querySelectorAll('.stf-subject-cb:checked')).map((cb) => cb.value);
            if (selectedSubjectIds.length > MAX_STUDENT_SUBJECTS) {
              showToast(`A student can have at most ${MAX_STUDENT_SUBJECTS} subjects.`, 'error');
              return;
            }
            const payload = {
              rollNumber: document.getElementById('stf-roll').value.trim(),
              name: document.getElementById('stf-name').value.trim(),
              email: document.getElementById('stf-email').value.trim().toLowerCase(),
              classId: document.getElementById('stf-class').value,
              department: document.getElementById('stf-dept').value.trim() || 'Master of Computer Applications',
              subjectIds: selectedSubjectIds,
            };
            if (!payload.classId) {
              showToast('Please select a class for the student.', 'error');
              return;
            }
            if (uiState.editingStudentId) {
              const target = getStudentById(uiState.editingStudentId);
              if (target) Object.assign(target, payload);
              uiState.editingStudentId = null;
              showToast('Student record updated.');
            } else {
              if (db.students.some((s) => s.rollNumber === payload.rollNumber)) {
                showToast('A student with this roll number already exists.', 'error');
                return;
              }
              db.students.push({ id: 'stu_' + Date.now(), ...payload });
              showToast('Student added.');
            }
            saveDB();
            render();
          });
        }

        const stuSubCbs = document.querySelectorAll('.stf-subject-cb');
        if (stuSubCbs.length > 0) {
          const updateSubCounter = () => {
            const checkedCount = document.querySelectorAll('.stf-subject-cb:checked').length;
            const counterEl = document.getElementById('stu-subj-counter');
            if (counterEl) counterEl.textContent = `${checkedCount} / ${MAX_STUDENT_SUBJECTS} selected`;
            stuSubCbs.forEach((cb) => {
              cb.disabled = !cb.checked && checkedCount >= MAX_STUDENT_SUBJECTS;
            });
          };
          stuSubCbs.forEach((cb) => cb.addEventListener('change', updateSubCounter));
          updateSubCounter();
        }

        const cancelStuEdit = document.getElementById('cancel-student-edit');
        if (cancelStuEdit) {
          cancelStuEdit.addEventListener('click', () => {
            uiState.editingStudentId = null;
            render();
          });
        }

        const clsFilterEl = document.getElementById('student-filter-class');
        if (clsFilterEl) {
          clsFilterEl.addEventListener('change', (e) => {
            uiState.studentClassFilter = e.target.value;
            render();
          });
        }

        const stuSearchEl = document.getElementById('student-search-input');
        if (stuSearchEl) {
          stuSearchEl.addEventListener('input', (e) => {
            uiState.studentSearch = e.target.value;
            render();
            const again = document.getElementById('student-search-input');
            if (again) {
              again.focus();
              again.setSelectionRange(again.value.length, again.value.length);
            }
          });
        }

        document.querySelectorAll('.edit-stu-btn').forEach((btn) => {
          btn.addEventListener('click', () => {
            uiState.editingStudentId = btn.getAttribute('data-edit-stu');
            render();
            window.scrollTo({ top: 0, behavior: 'smooth' });
          });
        });

        document.querySelectorAll('.del-stu-btn').forEach((btn) => {
          btn.addEventListener('click', () => {
            const id = btn.getAttribute('data-del-stu');
            openConfirm('Delete Student', 'Remove this student record and their attendance history?', () => {
              db.students = db.students.filter((s) => s.id !== id);
              db.attendance = db.attendance.filter((a) => a.studentId !== id);
              saveDB();
              showToast('Student deleted.');
              render();
            });
          });
        });

        // Classes CRUD
        const classForm = document.getElementById('class-form');
        if (classForm) {
          classForm.addEventListener('submit', (e) => {
            e.preventDefault();
            const payload = {
              name: document.getElementById('cf-name').value.trim(),
              code: document.getElementById('cf-code').value.trim().toUpperCase(),
              section: document.getElementById('cf-sec').value.trim() || 'A',
              academicYear: document.getElementById('cf-year').value.trim() || '2026-2027',
              department: 'Master of Computer Applications',
            };
            if (uiState.editingClassId) {
              const target = getClassById(uiState.editingClassId);
              if (target) Object.assign(target, payload);
              uiState.editingClassId = null;
              showToast('Class updated.');
            } else {
              db.classes.push({ id: 'cls_' + Date.now(), ...payload });
              showToast('Class added.');
            }
            saveDB();
            render();
          });
        }

        const cancelClassEdit = document.getElementById('cancel-class-edit');
        if (cancelClassEdit) {
          cancelClassEdit.addEventListener('click', () => {
            uiState.editingClassId = null;
            render();
          });
        }

        document.querySelectorAll('.edit-class-btn').forEach((btn) => {
          btn.addEventListener('click', () => {
            uiState.editingClassId = btn.getAttribute('data-edit-class');
            render();
            window.scrollTo({ top: 0, behavior: 'smooth' });
          });
        });

        document.querySelectorAll('.del-class-btn').forEach((btn) => {
          btn.addEventListener('click', () => {
            const id = btn.getAttribute('data-del-class');
            openConfirm('Delete Class', 'Remove this class from SAMS?', () => {
              db.classes = db.classes.filter((c) => c.id !== id);
              saveDB();
              showToast('Class deleted.');
              render();
            });
          });
        });

        // Subjects CRUD
        const subForm = document.getElementById('subject-form');
        if (subForm) {
          subForm.addEventListener('submit', (e) => {
            e.preventDefault();
            const payload = {
              code: document.getElementById('sf-code').value.trim().toUpperCase(),
              name: document.getElementById('sf-name').value.trim(),
              classId: document.getElementById('sf-class').value,
              instructor: document.getElementById('sf-instructor').value.trim(),
              credits: Number(document.getElementById('sf-credits').value) || 4,
            };
            if (uiState.editingSubjectId) {
              const target = getSubjectById(uiState.editingSubjectId);
              if (target) Object.assign(target, payload);
              uiState.editingSubjectId = null;
              showToast('Subject updated.');
            } else {
              db.subjects.push({ id: 'sub_' + Date.now(), ...payload });
              showToast('Subject created.');
            }
            saveDB();
            render();
          });
        }

        const cancelSubEdit = document.getElementById('cancel-subject-edit');
        if (cancelSubEdit) {
          cancelSubEdit.addEventListener('click', () => {
            uiState.editingSubjectId = null;
            render();
          });
        }

        document.querySelectorAll('.edit-sub-btn').forEach((btn) => {
          btn.addEventListener('click', () => {
            uiState.editingSubjectId = btn.getAttribute('data-edit-sub');
            render();
            window.scrollTo({ top: 0, behavior: 'smooth' });
          });
        });

        document.querySelectorAll('.del-sub-btn').forEach((btn) => {
          btn.addEventListener('click', () => {
            const id = btn.getAttribute('data-del-sub');
            openConfirm('Delete Subject', 'Remove this subject from SAMS?', () => {
              db.subjects = db.subjects.filter((s) => s.id !== id);
              saveDB();
              showToast('Subject deleted.');
              render();
            });
          });
        });

        // Mark Attendance
        document.querySelectorAll('.pick-sub-tab').forEach((btn) => {
          btn.addEventListener('click', () => {
            uiState.markSubjectId = btn.getAttribute('data-pick-sub');
            initMarkDraft();
            render();
          });
        });

        const markSubSel = document.getElementById('mark-subject-select');
        if (markSubSel) {
          markSubSel.addEventListener('change', (e) => {
            uiState.markSubjectId = e.target.value;
            initMarkDraft();
            render();
          });
        }

        const markDateIn = document.getElementById('mark-date-input');
        if (markDateIn) {
          markDateIn.addEventListener('change', (e) => {
            uiState.markDate = e.target.value;
            initMarkDraft();
            render();
          });
        }

        document.querySelectorAll('.status-pill').forEach((btn) => {
          btn.addEventListener('click', () => {
            const stuId = btn.getAttribute('data-stu-id');
            const st = btn.getAttribute('data-status');
            if (!uiState.markDraft[stuId]) uiState.markDraft[stuId] = { status: st, remarks: '' };
            uiState.markDraft[stuId].status = st;
            render();
          });
        });

        document.querySelectorAll('.remark-input').forEach((inp) => {
          inp.addEventListener('input', (e) => {
            const stuId = inp.getAttribute('data-remark-stu');
            if (!uiState.markDraft[stuId]) uiState.markDraft[stuId] = { status: 'Present', remarks: '' };
            uiState.markDraft[stuId].remarks = e.target.value;
          });
        });

        const markAllP = document.getElementById('mark-all-present');
        if (markAllP) {
          markAllP.addEventListener('click', () => {
            Object.keys(uiState.markDraft).forEach((k) => (uiState.markDraft[k].status = 'Present'));
            render();
          });
        }

        const markAllA = document.getElementById('mark-all-absent');
        if (markAllA) {
          markAllA.addEventListener('click', () => {
            Object.keys(uiState.markDraft).forEach((k) => (uiState.markDraft[k].status = 'Absent'));
            render();
          });
        }

        const saveAttBtn = document.getElementById('save-attendance-btn');
        if (saveAttBtn) {
          saveAttBtn.addEventListener('click', () => {
            const subj = getSubjectById(uiState.markSubjectId);
            if (!subj) return;
            const entries = Object.entries(uiState.markDraft).filter(([, val]) => val.status === 'Present' || val.status === 'Absent');
            if (entries.length === 0) {
              showToast('Please mark at least one student Present or Absent before saving.', 'error');
              return;
            }
            entries.forEach(([studentId, val]) => {
              const existing = db.attendance.find(
                (a) => a.studentId === studentId && a.subjectId === subj.id && a.date === uiState.markDate
              );
              if (existing) {
                existing.status = val.status;
                existing.remarks = val.remarks || '';
              } else {
                db.attendance.push({
                  id: 'att_' + Date.now() + '_' + studentId + '_' + subj.id,
                  studentId,
                  subjectId: subj.id,
                  classId: subj.classId,
                  date: uiState.markDate,
                  status: val.status,
                  remarks: val.remarks || '',
                });
              }
              val.isRecorded = true;
            });
            saveDB();
            showToast(`Saved ${subj.code} attendance for ${entries.length} student(s) on ${uiState.markDate}.`);
            render();
          });
        }

        // Reports
        ['rf-class', 'rf-subject', 'rf-student', 'rf-start', 'rf-end'].forEach((id) => {
          const el = document.getElementById(id);
          if (el) {
            el.addEventListener('change', () => {
              uiState.reportFilters = {
                classId: document.getElementById('rf-class').value,
                subjectId: document.getElementById('rf-subject').value,
                studentId: document.getElementById('rf-student').value,
                startDate: document.getElementById('rf-start').value,
                endDate: document.getElementById('rf-end').value,
              };
              render();
            });
          }
        });

        const resetRep = document.getElementById('reset-report-filters');
        if (resetRep) {
          resetRep.addEventListener('click', () => {
            uiState.reportFilters = { classId: '', subjectId: '', studentId: '', startDate: '', endDate: '' };
            render();
          });
        }

        document.querySelectorAll('.rmode-btn').forEach((btn) => {
          btn.addEventListener('click', () => {
            uiState.reportMode = btn.getAttribute('data-rmode');
            render();
          });
        });

        document.querySelectorAll('.export-full-pdf-btn').forEach((btn) => {
          btn.addEventListener('click', exportFullPDF);
        });

        const printBtn = document.getElementById('print-report-btn');
        if (printBtn) printBtn.addEventListener('click', () => window.print());

        const csvBtn = document.getElementById('export-csv-btn');
        if (csvBtn) {
          csvBtn.addEventListener('click', () => {
            const { summaryRows } = computeReportData();
            if (!summaryRows.length) {
              showToast('No report rows to export.', 'error');
              return;
            }
            const headers = ['Roll Number', 'Student Name', 'Semester', 'Subject Code', 'Subject Name', 'Total', 'Present', 'Absent', 'Attendance %', 'Status'];
            const rows = summaryRows.map((r) => [
              r.rollNumber, r.studentName, r.className, r.subjectCode, r.subjectName,
              r.total, r.present, r.absent, r.pct + '%', r.standing,
            ]);
            const csv = [headers, ...rows]
              .map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
              .join('\n');
            const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `SAMS_Attendance_Report_${daysAgo(0)}.csv`;
            a.click();
            URL.revokeObjectURL(url);
            showToast('CSV report exported.');
          });
        }

        // Database Manager Events
        document.querySelectorAll('.db-subtab-btn').forEach((btn) => {
          btn.addEventListener('click', () => {
            uiState.dbSubTab = btn.getAttribute('data-dbtab');
            render();
          });
        });

        const exportJsonBtn = document.getElementById('db-export-json');
        if (exportJsonBtn) {
          exportJsonBtn.addEventListener('click', () => {
            const blob = new Blob([JSON.stringify(db, null, 2)], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `SAMS_Database_Backup_${daysAgo(0)}.json`;
            a.click();
            URL.revokeObjectURL(url);
            showToast('Database backup exported as JSON.');
          });
        }

        const importJsonInput = document.getElementById('db-import-json');
        if (importJsonInput) {
          importJsonInput.addEventListener('change', (e) => {
            const file = e.target.files && e.target.files[0];
            if (!file) return;
            const reader = new FileReader();
            reader.onload = () => {
              try {
                const parsed = JSON.parse(reader.result);
                if (!Array.isArray(parsed.students) || !Array.isArray(parsed.classes) || !Array.isArray(parsed.subjects)) {
                  showToast('Invalid SAMS JSON backup file.', 'error');
                  return;
                }
                db = {
                  classes: parsed.classes,
                  students: parsed.students,
                  subjects: parsed.subjects,
                  attendance: Array.isArray(parsed.attendance) ? parsed.attendance : [],
                };
                saveDB();
                showToast('Database imported successfully.');
                render();
              } catch (_) {
                showToast('Could not parse JSON file.', 'error');
              }
            };
            reader.readAsText(file);
          });
        }

        document.querySelectorAll('.save-db-stu-btn').forEach((btn) => {
          btn.addEventListener('click', () => {
            const id = btn.getAttribute('data-save-db-stu');
            const stu = getStudentById(id);
            if (!stu) return;
            stu.rollNumber = document.querySelector(`[data-db-stu-roll="${id}"]`).value.trim();
            stu.name = document.querySelector(`[data-db-stu-name="${id}"]`).value.trim();
            stu.email = document.querySelector(`[data-db-stu-email="${id}"]`).value.trim().toLowerCase();
            stu.classId = document.querySelector(`[data-db-stu-class="${id}"]`).value;
            saveDB();
            showToast(`Saved changes for ${stu.name}.`);
            render();
          });
        });

        document.querySelectorAll('.del-db-stu-btn').forEach((btn) => {
          btn.addEventListener('click', () => {
            const id = btn.getAttribute('data-del-db-stu');
            openConfirm('Delete Student', 'Delete this student and all their attendance records?', () => {
              db.students = db.students.filter((st) => st.id !== id);
              db.attendance = db.attendance.filter((a) => a.studentId !== id);
              saveDB();
              showToast('Student deleted from database.');
              render();
            });
          });
        });

        document.querySelectorAll('.save-db-sub-btn').forEach((btn) => {
          btn.addEventListener('click', () => {
            const id = btn.getAttribute('data-save-db-sub');
            const sub = getSubjectById(id);
            if (!sub) return;
            sub.code = document.querySelector(`[data-db-sub-code="${id}"]`).value.trim().toUpperCase();
            sub.name = document.querySelector(`[data-db-sub-name="${id}"]`).value.trim();
            sub.instructor = document.querySelector(`[data-db-sub-teacher="${id}"]`).value.trim();
            sub.classId = document.querySelector(`[data-db-sub-class="${id}"]`).value;
            sub.credits = Number(document.querySelector(`[data-db-sub-credits="${id}"]`).value) || 4;
            saveDB();
            showToast(`Saved subject ${sub.code}.`);
            render();
          });
        });

        document.querySelectorAll('.del-db-sub-btn').forEach((btn) => {
          btn.addEventListener('click', () => {
            const id = btn.getAttribute('data-del-db-sub');
            openConfirm('Delete Subject', 'Delete this subject and its attendance records?', () => {
              db.subjects = db.subjects.filter((sb) => sb.id !== id);
              db.attendance = db.attendance.filter((a) => a.subjectId !== id);
              saveDB();
              showToast('Subject deleted from database.');
              render();
            });
          });
        });

        document.querySelectorAll('.save-db-cls-btn').forEach((btn) => {
          btn.addEventListener('click', () => {
            const id = btn.getAttribute('data-save-db-cls');
            const cls = getClassById(id);
            if (!cls) return;
            cls.code = document.querySelector(`[data-db-cls-code="${id}"]`).value.trim().toUpperCase();
            cls.name = document.querySelector(`[data-db-cls-name="${id}"]`).value.trim();
            cls.section = document.querySelector(`[data-db-cls-sec="${id}"]`).value.trim() || 'A';
            cls.academicYear = document.querySelector(`[data-db-cls-year="${id}"]`).value.trim() || '2026-2027';
            saveDB();
            showToast(`Saved ${cls.name} (${cls.code}).`);
            render();
          });
        });

        document.querySelectorAll('.del-db-cls-btn').forEach((btn) => {
          btn.addEventListener('click', () => {
            const id = btn.getAttribute('data-del-db-cls');
            openConfirm('Delete Class / Semester', 'Delete this class from the database?', () => {
              db.classes = db.classes.filter((c) => c.id !== id);
              saveDB();
              showToast('Class deleted from database.');
              render();
            });
          });
        });

        document.querySelectorAll('.save-db-att-btn').forEach((btn) => {
          btn.addEventListener('click', () => {
            const id = btn.getAttribute('data-save-db-att');
            const rec = db.attendance.find((a) => a.id === id);
            if (!rec) return;
            rec.status = document.querySelector(`[data-db-att-status="${id}"]`).value;
            rec.remarks = document.querySelector(`[data-db-att-rem="${id}"]`).value.trim();
            saveDB();
            showToast('Attendance record updated.');
            render();
          });
        });

        document.querySelectorAll('.del-db-att-btn').forEach((btn) => {
          btn.addEventListener('click', () => {
            const id = btn.getAttribute('data-del-db-att');
            openConfirm('Delete Attendance Record', 'Permanently delete this attendance entry?', () => {
              db.attendance = db.attendance.filter((a) => a.id !== id);
              saveDB();
              showToast('Attendance record deleted.');
              render();
            });
          });
        });

        const clearAttBtn = document.getElementById('clear-all-att-btn');
        if (clearAttBtn) {
          clearAttBtn.addEventListener('click', () => {
            openConfirm('Clear All Attendance', 'Delete ALL attendance records from the database?', () => {
              db.attendance = [];
              saveDB();
              showToast('All attendance records cleared.', 'info');
              render();
            });
          });
        }

        document.querySelectorAll('.copy-mode-btn').forEach((btn) => {
          btn.addEventListener('click', () => {
            uiState.copyTargetMode = btn.getAttribute('data-copymode');
            render();
          });
        });

        const copySubForm = document.getElementById('copy-subject-form');
        if (copySubForm) {
          copySubForm.addEventListener('submit', (e) => {
            e.preventDefault();
            const srcId = document.getElementById('copy-src-subject').value;
            const srcSub = getSubjectById(srcId);
            if (!srcSub) {
              showToast('Please select a valid source subject.', 'error');
              return;
            }
            const includeAtt = document.getElementById('copy-include-att').checked;
            let targetSub = null;

            if (uiState.copyTargetMode === 'existing') {
              const dstId = document.getElementById('copy-dst-subject').value;
              if (!dstId || dstId === srcId) {
                showToast('Please select a different target subject.', 'error');
                return;
              }
              targetSub = getSubjectById(dstId);
            } else {
              const code = document.getElementById('copy-new-code').value.trim().toUpperCase();
              const name = document.getElementById('copy-new-name').value.trim();
              const classId = document.getElementById('copy-new-class').value;
              const instructor = document.getElementById('copy-new-teacher').value.trim();
              if (!code || !name || !classId) {
                showToast('Please fill all new subject fields.', 'error');
                return;
              }
              targetSub = {
                id: 'sub_' + Date.now(),
                code,
                name,
                classId,
                instructor,
                credits: srcSub.credits || 4,
              };
              db.subjects.push(targetSub);
            }

            let copiedAtt = 0;
            if (includeAtt && targetSub) {
              const srcRecords = db.attendance.filter((a) => a.subjectId === srcSub.id);
              srcRecords.forEach((rec, idx) => {
                const exists = db.attendance.some(
                  (a) => a.studentId === rec.studentId && a.subjectId === targetSub.id && a.date === rec.date
                );
                if (!exists) {
                  db.attendance.push({
                    id: `att_copy_${Date.now()}_${idx}`,
                    studentId: rec.studentId,
                    subjectId: targetSub.id,
                    classId: targetSub.classId,
                    date: rec.date,
                    status: rec.status,
                    remarks: rec.remarks || '',
                  });
                  copiedAtt += 1;
                }
              });
            }

            saveDB();
            showToast(
              `Copied data from ${srcSub.code} to ${targetSub.code} (${copiedAtt} attendance record(s) copied).`
            );
            render();
          });
        }

        const copySemForm = document.getElementById('copy-semester-students-form');
        if (copySemForm) {
          copySemForm.addEventListener('submit', (e) => {
            e.preventDefault();
            const srcClassId = document.getElementById('copy-src-sem').value;
            const dstClassId = document.getElementById('copy-dst-sem').value;
            if (!srcClassId || !dstClassId || srcClassId === dstClassId) {
              showToast('Select two different semesters.', 'error');
              return;
            }
            const srcStudents = db.students.filter((st) => st.classId === srcClassId);
            if (srcStudents.length === 0) {
              showToast('No students found in the source semester.', 'error');
              return;
            }
            let added = 0;
            srcStudents.forEach((st, idx) => {
              const alreadyInTarget = db.students.some(
                (t) => t.classId === dstClassId && t.rollNumber === st.rollNumber
              );
              if (!alreadyInTarget) {
                db.students.push({
                  id: `stu_copy_${Date.now()}_${idx}`,
                  rollNumber: st.rollNumber,
                  name: st.name,
                  email: st.email || '',
                  department: st.department || '',
                  classId: dstClassId,
                  subjectIds: Array.isArray(st.subjectIds) ? [...st.subjectIds] : [],
                });
                added += 1;
              }
            });
            saveDB();
            showToast(`Copied ${added} student(s) into the target semester.`);
            render();
          });
        }
      }

      function render() {
        const root = document.getElementById('app');
        root.innerHTML = isAdminLoggedIn ? renderShell() : renderLogin();
        bindEvents();
        if (isAdminLoggedIn && activeTab === 'dashboard') {
          renderChartIfNeeded();
        }
      }

      render();
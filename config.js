/* =========================================================
   SAMS QUICK CONFIGURATION (VIVA / TEST ON-THE-SPOT EDITS)
   Change any value below and refresh your browser!
   ========================================================= */

const SAMS_CONFIG = {
  // LocalStorage database key (change version string to force a fresh empty DB)
  STORAGE_KEY: 'sams_bcrec_admin_clean_v3',

  // Maximum subjects allowed per student profile
  MAX_STUDENT_SUBJECTS: 10,

  // Minimum attendance percentage threshold for "Good" vs "Low" alerts
  MIN_ATTENDANCE_THRESHOLD: 75,

  // Single Administrator Login Account
  ADMIN_ACCOUNT: {
    name: 'System Administrator',
    email: 'admin@bcrec.ac.in',
    password: 'Password@123',
    employeeId: 'ADM-001',
    department: 'Master of Computer Applications',
  },
};
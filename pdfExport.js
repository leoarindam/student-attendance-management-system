/* =========================================================
   SAMS PDF REPORT GENERATOR (jsPDF + jsPDF-AutoTable)
   Generates the complete PDF report including:
   1. Classes & Semesters
   2. Subjects & Teachers
   3. Student Directory
   4. Attendance Summary
   5. Detailed Date-Wise Attendance Log
   ========================================================= */

function exportFullPDF() {
        if (!window.jspdf || !window.jspdf.jsPDF) {
          showToast('PDF library is still loading. Please try again in a moment.', 'error');
          return;
        }
        const { jsPDF } = window.jspdf;
        const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
        const pageWidth = doc.internal.pageSize.getWidth();
        const nowStr = new Date().toLocaleString();

        // Header Banner
        doc.setFillColor(15, 23, 42);
        doc.rect(0, 0, pageWidth, 68, 'F');
        doc.setTextColor(255, 255, 255);
        doc.setFontSize(15);
        doc.setFont('helvetica', 'bold');
        doc.text('STUDENT ATTENDANCE MANAGEMENT SYSTEM (SAMS)', 36, 28);
        doc.setFontSize(11);
        doc.setFont('helvetica', 'normal');
        doc.text('Complete Database & Attendance Report', 36, 46);
        doc.setFontSize(8.5);
        doc.setTextColor(203, 213, 225);
        doc.text(`Generated: ${nowStr}`, 36, 59);

        // Summary KPI strip
        const totalRecs = db.attendance.length;
        const totalPresent = db.attendance.filter((a) => a.status === 'Present').length;
        const overallPct = calcPct(totalPresent, totalRecs);

        let y = 86;
        doc.setTextColor(15, 23, 42);
        doc.setFontSize(10);
        doc.setFont('helvetica', 'bold');
        doc.text(
          `Summary:  Classes/Semesters: ${db.classes.length}   |   Subjects: ${db.subjects.length}   |   Students: ${db.students.length}   |   Attendance Records: ${totalRecs}   |   Overall Attendance: ${overallPct}%`,
          36,
          y
        );
        y += 16;

        // Section 1: Classes & Semesters
        doc.setFontSize(11);
        doc.setTextColor(37, 99, 235);
        doc.text('1. Classes & Semesters', 36, y);
        doc.autoTable({
          startY: y + 6,
          head: [['Subject Code', 'Semester', 'Section', 'Academic Year', 'Students', 'Subjects']],
          body: db.classes.length
            ? db.classes.map((c) => [
                c.code,
                c.name,
                c.section,
                c.academicYear,
                getStudentsForClass(c).length,
                db.subjects.filter((sb) => sb.classId === c.id).length,
              ])
            : [['-', 'No semesters added yet', '-', '-', 0, 0]],
          theme: 'grid',
          headStyles: { fillColor: [30, 58, 138], textColor: 255, fontSize: 8.5 },
          styles: { fontSize: 8, cellPadding: 4 },
          margin: { left: 36, right: 36 },
        });

        // Section 2: Subjects & Teachers
        y = doc.lastAutoTable.finalY + 20;
        if (y > 490) { doc.addPage(); y = 40; }
        doc.setFontSize(11);
        doc.setTextColor(37, 99, 235);
        doc.text('2. Subjects & Teachers', 36, y);
        doc.autoTable({
          startY: y + 6,
          head: [['Subject Code', 'Subject Name', 'Teacher Name', 'Class / Semester', 'Credits']],
          body: db.subjects.length
            ? db.subjects.map((sub) => {
                const cls = getClassById(sub.classId);
                return [
                  sub.code,
                  sub.name,
                  sub.instructor || '-',
                  cls ? `${cls.name} (Sec ${cls.section})` : '-',
                  sub.credits,
                ];
              })
            : [['-', 'No subjects added yet', '-', '-', '-']],
          theme: 'grid',
          headStyles: { fillColor: [30, 58, 138], textColor: 255, fontSize: 8.5 },
          styles: { fontSize: 8, cellPadding: 4 },
          margin: { left: 36, right: 36 },
        });

        // Section 3: Student Directory
        y = doc.lastAutoTable.finalY + 20;
        if (y > 490) { doc.addPage(); y = 40; }
        doc.setFontSize(11);
        doc.setTextColor(37, 99, 235);
        doc.text('3. Student Directory', 36, y);
        doc.autoTable({
          startY: y + 6,
          head: [['Roll Number', 'Student Name', 'Email', 'Semester', 'Subject Code', 'Department', 'Overall %']],
          body: db.students.length
            ? db.students.map((stu) => {
                const cls = getClassById(stu.classId);
                const stuSubCodes = getStudentSubjectCodes(stu);
                const recs = db.attendance.filter((a) => a.studentId === stu.id);
                const p = recs.filter((r) => r.status === 'Present').length;
                const pct = recs.length ? `${calcPct(p, recs.length)}%` : 'No records';
                return [
                  stu.rollNumber,
                  stu.name,
                  stu.email || '-',
                  cls ? `${cls.name}` : '-',
                  stuSubCodes || '-',
                  stu.department || '-',
                  pct,
                ];
              })
            : [['-', 'No students added yet', '-', '-', '-', '-', '-']],
          theme: 'grid',
          headStyles: { fillColor: [30, 58, 138], textColor: 255, fontSize: 8.5 },
          styles: { fontSize: 8, cellPadding: 4 },
          margin: { left: 36, right: 36 },
        });

        // Section 4: Attendance Summary (Student + Subject + Teacher + Semester)
        const reportData = computeReportData();
        y = doc.lastAutoTable.finalY + 20;
        if (y > 490) { doc.addPage(); y = 40; }
        doc.setFontSize(11);
        doc.setTextColor(37, 99, 235);
        doc.text('4. Attendance Summary (Student, Subject, Teacher & Semester)', 36, y);
        doc.autoTable({
          startY: y + 6,
          head: [['Roll No', 'Student', 'Semester', 'Subject Code', 'Subject Name', 'Teacher Name', 'Total', 'Present', 'Absent', '%', 'Status']],
          body: reportData.summaryRows.length
            ? reportData.summaryRows.map((r) => {
                const subObj = db.subjects.find((sb) => sb.code === r.subjectCode);
                return [
                  r.rollNumber,
                  r.studentName,
                  r.className,
                  r.subjectCode,
                  r.subjectName,
                  subObj ? (subObj.instructor || '-') : '-',
                  r.total,
                  r.present,
                  r.absent,
                  `${r.pct}%`,
                  r.standing,
                ];
              })
            : [['-', 'No attendance records yet', '-', '-', '-', '-', 0, 0, 0, '0%', '-']],
          theme: 'grid',
          headStyles: { fillColor: [30, 58, 138], textColor: 255, fontSize: 8 },
          styles: { fontSize: 7.5, cellPadding: 3.5 },
          margin: { left: 36, right: 36 },
        });

        // Section 5: Date-Wise Attendance Log
        if (reportData.filtered.length > 0) {
          y = doc.lastAutoTable.finalY + 20;
          if (y > 490) { doc.addPage(); y = 40; }
          doc.setFontSize(11);
          doc.setTextColor(37, 99, 235);
          doc.text('5. Detailed Date-Wise Attendance Log', 36, y);
          doc.autoTable({
            startY: y + 6,
            head: [['Date', 'Roll No', 'Student', 'Semester', 'Subject Code', 'Subject Name', 'Teacher Name', 'Status', 'Remarks']],
            body: reportData.filtered.map((rec) => {
              const stu = getStudentById(rec.studentId);
              const sub = getSubjectById(rec.subjectId);
              const cls = getClassById(rec.classId);
              return [
                rec.date,
                stu ? stu.rollNumber : '-',
                stu ? stu.name : '-',
                cls ? `${cls.name}` : '-',
                sub ? sub.code : '-',
                sub ? sub.name : '-',
                sub ? (sub.instructor || '-') : '-',
                rec.status,
                rec.remarks || '-',
              ];
            }),
            theme: 'grid',
            headStyles: { fillColor: [30, 58, 138], textColor: 255, fontSize: 8 },
            styles: { fontSize: 7.5, cellPadding: 3.5 },
            margin: { left: 36, right: 36 },
          });
        }

        // Page Footers
        const pageCount = doc.internal.getNumberOfPages();
        for (let i = 1; i <= pageCount; i++) {
          doc.setPage(i);
          doc.setFontSize(8);
          doc.setTextColor(100, 116, 139);
          doc.text(
            `Student Attendance Management System (SAMS)  |  Page ${i} of ${pageCount}`,
            pageWidth / 2,
            doc.internal.pageSize.getHeight() - 18,
            { align: 'center' }
          );
        }

        doc.save(`SAMS_Complete_Report_${daysAgo(0)}.pdf`);
        showToast('Complete PDF report downloaded!');
      }
# Placement cell dashboard

The **Placement** tab in the recruiter console gives a college's placement cell one view of its students: who has joined Hirex, how each department is doing, and which students meet a CGPA or score bar.

## Importing the roster

**Import students** accepts a CSV file (up to 2 MB and 5,000 rows) or pasted text. The first row holds the column names:

| Column | Also accepted as | Notes |
|---|---|---|
| `email` (required) | email id, email address | Matches the student's Hirex account |
| `name` | full name, student name | |
| `enrollment no` | roll no, registration no, USN | |
| `branch` | department, dept, stream, course | |
| `batch` | passing year, graduation year | Any short text, usually a year |
| `cgpa` | gpa, cpi | 0–10; a decimal comma also works |

- **Separators:** commas, semicolons or tabs. Quoted cells are supported.
- **Check first:** **Check file** reports new, updated and already-joined students, and every row it will skip (bad email, CGPA out of range), without saving anything. **Import** then saves.
- **Re-importing:** a row updates the student with the same email. A blank cell keeps the value already on file, so a file with only `email,cgpa` updates CGPA alone.
- **Scope:** the roster belongs to the institution. A student is linked only when their Hirex account belongs to the same institution. Each import is audited as `placement.import` (counts only), and each removal as `placement.remove`.
- **Removing a student from the roster** keeps their Hirex account and results.

## The dashboard

- **Filters (one row):** search by name, email or enrollment number; department; batch; CGPA range; status (joined, not joined, attempted, not attempted).
- **Summary:** students, joined, attempted, average score and average CGPA for the filtered set.
- **Department averages:** per department, the student count, joined, attempted, average CGPA and average score, plus the average per section. A student's score is their best finished attempt in each section; the student's average is the mean of those. Selecting a department filters the list.
- **Students:** sortable by average score, CGPA, name or flags. Flags count only flags a recruiter has not dismissed.
- **Export CSV:** downloads the filtered list with each section's best score.

## Company drives

**Placement → Company drives** runs one company's hiring round.

- **Setup:** a drive names the company, the role, and optionally the package, location and closing date.
  - **Eligibility:** departments, batches and a minimum CGPA, all read from the roster. Leaving a list empty means everyone. A student with no CGPA on file does not meet a CGPA bar.
  - **Stages (1 to 6):** each is one of the institution's scheduled exams or a practice section, with a cutoff percentage. For a scheduled exam the student's best finished attempt counts; for a practice section, their best finished attempt in that section.
- **Automatic shortlist:** every eligible student is placed as their results come in:
  - **Shortlisted:** at or above every cutoff.
  - **Not shortlisted:** below any one cutoff.
  - **Pending:** a stage is still to be taken.
  - **Not joined:** on the roster but without a Hirex account.
- **By hand:** a recruiter can include or exclude any eligible student. Both need a reason, which is shown beside the student and kept in the audit log. **Automatic** removes the decision.
- **Publish:** freezes the shortlist. Editing and decisions are locked until the drive is reopened, and the published list stays on record until the next publish. Nothing is emailed to students.
- **Export CSV:** the drive's students with stage scores, status and any recruiter decision.
- **Audit:** `drive.create`, `drive.update`, `drive.delete`, `drive.include`, `drive.exclude`, `drive.decision_clear`, `drive.publish`, `drive.reopen`.

## Skill-gap reports

- **For students:** **Skill gaps** in the candidate header shows the student's score in every topic across their finished attempts, with the three topics to work on next, the weakest subtopics in each, a link to practise that section, and their strengths.
- **For recruiters:** select a student's name in **Placement → Students** to open their report. **Topic gaps** on the same page shows the weakest topics for the filtered students, overall and by department.
- **What counts:**
  - A topic is a question's category within its section. Subtopics roll up into it.
  - Scores use the effective mark, so a reviewer's override wins.
  - A scheduled exam counts only once its answer key is open, so a report never hints at answers early.
  - A topic needs at least 3 answered questions before it is called a gap or a strength.
- **Comparison:** a student is compared with their department, or with the whole institution when the department has fewer than 5 other students with results. A cohort figure appears only when at least 5 other students have answered that topic, so no one student's result can be read from it. Students outside an institution see their own scores without a comparison.

## API

All routes need a recruiter token. An institution's recruiters see only their institution.

- `GET /api/placement/dashboard?branch=&batch=&minCgpa=&maxCgpa=&status=&q=&sort=` returns `{ total, matched, students, departments, overall, options }`.
- `POST /api/placement/import` with `{ csv, apply }`. Without `apply: true` it is a dry run.
- `DELETE /api/placement/roster/:id`
- `GET /api/placement/drives`, `POST /api/placement/drives`
- `GET | PUT | DELETE /api/placement/drives/:id`
- `POST /api/placement/drives/:id/decisions` with `{ email, decision: 'include' | 'exclude' | null, note }`
- `POST /api/placement/drives/:id/publish`, `POST /api/placement/drives/:id/reopen`
- `GET /api/skills/me` (candidate): the student's own report
- `GET /api/placement/students/:id/skill-gap` (recruiter)
- `GET /api/placement/skill-gaps?branch=&batch=&minCgpa=&maxCgpa=&status=&q=` (recruiter): topic averages by department

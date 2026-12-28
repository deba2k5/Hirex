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

## API

All routes need a recruiter token. An institution's recruiters see only their institution.

- `GET /api/placement/dashboard?branch=&batch=&minCgpa=&maxCgpa=&status=&q=&sort=` returns `{ total, matched, students, departments, overall, options }`.
- `POST /api/placement/import` with `{ csv, apply }`. Without `apply: true` it is a dry run.
- `DELETE /api/placement/roster/:id`

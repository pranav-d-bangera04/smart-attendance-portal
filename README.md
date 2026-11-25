# NMAMIT Attendance Portal

A Flask and MySQL attendance portal for faculty and students. Faculty create section and subject schedules, open short QR attendance sessions, and review present and absent students by date. Students create their own accounts, choose their section, and submit attendance by scanning the class QR code.

## What the portal does

- Students register with their college email, USN, password, and section. They do not select a subject or lecturer.
- Faculty add a subject for a section and enter its weekly schedule. Students registered in that section appear in the roster automatically, including for subjects added later.
- Faculty generate a QR for a selected class and subject. The QR refreshes every 10 seconds; the attendance session closes after 2 minutes.
- Students scan the QR, sign in with their college email and password, and are marked present if their account is eligible and they have not already submitted for that session.
- Faculty choose a date and subject to see the section roster in USN order, with present and absent status. Absence is calculated only for completed sessions. If no session was held, the portal does not list students as absent for that date.
- Each account has one active login. Signing in on another device replaces the earlier login; the earlier device must sign in again when it next makes a request.
- GPS and geofencing are not used.

## Requirements

- Windows 10 or later
- Python 3.10 or later
- MySQL Server 8.0 or later and MySQL Workbench

Python packages are listed in `requirements.txt`.

## First-time setup

### 1. Create the database

In MySQL Workbench, open and run `database/schema.sql`. It creates the `nmamit_attendance` database and the tables used by the application.

### 2. Configure the application

From PowerShell in the project folder, copy the example environment file and edit it:

```powershell
Copy-Item .env.example .env
notepad .env
```

Set `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, and `DB_PASSWORD` to match your MySQL setup. Keep `DB_NAME=nmamit_attendance`. Replace `SECRET_KEY` with a long, random value. Do not share or upload `.env`.

### 3. Create the Python environment and install packages

```powershell
py -m venv .venv
.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
```

If activation is blocked, use `\.venv\Scripts\python.exe` in place of `python` in the commands below.

### 4. Create the first faculty account

```powershell
python -m backend.bootstrap_faculty
```

The command asks for the faculty name, college email, and a password of at least 8 characters. It does not print the password while you type.

### 5. Start the server

```powershell
python -m backend.app
```

Open [http://127.0.0.1:5000](http://127.0.0.1:5000) on the same computer. Keep this terminal open while using the site. Press **Ctrl+C** to stop the server.

## Updating an existing database

Run only the migrations that match the database's current setup. Open each required `.sql` file in MySQL Workbench and execute it once:

1. `database/add_class_schedule.sql` — for databases created before weekly schedules and section-based student registration.
2. `database/remove_geofencing.sql` — for databases that still have the old required GPS columns.
3. `database/add_single_device_login.sql` — required to enable one active login per account.

New databases created with `database/schema.sql` already include the current tables and do not need these migrations.

## Faculty workflow

1. Sign in with the faculty college email and password.
2. Open **My classes**. Enter a section, subject name and code, room if needed, and the days and times for that subject. To teach another subject to the same section, enter the same section again and add that subject's schedule.
3. Open **QR sessions**, choose a class and subject, and generate the QR. The session stays open for 2 minutes.
4. Open **Attendance**, choose the class, subject, and date. The list shows students in USN order, with present/absent counts and each student's submission time.

The roster is matched by the section label. Enter the same section spelling and spacing that students choose when registering.

## Student workflow

1. Open **Create your account** and register using a college email ending in `@nmamit.in` by default, USN, a password of at least 8 characters, and a section. Set `COLLEGE_EMAIL_DOMAIN` in `.env` if your college uses a different email domain.
2. Scan the current class QR code with the phone camera or Google Lens.
3. Sign in with the college email and password. Attendance is submitted automatically for the selected class and subject.

## Use QR attendance from a phone

The phone must be able to reach the server over HTTPS. Set `PUBLIC_BASE_URL` in `.env` to the HTTPS address being used, then restart the Flask server and generate a new QR code. For a temporary Cloudflare Tunnel, start the tunnel in a second terminal and use its HTTPS address for `PUBLIC_BASE_URL`. A phone cannot open `127.0.0.1` on the faculty computer.

## API routes

| Method | Route | Purpose |
| --- | --- | --- |
| `POST` | `/api/auth/login` | Sign in as faculty or student |
| `GET` | `/api/faculty/classes` | List the signed-in faculty member's classes |
| `POST` | `/api/faculty/classes` | Add a subject and schedule for a section |
| `GET` | `/api/public/sections` | List sections available during student registration |
| `POST` | `/api/student/register` | Create a student account and register its section |
| `POST` | `/api/sessions` | Start a 2-minute class and subject session |
| `POST` | `/api/sessions/{session_id}/qr` | Refresh the session QR |
| `POST` | `/api/sessions/{session_id}/end` | End a session early |
| `GET` | `/api/attendance/session-info?qr=...` | Read the class information encoded by a QR |
| `POST` | `/api/attendance/submit` | Submit attendance for the signed-in student |
| `GET` | `/api/faculty/attendance?class_id=...&subject_id=...&date=YYYY-MM-DD` | List present and absent students for a date |
| `GET` | `/api/faculty/classes/{class_id}/students?filter=all` | Get a class roster and attendance percentages |
| `GET` | `/api/faculty/reports/{class_id}` | Get the class attendance summary |

Protected API routes require `Authorization: Bearer <access_token>`. A new login replaces the account's previous active login.

## Notes

Flask's built-in server is for local development. Before using real student records in production, deploy behind HTTPS with a production WSGI server, protect database credentials, and configure backups and monitoring.

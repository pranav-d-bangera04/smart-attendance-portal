# NMAMIT Smart Attendance Portal

A web-based attendance management system built using **Python Flask, JavaScript, HTML, CSS, and MySQL** for faculty and students of NMAMIT.

The portal allows faculty to manage classes, generate QR codes for attendance, and view attendance reports. Students can register using their college details and mark attendance by scanning the classroom QR code.

## Features

### Faculty Module
- Faculty login and authentication.
- Create and manage classes, subjects, sections, and schedules.
- Generate QR codes for attendance sessions.
- QR codes refresh every **10 seconds**.
- Each attendance session remains active for **2 minutes**.
- View student attendance with Present and Absent status.
- View attendance records by class, subject, and date.

### Student Module
- Student registration using college email, USN, password, and section.
- Scan the classroom QR code to mark attendance.
- Attendance is submitted after account and session validation.
- Students cannot submit attendance more than once for the same session.

### Security and Attendance Validation
- **GPS-based geofencing:** The system checks the student's location against the faculty's session location.
- **100-metre geofence radius:** Attendance submissions outside the permitted radius are rejected.
- **Device-based login protection:** Each account has one active login. Logging in on another device replaces the previous active login.
- Password-based authentication and protected API routes.

## Technology Stack

| Component | Technology |
|---|---|
| Frontend | HTML, CSS, JavaScript |
| Backend | Python Flask |
| Database | MySQL / MariaDB |
| QR Code | Python QR code library |
| Location validation | Browser Geolocation API |
| Version control | Git and GitHub |

## Project Structure

```text
smart-attendance-portal/
│
├── backend/
│   ├── app.py
│   └── bootstrap_faculty.py
│
├── frontend/
│   ├── assets/
│   │   └── js/
│   ├── faculty/
│   └── student/
│
├── database/
│   ├── schema.sql
│   ├── add_class_schedule.sql
│   ├── add_single_device_login.sql
│   └── remove_geofencing.sql
│
├── requirements.txt
├── .env.example
└── README.md
```

## Requirements

- Windows 10 or later
- Python 3.10 or later
- MySQL 8.0 or compatible MariaDB
- Git
- A modern web browser

## Installation and Setup

### 1. Clone the repository

```bash
git clone https://github.com/pranav-d-bangera04/smart-attendance-portal.git
cd smart-attendance-portal
```

### 2. Create a virtual environment

```bash
python -m venv .venv
```

Activate it in PowerShell:

```powershell
.\.venv\Scripts\Activate.ps1
```

### 3. Install dependencies

```bash
pip install -r requirements.txt
```

### 4. Configure the database

1. Start your MySQL or MariaDB server.
2. Open MySQL Workbench or another database client.
3. Execute `database/schema.sql` to create the database and tables.

### 5. Configure environment variables

Copy `.env.example` to `.env` and configure the required database connection details and application secret.

Example configuration:

```env
DB_HOST=localhost
DB_PORT=3306
DB_NAME=nmamit_attendance
DB_USER=root
DB_PASSWORD=your_database_password
SECRET_KEY=your_secret_key
```

Configure `COLLEGE_EMAIL_DOMAIN` if your college email domain differs from the default.

For phone-based access through an HTTPS tunnel, configure `PUBLIC_BASE_URL` with the current HTTPS URL.

**Important:** Never upload `.env` or expose database credentials and secret keys on GitHub.

### 6. Create the first faculty account

```bash
python -m backend.bootstrap_faculty
```

### 7. Run the application

```bash
python -m backend.app
```

Open the application at:

```text
http://127.0.0.1:5000
```

## Database Migrations

For an existing database, apply migrations only when required.

| SQL file | Purpose |
|---|---|
| `schema.sql` | Creates the database schema for a fresh installation. |
| `add_class_schedule.sql` | Adds class schedule-related changes to older databases. |
| `add_single_device_login.sql` | Adds support for single-device login protection. |
| `remove_geofencing.sql` | Legacy migration that makes GPS location columns optional. |

A fresh database created using the current `schema.sql` does not require these older migrations. Do not run legacy migrations unless your database specifically needs them.

## Application Workflow

### Faculty Workflow
1. Faculty signs in.
2. Adds classes, subjects, sections, and schedules.
3. Starts an attendance session for a selected class.
4. The system generates a QR code that refreshes every 10 seconds.
5. The attendance session expires after 2 minutes.
6. Faculty views attendance records and Present/Absent status.

### Student Workflow
1. Student registers using college details.
2. Scans the QR code displayed by the faculty.
3. Signs in using their registered credentials.
4. The system validates the QR session, account, device, and GPS location.
5. Attendance is recorded when all validations succeed.

## GPS Geofencing

The portal uses browser-based geolocation to support classroom attendance validation.

- Faculty location is captured when an attendance session is started.
- Student location is obtained when attendance is submitted.
- The backend calculates the distance between the two locations.
- Attendance is rejected if the student is outside the configured **100-metre radius**.

Location access must be permitted in the browser. For access from another device, use a secure HTTPS URL because browser geolocation requires a secure context.

## API Endpoints

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/api/auth/login` | User login |
| POST | `/api/student/register` | Student registration |
| GET / POST | `/api/faculty/classes` | Retrieve or create classes |
| GET | `/api/public/sections` | Retrieve available sections |
| POST | `/api/sessions` | Create an attendance session |
| POST | `/api/sessions/{session_id}/qr` | Generate or refresh QR data |
| POST | `/api/sessions/{session_id}/end` | End an attendance session |
| GET | `/api/attendance/session-info?qr=...` | Retrieve QR session information |
| POST | `/api/attendance/submit` | Submit student attendance |
| GET | `/api/faculty/attendance?class_id=...&subject_id=...&date=YYYY-MM-DD` | View attendance records |
| GET | `/api/faculty/classes/{class_id}/students?filter=all` | Retrieve class students |
| GET | `/api/faculty/reports/{class_id}` | View attendance reports |

Protected API endpoints require authentication using a Bearer token.

## Security and Production Notes

The Flask built-in server is intended for local development. Before using real student records in production:

- Deploy behind HTTPS using a production WSGI server.
- Protect database credentials and application secrets.
- Configure regular database backups.
- Set up application monitoring and error logging.
- Apply appropriate access controls to student information.

## Contributors

Developed collaboratively as an academic project at **NMAMIT, Nitte University**.
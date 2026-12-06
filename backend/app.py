import base64
from contextlib import contextmanager
from io import BytesIO
from datetime import date, datetime, time, timedelta, timezone
from pathlib import Path
from urllib.parse import urlencode
from uuid import uuid4
import os

from dotenv import load_dotenv
from flask import Flask, g, jsonify, request, send_from_directory, url_for
from werkzeug.exceptions import HTTPException
from mysql.connector import IntegrityError, Error as MySQLError, errorcode
import qrcode

from .db import get_connection
from .security import (
    auth_required,
    create_access_token,
    create_qr_token,
    hash_password,
    read_qr_token,
    verify_password,
)

ROOT = Path(__file__).resolve().parents[1]
FRONTEND = ROOT / "frontend"
load_dotenv(ROOT / ".env")

app = Flask(__name__)
app.config["SECRET_KEY"] = os.getenv("SECRET_KEY", "")
if not app.config["SECRET_KEY"]:
    raise RuntimeError("Set SECRET_KEY in D:\\Placement project\\.env")

SESSION_SECONDS = 120


@contextmanager
def database():
    connection = get_connection()
    cursor = connection.cursor(dictionary=True)
    try:
        yield connection, cursor
        connection.commit()
    except Exception:
        connection.rollback()
        raise
    finally:
        cursor.close()
        connection.close()


def error(message, status=400):
    return jsonify(error=message), status


def login_database_error(exc):
    app.logger.exception("Login database request failed", exc_info=exc)
    if exc.errno == errorcode.ER_NO_SUCH_TABLE:
        return error(
            "Login setup is incomplete. Run database/add_single_device_login.sql in MySQL Workbench, then restart Flask.",
            503,
        )
    return error(
        "MySQL is not reachable. Start the MySQL service and check DB_HOST, DB_PORT, and the database settings in .env.",
        503,
    )


def make_qr_image(qr_url):
    image_buffer = BytesIO()
    qrcode.make(qr_url).save(image_buffer, format="PNG")
    return "data:image/png;base64," + base64.b64encode(image_buffer.getvalue()).decode("ascii")


def utc_now():
    return datetime.now(timezone.utc).replace(tzinfo=None)


def required_text(data, name, limit=190):
    value = str(data.get(name, "")).strip()
    if not value or len(value) > limit:
        raise ValueError(f"{name.replace('_', ' ').capitalize()} is required.")
    return value


def valid_coordinates(latitude, longitude):
    try:
        latitude = float(latitude)
        longitude = float(longitude)
    except (TypeError, ValueError):
        return None

    if not (-90 <= latitude <= 90 and -180 <= longitude <= 180):
        return None

    return latitude, longitude


def calculate_distance(lat1, lon1, lat2, lon2):
    from math import radians, sin, cos, sqrt, atan2

    earth_radius = 6371000

    lat1, lon1, lat2, lon2 = map(
        radians, [lat1, lon1, lat2, lon2]
    )

    dlat = lat2 - lat1
    dlon = lon2 - lon1

    a = (
        sin(dlat / 2) ** 2
        + cos(lat1) * cos(lat2) * sin(dlon / 2) ** 2
    )

    return earth_radius * 2 * atan2(sqrt(a), sqrt(1 - a))


def course_is_owned(cursor, faculty_id, class_id):
    cursor.execute(
        "SELECT id, name, code, section, room, class_days, start_time, end_time, (SELECT COUNT(DISTINCT ss.student_id) FROM student_sections ss WHERE ss.section=classes.section) AS student_count FROM classes "
        "WHERE id=%s AND faculty_id=%s",
        (class_id, faculty_id),
    )
    return cursor.fetchone()

def get_qr_session(cursor, qr_token):
    try:
        claims = read_qr_token(qr_token)
    except Exception:
        return None, "This QR code is invalid or has expired."

    cursor.execute(
        """SELECT s.id, s.faculty_id, s.class_id, s.subject_id,
          s.starts_at, s.expires_at, s.ended_at,
          s.geofence_latitude, s.geofence_longitude, s.geofence_radius_m,
                  c.name AS class_name, c.code AS class_code,
                  c.section, c.room, b.name AS subject_name, b.code AS subject_code
           FROM attendance_sessions s
           JOIN classes c ON c.id=s.class_id
           JOIN subjects b ON b.id=s.subject_id
           WHERE s.id=%s AND s.class_id=%s AND s.subject_id=%s""",
        (claims.get("session_id"), claims.get("class_id"), claims.get("subject_id")),
    )
    session = cursor.fetchone()
    now = utc_now()
    if not session or session["ended_at"] or session["expires_at"] <= now:
        return None, "This attendance session is no longer active."
    if session["starts_at"] > now:
        return None, "This attendance session has not started yet."
    return session, None


@app.get("/")
@app.get("/login.html")
def login_page():
    return send_from_directory(FRONTEND, "login.html")


@app.get("/faculty/dashboard.html")
def faculty_page():
    response = send_from_directory(FRONTEND / "faculty", "dashboard.html")
    response.headers["Cache-Control"] = "no-store"
    return response


@app.get("/student/register.html")
def student_register_page():
    return send_from_directory(FRONTEND / "student", "register.html")


@app.get("/student/attendance.html")
def student_page():
    return send_from_directory(FRONTEND / "student", "attendance.html")


@app.get("/assets/<path:filename>")
def frontend_asset(filename):
    response = send_from_directory(FRONTEND / "assets", filename)
    response.headers["Cache-Control"] = "no-store"
    return response


@app.get("/api/health")
def health():
    try:
        with database() as (_, cursor):
            cursor.execute("SELECT 1 AS ok")
            cursor.fetchone()
        return jsonify(status="ok")
    except Exception:
        app.logger.exception("Health check failed")
        return error("Database connection failed. Check your .env and MySQL service.", 503)


@app.post("/api/auth/login")
def login():
    data = request.get_json(silent=True) or {}
    identifier = str(data.get("identifier", "")).strip()
    password = str(data.get("password", ""))
    role = str(data.get("role", "")).strip().lower()

    if not identifier or not password or role not in {"faculty", "student"}:
        return error("Enter your college ID, password, and account type.")

    try:
        with database() as (_, cursor):
            cursor.execute(
                """SELECT id, full_name, email, usn, role, password_hash
                   FROM users
                   WHERE is_active=TRUE AND role=%s
                     AND (LOWER(email)=LOWER(%s) OR UPPER(COALESCE(usn,''))=UPPER(%s))
                   LIMIT 1""",
                (role, identifier, identifier),
            )
            user = cursor.fetchone()
    except MySQLError as exc:
        return login_database_error(exc)

    if not user or not verify_password(user["password_hash"], password):
        return error("The sign-in details were not recognized.", 401)

    session_id = str(uuid4())
    access_token = create_access_token(user, session_id)
    try:
        with database() as (_, cursor):
            cursor.execute(
                """INSERT INTO user_login_sessions (user_id,session_id)
                   VALUES (%s,%s)
                   ON DUPLICATE KEY UPDATE session_id=VALUES(session_id), created_at=CURRENT_TIMESTAMP""",
                (user["id"], session_id),
            )
    except MySQLError as exc:
        return login_database_error(exc)

    return jsonify(
        access_token=access_token,
        token_type="Bearer",
        expires_in=28800,
        user={
            "id": user["id"],
            "name": user["full_name"],
            "email": user["email"],
            "usn": user["usn"],
            "role": user["role"],
        },
    )

@app.post("/api/auth/logout")
@auth_required("faculty")
def logout():
    with database() as (_, cursor):
        cursor.execute(
            "DELETE FROM user_login_sessions WHERE user_id=%s AND session_id=%s",
            (g.user["sub"], g.user["sid"]),
        )
    return jsonify(logged_out=True)
@app.get("/api/me")
@auth_required()
def me():
    return jsonify(id=g.user["sub"], name=g.user["name"], role=g.user["role"])


@app.get("/api/faculty/classes")
@auth_required("faculty")
def faculty_classes():
    with database() as (_, cursor):
        cursor.execute(
            """SELECT id, name, code, section, room, class_days, start_time, end_time, (SELECT COUNT(DISTINCT ss.student_id) FROM student_sections ss WHERE ss.section=classes.section) AS student_count
               FROM classes WHERE faculty_id=%s ORDER BY name, section""",
            (g.user["sub"],),
        )
        classes = cursor.fetchall()
        for item in classes:
            cursor.execute(
                """SELECT s.id, s.name, s.code
                   FROM class_subjects cs JOIN subjects s ON s.id=cs.subject_id
                   WHERE cs.class_id=%s ORDER BY s.name""",
                (item["id"],),
            )
            item["subjects"] = cursor.fetchall()
            cursor.execute(
                "SELECT weekday,start_time,end_time FROM class_schedule WHERE class_id=%s ORDER BY FIELD(weekday,'Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday')",
                (item["id"],),
            )
            item["schedule"] = [
                {"weekday": row["weekday"], "start_time": str(row["start_time"]), "end_time": str(row["end_time"])}
                for row in cursor.fetchall()
            ]
            if not item["schedule"] and item["class_days"]:
                item["schedule"] = [
                    {"weekday": day, "start_time": str(item["start_time"]), "end_time": str(item["end_time"])}
                    for day in item["class_days"].split(",")
                    if item["start_time"] and item["end_time"]
                ]
            item["start_time"] = str(item["start_time"]) if item["start_time"] else None
            item["end_time"] = str(item["end_time"]) if item["end_time"] else None
    return jsonify(classes=classes)


@app.post("/api/faculty/classes")
@auth_required("faculty")
def create_class():
    data = request.get_json(silent=True) or {}
    try:
        name = str(data.get("name", "")).strip()[:120]
        code = str(data.get("code", "")).strip().upper()[:32]
        section = required_text(data, "section", 64)
        room = str(data.get("room", "")).strip()[:64]
        allowed_days = {"Monday","Tuesday","Wednesday","Thursday","Friday","Saturday","Sunday"}
        raw_schedule = data.get("schedule")
        schedule = []
        if raw_schedule is None:
            legacy_days = data.get("class_days", [])
            if not isinstance(legacy_days, list) or any(day not in allowed_days for day in legacy_days):
                raise ValueError("Choose valid class days.")
            legacy_start = str(data.get("start_time", "")).strip()
            legacy_end = str(data.get("end_time", "")).strip()
            if bool(legacy_start) != bool(legacy_end):
                raise ValueError("Enter both a start and end time.")
            if legacy_start and legacy_end:
                for day in dict.fromkeys(legacy_days):
                    schedule.append({"weekday": day, "start_time": legacy_start, "end_time": legacy_end})
        else:
            if not isinstance(raw_schedule, list):
                raise ValueError("Enter a weekly schedule.")
            for slot in raw_schedule:
                if not isinstance(slot, dict):
                    raise ValueError("Each schedule entry needs a weekday and times.")
                day = slot.get("weekday")
                start = str(slot.get("start_time", "")).strip()
                end = str(slot.get("end_time", "")).strip()
                if day not in allowed_days or any(item["weekday"] == day for item in schedule):
                    raise ValueError("Choose each weekday at most once.")
                if not start or not end:
                    raise ValueError("Add both a start and end time for every selected day.")
                try:
                    start_value = datetime.strptime(start, "%H:%M")
                    end_value = datetime.strptime(end, "%H:%M")
                except ValueError:
                    raise ValueError("Enter valid class times.")
                if end_value <= start_value:
                    raise ValueError("End time must be later than start time.")
                schedule.append({"weekday": day, "start_time": start, "end_time": end})
        if not schedule:
            raise ValueError("Choose at least one class day and enter its times.")
        class_days = ",".join(item["weekday"] for item in schedule)
        unique_times = {(item["start_time"], item["end_time"]) for item in schedule}
        start_time, end_time = next(iter(unique_times)) if len(unique_times) == 1 else (None, None)
        subject_name = required_text(data, "subject_name", 120)
        name = name or subject_name
        code = code or "".join(ch for ch in name.upper() if ch.isalnum())[:32] or "CLASS"
        subject_code = required_text(data, "subject_code", 32).upper()
    except ValueError as exc:
        return error(str(exc))

    class_id, subject_id = str(uuid4()), str(uuid4())
    try:
        with database() as (_, cursor):
            cursor.execute("SELECT id,name FROM subjects WHERE code=%s", (subject_code,))
            existing_subject = cursor.fetchone()
            if existing_subject and existing_subject["name"].lower() != subject_name.lower():
                return error("That subject code is already assigned to a different subject.", 409)
            if existing_subject:
                subject_id = existing_subject["id"]

            cursor.execute(
                "INSERT INTO classes (id,faculty_id,name,code,section,room,class_days,start_time,end_time) VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s)",
                (class_id, g.user["sub"], name, code, section, room, class_days, start_time, end_time),
            )
            for slot in schedule:
                cursor.execute("INSERT INTO class_schedule (class_id,weekday,start_time,end_time) VALUES (%s,%s,%s,%s)", (class_id, slot["weekday"], slot["start_time"], slot["end_time"]))
            if not existing_subject:
                cursor.execute(
                    "INSERT INTO subjects (id,name,code) VALUES (%s,%s,%s)",
                    (subject_id, subject_name, subject_code),
                )
            cursor.execute(
                "INSERT INTO class_subjects (class_id,subject_id) VALUES (%s,%s)",
                (class_id, subject_id),
            )
    except IntegrityError:
        return error("That subject code already exists. Use a unique subject code.", 409)

    return jsonify(
        id=class_id,
        name=name,
        code=code,
        section=section,
        room=room,
        schedule=schedule,
        subject={"id": subject_id, "name": subject_name, "code": subject_code},
    ), 201


@app.get("/api/public/sections")
def registration_sections():
    with database() as (_, cursor):
        cursor.execute(
            """SELECT DISTINCT c.section
               FROM classes c
               JOIN class_subjects cs ON cs.class_id=c.id
               JOIN users f ON f.id=c.faculty_id AND f.is_active=TRUE
               ORDER BY c.section"""
        )
        sections = cursor.fetchall()
    return jsonify(sections=sections)

@app.post("/api/student/register")
def register_student():
    data = request.get_json(silent=True) or {}
    try:
        full_name = required_text(data, "full_name", 120)
        usn = required_text(data, "usn", 32).upper()
        email = required_text(data, "email", 190).lower()
        password = required_text(data, "password", 256)
        section = required_text(data, "section", 64)
        domain = os.getenv("COLLEGE_EMAIL_DOMAIN", "nmamit.in").strip().lower().lstrip("@")
        if email.count("@") != 1 or not email.endswith("@" + domain):
            return error("Use your college email ending in @" + domain + ".")
        if len(password) < 8:
            return error("Use a password with at least 8 characters.")
    except ValueError as exc:
        return error(str(exc))

    student_id = str(uuid4())
    try:
        with database() as (_, cursor):
            cursor.execute(
                """SELECT COUNT(DISTINCT c.id) AS class_count
                   FROM classes c
                   JOIN users f ON f.id=c.faculty_id AND f.is_active=TRUE
                   JOIN class_subjects cs ON cs.class_id=c.id
                   WHERE c.section=%s""",
                (section,),
            )
            class_count = int(cursor.fetchone()["class_count"])
            if not class_count:
                return error("Choose an available section from the list.", 400)
            cursor.execute(
                """INSERT INTO users (id,full_name,email,usn,password_hash,role)
                   VALUES (%s,%s,%s,%s,%s,'student')""",
                (student_id, full_name, email, usn, hash_password(password)),
            )
            cursor.execute(
                "INSERT INTO student_sections (student_id,section) VALUES (%s,%s)",
                (student_id, section),
            )
    except IntegrityError:
        return error("That USN or college email already has an account. Sign in instead.", 409)

    return jsonify(
        id=student_id,
        full_name=full_name,
        usn=usn,
        email=email,
        section=section,
        enrolled_classes=class_count,
        message="Account created and enrolled in all classes for the selected section.",
    ), 201

@app.post("/api/sessions")
@auth_required("faculty")
def start_session():
    data = request.get_json(silent=True) or {}

    class_id = str(data.get("class_id", "")).strip()
    subject_id = str(data.get("subject_id", "")).strip()

    coordinates = valid_coordinates(
        data.get("latitude"),
        data.get("longitude")
    )

    if coordinates is None:
        return error(
            "Faculty location is required. Please enable GPS and try again."
        )

    latitude, longitude = coordinates

    if not class_id or not subject_id:
        return error("Choose a class and subject.")

    session_id = str(uuid4())
    now = utc_now()
    expires = now + timedelta(seconds=SESSION_SECONDS)

    with database() as (_, cursor):
        if not course_is_owned(cursor, g.user["sub"], class_id):
            return error("Class not found.", 404)

        cursor.execute(
            """SELECT 1 FROM class_subjects
               WHERE class_id=%s AND subject_id=%s""",
            (class_id, subject_id),
        )

        if not cursor.fetchone():
            return error("That subject is not assigned to this class.", 400)

        cursor.execute(
            """UPDATE attendance_sessions SET ended_at=%s
               WHERE faculty_id=%s
               AND ended_at IS NULL
               AND expires_at>%s""",
            (now, g.user["sub"], now),
        )

        cursor.execute(
            """INSERT INTO attendance_sessions
               (id, faculty_id, class_id, subject_id,
                starts_at, expires_at,
                geofence_latitude, geofence_longitude,
                geofence_radius_m)
               VALUES (%s,%s,%s,%s,%s,%s,%s,%s,100)""",
            (
                session_id,
                g.user["sub"],
                class_id,
                subject_id,
                now,
                expires,
                latitude,
                longitude,
            ),
        )

    qr_token = create_qr_token(session_id, class_id, subject_id)

    public_base = os.getenv("PUBLIC_BASE_URL", "").rstrip("/")
    page = (
        public_base + url_for("student_page")
        if public_base
        else url_for("student_page", _external=True)
    )

    qr_url = page + "?" + urlencode({"qr": qr_token})
    qr_data_url = make_qr_image(qr_url)

    return jsonify(
        session_id=session_id,
        class_id=class_id,
        subject_id=subject_id,
        starts_at=now.isoformat() + "Z",
        expires_at=expires.isoformat() + "Z",
        qr_image=qr_data_url,
        qr_url=qr_url,
        duration_seconds=SESSION_SECONDS,
    ), 201


@app.post("/api/sessions/<session_id>/qr")
@auth_required("faculty")
def refresh_session_qr(session_id):
    now = utc_now()
    with database() as (_, cursor):
        cursor.execute(
            """SELECT id,class_id,subject_id FROM attendance_sessions
               WHERE id=%s AND faculty_id=%s AND ended_at IS NULL AND expires_at>%s""",
            (session_id, g.user["sub"], now),
        )
        active_session = cursor.fetchone()
        if not active_session:
            return error("Active attendance session not found.", 404)

    qr_token = create_qr_token(
        active_session["id"], active_session["class_id"], active_session["subject_id"]
    )
    public_base = os.getenv("PUBLIC_BASE_URL", "").rstrip("/")
    page = public_base + url_for("student_page") if public_base else url_for("student_page", _external=True)
    qr_url = page + "?" + urlencode({"qr": qr_token})
    return jsonify(
        session_id=session_id,
        qr_image=make_qr_image(qr_url),
        qr_url=qr_url,
    )

@app.post("/api/sessions/<session_id>/end")
@auth_required("faculty")
def end_session(session_id):
    with database() as (connection, cursor):
        cursor.execute(
            """UPDATE attendance_sessions SET ended_at=%s
               WHERE id=%s AND faculty_id=%s AND ended_at IS NULL""",
            (utc_now(), session_id, g.user["sub"]),
        )
        if cursor.rowcount != 1:
            return error("Active session not found.", 404)
    return jsonify(ended=True)


@app.get("/api/attendance/session-info")
def attendance_session_info():
    token = request.args.get("qr", "")
    if not token:
        return error("QR token is missing.")
    with database() as (_, cursor):
        session, issue = get_qr_session(cursor, token)
    if issue:
        return error(issue, 410)
    return jsonify(
        session_id=session["id"],
        class_id=session["class_id"],
        class_name=session["class_name"],
        class_code=session["class_code"],
        section=session["section"],
        room=session["room"],
        subject=session["subject_name"],
        subject_code=session["subject_code"],
        expires_at=session["expires_at"].isoformat() + "Z",
    )


@app.post("/api/attendance/submit")
@auth_required("student")
def submit_attendance():
    data = request.get_json(silent=True) or {}

    token = str(data.get("qr_token", ""))
    device_id = str(data.get("device_id", "")).strip()

    student_coordinates = valid_coordinates(
        data.get("latitude"),
        data.get("longitude")
    )

    if student_coordinates is None:
        return error(
            "Student location is required. Please enable location access."
        )

    student_latitude, student_longitude = student_coordinates

    if not device_id or len(device_id) != 36:
        return error("Invalid device ID.", 400)

    with database() as (_, cursor):
        session, issue = get_qr_session(cursor, token)

        if issue:
            return error(issue, 410)

        if (
            session["geofence_latitude"] is None
            or session["geofence_longitude"] is None
        ):
            return error(
                "This session has no saved classroom location. "
                "Please ask your faculty to start a new session.",
                400
            )

        student_id = g.user["sub"]

        cursor.execute(
            """SELECT 1 FROM student_sections ss
               JOIN classes c ON c.section=ss.section
               JOIN class_subjects cs ON cs.class_id=c.id
               WHERE ss.student_id=%s
               AND c.id=%s
               AND cs.subject_id=%s""",
            (student_id, session["class_id"], session["subject_id"]),
        )

        if not cursor.fetchone():
            return error(
                "You are not enrolled in this class and subject.",
                403
            )

        distance = calculate_distance(
            float(session["geofence_latitude"]),
            float(session["geofence_longitude"]),
            student_latitude,
            student_longitude
        )

        if distance > float(session["geofence_radius_m"]):
            return error(
                f"You are outside the classroom attendance area. "
                f"Distance: {round(distance)} metres.",
                403
            )

        cursor.execute(
            """SELECT id FROM attendance_records
               WHERE session_id=%s AND student_id=%s""",
            (session["id"], student_id),
        )

        if cursor.fetchone():
            return error(
                "Attendance was already submitted for this session.",
                409
            )

        record_id = str(uuid4())

        try:
            cursor.execute(
                """INSERT INTO attendance_records
                   (id, session_id, class_id, subject_id,
                    student_id, device_id, status, review_status)
                   VALUES (%s,%s,%s,%s,%s,%s,'verified','not_required')""",
                (
                    record_id,
                    session["id"],
                    session["class_id"],
                    session["subject_id"],
                    student_id,
                    device_id,
                ),
            )

        except IntegrityError:
            return error(
                "This student or device has already submitted attendance "
                "for this session.",
                409
            )

    return jsonify(
        attendance_id=record_id,
        status="present",
        message="Attendance submitted and marked present.",
    ), 201


@app.get("/api/faculty/classes/<class_id>/students")
@auth_required("faculty")
def class_students(class_id):
    band = request.args.get("filter", "all")
    bands = {"all", "above85", "75to85", "below75", "below85"}
    if band not in bands:
        return error("Unknown attendance filter.")

    with database() as (_, cursor):
        if not course_is_owned(cursor, g.user["sub"], class_id):
            return error("Class not found.", 404)
        cursor.execute(
            """SELECT u.id,u.full_name,u.usn,u.email,
                      (SELECT GROUP_CONCAT(DISTINCT CONCAT(b.name,' (',b.code,')') ORDER BY b.name SEPARATOR ', ')
                       FROM class_subjects cs JOIN subjects b ON b.id=cs.subject_id
                       WHERE cs.class_id=c.id) AS subject_list,
                      COUNT(DISTINCT s.id) AS session_count,
                      COUNT(DISTINCT CASE
                        WHEN r.status='verified' OR
                             (r.status='suspicious' AND r.review_status='approved')
                        THEN s.id END) AS attended_count,
                      MAX(r.submitted_at) AS last_submission
               FROM student_sections ss
               JOIN users u ON u.id=ss.student_id
               JOIN classes c ON c.section=ss.section AND c.id=%s
               LEFT JOIN attendance_sessions s
                 ON s.class_id=c.id AND (s.ended_at IS NOT NULL OR s.expires_at<=UTC_TIMESTAMP())
               LEFT JOIN attendance_records r
                 ON r.session_id=s.id AND r.student_id=u.id
               GROUP BY u.id,u.full_name,u.usn,u.email
               ORDER BY u.usn, u.full_name""",
            (class_id,),
        )
        rows = cursor.fetchall()

    students = []
    for row in rows:
        count = int(row["session_count"] or 0)
        attended = int(row["attended_count"] or 0)
        pct = round(attended * 100 / count) if count else 0
        keep = (
            band == "all"
            or band == "above85" and pct > 85
            or band == "75to85" and 75 <= pct <= 85
            or band == "below75" and pct < 75
            or band == "below85" and pct < 85
        )
        if keep:
            students.append({
                "id": row["id"],
                "full_name": row["full_name"],
                "usn": row["usn"],
                "email": row["email"],
                "subjects": row["subject_list"] or "â€”",
                "attendance_percent": pct,
                "attended_sessions": attended,
                "total_sessions": count,
                "last_submission": row["last_submission"].isoformat() if row["last_submission"] else None,
            })
    return jsonify(students=students)


@app.get("/api/faculty/attendance")
@auth_required("faculty")
def faculty_attendance():
    class_id = request.args.get("class_id", "").strip()
    selected_date = request.args.get("date", "").strip()
    subject_id = request.args.get("subject_id", "").strip()
    if not class_id or not selected_date:
        return error("Choose a class.")
    try:
        day = date.fromisoformat(selected_date)
    except ValueError:
        return error("Choose a valid attendance date.")
    local_zone = timezone(timedelta(hours=5, minutes=30))
    start = datetime.combine(day, time.min, local_zone).astimezone(timezone.utc).replace(tzinfo=None)
    end = datetime.combine(day + timedelta(days=1), time.min, local_zone).astimezone(timezone.utc).replace(tzinfo=None)
    with database() as (_, cursor):
        course = course_is_owned(cursor, g.user["sub"], class_id)
        if not course:
            return error("Class not found.", 404)
        if subject_id:
            cursor.execute(
                "SELECT 1 FROM class_subjects WHERE class_id=%s AND subject_id=%s",
                (class_id, subject_id),
            )
            if not cursor.fetchone():
                return error("That subject is not assigned to this class.", 400)
        subject_clause = " AND s.subject_id=%s" if subject_id else ""
        cursor.execute(
            """SELECT s.id,s.subject_id,b.name AS subject_name,s.starts_at
               FROM attendance_sessions s JOIN subjects b ON b.id=s.subject_id
               WHERE s.class_id=%s AND s.starts_at >= %s AND s.starts_at < %s
                 AND (s.ended_at IS NOT NULL OR s.expires_at<=UTC_TIMESTAMP())""" + subject_clause +
            " ORDER BY s.starts_at,b.name",
            (class_id, start, end, subject_id) if subject_id else (class_id, start, end),
        )
        sessions = cursor.fetchall()
        rows = []
        if sessions:
            cursor.execute(
                """SELECT u.id,u.full_name,u.usn,
                          CASE WHEN COUNT(r.id)>0 THEN 'present' ELSE 'absent' END AS attendance_status,
                          MAX(r.submitted_at) AS submitted_at
                   FROM classes c
                   JOIN student_sections ss ON ss.section=c.section
                   JOIN users u ON u.id=ss.student_id AND u.role='student' AND u.is_active=TRUE
                   LEFT JOIN attendance_sessions s
                     ON s.class_id=c.id AND s.starts_at >= %s AND s.starts_at < %s
                    AND (s.ended_at IS NOT NULL OR s.expires_at<=UTC_TIMESTAMP())""" + subject_clause +
                """ LEFT JOIN attendance_records r
                     ON r.session_id=s.id AND r.student_id=u.id
                   WHERE c.id=%s
                   GROUP BY u.id,u.full_name,u.usn
                   ORDER BY u.usn,u.full_name""",
                (start, end, subject_id, class_id) if subject_id else (start, end, class_id),
            )
            rows = cursor.fetchall()
    for row in rows:
        row["submitted_at"] = row["submitted_at"].isoformat() + "Z" if row["submitted_at"] else None
    return jsonify(
        date=selected_date,
        sessions=[{
            "id": row["id"],
            "subject_id": row["subject_id"],
            "subject_name": row["subject_name"],
            "starts_at": row["starts_at"].isoformat() + "Z",
        } for row in sessions],
        records=rows,
    )


@app.get("/api/faculty/sessions/<session_id>/attendance")
@auth_required("faculty")
def session_attendance(session_id):
    with database() as (_, cursor):
        cursor.execute(
            "SELECT id,class_id,faculty_id FROM attendance_sessions WHERE id=%s AND faculty_id=%s",
            (session_id, g.user["sub"]),
        )
        session_row = cursor.fetchone()
        if not session_row:
            return error("Attendance session not found.", 404)
        cursor.execute(
            """SELECT r.id,r.status,r.submitted_at,
                      u.full_name,u.usn
               FROM attendance_records r
               JOIN users u ON u.id=r.student_id
               WHERE r.session_id=%s
               ORDER BY r.submitted_at ASC""",
            (session_id,),
        )
        rows = cursor.fetchall()
    for row in rows:
        row["submitted_at"] = row["submitted_at"].isoformat() + "Z"
    return jsonify(records=rows, class_id=session_row["class_id"])


@app.get("/api/faculty/reports/<class_id>")
@auth_required("faculty")
def class_report(class_id):
    with database() as (_, cursor):
        course = course_is_owned(cursor, g.user["sub"], class_id)
        if not course:
            return error("Class not found.", 404)
        cursor.execute(
            "SELECT COUNT(*) AS count FROM student_sections WHERE section=%s",
            (course["section"],),
        )
        enrolled = cursor.fetchone()["count"]
        cursor.execute(
            """SELECT COUNT(DISTINCT id) AS count FROM attendance_sessions
               WHERE class_id=%s AND (ended_at IS NOT NULL OR expires_at<=UTC_TIMESTAMP())""",
            (class_id,),
        )
        sessions = cursor.fetchone()["count"]
        cursor.execute(
            """SELECT COUNT(*) AS count FROM attendance_records
               WHERE class_id=%s AND (status='verified' OR review_status='approved')""",
            (class_id,),
        )
        attended = cursor.fetchone()["count"]
    return jsonify(
        class_id=class_id,
        class_name=course["name"],
        enrolled_students=enrolled,
        completed_sessions=sessions,
        verified_attendance_records=attended,
        attendance_percent=round(attended * 100 / (enrolled * sessions)) if enrolled and sessions else 0,
    )


@app.get("/api/student/attendance")
@auth_required("student")
def student_attendance_history():
    with database() as (_, cursor):
        cursor.execute(
            """SELECT r.status,r.submitted_at,
                      c.name AS class_name,b.name AS subject_name
               FROM attendance_records r
               JOIN classes c ON c.id=r.class_id
               JOIN subjects b ON b.id=r.subject_id
               WHERE r.student_id=%s ORDER BY r.submitted_at DESC""",
            (g.user["sub"],),
        )
        rows = cursor.fetchall()
    for row in rows:
        row["submitted_at"] = row["submitted_at"].isoformat() + "Z"
    return jsonify(records=rows)


@app.errorhandler(HTTPException)
def http_error(exc):
    return jsonify(error=exc.description), exc.code


@app.errorhandler(Exception)
def unexpected_error(exc):
    app.logger.exception("Unexpected backend error", exc_info=exc)
    return error("The server could not complete that request.", 500)


if __name__ == "__main__":
    app.run(
        host=os.getenv("HOST", "127.0.0.1"),
        port=int(os.getenv("PORT", "5000")),
        debug=os.getenv("FLASK_DEBUG") == "1",
    )


























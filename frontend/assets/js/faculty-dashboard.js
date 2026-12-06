/* NMAMIT ATTENDANCE PORTAL - faculty data and API access */
let courses = [];
let students = [];
let view = "overview";
let selected = "";
let filter = "all";
let query = "";
let selectedSubjectId = "";
let dateAttendance = { key:"", rows:[], sessions:[], status:"all", subjectId:"", loading:false, error:"" };
let toastTimer;
let session = null;
let sessionCountdownTimer = null;
let qrRefreshTimer = null;
let liveAttendanceTimer = null;
let liveAttendanceBusy = false;
let qrRefreshBusy = false;
const stored = {};
const root = document.querySelector("#view");
const API_TOKEN = sessionStorage.getItem("nmamit-access-token");
const currentUser = JSON.parse(sessionStorage.getItem("nmamit-user") || "{}");

async function api(path, options = {}) {
    const response = await fetch(path, {
        ...options,
        headers: { "Content-Type":"application/json", ...(API_TOKEN ? { Authorization:"Bearer " + API_TOKEN } : {}), ...(options.headers || {}) }
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
        if (response.status === 401 && String(result.error || "").includes("another device")) {
            sessionStorage.removeItem("nmamit-access-token");
            sessionStorage.removeItem("nmamit-user");
            location.replace("/login.html?reason=single-device");
            throw new Error(result.error);
        }
        throw new Error(result.error || "Request failed.");
    }
    return result;
}

async function loadPortalData() {
    if (!API_TOKEN) { location.replace("/login.html"); return; }
    try {
        const result = await api("/api/faculty/classes");
        courses = result.classes.map(c => {
            const schedule = c.schedule || [];
            const today = new Intl.DateTimeFormat("en", { weekday:"long" }).format(new Date());
            const todaySlot = schedule.find(slot => slot.weekday === today);
            return { id:c.id, name:c.name, code:c.code, section:c.section, room:c.room, schedule:schedule, time:todaySlot ? todaySlot.start_time.slice(0,5) + "–" + todaySlot.end_time.slice(0,5) : "No class scheduled today", days:schedule.map(slot => slot.weekday).join(","), enrolled:Number(c.student_count || 0), subjects:c.subjects || [] };
        });
        selected = courses.some(c => c.id === selected) ? selected : (courses[0]?.id || "");
        students = [];
        for (const c of courses) {
            const rosterResult = await api("/api/faculty/classes/" + c.id + "/students");
            students.push(...rosterResult.students.map(st => ({ id:st.id, name:st.full_name, usn:st.usn, subjects:st.subjects, course:c.id, pct:Number(st.attendance_percent), status:"Present", attended:st.attended_sessions, total:st.total_sessions })));
        }
        const name = currentUser.name || "Faculty";
        document.querySelectorAll(".user b, .topuser b").forEach(el => el.textContent = name);
        render();
    } catch (error) { notify(error.message); }
}

function todaysCourses() {
    const day = new Intl.DateTimeFormat("en", { weekday:"long" }).format(new Date());
    return courses.filter(c => !c.days || !c.days.trim() || c.days.split(",").includes(day));
}
// Find a course using its ID
const courseById = id =>
    courses.find(c => c.id === id);


// Get students belonging to a particular course
const roster = id =>
    students
        .filter(s => s.course === id)
        .sort((a, b) => String(a.usn || "").localeCompare(String(b.usn || ""), undefined, { numeric:true, sensitivity:"base" }))
        .map(s => ({
            ...s,
            status: stored[s.id] || "Present"
        }));


// Display toast notifications
function notify(msg) {
    const t = document.querySelector("#toast");

    t.textContent = msg;
    t.classList.add("show");

    clearTimeout(toastTimer);

    toastTimer = setTimeout(() => {
        t.classList.remove("show");
    }, 2400);
}


// Navigate between dashboard views
function go(name) {
    view = name;
    location.hash = name;
    render();
}


/* =========================================
   5. NAVIGATION MANAGEMENT
========================================= */

// Update active navigation item and breadcrumb
function nav() {
    document.querySelectorAll("[data-view]").forEach(a => {

        a.classList.toggle(
            "active",
            a.dataset.view === view
        );

        a.onclick = e => {
            e.preventDefault();

            go(a.dataset.view);
            closeMenu();
        };

    });

    document.querySelector("#crumb").textContent = ({
        overview: "Overview",
        classes: "My classes",
        attendance: "Attendance",
        sessions: "QR sessions",
        students: "Students",
        reports: "Reports"
    })[view] || "Overview";
}


// Close mobile navigation
function closeMenu() {
    document.querySelector("#sidebar").classList.remove("open");

    document.querySelector("#shade").classList.remove("visible");

    document.querySelector("#menu").setAttribute(
        "aria-expanded",
        "false"
    );
}


/* =========================================
   6. REUSABLE PAGE HEADER
========================================= */

function header(title, sub, action = "") {

    return `
        <div class="page-head">
            <div>
                <p class="eyebrow">FACULTY WORKSPACE</p>
                <h1>${title}</h1>
                <p>${sub}</p>
            </div>
            ${action}
        </div>
    `;
}


/* =========================================
   7. CLASS CARDS
========================================= */

function classCards(list = todaysCourses(), todayOnly = true) {
    return `
        <div class="class-list">
            ${list.map(c => {
                const timing = todayOnly ? c.time : (c.schedule && c.schedule.length ? c.schedule.map(slot => slot.weekday.slice(0,3) + " " + slot.start_time.slice(0,5) + "–" + slot.end_time.slice(0,5)).join(" · ") : "Schedule not set");
                return `
                <article class="class-card">
                    <div class="class-time">${timing}</div>
                    <div class="class-info"><h3>${c.name}</h3><p>${c.section} · ${c.room} · ${c.enrolled} students</p></div>
                    <div class="class-actions">
                        <span class="tag next">SCHEDULED</span>
                        <button class="button" data-attendance="${c.id}">View attendance</button>
                        <button class="button primary" data-start="${c.id}">Start attendance</button>
                    </div>
                </article>`;
            }).join("")}
        </div>
    `;
}
/* =========================================
   8. OVERVIEW DASHBOARD
========================================= */

function overview() {

    const today = new Intl.DateTimeFormat("en", {
        weekday: "long",
        day: "2-digit",
        month: "long",
        year: "numeric"
    })
        .format(new Date())
        .toUpperCase();

    return `
        <div class="page-head">

            <div>
                <p class="eyebrow">${today}</p>

                <h1>Today’s classes</h1>

                <p>
                    Choose a class to review attendance
                    or open its QR session.
                </p>
            </div>

            <button
                class="button"
                data-view-link="classes"
            >
                All classes
            </button>

        </div>


        <section class="stats">

            <article class="stat">
                <label>CLASSES TODAY</label>
                <strong>${todaysCourses().length} <small>classes</small></strong>
                <p>Across your schedule</p>
            </article>

            <article class="stat">
                <label>ACTIVE QR SESSION</label><strong>${session?.active ? "1" : "0"} <small>active</small></strong><p>Open attendance submissions</p>
            </article>

            <article class="stat">
                <label>CLASSES ASSIGNED</label><strong>${courses.length} <small>classes</small></strong><p>Listed in your timetable</p>
            </article>

        </section>


        <div class="section-title">

            <div>
                <h2>Class schedule</h2>
                <p>Your scheduled classes for today</p>
            </div>

        </div>

        ${classCards()}
    `;
}


/* =========================================
   9. MY CLASSES VIEW
========================================= */

function classesView() {
    const weeklySchedule = ["Monday","Tuesday","Wednesday","Thursday","Friday","Saturday","Sunday"].map(day => '<label class="schedule-day"><input type="checkbox" name="weekday" value="' + day + '"><span class="schedule-weekday">' + day + '</span><input type="time" name="start-' + day + '" aria-label="' + day + ' start time"><span class="schedule-to">to</span><input type="time" name="end-' + day + '" aria-label="' + day + ' end time"></label>').join('');
    const sectionOptions = [...new Set(courses.map(c => c.section))].sort((a,b) => a.localeCompare(b, undefined, {numeric:true, sensitivity:"base"})).map(section => '<option value="' + escapeHtml(section) + '"></option>').join('');
    const classSetup = [
        '<section class="setup-card">',
        '<div class="setup-heading"><span class="setup-step">01</span><div><h2>Add a subject for a section</h2><p>Choose a section and enter the subject and its schedule.</p></div></div>',
        '<form id="class-create-form" class="setup-form">',
        '<label class="setup-field">Section<input name="section" list="section-options" required maxlength="64" placeholder="Choose or enter a section"><datalist id="section-options">' + sectionOptions + '</datalist><small>Students registered in this section will appear in your roster automatically.</small></label>',
        '<label class="setup-field">Room<input name="room" maxlength="64" placeholder="Room 204"></label>',
        '<fieldset class="setup-schedule"><legend>Weekly schedule</legend><p>Select each day this class meets and enter the time for each selected day.</p><div class="weekly-grid">' + weeklySchedule + '</div></fieldset>',
        '<label class="setup-field">Subject name<input name="subject_name" required maxlength="120" placeholder="Data Structures"></label>',
        '<label class="setup-field">Subject code<input name="subject_code" required maxlength="32" placeholder="CS302"></label>',
        '<div class="setup-submit"><span>Each subject gets its own class schedule; the selected section roster is shared automatically.</span><button class="button primary" type="submit">Add subject</button></div>',
        '</form></section>'
    ].join('');
    return header('My classes', 'Add a subject to a section and manage its schedule.') + classSetup + (courses.length ? '<section class="section-title"><div><h2>Classes you teach</h2><p>' + courses.length + ' subject' + (courses.length === 1 ? '' : 's') + ' across your sections</p></div></section>' + classCards(courses, false) : '');
}
/* =========================================
   10. STUDENT FILTERING
========================================= */

function filterStudents(list) {

    return list.filter(s => {

        const match =
            s.name.toLowerCase().includes(query.toLowerCase()) ||
            s.usn.toLowerCase().includes(query.toLowerCase());

        const f = filter;

        return (
            match &&
            (
                f === "all" ||
                (f === "above85" && s.pct > 85) ||
                (f === "75to85" && s.pct >= 75 && s.pct <= 85) ||
                (f === "below75" && s.pct < 75) ||
                (f === "below85" && s.pct < 85)
            )
        );

    });
}


/* =========================================
   11. STUDENT ATTENDANCE TABLE
========================================= */

function rosterTable(list, actions = true) {
    const rows = filterStudents([...list].sort((a, b) => String(a.usn || "").localeCompare(String(b.usn || ""), undefined, { numeric:true, sensitivity:"base" })));

    return rows.length
        ? `
            <div class="table-wrap">

                <table>

                    <thead>
                        <tr>
                            <th>STUDENT</th>
                            <th>USN</th>
                            <th>SUBJECT</th>
                            <th>ATTENDANCE</th>
                            <th>CLASSES ATTENDED</th>
                            <th>STATUS</th>

                            ${actions ? "<th>ACTION</th>" : ""}
                        </tr>
                    </thead>

                    <tbody>

                        ${rows.map(s => `
                            <tr>

                                <td>
                                    <strong>${s.name}</strong>
                                </td>

                                <td>${s.usn}</td>
                                <td>${s.subjects || "—"}</td>

                                <td>
                                    <span class="pct ${
                                        s.pct > 85
                                            ? "high"
                                            : s.pct >= 75
                                                ? "mid"
                                                : "low"
                                    }">
                                        ${s.pct}%
                                    </span>
                                </td>

                                <td>
                                    ${s.attended || 0} / ${s.total || 0}
                                </td>

                                <td>
                                    <span class="pill ${
                                        s.status === "Absent" ? "absent" : ""
                                    }">
                                        ${s.status}
                                    </span>
                                </td>

                                ${
                                    actions
                                        ? `
                                            <td>
                                                <button
                                                    class="button"
                                                    data-mark="${s.id}"
                                                    data-status="${
                                                        s.status === "Present"
                                                            ? "Absent"
                                                            : "Present"
                                                    }"
                                                >
                                                    Mark ${
                                                        s.status === "Present"
                                                            ? "absent"
                                                            : "present"
                                                    }
                                                </button>
                                            </td>
                                        `
                                        : ""
                                }

                            </tr>
                        `).join("")}

                    </tbody>

                </table>

            </div>
        `
        : `
            <div class="empty">
                No students match this filter.
            </div>
        `;
}


/* =========================================
   12. ATTENDANCE FILTER BUTTONS
========================================= */

function filters() {

    return `
        <div class="filter-row">

            ${[
                ["all", "All"],
                ["above85", "Above 85%"],
                ["75to85", "75–85%"],
                ["below75", "Below 75%"],
                ["below85", "Below 85%"]
            ].map(x => `
                <button
                    class="filter ${filter === x[0] ? "active" : ""}"
                    data-filter="${x[0]}"
                >
                    ${x[1]}
                </button>
            `).join("")}

        </div>
    `;
}


/* =========================================
   13. CLASS SELECTION DROPDOWN
========================================= */

function classSelect() {

    return `
        <select class="select" id="class-select">

            ${courses.map(c => `
                <option
                    value="${c.id}"
                    ${selected === c.id ? "selected" : ""}
                >
                    ${c.name} · ${c.section}
                </option>
            `).join("")}

        </select>
    `;
}


/* =========================================
   14. ATTENDANCE VIEW
========================================= */

function attendance() {
    const c = courseById(selected);
    return (
        header(
            "Class attendance",
            "Choose a date to see who was present and absent."
        ) +

        `
            <section class="panel">

                <div class="title">

                    <div>
                        <h2>${c.name}</h2>
                        <p>
                            ${c.section} · ${c.room}
                        </p>
                    </div>

                    ${classSelect()}

                </div>


                <div class="attendance-date-toolbar">
                    <label class="setup-field">Attendance date<input type="date" id="attendance-date" value="${localDateValue()}"></label>
                    <label class="setup-field">Subject<select id="attendance-subject" class="select">${subjectOptions(c, dateAttendance.subjectId)}</select></label>
                    <input class="search" id="search" placeholder="Search student name or USN" value="${query}">
                </div>
                <div class="filter-row date-status-filters">${[["all","All"],["present","Present"],["absent","Absent"]].map(([value,label]) => '<button class="filter ' + (dateAttendance.status === value ? 'active' : '') + '" data-date-status="' + value + '">' + label + '</button>').join('')}</div>
                <div id="date-attendance-results"><div class="empty">Loading attendance…</div></div>

            </section>
        `
    );
}

async function loadDateAttendance(force = false) {
    const dateInput = document.querySelector("#attendance-date");
    const subjectInput = document.querySelector("#attendance-subject");
    const container = document.querySelector("#date-attendance-results");
    const c = courseById(selected);
    if (!dateInput || !subjectInput || !container || !c) return;
    const dateValue = dateInput.value || localDateValue();
    const subjectId = subjectInput.value;
    dateAttendance.subjectId = subjectId;
    const key = [selected, dateValue, subjectId].join("|");
    if (!force && (dateAttendance.key === key || dateAttendance.loading)) {
        drawDateAttendance();
        return;
    }
    dateAttendance.key = key;
    dateAttendance.loading = true;
    dateAttendance.error = "";
    container.innerHTML = '<div class="empty">Loading attendance for ' + escapeHtml(dateValue) + '…</div>';
    try {
        const params = new URLSearchParams({ class_id:selected, date:dateValue, subject_id:subjectId });
        const result = await api("/api/faculty/attendance?" + params.toString());
        dateAttendance.rows = result.records || [];
        dateAttendance.sessions = result.sessions || [];
    } catch (error) {
        dateAttendance.rows = [];
        dateAttendance.sessions = [];
        dateAttendance.error = error.message;
    } finally {
        dateAttendance.loading = false;
        drawDateAttendance();
    }
}

function drawDateAttendance() {
    const container = document.querySelector("#date-attendance-results");
    if (!container) return;
    if (dateAttendance.loading) return;
    if (dateAttendance.error) {
        container.innerHTML = '<div class="empty">' + escapeHtml(dateAttendance.error) + '</div>';
        return;
    }
    if (!dateAttendance.sessions.length) {
        container.innerHTML = '<div class="empty">No attendance session was held for this subject on the selected date.</div>';
        return;
    }
    const filtered = dateAttendance.rows.filter(row => {
        const statusMatch = dateAttendance.status === "all" || row.attendance_status === dateAttendance.status;
        const searchMatch = !query || (row.full_name || "").toLowerCase().includes(query.toLowerCase()) || (row.usn || "").toLowerCase().includes(query.toLowerCase());
        return statusMatch && searchMatch;
    });
    const present = dateAttendance.rows.filter(row => row.attendance_status === "present").length;
    const absent = dateAttendance.rows.length - present;
    const sessionSummary = dateAttendance.sessions.map(item => escapeHtml(item.subject_name) + " · " + escapeHtml(new Date(item.starts_at).toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"}))).join("<br>");
    container.innerHTML = '<div class="date-attendance-summary"><div><strong>' + present + '</strong><span>Present</span></div><div><strong>' + absent + '</strong><span>Absent</span></div><p><b>Sessions</b><br>' + sessionSummary + '</p></div>' +
        (filtered.length ? '<div class="table-wrap"><table><thead><tr><th>USN</th><th>Student</th><th>Status</th><th>Submitted</th></tr></thead><tbody>' + filtered.map(row => '<tr><td><strong>' + escapeHtml(row.usn || "—") + '</strong></td><td>' + escapeHtml(row.full_name) + '</td><td><span class="pill ' + (row.attendance_status === "absent" ? "absent" : "") + '">' + (row.attendance_status === "present" ? "Present" : "Absent") + '</span></td><td>' + (row.submitted_at ? escapeHtml(new Date(row.submitted_at).toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"})) : "—") + '</td></tr>').join("") + '</tbody></table></div>' : '<div class="empty">No students match this filter.</div>');
}


/* =========================================
   15. STUDENT DIRECTORY
========================================= */

function studentsView() {

    return (
        header(
            "Students",
            "Find students across your classes and filter by attendance percentage."
        ) +

        `
            <section class="panel">

                <div class="title">

                    <div>
                        <h2>Student directory</h2>
                        <p>
                            ${students.length} student records
                            across ${courses.length} classes
                        </p>
                    </div>

                    ${classSelectForAll()}

                </div>


                <div class="toolbar">

                    <input
                        class="search"
                        id="search"
                        placeholder="Search student name or USN"
                        value="${query}"
                    >

                    ${filters()}

                </div>

                ${
                    rosterTable(
                        selected === "all"
                            ? students
                            : students.filter(s => s.course === selected),
                        false
                    )
                }

            </section>
        `
    );
}


// Class dropdown with an All Classes option
function classSelectForAll() {

    return `
        <select class="select" id="class-select">

            <option
                value="all"
                ${selected === "all" ? "selected" : ""}
            >
                All classes
            </option>

            ${courses.map(c => `
                <option
                    value="${c.id}"
                    ${selected === c.id ? "selected" : ""}
                >
                    ${c.name} · ${c.section}
                </option>
            `).join("")}

        </select>
    `;
}

function subjectOptions(course, chosen = "") {
    const subjects = course?.subjects || [];
    return subjects.map(subject => '<option value="' + escapeHtml(subject.id) + '" ' + ((chosen || subjects[0]?.id) === subject.id ? 'selected' : '') + '>' + escapeHtml(subject.name + ' (' + subject.code + ')') + '</option>').join("");
}

function localDateValue() {
    const now = new Date();
    return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}


/* =========================================
   16. QR SESSION VIEW
========================================= */

function sessions() {
    const c = courseById(selected);
    const isCurrent = session?.course === c.id;
    const isActive = isCurrent && session.active;
    const status = isActive ? "Active" : isCurrent ? "Closed" : "Not started";
    const countdown = isActive ? "02:00" : isCurrent ? "Closed" : "—";
    const tokenText = isActive ? "Server-created QR · refreshes every 10 seconds" : "— — — — — —";
    const startText = isActive ? "Restart 2-minute session" : "Generate QR session";
    const endButton = isActive ? '<button class="button" id="end-session">End session</button>' : "";
    return header("QR attendance session", "Generate one server-created QR code for a two-minute class session.") + [
            '<section class="panel"><div class="title"><div><h2>Session setup</h2><p>Select the class and subject for this attendance session.</p></div>',
        classSelect(),
        '<label class="session-subject-field">Subject<select class="select" id="session-subject">' + subjectOptions(c, isCurrent ? session.subjectId : selectedSubjectId) + '</select></label>',
        '</div><div class="session-grid"><div class="qr-box"><div id="qrcode"><span class="empty">Start a session to generate its QR code.</span></div></div>',
        '<div class="session-meta"><div class="meta-row"><span>Class</span><strong>' + c.name + ' · ' + c.section + '</strong></div>',
        '<div class="meta-row"><span>Session status</span><strong id="session-state">' + status + '</strong></div>',
        '<div class="meta-row"><span>Time remaining</span><strong id="session-countdown">' + countdown + '</strong></div>',
        '<div class="token" id="session-token">' + tokenText + '</div><div class="actions-row">',
        '<button class="button primary" id="start-session">' + startText + '</button>' + endButton + '</div>',
        '<p class="notice">The QR refreshes every 10 seconds. Students sign in after scanning, and this session closes after two minutes.</p>',
        '</div></div></section>',
        session?.sessionId && session.course === c.id ? liveAttendancePanel() : ""
    ].join("");
}

function liveAttendancePanel() {
    return '<section class="panel live-attendance"><div class="title"><div><h2>Live attendance</h2>' +
        '<p>Student submissions update automatically while this QR session is open.</p></div>' +
        '<span class="live-indicator"><i></i> LIVE</span></div>' +
        '<div id="live-attendance-records" class="table-wrap"><p class="empty">Waiting for students to scan the QR…</p></div></section>';
}
/* =========================================
   17. ATTENDANCE REPORTS
========================================= */

function reports() {

    return (
        header(
            "Attendance reports",
            "Review attendance by class and download the current roster."
        ) +

        `
            <section class="panel">

                <div class="title">

                    <div>
                        <h2>Class report</h2>
                        <p>
                            Select a course to see its attendance summary.
                        </p>
                    </div>

                    ${classSelect()}

                </div>

                ${reportContent()}

            </section>
        `
    );
}


// Generate report summary and roster
function reportContent() {

    const c = courseById(selected);
    const list = roster(selected);

    const avg = Math.round(
        list.reduce((a, s) => a + s.pct, 0) / list.length
    );

    const below = list.filter(s => s.pct < 75).length;

    return `
        <div class="report-hero">

            <div>
                <span>Students in class</span>
                <strong>${c.enrolled}</strong>
            </div>

            <div>
                <span>Average attendance</span>
                <strong>${avg}%</strong>
            </div>

            <div>
                <span>Below 75%</span>
                <strong>${below}</strong>
            </div>

        </div>


        <div class="toolbar">

            <button class="button" id="export-class">
                Download class CSV
            </button>

            <button
                class="button"
                data-attendance="${c.id}"
            >
                Open attendance list
            </button>

        </div>

        ${rosterTable(list, false)}
    `;
}


/* =========================================
   18. MAIN RENDER FUNCTION
========================================= */

function render() {

    if (
        ![
            "overview",
            "classes",
            "attendance",
            "sessions",
            "students",
            "reports"
        ].includes(view)
    ) {
        view = "overview";
    }

    if (!courses.length && view !== "classes") {
        nav();
        root.innerHTML = header("Set up your classes", "Create your first class and subject. Students can then register and choose the matching class.", '<button class="button primary" data-view-link="classes">Set up classes</button>');
        bind();
        return;
    }
    if (
        ["attendance", "sessions", "reports"].includes(view) &&
        !courseById(selected)
    ) {
        selected = courses[0].id;
    }

    nav();

    root.innerHTML =
        view === "overview"
            ? overview()
            : view === "classes"
                ? classesView()
                : view === "attendance"
                    ? attendance()
                    : view === "sessions"
                        ? sessions()
                        : view === "students"
                            ? studentsView()
                            : reports();

    bind();

    if (view === "attendance") loadDateAttendance();

    if (
        view === "sessions" &&
        session?.active &&
        session.course === selected
    ) {
        drawQR();
        startLiveAttendancePolling();
    } else {
        clearInterval(liveAttendanceTimer);
        liveAttendanceTimer = null;
    }
}


/* =========================================
   19. QR CODE GENERATION
========================================= */

function drawQR() {
    const box = document.querySelector("#qrcode");
    if (!box || !session?.active || !session.qrImage) return;
    const image = document.createElement("img");
    image.src = session.qrImage;
    image.alt = "Attendance QR code. Expires in two minutes.";
    image.width = 220;
    image.height = 220;
    box.replaceChildren(image);
}

function updateSessionCountdown() {
    if (!session?.active || !session.expiresAt) return;
    const secondsLeft = Math.max(0, Math.ceil((session.expiresAt - Date.now()) / 1000));
    const counter = document.querySelector("#session-countdown");
    if (counter) counter.textContent = String(Math.floor(secondsLeft / 60)).padStart(2, "0") + ":" + String(secondsLeft % 60).padStart(2, "0");
    if (secondsLeft === 0) {
        session.active = false;
        clearInterval(sessionCountdownTimer);
        clearInterval(qrRefreshTimer);
        clearInterval(liveAttendanceTimer);
        liveAttendanceTimer = null;
        render();
        notify("Attendance session closed after two minutes.");
    }
}

async function refreshSessionQR() {
    if (!session?.active || !session.sessionId || qrRefreshBusy) return;
    qrRefreshBusy = true;
    try {
        const result = await api("/api/sessions/" + session.sessionId + "/qr", { method:"POST" });
        if (!session?.active || session.sessionId !== result.session_id) return;
        session.qrImage = result.qr_image;
        drawQR();
    } catch (error) {
        // Keep the last QR visible; the next 10-second refresh will retry.
        console.warn("Could not refresh the attendance QR:", error.message);
    } finally {
        qrRefreshBusy = false;
    }
}

function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, character => ({
        "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"
    })[character]);
}

function startLiveAttendancePolling() {
    if (liveAttendanceTimer) return;
    loadLiveAttendance();
    liveAttendanceTimer = setInterval(loadLiveAttendance, 2000);
}

async function loadLiveAttendance() {
    const container = document.querySelector("#live-attendance-records");
    if (!container || !session?.sessionId || liveAttendanceBusy) return;
    liveAttendanceBusy = true;
    try {
        const result = await api("/api/faculty/sessions/" + session.sessionId + "/attendance");
        container.innerHTML = result.records.length ? '<table><thead><tr><th>USN</th><th>Student</th><th>Attendance</th><th>Submitted</th></tr></thead><tbody>' +
            result.records.map(record => {
                const attendance = record.status === "suspicious" ? "Legacy record · review needed" : "Present";
                return '<tr><td><strong>' + escapeHtml(record.usn) + '</strong></td><td>' + escapeHtml(record.full_name) + '</td>' +
                    '<td>' + escapeHtml(attendance) + '</td>' +
                    '<td>' + escapeHtml(new Date(record.submitted_at).toLocaleTimeString()) + '</td></tr>';
            }).join("") + '</tbody></table>' : '<p class="empty">No students have submitted attendance yet. Waiting for scans…</p>';
    } catch (error) {
        container.innerHTML = '<p class="empty">Could not refresh live attendance: ' + escapeHtml(error.message) + '</p>';
    } finally {
        liveAttendanceBusy = false;
    }
}

async function startSession() {
    const c = courseById(selected);
    if (!c) return notify("Create a class before starting attendance.");
    if (!c.subjects?.length) return notify("Add a subject to this class first.");

    const subjectId = document.querySelector("#session-subject")?.value || selectedSubjectId || c.subjects[0].id;

    if (!navigator.geolocation) {
        return notify("GPS is not supported by this browser.");
    }

    notify("Getting your location. Please allow location access.");

    navigator.geolocation.getCurrentPosition(async (position) => {
        try {
            const result = await api("/api/sessions", {
                method: "POST",
                body: JSON.stringify({
                    class_id: c.id,
                    subject_id: subjectId,
                    latitude: position.coords.latitude,
                    longitude: position.coords.longitude
                })
            });

            session = {
                active: true,
                course: c.id,
                subjectId,
                sessionId: result.session_id,
                expiresAt: Date.parse(result.expires_at),
                qrImage: result.qr_image
            };

            clearInterval(sessionCountdownTimer);
            clearInterval(qrRefreshTimer);
            go("sessions");
            drawQR();
            updateSessionCountdown();
            sessionCountdownTimer = setInterval(updateSessionCountdown, 1000);
            qrRefreshTimer = setInterval(refreshSessionQR, 10000);
            notify("QR is active and refreshes every 10 seconds for two minutes.");

        } catch (error) {
            notify(error.message);
        }
    }, (error) => {
        notify("Could not get your location. Please enable location permission and try again.");
    }, {
        enableHighAccuracy: true,
        timeout: 15000,
        maximumAge: 0
    });
}
/* =========================================
   21. EXPORT ATTENDANCE AS CSV
========================================= */

function exportCSV(list, name) {

    const lines = [
        ["Student", "USN", "Class", "Attendance", "Status"],

        ...list.map(s => [
            s.name,
            s.usn,
            courseById(s.course).name,
            s.pct + "%",
            stored[s.id] || "Present"
        ])
    ];

    const csv = lines
        .map(r =>
            r.map(x =>
                '"' + String(x).replaceAll('"', '""') + '"'
            ).join(",")
        )
        .join("\r\n");

    const a = document.createElement("a");

    a.href = URL.createObjectURL(
        new Blob([csv], {
            type: "text/csv"
        })
    );

    a.download = name;
    a.click();

    URL.revokeObjectURL(a.href);
}


/* =========================================
   22. EVENT BINDING
========================================= */

function bind() {
    const createClassForm = root.querySelector("#class-create-form");
    if (createClassForm) createClassForm.onsubmit = async event => {
        event.preventDefault();
        const button = createClassForm.querySelector('[type="submit"]');
        button.disabled = true;
        const form = new FormData(createClassForm);
        const payload = {
            section: form.get("section").trim(), room: form.get("room").trim(),
            schedule: form.getAll("weekday").map(weekday => ({ weekday, start_time:form.get("start-" + weekday), end_time:form.get("end-" + weekday) })),
            subject_name: form.get("subject_name").trim(), subject_code: form.get("subject_code").trim()
        };
        try {
            const created = await api("/api/faculty/classes", { method:"POST", body:JSON.stringify(payload) });
            const today = new Intl.DateTimeFormat("en", { weekday:"long" }).format(new Date());
            const todaySlot = payload.schedule.find(slot => slot.weekday === today);
            const course = {
                id:created.id, name:created.name, code:created.code, section:created.section,
                room:created.room, days:payload.schedule.map(slot => slot.weekday).join(","), schedule:payload.schedule,
                time:todaySlot ? todaySlot.start_time + "–" + todaySlot.end_time : "No class scheduled today",
                enrolled:0, subjects:[created.subject]
            };
            courses.push(course);
            selected = course.id;
            filter = "all";
            render();
            notify("Subject added. Students in this section are included automatically.");
        } catch (error) { notify(error.message); button.disabled = false; }
    };

    // Navigation buttons
    root.querySelectorAll("[data-view-link]").forEach(b => {

        b.onclick = () => go(b.dataset.viewLink);

    });


    // Open attendance for a selected class
    root.querySelectorAll("[data-attendance]").forEach(b => {

        b.onclick = () => {

            selected = b.dataset.attendance;

            filter = "all";
            query = "";

            go("attendance");
        };

    });


    // Start a QR session for a selected class
    root.querySelectorAll("[data-start]").forEach(b => {

        b.onclick = () => {

            selected = b.dataset.start;

            go("sessions");
            startSession();
        };

    });


    // Attendance filter buttons
    root.querySelectorAll("[data-filter]").forEach(b => {

        b.onclick = () => {

            filter = b.dataset.filter;

            render();
        };

    });


    // Class selection dropdown
    const sel = document.querySelector("#class-select");

    if (sel) {

        sel.onchange = () => {

            selected = sel.value;
            selectedSubjectId = courseById(selected)?.subjects?.[0]?.id || "";
            dateAttendance.key = "";

            filter = "all";
            query = "";

            render();
        };

    }

    const sessionSubject = document.querySelector("#session-subject");
    if (sessionSubject) sessionSubject.onchange = () => { selectedSubjectId = sessionSubject.value; };

    const attendanceDate = document.querySelector("#attendance-date");
    if (attendanceDate) attendanceDate.onchange = () => loadDateAttendance(true);
    const attendanceSubject = document.querySelector("#attendance-subject");
    if (attendanceSubject) attendanceSubject.onchange = () => loadDateAttendance(true);
    root.querySelectorAll("[data-date-status]").forEach(button => {
        button.onclick = () => {
            dateAttendance.status = button.dataset.dateStatus;
            render();
        };
    });


    // Student search
    const search = document.querySelector("#search");

    if (search) {

        search.oninput = () => {

            query = search.value;
            if (view === "attendance") { drawDateAttendance(); return; }

            const pos = search.selectionStart;

            const y = window.scrollY;

            render();

            const next = document.querySelector("#search");

            next.focus();
            next.setSelectionRange(pos, pos);

            window.scrollTo(0, y);
        };

    }


    // Mark student Present or Absent
    root.querySelectorAll("[data-mark]").forEach(b => {

        b.onclick = () => {

            stored[b.dataset.mark] = b.dataset.status;

            localStorage.setItem(
                "nmamit-demo-status",
                JSON.stringify(stored)
            );

            render();

            notify("Attendance status is recorded from student submissions.");
        };

    });


    // Start QR session
    const start = document.querySelector("#start-session");

    if (start) {
        start.onclick = startSession;
    }

    // End the server-side session
    const end = document.querySelector("#end-session");
    if (end) end.onclick = async () => {
        try {
            await api("/api/sessions/" + session.sessionId + "/end", { method:"POST" });
            session.active = false;
            clearInterval(sessionCountdownTimer);
            clearInterval(qrRefreshTimer);
            clearInterval(liveAttendanceTimer);
            liveAttendanceTimer = null;
            render();
            notify("Attendance session ended.");
        } catch (error) { notify(error.message); }
    };
    // Export class attendance
    const exp = document.querySelector("#export-class");

    if (exp) {

        exp.onclick = () => {

            exportCSV(
                roster(selected),
                "nmamit-" + selected + "-attendance.csv"
            );

        };

    }

}


/* =========================================
   23. MOBILE SIDEBAR EVENT LISTENERS
========================================= */

document.querySelector("#menu").onclick = () => {

    const open = document
        .querySelector("#sidebar")
        .classList.toggle("open");

    document
        .querySelector("#shade")
        .classList.toggle("visible", open);

    document.querySelector("#menu").setAttribute(
        "aria-expanded",
        String(open)
    );

};


document.querySelector("#shade").onclick = () => {

    document
        .querySelector("#sidebar")
        .classList.remove("open");

    document
        .querySelector("#shade")
        .classList.remove("visible");

};


/* =========================================
   24. URL HASH NAVIGATION
========================================= */

window.addEventListener("hashchange", () => {

    view = location.hash.slice(1) || "overview";

    render();

});


/* =========================================
   25. INITIALIZE APPLICATION
========================================= */

view = location.hash.slice(1) || "overview";

render();
loadPortalData();
/* =========================================
   26. FACULTY LOGOUT
========================================= */

const logoutButton = document.querySelector("#logout-btn");

if (logoutButton) {
    logoutButton.addEventListener("click", async () => {
        logoutButton.disabled = true;
        logoutButton.textContent = "Logging out...";

        try {
            const response = await fetch("/api/auth/logout", {
                method: "POST",
                headers: {
                    Authorization: "Bearer " + API_TOKEN
                }
            });

            if (!response.ok && response.status !== 401) {
                throw new Error("Logout failed. Please try again.");
            }

            sessionStorage.removeItem("nmamit-access-token");
            sessionStorage.removeItem("nmamit-user");

            location.replace("/login.html");

        } catch (error) {
            notify(error.message);
            logoutButton.disabled = false;
            logoutButton.textContent = "â†ª Logout";
        }
    });
}



































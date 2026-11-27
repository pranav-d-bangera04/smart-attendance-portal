(() => {
  const params = new URLSearchParams(location.search);
  const qrToken = params.get("qr");
  const flow = document.querySelector("#flow");
  const chip = document.querySelector("#class-chip");
  const steps = [...document.querySelectorAll(".steps span")];
  let sessionInfo = null;
  let accessToken = "";
  let identity = "";

  let deviceId = localStorage.getItem("attendance_device_id");

if (!deviceId) {
  deviceId = crypto.randomUUID();
  localStorage.setItem("attendance_device_id", deviceId);
}

  function setStep(number) {
    steps.forEach((item, index) => item.classList.toggle("current", index === number - 1));
  }

  async function api(url, options = {}) {
    const headers = { "Content-Type": "application/json", ...(options.headers || {}) };
    if (accessToken) headers.Authorization = "Bearer " + accessToken;
    const response = await fetch(url, { ...options, headers });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      const issue = new Error(body.error || "The request could not be completed.");
      issue.status = response.status;
      throw issue;
    }
    return body;
  }

  function showMessage(message) {
    const target = document.querySelector("#message");
    if (target) target.textContent = message;
  }

  function renderLogin() {
    setStep(1);
    flow.innerHTML =
      '<h2>Sign in to continue</h2>' +
      '<p class="lead">Use your NMAMIT college email and password.</p>' +
      '<form id="login-form">' +
        '<div class="field"><label for="identity">College email</label>' +
        '<input id="identity" type="email" autocomplete="username" placeholder="student@nmamit.in" required></div>' +
        '<div class="field"><label for="password">Password</label>' +
        '<input id="password" type="password" autocomplete="current-password" placeholder="Enter your password" required></div>' +
        '<button class="primary" type="submit">Sign in</button><p class="form-msg" id="message"></p>' +
      '</form>';

    document.querySelector("#login-form").onsubmit = async event => {
      event.preventDefault();
      const button = event.currentTarget.querySelector("button[type=submit]");
      identity = document.querySelector("#identity").value.trim();
      const password = document.querySelector("#password").value;
      button.disabled = true;
      showMessage("Checking your college accountΓÇª");
      try {
        const result = await api("/api/auth/login", {
          method: "POST",
          body: JSON.stringify({ identifier: identity, password, role: "student" })
        });
        accessToken = result.access_token;
        showSubmit();
        submitAttendance();
      } catch (issue) {
        showMessage(issue.message);
        button.disabled = false;
      }
    };
  }

  function showSubmit() {
    setStep(2);
    flow.innerHTML =
      '<div class="attendance-icon">✓</div><h2>Recording attendance</h2>' +
      '<p class="lead">Sign-in succeeded. Attendance is being submitted automatically.</p>' +
      '<div class="class-panel"><strong>' + escapeHtml(sessionInfo.class_name) + ' | ' + escapeHtml(sessionInfo.section) + '</strong>' +
      '<p>' + escapeHtml(sessionInfo.subject) + ' (' + escapeHtml(sessionInfo.subject_code) + ') | ' + escapeHtml(sessionInfo.room) +
      '</p></div><p class="form-msg" id="message">Submitting attendanceΓÇª</p>';
  }

  function retrySubmission(message) {
    showMessage(message);
    const target = document.querySelector("#message");
    if (!target) return;
    const retry = document.createElement("button");
    retry.type = "button";
    retry.className = "primary";
    retry.textContent = "Try again";
    retry.addEventListener("click", () => {
      retry.remove();
      submitAttendance();
    });
    target.insertAdjacentElement("afterend", retry);
  }

  async function submitAttendance() {
    showMessage("Getting your location. Please allow location access.");

    if (!navigator.geolocation) {
      retrySubmission("GPS is not supported by this browser.");
      return;
    }

    let position;

    try {
      position = await new Promise((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(
          resolve,
          reject,
          {
            enableHighAccuracy: true,
            timeout: 15000,
            maximumAge: 0
          }
        );
      });
    } catch (error) {
      retrySubmission("Unable to get your location. Please enable location permission and try again.");
      return;
    }

    showMessage("Location received. Submitting attendance...");

    try {
      const result = await api("/api/attendance/submit", {
        method: "POST",
        body: JSON.stringify({
          qr_token: qrToken,
          device_id: deviceId,
          latitude: position.coords.latitude,
          longitude: position.coords.longitude
        })
      });

      showOutcome(result);

    } catch (issue) {
      if (issue.status === 409) showDuplicate(issue.message);
      else if (issue.status === 410) showExpired(issue.message);
      else if (issue.status === 401 && issue.message.includes("another device")) {
        accessToken = "";
        renderLogin();
        showMessage("This account was signed in on another device. Sign in again to continue here.");
      } else {
        retrySubmission(issue.message);
      }
    }
  }
  function showOutcome(result) {
    setStep(3);
    flow.innerHTML =
      '<div class="outcome verified"><div class="outcome-icon">✓</div>' +
      '<h2>Attendance submitted</h2>' +
      '<p>' + escapeHtml(result.message) + '</p><div class="receipt">' +
      '<div><span>Student</span><strong>' + escapeHtml(identity) + '</strong></div>' +
      '<div><span>Class</span><strong>' + escapeHtml(sessionInfo.class_name) + ' | ' + escapeHtml(sessionInfo.section) + '</strong></div>' +
      '<div><span>Subject</span><strong>' + escapeHtml(sessionInfo.subject) + '</strong></div>' +
      '<div><span>Attendance</span><strong>Present</strong></div>' +
      '<div><span>Submitted</span><strong>' + new Date().toLocaleString() + '</strong></div></div>' +
      '<p>Keep this confirmation for your records.</p></div>';
  }

  function showDuplicate(message) {
    setStep(3);
    flow.innerHTML = '<div class="outcome pending"><div class="outcome-icon">✓</div><h2>Already submitted</h2><p>' +
      escapeHtml(message) + '</p><p>Your attendance is not submitted twice.</p></div>';
  }

  function showExpired(message) {
    setStep(1);
    flow.innerHTML = '<div class="expired"><strong>QR link expired.</strong><br>' +
      escapeHtml(message) + ' Scan the latest code shown by your faculty member.</div>';
  }

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, char => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[char]);
  }

  async function start() {
    if (!qrToken) {
      showExpired("Open this page by scanning your class QR code.");
      return;
    }
    try {
      sessionInfo = await api("/api/attendance/session-info?qr=" + encodeURIComponent(qrToken));
      chip.textContent = sessionInfo.class_name + " | " + sessionInfo.section + " | " + sessionInfo.subject;
      renderLogin();
    } catch (issue) {
      showExpired(issue.message);
    }
  }

  start();
})();



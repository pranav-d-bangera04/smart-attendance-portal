(() => {
  const buttons = [...document.querySelectorAll(".role-option")];
  const identityLabel = document.querySelector("#identity-label");
  const identityInput = document.querySelector("#identity");
  const form = document.querySelector("#login-form");
  const message = document.querySelector("#form-message");
  let role = "faculty";

  buttons.forEach(button => {
    button.addEventListener("click", () => {
      role = button.dataset.role;
      buttons.forEach(item => {
        const active = item === button;
        item.classList.toggle("is-active", active);
        item.setAttribute("aria-pressed", String(active));
      });
      identityLabel.textContent = role === "faculty" ? "College email" : "USN or college email";
      identityInput.placeholder = role === "faculty" ? "Enter your college email" : "Enter your USN or college email";
      message.textContent = role === "student" ? "Students sign in from the attendance link opened by their class QR." : "";
    });
  });

  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (role !== "faculty") {
      message.textContent = "Scan your class QR code to sign in and submit attendance.";
      return;
    }
    const button = form.querySelector('[type="submit"]');
    button.disabled = true;
    message.textContent = "Signing in…";
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          identifier: identityInput.value.trim(),
          password: document.querySelector("#password").value,
          role
        })
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "Sign-in failed.");
      sessionStorage.setItem("nmamit-access-token", result.access_token);
      sessionStorage.setItem("nmamit-user", JSON.stringify(result.user));
      location.assign("/faculty/dashboard.html");
    } catch (error) {
      message.textContent = error.message;
      button.disabled = false;
    }
  });

  document.querySelector("#forgot-link").addEventListener("click", event => {
    event.preventDefault();
    message.textContent = "Contact your college administrator to reset your password.";
  });
  document.querySelector("#access-link").addEventListener("click", event => {
    event.preventDefault();
    message.textContent = "Faculty accounts are created by the system administrator.";
  });
})();

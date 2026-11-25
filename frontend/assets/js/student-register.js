(() => {
  const form = document.querySelector("#register-form");
  const select = document.querySelector("#section-choice");
  const message = document.querySelector("#form-message");
  const success = document.querySelector("#success");
  const submit = form.querySelector('[type="submit"]');

  async function loadOptions() {
    try {
      const response = await fetch("/api/public/sections");
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "Could not load sections.");
      select.replaceChildren(new Option("Choose your section", ""));
      for (const option of result.sections) {
        const entry = new Option(
          option.section,
          option.section
        );
        select.add(entry);
      }
      if (!result.sections.length) {
        select.replaceChildren(new Option("No sections are available yet", ""));
        message.textContent = "Ask your lecturer to set up the section and classes first.";
        submit.disabled = true;
      }
    } catch (error) {
      select.replaceChildren(new Option("Could not load sections", ""));
      message.textContent = error.message;
    }
  }

  form.addEventListener("submit", async event => {
    event.preventDefault();
    message.textContent = "";
    const data = new FormData(form);
    const section = String(data.get("section") || "");
    const password = String(data.get("password") || "");
    if (password !== String(data.get("confirm_password") || "")) {
      message.textContent = "The passwords do not match.";
      return;
    }
    if (!section) {
      message.textContent = "Choose the section you belong to.";
      return;
    }
    submit.disabled = true;
    submit.textContent = "Creating account…";
    try {
      const response = await fetch("/api/student/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          full_name: String(data.get("full_name")).trim(),
          usn: String(data.get("usn")).trim(),
          email: String(data.get("email")).trim(),
          password,
          section
        })
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "Could not create your account.");
      form.classList.add("hidden");
      success.classList.remove("hidden");
    } catch (error) {
      message.textContent = error.message;
      submit.disabled = false;
      submit.textContent = "Create student account";
    }
  });

  loadOptions();
})();





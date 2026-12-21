(function () {
  const STORAGE_KEY = "lohas_patient_portal_session";

  const stepPhoneCard = document.getElementById("step-phone-card");
  const stepLoginCard = document.getElementById("step-login-card");
  const stepCreateCard = document.getElementById("step-create-card");
  const profileCard = document.getElementById("patient-profile-card");

  const phoneInput = document.getElementById("pt-phone");
  const checkPhoneBtn = document.getElementById("pt-check-phone-btn");
  const step1Error = document.getElementById("pt-step1-error");

  const loginSummary = document.getElementById("pt-login-summary");
  const loginPasswordInput = document.getElementById("pt-login-password");
  const loginBtn = document.getElementById("pt-login-btn");
  const backFromLoginBtn = document.getElementById("pt-back-from-login-btn");
  const loginError = document.getElementById("pt-login-error");

  const createSummary = document.getElementById("pt-create-summary");
  const newPasswordInput = document.getElementById("pt-new-password");
  const confirmPasswordInput = document.getElementById("pt-confirm-password");
  const createBtn = document.getElementById("pt-create-btn");
  const backFromCreateBtn = document.getElementById("pt-back-from-create-btn");
  const createError = document.getElementById("pt-create-error");

  const logoutBtn = document.getElementById("pt-logout-btn");
  const infoGrid = document.getElementById("pt-info-grid");
  const apptsBody = document.getElementById("pt-appointments-body");
  const pkgsBody = document.getElementById("pt-packages-body");
  const receiptsBody = document.getElementById("pt-receipts-body");

  let verifiedPhone = "";

  function na(v) {
    if (v === null || v === undefined) return "NA";
    const s = String(v).trim();
    return s === "" ? "NA" : s;
  }

  function esc(v) {
    return na(v)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function validatePasswordClient(pw) {
    if (!pw || pw.length < 8) return false;
    if (!/[A-Z]/.test(pw)) return false;
    if (!/[a-z]/.test(pw)) return false;
    if (!/\d/.test(pw)) return false;
    if (/^[A-Za-z0-9]+$/.test(pw)) return false;
    return true;
  }

  function showCard(card) {
    stepPhoneCard.style.display = "none";
    stepLoginCard.style.display = "none";
    stepCreateCard.style.display = "none";
    profileCard.style.display = "none";
    card.style.display = "block";
  }

  function renderPortal(data) {
    const m = data.member || {};
    const items = [
      ["會員編號", m.member_code],
      ["姓名", m.name],
      ["電話", m.phone],
      ["電郵", m.email],
      ["出生日期", m.birthday],
      ["性別", m.gender],
    ];
    infoGrid.innerHTML = items
      .map(
        ([label, val]) =>
          `<div class="info-box"><div class="info-label">${esc(label)}</div><div class="info-value">${esc(val)}</div></div>`
      )
      .join("");

    const appts = data.appointments || [];
    apptsBody.innerHTML = appts.length
      ? appts
          .map(
            (a) =>
              `<tr><td>${esc(a.service)}</td><td>${esc(a.doctor)}</td><td>${esc(a.appointment_date)}</td><td>${esc(a.appointment_time)}</td><td>${esc(a.status)}</td><td>${esc(a.payment_status)}</td></tr>`
          )
          .join("")
      : '<tr><td colspan="6">NA</td></tr>';

    const pkgs = data.packages || [];
    pkgsBody.innerHTML = pkgs.length
      ? pkgs
          .map(
            (p) =>
              `<tr><td>${esc(p.name)}</td><td>${esc(p.used)} / ${esc(p.total)}</td><td>${esc(p.remaining)}</td><td>${esc(p.expiry_date)}</td><td>${esc(p.status)}</td></tr>`
          )
          .join("")
      : '<tr><td colspan="5">NA</td></tr>';

    const receipts = data.receipts || [];
    receiptsBody.innerHTML = receipts.length
      ? receipts
          .map(
            (r) =>
              `<tr><td>${esc(r.receipt_no)}</td><td>${esc(r.item_name || r.item_type)}</td><td>${esc(r.amount)} ${esc(r.currency || "HKD")}</td><td>${esc(r.method)}</td><td>${esc(r.issued_at)}</td></tr>`
          )
          .join("")
      : '<tr><td colspan="5">NA</td></tr>';

    showCard(profileCard);
  }

  async function checkPhone(phone) {
    step1Error.textContent = "";
    const cleanPhone = (phone || "").trim();
    if (!cleanPhone) {
      step1Error.textContent = "請輸入電話號碼。";
      return;
    }

    try {
      const res = await fetch("/patient/check-phone", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: cleanPhone }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.detail || "找不到會員記錄");
      }

      verifiedPhone = cleanPhone;
      loginPasswordInput.value = "";
      newPasswordInput.value = "";
      confirmPasswordInput.value = "";
      loginError.textContent = "";
      createError.textContent = "";

      if (data.has_password) {
        loginSummary.textContent = `會員編號：${na(data.member_code)}（${na(data.masked_name)}）— 已設定密碼，請輸入密碼登入。`;
        showCard(stepLoginCard);
        loginPasswordInput.focus();
      } else {
        createSummary.textContent = `會員編號：${na(data.member_code)}（${na(data.masked_name)}）— 首次登入，請先建立密碼。`;
        showCard(stepCreateCard);
        newPasswordInput.focus();
      }
    } catch (err) {
      step1Error.textContent = na(err.message);
    }
  }

  checkPhoneBtn.addEventListener("click", () => {
    checkPhone(phoneInput.value);
  });

  phoneInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      checkPhone(phoneInput.value);
    }
  });

  async function submitPasswordLogin() {
    loginError.textContent = "";
    const password = loginPasswordInput.value;
    if (!password) {
      loginError.textContent = "請輸入密碼。";
      return;
    }

    try {
      const res = await fetch("/patient/login-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: verifiedPhone, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.detail || "登入失敗");
      }
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(data));
      renderPortal(data);
    } catch (err) {
      loginError.textContent = na(err.message);
    }
  }

  loginBtn.addEventListener("click", submitPasswordLogin);

  loginPasswordInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      submitPasswordLogin();
    }
  });

  createBtn.addEventListener("click", async () => {
    createError.textContent = "";
    const password = newPasswordInput.value;
    const confirmPassword = confirmPasswordInput.value;

    if (!validatePasswordClient(password)) {
      createError.textContent =
        "密碼須至少 8 個字元，並包含大寫字母、小寫字母、數字及特殊符號。";
      return;
    }
    if (password !== confirmPassword) {
      createError.textContent = "兩次輸入的密碼不一致。";
      return;
    }

    try {
      const res = await fetch("/patient/set-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone: verifiedPhone,
          password,
          confirm_password: confirmPassword,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.detail || "建立密碼失敗");
      }
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(data));
      renderPortal(data);
    } catch (err) {
      createError.textContent = na(err.message);
    }
  });

  function resetToPhone() {
    verifiedPhone = "";
    loginPasswordInput.value = "";
    newPasswordInput.value = "";
    confirmPasswordInput.value = "";
    step1Error.textContent = "";
    loginError.textContent = "";
    createError.textContent = "";
    showCard(stepPhoneCard);
  }

  backFromLoginBtn.addEventListener("click", resetToPhone);
  backFromCreateBtn.addEventListener("click", resetToPhone);

  logoutBtn.addEventListener("click", () => {
    sessionStorage.removeItem(STORAGE_KEY);
    phoneInput.value = "";
    resetToPhone();
  });

  // Restore rendered read-only snapshot on refresh (never stores raw password)
  const saved = sessionStorage.getItem(STORAGE_KEY);
  if (saved) {
    try {
      const parsed = JSON.parse(saved);
      if (parsed && parsed.member) {
        renderPortal(parsed);
      }
    } catch (_) {
      sessionStorage.removeItem(STORAGE_KEY);
    }
  }
})();
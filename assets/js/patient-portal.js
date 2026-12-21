(function () {
  const STORAGE_KEY = "lohas_patient_portal_session";
  const MEMBER_SNAPSHOT_KEY = "lohas_member_portal_data";
  const MEMBER_URL = "/pages/member.html";

  const stepPhoneCard = document.getElementById("step-phone-card");
  const stepLoginCard = document.getElementById("step-login-card");
  const stepCreateCard = document.getElementById("step-create-card");
  const profileCard = document.getElementById("patient-profile-card");
  const paymentBanner = document.getElementById("pt-payment-banner");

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

  let verifiedPhone = "";

  function na(v) {
    if (v === null || v === undefined) return "NA";
    const s = String(v).trim();
    return s === "" ? "NA" : s;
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
    if (stepPhoneCard) stepPhoneCard.style.display = "none";
    if (stepLoginCard) stepLoginCard.style.display = "none";
    if (stepCreateCard) stepCreateCard.style.display = "none";
    if (profileCard) profileCard.style.display = "none";
    if (card) card.style.display = "block";
  }

  function completeLoginAndRedirect(data) {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    sessionStorage.setItem(MEMBER_SNAPSHOT_KEY, JSON.stringify(data));
    window.location.href = MEMBER_URL;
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
        credentials: "include",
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
        credentials: "include",
        body: JSON.stringify({ phone: verifiedPhone, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.detail || "登入失敗");
      }
      completeLoginAndRedirect(data);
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
        credentials: "include",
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
      completeLoginAndRedirect(data);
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

  if (logoutBtn) {
    logoutBtn.addEventListener("click", async () => {
      sessionStorage.removeItem(STORAGE_KEY);
      sessionStorage.removeItem(MEMBER_SNAPSHOT_KEY);
      await fetch("/patient/logout", { method: "POST", credentials: "include" }).catch(() => {});
      phoneInput.value = "";
      resetToPhone();
    });
  }

  // Prefill phone from booking payment redirect; never auto-skip patient.html on load
  const params = new URLSearchParams(window.location.search);
  const qPhone = (params.get("phone") || "").trim();
  if (qPhone && phoneInput) {
    phoneInput.value = qPhone;
  }
  if (params.get("from") === "payment" && paymentBanner) {
    paymentBanner.style.display = "block";
  }
  showCard(stepPhoneCard);
})();
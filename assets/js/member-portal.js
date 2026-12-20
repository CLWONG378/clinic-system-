const tabLoginBtn = document.getElementById("tab-login-btn");
const tabRegisterBtn = document.getElementById("tab-register-btn");
const loginForm = document.getElementById("member-login-form");
const passwordForm = document.getElementById("member-password-form");
const authMsg = document.getElementById("member-auth-message");
const resultBox = document.getElementById("member-bookings-result");

function escapeHtml(val) {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

if (tabLoginBtn && tabRegisterBtn && loginForm && passwordForm) {
  tabLoginBtn.addEventListener("click", () => {
    loginForm.style.display = "flex";
    passwordForm.style.display = "none";
    if (authMsg) authMsg.innerHTML = "";
  });

  tabRegisterBtn.addEventListener("click", () => {
    loginForm.style.display = "none";
    passwordForm.style.display = "flex";
    if (authMsg) {
      authMsg.innerHTML = "<p style='color:#6b7280;'>目前系統尚未啟用會員密碼功能，請使用「登入查看預約」以電話號碼查詢。</p>";
    }
    if (resultBox) resultBox.innerHTML = "";
  });
}

if (passwordForm) {
  passwordForm.addEventListener("submit", async function (e) {
    e.preventDefault();
    if (authMsg) {
      authMsg.innerHTML = "<p style='color:#c0392b;'>後端尚未支援 /member/set-password，暫未能設定密碼。</p>";
    }
  });
}

if (loginForm) {
  // Password input is optional until backend password auth is added
  const loginPasswordInput = document.getElementById("login-password");
  if (loginPasswordInput) {
    loginPasswordInput.required = false;
  }

  loginForm.addEventListener("submit", async function (e) {
    e.preventDefault();
    const phone = (document.getElementById("login-phone")?.value || "").trim();

    if (authMsg) authMsg.innerHTML = "";
    if (resultBox) resultBox.innerHTML = "<p>查詢中...</p>";

    try {
      const response = await fetch("/member/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ phone }),
      });
      const data = await response.json();

      if (!response.ok) {
        if (resultBox) {
          resultBox.innerHTML = `<p style='color:#c0392b;'>${escapeHtml(data.detail || "查詢失敗")}</p>`;
        }
        return;
      }

      const member = data.member || {};
      const appointments = Array.isArray(data.appointments) ? data.appointments : [];

      const rowsHtml = appointments.length
        ? appointments
            .map(
              (a) => `
              <tr>
                <td>${escapeHtml(a.appointment_date || "")}</td>
                <td>${escapeHtml(a.appointment_time || "")}</td>
                <td>${escapeHtml(a.service || "")}</td>
                <td>${escapeHtml(a.doctor || "")}</td>
                <td>${escapeHtml(a.status || "Pending")}</td>
                <td>${escapeHtml(a.payment_status || "Unpaid")}</td>
              </tr>
            `
            )
            .join("")
        : `<tr><td colspan="6" style="text-align:center;">暫無預約記錄 (No bookings found)</td></tr>`;

      if (resultBox) {
        resultBox.innerHTML = `
          <div class="member-card">
            <h3>${escapeHtml(member.name || "會員")} ${member.member_code ? `<span style="font-size:0.9rem;color:#2b7a78;">(${escapeHtml(member.member_code)})</span>` : ""}</h3>
            <p><strong>電話:</strong> ${escapeHtml(member.phone || "未提供")} ${member.email ? `| <strong>電郵:</strong> ${escapeHtml(member.email)}` : ""}</p>
            <div style="overflow-x:auto;">
              <table border="1" cellpadding="8" cellspacing="0" style="width:100%; border-collapse:collapse; margin-top:12px;">
                <thead>
                  <tr>
                    <th>日期</th>
                    <th>時間</th>
                    <th>服務</th>
                    <th>醫生</th>
                    <th>預約狀態</th>
                    <th>付款狀態</th>
                  </tr>
                </thead>
                <tbody>${rowsHtml}</tbody>
              </table>
            </div>
          </div>
        `;
      }
    } catch (error) {
      console.error("Failed to login:", error);
      if (resultBox) {
        resultBox.innerHTML = "<p style='color:#c0392b;'>連線失敗，請稍後再試。</p>";
      }
    }
  });
}
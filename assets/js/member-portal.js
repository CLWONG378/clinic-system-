const tabLoginBtn = document.getElementById("tab-login-btn");
const tabRegisterBtn = document.getElementById("tab-register-btn");
const loginForm = document.getElementById("member-login-form");
const passwordForm = document.getElementById("member-password-form");
const authMsg = document.getElementById("member-auth-message");
const resultBox = document.getElementById("member-bookings-result");

if (tabLoginBtn && tabRegisterBtn && loginForm && passwordForm) {
  tabLoginBtn.addEventListener("click", () => {
    loginForm.style.display = "flex";
    passwordForm.style.display = "none";
    if (authMsg) authMsg.innerHTML = "";
  });

  tabRegisterBtn.addEventListener("click", () => {
    loginForm.style.display = "none";
    passwordForm.style.display = "flex";
    if (authMsg) authMsg.innerHTML = "";
    if (resultBox) resultBox.innerHTML = "";
  });
}

if (passwordForm) {
  passwordForm.addEventListener("submit", async function (e) {
    e.preventDefault();
    const phone = (document.getElementById("reg-phone")?.value || "").trim();
    const currentPassword = document.getElementById("reg-current-password")?.value || "";
    const password = document.getElementById("reg-new-password")?.value || "";

    if (authMsg) authMsg.innerHTML = "<p>正在儲存密碼...</p>";

    try {
      const response = await fetch("/member/set-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone,
          password,
          current_password: currentPassword || null,
        }),
      });
      const data = await response.json();

      if (!response.ok) {
        if (authMsg) {
          authMsg.innerHTML = `<p style='color:#c0392b;'>${data.detail || "設定失敗"}</p>`;
        }
        return;
      }

      if (authMsg) {
        authMsg.innerHTML = `<p style='color:#27ae60;'>${data.message || "密碼設定成功！"}</p>`;
      }
      passwordForm.reset();
    } catch (error) {
      console.error("Failed to set password:", error);
      if (authMsg) {
        authMsg.innerHTML = "<p style='color:#c0392b;'>連線失敗，請稍後再試。</p>";
      }
    }
  });
}

if (loginForm) {
  loginForm.addEventListener("submit", async function (e) {
    e.preventDefault();
    const phone = (document.getElementById("login-phone")?.value || "").trim();
    const password = document.getElementById("login-password")?.value || "";

    if (authMsg) authMsg.innerHTML = "";
    if (resultBox) resultBox.innerHTML = "<p>登入及查詢中...</p>";

    try {
      const response = await fetch("/member/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone, password }),
      });
      const data = await response.json();

      if (!response.ok) {
        if (resultBox) {
          resultBox.innerHTML = `<p style='color:#c0392b;'>${data.detail || "登入失敗"}</p>`;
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
                <td>${a.appointment_date || ""}</td>
                <td>${a.appointment_time || ""}</td>
                <td>${a.service || ""}</td>
                <td>${a.doctor || ""}</td>
                <td>${a.status || "Pending"}</td>
                <td>${a.payment_status || "Unpaid"}</td>
              </tr>
            `
            )
            .join("")
        : `<tr><td colspan="6" style="text-align:center;">暫無預約記錄 (No bookings found)</td></tr>`;

      if (resultBox) {
        resultBox.innerHTML = `
          <div class="member-card">
            <h3>${member.name || "會員"} ${member.member_code ? `<span style="font-size:0.9rem;color:#2b7a78;">(${member.member_code})</span>` : ""}</h3>
            <p><strong>電話:</strong> ${member.phone || "未提供"} ${member.email ? `| <strong>電郵:</strong> ${member.email}` : ""}</p>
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
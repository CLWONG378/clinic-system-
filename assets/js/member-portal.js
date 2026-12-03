const memberLookupForm = document.getElementById("member-lookup-form");

if (memberLookupForm) {
  memberLookupForm.addEventListener("submit", async function (e) {
    e.preventDefault();

    const phone = (document.getElementById("lookup-phone")?.value || "").trim();
    const email = (document.getElementById("lookup-email")?.value || "").trim();
    const resultBox = document.getElementById("member-bookings-result");

    if (!resultBox) return;

    if (!phone && !email) {
      resultBox.innerHTML = "<p style='color:#c0392b;'>請輸入電話號碼或電郵。(Please enter a phone number or email.)</p>";
      return;
    }

    const params = new URLSearchParams();
    if (phone) params.set("phone", phone);
    if (email) params.set("email", email);

    resultBox.innerHTML = "<p>查詢中... (Searching...)</p>";

    try {
      const response = await fetch(`/member/bookings?${params.toString()}`, {
        cache: "no-store",
      });
      const data = await response.json();

      if (!response.ok) {
        resultBox.innerHTML = `<p style='color:#c0392b;'>${data.detail || "找不到會員預約記錄 (No booking records found)"}</p>`;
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
    } catch (error) {
      console.error("Failed to look up member bookings:", error);
      resultBox.innerHTML = "<p style='color:#c0392b;'>連線失敗，請稍後再試。(Network error, please try again.)</p>";
    }
  });
}
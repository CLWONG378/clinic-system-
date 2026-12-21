(function () {
  const SNAPSHOT_KEY = "lohas_member_portal_data";
  const LOGIN_URL = "/pages/patient.html";

  const mainEl = document.querySelector(".member-wrap");
  const infoGrid = document.getElementById("m-info-grid");
  const paymentsBody = document.getElementById("m-payments-body");
  const packagesBody = document.getElementById("m-packages-body");
  const logoutBtn = document.getElementById("m-logout-btn");

  const calGrid = document.getElementById("cal-grid");
  const calLabel = document.getElementById("cal-month-label");
  const calPrevBtn = document.getElementById("cal-prev-btn");
  const calNextBtn = document.getElementById("cal-next-btn");

  let appointments = [];
  let currentMonth = new Date();
  currentMonth.setDate(1);

  if (mainEl) {
    mainEl.style.display = "none";
  }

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

  function redirectToLogin() {
    sessionStorage.removeItem(SNAPSHOT_KEY);
    window.location.replace(LOGIN_URL);
  }

  function renderMember(data) {
    const m = data.member || {};
    const fields = [
      ["會員編號", m.member_code],
      ["姓名", m.name],
      ["電話", m.phone],
      ["電郵", m.email],
      ["出生日期", m.birthday],
      ["性別", m.gender],
    ];
    infoGrid.innerHTML = fields
      .map(
        ([k, v]) =>
          `<div class="info-box"><div class="info-label">${esc(k)}</div><div class="info-value">${esc(v)}</div></div>`
      )
      .join("");

    appointments = Array.isArray(data.appointments) ? data.appointments : [];
    const firstAppt = appointments.find((a) => a.appointment_date);
    if (firstAppt) {
      const parts = String(firstAppt.appointment_date).split("-");
      if (parts.length >= 2) {
        currentMonth = new Date(Number(parts[0]), Number(parts[1]) - 1, 1);
      }
    }
    renderCalendar();

    const payments =
      Array.isArray(data.payments) && data.payments.length
        ? data.payments
        : Array.isArray(data.receipts)
          ? data.receipts
          : [];

    paymentsBody.innerHTML = payments.length
      ? payments
          .map((p) => {
            const timeVal = p.paid_at || p.issued_at || p.created_at || "NA";
            const detail = p.item_name || p.item_type || "NA";
            const ref = p.transaction_ref ? ` (Ref: ${p.transaction_ref})` : "";
            const amountText = `${na(p.amount)} ${na(p.currency || "HKD")}`;
            const dl = p.download_url
              ? `<a class="dl-link" href="${esc(p.download_url)}" target="_blank" rel="noopener">下載收據</a>`
              : "NA";
            return `<tr>
              <td>${esc(timeVal)}</td>
              <td>${esc(detail + ref)}</td>
              <td>${esc(amountText)}</td>
              <td>${esc(p.method)}</td>
              <td>${esc(p.status || "Paid")}</td>
              <td>${dl}</td>
            </tr>`;
          })
          .join("")
      : '<tr><td colspan="6">NA</td></tr>';

    const pkgs = Array.isArray(data.packages) ? data.packages : [];
    packagesBody.innerHTML = pkgs.length
      ? pkgs
          .map(
            (p) =>
              `<tr><td>${esc(p.name)}</td><td>${esc(p.used)} / ${esc(p.total)}</td><td>${esc(p.remaining)}</td><td>${esc(p.expiry_date)}</td><td>${esc(p.status)}</td></tr>`
          )
          .join("")
      : '<tr><td colspan="5">NA</td></tr>';
  }

  function renderCalendar() {
    const year = currentMonth.getFullYear();
    const month = currentMonth.getMonth();
    calLabel.textContent = `${year}年 ${month + 1}月`;

    const dows = ["日", "一", "二", "三", "四", "五", "六"];
    const firstDow = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();

    const byDate = {};
    appointments.forEach((a) => {
      const key = String(a.appointment_date || "");
      if (!byDate[key]) byDate[key] = [];
      byDate[key].push(a);
    });

    let html = dows.map((d) => `<div class="cal-dow">${d}</div>`).join("");
    for (let i = 0; i < firstDow; i++) {
      html += `<div class="cal-day empty"></div>`;
    }

    for (let day = 1; day <= daysInMonth; day++) {
      const mm = String(month + 1).padStart(2, "0");
      const dd = String(day).padStart(2, "0");
      const iso = `${year}-${mm}-${dd}`;
      const dayAppts = byDate[iso] || [];
      const itemsHtml = dayAppts
        .map(
          (a) =>
            `<div class="cal-appt">${esc(a.appointment_time)} ${esc(a.service)} (${esc(a.status)})</div>`
        )
        .join("");
      html += `<div class="cal-day ${dayAppts.length ? "has-appt" : ""}"><div><strong>${day}</strong></div>${itemsHtml}</div>`;
    }

    calGrid.innerHTML = html;
  }

  calPrevBtn.addEventListener("click", () => {
    currentMonth.setMonth(currentMonth.getMonth() - 1);
    renderCalendar();
  });

  calNextBtn.addEventListener("click", () => {
    currentMonth.setMonth(currentMonth.getMonth() + 1);
    renderCalendar();
  });

  logoutBtn.addEventListener("click", async () => {
    sessionStorage.removeItem(SNAPSHOT_KEY);
    await fetch("/patient/logout", {
      method: "POST",
      credentials: "include",
    }).catch(() => {});
    window.location.replace(LOGIN_URL);
  });

  async function init() {
    try {
      const res = await fetch("/patient/session", { credentials: "include" });
      if (!res.ok) {
        redirectToLogin();
        return;
      }
      const fresh = await res.json();
      sessionStorage.setItem(SNAPSHOT_KEY, JSON.stringify(fresh));
      renderMember(fresh);
      if (mainEl) {
        mainEl.style.display = "block";
      }
    } catch (_) {
      redirectToLogin();
    }
  }

  init();
})();
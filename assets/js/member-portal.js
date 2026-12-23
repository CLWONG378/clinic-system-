(function () {
  const SNAPSHOT_KEY = "lohas_member_portal_data";
  const LOGIN_URL = "/pages/patient.html";

  const SERVICE_LABELS = {
    spinal_correction: "脊柱矯正",
    pain_rehabilitation: "疼痛康復",
    postpartum_recovery: "產後康復",
    posture_adjustment: "體態調整",
    foot_treatment: "足科治療",
    chinese_orthopedics: "中醫骨科",
    psychological_consultation: "心理諮詢",
    nutrition: "營養食療",
    online_consultation: "網上診症",
  };

  const DOCTOR_LABELS = {
    wong_yat_tak: "王溢德 醫師",
    wong_yat_ki: "王溢琪 醫師",
  };

  const ITEM_TYPE_LABELS = {
    treatment: "治療項目",
    package: "會員套餐",
    product: "健康產品",
  };

  const mainEl = document.querySelector(".member-wrap");
  const codeBadge = document.getElementById("m-code-badge");
  const infoGrid = document.getElementById("m-info-grid");
  const appointmentsBody = document.getElementById("m-appointments-body");
  const paymentsBody = document.getElementById("m-payments-body");
  const packagesBody = document.getElementById("m-packages-body");
  const treatmentsSection = document.getElementById("m-treatments-section");
  const treatmentsBody = document.getElementById("m-treatments-body");
  const followupsSection = document.getElementById("m-followups-section");
  const followupsBody = document.getElementById("m-followups-body");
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

  function paymentBadge(status) {
    const isPaid = String(status || "").toLowerCase() === "paid";
    return isPaid
      ? '<span class="badge badge-paid">Paid</span>'
      : `<span class="badge badge-unpaid">${esc(status || "Unpaid")}</span>`;
  }

  function redirectToLogin() {
    sessionStorage.removeItem(SNAPSHOT_KEY);
    window.location.replace(LOGIN_URL);
  }

  function renderMember(data) {
    const m = data.member || {};
    if (codeBadge) {
      codeBadge.textContent = m.member_code && m.member_code !== "NA" ? `(${m.member_code})` : "";
    }

    const fields = [
      ["會員編號", m.member_code],
      ["姓名", m.name],
      ["電話", m.phone],
      ["電郵", m.email],
      ["出生日期", m.birthday],
      ["性別", m.gender],
    ];
    if (infoGrid) {
      infoGrid.innerHTML = fields
        .map(
          ([k, v]) =>
            `<div class="info-box"><div class="info-label">${esc(k)}</div><div class="info-value">${esc(v)}</div></div>`
        )
        .join("");
    }

    appointments = Array.isArray(data.appointments) ? data.appointments : [];
    const firstAppt = appointments.find((a) => a.appointment_date);
    if (firstAppt) {
      const parts = String(firstAppt.appointment_date).split("-");
      if (parts.length >= 2) {
        currentMonth = new Date(Number(parts[0]), Number(parts[1]) - 1, 1);
      }
    }
    renderCalendar();
    renderAppointmentsTable(appointments);

    const receipts = Array.isArray(data.receipts) ? data.receipts : [];
    const payments =
      Array.isArray(data.payments) && data.payments.length
        ? data.payments
        : receipts;

    if (paymentsBody) {
      paymentsBody.innerHTML = payments.length
        ? payments
            .map((p) => {
              const matchedReceipt =
                receipts.find((r) => r.receipt_no && r.receipt_no === p.receipt_no) ||
                receipts.find((r) => r.payment_id && Number(r.payment_id) === Number(p.id)) ||
                {};
              const typeLabel = ITEM_TYPE_LABELS[p.item_type] || p.item_type;
              const rawName = p.item_name || p.appointment_service || "";
              const detail = rawName ? `${na(typeLabel)} - ${na(rawName)}` : na(typeLabel);
              const ref = p.transaction_ref ? ` (Ref: ${p.transaction_ref})` : "";
              const amountText = `${na(p.amount)} ${na(p.currency || "HKD")}`;
              const receiptNo = p.receipt_no || matchedReceipt.receipt_no;
              const timeVal = p.paid_at || p.issued_at || p.created_at || "NA";
              const dlUrl = p.download_url || matchedReceipt.download_url;
              const dl = dlUrl
                ? `<a class="dl-link" href="${esc(dlUrl)}" target="_blank" rel="noopener">下載收據</a>`
                : "NA";
              return `<tr>
                <td>${esc(detail + ref)}</td>
                <td>${esc(amountText)}</td>
                <td>${esc(p.method)}</td>
                <td>${paymentBadge(p.status || "Paid")}</td>
                <td>${esc(receiptNo)}</td>
                <td>${esc(String(timeVal).replace("T", " "))}</td>
                <td>${dl}</td>
              </tr>`;
            })
            .join("")
        : '<tr><td colspan="7">NA</td></tr>';
    }

    const pkgs = Array.isArray(data.packages) ? data.packages : [];
    if (packagesBody) {
      packagesBody.innerHTML = pkgs.length
        ? pkgs
            .map((p) => {
              const total = Number(p.total ?? (Number(p.used || 0) + Number(p.remaining || 0)));
              const used = Number(p.used || 0);
              const remaining = p.remaining ?? Math.max(total - used, 0);
              return `<tr>
                <td>${esc(p.name)}</td>
                <td>${esc(SERVICE_LABELS[p.service] || p.service)}</td>
                <td>${esc(total)}</td>
                <td>${esc(used)}</td>
                <td>${esc(remaining)}</td>
                <td>${esc(p.expiry_date)}</td>
                <td>${esc(p.status)}</td>
              </tr>`;
            })
            .join("")
        : '<tr><td colspan="7">NA</td></tr>';
    }

    const treatments = Array.isArray(data.treatments) ? data.treatments : [];
    if (treatmentsSection && treatmentsBody) {
      if (treatments.length) {
        treatmentsSection.style.display = "block";
        treatmentsBody.innerHTML = treatments
          .map(
            (t) => `<tr>
              <td>${esc(t.date)}</td>
              <td>${esc(SERVICE_LABELS[t.service] || t.service)}</td>
              <td>${esc(DOCTOR_LABELS[t.doctor] || t.doctor)}</td>
              <td>${esc(t.pain_score)}</td>
              <td>${esc(t.summary || t.notes)}</td>
            </tr>`
          )
          .join("");
      } else {
        treatmentsSection.style.display = "none";
      }
    }

    const followups = Array.isArray(data.followups) ? data.followups : [];
    if (followupsSection && followupsBody) {
      if (followups.length) {
        followupsSection.style.display = "block";
        followupsBody.innerHTML = followups
          .map(
            (f) => `<tr>
              <td>${esc(f.date)}</td>
              <td>${esc(f.next_followup_date)}</td>
              <td>${esc(f.status)}</td>
              <td>${esc(f.progress_rating)}</td>
              <td>${esc(f.summary || f.notes)}</td>
            </tr>`
          )
          .join("");
      } else {
        followupsSection.style.display = "none";
      }
    }
  }

  function renderAppointmentsTable(list) {
    if (!appointmentsBody) return;
    if (!Array.isArray(list) || list.length === 0) {
      appointmentsBody.innerHTML = '<tr><td colspan="7">NA</td></tr>';
      return;
    }

    appointmentsBody.innerHTML = list
      .map((a) => {
        const serviceText = SERVICE_LABELS[a.service] || a.service;
        const doctorText = DOCTOR_LABELS[a.doctor] || a.doctor;
        return `<tr>
          <td>#${esc(a.id)}</td>
          <td>${esc(serviceText)}</td>
          <td>${esc(doctorText)}</td>
          <td>${esc(a.appointment_date || a.date)}</td>
          <td>${esc(a.appointment_time || a.time)}</td>
          <td>${esc(a.status)}</td>
          <td>${paymentBadge(a.payment_status)}</td>
        </tr>`;
      })
      .join("");
  }

  function renderCalendar() {
    if (!calGrid || !calLabel) return;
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
        .map((a) => {
          const svc = SERVICE_LABELS[a.service] || a.service;
          return `<div class="cal-appt">${esc(a.appointment_time)} ${esc(svc)} (${esc(a.status)})</div>`;
        })
        .join("");
      html += `<div class="cal-day ${dayAppts.length ? "has-appt" : ""}"><div><strong>${day}</strong></div>${itemsHtml}</div>`;
    }

    calGrid.innerHTML = html;
  }

  if (calPrevBtn) {
    calPrevBtn.addEventListener("click", () => {
      currentMonth.setMonth(currentMonth.getMonth() - 1);
      renderCalendar();
    });
  }

  if (calNextBtn) {
    calNextBtn.addEventListener("click", () => {
      currentMonth.setMonth(currentMonth.getMonth() + 1);
      renderCalendar();
    });
  }

  if (logoutBtn) {
    logoutBtn.addEventListener("click", async () => {
      sessionStorage.removeItem(SNAPSHOT_KEY);
      await fetch("/patient/logout", {
        method: "POST",
        credentials: "include",
      }).catch(() => {});
      window.location.replace(LOGIN_URL);
    });
  }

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
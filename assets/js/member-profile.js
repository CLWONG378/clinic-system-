const API = "";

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

let allMembers = [];
let selectedPatientId = null;

function na(val) {
  if (val === null || val === undefined) return "NA";
  const str = String(val).trim();
  return str === "" ? "NA" : str;
}

function escapeHtml(val) {
  return na(val)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function redirectToAdminLogin() {
  sessionStorage.removeItem("lohas_admin_logged_in");
  window.location.href = "/pages/about.html?admin_login=1";
}

async function adminFetch(url, options = {}) {
  const res = await fetch(url, {
    cache: "no-store",
    credentials: "include",
    ...options,
  });
  if (res.status === 401) {
    redirectToAdminLogin();
    throw new Error("Admin session expired");
  }
  return res;
}

function getPatientIdFromUrl() {
  const params = new URLSearchParams(window.location.search);
  const id = params.get("id");
  return id && id.trim() !== "" ? id.trim() : null;
}

function getPatientId() {
  return selectedPatientId || getPatientIdFromUrl();
}

function setUrlPatientId(id) {
  const url = new URL(window.location.href);
  if (id) {
    url.searchParams.set("id", String(id));
  } else {
    url.searchParams.delete("id");
  }
  window.history.replaceState({}, "", url.toString());
}

function setTodayDefaults() {
  const today = new Date().toISOString().substring(0, 10);
  const followupDate = document.getElementById("followup-date");
  const treatmentDate = document.getElementById("treatment-date");
  if (followupDate && !followupDate.value) followupDate.value = today;
  if (treatmentDate && !treatmentDate.value) treatmentDate.value = today;
}

const fields = {
  name: document.getElementById("p-name"),
  phone: document.getElementById("p-phone"),
  email: document.getElementById("p-email"),
  birthday: document.getElementById("p-birthday"),
  gender: document.getElementById("p-gender"),
  address: document.getElementById("p-address"),
  medical_history: document.getElementById("p-medical-history"),
  notes: document.getElementById("p-notes"),
};

const currentLabels = {
  name: document.getElementById("cur-name"),
  phone: document.getElementById("cur-phone"),
  email: document.getElementById("cur-email"),
  birthday: document.getElementById("cur-birthday"),
  gender: document.getElementById("cur-gender"),
  address: document.getElementById("cur-address"),
  medical_history: document.getElementById("cur-medical-history"),
  notes: document.getElementById("cur-notes"),
};

function highlightSelectedMemberRow() {
  const tbody = document.getElementById("member-directory-tbody");
  if (!tbody) return;
  const activeId = String(selectedPatientId || "");
  tbody.querySelectorAll("tr[data-patient-id]").forEach((row) => {
    row.classList.toggle("is-selected", row.dataset.patientId === activeId);
  });
}

function renderMemberDirectory(members) {
  const tbody = document.getElementById("member-directory-tbody");
  const countEl = document.getElementById("member-directory-count");
  if (!tbody) return;

  const list = Array.isArray(members) ? members : [];
  if (countEl) {
    countEl.textContent = `共 ${list.length} 位會員（點選任一列載入檔案）`;
  }

  if (list.length === 0) {
    tbody.innerHTML = '<tr><td colspan="5">NA</td></tr>';
    return;
  }

  tbody.innerHTML = list
    .map((m) => {
      const idStr = String(m.id);
      const isSelected = selectedPatientId && String(selectedPatientId) === idStr;
      return `
        <tr class="member-row${isSelected ? " is-selected" : ""}" data-patient-id="${escapeHtml(idStr)}">
          <td>${escapeHtml(m.member_code)}</td>
          <td>${escapeHtml(m.name)}</td>
          <td>${escapeHtml(m.phone)}</td>
          <td>${escapeHtml(m.email)}</td>
          <td><button type="button" class="btn-secondary select-member-btn" data-patient-id="${escapeHtml(idStr)}">查看檔案</button></td>
        </tr>
      `;
    })
    .join("");
}

async function loadMemberDirectory(query = "") {
  const tbody = document.getElementById("member-directory-tbody");
  const countEl = document.getElementById("member-directory-count");
  if (tbody) tbody.innerHTML = '<tr><td colspan="5">載入中...</td></tr>';
  if (countEl) countEl.textContent = "載入會員列表中...";

  try {
    const endpoint = query
      ? `${API}/patients?q=${encodeURIComponent(query)}`
      : `${API}/patients`;
    const res = await adminFetch(endpoint);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const rows = await res.json();
    allMembers = Array.isArray(rows) ? rows : [];
    renderMemberDirectory(allMembers);
  } catch (error) {
    if (error.message === "Admin session expired") return;
    console.error("Error in loadMemberDirectory:", error);
    if (countEl) countEl.textContent = "無法載入會員列表";
    if (tbody) tbody.innerHTML = '<tr><td colspan="5">載入失敗</td></tr>';
  }
}

function renderAppointmentsTable(appts) {
  const tbody = document.getElementById("appointments-tbody");
  if (!tbody) return;

  if (!Array.isArray(appts) || appts.length === 0) {
    tbody.innerHTML = '<tr><td colspan="8">NA</td></tr>';
    return;
  }

  tbody.innerHTML = appts
    .map((a) => {
      const serviceText = SERVICE_LABELS[a.service] || a.service;
      const doctorText = DOCTOR_LABELS[a.doctor] || a.doctor;
      return `
        <tr>
          <td>${escapeHtml(a.id)}</td>
          <td>${escapeHtml(serviceText)}</td>
          <td>${escapeHtml(doctorText)}</td>
          <td>${escapeHtml(a.appointment_date || a.date)}</td>
          <td>${escapeHtml(a.appointment_time || a.time)}</td>
          <td>${escapeHtml(a.status)}</td>
          <td>${escapeHtml(a.payment_status)}</td>
          <td>${escapeHtml(a.notes)}</td>
        </tr>
      `;
    })
    .join("");
}

function renderPaymentsTable(payments, receipts) {
  const tbody = document.getElementById("payments-tbody");
  if (!tbody) return;

  if (!Array.isArray(payments) || payments.length === 0) {
    tbody.innerHTML = '<tr><td colspan="7">NA</td></tr>';
    return;
  }

  const rList = Array.isArray(receipts) ? receipts : [];

  tbody.innerHTML = payments
    .map((p, idx) => {
      const r = rList[idx] || {};
      const typeLabel = ITEM_TYPE_LABELS[p.item_type] || p.item_type;
      const rawName =
        p.item_name ||
        (p.appointment_service ? SERVICE_LABELS[p.appointment_service] || p.appointment_service : "");
      const itemLabel = rawName ? `${na(typeLabel)} - ${na(rawName)}` : na(typeLabel);
      const amtText =
        p.amount !== null && p.amount !== undefined && p.amount !== ""
          ? `${na(p.amount)} ${na(p.currency || "HKD")}`
          : "NA";
      const payDate = na(p.paid_at || p.created_at || p.appointment_date).replace("T", " ");
      const receiptNo = p.receipt_no || r.receipt_no;
      const downloadUrl = p.download_url || (r.id ? `/receipt/${r.id}/download` : null);
      const downloadHtml = downloadUrl
        ? `<a href="${escapeHtml(downloadUrl)}" target="_blank" rel="noopener noreferrer">下載</a>`
        : "NA";

      return `
        <tr>
          <td>${escapeHtml(itemLabel)}</td>
          <td>${escapeHtml(amtText)}</td>
          <td>${escapeHtml(p.method)}</td>
          <td>${escapeHtml(p.status)}</td>
          <td>${escapeHtml(receiptNo)}</td>
          <td>${escapeHtml(payDate)}</td>
          <td>${downloadHtml}</td>
        </tr>
      `;
    })
    .join("");
}

function clearProfileView(message = "請先在上方列表點選一位會員") {
  const badge = document.getElementById("member-code-badge");
  const metaEl = document.getElementById("profile-file-meta");
  const summaryEl = document.getElementById("profile-summary-bar");
  const statusEl = document.getElementById("profile-save-status");

  if (badge) badge.textContent = "";
  if (metaEl) metaEl.textContent = "檔案名稱: NA | 最後更新: NA";
  if (summaryEl) summaryEl.textContent = "會員編號: NA | 建立時間: NA";

  Object.keys(fields).forEach((key) => {
    if (fields[key]) fields[key].value = "";
    if (currentLabels[key]) currentLabels[key].textContent = "目前: NA";
  });

  renderAppointmentsTable([]);
  renderPaymentsTable([], []);

  const pkgBox = document.getElementById("packages");
  const trBox = document.getElementById("treatments");
  const fuBox = document.getElementById("followups");
  if (pkgBox) pkgBox.textContent = "NA";
  if (trBox) trBox.textContent = "NA";
  if (fuBox) fuBox.textContent = "NA";

  if (statusEl) {
    statusEl.style.color = "#4b5563";
    statusEl.textContent = message;
  }
}

async function loadProfile() {
  const id = getPatientId();
  const statusEl = document.getElementById("profile-save-status");
  if (!id) {
    clearProfileView("請先在上方列表點選一位會員");
    return;
  }

  try {
    const res = await adminFetch(`${API}/patient/${encodeURIComponent(id)}`);
    if (!res.ok) throw new Error("Failed to load patient data");

    const data = await res.json();
    const pf = data.profile_file || {};

    const badge = document.getElementById("member-code-badge");
    if (badge) {
      badge.textContent = data.member_code ? `(${data.member_code})` : "";
    }

    const metaEl = document.getElementById("profile-file-meta");
    const summaryEl = document.getElementById("profile-summary-bar");
    if (metaEl) {
      metaEl.textContent = `檔案名稱: ${na(pf.profile_file)} | 最後更新: ${na(pf.updated_at)}`;
    }
    if (summaryEl) {
      summaryEl.textContent = `會員編號: ${na(data.member_code || pf.member_code)} | 建立時間: ${na(data.created_at || pf.created_at)}`;
    }

    Object.keys(fields).forEach((key) => {
      const el = fields[key];
      const curEl = currentLabels[key];
      const rawVal = data[key] !== undefined ? data[key] : pf[key];
      const cleanVal = rawVal === null || rawVal === undefined ? "" : String(rawVal);
      if (el) el.value = cleanVal;
      if (curEl) curEl.textContent = `目前: ${na(cleanVal)}`;
    });

    const appts = Array.isArray(pf.appointments) && pf.appointments.length
      ? pf.appointments
      : data.appointments;
    renderAppointmentsTable(appts);
    renderPaymentsTable(data.payments, data.receipts);
    if (statusEl) {
      statusEl.style.color = "#4b5563";
      statusEl.textContent = "";
    }
  } catch (error) {
    if (error.message === "Admin session expired") return;
    console.error("Error in loadProfile:", error);
    if (statusEl) {
      statusEl.style.color = "#b91c1c";
      statusEl.textContent = "無法載入會員檔案";
    }
  }
}

async function loadPatientPackages() {
  const id = getPatientId();
  const box = document.getElementById("packages");
  if (!box) return;
  if (!id) {
    box.textContent = "NA";
    return;
  }

  try {
    const res = await adminFetch(`${API}/patient-packages/${encodeURIComponent(id)}`);
    const data = await res.json();
    if (!Array.isArray(data) || data.length === 0) {
      box.textContent = "NA";
      return;
    }

    box.innerHTML = data
      .map(
        (p) => `
          <div style="border-bottom:1px solid #e5e7eb; padding:8px 0;">
            <strong>${escapeHtml(p.name)}</strong> — 已用 ${escapeHtml(p.used)} / ${escapeHtml(p.total ?? p.used + p.remaining)} (剩餘 ${escapeHtml(p.remaining)}) | 到期: ${escapeHtml(p.expiry_date)} | 狀態: ${escapeHtml(p.status)}
          </div>
        `
      )
      .join("");
  } catch (error) {
    if (error.message === "Admin session expired") return;
    console.error("Error in loadPatientPackages:", error);
  }
}

async function loadPackageOptions() {
  const select = document.getElementById("package-select");
  if (!select) return;

  try {
    const res = await fetch(`${API}/packages`, { cache: "no-store" });
    const data = await res.json();
    select.innerHTML = '<option value="">請選擇套餐</option>';
    (data || []).forEach((p) => {
      const priceText = p.price != null ? ` ($${p.price})` : "";
      select.innerHTML += `<option value="${escapeHtml(p.id)}">${escapeHtml(p.name)} (${escapeHtml(p.sessions)}次)${escapeHtml(priceText)}</option>`;
    });
  } catch (error) {
    console.error("Error in loadPackageOptions:", error);
  }
}

async function loadTreatments() {
  const id = getPatientId();
  const box = document.getElementById("treatments");
  if (!box) return;
  if (!id) {
    box.textContent = "NA";
    return;
  }

  try {
    const res = await adminFetch(`${API}/treatment/${encodeURIComponent(id)}`);
    const data = await res.json();
    if (!Array.isArray(data) || data.length === 0) {
      box.textContent = "NA";
      return;
    }

    box.innerHTML = data
      .map((item) => {
        const serviceText = SERVICE_LABELS[item.service] || item.service;
        const doctorText = DOCTOR_LABELS[item.doctor] || item.doctor;
        const imgHtml = item.image
          ? `<div><img src="/uploads/${escapeHtml(item.image)}" width="220" style="max-width:100%; border-radius:4px; margin-top:6px;"></div>`
          : "";
        return `
          <div style="border-bottom:1px solid #e5e7eb; padding:8px 0;">
            <div><strong>日期:</strong> ${escapeHtml(item.date)} | <strong>服務:</strong> ${escapeHtml(serviceText)} | <strong>醫師:</strong> ${escapeHtml(doctorText)} | <strong>痛楚:</strong> ${escapeHtml(item.pain_score)}</div>
            <div>${escapeHtml(item.notes)}</div>
            ${imgHtml}
          </div>
        `;
      })
      .join("");
  } catch (error) {
    if (error.message === "Admin session expired") return;
    console.error("Error in loadTreatments:", error);
  }
}

async function loadFollowups() {
  const id = getPatientId();
  const box = document.getElementById("followups");
  if (!box) return;
  if (!id) {
    box.textContent = "NA";
    return;
  }

  try {
    const res = await adminFetch(`${API}/followup/${encodeURIComponent(id)}`);
    const data = await res.json();
    if (!Array.isArray(data) || data.length === 0) {
      box.textContent = "NA";
      return;
    }

    box.innerHTML = data
      .map(
        (item) => `
          <div style="border-bottom:1px solid #e5e7eb; padding:8px 0;">
            <div><strong>日期:</strong> ${escapeHtml(item.date)} | <strong>狀態:</strong> ${escapeHtml(item.status)} | <strong>進度:</strong> ${escapeHtml(item.progress_rating)} | <strong>下次跟進:</strong> ${escapeHtml(item.next_followup_date)}</div>
            <div>${escapeHtml(item.notes)}</div>
          </div>
        `
      )
      .join("");
  } catch (error) {
    if (error.message === "Admin session expired") return;
    console.error("Error in loadFollowups:", error);
  }
}

async function selectMember(id, shouldScroll = false) {
  if (!id) return;
  selectedPatientId = String(id);
  setUrlPatientId(selectedPatientId);
  highlightSelectedMemberRow();

  await Promise.all([
    loadProfile(),
    loadPatientPackages(),
    loadTreatments(),
    loadFollowups(),
  ]);

  if (shouldScroll) {
    const section = document.getElementById("server-profile-section");
    if (section) section.scrollIntoView({ behavior: "smooth", block: "start" });
  }
}

// --- Event Handlers ---

const directoryTbody = document.getElementById("member-directory-tbody");
if (directoryTbody) {
  directoryTbody.addEventListener("click", (event) => {
    const target = event.target.closest("tr[data-patient-id]");
    if (!target) return;
    const id = target.dataset.patientId;
    if (id) selectMember(id, true);
  });
}

const searchBtn = document.getElementById("member-search-btn");
const clearBtn = document.getElementById("member-clear-btn");
const refreshBtn = document.getElementById("member-refresh-btn");
const searchInput = document.getElementById("member-search-input");

if (searchBtn) {
  searchBtn.addEventListener("click", () => {
    loadMemberDirectory(searchInput ? searchInput.value.trim() : "");
  });
}
if (clearBtn) {
  clearBtn.addEventListener("click", () => {
    if (searchInput) searchInput.value = "";
    loadMemberDirectory("");
  });
}
if (refreshBtn) {
  refreshBtn.addEventListener("click", () => {
    loadMemberDirectory(searchInput ? searchInput.value.trim() : "");
  });
}
if (searchInput) {
  searchInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      loadMemberDirectory(searchInput.value.trim());
    }
  });
}

const saveProfileBtn = document.getElementById("save-profile-params-btn");
if (saveProfileBtn) {
  saveProfileBtn.onclick = async function () {
    const id = getPatientId();
    const statusEl = document.getElementById("profile-save-status");
    if (!id) return alert("請先在上方列表點選一位會員");

    if (statusEl) {
      statusEl.style.color = "#374151";
      statusEl.textContent = "正在儲存參數...";
    }

    const payload = {
      name: fields.name ? fields.name.value.trim() : "",
      phone: fields.phone ? fields.phone.value.trim() : "",
      email: fields.email ? fields.email.value.trim() : "",
      birthday: fields.birthday ? fields.birthday.value.trim() : "",
      gender: fields.gender ? fields.gender.value.trim() : "",
      address: fields.address ? fields.address.value.trim() : "",
      medical_history: fields.medical_history ? fields.medical_history.value.trim() : "",
      notes: fields.notes ? fields.notes.value.trim() : "",
    };

    try {
      const res = await adminFetch(`${API}/patient/${encodeURIComponent(id)}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.detail || "Save failed");
      }
      await Promise.all([
        loadProfile(),
        loadMemberDirectory(searchInput ? searchInput.value.trim() : ""),
      ]);
      if (statusEl) {
        statusEl.style.color = "#15803d";
        statusEl.textContent = "已更新資料庫 (Saved)";
      }
    } catch (error) {
      if (error.message === "Admin session expired") return;
      if (statusEl) {
        statusEl.style.color = "#b91c1c";
        statusEl.textContent = `儲存失敗: ${na(error.message)}`;
      }
    }
  };
}

const createPayBtn = document.getElementById("create-payment-receipt");
if (createPayBtn) {
  createPayBtn.onclick = async function () {
    const id = getPatientId();
    if (!id) return alert("請先在上方列表點選一位會員");

    const itemName = document.getElementById("pay-item-name").value.trim();
    const amount = parseFloat(document.getElementById("pay-amount").value);
    if (!itemName || isNaN(amount) || amount <= 0) {
      return alert("請輸入項目名稱及有效金額");
    }

    try {
      const res = await adminFetch(`${API}/payment/record`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          patient_id: Number(id),
          item_type: document.getElementById("pay-item-type").value,
          item_name: itemName,
          receipt_category: document.getElementById("pay-receipt-category").value || null,
          amount,
          method: document.getElementById("pay-method").value || "Online",
          transaction_ref: document.getElementById("pay-ref").value.trim(),
          diagnosis: document.getElementById("pay-diagnosis").value.trim(),
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const result = await res.json();
      alert(`收據已產生：${result.receipt?.receipt_no || ""}`);
      if (result.receipt && result.receipt.download_url) {
        window.open(result.receipt.download_url, "_blank");
      }
      await Promise.all([loadProfile(), loadPatientPackages()]);
    } catch (error) {
      if (error.message !== "Admin session expired") {
        alert("產生收據失敗：" + error.message);
      }
    }
  };
}

const addTreatmentBtn = document.getElementById("add-treatment");
if (addTreatmentBtn) {
  addTreatmentBtn.onclick = async function () {
    const id = getPatientId();
    if (!id) return alert("請先在上方列表點選一位會員");

    const serviceVal = document.getElementById("treatment-service").value;
    const doctorEl = document.getElementById("treatment-doctor");
    const painEl = document.getElementById("treatment-pain-score");

    const formData = new FormData();
    formData.append("patient_id", id);
    formData.append("date", document.getElementById("treatment-date").value);
    formData.append("notes", document.getElementById("treatment-notes").value);
    formData.append("service", serviceVal);
    if (doctorEl && doctorEl.value) formData.append("doctor", doctorEl.value);
    if (painEl && painEl.value !== "") formData.append("pain_score", painEl.value);

    const file = document.getElementById("treatment-image").files[0];
    if (file) formData.append("image", file);

    try {
      const uploadRes = await adminFetch(`${API}/treatment/upload`, {
        method: "POST",
        body: formData,
      });
      if (!uploadRes.ok) throw new Error(`Upload failed (${uploadRes.status})`);

      const consumeRes = await adminFetch(`${API}/consume-package`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ patient_id: Number(id), service: serviceVal }),
      });

      alert(consumeRes.ok ? "新增記錄成功（已自動扣減 1 次套餐）" : "新增記錄成功");
      await Promise.all([loadTreatments(), loadPatientPackages(), loadProfile()]);
    } catch (error) {
      if (error.message !== "Admin session expired") {
        alert("新增記錄失敗：" + error.message);
      }
    }
  };
}

const buyPackageBtn = document.getElementById("buy-package");
if (buyPackageBtn) {
  buyPackageBtn.onclick = async function () {
    const id = getPatientId();
    const packageId = document.getElementById("package-select").value;
    const expiryEl = document.getElementById("package-expiry");
    if (!id || !packageId) return alert("請選擇有效套餐");

    try {
      const res = await adminFetch(`${API}/patient-package`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          patient_id: Number(id),
          package_id: Number(packageId),
          purchase_date: new Date().toISOString().substring(0, 10),
          expiry_date: expiryEl && expiryEl.value ? expiryEl.value : null,
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      alert("套餐已加入");
      await Promise.all([loadPatientPackages(), loadProfile()]);
    } catch (error) {
      if (error.message !== "Admin session expired") {
        alert("購買套餐失敗：" + error.message);
      }
    }
  };
}

const addFollowupBtn = document.getElementById("add-followup");
if (addFollowupBtn) {
  addFollowupBtn.onclick = async function () {
    const id = getPatientId();
    if (!id) return alert("請先在上方列表點選一位會員");

    const nextDateEl = document.getElementById("followup-next-date");
    const progressEl = document.getElementById("followup-progress");

    try {
      const res = await adminFetch(`${API}/followup`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          patient_id: Number(id),
          date: document.getElementById("followup-date").value,
          next_followup_date: nextDateEl && nextDateEl.value ? nextDateEl.value : null,
          status: document.getElementById("followup-status").value,
          progress_rating: progressEl && progressEl.value ? progressEl.value : null,
          notes: document.getElementById("followup-notes").value,
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      alert("新增回訪記錄成功");
      await Promise.all([loadFollowups(), loadProfile()]);
    } catch (error) {
      if (error.message !== "Admin session expired") {
        alert("新增回訪失敗：" + error.message);
      }
    }
  };
}

const logoutBtn = document.getElementById("admin-logout-btn");
if (logoutBtn) {
  logoutBtn.addEventListener("click", async () => {
    try {
      await fetch(`${API}/admin/logout`, {
        method: "POST",
        credentials: "include",
      });
    } finally {
      redirectToAdminLogin();
    }
  });
}

// --- Initial Page Load ---
setTodayDefaults();
loadPackageOptions();
loadMemberDirectory().then(() => {
  const initialId = getPatientIdFromUrl();
  if (initialId) {
    selectMember(initialId, false);
  } else {
    clearProfileView("請先在上方列表點選一位會員");
  }
});
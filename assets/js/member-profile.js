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
let currentPatientData = null;

const editingState = {
  appointments: null,
  payments: null,
  packages: null,
  treatments: null,
  followups: null,
};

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

function setSectionStatus(elementId, message, isError = false) {
  const el = document.getElementById(elementId);
  if (!el) return;
  el.style.color = isError ? "#b91c1c" : "#15803d";
  el.textContent = message;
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

  const list = Array.isArray(appts) ? appts : [];
  if (list.length === 0) {
    tbody.innerHTML = '<tr><td colspan="9">NA</td></tr>';
    return;
  }

  tbody.innerHTML = list
    .map((a) => {
      const id = Number(a.id);
      const isEditing = editingState.appointments === id;
      const dateVal = a.appointment_date || a.date || "";
      const timeVal = a.appointment_time || a.time || "";
      const isPaid = String(a.payment_status || "").toLowerCase() === "paid";
      const payBadge = isPaid
        ? '<span class="badge badge-paid">Paid</span>'
        : '<span class="badge badge-unpaid">Unpaid</span>';

      if (!isEditing) {
        const serviceText = SERVICE_LABELS[a.service] || a.service;
        const doctorText = DOCTOR_LABELS[a.doctor] || a.doctor;
        return `
          <tr>
            <td>#${escapeHtml(id)}</td>
            <td>${escapeHtml(serviceText)}</td>
            <td>${escapeHtml(doctorText)}</td>
            <td>${escapeHtml(dateVal)}</td>
            <td>${escapeHtml(timeVal)}</td>
            <td>${escapeHtml(a.status)}</td>
            <td>${payBadge}</td>
            <td>${escapeHtml(a.notes)}</td>
            <td class="action-group">
              <button type="button" class="btn-secondary" data-appt-edit="${id}">編輯</button>
              ${!isPaid ? `<button type="button" class="btn-confirm-pay" data-appt-confirm="${id}">確認收款</button>` : ""}
              <button type="button" class="btn-danger" data-appt-del="${id}">刪除</button>
            </td>
          </tr>
        `;
      }

      const statuses = ["Pending", "Confirmed", "Completed", "Cancelled"];
      return `
        <tr>
          <td>#${escapeHtml(id)}</td>
          <td>
            <select class="param-select" id="appt-service-${id}">
              ${Object.entries(SERVICE_LABELS)
                .map(([k, lbl]) => `<option value="${escapeHtml(k)}" ${a.service === k ? "selected" : ""}>${escapeHtml(lbl)}</option>`)
                .join("")}
            </select>
          </td>
          <td>
            <select class="param-select" id="appt-doctor-${id}">
              <option value="">NA</option>
              ${Object.entries(DOCTOR_LABELS)
                .map(([k, lbl]) => `<option value="${escapeHtml(k)}" ${a.doctor === k ? "selected" : ""}>${escapeHtml(lbl)}</option>`)
                .join("")}
            </select>
          </td>
          <td><input class="param-input" type="date" id="appt-date-${id}" value="${escapeHtml(dateVal)}"></td>
          <td><input class="param-input" type="time" id="appt-time-${id}" value="${escapeHtml(timeVal)}"></td>
          <td>
            <select class="param-select" id="appt-status-${id}">
              ${statuses.map((s) => `<option value="${s}" ${a.status === s ? "selected" : ""}>${s}</option>`).join("")}
            </select>
          </td>
          <td>${payBadge}</td>
          <td><input class="param-input" type="text" id="appt-notes-${id}" value="${escapeHtml(a.notes || "")}"></td>
          <td class="action-group">
            <button type="button" class="btn-save" data-appt-save="${id}">儲存</button>
            <button type="button" class="btn-secondary" data-cancel-edit="appointments">取消</button>
          </td>
        </tr>
      `;
    })
    .join("");
}

function findReceiptForPayment(payment, receipts) {
  const list = Array.isArray(receipts) ? receipts : [];
  if (payment.receipt_no) {
    const byNo = list.find((r) => r.receipt_no === payment.receipt_no);
    if (byNo) return byNo;
  }
  const byPay = list.find((r) => r.payment_id && Number(r.payment_id) === Number(payment.id));
  if (byPay) return byPay;
  if (payment.appointment_id) {
    return list.find((r) => r.appointment_id && Number(r.appointment_id) === Number(payment.appointment_id)) || null;
  }
  return null;
}

function renderPaymentsTable(payments, receipts) {
  const tbody = document.getElementById("payments-tbody");
  if (!tbody) return;

  const list = Array.isArray(payments) ? payments : [];
  if (list.length === 0) {
    tbody.innerHTML = '<tr><td colspan="8">NA</td></tr>';
    return;
  }

  tbody.innerHTML = list
    .map((p) => {
      const id = Number(p.id);
      const isEditing = editingState.payments === id;
      const r = findReceiptForPayment(p, receipts) || {};
      const typeLabel = ITEM_TYPE_LABELS[p.item_type] || p.item_type;
      const rawName =
        p.item_name ||
        (p.appointment_service ? SERVICE_LABELS[p.appointment_service] || p.appointment_service : "");
      const itemLabel = rawName ? `${na(typeLabel)} - ${na(rawName)}` : na(typeLabel);
      const isPaid = String(p.status || "").toLowerCase() === "paid";
      const badge = isPaid
        ? '<span class="badge badge-paid">Paid</span>'
        : '<span class="badge badge-unpaid">Unpaid</span>';
      const payDate = na(p.paid_at || p.created_at || p.appointment_date).replace("T", " ");
      const receiptNo = p.receipt_no || r.receipt_no;
      const downloadUrl = p.download_url || (r.id ? `/receipt/${r.id}/download` : null);
      const downloadHtml = downloadUrl
        ? `<a href="${escapeHtml(downloadUrl)}" target="_blank" rel="noopener noreferrer">下載</a>`
        : "NA";

      if (!isEditing) {
        const amtText =
          p.amount !== null && p.amount !== undefined && p.amount !== ""
            ? `${na(p.amount)} ${na(p.currency || "HKD")}`
            : "NA";
        return `
          <tr>
            <td>${escapeHtml(itemLabel)}</td>
            <td>${escapeHtml(amtText)}</td>
            <td>${escapeHtml(p.method)}</td>
            <td>${badge}</td>
            <td>${escapeHtml(receiptNo)}</td>
            <td>${escapeHtml(payDate)}</td>
            <td>${downloadHtml}</td>
            <td class="action-group">
              <button type="button" class="btn-secondary" data-pay-edit="${id}">編輯</button>
              ${!isPaid && p.appointment_id
                ? `<button type="button" class="btn-confirm-pay" data-appt-confirm="${Number(p.appointment_id)}">確認收款</button>`
                : ""}
              <button type="button" class="btn-danger" data-pay-del="${id}">刪除</button>
            </td>
          </tr>
        `;
      }

      const statuses = ["Pending", "Unpaid", "Paid", "Refunded"];
      return `
        <tr>
          <td><input class="param-input" type="text" id="pay-name-${id}" value="${escapeHtml(p.item_name || "")}"></td>
          <td><input class="param-input" type="number" step="0.01" id="pay-amt-${id}" value="${escapeHtml(p.amount ?? 0)}"></td>
          <td><input class="param-input" type="text" id="pay-method-${id}" value="${escapeHtml(p.method || "")}"></td>
          <td>
            <select class="param-select" id="pay-status-${id}">
              ${statuses.map((s) => `<option value="${s}" ${p.status === s ? "selected" : ""}>${s}</option>`).join("")}
            </select>
          </td>
          <td colspan="2"><input class="param-input" type="text" id="pay-ref-${id}" placeholder="交易參考編號" value="${escapeHtml(p.transaction_ref || "")}"></td>
          <td>${downloadHtml}</td>
          <td class="action-group">
            <button type="button" class="btn-save" data-pay-save="${id}">儲存</button>
            <button type="button" class="btn-secondary" data-cancel-edit="payments">取消</button>
          </td>
        </tr>
      `;
    })
    .join("");
}

function renderPackagesTable(packages) {
  const tbody = document.getElementById("packages-tbody");
  if (!tbody) return;

  const list = Array.isArray(packages) ? packages : [];
  if (list.length === 0) {
    tbody.innerHTML = '<tr><td colspan="8">NA</td></tr>';
    return;
  }

  tbody.innerHTML = list
    .map((p) => {
      const id = Number(p.id);
      const isEditing = editingState.packages === id;
      const total = Number(p.total ?? (Number(p.used || 0) + Number(p.remaining || 0)));
      const used = Number(p.used || 0);
      const remaining = Math.max(total - used, 0);

      if (!isEditing) {
        return `
          <tr>
            <td>${escapeHtml(p.name)}</td>
            <td>${escapeHtml(SERVICE_LABELS[p.service] || p.service)}</td>
            <td>${total}</td>
            <td>${used}</td>
            <td>${remaining}</td>
            <td>${escapeHtml(p.expiry_date)}</td>
            <td>${escapeHtml(p.status)}</td>
            <td class="action-group">
              <button type="button" class="btn-secondary" data-pkg-edit="${id}">編輯</button>
              <button type="button" class="btn-danger" data-pkg-del="${id}">移除</button>
            </td>
          </tr>
        `;
      }

      const statuses = ["Active", "Completed", "Expired", "Cancelled"];
      return `
        <tr>
          <td>${escapeHtml(p.name)}</td>
          <td>${escapeHtml(SERVICE_LABELS[p.service] || p.service)}</td>
          <td>${total}</td>
          <td><input class="param-input" type="number" min="0" max="${total}" id="pkg-used-${id}" value="${used}"></td>
          <td>-</td>
          <td><input class="param-input" type="date" id="pkg-exp-${id}" value="${escapeHtml(p.expiry_date || "")}"></td>
          <td>
            <select class="param-select" id="pkg-status-${id}">
              ${statuses.map((s) => `<option value="${s}" ${p.status === s ? "selected" : ""}>${s}</option>`).join("")}
            </select>
          </td>
          <td class="action-group">
            <button type="button" class="btn-save" data-pkg-save="${id}">儲存</button>
            <button type="button" class="btn-secondary" data-cancel-edit="packages">取消</button>
          </td>
        </tr>
      `;
    })
    .join("");
}

function renderTreatmentsTable(treatments) {
  const tbody = document.getElementById("treatments-tbody");
  if (!tbody) return;

  const list = Array.isArray(treatments) ? treatments : [];
  if (list.length === 0) {
    tbody.innerHTML = '<tr><td colspan="7">NA</td></tr>';
    return;
  }

  tbody.innerHTML = list
    .map((item) => {
      const id = Number(item.id);
      const isEditing = editingState.treatments === id;
      const imgHtml = item.image
        ? `<a href="/uploads/${escapeHtml(item.image)}" target="_blank" rel="noopener noreferrer">查看</a>`
        : "NA";

      if (!isEditing) {
        return `
          <tr>
            <td>${escapeHtml(item.date)}</td>
            <td>${escapeHtml(SERVICE_LABELS[item.service] || item.service)}</td>
            <td>${escapeHtml(DOCTOR_LABELS[item.doctor] || item.doctor)}</td>
            <td>${escapeHtml(item.pain_score)}</td>
            <td>${escapeHtml(item.notes)}</td>
            <td>${imgHtml}</td>
            <td class="action-group">
              <button type="button" class="btn-secondary" data-trt-edit="${id}">編輯</button>
              <button type="button" class="btn-danger" data-trt-del="${id}">刪除</button>
            </td>
          </tr>
        `;
      }

      return `
        <tr>
          <td><input class="param-input" type="date" id="trt-date-${id}" value="${escapeHtml(item.date || "")}"></td>
          <td>
            <select class="param-select" id="trt-service-${id}">
              ${Object.entries(SERVICE_LABELS)
                .map(([k, lbl]) => `<option value="${escapeHtml(k)}" ${item.service === k ? "selected" : ""}>${escapeHtml(lbl)}</option>`)
                .join("")}
            </select>
          </td>
          <td>
            <select class="param-select" id="trt-doctor-${id}">
              <option value="">NA</option>
              ${Object.entries(DOCTOR_LABELS)
                .map(([k, lbl]) => `<option value="${escapeHtml(k)}" ${item.doctor === k ? "selected" : ""}>${escapeHtml(lbl)}</option>`)
                .join("")}
            </select>
          </td>
          <td><input class="param-input" type="number" min="0" max="10" id="trt-pain-${id}" value="${escapeHtml(item.pain_score ?? "")}"></td>
          <td><input class="param-input" type="text" id="trt-notes-${id}" value="${escapeHtml(item.notes || "")}"></td>
          <td>${imgHtml}</td>
          <td class="action-group">
            <button type="button" class="btn-save" data-trt-save="${id}">儲存</button>
            <button type="button" class="btn-secondary" data-cancel-edit="treatments">取消</button>
          </td>
        </tr>
      `;
    })
    .join("");
}

function renderFollowupsTable(followups) {
  const tbody = document.getElementById("followups-tbody");
  if (!tbody) return;

  const list = Array.isArray(followups) ? followups : [];
  if (list.length === 0) {
    tbody.innerHTML = '<tr><td colspan="6">NA</td></tr>';
    return;
  }

  tbody.innerHTML = list
    .map((item) => {
      const id = Number(item.id);
      const isEditing = editingState.followups === id;

      if (!isEditing) {
        return `
          <tr>
            <td>${escapeHtml(item.date)}</td>
            <td>${escapeHtml(item.next_followup_date)}</td>
            <td>${escapeHtml(item.status)}</td>
            <td>${escapeHtml(item.progress_rating)}</td>
            <td>${escapeHtml(item.notes)}</td>
            <td class="action-group">
              <button type="button" class="btn-secondary" data-fup-edit="${id}">編輯</button>
              <button type="button" class="btn-danger" data-fup-del="${id}">刪除</button>
            </td>
          </tr>
        `;
      }

      return `
        <tr>
          <td><input class="param-input" type="date" id="fup-date-${id}" value="${escapeHtml(item.date || "")}"></td>
          <td><input class="param-input" type="date" id="fup-next-${id}" value="${escapeHtml(item.next_followup_date || "")}"></td>
          <td><input class="param-input" type="text" id="fup-status-${id}" value="${escapeHtml(item.status || "")}"></td>
          <td><input class="param-input" type="text" id="fup-prog-${id}" value="${escapeHtml(item.progress_rating || "")}"></td>
          <td><input class="param-input" type="text" id="fup-notes-${id}" value="${escapeHtml(item.notes || "")}"></td>
          <td class="action-group">
            <button type="button" class="btn-save" data-fup-save="${id}">儲存</button>
            <button type="button" class="btn-secondary" data-cancel-edit="followups">取消</button>
          </td>
        </tr>
      `;
    })
    .join("");
}

function clearProfileView(message = "請先在上方列表點選一位會員") {
  currentPatientData = null;
  Object.keys(editingState).forEach((k) => { editingState[k] = null; });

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
  renderPackagesTable([]);
  renderTreatmentsTable([]);
  renderFollowupsTable([]);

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
    currentPatientData = data;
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

    renderAppointmentsTable(data.appointments || []);
    renderPaymentsTable(data.payments || [], data.receipts || []);
    renderPackagesTable(data.packages || []);
    renderTreatmentsTable(data.treatments || []);
    renderFollowupsTable(data.followups || []);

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

async function selectMember(id, shouldScroll = false) {
  if (!id) return;
  selectedPatientId = String(id);
  Object.keys(editingState).forEach((k) => { editingState[k] = null; });
  setUrlPatientId(selectedPatientId);
  highlightSelectedMemberRow();

  await loadProfile();

  if (shouldScroll) {
    const section = document.getElementById("server-profile-section");
    if (section) section.scrollIntoView({ behavior: "smooth", block: "start" });
  }
}

// --- Directory & Search Handlers ---
const searchInput = document.getElementById("member-search-input");
const searchBtn = document.getElementById("member-search-btn");
const clearBtn = document.getElementById("member-clear-btn");
const refreshBtn = document.getElementById("member-refresh-btn");
const directoryTbody = document.getElementById("member-directory-tbody");

if (directoryTbody) {
  directoryTbody.addEventListener("click", (event) => {
    const target = event.target.closest("tr[data-patient-id]");
    if (!target) return;
    const id = target.dataset.patientId;
    if (id) selectMember(id, true);
  });
}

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

// --- Delete Member Profile ---
const deleteMemberBtn = document.getElementById("delete-member-btn");
if (deleteMemberBtn) {
  deleteMemberBtn.addEventListener("click", async () => {
    const id = getPatientId();
    if (!id) return alert("請先在上方列表點選一位會員");

    const memberName = fields.name?.value.trim() || currentPatientData?.name || `#${id}`;
    if (!confirm(`確定要永久刪除會員「${memberName}」(ID: ${id}) 及其所有預約、付款、收據、套餐與記錄嗎？此操作無法復原。`)) {
      return;
    }

    try {
      const res = await adminFetch(`${API}/patient/${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || `HTTP ${res.status}`);

      selectedPatientId = null;
      setUrlPatientId(null);
      clearProfileView("已刪除該會員檔案");
      await loadMemberDirectory(searchInput ? searchInput.value.trim() : "");
      alert("會員檔案已刪除");
    } catch (error) {
      if (error.message !== "Admin session expired") {
        setSectionStatus("profile-save-status", `刪除失敗：${error.message}`, true);
      }
    }
  });
}

// --- Delegated Inline Edit / Save / Cancel / Confirm / Delete Handlers ---
document.addEventListener("click", async (event) => {
  const btn = event.target.closest("button");
  if (!btn) return;

  if (btn.dataset.cancelEdit) {
    const section = btn.dataset.cancelEdit;
    editingState[section] = null;
    if (currentPatientData) {
      if (section === "appointments") renderAppointmentsTable(currentPatientData.appointments);
      if (section === "payments") renderPaymentsTable(currentPatientData.payments, currentPatientData.receipts);
      if (section === "packages") renderPackagesTable(currentPatientData.packages);
      if (section === "treatments") renderTreatmentsTable(currentPatientData.treatments);
      if (section === "followups") renderFollowupsTable(currentPatientData.followups);
    }
    return;
  }

  try {
    // 1. Appointments
    if (btn.dataset.apptEdit) {
      editingState.appointments = Number(btn.dataset.apptEdit);
      renderAppointmentsTable(currentPatientData?.appointments || []);
    } else if (btn.dataset.apptSave) {
      const apptId = Number(btn.dataset.apptSave);
      const status = document.getElementById(`appt-status-${apptId}`).value;
      if (status === "Cancelled" && !confirm(`確定要取消預約 #${apptId} 嗎？`)) return;

      const res = await adminFetch(`${API}/appointment/${apptId}/details`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          service: document.getElementById(`appt-service-${apptId}`).value,
          doctor: document.getElementById(`appt-doctor-${apptId}`).value,
          appointment_date: document.getElementById(`appt-date-${apptId}`).value,
          appointment_time: document.getElementById(`appt-time-${apptId}`).value,
          status,
          notes: document.getElementById(`appt-notes-${apptId}`).value.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || `HTTP ${res.status}`);
      editingState.appointments = null;
      setSectionStatus("appointments-status", `已更新預約 #${apptId}`);
      await loadProfile();
    } else if (btn.dataset.apptConfirm) {
      const apptId = Number(btn.dataset.apptConfirm);
      const amtStr = prompt("請確認收款金額 (HKD):", "700");
      if (amtStr === null) return;
      const amount = Number(amtStr);
      if (isNaN(amount) || amount <= 0) {
        setSectionStatus("appointments-status", "請輸入有效收款金額", true);
        return;
      }
      const method = (prompt("付款方式 (FPS / PayMe / Cash / Online):", "FPS") || "FPS").trim();
      const res = await adminFetch(`${API}/payment/confirm`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ appointment_id: apptId, amount, method, transaction_ref: "" }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || `HTTP ${res.status}`);
      setSectionStatus("appointments-status", `已確認預約 #${apptId} 收款並開立收據 ${data.receipt?.receipt_no || ""}`);
      await loadProfile();
    } else if (btn.dataset.apptDel) {
      const apptId = Number(btn.dataset.apptDel);
      if (!confirm(`確定要刪除預約記錄 #${apptId} 嗎？`)) return;
      const res = await adminFetch(`${API}/appointment/${apptId}`, { method: "DELETE" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || `HTTP ${res.status}`);
      setSectionStatus("appointments-status", `已刪除預約 #${apptId}`);
      await loadProfile();
    }

    // 2. Payments & Receipts
    else if (btn.dataset.payEdit) {
      editingState.payments = Number(btn.dataset.payEdit);
      renderPaymentsTable(currentPatientData?.payments || [], currentPatientData?.receipts || []);
    } else if (btn.dataset.paySave) {
      const payId = Number(btn.dataset.paySave);
      const reason = prompt("防誤改提示：請輸入修改付款記錄的原因：");
      if (!reason || !reason.trim()) {
        setSectionStatus("payments-status", "已取消：必須填寫修改原因", true);
        return;
      }
      const res = await adminFetch(`${API}/payment/${payId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          item_name: document.getElementById(`pay-name-${payId}`).value.trim(),
          amount: Number(document.getElementById(`pay-amt-${payId}`).value),
          method: document.getElementById(`pay-method-${payId}`).value.trim(),
          status: document.getElementById(`pay-status-${payId}`).value,
          transaction_ref: document.getElementById(`pay-ref-${payId}`).value.trim(),
          reason: reason.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || `HTTP ${res.status}`);
      editingState.payments = null;
      setSectionStatus("payments-status", `已更新付款記錄 #${payId}`);
      await loadProfile();
    } else if (btn.dataset.payDel) {
      const payId = Number(btn.dataset.payDel);
      if (!confirm(`確定要刪除付款及相關收據記錄 #${payId} 嗎？`)) return;
      const res = await adminFetch(`${API}/payment/${payId}`, { method: "DELETE" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || `HTTP ${res.status}`);
      setSectionStatus("payments-status", `已刪除付款及收據記錄 #${payId}`);
      await loadProfile();
    }

    // 3. Packages
    else if (btn.dataset.pkgEdit) {
      editingState.packages = Number(btn.dataset.pkgEdit);
      renderPackagesTable(currentPatientData?.packages || []);
    } else if (btn.dataset.pkgSave) {
      const pkgId = Number(btn.dataset.pkgSave);
      const res = await adminFetch(`${API}/patient-package/${pkgId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          used_sessions: Number(document.getElementById(`pkg-used-${pkgId}`).value),
          expiry_date: document.getElementById(`pkg-exp-${pkgId}`).value || null,
          status: document.getElementById(`pkg-status-${pkgId}`).value,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || `HTTP ${res.status}`);
      editingState.packages = null;
      setSectionStatus("packages-status", `已更新會員套餐 #${pkgId}`);
      await loadProfile();
    } else if (btn.dataset.pkgDel) {
      const pkgId = Number(btn.dataset.pkgDel);
      if (!confirm(`確定要移除會員套餐 #${pkgId} 嗎？`)) return;
      const res = await adminFetch(`${API}/patient-package/${pkgId}`, { method: "DELETE" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || `HTTP ${res.status}`);
      setSectionStatus("packages-status", `已移除會員套餐 #${pkgId}`);
      await loadProfile();
    }

    // 4. Treatments
    else if (btn.dataset.trtEdit) {
      editingState.treatments = Number(btn.dataset.trtEdit);
      renderTreatmentsTable(currentPatientData?.treatments || []);
    } else if (btn.dataset.trtSave) {
      const trtId = Number(btn.dataset.trtSave);
      const painRaw = document.getElementById(`trt-pain-${trtId}`).value;
      const res = await adminFetch(`${API}/treatment/${trtId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          date: document.getElementById(`trt-date-${trtId}`).value,
          service: document.getElementById(`trt-service-${trtId}`).value,
          doctor: document.getElementById(`trt-doctor-${trtId}`).value,
          pain_score: painRaw === "" ? null : Number(painRaw),
          notes: document.getElementById(`trt-notes-${trtId}`).value.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || `HTTP ${res.status}`);
      editingState.treatments = null;
      setSectionStatus("treatments-status", `已更新服務記錄 #${trtId}`);
      await loadProfile();
    } else if (btn.dataset.trtDel) {
      const trtId = Number(btn.dataset.trtDel);
      if (!confirm(`確定要刪除服務記錄 #${trtId} 嗎？`)) return;
      const res = await adminFetch(`${API}/treatment/${trtId}`, { method: "DELETE" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || `HTTP ${res.status}`);
      setSectionStatus("treatments-status", `已刪除服務記錄 #${trtId}`);
      await loadProfile();
    }

    // 5. Follow-ups
    else if (btn.dataset.fupEdit) {
      editingState.followups = Number(btn.dataset.fupEdit);
      renderFollowupsTable(currentPatientData?.followups || []);
    } else if (btn.dataset.fupSave) {
      const fupId = Number(btn.dataset.fupSave);
      const res = await adminFetch(`${API}/followup/${fupId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          date: document.getElementById(`fup-date-${fupId}`).value,
          next_followup_date: document.getElementById(`fup-next-${fupId}`).value || null,
          status: document.getElementById(`fup-status-${fupId}`).value.trim(),
          progress_rating: document.getElementById(`fup-prog-${fupId}`).value.trim(),
          notes: document.getElementById(`fup-notes-${fupId}`).value.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || `HTTP ${res.status}`);
      editingState.followups = null;
      setSectionStatus("followups-status", `已更新回訪記錄 #${fupId}`);
      await loadProfile();
    } else if (btn.dataset.fupDel) {
      const fupId = Number(btn.dataset.fupDel);
      if (!confirm(`確定要刪除回訪記錄 #${fupId} 嗎？`)) return;
      const res = await adminFetch(`${API}/followup/${fupId}`, { method: "DELETE" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || `HTTP ${res.status}`);
      setSectionStatus("followups-status", `已刪除回訪記錄 #${fupId}`);
      await loadProfile();
    }
  } catch (error) {
    if (error.message === "Admin session expired") return;
    const statusTarget =
      btn.dataset.apptEdit || btn.dataset.apptSave || btn.dataset.apptConfirm || btn.dataset.apptDel ? "appointments-status" :
      btn.dataset.payEdit || btn.dataset.paySave || btn.dataset.payDel ? "payments-status" :
      btn.dataset.pkgEdit || btn.dataset.pkgSave || btn.dataset.pkgDel ? "packages-status" :
      btn.dataset.trtEdit || btn.dataset.trtSave || btn.dataset.trtDel ? "treatments-status" :
      "followups-status";
    setSectionStatus(statusTarget, `操作失敗：${error.message}`, true);
  }
});

// --- Profile Save / Create Actions ---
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
      await loadProfile();
    } catch (error) {
      if (error.message !== "Admin session expired") {
        setSectionStatus("payments-status", `產生收據失敗：${error.message}`, true);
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

      if (consumeRes.ok) {
        setSectionStatus("treatments-status", "新增記錄成功（已自動扣減 1 次套餐）");
      } else if (consumeRes.status === 404) {
        setSectionStatus("treatments-status", "新增記錄成功（無可用套餐，未扣減堂數）");
      } else {
        setSectionStatus("treatments-status", `新增記錄成功，但扣減套餐失敗 (${consumeRes.status})`, true);
      }
      await loadProfile();
    } catch (error) {
      if (error.message !== "Admin session expired") {
        setSectionStatus("treatments-status", `新增記錄失敗：${error.message}`, true);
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
      setSectionStatus("packages-status", "套餐已加入");
      await loadProfile();
    } catch (error) {
      if (error.message !== "Admin session expired") {
        setSectionStatus("packages-status", `購買套餐失敗：${error.message}`, true);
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
      setSectionStatus("followups-status", "新增回訪記錄成功");
      await loadProfile();
    } catch (error) {
      if (error.message !== "Admin session expired") {
        setSectionStatus("followups-status", `新增回訪失敗：${error.message}`, true);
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
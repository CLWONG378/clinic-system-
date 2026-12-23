const SERVICE_NAMES = {
  spinal_correction: "脊柱矯正 (Spinal Correction)",
  pain_rehabilitation: "疼痛康復 (Pain Rehabilitation)",
  postpartum_recovery: "產後康復 (Postpartum Recovery)",
  posture_adjustment: "體態調整 (Posture Adjustment)",
  foot_treatment: "足科治療 (Foot Treatment)",
  chinese_orthopedics: "中醫骨科 (Chinese Orthopedics)",
  psychological_consultation: "心理諮詢 (Psychological Consultation)",
  nutrition: "營養食療 (Nutrition)",
  online_consultation: "網上診症 (Online Consultation)",
};

const DOCTOR_NAMES = {
  wong_yat_tak: "王溢德 醫師",
  wong_yat_ki: "王溢琪 醫師",
};

const METRIC_CONFIG = {
  patients: {
    title: "會員總數明細 (Members)",
    endpoints: ["/dashboard/details?metric=patients", "/patients"],
  },
  bookings: {
    title: "有效預約明細 (Active Bookings)",
    endpoints: ["/dashboard/details?metric=bookings", "/appointments?active=1", "/appointments"],
  },
  treatments: {
    title: "服務記錄明細 (Treatments)",
    endpoints: ["/dashboard/details?metric=treatments", "/treatments", "/treatment"],
  },
  followups: {
    title: "跟進記錄明細 (Follow-ups)",
    endpoints: ["/dashboard/details?metric=followups", "/followups", "/followup"],
  },
  paid: {
    title: "已收款項明細 (Paid HKD)",
    endpoints: ["/dashboard/details?metric=paid", "/payments?status=paid", "/payments"],
  },
};

let activeMetric = null;
let currentDetailRows = [];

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

function escapeHtml(val) {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function safeUrl(url) {
  if (!url || typeof url !== "string") return "";
  const trimmed = url.trim();
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) return trimmed;
  return "";
}

function formatHkd(amount) {
  return `HK$${Number(amount || 0).toLocaleString("en-HK", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;
}

function extractRows(payload) {
  if (Array.isArray(payload)) return payload;
  if (payload && Array.isArray(payload.items)) return payload.items;
  if (payload && Array.isArray(payload.rows)) return payload.rows;
  if (payload && Array.isArray(payload.data)) return payload.data;
  return [];
}

async function fetchMetricRows(metric) {
  const config = METRIC_CONFIG[metric];
  if (!config) return [];

  let lastError = null;
  for (const url of config.endpoints) {
    try {
      const res = await adminFetch(url);
      if (res.status === 404) continue;
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      return extractRows(json);
    } catch (err) {
      if (err.message === "Admin session expired") throw err;
      lastError = err;
    }
  }
  if (lastError) throw lastError;
  return [];
}

function memberLinkHtml(patientId, label = "查看檔案") {
  if (!patientId) return "-";
  const href = `/admin/member-profile.html?id=${encodeURIComponent(patientId)}`;
  return `<a class="detail-link" href="${escapeHtml(href)}">${escapeHtml(label)}</a>`;
}

function renderMetricTable(metric, rows) {
  const contentEl = document.getElementById("detail-content");
  const metaEl = document.getElementById("detail-meta");
  if (!contentEl) return;

  if (metaEl) {
    metaEl.textContent = `顯示 ${rows.length} 筆記錄`;
  }

  if (!rows.length) {
    contentEl.innerHTML = "<p>目前沒有符合的明細記錄。</p>";
    return;
  }

  let headers = [];
  let bodyRows = "";

  if (metric === "patients") {
    headers = ["編號", "姓名", "電話", "電郵", "登記日期", "操作"];
    bodyRows = rows
      .map((r) => {
        const pid = r.id ?? r.patient_id;
        return `<tr>
          <td>${escapeHtml(r.member_code || pid || "-")}</td>
          <td>${escapeHtml(r.name || "-")}</td>
          <td>${escapeHtml(r.phone || "-")}</td>
          <td>${escapeHtml(r.email || "-")}</td>
          <td>${escapeHtml(String(r.created_at || "").substring(0, 10) || "-")}</td>
          <td>${memberLinkHtml(pid)}</td>
        </tr>`;
      })
      .join("");
  } else if (metric === "bookings") {
    headers = ["預約 ID", "會員", "服務", "醫師", "日期 / 時間", "狀態", "付款", "操作"];
    bodyRows = rows
      .map((r) => {
        const pid = r.patient_id;
        const svc = SERVICE_NAMES[r.service] || r.service || "-";
        const doc = DOCTOR_NAMES[r.doctor] || r.doctor || "-";
        const dt = `${r.appointment_date || r.date || "-"} ${r.appointment_time || r.time || ""}`.trim();
        return `<tr>
          <td>#${escapeHtml(r.id ?? "-")}</td>
          <td>${escapeHtml(r.patient_name || r.name || pid || "-")}</td>
          <td>${escapeHtml(svc)}</td>
          <td>${escapeHtml(doc)}</td>
          <td>${escapeHtml(dt)}</td>
          <td>${escapeHtml(r.status || "-")}</td>
          <td>${escapeHtml(r.payment_status || "-")}</td>
          <td>${memberLinkHtml(pid)}</td>
        </tr>`;
      })
      .join("");
  } else if (metric === "treatments") {
    headers = ["日期", "會員", "服務", "醫師", "痛楚", "備註", "操作"];
    bodyRows = rows
      .map((r) => {
        const pid = r.patient_id;
        const svc = SERVICE_NAMES[r.service] || r.service || "-";
        const doc = DOCTOR_NAMES[r.doctor] || r.doctor || "-";
        return `<tr>
          <td>${escapeHtml(r.date || "-")}</td>
          <td>${escapeHtml(r.patient_name || r.name || pid || "-")}</td>
          <td>${escapeHtml(svc)}</td>
          <td>${escapeHtml(doc)}</td>
          <td>${escapeHtml(r.pain_score ?? "-")}</td>
          <td>${escapeHtml(r.notes || "-")}</td>
          <td>${memberLinkHtml(pid)}</td>
        </tr>`;
      })
      .join("");
  } else if (metric === "followups") {
    headers = ["日期", "會員", "下次跟進", "狀態", "進度", "備註", "操作"];
    bodyRows = rows
      .map((r) => {
        const pid = r.patient_id;
        return `<tr>
          <td>${escapeHtml(r.date || "-")}</td>
          <td>${escapeHtml(r.patient_name || r.name || pid || "-")}</td>
          <td>${escapeHtml(r.next_followup_date || "-")}</td>
          <td>${escapeHtml(r.status || "-")}</td>
          <td>${escapeHtml(r.progress_rating || "-")}</td>
          <td>${escapeHtml(r.notes || "-")}</td>
          <td>${memberLinkHtml(pid)}</td>
        </tr>`;
      })
      .join("");
  } else if (metric === "paid") {
    headers = ["收據編號", "會員", "項目", "金額", "方式", "時間", "收據"];
    bodyRows = rows
      .filter((r) => !r.status || String(r.status).toLowerCase() === "paid")
      .map((r) => {
        const dl = safeUrl(r.download_url || (r.receipt_id ? `/receipt/${r.receipt_id}/download` : ""));
        const dlHtml = dl
          ? `<a class="detail-link" href="${escapeHtml(dl)}" target="_blank" rel="noopener noreferrer">下載</a>`
          : "-";
        return `<tr>
          <td>${escapeHtml(r.receipt_no || r.id || "-")}</td>
          <td>${escapeHtml(r.patient_name || r.name || r.patient_id || "-")}</td>
          <td>${escapeHtml(r.item_name || r.item_type || "-")}</td>
          <td>${escapeHtml(formatHkd(r.amount))}</td>
          <td>${escapeHtml(r.method || "-")}</td>
          <td>${escapeHtml(String(r.paid_at || r.created_at || "").replace("T", " ") || "-")}</td>
          <td>${dlHtml}</td>
        </tr>`;
      })
      .join("");
    if (!bodyRows) {
      contentEl.innerHTML = "<p>目前沒有符合的已收款項明細。</p>";
      return;
    }
  }

  contentEl.innerHTML = `
    <table class="detail-table">
      <thead><tr>${headers.map((h) => `<th>${escapeHtml(h)}</th>`).join("")}</tr></thead>
      <tbody>${bodyRows}</tbody>
    </table>
  `;
}

function setActiveCard(metric) {
  document.querySelectorAll(".dashboard-card.is-clickable").forEach((card) => {
    const isMatch = Boolean(metric) && card.dataset.metric === metric;
    card.classList.toggle("is-active", isMatch);
    card.setAttribute("aria-expanded", isMatch ? "true" : "false");
  });
}

async function openMetricDetail(metric) {
  const config = METRIC_CONFIG[metric];
  const panel = document.getElementById("dashboard-detail-panel");
  const titleEl = document.getElementById("detail-title");
  const metaEl = document.getElementById("detail-meta");
  const contentEl = document.getElementById("detail-content");
  const searchEl = document.getElementById("detail-search");

  if (!config || !panel) return;

  activeMetric = metric;
  setActiveCard(metric);
  panel.hidden = false;

  if (titleEl) titleEl.textContent = config.title;
  if (metaEl) metaEl.textContent = "載入中...";
  if (contentEl) contentEl.innerHTML = "<p>正在讀取明細...</p>";
  if (searchEl) searchEl.value = "";

  try {
    const rows = await fetchMetricRows(metric);
    if (activeMetric !== metric) return;
    currentDetailRows = rows;
    renderMetricTable(metric, currentDetailRows);
  } catch (error) {
    if (error.message === "Admin session expired") return;
    console.error(`Failed to load ${metric} details:`, error);
    if (metaEl) metaEl.textContent = "";
    if (contentEl) {
      contentEl.innerHTML = "<p style='color:#b91c1c;'>無法載入明細，請稍後再試或檢查後端端點。</p>";
    }
  }
}

function closeMetricDetail() {
  activeMetric = null;
  currentDetailRows = [];
  setActiveCard(null);
  const panel = document.getElementById("dashboard-detail-panel");
  if (panel) panel.hidden = true;
}

async function loadDashboard() {
  const serviceBox = document.getElementById("services");

  try {
    const sessionRes = await adminFetch("/admin/session");
    if (!sessionRes.ok) {
      redirectToAdminLogin();
      return;
    }

    const response = await adminFetch("/dashboard");
    if (!response.ok) {
      throw new Error(`HTTP error! Status: ${response.status}`);
    }

    const data = await response.json();

    const patientsEl = document.getElementById("total-patients");
    const bookingsEl = document.getElementById("total-bookings");
    const treatmentsEl = document.getElementById("total-treatments");
    const followupsEl = document.getElementById("total-followups");
    const paidEl = document.getElementById("total-paid-hkd");

    if (patientsEl) patientsEl.textContent = data.patients ?? 0;
    if (bookingsEl) bookingsEl.textContent = data.bookings ?? 0;
    if (treatmentsEl) treatmentsEl.textContent = data.treatments ?? 0;
    if (followupsEl && data.followups !== undefined) {
      followupsEl.textContent = data.followups;
    }
    if (paidEl && data.paid_amount_hkd !== undefined) {
      paidEl.textContent = formatHkd(data.paid_amount_hkd);
    }

    if (activeMetric) {
      openMetricDetail(activeMetric);
    }

    if (!serviceBox) return;
    serviceBox.innerHTML = "";

    if (Array.isArray(data.services) && data.services.length > 0) {
      const list = document.createElement("div");
      list.className = "popular-services-list";

      data.services.forEach((item) => {
        const displayName = SERVICE_NAMES[item.name] || item.name || "未分類 (Unspecified)";
        const count = Number(item.count) || 0;

        const row = document.createElement("p");
        const strong = document.createElement("strong");
        strong.textContent = displayName;
        row.appendChild(strong);
        row.appendChild(document.createTextNode(`: ${count}`));
        list.appendChild(row);
      });

      serviceBox.appendChild(list);
    } else {
      serviceBox.innerHTML = "<p>暫無熱門服務數據</p>";
    }
  } catch (error) {
    if (error.message === "Admin session expired") return;
    console.error("Failed to load dashboard data:", error);
    if (serviceBox) {
      serviceBox.innerHTML = "<p style='color:red;'>無法載入數據，請檢查伺服器連線。</p>";
    }
  }
}

document.addEventListener("DOMContentLoaded", () => {
  const logoutBtn = document.getElementById("admin-logout-btn");
  if (logoutBtn) {
    logoutBtn.addEventListener("click", async () => {
      try {
        await fetch("/admin/logout", {
          method: "POST",
          credentials: "include",
        });
      } finally {
        redirectToAdminLogin();
      }
    });
  }

  document.querySelectorAll(".dashboard-card.is-clickable").forEach((card) => {
    card.addEventListener("click", () => {
      const metric = card.dataset.metric;
      if (!metric) return;
      if (activeMetric === metric) {
        closeMetricDetail();
      } else {
        openMetricDetail(metric);
      }
    });
  });

  const closeBtn = document.getElementById("detail-close");
  if (closeBtn) {
    closeBtn.addEventListener("click", closeMetricDetail);
  }

  const searchEl = document.getElementById("detail-search");
  if (searchEl) {
    searchEl.addEventListener("input", () => {
      if (!activeMetric) return;
      const q = searchEl.value.trim().toLowerCase();
      if (!q) {
        renderMetricTable(activeMetric, currentDetailRows);
        return;
      }
      const filtered = currentDetailRows.filter((row) =>
        JSON.stringify(row).toLowerCase().includes(q)
      );
      renderMetricTable(activeMetric, filtered);
    });
  }

let isLoadingDashboard = false;

async function fetchMetricRows(metric) {
  const config = METRIC_CONFIG[metric];
  if (!config) return [];

  const failures = [];
  for (const url of config.endpoints) {
    try {
      const res = await adminFetch(url);
      const rawText = await res.text();
      let parsed = null;
      try {
        parsed = rawText ? JSON.parse(rawText) : [];
      } catch {
        failures.push(`${url} -> non-JSON (${res.status})`);
        continue;
      }

      if (res.status === 404) {
        failures.push(`${url} -> 404`);
        continue;
      }
      if (!res.ok) {
        failures.push(`${url} -> HTTP ${res.status}`);
        continue;
      }
      return extractRows(parsed);
    } catch (err) {
      if (err.message === "Admin session expired") throw err;
      failures.push(`${url} -> ${err.message}`);
    }
  }

  throw new Error(failures.join(" | ") || "No detail endpoint available");
}



  loadDashboard();

  const refreshBtn = document.getElementById("refresh-dashboard");
  if (refreshBtn) {
    refreshBtn.addEventListener("click", loadDashboard);
  }
});


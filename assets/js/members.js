let allPatients = [];

function escapeHtml(val) {
  return String(val ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function redirectToAdminLogin() {
  sessionStorage.removeItem("lohas_admin_logged_in");
  window.location.href = "/pages/about.html?admin_login=1";
}

async function loadMembers() {
  const container = document.getElementById("members");

  try {
    const response = await fetch("/patients", {
      cache: "no-store",
      credentials: "include",
    });

    if (response.status === 401) {
      redirectToAdminLogin();
      return;
    }

    if (!response.ok) {
      throw new Error(`HTTP error! Status: ${response.status}`);
    }

    allPatients = await response.json();
    displayMembers(allPatients);
  } catch (error) {
    console.error("Failed to load members:", error);
    if (container) {
      container.innerHTML = "<p style='color:red;'>無法載入會員資料，請檢查伺服器連線。</p>";
    }
  }
}

function displayMembers(patients) {
  const container = document.getElementById("members");
  const countEl = document.getElementById("member-count");
  if (!container) return;

  const list = Array.isArray(patients) ? patients : [];
  if (countEl) {
    countEl.textContent = `共 ${list.length} 位會員`;
  }

  container.innerHTML = "";

  if (list.length === 0) {
    container.innerHTML = "<p>找不到相關會員紀錄</p>";
    return;
  }

  list.forEach((patient) => {
    const card = document.createElement("div");
    const safeId = Number(patient.id);
    const memberBadge = patient.member_code
      ? `<span style="font-size: 0.85rem; color: #2b7a78; font-weight: normal;">(${escapeHtml(patient.member_code)})</span>`
      : "";

    card.innerHTML = `
      <div class="member-card">
        <h3>${escapeHtml(patient.name || "未提供姓名")} ${memberBadge}</h3>
        <p><strong>電話:</strong> ${escapeHtml(patient.phone || "未提供")}</p>
        <p><strong>電郵:</strong> ${escapeHtml(patient.email || "未提供")}</p>
        ${patient.created_at ? `<p><strong>登記日期:</strong> ${escapeHtml(String(patient.created_at).substring(0, 10))}</p>` : ""}
        <button type="button" onclick="viewMember(${Number.isFinite(safeId) ? safeId : 0})">
          查看資料
        </button>
      </div>
    `;

    container.appendChild(card);
  });
}

const searchInput = document.getElementById("search-member");
if (searchInput) {
  searchInput.addEventListener("input", function () {
    const keyword = this.value.trim().toLowerCase();

    const filtered = allPatients.filter((p) => {
      const nameMatch = (p.name || "").toLowerCase().includes(keyword);
      const phoneMatch = (p.phone || "").toLowerCase().includes(keyword);
      const codeMatch = (p.member_code || "").toLowerCase().includes(keyword);
      return nameMatch || phoneMatch || codeMatch;
    });

    displayMembers(filtered);
  });
}

function viewMember(id) {
  if (!id) return;
  window.location.href = `member-profile.html?id=${encodeURIComponent(id)}`;
}

loadMembers();
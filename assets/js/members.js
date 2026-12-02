let allPatients = [];

async function loadMembers() {
  const container = document.getElementById("members");

  try {
    // Relative path works both locally and via https://lohasmedical.synology.me
    const response = await fetch("/patients", { cache: "no-store" });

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
    const memberBadge = patient.member_code
      ? `<span style="font-size: 0.85rem; color: #2b7a78; font-weight: normal;">(${patient.member_code})</span>`
      : "";

    card.innerHTML = `
      <div class="member-card">
        <h3>${patient.name || "未提供姓名"} ${memberBadge}</h3>
        <p><strong>電話:</strong> ${patient.phone || "未提供"}</p>
        <p><strong>電郵:</strong> ${patient.email || "未提供"}</p>
        ${patient.created_at ? `<p><strong>登記日期:</strong> ${String(patient.created_at).substring(0, 10)}</p>` : ""}
        <button type="button" onclick="viewMember(${patient.id})">
          查看資料
        </button>
      </div>
    `;

    container.appendChild(card);
  });
}

// Live Search Event Listener (Name, Phone, or Member Code)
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

// Redirect to Member Profile
function viewMember(id) {
  window.location.href = `member-profile.html?id=${id}`;
}

// Initial Load Execution
loadMembers();
const API = "";

const serviceNames = {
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

async function loadPackages() {
  const box = document.getElementById("packages");

  try {
    const response = await fetch(`${API}/packages`, {
      cache: "no-store",
      credentials: "include",
    });

    if (!response.ok) {
      throw new Error(`HTTP error! Status: ${response.status}`);
    }

    const data = await response.json();
    box.innerHTML = "";

    if (!data || data.length === 0) {
      box.innerHTML = "<p>暫無套餐資料</p>";
      return;
    }

    let packagesHTML = "";
    data.forEach((p) => {
      const serviceDisplayName = serviceNames[p.service] || p.service || "一般服務";

      packagesHTML += `
        <div class="member-card">
          <h3>${escapeHtml(p.name)}</h3>
          <p><strong>服務:</strong> ${escapeHtml(serviceDisplayName)}</p>
          <p><strong>次數:</strong> ${escapeHtml(p.sessions ?? "-")} 次</p>
          <p><strong>價格:</strong> $${escapeHtml(p.price ?? "-")}</p>
        </div>
      `;
    });

    box.innerHTML = packagesHTML;
  } catch (error) {
    console.error("Failed to load packages:", error);
    if (box) {
      box.innerHTML = "<p style='color:red;'>無法載入套餐資料，請檢查伺服器連線。</p>";
    }
  }
}

const createPackageBtn = document.getElementById("create-package");
if (createPackageBtn) {
  createPackageBtn.onclick = async function () {
    const name = (document.getElementById("package-name")?.value || "").trim();
    const service = document.getElementById("package-service")?.value || "spinal_correction";
    const sessions = document.getElementById("package-sessions")?.value;
    const price = document.getElementById("package-price")?.value;

    if (!name || !sessions || price === "") {
      return alert("請填寫所有套餐資料");
    }

    try {
      const response = await fetch(`${API}/packages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          name,
          service,
          sessions: parseInt(sessions, 10),
          price: parseFloat(price),
        }),
      });

      if (response.status === 401) {
        redirectToAdminLogin();
        return;
      }

      if (!response.ok) {
        const errData = await response.json().catch(() => ({}));
        throw new Error(errData.detail || "新增套餐失敗");
      }

      alert("新增套餐成功！");
      await loadPackages();
    } catch (error) {
      alert("新增套餐錯誤：" + error.message);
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

loadPackages();
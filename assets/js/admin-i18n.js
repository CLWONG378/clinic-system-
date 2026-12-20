(function () {
  const STORAGE_KEY = "lohas_lang";

  const ADMIN_TRANSLATIONS = {
    "zh-hk": {
      clinic_name: "樂活醫療 lohas medical",
      admin_dashboard_sub: "營運數據分析",
      admin_calendar_sub: "Admin Calendar",
      admin_packages_sub: "套餐管理",
      admin_booking_sub: "代客預約",
      admin_profile_sub: "會員檔案管理",
      nav_dashboard: "Dashboard",
      nav_calendar: "Calendar",
      nav_members: "Members",
      nav_packages: "Packages",
      nav_admin_booking: "Admin Booking",
      nav_public_booking: "Public Booking (New Tab)",
      btn_logout: "Logout",
      btn_refresh: "重新整理 (Refresh)",
      card_members: "會員總數 (Members)",
      card_bookings: "有效預約 (Active Bookings)",
      card_treatments: "服務記錄 (Treatments)",
      card_followups: "跟進記錄 (Follow-ups)",
      card_paid: "已收款項 (Paid HKD)",
      heading_popular_services: "熱門服務 (Popular Services)",
      heading_calendar: "Appointment Calendar",
      filter_doctor: "Doctor:",
      heading_packages_list: "現有套餐列表",
      heading_add_package: "新增套餐",
      btn_create_package: "新增套餐",
      heading_admin_booking: "新增預約 (Create Booking as Admin)",
      btn_submit_booking: "提交預約 (Submit)",
      btn_save_params: "儲存參數 (Save)"
    },
    "zh-cn": {
      clinic_name: "乐活医疗 lohas medical",
      admin_dashboard_sub: "运营数据分析",
      admin_calendar_sub: "排班日历",
      admin_packages_sub: "套餐管理",
      admin_booking_sub: "代客预约",
      admin_profile_sub: "会员档案管理",
      nav_dashboard: "仪表板",
      nav_calendar: "日历",
      nav_members: "会员",
      nav_packages: "套餐",
      nav_admin_booking: "后台预约",
      nav_public_booking: "前台预约 (新窗口)",
      btn_logout: "退出登录",
      btn_refresh: "刷新",
      card_members: "会员总数",
      card_bookings: "有效预约",
      card_treatments: "服务记录",
      card_followups: "跟进记录",
      card_paid: "已收款项 (HKD)",
      heading_popular_services: "热门服务",
      heading_calendar: "预约日历",
      filter_doctor: "医师:",
      heading_packages_list: "现有套餐列表",
      heading_add_package: "新增套餐",
      btn_create_package: "新增套餐",
      heading_admin_booking: "新增预约",
      btn_submit_booking: "提交预约",
      btn_save_params: "保存参数"
    },
    "en": {
      clinic_name: "LOHAS Medical",
      admin_dashboard_sub: "Operations Analytics",
      admin_calendar_sub: "Admin Calendar",
      admin_packages_sub: "Package Management",
      admin_booking_sub: "Admin Booking",
      admin_profile_sub: "Member Profile Management",
      nav_dashboard: "Dashboard",
      nav_calendar: "Calendar",
      nav_members: "Members",
      nav_packages: "Packages",
      nav_admin_booking: "Admin Booking",
      nav_public_booking: "Public Booking (New Tab)",
      btn_logout: "Logout",
      btn_refresh: "Refresh",
      card_members: "Total Members",
      card_bookings: "Active Bookings",
      card_treatments: "Treatments",
      card_followups: "Follow-ups",
      card_paid: "Paid (HKD)",
      heading_popular_services: "Popular Services",
      heading_calendar: "Appointment Calendar",
      filter_doctor: "Doctor:",
      heading_packages_list: "Existing Packages",
      heading_add_package: "Add Package",
      btn_create_package: "Create Package",
      heading_admin_booking: "Create Booking as Admin",
      btn_submit_booking: "Submit Booking",
      btn_save_params: "Save Parameters"
    }
  };

  function normalizeLang(lang) {
    if (!lang) return "zh-hk";
    const lower = String(lang).toLowerCase();
    if (lower.startsWith("en")) return "en";
    if (lower.includes("cn") || lower.includes("hans")) return "zh-cn";
    return "zh-hk";
  }

  function applyAdminLanguage(lang) {
    const code = normalizeLang(lang);
    const dict = ADMIN_TRANSLATIONS[code] || ADMIN_TRANSLATIONS["zh-hk"];
    document.documentElement.setAttribute("lang", code);
    localStorage.setItem(STORAGE_KEY, code);

    document.querySelectorAll("[data-key]").forEach((el) => {
      const key = el.getAttribute("data-key");
      if (key && Object.prototype.hasOwnProperty.call(dict, key)) {
        el.textContent = dict[key];
      }
    });
  }

  window.changeLanguage = function (lang) {
    applyAdminLanguage(lang);
  };

  document.addEventListener("DOMContentLoaded", () => {
    const saved = localStorage.getItem(STORAGE_KEY) || "zh-hk";
    applyAdminLanguage(saved);
  });
})();
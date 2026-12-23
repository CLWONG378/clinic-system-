(function () {
  const STORAGE_KEY = "lohas_lang";

  const ADMIN_TRANSLATIONS = {
    "zh-hk": {
      clinic_name: "樂活醫療 lohas medical",
      admin_dashboard_sub: "營運數據分析",
      admin_calendar_sub: "排班日曆",
      admin_packages_sub: "套餐管理",
      admin_booking_sub: "代客預約",
      admin_profile_sub: "會員檔案管理",
      nav_dashboard: "儀表板",
      nav_calendar: "日曆",
      nav_members: "會員列表",
      nav_member_profile: "會員檔案",
      nav_packages: "套餐管理",
      nav_admin_booking: "後台預約",
      nav_public_booking: "前台預約 (新分頁)",
      nav_admin_login: "管理員登入",
      btn_logout: "登出",
      btn_refresh: "重新載入",
      card_members: "會員總數 (Members)",
      card_bookings: "有效預約 (Active Bookings)",
      card_treatments: "服務記錄 (Treatments)",
      card_followups: "跟進記錄 (Follow-ups)",
      card_paid: "已收款項 (Paid HKD)",
      heading_popular_services: "熱門服務 (Popular Services)",
      heading_calendar: "預約日曆",
      filter_doctor: "醫師:",
      heading_packages_list: "現有套餐列表",
      heading_add_package: "新增套餐",
      btn_create_package: "新增套餐",
      heading_admin_booking: "新增預約",
      btn_submit_booking: "提交預約",
      btn_save_params: "儲存參數",
      heading_all_members: "所有會員列表 (點選會員)",
      btn_search: "搜尋",
      btn_show_all: "全部顯示",
      btn_view_profile: "查看檔案",
      heading_member_params: "會員檔案參數",
      heading_appointments: "預約記錄",
      heading_payments_receipts: "付款與收據記錄",
      btn_create_receipt: "收款並開立收據",
      heading_member_packages: "會員套餐",
      btn_add_package: "加入套餐",
      heading_treatments: "服務記錄",
      btn_add_treatment: "新增服務記錄",
      heading_followups: "回訪跟進",
      btn_add_followup: "新增回訪記錄",
      th_member_code: "會員編號",
      th_name: "姓名",
      th_phone: "電話",
      th_email: "電郵",
      th_action: "操作",
      lbl_name: "姓名",
      lbl_phone: "電話",
      lbl_email: "電郵",
      lbl_birthday: "出生日期",
      lbl_gender: "性別",
      lbl_address: "地址",
      lbl_medical_history: "病歷 / 過敏史",
      lbl_notes: "備註",
      th_service: "服務",
      th_doctor: "醫師",
      th_date: "日期",
      th_time: "時間",
      th_status: "狀態",
      th_payment: "付款",
      th_notes: "備註",
      th_item: "項目",
      th_amount: "金額",
      th_method: "付款方式",
      th_receipt_no: "收據編號",
      th_download: "下載"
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
      nav_members: "会员列表",
      nav_member_profile: "会员档案",
      nav_packages: "套餐管理",
      nav_admin_booking: "后台预约",
      nav_public_booking: "前台预约 (新窗口)",
      nav_admin_login: "管理员登录",
      btn_logout: "退出登录",
      btn_refresh: "重新加载",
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
      btn_save_params: "保存参数",
      heading_all_members: "所有会员列表 (选择会员)",
      btn_search: "搜索",
      btn_show_all: "全部显示",
      btn_view_profile: "查看档案",
      heading_member_params: "会员档案参数",
      heading_appointments: "预约记录",
      heading_payments_receipts: "付款与收据记录",
      btn_create_receipt: "收款并开具收据",
      heading_member_packages: "会员套餐",
      btn_add_package: "加入套餐",
      heading_treatments: "服务记录",
      btn_add_treatment: "新增服务记录",
      heading_followups: "回访跟进",
      btn_add_followup: "新增回访记录",
      th_member_code: "会员编号",
      th_name: "姓名",
      th_phone: "电话",
      th_email: "电邮",
      th_action: "操作",
      lbl_name: "姓名",
      lbl_phone: "电话",
      lbl_email: "电邮",
      lbl_birthday: "出生日期",
      lbl_gender: "性别",
      lbl_address: "地址",
      lbl_medical_history: "病历 / 过敏史",
      lbl_notes: "备注",
      th_service: "服务",
      th_doctor: "医师",
      th_date: "日期",
      th_time: "时间",
      th_status: "状态",
      th_payment: "付款",
      th_notes: "备注",
      th_item: "项目",
      th_amount: "金额",
      th_method: "付款方式",
      th_receipt_no: "收据编号",
      th_download: "下载"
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
      nav_member_profile: "Member Profile",
      nav_packages: "Packages",
      nav_admin_booking: "Admin Booking",
      nav_public_booking: "Public Booking (New Tab)",
      nav_admin_login: "Admin Login",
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
      btn_save_params: "Save Parameters",
      heading_all_members: "All Members (Select Member)",
      btn_search: "Search",
      btn_show_all: "Show All",
      btn_view_profile: "View Profile",
      heading_member_params: "Member Profile Parameters",
      heading_appointments: "Appointments",
      heading_payments_receipts: "Payments & Receipts",
      btn_create_receipt: "Record Payment & Receipt",
      heading_member_packages: "Packages",
      btn_add_package: "Assign Package",
      heading_treatments: "Treatments",
      btn_add_treatment: "Add Treatment",
      heading_followups: "Follow-ups",
      btn_add_followup: "Add Follow-up",
      th_member_code: "Member ID",
      th_name: "Name",
      th_phone: "Phone",
      th_email: "Email",
      th_action: "Action",
      lbl_name: "Name",
      lbl_phone: "Phone",
      lbl_email: "Email",
      lbl_birthday: "Birthday",
      lbl_gender: "Gender",
      lbl_address: "Address",
      lbl_medical_history: "Medical History / Allergies",
      lbl_notes: "Notes",
      th_service: "Service",
      th_doctor: "Doctor",
      th_date: "Date",
      th_time: "Time",
      th_status: "Status",
      th_payment: "Payment",
      th_notes: "Notes",
      th_item: "Item",
      th_amount: "Amount",
      th_method: "Method",
      th_receipt_no: "Receipt No.",
      th_download: "Download"
    }
  };

  const PLACEHOLDER_TRANSLATIONS = {
    "zh-hk": {
      member_search_placeholder: "搜尋姓名 / 電話 / 會員編號"
    },
    "zh-cn": {
      member_search_placeholder: "搜索姓名 / 电话 / 会员编号"
    },
    "en": {
      member_search_placeholder: "Search name / phone / member ID"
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
    const phDict = PLACEHOLDER_TRANSLATIONS[code] || PLACEHOLDER_TRANSLATIONS["zh-hk"];
    document.documentElement.setAttribute("lang", code);
    localStorage.setItem(STORAGE_KEY, code);

    document.querySelectorAll("[data-key]").forEach((el) => {
      const key = el.getAttribute("data-key");
      if (key && Object.prototype.hasOwnProperty.call(dict, key)) {
        el.textContent = dict[key];
      }
    });

    document.querySelectorAll("[data-placeholder-key]").forEach((el) => {
      const key = el.getAttribute("data-placeholder-key");
      if (key && Object.prototype.hasOwnProperty.call(phDict, key)) {
        el.setAttribute("placeholder", phDict[key]);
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
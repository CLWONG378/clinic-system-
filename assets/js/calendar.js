const DOCTOR_LABELS = {
  wong_yat_tak: "王溢德 醫師 (Dr. Wong Yat Tak)",
  wong_yat_ki: "王溢琪 醫師 (Dr. Wong Yat Ki)",
};

const DOCTOR_SHORT = {
  wong_yat_tak: "王溢德",
  wong_yat_ki: "王溢琪",
};

const SERVICE_LABELS = {
  pain_rehabilitation: "疼痛康復",
  spinal_correction: "脊柱矯正",
  postpartum_recovery: "產後康復",
  posture_adjustment: "體態調整",
  foot_treatment: "足科治療",
  chinese_orthopedics: "中醫骨科",
  psychological_consultation: "心理諮詢",
  nutrition: "營養食療",
  online_consultation: "網上診症",
};

function na(value) {
  if (value === null || value === undefined) return "NA";
  const str = String(value).trim();
  return str === "" ? "NA" : str;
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

function getStatusColor(status) {
  switch ((status || "").toLowerCase()) {
    case "confirmed":
      return "#10b981"; // Green
    case "completed":
      return "#3b82f6"; // Blue
    case "cancelled":
      return "#9ca3af"; // Gray
    case "pending":
    default:
      return "#f59e0b"; // Amber
  }
}

function computeEndIso(dateStr, timeStr, durationMins) {
  if (!dateStr || !timeStr) return undefined;
  const cleanTime = timeStr.length === 5 ? `${timeStr}:00` : timeStr;
  const start = new Date(`${dateStr}T${cleanTime}`);
  if (Number.isNaN(start.getTime())) return undefined;
  const mins = Number(durationMins) > 0 ? Number(durationMins) : 30;
  const end = new Date(start.getTime() + mins * 60000);
  const pad = (n) => String(n).padStart(2, "0");
  return `${end.getFullYear()}-${pad(end.getMonth() + 1)}-${pad(end.getDate())}T${pad(end.getHours())}:${pad(end.getMinutes())}:${pad(end.getSeconds())}`;
}

document.addEventListener("DOMContentLoaded", async () => {
  const calendarEl = document.getElementById("calendar");
  const doctorFilter = document.getElementById("doctor-filter");
  const modal = document.getElementById("appointment-modal");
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

  if (!calendarEl) return;

  // Verify backend HttpOnly admin session cookie before rendering calendar
  try {
    const sessionRes = await adminFetch("/admin/session");
    if (!sessionRes.ok) {
      redirectToAdminLogin();
      return;
    }
  } catch (_) {
    return;
  }

  const calendar = new FullCalendar.Calendar(calendarEl, {
    initialView: "dayGridMonth",
    headerToolbar: {
      left: "prev,next today",
      center: "title",
      right: "dayGridMonth,timeGridWeek,timeGridDay,listWeek",
    },
    slotMinTime: "09:00:00",
    slotMaxTime: "19:30:00",
    slotDuration: "00:30:00",
    allDaySlot: false,
    height: "auto",

    // Dynamically fetch events for the visible date range & selected doctor
    events: async function (fetchInfo, successCallback, failureCallback) {
      try {
        const startDate = fetchInfo.startStr.split("T")[0];
        const endDate = fetchInfo.endStr.split("T")[0];
        const selectedDoctor = doctorFilter ? doctorFilter.value : "";

        const params = new URLSearchParams({
          start_date: startDate,
          end_date: endDate,
        });
        if (selectedDoctor) {
          params.append("doctor", selectedDoctor);
        }

        const response = await adminFetch("/calendar?" + params.toString());
        if (!response.ok) {
          throw new Error("Failed to fetch calendar events");
        }

        const appointments = await response.json();

        const events = appointments.map((item) => {
          const serviceText = SERVICE_LABELS[item.service] || na(item.service);
          const docText = DOCTOR_SHORT[item.doctor] || item.doctor || "";
          const paidTag = item.payment_status === "Paid" ? " [Paid]" : "";
          const color = getStatusColor(item.status);
          const startIso = `${item.appointment_date}T${item.appointment_time}`;
          const endIso = computeEndIso(
            item.appointment_date,
            item.appointment_time,
            item.duration_mins
          );

          return {
            id: String(item.id),
            title: `${item.patient_name || "Patient"} - ${serviceText}${docText ? ` (${docText})` : ""}${paidTag}`,
            start: startIso,
            end: endIso,
            backgroundColor: color,
            borderColor: color,
          };
        });

        successCallback(events);
      } catch (error) {
        console.error("Failed to load calendar events:", error);
        failureCallback(error);
      }
    },

    // Open modal with full patient & appointment details on click
    eventClick: async function (info) {
      const id = info.event.id;

      try {
        const response = await adminFetch("/appointment/" + id);
        if (!response.ok) {
          throw new Error("Failed to fetch appointment details");
        }

        const data = await response.json();

        const memberEl = document.getElementById("member-code");
        if (memberEl) memberEl.textContent = "Member ID: " + na(data.member_code);

        document.getElementById("patient-name").textContent = "Name: " + na(data.name);
        document.getElementById("patient-phone").textContent = "Phone: " + na(data.phone);
        document.getElementById("patient-email").textContent = "Email: " + na(data.email);

        const doctorEl = document.getElementById("appointment-doctor");
        if (doctorEl) {
          doctorEl.textContent = "Doctor: " + (DOCTOR_LABELS[data.doctor] || na(data.doctor));
        }

        document.getElementById("appointment-service").textContent =
          "Service: " + (SERVICE_LABELS[data.service] || na(data.service));
        document.getElementById("appointment-date").textContent = "Date: " + na(data.date);
        document.getElementById("appointment-time").textContent = "Time: " + na(data.time);

        const paymentEl = document.getElementById("appointment-payment");
        if (paymentEl) {
          paymentEl.textContent = "Payment: " + na(data.payment_status || "Unpaid");
        }

        const notesEl = document.getElementById("appointment-notes");
        if (notesEl) {
          notesEl.textContent = "Notes: " + na(data.notes);
        }

        const gcalEl = document.getElementById("appointment-gcal-sync");
        if (gcalEl) {
          gcalEl.textContent = data.google_event_id
            ? `Google Calendar (lohas633@gmail.com): Synced (${data.google_event_id})`
            : "Google Calendar (lohas633@gmail.com): Not synced / pending credentials";
        }

        document.getElementById("appointment-status").value = data.status || "Pending";

        const profileLink = document.getElementById("open-member-profile");
        if (profileLink && data.patient_id) {
          profileLink.href = "/admin/member-profile.html?id=" + data.patient_id;
        }

        modal.style.display = "block";

        document.getElementById("save-status").onclick = async function () {
          const newStatus = document.getElementById("appointment-status").value;

          const putRes = await adminFetch("/appointment/" + id, {
            method: "PUT",
            headers: {
              "Content-Type": "application/json",
            },
            body: JSON.stringify(newStatus),
          });

          if (!putRes.ok) {
            alert("Failed to update status.");
            return;
          }

          alert("Updated successfully!");
          modal.style.display = "none";
          calendar.refetchEvents();
        };
      } catch (error) {
        console.error("Failed to load appointment details:", error);
        if (error.message !== "Admin session expired") {
          alert("Could not load appointment details.");
        }
      }
    },
  });

  calendar.render();

  if (doctorFilter) {
    doctorFilter.addEventListener("change", () => {
      calendar.refetchEvents();
    });
  }

  const closeBtn = document.getElementById("close-modal");
  if (closeBtn) {
    closeBtn.onclick = function () {
      modal.style.display = "none";
    };
  }
});
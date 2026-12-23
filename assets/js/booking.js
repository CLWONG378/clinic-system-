// Automatically uses "https://lohasmedical.synology.me" when live,
// or falls back to your public URL if opened locally.
const API_BASE_URL = window.location.origin.startsWith("http")
    ? window.location.origin
    : "https://lohasmedical.synology.me";

// Fixed consultation fee (HK$) per service
const SERVICE_PRICES = {
    pain_rehabilitation: 700,
    spinal_correction: 700,
    postpartum_recovery: 700,
    posture_adjustment: 700,
    foot_treatment: 700,
    chinese_orthopedics: 500,
    psychological_consultation: 800,
    nutrition: 600,
    online_consultation: 400
};

const METHOD_CONFIG = {
    clinic: {
        queryKey: "clinic",
        apiLabel: "Pay at Clinic",
        deferred: true,
        note: "已選擇「到診付款」：系統會先建立會員檔案及預約記錄；收據將於診所確認收款後由管理員開立。"
    },
    fps: {
        queryKey: "fps",
        apiLabel: "FPS (轉數快)",
        deferred: true,
        note: "提交後會顯示 FPS 轉數快識別碼及電話號碼。待確認收款後，頁面會更新為「預約成功」。"
    },
    payme: {
        queryKey: "payme",
        apiLabel: "PayMe",
        deferred: true,
        note: "提交後會顯示 PayMe 二維碼。待確認收款後，頁面會更新為「預約成功」。"
    },
    alipay_wechat: {
        queryKey: "alipay_wechat",
        apiLabel: "AlipayHK / WeChat Pay",
        deferred: true,
        note: "提交後會顯示 AlipayHK 及 WeChat Pay 二維碼。待確認收款後，頁面會更新為「預約成功」。"
    }
};

function resolvePaymentMethod(rawValue) {
    const clean = String(rawValue || "clinic").trim().toLowerCase();
    if (clean.includes("fps") || clean.includes("轉數快")) return METHOD_CONFIG.fps;
    if (clean.includes("payme")) return METHOD_CONFIG.payme;
    if (clean.includes("alipay") || clean.includes("wechat") || clean.includes("支付寶") || clean.includes("微信")) {
        return METHOD_CONFIG.alipay_wechat;
    }
    if (clean.includes("clinic") || clean.includes("到診")) return METHOD_CONFIG.clinic;
    return {
        queryKey: clean || "clinic",
        apiLabel: rawValue || "Pay at Clinic",
        deferred: true,
        note: METHOD_CONFIG.clinic.note
    };
}

/**
 * Automatically updates the read-only fee display when a service is selected
 */
function updateSelectedServicePrice() {
    const serviceSelect = document.getElementById("service");
    const amountInput = document.getElementById("payment-amount");
    const amountDisplay = document.getElementById("payment-amount-display");
    const methodSelect = document.getElementById("payment-method");
    if (!serviceSelect || !amountInput || !amountDisplay) return;

    const methodCfg = resolvePaymentMethod(methodSelect ? methodSelect.value : "clinic");
    const price = SERVICE_PRICES[serviceSelect.value];

    if (price !== undefined) {
        amountInput.value = price;
        amountDisplay.textContent = methodCfg.queryKey === "clinic"
            ? `HK$ ${price.toLocaleString()}（到診付款 — 需管理員確認後開立收據）`
            : `HK$ ${price.toLocaleString()}`;
    } else {
        amountInput.value = 0;
        amountDisplay.textContent = "請先選擇服務 (Please select a service)";
    }
}

function syncPaymentMethodNote() {
    const methodSelect = document.getElementById("payment-method");
    const noteBox = document.getElementById("payment-method-note");
    const payNowCheckbox = document.getElementById("pay-now-checkbox");
    const paymentFields = document.getElementById("online-payment-fields");

    const methodCfg = resolvePaymentMethod(methodSelect ? methodSelect.value : "clinic");
    if (noteBox) noteBox.textContent = methodCfg.note;
    if (payNowCheckbox) payNowCheckbox.checked = !methodCfg.deferred;
    if (paymentFields) {
        paymentFields.style.display = methodCfg.queryKey === "clinic" ? "none" : "block";
    }
    updateSelectedServicePrice();
}

document.addEventListener("DOMContentLoaded", () => {
    const dateInput = document.getElementById("appointment-date");
    if (dateInput) {
        const today = new Date().toISOString().split("T")[0];
        dateInput.min = today;

        // Refresh booked slots when user picks or types a date
        dateInput.addEventListener("change", updateAvailableSlots);
    }

    // Auto-calculate fee whenever service selection changes
    const serviceSelect = document.getElementById("service");
    if (serviceSelect) {
        serviceSelect.addEventListener("change", updateSelectedServicePrice);
        updateSelectedServicePrice();
    }

    const methodSelect = document.getElementById("payment-method");
    if (methodSelect) {
        methodSelect.addEventListener("change", syncPaymentMethodNote);
        syncPaymentMethodNote();
    }

    // Generate initial 30-minute interval time slot buttons (09:00 - 18:00)
    generateTimeSlots("09:00", "18:00", 30, []);

    // Attach form submission listener
    const form = document.getElementById("booking-form");
    if (form && form.dataset.bookingJsBound !== "1") {
        form.dataset.bookingJsBound = "1";
        form.addEventListener("submit", handleBookingSubmit);
    }
});

/**
 * Doctor Selection Handler
 * Triggered when a doctor button card is clicked
 */
function selectDoctor(doctorId, element) {
    document.querySelectorAll(".doctor-card-btn").forEach(btn => {
        btn.classList.remove("selected");
    });

    element.classList.add("selected");
    document.getElementById("selected-doctor").value = doctorId;

    updateAvailableSlots();
}

/**
 * Fetches booked slots from the database via backend API and re-renders buttons
 */
async function updateAvailableSlots() {
    const doctorId = document.getElementById("selected-doctor").value;
    const appointmentDate = document.getElementById("appointment-date").value;

    document.getElementById("appointment-time").value = "";

    if (!doctorId || !appointmentDate) {
        generateTimeSlots("09:00", "18:00", 30, []);
        return;
    }

    try {
        const url = `${API_BASE_URL}/booked-slots?doctor=${encodeURIComponent(doctorId)}&appointment_date=${encodeURIComponent(appointmentDate)}`;
        const response = await fetch(url, { cache: "no-store" });

        if (!response.ok) {
            throw new Error(`Failed to fetch booked slots: ${response.status}`);
        }

        const data = await response.json();
        const bookedTimes = Array.isArray(data.booked_times) ? data.booked_times : [];

        generateTimeSlots("09:00", "18:00", 30, bookedTimes);
    } catch (error) {
        console.error("Error loading booked slots:", error);
        generateTimeSlots("09:00", "18:00", 30, []);
    }
}

/**
 * Dynamically generates 30-minute time slot buttons and grays out booked ones
 */
function generateTimeSlots(startStr, endStr, intervalMinutes, bookedTimes = []) {
    const container = document.getElementById("time-slots-container");
    if (!container) return;

    container.innerHTML = "";
    const bookedSet = new Set(bookedTimes);

    const [startHour, startMin] = startStr.split(":").map(Number);
    const [endHour, endMin] = endStr.split(":").map(Number);

    let current = new Date();
    current.setHours(startHour, startMin, 0, 0);

    const end = new Date();
    end.setHours(endHour, endMin, 0, 0);

    while (current < end) {
        const timeString = current.toTimeString().substring(0, 5);
        const isBooked = bookedSet.has(timeString);

        const button = document.createElement("button");
        button.type = "button";
        button.className = "time-slot-btn";
        button.innerText = timeString;

        if (isBooked) {
            button.disabled = true;
            button.classList.add("booked");
            button.title = "此時段已被預約 (Already Booked)";
        } else {
            button.onclick = function () {
                document.querySelectorAll(".time-slot-btn").forEach(btn => btn.classList.remove("selected"));
                button.classList.add("selected");
                document.getElementById("appointment-time").value = timeString;
            };
        }

        container.appendChild(button);
        current.setMinutes(current.getMinutes() + intervalMinutes);
    }
}

/**
 * Form Submit Handler with Fetch API + 4-way booking-status redirect
 */
async function handleBookingSubmit(event) {
    event.preventDefault();

    const selectedService = document.getElementById("service").value;
    const selectedDoctor = document.getElementById("selected-doctor").value;
    const selectedDate = document.getElementById("appointment-date").value;
    const selectedTime = document.getElementById("appointment-time").value;

    if (!selectedService) {
        alert("請選擇服務 (Please select a service)");
        return;
    }

    if (!selectedDoctor) {
        alert("請選擇醫生 (Please select a doctor)");
        return;
    }

    if (!selectedDate) {
        alert("請選擇預約日期 (Please select a date)");
        return;
    }

    if (!selectedTime) {
        alert("請選擇預約時段 (Please select a time slot)");
        return;
    }

    const methodCfg = resolvePaymentMethod(document.getElementById("payment-method")?.value || "clinic");
    const amountVal = SERVICE_PRICES[selectedService] ?? 0;

    const submitBtn = document.getElementById("submit-booking-btn");
    if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = "處理中 (Processing)...";
    }

    const booking = {
        name: document.getElementById("name").value.trim(),
        phone: document.getElementById("phone").value.trim(),
        email: document.getElementById("email").value.trim(),
        service: selectedService,
        doctor: selectedDoctor,
        appointment_date: selectedDate,
        appointment_time: selectedTime,
        source: "web",
        payment_status: "Unpaid",
        amount: amountVal,
        payment_method: methodCfg.apiLabel
    };

    try {
        const response = await fetch(`${API_BASE_URL}/booking`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            credentials: "include",
            body: JSON.stringify(booking)
        });

        if (response.status === 409) {
            alert("此時段剛剛已被預約，請選擇其他時段。(This time slot was just booked. Please select another slot.)");
            await updateAvailableSlots();
            return;
        }

        if (!response.ok) {
            const errData = await response.json().catch(() => ({}));
            throw new Error(errData.detail || `HTTP error! Status: ${response.status}`);
        }

        const result = await response.json();
        const qs = new URLSearchParams({
            booking_id: String(result.appointment_id || ""),
            member_code: String(result.member_code || ""),
            method: methodCfg.queryKey,
            amount: String(result.expected_amount ?? amountVal ?? 0)
        });

        window.location.href = `/pages/booking-status.html?${qs.toString()}`;
    } catch (error) {
        console.error("Booking error:", error);
        const resultBox = document.getElementById("booking-result");
        if (resultBox) {
            resultBox.innerHTML =
                `<div style="padding:14px;border:1px solid #b91c1c;border-radius:8px;background:#fef2f2;color:#b91c1c;">` +
                `預約失敗：${error.message || "請稍後再試"}</div>`;
        } else {
            alert("預約提交失敗，請稍後再試。 (Booking submission failed. Please try again.)");
        }
    } finally {
        if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.textContent = "提交預約";
        }
    }
}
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

/**
 * Automatically updates the read-only fee display when a service is selected
 */
function updateSelectedServicePrice() {
    const serviceSelect = document.getElementById("service");
    const amountInput = document.getElementById("payment-amount");
    const amountDisplay = document.getElementById("payment-amount-display");
    if (!serviceSelect || !amountInput || !amountDisplay) return;

    const price = SERVICE_PRICES[serviceSelect.value];
    if (price !== undefined) {
        amountInput.value = price;
        amountDisplay.textContent = `HK$ ${price.toLocaleString()}`;
    } else {
        amountInput.value = 0;
        amountDisplay.textContent = "請先選擇服務 (Please select a service)";
    }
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

    // Toggle online payment fields visibility based on checkbox
    const payNowCheckbox = document.getElementById("pay-now-checkbox");
    const paymentFields = document.getElementById("online-payment-fields");
    if (payNowCheckbox && paymentFields) {
        payNowCheckbox.addEventListener("change", () => {
            paymentFields.style.display = payNowCheckbox.checked ? "block" : "none";
        });
    }

    // Generate initial 30-minute interval time slot buttons (09:00 - 18:00)
    generateTimeSlots("09:00", "18:00", 30, []);

    // Attach form submission listener
    const form = document.getElementById("booking-form");
    if (form) {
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
 * Triggers automatic browser download of the generated PDF receipt
 */
function triggerReceiptDownload(downloadUrl, filename) {
    const a = document.createElement("a");
    a.href = downloadUrl;
    a.setAttribute("download", filename);
    document.body.appendChild(a);
    a.click();
    a.remove();
}

/**
 * Renders confirmation summary + PDF receipt download button
 */
function renderBookingConfirmation(result) {
    const resultBox = document.getElementById("booking-result");
    if (!resultBox) return;

    const hasReceipt = result.receipt && result.receipt.download_url;
    const receiptNo = hasReceipt ? result.receipt.receipt_no : "";
    const downloadUrl = hasReceipt ? `${API_BASE_URL}${result.receipt.download_url}` : "";

    resultBox.innerHTML = `
        <div style="padding: 16px; border: 2px solid #2b7a78; border-radius: 8px; background: #f4fbfa;">
            <h3 style="margin-top: 0; color: #2b7a78;">預約成功！ (Booking Confirmed)</h3>
            <p><strong>會員編號 (Member ID):</strong> ${result.member_code || "-"}</p>
            <p><strong>預約編號 (Appointment ID):</strong> #${result.appointment_id}</p>
            <p><strong>預約狀態 (Status):</strong> ${result.status}</p>
            <p><strong>付款狀態 (Payment):</strong> ${result.payment_status}</p>
            ${
                hasReceipt
                    ? `
                        <p><strong>電子收據編號 (Receipt No.):</strong> ${receiptNo}</p>
                        <a
                            href="${downloadUrl}"
                            download="${receiptNo}.pdf"
                            target="_blank"
                            style="display: inline-block; margin-top: 10px; padding: 10px 18px; background: #2b7a78; color: #ffffff; text-decoration: none; border-radius: 6px; font-weight: bold;"
                        >
                            下載電子收據 PDF (Download Receipt)
                        </a>
                    `
                    : `<p>您已選擇到診付款，完成付款後可於診所或會員資料下載電子收據。</p>`
            }
            <p style="margin-top: 10px; color: #4b5563;">正在前往會員登入頁查看記錄及收據...</p>
        </div>
    `;

    resultBox.scrollIntoView({ behavior: "smooth" });
}

/**
 * Form Submit Handler with Fetch API + Auto Fee + Redirect to patient.html after payment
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

    const payNow = document.getElementById("pay-now-checkbox")?.checked ?? false;
    const amountVal = SERVICE_PRICES[selectedService] ?? 0;
    const methodVal = document.getElementById("payment-method")?.value || "Online";

    if (payNow && amountVal <= 0) {
        alert("請先選擇服務以計算診症金額 (Please select a service first)");
        return;
    }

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
        payment_status: payNow ? "Paid" : "Unpaid",
        amount: payNow ? amountVal : 0,
        payment_method: payNow ? methodVal : ""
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
        const submittedPhone = booking.phone;
        const isPaid = payNow || String(result.payment_status || "").toLowerCase() === "paid";

        // Render confirmation card
        renderBookingConfirmation(result);

        // Reset form state on success
        document.getElementById("booking-form").reset();
        document.querySelectorAll(".selected").forEach(el => el.classList.remove("selected"));
        document.getElementById("selected-doctor").value = "";
        document.getElementById("appointment-time").value = "";
        const paymentFields = document.getElementById("online-payment-fields");
        if (paymentFields) paymentFields.style.display = "block";
        updateSelectedServicePrice();
        generateTimeSlots("09:00", "18:00", 30, []);

        if (isPaid) {
            const qPhone = encodeURIComponent(submittedPhone || "");
            setTimeout(() => {
                window.location.href = `/pages/patient.html?phone=${qPhone}&from=payment`;
            }, 1200);
        }

    } catch (error) {
        console.error("Booking error:", error);
        alert("預約提交失敗，請稍後再試。 (Booking submission failed. Please try again.)");
    } finally {
        if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.textContent = "提交預約";
        }
    }
}
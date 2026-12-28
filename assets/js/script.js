const SUPPORTED_LANGUAGES = ["zh-hk", "zh-cn", "en"];
const FALLBACK_LANGUAGE = "zh-hk";

// Retrieve saved language from LocalStorage, default to "zh-hk"
let currentLanguage = SUPPORTED_LANGUAGES.includes(localStorage.getItem("app_lang"))
  ? localStorage.getItem("app_lang")
  : FALLBACK_LANGUAGE;

const translationCache = new Map();
const warnedMissingKeys = new Set();
let activeLanguageRequestId = 0;

function getByPath(obj, key) {
  if (!obj || !key) return undefined;
  if (Object.prototype.hasOwnProperty.call(obj, key)) {
    return obj[key];
  }
  if (!key.includes(".")) return undefined;

  return key.split(".").reduce((acc, part) => {
    if (acc && typeof acc === "object" && Object.prototype.hasOwnProperty.call(acc, part)) {
      return acc[part];
    }
    return undefined;
  }, obj);
}

async function loadTranslations(language) {
  if (translationCache.has(language)) {
    return translationCache.get(language);
  }

  // Root-absolute path guarantees correct fetching across any subroute (/pages, /admin, etc.)
  const response = await fetch(`/languages/${encodeURIComponent(language)}.json`, {
    cache: "no-store",
  });

  if (!response.ok) {
    throw new Error(`Failed to load translation file: ${language}.json (${response.status})`);
  }

  const data = await response.json();
  translationCache.set(language, data);
  return data;
}

function applyTranslationToElement(element, value, allowHtml = false) {
  if (typeof value !== "string") return;

  if (element.tagName === "INPUT" || element.tagName === "TEXTAREA") {
    if (element.hasAttribute("placeholder")) {
      element.setAttribute("placeholder", value);
    } else {
      element.value = value;
    }
    return;
  }

  if (allowHtml) {
    element.innerHTML = value;
  } else {
    element.textContent = value;
  }
}

async function changeLanguage(language) {
  const targetLang = SUPPORTED_LANGUAGES.includes(language) ? language : FALLBACK_LANGUAGE;
  const requestId = ++activeLanguageRequestId;

  currentLanguage = targetLang;
  localStorage.setItem("app_lang", targetLang);

  try {
    const translations = await loadTranslations(targetLang);
    const fallbackTranslations =
      targetLang === FALLBACK_LANGUAGE
        ? translations
        : await loadTranslations(FALLBACK_LANGUAGE).catch(() => ({}));

    // Ignore stale responses if the user switched languages again while fetching
    if (requestId !== activeLanguageRequestId) return;

    document.querySelectorAll("[data-key]").forEach((element) => {
      const key = element.getAttribute("data-key");
      if (!key) return;

      let value = getByPath(translations, key);
      if (value === undefined) {
        value = getByPath(fallbackTranslations, key);
        const warnId = `${targetLang}:${key}`;
        if (!warnedMissingKeys.has(warnId)) {
          warnedMissingKeys.add(warnId);
          console.warn(`[i18n] Missing "${key}" in /languages/${targetLang}.json`);
        }
      }

      if (value !== undefined) {
        const allowHtml = element.getAttribute("data-i18n-html") === "true";
        applyTranslationToElement(element, value, allowHtml);
      }
    });

    // Optional attribute-level translations (e.g., data-i18n-placeholder="key")
    document.querySelectorAll("[data-i18n-placeholder]").forEach((element) => {
      const key = element.getAttribute("data-i18n-placeholder");
      const value = getByPath(translations, key) ?? getByPath(fallbackTranslations, key);
      if (typeof value === "string") {
        element.setAttribute("placeholder", value);
      }
    });

    document.documentElement.lang = targetLang;
    document.querySelectorAll("[data-lang-btn]").forEach((btn) => {
      const isActive = btn.getAttribute("data-lang-btn") === targetLang;
      btn.classList.toggle("active", isActive);
      btn.setAttribute("aria-pressed", String(isActive));
    });
  } catch (error) {
    console.error("Language switching error:", error);
  }
}

// Automatically apply the saved language when the page loads
document.addEventListener("DOMContentLoaded", () => {
  changeLanguage(currentLanguage);
});
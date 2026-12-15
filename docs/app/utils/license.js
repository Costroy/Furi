/**
 * Polar.sh License Validation Service
 * Validates customer license keys directly against Polar's Customer Portal API
 * (no backend server required).
 */

import { POLAR_ORGANIZATION_ID, POLAR_BENEFIT_IDS } from "../config.js";

const POLAR_VALIDATE_URL =
  "https://api.polar.sh/v1/customer-portal/license-keys/validate";

/**
 * Resolves the Furi For All tier ("reader" for Pro, "pro" for Super)
 * from Polar's license benefit_id.
 *
 * @param {string} benefitId
 * @returns {"reader" | "pro"}
 */
function resolvePlanFromBenefit(benefitId) {
  if (POLAR_BENEFIT_IDS.pro && benefitId === POLAR_BENEFIT_IDS.pro) {
    return "pro";
  }
  if (POLAR_BENEFIT_IDS.reader && benefitId === POLAR_BENEFIT_IDS.reader) {
    return "reader";
  }
  // Fallback if only one benefit ID is configured
  return POLAR_BENEFIT_IDS.pro && !POLAR_BENEFIT_IDS.reader ? "pro" : "reader";
}

/**
 * Validates a Polar.sh license key.
 *
 * @param {string} rawKey
 * @returns {Promise<{ valid: boolean, plan: "free" | "reader" | "pro", status: string, error?: string }>}
 */
export async function validateLicenseKey(rawKey) {
  const key = (rawKey || "").trim();
  if (!key) {
    return {
      valid: false,
      plan: "free",
      status: "empty",
      error: "Please enter a license key.",
    };
  }

  if (!POLAR_ORGANIZATION_ID) {
    return {
      valid: false,
      plan: "free",
      status: "unconfigured",
      error: "License organization ID is not configured yet.",
    };
  }

  let response;
  try {
    response = await fetch(POLAR_VALIDATE_URL, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        key,
        organization_id: POLAR_ORGANIZATION_ID,
      }),
    });
  } catch {
    return {
      valid: false,
      plan: "free",
      status: "network_error",
      error: "Network error while checking license. Please try again.",
    };
  }

  let data;
  try {
    data = await response.json();
  } catch {
    return {
      valid: false,
      plan: "free",
      status: "invalid_response",
      error: "Unexpected response from license server.",
    };
  }

  const status = String(data?.status || "unknown");
  const isExpired =
    data?.expires_at && new Date(data.expires_at).getTime() <= Date.now();

  if (!response.ok || status !== "granted" || isExpired) {
    const detail = Array.isArray(data?.detail)
      ? data.detail[0]?.msg
      : data?.detail;
    return {
      valid: false,
      plan: "free",
      status: isExpired ? "expired" : status,
      error: isExpired
        ? "This license or subscription has expired."
        : detail || "Invalid or revoked license key.",
    };
  }

  const plan = resolvePlanFromBenefit(data?.benefit_id);
  return {
    valid: true,
    plan,
    status,
  };
}

/**
 * Furi For All — Environment & Polar.sh Configuration
 * Local dev uses IS_ADMIN = true.
 * Running `node build.js` sets IS_ADMIN = false in dist/config.js for the Chrome Web Store.
 */

export const IS_ADMIN = false;
export const IS_PLAY_STORE = false;

export const DEFAULT_PLAN = IS_ADMIN ? "pro" : "free";

// Polar.sh Organization, Benefit IDs & Checkout Links
export const POLAR_ORGANIZATION_ID = "32d15f78-0e0c-4eae-bc5b-07f717d35a55";

export const POLAR_BENEFIT_IDS = {
  reader: "80cd5241-7303-4356-a642-ec7cdd333ff7", // Pro (€9)
  pro: "692e4d73-4415-46fe-af04-6e888e5a54f0",    // Super (€4.99/mo)
};

export const CHECKOUT_URLS = {
  reader: "https://buy.polar.sh/polar_cl_rfBI7LfzSX8hf1uPjbV63RS3RMVFCYFyJNUOx1sSEUk",
  pro: "https://buy.polar.sh/polar_cl_DHoNgzBGyFUvY6xIaFiNRTKTAfh2MZpMyuJ703eFJEk",
};

export const SUPPORT_EMAIL = "furiforall@gmail.com";

/**
 * What this device has learned belongs to one company. Preconexa tells the embedded tool which company is open; everything learned is then
 * stored under that company's own key, so two companies used in one browser never see each other's labels, rooms or AI log.
 * Used on its own (offline copy), there is no company and the plain key is used, as before.
 */
let company: string | null = null;
const CLAIMED = "preconexa-takeoff:learned-claimed";
/** Kept under the plain key before companies were told apart. */
const LEGACY = ["preconexa-takeoff:label-lib", "preconexa-takeoff:label-prefs"];

export const currentCompany = () => company;
export const companyKey = (key: string) => (company ? `${key}@${company}` : key);

/** Returns true when the company changed. The first company seen on a device keeps what was learned before companies were told apart; later ones start clean. */
export function setCompany(id: string | null): boolean {
  if (id === company) return false;
  company = id;
  if (id) try {
    if (!localStorage.getItem(CLAIMED)) {
      for (const k of LEGACY) { const v = localStorage.getItem(k); if (v && !localStorage.getItem(companyKey(k))) localStorage.setItem(companyKey(k), v); }
      localStorage.setItem(CLAIMED, "1");
    }
  } catch { /* storage may be off */ }
  return true;
}

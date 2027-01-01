export const providers = {
  ELECTRICITY: [
    "bescom",
    "mescom",
    "hescom",
    "gescom",
    "cesc-mysuru",
    "electricity",
  ],
  PIPED_GAS: ["piped-gas"],
  SOCIETY_MAINTENANCE: ["society-maintenance"],
  RENT: ["rent"],
  WIFI: ["airtel-wi-fi", "jiofiber", "act-fibernet", "wifi"],
  WATER: ["water"],
  CUSTOM_BILL: ["custom-bill"],
} as const;
export type BillKind = keyof typeof providers;

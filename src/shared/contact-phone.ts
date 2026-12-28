import {
  parsePhoneNumberFromString,
  type CountryCode,
} from "libphonenumber-js/max";

// Keep the stored value usable directly by tel: links and older clients.
export function validContactPhone(phone: string) {
  if (!/^\+[1-9]\d{7,14}$/.test(phone)) return false;
  const parsed = parsePhoneNumberFromString(phone);
  return !!parsed?.country && parsed.number === phone && parsed.isValid();
}

export function phoneParts(phone: string) {
  const parsed = parsePhoneNumberFromString(phone);
  // Preserve the exact digits of legacy numbers instead of silently repairing them.
  if (parsed?.country && phone.startsWith("+" + parsed.countryCallingCode)) {
    return {
      country: parsed.country,
      digits: phone.slice(parsed.countryCallingCode.length + 1),
    };
  }
  return { country: "IN" as CountryCode, digits: phone };
}

export function contactPhone(input: string, country: CountryCode) {
  const digits = input.replace(/[\s().-]/g, "");
  if (!/^\+?\d+$/.test(digits)) return;
  const parsed = parsePhoneNumberFromString(digits, {
    defaultCountry: country,
    extract: false,
  });
  if (parsed?.country !== country || !validContactPhone(parsed.number)) return;
  return parsed.number;
}

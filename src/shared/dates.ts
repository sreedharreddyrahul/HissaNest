// HissaNest's calendar dates are ISO strings in the range 2000–2099.
export function displayDate(iso: string) {
  return [iso.slice(8, 10), iso.slice(5, 7), iso.slice(0, 4)].join("/");
}
export function parseDate(value: string) {
  const match = /^(\d{2})\/(\d{2})\/(20\d{2})$/.exec(value);
  if (!match) return null;
  const [, day, month, year] = match;
  const iso = year + "-" + month + "-" + day;
  const time = Date.parse(iso + "T00:00:00Z");
  return Number.isFinite(time) &&
    new Date(time).toISOString().slice(0, 10) === iso
    ? iso
    : null;
}
const calendar = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Kolkata" });
export function indiaDate(timestamp: string) {
  return calendar.format(new Date(timestamp));
}

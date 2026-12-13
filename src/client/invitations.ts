export function invitationURL(origin: string, code: string) {
  return origin + "/#join=" + code;
}
export function invitationCode(origin: string, value: string) {
  const input = value.trim();
  const prefix = invitationURL(origin, "");
  const code = input.startsWith(prefix) ? input.slice(prefix.length) : input;
  if (!/^[\w-]{43}$/.test(code))
    throw Error("Paste a complete HissaNest invitation link or code.");
  return code;
}

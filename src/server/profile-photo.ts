import type { Query } from "./db.ts";
import type { NestRequest } from "../contracts/nest.ts";

export async function encode(photo: string) {
  const input = Buffer.from(photo, "base64");
  if (input.length < 3 || input[0] !== 255 || input[1] !== 216 || input[2] !== 255)
    return null;
  const { default: sharp } = await import("sharp");
  try {
    const image = sharp(input, {
      limitInputPixels: 192 * 192,
      failOn: "warning",
    });
    const meta = await image.metadata();
    if (meta.format !== "jpeg" || meta.width !== 192 || meta.height !== 192)
      return null;
    const output = await image.webp({ quality: 82 }).toBuffer();
    return output.length <= 24576 ? output : null;
  } catch {
    return null;
  }
}

export async function profilePhoto(
  q: Query,
  account: string,
  b: Extract<NestRequest, { action: "getProfilePhoto" | "setProfilePhoto" }>,
  prepared?: Buffer | null,
) {
  if (b.action === "setProfilePhoto") {
    const data =
      prepared !== undefined
        ? prepared
        : b.photo === null
          ? null
          : await encode(b.photo);
    if (b.photo !== null && !data) return null;
    await q('UPDATE "Account" SET "profilePhoto"=$2 WHERE id=$1', [
      account,
      data,
    ]);
    return { photo: data?.toString("base64") ?? null };
  }
  const [row] = await q('SELECT "profilePhoto" FROM "Account" WHERE id=$1', [
    account,
  ]);
  return {
    photo: row.profilePhoto
      ? Buffer.from(row.profilePhoto).toString("base64")
      : null,
  };
}

import { LoadingState } from "./loading.tsx";
import { SkeletonAvatar } from "./skeletons.tsx";
import { Row, Button } from "./ui.tsx";
import { useEffect, useRef, useState } from "react";
import { Camera, ImagePlus, UserRound } from "lucide-react";
import { api } from "./api.ts";
import { Sheet } from "./merchants.tsx";
import type { Nest } from "../contracts/nest.ts";

export function useProfilePhoto(nests: Nest[] | null) {
  const [image, setImage] = useState<string | null>(null);
  const [loading, load] = useState(false);
  const [failed, fail] = useState(false);
  const [editing, edit] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    if (!nests) {
      setImage(null);
      edit(false);
      return;
    }
    load(true);
    fail(false);
    api({ action: "getProfilePhoto" }, controller.signal)
      .then(
        ({ photo }) => {
          if (active) setImage(photo);
        },
        () => {
          if (active) fail(true);
        },
      )
      .finally(() => {
        if (active) load(false);
      });
    return () => {
      controller.abort();
      active = false;
    };
  }, [nests, attempt]);
  return {
    src: image ? "data:image/webp;base64," + image : undefined,
    loading,
    failed,
    editing,
    edit,
    setImage,
    retry: () => retry((n) => n + 1),
  };
}
export type Photo = ReturnType<typeof useProfilePhoto>;

export async function thumbnail(file: File) {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type))
    throw Error("Choose a JPEG, PNG or WebP image.");
  if (file.size > 10 * 1024 * 1024)
    throw Error("Choose an image smaller than 10 MB.");
  const bitmap = await createImageBitmap(file).catch(() => {
    throw Error("Couldn’t open this image. Try another photo.");
  });
  try {
    const side = Math.min(bitmap.width, bitmap.height);
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 192;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, 192, 192);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(
      bitmap,
      (bitmap.width - side) / 2,
      (bitmap.height - side) / 2,
      side,
      side,
      0,
      0,
      192,
      192,
    );
    for (const quality of [0.9, 0.8, 0.65, 0.5]) {
      const jpeg = canvas.toDataURL("image/jpeg", quality).split(",")[1];
      if (jpeg && jpeg.length <= 30720) return jpeg;
    }
    throw Error("Couldn’t compress this photo. Try another image.");
  } finally {
    bitmap.close();
  }
}

export function EditPhoto({ photo, busy }: { photo: Photo; busy: boolean }) {
  return (
    <button
      type="button"
      className="ml-auto flex-none gap-1.5 text-[13px] text-brand-hover hover:underline"
      disabled={busy}
      onClick={() => photo.edit(true)}
    >
      <Camera size={17} aria-hidden />
      {photo.src ? "Edit photo" : "Add photo"}
    </button>
  );
}

export function PhotoEditor({ photo }: { photo: Photo }) {
  const input = useRef<HTMLInputElement>(null);
  const [draft, set] = useState<string | null>();
  const [busy, wait] = useState(false);
  const [error, warn] = useState("");
  const close = () => photo.edit(false);
  const preview =
    draft === undefined
      ? photo.src
      : draft
        ? "data:image/jpeg;base64," + draft
        : undefined;
  const blocked = busy || photo.loading || photo.failed;
  async function select(file: File) {
    wait(true);
    warn("");
    set(undefined);
    try {
      set(await thumbnail(file));
    } catch (e) {
      warn(e instanceof Error ? e.message : "Try another photo.");
    } finally {
      wait(false);
    }
  }
  async function save() {
    if (draft === undefined || blocked) return;
    wait(true);
    warn("");
    try {
      const saved = await api({ action: "setProfilePhoto", photo: draft });
      photo.setImage(saved.photo);
      close();
    } catch {
      warn("Couldn’t save your photo. Check your connection and try again.");
    } finally {
      wait(false);
    }
  }
  return (
    <Sheet label="Profile photo" busy={busy} close={close}>
      <Row>
        <h2>Profile photo</h2>
        <button disabled={busy} onClick={close}>
          Cancel
        </button>
      </Row>
      <div className="grid justify-items-center text-center gap-3.5 py-1 [&_p]:max-w-[32ch] [&_.secondary]:px-4.5 [&_.secondary]:py-3">
        <div className="grid place-items-center rounded-full size-37 bg-brand-soft text-brand m-2 ring-2 ring-violet-200 ring-offset-4 [&>img]:size-full [&>img]:object-cover [&>img]:rounded-full">
          {photo.loading && !preview ? (
            <SkeletonAvatar size="size-full skeleton-delay" />
          ) : busy && draft === undefined ? (
            <LoadingState>Preparing photo…</LoadingState>
          ) : preview ? (
            <img src={preview} alt="Profile preview" />
          ) : (
            <UserRound size={64} aria-hidden />
          )}
        </div>
        <p>Only you can see this photo. It follows you across your Nests.</p>
        <input
          ref={input}
          type="file"
          hidden
          accept="image/jpeg,image/png,image/webp"
          aria-label="Profile image"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) void select(file);
          }}
        />
        {photo.failed ? (
          <Button variant="secondary" onClick={photo.retry}>
            Retry loading photo
          </Button>
        ) : (
          <>
            <Button
              variant="secondary"
              disabled={blocked}
              onClick={() => input.current?.click()}
            >
              <ImagePlus size={18} />
              {preview ? "Choose another photo" : "Choose photo"}
            </Button>
            <small>JPEG, PNG or WebP · Up to 10 MB · Center crop</small>
            {photo.src && draft !== null && (
              <Button
                variant="remove"
                disabled={blocked}
                onClick={() => {
                  set(null);
                  warn("");
                }}
              >
                Remove photo
              </Button>
            )}
          </>
        )}
        {error && <p role="alert">{error}</p>}
        <Button
          disabled={blocked || draft === undefined}
          loading={busy && draft !== undefined && "Saving…"}
          onClick={save}
        >
          {draft === null ? "Confirm removal" : "Save photo"}
        </Button>
      </div>
    </Sheet>
  );
}

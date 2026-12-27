const LIMIT = 5 * 1024 * 1024;
export const MAX_FILES = 10;
/** WhatsApp refuses photos over 5 MB, so big JPEGs are made smaller here. Everything else is sent exactly as it is. */
export async function fit(file: File): Promise<File> {
  if (file.type !== "image/jpeg" || file.size <= LIMIT) return file;
  const img = await createImageBitmap(file, { imageOrientation: "from-image" }), k = Math.min(1, 2560 / Math.max(img.width, img.height)), c = document.createElement("canvas");
  c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
  c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height); img.close();
  const blob = await new Promise<Blob | null>((r) => c.toBlob(r, "image/jpeg", 0.85));
  return blob && blob.size < file.size ? new File([blob], file.name, { type: "image/jpeg" }) : file;
}

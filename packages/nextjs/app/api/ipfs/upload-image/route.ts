import { pinToPinata } from "~~/utils/tokenization/pinata";

export const runtime = "nodejs";

const MAX_IMAGE_SIZE = 4 * 1024 * 1024;
const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/gif", "image/webp", "image/avif"]);

export async function POST(request: Request) {
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return Response.json({ error: "Expected a multipart form with an image file." }, { status: 400 });
  }

  const file = form.get("file");
  if (!(file instanceof File) || !IMAGE_TYPES.has(file.type)) {
    return Response.json({ error: "Choose a PNG, JPEG, GIF, WebP or AVIF image." }, { status: 400 });
  }
  if (file.size === 0 || file.size > MAX_IMAGE_SIZE) {
    return Response.json({ error: "The image must be non-empty and no larger than 4 MB." }, { status: 400 });
  }

  try {
    const upload = new FormData();
    upload.append("file", file);
    const imageCid = await pinToPinata("pinFileToIPFS", upload);
    return Response.json({ imageCid, imageUrl: `https://ipfs.io/ipfs/${imageCid}` });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Image upload failed.";
    return Response.json({ error: message }, { status: 500 });
  }
}

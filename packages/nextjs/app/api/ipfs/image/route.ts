import { readFromIpfsGateways } from "~~/utils/tokenization/ipfs-gateway";
import { getIpfsPath } from "~~/utils/tokenization/ipfs-path";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const path = getIpfsPath(new URL(request.url).searchParams.get("path") ?? "");
  if (!path) return Response.json({ error: "Invalid IPFS image path." }, { status: 400 });

  try {
    return await readFromIpfsGateways(path, async response => {
      const contentType = response.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase();
      if (!contentType || !["image/png", "image/jpeg", "image/gif", "image/webp", "image/avif"].includes(contentType)) {
        await response.body?.cancel();
        throw new Error("Gateway did not return a supported image.");
      }
      // Buffer before returning so a failed body download can try the next gateway.
      const image = await response.arrayBuffer();
      return new Response(image, {
        headers: {
          "Content-Type": contentType,
          "Cache-Control": "public, max-age=86400, immutable",
          "X-Content-Type-Options": "nosniff",
        },
      });
    });
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : "Unable to load IPFS image." },
      { status: 502 },
    );
  }
}

import { isValidNftAttributes } from "~~/utils/tokenization/nft-attributes";
import { isImageCid, pinToPinata } from "~~/utils/tokenization/pinata";

export const runtime = "nodejs";

export async function POST(request: Request) {
  let body;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Expected a JSON request body." }, { status: 400 });
  }

  if (
    !body ||
    typeof body.name !== "string" ||
    !body.name.trim() ||
    body.name.trim().length > 100 ||
    typeof body.description !== "string" ||
    body.description.length > 2000 ||
    !isImageCid(body.imageCid) ||
    (body.attributes !== undefined && !isValidNftAttributes(body.attributes))
  ) {
    return Response.json(
      { error: "Provide a name (1–100 characters), description (up to 2000 characters) and valid image CID." },
      { status: 400 },
    );
  }

  try {
    const metadata = {
      name: body.name.trim(),
      description: body.description.trim(),
      // The existing NFT cards render an HTTP image URL.
      image: `https://ipfs.io/ipfs/${body.imageCid}`,
      attributes: (body.attributes ?? []).map((attribute: { trait_type: string; value: string | number }) => ({
        trait_type: attribute.trait_type.trim(),
        value: typeof attribute.value === "string" ? attribute.value.trim() : attribute.value,
      })),
    };
    const path = await pinToPinata(
      "pinJSONToIPFS",
      JSON.stringify({ pinataContent: metadata, pinataMetadata: { name: metadata.name } }),
    );
    // YourCollectible prepends its base URI, so mint with the CID alone.
    return Response.json({ path, tokenURI: `https://ipfs.io/ipfs/${path}` });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Metadata upload failed.";
    return Response.json({ error: message }, { status: 500 });
  }
}

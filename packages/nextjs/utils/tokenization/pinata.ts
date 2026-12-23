// Server-side helper. Never import this module from a client component.
export const isImageCid = (value: unknown): value is string =>
  typeof value === "string" && /^(Qm[1-9A-HJ-NP-Za-km-z]{44}|b[a-z2-7]{20,})$/.test(value);

export const hasPinataCredentials = () =>
  Boolean(
    process.env.PINATA_JWT?.trim() || (process.env.PINATA_API_KEY?.trim() && process.env.PINATA_SECRET_API_KEY?.trim()),
  );

export async function pinToPinata(endpoint: "pinFileToIPFS" | "pinJSONToIPFS", body: FormData | string) {
  const headers = new Headers();
  if (process.env.PINATA_JWT?.trim()) {
    headers.set("Authorization", `Bearer ${process.env.PINATA_JWT.trim()}`);
  } else if (process.env.PINATA_API_KEY?.trim() && process.env.PINATA_SECRET_API_KEY?.trim()) {
    headers.set("pinata_api_key", process.env.PINATA_API_KEY.trim());
    headers.set("pinata_secret_api_key", process.env.PINATA_SECRET_API_KEY.trim());
  } else {
    throw new Error("Please configure PINATA_JWT in packages/nextjs/.env.local and restart the server.");
  }
  if (typeof body === "string") headers.set("Content-Type", "application/json");

  let response: Response;
  try {
    response = await fetch(`https://api.pinata.cloud/pinning/${endpoint}`, {
      method: "POST",
      headers,
      body,
      signal: AbortSignal.timeout(60_000),
    });
  } catch (error) {
    throw new Error("无法连接 Pinata 上传服务，请检查运行 Next.js 的终端网络或代理设置后重试。", { cause: error });
  }
  if (!response.ok) {
    throw new Error(`Pinata request failed (${response.status}). Check your API key permissions and storage quota.`);
  }
  const data = await response.json().catch(() => null);
  if (!isImageCid(data?.IpfsHash)) throw new Error("Pinata did not return a valid IPFS CID.");
  return data.IpfsHash as string;
}

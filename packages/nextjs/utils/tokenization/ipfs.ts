import { readFromIpfsGateways } from "./ipfs-gateway";
import { getIpfsPath } from "./ipfs-path";
import { createMetadataLoader } from "./metadata-cache";
import { hasPinataCredentials, isImageCid, pinToPinata } from "./pinata";

const loadMetadata = createMetadataLoader<Record<string, unknown>>(60 * 60 * 1000);

// Prefer the configured pinning provider for both preset and custom metadata.
const IPFS_API_URL = "https://speedrunethereum.com/api/ipfs";

const request = async (path: string, init?: RequestInit) => {
  let res: Response;
  try {
    res = await fetch(`${IPFS_API_URL}${path}`, { ...init, signal: AbortSignal.timeout(30_000) });
  } catch (error) {
    if (error instanceof Error && error.name === "TimeoutError")
      throw new Error("SpeedRunEthereum IPFS proxy timed out");
    throw new Error("无法连接 SpeedRunEthereum IPFS 服务，请检查服务器网络或配置 Pinata 上传凭据。", { cause: error });
  }
  // A non-JSON answer (e.g. a Vercel error page) must not hide the status code
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error(data?.error ?? `SpeedRunEthereum IPFS proxy responded ${res.status}`);
  return data;
};

export async function addToIPFS(metadata: object) {
  const failures: string[] = [];
  if (hasPinataCredentials()) {
    try {
      const path = await pinToPinata("pinJSONToIPFS", JSON.stringify({ pinataContent: metadata }));
      return { path };
    } catch (error) {
      failures.push(error instanceof Error ? error.message : "Pinata 上传失败。");
    }
  }
  // Keep credential-free uploads available when Pinata isn't configured/reachable.
  try {
    const data = await request("/pin", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(metadata),
    });
    if (!isImageCid(data?.cid)) throw new Error("SpeedRunEthereum IPFS 服务没有返回有效 CID。");
    return { path: data.cid };
  } catch (error) {
    failures.push(error instanceof Error ? error.message : "IPFS 上传失败。");
    throw new Error(failures.join(" "));
  }
}

export async function getNFTMetadataFromIPFS(ipfsHash: string) {
  const path = getIpfsPath(ipfsHash);
  if (!path) throw new Error("Invalid IPFS CID or URI.");
  return loadMetadata(path, async () => {
    // Pinata uploads may be unavailable through the challenge proxy.
    try {
      const data = await request(`/${path}`);
      if (data === null || typeof data !== "object" || Array.isArray(data)) {
        throw new Error("IPFS proxy did not return a JSON object.");
      }
      return data;
    } catch {
      return readFromIpfsGateways(path, async response => {
        const data = await response.json();
        if (data === null || typeof data !== "object" || Array.isArray(data)) {
          throw new Error("IPFS gateway did not return a JSON object.");
        }
        return data;
      });
    }
  });
}

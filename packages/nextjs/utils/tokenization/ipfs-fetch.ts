import { getIpfsPath } from "./ipfs-path";
import { createMetadataLoader } from "./metadata-cache";
import type { NFTMetaData } from "./nftsMetadata";

const loadMetadata = createMetadataLoader<Partial<NFTMetaData>>(5 * 60 * 1000);

const fetchFromApi = async ({ path, method, body }: { path: string; method: string; body?: object }) => {
  const response = await fetch(path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.error ?? `Request failed: ${response.status}`);
  return data;
};

export const addToIPFS = (yourJSON: object) => fetchFromApi({ path: "/api/ipfs/add", method: "POST", body: yourJSON });

export const getMetadataFromIPFS = (ipfsHash: string) => {
  const path = getIpfsPath(ipfsHash);
  if (!path) return Promise.reject(new Error("Invalid IPFS CID or URI."));
  return loadMetadata(`ipfs:${path}`, () =>
    fetchFromApi({ path: "/api/ipfs/get-metadata", method: "POST", body: { ipfsHash: path } }),
  );
};

export const getListedNFTMetadata = (chainId: number, nftContract: string, tokenId: bigint) => {
  const query = new URLSearchParams({ chainId: String(chainId), nftContract });
  return loadMetadata(`nft:${chainId}:${nftContract.toLowerCase()}:${tokenId}`, () =>
    fetchFromApi({ path: `/api/nft/metadata/${tokenId}?${query}`, method: "GET" }),
  );
};

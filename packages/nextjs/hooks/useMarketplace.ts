"use client";

import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useDeployedContractInfo, useScaffoldReadContract, useTargetNetwork } from "~~/hooks/scaffold-eth";
import { getListedNFTMetadata } from "~~/utils/tokenization/ipfs-fetch";
import type { MarketplaceListing, MarketplaceNFT } from "~~/utils/tokenization/marketplace";
import { isManagedListing } from "~~/utils/tokenization/marketplace";

export function useMarketplace() {
  const deployment = useDeployedContractInfo({ contractName: "NFTMarketplace" });
  const supported = Boolean(
    deployment.data?.abi.some(item => item.type === "function" && item.name === "getAllOffers"),
  );
  return { ...deployment, supported };
}

export function useListingMetadata(source: readonly MarketplaceListing[] | undefined) {
  const { targetNetwork } = useTargetNetwork();
  // Prices/status changes do not require another metadata request.
  const tokens = source?.map(listing => `${listing.nftContract.toLowerCase()}:${listing.tokenId}`) ?? [];
  const metadata = useQuery({
    queryKey: ["marketplace-metadata", targetNetwork.id, tokens],
    enabled: Boolean(source?.length),
    staleTime: 5 * 60 * 1000,
    queryFn: () =>
      Promise.all(
        (source ?? []).map(async listing => {
          try {
            return await getListedNFTMetadata(targetNetwork.id, listing.nftContract, listing.tokenId);
          } catch {
            return undefined; // Keep the NFT visible if its metadata is unavailable.
          }
        }),
      ),
  });
  const listings: MarketplaceNFT[] = useMemo(
    () => (source ?? []).map((listing, index) => ({ ...listing, metadata: metadata.data?.[index] })),
    [source, metadata.data],
  );
  return { listings, loadingMetadata: Boolean(source?.length) && metadata.isLoading };
}

export function useMarketListings() {
  const marketplace = useMarketplace();
  const read = useScaffoldReadContract({
    contractName: "NFTMarketplace",
    functionName: "getAllActiveListings",
    query: { enabled: Boolean(marketplace.data && marketplace.supported) },
  });
  const managedListings = useMemo(() => {
    if (!read.data) return undefined;
    const result: MarketplaceListing[] = [];
    for (const listing of read.data) {
      if (isManagedListing(listing)) result.push(listing);
    }
    return result;
  }, [read.data]);
  const metadata = useListingMetadata(managedListings);
  return { ...read, ...metadata, marketplace };
}

"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useAccount } from "wagmi";
import { useScaffoldWriteContract, useTargetNetwork } from "~~/hooks/scaffold-eth";
import { useMarketplaceBatchBusy } from "~~/hooks/useMarketplaceBatch";
import { notification } from "~~/utils/scaffold-eth";
import { type MarketplaceListing, parsePositiveEth } from "~~/utils/tokenization/marketplace";

export function ListingActions({
  listing,
  disabled: externallyDisabled = false,
}: {
  listing: MarketplaceListing;
  disabled?: boolean;
}) {
  const { address, chainId } = useAccount();
  const { targetNetwork } = useTargetNetwork();
  const { writeContractAsync, isMining } = useScaffoldWriteContract({ contractName: "NFTMarketplace" });
  const queryClient = useQueryClient();
  const [price, setPrice] = useState("");
  const [busy, setBusy] = useState(false);
  const batchBusy = useMarketplaceBatchBusy(state => state.busy);
  if (address?.toLowerCase() !== listing.seller.toLowerCase() || listing.status > 1) return null;
  const disabled = externallyDisabled || batchBusy || busy || isMining || chainId !== targetNetwork.id;
  const act = async (action: "updateListingPrice" | "pauseListing" | "resumeListing" | "cancelListing") => {
    if (disabled || useMarketplaceBatchBusy.getState().busy) return;
    useMarketplaceBatchBusy.setState({ busy: true });
    try {
      setBusy(true);
      const hash =
        action === "updateListingPrice"
          ? await writeContractAsync({ functionName: action, args: [listing.listingId, parsePositiveEth(price)] })
          : await writeContractAsync({ functionName: action, args: [listing.listingId] });
      if (!hash) return;
      if (action === "updateListingPrice") setPrice("");
      notification.success("挂牌已更新。");
      await queryClient.invalidateQueries({ predicate: query => query.queryKey[0] === "readContract" });
    } catch (error) {
      notification.error(error instanceof Error ? error.message : "操作失败。");
    } finally {
      setBusy(false);
      useMarketplaceBatchBusy.setState({ busy: false });
    }
  };
  return (
    <div className="space-y-2 border-t border-base-300 pt-3">
      {listing.status === 0 && (
        <div className="flex gap-2">
          <input
            aria-label={`挂牌 ${listing.listingId} 的新价格（ETH）`}
            className="input input-bordered input-sm w-full min-w-0"
            inputMode="decimal"
            placeholder="新价格 (ETH)"
            value={price}
            onChange={event => setPrice(event.target.value)}
            disabled={disabled}
          />
          <button
            className="btn btn-primary btn-sm"
            disabled={disabled || !price.trim()}
            onClick={() => void act("updateListingPrice")}
          >
            改价
          </button>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          className="btn btn-warning btn-sm flex-1"
          disabled={disabled}
          onClick={() => void act(listing.status === 1 ? "resumeListing" : "pauseListing")}
        >
          {listing.status === 1 ? "恢复上架" : "暂停挂牌"}
        </button>
        <button
          className="btn btn-error btn-outline btn-sm"
          disabled={disabled}
          onClick={() => void act("cancelListing")}
        >
          取消挂牌
        </button>
      </div>
      {busy && (
        <p role="status" className="text-sm">
          等待交易确认…
        </p>
      )}
      {chainId !== targetNetwork.id && <p className="text-sm">请切换至 {targetNetwork.name} 后操作。</p>}
    </div>
  );
}

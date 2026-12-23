"use client";

import { useEffect, useState } from "react";
import { Address } from "@scaffold-ui/components";
import { formatEther } from "viem";
import { useAccount } from "wagmi";
import { BatchStatus } from "~~/components/marketplace/BatchStatus";
import { ListingActions } from "~~/components/marketplace/ListingActions";
import { useScaffoldReadContract, useScaffoldWriteContract, useTargetNetwork } from "~~/hooks/scaffold-eth";
import { useListingMetadata, useMarketplace } from "~~/hooks/useMarketplace";
import { useMarketplaceBatch } from "~~/hooks/useMarketplaceBatch";
import { getNftImageSrc } from "~~/utils/tokenization/ipfs-path";
import { listingStatuses } from "~~/utils/tokenization/marketplace";
import { assertBatchReceipt } from "~~/utils/tokenization/marketplace-batch";

export const MyListings = () => {
  const { address, chainId } = useAccount();
  const { targetNetwork } = useTargetNetwork();
  const marketplace = useMarketplace();
  const { data, error, isLoading, refetch } = useScaffoldReadContract({
    contractName: "NFTMarketplace",
    functionName: "getListingsBySeller",
    args: [address],
    query: { enabled: Boolean(address && marketplace.data && marketplace.supported) },
  });
  const { listings, loadingMetadata } = useListingMetadata(data);
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<bigint[]>([]);
  const [bulkMode, setBulkMode] = useState(false);
  const batch = useMarketplaceBatch("批量下架");
  const { writeContractAsync } = useScaffoldWriteContract({ contractName: "NFTMarketplace" });
  useEffect(() => {
    setSelected([]);
    setPage(0);
    setBulkMode(false);
  }, [address, targetNetwork.id, status]);
  const records = listings
    .filter(
      listing =>
        (!status || String(listing.status) === status) && listing.seller.toLowerCase() === address?.toLowerCase(),
    )
    .toReversed();
  const pages = Math.max(1, Math.ceil(records.length / 5));
  const visiblePage = Math.min(page, pages - 1);
  const cancellable = records.filter(listing => listing.status < 2);
  const selectedRecords = cancellable.filter(listing => selected.includes(listing.listingId));
  const bulkCancel = async () => {
    if (!address || !marketplace.data || !batch.client) return;
    const ids = selectedRecords.map(listing => listing.listingId);
    const market = marketplace.data;
    const client = batch.client;
    const success = await batch.run(
      ids,
      async (id, nonce) => {
        const listing = await client.readContract({
          address: market.address,
          abi: market.abi,
          functionName: "listings",
          args: [id],
        });
        if (listing[2].toLowerCase() !== address.toLowerCase()) throw new Error("只能下架自己的挂牌。");
        const liveStatus = listing[5];
        if (typeof liveStatus === "number" && liveStatus > 1) throw new Error(`挂牌 #${id} 已关闭，请刷新记录。`);
        return writeContractAsync(
          {
            functionName: "cancelListing",
            args: [id],
            nonce: await nonce(),
            account: address,
          },
          {
            onBlockConfirmation: receipt =>
              assertBatchReceipt(receipt, market.address, "ListingCancelled(uint256,address,uint256,address)", id),
          },
        );
      },
      { onConfirmed: id => setSelected(previous => previous.filter(value => value !== id)) },
    );
    if (success) {
      setSelected([]);
      setBulkMode(false);
    }
  };

  return (
    <section className="container mx-auto py-8">
      <h2 className="text-2xl font-bold mb-4">我的上架管理</h2>
      {!address ? (
        <p>连接钱包后查看我的上架记录。</p>
      ) : marketplace.isLoading ? (
        <span className="loading loading-spinner" />
      ) : !marketplace.data ? (
        <p>{targetNetwork.name} 上未找到市场合约。</p>
      ) : !marketplace.supported ? (
        <p>请重新部署新版市场合约，启用改价和暂停管理。</p>
      ) : (
        <>
          <label className="flex items-center gap-2 mb-4">
            挂牌状态
            <select
              className="select select-bordered select-sm"
              value={status}
              disabled={batch.busy}
              onChange={event => {
                setStatus(event.target.value);
                setPage(0);
              }}
            >
              <option value="">全部记录</option>
              {listingStatuses.map((label, index) => (
                <option key={index} value={index}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          {!!cancellable.length && (
            <div className="flex flex-wrap gap-3 items-center mb-4">
              {!bulkMode ? (
                <button
                  className="btn btn-primary btn-sm"
                  disabled={batch.busy || !batch.ready}
                  onClick={() => setBulkMode(true)}
                >
                  批量下架
                </button>
              ) : (
                <>
                  <button
                    className="btn btn-outline btn-sm"
                    disabled={batch.busy}
                    onClick={() =>
                      setSelected(previous => [
                        ...new Set([
                          ...previous,
                          ...records
                            .slice(visiblePage * 5, (visiblePage + 1) * 5)
                            .filter(listing => listing.status < 2)
                            .map(listing => listing.listingId),
                        ]),
                      ])
                    }
                  >
                    全选本页
                  </button>
                  <button
                    className="btn btn-outline btn-sm"
                    disabled={batch.busy}
                    onClick={() => setSelected(cancellable.map(listing => listing.listingId))}
                  >
                    全选可下架记录
                  </button>
                  <button className="btn btn-ghost btn-sm" disabled={batch.busy} onClick={() => setSelected([])}>
                    清空选择
                  </button>
                  <button
                    className="btn btn-error btn-sm"
                    disabled={!selectedRecords.length || batch.busy || chainId !== targetNetwork.id}
                    onClick={() => void bulkCancel()}
                  >
                    批量下架 ({selectedRecords.length})
                  </button>
                  <button
                    className="btn btn-ghost btn-sm"
                    disabled={batch.busy}
                    onClick={() => {
                      setBulkMode(false);
                      setSelected([]);
                    }}
                  >
                    退出批量
                  </button>
                  <span className="text-xs opacity-70">每条挂牌需要分别确认交易。</span>
                </>
              )}
            </div>
          )}
          <BatchStatus progress={batch.progress} error={batch.error} />
          {error ? (
            <div role="alert" className="alert alert-error">
              读取记录失败。
              <button className="btn btn-sm" onClick={() => void refetch()}>
                重试
              </button>
            </div>
          ) : isLoading || loadingMetadata ? (
            <span className="loading loading-spinner" />
          ) : !records.length ? (
            <p>暂无符合条件的上架记录。</p>
          ) : (
            <>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
                {records.slice(visiblePage * 5, (visiblePage + 1) * 5).map(listing => (
                  <div
                    key={`${targetNetwork.id}:${address}:${listing.listingId}`}
                    className="card bg-base-100 border border-base-300 shadow-xl overflow-hidden"
                  >
                    {listing.metadata?.image && (
                      <figure>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={getNftImageSrc(listing.metadata.image)}
                          alt={listing.metadata.name || `NFT #${listing.tokenId}`}
                          className="w-full h-auto"
                        />
                      </figure>
                    )}
                    <div className="card-body">
                      {bulkMode && listing.status < 2 && (
                        <label className="flex items-center gap-2 text-sm">
                          <input
                            type="checkbox"
                            className="checkbox checkbox-sm"
                            aria-label={`选择挂牌 ${listing.listingId}`}
                            checked={selected.includes(listing.listingId)}
                            disabled={batch.busy}
                            onChange={event =>
                              setSelected(previous =>
                                event.target.checked
                                  ? [...new Set([...previous, listing.listingId])]
                                  : previous.filter(id => id !== listing.listingId),
                              )
                            }
                          />
                          选择下架
                        </label>
                      )}
                      <h3 className="card-title">{listing.metadata?.name || `NFT #${listing.tokenId}`}</h3>
                      <span className={`badge ${listing.status === 1 ? "badge-warning" : "badge-outline"}`}>
                        {listingStatuses[listing.status]}
                      </span>
                      <p>
                        挂牌 #{listing.listingId.toString()} · NFT #{listing.tokenId.toString()}
                      </p>
                      <Address address={listing.nftContract} size="sm" chain={targetNetwork} />
                      <p className="font-bold">{formatEther(listing.price)} ETH</p>
                      <ListingActions listing={listing} disabled={batch.busy || bulkMode} />
                    </div>
                  </div>
                ))}
              </div>
              <nav aria-label="我的上架分页" className="flex justify-center items-center gap-4 mt-6">
                <button
                  className="btn btn-sm"
                  disabled={batch.busy || !visiblePage}
                  onClick={() => setPage(visiblePage - 1)}
                >
                  上一页
                </button>
                <span>
                  {visiblePage + 1} / {pages} · {records.length} 条
                </span>
                <button
                  className="btn btn-sm"
                  disabled={batch.busy || visiblePage + 1 >= pages}
                  onClick={() => setPage(visiblePage + 1)}
                >
                  下一页
                </button>
              </nav>
            </>
          )}
        </>
      )}
    </section>
  );
};

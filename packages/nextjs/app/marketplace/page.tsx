"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Address } from "@scaffold-ui/components";
import { useQueryClient } from "@tanstack/react-query";
import { formatEther } from "viem";
import { useAccount } from "wagmi";
import { MyListings } from "~~/app/myNFTs/_components/MyListings";
import { BatchStatus } from "~~/components/marketplace/BatchStatus";
import { ListingActions } from "~~/components/marketplace/ListingActions";
import { OfferForm, OffersPanel } from "~~/components/marketplace/OffersPanel";
import { useScaffoldWriteContract, useTargetNetwork } from "~~/hooks/scaffold-eth";
import { useMarketListings } from "~~/hooks/useMarketplace";
import { useMarketplaceBatch, useMarketplaceBatchBusy } from "~~/hooks/useMarketplaceBatch";
import { notification } from "~~/utils/scaffold-eth";
import { getNftImageSrc } from "~~/utils/tokenization/ipfs-path";
import {
  type MarketFilters,
  type MarketplaceNFT,
  filterAndSortListings,
  getCategory,
} from "~~/utils/tokenization/marketplace";
import { assertBatchReceipt, assertPurchasableListing } from "~~/utils/tokenization/marketplace-batch";

const initialFilters: MarketFilters = {
  search: "",
  category: "",
  collection: "",
  minPrice: "",
  maxPrice: "",
  sort: "newest",
  seller: "",
  excludeMine: false,
};

export default function Marketplace() {
  return (
    <Suspense fallback={<div className="p-8">正在加载市场…</div>}>
      <MarketplaceContent />
    </Suspense>
  );
}

function MarketplaceContent() {
  const searchParams = useSearchParams();
  const { address, chainId } = useAccount();
  const { targetNetwork } = useTargetNetwork();
  const { listings, isLoading, loadingMetadata, error, refetch, marketplace } = useMarketListings();
  const { writeContractAsync } = useScaffoldWriteContract({ contractName: "NFTMarketplace" });
  const queryClient = useQueryClient();
  const [filters, setFilters] = useState(initialFilters);
  const [page, setPage] = useState(0);
  const [buyingId, setBuyingId] = useState<bigint>();
  const [bulkMode, setBulkMode] = useState(false);
  const [selected, setSelected] = useState<MarketplaceNFT[]>([]);
  const batch = useMarketplaceBatch("批量购买");
  useEffect(() => {
    setFilters({
      ...initialFilters,
      collection: searchParams.get("collection") ?? "",
      seller: searchParams.get("seller") ?? "",
    });
    setPage(0);
    setSelected([]);
    setBulkMode(false);
  }, [searchParams, targetNetwork.id]);
  useEffect(() => {
    setSelected([]);
    setBulkMode(false);
  }, [address]);
  const categories = [...new Set(listings.map(getCategory))].sort();
  const result = useMemo(() => {
    try {
      return { items: filterAndSortListings(listings, filters, address), error: "" };
    } catch (error) {
      return { items: [], error: error instanceof Error ? error.message : "筛选条件无效。" };
    }
  }, [listings, filters, address]);
  const totalPages = Math.max(1, Math.ceil(result.items.length / 5));
  const visiblePage = Math.min(page, totalPages - 1);
  const pageListings = result.items.slice(visiblePage * 5, (visiblePage + 1) * 5);
  const totalSelectedPrice = selected.reduce((total, listing) => total + listing.price, 0n);
  const selectListing = (listing: MarketplaceNFT, checked: boolean) =>
    setSelected(previous =>
      checked
        ? [...previous.filter(item => item.listingId !== listing.listingId), listing]
        : previous.filter(item => item.listingId !== listing.listingId),
    );
  const update = <K extends keyof MarketFilters>(key: K, value: MarketFilters[K]) => {
    setFilters(previous => ({ ...previous, [key]: value }));
    setPage(0);
    setSelected([]);
  };
  const buy = async (listing: MarketplaceNFT) => {
    if (useMarketplaceBatchBusy.getState().busy) return;
    useMarketplaceBatchBusy.setState({ busy: true });
    try {
      setBuyingId(listing.listingId);
      const hash = await writeContractAsync({
        functionName: "buyNFT",
        args: [listing.listingId],
        value: listing.price,
      });
      if (!hash) return;
      notification.success("购买成功。");
      await queryClient.invalidateQueries({ predicate: query => query.queryKey[0] === "readContract" });
    } catch (error) {
      notification.error(error instanceof Error ? error.message : "购买失败。");
    } finally {
      setBuyingId(undefined);
      useMarketplaceBatchBusy.setState({ busy: false });
    }
  };
  const bulkBuy = async () => {
    if (!address || !marketplace.data || !batch.client || buyingId !== undefined) return;
    const market = marketplace.data;
    const client = batch.client;
    const quotes = new Map(selected.map(listing => [listing.listingId, listing]));
    const success = await batch.run(
      [...quotes.keys()],
      async (listingId, nonce) => {
        const expected = quotes.get(listingId)!;
        const [tokenId, nftContract, seller, price, active] = await client.readContract({
          address: market.address,
          abi: market.abi,
          functionName: "listings",
          args: [listingId],
        });
        assertPurchasableListing(expected, { tokenId, nftContract, seller, price, active }, address);
        return writeContractAsync(
          {
            functionName: "buyNFT",
            args: [listingId],
            value: expected.price,
            nonce: await nonce(),
            account: address,
          },
          {
            onBlockConfirmation: receipt =>
              assertBatchReceipt(
                receipt,
                market.address,
                "NFTSold(uint256,address,uint256,address,address,uint256)",
                listingId,
              ),
          },
        );
      },
      { onConfirmed: id => setSelected(previous => previous.filter(listing => listing.listingId !== id)) },
    );
    if (success) {
      setSelected([]);
      setBulkMode(false);
    }
  };

  return (
    <div className="container mx-auto px-4 py-8">
      <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="text-4xl font-bold">NFT Marketplace</h1>
          <p className="opacity-70">浏览 NFT、一口价购买或提交链上报价</p>
        </div>
        <Link href="/collections" className="btn btn-outline">
          浏览 Collections
        </Link>
      </div>
      {marketplace.isLoading ? (
        <span className="loading loading-spinner loading-lg" />
      ) : !marketplace.data ? (
        <div role="status" className="alert">
          {targetNetwork.name} 上尚未部署 NFTMarketplace，或 RPC 暂时无法连接。
        </div>
      ) : !marketplace.supported ? (
        <div role="status" className="alert alert-warning">
          {targetNetwork.name} 上的市场仍是旧版本，请重新部署市场合约并同步生成的 ABI 后使用新增功能。
        </div>
      ) : (
        <>
          <fieldset disabled={batch.busy} className="card bg-base-200 p-4 mb-6 space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <label className="space-y-1">
                <span className="text-sm">搜索</span>
                <input
                  className="input input-bordered w-full"
                  value={filters.search}
                  placeholder="名称、描述、Token ID 或地址"
                  onChange={e => update("search", e.target.value)}
                />
              </label>
              <label className="space-y-1">
                <span className="text-sm">分类</span>
                <select
                  className="select select-bordered w-full"
                  value={filters.category}
                  onChange={e => update("category", e.target.value)}
                >
                  <option value="">全部分类</option>
                  {categories.map(category => (
                    <option key={category}>{category}</option>
                  ))}
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-sm">排序</span>
                <select
                  className="select select-bordered w-full"
                  value={filters.sort}
                  onChange={e => update("sort", e.target.value)}
                >
                  <option value="newest">最近上架</option>
                  <option value="oldest">最早上架</option>
                  <option value="price-asc">价格从低到高</option>
                  <option value="price-desc">价格从高到低</option>
                  <option value="token-asc">Token ID 升序</option>
                  <option value="token-desc">Token ID 降序</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-sm">最低价 (ETH)</span>
                <input
                  className="input input-bordered w-full"
                  inputMode="decimal"
                  value={filters.minPrice}
                  onChange={e => update("minPrice", e.target.value)}
                />
              </label>
              <label className="space-y-1">
                <span className="text-sm">最高价 (ETH)</span>
                <input
                  className="input input-bordered w-full"
                  inputMode="decimal"
                  value={filters.maxPrice}
                  onChange={e => update("maxPrice", e.target.value)}
                />
              </label>
              <label className="space-y-1">
                <span className="text-sm">NFT 合约地址</span>
                <input
                  className="input input-bordered w-full"
                  value={filters.collection}
                  placeholder="按系列地址筛选"
                  onChange={e => update("collection", e.target.value)}
                />
              </label>
              <label className="space-y-1">
                <span className="text-sm">卖家地址</span>
                <input
                  className="input input-bordered w-full"
                  value={filters.seller}
                  placeholder="按卖家地址筛选"
                  onChange={e => update("seller", e.target.value)}
                />
              </label>
            </div>
            <div className="flex flex-wrap items-center gap-4">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  className="checkbox checkbox-sm"
                  checked={filters.excludeMine}
                  onChange={e => update("excludeMine", e.target.checked)}
                />
                排除我的 NFT
              </label>
              <button
                className="btn btn-ghost btn-sm"
                onClick={() => {
                  setFilters(initialFilters);
                  setPage(0);
                  setSelected([]);
                }}
              >
                清空筛选
              </button>
              <button className="btn btn-ghost btn-sm" onClick={() => void refetch()}>
                刷新市场
              </button>
            </div>
          </fieldset>
          <div className="space-y-3 mb-6">
            {!bulkMode ? (
              <button
                className="btn btn-primary btn-sm"
                disabled={batch.busy || !batch.ready || buyingId !== undefined}
                onClick={() => setBulkMode(true)}
              >
                批量购买
              </button>
            ) : (
              <fieldset disabled={batch.busy || buyingId !== undefined} className="flex flex-wrap items-center gap-3">
                <button
                  className="btn btn-outline btn-sm"
                  onClick={() =>
                    setSelected(previous => {
                      const merged = new Map(previous.map(listing => [listing.listingId, listing]));
                      for (const listing of pageListings)
                        if (listing.seller.toLowerCase() !== address?.toLowerCase())
                          merged.set(listing.listingId, listing);
                      return [...merged.values()];
                    })
                  }
                >
                  全选本页
                </button>
                <button className="btn btn-ghost btn-sm" onClick={() => setSelected([])}>
                  清空选择
                </button>
                <button
                  className="btn btn-ghost btn-sm"
                  onClick={() => {
                    setBulkMode(false);
                    setSelected([]);
                  }}
                >
                  退出批量
                </button>
                <span className="font-semibold" aria-live="polite">
                  所选合计：{formatEther(totalSelectedPrice)} ETH
                </span>
                <button
                  className="btn btn-primary btn-sm"
                  disabled={!batch.ready || !selected.length}
                  onClick={() => void bulkBuy()}
                >
                  {batch.busy ? "购买中…" : `购买选中 (${selected.length})`}
                </button>
                <p className="text-xs opacity-70 w-full">
                  每件 NFT 分别付款并确认交易，Gas 另计。合计按勾选时的价格计算，价格变化会停止后续购买。
                </p>
              </fieldset>
            )}
            <BatchStatus progress={batch.progress} error={batch.error} />
          </div>
          {result.error && (
            <p role="alert" className="text-error mb-4">
              {result.error}
            </p>
          )}
          {error ? (
            <div role="alert" className="alert alert-error">
              读取挂牌失败，请检查 RPC 连接。
              <button className="btn btn-sm" onClick={() => void refetch()}>
                重试
              </button>
            </div>
          ) : isLoading || loadingMetadata ? (
            <div className="text-center">
              <span className="loading loading-spinner loading-lg" />
              <p>正在加载市场…</p>
            </div>
          ) : !result.items.length ? (
            <p className="py-12 text-center">
              {listings.length ? "没有符合条件的 NFT。" : "暂无在售 NFT，可在 My NFTs 中上架。"}
            </p>
          ) : (
            <>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
                {pageListings.map(listing => (
                  <div
                    key={`${targetNetwork.id}:${listing.listingId}`}
                    className="card bg-base-100 shadow-xl border border-base-300 overflow-hidden"
                  >
                    {bulkMode && (
                      <label className="flex gap-2 items-center p-3 text-sm">
                        <input
                          type="checkbox"
                          className="checkbox checkbox-primary checkbox-sm"
                          aria-label={`选择购买挂牌 ${listing.listingId}`}
                          checked={selected.some(item => item.listingId === listing.listingId)}
                          disabled={
                            batch.busy || !batch.ready || listing.seller.toLowerCase() === address?.toLowerCase()
                          }
                          onChange={event => selectListing(listing, event.target.checked)}
                        />
                        {listing.seller.toLowerCase() === address?.toLowerCase() ? "自己的 NFT 不可购买" : "选择购买"}
                      </label>
                    )}
                    <figure>
                      {listing.metadata?.image ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={getNftImageSrc(listing.metadata.image)}
                          alt={listing.metadata.name || `NFT #${listing.tokenId}`}
                          className="block w-full h-auto"
                        />
                      ) : (
                        <div className="h-48 w-full bg-base-200 flex items-center justify-center">图片暂不可用</div>
                      )}
                    </figure>
                    <div className="card-body p-5">
                      <h3 className="card-title">{listing.metadata?.name || `NFT #${listing.tokenId}`}</h3>
                      <div className="flex gap-2">
                        <span className="badge badge-outline">#{listing.tokenId.toString()}</span>
                        <span className="badge badge-success">在售</span>
                      </div>
                      <p className="text-sm line-clamp-2">{listing.metadata?.description}</p>
                      <div className="flex flex-wrap gap-1">
                        {listing.metadata?.attributes?.slice(0, 3).map((attribute, index) => (
                          <span key={index} className="badge badge-outline badge-sm">
                            {attribute.trait_type}: {attribute.value}
                          </span>
                        ))}
                      </div>
                      <div className="text-sm">
                        卖家 <Address address={listing.seller} size="sm" chain={targetNetwork} />
                      </div>
                      <div className="text-sm">
                        系列 <Address address={listing.nftContract} size="sm" chain={targetNetwork} />
                      </div>
                      <p className="font-bold">{formatEther(listing.price)} ETH</p>
                      <button
                        className="btn btn-primary btn-sm"
                        disabled={
                          !address ||
                          chainId !== targetNetwork.id ||
                          buyingId !== undefined ||
                          batch.busy ||
                          bulkMode ||
                          address.toLowerCase() === listing.seller.toLowerCase()
                        }
                        onClick={() => void buy(listing)}
                      >
                        {buyingId === listing.listingId
                          ? "购买中…"
                          : !address
                            ? "请连接钱包"
                            : chainId !== targetNetwork.id
                              ? "请切换网络"
                              : address.toLowerCase() === listing.seller.toLowerCase()
                                ? "我的 NFT"
                                : "立即购买"}
                      </button>
                      <ListingActions listing={listing} />
                      <OfferForm listing={listing} />
                    </div>
                  </div>
                ))}
              </div>
              <nav aria-label="市场分页" className="flex flex-wrap justify-center items-center gap-4 mt-8">
                <button
                  className="btn btn-sm"
                  disabled={batch.busy || !visiblePage}
                  onClick={() => setPage(visiblePage - 1)}
                >
                  上一页
                </button>
                <span aria-live="polite">
                  第 {visiblePage + 1} / {totalPages} 页 · {result.items.length} 件 NFT
                </span>
                <button
                  className="btn btn-sm"
                  disabled={batch.busy || visiblePage + 1 >= totalPages}
                  onClick={() => setPage(visiblePage + 1)}
                >
                  下一页
                </button>
              </nav>
            </>
          )}
          <MyListings />
          <OffersPanel />
        </>
      )}
    </div>
  );
}

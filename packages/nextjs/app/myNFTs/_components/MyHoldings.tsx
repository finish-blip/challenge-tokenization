"use client";

import { useEffect, useState } from "react";
import { NFTCard } from "./NFTCard";
import { useAccount } from "wagmi";
import { BatchStatus } from "~~/components/marketplace/BatchStatus";
import {
  useScaffoldContract,
  useScaffoldReadContract,
  useScaffoldWriteContract,
  useTargetNetwork,
} from "~~/hooks/scaffold-eth";
import { useMarketplace } from "~~/hooks/useMarketplace";
import { useMarketplaceBatch } from "~~/hooks/useMarketplaceBatch";
import { notification } from "~~/utils/scaffold-eth";
import { getMetadataFromIPFS } from "~~/utils/tokenization/ipfs-fetch";
import { type BasicListing, parsePositiveEth } from "~~/utils/tokenization/marketplace";
import { assertBatchReceipt } from "~~/utils/tokenization/marketplace-batch";
import { NFTMetaData } from "~~/utils/tokenization/nftsMetadata";

export interface Collectible extends Partial<NFTMetaData> {
  id: number;
  uri: string;
  owner: string;
}

export const MyHoldings = () => {
  const { address: connectedAddress } = useAccount();
  const { targetNetwork } = useTargetNetwork();
  const [myAllCollectibles, setMyAllCollectibles] = useState<Collectible[]>([]);
  const [allCollectiblesLoading, setAllCollectiblesLoading] = useState(false);
  const [loadingMetadata, setLoadingMetadata] = useState(false);
  const [metadataResults, setMetadataResults] = useState<{
    source: Collectible[];
    query: string;
    page: number;
    items: Collectible[];
  }>();
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");

  useEffect(() => {
    const timeout = setTimeout(() => setDebouncedQuery(searchQuery.trim().toLowerCase()), 350);
    return () => clearTimeout(timeout);
  }, [searchQuery]);
  const [currentPage, setCurrentPage] = useState(0);
  const [bulkMode, setBulkMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<bigint[]>([]);
  const [bulkPrice, setBulkPrice] = useState("");
  const [priceError, setPriceError] = useState("");
  const batch = useMarketplaceBatch("批量上架");
  const marketplace = useMarketplace();
  const { writeContractAsync: writeCollectible } = useScaffoldWriteContract({ contractName: "YourCollectible" });
  const { writeContractAsync: writeMarketplace } = useScaffoldWriteContract({ contractName: "NFTMarketplace" });
  const pageSize = 5;
  const resultsReady = metadataResults?.source === myAllCollectibles && metadataResults.query === debouncedQuery;
  const filteredCollectibles = debouncedQuery
    ? (resultsReady ? metadataResults.items : []).filter(nft =>
        (nft.name || `NFT #${nft.id}`).toLowerCase().includes(debouncedQuery),
      )
    : myAllCollectibles;
  const totalPages = Math.max(1, Math.ceil(filteredCollectibles.length / pageSize));
  const visiblePage = Math.min(currentPage, totalPages - 1);
  const pageCollectibles = debouncedQuery
    ? filteredCollectibles.slice(visiblePage * pageSize, (visiblePage + 1) * pageSize)
    : resultsReady && metadataResults.page === currentPage
      ? metadataResults.items
      : [];

  const { data: yourCollectibleContract } = useScaffoldContract({
    contractName: "YourCollectible",
  });
  const { data: sellerListings, error: sellerListingsError } = useScaffoldReadContract({
    contractName: "NFTMarketplace",
    functionName: "getListingsBySeller",
    args: [connectedAddress],
    query: { enabled: Boolean(connectedAddress && marketplace.data && marketplace.supported) },
  });
  const { data: legacyListings, error: legacyListingsError } = useScaffoldReadContract({
    contractName: "NFTMarketplace",
    functionName: "getAllActiveListings",
    query: { enabled: Boolean(connectedAddress && marketplace.data && !marketplace.supported) },
  });
  const saleRecords = marketplace.supported ? sellerListings : legacyListings;
  const saleError = marketplace.supported ? sellerListingsError : legacyListingsError;
  const reservedIds = new Set(
    (saleRecords ?? [])
      .filter(
        (listing: BasicListing) =>
          listing.nftContract.toLowerCase() === yourCollectibleContract?.address.toLowerCase() &&
          listing.seller.toLowerCase() === connectedAddress?.toLowerCase() &&
          ("status" in listing ? typeof listing.status === "number" && listing.status < 2 : listing.active),
      )
      .map(listing => listing.tokenId),
  );
  const selectableIds = selectedIds.filter(
    id => myAllCollectibles.some(nft => BigInt(nft.id) === id) && !reservedIds.has(id),
  );
  const listingReady = batch.ready && Boolean(marketplace.data && yourCollectibleContract && saleRecords && !saleError);

  useEffect(() => {
    setCurrentPage(0);
    setSearchQuery("");
    setSelectedIds([]);
    setBulkMode(false);
    setBulkPrice("");
    setPriceError("");
  }, [connectedAddress, yourCollectibleContract?.address, targetNetwork.id]);

  const { data: myTotalBalance } = useScaffoldReadContract({
    contractName: "YourCollectible",
    functionName: "balanceOf",
    args: [connectedAddress],
    watch: true,
  });

  useEffect(() => {
    let cancelled = false;
    setMyAllCollectibles([]);
    const updateMyCollectibles = async (): Promise<void> => {
      if (myTotalBalance === undefined || yourCollectibleContract === undefined || connectedAddress === undefined) {
        setAllCollectiblesLoading(false);
        return;
      }

      setAllCollectiblesLoading(true);
      const collectibleUpdate: Collectible[] = [];
      const totalBalance = parseInt(myTotalBalance.toString());
      for (let tokenIndex = 0; tokenIndex < totalBalance; tokenIndex++) {
        try {
          const tokenId = await yourCollectibleContract.read.tokenOfOwnerByIndex([
            connectedAddress,
            BigInt(tokenIndex),
          ]);

          if (cancelled) return;
          collectibleUpdate.push({
            id: Number(tokenId),
            uri: "",
            owner: connectedAddress,
          });
        } catch (e) {
          notification.error("Error fetching all collectibles");
          console.log(e);
        }
      }
      collectibleUpdate.sort((a, b) => a.id - b.id);
      if (!cancelled) {
        setMyAllCollectibles(collectibleUpdate);
        setAllCollectiblesLoading(false);
      }
    };

    void updateMyCollectibles();
    return () => {
      cancelled = true;
    };
  }, [connectedAddress, myTotalBalance, yourCollectibleContract]);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      if (!yourCollectibleContract || !myAllCollectibles.length) {
        setLoadingMetadata(false);
        return;
      }
      setLoadingMetadata(true);
      const start = Math.min(currentPage, Math.max(0, Math.ceil(myAllCollectibles.length / pageSize) - 1)) * pageSize;
      const selected = debouncedQuery ? myAllCollectibles : myAllCollectibles.slice(start, start + pageSize);
      const items: Collectible[] = [];
      let failed = false;
      // Sequential iteration allows a stale search/page to stop without queuing the whole collection.
      for (const nft of selected) {
        if (cancelled) return;
        let item = nft;
        try {
          const uri = await yourCollectibleContract.read.tokenURI([BigInt(nft.id)]);
          if (cancelled) return;
          item = { ...nft, uri };
          const metadata = await getMetadataFromIPFS(uri);
          item = { ...item, ...metadata };
        } catch (error) {
          failed = true;
          console.error(`Error fetching metadata for token #${nft.id}:`, error);
        }
        items.push(item);
      }
      if (!cancelled) {
        setMetadataResults({ source: myAllCollectibles, query: debouncedQuery, page: currentPage, items });
        setLoadingMetadata(false);
        if (failed)
          notification.error("Some NFT metadata is unavailable. Name search may be incomplete; try again later.");
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [myAllCollectibles, yourCollectibleContract, currentPage, debouncedQuery]);

  const handleBulkList = async () => {
    if (!connectedAddress || !yourCollectibleContract || !marketplace.data || !batch.client || !listingReady) return;
    let price: bigint;
    try {
      price = parsePositiveEth(bulkPrice);
      setPriceError("");
    } catch (error) {
      setPriceError(error instanceof Error ? error.message : "请输入有效价格。");
      return;
    }
    const nftContract = yourCollectibleContract.address;
    const market = marketplace.data;
    const client = batch.client;
    const success = await batch.run(
      selectableIds,
      async (tokenId, nonce) => {
        const owner = await yourCollectibleContract.read.ownerOf([tokenId]);
        if (owner.toLowerCase() !== connectedAddress.toLowerCase())
          throw new Error(`NFT #${tokenId} 已不属于当前账户。`);
        const existingId = await client.readContract({
          address: market.address,
          abi: market.abi,
          functionName: "tokenToListing",
          args: [nftContract, tokenId],
        });
        if (existingId !== 0n) {
          const existing = await client.readContract({
            address: market.address,
            abi: market.abi,
            functionName: "listings",
            args: [existingId],
          });
          if (existing[2].toLowerCase() === connectedAddress.toLowerCase())
            throw new Error(`NFT #${tokenId} 已在售或暂停，请先处理现有挂牌。`);
        }
        return writeMarketplace(
          {
            functionName: "listNFT",
            args: [nftContract, tokenId, price],
            nonce: await nonce(),
            account: connectedAddress,
          },
          {
            onBlockConfirmation: receipt =>
              assertBatchReceipt(
                receipt,
                market.address,
                "NFTListed(uint256,address,uint256,address,uint256)",
                tokenId,
                3,
              ),
          },
        );
      },
      {
        prepare: async nonce => {
          const approved = await yourCollectibleContract.read.isApprovedForAll([connectedAddress, market.address]);
          if (!approved) {
            const hash = await writeCollectible({
              functionName: "setApprovalForAll",
              args: [market.address, true],
              nonce: await nonce(),
              account: connectedAddress,
            });
            if (!hash) throw new Error("市场授权未完成，未开始上架。");
          }
        },
        onConfirmed: id => setSelectedIds(previous => previous.filter(value => value !== id)),
      },
    );
    if (success) {
      setSelectedIds([]);
      setBulkMode(false);
      setBulkPrice("");
    }
  };

  if (allCollectiblesLoading)
    return (
      <div className="flex justify-center items-center mt-10">
        <span className="loading loading-spinner loading-lg"></span>
      </div>
    );

  return (
    <section className="container mx-auto px-5 py-8">
      <h2 className="text-2xl font-bold mb-4">My Holdings</h2>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <input
          type="search"
          aria-label="Search my NFTs by name"
          placeholder="Search NFTs by name..."
          className="input input-bordered w-full max-w-md"
          disabled={batch.busy}
          value={searchQuery}
          onChange={event => {
            setSearchQuery(event.target.value);
            setCurrentPage(0);
          }}
        />
        <span className="text-sm opacity-70">{filteredCollectibles.length} NFTs found</span>
      </div>
      <div className="my-4 space-y-3">
        {!bulkMode ? (
          <button
            className="btn btn-primary btn-sm"
            disabled={batch.busy || !listingReady}
            onClick={() => setBulkMode(true)}
          >
            批量上架
          </button>
        ) : (
          <fieldset disabled={batch.busy} className="flex flex-wrap gap-3 items-center">
            <label className="flex items-center gap-2 text-sm">
              统一单价 (ETH)
              <input
                aria-label="批量上架统一价格（ETH）"
                className="input input-bordered input-sm w-40"
                inputMode="decimal"
                value={bulkPrice}
                onChange={event => {
                  setBulkPrice(event.target.value);
                  setPriceError("");
                }}
              />
            </label>
            <button
              className="btn btn-outline btn-sm"
              onClick={() =>
                setSelectedIds(previous => [
                  ...new Set([
                    ...previous,
                    ...pageCollectibles.filter(nft => !reservedIds.has(BigInt(nft.id))).map(nft => BigInt(nft.id)),
                  ]),
                ])
              }
            >
              全选本页
            </button>
            <button className="btn btn-ghost btn-sm" onClick={() => setSelectedIds([])}>
              清空选择
            </button>
            <button
              className="btn btn-ghost btn-sm"
              onClick={() => {
                setBulkMode(false);
                setSelectedIds([]);
              }}
            >
              退出批量
            </button>
            <button
              className="btn btn-primary btn-sm"
              disabled={!listingReady || !selectableIds.length || !bulkPrice.trim()}
              onClick={() => void handleBulkList()}
            >
              {batch.busy ? "上架中…" : `上架选中 (${selectableIds.length})`}
            </button>
            <p className="text-xs opacity-70 w-full">
              首次需授权市场管理本系列 NFT，随后逐件确认上架。每件按统一单价出售；在售和暂停的 NFT 不可重复上架。
            </p>
          </fieldset>
        )}
        {saleError && (
          <p role="alert" className="text-error text-sm">
            无法读取挂牌状态，请检查 RPC 连接后重试。
          </p>
        )}
        {!marketplace.data && !marketplace.isLoading && (
          <p className="text-sm opacity-70">请先在当前网络部署市场合约。</p>
        )}
        <BatchStatus progress={batch.progress} error={priceError || batch.error} />
      </div>
      {loadingMetadata || searchQuery.trim().toLowerCase() !== debouncedQuery ? (
        <div role="status" className="text-center my-8">
          <span className="loading loading-spinner loading-lg" />
          <p>{debouncedQuery ? "Searching NFT metadata..." : "Loading this page..."}</p>
        </div>
      ) : filteredCollectibles.length === 0 ? (
        <div className="flex justify-center items-center mt-10">
          <div className="text-xl opacity-70">
            {myAllCollectibles.length === 0 ? "No NFTs found" : "No NFTs match your search"}
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-4 my-8 px-5 justify-center">
          {pageCollectibles.map(item => (
            <NFTCard
              nft={item}
              key={item.id}
              selectable={bulkMode}
              selected={selectableIds.includes(BigInt(item.id))}
              selectionDisabled={batch.busy || reservedIds.has(BigInt(item.id))}
              disabled={batch.busy}
              selectionHint={reservedIds.has(BigInt(item.id)) ? "已上架或暂停" : undefined}
              onSelectedChange={checked =>
                setSelectedIds(previous =>
                  checked
                    ? [...new Set([...previous, BigInt(item.id)])]
                    : previous.filter(id => id !== BigInt(item.id)),
                )
              }
            />
          ))}
        </div>
      )}
      {filteredCollectibles.length > 0 && (
        <nav aria-label="My holdings pagination" className="flex justify-center items-center gap-4 mt-6">
          <button
            className="btn btn-sm"
            disabled={batch.busy || visiblePage === 0}
            onClick={() => setCurrentPage(visiblePage - 1)}
          >
            Previous
          </button>
          <span aria-live="polite">
            Page {visiblePage + 1} of {totalPages}
          </span>
          <button
            className="btn btn-sm"
            disabled={batch.busy || visiblePage === totalPages - 1}
            onClick={() => setCurrentPage(visiblePage + 1)}
          >
            Next
          </button>
        </nav>
      )}
    </section>
  );
};

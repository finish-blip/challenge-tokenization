"use client";

import { useState } from "react";
import { Address } from "@scaffold-ui/components";
import { useQueryClient } from "@tanstack/react-query";
import { erc721Abi, formatEther } from "viem";
import { useAccount, useBlock, usePublicClient, useReadContract, useWriteContract } from "wagmi";
import { useScaffoldReadContract, useScaffoldWriteContract, useTargetNetwork } from "~~/hooks/scaffold-eth";
import { useMarketplace } from "~~/hooks/useMarketplace";
import { useMarketplaceBatchBusy } from "~~/hooks/useMarketplaceBatch";
import { notification } from "~~/utils/scaffold-eth";
import { type MarketplaceListing, type MarketplaceOffer, parsePositiveEth } from "~~/utils/tokenization/marketplace";

export function OfferForm({ listing }: { listing: MarketplaceListing }) {
  const batchBusy = useMarketplaceBatchBusy(state => state.busy);
  const { address, chainId } = useAccount();
  const { targetNetwork } = useTargetNetwork();
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const { writeContractAsync } = useScaffoldWriteContract({ contractName: "NFTMarketplace" });
  const queryClient = useQueryClient();
  if (listing.seller.toLowerCase() === address?.toLowerCase()) return null;
  const submit = async () => {
    if (useMarketplaceBatchBusy.getState().busy) return;
    let locked = false;
    try {
      const value = parsePositiveEth(amount);
      useMarketplaceBatchBusy.setState({ busy: true });
      locked = true;
      setBusy(true);
      const hash = await writeContractAsync({
        functionName: "makeOffer",
        args: [listing.nftContract, listing.tokenId],
        value,
      });
      if (!hash) return;
      setAmount("");
      notification.success("报价已提交，ETH 已托管，有效期 7 天。");
      await queryClient.invalidateQueries({ predicate: query => query.queryKey[0] === "readContract" });
    } catch (error) {
      notification.error(error instanceof Error ? error.message : "提交报价失败。");
    } finally {
      setBusy(false);
      if (locked) useMarketplaceBatchBusy.setState({ busy: false });
    }
  };
  return (
    <div className="space-y-2 border-t border-base-300 pt-3">
      <div className="flex gap-2">
        <input
          aria-label={`NFT ${listing.tokenId} 的报价金额（ETH）`}
          className="input input-bordered input-sm w-full min-w-0"
          inputMode="decimal"
          placeholder="报价金额 (ETH)"
          value={amount}
          onChange={event => setAmount(event.target.value)}
          disabled={busy || batchBusy}
        />
        <button
          className="btn btn-secondary btn-sm"
          disabled={busy || batchBusy || !address || chainId !== targetNetwork.id || !amount.trim()}
          onClick={() => void submit()}
        >
          {busy ? "提交中…" : "提交报价"}
        </button>
      </div>
      <p className="text-xs opacity-70">ETH 托管 7 天；可主动撤回，过期后可申请退款。</p>
    </div>
  );
}

function OfferRow({ offer, timestamp }: { offer: MarketplaceOffer; timestamp: bigint | undefined }) {
  const batchBusy = useMarketplaceBatchBusy(state => state.busy);
  const { address, chainId } = useAccount();
  const { targetNetwork } = useTargetNetwork();
  const { data: marketplace } = useMarketplace();
  const publicClient = usePublicClient({ chainId: targetNetwork.id });
  const { writeContractAsync } = useScaffoldWriteContract({ contractName: "NFTMarketplace" });
  const { writeContractAsync: approveNFT } = useWriteContract();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const seller = address?.toLowerCase() === offer.seller.toLowerCase();
  const pending = offer.status === 0;
  const expired = offer.status === 2 || (pending && timestamp !== undefined && timestamp > offer.deadline);
  const { data: currentOwner, isLoading: checkingOwner } = useReadContract({
    address: offer.nftContract,
    abi: erc721Abi,
    functionName: "ownerOf",
    args: [offer.tokenId],
    chainId: targetNetwork.id,
    query: { enabled: seller && pending },
  });
  const ownsNFT = currentOwner?.toLowerCase() === address?.toLowerCase();
  const act = async (action: "acceptOffer" | "cancelOffer" | "expireOffer") => {
    if (useMarketplaceBatchBusy.getState().busy || !marketplace || !publicClient || chainId !== targetNetwork.id)
      return;
    useMarketplaceBatchBusy.setState({ busy: true });
    try {
      setBusy(true);
      if (action === "acceptOffer") {
        const [approved, approvedForAll] = await Promise.all([
          publicClient.readContract({
            address: offer.nftContract,
            abi: erc721Abi,
            functionName: "getApproved",
            args: [offer.tokenId],
          }),
          publicClient.readContract({
            address: offer.nftContract,
            abi: erc721Abi,
            functionName: "isApprovedForAll",
            args: [offer.seller, marketplace.address],
          }),
        ]);
        if (!approvedForAll && approved.toLowerCase() !== marketplace.address.toLowerCase()) {
          notification.info("请先授权市场转移此 NFT，随后确认接受报价。");
          const hash = await approveNFT({
            address: offer.nftContract,
            abi: erc721Abi,
            functionName: "approve",
            args: [marketplace.address, offer.tokenId],
            chainId: targetNetwork.id,
          });
          const receipt = await publicClient.waitForTransactionReceipt({ hash });
          if (receipt.status !== "success") throw new Error("NFT 授权失败。");
        }
      }
      const hash = await writeContractAsync({ functionName: action, args: [offer.offerId] });
      if (!hash) return;
      notification.success(action === "acceptOffer" ? "成交完成，NFT 与 ETH 已结算。" : "报价已关闭，ETH 已退回买家。");
      await queryClient.invalidateQueries({ predicate: query => query.queryKey[0] === "readContract" });
    } catch (error) {
      notification.error(error instanceof Error ? error.message : "处理报价失败。");
    } finally {
      setBusy(false);
      useMarketplaceBatchBusy.setState({ busy: false });
    }
  };
  const status = expired ? "已过期" : ["待接受", "已接受", "已过期", "已取消"][offer.status];
  const disabled = busy || batchBusy || chainId !== targetNetwork.id;
  return (
    <tr>
      <td>
        #{offer.offerId.toString()} / NFT #{offer.tokenId.toString()}
        <Address address={offer.nftContract} size="sm" chain={targetNetwork} />
      </td>
      <td>
        <Address address={seller ? offer.offerer : offer.seller} size="sm" chain={targetNetwork} />
      </td>
      <td>{formatEther(offer.amount)} ETH</td>
      <td>{new Date(Number(offer.deadline) * 1000).toLocaleString()}</td>
      <td>
        <span className={`badge ${expired ? "badge-warning" : "badge-outline"}`}>{status}</span>
        {expired && pending && <p className="text-xs">待退回托管款</p>}
      </td>
      <td>
        {pending &&
          (expired ? (
            <button className="btn btn-warning btn-sm" disabled={disabled} onClick={() => void act("expireOffer")}>
              退回买家
            </button>
          ) : seller ? (
            <>
              <button
                className="btn btn-primary btn-sm"
                disabled={disabled || timestamp === undefined || !ownsNFT || checkingOwner}
                onClick={() => void act("acceptOffer")}
              >
                接受报价
              </button>
              {!checkingOwner && !ownsNFT && <p className="text-xs">NFT 已转出，无法接受</p>}
            </>
          ) : (
            <button className="btn btn-outline btn-sm" disabled={disabled} onClick={() => void act("cancelOffer")}>
              撤回并退款
            </button>
          ))}
        {busy && (
          <p role="status" className="text-xs">
            等待交易确认…
          </p>
        )}
      </td>
    </tr>
  );
}

export function OffersPanel() {
  const { address, chainId } = useAccount();
  const { targetNetwork } = useTargetNetwork();
  const { data: marketplace, supported } = useMarketplace();
  const { data, isLoading, error, refetch } = useScaffoldReadContract({
    contractName: "NFTMarketplace",
    functionName: "getAllOffers",
    query: { enabled: Boolean(address && marketplace && supported) },
  });
  const { data: block } = useBlock({
    chainId: targetNetwork.id,
    watch: true,
    query: { enabled: Boolean(address && marketplace && supported) },
  });
  const [tab, setTab] = useState<"received" | "sent">("received");
  const [page, setPage] = useState(0);
  const records = (data ?? [])
    .filter(offer => (tab === "received" ? offer.seller : offer.offerer).toLowerCase() === address?.toLowerCase())
    .toReversed();
  const pages = Math.max(1, Math.ceil(records.length / 5));
  const visiblePage = Math.min(page, pages - 1);
  if (!address || !marketplace || !supported) return null;
  return (
    <section className="mt-10 space-y-4">
      <h2 className="text-2xl font-bold">链上报价</h2>
      <p className="text-sm opacity-70">
        到期后报价不可接受。点击退款按钮将托管 ETH 退回买家；成交按市场费率扣除手续费。
      </p>
      <div role="tablist" className="tabs tabs-box w-fit">
        <button
          role="tab"
          aria-selected={tab === "received"}
          className={`tab ${tab === "received" ? "tab-active" : ""}`}
          onClick={() => {
            setTab("received");
            setPage(0);
          }}
        >
          收到的报价
        </button>
        <button
          role="tab"
          aria-selected={tab === "sent"}
          className={`tab ${tab === "sent" ? "tab-active" : ""}`}
          onClick={() => {
            setTab("sent");
            setPage(0);
          }}
        >
          我的报价
        </button>
      </div>
      {chainId !== targetNetwork.id && <p>请切换至 {targetNetwork.name} 后操作。</p>}
      {error ? (
        <div role="alert" className="alert alert-error">
          报价读取失败。
          <button className="btn btn-sm" onClick={() => void refetch()}>
            重试
          </button>
        </div>
      ) : isLoading ? (
        <span className="loading loading-spinner" />
      ) : records.length === 0 ? (
        <p>暂无报价记录。</p>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="table bg-base-100">
              <thead>
                <tr>
                  <th>报价 / NFT / 系列</th>
                  <th>{tab === "received" ? "买家" : "卖家"}</th>
                  <th>金额</th>
                  <th>到期时间</th>
                  <th>状态</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {records.slice(visiblePage * 5, (visiblePage + 1) * 5).map(offer => (
                  <OfferRow
                    key={`${targetNetwork.id}:${address}:${offer.offerId}`}
                    offer={offer}
                    timestamp={block?.timestamp}
                  />
                ))}
              </tbody>
            </table>
          </div>
          <nav aria-label="报价分页" className="flex justify-center items-center gap-4">
            <button className="btn btn-sm" disabled={visiblePage === 0} onClick={() => setPage(visiblePage - 1)}>
              上一页
            </button>
            <span>
              {visiblePage + 1} / {pages}
            </span>
            <button className="btn btn-sm" disabled={visiblePage + 1 >= pages} onClick={() => setPage(visiblePage + 1)}>
              下一页
            </button>
          </nav>
        </>
      )}
    </section>
  );
}

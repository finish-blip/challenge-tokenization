"use client";

import { useState } from "react";
import Link from "next/link";
import { Address } from "@scaffold-ui/components";
import { encodeAbiParameters, formatEther, keccak256, zeroAddress } from "viem";
import { hardhat } from "viem/chains";
import { useAccount, useBlock } from "wagmi";
import {
  useDeployedContractInfo,
  useScaffoldReadContract,
  useScaffoldWriteContract,
  useTargetNetwork,
} from "~~/hooks/scaffold-eth";
import { notification } from "~~/utils/scaffold-eth";
import type { AbiFunctionReturnType, ContractAbi } from "~~/utils/scaffold-eth/contract";
import { parsePositiveEth } from "~~/utils/tokenization/marketplace";

type Auction = AbiFunctionReturnType<ContractAbi<"NFTMarketplace">, "getAllBlindAuctions">[number];
const phases = ["提交期", "揭示期", "待结算", "已结算"];

function phaseOf(auction: Auction, now: bigint) {
  if (auction.settled) return 3;
  if (now < auction.commitEnd) return 0;
  if (now < auction.revealEnd) return 1;
  return 2;
}

function AuctionCard({
  auction,
  phase,
  now,
  recordsOnly,
}: {
  auction: Auction;
  phase: number;
  now: bigint;
  recordsOnly: boolean;
}) {
  const { address, chainId } = useAccount();
  const { targetNetwork } = useTargetNetwork();
  const [amount, setAmount] = useState("");
  const [secret, setSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const { writeContractAsync } = useScaffoldWriteContract({
    contractName: "NFTMarketplace",
    simulationBlockTag: targetNetwork.id === hardhat.id ? "pending" : undefined,
  });
  const bids = useScaffoldReadContract({
    contractName: "NFTMarketplace",
    functionName: "getBlindAuctionBids",
    args: [auction.auctionId],
  });
  const ownBid = bids.data?.find(bid => bid.bidder.toLowerCase() === address?.toLowerCase());
  const isSeller = address?.toLowerCase() === auction.seller.toLowerCase();
  const canWrite = Boolean(address && chainId === targetNetwork.id && !busy);
  const hasWinner = auction.highestBidder !== zeroAddress;
  const remaining = (phase === 0 ? auction.commitEnd : auction.revealEnd) - now;
  const action = async () => {
    if (!address || !canWrite) return;
    setBusy(true);
    try {
      let hash;
      if (phase === 2 && isSeller) {
        hash = await writeContractAsync({ functionName: "settleBlindAuction", args: [auction.auctionId] });
      } else {
        const price = parsePositiveEth(amount);
        if (price < auction.minPrice || !secret) throw new Error("出价须达到最低价，并填写密语。");
        if (phase === 0) {
          const commitment = keccak256(
            encodeAbiParameters(
              [{ type: "uint256" }, { type: "string" }, { type: "address" }],
              [price, secret, address],
            ),
          );
          hash = await writeContractAsync({ functionName: "commitBlindBid", args: [auction.auctionId, commitment] });
        } else if (phase === 1) {
          hash = await writeContractAsync({
            functionName: "revealBlindBid",
            args: [auction.auctionId, price, secret],
            value: price,
          });
        }
      }
      if (hash) {
        await bids.refetch();
        notification.success(
          phase === 0 ? "承诺已提交，请保存出价和密语。" : phase === 1 ? "出价已揭示并支付。" : "拍卖已结算。",
        );
      }
    } catch (error) {
      notification.error(error instanceof Error ? error.message : "交易失败。");
    } finally {
      setBusy(false);
    }
  };

  return (
    <article className="card bg-base-100 border border-base-300 shadow-sm">
      <div className="card-body gap-3 p-5">
        <div className="flex justify-between flex-wrap gap-2 items-center">
          <h3 className="card-title">
            盲拍 #{auction.auctionId.toString()} · NFT #{auction.tokenId.toString()}
          </h3>
          <span className={`badge ${phase === 3 && hasWinner ? "badge-success" : "badge-outline"}`}>
            {phase === 3 ? (hasWinner ? "已成交" : "未成交") : phases[phase]}
          </span>
        </div>
        <div className="text-sm space-y-2">
          <div>
            卖家 <Address address={auction.seller} size="sm" chain={targetNetwork} />
          </div>
          <div>
            NFT 合约 <Address address={auction.nftContract} size="sm" chain={targetNetwork} />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2 rounded-xl bg-base-200 p-3 text-sm">
          <div>
            最低出价<p className="font-bold my-1">{formatEther(auction.minPrice)} ETH</p>
          </div>
          <div>
            已提交承诺<p className="font-bold my-1">{auction.commitmentCount.toString()} 人</p>
          </div>
          <div>
            有效揭示<p className="font-bold my-1">{auction.revealedCount.toString()} 人</p>
          </div>
          <div>
            {phase === 3 ? "成交价" : "当前最高价"}
            <p className="font-bold my-1">{hasWinner ? `${formatEther(auction.highestBid)} ETH` : "—"}</p>
          </div>
        </div>
        {hasWinner && (
          <div className="text-sm">
            {phase === 3 ? "中标者" : "最高出价者"}{" "}
            <Address address={auction.highestBidder} size="sm" chain={targetNetwork} />
          </div>
        )}
        {phase < 2 && <p className="text-sm">剩余时间 {String(remaining > 0n ? remaining : 0n)} 秒</p>}
        {phase === 2 && <p className="text-sm">等待卖家结算。</p>}
        {phase === 3 && !hasWinner && <p className="text-sm">没有有效出价，NFT 已退回卖家。</p>}
        {recordsOnly ? (
          <div className="mt-1 border-t border-base-300 pt-3 text-sm">
            <h4 className="font-semibold mb-2">出价记录</h4>
            {bids.isLoading ? (
              <span className="loading loading-spinner loading-sm" />
            ) : bids.isError ? (
              <p>出价记录读取失败。</p>
            ) : !bids.data?.length ? (
              <p className="opacity-60">暂无出价记录</p>
            ) : (
              <div className="space-y-2">
                {bids.data.map(bid => (
                  <div key={bid.bidder} className="flex flex-wrap justify-between gap-2 items-center">
                    <Address address={bid.bidder} size="sm" chain={targetNetwork} />
                    <span>
                      {bid.revealed ? `${formatEther(bid.amount)} ETH` : phase < 2 ? "未揭示" : "未揭示 · 无效"}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-2 border-t border-base-300 pt-3">
            {!address || chainId !== targetNetwork.id ? (
              <p className="text-sm">请连接当前网络的钱包参与盲拍。</p>
            ) : null}
            {phase < 2 && !isSeller && ((phase === 0 && !ownBid) || (phase === 1 && ownBid && !ownBid.revealed)) && (
              <>
                <label className="flex flex-col gap-1 text-sm">
                  出价 (ETH)
                  <input
                    className="input input-bordered w-full"
                    value={amount}
                    onChange={e => setAmount(e.target.value)}
                    disabled={busy}
                    placeholder={formatEther(auction.minPrice)}
                  />
                </label>
                <label className="flex flex-col gap-1 text-sm">
                  密语
                  <input
                    className="input input-bordered w-full"
                    type="password"
                    value={secret}
                    onChange={e => setSecret(e.target.value)}
                    disabled={busy}
                    autoComplete="off"
                  />
                </label>
                <p className="text-xs opacity-70">
                  {phase === 0
                    ? "提交期只提交哈希，不支付 ETH。请记住金额和密语。"
                    : "请输入提交期相同的金额与密语，并支付出价。"}
                </p>
                <button
                  className="btn btn-primary w-full"
                  disabled={!canWrite || !amount || !secret || bids.isLoading}
                  onClick={() => void action()}
                >
                  {busy ? "等待确认…" : phase === 0 ? "提交出价承诺" : "揭示并支付"}
                </button>
              </>
            )}
            {phase === 0 && ownBid && <p className="text-sm">已提交承诺，等待揭示期。</p>}
            {phase === 1 && !isSeller && !ownBid && <p className="text-sm">当前账户未提交承诺。</p>}
            {phase === 1 && ownBid?.revealed && <p className="text-sm">已揭示 {formatEther(ownBid.amount)} ETH。</p>}
            {phase === 2 && isSeller && (
              <button className="btn btn-primary w-full" disabled={!canWrite} onClick={() => void action()}>
                {busy ? "结算中…" : "结算盲拍"}
              </button>
            )}
          </div>
        )}
      </div>
    </article>
  );
}

function RefundPanel() {
  const { address, chainId } = useAccount();
  const { targetNetwork } = useTargetNetwork();
  const { data, refetch } = useScaffoldReadContract({
    contractName: "NFTMarketplace",
    functionName: "auctionWithdrawals",
    args: [address],
    query: { enabled: Boolean(address) },
  });
  const { writeContractAsync, isMining } = useScaffoldWriteContract({ contractName: "NFTMarketplace" });
  if (!data || data === 0n) return null;
  return (
    <div className="alert mb-6">
      <span>可提取盲拍退款 / 款项 {formatEther(data)} ETH</span>
      <button
        className="btn btn-primary btn-sm"
        disabled={isMining || chainId !== targetNetwork.id}
        onClick={async () => {
          const hash = await writeContractAsync({ functionName: "withdrawAuctionFunds" });
          if (hash) await refetch();
        }}
      >
        提取
      </button>
    </div>
  );
}

export function BlindAuctions({ recordsOnly = false }: { recordsOnly?: boolean }) {
  const { targetNetwork } = useTargetNetwork();
  const deployment = useDeployedContractInfo({ contractName: "NFTMarketplace" });
  const supported = Boolean(
    deployment.data?.abi.some(item => item.type === "function" && item.name === "getAllBlindAuctions"),
  );
  const auctions = useScaffoldReadContract({
    contractName: "NFTMarketplace",
    functionName: "getAllBlindAuctions",
    query: { enabled: supported, refetchInterval: 3000 },
  });
  // Hardhat mines on transactions. Its pending block timestamp reports the
  // phase that the next transaction will execute in, even while no blocks are mined.
  const isLocalNetwork = targetNetwork.id === hardhat.id;
  const block = useBlock({
    chainId: targetNetwork.id,
    blockTag: isLocalNetwork ? "pending" : "latest",
    watch: !isLocalNetwork,
    query: { enabled: supported, refetchInterval: isLocalNetwork ? 1000 : undefined },
  });
  const now = block.data?.timestamp ?? 0n;
  return (
    <main className="max-w-7xl mx-auto px-5 py-10 w-full">
      <div className="flex flex-wrap justify-between gap-4 items-center mb-8">
        <div>
          <h1 className="text-4xl font-bold">{recordsOnly ? "拍卖记录与成交结果" : "盲拍市场"}</h1>
          <p className="text-sm opacity-70">
            {recordsOnly ? "查看链上盲拍进展和成交结果。" : "密封出价 · 揭示校验 · 卖家结算"}
          </p>
        </div>
        <div className="flex gap-2">
          <Link className="btn btn-outline" href={recordsOnly ? "/blind-auctions" : "/auction-records"}>
            {recordsOnly ? "前往盲拍市场" : "查看成交记录"}
          </Link>
          {!recordsOnly && (
            <Link className="btn btn-primary" href="/myNFTs">
              上架我的 NFT
            </Link>
          )}
        </div>
      </div>
      {deployment.isLoading ? (
        <span className="loading loading-spinner" />
      ) : !supported ? (
        <div className="alert alert-info">当前网络尚未部署支持盲拍的合约。</div>
      ) : auctions.isError || block.isError ? (
        <div className="alert alert-error">
          无法读取拍卖记录。
          <button
            className="btn btn-sm"
            onClick={() => {
              void auctions.refetch();
              void block.refetch();
            }}
          >
            重试
          </button>
        </div>
      ) : auctions.isLoading || !block.data ? (
        <span className="loading loading-spinner" />
      ) : (
        <>
          {!recordsOnly && <RefundPanel />}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-8">
            {phases.map((label, phase) => (
              <div key={label} className="stat bg-base-100 border border-base-300 rounded-xl p-4">
                <div className="stat-title text-sm">{label}</div>
                <div className="stat-value text-2xl">
                  {(auctions.data ?? []).filter(auction => phaseOf(auction, now) === phase).length}
                </div>
              </div>
            ))}
          </div>
          {phases.map((label, phase) => {
            const group = (auctions.data ?? []).filter(auction => phaseOf(auction, now) === phase);
            return (
              <section key={label} className="mb-8">
                <h2 className="text-xl font-bold mb-4">
                  {label} ({group.length})
                </h2>
                {group.length ? (
                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                    {group.map(auction => (
                      <AuctionCard
                        key={`${targetNetwork.id}:${auction.auctionId}`}
                        auction={auction}
                        phase={phase}
                        now={now}
                        recordsOnly={recordsOnly}
                      />
                    ))}
                  </div>
                ) : (
                  <div className="rounded-xl bg-base-200 p-5 text-sm opacity-70">暂无该阶段拍卖</div>
                )}
              </section>
            );
          })}
        </>
      )}
    </main>
  );
}

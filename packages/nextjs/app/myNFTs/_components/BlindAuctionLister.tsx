"use client";

import { useState } from "react";
import { useAccount, useConfig } from "wagmi";
import { getAccount } from "wagmi/actions";
import { useDeployedContractInfo, useScaffoldWriteContract, useTargetNetwork } from "~~/hooks/scaffold-eth";
import { useMarketplaceBatchBusy } from "~~/hooks/useMarketplaceBatch";
import { notification } from "~~/utils/scaffold-eth";
import { parsePositiveEth } from "~~/utils/tokenization/marketplace";

export function BlindAuctionLister({ tokenId, disabled }: { tokenId: number; disabled: boolean }) {
  const [open, setOpen] = useState(false);
  const [minPrice, setMinPrice] = useState("");
  const [commitDuration, setCommitDuration] = useState("200");
  const [revealDuration, setRevealDuration] = useState("200");
  const [busy, setBusy] = useState(false);
  const { address, chainId } = useAccount();
  const config = useConfig();
  const { targetNetwork } = useTargetNetwork();
  const { data: collectible } = useDeployedContractInfo({ contractName: "YourCollectible" });
  const { data: marketplace } = useDeployedContractInfo({ contractName: "NFTMarketplace" });
  const { writeContractAsync: approve } = useScaffoldWriteContract({ contractName: "YourCollectible" });
  const { writeContractAsync: create } = useScaffoldWriteContract({ contractName: "NFTMarketplace" });
  const supported = marketplace?.abi.some(item => item.type === "function" && item.name === "createBlindAuction");

  const submit = async () => {
    if (
      !collectible ||
      !marketplace ||
      !supported ||
      !address ||
      chainId !== targetNetwork.id ||
      disabled ||
      useMarketplaceBatchBusy.getState().busy
    )
      return;
    let locked = false;
    try {
      const price = parsePositiveEth(minPrice);
      if (![commitDuration, revealDuration].every(value => /^\d+$/.test(value) && BigInt(value) > 0n)) {
        throw new Error("请输入大于零的整数秒数。");
      }
      useMarketplaceBatchBusy.setState({ busy: true });
      locked = true;
      setBusy(true);
      const approval = await approve({ functionName: "approve", args: [marketplace.address, BigInt(tokenId)] });
      if (!approval) return;
      const current = getAccount(config);
      if (current.address !== address || current.chainId !== chainId) throw new Error("钱包账户或网络已变更。");
      const hash = await create({
        functionName: "createBlindAuction",
        args: [collectible.address, BigInt(tokenId), price, BigInt(commitDuration), BigInt(revealDuration)],
      });
      if (hash) {
        setOpen(false);
        notification.success("盲拍已创建，可前往 Blind Auctions 查看。");
      }
    } catch (error) {
      notification.error(error instanceof Error ? error.message : "创建盲拍失败。");
    } finally {
      if (locked) useMarketplaceBatchBusy.setState({ busy: false });
      setBusy(false);
    }
  };

  return (
    <>
      <button
        className="btn btn-outline btn-sm w-full"
        disabled={disabled || !supported || busy}
        onClick={() => setOpen(true)}
      >
        盲拍上架
      </button>
      {open && (
        <dialog open className="modal modal-open">
          <div className="modal-box space-y-4">
            <h3 className="font-bold text-lg">盲拍上架 · NFT #{tokenId}</h3>
            <p className="text-sm opacity-70">NFT 将托管于合约，结算后转给中标者。没有有效出价时退回卖家。</p>
            <label className="flex flex-col gap-1">
              最低出价 (ETH)
              <input
                className="input input-bordered w-full"
                value={minPrice}
                onChange={e => setMinPrice(e.target.value)}
                placeholder="0.1"
                disabled={busy}
              />
            </label>
            <label className="flex flex-col gap-1">
              提交期（秒）
              <input
                className="input input-bordered w-full"
                type="number"
                min="1"
                value={commitDuration}
                onChange={e => setCommitDuration(e.target.value)}
                disabled={busy}
              />
            </label>
            <label className="flex flex-col gap-1">
              揭示期（秒）
              <input
                className="input input-bordered w-full"
                type="number"
                min="1"
                value={revealDuration}
                onChange={e => setRevealDuration(e.target.value)}
                disabled={busy}
              />
            </label>
            <p className="text-sm opacity-70">建议两个阶段均不少于 200 秒。</p>
            <div className="modal-action">
              <button className="btn" disabled={busy} onClick={() => setOpen(false)}>
                取消
              </button>
              <button
                className="btn btn-primary"
                disabled={busy || !minPrice || chainId !== targetNetwork.id}
                onClick={() => void submit()}
              >
                {busy ? "正在创建…" : "创建盲拍"}
              </button>
            </div>
          </div>
        </dialog>
      )}
    </>
  );
}

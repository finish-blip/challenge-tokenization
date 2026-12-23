"use client";

import { useState } from "react";
import Link from "next/link";
import { BatchNFTMinter } from "./_components/BatchNFTMinter";
import { ExcelBatchMinter } from "./_components/ExcelBatchMinter";
import { useAccount } from "wagmi";
import { RainbowKitCustomConnectButton } from "~~/components/scaffold-eth";

export default function BatchMintPage() {
  const { isConnected, isConnecting } = useAccount();
  const [presetBusy, setPresetBusy] = useState(false);
  const [customBusy, setCustomBusy] = useState(false);

  return (
    <main className="mx-auto w-full max-w-6xl px-5 py-10 md:py-14">
      <header className="mb-8 text-center">
        <h1 className="mb-4 text-4xl font-bold">Batch Mint</h1>
        <p className="opacity-70">批量铸造预设或自定义 NFT，每个 NFT 需要单独确认交易。</p>
        <Link href="/myNFTs" className="link link-primary">
          查看我的 NFT
        </Link>
      </header>
      {!isConnected || isConnecting ? (
        <div className="flex justify-center">
          <RainbowKitCustomConnectButton />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-8 items-start lg:grid-cols-2">
          <fieldset disabled={customBusy} className="min-w-0">
            <BatchNFTMinter onBusyChange={setPresetBusy} />
          </fieldset>
          <fieldset disabled={presetBusy} className="min-w-0">
            <ExcelBatchMinter onBusyChange={setCustomBusy} />
          </fieldset>
        </div>
      )}
    </main>
  );
}

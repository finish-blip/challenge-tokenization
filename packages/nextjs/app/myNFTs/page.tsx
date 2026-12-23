"use client";

import { AirdropMinter, MyHoldings, MyListings } from "./_components";
import type { NextPage } from "next";
import { useAccount } from "wagmi";
import { RainbowKitCustomConnectButton } from "~~/components/scaffold-eth";

const MyNFTs: NextPage = () => {
  const { isConnected, isConnecting } = useAccount();

  return (
    <>
      <div className="flex items-center flex-col pt-10">
        <div className="px-5">
          <h1 className="text-center mb-8">
            <span className="block text-4xl font-bold">My NFTs</span>
          </h1>
        </div>
      </div>

      {!isConnected || isConnecting ? (
        <div className="flex justify-center">
          <RainbowKitCustomConnectButton />
        </div>
      ) : (
        <>
          <MyHoldings />
          <MyListings />
          <AirdropMinter />
        </>
      )}
    </>
  );
};

export default MyNFTs;

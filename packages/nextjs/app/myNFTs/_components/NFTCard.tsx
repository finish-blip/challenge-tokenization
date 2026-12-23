import { useState } from "react";
import { BlindAuctionLister } from "./BlindAuctionLister";
import { Collectible } from "./MyHoldings";
import { Address, AddressInput } from "@scaffold-ui/components";
import { isAddress, parseEther } from "viem";
import { useDeployedContractInfo, useScaffoldWriteContract, useTargetNetwork } from "~~/hooks/scaffold-eth";
import { useMarketplaceBatchBusy } from "~~/hooks/useMarketplaceBatch";
import { notification } from "~~/utils/scaffold-eth";
import { getNftImageSrc } from "~~/utils/tokenization/ipfs-path";

export const NFTCard = ({
  nft,
  selectable = false,
  selected = false,
  onSelectedChange,
  selectionDisabled = false,
  selectionHint,
  disabled = false,
}: {
  nft: Collectible;
  selectable?: boolean;
  selected?: boolean;
  onSelectedChange?: (checked: boolean) => void;
  selectionDisabled?: boolean;
  selectionHint?: string;
  disabled?: boolean;
}) => {
  const [transferToAddress, setTransferToAddress] = useState("");
  const [showTransfer, setShowTransfer] = useState(false);
  const [showSell, setShowSell] = useState(false);
  const [sellPrice, setSellPrice] = useState("");
  const [isListing, setIsListing] = useState(false);
  const [isTransferring, setIsTransferring] = useState(false);
  const { targetNetwork } = useTargetNetwork();
  const { data: collectible } = useDeployedContractInfo({ contractName: "YourCollectible" });
  const { data: marketplace } = useDeployedContractInfo({ contractName: "NFTMarketplace" });

  const { writeContractAsync } = useScaffoldWriteContract({ contractName: "YourCollectible" });
  const { writeContractAsync: writeMarketplaceContract } = useScaffoldWriteContract({ contractName: "NFTMarketplace" });

  const handleSellNFT = async () => {
    if (disabled || selectable || useMarketplaceBatchBusy.getState().busy) return;
    if (!collectible || !marketplace) {
      notification.error("The NFT and marketplace contracts must be deployed on the selected network.");
      return;
    }
    let locked = false;
    try {
      if (!/^\d+(?:\.\d{1,18})?$/.test(sellPrice)) throw new Error("Enter a valid ETH price with up to 18 decimals.");
      const price = parseEther(sellPrice);
      if (price <= 0n) throw new Error("The price must be greater than zero.");
      useMarketplaceBatchBusy.setState({ busy: true });
      locked = true;
      setIsListing(true);
      const approvalHash = await writeContractAsync({
        functionName: "approve",
        args: [marketplace.address, BigInt(nft.id)],
      });
      if (!approvalHash) return;
      const listingHash = await writeMarketplaceContract({
        functionName: "listNFT",
        args: [collectible.address, BigInt(nft.id), price],
      });
      if (!listingHash) return;
      setShowSell(false);
      setSellPrice("");
      notification.success("NFT listed on the marketplace.");
    } catch (error) {
      notification.error(error instanceof Error ? error.message : "Could not list NFT.");
    } finally {
      if (locked) useMarketplaceBatchBusy.setState({ busy: false });
      setIsListing(false);
    }
  };

  const handleTransferNFT = async () => {
    if (disabled || selectable || useMarketplaceBatchBusy.getState().busy) return;
    if (!isAddress(transferToAddress)) {
      notification.error("Enter a valid recipient address.");
      return;
    }
    useMarketplaceBatchBusy.setState({ busy: true });
    try {
      setIsTransferring(true);
      const hash = await writeContractAsync({
        functionName: "transferFrom",
        args: [nft.owner, transferToAddress, BigInt(nft.id)],
      });
      if (!hash) return;
      setShowTransfer(false);
      setTransferToAddress("");
    } catch (error) {
      notification.error(error instanceof Error ? error.message : "Could not transfer NFT.");
    } finally {
      useMarketplaceBatchBusy.setState({ busy: false });
      setIsTransferring(false);
    }
  };

  return (
    <div className="card relative bg-base-100 shadow-xl hover:shadow-2xl transition-all duration-300 border border-base-300 overflow-hidden group">
      {selectable && (
        <label className="absolute top-3 left-3 z-10 flex items-center gap-2 bg-base-100/90 rounded-lg p-2 text-xs">
          <input
            type="checkbox"
            className="checkbox checkbox-primary checkbox-sm"
            aria-label={`选择上架 NFT ${nft.id}`}
            checked={selected}
            disabled={selectionDisabled || disabled}
            onChange={event => onSelectedChange?.(event.target.checked)}
          />
          {selectionHint || "选择上架"}
        </label>
      )}
      <figure className="relative overflow-hidden">
        {/* eslint-disable-next-line  */}
        <img src={nft.image ? getNftImageSrc(nft.image) : undefined} alt="NFT Image" className="block w-full h-auto" />
        <div className="absolute inset-0 bg-gradient-to-t from-black/50 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300"></div>
        <figcaption className="absolute bottom-4 left-4 bg-black/70 backdrop-blur-sm text-white px-3 py-2 rounded-lg">
          <span className="font-bold">#{nft.id}</span>
        </figcaption>
        {nft.attributes && nft.attributes.length > 0 && (
          <div className="absolute top-4 right-4">
            <div className="badge badge-primary badge-sm">{nft.attributes[0]?.value}</div>
          </div>
        )}
      </figure>

      <div className="card-body p-6">
        {/* NFT Title and Description */}
        <div className="mb-4">
          <h3 className="card-title text-xl font-bold mb-2 line-clamp-1">{nft.name}</h3>
          <p className="text-sm opacity-70 line-clamp-2">{nft.description}</p>
        </div>

        {/* Attributes */}
        {nft.attributes && nft.attributes.length > 0 && (
          <div className="mb-4">
            <div className="flex flex-wrap gap-2">
              {nft.attributes.slice(0, 3).map((attr, index) => (
                <div key={index} className="badge badge-outline badge-sm">
                  <span className="text-xs">
                    {attr.trait_type}: {attr.value}
                  </span>
                </div>
              ))}
              {nft.attributes.length > 3 && (
                <div className="badge badge-ghost badge-sm">+{nft.attributes.length - 3} more</div>
              )}
            </div>
          </div>
        )}

        {/* Owner Info */}
        <div className="mb-4 p-3 bg-base-200 rounded-lg">
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold opacity-70">Owner</span>
            <Address address={nft.owner} size="sm" chain={targetNetwork} />
          </div>
        </div>

        {/* Action Buttons Section */}
        <fieldset className="card-actions flex-col" disabled={disabled || selectable}>
          {!showTransfer && !showSell ? (
            <div className="flex gap-2 w-full">
              <button className="btn btn-outline btn-sm flex-1" onClick={() => setShowTransfer(true)}>
                <svg className="w-4 h-4 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M8 7h12m0 0l-4-4m4 4l-4 4m0 6H4m0 0l4 4m-4-4l4-4"
                  />
                </svg>
                Transfer
              </button>
              <button
                className="btn btn-primary btn-sm flex-1"
                onClick={() => setShowSell(true)}
                disabled={!marketplace || !collectible}
                title={marketplace ? "List this NFT for sale" : "Marketplace is not deployed on this network"}
              >
                <svg className="w-4 h-4 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1"
                  />
                </svg>
                Sell
              </button>
            </div>
          ) : showTransfer ? (
            <div className="w-full space-y-3">
              <div className="form-control">
                <label className="label">
                  <span className="label-text text-sm font-semibold">Transfer to:</span>
                </label>
                <AddressInput
                  value={transferToAddress}
                  placeholder="Enter recipient address"
                  onChange={newValue => setTransferToAddress(newValue)}
                />
              </div>
              <div className="flex gap-2">
                <button
                  className="btn btn-ghost btn-sm flex-1"
                  onClick={() => {
                    setShowTransfer(false);
                    setTransferToAddress("");
                  }}
                >
                  Cancel
                </button>
                <button
                  className="btn btn-primary btn-sm flex-1"
                  disabled={!isAddress(transferToAddress) || isTransferring}
                  onClick={handleTransferNFT}
                >
                  <svg className="w-4 h-4 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8"
                    />
                  </svg>
                  Send
                </button>
              </div>
            </div>
          ) : showSell ? (
            <div className="w-full space-y-3">
              <div className="form-control">
                <label className="label">
                  <span className="label-text text-sm font-semibold">Sale Price (ETH):</span>
                </label>
                <input
                  type="number"
                  step="0.001"
                  min="0"
                  placeholder="Enter price in ETH"
                  className="input input-bordered input-sm w-full"
                  value={sellPrice}
                  onChange={e => setSellPrice(e.target.value)}
                />
              </div>
              <div className="flex gap-2">
                <button
                  className="btn btn-ghost btn-sm flex-1"
                  onClick={() => {
                    setShowSell(false);
                    setSellPrice("");
                  }}
                >
                  Cancel
                </button>
                <button
                  className="btn btn-primary btn-sm flex-1"
                  disabled={!sellPrice || parseFloat(sellPrice) <= 0 || isListing || !marketplace || !collectible}
                  onClick={handleSellNFT}
                >
                  {isListing ? (
                    <>
                      <span className="loading loading-spinner loading-xs mr-1"></span>
                      Listing...
                    </>
                  ) : (
                    <>
                      <svg className="w-4 h-4 mr-1" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth={2}
                          d="M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1"
                        />
                      </svg>
                      List for Sale
                    </>
                  )}
                </button>
              </div>
            </div>
          ) : null}
        </fieldset>
        {!selectable && !showTransfer && !showSell && (
          <BlindAuctionLister tokenId={nft.id} disabled={disabled || isListing || isTransferring} />
        )}
      </div>
    </div>
  );
};

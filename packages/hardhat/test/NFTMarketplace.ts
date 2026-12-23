import { expect } from "chai";
import { network } from "hardhat";
import type { NFTMarketplace, YourCollectible } from "../types/ethers-contracts/index.js";

type Connection = Awaited<ReturnType<typeof network.create>>;
type Signer = Awaited<ReturnType<Connection["ethers"]["getSigners"]>>[number];

describe("NFTMarketplace listing management and escrow", function () {
  let connection: Connection;
  let ethers: Connection["ethers"];
  let market: NFTMarketplace;
  let nft: YourCollectible;
  let admin: Signer;
  let seller: Signer;
  let buyer: Signer;
  let other: Signer;
  let nftAddress: string;
  const price = 10n ** 18n;
  const fee = (price * 250n) / 10000n;

  before(async () => {
    connection = await network.create();
    ethers = connection.ethers;
    [admin, seller, buyer, other] = await ethers.getSigners();
  });

  beforeEach(async () => {
    market = await ethers.deployContract("NFTMarketplace");
    nft = await ethers.deployContract("YourCollectible");
    nftAddress = await nft.getAddress();
    await nft.mintItem(seller.address, "test-metadata");
    await nft.connect(seller).approve(await market.getAddress(), 1n);
  });

  const list = () => market.connect(seller).listNFT(nftAddress, 1n, price);
  const offer = (amount = price) => market.connect(buyer).makeOffer(nftAddress, 1n, { value: amount });

  it("only the seller can reprice, pause, resume or cancel, including against the admin", async () => {
    await list();
    for (const actor of [admin, buyer]) {
      await expect(market.connect(actor).updateListingPrice(1n, price * 2n)).to.be.revertedWith(
        "Only seller can update price",
      );
      await expect(market.connect(actor).pauseListing(1n)).to.be.revertedWith("Only seller can pause");
      await expect(market.connect(actor).cancelListing(1n)).to.be.revertedWith("Only seller can cancel");
      await expect(market.connect(actor).resumeListing(1n)).to.be.revertedWith("Only seller can resume");
    }
    await expect(market.connect(seller).updateListingPrice(1n, price * 2n))
      .to.emit(market, "ListingUpdated")
      .withArgs(1n, seller.address, price * 2n);
    await expect(market.connect(buyer).buyNFT(1n, { value: price })).to.be.revertedWith("Insufficient payment");
    await expect(market.connect(seller).updatePrice(1n, 0n)).to.be.revertedWith("Price must be greater than 0");
  });

  it("pauses without losing the listing and resumes the same listing", async () => {
    await list();
    await expect(market.connect(seller).pauseListing(1n)).to.emit(market, "ListingPaused");
    expect(await market.getAllActiveListings()).to.have.length(0);
    expect(await market.getActiveListing(nftAddress, 1n)).to.equal(0n);
    expect((await market.getListingsBySeller(seller.address))[0].status).to.equal(1n);
    expect(await market.tokenToListing(nftAddress, 1n)).to.equal(1n);
    await expect(list()).to.be.revertedWith("NFT already listed");
    await expect(market.connect(buyer).buyNFT(1n, { value: price })).to.be.revertedWith("Listing not active");
    await expect(market.connect(seller).updatePrice(1n, price * 2n)).to.be.revertedWith("Listing not active");
    await expect(market.connect(seller).resumeListing(1n)).to.emit(market, "ListingResumed");
    expect((await market.getAllActiveListings())[0].listingId).to.equal(1n);
  });

  it("keeps cancelled history and permits a new listing", async () => {
    await list();
    await market.connect(seller).pauseListing(1n);
    await expect(market.connect(seller).cancelListing(1n)).to.emit(market, "ListingCancelled");
    expect((await market.listings(1n)).status).to.equal(3n);
    expect(await market.tokenToListing(nftAddress, 1n)).to.equal(0n);
    await expect(market.connect(seller).resumeListing(1n)).to.be.revertedWith("Listing not paused");
    await expect(market.connect(seller).cancelListing(1n)).to.be.revertedWith("Listing closed");
    await list();
    expect(await market.getListingsBySeller(seller.address)).to.have.length(2);
  });

  it("settles fixed-price sales, refunds overpayment and retains sold history", async () => {
    await list();
    const extra = price / 2n;
    await expect(market.connect(buyer).buyNFT(1n, { value: price + extra })).to.changeEtherBalances(
      ethers,
      [seller, market],
      [price - fee, fee],
    );
    expect(await nft.ownerOf(1n)).to.equal(buyer.address);
    expect((await market.listings(1n)).status).to.equal(2n);
    expect(await market.getActiveListing(nftAddress, 1n)).to.equal(0n);
    expect(await market.accruedFees()).to.equal(fee);
    await expect(market.connect(buyer).buyNFT(1n, { value: price })).to.be.revertedWith("Listing not active");
  });

  it("requires NFT ownership and approval before listing or resuming", async () => {
    await expect(market.connect(buyer).listNFT(nftAddress, 1n, price)).to.be.revertedWith("Seller no longer owns NFT");
    await list();
    await market.connect(seller).pauseListing(1n);
    await nft.connect(seller).approve(ethers.ZeroAddress, 1n);
    await expect(market.connect(seller).resumeListing(1n)).to.be.revertedWith(
      "Marketplace not approved to transfer NFT",
    );
  });

  it("lets a new NFT owner replace a stale listing, preserving history", async () => {
    await list();
    await nft.connect(seller).transferFrom(seller.address, other.address, 1n);
    await nft.connect(other).approve(await market.getAddress(), 1n);
    await market.connect(other).listNFT(nftAddress, 1n, price * 2n);
    expect((await market.listings(1n)).status).to.equal(3n);
    expect(await market.tokenToListing(nftAddress, 1n)).to.equal(2n);
    await expect(market.connect(seller).cancelListing(1n)).to.be.revertedWith("Listing closed");
  });

  it("escrows a positive offer for exactly seven days, independent of listing price", async () => {
    await list();
    await expect(offer(price / 2n)).to.emit(market, "OfferMade");
    const record = await market.offers(1n);
    const block = await ethers.provider.getBlock("latest");
    expect(record.deadline).to.equal(BigInt(block!.timestamp) + 7n * 24n * 60n * 60n);
    expect(record.seller).to.equal(seller.address);
    expect(record.offerer).to.equal(buyer.address);
    expect(record.status).to.equal(0n);
    expect(await ethers.provider.getBalance(await market.getAddress())).to.equal(price / 2n);
    expect(await market.totalEscrowed()).to.equal(price / 2n);
    expect((await market.listings(1n)).price).to.equal(price);
  });

  it("rejects empty offers, self offers and nonexistent NFTs", async () => {
    await expect(offer(0n)).to.be.revertedWith("Offer must be greater than 0");
    await expect(market.connect(seller).makeOffer(nftAddress, 1n, { value: price })).to.be.revertedWith(
      "Cannot offer on your own NFT",
    );
    await expect(market.connect(buyer).makeOffer(nftAddress, 99n, { value: price })).to.revert(ethers);
    await expect(market.acceptOffer(99n)).to.be.revertedWith("Offer not found");
  });

  it("only the original seller who still owns the NFT can accept", async () => {
    await offer();
    await expect(market.connect(other).acceptOffer(1n)).to.be.revertedWith("Only seller can accept");
    await nft.connect(seller).transferFrom(seller.address, other.address, 1n);
    await expect(market.connect(seller).acceptOffer(1n)).to.be.revertedWith("Seller no longer owns NFT");
    await expect(market.connect(other).acceptOffer(1n)).to.be.revertedWith("Only seller can accept");
    await market.connect(buyer).cancelOffer(1n);
    expect(await market.totalEscrowed()).to.equal(0n);
  });

  it("atomically settles offers and closes a paused listing", async () => {
    await list();
    await market.connect(seller).pauseListing(1n);
    await offer();
    await expect(market.connect(seller).acceptOffer(1n)).to.changeEtherBalances(
      ethers,
      [seller, market],
      [price - fee, -(price - fee)],
    );
    expect(await nft.ownerOf(1n)).to.equal(buyer.address);
    expect((await market.offers(1n)).status).to.equal(1n);
    expect((await market.listings(1n)).status).to.equal(2n);
    expect(await market.totalEscrowed()).to.equal(0n);
    expect(await market.tokenToListing(nftAddress, 1n)).to.equal(0n);
    await expect(market.connect(seller).acceptOffer(1n)).to.be.revertedWith("Offer not pending");
    await expect(market.connect(buyer).cancelOffer(1n)).to.be.revertedWith("Offer not pending");
  });

  it("settles offers on unlisted NFTs", async () => {
    await offer();
    await expect(market.connect(seller).acceptOffer(1n))
      .to.emit(market, "OfferAccepted")
      .withArgs(1n, seller.address, buyer.address, price);
    expect(await nft.ownerOf(1n)).to.equal(buyer.address);
  });

  it("leaves escrow intact when NFT approval is revoked", async () => {
    await offer();
    await nft.connect(seller).approve(ethers.ZeroAddress, 1n);
    await expect(market.connect(seller).acceptOffer(1n)).to.be.revertedWith("Marketplace not approved to transfer NFT");
    expect(await nft.ownerOf(1n)).to.equal(seller.address);
    expect((await market.offers(1n)).status).to.equal(0n);
    expect(await market.totalEscrowed()).to.equal(price);
  });

  it("only the buyer can cancel, receives a full refund and cannot refund twice", async () => {
    await offer();
    await expect(market.connect(seller).cancelOffer(1n)).to.be.revertedWith("Only offerer can cancel");
    await expect(market.connect(buyer).cancelOffer(1n)).to.changeEtherBalances(
      ethers,
      [buyer, market],
      [price, -price],
    );
    expect((await market.offers(1n)).status).to.equal(3n);
    expect(await market.totalEscrowed()).to.equal(0n);
    await expect(market.connect(seller).acceptOffer(1n)).to.be.revertedWith("Offer not pending");
    await expect(market.connect(buyer).cancelOffer(1n)).to.be.revertedWith("Offer not pending");
  });

  it("blocks expired acceptance and allows anyone to return escrow to the buyer", async () => {
    await offer();
    await expect(market.expireOffer(1n)).to.be.revertedWith("Offer not expired");
    const record = await market.offers(1n);
    await connection.provider.request({ method: "evm_setNextBlockTimestamp", params: [Number(record.deadline) + 1] });
    await expect(market.connect(seller).acceptOffer(1n)).to.be.revertedWith("Offer expired");
    await expect(market.connect(other).expireOffer(1n)).to.changeEtherBalances(
      ethers,
      [buyer, market],
      [price, -price],
    );
    expect((await market.offers(1n)).status).to.equal(2n);
    await expect(market.expireOffer(1n)).to.be.revertedWith("Offer not pending");
  });

  it("also refunds expired offers through the buyer cancellation entry point", async () => {
    await offer();
    const record = await market.offers(1n);
    await connection.provider.request({ method: "evm_setNextBlockTimestamp", params: [Number(record.deadline) + 1] });
    await expect(market.connect(buyer).cancelOffer(1n)).to.emit(market, "OfferExpired");
    expect(await market.totalEscrowed()).to.equal(0n);
  });

  it("withdraws only earned fees while other offers remain fully backed", async () => {
    await list();
    await offer();
    await market.connect(other).makeOffer(nftAddress, 1n, { value: price * 2n });
    await expect(market.withdrawFees()).to.be.revertedWith("No fees to withdraw");
    await market.connect(seller).acceptOffer(1n);
    await expect(market.connect(buyer).withdrawFees()).to.be.revertedWithCustomError(
      market,
      "OwnableUnauthorizedAccount",
    );
    await expect(market.withdrawFees()).to.changeEtherBalances(ethers, [admin, market], [fee, -fee]);
    expect(await market.totalEscrowed()).to.equal(price * 2n);
    expect(await ethers.provider.getBalance(await market.getAddress())).to.equal(price * 2n);
    await expect(market.connect(other).cancelOffer(2n)).to.changeEtherBalances(
      ethers,
      [other, market],
      [price * 2n, -price * 2n],
    );
    expect(await ethers.provider.getBalance(await market.getAddress())).to.equal(0n);
    expect(await market.getAllOffers()).to.have.length(2);
  });

  it("keeps outstanding offers refundable after a fixed-price purchase", async () => {
    await list();
    await offer();
    await market.connect(other).buyNFT(1n, { value: price });
    await expect(market.connect(seller).acceptOffer(1n)).to.be.revertedWith("Seller no longer owns NFT");
    await market.connect(buyer).cancelOffer(1n);
    expect(await market.totalEscrowed()).to.equal(0n);
    expect(await ethers.provider.getBalance(await market.getAddress())).to.equal(fee);
  });

  it("keeps equal token IDs from different NFT collections separate", async () => {
    const second = await ethers.deployContract("YourCollectible");
    await second.mintItem(seller.address, "other-collection");
    await second.connect(seller).approve(await market.getAddress(), 1n);
    await list();
    await market.connect(seller).listNFT(await second.getAddress(), 1n, price * 2n);
    await offer();
    await market.connect(seller).acceptOffer(1n);
    expect(await nft.ownerOf(1n)).to.equal(buyer.address);
    expect(await second.ownerOf(1n)).to.equal(seller.address);
    expect((await market.getAllActiveListings())[0].listingId).to.equal(2n);
  });

  it("does not mark a previous owner's stale listing as sold by the new owner", async () => {
    await list();
    await nft.connect(seller).transferFrom(seller.address, other.address, 1n);
    await nft.connect(other).approve(await market.getAddress(), 1n);
    await offer();
    await market.connect(other).acceptOffer(1n);
    expect(await nft.ownerOf(1n)).to.equal(buyer.address);
    expect((await market.listings(1n)).status).to.equal(3n);
    expect(await market.tokenToListing(nftAddress, 1n)).to.equal(0n);
  });
});

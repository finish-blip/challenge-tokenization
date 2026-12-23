import { expect } from "chai";
import { network } from "hardhat";

describe("Blind auctions and NFT airdrops", function () {
  it("mints a copy with a distinct ID for every recipient", async () => {
    const { ethers } = await network.create();
    const [sender, first, second] = await ethers.getSigners();
    const nft = await ethers.deployContract("YourCollectible");
    await nft.mintItem(sender.address, "original");
    await nft.airdropMint([first.address, second.address, first.address], "shared");
    expect(await nft.tokenIdCounter()).to.equal(4n);
    expect(await nft.balanceOf(first.address)).to.equal(2n);
    expect(await nft.ownerOf(3n)).to.equal(second.address);
    expect(await nft.tokenURI(4n)).to.equal(await nft.tokenURI(2n));
    await expect(nft.airdropMint([first.address, ethers.ZeroAddress], "shared")).to.revert(ethers);
    expect(await nft.tokenIdCounter()).to.equal(4n);
  });

  it("escrows the NFT, validates reveals, settles and refunds losing bidders", async () => {
    const { ethers, networkHelpers } = await network.create();
    const [admin, seller, first, second, third] = await ethers.getSigners();
    const nft = await ethers.deployContract("YourCollectible");
    const market = await ethers.deployContract("NFTMarketplace");
    const nftAddress = await nft.getAddress();
    const marketAddress = await market.getAddress();
    const min = ethers.parseEther("1");
    const low = ethers.parseEther("2");
    const high = ethers.parseEther("3");
    const secret = "classroom-secret";
    const commitment = (amount: bigint, bidder: string) =>
      ethers.keccak256(
        ethers.AbiCoder.defaultAbiCoder().encode(["uint256", "string", "address"], [amount, secret, bidder]),
      );
    await nft.mintItem(seller.address, "auction");
    await nft.connect(seller).approve(marketAddress, 1n);
    await market.connect(seller).createBlindAuction(nftAddress, 1n, min, 200n, 200n);
    expect(await nft.ownerOf(1n)).to.equal(marketAddress);
    await expect(market.connect(admin).emergencyRecoverNFT(nftAddress, 1n, admin.address)).to.be.revertedWith(
      "NFT in blind auction",
    );
    await expect(market.connect(first).makeOffer(nftAddress, 1n, { value: min })).to.be.revertedWith(
      "NFT in blind auction",
    );
    await market.connect(first).commitBlindBid(1n, commitment(low, first.address));
    await market.connect(second).commitBlindBid(1n, commitment(high, second.address));
    await market.connect(third).commitBlindBid(1n, commitment(min, third.address));
    await expect(market.connect(first).commitBlindBid(1n, commitment(high, first.address))).to.be.revertedWith(
      "Already committed",
    );
    expect(await ethers.provider.getBalance(marketAddress)).to.equal(0n);
    expect((await market.getAllBlindAuctions())[0].commitmentCount).to.equal(3n);
    expect((await market.getBlindAuctionBids(1n))[0].amount).to.equal(0n);
    await networkHelpers.time.increase(200);
    expect(await market.getBlindAuctionPhase(1n)).to.equal(1n);
    await expect(market.connect(second).revealBlindBid(1n, high, "wrong", { value: high })).to.be.revertedWith(
      "Commitment mismatch",
    );
    await market.connect(first).revealBlindBid(1n, low, secret, { value: low });
    await market.connect(second).revealBlindBid(1n, high, secret, { value: high });
    expect(await market.auctionWithdrawals(first.address)).to.equal(low);
    expect((await market.getAllBlindAuctions())[0].revealedCount).to.equal(2n);
    await expect(market.connect(first).settleBlindAuction(1n)).to.be.revertedWith("Not settlement phase");
    await networkHelpers.time.increase(200);
    expect(await market.getBlindAuctionPhase(1n)).to.equal(2n);
    await expect(market.connect(first).settleBlindAuction(1n)).to.be.revertedWith("Only seller can settle");
    await market.connect(seller).settleBlindAuction(1n);
    expect(await nft.ownerOf(1n)).to.equal(second.address);
    expect(await market.getBlindAuctionPhase(1n)).to.equal(3n);
    expect((await market.getAllBlindAuctions())[0].highestBid).to.equal(high);
    expect(await market.totalEscrowed()).to.equal(low);
    await market.connect(first).withdrawAuctionFunds();
    expect(await market.totalEscrowed()).to.equal(0n);
    expect(await ethers.provider.getBalance(marketAddress)).to.equal(await market.accruedFees());
  });

  it("returns the NFT when there is no valid reveal", async () => {
    const { ethers, networkHelpers } = await network.create();
    const [, seller] = await ethers.getSigners();
    const nft = await ethers.deployContract("YourCollectible");
    const market = await ethers.deployContract("NFTMarketplace");
    await nft.mintItem(seller.address, "auction");
    await nft.connect(seller).approve(await market.getAddress(), 1n);
    await market.connect(seller).createBlindAuction(await nft.getAddress(), 1n, 1n, 10n, 10n);
    await networkHelpers.time.increase(21);
    await market.connect(seller).settleBlindAuction(1n);
    expect(await nft.ownerOf(1n)).to.equal(seller.address);
    expect(await market.tokenToBlindAuction(await nft.getAddress(), 1n)).to.equal(0n);
    expect((await market.getAllBlindAuctions())[0].highestBidder).to.equal(ethers.ZeroAddress);
  });
});

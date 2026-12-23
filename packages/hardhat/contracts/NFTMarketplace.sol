// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import { IERC721 } from "@openzeppelin/contracts/token/ERC721/IERC721.sol";
import { ReentrancyGuard } from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import { Ownable } from "@openzeppelin/contracts/access/Ownable.sol";

contract NFTMarketplace is ReentrancyGuard, Ownable {
    enum ListingStatus {
        Active,
        Paused,
        Sold,
        Cancelled
    }
    enum OfferStatus {
        Pending,
        Accepted,
        Expired,
        Cancelled
    }

    struct Listing {
        uint256 tokenId;
        address nftContract;
        address seller;
        uint256 price;
        bool active;
        ListingStatus status;
        uint256 createdAt;
    }

    struct ListingWithId {
        uint256 listingId;
        uint256 tokenId;
        address nftContract;
        address seller;
        uint256 price;
        bool active;
        ListingStatus status;
        uint256 createdAt;
    }

    struct Offer {
        uint256 offerId;
        address nftContract;
        uint256 tokenId;
        address seller;
        address offerer;
        uint256 amount;
        uint256 deadline;
        OfferStatus status;
    }

    enum AuctionPhase {
        Commit,
        Reveal,
        AwaitingSettlement,
        Settled
    }

    struct BlindAuction {
        uint256 auctionId;
        address nftContract;
        uint256 tokenId;
        address seller;
        uint256 minPrice;
        uint256 commitEnd;
        uint256 revealEnd;
        uint256 commitmentCount;
        uint256 revealedCount;
        address highestBidder;
        uint256 highestBid;
        bool settled;
    }

    struct BlindBid {
        address bidder;
        bytes32 commitment;
        uint256 amount;
        bool revealed;
    }

    mapping(uint256 => BlindAuction) public blindAuctions;
    mapping(uint256 => mapping(address => BlindBid)) public blindBids;
    mapping(uint256 => address[]) private auctionBidders;
    mapping(address => mapping(uint256 => uint256)) public tokenToBlindAuction;
    mapping(address => uint256) public auctionWithdrawals;
    uint256 public nextBlindAuctionId = 1;

    event BlindAuctionCreated(
        uint256 indexed auctionId,
        address indexed nftContract,
        uint256 indexed tokenId,
        address seller
    );
    event BlindBidCommitted(uint256 indexed auctionId, address indexed bidder);
    event BlindBidRevealed(uint256 indexed auctionId, address indexed bidder, uint256 amount);
    event BlindAuctionSettled(uint256 indexed auctionId, address indexed winner, uint256 amount);
    event AuctionWithdrawal(address indexed recipient, uint256 amount);

    mapping(uint256 => Listing) public listings;
    // Includes paused listings so the same NFT cannot be listed twice.
    mapping(address => mapping(uint256 => uint256)) public tokenToListing;
    mapping(uint256 => Offer) public offers;
    uint256 public nextListingId = 1;
    uint256 public nextOfferId = 1;
    uint256 public constant OFFER_DURATION = 7 days;
    uint256 public marketplaceFee = 250;
    uint256 public accruedFees;
    uint256 public totalEscrowed;

    event NFTListed(
        uint256 indexed listingId,
        address indexed nftContract,
        uint256 indexed tokenId,
        address seller,
        uint256 price
    );
    event NFTSold(
        uint256 indexed listingId,
        address indexed nftContract,
        uint256 indexed tokenId,
        address seller,
        address buyer,
        uint256 price
    );
    event ListingCancelled(
        uint256 indexed listingId,
        address indexed nftContract,
        uint256 indexed tokenId,
        address seller
    );
    event ListingUpdated(uint256 indexed listingId, address indexed seller, uint256 price);
    event ListingPaused(uint256 indexed listingId, address indexed seller);
    event ListingResumed(uint256 indexed listingId, address indexed seller);
    event OfferMade(
        uint256 indexed offerId,
        address indexed nftContract,
        uint256 indexed tokenId,
        address seller,
        address offerer,
        uint256 amount,
        uint256 deadline
    );
    event OfferAccepted(uint256 indexed offerId, address indexed seller, address indexed offerer, uint256 amount);
    event OfferCancelled(uint256 indexed offerId, address indexed offerer);
    event OfferExpired(uint256 indexed offerId, address indexed offerer);

    constructor() Ownable(msg.sender) {}

    function listNFT(address nftContract, uint256 tokenId, uint256 price) external nonReentrant {
        require(price > 0, "Price must be greater than 0");
        _requireTransferable(nftContract, tokenId, msg.sender);
        uint256 previousId = tokenToListing[nftContract][tokenId];
        if (previousId != 0) {
            Listing storage previous = listings[previousId];
            require(previous.seller != msg.sender, "NFT already listed");
            // A direct transfer must not prevent the new owner from listing.
            _closeListing(previousId, ListingStatus.Cancelled);
            emit ListingCancelled(previousId, nftContract, tokenId, previous.seller);
        }
        uint256 listingId = nextListingId++;
        listings[listingId] = Listing(
            tokenId,
            nftContract,
            msg.sender,
            price,
            true,
            ListingStatus.Active,
            block.timestamp
        );
        tokenToListing[nftContract][tokenId] = listingId;
        emit NFTListed(listingId, nftContract, tokenId, msg.sender, price);
    }

    function buyNFT(uint256 listingId) external payable nonReentrant {
        Listing storage listing = listings[listingId];
        require(listing.active, "Listing not active");
        require(msg.value >= listing.price, "Insufficient payment");
        require(msg.sender != listing.seller, "Cannot buy your own NFT");
        _requireTransferable(listing.nftContract, listing.tokenId, listing.seller);
        _closeListing(listingId, ListingStatus.Sold);
        _settle(listing.nftContract, listing.tokenId, listing.seller, msg.sender, listing.price);
        if (msg.value > listing.price) _pay(msg.sender, msg.value - listing.price);
        emit NFTSold(listingId, listing.nftContract, listing.tokenId, listing.seller, msg.sender, listing.price);
    }

    function cancelListing(uint256 listingId) external nonReentrant {
        Listing storage listing = listings[listingId];
        require(listing.seller == msg.sender, "Only seller can cancel");
        require(listing.status == ListingStatus.Active || listing.status == ListingStatus.Paused, "Listing closed");
        _closeListing(listingId, ListingStatus.Cancelled);
        emit ListingCancelled(listingId, listing.nftContract, listing.tokenId, listing.seller);
    }

    // Preserve the existing API used by earlier versions of the app.
    function updatePrice(uint256 listingId, uint256 newPrice) external nonReentrant {
        _updatePrice(listingId, newPrice);
    }

    function updateListingPrice(uint256 listingId, uint256 newPrice) external nonReentrant {
        _updatePrice(listingId, newPrice);
    }

    function _updatePrice(uint256 listingId, uint256 newPrice) private {
        Listing storage listing = listings[listingId];
        require(listing.seller == msg.sender, "Only seller can update price");
        require(listing.active, "Listing not active");
        require(newPrice > 0, "Price must be greater than 0");
        require(IERC721(listing.nftContract).ownerOf(listing.tokenId) == msg.sender, "Seller no longer owns NFT");
        listing.price = newPrice;
        emit ListingUpdated(listingId, msg.sender, newPrice);
    }

    function pauseListing(uint256 listingId) external nonReentrant {
        Listing storage listing = listings[listingId];
        require(listing.seller == msg.sender, "Only seller can pause");
        require(listing.active, "Listing not active");
        listing.active = false;
        listing.status = ListingStatus.Paused;
        emit ListingPaused(listingId, msg.sender);
    }

    function resumeListing(uint256 listingId) external nonReentrant {
        Listing storage listing = listings[listingId];
        require(listing.seller == msg.sender, "Only seller can resume");
        require(listing.status == ListingStatus.Paused, "Listing not paused");
        _requireTransferable(listing.nftContract, listing.tokenId, msg.sender);
        require(tokenToListing[listing.nftContract][listing.tokenId] == listingId, "Listing replaced");
        listing.active = true;
        listing.status = ListingStatus.Active;
        emit ListingResumed(listingId, msg.sender);
    }

    function getActiveListing(address nftContract, uint256 tokenId) external view returns (uint256) {
        uint256 id = tokenToListing[nftContract][tokenId];
        return listings[id].active ? id : 0;
    }

    function getAllActiveListings() external view returns (ListingWithId[] memory) {
        return _getListings(address(0), true);
    }

    function getListingsBySeller(address seller) external view returns (ListingWithId[] memory) {
        require(seller != address(0), "Invalid seller");
        return _getListings(seller, false);
    }

    function _getListings(address seller, bool activeOnly) private view returns (ListingWithId[] memory result) {
        uint256 count;
        for (uint256 i = 1; i < nextListingId; i++) {
            if (activeOnly ? listings[i].active : listings[i].seller == seller) count++;
        }
        result = new ListingWithId[](count);
        uint256 index;
        for (uint256 i = 1; i < nextListingId; i++) {
            Listing memory listing = listings[i];
            if (activeOnly ? listing.active : listing.seller == seller) {
                result[index++] = ListingWithId(
                    i,
                    listing.tokenId,
                    listing.nftContract,
                    listing.seller,
                    listing.price,
                    listing.active,
                    listing.status,
                    listing.createdAt
                );
            }
        }
    }

    // Offers are independent of listings, and also work for unlisted NFTs.
    function makeOffer(address nftContract, uint256 tokenId) external payable nonReentrant {
        require(msg.value > 0, "Offer must be greater than 0");
        require(tokenToBlindAuction[nftContract][tokenId] == 0, "NFT in blind auction");
        address seller = IERC721(nftContract).ownerOf(tokenId);
        require(seller != msg.sender, "Cannot offer on your own NFT");
        uint256 offerId = nextOfferId++;
        uint256 deadline = block.timestamp + OFFER_DURATION;
        offers[offerId] = Offer(
            offerId,
            nftContract,
            tokenId,
            seller,
            msg.sender,
            msg.value,
            deadline,
            OfferStatus.Pending
        );
        totalEscrowed += msg.value;
        emit OfferMade(offerId, nftContract, tokenId, seller, msg.sender, msg.value, deadline);
    }

    function acceptOffer(uint256 offerId) external nonReentrant {
        Offer storage offer = offers[offerId];
        _requirePending(offer);
        require(block.timestamp <= offer.deadline, "Offer expired");
        require(msg.sender == offer.seller, "Only seller can accept");
        _requireTransferable(offer.nftContract, offer.tokenId, msg.sender);
        offer.status = OfferStatus.Accepted;
        totalEscrowed -= offer.amount;
        uint256 listingId = tokenToListing[offer.nftContract][offer.tokenId];
        if (listingId != 0) {
            if (listings[listingId].seller == msg.sender) {
                _closeListing(listingId, ListingStatus.Sold);
                emit NFTSold(listingId, offer.nftContract, offer.tokenId, msg.sender, offer.offerer, offer.amount);
            } else {
                // A prior owner's stale listing did not participate in this sale.
                address previousSeller = listings[listingId].seller;
                _closeListing(listingId, ListingStatus.Cancelled);
                emit ListingCancelled(listingId, offer.nftContract, offer.tokenId, previousSeller);
            }
        }
        _settle(offer.nftContract, offer.tokenId, msg.sender, offer.offerer, offer.amount);
        emit OfferAccepted(offerId, msg.sender, offer.offerer, offer.amount);
    }

    function cancelOffer(uint256 offerId) external nonReentrant {
        Offer storage offer = offers[offerId];
        _requirePending(offer);
        require(msg.sender == offer.offerer, "Only offerer can cancel");
        _refundOffer(offer, block.timestamp > offer.deadline ? OfferStatus.Expired : OfferStatus.Cancelled);
    }

    // Expiry needs a transaction to return ETH; anyone can trigger it for the buyer.
    function expireOffer(uint256 offerId) external nonReentrant {
        Offer storage offer = offers[offerId];
        _requirePending(offer);
        require(block.timestamp > offer.deadline, "Offer not expired");
        _refundOffer(offer, OfferStatus.Expired);
    }

    function getAllOffers() external view returns (Offer[] memory result) {
        result = new Offer[](nextOfferId - 1);
        for (uint256 i = 1; i < nextOfferId; i++) result[i - 1] = offers[i];
    }

    function createBlindAuction(
        address nftContract,
        uint256 tokenId,
        uint256 minPrice,
        uint256 commitDuration,
        uint256 revealDuration
    ) external nonReentrant {
        require(minPrice > 0 && commitDuration > 0 && revealDuration > 0, "Invalid auction parameters");
        _requireTransferable(nftContract, tokenId, msg.sender);
        require(tokenToBlindAuction[nftContract][tokenId] == 0, "NFT in blind auction");
        uint256 listingId = tokenToListing[nftContract][tokenId];
        if (listingId != 0) {
            require(listings[listingId].seller != msg.sender, "Cancel listing first");
            address previousSeller = listings[listingId].seller;
            _closeListing(listingId, ListingStatus.Cancelled);
            emit ListingCancelled(listingId, nftContract, tokenId, previousSeller);
        }
        uint256 auctionId = nextBlindAuctionId++;
        uint256 commitEnd = block.timestamp + commitDuration;
        blindAuctions[auctionId] = BlindAuction(
            auctionId,
            nftContract,
            tokenId,
            msg.sender,
            minPrice,
            commitEnd,
            commitEnd + revealDuration,
            0,
            0,
            address(0),
            0,
            false
        );
        tokenToBlindAuction[nftContract][tokenId] = auctionId;
        // Hold the NFT throughout both phases so the winning bid can be fulfilled.
        IERC721(nftContract).transferFrom(msg.sender, address(this), tokenId);
        emit BlindAuctionCreated(auctionId, nftContract, tokenId, msg.sender);
    }

    function getBlindAuctionPhase(uint256 auctionId) public view returns (AuctionPhase) {
        BlindAuction storage auction = blindAuctions[auctionId];
        require(auction.auctionId != 0, "Auction not found");
        if (auction.settled) return AuctionPhase.Settled;
        if (block.timestamp < auction.commitEnd) return AuctionPhase.Commit;
        if (block.timestamp < auction.revealEnd) return AuctionPhase.Reveal;
        return AuctionPhase.AwaitingSettlement;
    }

    function commitBlindBid(uint256 auctionId, bytes32 commitment) external nonReentrant {
        require(getBlindAuctionPhase(auctionId) == AuctionPhase.Commit, "Not commit phase");
        BlindAuction storage auction = blindAuctions[auctionId];
        require(msg.sender != auction.seller, "Seller cannot bid");
        require(commitment != bytes32(0), "Empty commitment");
        require(blindBids[auctionId][msg.sender].commitment == bytes32(0), "Already committed");
        blindBids[auctionId][msg.sender] = BlindBid(msg.sender, commitment, 0, false);
        auctionBidders[auctionId].push(msg.sender);
        auction.commitmentCount++;
        emit BlindBidCommitted(auctionId, msg.sender);
    }

    function revealBlindBid(uint256 auctionId, uint256 amount, string calldata secret) external payable nonReentrant {
        require(getBlindAuctionPhase(auctionId) == AuctionPhase.Reveal, "Not reveal phase");
        BlindAuction storage auction = blindAuctions[auctionId];
        BlindBid storage bid = blindBids[auctionId][msg.sender];
        require(!bid.revealed && bid.commitment != bytes32(0), "No unrevealed commitment");
        require(bid.commitment == keccak256(abi.encode(amount, secret, msg.sender)), "Commitment mismatch");
        require(amount >= auction.minPrice && msg.value == amount, "Invalid bid payment");
        bid.amount = amount;
        bid.revealed = true;
        auction.revealedCount++;
        totalEscrowed += amount;
        if (amount > auction.highestBid) {
            if (auction.highestBidder != address(0)) {
                auctionWithdrawals[auction.highestBidder] += auction.highestBid;
            }
            auction.highestBid = amount;
            auction.highestBidder = msg.sender;
        } else {
            auctionWithdrawals[msg.sender] += amount;
        }
        emit BlindBidRevealed(auctionId, msg.sender, amount);
    }

    function settleBlindAuction(uint256 auctionId) external nonReentrant {
        require(getBlindAuctionPhase(auctionId) == AuctionPhase.AwaitingSettlement, "Not settlement phase");
        BlindAuction storage auction = blindAuctions[auctionId];
        require(msg.sender == auction.seller, "Only seller can settle");
        auction.settled = true;
        delete tokenToBlindAuction[auction.nftContract][auction.tokenId];
        address winner = auction.highestBidder;
        IERC721(auction.nftContract).transferFrom(
            address(this),
            winner == address(0) ? auction.seller : winner,
            auction.tokenId
        );
        if (winner != address(0)) {
            uint256 fee = (auction.highestBid * marketplaceFee) / 10000;
            accruedFees += fee;
            totalEscrowed -= auction.highestBid;
            uint256 proceeds = auction.highestBid - fee;
            (bool paid, ) = payable(auction.seller).call{ value: proceeds }("");
            if (!paid) {
                auctionWithdrawals[auction.seller] += proceeds;
                totalEscrowed += proceeds;
            }
        }
        emit BlindAuctionSettled(auctionId, winner, auction.highestBid);
    }

    function withdrawAuctionFunds() external nonReentrant {
        uint256 amount = auctionWithdrawals[msg.sender];
        require(amount > 0, "No auction funds");
        auctionWithdrawals[msg.sender] = 0;
        totalEscrowed -= amount;
        _pay(msg.sender, amount);
        emit AuctionWithdrawal(msg.sender, amount);
    }

    function getAllBlindAuctions() external view returns (BlindAuction[] memory result) {
        result = new BlindAuction[](nextBlindAuctionId - 1);
        for (uint256 i = 1; i < nextBlindAuctionId; i++) result[i - 1] = blindAuctions[i];
    }

    function getBlindAuctionBids(uint256 auctionId) external view returns (BlindBid[] memory result) {
        address[] storage bidders = auctionBidders[auctionId];
        result = new BlindBid[](bidders.length);
        for (uint256 i = 0; i < bidders.length; i++) result[i] = blindBids[auctionId][bidders[i]];
    }

    function _requirePending(Offer storage offer) private view {
        require(offer.offerId != 0, "Offer not found");
        require(offer.status == OfferStatus.Pending, "Offer not pending");
    }

    function _refundOffer(Offer storage offer, OfferStatus status) private {
        offer.status = status;
        totalEscrowed -= offer.amount;
        _pay(offer.offerer, offer.amount);
        if (status == OfferStatus.Expired) emit OfferExpired(offer.offerId, offer.offerer);
        else emit OfferCancelled(offer.offerId, offer.offerer);
    }

    function _requireTransferable(address nftContract, uint256 tokenId, address seller) private view {
        IERC721 nft = IERC721(nftContract);
        require(nft.ownerOf(tokenId) == seller, "Seller no longer owns NFT");
        require(
            nft.isApprovedForAll(seller, address(this)) || nft.getApproved(tokenId) == address(this),
            "Marketplace not approved to transfer NFT"
        );
    }

    function _closeListing(uint256 listingId, ListingStatus status) private {
        Listing storage listing = listings[listingId];
        listing.active = false;
        listing.status = status;
        if (tokenToListing[listing.nftContract][listing.tokenId] == listingId) {
            tokenToListing[listing.nftContract][listing.tokenId] = 0;
        }
    }

    function _settle(address nftContract, uint256 tokenId, address seller, address buyer, uint256 amount) private {
        uint256 fee = (amount * marketplaceFee) / 10000;
        accruedFees += fee;
        IERC721(nftContract).safeTransferFrom(seller, buyer, tokenId);
        _pay(seller, amount - fee);
    }

    function _pay(address recipient, uint256 amount) private {
        (bool success, ) = payable(recipient).call{ value: amount }("");
        require(success, "ETH transfer failed");
    }

    function setMarketplaceFee(uint256 newFee) external onlyOwner {
        require(newFee <= 1000, "Fee cannot exceed 10%");
        marketplaceFee = newFee;
    }

    function withdrawFees() external onlyOwner nonReentrant {
        uint256 amount = accruedFees;
        require(amount > 0, "No fees to withdraw");
        accruedFees = 0;
        _pay(owner(), amount);
    }

    function emergencyRecoverNFT(address nftContract, uint256 tokenId, address to) external onlyOwner nonReentrant {
        require(tokenToBlindAuction[nftContract][tokenId] == 0, "NFT in blind auction");
        IERC721(nftContract).safeTransferFrom(address(this), to, tokenId);
    }
}

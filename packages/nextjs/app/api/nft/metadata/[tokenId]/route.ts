import { NextRequest, NextResponse } from "next/server";
import { createPublicClient, http, isAddress, parseAbi } from "viem";
import deployedContracts from "~~/contracts/deployedContracts";
import scaffoldConfig, { type ScaffoldConfig } from "~~/scaffold.config";
import { getNFTMetadataFromIPFS } from "~~/utils/tokenization/ipfs";

const tokenUriAbi = parseAbi(["function tokenURI(uint256 tokenId) view returns (string)"]);
const deployments: Partial<Record<number, { YourCollectible?: { address: `0x${string}` } }>> = deployedContracts;

export async function GET(request: NextRequest, { params }: { params: Promise<{ tokenId: string }> }) {
  const { tokenId } = await params;
  if (!/^\d+$/.test(tokenId) || BigInt(tokenId) >= 2n ** 256n) {
    return NextResponse.json({ error: "Invalid token ID." }, { status: 400 });
  }
  const chainId = Number(request.nextUrl.searchParams.get("chainId") ?? scaffoldConfig.targetNetworks[0].id);
  const chain = scaffoldConfig.targetNetworks.find(network => network.id === chainId);
  if (!chain) return NextResponse.json({ error: "Unsupported network." }, { status: 400 });
  const address = request.nextUrl.searchParams.get("nftContract") ?? deployments[chainId]?.YourCollectible?.address;
  if (!address || !isAddress(address)) {
    return NextResponse.json({ error: "No valid NFT contract for this network." }, { status: 400 });
  }

  try {
    const rpcOverride = (scaffoldConfig.rpcOverrides as ScaffoldConfig["rpcOverrides"])?.[chainId];
    const client = createPublicClient({ chain, transport: http(rpcOverride) });
    const tokenURI = await client.readContract({
      address,
      abi: tokenUriAbi,
      functionName: "tokenURI",
      args: [BigInt(tokenId)],
    });
    // Reuse gateway fallback for both preset and custom NFT metadata.
    const metadata = await getNFTMetadataFromIPFS(tokenURI);
    return NextResponse.json(metadata);
  } catch (error) {
    console.error("Error fetching NFT metadata:", error);
    return NextResponse.json(
      { error: "Unable to load NFT metadata from the selected network or IPFS." },
      { status: 502 },
    );
  }
}

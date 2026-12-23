import { NFTStudio } from "./_components/NFTStudio";

export default function CreatePage() {
  return (
    <main className="mx-auto w-full max-w-5xl px-5 py-10 md:py-14">
      <header className="mb-8 max-w-2xl">
        <p className="m-0 text-xs font-bold uppercase tracking-[0.25em] text-accent">NFT Studio</p>
        <h1 className="mt-3 mb-4 text-4xl font-bold tracking-tight md:text-5xl">
          Create{" "}
          <span className="bg-gradient-to-r from-teal-500 to-orange-500 bg-clip-text text-transparent">
            your collectible
          </span>
        </h1>
        <p className="m-0 leading-relaxed opacity-70">
          自主填写元数据铸造，或一键铸造原版 JSON 预设作品。铸造后可在 My NFTs 查看，在 Marketplace 上架交易。
        </p>
      </header>
      <NFTStudio />
    </main>
  );
}

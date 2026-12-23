import {
  BatchInterruptedError,
  type BatchProgress,
  assertBatchReceipt,
  assertPurchasableListing,
  runSequentialBatch,
} from "./marketplace-batch";
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { toEventSelector, toHex } from "viem";

const hash = "0x1234" as const;
const noop = () => {};

describe("confirmed market receipts", () => {
  const contract = "0x1111111111111111111111111111111111111111";
  const signature = "NFTSold(uint256,address,uint256,address,address,uint256)";
  const log = {
    address: contract,
    topics: [toEventSelector(signature), toHex(7n, { size: 32 })],
    data: "0x",
    blockNumber: 1n,
    blockHash: hash,
    transactionHash: hash,
    transactionIndex: 0,
    logIndex: 0,
    removed: false,
  } as const;
  it("recognizes only the expected confirmed listing event", () => {
    assertBatchReceipt(
      { status: "success", logs: [{ ...log, topics: [...log.topics] }] },
      contract.toUpperCase(),
      signature,
      7n,
    );
  });
  it("does not count a successful cancellation replacement as a purchase", () => {
    assert.throws(() => assertBatchReceipt({ status: "success", logs: [] }, contract, signature, 7n));
  });
  it("rejects events from another listing or contract", () => {
    const receipt = { status: "success", logs: [{ ...log, topics: [...log.topics] }] } as const;
    assert.throws(() => assertBatchReceipt({ ...receipt, logs: [...receipt.logs] }, contract, signature, 8n));
    assert.throws(() => assertBatchReceipt({ ...receipt, logs: [...receipt.logs] }, "0xother", signature, 7n));
  });
  it("rejects reverted receipts", () => {
    assert.throws(() =>
      assertBatchReceipt({ status: "reverted", logs: [{ ...log, topics: [...log.topics] }] }, contract, signature, 7n),
    );
  });
});

describe("sequential marketplace batches", () => {
  it("waits for each confirmation, de-duplicates IDs and reports confirmed progress", async () => {
    let active = 0;
    const sent: bigint[] = [];
    const confirmed: bigint[] = [];
    const progress: BatchProgress[] = [];
    const completed = await runSequentialBatch([1n, 2n, 1n, 3n], {
      assertContext: noop,
      execute: async id => {
        assert.equal(active, 0);
        active++;
        sent.push(id);
        await new Promise(resolve => setTimeout(resolve, 2));
        active--;
        return hash;
      },
      onConfirmed: id => confirmed.push(id),
      onProgress: value => progress.push(value),
    });
    assert.deepEqual(sent, [1n, 2n, 3n]);
    assert.deepEqual(completed, sent);
    assert.deepEqual(confirmed, sent);
    assert.deepEqual(progress.at(-1), { done: 3, total: 3 });
  });

  it("finishes approval before sending any listing transaction", async () => {
    const steps: string[] = [];
    await runSequentialBatch([1n, 2n], {
      assertContext: noop,
      prepare: async () => {
        await Promise.resolve();
        steps.push("approved");
      },
      execute: async id => {
        steps.push(`listed-${id}`);
        return hash;
      },
      onProgress: noop,
    });
    assert.deepEqual(steps, ["approved", "listed-1", "listed-2"]);
  });

  it("sends no listings when approval is rejected", async () => {
    let sent = false;
    await assert.rejects(
      runSequentialBatch([1n], {
        assertContext: noop,
        prepare: async () => {
          throw new Error("Approval rejected");
        },
        execute: async () => {
          sent = true;
          return hash;
        },
        onProgress: noop,
      }),
      error => error instanceof BatchInterruptedError && error.completed.length === 0,
    );
    assert.equal(sent, false);
  });

  it("stops on a failed transaction and retains exactly the completed IDs", async () => {
    const sent: bigint[] = [];
    await assert.rejects(
      runSequentialBatch([1n, 2n, 3n], {
        assertContext: noop,
        execute: async id => {
          sent.push(id);
          if (id === 2n) throw new Error("User rejected");
          return hash;
        },
        onProgress: noop,
      }),
      error => {
        assert.ok(error instanceof BatchInterruptedError);
        assert.deepEqual(error.completed, [1n]);
        assert.equal(error.total, 3);
        return true;
      },
    );
    assert.deepEqual(sent, [1n, 2n]);
  });

  it("does not count an undefined transaction hash as success", async () => {
    let confirmed = 0;
    await assert.rejects(
      runSequentialBatch([1n, 2n], {
        assertContext: noop,
        execute: async () => undefined,
        onConfirmed: () => {
          confirmed++;
        },
        onProgress: noop,
      }),
      error => error instanceof BatchInterruptedError && error.completed.length === 0,
    );
    assert.equal(confirmed, 0);
  });

  it("stops the remaining transactions when the wallet or network changes", async () => {
    let changed = false;
    const sent: bigint[] = [];
    await assert.rejects(
      runSequentialBatch([1n, 2n], {
        assertContext: () => {
          if (changed) throw new Error("Wallet changed");
        },
        execute: async id => {
          sent.push(id);
          changed = true;
          return hash;
        },
        onProgress: noop,
      }),
      error => error instanceof BatchInterruptedError && error.completed.length === 1,
    );
    assert.deepEqual(sent, [1n]);
  });

  it("rejects an empty selection before asking for approval", async () => {
    let prepared = false;
    await assert.rejects(
      runSequentialBatch([], {
        assertContext: noop,
        prepare: async () => {
          prepared = true;
        },
        execute: async () => hash,
        onProgress: noop,
      }),
      BatchInterruptedError,
    );
    assert.equal(prepared, false);
  });
});

describe("batch purchase quotes", () => {
  const listing = { tokenId: 1n, nftContract: "0xabc", seller: "0xdef", price: 1000000000000000001n, active: true };
  it("accepts unchanged quotes and case-insensitive addresses", () => {
    assertPurchasableListing(listing, { ...listing, nftContract: "0xABC", seller: "0xDEF" }, "0xbuyer");
  });
  it("rejects a one-wei price increase", () => {
    assert.throws(() => assertPurchasableListing(listing, { ...listing, price: listing.price + 1n }, "0xbuyer"));
  });
  it("requires confirmation of a decreased price too", () => {
    assert.throws(() => assertPurchasableListing(listing, { ...listing, price: listing.price - 1n }, "0xbuyer"));
  });
  it("rejects sold, paused or cancelled listings", () => {
    assert.throws(() => assertPurchasableListing(listing, { ...listing, active: false }, "0xbuyer"));
  });
  it("rejects purchases from the same wallet", () => {
    assert.throws(() => assertPurchasableListing(listing, listing, "0xDEF"));
  });
  it("rejects a different NFT collection with the same token ID", () => {
    assert.throws(() => assertPurchasableListing(listing, { ...listing, nftContract: "0xother" }, "0xbuyer"));
  });
});

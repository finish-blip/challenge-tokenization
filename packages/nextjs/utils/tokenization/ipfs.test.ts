import { POST } from "../../app/api/ipfs/add/route";
import { addToIPFS } from "./ipfs";
import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";

const cid = `Qm${"a".repeat(44)}`;
const credentials = ["PINATA_JWT", "PINATA_API_KEY", "PINATA_SECRET_API_KEY"] as const;
const originalFetch = globalThis.fetch;
const originalEnv = Object.fromEntries(credentials.map(key => [key, process.env[key]]));
const metadata = { name: "Preset NFT", image: "https://example.com/nft.png" };

describe("IPFS metadata uploads", { concurrency: false }, () => {
  beforeEach(() => {
    for (const key of credentials) delete process.env[key];
    globalThis.fetch = async () => {
      throw new Error("Unexpected network request in test");
    };
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    for (const key of credentials) {
      if (originalEnv[key] === undefined) delete process.env[key];
      else process.env[key] = originalEnv[key];
    }
  });

  it("uploads through configured Pinata without contacting the unreachable public proxy", async () => {
    process.env.PINATA_JWT = " test-jwt ";
    let requests = 0;
    globalThis.fetch = async (input, init) => {
      requests++;
      assert.equal(String(input), "https://api.pinata.cloud/pinning/pinJSONToIPFS");
      assert.equal(new Headers(init?.headers).get("Authorization"), "Bearer test-jwt");
      assert.deepEqual(JSON.parse(String(init?.body)), { pinataContent: metadata });
      return Response.json({ IpfsHash: cid });
    };
    assert.deepEqual(await addToIPFS(metadata), { path: cid });
    assert.equal(requests, 1);
  });

  it("supports the existing API key pair when no JWT is configured", async () => {
    process.env.PINATA_JWT = " ";
    process.env.PINATA_API_KEY = " api-key ";
    process.env.PINATA_SECRET_API_KEY = " secret-key ";
    globalThis.fetch = async (_input, init) => {
      assert.equal(new Headers(init?.headers).get("pinata_api_key"), "api-key");
      assert.equal(new Headers(init?.headers).get("pinata_secret_api_key"), "secret-key");
      return Response.json({ IpfsHash: cid });
    };
    assert.equal((await addToIPFS(metadata)).path, cid);
  });

  it("retains credential-free public proxy uploads", async () => {
    globalThis.fetch = async (input, init) => {
      assert.equal(String(input), "https://speedrunethereum.com/api/ipfs/pin");
      assert.deepEqual(JSON.parse(String(init?.body)), metadata);
      return Response.json({ cid });
    };
    assert.equal((await addToIPFS(metadata)).path, cid);
  });

  it("falls back to the public proxy when Pinata is unavailable", async () => {
    process.env.PINATA_JWT = "test-jwt";
    const hosts: string[] = [];
    globalThis.fetch = async input => {
      hosts.push(new URL(String(input)).hostname);
      if (hosts.length === 1) throw new TypeError("fetch failed");
      return Response.json({ cid });
    };
    assert.equal((await addToIPFS(metadata)).path, cid);
    assert.deepEqual(hosts, ["api.pinata.cloud", "speedrunethereum.com"]);
  });

  it("rejects a missing CID instead of passing undefined to mintItem", async () => {
    globalThis.fetch = async () => Response.json({ success: true });
    await assert.rejects(addToIPFS(metadata), /CID/);
  });

  it("falls back when Pinata returns a malformed response", async () => {
    process.env.PINATA_JWT = "test-jwt";
    globalThis.fetch = async input =>
      String(input).includes("pinata.cloud") ? Response.json({ IpfsHash: "not-a-cid" }) : Response.json({ cid });
    assert.equal((await addToIPFS(metadata)).path, cid);
  });

  it("returns actionable upstream errors with HTTP 502 and no credentials", async () => {
    process.env.PINATA_JWT = "never-expose-this-token";
    globalThis.fetch = async () => {
      throw new TypeError("fetch failed");
    };
    const response = await POST(
      new Request("http://localhost/api/ipfs/add", { method: "POST", body: JSON.stringify(metadata) }),
    );
    assert.equal(response.status, 502);
    const { error } = await response.json();
    assert.match(error, /Pinata/);
    assert.match(error, /SpeedRunEthereum/);
    assert.ok(!error.includes("never-expose-this-token"));
    assert.notEqual(error, "fetch failed");
  });

  it("rejects malformed JSON before attempting to pin", async () => {
    const response = await POST(new Request("http://localhost/api/ipfs/add", { method: "POST", body: "{" }));
    assert.equal(response.status, 400);
  });

  it("rejects null metadata before attempting to pin", async () => {
    const response = await POST(new Request("http://localhost/api/ipfs/add", { method: "POST", body: "null" }));
    assert.equal(response.status, 400);
  });

  it("preserves the existing path response expected by minting clients", async () => {
    process.env.PINATA_JWT = "test-jwt";
    globalThis.fetch = async () => Response.json({ IpfsHash: cid });
    const response = await POST(
      new Request("http://localhost/api/ipfs/add", { method: "POST", body: JSON.stringify(metadata) }),
    );
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { path: cid });
  });
});

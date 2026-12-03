import assert from "node:assert/strict";
import { test } from "node:test";
import { encodeAbiParameters, encodeFunctionData, pad, parseAbi, toHex } from "viem";
import { decodeCallbackLog } from "./reactiveTxs.js";

const abi = parseAbi([
  "function settle(address rvm_, bytes32 campaignId, bytes32 intentId, address buyer, uint256 srcChainId, uint256 lockAmount, uint256 intentTs)",
  "function finalizeCampaign(address rvm_, bytes32 campaignId, bytes32 winnerIntentId, uint256 winnerChainId, uint256 price, address payout)",
  "function releaseIntent(address rvm_, bytes32 intentId)",
  "function other()",
]);
const a = "0x0000000000000000000000000000000000000001" as const;
const id = (n: number) => pad(toHex(n), { size: 32 });
const configV1 = [{ type: "tuple", components: [{ type: "uint256" }, { type: "address" }, { type: "uint64" }, { type: "bytes" }] }] as const;
/** A CallbackRequest log as Lasna emits it: data is (uint8 version, bytes abi.encode(CallbackConfiguration_V_1_0)). */
const log = (payload: `0x${string}`, chain = 84532n, version = 0) => ({
  txHash: id(9),
  blockNumber: 5n,
  args: {
    topics: ["0xef94", pad(toHex(chain), { size: 32 }), id(1), id(2)],
    data: encodeAbiParameters([{ type: "uint8" }, { type: "bytes" }], [version, encodeAbiParameters(configV1, [[chain, a, 500_000n, payload]])]),
  },
});

test("decodes settle, finalize and release callbacks with their destination chain", () => {
  const s = decodeCallbackLog(log(encodeFunctionData({ abi, functionName: "settle", args: [a, id(1), id(2), a, 1301n, 5n, 7n] })));
  assert.deepEqual([s?.kind, s?.intentId, s?.destChainId], ["settle", id(2), 84532]);
  const f = decodeCallbackLog(log(encodeFunctionData({ abi, functionName: "finalizeCampaign", args: [a, id(1), id(3), 1301n, 5n, a] }), 1301n));
  assert.deepEqual([f?.kind, f?.intentId, f?.destChainId], ["finalize", id(3), 1301]);
  const r = decodeCallbackLog(log(encodeFunctionData({ abi, functionName: "releaseIntent", args: [a, id(4)] })));
  assert.deepEqual([r?.kind, r?.intentId], ["release", id(4)]);
});
test("ignores callbacks that are not coordinator calls", () => {
  assert.equal(decodeCallbackLog(log(encodeFunctionData({ abi, functionName: "other" }))), undefined);
  assert.equal(decodeCallbackLog({ txHash: id(1), blockNumber: 1n, args: { topics: [], data: "0x" } }), undefined);
});
test("ignores callback configurations other than V_1_0", () => {
  const payload = encodeFunctionData({ abi, functionName: "releaseIntent", args: [a, id(4)] });
  assert.equal(decodeCallbackLog(log(payload, 84532n, 1)), undefined);
});

// Real CallbackRequest log from Lasna tx 0xb3d13032…8ea4a (block 9382272): the coordinator asking Base Sepolia's escrow to
// settle campaign 0x830605da…2b2a for intent 0x30bd4c29…1734, the auction settled on 2026-11-27.
test("decodes a real Lasna CallbackRequest log", () => {
  const real = {
    txHash: "0xb3d130325b445345752a69f5964675cfc302119ced1611f9f89f9c9ffff8ea4a" as const,
    blockNumber: 9382272n,
    args: {
      topics: [
        "0xef94dbc611c4b95bf4b8ba34b413972180c2faf26fbb480befacedd83e07b133",
        "0x0000000000000000000000000000000000000000000000000000000000014a34",
        "0x00000000000000000000000008ad64aea58131dd168f13f3aee4a2b872f5ee18",
        "0x000000000000000000000000d7d02c519ef66c046c28299bf5f79a5733297aed",
      ],
      data: "0x0000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000004000000000000000000000000000000000000000000000000000000000000001c000000000000000000000000000000000000000000000000000000000000000200000000000000000000000000000000000000000000000000000000000014a34000000000000000000000000d7d02c519ef66c046c28299bf5f79a5733297aed000000000000000000000000000000000000000000000000000000000007a120000000000000000000000000000000000000000000000000000000000000008000000000000000000000000000000000000000000000000000000000000000e4a79d94da0000000000000000000000000000000000000000000000000000000000000000830605da0c9018cc3bf334fdbe470da45005673aa14dd9f8583f53bfa3742b2a30bd4c29163dc3c8a6fff33da3d655b7890b757def9bbf899278757d828617340000000000000000000000002688d4700dfe96cea1d816478e8446ca3c1440e10000000000000000000000000000000000000000000000000000000000014a34000000000000000000000000000000000000000000000000000000000ee6b280000000000000000000000000000000000000000000000000000000006b0990de00000000000000000000000000000000000000000000000000000000",
    },
  };
  const tx = decodeCallbackLog(real);
  assert.deepEqual([tx?.kind, tx?.destChainId, tx?.campaignId, tx?.intentId], [
    "settle",
    84532,
    "0x830605da0c9018cc3bf334fdbe470da45005673aa14dd9f8583f53bfa3742b2a",
    "0x30bd4c29163dc3c8a6fff33da3d655b7890b757def9bbf899278757d82861734",
  ]);
});

// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { Script, console } from "forge-std/Script.sol";
import { ItemTicket } from "../src/ItemTicket.sol";

/// @notice Deploys ItemTicket on Base Sepolia. It needs no constructor arguments and no links to the other contracts:
///         AuctionEscrow accepts any ERC-721.
/// @dev The signer comes from the command line, e.g. `--interactives 1` (prompts for a key without echoing it) or `--account`.
///      forge script script/DeployItemTicket.s.sol --rpc-url https://base-sepolia-rpc.publicnode.com --interactives 1 --broadcast
contract DeployItemTicket is Script {
    function run() external {
        vm.startBroadcast();
        ItemTicket t = new ItemTicket();
        vm.stopBroadcast();
        console.log("ItemTicket:", address(t));
    }
}

// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { Test } from "forge-std/Test.sol";
import { Base64 } from "@openzeppelin/contracts/utils/Base64.sol";
import { ItemTicket } from "../src/ItemTicket.sol";

contract ItemTicketTest is Test {
    ItemTicket t;
    address merchant = address(0xA11CE);

    function setUp() public {
        t = new ItemTicket();
    }

    /// @dev The base64 payload of tokenURI, compared against Base64 of the expected JSON.
    function _json(uint256 id) internal view returns (string memory) {
        string memory uri = t.tokenURI(id);
        bytes memory u = bytes(uri);
        bytes memory prefix = bytes("data:application/json;base64,");
        bytes memory b64 = new bytes(u.length - prefix.length);
        for (uint256 i; i < b64.length; ++i) b64[i] = u[i + prefix.length];
        return string(b64);
    }

    function test_mintStoresItemAndMetadata() public {
        vm.prank(merchant);
        uint256 id = t.mint("Nike Air Max", "Size 42, unworn", "ipfs://bafyabc");
        assertEq(id, 1);
        assertEq(t.ownerOf(1), merchant);
        ItemTicket.Item memory it = t.item(1);
        assertEq(it.name, "Nike Air Max");
        assertEq(it.description, "Size 42, unworn");
        assertEq(it.image, "ipfs://bafyabc");
        string memory expected =
            Base64.encode(bytes('{"name":"Nike Air Max","description":"Size 42, unworn","image":"ipfs://bafyabc"}'));
        assertEq(_json(1), expected);
    }

    function test_escapesQuotesBackslashesAndControlChars() public {
        uint256 id = t.mint('12" "TV"', "a\\b\nc", "");
        string memory expected =
            Base64.encode(bytes('{"name":"12\\" \\"TV\\"","description":"a\\\\b c","image":""}'));
        assertEq(_json(id), expected);
    }

    function test_idsIncrement() public {
        t.mint("A", "", "");
        assertEq(t.mint("B", "", ""), 2);
        assertEq(t.nextId(), 2);
    }

    function test_rejectsEmptyOrOversizedFields() public {
        vm.expectRevert(ItemTicket.InvalidItem.selector);
        t.mint("", "", "");
        vm.expectRevert(ItemTicket.InvalidItem.selector);
        t.mint(string(new bytes(81)), "", "");
        vm.expectRevert(ItemTicket.InvalidItem.selector);
        t.mint("A", string(new bytes(501)), "");
        vm.expectRevert(ItemTicket.InvalidItem.selector);
        t.mint("A", "", string(new bytes(257)));
    }

    function test_unknownTokenReverts() public {
        vm.expectRevert();
        t.tokenURI(7);
        vm.expectRevert();
        t.item(7);
    }

    function test_emitsItemMinted() public {
        vm.expectEmit(true, true, false, true);
        emit ItemTicket.ItemMinted(1, merchant, "Lamp");
        vm.prank(merchant);
        t.mint("Lamp", "", "");
    }
}

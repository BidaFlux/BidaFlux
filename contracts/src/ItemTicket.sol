// SPDX-License-Identifier: MIT
pragma solidity ^0.8.29;

import { ERC721 } from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import { Base64 } from "@openzeppelin/contracts/utils/Base64.sol";

/// @notice A merchant's claim ticket for a real-world item. Anyone can mint one describing their product; the ticket is what
///         goes into AuctionEscrow and what the winning buyer receives as proof of purchase.
/// @dev Name and description live on-chain; the photo is a link (normally ipfs://…). tokenURI returns the standard ERC-721
///      metadata JSON as a base64 data URI, so wallets and the BidaFlux UI can show the item without any server.
contract ItemTicket is ERC721 {
    struct Item {
        string name;
        string description;
        string image;
    }

    uint256 public constant MAX_NAME = 80;
    uint256 public constant MAX_DESCRIPTION = 500;
    uint256 public constant MAX_IMAGE = 256;

    uint256 public nextId;
    mapping(uint256 => Item) internal _items;

    event ItemMinted(uint256 indexed tokenId, address indexed merchant, string name);

    error InvalidItem();

    constructor() ERC721("BidaFlux Item Ticket", "BITEM") { }

    function mint(string calldata name, string calldata description, string calldata image) external returns (uint256 id) {
        uint256 n = bytes(name).length;
        if (n == 0 || n > MAX_NAME || bytes(description).length > MAX_DESCRIPTION || bytes(image).length > MAX_IMAGE) {
            revert InvalidItem();
        }
        id = ++nextId;
        _items[id] = Item(name, description, image);
        _mint(msg.sender, id);
        emit ItemMinted(id, msg.sender, name);
    }

    function item(uint256 tokenId) external view returns (Item memory) {
        _requireOwned(tokenId);
        return _items[tokenId];
    }

    function tokenURI(uint256 tokenId) public view override returns (string memory) {
        _requireOwned(tokenId);
        Item storage it = _items[tokenId];
        bytes memory json = abi.encodePacked(
            '{"name":"',
            _escape(it.name),
            '","description":"',
            _escape(it.description),
            '","image":"',
            _escape(it.image),
            '"}'
        );
        return string.concat("data:application/json;base64,", Base64.encode(json));
    }

    /// @dev JSON string escaping: quotes and backslashes are escaped, control characters become spaces.
    function _escape(string memory s) internal pure returns (bytes memory out) {
        bytes memory b = bytes(s);
        uint256 extra;
        for (uint256 i; i < b.length; ++i) {
            if (b[i] == '"' || b[i] == "\\") ++extra;
        }
        out = new bytes(b.length + extra);
        uint256 j;
        for (uint256 i; i < b.length; ++i) {
            bytes1 c = b[i];
            if (c == '"' || c == "\\") {
                out[j++] = "\\";
                out[j++] = c;
            } else if (uint8(c) < 0x20) {
                out[j++] = " ";
            } else {
                out[j++] = c;
            }
        }
    }
}

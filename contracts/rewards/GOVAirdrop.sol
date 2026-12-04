// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/access/Ownable.sol";

/**
 * @title GOVAirdrop
 * @dev Manages GOV token airdrop distribution
 * Early users can claim GOV tokens from the airdrop pool
 */
contract GOVAirdrop is Ownable {
    IERC20 public govToken;
    
    // Airdrop configuration
    uint256 public claimDeadline;
    uint256 public totalAirdropAmount;
    uint256 public totalClaimed;
    
    // User airdrop amounts
    mapping(address => uint256) public airdropAmount;
    mapping(address => bool) public hasClaimed;
    
    // Whitelist management
    mapping(address => bool) public isWhitelisted;
    address[] public whitelistedAddresses;
    
    // Events
    event AirdropClaimed(address indexed user, uint256 amount);
    event WhitelistAdded(address indexed user, uint256 amount);
    event WhitelistRemoved(address indexed user);
    event ClaimDeadlineUpdated(uint256 oldDeadline, uint256 newDeadline);
    event AirdropFunded(uint256 amount);
    
    /**
     * @dev Constructor to initialize the airdrop contract
     * @param _govToken Address of the GOV token
     * @param _claimDeadline Unix timestamp for claim deadline
     * @param _initialOwner Address of the initial owner
     */
    constructor(
        address _govToken,
        uint256 _claimDeadline,
        address _initialOwner
    ) Ownable(_initialOwner) {
        require(_govToken != address(0), "Invalid GOV token address");
        govToken = IERC20(_govToken);
        claimDeadline = _claimDeadline;
    }
    
    /**
     * @dev Add address to whitelist with specific airdrop amount
     * @param user Address to add to whitelist
     * @param amount Amount of GOV tokens to airdrop
     */
    function addToWhitelist(address user, uint256 amount) internal onlyOwner {
        require(user != address(0), "Invalid address");
        require(amount > 0, "Amount must be greater than 0");
        
        if (!isWhitelisted[user]) {
            isWhitelisted[user] = true;
            whitelistedAddresses.push(user);
        }
        
        airdropAmount[user] = amount;
        totalAirdropAmount += amount;
        
        emit WhitelistAdded(user, amount);
    }
    
    /**
     * @dev Batch add addresses to whitelist
     * @param users Array of addresses to add
     * @param amounts Array of amounts corresponding to each address
     */
    function batchAddToWhitelist(
        address[] calldata users,
        uint256[] calldata amounts
    ) external onlyOwner {
        require(users.length == amounts.length, "Arrays length mismatch");
        
        for (uint256 i = 0; i < users.length; i++) {
            addToWhitelist(users[i], amounts[i]);
        }
    }
    
    /**
     * @dev Remove address from whitelist
     * @param user Address to remove from whitelist
     */
    function removeFromWhitelist(address user) external onlyOwner {
        require(isWhitelisted[user], "User not in whitelist");
        
        isWhitelisted[user] = false;
        totalAirdropAmount -= airdropAmount[user];
        airdropAmount[user] = 0;
        
        emit WhitelistRemoved(user);
    }
    
    /**
     * @dev Set claim deadline
     * @param newDeadline New claim deadline timestamp
     */
    function setClaimDeadline(uint256 newDeadline) external onlyOwner {
        uint256 oldDeadline = claimDeadline;
        claimDeadline = newDeadline;
        emit ClaimDeadlineUpdated(oldDeadline, newDeadline);
    }
    
    /**
     * @dev Fund the airdrop contract with GOV tokens
     * @param amount Amount of GOV tokens to deposit
     */
    function fundAirdrop(uint256 amount) external onlyOwner {
        require(govToken.transferFrom(msg.sender, address(this), amount), "Transfer failed");
        emit AirdropFunded(amount);
    }
    
    /**
     * @dev Claim airdrop tokens
     */
    function claimAirdrop() external {
        require(!hasClaimed[msg.sender], "Already claimed");
        require(block.timestamp < claimDeadline, "Airdrop expired");
        require(isWhitelisted[msg.sender], "Not in whitelist");
        require(airdropAmount[msg.sender] > 0, "No airdrop amount");
        
        uint256 amount = airdropAmount[msg.sender];
        hasClaimed[msg.sender] = true;
        totalClaimed += amount;
        
        require(govToken.transfer(msg.sender, amount), "Transfer failed");
        
        emit AirdropClaimed(msg.sender, amount);
    }
    
    /**
     * @dev Withdraw unclaimed GOV tokens after deadline
     */
    function withdrawUnclaimed() external onlyOwner {
        require(block.timestamp >= claimDeadline, "Airdrop not expired");
        
        uint256 unclaimed = totalAirdropAmount - totalClaimed;
        require(unclaimed > 0, "No unclaimed tokens");
        
        require(govToken.transfer(msg.sender, unclaimed), "Transfer failed");
        totalAirdropAmount = totalClaimed;
    }
    
    /**
     * @dev Get airdrop info for a user
     * @param user Address to check
     * @return amount Airdrop amount
     * @return claimed Whether already claimed
     * @return eligible Whether eligible to claim
     */
    function getAirdropInfo(address user) external view returns (
        uint256 amount,
        bool claimed,
        bool eligible
    ) {
        amount = airdropAmount[user];
        claimed = hasClaimed[user];
        eligible = isWhitelisted[user] && !claimed && block.timestamp < claimDeadline;
    }
    
    /**
     * @dev Get total whitelisted addresses count
     */
    function getWhitelistedCount() external view returns (uint256) {
        return whitelistedAddresses.length;
    }
    
    /**
     * @dev Get contract balance
     */
    function getContractBalance() external view returns (uint256) {
        return govToken.balanceOf(address(this));
    }
}

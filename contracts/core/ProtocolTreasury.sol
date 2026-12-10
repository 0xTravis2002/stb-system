// SPDX-License-Identifier: MIT
pragma solidity ^0.8.19;

import { Ownable } from "@openzeppelin/contracts/access/Ownable.sol";
import { IERC20 } from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

contract ProtocolTreasury is Ownable {
    address public stbToken;
    address public engine;
    address public stakingContract;

    event FeesReceived(address indexed from, uint256 amount);
    event RewardsDistributed(uint256 amount, address indexed to);

    constructor(address _owner, address _stbToken) Ownable(_owner) {
        stbToken = _stbToken;
    }

    function setEngine(address _engine) external onlyOwner {
        require(_engine != address(0), "Treasury: invalid engine address");
        engine = _engine;
    }

    function setStakingContract(address _staking) external onlyOwner {
        require(_staking != address(0), "Treasury: invalid staking contract");
        stakingContract = _staking;
    }

    // Owner distributes accumulated fees to stakers
    function distributeRewards(uint256 amount) external onlyOwner {
        require(stakingContract != address(0), "Treasury: no staking contract");
        IERC20(stbToken).transfer(stakingContract, amount);
        IStaking(stakingContract).notifyRewards(amount);
        emit RewardsDistributed(amount, stakingContract);
    }

    function recoverToken(address token, uint256 amount) external onlyOwner {
        IERC20(token).transfer(owner(), amount);
    }
}

interface IStaking {
    function notifyRewards(uint256 amount) external;
}

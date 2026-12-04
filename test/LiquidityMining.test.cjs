const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("LiquidityMining (V3 NFT staking)", function () {
  let positionManager, govToken, mining;
  let tokenA, tokenB;
  let owner, user1, user2;
  const INITIAL_GOV = ethers.parseEther("1000000");
  const REWARD_PER_BLOCK = ethers.parseEther("1");
  const POOL_FEE = 3000;
  const LIQUIDITY = 1000000n;

  beforeEach(async function () {
    [owner, user1, user2] = await ethers.getSigners();

    // Deploy two mock ERC20 tokens to serve as the pool pair
    const MockUSDC = await ethers.getContractFactory("MockUSDC");
    tokenA = await MockUSDC.deploy();
    tokenB = await MockUSDC.deploy();

    // Deploy mock position manager
    const MockPositionManager = await ethers.getContractFactory("MockPositionManager");
    positionManager = await MockPositionManager.deploy();

    // Deploy GOV
    const GOV = await ethers.getContractFactory("GOV");
    govToken = await GOV.deploy(owner.address, INITIAL_GOV);

    // Deploy LiquidityMining (V3)
    const LiquidityMining = await ethers.getContractFactory("LiquidityMining");
    mining = await LiquidityMining.deploy(
      await positionManager.getAddress(),
      await govToken.getAddress(),
      REWARD_PER_BLOCK,
      await tokenA.getAddress(),
      await tokenB.getAddress(),
      POOL_FEE,
      owner.address
    );

    // Fund GOV to mining contract for rewards
    await govToken.transfer(await mining.getAddress(), ethers.parseEther("500000"));
  });

  // Mint a position for `user` that matches the mining contract's canonical pool
  async function mintPosition(user, liquidity, fee = POOL_FEE) {
    const token0 = await mining.poolToken0();
    const token1 = await mining.poolToken1();
    const before = await positionManager.nextTokenId();
    await positionManager.mint(user.address, token0, token1, fee, liquidity);
    return before;
  }

  describe("Deployment", function () {
    it("Should set correct initial state", async function () {
      expect(await mining.positionManager()).to.equal(await positionManager.getAddress());
      expect(await mining.govToken()).to.equal(await govToken.getAddress());
      expect(await mining.rewardPerBlock()).to.equal(REWARD_PER_BLOCK);
      expect(await mining.totalLiquidityStaked()).to.equal(0);
      expect(await mining.poolFee()).to.equal(POOL_FEE);
    });

    it("Should initialize DID multipliers", async function () {
      expect(await mining.didRewardMultipliers(0)).to.equal(100);
      expect(await mining.didRewardMultipliers(1)).to.equal(200);
      expect(await mining.didRewardMultipliers(4)).to.equal(500);
    });
  });

  describe("Staking", function () {
    it("Should stake a V3 position NFT", async function () {
      const tokenId = await mintPosition(user1, LIQUIDITY);
      await mining.connect(user1).stake(tokenId);

      expect(await mining.totalLiquidityStaked()).to.equal(LIQUIDITY);
      expect(await mining.userTotalLiquidity(user1.address)).to.equal(LIQUIDITY);
      // NFT transferred to the mining contract
      expect(await positionManager.ownerOf(tokenId)).to.equal(await mining.getAddress());

      const ids = await mining.getUserTokenIds(user1.address);
      expect(ids.length).to.equal(1);
      expect(ids[0]).to.equal(tokenId);
    });

    it("Should emit Stake event", async function () {
      const tokenId = await mintPosition(user1, LIQUIDITY);
      await expect(mining.connect(user1).stake(tokenId))
        .to.emit(mining, "Stake")
        .withArgs(user1.address, tokenId, LIQUIDITY);
    });

    it("Should reject staking a position owned by someone else", async function () {
      const tokenId = await mintPosition(user1, LIQUIDITY);
      await expect(mining.connect(user2).stake(tokenId))
        .to.be.revertedWith("Not owner of position");
    });

    it("Should reject re-staking an already-staked position", async function () {
      const tokenId = await mintPosition(user1, LIQUIDITY);
      await mining.connect(user1).stake(tokenId);
      // NFT is now owned by the mining contract, so the original owner can no longer stake it
      await expect(mining.connect(user1).stake(tokenId))
        .to.be.revertedWith("Not owner of position");
    });

    it("Should reject position for wrong pool", async function () {
      const tokenId = await mintPosition(user1, LIQUIDITY, 500);
      await expect(mining.connect(user1).stake(tokenId))
        .to.be.revertedWith("Position not for target pool");
    });

    it("Should reject position with no liquidity", async function () {
      const tokenId = await mintPosition(user1, 0);
      await expect(mining.connect(user1).stake(tokenId))
        .to.be.revertedWith("Position has no liquidity");
    });
  });

  describe("Rewards", function () {
    beforeEach(async function () {
      const tokenId = await mintPosition(user1, LIQUIDITY);
      await mining.connect(user1).stake(tokenId);
    });

    it("Should accrue rewards after blocks pass", async function () {
      for (let i = 0; i < 5; i++) {
        await ethers.provider.send("evm_mine");
      }
      await mining.updatePool();

      const pending = await mining.pendingReward(user1.address);
      expect(pending).to.be.gt(0);
    });

    it("Should claim rewards", async function () {
      await ethers.provider.send("evm_mine");
      await ethers.provider.send("evm_mine");

      const balanceBefore = await govToken.balanceOf(user1.address);
      await mining.connect(user1).claimReward();
      const balanceAfter = await govToken.balanceOf(user1.address);

      expect(balanceAfter).to.be.gt(balanceBefore);
    });

    it("Should return 0 pending reward for non-stakers", async function () {
      expect(await mining.pendingReward(user2.address)).to.equal(0);
    });
  });

  describe("Withdrawing", function () {
    beforeEach(async function () {
      const tokenId = await mintPosition(user1, LIQUIDITY);
      await mining.connect(user1).stake(tokenId);
    });

    it("Should withdraw position and return NFT", async function () {
      const ids = await mining.getUserTokenIds(user1.address);
      const tokenId = ids[0];

      await mining.connect(user1).withdraw(tokenId);

      expect(await mining.totalLiquidityStaked()).to.equal(0);
      expect(await mining.userTotalLiquidity(user1.address)).to.equal(0);
      expect(await positionManager.ownerOf(tokenId)).to.equal(user1.address);
      expect(await mining.getUserStakedCount(user1.address)).to.equal(0);
    });

    it("Should emit Withdraw event", async function () {
      const ids = await mining.getUserTokenIds(user1.address);
      const tokenId = ids[0];

      await expect(mining.connect(user1).withdraw(tokenId))
        .to.emit(mining, "Withdraw")
        .withArgs(user1.address, tokenId, LIQUIDITY);
    });

    it("Should reject withdrawal by non-owner", async function () {
      const ids = await mining.getUserTokenIds(user1.address);
      const tokenId = ids[0];

      await expect(mining.connect(user2).withdraw(tokenId))
        .to.be.revertedWith("Not your position");
    });
  });

  describe("Admin", function () {
    it("Should allow owner to update reward per block", async function () {
      await mining.setRewardPerBlock(ethers.parseEther("2"));
      expect(await mining.rewardPerBlock()).to.equal(ethers.parseEther("2"));
    });

    it("Should reject non-owner updating reward rate", async function () {
      await expect(
        mining.connect(user1).setRewardPerBlock(ethers.parseEther("5"))
      ).to.be.revertedWithCustomError(mining, "OwnableUnauthorizedAccount");
    });

    it("Should allow owner to set DID registry", async function () {
      await mining.setDIDRegistry(user2.address);
      expect(await mining.didRegistry()).to.equal(user2.address);
    });

    it("Should allow owner to change pool when no active stakes", async function () {
      await mining.setPool(await tokenB.getAddress(), await tokenA.getAddress(), 500);
      expect(await mining.poolFee()).to.equal(500);
    });

    it("Should reject pool change when stakes exist", async function () {
      const tokenId = await mintPosition(user1, LIQUIDITY);
      await mining.connect(user1).stake(tokenId);
      await expect(
        mining.setPool(await tokenA.getAddress(), await tokenB.getAddress(), 500)
      ).to.be.revertedWith("Pool has active stakes");
    });
  });

  describe("getPoolInfo", function () {
    it("Should return pool aggregate data", async function () {
      const tokenId = await mintPosition(user1, LIQUIDITY);
      await mining.connect(user1).stake(tokenId);

      const info = await mining.getPoolInfo();
      expect(info[0]).to.equal(LIQUIDITY);          // totalLiquidityStaked
      expect(info[1]).to.equal(REWARD_PER_BLOCK);   // rewardPerBlock
      expect(info[4]).to.equal(await mining.poolToken0());
      expect(info[5]).to.equal(await mining.poolToken1());
      expect(info[6]).to.equal(POOL_FEE);           // poolFee
    });
  });
});

const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("ProtocolEngine Liquidation", function () {
  let stbToken, govToken, vault, oracle, protocolEngine;
  let mockUSDC;
  let owner, user1, user2, liquidator;
  const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";

  beforeEach(async function () {
    [owner, user1, user2, liquidator] = await ethers.getSigners();

    // Deploy MockUSDC (6 decimals)
    const MockUSDC = await ethers.getContractFactory("MockUSDC");
    mockUSDC = await MockUSDC.deploy();

    // Deploy PriceOracle (needs initialOwner)
    const PriceOracle = await ethers.getContractFactory("PriceOracle");
    oracle = await PriceOracle.deploy(owner.address);

    // Set prices in oracle (direct uint256 prices, not aggregator addresses)
    await oracle.setPrice(await mockUSDC.getAddress(), 100000000); // $1.00 (8 decimals)
    await oracle.setPrice(ZERO_ADDRESS, 200000000000n); // $2000.00 (8 decimals)

    // Deploy STB (needs initialOwner)
    const STB = await ethers.getContractFactory("STB");
    stbToken = await STB.deploy(owner.address);

    // Deploy GOV (needs initialOwner + initialSupply)
    const GOV = await ethers.getContractFactory("GOV");
    govToken = await GOV.deploy(owner.address, ethers.parseEther("1000000"));

    // Deploy CollateralVault (needs initialOwner)
    const CollateralVault = await ethers.getContractFactory("CollateralVault");
    vault = await CollateralVault.deploy(owner.address);

    // Deploy ProtocolEngine
    const ProtocolEngine = await ethers.getContractFactory("ProtocolEngine");
    protocolEngine = await ProtocolEngine.deploy(
      owner.address,
      await stbToken.getAddress(),
      await govToken.getAddress(),
      await vault.getAddress(),
      await oracle.getAddress(),
      15000 // 150% initial collateral ratio
    );

    // Setup: vault needs to know protocolEngine
    await vault.setProtocolEngine(await protocolEngine.getAddress());

    // Setup: STB needs protocolEngine as minter
    await stbToken.setProtocolEngine(await protocolEngine.getAddress());

    // Setup: GOV needs protocolEngine
    await govToken.setProtocolEngine(await protocolEngine.getAddress());

    // Add USDC as supported collateral (both ProtocolEngine and Vault)
    await protocolEngine.addCollateral(await mockUSDC.getAddress());
    await vault.setSupportedCollateral(await mockUSDC.getAddress(), true);

    // Set STB price in oracle
    await oracle.setPrice(await stbToken.getAddress(), 100000000); // $1.00

    // Mint USDC tokens for testing (MockUSDC has 6 decimals)
    await mockUSDC.mint(user1.address, ethers.parseUnits("10000", 6));
    await mockUSDC.mint(user2.address, ethers.parseUnits("10000", 6));
    await mockUSDC.mint(liquidator.address, ethers.parseUnits("10000", 6));

    // Transfer GOV tokens to users (owner has initial supply)
    await govToken.connect(owner).transfer(user1.address, ethers.parseEther("1000"));
    await govToken.connect(owner).transfer(user2.address, ethers.parseEther("1000"));
    await govToken.connect(owner).transfer(liquidator.address, ethers.parseEther("1000"));

    // Approve tokens for all users
    const peAddr = await protocolEngine.getAddress();
    await mockUSDC.connect(user1).approve(peAddr, ethers.MaxUint256);
    await mockUSDC.connect(user2).approve(peAddr, ethers.MaxUint256);
    await govToken.connect(user1).approve(peAddr, ethers.MaxUint256);
    await govToken.connect(user2).approve(peAddr, ethers.MaxUint256);
    await stbToken.connect(liquidator).approve(peAddr, ethers.MaxUint256);
    await stbToken.connect(user2).approve(peAddr, ethers.MaxUint256);
  });

  describe("Liquidation Parameters", function () {
    it("Should set correct initial liquidation parameters", async function () {
      expect(await protocolEngine.liquidationThreshold()).to.equal(11000);
      expect(await protocolEngine.liquidationBonus()).to.equal(500);
      expect(await protocolEngine.minLiquidationAmount()).to.equal(ethers.parseEther("1"));
    });

    it("Should allow governance to update liquidation parameters", async function () {
      await protocolEngine.setGovernor(owner.address);
      await protocolEngine.setLiquidationParameters(12000, 600, ethers.parseEther("200"), 5000);

      expect(await protocolEngine.liquidationThreshold()).to.equal(12000);
      expect(await protocolEngine.liquidationBonus()).to.equal(600);
      expect(await protocolEngine.minLiquidationAmount()).to.equal(ethers.parseEther("200"));
      expect(await protocolEngine.maxLiquidationRatio()).to.equal(5000);
    });

    it("Should reject invalid liquidation parameters", async function () {
      await protocolEngine.setGovernor(owner.address);

      await expect(
        protocolEngine.setLiquidationParameters(9000, 500, ethers.parseEther("100"), 5000)
      ).to.be.revertedWith("ProtocolEngine: invalid liquidation threshold");

      await expect(
        protocolEngine.setLiquidationParameters(11000, 3000, ethers.parseEther("100"), 5000)
      ).to.be.revertedWith("ProtocolEngine: invalid liquidation bonus");
    });
  });

  describe("checkLiquidatable", function () {
    it("Should return false for user with no STB balance", async function () {
      const [liquidatable, ratio] = await protocolEngine.checkLiquidatable(user1.address);
      expect(liquidatable).to.be.false;
      expect(ratio).to.equal(0);
    });

    it("Should return false for user with healthy collateral ratio", async function () {
      // User1 mints STB with healthy collateral (150% ratio)
      await protocolEngine.connect(user1).mintSTB(
        await mockUSDC.getAddress(),
        ethers.parseUnits("1500", 6),
        ethers.parseEther("1000")
      );

      const [liquidatable, ratio] = await protocolEngine.checkLiquidatable(user1.address);
      expect(liquidatable).to.be.false;
      expect(ratio).to.be.above(11000);
    });

    it("Should return true for user with unhealthy collateral ratio", async function () {
      await protocolEngine.connect(user1).mintSTB(
        await mockUSDC.getAddress(),
        ethers.parseUnits("1500", 6),
        ethers.parseEther("1000")
      );

      // Simulate price drop: USDC from $1 to $0.50
      await oracle.setPrice(await mockUSDC.getAddress(), 50000000);

      const [liquidatable, ratio] = await protocolEngine.checkLiquidatable(user1.address);
      expect(liquidatable).to.be.true;
      expect(ratio).to.be.below(11000);
    });
  });

  describe("calculateLiquidationAmounts", function () {
    beforeEach(async function () {
      await protocolEngine.connect(user1).mintSTB(
        await mockUSDC.getAddress(),
        ethers.parseUnits("1500", 6),
        ethers.parseEther("1000")
      );
    });

    it("Should calculate correct liquidation amounts with bonus", async function () {
      const stbAmount = ethers.parseEther("100");
      const [collateralToSeize, stbToRepay] = await protocolEngine.calculateLiquidationAmounts(
        user1.address,
        await mockUSDC.getAddress(),
        stbAmount
      );

      expect(stbToRepay).to.equal(stbAmount);
      // With 5% bonus, should seize more than 100 USDC worth
      expect(collateralToSeize).to.be.above(ethers.parseUnits("100", 6));
    });

    it("Should reject liquidation below minimum amount", async function () {
      await expect(
        protocolEngine.calculateLiquidationAmounts(
          user1.address,
          await mockUSDC.getAddress(),
          ethers.parseEther("0.5")
        )
      ).to.be.revertedWith("ProtocolEngine: below minimum liquidation amount");
    });

    it("Should reject if user has insufficient STB debt", async function () {
      await expect(
        protocolEngine.calculateLiquidationAmounts(
          user1.address,
          await mockUSDC.getAddress(),
          ethers.parseEther("2000")
        )
      ).to.be.revertedWith("ProtocolEngine: insufficient user STB debt");
    });
  });

  describe("liquidate", function () {
    beforeEach(async function () {
      // User1 mints STB with minimum collateral (close to threshold)
      // At 150% collateral ratio, 1000 USDC ($1000) can mint ~666 STB
      await protocolEngine.connect(user1).mintSTB(
        await mockUSDC.getAddress(),
        ethers.parseUnits("1000", 6),
        ethers.parseEther("666")
      );

      // Liquidator gets STB from owner (who has GOV, can mint STB)
      // First mint some STB for liquidator
      await govToken.connect(owner).approve(await protocolEngine.getAddress(), ethers.MaxUint256);
      await mockUSDC.connect(owner).approve(await protocolEngine.getAddress(), ethers.MaxUint256);
      await protocolEngine.connect(owner).mintSTB(
        await mockUSDC.getAddress(),
        ethers.parseUnits("2000", 6),
        ethers.parseEther("1000")
      );
      // Transfer STB to liquidator
      await stbToken.connect(owner).transfer(liquidator.address, ethers.parseEther("1000"));

      // Simulate price drop to make user1 liquidatable
      // USDC drops from $1 to $0.50
      // User1: 1000 USDC * $0.50 = $500 collateral, ~665 STB debt = $665
      // Collateral ratio = 500/665 = 75% < 110% => liquidatable
      await oracle.setPrice(await mockUSDC.getAddress(), 50000000); // $0.50
    });

    it("Should successfully liquidate a user", async function () {
      const stbAmount = ethers.parseEther("100");

      const [liquidatable] = await protocolEngine.checkLiquidatable(user1.address);
      expect(liquidatable).to.be.true;

      const [collateralToSeize] = await protocolEngine.calculateLiquidationAmounts(
        user1.address,
        await mockUSDC.getAddress(),
        stbAmount
      );

      // Get balances before
      const liquidatorSTBBefore = await stbToken.balanceOf(liquidator.address);
      const liquidatorUSDCBefore = await mockUSDC.balanceOf(liquidator.address);
      const userSTBBefore = await stbToken.balanceOf(user1.address);
      const userUSDCBefore = await vault.getUserCollateralBalance(user1.address, await mockUSDC.getAddress());

      // Execute liquidation
      await protocolEngine.connect(liquidator).liquidate(
        user1.address,
        await mockUSDC.getAddress(),
        stbAmount
      );

      // Verify balances
      const liquidatorSTBAfter = await stbToken.balanceOf(liquidator.address);
      const liquidatorUSDCAfter = await mockUSDC.balanceOf(liquidator.address);
      const userSTBAfter = await stbToken.balanceOf(user1.address);
      const userUSDCAfter = await vault.getUserCollateralBalance(user1.address, await mockUSDC.getAddress());

      // Liquidator paid STB (burned)
      expect(liquidatorSTBAfter).to.equal(liquidatorSTBBefore - stbAmount);
      // Liquidator received collateral with bonus
      expect(liquidatorUSDCAfter).to.equal(liquidatorUSDCBefore + collateralToSeize);
      // User's STB balance unchanged (debt is reduced by burning liquidator's STB)
      expect(userSTBAfter).to.equal(userSTBBefore);
      // User's collateral reduced
      expect(userUSDCAfter).to.equal(userUSDCBefore - collateralToSeize);
    });

    it("Should reject liquidation of non-liquidatable user", async function () {
      // Restore price to make user healthy
      await oracle.setPrice(await mockUSDC.getAddress(), 100000000); // $1.00

      await expect(
        protocolEngine.connect(liquidator).liquidate(
          user1.address,
          await mockUSDC.getAddress(),
          ethers.parseEther("100")
        )
      ).to.be.revertedWith("ProtocolEngine: user not liquidatable");
    });

    it("Should reject self-liquidation", async function () {
      await expect(
        protocolEngine.connect(user1).liquidate(
          user1.address,
          await mockUSDC.getAddress(),
          ethers.parseEther("100")
        )
      ).to.be.revertedWith("ProtocolEngine: cannot liquidate yourself");
    });

    it("Should reject liquidation with unsupported collateral", async function () {
      await expect(
        protocolEngine.connect(liquidator).liquidate(
          user1.address,
          liquidator.address, // unsupported token
          ethers.parseEther("100")
        )
      ).to.be.revertedWith("ProtocolEngine: collateral not supported");
    });

    it("Should emit Liquidation event", async function () {
      const stbAmount = ethers.parseEther("100");
      const [collateralToSeize] = await protocolEngine.calculateLiquidationAmounts(
        user1.address,
        await mockUSDC.getAddress(),
        stbAmount
      );

      await expect(
        protocolEngine.connect(liquidator).liquidate(
          user1.address,
          await mockUSDC.getAddress(),
          stbAmount
        )
      ).to.emit(protocolEngine, "Liquidation")
        .withArgs(user1.address, liquidator.address, stbAmount, collateralToSeize, await mockUSDC.getAddress());
    });
  });

  describe("Liquidation Edge Cases", function () {
    it("Should handle partial liquidation", async function () {
      // User1 mints STB close to threshold
      await protocolEngine.connect(user1).mintSTB(
        await mockUSDC.getAddress(),
        ethers.parseUnits("2000", 6),
        ethers.parseEther("1333")
      );

      // Liquidator gets STB
      await govToken.connect(owner).approve(await protocolEngine.getAddress(), ethers.MaxUint256);
      await mockUSDC.connect(owner).approve(await protocolEngine.getAddress(), ethers.MaxUint256);
      await protocolEngine.connect(owner).mintSTB(
        await mockUSDC.getAddress(),
        ethers.parseUnits("2000", 6),
        ethers.parseEther("1000")
      );
      await stbToken.connect(owner).transfer(liquidator.address, ethers.parseEther("1000"));

      // Simulate price drop
      await oracle.setPrice(await mockUSDC.getAddress(), 50000000);

      // Partial liquidation
      await protocolEngine.connect(liquidator).liquidate(
        user1.address,
        await mockUSDC.getAddress(),
        ethers.parseEther("500")
      );

      const userSTB = await stbToken.balanceOf(user1.address);
      // User's STB balance unchanged during liquidation (liquidator's STB is burned)
      expect(Number(ethers.formatEther(userSTB))).to.be.closeTo(1331, 5);
    });

    it("Should handle multiple liquidations", async function () {
      // User1 mints STB close to threshold
      await protocolEngine.connect(user1).mintSTB(
        await mockUSDC.getAddress(),
        ethers.parseUnits("2000", 6),
        ethers.parseEther("1333")
      );

      // Liquidators get STB
      await govToken.connect(owner).approve(await protocolEngine.getAddress(), ethers.MaxUint256);
      await mockUSDC.connect(owner).approve(await protocolEngine.getAddress(), ethers.MaxUint256);
      await protocolEngine.connect(owner).mintSTB(
        await mockUSDC.getAddress(),
        ethers.parseUnits("3000", 6),
        ethers.parseEther("2000")
      );
      await stbToken.connect(owner).transfer(liquidator.address, ethers.parseEther("1000"));
      await stbToken.connect(owner).transfer(user2.address, ethers.parseEther("1000"));

      // Simulate price drop
      await oracle.setPrice(await mockUSDC.getAddress(), 50000000);

      // First liquidation - 100 STB
      await protocolEngine.connect(liquidator).liquidate(
        user1.address,
        await mockUSDC.getAddress(),
        ethers.parseEther("100")
      );

      // Second liquidation - 100 STB
      await protocolEngine.connect(user2).liquidate(
        user1.address,
        await mockUSDC.getAddress(),
        ethers.parseEther("100")
      );

      // Verify both liquidations succeeded
      const userUSDC = await vault.getUserCollateralBalance(user1.address, await mockUSDC.getAddress());
      // User should have less collateral after two liquidations
      expect(userUSDC).to.be.below(ethers.parseUnits("2000", 6));
    });
  });
});

const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("ProtocolEngine Core — Mint, Redeem, Quota", function () {
  let stbToken, govToken, vault, oracle, protocolEngine;
  let mockUSDC;
  let owner, user1, user2;
  const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";

  beforeEach(async function () {
    [owner, user1, user2] = await ethers.getSigners();

    // Deploy MockUSDC (6 decimals)
    const MockUSDC = await ethers.getContractFactory("MockUSDC");
    mockUSDC = await MockUSDC.deploy();

    // Deploy PriceOracle
    const PriceOracle = await ethers.getContractFactory("PriceOracle");
    oracle = await PriceOracle.deploy(owner.address);

    // Set prices (8 decimals)
    await oracle.setPrice(await mockUSDC.getAddress(), 100000000); // $1.00
    await oracle.setPrice(ZERO_ADDRESS, 200000000000n); // $2000.00

    // Deploy STB
    const STB = await ethers.getContractFactory("STB");
    stbToken = await STB.deploy(owner.address);

    // Deploy GOV (1M initial supply)
    const GOV = await ethers.getContractFactory("GOV");
    govToken = await GOV.deploy(owner.address, ethers.parseEther("1000000"));

    // Deploy CollateralVault
    const CollateralVault = await ethers.getContractFactory("CollateralVault");
    vault = await CollateralVault.deploy(owner.address);

    // Deploy ProtocolEngine (150% collateral ratio)
    const ProtocolEngine = await ethers.getContractFactory("ProtocolEngine");
    protocolEngine = await ProtocolEngine.deploy(
      owner.address,
      await stbToken.getAddress(),
      await govToken.getAddress(),
      await vault.getAddress(),
      await oracle.getAddress(),
      15000
    );

    // Wire contracts together
    await vault.setProtocolEngine(await protocolEngine.getAddress());
    await stbToken.setProtocolEngine(await protocolEngine.getAddress());
    await govToken.setProtocolEngine(await protocolEngine.getAddress());

    // Set STB price in oracle
    await oracle.setPrice(await stbToken.getAddress(), 100000000); // $1.00

    // Add USDC and ETH as supported collateral
    await protocolEngine.addCollateral(await mockUSDC.getAddress());
    await vault.setSupportedCollateral(await mockUSDC.getAddress(), true);
    await protocolEngine.addCollateral(ZERO_ADDRESS);
    await vault.setSupportedCollateral(ZERO_ADDRESS, true);

    // Fund users
    await mockUSDC.mint(user1.address, ethers.parseUnits("100000", 6));
    await mockUSDC.mint(user2.address, ethers.parseUnits("100000", 6));
    await govToken.connect(owner).transfer(user1.address, ethers.parseEther("5000"));
    await govToken.connect(owner).transfer(user2.address, ethers.parseEther("5000"));

    // Approve tokens
    const peAddr = await protocolEngine.getAddress();
    await mockUSDC.connect(user1).approve(peAddr, ethers.MaxUint256);
    await mockUSDC.connect(user2).approve(peAddr, ethers.MaxUint256);
    await govToken.connect(user1).approve(peAddr, ethers.MaxUint256);
    await govToken.connect(user2).approve(peAddr, ethers.MaxUint256);
    await stbToken.connect(user1).approve(peAddr, ethers.MaxUint256);
    await stbToken.connect(user2).approve(peAddr, ethers.MaxUint256);
    await mockUSDC.connect(owner).approve(peAddr, ethers.MaxUint256);
    await govToken.connect(owner).approve(peAddr, ethers.MaxUint256);
    await stbToken.connect(owner).approve(peAddr, ethers.MaxUint256);
  });

  // ======================== Mint Tests ========================
  describe("mintSTB with USDC", function () {
    it("Should mint STB with sufficient collateral and GOV", async function () {
      // 150% ratio: 1500 USDC + 100 GOV -> 1000 STB
      const stbAmount = ethers.parseEther("1000");
      const collateralAmount = ethers.parseUnits("1500", 6);

      const [requiredCollateral, requiredGov] = await protocolEngine.calculateMintAmounts(
        await mockUSDC.getAddress(),
        stbAmount
      );

      const tx = await protocolEngine.connect(user1).mintSTB(
        await mockUSDC.getAddress(),
        collateralAmount,
        stbAmount
      );

      // Fee: 0.3% = 3 STB, so user gets 997 STB
      const expectedMinted = stbAmount - (stbAmount * 30n) / 10000n;

      await expect(tx)
        .to.emit(protocolEngine, "STBMinted")
        .withArgs(user1.address, stbAmount, requiredCollateral, requiredGov, await mockUSDC.getAddress());

      const stbBalance = await stbToken.balanceOf(user1.address);
      expect(stbBalance).to.equal(expectedMinted);
    });

    it("Should reject mint with insufficient collateral", async function () {
      await expect(
        protocolEngine.connect(user1).mintSTB(
          await mockUSDC.getAddress(),
          ethers.parseUnits("100", 6), // Only 100 USDC
          ethers.parseEther("1000")
        )
      ).to.be.revertedWith("ProtocolEngine: insufficient collateral");
    });

    it("Should require additional collateral when minting against existing debt", async function () {
      const stbAmount = ethers.parseEther("1000");

      // First mint: 1000 STB backed by 1500 USDC
      await protocolEngine.connect(user1).mintSTB(
        await mockUSDC.getAddress(),
        ethers.parseUnits("1500", 6),
        stbAmount
      );

      const vaultBefore = await vault.getUserCollateralBalance(
        user1.address,
        await mockUSDC.getAddress()
      );

      // Reusing the existing collateral without depositing anything new must revert
      // (previously this minted unbacked STB and broke protocol solvency)
      await expect(
        protocolEngine.connect(user1).mintSTB(
          await mockUSDC.getAddress(),
          0,
          stbAmount
        )
      ).to.be.revertedWith("ProtocolEngine: insufficient collateral");

      // A second mint of equal size must actually pull the missing collateral so the
      // total position stays >= 150%
      const existingDebt = await protocolEngine.userDebt(user1.address);
      const [totalRequired] = await protocolEngine.calculateMintAmountsForUser(
        user1.address,
        await mockUSDC.getAddress(),
        existingDebt + stbAmount
      );
      const shortfall = totalRequired - vaultBefore;

      await protocolEngine.connect(user1).mintSTB(
        await mockUSDC.getAddress(),
        shortfall,
        stbAmount
      );

      const vaultAfter = await vault.getUserCollateralBalance(
        user1.address,
        await mockUSDC.getAddress()
      );
      expect(vaultAfter).to.equal(totalRequired);
    });

    it("Should reject mint when paused", async function () {
      await protocolEngine.setPaused(true);
      await expect(
        protocolEngine.connect(user1).mintSTB(
          await mockUSDC.getAddress(),
          ethers.parseUnits("1500", 6),
          ethers.parseEther("1000")
        )
      ).to.be.revertedWith("ProtocolEngine: protocol is paused");
    });

    it("Should reject mint from frozen account", async function () {
      await protocolEngine.setAccountFrozen(user1.address, true);
      await expect(
        protocolEngine.connect(user1).mintSTB(
          await mockUSDC.getAddress(),
          ethers.parseUnits("1500", 6),
          ethers.parseEther("1000")
        )
      ).to.be.revertedWith("ProtocolEngine: account is frozen");
    });

    it("Should charge correct minting fee (0.3%)", async function () {
      const stbAmount = ethers.parseEther("1000");
      // treasury defaults to the initial owner, so the full fee accrues to owner
      const ownerBefore = await stbToken.balanceOf(owner.address);

      await protocolEngine.connect(user1).mintSTB(
        await mockUSDC.getAddress(),
        ethers.parseUnits("1500", 6),
        stbAmount
      );

      const ownerAfter = await stbToken.balanceOf(owner.address);
      const expectedFee = (stbAmount * 30n) / 10000n;
      expect(ownerAfter - ownerBefore).to.equal(expectedFee);
    });
  });

  describe("mintSTB with ETH", function () {
    it("Should mint STB with ETH collateral", async function () {
      // ETH at $2000, STB at $1, 150% ratio
      // For 100 STB: need $150 worth of ETH = 0.075 ETH
      const stbAmount = ethers.parseEther("100");
      const [requiredETH] = await protocolEngine.calculateMintAmounts(ZERO_ADDRESS, stbAmount);
      // requiredETH should be 0.075 ETH = 75000000000000000 wei
      expect(requiredETH).to.equal(ethers.parseEther("0.075"));

      await protocolEngine.connect(user1).mintSTB(
        ZERO_ADDRESS,
        requiredETH,
        stbAmount,
        { value: requiredETH }
      );

      const stbBalance = await stbToken.balanceOf(user1.address);
      expect(stbBalance).to.be.gt(0);
    });

    it("Should refund excess ETH", async function () {
      const stbAmount = ethers.parseEther("100");
      const [requiredETH] = await protocolEngine.calculateMintAmounts(ZERO_ADDRESS, stbAmount);
      const excessETH = ethers.parseEther("1");

      const balanceBefore = await ethers.provider.getBalance(user1.address);
      const tx = await protocolEngine.connect(user1).mintSTB(
        ZERO_ADDRESS,
        requiredETH + excessETH,
        stbAmount,
        { value: requiredETH + excessETH }
      );
      const receipt = await tx.wait();
      const gasCost = receipt.gasUsed * receipt.gasPrice;
      const balanceAfter = await ethers.provider.getBalance(user1.address);

      // User should have received refund of excess ETH (minus gas)
      const netChange = balanceBefore - balanceAfter;
      expect(netChange).to.be.closeTo(
        requiredETH + gasCost,
        ethers.parseEther("0.01") // Allow some margin for gas estimation
      );
    });
  });

  // ======================== Redeem Tests ========================
  describe("redeemSTB", function () {
    beforeEach(async function () {
      // User1 mints 1000 STB with USDC
      await protocolEngine.connect(user1).mintSTB(
        await mockUSDC.getAddress(),
        ethers.parseUnits("1500", 6),
        ethers.parseEther("1000")
      );
    });

    it("Should redeem STB and receive collateral + GOV back", async function () {
      const stbAmount = ethers.parseEther("100");
      const usdcBefore = await mockUSDC.balanceOf(user1.address);
      const govBefore = await govToken.balanceOf(user1.address);
      const stbBefore = await stbToken.balanceOf(user1.address);

      const [collateralToReturn, govToReturn] = await protocolEngine.calculateRedeemAmounts(
        await mockUSDC.getAddress(),
        stbAmount
      );

      await protocolEngine.connect(user1).redeemSTB(
        await mockUSDC.getAddress(),
        stbAmount
      );

      // Fee: 0.45% = 0.45 STB, burned = 99.55 STB
      const fee = (stbAmount * 45n) / 10000n;
      const usdcAfter = await mockUSDC.balanceOf(user1.address);
      const govAfter = await govToken.balanceOf(user1.address);
      const stbAfter = await stbToken.balanceOf(user1.address);

      expect(usdcAfter - usdcBefore).to.equal(collateralToReturn);
      expect(govAfter - govBefore).to.equal(govToReturn);
      // 99.55 STB burned + 0.45 STB transferred to fee collector
      expect(stbBefore - stbAfter).to.equal(stbAmount);
    });

    it("Should reject redeem with insufficient STB balance", async function () {
      await expect(
        protocolEngine.connect(user2).redeemSTB(
          await mockUSDC.getAddress(),
          ethers.parseEther("10")
        )
      ).to.be.revertedWith("ProtocolEngine: insufficient STB balance");
    });

    it("Should reject redeem when paused", async function () {
      await protocolEngine.setPaused(true);
      await expect(
        protocolEngine.connect(user1).redeemSTB(
          await mockUSDC.getAddress(),
          ethers.parseEther("100")
        )
      ).to.be.revertedWith("ProtocolEngine: protocol is paused");
    });
  });

  // ======================== Quota Tests ========================
  describe("Minting Quota", function () {
    it("Should enforce GOV-based mint quota", async function () {
      // User2 has 5000 GOV, quotaRatio = 10
      // Max mint = 5000 * 10 = 50000 STB
      await expect(
        protocolEngine.connect(user2).mintSTB(
          await mockUSDC.getAddress(),
          ethers.parseUnits("100000", 6), // More than needed
          ethers.parseEther("50001") // 1 STB over quota
        )
      ).to.be.revertedWith("ProtocolEngine: exceeds mint quota");
    });

    it("Should allow mint within quota", async function () {
      // User2 has 5000 GOV, quotaRatio = 10, can mint up to 50000 STB
      await protocolEngine.connect(user2).mintSTB(
        await mockUSDC.getAddress(),
        ethers.parseUnits("10000", 6),
        ethers.parseEther("5000") // Well within quota
      );

      const stbBalance = await stbToken.balanceOf(user2.address);
      expect(stbBalance).to.be.gt(0);
    });

    it("Should allow governance to change quota ratio", async function () {
      await protocolEngine.setGovernor(owner.address);
      await protocolEngine.setQuotaRatio(20); // 1 GOV = 20 STB

      expect(await protocolEngine.quotaRatio()).to.equal(20);
    });

    it("Should reject setting zero quota ratio", async function () {
      await protocolEngine.setGovernor(owner.address);
      await expect(
        protocolEngine.setQuotaRatio(0)
      ).to.be.revertedWith("ProtocolEngine: quota ratio must be positive");
    });
  });

  // ======================== Collateral Ratio Tests ========================
  describe("Collateral Ratio Management", function () {
    it("Should start with correct initial ratio", async function () {
      expect(await protocolEngine.collateralRatio()).to.equal(15000); // 150%
    });

    it("Should allow governance to adjust collateral ratio", async function () {
      await protocolEngine.setGovernor(owner.address);

      await protocolEngine.increaseCollateralRatio();
      expect(await protocolEngine.collateralRatio()).to.equal(15025); // +0.25%

      await protocolEngine.decreaseCollateralRatio();
      expect(await protocolEngine.collateralRatio()).to.equal(15000); // back to 150%
    });

    it("Should not allow non-governance to adjust ratio", async function () {
      await expect(
        protocolEngine.connect(user1).increaseCollateralRatio()
      ).to.be.revertedWith("ProtocolEngine: caller is not the governor");
    });
  });

  // ======================== Fee Tests ========================
  describe("Fee Management", function () {
    it("Should set correct initial fees", async function () {
      expect(await protocolEngine.mintingFee()).to.equal(30);
      expect(await protocolEngine.redemptionFee()).to.equal(45);
    });

    it("Should allow governance to update fees", async function () {
      await protocolEngine.setGovernor(owner.address);
      await protocolEngine.setFees(50, 75);

      expect(await protocolEngine.mintingFee()).to.equal(50);
      expect(await protocolEngine.redemptionFee()).to.equal(75);
    });

    it("Should reject fees above 500 (5%)", async function () {
      await protocolEngine.setGovernor(owner.address);
      await expect(
        protocolEngine.setFees(501, 100)
      ).to.be.revertedWith("ProtocolEngine: minting fee too high");
    });
  });

  // ======================== Edge Cases ========================
  describe("Edge Cases", function () {
    it("Should reject mint with zero STB amount", async function () {
      await expect(
        protocolEngine.connect(user1).mintSTB(
          await mockUSDC.getAddress(),
          ethers.parseUnits("1500", 6),
          0
        )
      ).to.be.revertedWith("ProtocolEngine: STB amount must be greater than 0");
    });

    it("Should reject redeem with zero STB amount", async function () {
      await expect(
        protocolEngine.connect(user1).redeemSTB(
          await mockUSDC.getAddress(),
          0
        )
      ).to.be.revertedWith("ProtocolEngine: STB amount must be greater than 0");
    });

    it("Should reject unsupported collateral for mint", async function () {
      // Deploy a random token not added as collateral, but with a price in oracle
      const RandomToken = await ethers.getContractFactory("MockUSDC");
      const random = await RandomToken.deploy();
      const randomAddr = await random.getAddress();

      await oracle.setPrice(randomAddr, 100000000); // $1.00
      await random.mint(user1.address, ethers.parseUnits("1000", 6));
      await random.connect(user1).approve(await protocolEngine.getAddress(), ethers.MaxUint256);

      await expect(
        protocolEngine.connect(user1).mintSTB(
          randomAddr,
          ethers.parseUnits("1000", 6),
          ethers.parseEther("100")
        )
      ).to.be.revertedWith("ProtocolEngine: collateral not supported");
    });

    it("Should correctly return user collateral balance from vault", async function () {
      await protocolEngine.connect(user1).mintSTB(
        await mockUSDC.getAddress(),
        ethers.parseUnits("1500", 6),
        ethers.parseEther("1000")
      );

      const balance = await vault.getUserCollateralBalance(
        user1.address,
        await mockUSDC.getAddress()
      );
      expect(balance).to.be.gt(0);
    });
  });
});

const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("CollateralVault", function () {
  let vault, mockUSDC;
  let owner, protocolEngine, user1;
  const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";

  beforeEach(async function () {
    [owner, protocolEngine, user1] = await ethers.getSigners();

    const MockUSDC = await ethers.getContractFactory("MockUSDC");
    mockUSDC = await MockUSDC.deploy();

    const CollateralVault = await ethers.getContractFactory("CollateralVault");
    vault = await CollateralVault.deploy(owner.address);

    await vault.setSupportedCollateral(await mockUSDC.getAddress(), true);
    await vault.setSupportedCollateral(ZERO_ADDRESS, true);
    await vault.setProtocolEngine(protocolEngine.address);

    await mockUSDC.mint(protocolEngine.address, ethers.parseUnits("100000", 6));
    await mockUSDC.mint(user1.address, ethers.parseUnits("100000", 6));
    await mockUSDC.connect(protocolEngine).approve(await vault.getAddress(), ethers.MaxUint256);
    await mockUSDC.connect(user1).approve(await vault.getAddress(), ethers.MaxUint256);
  });

  describe("Deployment", function () {
    it("Should set the correct owner", async function () {
      expect(await vault.owner()).to.equal(owner.address);
    });

    it("Should have empty initial balances", async function () {
      expect(await vault.getUserCollateralBalance(user1.address, await mockUSDC.getAddress())).to.equal(0);
      expect(await vault.getTotalCollateralBalance(await mockUSDC.getAddress())).to.equal(0);
    });
  });

  describe("Access Control", function () {
    it("Should allow owner to set ProtocolEngine", async function () {
      await vault.setProtocolEngine(user1.address);
      expect(await vault.protocolEngine()).to.equal(user1.address);
    });

    it("Should reject non-owner setting ProtocolEngine", async function () {
      await expect(
        vault.connect(user1).setProtocolEngine(user1.address)
      ).to.be.revertedWithCustomError(vault, "OwnableUnauthorizedAccount");
    });

    it("Should reject non-ProtocolEngine deposits", async function () {
      await expect(
        vault.depositCollateral(user1.address, await mockUSDC.getAddress(), 100)
      ).to.be.revertedWith("CollateralVault: caller is not the protocol engine");
    });

    it("Should reject non-ProtocolEngine withdrawals", async function () {
      await expect(
        vault.withdrawCollateral(user1.address, await mockUSDC.getAddress(), 100)
      ).to.be.revertedWith("CollateralVault: caller is not the protocol engine");
    });
  });

  describe("Collateral Management", function () {
    it("Should support and unsupport collateral", async function () {
      const newToken = user1.address;
      await vault.setSupportedCollateral(newToken, true);
      expect(await vault.supportedCollaterals(newToken)).to.equal(true);

      await vault.setSupportedCollateral(newToken, false);
      expect(await vault.supportedCollaterals(newToken)).to.equal(false);
    });
  });

  describe("ProtocolEngine Deposits & Withdrawals (ERC20)", function () {
    const depositAmount = 1000n;

    beforeEach(async function () {
      await mockUSDC.connect(protocolEngine).transfer(await vault.getAddress(), ethers.parseUnits("10000", 6));
      await vault.connect(protocolEngine).depositCollateral(
        user1.address,
        await mockUSDC.getAddress(),
        ethers.parseUnits(String(depositAmount), 6)
      );
    });

    it("Should record user collateral balance after deposit", async function () {
      const balance = await vault.getUserCollateralBalance(user1.address, await mockUSDC.getAddress());
      expect(balance).to.equal(ethers.parseUnits(String(depositAmount), 6));
    });

    it("Should update total balances after deposit", async function () {
      expect(await vault.totalCollateralBalances(await mockUSDC.getAddress()))
        .to.equal(ethers.parseUnits(String(depositAmount), 6));
      expect(await vault.totalUserCollateralBalances(await mockUSDC.getAddress()))
        .to.equal(ethers.parseUnits(String(depositAmount), 6));
    });

    it("Should allow ProtocolEngine to withdraw collateral", async function () {
      const withdrawAmount = ethers.parseUnits("400", 6);
      await vault.connect(protocolEngine).withdrawCollateral(
        user1.address,
        await mockUSDC.getAddress(),
        withdrawAmount
      );

      expect(await vault.getUserCollateralBalance(user1.address, await mockUSDC.getAddress()))
        .to.equal(ethers.parseUnits(String(depositAmount - 400n), 6));
    });

    it("Should reject withdrawal exceeding balance", async function () {
      await expect(
        vault.connect(protocolEngine).withdrawCollateral(
          user1.address,
          await mockUSDC.getAddress(),
          ethers.parseUnits(String(depositAmount + 1n), 6)
        )
      ).to.be.revertedWith("CollateralVault: insufficient balance");
    });
  });

  describe("ETH Collateral", function () {
    const ethAmount = ethers.parseEther("2");

    it("Should accept ETH deposit via ProtocolEngine", async function () {
      await vault.connect(protocolEngine).depositETH(user1.address, { value: ethAmount });

      expect(await vault.getUserCollateralBalance(user1.address, ZERO_ADDRESS)).to.equal(ethAmount);
      expect(await vault.totalCollateralBalances(ZERO_ADDRESS)).to.equal(ethAmount);
    });

    it("Should allow ProtocolEngine to withdraw ETH", async function () {
      await vault.connect(protocolEngine).depositETH(user1.address, { value: ethAmount });
      const withdrawAmount = ethers.parseEther("1");

      await expect(
        vault.connect(protocolEngine).withdrawETH(user1.address, withdrawAmount)
      ).to.changeEtherBalance(protocolEngine, withdrawAmount);

      expect(await vault.getUserCollateralBalance(user1.address, ZERO_ADDRESS))
        .to.equal(ethAmount - withdrawAmount);
    });

    it("Should reject ETH withdrawal exceeding balance", async function () {
      await vault.connect(protocolEngine).depositETH(user1.address, { value: ethAmount });
      await expect(
        vault.connect(protocolEngine).withdrawETH(user1.address, ethers.parseEther("3"))
      ).to.be.revertedWith("CollateralVault: insufficient balance");
    });
  });

  describe("Owner Treasury Management", function () {
    it("Should allow owner to deposit collateral to treasury", async function () {
      await mockUSDC.connect(owner).approve(await vault.getAddress(), ethers.MaxUint256);
      await vault.ownerDepositCollateral(await mockUSDC.getAddress(), ethers.parseUnits("500", 6));

      expect(await vault.totalCollateralBalances(await mockUSDC.getAddress()))
        .to.equal(ethers.parseUnits("500", 6));
    });

    it("Should prevent owner withdrawal exceeding owner deposit", async function () {
      // First deposit as ProtocolEngine for a user
      await vault.connect(protocolEngine).depositCollateral(
        user1.address, await mockUSDC.getAddress(), ethers.parseUnits("1000", 6)
      );
      // Then owner deposits treasury funds
      await mockUSDC.connect(owner).approve(await vault.getAddress(), ethers.MaxUint256);
      await vault.ownerDepositCollateral(await mockUSDC.getAddress(), ethers.parseUnits("500", 6));
      // Total = 1500, user = 1000

      // Try to withdraw more than treasury portion
      await expect(
        vault.ownerWithdrawCollateral(await mockUSDC.getAddress(), ethers.parseUnits("600", 6))
      ).to.be.revertedWith("CollateralVault: exceeds owner deposited amount");
    });

    it("Should allow owner to deposit and withdraw ETH", async function () {
      await vault.ownerDepositETH({ value: ethers.parseEther("5") });
      expect(await vault.totalCollateralBalances(ZERO_ADDRESS)).to.equal(ethers.parseEther("5"));

      await vault.ownerWithdrawETH(ethers.parseEther("3"));
      expect(await vault.totalCollateralBalances(ZERO_ADDRESS)).to.equal(ethers.parseEther("2"));
    });
  });

  describe("Events", function () {
    it("Should emit CollateralDeposited on deposit", async function () {
      await expect(
        vault.connect(protocolEngine).depositCollateral(user1.address, await mockUSDC.getAddress(), 100)
      ).to.emit(vault, "CollateralDeposited").withArgs(user1.address, await mockUSDC.getAddress(), 100);
    });

    it("Should emit CollateralWithdrawn on withdrawal", async function () {
      // Transfer tokens to vault first (depositCollateral only updates mappings)
      await mockUSDC.connect(protocolEngine).transfer(await vault.getAddress(), 100);
      await vault.connect(protocolEngine).depositCollateral(user1.address, await mockUSDC.getAddress(), 100);
      await expect(
        vault.connect(protocolEngine).withdrawCollateral(user1.address, await mockUSDC.getAddress(), 50)
      ).to.emit(vault, "CollateralWithdrawn").withArgs(user1.address, await mockUSDC.getAddress(), 50);
    });
  });
});

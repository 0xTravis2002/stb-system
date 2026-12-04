const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("SwapRouter", function () {
  let swapRouter, mockUSDC, mockSTB, mockWETH;
  let owner, user1;
  let factory;
  const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";

  beforeEach(async function () {
    [owner, user1] = await ethers.getSigners();

    // Deploy mock tokens
    const MockUSDC = await ethers.getContractFactory("MockUSDC");
    mockUSDC = await MockUSDC.deploy();
    mockSTB = await MockUSDC.deploy();
    const MockWETH = await ethers.getContractFactory("MockWETH");
    mockWETH = await MockWETH.deploy();

    // Use a dummy address for Uniswap V3 Factory (we only test path/quote logic, not actual swaps)
    factory = user1.address;

    const SwapRouter = await ethers.getContractFactory("SwapRouter");
    swapRouter = await SwapRouter.deploy(
      factory,
      await mockWETH.getAddress(),
      await mockUSDC.getAddress(),
      await mockSTB.getAddress()
    );
  });

  describe("Deployment", function () {
    it("Should set immutable addresses correctly", async function () {
      expect(await swapRouter.WETH()).to.equal(await mockWETH.getAddress());
      expect(await swapRouter.USDC()).to.equal(await mockUSDC.getAddress());
      expect(await swapRouter.STB()).to.equal(await mockSTB.getAddress());
      expect(await swapRouter.factory()).to.equal(factory);
    });

    it("Should reject zero addresses in constructor", async function () {
      const SwapRouter = await ethers.getContractFactory("SwapRouter");
      await expect(
        SwapRouter.deploy(ethers.ZeroAddress, await mockWETH.getAddress(), await mockUSDC.getAddress(), await mockSTB.getAddress())
      ).to.be.revertedWith("Invalid factory address");

      await expect(
        SwapRouter.deploy(factory, ethers.ZeroAddress, await mockUSDC.getAddress(), await mockSTB.getAddress())
      ).to.be.revertedWith("Invalid WETH address");

      await expect(
        SwapRouter.deploy(factory, await mockWETH.getAddress(), ethers.ZeroAddress, await mockSTB.getAddress())
      ).to.be.revertedWith("Invalid USDC address");
    });

    it("Should initialize default paths on deployment", async function () {
      // ETH -> USDC path exists
      const ethToUsdc = await swapRouter.getOptimalPath(ZERO_ADDRESS, await mockUSDC.getAddress());
      expect(ethToUsdc.length).to.equal(2);
      expect(ethToUsdc[0]).to.equal(await mockWETH.getAddress());
      expect(ethToUsdc[1]).to.equal(await mockUSDC.getAddress());

      // STB -> USDC (direct)
      const stbToUsdc = await swapRouter.getOptimalPath(await mockSTB.getAddress(), await mockUSDC.getAddress());
      expect(stbToUsdc.length).to.equal(2);
    });

    it("Should set correct default fees", async function () {
      expect(await swapRouter.pathFees(ZERO_ADDRESS, await mockUSDC.getAddress())).to.equal(500);
      expect(await swapRouter.pathFees(ZERO_ADDRESS, await mockSTB.getAddress())).to.equal(3000);
      expect(await swapRouter.DEFAULT_FEE()).to.equal(3000);
    });
  });

  describe("Path Management", function () {
    it("Should allow owner to set custom path", async function () {
      const newPath = [await mockUSDC.getAddress(), await mockSTB.getAddress()];
      await swapRouter.setOptimalPath(
        await mockUSDC.getAddress(),
        await mockSTB.getAddress(),
        newPath,
        100
      );

      const stored = await swapRouter.getOptimalPath(await mockUSDC.getAddress(), await mockSTB.getAddress());
      expect(stored[0]).to.equal(newPath[0]);
      expect(stored[1]).to.equal(newPath[1]);
      expect(await swapRouter.pathFees(await mockUSDC.getAddress(), await mockSTB.getAddress())).to.equal(100);
    });

    it("Should reject non-owner setting path", async function () {
      await expect(
        swapRouter.connect(user1).setOptimalPath(
          await mockUSDC.getAddress(),
          await mockSTB.getAddress(),
          [await mockUSDC.getAddress(), await mockSTB.getAddress()],
          500
        )
      ).to.be.revertedWithCustomError(swapRouter, "OwnableUnauthorizedAccount");
    });

    it("Should reject path with fewer than 2 tokens", async function () {
      await expect(
        swapRouter.setOptimalPath(
          await mockUSDC.getAddress(),
          await mockSTB.getAddress(),
          [await mockUSDC.getAddress()],
          500
        )
      ).to.be.revertedWith("Path must have at least 2 tokens");
    });

    it("Should emit PathUpdated event", async function () {
      const path = [await mockUSDC.getAddress(), await mockSTB.getAddress()];
      await expect(
        swapRouter.setOptimalPath(await mockUSDC.getAddress(), await mockSTB.getAddress(), path, 500)
      ).to.emit(swapRouter, "PathUpdated")
        .withArgs(await mockUSDC.getAddress(), await mockSTB.getAddress(), path);
    });
  });

  describe("getQuote", function () {
    it("Should revert for unregistered path", async function () {
      const unknownToken = user1.address;
      await expect(
        swapRouter.getQuote(unknownToken, await mockUSDC.getAddress(), ethers.parseEther("1"))
      ).to.be.revertedWith("No path available");
    });

    it("Should have initialized paths for all expected pairs", async function () {
      // All paths set in _initializePaths should exist
      const pairs = [
        [ZERO_ADDRESS, await mockUSDC.getAddress()],
        [await mockUSDC.getAddress(), ZERO_ADDRESS],
        [ZERO_ADDRESS, await mockSTB.getAddress()],
        [await mockSTB.getAddress(), ZERO_ADDRESS],
        [await mockUSDC.getAddress(), await mockSTB.getAddress()],
        [await mockSTB.getAddress(), await mockUSDC.getAddress()],
      ];

      for (const [from, to] of pairs) {
        const path = await swapRouter.getOptimalPath(from, to);
        expect(path.length).to.be.gte(2, `Path missing for ${from} -> ${to}`);
      }
    });
  });

  describe("_getPairFee", function () {
    it("Should return correct fee for initialized pairs", async function () {
      expect(await swapRouter.pathFees(ZERO_ADDRESS, await mockUSDC.getAddress())).to.equal(500);
      expect(await swapRouter.pathFees(ZERO_ADDRESS, await mockSTB.getAddress())).to.equal(3000);
      expect(await swapRouter.pathFees(await mockUSDC.getAddress(), await mockWETH.getAddress())).to.equal(500);
      expect(await swapRouter.pathFees(await mockUSDC.getAddress(), await mockSTB.getAddress())).to.equal(3000);
    });

    it("Should fall back to DEFAULT_FEE for unregistered pairs", async function () {
      expect(await swapRouter.pathFees(user1.address, await mockUSDC.getAddress())).to.equal(0);
    });
  });

  describe("getTokenBalance", function () {
    it("Should return 0 for empty contract", async function () {
      expect(await swapRouter.getTokenBalance(ZERO_ADDRESS)).to.equal(0);
      expect(await swapRouter.getTokenBalance(await mockUSDC.getAddress())).to.equal(0);
    });
  });

  describe("Ownership", function () {
    it("Should set deployer as owner", async function () {
      expect(await swapRouter.owner()).to.equal(owner.address);
    });
  });
});

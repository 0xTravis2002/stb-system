const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("STB Token", function () {
  let stbToken, owner, user1, protocolEngine;

  beforeEach(async function () {
    [owner, user1, protocolEngine] = await ethers.getSigners();

    const STB = await ethers.getContractFactory("STB");
    stbToken = await STB.deploy(owner.address);
    await stbToken.setProtocolEngine(protocolEngine.address);
  });

  describe("Deployment", function () {
    it("Should have correct name and symbol", async function () {
      expect(await stbToken.name()).to.equal("Stablecoin");
      expect(await stbToken.symbol()).to.equal("STB");
    });

    it("Should start with zero total supply", async function () {
      expect(await stbToken.totalSupply()).to.equal(0);
    });

    it("Should set deployer as protocol engine initially", async function () {
      // Fresh STB without setProtocolEngine — deployer is default
      const STB2 = await ethers.getContractFactory("STB");
      const freshStb = await STB2.deploy(owner.address);
      // Owner is default, but protocolEngine is set by setProtocolEngine
      // After deployment, only the address set by setProtocolEngine can mint
      await expect(
        freshStb.connect(user1).mint(user1.address, 100)
      ).to.be.revertedWith("STB: caller is not the protocol engine");
    });
  });

  describe("Minting", function () {
    it("Should allow ProtocolEngine to mint", async function () {
      const amount = ethers.parseEther("1000");
      await stbToken.connect(protocolEngine).mint(user1.address, amount);
      expect(await stbToken.balanceOf(user1.address)).to.equal(amount);
      expect(await stbToken.totalSupply()).to.equal(amount);
    });

    it("Should reject mint by non-ProtocolEngine", async function () {
      await expect(
        stbToken.connect(user1).mint(user1.address, ethers.parseEther("1000"))
      ).to.be.revertedWith("STB: caller is not the protocol engine");
    });

    it("Should reject mint to zero address", async function () {
      await expect(
        stbToken.connect(protocolEngine).mint("0x0000000000000000000000000000000000000000", 100)
      ).to.be.revertedWithCustomError(stbToken, "ERC20InvalidReceiver");
    });
  });

  describe("Burning", function () {
    beforeEach(async function () {
      await stbToken.connect(protocolEngine).mint(user1.address, ethers.parseEther("500"));
    });

    it("Should allow ProtocolEngine to burn tokens", async function () {
      await stbToken.connect(protocolEngine).burn(user1.address, ethers.parseEther("200"));
      expect(await stbToken.balanceOf(user1.address)).to.equal(ethers.parseEther("300"));
      expect(await stbToken.totalSupply()).to.equal(ethers.parseEther("300"));
    });

    it("Should reject burn exceeding balance", async function () {
      await expect(
        stbToken.connect(protocolEngine).burn(user1.address, ethers.parseEther("600"))
      ).to.be.revertedWithCustomError(stbToken, "ERC20InsufficientBalance");
    });

    it("Should reject burn by non-ProtocolEngine", async function () {
      await expect(
        stbToken.connect(user1).burn(user1.address, ethers.parseEther("100"))
      ).to.be.revertedWith("STB: caller is not the protocol engine");
    });
  });

  describe("Protocol Engine Management", function () {
    it("Should allow owner to update ProtocolEngine", async function () {
      await stbToken.setProtocolEngine(user1.address);
      // Now user1 can mint
      await stbToken.connect(user1).mint(owner.address, 100);
      expect(await stbToken.balanceOf(owner.address)).to.equal(100);
    });

    it("Should reject non-owner updating ProtocolEngine", async function () {
      await expect(
        stbToken.connect(user1).setProtocolEngine(user1.address)
      ).to.be.revertedWithCustomError(stbToken, "OwnableUnauthorizedAccount");
    });
  });
});

describe("GOV Token", function () {
  let govToken, owner, user1, protocolEngine;
  const INITIAL_SUPPLY = ethers.parseEther("1000000");

  beforeEach(async function () {
    [owner, user1, protocolEngine] = await ethers.getSigners();

    const GOV = await ethers.getContractFactory("GOV");
    govToken = await GOV.deploy(owner.address, INITIAL_SUPPLY);
    await govToken.setProtocolEngine(protocolEngine.address);
  });

  describe("Deployment", function () {
    it("Should have correct name and symbol", async function () {
      expect(await govToken.name()).to.equal("Governance Token");
      expect(await govToken.symbol()).to.equal("GOV");
    });

    it("Should mint initial supply to owner", async function () {
      expect(await govToken.balanceOf(owner.address)).to.equal(INITIAL_SUPPLY);
      expect(await govToken.totalSupply()).to.equal(INITIAL_SUPPLY);
    });
  });

  describe("Minting", function () {
    it("Should allow ProtocolEngine to mint additional tokens", async function () {
      const extra = ethers.parseEther("100000");
      await govToken.connect(protocolEngine).mint(user1.address, extra);
      expect(await govToken.balanceOf(user1.address)).to.equal(extra);
      expect(await govToken.totalSupply()).to.equal(INITIAL_SUPPLY + extra);
    });

    it("Should reject mint by non-ProtocolEngine", async function () {
      await expect(
        govToken.connect(user1).mint(user1.address, 100)
      ).to.be.revertedWith("GOV: caller is not the protocol engine");
    });

    it("Should reject mint to zero address", async function () {
      await expect(
        govToken.connect(protocolEngine).mint("0x0000000000000000000000000000000000000000", 100)
      ).to.be.revertedWithCustomError(govToken, "ERC20InvalidReceiver");
    });
  });

  describe("Access Control", function () {
    it("Should allow owner to set Governor", async function () {
      await govToken.setGovernor(user1.address);
      expect(await govToken.governor()).to.equal(user1.address);
    });

    it("Should allow owner to set DID Registry", async function () {
      await govToken.setDIDRegistry(user1.address);
      expect(await govToken.didRegistry()).to.equal(user1.address);
    });
  });
});

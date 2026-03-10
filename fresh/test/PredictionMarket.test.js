const { expect } = require("chai");
const { ethers } = require("hardhat");
const { time } = require("@nomicfoundation/hardhat-network-helpers");

describe("PredictionMarket", function () {
  let market, owner, alice, bob, charlie, resolver;
  const ONE_HOUR = 3600, ONE_DAY = 86400;
  const E1 = ethers.parseEther("1"), E05 = ethers.parseEther("0.5"), E2 = ethers.parseEther("2");

  beforeEach(async () => {
    [owner, alice, bob, charlie, resolver] = await ethers.getSigners();
    const F = await ethers.getContractFactory("PredictionMarket");
    market = await F.deploy();
  });

  describe("Market Creation", () => {
    it("creates with correct data", async () => {
      await market.createMarket("Will BTC reach $100k?", "crypto", ONE_DAY, "");
      const m = await market.getMarket(1);
      expect(m.question).to.equal("Will BTC reach $100k?");
      expect(m.category).to.equal("crypto");
      expect(m.resolved).to.be.false;
    });
    it("increments marketCount", async () => {
      await market.createMarket("Q1?", "crypto", ONE_DAY, "");
      await market.createMarket("Q2?", "sports", ONE_DAY, "");
      expect(await market.marketCount()).to.equal(2n);
    });
    it("rejects empty question", async () => {
      await expect(market.createMarket("","crypto",ONE_DAY,"")).to.be.revertedWith("BitPredict: empty question");
    });
    it("rejects duration < 1h", async () => {
      await expect(market.createMarket("Q?","crypto",3599,"")).to.be.revertedWith("BitPredict: min 1 hour");
    });
    it("rejects duration > 30d", async () => {
      await expect(market.createMarket("Q?","crypto",30*ONE_DAY+1,"")).to.be.revertedWith("BitPredict: max 30 days");
    });
  });

  describe("Betting", () => {
    beforeEach(async () => { await market.createMarket("Test?","crypto",ONE_DAY,""); });
    it("accepts YES bet", async () => {
      await market.connect(alice).betYes(1, { value: E1 });
      const m = await market.getMarket(1);
      expect(m.yesPool).to.equal(E1);
      expect(await market.totalVolume()).to.equal(E1);
    });
    it("accepts NO bet", async () => {
      await market.connect(bob).betNo(1, { value: E2 });
      const m = await market.getMarket(1);
      expect(m.noPool).to.equal(E2);
    });
    it("accumulates multiple YES bets", async () => {
      await market.connect(alice).betYes(1, { value: E1 });
      await market.connect(alice).betYes(1, { value: E1 });
      const b = await market.getUserBet(1, alice.address);
      expect(b.yesAmount).to.equal(E2);
    });
    it("tracks user bet IDs without duplicates", async () => {
      await market.connect(alice).betYes(1, { value: E1 });
      await market.connect(alice).betNo (1, { value: E05 });
      expect((await market.getUserBetIds(alice.address)).length).to.equal(1);
    });
    it("rejects zero bet", async () => {
      await expect(market.connect(alice).betYes(1, { value: 0 })).to.be.revertedWith("BitPredict: zero bet");
    });
    it("rejects bet after end", async () => {
      await time.increase(ONE_DAY+1);
      await expect(market.connect(alice).betYes(1,{value:E1})).to.be.revertedWith("BitPredict: market ended");
    });
  });

  describe("Odds", () => {
    beforeEach(async () => { await market.createMarket("Test?","crypto",ONE_DAY,""); });
    it("defaults to 50/50", async () => {
      const [y,n] = await market.getOdds(1);
      expect(y).to.equal(5000n); expect(n).to.equal(5000n);
    });
    it("calculates 75/25 correctly", async () => {
      await market.connect(alice).betYes(1,{value:ethers.parseEther("3")});
      await market.connect(bob  ).betNo (1,{value:ethers.parseEther("1")});
      const [y,n] = await market.getOdds(1);
      expect(y).to.equal(7500n); expect(n).to.equal(2500n);
    });
  });

  describe("Resolution & Claiming", () => {
    beforeEach(async () => {
      await market.createMarket("Q?","crypto",ONE_HOUR,"");
      await market.connect(alice).betYes(1, { value: E1 });
      await market.connect(bob  ).betNo (1, { value: E1 });
      await time.increase(ONE_HOUR+1);
    });
    it("owner can resolve YES", async () => {
      await market.resolveMarket(1,true);
      const m = await market.getMarket(1);
      expect(m.resolved).to.be.true; expect(m.outcome).to.be.true;
    });
    it("trusted resolver can resolve", async () => {
      await market.addResolver(resolver.address);
      await market.connect(resolver).resolveMarket(1,false);
      expect((await market.getMarket(1)).resolved).to.be.true;
    });
    it("rejects non-resolver", async () => {
      await expect(market.connect(alice).resolveMarket(1,true)).to.be.revertedWith("BitPredict: not resolver");
    });
    it("rejects resolve before end", async () => {
      await market.createMarket("Future?","crypto",ONE_DAY,"");
      await expect(market.resolveMarket(2,true)).to.be.revertedWith("BitPredict: not ended yet");
    });
    it("YES winner gets correct payout (minus 2%)", async () => {
      await market.resolveMarket(1,true);
      const b = await ethers.provider.getBalance(alice.address);
      const tx = await market.connect(alice).claim(1);
      const rc = await tx.wait();
      const a = await ethers.provider.getBalance(alice.address);
      const net = a - b + rc.gasUsed*rc.gasPrice;
      expect(net).to.be.closeTo(ethers.parseEther("1.96"), ethers.parseEther("0.01"));
    });
    it("loser cannot claim", async () => {
      await market.resolveMarket(1,true);
      await expect(market.connect(bob).claim(1)).to.be.revertedWith("BitPredict: no winning bet");
    });
    it("double claim rejected", async () => {
      await market.resolveMarket(1,true);
      await market.connect(alice).claim(1);
      await expect(market.connect(alice).claim(1)).to.be.revertedWith("BitPredict: already claimed");
    });
    it("cannot claim before resolution", async () => {
      await expect(market.connect(alice).claim(1)).to.be.revertedWith("BitPredict: not resolved yet");
    });
  });

  describe("Cancellation", () => {
    it("creator cancels, bettor gets full refund", async () => {
      await market.createMarket("Q?","crypto",ONE_DAY,"");
      await market.connect(alice).betYes(1, { value: E1 });
      await market.cancelMarket(1);
      expect((await market.getMarket(1)).cancelled).to.be.true;
      const b = await ethers.provider.getBalance(alice.address);
      const tx = await market.connect(alice).claim(1);
      const rc = await tx.wait();
      const a = await ethers.provider.getBalance(alice.address);
      expect(a - b + rc.gasUsed*rc.gasPrice).to.equal(E1);
    });
    it("non-creator cannot cancel", async () => {
      await market.createMarket("Q?","crypto",ONE_DAY,"");
      await expect(market.connect(alice).cancelMarket(1)).to.be.revertedWith("BitPredict: not authorized");
    });
    it("bets rejected on cancelled market", async () => {
      await market.createMarket("Q?","crypto",ONE_DAY,"");
      await market.cancelMarket(1);
      await expect(market.connect(alice).betYes(1,{value:E1})).to.be.revertedWith("BitPredict: market cancelled");
    });
  });

  describe("Admin", () => {
    it("owner sets fee", async () => {
      await market.setPlatformFee(500);
      expect(await market.platformFee()).to.equal(500n);
    });
    it("rejects fee > 10%", async () => {
      await expect(market.setPlatformFee(1001)).to.be.revertedWith("BitPredict: max 10%");
    });
    it("add/remove resolver", async () => {
      await market.addResolver(charlie.address);
      expect(await market.resolvers(charlie.address)).to.be.true;
      await market.removeResolver(charlie.address);
      expect(await market.resolvers(charlie.address)).to.be.false;
    });
    it("owner withdraws fees", async () => {
      await market.createMarket("Q?","crypto",ONE_HOUR,"");
      await market.connect(alice).betYes(1,{value:E1});
      await market.connect(bob).betNo(1,{value:E1});
      await time.increase(ONE_HOUR+1);
      await market.resolveMarket(1,true);
      await market.connect(alice).claim(1);
      const fees = await market.accumulatedFees();
      expect(fees).to.be.gt(0n);
      await market.withdrawFees(owner.address);
      expect(await market.accumulatedFees()).to.equal(0n);
    });
  });

  describe("Potential Payout", () => {
    it("estimates payout correctly", async () => {
      await market.createMarket("Q?","crypto",ONE_DAY,"");
      await market.connect(alice).betYes(1,{value:E1});
      await market.connect(bob).betNo(1,{value:E1});
      const p = await market.getPotentialPayout(1,true,E1);
      expect(p).to.be.closeTo(ethers.parseEther("1.47"), ethers.parseEther("0.01"));
    });
  });
});

import { useState, useCallback, useEffect } from "react";
import { ethers } from "ethers";
import { CONTRACT_ADDRESS, ABI } from "../abi/index.js";

async function getContract() {
  if (!window.ethereum) throw new Error("No EVM provider found. Make sure OP Wallet is connected.");
  if (!CONTRACT_ADDRESS || CONTRACT_ADDRESS === "0x0000000000000000000000000000000000000000") {
    throw new Error("Contract not deployed. Add VITE_CONTRACT_ADDRESS to environment variables.");
  }
  var provider = new ethers.BrowserProvider(window.ethereum);
  var signer   = await provider.getSigner();
  return new ethers.Contract(CONTRACT_ADDRESS, ABI, signer);
}

export function useMarkets(contract) {
  var [markets,     setMarkets]     = useState([]);
  var [loading,     setLoading]     = useState(false);
  var [totalVolume, setTotalVolume] = useState("0");

  var fetchAll = useCallback(async function() {
    var c = contract;
    if (!c) {
      try {
        if (!window.ethereum || !CONTRACT_ADDRESS || CONTRACT_ADDRESS === "0x0000000000000000000000000000000000000000") return;
        var p = new ethers.BrowserProvider(window.ethereum);
        c = new ethers.Contract(CONTRACT_ADDRESS, ABI, p);
      } catch (e) {
        return;
      }
    }
    setLoading(true);
    try {
      var count = Number(await c.marketCount());
      var vol   = await c.totalVolume();
      setTotalVolume(ethers.formatEther(vol));
      var list = [];
      for (var i = 1; i <= count; i++) {
        try {
          var m    = await c.getMarket(i);
          var odds = await c.getOdds(i);
          var yPool = ethers.formatEther(m.yesPool);
          var nPool = ethers.formatEther(m.noPool);
          var now = Date.now() / 1000;
          list.push({
            id        : Number(m.id),
            question  : m.question,
            category  : m.category,
            creator   : m.creator,
            createdAt : Number(m.createdAt),
            endTime   : Number(m.endTime),
            yesPool   : yPool,
            noPool    : nPool,
            totalPool : (parseFloat(yPool) + parseFloat(nPool)).toFixed(8),
            resolved  : m.resolved,
            outcome   : m.outcome,
            cancelled : m.cancelled,
            imageUrl  : m.imageUrl,
            yesOdds   : Number(odds[0]) / 100,
            noOdds    : Number(odds[1]) / 100,
            isActive  : !m.resolved && !m.cancelled && Number(m.endTime) > now,
          });
        } catch (e) {
          console.warn("market " + i + " error:", e.message);
        }
      }
      setMarkets(list);
    } catch (e) {
      console.error("fetchAll error:", e);
    } finally {
      setLoading(false);
    }
  }, [contract]);

  useEffect(function() {
    fetchAll();
    var id = setInterval(fetchAll, 30000);
    return function() { clearInterval(id); };
  }, [fetchAll]);

  return { markets: markets, loading: loading, totalVolume: totalVolume, refetch: fetchAll };
}

export function useBetActions(contract, account, onSuccess) {
  var [pending, setPending] = useState(false);
  var [txHash,  setTxHash]  = useState(null);
  var [error,   setError]   = useState(null);

  var run = useCallback(async function(fn) {
    if (!account) { setError("Wallet not connected"); return null; }
    setPending(true);
    setError(null);
    setTxHash(null);
    try {
      var c  = contract || await getContract();
      var tx = await fn(c);
      setTxHash(tx.hash);
      await tx.wait();
      return tx.hash;
    } catch (e) {
      var msg = e.reason || e.shortMessage || e.message || "Transaction failed";
      setError(msg);
      return null;
    } finally {
      setPending(false);
    }
  }, [contract, account]);

  var placeBet = useCallback(async function(marketId, side, amountEth) {
    var value = ethers.parseEther(String(amountEth));
    var hash  = await run(function(c) {
      return side ? c.betYes(marketId, { value: value }) : c.betNo(marketId, { value: value });
    });
    if (hash && onSuccess) onSuccess("bet", hash);
    return hash;
  }, [run, onSuccess]);

  var claimReward = useCallback(async function(marketId) {
    var hash = await run(function(c) { return c.claim(marketId); });
    if (hash && onSuccess) onSuccess("claim", hash);
    return hash;
  }, [run, onSuccess]);

  var createMarket = useCallback(async function(question, category, durationSecs, imageUrl) {
    var hash = await run(function(c) {
      return c.createMarket(question, category, BigInt(durationSecs), imageUrl || "");
    });
    if (hash && onSuccess) onSuccess("create", hash);
    return hash;
  }, [run, onSuccess]);

  var resolveMarket = useCallback(async function(marketId, outcome) {
    var hash = await run(function(c) { return c.resolveMarket(marketId, outcome); });
    if (hash && onSuccess) onSuccess("resolve", hash);
    return hash;
  }, [run, onSuccess]);

  var cancelMarket = useCallback(async function(marketId) {
    var hash = await run(function(c) { return c.cancelMarket(marketId); });
    if (hash && onSuccess) onSuccess("cancel", hash);
    return hash;
  }, [run, onSuccess]);

  return {
    placeBet:      placeBet,
    claimReward:   claimReward,
    createMarket:  createMarket,
    resolveMarket: resolveMarket,
    cancelMarket:  cancelMarket,
    pending:       pending,
    txHash:        txHash,
    error:         error,
    clearError:    function() { setError(null); },
  };
}

export function useUserBets(contract, account) {
  var [userBets, setUserBets] = useState([]);
  var [loading,  setLoading]  = useState(false);

  var fetchBets = useCallback(async function() {
    if (!account) { setUserBets([]); return; }
    setLoading(true);
    try {
      var c = contract;
      if (!c) {
        try { c = await getContract(); } catch (e) { return; }
      }
      var ids  = await c.getUserBetIds(account);
      var list = [];
      for (var i = 0; i < ids.length; i++) {
        try {
          var id = ids[i];
          var m  = await c.getMarket(id);
          var b  = await c.getUserBet(id, account);
          list.push({
            marketId  : Number(id),
            question  : m.question,
            category  : m.category,
            endTime   : Number(m.endTime),
            resolved  : m.resolved,
            outcome   : m.outcome,
            cancelled : m.cancelled,
            yesAmount : ethers.formatEther(b.yesAmount),
            noAmount  : ethers.formatEther(b.noAmount),
            claimed   : b.claimed,
            yesPool   : ethers.formatEther(m.yesPool),
            noPool    : ethers.formatEther(m.noPool),
          });
        } catch (e) {
          console.warn("bet fetch error", e.message);
        }
      }
      setUserBets(list);
    } catch (e) {
      console.error("useUserBets error:", e);
    } finally {
      setLoading(false);
    }
  }, [contract, account]);

  useEffect(function() { fetchBets(); }, [fetchBets]);

  return { userBets: userBets, loading: loading, refetch: fetchBets };
}

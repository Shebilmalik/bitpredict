import { useState, useCallback, useEffect, useRef } from "react";

function waitForOPWallet() {
  return new Promise(function(resolve) {
    if (window.opnet) { resolve(window.opnet); return; }
    var tries = 0;
    var id = setInterval(function() {
      tries++;
      if (window.opnet) { clearInterval(id); resolve(window.opnet); }
      else if (tries > 30) { clearInterval(id); resolve(null); }
    }, 100);
  });
}

export function useWallet() {
  var [account,    setAccount]    = useState(null);
  var [balance,    setBalance]    = useState("0");
  var [chainId,    setChainId]    = useState(null);
  var [connecting, setConnecting] = useState(false);
  var [error,      setError]      = useState(null);
  var busy = useRef(false);

  var connect = useCallback(async function() {
    if (busy.current) return;
    busy.current = true;
    setConnecting(true);
    setError(null);
    try {
      var wallet = await waitForOPWallet();
      if (!wallet) {
        setError("OP Wallet not found. Install from opnet.org and refresh.");
        return;
      }
      var accounts = await wallet.requestAccounts();
      if (!accounts || accounts.length === 0) {
        setError("No accounts found. Unlock OP Wallet and try again.");
        return;
      }
      setAccount(accounts[0]);
      try {
        var bal = await wallet.getBalance();
        if (bal) {
          var sats = bal.confirmed || bal.total || 0;
          setBalance((Number(sats) / 100000000).toFixed(8));
        }
      } catch (e) {
        console.log("balance error", e);
      }
      try {
        var net = await wallet.getNetwork();
        if (net) setChainId(String(net));
      } catch (e) {
        console.log("network error", e);
      }
    } catch (e) {
      if (e.code === 4001) {
        setError("Rejected. Please approve in OP Wallet.");
      } else {
        setError(e.message || "Connection failed.");
      }
    } finally {
      setConnecting(false);
      busy.current = false;
    }
  }, []);

  var disconnect = useCallback(function() {
    setAccount(null);
    setBalance("0");
    setChainId(null);
    setError(null);
  }, []);

  var refreshBalance = useCallback(async function() {
    if (!window.opnet || !account) return;
    try {
      var bal = await window.opnet.getBalance();
      if (bal) {
        var sats = bal.confirmed || bal.total || 0;
        setBalance((Number(sats) / 100000000).toFixed(8));
      }
    } catch (e) {
      console.log("refreshBalance error", e);
    }
  }, [account]);

  useEffect(function() {
    waitForOPWallet().then(async function(wallet) {
      if (!wallet) return;
      try {
        var accounts = await wallet.getAccounts();
        if (accounts && accounts.length > 0) {
          setAccount(accounts[0]);
          try {
            var bal = await wallet.getBalance();
            if (bal) {
              var sats = bal.confirmed || bal.total || 0;
              setBalance((Number(sats) / 100000000).toFixed(8));
            }
          } catch (e) {
            console.log(e);
          }
        }
      } catch (e) {
        console.log("auto-reconnect skipped", e);
      }
    });
  }, []);

  useEffect(function() {
    var active = true;
    waitForOPWallet().then(function(wallet) {
      if (!wallet || !active) return;
      function onAccounts(accs) {
        if (!accs || accs.length === 0) disconnect();
        else setAccount(accs[0]);
      }
      function onNetwork() { window.location.reload(); }
      if (wallet.on) {
        wallet.on("accountsChanged", onAccounts);
        wallet.on("networkChanged", onNetwork);
      }
    });
    return function() { active = false; };
  }, [disconnect]);

  return {
    account:        account,
    contract:       null,
    balance:        balance,
    chainId:        chainId,
    connecting:     connecting,
    error:          error,
    walletName:     "OP Wallet",
    connect:        connect,
    disconnect:     disconnect,
    refreshBalance: refreshBalance,
    isConnected:    !!account,
    shortAddr:      account ? account.slice(0, 6) + "..." + account.slice(-4) : null,
  };
}

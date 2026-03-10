export var CATEGORIES = {
  crypto   : { label: "Crypto",   color: "#f7931a", icon: "₿"  },
  sports   : { label: "Sports",   color: "#00c853", icon: "⚽" },
  politics : { label: "Politics", color: "#2979ff", icon: "🏛️" },
  other    : { label: "Other",    color: "#aa00ff", icon: "🔮" },
};

export async function fetchBTCPrice() {
  try {
    var r = await fetch(
      "https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=usd&include_24hr_change=true&include_market_cap=true"
    );
    var d = await r.json();
    if (!d.bitcoin) return null;
    return { price: d.bitcoin.usd, change24h: d.bitcoin.usd_24h_change, marketCap: d.bitcoin.usd_market_cap };
  } catch (e) {
    return null;
  }
}

export async function fetchBTCDominance() {
  try {
    var r = await fetch("https://api.coingecko.com/api/v3/global");
    var d = await r.json();
    if (d.data && d.data.market_cap_percentage) return d.data.market_cap_percentage.btc;
    return null;
  } catch (e) {
    return null;
  }
}

export function formatBTC(amount, decimals) {
  var dec = decimals || 6;
  var n = parseFloat(amount);
  if (isNaN(n) || n === 0) return "0";
  if (n < 0.000001) return "< 0.000001";
  return n.toFixed(dec).replace(/\.?0+$/, "");
}

export function fmtUSD(n) {
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(n);
}

export function formatTimeRemaining(endTime) {
  var diff = endTime - Date.now() / 1000;
  if (diff <= 0) return "Ended";
  var d = Math.floor(diff / 86400);
  var h = Math.floor((diff % 86400) / 3600);
  var m = Math.floor((diff % 3600) / 60);
  if (d > 0) return d + "d " + h + "h";
  if (h > 0) return h + "h " + m + "m";
  return m + "m";
}

export function calcPotentialPayout(betAmount, myPool, totalPool) {
  var a   = parseFloat(betAmount);
  var my  = parseFloat(myPool) + a;
  var tot = parseFloat(totalPool) + a;
  if (!my || !a) return "0";
  return ((a / my) * tot * 0.98).toFixed(6);
}

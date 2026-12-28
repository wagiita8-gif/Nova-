import { useState } from "react";

export function TikTokConnect({ call, connected, setNotice }) {
  const [busy, setBusy] = useState(false);
  const connect = async () => {
    setBusy(true);
    try {
      const result = await call("/api/platforms/tiktok/connect", "POST", {});
      if (!result.url) throw new Error("NOVA did not return TikTok's authorization URL.");
      window.location.assign(result.url);
    } catch (error) {
      setNotice(error.message);
      setBusy(false);
    }
  };
  return <div className="card">
    <b>TikTok Login Kit</b>
    <p>{connected ? "TikTok is connected. You can reconnect if access expires or is revoked." : "Connect your TikTok account through TikTok's official authorization screen."}</p>
    <button className="go" disabled={busy} onClick={connect}>{busy ? "Opening TikTok…" : connected ? "Reconnect TikTok" : "Connect TikTok"}</button>
  </div>;
}

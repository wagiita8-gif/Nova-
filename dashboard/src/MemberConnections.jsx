import { useEffect, useState } from "react";

export function MemberConnections({ call, setNotice }) {
  const [tiktok, setTiktok] = useState(null);
  const [busy, setBusy] = useState(false);

  const refresh = () => call("/api/member/platforms/tiktok/status").then(setTiktok).catch((error) => setNotice(error.message));
  useEffect(() => { refresh(); }, []);

  const connect = async () => {
    setBusy(true);
    try {
      const result = await call("/api/member/platforms/tiktok/connect", "POST", {});
      location.assign(result.url);
    } catch (error) { setNotice(error.message); setBusy(false); }
  };

  const disconnect = async () => {
    setBusy(true);
    try {
      await call("/api/member/connections/tiktok", "DELETE");
      await refresh();
      setNotice("Your TikTok account has been disconnected from this workspace.");
    } catch (error) { setNotice(error.message); }
    finally { setBusy(false); }
  };

  return <section className="member-connections">
    <div><h2>Your social accounts</h2><p>Connections belong to your account, not the NOVA owner or other invitees.</p></div>
    <article className="member-connection-card">
      <div><strong>TikTok</strong><p>{tiktok?.connected ? "Connected" : "Not connected"}</p>{tiktok?.metadata?.displayName && <small>Authorized account: {tiktok.metadata.displayName}</small>}</div>
      {tiktok?.connected
        ? <button type="button" disabled={busy} onClick={disconnect}>Disconnect</button>
        : <button type="button" disabled={busy || !tiktok} onClick={connect}>{busy ? "Opening TikTok…" : "Connect TikTok"}</button>}
    </article>
    <article className="member-connection-card unavailable"><div><strong>Facebook · Instagram · YouTube</strong><p>Member connection setup is still being built.</p></div><span>Coming soon</span></article>
    <p className="member-connection-note">Connecting TikTok authorizes only your account. You can upload a video draft and explicitly publish it to TikTok after reviewing its caption and privacy. Automatic scheduling and other member platform publishing are not enabled yet.</p>
  </section>;
}

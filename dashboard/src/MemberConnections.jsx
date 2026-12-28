import { useCallback, useEffect, useRef, useState } from "react";

const PLATFORMS = [
  { id: "facebook", label: "Facebook Page", detail: "Connect a Page you manage. Personal profile posting is not supported." },
  { id: "instagram", label: "Instagram", detail: "Requires an Instagram Business or Creator account linked to a Facebook Page." },
  { id: "tiktok", label: "TikTok", detail: "Connect your own account. NOVA uploads videos to your TikTok inbox as drafts." },
  { id: "youtube", label: "YouTube", detail: "Connect the Google account that owns the YouTube channel." },
];

export function MemberConnections({ call, setNotice }) {
  const [connections, setConnections] = useState([]);
  const [busy, setBusy] = useState("");

  const refresh = useCallback(() => call("/api/member/connections").then(setConnections).catch((error) => setNotice(error.message)), [call, setNotice]);
  const completionStarted = useRef(false);
  useEffect(() => {
    refresh();
    const params = new URLSearchParams(location.search);
    const platform = params.get("member_oauth");
    const code = params.get("code");
    const state = params.get("state");
    if (platform && PLATFORMS.some((item) => item.id === platform) && !completionStarted.current) {
      completionStarted.current = true;
      history.replaceState({}, "", location.pathname);
      const storageKey = "nova_oauth_verifier_" + platform;
      const browserVerifier = sessionStorage.getItem(storageKey);
      sessionStorage.removeItem(storageKey);
      if (!browserVerifier || !code || !state) {
        setNotice("NOVA could not verify this connection in the browser that started it. Please connect again from this device.");
        return;
      }
      call("/api/member/platforms/" + platform + "/complete", "POST", { code, state, browserVerifier })
        .then(() => { setNotice(PLATFORMS.find((item) => item.id === platform).label + " connected to your private NOVA workspace."); refresh(); })
        .catch((error) => setNotice(error.message));
      return;
    }
    const legacy = PLATFORMS.find((item) => params.get("member_" + item.id) === "connected");
    if (legacy) {
      setNotice(legacy.label + " connected to your private NOVA workspace.");
      history.replaceState({}, "", location.pathname);
      refresh();
    }
  }, [refresh, setNotice]);

  const connect = async (platform) => {
    setBusy(platform);
    try {
      const bytes = new Uint8Array(32);
      window.crypto.getRandomValues(bytes);
      const browserVerifier = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
      sessionStorage.setItem("nova_oauth_verifier_" + platform, browserVerifier);
      const result = await call("/api/member/platforms/" + platform + "/connect", "POST", { browserVerifier });
      location.assign(result.url);
    } catch (error) { sessionStorage.removeItem("nova_oauth_verifier_" + platform); setNotice(error.message); setBusy(""); }
  };

  const disconnect = async (platform) => {
    if (!window.confirm("Disconnect this " + platform + " account from your NOVA workspace?")) return;
    setBusy(platform);
    try {
      await call("/api/member/connections/" + platform, "DELETE");
      await refresh();
      setNotice("Your " + platform + " connection has been removed from this workspace.");
    } catch (error) { setNotice(error.message); }
    finally { setBusy(""); }
  };

  const accountLabel = (connection) => {
    const meta = connection.metadata || {};
    if (connection.platform === "facebook") return meta.pageName || "Facebook Page connected";
    if (connection.platform === "instagram") return meta.username ? "@" + meta.username : "Instagram professional account connected";
    if (connection.platform === "youtube") return meta.channelTitle || "YouTube channel connected";
    if (connection.platform === "tiktok") return meta.displayName || "TikTok account connected";
    return "Connected";
  };

  return <section className="member-connections">
    <div><h2>Your social accounts</h2><p>Each connection belongs only to your account. NOVA never uses another invitee's or the owner's social tokens.</p></div>
    <div className="member-connection-grid">
      {PLATFORMS.map((platform) => {
        const connection = connections.find((item) => item.platform === platform.id && item.connected);
        return <article className="member-connection-card" key={platform.id}>
          <div className="member-connection-top"><strong>{platform.label}</strong><span className={connection ? "member-connected" : "member-not-connected"}>{connection ? "Connected" : "Not connected"}</span></div>
          <p>{platform.detail}</p>
          {connection && <small className="member-account-label">{accountLabel(connection)}</small>}
          {connection
            ? <button type="button" disabled={!!busy} onClick={() => disconnect(platform.id)}>{busy === platform.id ? "Working…" : "Disconnect"}</button>
            : <button type="button" disabled={!!busy} onClick={() => connect(platform.id)}>{busy === platform.id ? "Opening…" : "Connect " + platform.label}</button>}
        </article>;
      })}
    </div>
    <p className="member-connection-note">Connecting an account only authorizes it. It does not publish anything. TikTok uploads are sent to your inbox as drafts for you to finish in TikTok. Facebook and Instagram publishing and YouTube uploads will be enabled after their member publishing workflows are completed and tested.</p>
  </section>;
}

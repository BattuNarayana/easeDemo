
import { useEffect, useState } from "react";
import {
  ArrowUpRight,
  CircleHelp,
  Clock3,
  Code2,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Folder,
  Globe,
  LayoutDashboard,
  Info,
  LockKeyhole,
  MoreHorizontal,
  Network,
  MessageSquare,
  Send,
  Radio,
  RefreshCw,
  Settings,
  ShieldCheck,
  SquareTerminal,
  Wifi,
  Zap,
} from "lucide-react";

type NavItem = "Dashboard" | "Sessions" | "About" | "Feedback" | "Settings";

type DetectedApplication = {
  name: string;
  title?: string;
  port: number;
  pid: number;
  host: string;
  address?: string;
  process: string;
  framework: string;
  status: number;
  url: string;
};

const SESSION_DURATIONS = [
  { label: "5 minutes", value: "5" },
  { label: "10 minutes", value: "10" },
  { label: "30 minutes", value: "30" },
  { label: "1 hour", value: "60" },
  { label: "2 hours", value: "120" },
  { label: "4 hours", value: "240" },
];

function getApplicationKey(app: DetectedApplication) {
  return `${app.host}-${app.port}-${app.pid}`;
}

function App() {
  const [activeNav, setActiveNav] = useState<NavItem>("Dashboard");
  const [port, setPort] = useState("5173");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const [sessionDuration, setSessionDuration] = useState("60");

  const [applications, setApplications] = useState<DetectedApplication[]>([]);
  const [selectedAppKey, setSelectedAppKey] = useState("");
  const [isDetecting, setIsDetecting] = useState(false);
  const [detectionError, setDetectionError] = useState("");

  const [isStarting, setIsStarting] = useState(false);
  const [isStopping, setIsStopping] = useState(false);

  const [sessionUrl, setSessionUrl] = useState("");
  const [sessionStartedAt, setSessionStartedAt] = useState("");
  const [sessionExpiresAt, setSessionExpiresAt] = useState("");
  const [activeDuration, setActiveDuration] = useState(60);

  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

  // Feedback form state. Email delivery integration is planned for a later update.
  const [feedbackType, setFeedbackType] = useState("Improvement");
  const [feedbackMessage, setFeedbackMessage] = useState("");
  const [feedbackEmail, setFeedbackEmail] = useState("");

  const [projectFolder, setProjectFolder] = useState("");
  const [isSelectingFolder, setIsSelectingFolder] = useState(false);

  const isSharing = Boolean(sessionUrl);

  const selectedApplication = applications.find(
    (app) => getApplicationKey(app) === selectedAppKey
  );

  const navigation = [
    { label: "Dashboard" as const, icon: LayoutDashboard },
    { label: "Sessions" as const, icon: Radio },
    { label: "About" as const, icon: Info },
    { label: "Feedback" as const, icon: MessageSquare },
    { label: "Settings" as const, icon: Settings },
  ];

  const selectedDurationLabel =
    SESSION_DURATIONS.find(
      (duration) => Number(duration.value) === activeDuration
    )?.label ?? `${activeDuration} minutes`;

  function clearSessionState() {
    setSessionUrl("");
    setSessionStartedAt("");
    setSessionExpiresAt("");
    setCopied(false);
  }

  async function handleDetectApplications() {
    if (isDetecting) return;

    setIsDetecting(true);
    setDetectionError("");

    try {
      if (!window.easeDemo) {
        throw new Error("Unable to connect to the easeDemo desktop agent.");
      }

      const detected = await window.easeDemo.detectApplications();

      setApplications(detected);

      const existingSelection = detected.find(
        (app) => getApplicationKey(app) === selectedAppKey
      );

      if (existingSelection) {
        setPort(String(existingSelection.port));
      } else {
        setSelectedAppKey("");
      }
    } catch (err) {
      setDetectionError(
        err instanceof Error
          ? err.message
          : "Unable to detect local applications."
      );
    } finally {
      setIsDetecting(false);
    }
  }

  // Detect local applications when the dashboard loads.
  useEffect(() => {
    void handleDetectApplications();
  }, []);

  // Restore the active session after a renderer reload.
  useEffect(() => {
    let mounted = true;

    async function restoreSession() {
      try {
        const status = await window.easeDemo.getSharingStatus();

        if (!mounted) return;

        if (status.active) {
          setSessionUrl(status.url);
          setPort(String(status.port));
          setSessionStartedAt(status.startedAt);
          setSessionExpiresAt(status.expiresAt);
          setActiveDuration(status.durationMinutes);
          setSessionDuration(String(status.durationMinutes));
        } else {
          clearSessionState();
        }
      } catch (err) {
        console.error("Unable to restore sharing session:", err);
      }
    }

    void restoreSession();

    return () => {
      mounted = false;
    };
  }, []);

  // Listen for automatic session expiry from Electron's main process.
  useEffect(() => {
    const unsubscribe = window.easeDemo.onSharingExpired(() => {
      clearSessionState();
      setError("Your sharing session has expired.");
      setActiveNav("Dashboard");
    });

    return unsubscribe;
  }, []);

  function handleApplicationSelect(value: string) {
    setSelectedAppKey(value);
    setProjectFolder("");
    setError("");

    const application = applications.find(
      (app) => getApplicationKey(app) === value
    );

    if (application) {
      setPort(String(application.port));
    }
  }

  async function handleSelectProjectFolder() {
    if (isSelectingFolder || isSharing || isStarting) return;

    setIsSelectingFolder(true);
    setError("");

    try {
      if (!window.easeDemo) {
        throw new Error("Unable to connect to the easeDemo desktop agent.");
      }

      const folder = await window.easeDemo.selectProjectFolder();

      if (folder) {
        setProjectFolder(folder);
        setSelectedAppKey("");
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to select project folder."
      );
    } finally {
      setIsSelectingFolder(false);
    }
  }

  async function handleStartSharing() {
    setError("");
    setCopied(false);

    const applicationPort = Number(port);
    const durationMinutes = Number(sessionDuration);

    // A selected Vite project uses an automatically assigned local port.
    // Manual port validation is only required for running-application mode.
    if (!projectFolder) {
      if (
        !Number.isInteger(applicationPort) ||
        applicationPort < 1 ||
        applicationPort > 65535 ||
        applicationPort === 8787
      ) {
        setError("Enter a valid application port.");
        return;
      }
    }

    if (password.length < 8) {
      setError("Password must contain at least 8 characters.");
      return;
    }

    if (
      !SESSION_DURATIONS.some(
        (duration) => Number(duration.value) === durationMinutes
      )
    ) {
      setError("Select a valid session duration.");
      return;
    }

    if (!window.easeDemo) {
      setError("Unable to connect to the easeDemo desktop agent.");
      return;
    }

    setIsStarting(true);

    try {
      const result = projectFolder
        ? await window.easeDemo.startProjectSharing(
            projectFolder,
            password,
            durationMinutes
          )
        : await window.easeDemo.startSharing(
            selectedApplication?.host ?? null,
            applicationPort,
            password,
            durationMinutes
          );

      if (!result.success || !result.url) {
        throw new Error("Unable to create the sharing session.");
      }

      setSessionUrl(result.url);
      setSessionStartedAt(result.startedAt);
      setSessionExpiresAt(result.expiresAt);
      setActiveDuration(result.durationMinutes);
      setPassword("");
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Something went wrong while starting the session."
      );
    } finally {
      setIsStarting(false);
    }
  }

  async function handleStopSharing() {
    setError("");
    setIsStopping(true);

    try {
      await window.easeDemo.stopSharing();
      clearSessionState();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to stop the sharing session."
      );
    } finally {
      setIsStopping(false);
    }
  }

  async function handleCopyUrl() {
    try {
      await navigator.clipboard.writeText(sessionUrl);
      setCopied(true);
    } catch {
      setError("Unable to copy the URL. Please copy it manually.");
    }
  }

  function formatDate(date: string) {
    if (!date) return "Unavailable";

    return new Date(date).toLocaleString([], {
      dateStyle: "medium",
      timeStyle: "short",
    });
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-icon">
            <Zap size={21} fill="currentColor" />
          </div>
          <span>
            ease<span className="brand-light">Demo</span>
          </span>
        </div>

        <div className="workspace-label">WORKSPACE</div>

        <nav className="nav-list">
          {navigation.map(({ label, icon: Icon }) => (
            <button
              key={label}
              onClick={() => setActiveNav(label)}
              className={`nav-item ${activeNav === label ? "active" : ""}`}
            >
              <Icon size={18} />
              <span>{label}</span>

              {label === "Sessions" && isSharing && (
                <span className="nav-count">1</span>
              )}
            </button>
          ))}
        </nav>

        <div className="sidebar-bottom">
          <button
            type="button"
            className="help-card"
            onClick={() => setActiveNav("About")}
            style={{
              border: 0,
              width: "100%",
              textAlign: "left",
              font: "inherit",
              cursor: "pointer",
            }}
          >
            <div className="help-icon">
              <CircleHelp size={17} />
            </div>
            <div>
              <p>Need some help?</p>
              <span>Learn how easeDemo works.</span>
            </div>
            <ArrowUpRight size={15} />
          </button>

          <div className="profile">
            <div className="avatar">ED</div>
            <div className="profile-info">
              <p>Developer</p>
              <span>Local workspace</span>
            </div>
            <MoreHorizontal size={19} />
          </div>
        </div>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <div className="breadcrumb">
            <span>Workspace</span>
            <span className="breadcrumb-divider">/</span>
            <strong>{activeNav}</strong>
          </div>

          <div className="topbar-right">
            <div className="agent-status">
              <span
                className="status-dot"
                style={{
                  background: isSharing ? "#22c55e" : undefined,
                }}
              />
              Local agent
              <span className="status-label">
                {isSharing ? "Sharing active" : "Ready"}
              </span>
            </div>

            <button
              className="icon-button"
              aria-label="Settings"
              title="Open settings"
              onClick={() => setActiveNav("Settings")}
            >
              <Settings size={18} />
            </button>
          </div>
        </header>

        {activeNav === "Dashboard" ? (
          <div className="page-container">
            <div className="page-heading">
              <div>
                <div className="eyebrow">YOUR DEVELOPER WORKSPACE</div>
                <h1>Good to see you.</h1>
                <p>Share your local projects with the world.</p>
              </div>

              <div className="local-badge">
                <span className="status-dot" />
                Running locally
              </div>
            </div>

            <section className="hero-banner">
              <div className="hero-content">
                <div className="hero-tag">
                  <Zap size={13} />
                  SIMPLE. FAST. SECURE.
                </div>

                <h2>
                  Your localhost,
                  <br />
                  accessible anywhere.
                </h2>

                <p>
                  Turn your local development environment into a
                  shareable public URL in seconds.
                </p>

                <div className="hero-features">
                  <span>
                    <ShieldCheck size={15} /> Password protected
                  </span>
                  <span>
                    <Wifi size={15} /> Live connection
                  </span>
                </div>
              </div>

              <div className="hero-graphic">
                <div className="graphic-ring ring-one" />
                <div className="graphic-ring ring-two" />
                <div className="graphic-center">
                  <Globe size={43} />
                </div>
                <div className="graphic-node node-one">
                  <Code2 size={17} />
                </div>
                <div className="graphic-node node-two">
                  <LockKeyhole size={17} />
                </div>
                <div className="graphic-node node-three">
                  <ExternalLink size={17} />
                </div>
              </div>
            </section>

            <div className="section-heading">
              <div>
                <h3>
                  {isSharing
                    ? "Active sharing session"
                    : "Start a new session"}
                </h3>
                <p>
                  {isSharing
                    ? "Your local application is accessible through this public URL."
                    : "Configure your local application before sharing."}
                </p>
              </div>

              <span className="step-indicator">
                {isSharing ? "02 / SHARING ACTIVE" : "01 / CONFIGURATION"}
              </span>
            </div>

            <section className="setup-card">
              <div className="card-top">
                <div className="card-title-icon">
                  <SquareTerminal size={19} />
                </div>

                <div>
                  <h3>Local application</h3>
                  <p>Choose the application you want to expose.</p>
                </div>

                <button
                  className="text-button"
                  onClick={handleDetectApplications}
                  disabled={isDetecting || isSharing}
                  style={{
                    opacity: isDetecting || isSharing ? 0.6 : 1,
                    cursor:
                      isDetecting || isSharing ? "not-allowed" : "pointer",
                  }}
                >
                  <RefreshCw
                    size={14}
                    className={isDetecting ? "spin" : ""}
                  />
                  {isDetecting ? "Scanning..." : "Scan apps"}
                </button>
              </div>

              <div className="project-panel">
                <div className="project-icon">
                  <Folder size={22} />
                </div>

                {/* Dashboard project selection section */}
                <div className="project-details">
                  {projectFolder ? (
                    <>
                      <strong>Vite project selected</strong>
                      <span className="project-folder-path">
                        {projectFolder}
                      </span>
                    </>
                  ) : applications.length > 0 ? (
                    <>
                      <strong>
                        {selectedApplication
                          ? selectedApplication.name
                          : "Select a detected application"}
                      </strong>

                      <span>
                        {selectedApplication
                          ? `${selectedApplication.framework} · ${selectedApplication.host} · Port ${selectedApplication.port} · HTTP ${selectedApplication.status}`
                          : `${applications.length} local application(s) detected`}
                      </span>
                    </>
                  ) : (
                    <>
                      <strong>Manual port configuration</strong>
                      <span>
                        {isDetecting
                          ? "Searching for running applications..."
                          : "No applications detected. Enter a port manually."}
                      </span>
                    </>
                  )}

                  {applications.length > 0 && (
                    <select
                      aria-label="Select detected application"
                      value={selectedAppKey}
                      onChange={(e) => handleApplicationSelect(e.target.value)}
                      disabled={isSharing || isStarting}
                      style={{
                        marginTop: 9,
                        width: "100%",
                        maxWidth: 310,
                        padding: "7px 9px",
                        borderRadius: 7,
                        color: "inherit",
                        background: "#171923",
                        border: "1px solid rgba(255,255,255,0.12)",
                        outline: "none",
                      }}
                    >
                      <option value="">Choose an application</option>

                      {applications.map((app) => (
                        <option
                          key={getApplicationKey(app)}
                          value={getApplicationKey(app)}
                        >
                          {app.name} — Port {app.port} ({app.framework})
                        </option>
                      ))}
                    </select>
                  )}

                  <button
                    type="button"
                    className="project-folder-button"
                    onClick={handleSelectProjectFolder}
                    disabled={
                      isSharing || isStarting || isSelectingFolder
                    }
                  >
                    <Folder size={14} />
                    {isSelectingFolder
                      ? "Selecting..."
                      : projectFolder
                        ? "Change project folder"
                        : "Select Vite project folder"}
                  </button>
                </div>

                <div className="project-port">
                  <span>PORT</span>
                  <input
                    value={projectFolder ? "AUTO" : port}
                    onChange={(e) => {
                      setPort(e.target.value);
                      setSelectedAppKey("");
                      setProjectFolder("");
                      setError("");
                    }}
                    aria-label="Application port"
                    inputMode="numeric"
                    disabled={isSharing || isStarting || Boolean(projectFolder)}
                  />
                </div>
              </div>

              {!isSharing && (
                <>
                  <div className="field-label" style={{ marginTop: 24 }}>
                    <label htmlFor="session-duration">
                      SESSION DURATION
                    </label>
                    <span>Automatically stop sharing after this time</span>
                  </div>

                  <div
                    className="password-input"
                    style={{ marginTop: 10 }}
                  >
                    <Clock3 size={17} />

                    <select
                      id="session-duration"
                      value={sessionDuration}
                      onChange={(e) => setSessionDuration(e.target.value)}
                      disabled={isStarting}
                      aria-label="Session duration"
                      style={{
                        flex: 1,
                        width: "100%",
                        padding: "12px 0",
                        color: "inherit",
                        background: "transparent",
                        border: "none",
                        outline: "none",
                        cursor: isStarting ? "not-allowed" : "pointer",
                      }}
                    >
                      {SESSION_DURATIONS.map((duration) => (
                        <option
                          key={duration.value}
                          value={duration.value}
                          style={{
                            background: "#171923",
                            color: "#ffffff",
                          }}
                        >
                          {duration.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="security-note">
                    <Clock3 size={15} />
                    Your session will automatically expire after{" "}
                    {SESSION_DURATIONS.find(
                      (duration) => duration.value === sessionDuration
                    )?.label ?? "1 hour"}.
                  </div>

                  <div className="field-label" style={{ marginTop: 24 }}>
                    <label htmlFor="password">SHARING PASSWORD</label>
                    <span>Required · Minimum 8 characters</span>
                  </div>

                  <div className="password-input">
                    <LockKeyhole size={17} />

                    <input
                      id="password"
                      type={showPassword ? "text" : "password"}
                      placeholder="Create a secure password"
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        setError("");
                      }}
                      disabled={isStarting}
                    />

                    <button
                      onClick={() => setShowPassword(!showPassword)}
                      aria-label={
                        showPassword ? "Hide password" : "Show password"
                      }
                      type="button"
                    >
                      {showPassword ? (
                        <EyeOff size={17} />
                      ) : (
                        <Eye size={17} />
                      )}
                    </button>
                  </div>

                  <div className="security-note">
                    <ShieldCheck size={15} />
                    Your password will be used to protect this sharing session.
                  </div>
                </>
              )}

              {isSharing && (
                <div
                  style={{
                    marginTop: 24,
                    padding: 18,
                    borderRadius: 12,
                    border: "1px solid rgba(34,197,94,0.25)",
                    background: "rgba(34,197,94,0.06)",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 9,
                      marginBottom: 14,
                    }}
                  >
                    <ShieldCheck size={18} color="#22c55e" />
                    <strong>Public URL is ready</strong>
                  </div>

                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 10,
                      flexWrap: "wrap",
                    }}
                  >
                    <a
                      href={sessionUrl}
                      target="_blank"
                      rel="noreferrer"
                      style={{
                        color: "#a78bfa",
                        overflowWrap: "anywhere",
                        flex: 1,
                      }}
                    >
                      {sessionUrl}
                    </a>

                    <button className="text-button" onClick={handleCopyUrl}>
                      <Copy size={15} />
                      {copied ? "Copied!" : "Copy URL"}
                    </button>

                    <button
                      className="text-button"
                      onClick={() => window.open(sessionUrl, "_blank")}
                    >
                      <ExternalLink size={15} />
                      Open
                    </button>
                  </div>

                  <p style={{ marginTop: 14, fontSize: 12, opacity: 0.7 }}>
                    Share this URL and your password separately.
                  </p>
                </div>
              )}

              {error && (
                <div
                  role="alert"
                  style={{
                    marginTop: 18,
                    padding: 12,
                    borderRadius: 9,
                    color: "#fca5a5",
                    background: "rgba(239,68,68,0.10)",
                    border: "1px solid rgba(239,68,68,0.25)",
                    fontSize: 13,
                  }}
                >
                  {error}
                </div>
              )}

              {detectionError && (
                <div
                  role="alert"
                  style={{
                    marginTop: 12,
                    color: "#fca5a5",
                    fontSize: 13,
                  }}
                >
                  {detectionError}
                </div>
              )}

              <div className="card-divider" />

              <div className="start-row">
                <div className="start-info">
                  <span
                    className={`status-dot ${isSharing ? "" : "muted"}`}
                    style={{
                      background: isSharing ? "#22c55e" : undefined,
                    }}
                  />
                  <span>
                    {isSharing
                      ? "Your application is being shared"
                      : isStarting
                        ? "Establishing secure tunnel..."
                        : "Ready to start sharing"}
                  </span>
                </div>

                {isSharing ? (
                  <button
                    className="start-button"
                    onClick={handleStopSharing}
                    disabled={isStopping}
                    style={{
                      background: "#dc4545",
                      opacity: isStopping ? 0.7 : 1,
                    }}
                  >
                    <Radio size={17} />
                    {isStopping ? "Stopping..." : "Stop sharing"}
                  </button>
                ) : (
                  <button
                    className="start-button"
                    onClick={handleStartSharing}
                    disabled={isStarting || isSelectingFolder}
                    style={{
                      opacity: isStarting || isSelectingFolder ? 0.7 : 1,
                      cursor:
                        isStarting || isSelectingFolder ? "wait" : "pointer",
                    }}
                  >
                    <Zap size={17} fill="currentColor" />
                    {isStarting ? "Starting..." : "Start sharing"}
                    {!isStarting && <ArrowUpRight size={16} />}
                  </button>
                )}
              </div>

              {!isSharing && (
                <div className="integration-note">
                  {isStarting
                    ? "Please wait while easeDemo establishes your public tunnel."
                    : projectFolder
                      ? "The selected Vite project will be built and served in production mode."
                      : "Your application will be protected by password authentication."}
                </div>
              )}
            </section>

            <div className="section-heading recent-heading">
              <div>
                <h3>Recent sessions</h3>
                <p>Your recently shared applications.</p>
              </div>

              <button
                className="text-button"
                onClick={() => setActiveNav("Sessions")}
              >
                View all <ArrowUpRight size={15} />
              </button>
            </div>

            <section className="empty-state">
              <div className="empty-icon">
                <Clock3 size={23} />
              </div>

              <strong>
                {isSharing ? "1 active session" : "No sessions yet"}
              </strong>

              <p>
                {isSharing
                  ? `Your session expires at ${formatDate(sessionExpiresAt)}.`
                  : "Your sharing history will appear here."}
              </p>
            </section>
          </div>
        ) : activeNav === "Sessions" ? (
          <div className="page-container secondary-page">
            <div className="eyebrow">WORKSPACE</div>
            <h1>Sessions</h1>
            <p>Monitor and manage your sharing sessions.</p>

            {isSharing ? (
              <div className="setup-card" style={{ marginTop: 28 }}>
                <div className="card-top">
                  <div className="card-title-icon">
                    <Radio size={19} />
                  </div>

                  <div>
                    <h3>Active sharing session</h3>
                    <p>Your application is publicly accessible.</p>
                  </div>

                  <span className="nav-count">ACTIVE</span>
                </div>

                <div className="project-panel">
                  <div className="project-icon">
                    <Globe size={22} />
                  </div>

                  <div className="project-details">
                    <strong>Local application</strong>
                    <span>Port {port}</span>
                  </div>

                  <div className="project-port">
                    <span>STATUS</span>
                    <strong style={{ color: "#22c55e" }}>LIVE</strong>
                  </div>
                </div>

                <div
                  style={{
                    marginTop: 20,
                    display: "grid",
                    gap: 14,
                  }}
                >
                  <div>
                    <div className="field-label">
                      <label>PUBLIC URL</label>
                    </div>

                    <a
                      href={sessionUrl}
                      target="_blank"
                      rel="noreferrer"
                      style={{
                        color: "#a78bfa",
                        overflowWrap: "anywhere",
                      }}
                    >
                      {sessionUrl}
                    </a>
                  </div>

                  <div>
                    <div className="field-label">
                      <label>SESSION DURATION</label>
                    </div>
                    <strong>{selectedDurationLabel}</strong>
                  </div>

                  <div>
                    <div className="field-label">
                      <label>STARTED AT</label>
                    </div>
                    <strong>{formatDate(sessionStartedAt)}</strong>
                  </div>

                  <div>
                    <div className="field-label">
                      <label>EXPIRES AT</label>
                    </div>
                    <strong>{formatDate(sessionExpiresAt)}</strong>
                  </div>
                </div>

                <div className="start-row" style={{ marginTop: 24 }}>
                  <div className="start-info">
                    <span className="status-dot" />
                    <span>Session is running</span>
                  </div>

                  <button
                    className="start-button"
                    onClick={handleStopSharing}
                    disabled={isStopping}
                    style={{
                      background: "#dc4545",
                      opacity: isStopping ? 0.7 : 1,
                    }}
                  >
                    <Radio size={17} />
                    {isStopping ? "Stopping..." : "Stop sharing"}
                  </button>
                </div>
              </div>
            ) : (
              <section className="empty-state secondary-empty">
                <div className="empty-icon">
                  <Radio size={23} />
                </div>

                <strong>No active sessions</strong>
                <p>Start sharing a local application to see it here.</p>

                <button
                  className="text-button"
                  onClick={() => setActiveNav("Dashboard")}
                >
                  Go to dashboard
                </button>
              </section>
            )}
          </div>
        ) : activeNav === "About" ? (
          <div className="page-container secondary-page">
            <div className="eyebrow">GET TO KNOW THE PRODUCT</div>
            <h1>About easeDemo</h1>
            <p>
              Share your locally running projects with anyone, without
              deploying them.
            </p>

            <section
              className="hero-banner"
              style={{ marginTop: 28, minHeight: 260 }}
            >
              <div className="hero-content">
                <div className="hero-tag">
                  <Zap size={13} />
                  BUILT FOR DEVELOPERS
                </div>
                <h2>
                  Your local project.
                  <br />
                  Accessible anywhere.
                </h2>
                <p>
                  easeDemo creates a secure route to an application running on
                  your machine, so another person can preview and interact with
                  it through a browser — without you deploying it first.
                </p>
                <div className="hero-features">
                  <span>
                    <Globe size={15} /> Public link
                  </span>
                  <span>
                    <ShieldCheck size={15} /> Password protected
                  </span>
                </div>
              </div>
              <div className="hero-graphic" aria-hidden="true">
                <div className="graphic-ring ring-one" />
                <div className="graphic-ring ring-two" />
                <div className="graphic-center">
                  <Globe size={43} />
                </div>
                <div className="graphic-node node-one">
                  <Code2 size={17} />
                </div>
                <div className="graphic-node node-two">
                  <LockKeyhole size={17} />
                </div>
                <div className="graphic-node node-three">
                  <ExternalLink size={17} />
                </div>
              </div>
            </section>

            <div className="section-heading" style={{ marginTop: 32 }}>
              <div>
                <h3>How easeDemo works</h3>
                <p>From localhost to a shareable preview in a few steps.</p>
              </div>
            </div>

            <section className="setup-card">
              <div className="project-panel" style={{ marginTop: 0 }}>
                <div className="project-icon">
                  <SquareTerminal size={22} />
                </div>
                <div className="project-details">
                  <strong>1. Choose your local application</strong>
                  <span>
                    easeDemo detects running applications, or you can enter a
                    port manually.
                  </span>
                </div>
              </div>
              <div className="project-panel">
                <div className="project-icon">
                  <LockKeyhole size={22} />
                </div>
                <div className="project-details">
                  <strong>2. Protect the session</strong>
                  <span>
                    Set a password and choose how long the sharing session
                    should remain active.
                  </span>
                </div>
              </div>
              <div className="project-panel">
                <div className="project-icon">
                  <Network size={22} />
                </div>
                <div className="project-details">
                  <strong>3. Share the public link</strong>
                  <span>
                    Send the generated URL to someone. They can open it in their
                    browser and enter the password.
                  </span>
                </div>
              </div>
              <div className="project-panel">
                <div className="project-icon">
                  <Clock3 size={22} />
                </div>
                <div className="project-details">
                  <strong>4. Access expires automatically</strong>
                  <span>
                    The session ends when its selected duration runs out, or
                    when you stop sharing manually.
                  </span>
                </div>
              </div>
            </section>

            <div className="section-heading" style={{ marginTop: 32 }}>
              <div>
                <h3>What makes it useful?</h3>
                <p>The essentials for sharing work in progress.</p>
              </div>
            </div>

            <div
              className="about-feature-grid"
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))",
                gap: 14,
              }}
            >
              <section
                className="empty-state"
                style={{
                  textAlign: "left",
                  alignItems: "flex-start",
                }}
              >
                <div className="empty-icon">
                  <Globe size={22} />
                </div>
                <strong>No deployment required</strong>
                <p>
                  Share an app while it is still running on your development
                  machine.
                </p>
              </section>
              <section
                className="empty-state"
                style={{
                  textAlign: "left",
                  alignItems: "flex-start",
                }}
              >
                <div className="empty-icon">
                  <ShieldCheck size={22} />
                </div>
                <strong>Password-protected access</strong>
                <p>
                  Require a password before visitors can access the shared
                  application.
                </p>
              </section>
              <section
                className="empty-state"
                style={{
                  textAlign: "left",
                  alignItems: "flex-start",
                }}
              >
                <div className="empty-icon">
                  <Clock3 size={22} />
                </div>
                <strong>Time-limited sessions</strong>
                <p>
                  Choose a duration and let easeDemo end the session
                  automatically.
                </p>
              </section>
              <section
                className="empty-state"
                style={{
                  textAlign: "left",
                  alignItems: "flex-start",
                }}
              >
                <div className="empty-icon">
                  <Code2 size={22} />
                </div>
                <strong>Made for development workflows</strong>
                <p>
                  Useful for demos, reviews, feedback, and showing work in
                  progress.
                </p>
              </section>
            </div>

            <div
              className="integration-note"
              style={{ marginTop: 24, textAlign: "center" }}
            >
              easeDemo · Version 1.0.0 · Made for developers.
            </div>
          </div>
        ) : activeNav === "Feedback" ? (
          <div className="page-container secondary-page">
            <div className="eyebrow">HELP US IMPROVE</div>
            <h1>Share your feedback</h1>
            <p>
              Your suggestions help shape the next version of easeDemo.
            </p>

            <section
              className="setup-card"
              style={{ marginTop: 28, maxWidth: 760 }}
            >
              <div className="card-top">
                <div className="card-title-icon">
                  <MessageSquare size={19} />
                </div>
                <div>
                  <h3>What could be better?</h3>
                  <p>
                    Tell us about an idea, issue, or anything that could improve
                    your experience.
                  </p>
                </div>
              </div>

              <div className="field-label" style={{ marginTop: 24 }}>
                <label htmlFor="feedback-type">FEEDBACK TYPE</label>
              </div>
              <select
                id="feedback-type"
                value={feedbackType}
                onChange={(e) => setFeedbackType(e.target.value)}
                style={{
                  width: "100%",
                  marginTop: 9,
                  padding: "12px 13px",
                  borderRadius: 9,
                  color: "inherit",
                  background: "#171923",
                  border: "1px solid rgba(255,255,255,0.12)",
                  outline: "none",
                }}
              >
                <option value="Improvement">Feature or improvement idea</option>
                <option value="Bug">Report a bug</option>
                <option value="General">General feedback</option>
              </select>

              <div className="field-label" style={{ marginTop: 22 }}>
                <label htmlFor="feedback-message">YOUR MESSAGE</label>
                <span>Be as specific as you can.</span>
              </div>
              <textarea
                id="feedback-message"
                value={feedbackMessage}
                onChange={(e) => setFeedbackMessage(e.target.value)}
                placeholder="What did you expect? What happened? What would make easeDemo better?"
                maxLength={3000}
                rows={7}
                style={{
                  width: "100%",
                  boxSizing: "border-box",
                  marginTop: 9,
                  padding: 13,
                  resize: "vertical",
                  borderRadius: 9,
                  color: "inherit",
                  background: "#171923",
                  border: "1px solid rgba(255,255,255,0.12)",
                  outline: "none",
                  font: "inherit",
                  lineHeight: 1.6,
                }}
              />
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  marginTop: 6,
                  fontSize: 11,
                  opacity: 0.65,
                }}
              >
                <span>Do not include passwords or sensitive information.</span>
                <span>{feedbackMessage.length}/3000</span>
              </div>

              <div className="field-label" style={{ marginTop: 22 }}>
                <label htmlFor="feedback-email">
                  CONTACT EMAIL{" "}
                  <span style={{ opacity: 0.65, fontWeight: 400 }}>
                    · OPTIONAL
                  </span>
                </label>
                <span>Only include this if you would like a reply.</span>
              </div>
              <input
                id="feedback-email"
                type="email"
                value={feedbackEmail}
                onChange={(e) => setFeedbackEmail(e.target.value)}
                placeholder="you@example.com"
                maxLength={254}
                style={{
                  width: "100%",
                  boxSizing: "border-box",
                  marginTop: 9,
                  padding: "12px 13px",
                  borderRadius: 9,
                  color: "inherit",
                  background: "#171923",
                  border: "1px solid rgba(255,255,255,0.12)",
                  outline: "none",
                }}
              />

              <div className="security-note" style={{ marginTop: 20 }}>
                <ShieldCheck size={15} />
                Your email address is optional. Your private contact details
                and the team's email address will not be displayed in this
                form.
              </div>

              <div className="card-divider" />
              <div className="start-row">
                <div className="start-info">
                  <span className="status-dot muted" />
                  <span>Feedback delivery is being connected.</span>
                </div>
                <button
                  className="start-button"
                  type="button"
                  disabled
                  title="Feedback submission will be enabled after the backend is connected."
                  style={{ opacity: 0.55, cursor: "not-allowed" }}
                >
                  <Send size={16} /> Send feedback
                </button>
              </div>
              <div className="integration-note">
                Your message is not sent or stored yet. Feedback delivery
                through EmailJS will be configured in a future update.
              </div>
            </section>

            <div
              className="empty-state"
              style={{
                marginTop: 18,
                maxWidth: 760,
                flexDirection: "row",
                textAlign: "left",
                justifyContent: "flex-start",
                gap: 14,
              }}
            >
              <div className="empty-icon">
                <ShieldCheck size={21} />
              </div>
              <div>
                <strong>Privacy by design</strong>
                <p style={{ marginTop: 5 }}>
                  Feedback delivery will be handled through EmailJS. Private
                  email account credentials will not be included in the desktop
                  application.
                </p>
              </div>
            </div>
          </div>
        ) : (
          <div className="page-container secondary-page">
            <div className="eyebrow">WORKSPACE</div>
            <h1>Settings</h1>
            <p>Manage your easeDemo desktop application preferences.</p>

            <div className="empty-state secondary-empty">
              <div className="empty-icon">
                <Settings size={23} />
              </div>

              <strong>Settings are coming soon</strong>
              <p>This section will be implemented in a later milestone.</p>

              <button
                className="text-button"
                onClick={() => setActiveNav("Dashboard")}
              >
                Back to dashboard
              </button>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

export default App;

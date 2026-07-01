import { useEffect, useState } from "react";

// Structure of repository data returned by the backend
interface Repository {
  id: number;
  name: string;
  full_name: string;
  html_url: string;
  description: string | null;
}

export default function App() {
  const [installationId, setInstallationId] = useState<string | null>(null);
  const [status, setStatus] = useState<"idle" | "loading" | "success" | "error">("idle");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [repositories, setRepositories] = useState<Repository[]>([]);

  useEffect(() => {
    // 1. Read installation_id from URL
    // When the user installs the app, GitHub redirects back to the callback URL, e.g.:
    // http://localhost:5173/github/callback?installation_id=123456&setup_action=install
    const path = window.location.pathname;
    if (path === "/github/callback") {
      const params = new URLSearchParams(window.location.search);
      const id = params.get("installation_id");
      if (id) {
        setInstallationId(id);
        sendInstallationId(id);
      } else {
        setStatus("error");
        setErrorMsg("Callback reached but installation_id was not found in the URL query parameters.");
      }
    }
  }, []);

  // 2. Send the installation_id to the backend for verification and repository fetch
  const sendInstallationId = async (id: string) => {
    setStatus("loading");
    try {
      const response = await fetch("http://localhost:3000/api/github/install", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ installationId: id }),
      });

      const data = await response.json();

      if (response.ok && data.success) {
        setStatus("success");
        setRepositories(data.repositories || []);
      } else {
        setStatus("error");
        setErrorMsg(data.message || "Failed to verify the installation ID with the backend.");
      }
    } catch (err: any) {
      setStatus("error");
      setErrorMsg(err.message || "Failed to communicate with the backend server. Make sure it is running.");
    }
  };

  // 3. Initiate connection by redirecting the user to the backend's install router
  const handleConnect = () => {
    window.location.href = "http://localhost:3000/api/github/connect";
  };

  return (
    <div>
      <h1>GitHub App Authentication Demo</h1>

      {/* Main landing state: Show Connect button if not in callback flow */}
      {status === "idle" && !installationId && (
        <div>
          <p>Click the button below to install the GitHub App onto your profile or organization.</p>
          <button onClick={handleConnect}>Connect GitHub</button>
        </div>
      )}

      {/* Verification & Results view */}
      {installationId && (
        <div>
          <h2>GitHub Callback URL Parsed</h2>
          <p>Installation ID: {installationId}</p>

          {status === "loading" && <p>Exchanging installation ID for token & loading repositories...</p>}

          {status === "success" && (
            <div>
              <p>Success message: GitHub App authentication works! Token obtained successfully.</p>
              
              <h3>Accessible Repositories ({repositories.length})</h3>
              {repositories.length === 0 ? (
                <p>No repositories found. Ensure you selected at least one repository during installation.</p>
              ) : (
                <ul>
                  {repositories.map((repo) => (
                    <li key={repo.id}>
                      <strong>{repo.name}</strong> - <a href={repo.html_url} target="_blank" rel="noreferrer">{repo.full_name}</a>
                      {repo.description && <p>{repo.description}</p>}
                    </li>
                  ))}
                </ul>
              )}
              
              <p>
                <a href="/">Reset and Go Home</a>
              </p>
            </div>
          )}

          {status === "error" && (
            <div>
              <p>Error message: {errorMsg}</p>
              <p>
                <a href="/">Reset and Go Home</a>
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

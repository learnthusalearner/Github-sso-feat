import express from "express";
import * as dotenv from "dotenv";

// Load environment variables from .env file
dotenv.config();

const app = express();
const port = process.env.PORT || 3000;

// Enable CORS and JSON parsing middleware
app.use(express.json());
app.use((req, res, next) => {
  // Allow requests from Vite frontend dev server (port 5173)
  res.header("Access-Control-Allow-Origin", "http://localhost:5173");
  res.header("Access-Control-Allow-Headers", "Origin, X-Requested-With, Content-Type, Accept");
  res.header("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  if (req.method === "OPTIONS") {
    return res.sendStatus(200);
  }
  next();
});

// Guard checks for missing environment variables
if (!process.env.GITHUB_APP_ID || !process.env.GITHUB_PRIVATE_KEY) {
  console.warn("\n================================================================================");
  console.warn("WARNING: GITHUB_APP_ID and/or GITHUB_PRIVATE_KEY are missing from .env!");
  console.warn("Please populate backend/.env with your GitHub App credentials to run the app.");
  console.warn("================================================================================\n");
}

// Normalize private key.
// Handles standard multiline keys, keys with literal '\n' characters, and base64 encoded keys.
let privateKey = process.env.GITHUB_PRIVATE_KEY || "";
if (privateKey.startsWith("base64:")) {
  privateKey = Buffer.from(privateKey.substring(7), "base64").toString("utf-8");
} else {
  privateKey = privateKey.replace(/\\n/g, "\n");
}

// Helper to dynamically load @octokit/app (a pure ESM package) inside CommonJS runtime.
const loadOctokitApp = async () => {
  const { App } = await (new Function('return import("@octokit/app")')() as Promise<typeof import("@octokit/app")>);
  return App;
};

// Singleton App instance variable
let gitHubAppInstance: any = null;

/**
 * 1. Dynamically initialize the GitHub App instance.
 * 
 * We dynamically load the App class to bypass Node CommonJS/ESM compatibility issues.
 * The App instance is pre-configured with App ID, Private Key, and OAuth credentials.
 */
const initGitHubApp = async () => {
  if (gitHubAppInstance) return gitHubAppInstance;
  
  const AppClass = await loadOctokitApp();
  gitHubAppInstance = new AppClass({
    appId: process.env.GITHUB_APP_ID || "",
    privateKey: privateKey,
    oauth: {
      clientId: process.env.GITHUB_CLIENT_ID || "",
      clientSecret: process.env.GITHUB_CLIENT_SECRET || "",
    },
  });
  return gitHubAppInstance;
};

/**
 * Endpoint: GET /api/github/connect
 * 
 * Redirects the user directly to the GitHub App installation page.
 * We dynamically fetch the app slug / installation URL from the GitHub API
 * by using the App-authenticated client (gitHubApp.octokit).
 */
app.get("/api/github/connect", async (req, res) => {
  try {
    // Dynamically retrieve the authenticated GitHub App instance
    const appInstance = await initGitHubApp();
    // Authenticate as the App itself using the App ID & Private Key JWT.
    // The App client handles the JWT generation automatically under the hood.
    const { data: appData } = await appInstance.octokit.request("GET /app");

    const htmlUrl = (appData as any)?.html_url;
    if (!htmlUrl) {
      throw new Error("Could not retrieve HTML URL from GitHub App metadata.");
    }

    // The installation URL is the HTML URL of the app followed by /installations/new
    // Example: https://github.com/apps/your-app-slug/installations/new
    const installUrl = `${htmlUrl}/installations/new`;
    console.log(`Redirecting user to GitHub App installation page: ${installUrl}`);
    
    res.redirect(installUrl);
  } catch (error: any) {
    console.error("Error retrieving GitHub App details:", error);
    res.status(500).json({
      success: false,
      message: "Failed to construct GitHub App installation URL. Check your environment variables and private key.",
      error: error.message || error
    });
  }
});

/**
 * Endpoint: POST /api/github/install
 * 
 * Receives the installationId from the frontend.
 * Obtains an installation access token (Installation Octokit) and lists
 * the repositories that installation has access to.
 */
app.post("/api/github/install", async (req, res) => {
  const { installationId } = req.body;

  if (!installationId) {
    return res.status(400).json({
      success: false,
      message: "Missing installationId in request body."
    });
  }

  try {
    console.log(`Received request to verify installation ID: ${installationId}`);

    // Dynamically retrieve the authenticated GitHub App instance
    const appInstance = await initGitHubApp();

    /**
     * 2. Obtain an Installation Octokit client instance.
     * 
     * app.getInstallationOctokit(installationId) does the following automatically:
     * - Generates a JWT signed with the App's Private Key.
     * - Sends a request to: POST /app/installations/:installation_id/access_tokens
     * - GitHub returns a short-lived (1-hour) installation access token.
     * - Returns an Octokit instance pre-configured to use that token.
     */
    const octokit = await appInstance.getInstallationOctokit(Number(installationId));

    /**
     * 3. Fetch repositories accessible to this installation.
     * 
     * Using the Installation-authenticated Octokit, retrieve all repositories
     * that this installation is allowed to see.
     */
    const response = await octokit.request("GET /installation/repositories");
    const repoList = response.data.repositories.map((repo: any) => ({
      id: repo.id,
      name: repo.name,
      full_name: repo.full_name,
      html_url: repo.html_url,
      description: repo.description
    }));

    console.log(`Successfully fetched ${repoList.length} repositories for installation: ${installationId}`);

    // Return response in the format requested by the user
    return res.json({
      success: true,
      installationId: String(installationId),
      repositories: repoList
    });
  } catch (error: any) {
    console.error(`Error authenticating installation ID ${installationId}:`, error);
    return res.status(500).json({
      success: false,
      installationId: String(installationId),
      message: "Failed to authenticate or fetch repositories for this installation.",
      error: error.message || error
    });
  }
});

app.listen(port, () => {
  console.log(`Backend server running at http://localhost:${port}`);
});

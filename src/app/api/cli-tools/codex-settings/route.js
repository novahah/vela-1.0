import { versionedCliBaseUrl } from "open-sse/utils/compatibleEndpoint.js";
import { NextResponse } from "next/server";
import { destinationConflict, explicitCliKey, invalidConfig, readForUpdate, validSections, validStrings } from "../settingsGuard.js";
import { exec } from "child_process";
import { promisify } from "util";
import fs from "fs/promises";
import path from "path";
import os from "os";
import { parseTOML, stringifyTOML } from "confbox";

export const dynamic = "force-dynamic";

const execAsync = promisify(exec);

const getCodexDir = () => path.join(os.homedir(), ".codex");
const getCodexConfigPath = () => path.join(getCodexDir(), "config.toml");

const readCodexForUpdate = () => readForUpdate(getCodexConfigPath(), config => {
  const vela = config.model_providers?.vela;
  return validSections(config.agents, config.model_providers, vela, vela?.http_headers) &&
    validStrings(config.model, config.model_provider, config.agents?.default_subagent_model, vela?.base_url, vela?.http_headers?.Authorization);
}, parseTOML);

// Check if codex CLI is installed (via which/where or config file exists)
const checkCodexInstalled = async () => {
  try {
    const isWindows = os.platform() === "win32";
    const command = isWindows ? "where codex" : "which codex";
    const env = isWindows
      ? { ...process.env, PATH: `${process.env.APPDATA}\\npm;${process.env.PATH}` }
      : process.env;
    await execAsync(command, { windowsHide: true, env });
    return true;
  } catch {
    try {
      await fs.access(getCodexConfigPath());
      return true;
    } catch {
      return false;
    }
  }
};

// Read current config.toml
const readConfig = async () => {
  try {
    const configPath = getCodexConfigPath();
    const content = await fs.readFile(configPath, "utf-8");
    return content;
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
};

// Check if config has Vela settings
const hasVelaConfig = (config) => {
  if (!config) return false;
  return config.includes("model_provider = \"vela\"") || config.includes("[model_providers.vela]");
};

// GET - Check codex CLI and read current settings
export async function GET() {
  try {
    const isInstalled = await checkCodexInstalled();
    
    if (!isInstalled) {
      return NextResponse.json({
        installed: false,
        config: null,
        message: "Codex CLI is not installed",
      });
    }

    const config = await readConfig();

    return NextResponse.json({
      installed: true,
      config,
      hasVela: hasVelaConfig(config),
      configPath: getCodexConfigPath(),
    });
  } catch (error) {
    console.log("Error checking codex settings:", error);
    return NextResponse.json({ error: "Failed to check codex settings" }, { status: 500 });
  }
}

// POST - Update Vela settings (merge with existing config)
export async function POST(request) {
  try {
    const { baseUrl, apiKey, model, subagentModel } = await request.json();
    const normalizedBaseUrl = versionedCliBaseUrl(baseUrl);
    if (!normalizedBaseUrl || !validStrings(apiKey, model, subagentModel) || !apiKey?.trim() || !model?.trim()) {
      return NextResponse.json({ error: "baseUrl, apiKey and model are required" }, { status: 400 });
    }

    const codexDir = getCodexDir();
    const configPath = getCodexConfigPath();

    // Ensure directory exists
    await fs.mkdir(codexDir, { recursive: true });

    let parsed;
    try {
      parsed = await readCodexForUpdate() ?? {};
    } catch {
      return invalidConfig();
    }

    // The dashboard can resubmit the active provider's preselected header.
    const authorization = `Bearer ${apiKey.trim()}`;
    parsed.model_providers ??= {};
    const providers = parsed.model_providers;
    for (const previous of [providers[parsed.model_provider], providers.vela]) {
      const header = previous?.http_headers?.Authorization;
      if (explicitCliKey(apiKey) && typeof header === "string" && header.trim().replace(/^Bearer\s+/i, "Bearer ") === authorization &&
          versionedCliBaseUrl(previous.base_url) !== normalizedBaseUrl) return destinationConflict();
    }

    // Select Vela without replacing any other configured provider.
    parsed.model = model;
    parsed.model_provider = "vela";

    // Custom providers ignore auth.json - the key must travel as a static header
    providers.vela = {
      name: "Vela",
      base_url: normalizedBaseUrl,
      wire_api: "responses",
      http_headers: { Authorization: authorization },
    };

    // Custom roles under agents.<role> belong to the user; keep them intact.
    parsed.agents ??= {};
    parsed.agents.default_subagent_model = subagentModel || model;

    // Write merged config
    const configContent = stringifyTOML(parsed);
    await fs.writeFile(configPath, configContent);

    return NextResponse.json({
      success: true,
      message: "Codex settings applied successfully!",
      configPath,
    });
  } catch (error) {
    console.log("Error updating codex settings:", error);
    return NextResponse.json({ error: "Failed to update codex settings" }, { status: 500 });
  }
}

// DELETE - Remove Vela settings only (keep other settings)
export async function DELETE() {
  try {
    const configPath = getCodexConfigPath();

    let parsed;
    try {
      parsed = await readCodexForUpdate();
    } catch {
      return invalidConfig();
    }
    if (!parsed) return NextResponse.json({ success: true, message: "No config file to reset" });

    // Remove Vela related root fields only if they point to Vela
    if (parsed.model_provider === "vela") {
      delete parsed.model;
      delete parsed.model_provider;
      delete parsed.agents?.default_subagent_model;
    }

    // Remove Vela provider section
    delete parsed.model_providers?.vela;

    // Write updated config
    const configContent = stringifyTOML(parsed);
    await fs.writeFile(configPath, configContent);

    // Vela stores its API key only in the provider block. Leave Codex auth.json untouched.
    return NextResponse.json({
      success: true,
      message: "Vela settings removed successfully",
    });
  } catch (error) {
    console.log("Error resetting codex settings:", error);
    return NextResponse.json({ error: "Failed to reset codex settings" }, { status: 500 });
  }
}

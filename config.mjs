import fs from "node:fs";
import path from "node:path";

const DEFAULT_RUN_URL = "https://api.dify.ai/v1/workflows/run";
const CONFIG_FILE_NAMES = ["config.local.json", "config.json"];

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function readJsonFile(filePath) {
  try {
    const raw = fs.readFileSync(filePath, "utf8");
    const parsed = JSON.parse(raw);
    return isPlainObject(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function uniquePaths(paths) {
  return [...new Set(paths.filter(Boolean))];
}

export function resolveConfigSearchPaths(searchDirs = []) {
  return uniquePaths(searchDirs.flatMap((dir) => {
    return CONFIG_FILE_NAMES.map((fileName) => path.join(dir, fileName));
  }));
}

export function loadAppConfig(options = {}) {
  const envConfig = {
    difyRunUrl: process.env.DIFY_RUN_URL,
    mainWorkflowKey: process.env.DIFY_MAIN_KEY,
    subWorkflowKey: process.env.DIFY_SUB_KEY
  };

  const configPaths = resolveConfigSearchPaths(options.searchDirs || []);
  let fileConfig = null;
  let configPath = null;

  for (const candidatePath of configPaths) {
    const parsed = readJsonFile(candidatePath);
    if (parsed) {
      fileConfig = parsed;
      configPath = candidatePath;
      break;
    }
  }

  const merged = {
    difyRunUrl: DEFAULT_RUN_URL,
    ...fileConfig,
    ...Object.fromEntries(
      Object.entries(envConfig).filter(([, value]) => typeof value === "string" && value.trim())
    )
  };

  return {
    difyRunUrl: merged.difyRunUrl || DEFAULT_RUN_URL,
    mainWorkflowKey: merged.mainWorkflowKey || "",
    subWorkflowKey: merged.subWorkflowKey || "",
    configPath
  };
}

export function getMissingConfigFields(config) {
  const missing = [];
  if (!config.mainWorkflowKey) missing.push("mainWorkflowKey");
  if (!config.subWorkflowKey) missing.push("subWorkflowKey");
  return missing;
}

import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { getMissingConfigFields, loadAppConfig } from "./config.mjs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DEFAULT_PORT = Number(process.env.PORT || 8080);

const CONTENT_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon"
};

function sendJson(res, statusCode, data) {
  const payload = JSON.stringify(data);
  res.writeHead(statusCode, { "Content-Type": "application/json; charset=utf-8" });
  res.end(payload);
}

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function collectJsonBody(req) {
  return new Promise((resolve, reject) => {
    let body = "";

    req.on("data", (chunk) => {
      body += chunk;
      if (body.length > 1_000_000) {
        reject(new Error("Request body too large"));
      }
    });

    req.on("end", () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch {
        reject(new Error("Request body is not valid JSON"));
      }
    });

    req.on("error", reject);
  });
}

async function runWorkflowWithInputs(runUrl, apiKey, inputs, user = "task-tree-ui") {
  const response = await fetch(runUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      inputs,
      response_mode: "blocking",
      user
    })
  });

  const responseText = await response.text();
  let jsonData;
  try {
    jsonData = responseText ? JSON.parse(responseText) : {};
  } catch {
    jsonData = { raw: responseText };
  }

  return {
    status: response.status,
    data: jsonData
  };
}

async function handleWorkflowApi(req, res, apiKey, runUrl) {
  if (!apiKey) {
    sendJson(res, 500, { error: "Workflow API key is not configured on server" });
    return;
  }

  try {
    const body = await collectJsonBody(req);
    const bodyInputs = isPlainObject(body?.inputs) ? body.inputs : null;
    const fallbackTask = typeof body?.task === "string" ? body.task.trim() : "";
    const fallbackSubTask = typeof body?.sub_task === "string" ? body.sub_task.trim() : "";

    let inputs = bodyInputs;
    if (!inputs) {
      if (fallbackTask) {
        inputs = { task: fallbackTask };
      } else if (fallbackSubTask) {
        inputs = { sub_task: fallbackSubTask };
      }
    }

    if (!isPlainObject(inputs)) {
      sendJson(res, 400, { error: "Missing inputs object" });
      return;
    }

    const user = typeof body?.user === "string" && body.user.trim() ? body.user.trim() : "task-tree-ui";
    const result = await runWorkflowWithInputs(runUrl, apiKey, inputs, user);
    sendJson(res, result.status, result.data);
  } catch (error) {
    sendJson(res, 500, { error: error?.message || "Proxy call failed" });
  }
}

function serveStatic(req, res) {
  const rawPath = req.url.split("?")[0];
  const pathname = rawPath === "/" ? "/index.html" : rawPath;
  const normalizedPath = path.normalize(path.join(__dirname, pathname));

  if (!normalizedPath.startsWith(__dirname)) {
    res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Forbidden");
    return;
  }

  fs.readFile(normalizedPath, (error, content) => {
    if (error) {
      res.writeHead(error.code === "ENOENT" ? 404 : 500, { "Content-Type": "text/plain; charset=utf-8" });
      res.end(error.code === "ENOENT" ? "Not Found" : "Internal Server Error");
      return;
    }

    const ext = path.extname(normalizedPath).toLowerCase();
    const contentType = CONTENT_TYPES[ext] || "application/octet-stream";
    res.writeHead(200, { "Content-Type": contentType });
    res.end(content);
  });
}

function createAppServer(runtimeConfig) {
  return http.createServer(async (req, res) => {
    if (req.method === "POST" && req.url === "/api/main") {
      await handleWorkflowApi(req, res, runtimeConfig.mainWorkflowKey, runtimeConfig.difyRunUrl);
      return;
    }

    if (req.method === "POST" && req.url === "/api/sub") {
      await handleWorkflowApi(req, res, runtimeConfig.subWorkflowKey, runtimeConfig.difyRunUrl);
      return;
    }

    serveStatic(req, res);
  });
}

export function startServer(port = DEFAULT_PORT, options = {}) {
  const runtimeConfig = options.runtimeConfig || loadAppConfig({
    searchDirs: options.searchDirs || [process.cwd(), __dirname]
  });
  const server = createAppServer(runtimeConfig);

  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, () => {
      server.off("error", reject);
      resolve(server);
    });
  });
}

if (process.argv[1] === __filename) {
  const runtimeConfig = loadAppConfig({ searchDirs: [process.cwd(), __dirname] });
  const missingFields = getMissingConfigFields(runtimeConfig);

  if (missingFields.length > 0) {
    console.error(
      `Missing Dify config: ${missingFields.join(", ")}. Create config.local.json from config.example.json or set environment variables.`
    );
    process.exit(1);
  }

  startServer(DEFAULT_PORT, { runtimeConfig })
    .then(() => {
      console.log(`Server running at http://localhost:${DEFAULT_PORT}`);
      if (runtimeConfig.configPath) {
        console.log(`Loaded config from ${runtimeConfig.configPath}`);
      }
      console.log("POST /api/main -> Dify main workflow");
      console.log("POST /api/sub  -> Dify sub workflow");
    })
    .catch((error) => {
      console.error(error);
      process.exit(1);
    });
}

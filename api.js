function safeParseJSON(rawValue, fallbackValue) {
  try {
    return JSON.parse(rawValue);
  } catch {
    return fallbackValue;
  }
}

function parseMaybeJson(value) {
  if (typeof value !== "string") return value;
  const trimmed = value.trim();
  if (!trimmed) return value;
  if (!trimmed.startsWith("{") && !trimmed.startsWith("[")) return value;
  return safeParseJSON(trimmed, value);
}

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function normalizeNode(node) {
  const title = typeof node?.title === "string" && node.title.trim() ? node.title.trim() : "未命名任务";

  const parsedChildren = parseMaybeJson(node?.children);
  const parsedSteps = parseMaybeJson(node?.steps);

  const rawChildren = Array.isArray(parsedChildren)
    ? parsedChildren
    : Array.isArray(parsedSteps)
      ? parsedSteps
      : [];

  const children = rawChildren.map((child) => {
    if (typeof child === "string") {
      return { title: child, children: [] };
    }
    return normalizeNode(child);
  });

  return { title, children };
}

function normalizeChildren(children) {
  return Array.isArray(children) ? children.map((item) => normalizeNode(item)) : [];
}

function cloneNode(node) {
  return {
    title: node.title,
    children: Array.isArray(node.children) ? node.children.map(cloneNode) : []
  };
}

function cloneChildren(children) {
  return Array.isArray(children) ? children.map(cloneNode) : [];
}

function extractOutputs(response) {
  const raw = response?.data?.outputs ?? response?.outputs ?? response?.data ?? response;
  return parseMaybeJson(raw);
}

function toReadableError(status, payload, fallbackText) {
  const message = simplifyServiceMessage(payload?.message || payload?.error || fallbackText || "");
  return new Error(`API 请求失败（${status}）：${message}`);
}

function simplifyServiceMessage(rawMessage) {
  let text = String(rawMessage || "").replace(/\\"/g, "\"").replace(/\\n/g, " ").trim();
  if (!text) return "未知错误";

  text = text.replace(/req_id:\s*[a-z0-9]+\s*/gi, "");
  text = text.replace(/^PluginInvokeError:\s*/i, "");
  text = text.replace(/\s+/g, " ").trim();

  if (text.includes("System is too busy now")) return "模型服务繁忙，请稍后重试";
  if (text.includes("Request processing failed due to an unknown error")) return "模型服务异常，请稍后重试";
  if (text.includes("status code 503")) return "模型服务繁忙，请稍后重试";
  if (text.includes("status code 500")) return "模型服务异常，请稍后重试";

  if (text.length > 140) {
    text = `${text.slice(0, 140)}...`;
  }

  return text;
}

function shouldRetry(statusCode, errorText) {
  if (statusCode >= 500) return true;
  const text = String(errorText || "");
  return text.includes("模型服务繁忙")
    || text.includes("模型服务异常")
    || text.includes("status code 500")
    || text.includes("status code 503")
    || text.includes("unknown error");
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function extractWorkflowRunStatus(response) {
  const runData = response?.data;
  if (!isPlainObject(runData)) return null;

  const status = typeof runData.status === "string" ? runData.status : "";
  const error = typeof runData.error === "string" ? runData.error : "";
  return { status, error };
}

function assertWorkflowSucceeded(response, phaseText) {
  const run = extractWorkflowRunStatus(response);
  if (!run?.status) return;
  if (run.status === "succeeded") return;

  const reason = simplifyServiceMessage(run.error || run.status);
  throw new Error(`${phaseText}执行失败：${reason}`);
}

function pickMainTreeCandidate(outputs, taskText) {
  let candidate = outputs?.result ?? outputs?.tree ?? outputs?.structured_output ?? outputs;
  candidate = parseMaybeJson(candidate);

  const nestedStructuredOutput = parseMaybeJson(candidate?.structured_output);
  if (isPlainObject(nestedStructuredOutput)) {
    candidate = nestedStructuredOutput;
  }

  const candidateChildren = parseMaybeJson(candidate?.children);
  const candidateSteps = parseMaybeJson(candidate?.steps);

  if (isPlainObject(candidate) && Array.isArray(candidateSteps) && !Array.isArray(candidateChildren)) {
    candidate = {
      title: candidate.title || taskText,
      children: candidateSteps
    };
  }

  if (Array.isArray(candidate)) {
    candidate = {
      title: taskText || "主任务",
      children: candidate
    };
  }

  if (isPlainObject(candidate) && !candidate.title && Array.isArray(parseMaybeJson(candidate.children))) {
    candidate = {
      ...candidate,
      title: taskText || "主任务"
    };
  }

  return candidate;
}

function pickSubChildrenCandidate(outputs) {
  let candidate = outputs?.children ?? outputs?.result?.children ?? outputs?.result ?? [];
  candidate = parseMaybeJson(candidate);

  const nestedChildren = parseMaybeJson(candidate?.children);
  if (isPlainObject(candidate) && Array.isArray(nestedChildren)) {
    candidate = nestedChildren;
  }

  const nestedSteps = parseMaybeJson(candidate?.steps);
  if (isPlainObject(candidate) && Array.isArray(nestedSteps)) {
    candidate = nestedSteps;
  }

  return candidate;
}

export function createApi(config) {
  const childrenCache = new Map();
  const childrenInFlight = new Map();
  const retryCount = Number.isFinite(config.workflowRetryCount) ? Math.max(0, config.workflowRetryCount) : 1;
  const retryDelayMs = Number.isFinite(config.workflowRetryDelayMs) ? Math.max(0, config.workflowRetryDelayMs) : 700;

  const defaultCacheTtlMs = Number.isFinite(config.subtaskCacheTtlMs)
    ? Math.max(0, config.subtaskCacheTtlMs)
    : 5 * 60 * 1000;

  const mainTaskInputKey = config.mainTaskInputKey || "task";
  const subTaskInputKey = config.subTaskInputKey || "task";
  const mainFixedInputs = isPlainObject(config.mainFixedInputs) ? config.mainFixedInputs : {};
  const subFixedInputs = isPlainObject(config.subFixedInputs) ? config.subFixedInputs : {};

  function getCacheKey(taskTitle) {
    return typeof taskTitle === "string" ? taskTitle.trim() : "";
  }

  function nowMs() {
    return Date.now();
  }

  async function callWorkflow(url, apiKey, inputs) {
    if (config.useMock) {
      return mockWorkflow(url, inputs, config);
    }

    if (!url) {
      throw new Error("请先配置 workflow URL");
    }

    const headers = {
      "Content-Type": "application/json"
    };
    if (apiKey) {
      headers.Authorization = `Bearer ${apiKey}`;
    }

    for (let attempt = 0; attempt <= retryCount; attempt += 1) {
      const response = await fetch(url, {
        method: "POST",
        headers,
        body: JSON.stringify({
          inputs,
          response_mode: "blocking",
          user: "task-tree-ui"
        })
      });

      const responseText = await response.text();
      const payload = responseText ? safeParseJSON(responseText, null) : null;

      if (response.ok) {
        return payload ?? {};
      }

      const error = toReadableError(response.status, payload, responseText);
      if (attempt < retryCount && shouldRetry(response.status, error.message)) {
        await sleep(retryDelayMs * (attempt + 1));
        continue;
      }
      throw error;
    }

    throw new Error("请求失败，请稍后重试");
  }

  async function fetchMainTaskTree(taskText, options = {}) {
    const mergedInputs = {
      ...mainFixedInputs,
      ...(isPlainObject(options.mainInputs) ? options.mainInputs : {}),
      [mainTaskInputKey]: taskText
    };

    const response = await callWorkflow(
      config.mainWorkflowUrl,
      config.mainWorkflowApiKey ?? config.apiKey,
      mergedInputs
    );
    assertWorkflowSucceeded(response, "主任务拆解");

    const outputs = extractOutputs(response);
    const candidate = pickMainTreeCandidate(outputs, taskText);

    if (!isPlainObject(candidate)) {
      throw new Error("主任务拆解返回格式不正确");
    }

    const hasTitle = typeof candidate.title === "string" && candidate.title.trim().length > 0;
    const hasChildren = Array.isArray(parseMaybeJson(candidate.children)) || Array.isArray(parseMaybeJson(candidate.steps));
    if (!hasTitle && !hasChildren) {
      throw new Error("主任务拆解返回为空，请稍后重试");
    }

    return normalizeNode(candidate);
  }

  async function fetchSubTaskChildren(taskTitle, options = {}) {
    const { forceRefresh = false, cacheTtlMs = defaultCacheTtlMs } = options;
    const cacheKey = getCacheKey(taskTitle);
    const ttlMs = Number.isFinite(cacheTtlMs) ? Math.max(0, cacheTtlMs) : defaultCacheTtlMs;

    if (!forceRefresh && cacheKey && childrenCache.has(cacheKey)) {
      const cachedEntry = childrenCache.get(cacheKey);
      if (!cachedEntry.expiresAt || cachedEntry.expiresAt > nowMs()) {
        return {
          children: cloneChildren(cachedEntry.children),
          fromCache: true
        };
      }
      childrenCache.delete(cacheKey);
    }

    if (!forceRefresh && cacheKey && childrenInFlight.has(cacheKey)) {
      const pendingResult = await childrenInFlight.get(cacheKey);
      return {
        children: cloneChildren(pendingResult.children),
        fromCache: false
      };
    }

    const requestPromise = (async () => {
      const mergedInputs = {
        ...subFixedInputs,
        ...(isPlainObject(options.subInputs) ? options.subInputs : {}),
        [subTaskInputKey]: taskTitle
      };

      const response = await callWorkflow(
        config.subWorkflowUrl,
        config.subWorkflowApiKey ?? config.apiKey,
        mergedInputs
      );
      assertWorkflowSucceeded(response, "子任务细化");

      const outputs = extractOutputs(response);
      const candidate = pickSubChildrenCandidate(outputs);

      if (!Array.isArray(candidate)) {
        throw new Error("子任务细化返回格式不正确（需要 children 数组）");
      }

      const normalizedChildren = normalizeChildren(candidate);
      if (cacheKey && ttlMs > 0) {
        childrenCache.set(cacheKey, {
          children: normalizedChildren,
          expiresAt: nowMs() + ttlMs
        });
      }
      return { children: normalizedChildren };
    })();

    if (cacheKey) {
      childrenInFlight.set(cacheKey, requestPromise);
    }

    try {
      const loadedResult = await requestPromise;
      return {
        children: cloneChildren(loadedResult.children),
        fromCache: false
      };
    } finally {
      if (cacheKey) {
        childrenInFlight.delete(cacheKey);
      }
    }
  }

  function clearChildrenCache() {
    childrenCache.clear();
    childrenInFlight.clear();
  }

  return {
    fetchMainTaskTree,
    fetchSubTaskChildren,
    clearChildrenCache
  };
}

async function mockWorkflow(url, inputs, config) {
  await new Promise((resolve) => setTimeout(resolve, 500 + Math.random() * 700));

  if (url === config.mainWorkflowUrl) {
    return {
      outputs: {
        title: inputs.task,
        children: [
          { title: "需求梳理", children: [] },
          { title: "技术方案设计", children: [] },
          { title: "开发与联调", children: [] },
          { title: "测试与上线", children: [] }
        ]
      }
    };
  }

  const base = inputs.task || inputs.sub_task || "子任务";
  return {
    outputs: {
      children: [
        { title: `${base} - 子步骤 1`, children: [] },
        { title: `${base} - 子步骤 2`, children: [] },
        { title: `${base} - 子步骤 3`, children: [] }
      ]
    }
  };
}

export function createTreeView(options) {
  const { rootElement, onLoadChildren, onMessage, onProgress, onSelectNode, onNodeAction } = options;

  const STORAGE_KEY = options.completionStorageKey || "task-tree-completion-v1";

  const nodeState = new Map();
  const nodeRefs = new Map();
  const nodeData = new Map();

  let rootNode = null;
  let currentRootKey = "";
  let allCompletionData = readCompletionStore();
  let completionBucket = {};
  let selectedNodeId = "";

  function isPlainObject(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
  }

  function cloneNode(node) {
    if (!node || typeof node !== "object") return null;

    return {
      title: typeof node.title === "string" ? node.title : "",
      children: Array.isArray(node.children) ? node.children.map(cloneNode).filter(Boolean) : []
    };
  }

  function emitProgress() {
    if (typeof onProgress !== "function") return;

    const total = nodeData.size;
    const completed = [...nodeData.keys()].reduce((count, nodeId) => {
      return ensureNodeState(nodeId).completed ? count + 1 : count;
    }, 0);
    const percent = total > 0 ? Math.round((completed / total) * 100) : 0;

    onProgress({ completed, total, percent });
  }

  function emitNodeAction(action) {
    if (typeof onNodeAction === "function") {
      onNodeAction(action);
    }
  }

  function readCompletionStore() {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      return isPlainObject(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }

  function writeCompletionStore() {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(allCompletionData));
    } catch {
      // Ignore persistence errors.
    }
  }

  function loadCompletionBucket(rootTitle) {
    currentRootKey = typeof rootTitle === "string" && rootTitle.trim() ? rootTitle.trim() : "__default_root__";
    const bucket = allCompletionData[currentRootKey];
    completionBucket = isPlainObject(bucket) ? { ...bucket } : {};
  }

  function migrateRootCompletionKey(nextRootTitle) {
    const previousKey = currentRootKey;
    currentRootKey = nextRootTitle && nextRootTitle.trim() ? nextRootTitle.trim() : "__default_root__";

    if (previousKey !== currentRootKey) {
      delete allCompletionData[previousKey];
      allCompletionData[currentRootKey] = completionBucket;
      writeCompletionStore();
    }
  }

  function getPersistedCompleted(nodeId) {
    return completionBucket[nodeId] === true;
  }

  function persistCompleted(nodeId, completed) {
    if (completed) {
      completionBucket[nodeId] = true;
    } else {
      delete completionBucket[nodeId];
    }

    allCompletionData[currentRootKey] = completionBucket;
    writeCompletionStore();
  }

  function ensureNodeState(nodeId, defaults = {}) {
    if (!nodeState.has(nodeId)) {
      nodeState.set(nodeId, {
        expanded: false,
        loading: false,
        loaded: false,
        completed: false,
        errorMessage: "",
        lastChildrenRef: null,
        ...defaults
      });
    }
    return nodeState.get(nodeId);
  }

  function getPathTitles(nodeId) {
    const pathTitles = [];
    const segments = nodeId.split(".");

    for (let index = 0; index < segments.length; index += 1) {
      const currentId = segments.slice(0, index + 1).join(".");
      const currentNode = nodeData.get(currentId);
      if (currentNode?.title) {
        pathTitles.push(currentNode.title);
      }
    }

    return pathTitles;
  }

  function getNodeSelection(nodeId) {
    const node = nodeData.get(nodeId);
    if (!node) return null;

    const state = ensureNodeState(nodeId);
    const hasChildren = Array.isArray(node.children) && node.children.length > 0;

    return {
      nodeId,
      title: node.title,
      depth: nodeId.split(".").length - 1,
      completed: Boolean(state.completed),
      loading: Boolean(state.loading),
      loaded: Boolean(state.loaded),
      expanded: Boolean(state.expanded),
      errorMessage: state.errorMessage || "",
      childCount: Array.isArray(node.children) ? node.children.length : 0,
      canExpand: hasChildren,
      pathTitles: getPathTitles(nodeId)
    };
  }

  function emitSelection(nodeId = selectedNodeId) {
    if (typeof onSelectNode !== "function") return;
    onSelectNode(getNodeSelection(nodeId));
  }

  function selectNode(nodeId) {
    selectedNodeId = nodeId;

    for (const [candidateId, refs] of nodeRefs.entries()) {
      refs.row.classList.toggle("selected", candidateId === nodeId);
    }

    emitSelection(nodeId);
  }

  function syncAncestorCompletion(nodeId) {
    let cursorId = nodeId;

    while (cursorId.includes(".")) {
      cursorId = cursorId.slice(0, cursorId.lastIndexOf("."));

      const parentNode = nodeData.get(cursorId);
      if (!parentNode || !Array.isArray(parentNode.children) || parentNode.children.length === 0) {
        continue;
      }

      const allChildrenCompleted = parentNode.children.every((_, index) => {
        const childId = `${cursorId}.${index}`;
        return ensureNodeState(childId).completed;
      });

      const parentState = ensureNodeState(cursorId);
      parentState.completed = allChildrenCompleted;
      persistCompleted(cursorId, allChildrenCompleted);
      updateNodeView(parentNode, cursorId);
    }
  }

  function applyCompletionToDescendants(nodeId, completed) {
    const prefix = `${nodeId}.`;
    for (const [candidateId, candidateNode] of nodeData.entries()) {
      if (!candidateId.startsWith(prefix)) continue;
      const candidateState = ensureNodeState(candidateId);
      candidateState.completed = completed;
      persistCompleted(candidateId, completed);
      updateNodeView(candidateNode, candidateId);
    }
  }

  function setNodeCompleted(nodeId, completed, options = {}) {
    const { cascade = true, syncAncestors = true } = options;

    const state = ensureNodeState(nodeId);
    state.completed = completed;
    persistCompleted(nodeId, completed);

    const node = nodeData.get(nodeId);
    if (node) {
      updateNodeView(node, nodeId);
    }

    if (cascade) {
      applyCompletionToDescendants(nodeId, completed);
    }

    if (syncAncestors) {
      syncAncestorCompletion(nodeId);
    }

    emitProgress();
  }

  function updateNodeView(node, nodeId) {
    const state = ensureNodeState(nodeId);
    const refs = nodeRefs.get(nodeId);
    if (!refs) return;

    const hasChildren = Array.isArray(node.children) && node.children.length > 0;
    refs.childrenWrap.hidden = !state.expanded;
    refs.completeCheckbox.checked = Boolean(state.completed);
    refs.row.classList.toggle("completed", Boolean(state.completed));
    refs.row.classList.toggle("selected", selectedNodeId === nodeId);
    refs.row.classList.toggle("has-children", hasChildren);
    refs.row.classList.toggle("is-expanded", Boolean(state.expanded));
    refs.row.classList.toggle("is-loading", Boolean(state.loading));
    refs.row.classList.toggle("has-error", Boolean(state.errorMessage));
    refs.row.classList.toggle("is-leaf", !hasChildren);
    refs.row.classList.toggle("is-loaded", Boolean(state.loaded));

    if (state.loading) {
      refs.meta.textContent = "加载中...";
      refs.titleBtn.disabled = true;
      refs.toggleBtn.disabled = true;
      refs.retryBtn.disabled = true;
      refs.completeCheckbox.disabled = true;
    } else if (state.errorMessage) {
      refs.meta.textContent = "加载失败";
      refs.titleBtn.disabled = false;
      refs.toggleBtn.disabled = false;
      refs.retryBtn.disabled = false;
      refs.completeCheckbox.disabled = false;
    } else if (state.completed) {
      refs.meta.textContent = "已完成";
      refs.titleBtn.disabled = false;
      refs.toggleBtn.disabled = false;
      refs.retryBtn.disabled = false;
      refs.completeCheckbox.disabled = false;
    } else {
      refs.meta.textContent = state.loaded ? "已加载" : "未加载";
      refs.titleBtn.disabled = false;
      refs.toggleBtn.disabled = false;
      refs.retryBtn.disabled = false;
      refs.completeCheckbox.disabled = false;
    }

    refs.retryBtn.hidden = !state.errorMessage;

    if (hasChildren) {
      refs.toggleBtn.classList.remove("hidden");
      refs.toggleBtn.textContent = state.expanded ? "▾" : "▸";
    } else {
      refs.toggleBtn.classList.add("hidden");
      refs.toggleBtn.textContent = "•";
    }

    refs.titleBtn.textContent = node.title;

    if (selectedNodeId === nodeId) {
      emitSelection(nodeId);
    }
  }

  function renderChildrenIfNeeded(node, nodeId) {
    const state = ensureNodeState(nodeId);
    const refs = nodeRefs.get(nodeId);
    if (!refs) return;
    if (state.lastChildrenRef === node.children) return;

    refs.childrenWrap.innerHTML = "";

    if (!node.children.length) {
      const emptyHint = document.createElement("div");
      emptyHint.className = "empty";
      emptyHint.textContent = "该节点暂无可继续拆解的子任务";
      refs.childrenWrap.appendChild(emptyHint);
    } else {
      const subList = document.createElement("ul");
      node.children.forEach((child, index) => {
        const childId = `${nodeId}.${index}`;
        const childElement = createNodeElement(child, childId, state.completed);
        subList.appendChild(childElement);
      });
      refs.childrenWrap.appendChild(subList);
    }

    state.lastChildrenRef = node.children;

    if (state.completed) {
      applyCompletionToDescendants(nodeId, true);
    }

    syncAncestorCompletion(nodeId);
    emitProgress();
  }

  function toggleExpand(node, nodeId, forcedExpanded = null) {
    const state = ensureNodeState(nodeId);
    const nextExpanded = forcedExpanded === null ? !state.expanded : forcedExpanded;
    state.expanded = nextExpanded;

    if (state.expanded) {
      renderChildrenIfNeeded(node, nodeId);
    }

    updateNodeView(node, nodeId);
    emitNodeAction({ type: nextExpanded ? "expanded" : "collapsed", nodeId, title: node.title });
  }

  async function loadNodeChildren(node, nodeId, options = {}) {
    const state = ensureNodeState(nodeId);
    const { forceRefresh = false } = options;

    if (state.loading) return;

    state.loading = true;
    state.errorMessage = "";
    updateNodeView(node, nodeId);

    try {
      const loadResult = await onLoadChildren(node, { forceRefresh });
      const children = Array.isArray(loadResult) ? loadResult : (loadResult?.children ?? []);
      const fromCache = !Array.isArray(loadResult) && Boolean(loadResult?.fromCache);
      node.children = children;

      state.loaded = true;
      state.expanded = true;
      state.lastChildrenRef = null;
      state.errorMessage = "";

      renderChildrenIfNeeded(node, nodeId);
      updateNodeView(node, nodeId);

      if (!children.length) {
        onMessage(`"${node.title}" 暂无可继续拆解的子任务`, "info");
      } else if (fromCache) {
        onMessage(`"${node.title}" 已加载 ${children.length} 个子任务（缓存命中）`, "info");
      } else {
        onMessage(`"${node.title}" 已加载 ${children.length} 个子任务`, "success");
      }

      emitNodeAction({
        type: "loaded",
        nodeId,
        title: node.title,
        childCount: children.length,
        fromCache
      });
    } catch (error) {
      state.errorMessage = error?.message || "未知错误";
      onMessage(`加载失败：${state.errorMessage}`, "error");
      updateNodeView(node, nodeId);
      emitNodeAction({ type: "error", nodeId, title: node.title, message: state.errorMessage });
    } finally {
      state.loading = false;
      updateNodeView(node, nodeId);
    }
  }

  async function handleTitleClick(node, nodeId) {
    selectNode(nodeId);
    const state = ensureNodeState(nodeId);
    if (state.loading) return;

    if (state.loaded) {
      toggleExpand(node, nodeId);
      return;
    }

    await loadNodeChildren(node, nodeId);
  }

  function createNodeElement(node, nodeId, inheritedCompleted = false) {
    const persistedCompleted = getPersistedCompleted(nodeId);
    const depth = nodeId.split(".").length - 1;

    ensureNodeState(nodeId, {
      loaded: node.children.length > 0,
      completed: persistedCompleted || inheritedCompleted
    });

    nodeData.set(nodeId, node);

    const item = document.createElement("li");
    item.className = "tree-node";
    item.dataset.depth = String(depth);
    item.style.setProperty("--node-depth", String(depth));

    const row = document.createElement("div");
    row.className = "node-row";

    const toggleBtn = document.createElement("button");
    toggleBtn.type = "button";
    toggleBtn.className = "toggle-btn";

    const completeCheckbox = document.createElement("input");
    completeCheckbox.type = "checkbox";
    completeCheckbox.className = "complete-checkbox";
    completeCheckbox.title = "标记完成";

    const titleBtn = document.createElement("button");
    titleBtn.type = "button";
    titleBtn.className = "node-title";
    titleBtn.textContent = node.title;

    const meta = document.createElement("span");
    meta.className = "node-meta";

    const retryBtn = document.createElement("button");
    retryBtn.type = "button";
    retryBtn.className = "retry-btn";
    retryBtn.textContent = "重试";
    retryBtn.hidden = true;

    const childrenWrap = document.createElement("div");
    childrenWrap.className = "children-wrap";
    childrenWrap.hidden = true;

    toggleBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      selectNode(nodeId);
      if (!node.children.length) return;
      toggleExpand(node, nodeId);
    });

    completeCheckbox.addEventListener("click", (event) => {
      event.stopPropagation();
    });

    completeCheckbox.addEventListener("change", () => {
      selectNode(nodeId);
      setNodeCompleted(nodeId, completeCheckbox.checked, { cascade: true, syncAncestors: true });
      if (completeCheckbox.checked) {
        onMessage(`已标记完成：${node.title}`, "success");
      }
      emitNodeAction({
        type: completeCheckbox.checked ? "completed" : "reopened",
        nodeId,
        title: node.title
      });
    });

    titleBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      handleTitleClick(node, nodeId);
    });

    retryBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      selectNode(nodeId);
      loadNodeChildren(node, nodeId, { forceRefresh: true });
    });

    row.addEventListener("click", () => {
      selectNode(nodeId);
    });

    row.appendChild(toggleBtn);
    row.appendChild(completeCheckbox);
    row.appendChild(titleBtn);
    row.appendChild(meta);
    row.appendChild(retryBtn);

    item.appendChild(row);
    item.appendChild(childrenWrap);

    nodeRefs.set(nodeId, { row, toggleBtn, completeCheckbox, titleBtn, meta, retryBtn, childrenWrap });
    updateNodeView(node, nodeId);
    emitProgress();
    return item;
  }

  function renderRoot() {
    rootElement.innerHTML = "";
    nodeRefs.clear();
    nodeData.clear();

    if (!rootNode) return;

    const rootId = "0";
    const rootState = ensureNodeState(rootId, { loaded: true, expanded: true });
    rootState.loaded = true;
    rootState.expanded = true;
    rootState.lastChildrenRef = null;
    rootState.errorMessage = "";

    const rootElementNode = createNodeElement(rootNode, rootId);
    rootElement.appendChild(rootElementNode);

    renderChildrenIfNeeded(rootNode, rootId);
    updateNodeView(rootNode, rootId);
    selectNode(rootId);
    emitProgress();
  }

  function restoreBranchState(node, nodeId, snapshotStates = {}) {
    const state = ensureNodeState(nodeId, { loaded: node.children.length > 0 });
    const savedState = isPlainObject(snapshotStates) ? snapshotStates[nodeId] : null;

    state.completed = savedState ? Boolean(savedState.completed) : Boolean(state.completed);
    state.loaded = savedState ? (Boolean(savedState.loaded) || node.children.length > 0) : Boolean(state.loaded || node.children.length > 0);
    state.expanded = savedState
      ? Boolean(savedState.expanded) && Array.isArray(node.children) && node.children.length > 0
      : Boolean(nodeId === "0");
    state.errorMessage = "";
    state.lastChildrenRef = null;

    updateNodeView(node, nodeId);

    if (Array.isArray(node.children) && node.children.length > 0 && state.expanded) {
      renderChildrenIfNeeded(node, nodeId);
      node.children.forEach((child, index) => {
        restoreBranchState(child, `${nodeId}.${index}`, snapshotStates);
      });
    }
  }

  function setRoot(node) {
    rootNode = node;
    loadCompletionBucket(rootNode?.title || "__default_root__");

    nodeState.clear();
    nodeRefs.clear();
    nodeData.clear();
    selectedNodeId = "";

    renderRoot();
    emitProgress();
  }

  function clear() {
    rootNode = null;
    nodeState.clear();
    nodeRefs.clear();
    nodeData.clear();
    selectedNodeId = "";

    rootElement.innerHTML = "";
    emitSelection("");
    emitProgress();
  }

  function getSnapshot() {
    if (!rootNode) return null;

    const nodeStates = {};
    for (const [nodeId, state] of nodeState.entries()) {
      if (!nodeData.has(nodeId)) continue;
      nodeStates[nodeId] = {
        expanded: Boolean(state.expanded),
        loaded: Boolean(state.loaded),
        completed: Boolean(state.completed)
      };
    }

    return {
      root: cloneNode(rootNode),
      selectedNodeId,
      nodeStates
    };
  }

  function restoreSnapshot(snapshot) {
    if (!snapshot || !isPlainObject(snapshot) || !isPlainObject(snapshot.root)) {
      return false;
    }

    rootNode = cloneNode(snapshot.root);
    loadCompletionBucket(rootNode?.title || "__default_root__");

    nodeState.clear();
    nodeRefs.clear();
    nodeData.clear();
    selectedNodeId = "";

    renderRoot();
    restoreBranchState(rootNode, "0", snapshot.nodeStates);

    const nextSelectedNodeId = typeof snapshot.selectedNodeId === "string" ? snapshot.selectedNodeId : "0";
    if (nodeData.has(nextSelectedNodeId)) {
      selectNode(nextSelectedNodeId);
    } else {
      selectNode("0");
    }

    emitProgress();
    return true;
  }

  function renameNode(nodeId, nextTitle) {
    const node = nodeData.get(nodeId);
    if (!node) return null;

    const trimmedTitle = typeof nextTitle === "string" ? nextTitle.trim() : "";
    if (!trimmedTitle) return null;

    const previousTitle = node.title;
    if (previousTitle === trimmedTitle) {
      return getNodeSelection(nodeId);
    }

    node.title = trimmedTitle;
    if (nodeId === "0") {
      rootNode.title = trimmedTitle;
      migrateRootCompletionKey(trimmedTitle);
    }

    updateNodeView(node, nodeId);
    emitSelection(nodeId);
    emitNodeAction({
      type: "renamed",
      nodeId,
      title: previousTitle,
      nextTitle: trimmedTitle
    });

    return getNodeSelection(nodeId);
  }

  return {
    clear,
    getSnapshot,
    restoreSnapshot,
    setRoot,
    renameNode,
    toggleNode: async (nodeId) => {
      const node = nodeData.get(nodeId);
      if (!node) return;
      selectNode(nodeId);
      if (!Array.isArray(node.children) || node.children.length === 0) return;
      toggleExpand(node, nodeId);
    },
    loadOrToggleNode: async (nodeId, options = {}) => {
      const node = nodeData.get(nodeId);
      if (!node) return;
      selectNode(nodeId);

      const state = ensureNodeState(nodeId);
      if (state.loading) return;

      if (state.loaded && !options.forceRefresh) {
        toggleExpand(node, nodeId);
        return;
      }

      await loadNodeChildren(node, nodeId, options);
    }
  };
}

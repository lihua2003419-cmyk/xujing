import { createApi } from "./api.js";
import { createTreeView } from "./tree.js";

const config = {
  useMock: false,
  mainWorkflowUrl: "/api/main",
  subWorkflowUrl: "/api/sub",
  mainTaskInputKey: "task",
  subTaskInputKey: "sub_task",
  mainFixedInputs: {},
  workflowRetryCount: 1,
  workflowRetryDelayMs: 700,
  subtaskCacheTtlMs: 5 * 60 * 1000
};

const MAX_ACTIVITY_ITEMS = 8;
const MAX_RECENT_PROJECTS = 6;
const RECENT_PROJECTS_KEY = "xujing-recent-projects-v1";
const WORKSPACE_DRAFT_KEY = "xujing-workspace-draft-v1";
const WORKSPACE_SESSION_KEY = "xujing-workspace-session-v1";
const elements = {
  appPanel: document.getElementById("appPanel"),
  panelStatus: document.getElementById("panelStatus"),
  panelStatusLabel: document.getElementById("panelStatusLabel"),
  navWaitlistButton: document.getElementById("navWaitlistBtn"),
  heroWaitlistButton: document.getElementById("heroWaitlistBtn"),
  taskInput: document.getElementById("taskInput"),
  granularityDropdown: document.getElementById("granularityDropdown"),
  granularitySelect: document.getElementById("granularitySelect"),
  granularityTrigger: document.getElementById("granularityTrigger"),
  granularityValue: document.getElementById("granularityValue"),
  granularityMenu: document.getElementById("granularityMenu"),
  newTaskButton: document.getElementById("newTaskBtn"),
  recentProjectsDropdown: document.getElementById("recentProjectsDropdown"),
  recentProjectsTrigger: document.getElementById("recentProjectsTrigger"),
  recentProjectsMenu: document.getElementById("recentProjectsMenu"),
  recentProjectsList: document.getElementById("recentProjectsList"),
  recentProjectsCount: document.getElementById("recentProjectsCount"),
  recentProjectsCards: document.getElementById("recentProjectsCards"),
  aboutAppButton: document.getElementById("aboutAppBtn"),
  projectDeleteDialog: document.getElementById("projectDeleteDialog"),
  projectDeleteBackdrop: document.getElementById("projectDeleteBackdrop"),
  projectDeleteTitle: document.getElementById("projectDeleteTitle"),
  projectDeleteName: document.getElementById("projectDeleteName"),
  projectDeleteText: document.getElementById("projectDeleteText"),
  projectDeleteCancelButton: document.getElementById("projectDeleteCancelBtn"),
  projectDeleteConfirmButton: document.getElementById("projectDeleteConfirmBtn"),
  aboutDialog: document.getElementById("aboutDialog"),
  aboutBackdrop: document.getElementById("aboutBackdrop"),
  aboutCloseButton: document.getElementById("aboutCloseBtn"),
  buildButton: document.getElementById("buildBtn"),
  message: document.getElementById("message"),
  projectNameLabel: document.getElementById("projectNameLabel"),
  projectSaveStatus: document.getElementById("projectSaveStatus"),
  currentTaskValue: document.getElementById("currentTaskValue"),
  currentGranularityValue: document.getElementById("currentGranularityValue"),
  progressSummary: document.getElementById("progressSummary"),
  treeEmpty: document.getElementById("treeEmpty"),
  treeRoot: document.getElementById("treeRoot"),
  detailTitle: document.getElementById("detailTitle"),
  detailStatus: document.getElementById("detailStatus"),
  detailPath: document.getElementById("detailPath"),
  detailBreadcrumb: document.getElementById("detailBreadcrumb"),
  detailDepth: document.getElementById("detailDepth"),
  detailChildrenCount: document.getElementById("detailChildrenCount"),
  detailLoaded: document.getElementById("detailLoaded"),
  detailHint: document.getElementById("detailHint"),
  detailEditInput: document.getElementById("detailEditInput"),
  detailSaveButton: document.getElementById("detailSaveBtn"),
  detailResetButton: document.getElementById("detailResetBtn"),
  detailExpandButton: document.getElementById("detailExpandBtn"),
  detailRefineButton: document.getElementById("detailRefineBtn"),
  activityList: document.getElementById("activityList"),
  activityClearButton: document.getElementById("activityClearBtn")
};

const granularityOptions = Array.from(document.querySelectorAll(".select-option"));
const api = createApi(config);
const uiState = {
  hasRoot: false,
  isBuilding: false,
  selectedNode: null,
  activityItems: [],
  currentProgress: { completed: 0, total: 0, percent: 0 },
  granularityMenuOpen: false,
  granularityMenuHideTimer: null,
  recentProjects: loadRecentProjects(),
  recentProjectsMenuOpen: false,
  recentProjectsMenuHideTimer: null,
  pendingDeleteProjectTitle: "",
  pendingDeleteReturnTarget: null,
  aboutDialogOpen: false
};

function initAmbientInteractions() {
  if (typeof window === "undefined" || !document?.documentElement) return;
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;

  const root = document.documentElement;
  let frameId = 0;

  const applyPointer = (clientX, clientY) => {
    const width = window.innerWidth || 1;
    const height = window.innerHeight || 1;
    const x = clientX / width;
    const y = clientY / height;

    const ambientX = `${(x - 0.5) * 24}px`;
    const ambientY = `${(y - 0.35) * 18}px`;

    root.style.setProperty("--spotlight-x", `${(x * 100).toFixed(2)}%`);
    root.style.setProperty("--spotlight-y", `${(y * 38).toFixed(2)}%`);
    root.style.setProperty("--spotlight-soft-x", `${(38 + x * 36).toFixed(2)}%`);
    root.style.setProperty("--spotlight-soft-y", `${(18 + y * 24).toFixed(2)}%`);
    root.style.setProperty("--ambient-shift-x", ambientX);
    root.style.setProperty("--ambient-shift-y", ambientY);
    root.style.setProperty("--panel-glow-x", `${(18 + x * 54).toFixed(2)}%`);
    root.style.setProperty("--panel-glow-y", `${(4 + y * 24).toFixed(2)}%`);
  };

  const handlePointerMove = (event) => {
    if (frameId) {
      window.cancelAnimationFrame(frameId);
    }

    frameId = window.requestAnimationFrame(() => {
      applyPointer(event.clientX, event.clientY);
    });
  };

  const resetPointer = () => {
    root.style.setProperty("--spotlight-x", "50%");
    root.style.setProperty("--spotlight-y", "10%");
    root.style.setProperty("--spotlight-soft-x", "68%");
    root.style.setProperty("--spotlight-soft-y", "36%");
    root.style.setProperty("--ambient-shift-x", "0px");
    root.style.setProperty("--ambient-shift-y", "0px");
    root.style.setProperty("--panel-glow-x", "38%");
    root.style.setProperty("--panel-glow-y", "16%");
  };

  window.addEventListener("pointermove", handlePointerMove, { passive: true });
  window.addEventListener("pointerleave", resetPointer);
  resetPointer();
}

function setPanelState(state, label) {
  elements.appPanel?.classList.remove(
    "app-panel-ready",
    "app-panel-active",
    "app-panel-success",
    "app-panel-error"
  );
  elements.panelStatus?.classList.remove(
    "panel-status-ready",
    "panel-status-active",
    "panel-status-success",
    "panel-status-error"
  );

  const panelClassMap = {
    ready: "app-panel-ready",
    active: "app-panel-active",
    success: "app-panel-success",
    error: "app-panel-error"
  };
  const statusClassMap = {
    ready: "panel-status-ready",
    active: "panel-status-active",
    success: "panel-status-success",
    error: "panel-status-error"
  };

  elements.appPanel?.classList.add(panelClassMap[state] || panelClassMap.ready);
  elements.panelStatus?.classList.add(statusClassMap[state] || statusClassMap.ready);

  if (elements.panelStatusLabel) {
    elements.panelStatusLabel.textContent = label;
  }
}

function setTreeEmptyVisible(visible) {
  if (elements.treeEmpty) {
    elements.treeEmpty.hidden = !visible;
  }
}

function updateProgressSummary(progress = { completed: 0, total: 0, percent: 0 }) {
  const { completed, total, percent } = progress;
  if (total === 0) {
    elements.progressSummary.textContent = "待生成";
    return;
  }

  elements.progressSummary.textContent = `${completed} / ${total} · ${percent}%`;
}

function loadWorkspaceDraft() {
  try {
    const raw = window.localStorage.getItem(WORKSPACE_DRAFT_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (!parsed || typeof parsed !== "object") return null;

    const task = typeof parsed.task === "string" ? parsed.task.trim() : "";
    if (!task) return null;

    return {
      task,
      granularity: typeof parsed.granularity === "string" && parsed.granularity.trim() ? parsed.granularity.trim() : "标准",
      mode: parsed.mode === "ready" ? "ready" : "draft"
    };
  } catch {
    return null;
  }
}

function loadWorkspaceSession() {
  try {
    const raw = window.localStorage.getItem(WORKSPACE_SESSION_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (!parsed || typeof parsed !== "object" || !parsed.snapshot || typeof parsed.snapshot !== "object") {
      return null;
    }

    const root = parsed.snapshot.root;
    if (!root || typeof root.title !== "string" || !Array.isArray(root.children)) {
      return null;
    }

    return {
      task: typeof parsed.task === "string" ? parsed.task.trim() : root.title,
      granularity: typeof parsed.granularity === "string" && parsed.granularity.trim() ? parsed.granularity.trim() : "标准",
      snapshot: parsed.snapshot
    };
  } catch {
    return null;
  }
}

function clearWorkspaceSession() {
  try {
    window.localStorage.removeItem(WORKSPACE_SESSION_KEY);
  } catch {
    // Ignore persistence errors.
  }
}

function saveWorkspaceSession() {
  const snapshot = treeView.getSnapshot();
  if (!snapshot?.root) {
    clearWorkspaceSession();
    return;
  }

  const task = elements.taskInput?.value.trim() || snapshot.root.title || "";
  const granularity = elements.granularitySelect?.value || "标准";

  try {
    window.localStorage.setItem(
      WORKSPACE_SESSION_KEY,
      JSON.stringify({
        task,
        granularity,
        snapshot,
        updatedAt: new Date().toISOString()
      })
    );
  } catch {
    // Ignore persistence errors.
  }
}

function setProjectSaveState(state = "idle") {
  if (!elements.projectSaveStatus) return;

  const labelMap = {
    idle: "待创建",
    draft: "草稿已保存",
    restored: "草稿已恢复",
    ready: "项目已就绪"
  };

  elements.projectSaveStatus.textContent = labelMap[state] || labelMap.idle;
  elements.projectSaveStatus.className = `workspace-project-status is-${state}`;
}

function saveWorkspaceDraft(mode = "draft") {
  const task = elements.taskInput?.value.trim() || "";
  const granularity = elements.granularitySelect?.value || "标准";

  if (!task) {
    window.localStorage.removeItem(WORKSPACE_DRAFT_KEY);
    setProjectSaveState("idle");
    return;
  }

  try {
    window.localStorage.setItem(
      WORKSPACE_DRAFT_KEY,
      JSON.stringify({
        task,
        granularity,
        mode,
        updatedAt: new Date().toISOString()
      })
    );
  } catch {
    // Ignore persistence errors.
  }

  setProjectSaveState(mode === "ready" ? "ready" : "draft");
}

function updateWorkspaceSummary() {
  const task = elements.taskInput?.value.trim();
  const granularity = elements.granularitySelect?.value || "标准";

  if (elements.currentTaskValue) {
    elements.currentTaskValue.textContent = task || "等待输入";
  }

  if (elements.currentGranularityValue) {
    elements.currentGranularityValue.textContent = granularity;
  }

  if (elements.granularityValue) {
    elements.granularityValue.textContent = granularity;
  }

  if (elements.projectNameLabel) {
    elements.projectNameLabel.textContent = task || "未命名任务";
  }
}

function setGranularityMenuOpen(open) {
  if (open && uiState.recentProjectsMenuOpen) {
    setRecentProjectsMenuOpen(false);
  }

  if (uiState.granularityMenuHideTimer) {
    window.clearTimeout(uiState.granularityMenuHideTimer);
    uiState.granularityMenuHideTimer = null;
  }

  uiState.granularityMenuOpen = open;
  elements.granularityDropdown?.classList.toggle("is-open", open);

  if (elements.granularityTrigger) {
    elements.granularityTrigger.setAttribute("aria-expanded", String(open));
  }

  if (elements.granularityMenu) {
    if (open) {
      elements.granularityMenu.hidden = false;
      window.requestAnimationFrame(() => {
        elements.granularityMenu?.classList.add("is-visible");
      });
    } else {
      elements.granularityMenu.classList.remove("is-visible");
      uiState.granularityMenuHideTimer = window.setTimeout(() => {
        if (!uiState.granularityMenuOpen && elements.granularityMenu) {
          elements.granularityMenu.hidden = true;
        }
        uiState.granularityMenuHideTimer = null;
      }, 180);
    }
  }
}

function setRecentProjectsMenuOpen(open) {
  if (open && uiState.granularityMenuOpen) {
    setGranularityMenuOpen(false);
  }

  if (uiState.recentProjectsMenuHideTimer) {
    window.clearTimeout(uiState.recentProjectsMenuHideTimer);
    uiState.recentProjectsMenuHideTimer = null;
  }

  uiState.recentProjectsMenuOpen = open;
  elements.recentProjectsDropdown?.classList.toggle("is-open", open);

  if (elements.recentProjectsTrigger) {
    elements.recentProjectsTrigger.setAttribute("aria-expanded", String(open));
  }

  if (elements.recentProjectsMenu) {
    if (open) {
      elements.recentProjectsMenu.hidden = false;
      window.requestAnimationFrame(() => {
        elements.recentProjectsMenu?.classList.add("is-visible");
      });
    } else {
      elements.recentProjectsMenu.classList.remove("is-visible");
      uiState.recentProjectsMenuHideTimer = window.setTimeout(() => {
        if (!uiState.recentProjectsMenuOpen && elements.recentProjectsMenu) {
          elements.recentProjectsMenu.hidden = true;
        }
        uiState.recentProjectsMenuHideTimer = null;
      }, 180);
    }
  }
}

function setProjectDeleteDialogOpen(open, title = "", returnTarget = null) {
  uiState.pendingDeleteProjectTitle = open ? title : "";
  uiState.pendingDeleteReturnTarget = open ? returnTarget : uiState.pendingDeleteReturnTarget;

  if (!elements.projectDeleteDialog) return;

  elements.projectDeleteDialog.hidden = !open;
  elements.projectDeleteDialog.classList.toggle("is-open", open);

  if (open) {
    const titleText = title ? `确认移除「${title}」？` : "确认移除这条项目记录？";
    const text = title
      ? `这只会从最近项目列表中移除「${title}」的入口，不会删除你已经生成过的任务内容。`
      : "这只会从最近项目列表中移除入口，不会删除你已经生成过的任务内容。";
    if (elements.projectDeleteTitle) elements.projectDeleteTitle.textContent = titleText;
    if (elements.projectDeleteName) elements.projectDeleteName.textContent = title || "未命名任务";
    if (elements.projectDeleteText) elements.projectDeleteText.textContent = text;
    window.requestAnimationFrame(() => {
      elements.projectDeleteConfirmButton?.focus();
    });
  } else {
    const nextFocusTarget = uiState.pendingDeleteReturnTarget;
    uiState.pendingDeleteReturnTarget = null;
    if (nextFocusTarget && typeof nextFocusTarget.focus === "function") {
      window.requestAnimationFrame(() => {
        nextFocusTarget.focus();
      });
    }
  }
}

function setAboutDialogOpen(open) {
  uiState.aboutDialogOpen = open;
  if (!elements.aboutDialog) return;

  elements.aboutDialog.hidden = !open;
  elements.aboutDialog.classList.toggle("is-open", open);

  if (open) {
    window.requestAnimationFrame(() => {
      elements.aboutCloseButton?.focus();
    });
  } else if (elements.aboutAppButton) {
    window.requestAnimationFrame(() => {
      elements.aboutAppButton.focus();
    });
  }
}

function syncGranularityOptions() {
  const currentValue = elements.granularitySelect?.value || "标准";
  granularityOptions.forEach((option) => {
    const selected = option.dataset.value === currentValue;
    option.classList.toggle("is-selected", selected);
    option.setAttribute("aria-selected", String(selected));
  });
}

function selectGranularity(value) {
  if (!elements.granularitySelect) return;
  elements.granularitySelect.value = value;
  syncGranularityOptions();
  updateWorkspaceSummary();
  setGranularityMenuOpen(false);
}

function setMessage(text, type = "info") {
  elements.message.textContent = text;
  elements.message.className = `message ${type}`;

  if (type === "error") {
    setPanelState("error", "需要调整");
  } else if (type === "success") {
    setPanelState("success", "路径已生成");
  } else if (!uiState.isBuilding && !uiState.hasRoot) {
    setPanelState("ready", "等待开始");
  }
}

function renderBreadcrumb(pathTitles = []) {
  if (!elements.detailBreadcrumb) return;
  elements.detailBreadcrumb.innerHTML = "";

  if (!pathTitles.length) {
    const empty = document.createElement("span");
    empty.className = "detail-breadcrumb-empty";
    empty.textContent = "路径将在这里显示";
    elements.detailBreadcrumb.appendChild(empty);
    return;
  }

  pathTitles.forEach((title, index) => {
    const crumb = document.createElement("span");
    crumb.className = "detail-crumb";
    crumb.textContent = title;
    elements.detailBreadcrumb.appendChild(crumb);

    if (index < pathTitles.length - 1) {
      const divider = document.createElement("span");
      divider.className = "detail-crumb-divider";
      divider.textContent = "/";
      elements.detailBreadcrumb.appendChild(divider);
    }
  });
}

function isRenameDirty() {
  if (!uiState.selectedNode) return false;
  return (elements.detailEditInput?.value.trim() || "") !== uiState.selectedNode.title;
}

function updateRenameControls() {
  const hasSelection = Boolean(uiState.selectedNode);
  const draft = elements.detailEditInput?.value.trim() || "";
  const dirty = isRenameDirty();

  if (elements.detailEditInput) {
    elements.detailEditInput.disabled = !hasSelection;
  }
  if (elements.detailSaveButton) {
    elements.detailSaveButton.disabled = !hasSelection || !draft || !dirty;
  }
  if (elements.detailResetButton) {
    elements.detailResetButton.disabled = !hasSelection || !dirty;
  }
}

function formatActivityTime(date = new Date()) {
  return new Intl.DateTimeFormat("zh-CN", {
    hour: "2-digit",
    minute: "2-digit"
  }).format(date);
}

function renderActivityList() {
  if (!elements.activityList) return;
  elements.activityList.innerHTML = "";

  if (!uiState.activityItems.length) {
    const empty = document.createElement("li");
    empty.className = "activity-empty";
    empty.textContent = "你的操作记录会显示在这里。";
    elements.activityList.appendChild(empty);
    return;
  }

  uiState.activityItems.forEach((item) => {
    const row = document.createElement("li");
    row.className = `activity-item activity-item-${item.tone}`;

    const dot = document.createElement("span");
    dot.className = "activity-dot";

    const content = document.createElement("div");
    content.className = "activity-content";

    const text = document.createElement("p");
    text.className = "activity-text";
    text.textContent = item.text;

    const meta = document.createElement("span");
    meta.className = "activity-time";
    meta.textContent = item.time;

    content.appendChild(text);
    content.appendChild(meta);
    row.appendChild(dot);
    row.appendChild(content);
    elements.activityList.appendChild(row);
  });
}

function loadRecentProjects() {
  try {
    const raw = window.localStorage.getItem(RECENT_PROJECTS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return [];

    return parsed
      .filter((item) => item && typeof item.title === "string")
      .map((item) => ({
        title: item.title.trim(),
        granularity: typeof item.granularity === "string" && item.granularity.trim() ? item.granularity.trim() : "标准",
        updatedAt: typeof item.updatedAt === "string" ? item.updatedAt : "",
        completed: Number.isFinite(item.completed) ? item.completed : 0,
        total: Number.isFinite(item.total) ? item.total : 0,
        percent: Number.isFinite(item.percent) ? item.percent : 0
      }))
      .filter((item) => item.title);
  } catch {
    return [];
  }
}

function saveRecentProjects() {
  try {
    window.localStorage.setItem(RECENT_PROJECTS_KEY, JSON.stringify(uiState.recentProjects));
  } catch {
    // Ignore persistence errors.
  }
}

function formatRecentProjectTime(value) {
  if (!value) return "刚刚保存";

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "最近使用";

  return new Intl.DateTimeFormat("zh-CN", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  }).format(date);
}

function renderRecentProjects() {
  const activeProjectTitle = elements.taskInput?.value.trim() || "";

  if (elements.recentProjectsCount) {
    elements.recentProjectsCount.textContent = String(uiState.recentProjects.length);
  }

  if (elements.recentProjectsList) {
    elements.recentProjectsList.innerHTML = "";
  }

  if (elements.recentProjectsCards) {
    elements.recentProjectsCards.innerHTML = "";
  }

  if (!uiState.recentProjects.length) {
    if (elements.recentProjectsList) {
      const empty = document.createElement("div");
      empty.className = "recent-empty";
      empty.textContent = "生成过的任务项目会自动保留在这里，方便稍后继续处理";
      elements.recentProjectsList.appendChild(empty);
    }

    if (elements.recentProjectsCards) {
      const emptyCard = document.createElement("div");
      emptyCard.className = "project-card project-card-empty";
      emptyCard.innerHTML = `
        <span class="project-card-badge">最近项目</span>
        <strong class="project-card-title">还没有保存的项目</strong>
        <p class="project-card-description">先生成一个任务路径，这里会自动留下你最近处理过的项目入口。</p>
      `;
      elements.recentProjectsCards.appendChild(emptyCard);
    }

    return;
  }

  uiState.recentProjects.forEach((project, index) => {
    const isCurrentProject = activeProjectTitle && project.title === activeProjectTitle;

    const button = document.createElement("button");
    button.type = "button";
    button.className = "recent-item";
    button.setAttribute("role", "menuitem");
    button.classList.toggle("is-current", Boolean(isCurrentProject));

    const title = document.createElement("span");
    title.className = "recent-item-title";
    title.textContent = project.title;

    const meta = document.createElement("span");
    meta.className = "recent-item-meta";
    meta.textContent = `${project.granularity} · ${formatRecentProjectTime(project.updatedAt)}`;

    button.appendChild(title);
    button.appendChild(meta);

    button.addEventListener("click", () => {
      hydrateRecentProject(project);
    });

    elements.recentProjectsList?.appendChild(button);

    if (elements.recentProjectsCards) {
      const card = document.createElement("button");
      card.type = "button";
      card.className = "project-card";
      card.dataset.index = String(index);
      card.classList.toggle("is-current", Boolean(isCurrentProject));

      const deleteButton = document.createElement("button");
      deleteButton.type = "button";
      deleteButton.className = "project-card-delete";
      deleteButton.setAttribute("aria-label", `删除最近项目 ${project.title}`);
      deleteButton.textContent = "删除";
      deleteButton.addEventListener("click", (event) => {
        event.stopPropagation();
        requestRemoveRecentProject(project.title, deleteButton);
      });

      const title = document.createElement("strong");
      title.className = "project-card-title";
      title.textContent = project.title;

      const meta = document.createElement("span");
      meta.className = "project-card-meta";
      meta.textContent = `${project.granularity} · ${formatRecentProjectTime(project.updatedAt)}`;

      const description = document.createElement("p");
      description.className = "project-card-description";
      description.textContent = "恢复到工作台后，可继续细化节点、记录进度，或重新生成路径。";

      const footer = document.createElement("div");
      footer.className = "project-card-footer";

      const badge = document.createElement("span");
      badge.className = "project-card-badge";
      badge.textContent = isCurrentProject ? "当前项目" : index === 0 ? "最新项目" : "最近使用";

      const action = document.createElement("span");
      action.className = "project-card-action";
      action.textContent = isCurrentProject ? "正在查看" : "恢复项目";

      footer.appendChild(badge);
      footer.appendChild(action);

      card.appendChild(deleteButton);
      card.appendChild(title);
      card.appendChild(meta);
      card.appendChild(description);
      card.appendChild(footer);

      card.addEventListener("click", () => {
        hydrateRecentProject(project);
      });

      elements.recentProjectsCards.appendChild(card);
    }
  });
}

function rememberRecentProject(title, granularity) {
  const trimmedTitle = typeof title === "string" ? title.trim() : "";
  if (!trimmedTitle) return;

  const nextItem = {
    title: trimmedTitle,
    granularity: granularity || "标准",
    updatedAt: new Date().toISOString(),
    completed: uiState.currentProgress?.completed || 0,
    total: uiState.currentProgress?.total || 0,
    percent: uiState.currentProgress?.percent || 0
  };

  uiState.recentProjects = [
    nextItem,
    ...uiState.recentProjects.filter((item) => item.title !== trimmedTitle)
  ].slice(0, MAX_RECENT_PROJECTS);

  saveRecentProjects();
  renderRecentProjects();
}

function updateRecentProjectProgress(title, progress, granularity = elements.granularitySelect?.value || "标准") {
  const trimmedTitle = typeof title === "string" ? title.trim() : "";
  if (!trimmedTitle || !progress || !Array.isArray(uiState.recentProjects)) return;

  let changed = false;
  uiState.recentProjects = uiState.recentProjects.map((item) => {
    if (item.title !== trimmedTitle) return item;
    changed = true;
    return {
      ...item,
      granularity,
      updatedAt: new Date().toISOString(),
      completed: progress.completed || 0,
      total: progress.total || 0,
      percent: progress.percent || 0
    };
  });

  if (!changed) return;

  saveRecentProjects();
  renderRecentProjects();
}

function removeRecentProject(title) {
  const trimmedTitle = typeof title === "string" ? title.trim() : "";
  if (!trimmedTitle) return;

  const nextProjects = uiState.recentProjects.filter((item) => item.title !== trimmedTitle);
  if (nextProjects.length === uiState.recentProjects.length) return;

  uiState.recentProjects = nextProjects;
  saveRecentProjects();
  renderRecentProjects();
  setRecentProjectsMenuOpen(false);
  pushActivity(`已移除最近项目「${trimmedTitle}」`, "neutral");

  if ((elements.projectNameLabel?.textContent || "").trim() === trimmedTitle && !uiState.hasRoot) {
    setProjectSaveState("idle");
  }
}

function requestRemoveRecentProject(title, returnTarget = null) {
  const trimmedTitle = typeof title === "string" ? title.trim() : "";
  if (!trimmedTitle) return;
  setRecentProjectsMenuOpen(false);
  setProjectDeleteDialogOpen(true, trimmedTitle, returnTarget);
}

function confirmRemoveRecentProject() {
  if (!uiState.pendingDeleteProjectTitle) return;
  const title = uiState.pendingDeleteProjectTitle;
  setProjectDeleteDialogOpen(false);
  removeRecentProject(title);
}

function pushActivity(text, tone = "neutral") {
  uiState.activityItems.unshift({
    text,
    tone,
    time: formatActivityTime()
  });
  uiState.activityItems = uiState.activityItems.slice(0, MAX_ACTIVITY_ITEMS);
  renderActivityList();
}

function clearActivities() {
  uiState.activityItems = [];
  renderActivityList();
}

function resetWorkspace(options = {}) {
  const {
    task = "",
    granularity = "标准",
    focus = true,
    clearActivities: shouldClearActivities = false,
    message = "请输入主任务并点击“开始拆解”",
    pushText = ""
  } = options;

  treeView.clear();
  api.clearChildrenCache();
  clearWorkspaceSession();

  uiState.hasRoot = false;
  uiState.isBuilding = false;
  uiState.currentProgress = { completed: 0, total: 0, percent: 0 };

  elements.buildButton.disabled = false;
  elements.taskInput.value = task;

  if (elements.granularitySelect) {
    elements.granularitySelect.value = granularity;
  }

  syncGranularityOptions();
  updateWorkspaceSummary();
  updateProgressSummary();
  setTreeEmptyVisible(true);
  setGranularityMenuOpen(false);
  setRecentProjectsMenuOpen(false);
  resetDetailPanel();
  setPanelState("ready", "等待开始");
  saveWorkspaceDraft(task ? "draft" : "idle");

  if (shouldClearActivities) {
    clearActivities();
  }

  if (pushText) {
    pushActivity(pushText, "neutral");
  }

  setMessage(message, "info");

  if (focus) {
    focusTaskInput();
  }
}

function hydrateRecentProject(project) {
  resetWorkspace({
    task: project.title,
    granularity: project.granularity,
    clearActivities: true,
    message: "已恢复项目，可继续拆解、追踪进度或重新生成路径",
    pushText: `已恢复项目「${project.title}」`
  });

  setProjectSaveState("restored");
}

function mapNodeActionToText(action) {
  if (!action) return "";

  switch (action.type) {
    case "loaded":
      return `已细化「${action.title}」`;
    case "expanded":
      return `已展开「${action.title}」`;
    case "collapsed":
      return `已收起「${action.title}」`;
    case "completed":
      return `已完成「${action.title}」`;
    case "reopened":
      return `重新打开「${action.title}」`;
    case "renamed":
      return `已将节点改名为「${action.nextTitle}」`;
    case "error":
      return `细化「${action.title}」时出现问题`;
    default:
      return "";
  }
}

function mapNodeActionTone(action) {
  switch (action?.type) {
    case "completed":
    case "loaded":
    case "renamed":
      return "success";
    case "error":
      return "error";
    default:
      return "neutral";
  }
}

function resetDetailPanel() {
  uiState.selectedNode = null;
  elements.detailTitle.textContent = "尚未选择节点";
  elements.detailStatus.textContent = "待选择";
  elements.detailStatus.className = "detail-status";
  elements.detailPath.textContent = "从任务树中选择一个节点，这里会显示它所在的执行路径。";
  renderBreadcrumb([]);
  elements.detailDepth.textContent = "—";
  elements.detailChildrenCount.textContent = "—";
  elements.detailLoaded.textContent = "—";
  elements.detailHint.textContent = "先生成任务树，再选中某个节点继续细化或记录完成。";
  elements.detailEditInput.value = "";
  elements.detailExpandButton.disabled = true;
  elements.detailRefineButton.disabled = true;
  updateRenameControls();
}

function updateDetailPanel(selection) {
  uiState.selectedNode = selection;

  if (!selection) {
    resetDetailPanel();
    return;
  }

  const statusText = selection.completed
    ? "已完成"
    : selection.loading
      ? "加载中"
      : selection.errorMessage
        ? "加载失败"
        : selection.loaded
          ? "已加载"
          : "未加载";

  elements.detailTitle.textContent = selection.title;
  elements.detailStatus.textContent = statusText;
  elements.detailStatus.className = "detail-status";

  if (selection.completed) {
    elements.detailStatus.classList.add("detail-status-success");
  } else if (selection.errorMessage) {
    elements.detailStatus.classList.add("detail-status-error");
  } else if (selection.loading) {
    elements.detailStatus.classList.add("detail-status-active");
  }

  elements.detailPath.textContent = selection.pathTitles.join(" / ");
  renderBreadcrumb(selection.pathTitles);
  elements.detailDepth.textContent = `第 ${selection.depth + 1} 层`;
  elements.detailChildrenCount.textContent = `${selection.childCount} 个`;
  elements.detailLoaded.textContent = selection.loaded ? "已展开" : "待细化";
  elements.detailEditInput.value = selection.title;

  if (selection.completed) {
    elements.detailHint.textContent = "这个节点已经完成，你可以切换到其他节点继续推进。";
  } else if (selection.errorMessage) {
    elements.detailHint.textContent = "这个节点上次细化失败了，可以直接重试继续生成子任务。";
  } else if (selection.loaded && selection.childCount > 0) {
    elements.detailHint.textContent = "这个节点已经形成一段清晰路径，适合继续查看下层细节。";
  } else {
    elements.detailHint.textContent = "这个节点仍可继续收敛，适合细化成更明确的下一步。";
  }

  elements.detailExpandButton.disabled = !selection.canExpand;
  elements.detailExpandButton.textContent = selection.expanded ? "收起节点" : "展开节点";
  elements.detailRefineButton.disabled = selection.loading;
  elements.detailRefineButton.textContent = selection.errorMessage ? "重新细化" : "继续细化";
  updateRenameControls();
}

const treeView = createTreeView({
  rootElement: elements.treeRoot,
  onMessage: setMessage,
  onProgress: (progress) => {
    uiState.currentProgress = progress;
    uiState.hasRoot = progress.total > 0;
    setTreeEmptyVisible(progress.total === 0);
    updateProgressSummary(progress);

    if (!uiState.isBuilding && progress.total > 0 && progress.completed === progress.total) {
      setPanelState("success", "全部完成");
    } else if (!uiState.isBuilding && progress.total > 0) {
      setPanelState("success", "路径已生成");
    }

    if (!uiState.isBuilding && progress.total > 0) {
      updateRecentProjectProgress(elements.taskInput?.value.trim(), progress);
      saveWorkspaceSession();
    }
  },
  onLoadChildren: async (node, options = {}) => api.fetchSubTaskChildren(node.title, options),
  onSelectNode: (selection) => {
    updateDetailPanel(selection);
    if (uiState.hasRoot && selection) {
      saveWorkspaceSession();
    }
  },
  onNodeAction: (action) => {
    const text = mapNodeActionToText(action);
    if (text) {
      pushActivity(text, mapNodeActionTone(action));
    }

    if (uiState.hasRoot) {
      saveWorkspaceSession();
    }
  }
});

async function handleRenameNode() {
  if (!uiState.selectedNode) return;

  const nextTitle = elements.detailEditInput.value.trim();
  if (!nextTitle) {
    setMessage("节点名称不能为空", "error");
    return;
  }

  if (nextTitle === uiState.selectedNode.title) {
    updateRenameControls();
    return;
  }

  const renamed = treeView.renameNode(uiState.selectedNode.nodeId, nextTitle);
  if (!renamed) {
    setMessage("节点重命名失败，请重试", "error");
    return;
  }

  if (uiState.selectedNode.nodeId === "0") {
    elements.currentTaskValue.textContent = nextTitle;
    elements.taskInput.value = nextTitle;
    updateWorkspaceSummary();
    saveWorkspaceDraft(uiState.hasRoot ? "ready" : "draft");
  }

  setMessage(`已更新节点名称：${nextTitle}`, "success");
  updateRenameControls();
}

async function handleBuildTree() {
  const task = elements.taskInput.value.trim();
  const granularity = elements.granularitySelect?.value || "标准";

  if (!task) {
    setMessage("请先输入主任务", "error");
    return;
  }

  uiState.isBuilding = true;
  elements.buildButton.disabled = true;
  updateWorkspaceSummary();
  setPanelState("active", "正在拆解");
  setMessage("正在拆解主任务...", "info");
  pushActivity(`开始拆解「${task}」`, "neutral");

  try {
    api.clearChildrenCache();

    const root = await api.fetchMainTaskTree(task, {
      mainInputs: { granularity }
    });

    treeView.setRoot(root);
    rememberRecentProject(root.title || task, granularity);
    elements.taskInput.value = root.title || task;
    updateWorkspaceSummary();
    saveWorkspaceDraft("ready");
    uiState.hasRoot = true;
    saveWorkspaceSession();
    setTreeEmptyVisible(false);

    if (!root.children.length) {
      setMessage("主任务已生成，但暂未返回初始子任务。可点击根节点继续细化。", "info");
      setPanelState("success", "根节点已生成");
      pushActivity(`已生成根节点「${root.title}」`, "success");
    } else {
      setMessage("主任务拆解完成，点击任意节点继续细化。", "success");
      setPanelState("success", "路径已生成");
      pushActivity(`已生成任务路径「${root.title}」`, "success");
    }
  } catch (error) {
    if (!uiState.hasRoot) {
      setTreeEmptyVisible(true);
      clearWorkspaceSession();
    }
    setMessage(`主任务拆解失败：${error?.message || "未知错误"}`, "error");
    pushActivity("主任务拆解失败，请检查配置或稍后重试", "error");
    resetDetailPanel();
  } finally {
    uiState.isBuilding = false;
    elements.buildButton.disabled = false;
  }
}

function focusTaskInput() {
  elements.appPanel?.scrollIntoView({ behavior: "smooth", block: "start" });
  elements.taskInput?.focus();
}

elements.buildButton.addEventListener("click", handleBuildTree);
elements.taskInput.addEventListener("keydown", (event) => {
  if (event.key === "Enter") handleBuildTree();
});

elements.taskInput?.addEventListener("input", () => {
  updateWorkspaceSummary();
  saveWorkspaceDraft("draft");
});

elements.granularitySelect?.addEventListener("change", () => {
  syncGranularityOptions();
  updateWorkspaceSummary();
  saveWorkspaceDraft("draft");
});
elements.granularityTrigger?.addEventListener("click", () => {
  setGranularityMenuOpen(!uiState.granularityMenuOpen);
});
granularityOptions.forEach((option) => {
  option.addEventListener("click", () => {
    selectGranularity(option.dataset.value || "标准");
  });
});
document.addEventListener("click", (event) => {
  if (!elements.granularityDropdown?.contains(event.target)) {
    setGranularityMenuOpen(false);
  }

  if (!elements.recentProjectsDropdown?.contains(event.target)) {
    setRecentProjectsMenuOpen(false);
  }
});
elements.granularityTrigger?.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    setGranularityMenuOpen(false);
    return;
  }

  if (event.key === "ArrowDown" || event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    setGranularityMenuOpen(true);
  }
});
elements.newTaskButton?.addEventListener("click", () => {
  resetWorkspace({
    clearActivities: true,
    pushText: "已新建空白任务"
  });
});
elements.recentProjectsTrigger?.addEventListener("click", () => {
  setRecentProjectsMenuOpen(!uiState.recentProjectsMenuOpen);
});
elements.recentProjectsTrigger?.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    setRecentProjectsMenuOpen(false);
    return;
  }

  if (event.key === "ArrowDown" || event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    setRecentProjectsMenuOpen(true);
  }
});
elements.projectDeleteBackdrop?.addEventListener("click", () => {
  setProjectDeleteDialogOpen(false);
});
elements.projectDeleteCancelButton?.addEventListener("click", () => {
  setProjectDeleteDialogOpen(false);
});
elements.projectDeleteConfirmButton?.addEventListener("click", () => {
  confirmRemoveRecentProject();
});
elements.aboutAppButton?.addEventListener("click", () => {
  setAboutDialogOpen(true);
});
elements.aboutBackdrop?.addEventListener("click", () => {
  setAboutDialogOpen(false);
});
elements.aboutCloseButton?.addEventListener("click", () => {
  setAboutDialogOpen(false);
});
elements.navWaitlistButton?.addEventListener("click", focusTaskInput);
elements.heroWaitlistButton?.addEventListener("click", focusTaskInput);
elements.detailEditInput?.addEventListener("input", updateRenameControls);
elements.detailSaveButton?.addEventListener("click", handleRenameNode);
elements.detailResetButton?.addEventListener("click", () => {
  if (!uiState.selectedNode) return;
  elements.detailEditInput.value = uiState.selectedNode.title;
  updateRenameControls();
});
elements.activityClearButton?.addEventListener("click", clearActivities);

elements.detailExpandButton?.addEventListener("click", async () => {
  if (!uiState.selectedNode) return;
  await treeView.toggleNode(uiState.selectedNode.nodeId);
});

elements.detailRefineButton?.addEventListener("click", async () => {
  if (!uiState.selectedNode) return;
  await treeView.loadOrToggleNode(uiState.selectedNode.nodeId, {
    forceRefresh: Boolean(uiState.selectedNode.errorMessage)
  });
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && uiState.aboutDialogOpen) {
    setAboutDialogOpen(false);
    return;
  }

  if (!uiState.pendingDeleteProjectTitle) return;
  if (event.key === "Escape") {
    setProjectDeleteDialogOpen(false);
  }
});

const initialSession = loadWorkspaceSession();
const initialDraft = initialSession ? null : loadWorkspaceDraft();
const initialWorkspaceSeed = initialSession || initialDraft;

if (initialWorkspaceSeed) {
  elements.taskInput.value = initialWorkspaceSeed.task;

  if (elements.granularitySelect) {
    elements.granularitySelect.value = initialWorkspaceSeed.granularity;
  }
}

updateWorkspaceSummary();
syncGranularityOptions();
updateProgressSummary();
renderRecentProjects();
initAmbientInteractions();
renderActivityList();

if (initialSession?.snapshot) {
  const restored = treeView.restoreSnapshot(initialSession.snapshot);
  if (restored) {
    uiState.hasRoot = true;
    setTreeEmptyVisible(false);
    setPanelState("success", "已恢复现场");
    setProjectSaveState("restored");
    pushActivity(`已恢复上一次工作现场「${initialSession.task || initialSession.snapshot.root.title}」`, "success");
    setMessage("已恢复上一次任务现场，可继续拆解、追踪进度或重新生成路径", "info");
  } else {
    setTreeEmptyVisible(true);
    setPanelState("ready", "等待开始");
    resetDetailPanel();
    setProjectSaveState("idle");
    setMessage("请输入主任务并点击“开始拆解”", "info");
  }
} else {
  setTreeEmptyVisible(true);
  setPanelState("ready", "等待开始");
  resetDetailPanel();
  setProjectSaveState(initialDraft ? "restored" : "idle");
  setMessage("请输入主任务并点击“开始拆解”", "info");
}


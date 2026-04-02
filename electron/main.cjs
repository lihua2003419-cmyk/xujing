const path = require("node:path");
const { app, BrowserWindow, dialog, shell } = require("electron");

const APP_PORT = 3210;
let mainWindow = null;
let localServer = null;
let splashWindow = null;

function createSplashWindow() {
  const iconPath = path.join(__dirname, "..", "build", "branding", "icon.png");
  splashWindow = new BrowserWindow({
    width: 640,
    height: 520,
    frame: false,
    transparent: true,
    resizable: false,
    movable: true,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    autoHideMenuBar: true,
    backgroundColor: "#00000000",
    show: true,
    center: true,
    title: "序径启动中",
    icon: iconPath,
    webPreferences: {
      contextIsolation: true,
      sandbox: true
    }
  });

  splashWindow.loadFile(path.join(__dirname, "..", "splash.html"));
  splashWindow.on("closed", () => {
    splashWindow = null;
  });
}

function closeSplashWindow() {
  if (!splashWindow) return;
  splashWindow.close();
  splashWindow = null;
}

async function bootServer() {
  const configModulePath = path.join(__dirname, "..", "config.mjs");
  const serverModulePath = path.join(__dirname, "..", "server.mjs");
  const { getMissingConfigFields, loadAppConfig } = await import(`file://${configModulePath.replace(/\\/g, "/")}`);
  const { startServer } = await import(`file://${serverModulePath.replace(/\\/g, "/")}`);

  const runtimeConfig = loadAppConfig({
    searchDirs: [
      app.getPath("userData"),
      path.dirname(process.execPath),
      path.join(__dirname, "..")
    ]
  });

  const missingFields = getMissingConfigFields(runtimeConfig);
  if (missingFields.length > 0) {
    dialog.showErrorBox(
      "缺少 Dify 配置",
      `请在应用目录或用户目录中提供 config.local.json，并补齐：${missingFields.join(", ")}`
    );
    return false;
  }

  localServer = await startServer(APP_PORT, { runtimeConfig });
  return true;
}

function createWindow() {
  const iconPath = path.join(__dirname, "..", "build", "branding", "icon.png");
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 960,
    minWidth: 1180,
    minHeight: 760,
    backgroundColor: "#000000",
    autoHideMenuBar: true,
    title: "序径",
    icon: iconPath,
    show: false,
    webPreferences: {
      contextIsolation: true,
      sandbox: true
    }
  });

  mainWindow.loadURL(`http://localhost:${APP_PORT}`);
  mainWindow.once("ready-to-show", () => {
    if (!mainWindow) return;
    closeSplashWindow();
    mainWindow.show();
    mainWindow.focus();
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: "deny" };
  });

  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

app.whenReady().then(async () => {
  try {
    createSplashWindow();
    const booted = await bootServer();
    if (!booted) {
      closeSplashWindow();
      app.quit();
      return;
    }

    createWindow();
  } catch (error) {
    closeSplashWindow();
    dialog.showErrorBox("启动失败", error?.message || "应用启动失败");
    app.quit();
    return;
  }

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});

app.on("before-quit", () => {
  if (localServer) {
    localServer.close();
    localServer = null;
  }
});

# 序径

序径是一个 AI 任务拆解桌面应用：输入一个主目标，系统会逐层拆成树状任务结构，并支持继续细化子任务、记录完成状态、恢复最近项目。

## 当前能力

- 主任务拆解
- 子任务继续细化
- 树状任务展示与展开
- 完成状态记录
- 最近项目恢复
- 桌面应用打包（Windows）

## 本地运行

```bash
npm install
npm run start:web
```

然后打开：

- `http://localhost:3210`

## 桌面版开发

```bash
npm run start:desktop
```

## 打包 Windows 安装包

```bash
npm run build:win
```

打包产物位于：

- `release/序径 Setup 1.0.1.exe`
- `release/序径 1.0.1 Portable.exe`

## 配置说明

项目运行依赖 `config.local.json` 中的本地配置，该文件不会上传到仓库。  
请参考：

- `config.example.json`

## 技术栈

- HTML / CSS / 原生 JavaScript
- Electron
- Dify Workflow


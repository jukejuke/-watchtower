# Linux 打包与部署文档

本文档说明如何将 Server Monitor 交叉编译为 Linux 可执行文件，并打包部署到目标服务器。

## 前置条件

- 已安装 [Go](https://go.dev/dl/) 1.21 或更高版本
- 已安装 `tar` 工具（Linux/macOS 自带，Windows 可使用 Git Bash 或 WSL）

## 交叉编译

在开发机器上执行以下命令，编译 Linux amd64 平台的可执行文件。

### 编译 Server

```bash
GOOS=linux GOARCH=amd64 go build -o build/server cmd/server/main.go
```

### 编译 Agent

```bash
GOOS=linux GOARCH=amd64 go build -o build/agent cmd/agent/main.go
```

> **说明**：如需编译其他架构（如 ARM），修改 `GOARCH` 即可，例如 `GOARCH=arm64`。

## 打包

将编译产物、配置文件和前端资源打包为 `tar.gz` 压缩包。

```bash
# 确保 build 目录下已有 server 和 agent 二进制文件
# 确保项目根目录下存在 config.yaml 和 web/ 目录

tar -czf server-monitor-linux-amd64.tar.gz -C build server agent -C .. config.yaml web/
```

打包完成后，`server-monitor-linux-amd64.tar.gz` 包含以下文件：

```
server-monitor-linux-amd64/
├── server          # Server 二进制文件
├── agent           # Agent 二进制文件
├── config.yaml     # 配置文件
└── web/            # 前端静态资源目录
    └── index.html
```

## 部署

### 1. 上传并解压

将压缩包上传至目标 Linux 服务器，然后解压：

```bash
tar -xzf server-monitor-linux-amd64.tar.gz
```

### 2. 修改配置

编辑 `config.yaml`，根据实际环境调整配置：

```bash
vi config.yaml
```

常用配置项说明参见 [README.md](./README.md#配置说明)。

### 3. 启动服务

**单机模式**（仅监控本机）：

```bash
./server
```

**多机模式 - Server 端**：

```bash
./server --mode=multi
```

**多机模式 - Agent 端**（在被监控的机器上执行）：

```bash
./agent --server=http://Server地址:18080 --id=机器名称
```

### 4. 访问面板

打开浏览器，访问 `http://服务器IP:18080` 即可查看监控面板。

## 使用 systemd 管理服务

建议在生产环境中使用 systemd 管理 Server 和 Agent 进程，以实现开机自启和异常自动重启。

### Server 服务

创建 `/etc/systemd/system/server-monitor.service`：

```ini
[Unit]
Description=Server Monitor - Server
After=network.target

[Service]
Type=simple
User=nobody
Group=nogroup
WorkingDirectory=/opt/server-monitor
ExecStart=/opt/server-monitor/server --mode=multi
Restart=always
RestartSec=5
StandardOutput=journal
StandardError=journal

[Install]
WantedBy=multi-user.target
```

### Agent 服务

创建 `/etc/systemd/system/server-monitor-agent.service`：

```ini
[Unit]
Description=Server Monitor - Agent
After=network.target

[Service]
Type=simple
User=nobody
Group=nogroup
WorkingDirectory=/opt/server-monitor
ExecStart=/opt/server-monitor/agent --server=http://192.168.1.100:18080 --id=web-server-01
Restart=always
RestartSec=5
StandardOutput=journal
StandardError=journal

[Install]
WantedBy=multi-user.target
```

> **注意**：请将 `ExecStart` 中的 `--server` 和 `--id` 参数替换为实际值。

### 启用并启动服务

```bash
# 重新加载 systemd 配置
sudo systemctl daemon-reload

# 启用开机自启
sudo systemctl enable server-monitor
sudo systemctl enable server-monitor-agent

# 启动服务
sudo systemctl start server-monitor
sudo systemctl start server-monitor-agent

# 查看服务状态
sudo systemctl status server-monitor
sudo systemctl status server-monitor-agent

# 查看日志
sudo journalctl -u server-monitor -f
sudo journalctl -u server-monitor-agent -f
```
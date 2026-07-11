# 打包与部署文档

本文档说明如何将 Server Monitor 交叉编译为 Linux 和 Windows 平台的可执行文件，并打包部署到目标服务器。

## 前置条件

- 已安装 [Go](https://go.dev/dl/) 1.21 或更高版本
- Linux/macOS：已安装 `tar` 工具（系统自带）
- Windows：Windows 10/11 自带 `tar` 命令，PowerShell 自带 `Compress-Archive` 命令

---

## 编译

### Linux 版编译（amd64）

#### Bash（Linux/macOS）

```bash
# 编译 Server
GOOS=linux GOARCH=amd64 go build -o build/linux/server cmd/server/main.go

# 编译 Agent
GOOS=linux GOARCH=amd64 go build -o build/linux/agent cmd/agent/main.go
```

#### PowerShell（Windows 上交叉编译）

```powershell
# 编译 Server
$env:GOOS="linux"; $env:GOARCH="amd64"; go build -o build/linux/server cmd/server/main.go

# 编译 Agent
$env:GOOS="linux"; $env:GOARCH="amd64"; go build -o build/linux/agent cmd/agent/main.go
```

#### CMD（Windows 上交叉编译）

```cmd
REM 编译 Server
set GOOS=linux
set GOARCH=amd64
go build -o build\linux\server cmd\server\main.go

REM 编译 Agent
set GOOS=linux
set GOARCH=amd64
go build -o build\linux\agent cmd\agent\main.go
```

### Windows 版编译（amd64）

#### Bash（Linux/macOS 上交叉编译）

```bash
# 编译 Server
GOOS=windows GOARCH=amd64 go build -o build/windows/server.exe cmd/server/main.go

# 编译 Agent
GOOS=windows GOARCH=amd64 go build -o build/windows/agent.exe cmd/agent/main.go
```

#### PowerShell（Windows 本地编译）

```powershell
# 编译 Server
go build -o build/windows/server.exe cmd/server/main.go

# 编译 Agent
go build -o build/windows/agent.exe cmd/agent/main.go
```

#### CMD（Windows 本地编译）

```cmd
REM 编译 Server
go build -o build\windows\server.exe cmd\server\main.go

REM 编译 Agent
go build -o build\windows\agent.exe cmd\agent\main.go
```

> **说明**：如需编译其他架构（如 ARM），修改 `GOARCH` 即可，例如 `GOARCH=arm64`。

---

## 打包

### Linux 版打包（tar.gz）

#### Bash（Linux/macOS）

```bash
# 确保 build/linux 目录下已有 server 和 agent 二进制文件
# 确保项目根目录下存在 config.yaml 和 web/ 目录

tar -czf server-monitor-linux-amd64.tar.gz -C build/linux server agent -C .. config.yaml web/
```

#### PowerShell（Windows）

```powershell
# 确保 build/linux 目录下已有 server 和 agent 二进制文件
# 确保项目根目录下存在 config.yaml 和 web/ 目录

tar -czf server-monitor-linux-amd64.tar.gz -C build/linux server agent -C .. config.yaml web/
```

打包完成后，`server-monitor-linux-amd64.tar.gz` 包含以下文件：

```
server-monitor-linux-amd64/
├── server          # Server 二进制文件
├── agent           # Agent 二进制文件
├── config.yaml     # 配置文件
└── web/            # 前端静态资源目录
    ├── index.html
    ├── style.css
    └── app.js
```

### Windows 版打包（zip）

#### PowerShell

```powershell
# 确保 build/windows 目录下已有 server.exe 和 agent.exe 二进制文件
# 确保项目根目录下存在 config.yaml 和 web/ 目录

# 创建临时目录结构
New-Item -ItemType Directory -Force -Path build/windows/web | Out-Null
Copy-Item -Path web/* -Destination build/windows/web/ -Recurse -Force
Copy-Item -Path config.yaml -Destination build/windows/ -Force

# 打包为 zip
Compress-Archive -Path build/windows/* -DestinationPath server-monitor-windows-amd64.zip -Force
```

#### CMD

```cmd
REM 确保 build\windows 目录下已有 server.exe 和 agent.exe 二进制文件
REM 确保项目根目录下存在 config.yaml 和 web\ 目录

REM 创建临时目录结构
mkdir build\windows\web 2>nul
xcopy web\* build\windows\web\ /E /Y
copy config.yaml build\windows\ /Y

REM 打包为 zip（通过 PowerShell 调用）
powershell -Command "Compress-Archive -Path build/windows/* -DestinationPath server-monitor-windows-amd64.zip -Force"
```

打包完成后，`server-monitor-windows-amd64.zip` 包含以下文件：

```
server-monitor-windows-amd64/
├── server.exe      # Server 可执行文件
├── agent.exe       # Agent 可执行文件
├── config.yaml     # 配置文件
└── web/            # 前端静态资源目录
    ├── index.html
    ├── style.css
    └── app.js
```

---

## 部署

### Linux 部署

#### 1. 上传并解压

```bash
tar -xzf server-monitor-linux-amd64.tar.gz
```

#### 2. 修改配置

```bash
vi config.yaml
```

#### 3. 启动服务

**单机模式**：

```bash
./server
```

**多机模式 - Server 端**：

```bash
./server --mode=multi
```

**多机模式 - Agent 端**：

```bash
./agent --server=http://Server地址:18080 --id=机器名称
```

#### 4. 访问面板

打开浏览器，访问 `http://服务器IP:18080` 即可查看监控面板。

### Windows 部署

#### 1. 解压

- 使用文件资源管理器右键解压 `server-monitor-windows-amd64.zip`
- 或使用 PowerShell：

```powershell
Expand-Archive -Path server-monitor-windows-amd64.zip -DestinationPath server-monitor
```

#### 2. 修改配置

编辑 `config.yaml`，根据实际环境调整配置。

#### 3. 启动服务

**PowerShell**：

```powershell
# 单机模式
.\server.exe

# 多机模式 - Server 端
.\server.exe --mode=multi

# 多机模式 - Agent 端
.\agent.exe --server=http://Server地址:18080 --id=机器名称
```

**CMD**：

```cmd
REM 单机模式
server.exe

REM 多机模式 - Server 端
server.exe --mode=multi

REM 多机模式 - Agent 端
agent.exe --server=http://Server地址:18080 --id=机器名称
```

#### 4. 访问面板

打开浏览器，访问 `http://服务器IP:18080` 即可查看监控面板。

---

## 使用 systemd 管理服务（Linux）

建议在 Linux 生产环境中使用 systemd 管理 Server 和 Agent 进程。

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
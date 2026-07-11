package main

import (
	"bytes"
	"encoding/json"
	"flag"
	"fmt"
	"log"
	"net/http"
	"time"

	"server-monitor/internal/collector"
)

// AgentConfig Agent 配置
type AgentConfig struct {
	ServerAddr     string
	ReportInterval int
	HostID         string
}

func main() {
	// 1. 解析命令行参数
	serverAddr := flag.String("server", "http://localhost:18080", "Server 地址")
	hostID := flag.String("id", "agent-001", "Agent 标识")
	interval := flag.Int("interval", 5, "上报间隔（秒）")
	flag.Parse()

	config := AgentConfig{
		ServerAddr:     *serverAddr,
		ReportInterval: *interval,
		HostID:         *hostID,
	}

	// 2. 打印启动配置信息
	log.Printf("Agent started: host_id=%s, server=%s, interval=%ds\n", config.HostID, config.ServerAddr, config.ReportInterval)

	// 3. 创建采集器
	c := collector.NewCollector(config.HostID)

	// 4. 主循环
	ticker := time.NewTicker(time.Duration(config.ReportInterval) * time.Second)
	defer ticker.Stop()

	for range ticker.C {
		metrics, err := c.Collect()
		if err != nil {
			log.Printf("ERROR: 采集指标失败: %v\n", err)
			continue
		}

		if err := report(config.ServerAddr, metrics); err != nil {
			log.Printf("ERROR: 上报失败: %v\n", err)
			continue
		}

		log.Printf("上报成功: host_id=%s, cpu=%.2f%%, mem=%.2f%%, disk=%.2f%%, net_in=%d, net_out=%d\n",
			metrics.HostID,
			metrics.CPUPercent,
			metrics.MemoryPercent,
			metrics.DiskPercent,
			metrics.NetInBytes,
			metrics.NetOutBytes,
		)
	}
}

// report 将指标数据通过 POST 请求上报到 Server
func report(serverAddr string, m *collector.Metrics) error {
	body, err := json.Marshal(m)
	if err != nil {
		return fmt.Errorf("序列化指标失败: %w", err)
	}

	resp, err := http.Post(serverAddr+"/api/report", "application/json", bytes.NewReader(body))
	if err != nil {
		return fmt.Errorf("发送请求失败: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("Server 返回错误状态码: %d", resp.StatusCode)
	}

	return nil
}
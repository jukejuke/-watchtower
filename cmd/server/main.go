package main

import (
	"flag"
	"fmt"
	"log"
	"net/http"
	"time"

	"server-monitor/internal/api"
	"server-monitor/internal/collector"
	"server-monitor/internal/store"
	"server-monitor/internal/ws"
)

func main() {
	// 1. 解析命令行参数
	port := flag.String("port", "18080", "监听端口")
	mode := flag.String("mode", "single", "运行模式（single/multi）")
	host := flag.String("host", "local", "本机标识")
	flag.Parse()

	// 2. 创建各模块实例
	st := store.NewStore()
	hub := ws.NewHub()
	go hub.Run()

	apiHandler := api.NewAPI(st, hub)

	// 3. 创建 HTTP ServeMux 并注册路由
	mux := http.NewServeMux()
	mux.HandleFunc("/ws", hub.HandleWebSocket)
	apiHandler.RegisterRoutes(mux)

	// 4. 单机模式：启动本机采集
	if *mode == "single" {
		c := collector.NewCollector(*host)
		go func() {
			ticker := time.NewTicker(2 * time.Second)
			defer ticker.Stop()

			for range ticker.C {
				metrics, err := c.Collect()
				if err != nil {
					log.Printf("ERROR: 采集指标失败: %v\n", err)
					continue
				}

				st.AddFromMetrics(
					metrics.HostID,
					metrics.CPUPercent,
					metrics.MemoryPercent,
					metrics.DiskPercent,
					metrics.NetInBytes,
					metrics.NetOutBytes,
				)

				hub.Broadcast(metrics)

				log.Printf("采集: host_id=%s, cpu=%.2f%%, mem=%.2f%%, disk=%.2f%%, net_in=%d, net_out=%d\n",
					metrics.HostID,
					metrics.CPUPercent,
					metrics.MemoryPercent,
					metrics.DiskPercent,
					metrics.NetInBytes,
					metrics.NetOutBytes,
				)
			}
		}()
	}

	// 5. 启动 HTTP 服务器
	addr := fmt.Sprintf(":%s", *port)
	log.Printf("Server started: port=%s, mode=%s, host=%s\n", *port, *mode, *host)
	if err := http.ListenAndServe(addr, mux); err != nil {
		log.Fatalf("Server failed: %v\n", err)
	}
}
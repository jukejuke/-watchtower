package api

import (
	"encoding/json"
	"net/http"
	"server-monitor/internal/collector"
	"server-monitor/internal/store"
	"server-monitor/internal/ws"
	"time"
)

// metricResponse 带 JSON 标签的指标响应结构体，用于 API 序列化。
type metricResponse struct {
	Timestamp     int64   `json:"timestamp"`
	CPUPercent    float64 `json:"cpu_percent"`
	MemoryPercent float64 `json:"memory_percent"`
	DiskPercent   float64 `json:"disk_percent"`
	NetInBytes    uint64  `json:"net_in_bytes"`
	NetOutBytes   uint64  `json:"net_out_bytes"`
}

// reportRequest 上报请求的 JSON 结构体。
type reportRequest struct {
	HostID        string                  `json:"host_id"`
	CPUPercent    float64                 `json:"cpu_percent"`
	MemoryPercent float64                 `json:"memory_percent"`
	DiskPercent   float64                 `json:"disk_percent"`
	NetInBytes    uint64                  `json:"net_in_bytes"`
	NetOutBytes   uint64                  `json:"net_out_bytes"`
	CPUModel        string                   `json:"cpu_model"`
	MemoryTotal     uint64                   `json:"memory_total"`
	DiskTotal       uint64                   `json:"disk_total"`
	DiskPartitions  []collector.DiskPartition `json:"disk_partitions,omitempty"`
	TopCPU          []collector.ProcessInfo   `json:"top_cpu,omitempty"`
	TopMem          []collector.ProcessInfo   `json:"top_mem,omitempty"`
}

// API 提供 HTTP API 服务，依赖 Store 进行数据存取，依赖 Hub 进行 WebSocket 广播。
type API struct {
	store *store.Store
	hub   *ws.Hub
}

// NewAPI 创建 API 实例。
func NewAPI(s *store.Store, h *ws.Hub) *API {
	return &API{store: s, hub: h}
}

// parseRange 将时间范围字符串转换为秒数。
func parseRange(rangeStr string) int64 {
	switch rangeStr {
	case "15m":
		return 15 * 60
	case "6h":
		return 6 * 3600
	default: // "1h" or empty
		return 3600
	}
}

// HandleMetrics 处理 GET /api/metrics，返回指定主机在时间范围内的历史趋势数据。
func (api *API) HandleMetrics(w http.ResponseWriter, r *http.Request) {
	hostID := r.URL.Query().Get("host_id")
	if hostID == "" {
		http.Error(w, "missing host_id", http.StatusBadRequest)
		return
	}

	rangeSecs := parseRange(r.URL.Query().Get("range"))
	now := time.Now().Unix()
	startTime := now - rangeSecs
	endTime := now

	points := api.store.Query(hostID, startTime, endTime)

	resp := make([]metricResponse, 0, len(points))
	for _, p := range points {
		resp = append(resp, metricResponse{
			Timestamp:     p.Timestamp,
			CPUPercent:    p.CPUPercent,
			MemoryPercent: p.MemoryPercent,
			DiskPercent:   p.DiskPercent,
			NetInBytes:    p.NetInBytes,
			NetOutBytes:   p.NetOutBytes,
		})
	}

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(resp)
}

// HandleHosts 处理 GET /api/hosts，返回所有已注册的机器列表。
func (api *API) HandleHosts(w http.ResponseWriter, r *http.Request) {
	hosts := api.store.GetHosts()

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(hosts)
}

// HandleReport 处理 POST /api/report，接收 Agent 上报的指标数据并存储。
func (api *API) HandleReport(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}

	var req reportRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "invalid request body", http.StatusBadRequest)
		return
	}

	api.store.AddFromMetrics(req.HostID, req.CPUPercent, req.MemoryPercent, req.DiskPercent, req.NetInBytes, req.NetOutBytes)

	api.hub.Broadcast(&collector.Metrics{
		HostID:          req.HostID,
		Timestamp:       time.Now().Unix(),
		CPUPercent:      req.CPUPercent,
		MemoryPercent:   req.MemoryPercent,
		DiskPercent:     req.DiskPercent,
		NetInBytes:      req.NetInBytes,
		NetOutBytes:     req.NetOutBytes,
		CPUModel:        req.CPUModel,
		MemoryTotal:     req.MemoryTotal,
		DiskTotal:       req.DiskTotal,
		DiskPartitions:  req.DiskPartitions,
		TopCPU:          req.TopCPU,
		TopMem:          req.TopMem,
	})

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(map[string]string{"status": "ok"})
}

// HandleStatic 提供 web 目录下的静态文件服务。
func (api *API) HandleStatic(w http.ResponseWriter, r *http.Request) {
	http.FileServer(http.Dir("web")).ServeHTTP(w, r)
}

// RegisterRoutes 将所有路由注册到给定的 ServeMux 上。
func (api *API) RegisterRoutes(mux *http.ServeMux) {
	mux.HandleFunc("/api/metrics", api.HandleMetrics)
	mux.HandleFunc("/api/hosts", api.HandleHosts)
	mux.HandleFunc("/api/report", api.HandleReport)
	mux.HandleFunc("/", api.HandleStatic)
}
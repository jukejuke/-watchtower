package collector

import (
	"time"

	"github.com/shirou/gopsutil/v3/cpu"
	"github.com/shirou/gopsutil/v3/disk"
	"github.com/shirou/gopsutil/v3/mem"
	"github.com/shirou/gopsutil/v3/net"
)

// Metrics 系统指标
type Metrics struct {
	HostID        string  `json:"host_id"`
	Timestamp     int64   `json:"timestamp"`
	CPUPercent    float64 `json:"cpu_percent"`
	MemoryPercent float64 `json:"memory_percent"`
	DiskPercent   float64 `json:"disk_percent"`
	NetInBytes    uint64  `json:"net_in_bytes"`
	NetOutBytes   uint64  `json:"net_out_bytes"`
}

// Collector 系统指标采集器
type Collector struct {
	HostID string
}

// NewCollector 创建采集器
func NewCollector(hostID string) *Collector {
	return &Collector{HostID: hostID}
}

// Collect 采集所有指标
func (c *Collector) Collect() (*Metrics, error) {
	// 1. 采集 CPU 使用率
	cpuPercent := 0.0
	cpuInfos, err := cpu.Percent(time.Second, false)
	if err == nil && len(cpuInfos) > 0 {
		cpuPercent = cpuInfos[0]
	}

	// 2. 采集内存使用率
	memoryPercent := 0.0
	vmStat, err := mem.VirtualMemory()
	if err == nil {
		memoryPercent = vmStat.UsedPercent
	}

	// 3. 采集磁盘使用率
	diskPercent := 0.0
	diskStat, err := disk.Usage("/")
	if err == nil {
		diskPercent = diskStat.UsedPercent
	}

	// 4. 采集网络流量
	var netInBytes, netOutBytes uint64
	netStats, err := net.IOCounters(false)
	if err == nil {
		for _, stat := range netStats {
			netInBytes += stat.BytesRecv
			netOutBytes += stat.BytesSent
		}
	}

	metrics := &Metrics{
		HostID:        c.HostID,
		Timestamp:     time.Now().Unix(),
		CPUPercent:    cpuPercent,
		MemoryPercent: memoryPercent,
		DiskPercent:   diskPercent,
		NetInBytes:    netInBytes,
		NetOutBytes:   netOutBytes,
	}

	return metrics, nil
}
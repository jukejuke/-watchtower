package collector

import (
	"sort"
	"time"

	"github.com/shirou/gopsutil/v3/cpu"
	"github.com/shirou/gopsutil/v3/disk"
	"github.com/shirou/gopsutil/v3/mem"
	"github.com/shirou/gopsutil/v3/net"
	"github.com/shirou/gopsutil/v3/process"
)

// ProcessInfo 单个进程信息
type ProcessInfo struct {
	PID        int32   `json:"pid"`
	Name       string  `json:"name"`
	CPUPercent float64 `json:"cpu_percent"`
	MemPercent float64 `json:"mem_percent"`
	MemRSS     uint64  `json:"mem_rss"`
}

// DiskPartition 磁盘分区信息
type DiskPartition struct {
	Device      string  `json:"device"`
	MountPoint  string  `json:"mount_point"`
	Total       uint64  `json:"total"`
	Used        uint64  `json:"used"`
	Free        uint64  `json:"free"`
	UsedPercent float64 `json:"used_percent"`
}

// Metrics 系统指标
type Metrics struct {
	HostID         string          `json:"host_id"`
	Timestamp      int64           `json:"timestamp"`
	CPUPercent     float64         `json:"cpu_percent"`
	MemoryPercent  float64         `json:"memory_percent"`
	DiskPercent    float64         `json:"disk_percent"`
	NetInBytes     uint64          `json:"net_in_bytes"`
	NetOutBytes    uint64          `json:"net_out_bytes"`
	CPUModel       string          `json:"cpu_model"`
	MemoryTotal    uint64          `json:"memory_total"`
	DiskTotal      uint64          `json:"disk_total"`
	DiskPartitions []DiskPartition `json:"disk_partitions,omitempty"`
	TopCPU         []ProcessInfo   `json:"top_cpu,omitempty"`
	TopMem         []ProcessInfo   `json:"top_mem,omitempty"`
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
	// 1. 采集 CPU 使用率和型号
	cpuPercent := 0.0
	cpuModel := ""
	cpuInfos, err := cpu.Percent(time.Second, false)
	if err == nil && len(cpuInfos) > 0 {
		cpuPercent = cpuInfos[0]
	}
	cpuInfoList, err := cpu.Info()
	if err == nil && len(cpuInfoList) > 0 {
		cpuModel = cpuInfoList[0].ModelName
	}

	// 2. 采集内存使用率和总容量
	memoryPercent := 0.0
	memoryTotal := uint64(0)
	vmStat, err := mem.VirtualMemory()
	if err == nil {
		memoryPercent = vmStat.UsedPercent
		memoryTotal = vmStat.Total
	}

	// 3. 采集磁盘使用率和总容量
	diskPercent := 0.0
	diskTotal := uint64(0)
	diskStat, err := disk.Usage("/")
	if err == nil {
		diskPercent = diskStat.UsedPercent
		diskTotal = diskStat.Total
	}

	// 4. 采集磁盘分区信息
	diskPartitions := c.collectDiskPartitions()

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
		HostID:         c.HostID,
		Timestamp:      time.Now().Unix(),
		CPUPercent:     cpuPercent,
		MemoryPercent:  memoryPercent,
		DiskPercent:    diskPercent,
		NetInBytes:     netInBytes,
		NetOutBytes:    netOutBytes,
		CPUModel:       cpuModel,
		MemoryTotal:    memoryTotal,
		DiskTotal:      diskTotal,
		DiskPartitions: diskPartitions,
	}

	// 5. 采集进程信息（异步，不阻塞主流程）
	topCPU, topMem := c.CollectProcesses()
	metrics.TopCPU = topCPU
	metrics.TopMem = topMem

	return metrics, nil
}

// collectDiskPartitions 采集磁盘分区信息（兼容 Linux，过滤虚拟文件系统）
func (c *Collector) collectDiskPartitions() []DiskPartition {
	var partitions []DiskPartition

	parts, err := disk.Partitions(true)
	if err != nil {
		return nil
	}

	virtualMounts := map[string]bool{
		"/proc":  true,
		"/sys":   true,
		"/dev":   true,
		"/run":   true,
		"/tmp":   true,
		"/mnt":   true,
		"/media": true,
	}

	excludedFstypes := map[string]bool{
		"overlay": true,
		"tmpfs":   true,
	}

	for _, part := range parts {
		if part.Mountpoint == "" {
			continue
		}
		if virtualMounts[part.Mountpoint] {
			continue
		}
		if len(part.Mountpoint) >= 5 && part.Mountpoint[:5] == "/proc" {
			continue
		}
		if len(part.Mountpoint) >= 5 && part.Mountpoint[:5] == "/sys/" {
			continue
		}
		if len(part.Mountpoint) >= 5 && part.Mountpoint[:5] == "/dev/" {
			continue
		}
		if len(part.Mountpoint) >= 5 && part.Mountpoint[:5] == "/run/" {
			continue
		}

		if excludedFstypes[part.Fstype] {
			continue
		}

		usage, err := disk.Usage(part.Mountpoint)
		if err != nil {
			continue
		}

		if usage.Total < 2*1024*1024*1024 {
			continue
		}

		partitions = append(partitions, DiskPartition{
			Device:      part.Device,
			MountPoint:  part.Mountpoint,
			Total:       usage.Total,
			Used:        usage.Used,
			Free:        usage.Free,
			UsedPercent: usage.UsedPercent,
		})
	}

	return partitions
}

// CollectProcesses 采集 Top 10 CPU 和 Top 10 内存进程
func (c *Collector) CollectProcesses() ([]ProcessInfo, []ProcessInfo) {
	procs, err := process.Processes()
	if err != nil {
		return nil, nil
	}

	var cpuList []ProcessInfo
	var memList []ProcessInfo

	for _, p := range procs {
		name, err := p.Name()
		if err != nil {
			continue
		}

		cpuPercent, err := p.CPUPercent()
		if err != nil {
			cpuPercent = 0
		}

		memPercent, err := p.MemoryPercent()
		if err != nil {
			memPercent = 0
		}

		var memRSS uint64
		memInfo, err := p.MemoryInfo()
		if err == nil && memInfo != nil {
			memRSS = memInfo.RSS
		}

		info := ProcessInfo{
			PID:        p.Pid,
			Name:       name,
			CPUPercent: cpuPercent,
			MemPercent: float64(memPercent),
			MemRSS:     memRSS,
		}

		cpuList = append(cpuList, info)
		memList = append(memList, info)
	}

	// 按 CPU 降序排序
	sort.Slice(cpuList, func(i, j int) bool {
		return cpuList[i].CPUPercent > cpuList[j].CPUPercent
	})
	// 按内存 RSS 降序排序
	sort.Slice(memList, func(i, j int) bool {
		return memList[i].MemRSS > memList[j].MemRSS
	})

	// 取前 10
	if len(cpuList) > 10 {
		cpuList = cpuList[:10]
	}
	if len(memList) > 10 {
		memList = memList[:10]
	}

	return cpuList, memList
}

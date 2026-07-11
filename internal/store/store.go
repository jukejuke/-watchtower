package store

import (
	"sync"
	"time"
)

// MetricPoint 表示某个时间点的系统指标数据。
type MetricPoint struct {
	Timestamp     int64
	CPUPercent    float64
	MemoryPercent float64
	DiskPercent   float64
	NetInBytes    uint64
	NetOutBytes   uint64
}

// Store 是线程安全的指标数据存储，按 hostID 组织时间序列数据。
type Store struct {
	mu   sync.RWMutex
	data map[string][]MetricPoint
}

// NewStore 创建并初始化 Store，同时启动后台 goroutine 定期清理过期数据。
func NewStore() *Store {
	s := &Store{
		data: make(map[string][]MetricPoint),
	}
	go s.cleanupLoop()
	return s
}

// Add 添加一条指标数据到指定 hostID 的时间序列中。
func (s *Store) Add(hostID string, m MetricPoint) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.data[hostID] = append(s.data[hostID], m)
}

// AddFromMetrics 是一个便捷方法，根据原始指标值构建 MetricPoint 并存储。
func (s *Store) AddFromMetrics(hostID string, cpu, mem, disk float64, netIn, netOut uint64) {
	s.Add(hostID, MetricPoint{
		Timestamp:     time.Now().Unix(),
		CPUPercent:    cpu,
		MemoryPercent: mem,
		DiskPercent:   disk,
		NetInBytes:    netIn,
		NetOutBytes:   netOut,
	})
}

// Query 查询指定 hostID 在 [startTime, endTime] 时间范围内的指标数据，按时间戳升序返回。
func (s *Store) Query(hostID string, startTime, endTime int64) []MetricPoint {
	s.mu.RLock()
	defer s.mu.RUnlock()

	points := s.data[hostID]
	if len(points) == 0 {
		return nil
	}

	// 二分查找起始位置：第一个 timestamp >= startTime 的索引
	left := 0
	right := len(points)
	for left < right {
		mid := left + (right-left)/2
		if points[mid].Timestamp < startTime {
			left = mid + 1
		} else {
			right = mid
		}
	}
	startIdx := left

	// 二分查找结束位置：第一个 timestamp > endTime 的索引
	left = startIdx
	right = len(points)
	for left < right {
		mid := left + (right-left)/2
		if points[mid].Timestamp <= endTime {
			left = mid + 1
		} else {
			right = mid
		}
	}
	endIdx := left

	if startIdx >= endIdx {
		return nil
	}
	return points[startIdx:endIdx]
}

// GetHosts 返回所有已注册的 hostID 列表。
func (s *Store) GetHosts() []string {
	s.mu.RLock()
	defer s.mu.RUnlock()

	hosts := make([]string, 0, len(s.data))
	for hostID := range s.data {
		hosts = append(hosts, hostID)
	}
	return hosts
}

// cleanup 清理超过 24 小时（86400 秒）的过期数据。
func (s *Store) cleanup() {
	cutoff := time.Now().Unix() - 86400

	s.mu.Lock()
	defer s.mu.Unlock()

	for hostID, points := range s.data {
		if len(points) == 0 {
			continue
		}

		// 二分查找第一个未过期的位置
		left := 0
		right := len(points)
		for left < right {
			mid := left + (right-left)/2
			if points[mid].Timestamp < cutoff {
				left = mid + 1
			} else {
				right = mid
			}
		}

		if left > 0 {
			if left >= len(points) {
				delete(s.data, hostID)
			} else {
				s.data[hostID] = points[left:]
			}
		}
	}
}

// cleanupLoop 在后台每隔 10 分钟执行一次过期数据清理。
func (s *Store) cleanupLoop() {
	ticker := time.NewTicker(10 * time.Minute)
	defer ticker.Stop()
	for range ticker.C {
		s.cleanup()
	}
}
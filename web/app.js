(function () {
  'use strict';

  // ==================== 常量 ====================
  var RING_CIRCUMFERENCE = 2 * Math.PI * 42; // r=42, 周长约 263.9
  var OFFLINE_TIMEOUT = 15000; // 15 秒离线判定
  var CHART_COLORS = {
    cpu: '#4fc3f7',
    mem: '#81c784',
    disk: '#ffb74d',
    net_in: '#81c784',
    net_out: '#ce93d8'
  };

  // ==================== 全局状态 ====================
  var currentHostId = null;
  // hosts: { hostId: { latestData: {...}, lastSeen: timestamp, timer: timeoutId } }
  var hosts = {};
  // charts: { cpu, mem, disk, net } -> echarts instance
  var charts = {};
  // 网络速率计算缓存: { hostId: { prevInBytes, prevOutBytes, prevTime } }
  var netRateCache = {};
  // 当前各图表的时间范围: { cpu: '15m', mem: '15m', disk: '15m', net: '15m' }
  var currentRanges = { cpu: '15m', mem: '15m', disk: '15m', net: '15m' };

  // ==================== DOM 引用 ====================
  var $hostList = document.getElementById('host-list');
  var $hostCount = document.getElementById('host-count');
  var $currentTime = document.getElementById('current-time');
  var $cpuRing = document.getElementById('cpu-ring');
  var $cpuValue = document.getElementById('cpu-value');
  var $memRing = document.getElementById('mem-ring');
  var $memValue = document.getElementById('mem-value');
  var $diskRing = document.getElementById('disk-ring');
  var $diskValue = document.getElementById('disk-value');
  var $netInValue = document.getElementById('net-in-value');
var $netOutValue = document.getElementById('net-out-value');
var $cpuProcessBody = document.getElementById('cpu-process-body');
var $memProcessBody = document.getElementById('mem-process-body');
var $cpuModel = document.getElementById('cpu-model');
var $memTotal = document.getElementById('mem-total');
var $diskTotal = document.getElementById('disk-total');
var $diskPartitionsBody = document.getElementById('disk-partitions-body');

  // ==================== 工具函数 ====================
  function formatTime(date) {
    var h = date.getHours().toString().padStart(2, '0');
    var m = date.getMinutes().toString().padStart(2, '0');
    var s = date.getSeconds().toString().padStart(2, '0');
    return h + ':' + m + ':' + s;
  }

  function formatPercent(val) {
    if (val == null || isNaN(val)) return '--';
    return val.toFixed(1) + '%';
  }

  function formatNetSpeed(bytesPerSec) {
    if (bytesPerSec == null || isNaN(bytesPerSec) || bytesPerSec < 0) return '0 KB/s';
    if (bytesPerSec < 1024) return bytesPerSec.toFixed(1) + ' B/s';
    var kb = bytesPerSec / 1024;
    if (kb < 1024) return kb.toFixed(1) + ' KB/s';
    var mb = kb / 1024;
    return mb.toFixed(2) + ' MB/s';
  }

  function formatBytes(bytes) {
  if (bytes == null || isNaN(bytes) || bytes === 0) return '0 B';
  if (bytes < 1024) return bytes + ' B';
  var kb = bytes / 1024;
  if (kb < 1024) return kb.toFixed(1) + ' KB';
  var mb = kb / 1024;
  if (mb < 1024) return mb.toFixed(1) + ' MB';
  var gb = mb / 1024;
  return gb.toFixed(2) + ' GB';
}

function setRing(ringEl, valueEl, percent) {
    var pct = Math.min(Math.max(percent || 0, 0), 100);
    ringEl.setAttribute('stroke-dasharray', RING_CIRCUMFERENCE);
    ringEl.setAttribute('stroke-dashoffset', RING_CIRCUMFERENCE * (1 - pct / 100));
    valueEl.textContent = formatPercent(percent);
  }

  // ==================== 进程表格渲染 ====================
  function renderProcessTable(tbody, processes, primaryField, secondaryField) {
    if (!processes || processes.length === 0) {
      tbody.innerHTML = '<tr><td colspan="5" class="process-empty">暂无数据</td></tr>';
      return;
    }

    var html = '';
    for (var i = 0; i < processes.length; i++) {
      var p = processes[i];
      var name = p.name || 'unknown';
      if (name.length > 20) name = name.substring(0, 18) + '..';

      var primaryVal = 0;
      var primaryDisplay = '0%';
      var secondaryDisplay = '';

      if (primaryField === 'cpu') {
        primaryVal = p.cpu_percent || 0;
        primaryDisplay = primaryVal.toFixed(1) + '%';
        var memDisplay = p.mem_percent ? p.mem_percent.toFixed(1) + '%' : '0%';
        secondaryDisplay = memDisplay + ' / ' + formatBytes(p.mem_rss);
      } else {
        // memory
        primaryVal = p.mem_percent || 0;
        primaryDisplay = primaryVal.toFixed(1) + '%';
        var cpuDisplay = p.cpu_percent ? p.cpu_percent.toFixed(1) + '%' : '0%';
        secondaryDisplay = formatBytes(p.mem_rss) + ' / ' + cpuDisplay;
      }

      var barColor = primaryField === 'cpu' ? '#4fc3f7' : '#81c784';
      var barWidth = Math.min(primaryVal, 100);

      html += '<tr>';
      html += '<td class="proc-rank">' + (i + 1) + '</td>';
      html += '<td class="proc-name" title="' + (p.name || '') + '">' + name + '</td>';
      html += '<td class="proc-pid">' + (p.pid || '-') + '</td>';
      html += '<td class="proc-primary">';
      html += '<div class="proc-bar-wrap">';
      html += '<div class="proc-bar" style="width:' + barWidth + '%;background:' + barColor + '"></div>';
      html += '</div>';
      html += '<span class="proc-val">' + primaryDisplay + '</span>';
      html += '</td>';
      html += '<td class="proc-secondary">' + secondaryDisplay + '</td>';
      html += '</tr>';
    }
    tbody.innerHTML = html;
  }

  function updateProcessPanels(data) {
    renderProcessTable($cpuProcessBody, data.top_cpu, 'cpu', 'mem');
    renderProcessTable($memProcessBody, data.top_mem, 'mem', 'cpu');
  }

  // ==================== 磁盘分区表格渲染 ====================
  function renderDiskPartitions(partitions) {
    if (!partitions || partitions.length === 0) {
      $diskPartitionsBody.innerHTML = '<tr><td colspan="6" class="disk-partitions-empty">暂无数据</td></tr>';
      return;
    }

    var html = '';
    for (var i = 0; i < partitions.length; i++) {
      var p = partitions[i];
      var device = p.device || 'unknown';
      if (device.length > 25) device = device.substring(0, 23) + '..';

      html += '<tr>';
      html += '<td class="disk-partitions-device" title="' + (p.device || '') + '">' + device + '</td>';
      html += '<td class="disk-partitions-mount" title="' + (p.mount_point || '') + '">' + (p.mount_point || '-') + '</td>';
      html += '<td class="disk-partitions-size">' + formatBytes(p.total) + '</td>';
      html += '<td class="disk-partitions-size">' + formatBytes(p.used) + '</td>';
      html += '<td class="disk-partitions-size">' + formatBytes(p.free) + '</td>';
      html += '<td class="disk-partitions-percent">' + formatPercent(p.used_percent) + '</td>';
      html += '</tr>';
    }
    $diskPartitionsBody.innerHTML = html;
  }

  // ==================== 时钟更新 ====================
  function updateClock() {
    $currentTime.textContent = formatTime(new Date());
  }
  setInterval(updateClock, 1000);
  updateClock();

  // ==================== 网络速率计算 ====================
  function calcNetRate(hostId, data) {
    var cache = netRateCache[hostId];
    var now = data.timestamp;

    if (!cache || cache.prevTime === 0) {
      netRateCache[hostId] = {
        prevInBytes: data.net_in_bytes,
        prevOutBytes: data.net_out_bytes,
        prevTime: now
      };
      return { inRate: 0, outRate: 0 };
    }

    var dt = now - cache.prevTime;
    if (dt <= 0) {
      return { inRate: 0, outRate: 0 };
    }

    var inRate = (data.net_in_bytes - cache.prevInBytes) / dt;
    var outRate = (data.net_out_bytes - cache.prevOutBytes) / dt;

    netRateCache[hostId] = {
      prevInBytes: data.net_in_bytes,
      prevOutBytes: data.net_out_bytes,
      prevTime: now
    };

    return {
      inRate: Math.max(0, inRate),
      outRate: Math.max(0, outRate)
    };
  }

  // ==================== 更新实时指标卡片 ====================
  function updateMetricCards(data) {
    setRing($cpuRing, $cpuValue, data.cpu_percent);
    setRing($memRing, $memValue, data.memory_percent);
    setRing($diskRing, $diskValue, data.disk_percent);

    var rates = calcNetRate(data.host_id, data);
    $netInValue.textContent = formatNetSpeed(rates.inRate);
    $netOutValue.textContent = formatNetSpeed(rates.outRate);

    $cpuModel.textContent = data.cpu_model || '--';
    $memTotal.textContent = formatBytes(data.memory_total);
    $diskTotal.textContent = formatBytes(data.disk_total);
    renderDiskPartitions(data.disk_partitions);
  }

  // ==================== 创建 ECharts 图表 ====================
  function createChart(domId, color, unit, yAxisMax) {
    var dom = document.getElementById(domId);
    if (!dom) return null;
    var chart = echarts.init(dom);
    chart.setOption({
      tooltip: {
        trigger: 'axis',
        backgroundColor: '#16213e',
        borderColor: '#2a2a4a',
        textStyle: { color: '#e0e0e0', fontSize: 12 }
      },
      grid: {
        left: 48,
        right: 16,
        top: 12,
        bottom: 28
      },
      xAxis: {
        type: 'time',
        axisLine: { lineStyle: { color: '#2a2a4a' } },
        axisTick: { show: false },
        axisLabel: {
          color: '#8888a0',
          fontSize: 10,
          formatter: function (val) {
            var d = new Date(val);
            return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
          }
        },
        splitLine: { show: false }
      },
      yAxis: {
        type: 'value',
        min: 0,
        max: yAxisMax || 100,
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: {
          color: '#8888a0',
          fontSize: 10,
          formatter: function (val) { return val + unit; }
        },
        splitLine: { lineStyle: { color: '#1e2a4a', type: 'dashed' } }
      },
      series: [{
        type: 'line',
        smooth: true,
        showSymbol: false,
        lineStyle: { color: color, width: 2 },
        areaStyle: {
          color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
            { offset: 0, color: color },
            { offset: 1, color: 'rgba(0,0,0,0)' }
          ])
        },
        data: []
      }]
    });
    return chart;
  }

  function createNetChart(domId) {
    var dom = document.getElementById(domId);
    if (!dom) return null;
    var chart = echarts.init(dom);
    chart.setOption({
      tooltip: {
        trigger: 'axis',
        backgroundColor: '#16213e',
        borderColor: '#2a2a4a',
        textStyle: { color: '#e0e0e0', fontSize: 12 },
        formatter: function (params) {
          var result = '';
          for (var i = 0; i < params.length; i++) {
            var p = params[i];
            result += p.marker + ' ' + p.seriesName + ': ' + formatNetSpeed(p.value) + '<br/>';
          }
          return result;
        }
      },
      legend: {
        data: ['入站', '出站'],
        textStyle: { color: '#8888a0', fontSize: 11 },
        top: 0,
        right: 10
      },
      grid: {
        left: 48,
        right: 16,
        top: 36,
        bottom: 28
      },
      xAxis: {
        type: 'time',
        axisLine: { lineStyle: { color: '#2a2a4a' } },
        axisTick: { show: false },
        axisLabel: {
          color: '#8888a0',
          fontSize: 10,
          formatter: function (val) {
            var d = new Date(val);
            return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
          }
        },
        splitLine: { show: false }
      },
      yAxis: {
        type: 'value',
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: {
          color: '#8888a0',
          fontSize: 10,
          formatter: function (val) { return formatNetSpeed(val); }
        },
        splitLine: { lineStyle: { color: '#1e2a4a', type: 'dashed' } }
      },
      series: [
        {
          name: '入站',
          type: 'line',
          smooth: true,
          showSymbol: false,
          lineStyle: { color: CHART_COLORS.net_in, width: 2 },
          areaStyle: {
            color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
              { offset: 0, color: CHART_COLORS.net_in },
              { offset: 1, color: 'rgba(0,0,0,0)' }
            ])
          },
          data: []
        },
        {
          name: '出站',
          type: 'line',
          smooth: true,
          showSymbol: false,
          lineStyle: { color: CHART_COLORS.net_out, width: 2 },
          areaStyle: {
            color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
              { offset: 0, color: CHART_COLORS.net_out },
              { offset: 1, color: 'rgba(0,0,0,0)' }
            ])
          },
          data: []
        }
      ]
    });
    return chart;
  }

  function initCharts() {
    charts.cpu = createChart('cpu-chart', CHART_COLORS.cpu, '%', 100);
    charts.mem = createChart('mem-chart', CHART_COLORS.mem, '%', 100);
    charts.disk = createChart('disk-chart', CHART_COLORS.disk, '%', 100);
    charts.net = createNetChart('net-chart');
  }

  // ==================== 加载历史趋势数据 ====================
  function loadHistory(hostId, range, chartType) {
    fetch('/api/metrics?host_id=' + encodeURIComponent(hostId) + '&range=' + range)
      .then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      })
      .then(function (data) {
        updateChartData(chartType, data, range);
      })
      .catch(function (err) {
        console.error('加载历史数据失败 (' + chartType + '):', err);
      });
  }

  function loadAllHistory(hostId, range) {
    loadHistory(hostId, range, 'cpu');
    loadHistory(hostId, range, 'mem');
    loadHistory(hostId, range, 'disk');
    loadHistory(hostId, range, 'net');
  }

  function updateChartData(chartType, data, range) {
    var chart = charts[chartType];
    if (!chart) return;

    if (chartType === 'net') {
      // 网络图表：计算速率并展示两条线
      var inData = [];
      var outData = [];
      var prevPoint = null;

      for (var i = 0; i < data.length; i++) {
        var point = data[i];
        if (prevPoint) {
          var dt = point.timestamp - prevPoint.timestamp;
          if (dt > 0) {
            var inRate = (point.net_in_bytes - prevPoint.net_in_bytes) / dt;
            var outRate = (point.net_out_bytes - prevPoint.net_out_bytes) / dt;
            inData.push([point.timestamp * 1000, Math.max(0, inRate)]);
            outData.push([point.timestamp * 1000, Math.max(0, outRate)]);
          }
        }
        prevPoint = point;
      }

      chart.setOption({
        series: [
          { data: inData },
          { data: outData }
        ]
      });
    } else {
      // CPU/内存/磁盘图表
      var fieldMap = { cpu: 'cpu_percent', mem: 'memory_percent', disk: 'disk_percent' };
      var field = fieldMap[chartType];
      var seriesData = [];

      for (var j = 0; j < data.length; j++) {
        seriesData.push([data[j].timestamp * 1000, data[j][field]]);
      }

      chart.setOption({
        series: [{ data: seriesData }]
      });
    }
  }

  // ==================== 追加实时数据到图表 ====================
  function appendToChart(chartType, data) {
    var chart = charts[chartType];
    if (!chart) return;

    if (chartType === 'net') {
      var cache = netRateCache[data.host_id];
      if (!cache || cache.prevTime === 0) return;

      var dt = data.timestamp - cache.prevTime;
      if (dt <= 0) return;

      // 我们使用上一次 calcNetRate 时缓存的值来计算速率
      // 实际上这里需要重新计算，因为 append 发生在 calcNetRate 之后
      // 但 calcNetRate 已经更新了缓存，所以我们需要在调用前保存旧值
      // 这个问题在 processWsData 中处理，这里我们直接使用缓存上一次的值
      return; // 网络图表的追加需要在 processWsData 中特殊处理
    }

    var fieldMap = { cpu: 'cpu_percent', mem: 'memory_percent', disk: 'disk_percent' };
    var field = fieldMap[chartType];
    var option = chart.getOption();
    var seriesData = option.series[0].data || [];
    seriesData.push([data.timestamp * 1000, data[field]]);

    // 保留最近 200 个数据点
    if (seriesData.length > 200) {
      seriesData = seriesData.slice(seriesData.length - 200);
    }

    chart.setOption({ series: [{ data: seriesData }] });
  }

  function appendToNetChart(data, inRate, outRate) {
    var chart = charts.net;
    if (!chart) return;

    var option = chart.getOption();
    var inData = option.series[0].data || [];
    var outData = option.series[1].data || [];

    inData.push([data.timestamp * 1000, inRate]);
    outData.push([data.timestamp * 1000, outRate]);

    if (inData.length > 200) {
      inData = inData.slice(inData.length - 200);
      outData = outData.slice(outData.length - 200);
    }

    chart.setOption({
      series: [
        { data: inData },
        { data: outData }
      ]
    });
  }

  // ==================== 渲染机器列表 ====================
  function renderHostList() {
    var hostIds = Object.keys(hosts);
    $hostCount.textContent = hostIds.length;

    if (hostIds.length === 0) {
      $hostList.innerHTML = '<li class="host-item-placeholder">暂无机器</li>';
      return;
    }

    var html = '';
    for (var i = 0; i < hostIds.length; i++) {
      var hid = hostIds[i];
      var info = hosts[hid];
      var isActive = hid === currentHostId;
      var isOffline = info.offline;
      var activeClass = isActive ? ' active' : '';
      var offlineClass = isOffline ? ' offline' : '';

      html += '<li class="host-item' + activeClass + '" data-host-id="' + hid + '">';
      html += '<span class="host-item-name">';
      html += '<span class="host-dot' + offlineClass + '"></span>';
      html += hid;
      html += '</span>';
      html += '<span class="host-status' + offlineClass + '">' + (isOffline ? '离线' : '在线') + '</span>';
      html += '</li>';
    }

    $hostList.innerHTML = html;
  }

  // ==================== 选择机器 ====================
  function selectHost(hostId) {
    if (currentHostId === hostId) return;
    currentHostId = hostId;

    // 更新侧边栏高亮
    renderHostList();

    // 更新实时指标卡片
    var info = hosts[hostId];
    if (info && info.latestData) {
      updateMetricCards(info.latestData);
    } else {
      // 清空显示
      setRing($cpuRing, $cpuValue, null);
      setRing($memRing, $memValue, null);
      setRing($diskRing, $diskValue, null);
      $netInValue.textContent = '-- KB/s';
      $netOutValue.textContent = '-- KB/s';
      $cpuModel.textContent = '--';
      $memTotal.textContent = '--';
      $diskTotal.textContent = '--';
      renderDiskPartitions(null);
    }

    // 清除该机器的网络速率缓存（重新开始计算）
    netRateCache[hostId] = null;

    // 重新加载历史数据
    loadAllHistory(hostId, currentRanges.cpu);
  }

  // 侧边栏点击事件
  $hostList.addEventListener('click', function (e) {
    var item = e.target.closest('.host-item');
    if (!item) return;
    var hostId = item.getAttribute('data-host-id');
    if (hostId) selectHost(hostId);
  });

  // ==================== 时间范围切换 ====================
  document.addEventListener('click', function (e) {
    var btn = e.target.closest('.range-btn');
    if (!btn) return;

    var chartType = btn.getAttribute('data-chart');
    var range = btn.getAttribute('data-range');

    // 更新按钮状态
    var parent = btn.parentElement;
    var buttons = parent.querySelectorAll('.range-btn');
    for (var i = 0; i < buttons.length; i++) {
      buttons[i].classList.remove('active');
    }
    btn.classList.add('active');

    // 更新当前范围
    currentRanges[chartType] = range;

    // 重新加载数据
    if (currentHostId) {
      loadHistory(currentHostId, range, chartType);
    }
  });

  // ==================== WebSocket ====================
  var ws = null;
  var wsReconnectTimer = null;

  function connectWebSocket() {
    var protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    var wsUrl = protocol + '//' + window.location.host + '/ws';

    ws = new WebSocket(wsUrl);

    ws.onopen = function () {
      console.log('WebSocket 已连接');
    };

    ws.onmessage = function (event) {
      try {
        var data = JSON.parse(event.data);
        processWsData(data);
      } catch (err) {
        console.error('WebSocket 消息解析失败:', err);
      }
    };

    ws.onclose = function () {
      console.log('WebSocket 已断开，3秒后重连...');
      ws = null;
      if (wsReconnectTimer) clearTimeout(wsReconnectTimer);
      wsReconnectTimer = setTimeout(connectWebSocket, 3000);
    };

    ws.onerror = function (err) {
      console.error('WebSocket 错误:', err);
    };
  }

  function processWsData(data) {
    var hostId = data.host_id;

    // 如果不在 hosts 中，添加新机器
    if (!hosts[hostId]) {
      hosts[hostId] = {
        latestData: null,
        lastSeen: Date.now(),
        offline: false,
        timer: null
      };
      renderHostList();

      // 如果没有选中机器，自动选中第一台
      if (!currentHostId) {
        selectHost(hostId);
      }
    }

    var info = hosts[hostId];

    // 清除旧的离线定时器
    if (info.timer) {
      clearTimeout(info.timer);
    }

    // 保存旧数据用于网络速率计算
    var oldData = info.latestData;

    // 更新数据
    info.latestData = data;
    info.lastSeen = Date.now();
    info.offline = false;

    // 设置新的离线定时器
    info.timer = setTimeout(function () {
      if (hosts[hostId]) {
        hosts[hostId].offline = true;
        renderHostList();
      }
    }, OFFLINE_TIMEOUT);

    renderHostList();

    // 如果当前选中的机器，更新实时指标卡片和图表
    if (hostId === currentHostId) {
      updateMetricCards(data);
      updateProcessPanels(data);

      // 网络速率：需要特殊处理，使用旧数据计算
      if (oldData) {
        var dt = data.timestamp - oldData.timestamp;
        if (dt > 0) {
          var inRate = (data.net_in_bytes - oldData.net_in_bytes) / dt;
          var outRate = (data.net_out_bytes - oldData.net_out_bytes) / dt;
          inRate = Math.max(0, inRate);
          outRate = Math.max(0, outRate);
          appendToNetChart(data, inRate, outRate);
        }
      }

      appendToChart('cpu', data);
      appendToChart('mem', data);
      appendToChart('disk', data);
    }
  }

  // ==================== 初始化 ====================
  function init() {
    // 初始化图表
    initCharts();

    // 连接 WebSocket
    connectWebSocket();

    // 获取机器列表
    fetch('/api/hosts')
      .then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.json();
      })
      .then(function (hostIds) {
        for (var i = 0; i < hostIds.length; i++) {
          var hid = hostIds[i];
          hosts[hid] = {
            latestData: null,
            lastSeen: 0,
            offline: false,
            timer: null
          };
        }

        renderHostList();

        // 默认选中第一台机器
        if (hostIds.length > 0) {
          selectHost(hostIds[0]);
        }
      })
      .catch(function (err) {
        console.error('获取机器列表失败:', err);
      });
  }

  // ==================== 窗口大小变化时重绘图表 ====================
  window.addEventListener('resize', function () {
    var chartIds = Object.keys(charts);
    for (var i = 0; i < chartIds.length; i++) {
      var chart = charts[chartIds[i]];
      if (chart) chart.resize();
    }
  });

  // ==================== 启动 ====================
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
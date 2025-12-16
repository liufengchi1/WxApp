// index.js
// 蓝牙设备ID获取工具

/**
 * 1. 初始化蓝牙+扫描手环
 */
function initAndScan() {
  console.log('这里看一下是否进行了蓝牙的连接部分1')

  return new Promise((resolve, reject) => {
    // 初始化蓝牙适配器
    wx.openBluetoothAdapter({
      success: () => {
        console.log('这里看一下是否进行了蓝牙的连接部分2')
        // 扫描手环（指定SERVICE_UUID，过滤无关设备）
        wx.startBluetoothDevicesDiscovery({
          services: ['0xFFF0'],
          success: () => {
            console.log(2222,'这里进行检测')
            // 监听扫描结果
            wx.onBluetoothDeviceFound((res) => {
              const device = res.devices[0];
              // 筛选2208手环（可通过设备名过滤，如包含"J2208"）
              if (device.name.includes("J2208")) {
                bleState.deviceId = device.deviceId;
                wx.stopBluetoothDevicesDiscovery(); // 停止扫描
                resolve();
              }
            });
          },
          fail: (err) => reject("扫描失败：" + err.errMsg)
        });
      },
      fail: (err) => reject("蓝牙初始化失败：" + err.errMsg)
    });
  });
}

/**
 * 2. 连接手环+开启通知（接收手环数据）
 */
function connectDevice() {
  return new Promise((resolve, reject) => {
    wx.createBLEConnection({
      deviceId: bleState.deviceId,
      success: () => {
        // 获取手环服务和特征值
        wx.getBLEDeviceServices({
          deviceId: bleState.deviceId,
          success: (serviceRes) => {
            const targetService = serviceRes.services.find(s => s.uuid === '0xFFF0');
            // 开启RX特征值的通知（监听手环数据）
            wx.notifyBLECharacteristicValueChange({
              deviceId: bleState.deviceId,
              serviceId: targetService.uuid,
              characteristicId: '0xFFF7',
              state: true,
              success: () => {
                bleState.connected = true;
                // 监听手环返回的数据（后续解析用）
                wx.onBLECharacteristicValueChange(handleDeviceData);
                resolve();
              },
              fail: (err) => reject("开启通知失败：" + err.errMsg)
            });
          },
          fail: (err) => reject("获取服务失败：" + err.errMsg)
        });
      },
      fail: (err) => reject("连接失败：" + err.errMsg)
    });
  });
}

// 全局存储蓝牙状态
let bleState = {
  deviceId: "", // 连接的手环设备ID
  connected: false // 是否连接成功
};

// 蓝牙配置常量
const BLE_CONFIG = {
  SERVICE_UUID: "0xFFF0",
  RX_CHAR_UUID: "0xFFF7",
  TX_CHAR_UUID: "0xFFF6",
  PACKET_LENGTH: 16,
  CMD: {
    SET_TIME: 0x01,
    GET_HEART_RATE: 0x02
  }
};

/**
 * 3. 发送指令到手环（核心：按文档格式构造16字节指令）
 * @param {number} cmd 指令码（如BLE_CONFIG.CMD.SET_TIME）
 * @param {Uint8Array} payload 有效载荷（最多14字节）
 */
function sendCmd(cmd, payload = new Uint8Array(14)) {
  if (!bleState.connected) throw new Error("未连接手环");

  // 1. 构造16字节指令（第1字节=指令码，第2-15= payload，第16=CRC）
  const cmdBuffer = new Uint8Array(BLE_CONFIG.PACKET_LENGTH);
  cmdBuffer[0] = cmd & 0x7F; // 指令码Bit7必须为0（协议书第2章）
  cmdBuffer.set(payload.subarray(0, 14), 1); // 填充有效载荷

  // 2. 计算CRC校验（前15字节求和取最低8位）
  let crc = 0;
  for (let i = 0; i < 15; i++) crc += cmdBuffer[i];
  cmdBuffer[15] = crc & 0xFF;

  // 3. 发送指令（通过TX特征值）
  wx.writeBLECharacteristicValue({
    deviceId: bleState.deviceId,
    serviceId: BLE_CONFIG.SERVICE_UUID,
    characteristicId: BLE_CONFIG.TX_CHAR_UUID,
    value: cmdBuffer.buffer,
    fail: (err) => console.error("发送指令失败：", err)
  });
}

/**
 * 4. 处理手环返回的数据（后续解析具体功能用）
 */
function handleDeviceData(res) {
  const data = new Uint8Array(res.value);
  console.log("手环返回数据：", data);
  // 后续按功能解析数据（如心率、电量）
}

Page({

  /**
   * 页面的初始数据
   */
  data: {
    devices: [], // 存储发现的设备
    bluetoothReady: false, // 蓝牙是否初始化成功
    isScanning: false, // 是否正在扫描
    connectedDeviceId: '' // 当前连接的设备ID
  },

  /**
   * 生命周期函数--监听页面加载
   */
  onLoad(options) {
    console.log('蓝牙设备测试页面加载完成')
    //我这里应该要进行判断
  },

  // 初始化蓝牙适配器
  initBluetooth() {
    wx.showLoading({
      title: '初始化蓝牙...'
    })

    wx.openBluetoothAdapter({
      success: (res) => {
        wx.startBluetoothDevicesDiscovery({
          services:['0xFFF0']
        })
        console.log('蓝牙适配器初始化成功:', res)
        this.setData({
          bluetoothReady: true
        })
        wx.hideLoading()
        wx.showToast({
          title: '蓝牙已开启',
          icon: 'success'
        })
        // 自动刷新设备列表
        this.getBluetoothDevices()
      },
      fail: (err) => {
        console.error('蓝牙初始化失败:', err)
        wx.hideLoading()
        wx.showModal({
          title: '蓝牙开启失败',
          content: '请确保手机蓝牙已开启，并授予小程序蓝牙权限',
          showCancel: false
        })
      }
    })
  },

  // 获取所有已发现的蓝牙设备
  getBluetoothDevices() {
    if (!this.data.bluetoothReady) {
      wx.showToast({
        title: '请先初始化蓝牙',
        icon: 'none'
      })
      return
    }

    wx.getBluetoothDevices({
      success: (res) => {
        console.log('获取设备列表成功:', res)

        // 过滤掉没有设备名的设备
        const devices = res.devices.filter(device => {
          // 可以在这里添加过滤条件，比如只显示特定类型的设备
          return device.name && device.name.trim() !== ''
        })

        this.setData({
          devices: devices
        })

        // 在控制台输出详细信息
        res.devices.forEach((device, index) => {
          console.log(`\n=== 设备 ${index + 1} ===`)
          console.log(`设备名: ${device.name || '未知设备'}`)
          console.log(`设备ID: ${device.deviceId}`)
          console.log(`信号强度: ${device.RSSI}dBm`)
          console.log(`设备类型: ${device.deviceType === 0 ? '经典蓝牙' : '低功耗蓝牙(BLE)'}`)
          console.log(`广播数据: ${device.advertisData ? '有' : '无'}`)
        })
      },
      fail: (err) => {
        console.error('获取设备列表失败:', err)
        wx.showToast({
          title: '获取设备失败',
          icon: 'none'
        })
      }
    })
  },

  // 开始扫描设备（10秒自动停止）
  startScan() {
    if (this.data.isScanning) {
      return
    }

    this.setData({
      isScanning: true
    })

    wx.startBluetoothDevicesDiscovery({
      allowDuplicatesKey: true,
      success: () => {
        console.log('开始扫描蓝牙设备（10秒后自动停止）')
        wx.showToast({
          title: '开始扫描...',
          icon: 'loading',
          duration: 1000
        })

        // 监听发现新设备
        wx.onBluetoothDeviceFound((res) => {
          if (res.devices.length > 0) {
            console.log('发现新设备:', res.devices[0])
            // 实时更新设备列表
            this.getBluetoothDevices()
          }
        })

        // 10秒后自动停止扫描
        setTimeout(() => {
          this.stopScan()
        }, 10000)
      },
      fail: (err) => {
        console.error('开始扫描失败:', err)
        wx.showToast({
          title: '扫描失败',
          icon: 'none'
        })
        this.setData({
          isScanning: false
        })
      }
    })
  },

  // 停止扫描
  stopScan() {
    if (!this.data.isScanning) {
      return
    }

    wx.stopBluetoothDevicesDiscovery({
      success: () => {
        console.log('停止扫描成功')
        this.setData({
          isScanning: false
        })
        wx.showToast({
          title: '扫描完成',
          icon: 'success'
        })
        // 刷新最终的设备列表
        this.getBluetoothDevices()
      }
    })
  },

  // 复制设备ID到剪贴板
  copyDeviceId(e) {
    const deviceId = e.currentTarget.dataset.deviceId
    wx.setClipboardData({
      data: deviceId,
      success: () => {
        wx.showToast({
          title: '设备ID已复制',
          icon: 'success'
        })
        console.log('复制的设备ID:', deviceId)
      }
    })
  },

  /**
   * 生命周期函数--监听页面初次渲染完成
   */
  onReady() {

  },

  /**
   * 生命周期函数--监听页面显示
   */
  onShow() {

  },

  /**
   * 生命周期函数--监听页面隐藏
   */
  onHide() {

  },

  /**
   * 生命周期函数--监听页面卸载
   */
  onUnload() {

  },

  /**
   * 页面相关事件处理函数--监听用户下拉动作
   */
  onPullDownRefresh() {

  },

  /**
   * 页面上拉触底事件的处理函数
   */
  onReachBottom() {

  },

  /**
   * 用户点击右上角分享
   */
  onShareAppMessage() {

  }

})
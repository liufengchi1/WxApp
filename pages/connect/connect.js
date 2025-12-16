const bluetooth = require('../../utils/bluetooth/index.js');

Page({
  data: {
    bluetoothStatus: false, // 蓝牙状态
    deviceStatus: false, // 设备发现状态
    connectedStatus: false, // 连接状态
    loading: false, // 加载状态
    scanning: false, // 扫描状态
    devices: [], // 发现的设备
    connectingDeviceId: '', // 正在连接的设备ID
    errorMessage: '' // 错误信息
  },

  onLoad() {
    console.log('连接页面加载');
    this.checkBluetoothStatus();
  },

  onUnload() {
    // 页面卸载时停止扫描
    if (this.data.scanning) {
      wx.stopBluetoothDevicesDiscovery();
    }
  },

  // 检查BLE蓝牙状态
  checkBluetoothStatus() {
    bluetooth.init()
      .then(() => {
        this.setData({
          bluetoothStatus: true,
          errorMessage: ''
        });
        // 检查BLE设备状态
        this.checkBLEDeviceStatus();
      })
      .catch((err) => {
        console.error('BLE蓝牙初始化失��:', err);
        this.setData({
          bluetoothStatus: false,
          errorMessage: '请开启手机蓝牙并重试'
        });
      });
  },

  // 检查BLE设备状态
  checkBLEDeviceStatus() {
    console.log('BLE设备不需要检查已连接状态，直接准备扫描');
    this.setData({
      bluetoothStatus: true,
      connectedStatus: false,
      deviceStatus: false,
      errorMessage: ''
    });
  },

  // 初始化蓝牙
  initBluetooth() {
    this.setData({
      loading: true,
      errorMessage: ''
    });

    this.checkBluetoothStatus();

    this.setData({
      loading: false
    });
  },

  // 开始扫描
  startScan() {
    console.log(33)
    this.setData({
      scanning: true,
      loading: true,
      devices: [],
      errorMessage: ''
    });

    // 使用蓝牙管理器的扫描方法，基于UUID过滤设备
    bluetooth.startScan((device) => {
      console.log('发现目标BLE设备:', device);

      // 为设备添加更友好的显示名称
      const displayName = device.name || `BLE设备(${device.deviceId.substr(-6)})`;
      const displayDevice = {
        ...device,
        displayName: displayName
      };

      // 过滤重复设备
      const newDevices = this.data.devices.filter(d => d.deviceId !== device.deviceId);
      this.setData({
        devices: [...newDevices, displayDevice],
        deviceStatus: true,
        loading: false
      });
    })
    .then(() => {
      console.log('开始扫描成功');
    })
    .catch((err) => {
      console.error('扫描失败:', err);
      this.setData({
        scanning: false,
        loading: false,
        errorMessage: '扫描失败，请重试'
      });
    });

    // 30秒后自动停止扫描
    setTimeout(() => {
      if (this.data.scanning) {
        this.stopScan();
      }
    }, 30000);
  },

  // 停止扫描
  stopScan() {
    this.setData({
      scanning: false,
      loading: false
    });

    bluetooth.stopScan();

    if (this.data.devices.length === 0) {
      this.setData({
        errorMessage: '未发现目标BLE设备 (服务UUID: FFF0)，请确认：\n1. 手环已开机并处于可连接模式\n2. 手环与手机距离在1米内\n3. 手环未被其他设备占用\n4. 手机蓝牙已开启\n5. 手环支持目标服务UUID'
      });
    }
  },

  // 连接设备
  connectDevice(e) {
    const deviceId = e.currentTarget.dataset.deviceId;

    this.setData({
      connectingDeviceId: deviceId,
      errorMessage: ''
    });

    // 先停止扫描
    bluetooth.stopScan();

    wx.showLoading({
      title: '连接中...'
    });

    bluetooth.connectDevice(deviceId)
      .then(() => {
        console.log('BLE设备连接成功');
        this.setData({
          connectedStatus: true,
          connectingDeviceId: '',
          scanning: false
        });

        wx.hideLoading();
        wx.showToast({
          title: '连接成功，正在测试通信...',
          icon: 'loading',
          duration: 2000
        });

        // 测试BLE设备通信
        return bluetooth.testCommunication();
      })
      .then(() => {
        console.log('BLE设备通信测试成功');
        wx.showToast({
          title: '设备连接成功，可正常通信',
          icon: 'success'
        });

        // 2秒后跳转到主界面
        setTimeout(() => {
          this.goToDashboard();
        }, 2000);
      })
      .catch((err) => {
        console.error('连接失败:', err);
        wx.hideLoading();
        this.setData({
          connectingDeviceId: '',
          errorMessage: `连接失败: ${err.errMsg || '未知错误'}`
        });

        wx.showToast({
          title: '连接失败',
          icon: 'none'
        });
      });
  },

  // 跳转到主界面
  goToDashboard() {
    console.log('准备跳转到主界面，当前连接状态:', bluetooth.connected);

    // 使用redirectTo跳转，这样用户无法返回连接页面
    wx.redirectTo({
      url: '/pages/dashboard/dashboard',
      success: () => {
        console.log('成功跳转到主界面');
      },
      fail: (err) => {
        console.error('跳转到主界面失败:', err);
        wx.showToast({
          title: '页面跳转失败',
          icon: 'none'
        });
      }
    });
  },

  // 重试
  retry() {
    this.setData({
      errorMessage: '',
      bluetoothStatus: false,
      deviceStatus: false,
      connectedStatus: false,
      scanning: false,
      devices: []
    });

    this.checkBluetoothStatus();
  }
});
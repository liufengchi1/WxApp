const bluetooth = require('../../utils/bluetooth/index.js');

Page({
  data: {
    // 设备状态
    connected: false,
    deviceId: '',

    // 核心数据
    heartRate: 0,
    batteryLevel: 0,
    deviceInfo: {},
    macAddress: '',
    softwareVersion: '',
    softwareVersionTime: '',
    timeInfo: '',

    // 状态
    loadingHeartRate: false,
    loadingLatestHeartRate: false,  // 获取最新心率加载状态
    loadingMeasureHeartRate: false  // 实时测量心率加载状态
  },

  onLoad() {
    console.log('🚀 Dashboard页面加载开始');

    // 检查是否在开发者工具模拟器中
    const systemInfo = wx.getSystemInfoSync();
    const isSimulator = systemInfo.platform === 'devtools';

    console.log('📱 运行环境:', systemInfo.platform);
    console.log('🔗 蓝牙连接状态:', bluetooth.connected);

    if (isSimulator && !bluetooth.connected) {
      console.log('🧪 检测到模拟器环境，显示模拟数据');
      // 为模拟器提供模拟数据，方便调试UI
      this.setData({
        connected: true,
        deviceId: 'SIMULATOR-DEVICE',
        heartRate: 72,
        batteryLevel: 85,
        deviceInfo: {
          model: 'J2208',
          ancs: { enabled: true },
          baseHeartRateEnabled: true,
          baseHeartRateValue: 65
        },
        macAddress: 'E2:AD:BB:2F:33:E1',
        softwareVersion: '1.2.3',
        softwareVersionTime: '2025年12月15日',
        timeInfo: '2025-12-15 17:45:30'
      });
      console.log('✅ 模拟数据设置完成');
    } else {
      // 真机环境或已连接设备，使用正常流程
      this.setData({
        connected: bluetooth.connected,
        deviceId: bluetooth.deviceId
      });
    }

    // 注册统一数据更新回调 - 一个回调处理所有数据！
    bluetooth.on('dataUpdate', (deviceData) => {
      console.log('📊 收到统一数据更新:', deviceData);
      console.log('📱 即将更新页面数据...');
      console.log('💓 心率:', deviceData.heartRate);
      console.log('🔋 电量:', deviceData.batteryLevel + '%');
      console.log('🔗 MAC地址:', deviceData.macAddress);
      console.log('💿 软件版本:', deviceData.softwareVersion);
      console.log('🕐 时间信息:', deviceData.timeInfo);

      // 一次性更新所有数据
      this.setData({
        // 设备状态
        connected: deviceData.connected,
        deviceId: deviceData.deviceId,

        // 核心数据
        heartRate: deviceData.heartRate,
        batteryLevel: deviceData.batteryLevel,
        deviceInfo: deviceData.deviceInfo,
        macAddress: deviceData.macAddress,
        softwareVersion: deviceData.softwareVersion,
        softwareVersionTime: deviceData.softwareVersionTime,
        timeInfo: deviceData.timeInfo,

        // 加载状态
        loadingHeartRate: deviceData.loadingHeartRate,
        loadingBattery: deviceData.loadingBattery,
        loadingDeviceInfo: deviceData.loadingDeviceInfo,
        loadingMacAddress: deviceData.loadingMacAddress,
        loadingSoftwareVersion: deviceData.loadingSoftwareVersion,
        loadingTimeSync: deviceData.loadingTimeSync
      }, () => {
        console.log('✅ 页面数据更新完成');
      });

      // 心率特殊处理：实时心率测量时的提示
      if (deviceData.loadingMeasureHeartRate === false && deviceData.heartRate > 0) {
        wx.showToast({
          title: `实时心率: ${deviceData.heartRate} bpm`,
          icon: 'success',
          duration: 2000
        });
      }
    });

    // 保持原有的单独回调以兼容特殊逻辑
    bluetooth.on('realtimeHeartRate', (rate) => {
      console.log('收到实时心率回调:', rate);
      if (typeof rate === 'number' && rate > 0) {
        this.setData({
          heartRate: rate,
          loadingMeasureHeartRate: false
        });
        wx.showToast({
          title: `实时心率: ${rate} bpm`,
          icon: 'success',
          duration: 2000
        });
      } else {
        this.setData({ loadingMeasureHeartRate: false });
        wx.showToast({ title: '心率测量失败，请正确佩戴设备', icon: 'none' });
      }
    });

    bluetooth.on('realtimeHeartRateError', (error) => {
      console.error('实时心率测量错误:', error);
      this.setData({ loadingMeasureHeartRate: false });
      wx.showToast({ title: '心率测量失败', icon: 'none' });
    });

    // 如果已连接，自动获取数据
    if (bluetooth.connected) {
      this.getAllCoreData();
    }
  },

  // 获取所有核心数据
  getAllCoreData() {
    wx.showLoading({ title: '获取数据中...' });

    Promise.all([
      bluetooth.getDeviceInfo(), //设备信息
      bluetooth.getBattery(), // 设备电量
      bluetooth.getMacAddress(),  //mac地址
      bluetooth.getSoftwareVersion(),  // 软件版本信息
      bluetooth.syncTime() //同步时间部分
    ]).then(() => {
      wx.hideLoading();
      wx.showToast({ title: '数据获取完成', icon: 'success' });

    }).catch((err) => {
      console.error('获取数据失败:', err);
      wx.hideLoading();
      wx.showToast({ title: '获取失败', icon: 'none' });
    });
  },

  // 获取最新心率
  getLatestHeartRate() {
    this.setData({ loadingLatestHeartRate: true });

    bluetooth.getLatestHeartRate()
      .then(() => {
        // 数据会通过回调更新
      })
      .catch((err) => {
        console.error('获取最新心率失败:', err);
        wx.showToast({ title: '获取心率失败', icon: 'none' });
      })
      .finally(() => {
        this.setData({ loadingLatestHeartRate: false });
      });
  },

  // 实时测量心率
  measureHeartRate() {
    this.setData({ loadingMeasureHeartRate: true });

    bluetooth.measureHeartRate()
      .then(() => {
        // 数据会通过回调更新
      })
      .catch((err) => {
        console.error('心率测量失败:', err);
        wx.showToast({ title: '心率测量失败', icon: 'none' });
      })
      .finally(() => {
        // 注意：这里不设置 loadingMeasureHeartRate = false，
        // 因为要等待 realtimeHeartRate 回调
      });
  },

  // 跳转到连接页面
  goToConnect() {
    wx.navigateTo({
      url: '/pages/connect/connect'
    });
  },

  // 加载模拟数据（仅用于调试UI）
  loadMockData() {
    console.log('🧪 手动加载模拟数据用于调试');
    const mockData = {
      connected: true,
      deviceId: 'MOCK-DEVICE-ID',
      heartRate: Math.floor(Math.random() * 40 + 60), // 60-100 随机心率
      batteryLevel: Math.floor(Math.random() * 30 + 70), // 70-100 随机电量
      deviceInfo: {
        model: 'J2208',
        ancs: { enabled: true, debugMode: false },
        baseHeartRateEnabled: true,
        baseHeartRateValue: Math.floor(Math.random() * 20 + 50)
      },
      macAddress: 'E2:AD:BB:2F:33:E1',
      softwareVersion: 'v2.1.0',
      softwareVersionTime: new Date().toLocaleDateString('zh-CN'),
      timeInfo: new Date().toLocaleString('zh-CN')
    };

    this.setData(mockData);
    wx.showToast({
      title: '模拟数据已加载',
      icon: 'success',
      duration: 1500
    });

    console.log('📊 模拟数据:', mockData);
  }
});
const bluetooth = require('./utils/bluetooth');
const ErrorHandler = require('./utils/error-handler');

App({
  globalData: {
    bluetooth: bluetooth,
    user: null,
    deviceConnected: false
  },

  onLaunch() {
    console.log('智能手环助手启动');

    // 检查更新
    this.checkForUpdate();

    // 初始化应用
    this.initApp();
  },

  onShow() {
    console.log('应用显示');
  },

  onHide() {
    console.log('应用隐藏');
  },

  onError(error) {
    console.error('应用全局错误:', error);
    ErrorHandler.handleError(error, {
      title: '应用错误',
      message: '应用程序遇到了一个未预期的错误'
    });
  },

  // 初始化应用
  async initApp() {
    try {
      // 检查蓝牙状态
      await ErrorHandler.checkBluetoothStatus();

      // 检查权限
      await ErrorHandler.checkPermissions();

      // 设置蓝牙事件监听
      this.setupBluetoothListeners();

      // 自动检测设备连接状态
      await this.checkDeviceConnection();

      console.log('应用初始化完成');
    } catch (error) {
      console.error('应用初始化失败:', error);
    }
  },

  // 检查BLE设备连接状态
  async checkDeviceConnection() {
    try {
      console.log('检查BLE设备连接状态...');

      // BLE设备通常不会显示为"已连接"状态，需要尝试通信来判断
      // 直接跳转到连接页面，让用户手动连接
      console.log('BLE设备需要手动连接，跳转到连接页面');

      wx.redirectTo({
        url: '/pages/connect/connect'
      });
    } catch (error) {
      console.error('检查BLE设备连接状态失败:', error);
      // 跳转到连接页面
      wx.redirectTo({
        url: '/pages/connect/connect'
      });
    }
  },

  // 设置蓝牙监听器
  setupBluetoothListeners() {
    // 监听蓝牙适配器状态变化
    wx.onBluetoothAdapterStateChange((res) => {
      console.log('蓝牙适配器状态变化:', res);

      if (!res.available) {
        // 蓝牙不可用，跳转到连接页面
        wx.showToast({
          title: '蓝牙已关闭',
          icon: 'none'
        });

        // 跳转到连接页面
        setTimeout(() => {
          const pages = getCurrentPages();
          const currentPage = pages[pages.length - 1];
          if (currentPage.route !== 'pages/connect/connect') {
            wx.redirectTo({
              url: '/pages/connect/connect'
            });
          }
        }, 1500);
      }
    });

    // 监听蓝牙连接状态变化
    wx.onBLEConnectionStateChange((res) => {
      console.log('蓝牙连接状态变化:', res);
      this.globalData.deviceConnected = res.connected;

      if (!res.connected) {
        // 设备断开连接
        wx.showToast({
          title: '设备已断开连接',
          icon: 'none'
        });

        // 如果不在连接页面，跳转到连接页面
        setTimeout(() => {
          const pages = getCurrentPages();
          const currentPage = pages[pages.length - 1];
          if (currentPage.route !== 'pages/connect/connect') {
            wx.showModal({
              title: '设备断开连接',
              content: '手环设备已断开连接，是否重新连接？',
              confirmText: '重新连接',
              cancelText: '取消',
              success: (res) => {
                if (res.confirm) {
                  wx.redirectTo({
                    url: '/pages/connect/connect'
                  });
                }
              }
            });
          }
        }, 1000);
      }
    });
  },

  // 检查小程序更新
  checkForUpdate() {
    const updateManager = wx.getUpdateManager();

    updateManager.onCheckForUpdate((res) => {
      console.log('检查更新结果:', res.hasUpdate);
    });

    updateManager.onUpdateReady(() => {
      wx.showModal({
        title: '更新提示',
        content: '新版本已经准备好，是否重启应用？',
        success: (res) => {
          if (res.confirm) {
            updateManager.applyUpdate();
          }
        }
      });
    });

    updateManager.onUpdateFailed(() => {
      console.log('新版本下载失败');
    });
  },

  // 获取当前页面
  getCurrentPage() {
    const pages = getCurrentPages();
    return pages[pages.length - 1];
  }
});

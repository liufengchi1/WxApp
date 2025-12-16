// 错误处理工具类
class ErrorHandler {
  // 错误类型定义
  static ERROR_TYPES = {
    BLUETOOTH_NOT_AVAILABLE: 'BLUETOOTH_NOT_AVAILABLE',
    BLUETOOTH_NOT_ENABLED: 'BLUETOOTH_NOT_ENABLED',
    DEVICE_NOT_FOUND: 'DEVICE_NOT_FOUND',
    CONNECTION_FAILED: 'CONNECTION_FAILED',
    DATA_READ_FAILED: 'DATA_READ_FAILED',
    PERMISSION_DENIED: 'PERMISSION_DENIED',
    SERVICE_NOT_FOUND: 'SERVICE_NOT_FOUND',
    CHARACTERISTIC_NOT_FOUND: 'CHARACTERISTIC_NOT_FOUND',
    NOTIFICATION_FAILED: 'NOTIFICATION_FAILED',
    DEVICE_DISCONNECTED: 'DEVICE_DISCONNECTED',
    UNKNOWN_ERROR: 'UNKNOWN_ERROR'
  };

  // 错误信息配置
  static ERROR_MESSAGES = {
    [this.ERROR_TYPES.BLUETOOTH_NOT_AVAILABLE]: {
      title: '蓝牙不可用',
      message: '您的设备不支持蓝牙功能',
      tips: [
        '请确认您的设备支持蓝牙',
        '尝试重启您的手机',
        '检查系统蓝牙设置是否正常'
      ]
    },
    [this.ERROR_TYPES.BLUETOOTH_NOT_ENABLED]: {
      title: '蓝牙未开启',
      message: '请开启手机蓝牙功能',
      tips: [
        '从手机设置中开启蓝牙',
        '下拉通知栏开启蓝牙',
        '确保蓝牙权限已授予'
      ]
    },
    [this.ERROR_TYPES.DEVICE_NOT_FOUND]: {
      title: '未找到手环',
      message: '未发现J2208手环设备',
      tips: [
        '确认手环已开机',
        '确认手环与手机距离在1米内',
        '确认手环电量充足',
        '尝试重新启动手环'
      ]
    },
    [this.ERROR_TYPES.CONNECTION_FAILED]: {
      title: '连接失败',
      message: '无法连接到手环设备',
      tips: [
        '确认手环未被其他设备连接',
        '尝试重启手环',
        '重新搜索设备',
        '检查手固件是否为最新版本'
      ]
    },
    [this.ERROR_TYPES.DATA_READ_FAILED]: {
      title: '数据获取失败',
      message: '无法从手环获取数据',
      tips: [
        '确认连接状态正常',
        '尝试重新连接设备',
        '稍后再次尝试',
        '重启应用程序'
      ]
    },
    [this.ERROR_TYPES.PERMISSION_DENIED]: {
      title: '权限被拒绝',
      message: '应用程序需要必要的权限才能正常运行',
      tips: [
        '在设置中授予蓝牙权限',
        '在设置中授予位置权限',
        '重启应用程序'
      ]
    },
    [this.ERROR_TYPES.SERVICE_NOT_FOUND]: {
      title: '服务未找到',
      message: '未找到J2208手环的蓝牙服务',
      tips: [
        '确认设备为J2208手环',
        '尝试重启手环设备',
        '重新配对蓝牙连接'
      ]
    },
    [this.ERROR_TYPES.CHARACTERISTIC_NOT_FOUND]: {
      title: '特征值未找到',
      message: '未找到必要的通信特征值',
      tips: [
        '确认设备固件为最新版本',
        '尝试重新连接设备',
        '联系技术支持'
      ]
    },
    [this.ERROR_TYPES.NOTIFICATION_FAILED]: {
      title: '通知开启失败',
      message: '无法开启数据通知',
      tips: [
        '尝试重新连接设备',
        '检查设备是否被其他应用占用',
        '重启蓝牙和手环'
      ]
    },
    [this.ERROR_TYPES.DEVICE_DISCONNECTED]: {
      title: '设备断开连接',
      message: 'J2208手环已断开连接',
      tips: [
        '检查手环电量是否充足',
        '确认手环与手机距离在1米内',
        '重新连接设备'
      ]
    },
    [this.ERROR_TYPES.UNKNOWN_ERROR]: {
      title: '未知错误',
      message: '发生了未知错误，请重试',
      tips: [
        '检查设备连接状态',
        '重新启动应用程序',
        '检查手环是否正常工作',
        '联系技术支持'
      ]
    }
  };

  // 分析错误类型
  static analyzeError(error) {
    const errMsg = error.errMsg || error.message || '';

    if (errMsg.includes('not support ble') || errMsg.includes('not available')) {
      return this.ERROR_TYPES.BLUETOOTH_NOT_AVAILABLE;
    }

    if (errMsg.includes('not enable') || errMsg.includes('not open')) {
      return this.ERROR_TYPES.BLUETOOTH_NOT_ENABLED;
    }

    if (errMsg.includes('not found') || errMsg.includes('no device')) {
      return this.ERROR_TYPES.DEVICE_NOT_FOUND;
    }

    if (errMsg.includes('connect fail') || errMsg.includes('connection')) {
      return this.ERROR_TYPES.CONNECTION_FAILED;
    }

    if (errMsg.includes('permission') || errMsg.includes('authorize')) {
      return this.ERROR_TYPES.PERMISSION_DENIED;
    }

    if (errMsg.includes('read') || errMsg.includes('get characteristic')) {
      return this.ERROR_TYPES.DATA_READ_FAILED;
    }

    if (errMsg.includes('service') || errMsg.includes('no service')) {
      return this.ERROR_TYPES.SERVICE_NOT_FOUND;
    }

    if (errMsg.includes('characteristic') || errMsg.includes('no characteristic')) {
      return this.ERROR_TYPES.CHARACTERISTIC_NOT_FOUND;
    }

    if (errMsg.includes('notify') || errMsg.includes('notification')) {
      return this.ERROR_TYPES.NOTIFICATION_FAILED;
    }

    if (errMsg.includes('disconnect') || errMsg.includes('disconnected')) {
      return this.ERROR_TYPES.DEVICE_DISCONNECTED;
    }

    return this.ERROR_TYPES.UNKNOWN_ERROR;
  }

  // 处理错误并跳转到错误页面
  static handleError(error, options = {}) {
    const errorType = this.analyzeError(error);
    const errorConfig = this.ERROR_MESSAGES[errorType] || this.ERROR_MESSAGES[this.ERROR_TYPES.UNKNOWN_ERROR];

    console.error('Error handled:', {
      type: errorType,
      originalError: error,
      config: errorConfig
    });

    // 构建错误页面参数
    const params = {
      title: options.title || errorConfig.title,
      message: options.message || errorConfig.message,
      errorDetails: error.errMsg || error.message || JSON.stringify(error),
      retryText: options.retryText || '重试',
      showHelp: options.showHelp !== false,
      tips: errorConfig.tips.join('|')
    };

    // 跳转到错误页面
    const queryString = Object.keys(params)
      .map(key => `${key}=${encodeURIComponent(params[key])}`)
      .join('&');

    wx.navigateTo({
      url: `/pages/error/error?${queryString}`,
      fail: () => {
        // 如果页面跳转失败，显示Toast
        wx.showModal({
          title: errorConfig.title,
          content: errorConfig.message,
          showCancel: false
        });
      }
    });
  }

  // 显示错误Toast
  static showErrorToast(error, customMessage = null) {
    const message = customMessage || error.errMsg || error.message || '操作失败';

    wx.showToast({
      title: message,
      icon: 'none',
      duration: 3000
    });
  }

  // 显示错误Modal
  static showErrorModal(error, title = '错误提示') {
    const message = error.errMsg || error.message || '操作失败';

    wx.showModal({
      title: title,
      content: message,
      showCancel: false
    });
  }

  // 蓝牙状态检查
  static async checkBluetoothStatus() {
    try {
      // 检查蓝牙适配器状态
      const adapterInfo = await new Promise((resolve, reject) => {
        wx.getBluetoothAdapterState({
          success: resolve,
          fail: reject
        });
      });

      if (!adapterInfo.available) {
        throw new Error('蓝牙适配器不可用');
      }

      if (!adapterInfo.discovering && !adapterInfo.available) {
        throw new Error('蓝牙未开启');
      }

      return true;
    } catch (error) {
      this.handleError(error);
      return false;
    }
  }

  // 权限检查
  static async checkPermissions() {
    try {
      // 检查位置权限（蓝牙扫描需要）
      const setting = await new Promise((resolve, reject) => {
        wx.getSetting({
          success: resolve,
          fail: reject
        });
      });

      if (!setting['scope.userLocation']) {
        const authResult = await new Promise((resolve, reject) => {
          wx.authorize({
            scope: 'scope.userLocation',
            success: resolve,
            fail: reject
          });
        });
      }

      return true;
    } catch (error) {
      console.warn('权限检查失败:', error);
      // 不强制要求权限，继续执行
      return true;
    }
  }
}

// 导出单例
module.exports = ErrorHandler;
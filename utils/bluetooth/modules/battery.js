// 电量功能模块
const { BluetoothBase } = require('../base.js');

class BatteryModule extends BluetoothBase {
  constructor(config) {
    super();
    this.config = config;
    this.mainManager = null; // 引用主管理器
  }

  // 设置主管理器引用
  setMainManager(manager) {
    this.mainManager = manager;
  }

  // 获取电量
  async getBattery() {
    console.log('获取电量，指令码: 0x13');

    // 更新加载状态
    if (this.mainManager) {
      this.mainManager.updateLoadingStatus('Battery', true);
    }

    try {
      await this.sendCommand(0x13);
    } finally {
      if (this.mainManager) {
        this.mainManager.updateLoadingStatus('Battery', false);
      }
    }
  }

  // 解析电量响应
  parseBatteryData(payload) {
    console.log('🔋 解析电量响应:', Array.from(payload));

    if (payload.length < 1) {
      console.error('❌ 电量数据长度不足');
      this.triggerCallback('battery', 0);
      return;
    }

    const batteryLevel = payload[0];
    console.log('🔋 电量解析结果:', {
      raw: `0x${batteryLevel.toString(16)}`,
      value: batteryLevel,
      percentage: `${batteryLevel}%`,
      isValid: batteryLevel >= 0 && batteryLevel <= 100
    });

    // 验证电量是否在有效范围内
    if (batteryLevel >= 0 && batteryLevel <= 100) {
      // 使用统一数据更新
      if (this.mainManager) {
        this.mainManager.updateDeviceData('batteryLevel', batteryLevel);
      }
      // 保持原有的回调方式兼容
      this.triggerCallback('battery', batteryLevel);
    } else {
      console.warn('⚠️ 电量值超出有效范围 (0-100):', batteryLevel);
      if (this.mainManager) {
        this.mainManager.updateDeviceData('batteryLevel', 0);
      }
      this.triggerCallback('battery', 0);
    }
  }
}

module.exports = { BatteryModule };
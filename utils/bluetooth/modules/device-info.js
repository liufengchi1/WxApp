// 设备信息功能模块
const { BluetoothBase } = require('../base.js');

class DeviceInfoModule extends BluetoothBase {
  constructor(config) {
    super();
    this.config = config;
  }

  // 获取设备信息
  async getDeviceInfo() {
    console.log('获取设备信息，指令码: 0x04');
    return this.sendCommand(0x04);
  }

  // 解析设备信息响应
  parseDeviceInfoData(payload) {
    console.log('📱 解析设备信息（0x04响应）', Array.from(payload));

    // 检查错误响应码：0x84
    if (payload[0] === 0x84) {
      console.error('❌ 设备信息获取失败 - 错误响应 0x84');
      this.triggerCallback('deviceInfoError', { error: 'Command error', code: 0x84 });
      return;
    }

    if (payload.length < 14) {
      console.error('❌ 设备信息响应数据太短');
      this.triggerCallback('deviceInfoError', { error: '数据长度不足' });
      return;
    }

    // 根据文档：0x04 AA BB CC DD EE FF GG HH II JJ KK LL MM NN CRC
    const ancsEnable = payload[1];   // AA: ANCS使能开关
    const subSwitch1 = payload[2];   // BB: 子开关1
    const subSwitch2 = payload[3];   // CC: 子开关2
    const ancsInfoSwitch1 = payload[4]; // DD: ANCS信息分开关1
    const ancsInfoSwitch2 = payload[5]; // EE: ANCS信息分开关2
    const ancsInfoSwitch3 = payload[6]; // FF: ANCS信息分开关3
    const ancsInfoSwitch4 = payload[7]; // GG: ANCS信息分开关4
    const baseHeartRate = payload[8];   // HH: 基础心率设置

    console.log('📱 设备信息解析结果:', {
      ancsEnable: `0x${ancsEnable.toString(16)} (${ancsEnable === 0x81 ? '使能' : ancsEnable === 0x80 ? '关闭' : '其他'})`,
      subSwitch: { high: subSwitch1, low: subSwitch2 },
      ancsInfoSwitch: [ancsInfoSwitch1, ancsInfoSwitch2, ancsInfoSwitch3, ancsInfoSwitch4],
      baseHeartRate: baseHeartRate,
      rawBytes: payload.slice(1, 14)
    });

    // 构造设备信息对象
    const deviceInfo = {
      model: 'J2208',
      ancs: {
        enabled: ancsEnable === 0x81 || ancsEnable === 0x83,
        debugMode: ancsEnable === 0x83, // 0x83: 使能ANCS和打开ANCS调试功能
        subSwitch: {
          high: subSwitch1,
          low: subSwitch2
        },
        infoSwitch: {
          call: !!(ancsInfoSwitch1 & 0x01),        // 来电 (最低位)
          wechat: !!(ancsInfoSwitch1 & 0x02),      // WeChat
          message: !!(ancsInfoSwitch1 & 0x04),     // 信息
          facebook: !!(ancsInfoSwitch1 & 0x08),    // Facebook
          whatsapp: !!(ancsInfoSwitch1 & 0x10),    // WhatsApp
          telegram: !!(ancsInfoSwitch1 & 0x20),    // Telegram
          qq: !!(ancsInfoSwitch1 & 0x40)           // QQ
        }
      },
      baseHeartRate: baseHeartRate,
      baseHeartRateEnabled: !!(baseHeartRate & 0x80), // 最高位为1表示启用
      baseHeartRateValue: baseHeartRate & 0x7F,      // 低7位为值
      rawData: Array.from(payload.slice(1, 14)).map(b => `0x${b.toString(16)}`).join(' ')
    };

    console.log('✅ 设备信息解析成功:', deviceInfo);
    this.triggerCallback('deviceInfo', deviceInfo);
  }
}

module.exports = { DeviceInfoModule };
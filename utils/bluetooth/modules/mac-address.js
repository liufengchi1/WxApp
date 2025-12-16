// MAC地址功能模块
const { BluetoothBase } = require('../base.js');

class MacAddressModule extends BluetoothBase {
  constructor(config) {
    super();
    this.config = config;
  }

  // 获取MAC地址
  async getMacAddress() {
    console.log('获取MAC地址，指令码: 0x22');
    return this.sendCommand(0x22);
  }

  // 解析MAC地址响应
  parseMacAddressData(payload) {
    console.log('📱 解析MAC地址响应:', Array.from(payload));

    if (payload.length < 6) {
      console.error('❌ MAC地址数据长度不足');
      this.triggerCallback('macAddress', '解析失败：数据长度不足');
      return;
    }

    // MAC地址是前6个字节（根据文档：0x22 MAC0 MAC1 MAC2 MAC3 MAC4 MAC5 ...）
    const macBytes = payload.slice(0, 6);
    console.log('🔍 MAC地址原始字节:', Array.from(macBytes).map(b => `0x${b.toString(16)}`));
    console.log('🔍 MAC地址十进制值:', macBytes);

    // 直接转换为十六进制字符串，不使用BCD解析
    const macAddress = Array.from(macBytes)
      .map(b => b.toString(16).padStart(2, '0').toUpperCase())
      .join(':');

    console.log('📱 MAC地址解析结果:', {
      raw: Array.from(macBytes).map(b => `0x${b.toString(16)}`),
      formatted: macAddress
    });

    this.triggerCallback('macAddress', macAddress);
  }
}

module.exports = { MacAddressModule };
// 蓝牙基础类和工具函数
class BluetoothBase {
  constructor() {
    this.callbacks = new Map();
    this.connected = false;
    this.deviceId = '';
    this.config = null;
  }

  // 注册回调
  on(event, callback) {
    if (!this.callbacks.has(event)) {
      this.callbacks.set(event, []);
    }
    this.callbacks.get(event).push(callback);
  }

  // 取消回调
  off(event, callback) {
    if (this.callbacks.has(event)) {
      const callbacks = this.callbacks.get(event);
      const index = callbacks.indexOf(callback);
      if (index > -1) {
        callbacks.splice(index, 1);
      }
    }
  }

  // 触发回调
  triggerCallback(event, data) {
    if (this.callbacks.has(event)) {
      this.callbacks.get(event).forEach(callback => {
        try {
          callback(data);
        } catch (error) {
          console.error(`回调执行错误 (${event}):`, error);
        }
      });
    }
  }

  // BCD码解析函数
  parseBCD(bcdValue) {
    const high = (bcdValue & 0xF0) >> 4;  // 高4位
    const low = bcdValue & 0x0F;          // 低4位
    return high * 10 + low;
  }

  // CRC校验 (J2208协议：前15字节求和取最低8位)
  calculateCRC(data) {
    let crc = 0;
    for (let i = 0; i < data.length; i++) {
      crc += data[i];
    }
    return crc & 0xFF;
  }

  verifyCRC(data) {
    if (data.length !== 16) return false;
    const calculatedCRC = this.calculateCRC(data.slice(0, 15));
    const receivedCRC = data[15];
    return calculatedCRC === receivedCRC;
  }

  // 验证版本号是否有效
  isValidVersion(major, minor, patch, build) {
    const majorValid = major >= 0 && major <= 99;
    const minorValid = minor >= 0 && minor <= 99;
    const patchValid = patch >= 0 && patch <= 99;
    const buildValid = build >= 0 && build <= 99;
    return majorValid && minorValid && patchValid && buildValid;
  }

  // 验证时间是否有效
  isTimeValid(year, month, day, hour, minute, second) {
    const monthValid = month >= 1 && month <= 12;
    const dayValid = day >= 1 && day <= 31;
    const hourValid = hour >= 0 && hour <= 23;
    const minuteValid = minute >= 0 && minute <= 59;
    const secondValid = second >= 0 && second <= 59;
    const yearValid = year >= 20 && year <= 50; // 2020-2050年
    return monthValid && dayValid && hourValid && minuteValid && secondValid && yearValid;
  }

  // 发送命令的基础方法
  async sendCommand(cmd, data = new Uint8Array(0)) {
    if (!this.connected) {
      throw new Error('设备未连接');
    }

    console.log('🚀 构造指令包，命令码:', `0x${cmd.toString(16)}`);

    // J2208协议：固定16字节数据包
    const packet = new Uint8Array(16);
    packet[0] = cmd;  // 命令码

    // 数据内容 (14字节)
    const dataLength = Math.min(data.length, 14);
    for (let i = 0; i < dataLength; i++) {
      packet[1 + i] = data[i];
    }

    // CRC校验 (前15字节的校验和)
    packet[15] = this.calculateCRC(packet.slice(0, 15));

    console.log('📤 发送数据包:', Array.from(packet).map(b => `0x${b.toString(16)}`).join(' '));

    return new Promise((resolve, reject) => {
      wx.writeBLECharacteristicValue({
        deviceId: this.deviceId,
        serviceId: this.config.SERVICE_UUID,
        characteristicId: this.config.TX_CHAR_UUID,
        value: packet.buffer,
        success: resolve,
        fail: reject
      });
    });
  }
}

module.exports = { BluetoothBase };